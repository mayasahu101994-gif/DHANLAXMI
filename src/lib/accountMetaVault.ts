import type { PendingAlert } from '../types/hisab';
import { SHOP_ID, supabase } from './supabase';

export const ACCOUNT_META_VAULT_STATUS = 'account_meta_vault';
export const ACCOUNT_META_VAULT_SOURCE_APP = 'ACCOUNT_META_VAULT';
export const ACCOUNT_META_STORAGE_KEY = 'dhanlaxmi_account_mobiles_v1';

export function normalizeMobileNumber(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  let digits = trimmed.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits || trimmed;
}

export function extractMobileDigits(raw: string): string {
  let digits = (raw || '').replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits;
}

export function loadLocalAccountMobiles(): Record<string, string> {
  try {
    const raw = localStorage.getItem(ACCOUNT_META_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === 'string' && v.trim()) {
          clean[k] = v.trim();
        }
      }
      return clean;
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

export function saveLocalAccountMobiles(map: Record<string, string>): void {
  try {
    localStorage.setItem(ACCOUNT_META_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function parseAccountMetaVaultRow(row: PendingAlert): Record<string, string> | null {
  if (
    row.status !== ACCOUNT_META_VAULT_STATUS &&
    row.source_app !== ACCOUNT_META_VAULT_SOURCE_APP
  ) {
    return null;
  }
  try {
    const parsed = JSON.parse(row.raw_text || '{}');
    const sourceObj =
      parsed && typeof parsed === 'object' && parsed.mobiles && typeof parsed.mobiles === 'object'
        ? parsed.mobiles
        : parsed;
    if (!sourceObj || typeof sourceObj !== 'object' || Array.isArray(sourceObj)) {
      return null;
    }
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(sourceObj as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) {
        clean[k] = v.trim();
      }
    }
    return clean;
  } catch {
    return null;
  }
}

export async function syncAccountMobilesToSupabase(
  mobiles: Record<string, string>
): Promise<void> {
  const compact: Record<string, string> = {};
  for (const [k, v] of Object.entries(mobiles)) {
    const val = (v || '').trim();
    if (val) compact[k] = val;
  }

  const payload = JSON.stringify({
    mobiles: compact,
    updatedAt: new Date().toISOString(),
  });

  const { data: existing, error: fetchErr } = await supabase
    .from('pending_alerts')
    .select('id')
    .eq('shop_id', SHOP_ID)
    .eq('status', ACCOUNT_META_VAULT_STATUS)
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
      source_app: ACCOUNT_META_VAULT_SOURCE_APP,
      raw_text: payload,
      detected_type: 'ACCOUNT_META',
      detected_amount: 0,
      suggested_from_account: null,
      suggested_to_account: 'account_mobiles_v1',
      status: ACCOUNT_META_VAULT_STATUS,
    });
    if (insErr) throw new Error(insErr.message);
  }
}
