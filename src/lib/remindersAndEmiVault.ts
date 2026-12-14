import type {
  MonthlyEmiSchedule,
  PendingAlert,
  UdhariReminderMeta,
} from '../types/hisab';
import { SHOP_ID, supabase } from './supabase';
import { extractMobileDigits } from './accountMetaVault';
import { formatINR } from './accounting';

export const UDHARI_META_VAULT_STATUS = 'udhari_reminders_v1';
export const UDHARI_META_VAULT_SOURCE_APP = 'UDHARI_REMINDERS_VAULT';
export const UDHARI_META_STORAGE_KEY = 'dhanlaxmi_udhari_reminders_v1';

export const MONTHLY_EMI_VAULT_STATUS = 'monthly_emis_v1';
export const MONTHLY_EMI_VAULT_SOURCE_APP = 'MONTHLY_EMIS_VAULT';
export const MONTHLY_EMI_STORAGE_KEY = 'dhanlaxmi_monthly_emis_v1';

export const SHOP_WHATSAPP_SIGNATURE = 'Dhanlaxmi Emitra Aadhar & SBI Bank Sewa Kendra';

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToLocalDate(dateKey: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateKey || '').trim());
  const base = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date();
  base.setDate(base.getDate() + days);
  return getLocalDateKey(base);
}

export function addOneMonthToLocalDate(dateKey: string, preferredDay?: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateKey || '').trim());
  const base = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date();
  const targetDay = Math.max(1, Math.min(31, preferredDay || base.getDate()));
  const nextMonthIdx = base.getMonth() + 1;
  const targetYear = base.getFullYear() + Math.floor(nextMonthIdx / 12);
  const normalizedMonth = ((nextMonthIdx % 12) + 12) % 12;
  const lastDayOfNextMonth = new Date(targetYear, normalizedMonth + 1, 0).getDate();
  const clampedDay = Math.min(targetDay, lastDayOfNextMonth);
  return getLocalDateKey(new Date(targetYear, normalizedMonth, clampedDay));
}

export function formatReadableDate(dateKey?: string): string {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey.trim())) return 'Not Set';
  const [y, m, d] = dateKey.trim().split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export type DueReminderStatus = 'overdue' | 'due_today' | 'due_tomorrow' | 'upcoming' | 'none';

export function getDueReminderStatus(
  dueDate?: string,
  todayKey: string = getLocalDateKey()
): { status: DueReminderStatus; diffDays: number | null; label: string } {
  const clean = (dueDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    return { status: 'none', diffDays: null, label: 'No Date' };
  }
  const [ty, tm, td] = todayKey.split('-').map(Number);
  const [dy, dm, dd] = clean.split('-').map(Number);
  const tMs = new Date(ty, tm - 1, td).getTime();
  const dMs = new Date(dy, dm - 1, dd).getTime();
  const diffDays = Math.round((dMs - tMs) / 86400000);

  if (diffDays < 0) {
    return {
      status: 'overdue',
      diffDays,
      label: `Overdue (${Math.abs(diffDays)}d)`,
    };
  }
  if (diffDays === 0) {
    return { status: 'due_today', diffDays: 0, label: 'Due Today' };
  }
  if (diffDays === 1) {
    return { status: 'due_tomorrow', diffDays: 1, label: 'Due Tomorrow' };
  }
  return { status: 'upcoming', diffDays, label: `In ${diffDays}d` };
}

export function buildUdhariWhatsAppMessage(params: {
  customerName: string;
  pendingAmount: number;
  dueDate?: string;
}): string {
  const name = params.customerName.trim() || 'Grahak Ji';
  const amtText = formatINR(Math.abs(Math.round(params.pendingAmount)));
  const dueText = params.dueDate ? formatReadableDate(params.dueDate) : formatReadableDate(getLocalDateKey());
  return (
    `Namaste ${name} ji,\n` +
    `Aapka *${amtText}* ka Udhari hisab pending hai.\n` +
    `Due Date: *${dueText}*\n\n` +
    `Kripaya samay par payment jama karane ka kasht karein.\n` +
    `Dhanyawad,\n` +
    `*${SHOP_WHATSAPP_SIGNATURE}*`
  );
}

export function buildEmiWhatsAppMessage(params: {
  title: string;
  partyName: string;
  monthlyAmount: number;
  dueDate: string;
  remainingInstallments: number;
}): string {
  const amtText = formatINR(Math.abs(Math.round(params.monthlyAmount)));
  const dueText = formatReadableDate(params.dueDate);
  return (
    `EMI Reminder — *${params.title}*\n` +
    `Party/Financer: ${params.partyName}\n` +
    `Monthly EMI Amount: *${amtText}*\n` +
    `Due Date: *${dueText}*\n` +
    `Remaining Installments: ${params.remainingInstallments}\n\n` +
    `Recorded via *${SHOP_WHATSAPP_SIGNATURE}*`
  );
}

export function buildWhatsAppUrl(mobileRaw: string | undefined, message: string): string | null {
  const digits = extractMobileDigits(mobileRaw || '');
  if (digits.length < 10) return null;
  const phone = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

// =========================================================================
// UDHARI REMINDERS VAULT (Local + Supabase)
// =========================================================================

export function loadLocalUdhariReminders(): Record<string, UdhariReminderMeta> {
  try {
    const raw = localStorage.getItem(UDHARI_META_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, UdhariReminderMeta> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (v && typeof v === 'object') {
        const rec = v as Partial<UdhariReminderMeta>;
        out[k] = {
          accountId: rec.accountId || k,
          dueDate: String(rec.dueDate || ''),
          autoWhatsAppEnabled: Boolean(rec.autoWhatsAppEnabled),
          lastRemindedAt: rec.lastRemindedAt ? String(rec.lastRemindedAt) : undefined,
          note: rec.note ? String(rec.note) : undefined,
          updatedAt: String(rec.updatedAt || new Date().toISOString()),
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveLocalUdhariReminders(map: Record<string, UdhariReminderMeta>): void {
  try {
    localStorage.setItem(UDHARI_META_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function mergeUdhariReminders(
  remote: Record<string, UdhariReminderMeta>,
  local: Record<string, UdhariReminderMeta>
): Record<string, UdhariReminderMeta> {
  const merged: Record<string, UdhariReminderMeta> = { ...local };
  for (const [k, remVal] of Object.entries(remote)) {
    const locVal = merged[k];
    if (!locVal) {
      merged[k] = remVal;
    } else {
      const rTime = new Date(remVal.updatedAt || 0).getTime();
      const lTime = new Date(locVal.updatedAt || 0).getTime();
      merged[k] = rTime >= lTime ? remVal : locVal;
    }
  }
  return merged;
}

export function parseUdhariRemindersVaultRow(
  row: PendingAlert
): Record<string, UdhariReminderMeta> | null {
  if (
    row.status !== UDHARI_META_VAULT_STATUS &&
    row.source_app !== UDHARI_META_VAULT_SOURCE_APP
  ) {
    return null;
  }
  try {
    const parsed = JSON.parse(row.raw_text || '{}');
    const sourceObj =
      parsed && typeof parsed === 'object' && parsed.reminders && typeof parsed.reminders === 'object'
        ? parsed.reminders
        : parsed;
    if (!sourceObj || typeof sourceObj !== 'object' || Array.isArray(sourceObj)) return null;
    const clean: Record<string, UdhariReminderMeta> = {};
    for (const [k, v] of Object.entries(sourceObj as Record<string, unknown>)) {
      if (v && typeof v === 'object') {
        const rec = v as Partial<UdhariReminderMeta>;
        clean[k] = {
          accountId: rec.accountId || k,
          dueDate: String(rec.dueDate || ''),
          autoWhatsAppEnabled: Boolean(rec.autoWhatsAppEnabled),
          lastRemindedAt: rec.lastRemindedAt ? String(rec.lastRemindedAt) : undefined,
          note: rec.note ? String(rec.note) : undefined,
          updatedAt: String(rec.updatedAt || new Date().toISOString()),
        };
      }
    }
    return clean;
  } catch {
    return null;
  }
}

export async function syncUdhariRemindersToSupabase(
  reminders: Record<string, UdhariReminderMeta>
): Promise<void> {
  const payload = JSON.stringify({
    reminders,
    updatedAt: new Date().toISOString(),
  });

  const { data: existing, error: fetchErr } = await supabase
    .from('pending_alerts')
    .select('id')
    .eq('shop_id', SHOP_ID)
    .eq('status', UDHARI_META_VAULT_STATUS)
    .order('id', { ascending: false })
    .limit(1);

  if (fetchErr) throw new Error(fetchErr.message);

  if (existing && existing.length > 0) {
    const id = (existing[0] as { id: number }).id;
    const { error: updErr } = await supabase
      .from('pending_alerts')
      .update({ raw_text: payload })
      .eq('id', id)
      .eq('shop_id', SHOP_ID);
    if (updErr) throw new Error(updErr.message);
  } else {
    const { error: insErr } = await supabase.from('pending_alerts').insert({
      shop_id: SHOP_ID,
      source_app: UDHARI_META_VAULT_SOURCE_APP,
      raw_text: payload,
      detected_type: 'UDHARI_REMINDERS',
      detected_amount: 0,
      suggested_from_account: null,
      suggested_to_account: 'udhari_reminders_v1',
      status: UDHARI_META_VAULT_STATUS,
    });
    if (insErr) throw new Error(insErr.message);
  }
}

// =========================================================================
// MONTHLY EMIS VAULT (Local + Supabase)
// =========================================================================

function sanitizeEmiSchedule(raw: unknown): MonthlyEmiSchedule | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<MonthlyEmiSchedule>;
  if (!r.id || !r.title) return null;
  return {
    id: String(r.id),
    title: String(r.title),
    partyName: String(r.partyName || r.title),
    mobile: r.mobile ? String(r.mobile) : undefined,
    linkedLoanAccountId: r.linkedLoanAccountId ? String(r.linkedLoanAccountId) : undefined,
    monthlyAmount: Math.max(0, Number(r.monthlyAmount || 0)),
    dueDate: String(r.dueDate || getLocalDateKey()),
    dueDayOfMonth: Math.max(1, Math.min(31, Number(r.dueDayOfMonth || 1))),
    totalInstallments: Math.max(1, Number(r.totalInstallments || 12)),
    paidInstallments: Math.max(0, Number(r.paidInstallments || 0)),
    autoWhatsAppReminder: r.autoWhatsAppReminder !== false,
    reminderNote: r.reminderNote ? String(r.reminderNote) : undefined,
    lastPaidAt: r.lastPaidAt ? String(r.lastPaidAt) : undefined,
    lastPaidFromAccountId: r.lastPaidFromAccountId ? String(r.lastPaidFromAccountId) : undefined,
    lastRemindedAt: r.lastRemindedAt ? String(r.lastRemindedAt) : undefined,
    createdAt: String(r.createdAt || new Date().toISOString()),
    updatedAt: String(r.updatedAt || new Date().toISOString()),
  };
}

export function loadLocalMonthlyEmis(): MonthlyEmiSchedule[] {
  try {
    const raw = localStorage.getItem(MONTHLY_EMI_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeEmiSchedule).filter((x): x is MonthlyEmiSchedule => Boolean(x));
  } catch {
    return [];
  }
}

export function saveLocalMonthlyEmis(list: MonthlyEmiSchedule[]): void {
  try {
    localStorage.setItem(MONTHLY_EMI_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

export function mergeMonthlyEmis(
  remote: MonthlyEmiSchedule[],
  local: MonthlyEmiSchedule[],
  deletedIds?: Set<string>
): MonthlyEmiSchedule[] {
  const byId = new Map<string, MonthlyEmiSchedule>();
  for (const item of local) {
    if (deletedIds?.has(item.id)) continue;
    byId.set(item.id, item);
  }
  for (const item of remote) {
    if (deletedIds?.has(item.id)) continue;
    const prev = byId.get(item.id);
    if (!prev) {
      byId.set(item.id, item);
    } else {
      const rTs = new Date(item.updatedAt || item.createdAt).getTime();
      const lTs = new Date(prev.updatedAt || prev.createdAt).getTime();
      byId.set(item.id, rTs >= lTs ? item : prev);
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export function parseMonthlyEmisVaultRow(row: PendingAlert): MonthlyEmiSchedule[] | null {
  if (
    row.status !== MONTHLY_EMI_VAULT_STATUS &&
    row.source_app !== MONTHLY_EMI_VAULT_SOURCE_APP
  ) {
    return null;
  }
  try {
    const parsed = JSON.parse(row.raw_text || '{}');
    const arr = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray(parsed.emis)
      ? parsed.emis
      : null;
    if (!arr) return null;
    return (arr as unknown[])
      .map(sanitizeEmiSchedule)
      .filter((x: MonthlyEmiSchedule | null): x is MonthlyEmiSchedule => Boolean(x));
  } catch {
    return null;
  }
}

export async function syncMonthlyEmisToSupabase(emis: MonthlyEmiSchedule[]): Promise<void> {
  const payload = JSON.stringify({
    emis,
    updatedAt: new Date().toISOString(),
  });

  const { data: existing, error: fetchErr } = await supabase
    .from('pending_alerts')
    .select('id')
    .eq('shop_id', SHOP_ID)
    .eq('status', MONTHLY_EMI_VAULT_STATUS)
    .order('id', { ascending: false })
    .limit(1);

  if (fetchErr) throw new Error(fetchErr.message);

  if (existing && existing.length > 0) {
    const id = (existing[0] as { id: number }).id;
    const { error: updErr } = await supabase
      .from('pending_alerts')
      .update({ raw_text: payload })
      .eq('id', id)
      .eq('shop_id', SHOP_ID);
    if (updErr) throw new Error(updErr.message);
  } else {
    const { error: insErr } = await supabase.from('pending_alerts').insert({
      shop_id: SHOP_ID,
      source_app: MONTHLY_EMI_VAULT_SOURCE_APP,
      raw_text: payload,
      detected_type: 'MONTHLY_EMIS',
      detected_amount: 0,
      suggested_from_account: null,
      suggested_to_account: 'monthly_emis_v1',
      status: MONTHLY_EMI_VAULT_STATUS,
    });
    if (insErr) throw new Error(insErr.message);
  }
}
