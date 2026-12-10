import type { GovDocType, PendingAlert, ShopAccount, WalkInCustomer } from '../types/hisab';
import { SHOP_ID, supabase } from './supabase';
import {
  findMatchingAccount,
  hasDevanagari,
  phoneticNormalize,
  transliterateDevanagariToLatin,
} from './khatabookReconcile';

export const KYC_VAULT_STATUS = 'kyc_vault';
export const KYC_VAULT_SOURCE_APP = 'KYC_VAULT_RECORD';
export const KYC_LOCAL_STORAGE_KEY = 'dhanlaxmi_walkin_customers';

export type KycSearchFieldFilter = 'all' | 'name' | 'mobile' | 'aadhaar' | 'village_other';

export interface KycSearchMatch {
  customer: WalkInCustomer;
  score: number;
  matchedFields: string[];
}

export function deriveAadhaarLast4(aadhaarNumber?: string, fallbackLast4?: string): string {
  const digits = (aadhaarNumber || '').replace(/\D/g, '');
  if (digits.length >= 4) return digits.slice(-4);
  return (fallbackLast4 || '').replace(/\D/g, '').slice(-4);
}

export function formatAadhaarDisplay(customer: Pick<WalkInCustomer, 'aadhaarNumber' | 'aadhaarLast4'>, mask = false): string {
  const digits = (customer.aadhaarNumber || '').replace(/\D/g, '');
  if (digits.length === 12) {
    if (mask) return `XXXX-XXXX-${digits.slice(-4)}`;
    return `${digits.slice(0, 4)} ${digits.slice(4, 8)} ${digits.slice(8, 12)}`;
  }
  const last4 = deriveAadhaarLast4(customer.aadhaarNumber, customer.aadhaarLast4);
  if (last4) return `XXXX-XXXX-${last4}`;
  return '-';
}

export function normalizeGovDocType(val?: string): GovDocType | undefined {
  if (val === 'aadhaar' || val === 'pan' || val === 'other') return val;
  return undefined;
}

export function formatGovDocTypeLabel(govDocType?: GovDocType, govDocLabel?: string): string {
  const custom = (govDocLabel || '').trim();
  if (govDocType === 'aadhaar') return custom ? `Aadhaar (${custom})` : 'Aadhaar';
  if (govDocType === 'pan') return custom ? `PAN (${custom})` : 'PAN';
  if (govDocType === 'other') return custom || 'Other Gov Doc';
  return custom || 'Gov Doc';
}

function normalizeTextForSearch(val: string): string {
  if (!val) return '';
  const trimmed = val.trim();
  const latin = hasDevanagari(trimmed) ? transliterateDevanagariToLatin(trimmed) : trimmed;
  return `${trimmed.toLowerCase()} ${latin.toLowerCase()} ${phoneticNormalize(trimmed)}`.trim();
}

function digitsOnly(val: string): string {
  return (val || '').replace(/\D/g, '');
}

export function searchKycCustomers(
  customers: WalkInCustomer[],
  query: string,
  filter: KycSearchFieldFilter = 'all',
  accounts: ShopAccount[] = []
): KycSearchMatch[] {
  const rawQ = query.trim();
  if (!rawQ) {
    return customers.map((customer) => ({ customer, score: 1, matchedFields: [] }));
  }

  const qLower = rawQ.toLowerCase();
  const qLatin = hasDevanagari(rawQ) ? transliterateDevanagariToLatin(rawQ).toLowerCase() : qLower;
  const qPhonetic = phoneticNormalize(rawQ);
  const qDigits = digitsOnly(rawQ);
  const qTokens = qPhonetic.split(/\s+/).filter(Boolean);

  const accById = new Map<string, ShopAccount>();
  for (const acc of accounts) accById.set(acc.id, acc);

  const results: KycSearchMatch[] = [];

  for (const customer of customers) {
    const matchedFields: string[] = [];
    let score = 0;

    const checkText = (fieldValue: string | undefined, label: string, weight: number) => {
      if (!fieldValue) return;
      const lower = fieldValue.toLowerCase();
      const norm = normalizeTextForSearch(fieldValue);

      if (lower.includes(qLower) || (qLatin && norm.includes(qLatin))) {
        score += weight * 2;
        if (!matchedFields.includes(label)) matchedFields.push(label);
        return;
      }
      if (qPhonetic && norm.includes(qPhonetic)) {
        score += weight * 1.5;
        if (!matchedFields.includes(label)) matchedFields.push(label);
        return;
      }
      if (qTokens.length > 0 && qTokens.every((t) => norm.includes(t))) {
        score += weight;
        if (!matchedFields.includes(label)) matchedFields.push(label);
      }
    };

    if (filter === 'all' || filter === 'name') {
      checkText(customer.name, 'Name', 100);
      checkText(customer.fatherOrHusbandName, 'Father / Husband', 75);
      const linkedAcc = customer.accountId ? accById.get(customer.accountId) : undefined;
      if (linkedAcc) checkText(linkedAcc.name, 'Khata Account', 60);
    }

    if (filter === 'all' || filter === 'mobile') {
      const phoneDigits = digitsOnly(customer.phone);
      if (qDigits.length >= 2 && phoneDigits.includes(qDigits)) {
        score += phoneDigits === qDigits ? 150 : phoneDigits.endsWith(qDigits) ? 130 : 100;
        matchedFields.push('Mobile');
      } else if (customer.phone && customer.phone.toLowerCase().includes(qLower)) {
        score += 90;
        matchedFields.push('Mobile');
      }
    }

    if (filter === 'all' || filter === 'aadhaar') {
      const fullDigits = digitsOnly(customer.aadhaarNumber || '');
      const last4Digits = digitsOnly(customer.aadhaarLast4 || '');
      if (
        qDigits.length >= 2 &&
        ((fullDigits && fullDigits.includes(qDigits)) || (last4Digits && last4Digits.includes(qDigits)))
      ) {
        score += fullDigits === qDigits ? 150 : last4Digits === qDigits ? 130 : 105;
        matchedFields.push('Aadhaar');
      }
    }

    if (filter === 'all' || filter === 'village_other') {
      checkText(customer.villageOrAddress, 'Village / Address', 85);
      checkText(customer.pan, 'PAN', 90);
      checkText(customer.janAadhaarOrAccount, 'Jan Aadhaar / A/c', 90);
      if (qDigits.length >= 3 && digitsOnly(customer.janAadhaarOrAccount || '').includes(qDigits)) {
        score += 95;
        if (!matchedFields.includes('Jan Aadhaar / A/c')) matchedFields.push('Jan Aadhaar / A/c');
      }
      checkText(customer.govDocLabel, 'Gov Document', 50);
      checkText(customer.note, 'Note / Remark', 55);
      checkText(customer.serviceType, 'Service', 40);
      checkText(customer.id, 'KYC ID', 40);
    }

    if (score > 0) {
      results.push({ customer, score, matchedFields });
    }
  }

  return results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const bt = new Date(b.customer.updatedAt || b.customer.createdAt).getTime();
    const at = new Date(a.customer.updatedAt || a.customer.createdAt).getTime();
    return bt - at;
  });
}

export function resolveLinkedKhataAccount(
  customer: WalkInCustomer,
  accounts: ShopAccount[]
): ShopAccount | null {
  if (customer.accountId) {
    const direct = accounts.find((a) => a.id === customer.accountId);
    if (direct) return direct;
  }
  if (customer.name) {
    return findMatchingAccount(customer.name, accounts);
  }
  return null;
}

export function loadLocalKycCustomers(): WalkInCustomer[] {
  try {
    const raw = localStorage.getItem(KYC_LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WalkInCustomer[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalKycCustomers(list: WalkInCustomer[]): void {
  try {
    localStorage.setItem(KYC_LOCAL_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

export function parseKycAlertRow(row: PendingAlert): WalkInCustomer | null {
  if (row.status !== KYC_VAULT_STATUS && row.source_app !== KYC_VAULT_SOURCE_APP) {
    return null;
  }
  try {
    const parsed = JSON.parse(row.raw_text || '{}') as Partial<WalkInCustomer>;
    if (!parsed || typeof parsed !== 'object') return null;
    const id = String(parsed.id || row.suggested_to_account || `KYC-SB-${row.id}`);
    return {
      id,
      name: String(parsed.name || 'Walk-In Customer'),
      phone: String(parsed.phone || ''),
      aadhaarLast4: deriveAadhaarLast4(parsed.aadhaarNumber, parsed.aadhaarLast4),
      aadhaarNumber: parsed.aadhaarNumber ? String(parsed.aadhaarNumber) : undefined,
      fatherOrHusbandName: parsed.fatherOrHusbandName ? String(parsed.fatherOrHusbandName) : undefined,
      villageOrAddress: parsed.villageOrAddress ? String(parsed.villageOrAddress) : undefined,
      pan: String(parsed.pan || ''),
      janAadhaarOrAccount: parsed.janAadhaarOrAccount ? String(parsed.janAadhaarOrAccount) : undefined,
      serviceType: String(parsed.serviceType || 'Walk-In Service'),
      amount: Number(parsed.amount || 0),
      photoDataUrl: String(parsed.photoDataUrl || ''),
      docPhotoDataUrl: parsed.docPhotoDataUrl ? String(parsed.docPhotoDataUrl) : undefined,
      govDocType: normalizeGovDocType(parsed.govDocType),
      govDocLabel: parsed.govDocLabel ? String(parsed.govDocLabel) : undefined,
      signatureDataUrl: parsed.signatureDataUrl ? String(parsed.signatureDataUrl) : undefined,
      note: String(parsed.note || ''),
      staff: (parsed.staff as WalkInCustomer['staff']) || 'Suraj',
      accountId: parsed.accountId || row.suggested_from_account || undefined,
      txId: parsed.txId ? Number(parsed.txId) : undefined,
      supabaseId: row.id,
      createdAt: String(parsed.createdAt || row.created_at || new Date().toISOString()),
      updatedAt: parsed.updatedAt ? String(parsed.updatedAt) : undefined,
    };
  } catch {
    return null;
  }
}

export function mergeKycCustomers(
  remoteList: WalkInCustomer[],
  localList: WalkInCustomer[]
): WalkInCustomer[] {
  const byId = new Map<string, WalkInCustomer>();

  for (const item of localList) {
    if (!item?.id) continue;
    byId.set(item.id, item);
  }

  for (const remote of remoteList) {
    if (!remote?.id) continue;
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
    const bt = new Date(b.updatedAt || b.createdAt).getTime() || 0;
    const at = new Date(a.updatedAt || a.createdAt).getTime() || 0;
    return bt - at;
  });
}

export async function upsertKycCustomerToSupabase(
  customer: WalkInCustomer
): Promise<WalkInCustomer> {
  const normalized: WalkInCustomer = {
    ...customer,
    aadhaarLast4: deriveAadhaarLast4(customer.aadhaarNumber, customer.aadhaarLast4),
    pan: (customer.pan || '').trim().toUpperCase(),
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
        suggested_from_account: normalized.accountId || null,
        suggested_to_account: normalized.id,
        status: KYC_VAULT_STATUS,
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
    .eq('status', KYC_VAULT_STATUS)
    .eq('suggested_to_account', normalized.id)
    .limit(1);

  if (existingRows && existingRows.length > 0) {
    const existingId = (existingRows[0] as { id: number }).id;
    const { data, error } = await supabase
      .from('pending_alerts')
      .update({
        raw_text: rawPayload,
        suggested_from_account: normalized.accountId || null,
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
      source_app: KYC_VAULT_SOURCE_APP,
      raw_text: rawPayload,
      detected_type: 'KYC_PROFILE',
      detected_amount: 0,
      suggested_from_account: normalized.accountId || null,
      suggested_to_account: normalized.id,
      status: KYC_VAULT_STATUS,
    })
    .select()
    .single();

  if (insErr) throw new Error(insErr.message);
  return {
    ...normalized,
    supabaseId: (inserted as PendingAlert | null)?.id,
  };
}

export async function deleteKycCustomerFromSupabase(customer: WalkInCustomer): Promise<void> {
  if (customer.supabaseId) {
    const { error } = await supabase
      .from('pending_alerts')
      .delete()
      .eq('id', customer.supabaseId)
      .eq('shop_id', SHOP_ID);
    if (error) throw new Error(error.message);
    return;
  }

  const { error } = await supabase
    .from('pending_alerts')
    .delete()
    .eq('shop_id', SHOP_ID)
    .eq('status', KYC_VAULT_STATUS)
    .eq('suggested_to_account', customer.id);
  if (error) throw new Error(error.message);
}
