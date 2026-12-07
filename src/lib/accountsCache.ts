import type { ShopAccount, ShopTransaction } from '../types/hisab';
import { SHOP_ID } from './supabase';

export const ACCOUNTS_CACHE_KEY = 'dhanlaxmi_shop_accounts_cache_v1';
export const TRANSACTIONS_CACHE_KEY = 'dhanlaxmi_shop_transactions_cache_v1';

export function sanitizeShopAccount(raw: unknown): ShopAccount | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const rawId = r.id;
  const id =
    typeof rawId === 'string'
      ? rawId.trim()
      : typeof rawId === 'number' && Number.isFinite(rawId)
      ? String(rawId)
      : '';
  if (!id) return null;

  const rawName = typeof r.name === 'string' ? r.name.trim() : '';
  const name = rawName || id || 'Unnamed Account';
  const rawCat = typeof r.category === 'string' ? r.category.trim() : '';
  const category = rawCat || 'Cash';

  const openNum = Number(r.opening ?? 0);
  const opening = Number.isFinite(openNum) ? openNum : 0;

  const balNum = Number(r.balance ?? 0);
  const balance = Number.isFinite(balNum) ? balNum : 0;

  const shopId =
    typeof r.shop_id === 'string' && r.shop_id.trim() ? r.shop_id.trim() : SHOP_ID;

  const mobile =
    typeof r.mobile === 'string' && r.mobile.trim() ? r.mobile.trim() : undefined;

  return {
    id,
    shop_id: shopId,
    name,
    category,
    opening,
    balance,
    ...(mobile ? { mobile } : {}),
  };
}

export function sanitizeShopTransaction(raw: unknown): ShopTransaction | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const idNum = Number(r.id);
  if (!Number.isFinite(idNum) || idNum <= 0) return null;

  const amountNum = Number(r.amount ?? 0);
  const feeNum = Number(r.fee ?? 0);

  return {
    id: idNum,
    shop_id: typeof r.shop_id === 'string' && r.shop_id.trim() ? r.shop_id.trim() : SHOP_ID,
    from_account_id: typeof r.from_account_id === 'string' ? r.from_account_id : String(r.from_account_id ?? ''),
    to_account_id: typeof r.to_account_id === 'string' ? r.to_account_id : String(r.to_account_id ?? ''),
    amount: Number.isFinite(amountNum) ? amountNum : 0,
    fee: Number.isFinite(feeNum) ? feeNum : 0,
    note: typeof r.note === 'string' ? r.note : '',
    staff: typeof r.staff === 'string' && r.staff ? r.staff : 'Suraj',
    source: typeof r.source === 'string' ? r.source : '',
    created_at:
      typeof r.created_at === 'string' && r.created_at
        ? r.created_at
        : new Date().toISOString(),
  };
}

export const ACCOUNTS_CACHE_META_KEY = 'dhanlaxmi_shop_accounts_cache_meta_v1';

export interface AccountsCacheMeta {
  savedAt: string;
  source: 'cloud' | 'local';
  accountCount: number;
}

export function loadLocalAccountsCacheMeta(): AccountsCacheMeta | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(ACCOUNTS_CACHE_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AccountsCacheMeta>;
    if (!parsed || typeof parsed.savedAt !== 'string') return null;
    return {
      savedAt: parsed.savedAt,
      source: parsed.source === 'cloud' ? 'cloud' : 'local',
      accountCount: Number(parsed.accountCount || 0),
    };
  } catch {
    return null;
  }
}

export function saveLocalAccountsCacheMeta(meta: AccountsCacheMeta): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(ACCOUNTS_CACHE_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore
  }
}

export function loadLocalAccountsCache(): ShopAccount[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(ACCOUNTS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeShopAccount).filter((a): a is ShopAccount => Boolean(a));
  } catch {
    return [];
  }
}

export function saveLocalAccountsCache(
  accounts: ShopAccount[],
  source: 'cloud' | 'local' = 'local'
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const clean = accounts.map(sanitizeShopAccount).filter((a): a is ShopAccount => Boolean(a));
    if (clean.length === 0) return;
    window.localStorage.setItem(ACCOUNTS_CACHE_KEY, JSON.stringify(clean));
    saveLocalAccountsCacheMeta({
      savedAt: new Date().toISOString(),
      source,
      accountCount: clean.length,
    });
  } catch {
    // ignore storage quota errors
  }
}

export function overwriteLocalAccountsCache(
  accounts: ShopAccount[],
  source: 'cloud' | 'local' = 'cloud'
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const clean = accounts.map(sanitizeShopAccount).filter((a): a is ShopAccount => Boolean(a));
    window.localStorage.setItem(ACCOUNTS_CACHE_KEY, JSON.stringify(clean));
    saveLocalAccountsCacheMeta({
      savedAt: new Date().toISOString(),
      source,
      accountCount: clean.length,
    });
  } catch {
    // ignore
  }
}

export function loadLocalTransactionsCache(): ShopTransaction[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(TRANSACTIONS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeShopTransaction).filter((t): t is ShopTransaction => Boolean(t));
  } catch {
    return [];
  }
}

export function saveLocalTransactionsCache(txs: ShopTransaction[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const clean = txs
      .slice(0, 1000)
      .map(sanitizeShopTransaction)
      .filter((t): t is ShopTransaction => Boolean(t));
    if (clean.length === 0) return;
    window.localStorage.setItem(TRANSACTIONS_CACHE_KEY, JSON.stringify(clean));
  } catch {
    // ignore
  }
}

export function overwriteLocalTransactionsCache(txs: ShopTransaction[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const clean = txs
      .slice(0, 1000)
      .map(sanitizeShopTransaction)
      .filter((t): t is ShopTransaction => Boolean(t));
    window.localStorage.setItem(TRANSACTIONS_CACHE_KEY, JSON.stringify(clean));
  } catch {
    // ignore
  }
}

/**
 * Safely merges remote Supabase accounts with existing/cached accounts.
 * - Never wipes out existing/cached accounts if remoteAccounts is empty (e.g. failed/offline response).
 * - When remoteAccounts is non-empty, Supabase is authoritative across Mobile & PC so stale cached
 *   accounts deleted on another device are NEVER resurrected on page reload.
 * - Only preserves accounts in `pendingLocalIds` (just created in this session before sync caught up).
 */
export function mergeAccountsSafely(
  remoteAccounts: unknown[],
  existingAccounts: ShopAccount[],
  opts?: {
    deletedIds?: Set<string>;
    knownRemoteIds?: Set<string>;
    pendingLocalIds?: Set<string>;
  }
): ShopAccount[] {
  const deletedIds = opts?.deletedIds;
  const pendingLocalIds = opts?.pendingLocalIds;

  const cleanExisting = (Array.isArray(existingAccounts) ? existingAccounts : [])
    .map(sanitizeShopAccount)
    .filter((a): a is ShopAccount => Boolean(a))
    .filter((a) => !deletedIds?.has(a.id));

  const cleanRemote = (Array.isArray(remoteAccounts) ? remoteAccounts : [])
    .map(sanitizeShopAccount)
    .filter((a): a is ShopAccount => Boolean(a))
    .filter((a) => !deletedIds?.has(a.id));

  // CRITICAL: Never wipe existing accounts when offline/empty remote response!
  if (cleanRemote.length === 0) {
    return cleanExisting;
  }

  const existingById = new Map(cleanExisting.map((a) => [a.id, a]));
  const mergedMap = new Map<string, ShopAccount>();

  // Overlay all live Supabase rows (authoritative cross-device Mobile <-> PC truth)
  for (const acc of cleanRemote) {
    const prev = existingById.get(acc.id);
    mergedMap.set(acc.id, {
      ...acc,
      mobile: acc.mobile || prev?.mobile,
    });
  }

  // Only keep unsynced accounts created in the current in-memory session
  if (pendingLocalIds && pendingLocalIds.size > 0) {
    for (const acc of cleanExisting) {
      if (!mergedMap.has(acc.id) && pendingLocalIds.has(acc.id)) {
        mergedMap.set(acc.id, acc);
      }
    }
  }

  return Array.from(mergedMap.values());
}

export function mergeTransactionsSafely(
  remoteTxs: unknown[],
  existingTxs: ShopTransaction[],
  deletedIds?: Set<number>
): ShopTransaction[] {
  const cleanExisting = (Array.isArray(existingTxs) ? existingTxs : [])
    .map(sanitizeShopTransaction)
    .filter((t): t is ShopTransaction => Boolean(t))
    .filter((t) => !deletedIds?.has(t.id));

  const cleanRemote = (Array.isArray(remoteTxs) ? remoteTxs : [])
    .map(sanitizeShopTransaction)
    .filter((t): t is ShopTransaction => Boolean(t))
    .filter((t) => !deletedIds?.has(t.id));

  if (cleanRemote.length === 0) {
    return cleanExisting;
  }

  return cleanRemote;
}
