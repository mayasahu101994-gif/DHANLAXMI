import type {
  KhatabookAccountMode,
  KhatabookAccountModeRecord,
  PendingAlert,
  StandaloneKhatabookEntry,
} from '../types/hisab';
import { SHOP_ID, supabase } from './supabase';

export const KHATABOOK_VAULT_STATUS = 'khatabook_vault';
export const KHATABOOK_VAULT_SOURCE_APP = 'KHATABOOK_VAULT_ENTRY';
export const KHATABOOK_LOCAL_STORAGE_KEY = 'dhanlaxmi_standalone_khatabook_v1';

export const KHATABOOK_MODES_VAULT_STATUS = 'khatabook_modes_vault';
export const KHATABOOK_MODES_VAULT_SOURCE_APP = 'KHATABOOK_MODES_VAULT';
export const KHATABOOK_MODES_STORAGE_KEY = 'dhanlaxmi_khatabook_modes_v1';

export function loadLocalKhatabookEntries(): StandaloneKhatabookEntry[] {
  try {
    const raw = localStorage.getItem(KHATABOOK_LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StandaloneKhatabookEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalKhatabookEntries(list: StandaloneKhatabookEntry[]): void {
  try {
    localStorage.setItem(KHATABOOK_LOCAL_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

export function parseKhatabookAlertRow(row: PendingAlert): StandaloneKhatabookEntry | null {
  if (row.status !== KHATABOOK_VAULT_STATUS && row.source_app !== KHATABOOK_VAULT_SOURCE_APP) {
    return null;
  }
  try {
    const parsed = JSON.parse(row.raw_text || '{}') as Partial<StandaloneKhatabookEntry>;
    if (!parsed || typeof parsed !== 'object') return null;
    const id = String(parsed.id || row.suggested_to_account || `KB-SB-${row.id}`);
    return {
      id,
      partyName: String(parsed.partyName || 'Khatabook Party'),
      phone: parsed.phone ? String(parsed.phone) : undefined,
      amount: Math.max(0, Number(parsed.amount || row.detected_amount || 0)),
      direction: parsed.direction === 'mila' ? 'mila' : 'diya',
      date: String(parsed.date || (row.created_at || new Date().toISOString()).slice(0, 10)),
      note: String(parsed.note || ''),
      staff: (parsed.staff as StandaloneKhatabookEntry['staff']) || 'Suraj',
      pushedToMain: parsed.pushedToMain || null,
      supabaseId: row.id,
      createdAt: String(parsed.createdAt || row.created_at || new Date().toISOString()),
      updatedAt: parsed.updatedAt ? String(parsed.updatedAt) : undefined,
    };
  } catch {
    return null;
  }
}

export function mergeKhatabookEntries(
  remoteList: StandaloneKhatabookEntry[],
  localList: StandaloneKhatabookEntry[]
): StandaloneKhatabookEntry[] {
  const byId = new Map<string, StandaloneKhatabookEntry>();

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

export async function upsertKhatabookEntryToSupabase(
  entry: StandaloneKhatabookEntry
): Promise<StandaloneKhatabookEntry> {
  const normalized: StandaloneKhatabookEntry = {
    ...entry,
    partyName: entry.partyName.trim() || 'Khatabook Party',
    phone: entry.phone?.trim() || undefined,
    amount: Math.max(0, Number(entry.amount || 0)),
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
        detected_amount: normalized.amount,
        suggested_from_account: normalized.partyName,
        suggested_to_account: normalized.id,
        status: KHATABOOK_VAULT_STATUS,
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
    .eq('status', KHATABOOK_VAULT_STATUS)
    .eq('suggested_to_account', normalized.id)
    .limit(1);

  if (existingRows && existingRows.length > 0) {
    const existingId = (existingRows[0] as { id: number }).id;
    const { data, error } = await supabase
      .from('pending_alerts')
      .update({
        raw_text: rawPayload,
        detected_amount: normalized.amount,
        suggested_from_account: normalized.partyName,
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
      source_app: KHATABOOK_VAULT_SOURCE_APP,
      raw_text: rawPayload,
      detected_type: normalized.direction === 'mila' ? 'KHATABOOK_MILA' : 'KHATABOOK_DIYA',
      detected_amount: normalized.amount,
      suggested_from_account: normalized.partyName,
      suggested_to_account: normalized.id,
      status: KHATABOOK_VAULT_STATUS,
    })
    .select()
    .single();

  if (insErr) throw new Error(insErr.message);
  return {
    ...normalized,
    supabaseId: (inserted as PendingAlert | null)?.id,
  };
}

export async function deleteKhatabookEntryFromSupabase(
  entry: StandaloneKhatabookEntry
): Promise<void> {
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
    .eq('status', KHATABOOK_VAULT_STATUS)
    .eq('suggested_to_account', entry.id);
  if (error) throw new Error(error.message);
}

export async function deleteKhatabookEntriesBatchFromSupabase(
  entries: StandaloneKhatabookEntry[]
): Promise<void> {
  if (!entries || entries.length === 0) return;

  const supabaseIds = Array.from(
    new Set(entries.map((e) => e.supabaseId).filter((id): id is number => Number.isFinite(id)))
  );
  const entryIds = Array.from(
    new Set(entries.map((e) => e.id).filter((id): id is string => Boolean(id)))
  );

  for (let i = 0; i < supabaseIds.length; i += 100) {
    const chunk = supabaseIds.slice(i, i + 100);
    const { error } = await supabase
      .from('pending_alerts')
      .delete()
      .in('id', chunk)
      .eq('shop_id', SHOP_ID);
    if (error) throw new Error(error.message);
  }

  for (let i = 0; i < entryIds.length; i += 100) {
    const chunk = entryIds.slice(i, i + 100);
    const { error } = await supabase
      .from('pending_alerts')
      .delete()
      .eq('shop_id', SHOP_ID)
      .eq('status', KHATABOOK_VAULT_STATUS)
      .in('suggested_to_account', chunk);
    if (error) throw new Error(error.message);
  }
}

export interface StandaloneKhatabookPartySummary {
  partyKey: string;
  partyName: string;
  phone?: string;
  totalDiya: number;
  totalMila: number;
  netDiyaMinusMila: number;
  entryCount: number;
  pushedCount: number;
  lastDate: string;
}

export function computeStandaloneKhatabookParties(
  entries: StandaloneKhatabookEntry[]
): {
  parties: StandaloneKhatabookPartySummary[];
  totalDiya: number;
  totalMila: number;
  netBalance: number;
  pushedCount: number;
} {
  const byParty = new Map<string, StandaloneKhatabookPartySummary>();
  let totalDiya = 0;
  let totalMila = 0;
  let pushedCount = 0;

  for (const entry of entries) {
    const amt = Math.max(0, Number(entry.amount || 0));
    const key = (entry.partyName || 'Unknown Party').trim().toLowerCase();
    const existing = byParty.get(key) || {
      partyKey: key,
      partyName: entry.partyName.trim() || 'Unknown Party',
      phone: entry.phone,
      totalDiya: 0,
      totalMila: 0,
      netDiyaMinusMila: 0,
      entryCount: 0,
      pushedCount: 0,
      lastDate: entry.date,
    };

    if (entry.direction === 'mila') {
      existing.totalMila += amt;
      totalMila += amt;
    } else {
      existing.totalDiya += amt;
      totalDiya += amt;
    }
    existing.netDiyaMinusMila = existing.totalDiya - existing.totalMila;
    existing.entryCount += 1;
    if (entry.pushedToMain && entry.pushedToMain.option !== 'view_only') {
      existing.pushedCount += 1;
      pushedCount += 1;
    }
    if (!existing.phone && entry.phone) existing.phone = entry.phone;
    if (entry.date > existing.lastDate) existing.lastDate = entry.date;

    byParty.set(key, existing);
  }

  const parties = Array.from(byParty.values()).sort((a, b) => {
    const absDiff = Math.abs(b.netDiyaMinusMila) - Math.abs(a.netDiyaMinusMila);
    if (Math.abs(absDiff) > 0.01) return absDiff;
    return b.lastDate.localeCompare(a.lastDate);
  });

  return {
    parties,
    totalDiya,
    totalMila,
    netBalance: totalDiya - totalMila,
    pushedCount,
  };
}

export function normalizeKhatabookPartyKey(partyName: string): string {
  return (partyName || '').trim().toLowerCase();
}

export function resolveKhatabookAccountMode(
  partyNameOrKey: string,
  modesMap: Record<string, KhatabookAccountModeRecord>
): KhatabookAccountMode {
  const key = normalizeKhatabookPartyKey(partyNameOrKey);
  if (!key) return 'viewOnly';
  const rec = modesMap[key];
  return rec?.mode === 'transaction' ? 'transaction' : 'viewOnly';
}

function sanitizeModesRecord(raw: unknown): Record<string, KhatabookAccountModeRecord> {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const source =
    obj.modes && typeof obj.modes === 'object'
      ? (obj.modes as Record<string, unknown>)
      : obj;
  const clean: Record<string, KhatabookAccountModeRecord> = {};
  for (const [k, v] of Object.entries(source)) {
    const key = normalizeKhatabookPartyKey(k);
    if (!key || !v || typeof v !== 'object') continue;
    const item = v as Partial<KhatabookAccountModeRecord>;
    const mode: KhatabookAccountMode =
      item.mode === 'transaction' ? 'transaction' : 'viewOnly';
    const updatedAt =
      typeof item.updatedAt === 'string' && item.updatedAt
        ? item.updatedAt
        : new Date(0).toISOString();
    clean[key] = { mode, updatedAt };
  }
  return clean;
}

export function loadLocalKhatabookAccountModes(): Record<string, KhatabookAccountModeRecord> {
  try {
    const raw = localStorage.getItem(KHATABOOK_MODES_STORAGE_KEY);
    if (!raw) return {};
    return sanitizeModesRecord(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveLocalKhatabookAccountModes(
  modes: Record<string, KhatabookAccountModeRecord>
): void {
  try {
    localStorage.setItem(
      KHATABOOK_MODES_STORAGE_KEY,
      JSON.stringify({ modes })
    );
  } catch {
    // ignore storage errors
  }
}

export function parseKhatabookModesAlertRow(
  row: PendingAlert
): Record<string, KhatabookAccountModeRecord> | null {
  if (
    row.status !== KHATABOOK_MODES_VAULT_STATUS &&
    row.source_app !== KHATABOOK_MODES_VAULT_SOURCE_APP
  ) {
    return null;
  }
  try {
    return sanitizeModesRecord(JSON.parse(row.raw_text || '{}'));
  } catch {
    return null;
  }
}

export function mergeKhatabookAccountModes(
  remoteMap: Record<string, KhatabookAccountModeRecord>,
  localMap: Record<string, KhatabookAccountModeRecord>
): Record<string, KhatabookAccountModeRecord> {
  const merged: Record<string, KhatabookAccountModeRecord> = { ...localMap };
  for (const [key, remoteRec] of Object.entries(remoteMap)) {
    const existing = merged[key];
    if (!existing) {
      merged[key] = remoteRec;
      continue;
    }
    const remoteTs = new Date(remoteRec.updatedAt).getTime() || 0;
    const localTs = new Date(existing.updatedAt).getTime() || 0;
    if (remoteTs >= localTs) {
      merged[key] = remoteRec;
    }
  }
  return merged;
}

export async function syncKhatabookAccountModesToSupabase(
  modesMap: Record<string, KhatabookAccountModeRecord>
): Promise<void> {
  const payload = JSON.stringify({ modes: modesMap });
  const { data: existing, error: fetchErr } = await supabase
    .from('pending_alerts')
    .select('id')
    .eq('shop_id', SHOP_ID)
    .eq('status', KHATABOOK_MODES_VAULT_STATUS)
    .order('id', { ascending: false })
    .limit(1);

  if (fetchErr) throw new Error(fetchErr.message);

  if (existing && existing.length > 0) {
    const { error: updErr } = await supabase
      .from('pending_alerts')
      .update({
        raw_text: payload,
        detected_amount: Object.keys(modesMap).length,
      })
      .eq('id', (existing[0] as { id: number }).id)
      .eq('shop_id', SHOP_ID);
    if (updErr) throw new Error(updErr.message);
    return;
  }

  const { error: insErr } = await supabase.from('pending_alerts').insert({
    shop_id: SHOP_ID,
    source_app: KHATABOOK_MODES_VAULT_SOURCE_APP,
    raw_text: payload,
    detected_type: 'KHATABOOK_MODES_VAULT',
    detected_amount: Object.keys(modesMap).length,
    suggested_from_account: 'Khatabook Modes Vault',
    suggested_to_account: 'viewOnly_transaction',
    status: KHATABOOK_MODES_VAULT_STATUS,
  });
  if (insErr) throw new Error(insErr.message);
}
