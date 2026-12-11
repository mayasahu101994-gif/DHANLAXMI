import type {
  CustomerRegisterDraftMeta,
  CustomerRegisterEntry,
  CustomerRegisterPeriod,
  CustomerRegisterServiceType,
  EntryMode,
  ItrClass,
  PendingAlert,
  ShopAccount,
  StaffMember,
  WalkInCustomer,
} from '../types/hisab';
import { SHOP_ID, supabase } from './supabase';
import { deriveAadhaarLast4, formatGovDocTypeLabel, normalizeGovDocType } from './kycVault';

export const CUSTOMER_REGISTER_VAULT_STATUS = 'customer_register_v1';
export const CUSTOMER_REGISTER_SOURCE_APP = 'DHANLAXMI-CUSTOMER-REGISTER';
export const CUSTOMER_REGISTER_LOCAL_KEY = 'dhanlaxmi_customer_register_v1';
export const CUSTOMER_REGISTER_DELETED_KEY = 'dhanlaxmi_customer_register_deleted_v1';

const INTERNAL_NOISE_PATTERNS = [
  /^vyapar\b/i,
  /^cash\s*galla\b/i,
  /^galla\b/i,
  /^apne\s*assets?\b/i,
  /^assets?\b/i,
  /^kharcha\b/i,
  /^mal\s*khata\b/i,
  /^dukan\s*kharch\b/i,
  /^ghar\s*kharch\b/i,
  /^loan\b/i,
  /^emi\b/i,
  /^khatabook\b/i,
  /^opening\s*balance\b/i,
  /^closing\b/i,
  /^daily\s*audit\b/i,
  /^verify\b/i,
  /^balance\s*update\b/i,
  /^scanner\s*import\b/i,
  /^bulk\s*import\b/i,
  /^commission\b/i,
  /^money\s*transfer\s*$/i,
  /^account\s*transfer\s*$/i,
  /^self\s*transfer\s*$/i,
  /^direct\s*(?:add|debit|credit)\s*$/i,
  /^walk-in\s*(?:customer|service|portal\s*service)\s*$/i,
  /^general\s*customer\s*$/i,
];

function isInternalOrPlaceholderName(rawName: string, internalAccountNames: string[] = []): boolean {
  const cleaned = rawName.trim().toLowerCase();
  if (!cleaned || cleaned.length < 2) return true;
  if (/^\d+$/.test(cleaned)) return false; // numeric-only treated separately
  if (INTERNAL_NOISE_PATTERNS.some((rx) => rx.test(cleaned))) return true;
  for (const accName of internalAccountNames) {
    const normAcc = accName.trim().toLowerCase();
    if (normAcc && cleaned === normAcc) return true;
  }
  return false;
}

/**
 * Strips raw internal database tags (e.g. [Comm→Vyapar:acc_vyapar_123], [Comm→Cash:acc_...],
 * [Comm!' ...], [KYC:...], [SingleDir:...], [Scanner Auto Credit], raw acc_* IDs)
 * so Customer Register UI and exports show clean human-readable notes only.
 */
export function sanitizeCustomerRegisterNote(raw?: string | null): string {
  if (!raw) return '';
  let text = String(raw);
  text = text
    // Commission DB tags (Unicode arrow, ASCII arrow, corrupted PDF glyph !' or generic Comm tag)
    .replace(/\[Comm(?:→|->|!'|!|:|\s)*[^\]]*\]/gi, '')
    // KYC & SingleDir & ITR & Flow system tags
    .replace(/\[KYC:[^\]]*\]/gi, '')
    .replace(/\[SingleDir:(?:Cr|Dr)\]/gi, '')
    .replace(/\[Scanner Auto Credit\]/gi, '')
    .replace(/\[UPI Transfer Out\]/gi, '')
    .replace(/\[Money Transfer\]/gi, '')
    .replace(/\[Commission:\s*[^\]]*\]/gi, '')
    // Inline raw commission snippets or internal database account IDs
    .replace(/\bCommission:\s*(?:₹|Rs\.?\s*)?[0-9,]+(?:\.[0-9]+)?/gi, '')
    .replace(/\bacc_(?:vyapar_)?\d+(?:_\d+)?\b/gi, '')
    .replace(/\bKYC-\d+\b/gi, '');

  // Clean up dangling separators left behind by stripped tags
  text = text
    .replace(/\s*[—·|]+\s*(?=[—·|]|$)/g, '')
    .replace(/^\s*[—·|,-]+\s*/g, '')
    .replace(/\s*[—·|,-]+\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return text;
}

export function parseQuickCustomerText(input?: string): { name: string; phone: string } {
  const raw = (input || '').trim();
  if (!raw) return { name: '', phone: '' };
  const phoneMatch = raw.match(/(?:\+91[\s-]?)?([6-9]\d{9})/);
  const phone = phoneMatch ? phoneMatch[1] : '';
  const name = raw
    .replace(/(?:\+91[\s-]?)?[6-9]\d{9}/g, '')
    .replace(/[·,|/()-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { name, phone };
}

export function formatIdOrUtrRef(opts: {
  explicitRef?: string;
  aadhaarNumber?: string;
  aadhaarLast4?: string;
  janAadhaarOrAccount?: string;
  pan?: string;
  note?: string;
}): string {
  const explicit = (opts.explicitRef || '').trim();
  if (explicit) return explicit;

  const aadhaarLast4 = deriveAadhaarLast4(opts.aadhaarNumber, opts.aadhaarLast4);
  const parts: string[] = [];
  if (aadhaarLast4) parts.push(`UID XXXX-${aadhaarLast4}`);
  if (opts.janAadhaarOrAccount?.trim()) parts.push(`ID:${opts.janAadhaarOrAccount.trim()}`);
  if (opts.pan?.trim()) parts.push(`PAN:${opts.pan.trim().toUpperCase()}`);
  if (parts.length > 0) return parts.join(' · ');

  const utrMatch = (opts.note || '').match(/(?:utr|ref|rrn|txn)[:#\s-]*([a-z0-9]{6,22})/i);
  if (utrMatch?.[1]) return `UTR:${utrMatch[1].toUpperCase()}`;

  return '';
}

export interface CustomerRegisterEligibilityInput {
  modeOrFlow: EntryMode | 'scanner_credit' | 'upi_debit';
  itrClass?: ItrClass;
  purposeType?: string;
  source?: string;
  note?: string;
  amount: number;
  commission?: number;
  portalOrMode: string;
  staff: StaffMember;
  txId?: number;
  createdAt?: string;
  accounts?: ShopAccount[];
  kycCustomer?: Partial<WalkInCustomer> & { id?: string };
  customerRegisterMeta?: CustomerRegisterDraftMeta;
  quickCustomerText?: string;
}

export interface CustomerRegisterEligibilityResult {
  eligible: boolean;
  reason?: string;
  entry?: CustomerRegisterEntry;
}

export function evaluateCustomerRegisterEligibility(
  input: CustomerRegisterEligibilityInput
): CustomerRegisterEligibilityResult {
  const amt = Number(input.amount || 0);
  if (!amt || amt <= 0) {
    return { eligible: false, reason: 'Invalid non-positive amount' };
  }

  // 1. Reject standalone commission / internal ledger / Vyapar Photocopy adjustments immediately
  const combinedCheckText = `${input.source || ''} ${input.note || ''}`.toLowerCase();
  if (
    input.purposeType === 'commission' ||
    /\b(?:standalone\s*commission|commission\s*only|vyapar\s*comm(?:ission)?\s*only|comm\s*adjustment)\b/i.test(
      combinedCheckText
    ) ||
    /\b(?:vyapar\s*khata|vyapar\s*:|kharcha\s*khata|mal\s*khata|evening\s*(?:register|tally)|photocopy\s*&\s*other)\b/i.test(
      combinedCheckText
    )
  ) {
    return {
      eligible: false,
      reason: 'Standalone commission / Vyapar Khata entry excluded from Customer Register',
    };
  }

  // 2. Strictly allow ONLY AEPS, UPI (scanner_credit / upi_debit), DMT, CREDIT_CARD, or DEBIT_CARD
  //    (plus explicit customer-tagged Khata transfers ONLY when meaningful customer details are provided & not internal noise)
  let serviceType: CustomerRegisterServiceType | null = null;
  if (input.modeOrFlow === 'aeps') serviceType = 'AEPS';
  else if (input.modeOrFlow === 'dmt') serviceType = 'DMT';
  else if (input.modeOrFlow === 'credit_card') serviceType = 'CREDIT_CARD';
  else if (input.modeOrFlow === 'debit_card') serviceType = 'DEBIT_CARD';
  else if (input.modeOrFlow === 'scanner_credit' || input.modeOrFlow === 'upi_debit') {
    serviceType = input.customerRegisterMeta?.serviceType || 'UPI';
  } else if (input.modeOrFlow === 'transfer' && input.customerRegisterMeta) {
    serviceType = input.customerRegisterMeta.serviceType || 'UPI';
  } else {
    return {
      eligible: false,
      reason: 'Internal Debit/Credit/Transfer modes are excluded from Customer Register',
    };
  }

  const quickParsed = parseQuickCustomerText(input.quickCustomerText);
  const kyc = input.kycCustomer;
  const meta = input.customerRegisterMeta;
  const internalAccountNames = (input.accounts || []).map((a) => a.name);

  const cleanDepositor = (meta?.depositorName || '').trim();
  const cleanRequester = (meta?.requesterName || '').trim();
  const cleanTransferReceiver = (meta?.transferReceiverName || '').trim();
  const cleanCashReceiver = (meta?.cashReceiverName || '').trim();
  const cleanCashGiver = (meta?.cashGiverName || '').trim();

  const meaningfulDepositor =
    Boolean(cleanDepositor) && !isInternalOrPlaceholderName(cleanDepositor, internalAccountNames);
  const meaningfulRequester =
    Boolean(cleanRequester) && !isInternalOrPlaceholderName(cleanRequester, internalAccountNames);
  const meaningfulTransferReceiver =
    Boolean(cleanTransferReceiver) &&
    !isInternalOrPlaceholderName(cleanTransferReceiver, internalAccountNames);
  const meaningfulCashReceiver =
    Boolean(cleanCashReceiver) &&
    !isInternalOrPlaceholderName(cleanCashReceiver, internalAccountNames);
  const meaningfulCashGiver =
    Boolean(cleanCashGiver) &&
    !isInternalOrPlaceholderName(cleanCashGiver, internalAccountNames);

  const rawName = (
    meta?.customerName ||
    kyc?.name ||
    quickParsed.name ||
    (meaningfulDepositor ? cleanDepositor : '') ||
    (meaningfulRequester ? cleanRequester : '') ||
    (meaningfulCashReceiver ? cleanCashReceiver : '') ||
    (meaningfulCashGiver ? cleanCashGiver : '') ||
    (meaningfulTransferReceiver ? cleanTransferReceiver : '') ||
    ''
  ).trim();
  const rawPhone = (
    meta?.customerPhone ||
    kyc?.phone ||
    quickParsed.phone ||
    ''
  )
    .replace(/\s+/g, ' ')
    .trim();
  const phoneDigits = rawPhone.replace(/\D/g, '');
  const photo = (meta?.customerPhotoDataUrl || kyc?.photoDataUrl || '').trim();
  const docPhoto = (meta?.docPhotoDataUrl || kyc?.docPhotoDataUrl || '').trim();
  const signature = (meta?.signatureDataUrl || kyc?.signatureDataUrl || '').trim();
  const govDocType = normalizeGovDocType(meta?.govDocType || kyc?.govDocType);
  const govDocLabel = (meta?.govDocLabel || kyc?.govDocLabel || '').trim();
  const idOrRef = formatIdOrUtrRef({
    explicitRef: meta?.idOrRef,
    aadhaarNumber: kyc?.aadhaarNumber,
    aadhaarLast4: kyc?.aadhaarLast4,
    janAadhaarOrAccount: kyc?.janAadhaarOrAccount,
    pan: kyc?.pan,
    note: input.note,
  });

  const meaningfulName =
    Boolean(rawName) && !isInternalOrPlaceholderName(rawName, internalAccountNames);
  const meaningfulPhone = phoneDigits.length >= 4;
  const meaningfulPhoto = photo.startsWith('data:image');
  const meaningfulDocPhoto = docPhoto.startsWith('data:image');
  const meaningfulSignature = signature.startsWith('data:image');
  const meaningfulId = Boolean(idOrRef);
  const meaningfulCrossPerson =
    meaningfulDepositor ||
    meaningfulRequester ||
    meaningfulTransferReceiver ||
    meaningfulCashReceiver ||
    meaningfulCashGiver;
  const hasExplicitCustomerDetails =
    meaningfulName ||
    meaningfulPhone ||
    meaningfulPhoto ||
    meaningfulDocPhoto ||
    meaningfulSignature ||
    meaningfulId ||
    meaningfulCrossPerson;

  // 2. Strictly require explicit customer details so internal shop / Vyapar / Assets / Cash Galla movements never enter
  if (!hasExplicitCustomerDetails) {
    return {
      eligible: false,
      reason: 'Customer details (Name / Mobile / Photo / Signature / Gov ID / Cross-Person) were not provided',
    };
  }

  // 3. Even on UPI Debit, reject pure business/personal expenses (Dukan/Ghar Kharch, Loan EMI) unless explicit customer KYC/photo/mobile attached
  if (
    input.modeOrFlow === 'upi_debit' &&
    (input.itrClass === 'dukan_kharch' ||
      input.itrClass === 'ghar_kharch' ||
      input.itrClass === 'loan_emi') &&
    !meaningfulPhone &&
    !meaningfulPhoto &&
    !meaningfulDocPhoto &&
    !meaningfulSignature &&
    !kyc?.aadhaarLast4 &&
    !kyc?.aadhaarNumber
  ) {
    return {
      eligible: false,
      reason: 'Shop/personal expense without customer details excluded',
    };
  }

  // Reject pure internal Cash Galla <-> UPI Bank money transfer if no customer phone/photo/ID AND name matches bank/galla/internal
  if (
    input.purposeType === 'money_transfer' &&
    !meaningfulName &&
    !meaningfulPhone &&
    !meaningfulPhoto &&
    !meaningfulDocPhoto &&
    !meaningfulSignature &&
    !meaningfulId &&
    !meaningfulCrossPerson
  ) {
    return {
      eligible: false,
      reason: 'Internal Bank-to-Cash transfer excluded',
    };
  }

  const nowIso = input.createdAt || new Date().toISOString();
  const cleanName = meaningfulName
    ? rawName
    : rawPhone
    ? `Customer (${rawPhone})`
    : idOrRef
    ? `Customer (${idOrRef})`
    : 'Walk-In Customer';

  const resolvedGovDocType =
    govDocType || (meaningfulDocPhoto ? 'other' : undefined);

  const cleanNote = sanitizeCustomerRegisterNote(input.note);

  const entry: CustomerRegisterEntry = {
    id: `CREG-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    createdAt: nowIso,
    updatedAt: nowIso,
    serviceType,
    customerName: cleanName,
    customerPhone: rawPhone,
    customerPhotoDataUrl: meaningfulPhoto ? photo : '',
    docPhotoDataUrl: meaningfulDocPhoto ? docPhoto : undefined,
    govDocType: resolvedGovDocType,
    govDocLabel: govDocLabel || undefined,
    signatureDataUrl: meaningfulSignature ? signature : undefined,
    idOrRef: idOrRef || '-',
    amount: Math.abs(amt),
    commission: 0,
    portalOrMode: (input.portalOrMode || serviceType).trim(),
    note: cleanNote || undefined,
    depositorName: cleanDepositor || undefined,
    requesterName: cleanRequester || undefined,
    transferReceiverName: cleanTransferReceiver || undefined,
    cashReceiverName: cleanCashReceiver || undefined,
    cashGiverName: cleanCashGiver || undefined,
    payoutType: meta?.payoutType,
    transferRecipientScope: meta?.transferRecipientScope,
    cardInfo: (meta?.cardInfo || '').trim() || undefined,
    staff: input.staff,
    txId: input.txId,
    kycCustomerId: meta?.kycCustomerId || kyc?.id,
  };

  return { eligible: true, entry };
}

export function toLocalDateKey(isoOrDate: string | Date): string {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) {
    const today = new Date();
    const y = today.getFullYear();
    const m = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getWeekBoundsForDate(anchorDateKey: string): {
  startKey: string;
  endKey: string;
  label: string;
} {
  const parts = anchorDateKey.split('-').map(Number);
  const d =
    parts.length === 3 && parts.every((n) => !Number.isNaN(n))
      ? new Date(parts[0], parts[1] - 1, parts[2])
      : new Date();
  const dayOfWeek = d.getDay(); // 0=Sun .. 6=Sat
  const diffToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() + diffToMon);
  const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
  const startKey = toLocalDateKey(mon);
  const endKey = toLocalDateKey(sun);
  const fmt = (dt: Date) =>
    dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  return {
    startKey,
    endKey,
    label: `Week: ${fmt(mon)} – ${fmt(sun)}`,
  };
}

export interface CustomerRegisterFilterOptions {
  period: CustomerRegisterPeriod;
  dailyDate: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  yearKey: string; // YYYY
  customStart: string; // YYYY-MM-DD
  customEnd: string; // YYYY-MM-DD
  serviceFilter?: 'ALL' | CustomerRegisterServiceType;
  searchQuery?: string;
  sortOrder?: 'desc' | 'asc';
}

export function getPeriodLabelForRegister(opts: CustomerRegisterFilterOptions): string {
  if (opts.period === 'daily') {
    const parts = opts.dailyDate.split('-').map(Number);
    const d =
      parts.length === 3 ? new Date(parts[0], parts[1] - 1, parts[2]) : new Date();
    return `Daily: ${d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })}`;
  }
  if (opts.period === 'weekly') {
    return getWeekBoundsForDate(opts.dailyDate).label;
  }
  if (opts.period === 'monthly') {
    const [y, m] = opts.monthKey.split('-').map(Number);
    if (y && m) {
      return `Monthly: ${new Date(y, m - 1, 1).toLocaleDateString('en-IN', {
        month: 'long',
        year: 'numeric',
      })}`;
    }
    return `Monthly: ${opts.monthKey}`;
  }
  if (opts.period === 'yearly') {
    return `Yearly: ${opts.yearKey}`;
  }
  return `Custom: ${opts.customStart} to ${opts.customEnd}`;
}

export function filterCustomerRegisterEntries(
  entries: CustomerRegisterEntry[],
  opts: CustomerRegisterFilterOptions
): CustomerRegisterEntry[] {
  const weekBounds = opts.period === 'weekly' ? getWeekBoundsForDate(opts.dailyDate) : null;
  const q = (opts.searchQuery || '').trim().toLowerCase();
  const qDigits = q.replace(/\D/g, '');

  const filtered = entries.filter((entry) => {
    const cleanEntryName = (entry.customerName || '').trim().toLowerCase();
    const cleanEntryPortal = (entry.portalOrMode || '').trim().toLowerCase();
    const cleanEntryNote = (entry.note || '').trim().toLowerCase();
    if (
      /^(?:commission(?:\s+only|\s+entry)?|vyapar(?:\s*(?:khata|comm(?:ission)?))?|comm\s*adjustment)$/i.test(
        cleanEntryName
      ) ||
      /(?:^|\b)(?:vyapar\s*comm(?:ission)?|commission\s*(?:only|entry))(?:$|\b)/i.test(cleanEntryPortal) ||
      /^(?:vyapar\s*)?commission(?:\s*(?:only|entry|:)?\s*(?:₹|rs\.?)?\s*[\d,]*)?$/i.test(cleanEntryNote)
    ) {
      return false;
    }

    const dateKey = toLocalDateKey(entry.createdAt);

    if (opts.period === 'daily' && dateKey !== opts.dailyDate) return false;
    if (opts.period === 'weekly' && weekBounds) {
      if (dateKey < weekBounds.startKey || dateKey > weekBounds.endKey) return false;
    }
    if (opts.period === 'monthly' && !dateKey.startsWith(opts.monthKey)) return false;
    if (opts.period === 'yearly' && !dateKey.startsWith(opts.yearKey)) return false;
    if (opts.period === 'custom') {
      if (opts.customStart && dateKey < opts.customStart) return false;
      if (opts.customEnd && dateKey > opts.customEnd) return false;
    }

    if (opts.serviceFilter && opts.serviceFilter !== 'ALL' && entry.serviceType !== opts.serviceFilter) {
      return false;
    }

    if (q) {
      const hay = [
        entry.customerName,
        entry.customerPhone,
        entry.idOrRef,
        entry.portalOrMode,
        entry.serviceType,
        entry.depositorName || '',
        entry.requesterName || '',
        entry.transferReceiverName || '',
        entry.cashReceiverName || '',
        entry.cashGiverName || '',
        entry.cardInfo || '',
        entry.payoutType || '',
        entry.govDocType ? formatGovDocTypeLabel(entry.govDocType, entry.govDocLabel) : '',
        entry.govDocLabel || '',
        entry.signatureDataUrl ? 'signature signed' : '',
        entry.docPhotoDataUrl ? 'gov document attached' : '',
        entry.staff,
        entry.note || '',
        String(entry.amount),
      ]
        .join(' ')
        .toLowerCase();
      const phoneMatch = qDigits.length >= 2 && entry.customerPhone.replace(/\D/g, '').includes(qDigits);
      if (!hay.includes(q) && !phoneMatch) return false;
    }

    return true;
  });

  const dir = opts.sortOrder === 'asc' ? 1 : -1;
  return filtered.sort((a, b) => {
    const at = new Date(a.createdAt).getTime() || 0;
    const bt = new Date(b.createdAt).getTime() || 0;
    return (at - bt) * dir;
  });
}

export interface CustomerRegisterSummary {
  count: number;
  totalAmount: number;
  totalCommission: number;
  aepsCount: number;
  upiCount: number;
  dmtCount: number;
  creditCardCount: number;
  debitCardCount: number;
  photoCount: number;
  signatureCount: number;
  docCount: number;
}

export function summarizeCustomerRegisterEntries(
  entries: CustomerRegisterEntry[]
): CustomerRegisterSummary {
  let totalAmount = 0;
  let totalCommission = 0;
  let aepsCount = 0;
  let upiCount = 0;
  let dmtCount = 0;
  let creditCardCount = 0;
  let debitCardCount = 0;
  let photoCount = 0;
  let signatureCount = 0;
  let docCount = 0;

  for (const e of entries) {
    totalAmount += Number(e.amount || 0);
    totalCommission += Number(e.commission || 0);
    if (e.serviceType === 'AEPS') aepsCount++;
    else if (e.serviceType === 'UPI') upiCount++;
    else if (e.serviceType === 'DMT') dmtCount++;
    else if (e.serviceType === 'CREDIT_CARD') creditCardCount++;
    else if (e.serviceType === 'DEBIT_CARD') debitCardCount++;
    if (e.customerPhotoDataUrl) photoCount++;
    if (e.signatureDataUrl) signatureCount++;
    if (e.docPhotoDataUrl) docCount++;
  }

  return {
    count: entries.length,
    totalAmount,
    totalCommission,
    aepsCount,
    upiCount,
    dmtCount,
    creditCardCount,
    debitCardCount,
    photoCount,
    signatureCount,
    docCount,
  };
}

export function loadDeletedCustomerRegisterIds(): Set<string> {
  try {
    const raw = localStorage.getItem(CUSTOMER_REGISTER_DELETED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

export function markDeletedCustomerRegisterIds(ids: string[]): void {
  if (ids.length === 0) return;
  try {
    const set = loadDeletedCustomerRegisterIds();
    for (const id of ids) set.add(id);
    localStorage.setItem(
      CUSTOMER_REGISTER_DELETED_KEY,
      JSON.stringify(Array.from(set).slice(-300))
    );
  } catch {
    // ignore storage errors
  }
}

export function loadLocalCustomerRegister(): CustomerRegisterEntry[] {
  try {
    const raw = localStorage.getItem(CUSTOMER_REGISTER_LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const deletedSet = loadDeletedCustomerRegisterIds();
    return (parsed as CustomerRegisterEntry[]).filter((item) => item?.id && !deletedSet.has(item.id));
  } catch {
    return [];
  }
}

export function saveLocalCustomerRegister(list: CustomerRegisterEntry[]): void {
  try {
    localStorage.setItem(CUSTOMER_REGISTER_LOCAL_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

export function parseCustomerRegisterAlertRow(row: PendingAlert): CustomerRegisterEntry | null {
  if (
    row.status !== CUSTOMER_REGISTER_VAULT_STATUS &&
    row.source_app !== CUSTOMER_REGISTER_SOURCE_APP
  ) {
    return null;
  }
  try {
    const parsed = JSON.parse(row.raw_text || '{}') as Partial<CustomerRegisterEntry>;
    if (!parsed || typeof parsed !== 'object') return null;
    const svc: CustomerRegisterServiceType =
      parsed.serviceType === 'AEPS' ||
      parsed.serviceType === 'DMT' ||
      parsed.serviceType === 'UPI' ||
      parsed.serviceType === 'CREDIT_CARD' ||
      parsed.serviceType === 'DEBIT_CARD'
        ? parsed.serviceType
        : 'UPI';
    const id = String(parsed.id || row.suggested_to_account || `CREG-SB-${row.id}`);
    return {
      id,
      createdAt: String(parsed.createdAt || row.created_at || new Date().toISOString()),
      updatedAt: parsed.updatedAt ? String(parsed.updatedAt) : undefined,
      serviceType: svc,
      customerName: String(parsed.customerName || 'Walk-In Customer'),
      customerPhone: String(parsed.customerPhone || ''),
      customerPhotoDataUrl: String(parsed.customerPhotoDataUrl || ''),
      docPhotoDataUrl: parsed.docPhotoDataUrl ? String(parsed.docPhotoDataUrl) : undefined,
      govDocType: normalizeGovDocType(parsed.govDocType),
      govDocLabel: parsed.govDocLabel ? String(parsed.govDocLabel) : undefined,
      signatureDataUrl: parsed.signatureDataUrl ? String(parsed.signatureDataUrl) : undefined,
      idOrRef: String(parsed.idOrRef || '-'),
      amount: Math.max(0, Number(parsed.amount ?? row.detected_amount ?? 0)),
      commission: Math.max(0, Number(parsed.commission || 0)),
      portalOrMode: String(parsed.portalOrMode || svc),
      note: sanitizeCustomerRegisterNote(parsed.note ? String(parsed.note) : undefined) || undefined,
      depositorName: parsed.depositorName ? String(parsed.depositorName) : undefined,
      requesterName: parsed.requesterName ? String(parsed.requesterName) : undefined,
      transferReceiverName: parsed.transferReceiverName ? String(parsed.transferReceiverName) : undefined,
      cashReceiverName: parsed.cashReceiverName ? String(parsed.cashReceiverName) : undefined,
      cashGiverName: parsed.cashGiverName ? String(parsed.cashGiverName) : undefined,
      payoutType:
        parsed.payoutType === 'cash_diya' || parsed.payoutType === 'account_transfer'
          ? parsed.payoutType
          : undefined,
      transferRecipientScope:
        parsed.transferRecipientScope === 'same_customer' ||
        parsed.transferRecipientScope === 'other_person'
          ? parsed.transferRecipientScope
          : undefined,
      cardInfo: parsed.cardInfo ? String(parsed.cardInfo) : undefined,
      staff: (parsed.staff as StaffMember) || 'Suraj',
      txId: parsed.txId ? Number(parsed.txId) : undefined,
      kycCustomerId: parsed.kycCustomerId ? String(parsed.kycCustomerId) : undefined,
      supabaseId: row.id,
    };
  } catch {
    return null;
  }
}

export function mergeCustomerRegisterEntries(
  remoteList: CustomerRegisterEntry[],
  localList: CustomerRegisterEntry[],
  deletedIds?: Set<string>
): CustomerRegisterEntry[] {
  const byId = new Map<string, CustomerRegisterEntry>();
  const skip = deletedIds || new Set<string>();

  for (const item of localList) {
    if (!item?.id || skip.has(item.id)) continue;
    const cleanNote = sanitizeCustomerRegisterNote(item.note);
    byId.set(item.id, cleanNote !== (item.note || '') ? { ...item, note: cleanNote || undefined } : item);
  }

  for (const remote of remoteList) {
    if (!remote?.id || skip.has(remote.id)) continue;
    const existing = byId.get(remote.id);
    if (!existing) {
      byId.set(remote.id, remote);
      continue;
    }
    const remoteTs = new Date(remote.updatedAt || remote.createdAt).getTime() || 0;
    const localTs = new Date(existing.updatedAt || existing.createdAt).getTime() || 0;
    if (remoteTs >= localTs) {
      byId.set(remote.id, {
        ...existing,
        ...remote,
        supabaseId: remote.supabaseId || existing.supabaseId,
      });
    } else {
      byId.set(remote.id, {
        ...remote,
        ...existing,
        supabaseId: remote.supabaseId || existing.supabaseId,
      });
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    const bt = new Date(b.createdAt).getTime() || 0;
    const at = new Date(a.createdAt).getTime() || 0;
    return bt - at;
  });
}

export async function upsertCustomerRegisterEntryToSupabase(
  entry: CustomerRegisterEntry
): Promise<CustomerRegisterEntry> {
  const normalized: CustomerRegisterEntry = {
    ...entry,
    updatedAt: new Date().toISOString(),
  };

  const rawPayload = JSON.stringify({
    ...normalized,
    supabaseId: undefined,
  });

  if (normalized.supabaseId) {
    const { data, error } = await supabase
      .from('pending_alerts')
      .update({
        raw_text: rawPayload,
        detected_type: normalized.serviceType,
        detected_amount: normalized.amount,
        suggested_from_account: normalized.portalOrMode || null,
        suggested_to_account: normalized.id,
        status: CUSTOMER_REGISTER_VAULT_STATUS,
      })
      .eq('id', normalized.supabaseId)
      .eq('shop_id', SHOP_ID)
      .select()
      .single();

    if (!error && data) {
      return { ...normalized, supabaseId: (data as PendingAlert).id };
    }
  }

  const { data: existingRows } = await supabase
    .from('pending_alerts')
    .select('id')
    .eq('shop_id', SHOP_ID)
    .eq('status', CUSTOMER_REGISTER_VAULT_STATUS)
    .eq('suggested_to_account', normalized.id)
    .limit(1);

  if (existingRows && existingRows.length > 0) {
    const existingId = (existingRows[0] as { id: number }).id;
    const { data, error } = await supabase
      .from('pending_alerts')
      .update({
        raw_text: rawPayload,
        detected_type: normalized.serviceType,
        detected_amount: normalized.amount,
        suggested_from_account: normalized.portalOrMode || null,
      })
      .eq('id', existingId)
      .eq('shop_id', SHOP_ID)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { ...normalized, supabaseId: (data as PendingAlert | null)?.id || existingId };
  }

  const { data: inserted, error: insErr } = await supabase
    .from('pending_alerts')
    .insert({
      shop_id: SHOP_ID,
      source_app: CUSTOMER_REGISTER_SOURCE_APP,
      raw_text: rawPayload,
      detected_type: normalized.serviceType,
      detected_amount: normalized.amount,
      suggested_from_account: normalized.portalOrMode || null,
      suggested_to_account: normalized.id,
      status: CUSTOMER_REGISTER_VAULT_STATUS,
    })
    .select()
    .single();

  if (insErr) throw new Error(insErr.message);
  return {
    ...normalized,
    supabaseId: (inserted as PendingAlert | null)?.id,
  };
}

export async function deleteCustomerRegisterEntryFromSupabase(
  entry: CustomerRegisterEntry
): Promise<void> {
  markDeletedCustomerRegisterIds([entry.id]);
  if (entry.supabaseId) {
    const { error } = await supabase
      .from('pending_alerts')
      .delete()
      .eq('id', entry.supabaseId)
      .eq('shop_id', SHOP_ID);
    if (error) throw new Error(error.message);
    return;
  }

  const { error } = await supabase
    .from('pending_alerts')
    .delete()
    .eq('shop_id', SHOP_ID)
    .eq('status', CUSTOMER_REGISTER_VAULT_STATUS)
    .eq('suggested_to_account', entry.id);
  if (error) throw new Error(error.message);
}
