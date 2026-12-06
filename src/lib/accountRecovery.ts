import type {
  BalanceHistoryCheckpoint,
  ShopAccount,
  ShopTransaction,
} from '../types/hisab';
import { getTransactionRawDeltas } from './accounting';

export const ACCOUNTS_BACKUP_RING_KEY = 'dhanlaxmi_accounts_backup_ring_v1';
const MAX_BACKUP_RING = 15;

export interface AccountsBackupSnapshot {
  savedAt: string;
  label: string;
  accounts: ShopAccount[];
}

export interface RecoverableMissingAccount {
  id: string;
  name: string;
  category: string;
  suggestedBalance: number;
  source: 'checkpoint' | 'local_cache' | 'transactions';
  sourceDetail: string;
  txIdsToUnmerge: number[];
}

export function loadAccountsBackupRing(): AccountsBackupSnapshot[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(ACCOUNTS_BACKUP_RING_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is AccountsBackupSnapshot =>
        Boolean(x && typeof x.savedAt === 'string' && Array.isArray(x.accounts) && x.accounts.length > 0)
    );
  } catch {
    return [];
  }
}

export function saveAccountsBackupSnapshot(
  accounts: ShopAccount[],
  label = 'Auto Backup'
): void {
  if (typeof localStorage === 'undefined' || !Array.isArray(accounts) || accounts.length === 0) {
    return;
  }
  try {
    const existing = loadAccountsBackupRing();
    const latest = existing[0];
    // Skip duplicate identical count+sum backup within 20 seconds
    if (latest) {
      const sameLen = latest.accounts.length === accounts.length;
      const sumLatest = latest.accounts.reduce((s, a) => s + Number(a.balance || 0), 0);
      const sumCurr = accounts.reduce((s, a) => s + Number(a.balance || 0), 0);
      const diffMs = Date.now() - new Date(latest.savedAt).getTime();
      if (sameLen && Math.abs(sumLatest - sumCurr) < 0.01 && diffMs < 20000) {
        return;
      }
    }
    const next: AccountsBackupSnapshot[] = [
      {
        savedAt: new Date().toISOString(),
        label,
        accounts: accounts.map((a) => ({ ...a })),
      },
      ...existing,
    ].slice(0, MAX_BACKUP_RING);
    localStorage.setItem(ACCOUNTS_BACKUP_RING_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
}

export function inferCategoryFromAccountNameAndTxs(
  name: string,
  txs: ShopTransaction[]
): string {
  const low = name.trim().toLowerCase();
  if (
    low.includes('cash galla') ||
    low.includes('नकद गल्ला') ||
    low.includes('cash ghar') ||
    low === 'cash'
  ) {
    return 'Cash';
  }
  if (
    low.includes('sbi bank') ||
    low.includes('main upi') ||
    low.includes('bank') ||
    low.includes('pnb fd') ||
    low.includes('upi bank')
  ) {
    return 'Bank';
  }
  if (
    low.includes('credit card') ||
    low.includes('hdfc card') ||
    low.includes('sbi card') ||
    low.includes('bharat pay') ||
    low.includes('bharatpe')
  ) {
    return 'Credit Card';
  }
  if (
    low.includes('gold loan') ||
    low.includes('loan') ||
    low.includes('financer') ||
    low.includes('bhanwarji') ||
    low.includes('seeta devi') ||
    low.includes('nishant') ||
    low.includes('हिताची') ||
    low.includes('hitachi') ||
    low.includes('khet') ||
    low.includes('ghisu') ||
    low.includes('nixita') ||
    low.includes('aadhar center')
  ) {
    return 'Loan';
  }
  if (
    low.includes('portal') ||
    low.includes('e-mitra') ||
    low.includes('emitra') ||
    low.includes('mobisafar') ||
    low.includes('digipay') ||
    low.includes('paypoint') ||
    low.includes('rapipay') ||
    low.includes('axis bc') ||
    low.includes('a2z') ||
    low.includes('dighikhata') ||
    low.includes('digikhata') ||
    low.includes('airtel') ||
    low.includes('stamp') ||
    low.includes('pay rupya')
  ) {
    return 'Portal';
  }

  // Fallback by transaction direction: mostly Credit/Loan vs Udhari
  const netDelta = txs.reduce((s, t) => {
    const d = getTransactionRawDeltas(t);
    return s + (d[t.from_account_id] || 0);
  }, 0);
  if (netDelta > 50000) return 'Loan';
  return 'Udhari';
}

function slugAccountId(name: string): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  return clean ? `acc_rec_${clean}` : `acc_rec_${Date.now()}`;
}

export function discoverRecoverableMissingAccounts(params: {
  liveAccounts: ShopAccount[];
  transactions: ShopTransaction[];
  checkpoints: BalanceHistoryCheckpoint[];
  backupSnapshots?: AccountsBackupSnapshot[];
}): RecoverableMissingAccount[] {
  const { liveAccounts, transactions, checkpoints, backupSnapshots = [] } = params;

  const liveById = new Map<string, ShopAccount>();
  const liveByName = new Map<string, ShopAccount>();
  for (const a of liveAccounts) {
    liveById.set(a.id, a);
    liveByName.set(a.name.trim().toLowerCase(), a);
  }

  const found = new Map<string, RecoverableMissingAccount>();

  // 1. Scan Balance History Checkpoints (most accurate historical balances & categories)
  for (const cp of checkpoints) {
    for (const snap of cp.accountBalances || []) {
      const normName = snap.name.trim().toLowerCase();
      if (!normName || liveById.has(snap.id) || liveByName.has(normName)) continue;
      if (!found.has(normName)) {
        found.set(normName, {
          id: snap.id,
          name: snap.name,
          category: snap.category || 'Cash',
          suggestedBalance: Number(snap.balance || 0),
          source: 'checkpoint',
          sourceDetail: `Snapshot: ${cp.actionLabel} (${cp.dateKey})`,
          txIdsToUnmerge: [],
        });
      }
    }
  }

  // 2. Scan Local Backup Ring Snapshots
  for (const snapGroup of backupSnapshots) {
    for (const acc of snapGroup.accounts || []) {
      const normName = acc.name.trim().toLowerCase();
      if (!normName || liveById.has(acc.id) || liveByName.has(normName)) continue;
      if (!found.has(normName)) {
        found.set(normName, {
          id: acc.id,
          name: acc.name,
          category: acc.category || 'Cash',
          suggestedBalance: Number(acc.balance || 0),
          source: 'local_cache',
          sourceDetail: `Local Backup (${snapGroup.savedAt.slice(0, 10)})`,
          txIdsToUnmerge: [],
        });
      }
    }
  }

  // 3. Scan Transactions for merged/deleted accounts and unmerged/orphan references
  const orderedTxs = [...transactions].sort((a, b) => a.id - b.id);
  const txByParty = new Map<
    string,
    {
      displayName: string;
      explicitId?: string;
      txs: ShopTransaction[];
      txIdsToUnmerge: number[];
      lastExplicitBal?: number;
      rawDeltaSum: number;
    }
  >();

  for (const t of orderedTxs) {
    const note = t.note || '';
    const mergeMatch = note.match(/^\[Merged from:\s*([^\]]+)\]/i);
    let partyName: string | null = null;
    let explicitId: string | undefined;
    let needsUnmerge = false;

    if (mergeMatch) {
      const rawTag = mergeMatch[1].trim();
      // Skip temp PDF import IDs like acc_179...
      if (/^acc_\d{10,}/i.test(rawTag)) continue;
      partyName = rawTag;
      needsUnmerge = true;
    } else {
      const qa = note.match(/Quick Add to\s+(.+)$/i);
      const dd = note.match(/Direct debit from\s+(.+)$/i);
      const mg = note.match(/Fix Cr\. → Dr\.\)\s*·\s*([^:]+):/i);
      if (qa && liveById.has(t.from_account_id) && liveById.get(t.from_account_id)!.name.trim().toLowerCase() !== qa[1].trim().toLowerCase()) {
        partyName = qa[1].trim();
        needsUnmerge = true;
      } else if (dd && liveById.has(t.from_account_id) && liveById.get(t.from_account_id)!.name.trim().toLowerCase() !== dd[1].trim().toLowerCase()) {
        partyName = dd[1].trim();
        needsUnmerge = true;
      } else if (mg && liveById.has(t.from_account_id) && liveById.get(t.from_account_id)!.name.trim().toLowerCase() !== mg[1].trim().toLowerCase()) {
        partyName = mg[1].trim();
        needsUnmerge = true;
      } else if (!liveById.has(t.from_account_id) && !/^acc_\d{10,}/i.test(t.from_account_id)) {
        // Orphan account ID in transaction table
        explicitId = t.from_account_id;
        partyName = note.toLowerCase().includes('हिताची') ? 'हिताची' : t.from_account_id;
      }
    }

    if (!partyName) continue;
    const key = partyName.trim().toLowerCase();
    if (liveByName.has(key) && !(explicitId && !liveById.has(explicitId))) continue;

    const bucket = txByParty.get(key) || {
      displayName: partyName,
      explicitId,
      txs: [],
      txIdsToUnmerge: [],
      rawDeltaSum: 0,
    };
    bucket.txs.push(t);
    if (needsUnmerge) bucket.txIdsToUnmerge.push(t.id);

    const deltas = getTransactionRawDeltas(t);
    const d = deltas[t.from_account_id] || 0;
    bucket.rawDeltaSum += d;

    const rep = note.match(/→\s*₹([\d,]+)\s*(Dr\.|Cr\.)/);
    if (rep) {
      const val = Number(rep[1].replace(/,/g, ''));
      bucket.lastExplicitBal = rep[2] === 'Dr.' ? -val : val;
    }
    const cls = note.match(/Closing Cash Adjusted:\s*₹([\d,]+)\s*(Dr\.|Cr\.)/i);
    if (cls) {
      const val = Number(cls[1].replace(/,/g, ''));
      bucket.lastExplicitBal = cls[2] === 'Dr.' ? -val : val;
    }

    txByParty.set(key, bucket);
  }

  for (const [key, info] of txByParty.entries()) {
    if (liveByName.has(key)) continue;
    const existing = found.get(key);
    if (existing) {
      existing.txIdsToUnmerge = info.txIdsToUnmerge;
      continue;
    }

    // Recompute balance carefully after any explicit balance replacement
    let computedBal = info.rawDeltaSum;
    if (info.lastExplicitBal !== undefined) {
      // Find index of last explicit replacement/closing adjustment
      let lastExplicitIdx = -1;
      for (let i = 0; i < info.txs.length; i++) {
        const note = info.txs[i].note || '';
        if (/→\s*₹[\d,]+\s*(Dr\.|Cr\.)/.test(note) || /Closing Cash Adjusted:/i.test(note)) {
          lastExplicitIdx = i;
        }
      }
      if (lastExplicitIdx >= 0) {
        let postDelta = 0;
        for (let i = lastExplicitIdx + 1; i < info.txs.length; i++) {
          const d = getTransactionRawDeltas(info.txs[i]);
          postDelta += d[info.txs[i].from_account_id] || 0;
        }
        computedBal = info.lastExplicitBal + postDelta;
      }
    }

    found.set(key, {
      id: info.explicitId || slugAccountId(info.displayName),
      name: info.displayName,
      category: inferCategoryFromAccountNameAndTxs(info.displayName, info.txs),
      suggestedBalance: Math.round(computedBal),
      source: 'transactions',
      sourceDetail: `${info.txs.length} transaction(s) in ledger`,
      txIdsToUnmerge: info.txIdsToUnmerge,
    });
  }

  return Array.from(found.values());
}
