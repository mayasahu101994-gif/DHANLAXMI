import type {
  BalanceCheckpointAccount,
  BalanceHistoryCheckpoint,
  BalanceHistorySource,
  PendingAlert,
  ShopAccount,
  StaffMember,
  StandaloneKhatabookEntry,
} from '../types/hisab';
import { computeBucketTotals } from './accounting';
import { SHOP_ID, supabase } from './supabase';

export const BALANCE_HISTORY_VAULT_STATUS = 'balance_history_vault';
export const BALANCE_HISTORY_VAULT_SOURCE_APP = 'BALANCE_HISTORY_VAULT';
export const BALANCE_HISTORY_STORAGE_KEY = 'dhanlaxmi_balance_history_v1';
export const MAX_BALANCE_CHECKPOINTS = 75;

export function getLocalDateKey(input?: string | Date): string {
  const d =
    input instanceof Date
      ? input
      : input
      ? new Date(input)
      : new Date();
  if (Number.isNaN(d.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function formatCheckpointTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export function formatCheckpointDate(isoOrKey: string): string {
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(isoOrKey)
    ? `${isoOrKey}T12:00:00`
    : isoOrKey;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return isoOrKey;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function haveSameAccountBalances(
  a: BalanceCheckpointAccount[],
  b: BalanceCheckpointAccount[]
): boolean {
  if (a.length !== b.length) return false;
  const mapB = new Map<string, number>();
  for (const item of b) {
    mapB.set(item.id, Number(item.balance || 0));
  }
  for (const item of a) {
    const valB = mapB.get(item.id);
    if (valB === undefined) return false;
    if (Math.abs(Number(item.balance || 0) - valB) >= 0.01) return false;
  }
  return true;
}

export function buildBalanceCheckpoint(params: {
  accounts: ShopAccount[];
  khatabookEntries?: StandaloneKhatabookEntry[];
  actionLabel: string;
  source: BalanceHistorySource;
  staff: StaffMember;
  createdAt?: string;
}): BalanceHistoryCheckpoint {
  const createdAt = params.createdAt || new Date().toISOString();
  const dateKey = getLocalDateKey(createdAt);
  const totals = computeBucketTotals(params.accounts);
  const cashGalla = params.accounts.find((a) =>
    a.name.toLowerCase().includes('cash galla')
  );
  const accountBalances: BalanceCheckpointAccount[] = params.accounts.map((a) => ({
    id: a.id,
    name: a.name,
    category: a.category,
    balance: Number(a.balance || 0),
  }));

  let khatabookTotalDiya: number | undefined;
  let khatabookTotalMila: number | undefined;
  let khatabookCount: number | undefined;
  if (Array.isArray(params.khatabookEntries) && params.khatabookEntries.length > 0) {
    khatabookCount = params.khatabookEntries.length;
    khatabookTotalDiya = params.khatabookEntries
      .filter((e) => e.direction === 'diya')
      .reduce((s, e) => s + Number(e.amount || 0), 0);
    khatabookTotalMila = params.khatabookEntries
      .filter((e) => e.direction === 'mila')
      .reduce((s, e) => s + Number(e.amount || 0), 0);
  }

  return {
    id: `bh_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
    createdAt,
    dateKey,
    actionLabel: params.actionLabel.trim() || 'Balance Snapshot',
    source: params.source,
    staff: params.staff,
    accountBalances,
    bucket1Assets: Number(totals.bucket1Assets || 0),
    bucket2Udhari: Number(totals.bucket2Udhari || 0),
    bucket3Liabilities: Number(totals.bucket3Liabilities || 0),
    netShuddhHisab: Number(totals.netShuddhHisab || 0),
    cashGallaRaw: cashGalla ? Number(cashGalla.balance || 0) : 0,
    khatabookTotalDiya,
    khatabookTotalMila,
    khatabookCount,
  };
}

export function sortAndTrimCheckpoints(
  items: BalanceHistoryCheckpoint[]
): BalanceHistoryCheckpoint[] {
  const byId = new Map<string, BalanceHistoryCheckpoint>();
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || !item.createdAt) continue;
    if (!Array.isArray(item.accountBalances)) continue;
    const prev = byId.get(item.id);
    if (!prev || item.createdAt >= prev.createdAt) {
      byId.set(item.id, {
        ...item,
        dateKey: item.dateKey || getLocalDateKey(item.createdAt),
      });
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, MAX_BALANCE_CHECKPOINTS);
}

export function appendBalanceCheckpoint(
  existing: BalanceHistoryCheckpoint[],
  next: BalanceHistoryCheckpoint,
  opts?: { force?: boolean }
): { list: BalanceHistoryCheckpoint[]; added: boolean } {
  if (next.accountBalances.length === 0) {
    return { list: existing, added: false };
  }
  const latest = existing[0];
  if (!opts?.force && latest) {
    const sameBalances = haveSameAccountBalances(
      latest.accountBalances,
      next.accountBalances
    );
    const diffMs = Math.abs(
      new Date(next.createdAt).getTime() - new Date(latest.createdAt).getTime()
    );
    if (sameBalances && (next.source === 'auto' || diffMs < 15000)) {
      return { list: existing, added: false };
    }
  }
  return {
    list: sortAndTrimCheckpoints([next, ...existing]),
    added: true,
  };
}

export function mergeBalanceCheckpoints(
  remote: BalanceHistoryCheckpoint[],
  local: BalanceHistoryCheckpoint[]
): BalanceHistoryCheckpoint[] {
  return sortAndTrimCheckpoints([...remote, ...local]);
}

export interface CheckpointAccountDiff {
  accountId: string;
  accountName: string;
  category: string;
  currentRaw: number;
  targetRaw: number;
  rawDelta: number;
  changed: boolean;
  existsLive: boolean;
}

export function computeCheckpointDiffForAccounts(
  liveAccounts: ShopAccount[],
  checkpoint: BalanceHistoryCheckpoint,
  focusAccountId?: string | null
): CheckpointAccountDiff[] {
  const liveMap = new Map<string, ShopAccount>();
  for (const a of liveAccounts) liveMap.set(a.id, a);

  const entries = focusAccountId
    ? checkpoint.accountBalances.filter((b) => b.id === focusAccountId)
    : checkpoint.accountBalances;

  return entries.map((snap) => {
    const live = liveMap.get(snap.id);
    const currentRaw = live ? Number(live.balance || 0) : 0;
    const targetRaw = Number(snap.balance || 0);
    const rawDelta = targetRaw - currentRaw;
    return {
      accountId: snap.id,
      accountName: live?.name || snap.name,
      category: live?.category || snap.category,
      currentRaw,
      targetRaw,
      rawDelta,
      changed: Boolean(live) && Math.abs(rawDelta) >= 0.01,
      existsLive: Boolean(live),
    };
  });
}

export function loadLocalBalanceCheckpoints(): BalanceHistoryCheckpoint[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(BALANCE_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return sortAndTrimCheckpoints(parsed as BalanceHistoryCheckpoint[]);
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

export function saveLocalBalanceCheckpoints(
  list: BalanceHistoryCheckpoint[]
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      BALANCE_HISTORY_STORAGE_KEY,
      JSON.stringify(sortAndTrimCheckpoints(list))
    );
  } catch {
    // ignore storage errors
  }
}

export function parseBalanceHistoryVaultRow(
  row: PendingAlert
): BalanceHistoryCheckpoint[] | null {
  if (
    row.status !== BALANCE_HISTORY_VAULT_STATUS &&
    row.source_app !== BALANCE_HISTORY_VAULT_SOURCE_APP
  ) {
    return null;
  }
  try {
    const parsed = JSON.parse(row.raw_text || '{}');
    const arr = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.checkpoints)
      ? parsed.checkpoints
      : null;
    if (!arr) return null;
    return sortAndTrimCheckpoints(arr as BalanceHistoryCheckpoint[]);
  } catch {
    return null;
  }
}

export async function syncBalanceCheckpointsToSupabase(
  checkpoints: BalanceHistoryCheckpoint[]
): Promise<void> {
  const compact = sortAndTrimCheckpoints(checkpoints).slice(0, 45);
  const payload = JSON.stringify({
    checkpoints: compact,
    updatedAt: new Date().toISOString(),
  });

  const { data: existing, error: fetchErr } = await supabase
    .from('pending_alerts')
    .select('id')
    .eq('shop_id', SHOP_ID)
    .eq('status', BALANCE_HISTORY_VAULT_STATUS)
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
      source_app: BALANCE_HISTORY_VAULT_SOURCE_APP,
      raw_text: payload,
      detected_type: 'BALANCE_HISTORY',
      detected_amount: compact.length,
      suggested_from_account: null,
      suggested_to_account: 'balance_history_v1',
      status: BALANCE_HISTORY_VAULT_STATUS,
    });
    if (insErr) throw new Error(insErr.message);
  }
}
