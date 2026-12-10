import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Banknote,
  Bell,
  BookOpen,
  Calculator,
  CheckCircle2,
  Cloud,
  CloudOff,
  CloudUpload,
  Download,
  FileText,
  KeyRound,
  Minus,
  Plus,
  Redo2,
  RefreshCw,
  TrendingUp,
  Undo2,
} from 'lucide-react';
import type {
  BalanceChangeRecord,
  BucketUndoRedoAction,
  CloudSyncStateSource,
  PendingAlert,
  ShopAccount,
  ShopQrScanner,
  ShopTransaction,
  StaffMember,
} from '../types/hisab';
import {
  formatINR,
  formatRawBalance,
  getAccountVisualMeta,
  getSpecialKhataKind,
  getTransactionVisualMeta,
  isZeroImpactVerification,
} from '../lib/accounting';
import { AlertsPanel } from './AlertsPanel';

interface FocusedCashGallaViewProps {
  accounts: ShopAccount[];
  transactions: ShopTransaction[];
  staff: StaffMember;
  onQuickAdjust: (
    account: ShopAccount,
    type: 'credit' | 'debit',
    amount: number,
    note: string
  ) => Promise<BalanceChangeRecord | void>;
  onOpenPassbook: (account: ShopAccount) => void;
  onOpenClosing: () => void;
  onRequestTxAction: (mode: 'undo' | 'delete', txs: ShopTransaction[]) => void;
}

export const FocusedCashGallaView: React.FC<FocusedCashGallaViewProps> = ({
  accounts,
  transactions,
  staff,
  onQuickAdjust,
  onOpenPassbook,
  onOpenClosing,
  onRequestTxAction,
}) => {
  const cashAcc = useMemo(
    () =>
      accounts.find((a) => a.name.toLowerCase().includes('cash galla')) ||
      accounts.find((a) => a.name.toLowerCase().includes('galla')) ||
      accounts.find((a) => a.category.toLowerCase().includes('cash')) ||
      null,
    [accounts]
  );

  const [adjType, setAdjType] = useState<'debit' | 'credit'>('debit');
  const [adjAmt, setAdjAmt] = useState('');
  const [adjNote, setAdjNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const cashTxs = useMemo(() => {
    if (!cashAcc) return [];
    return transactions
      .filter(
        (t) =>
          !isZeroImpactVerification(t) &&
          (t.from_account_id === cashAcc.id || t.to_account_id === cashAcc.id)
      )
      .slice(0, 25);
  }, [transactions, cashAcc]);

  const accMap = useMemo(() => {
    const m: Record<string, ShopAccount> = {};
    for (const a of accounts) m[a.id] = a;
    return m;
  }, [accounts]);

  if (!cashAcc) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
        No Cash Galla account found yet. Create a Cash account inside 24×7 Assets.
      </section>
    );
  }

  const vis = getAccountVisualMeta(cashAcc);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(adjAmt || 0);
    if (!amt || amt <= 0) {
      setMsg({ ok: false, text: 'Enter a valid positive amount (₹).' });
      return;
    }
    setSaving(true);
    setMsg(null);
    try {
      await onQuickAdjust(
        cashAcc,
        adjType,
        amt,
        adjNote.trim() || (adjType === 'debit' ? 'Cash Added to Galla' : 'Cash Out from Galla')
      );
      setAdjAmt('');
      setAdjNote('');
      setMsg({ ok: true, text: `Cash Galla updated (${formatINR(amt)} · ${staff}).` });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Update failed' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-blue-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Banknote className="h-5 w-5 text-blue-700" />
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                {cashAcc.name} — Live Drawer
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              24×7 Cash Galla balance, instant cash in/out adjustment &amp; recent cash movements
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenPassbook(cashAcc)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              <BookOpen className="h-3.5 w-3.5 text-blue-700" />
              Cash Passbook
            </button>
            <button
              type="button"
              onClick={onOpenClosing}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-indigo-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-800"
            >
              <Calculator className="h-3.5 w-3.5" />
              Night Note Tally
            </button>
          </div>
        </div>

        <div className={`rounded-xl border p-4 ${vis.cardAccentClass}`}>
          <div className="text-xs font-semibold text-slate-600">Current Live Cash Galla Balance</div>
          <div className={`mt-1 font-mono text-2xl sm:text-3xl font-extrabold tabular-nums ${vis.textClass}`}>
            {formatRawBalance(vis.raw)}
          </div>
        </div>

        <form onSubmit={handleSave} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setAdjType('debit')}
              className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                adjType === 'debit'
                  ? 'border-blue-700 bg-blue-700 text-white'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              <Plus className="inline h-3.5 w-3.5 mr-1" />
              Cash Aaya (+Dr. Increase)
            </button>
            <button
              type="button"
              onClick={() => setAdjType('credit')}
              className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                adjType === 'credit'
                  ? 'border-rose-700 bg-rose-700 text-white'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              <Minus className="inline h-3.5 w-3.5 mr-1" />
              Cash Gaya (−Cr. Reduce)
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="number"
              min="1"
              step="any"
              value={adjAmt}
              onChange={(e) => setAdjAmt(e.target.value)}
              placeholder="Amount (₹)"
              className="h-11 rounded-xl border border-slate-300 bg-white px-3 font-mono text-sm font-bold"
            />
            <input
              type="text"
              value={adjNote}
              onChange={(e) => setAdjNote(e.target.value)}
              placeholder="Reason / Note (optional)"
              className="h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm sm:col-span-2"
            />
          </div>

          {msg && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                msg.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {msg.text}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-[42px] w-full items-center justify-center rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-60"
          >
            {saving ? 'Updating Cash Galla...' : 'Update Cash Galla Balance'}
          </button>
        </form>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-4 py-3 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">
            Recent Cash Galla Entries ({cashTxs.length})
          </h3>
        </div>
        {cashTxs.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">No recent Cash Galla transactions.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {cashTxs.map((tx) => {
              const tv = getTransactionVisualMeta(tx, accMap);
              return (
                <div key={tx.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900 truncate">
                      {accMap[tx.from_account_id]?.name || tx.from_account_id}
                      {tx.to_account_id !== tx.from_account_id
                        ? ` → ${accMap[tx.to_account_id]?.name || tx.to_account_id}`
                        : ''}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {tx.note || tx.source} · {new Date(tx.created_at).toLocaleString('en-IN')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`font-mono font-bold tabular-nums ${tv.amountClass}`}>
                      {formatINR(tx.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRequestTxAction('undo', [tx])}
                      className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                    >
                      Undo
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

interface FocusedVyaparViewProps {
  accounts: ShopAccount[];
  transactions: ShopTransaction[];
  onQuickAdjust: (
    account: ShopAccount,
    type: 'credit' | 'debit',
    amount: number,
    note: string
  ) => Promise<BalanceChangeRecord | void>;
  onOpenPassbook: (account: ShopAccount) => void;
  onOpenAccountsVyapar: () => void;
}

export const FocusedVyaparView: React.FC<FocusedVyaparViewProps> = ({
  accounts,
  transactions,
  onQuickAdjust,
  onOpenPassbook,
  onOpenAccountsVyapar,
}) => {
  const vyaparAccounts = useMemo(
    () => accounts.filter((a) => getSpecialKhataKind(a) === 'vyapar'),
    [accounts]
  );

  const primaryVyapar = vyaparAccounts[0] || null;
  const totalVyaparDr = useMemo(
    () => vyaparAccounts.reduce((sum, a) => sum + -Number(a.balance || 0), 0),
    [vyaparAccounts]
  );

  const vyaparTxs = useMemo(() => {
    const ids = new Set(vyaparAccounts.map((a) => a.id));
    return transactions
      .filter(
        (t) =>
          !isZeroImpactVerification(t) &&
          (ids.has(t.from_account_id) ||
            ids.has(t.to_account_id) ||
            (t.note || '').includes('[Comm→Vyapar:'))
      )
      .slice(0, 30);
  }, [transactions, vyaparAccounts]);

  const [amt, setAmt] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const handleAddComm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!primaryVyapar) return;
    const val = Number(amt || 0);
    if (!val || val <= 0) return;
    setSaving(true);
    try {
      await onQuickAdjust(primaryVyapar, 'debit', val, note.trim() || 'Manual Vyapar Commission');
      setAmt('');
      setNote('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-emerald-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-emerald-700" />
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                Vyapar (Commission Khata — Under 24×7 Assets)
              </h2>
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              Sirf Commission income hi Vyapar me judta hai; customer principal kabhi Vyapar me nahi jata.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAccountsVyapar}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
          >
            Manage Vyapar Khatas →
          </button>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
          <div className="text-xs font-semibold text-emerald-900">
            Total Vyapar Commission Balance (Included in 24×7 Assets)
          </div>
          <div className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold text-emerald-800 tabular-nums">
            {formatRawBalance(-totalVyaparDr)}
          </div>
        </div>

        {primaryVyapar && (
          <form onSubmit={handleAddComm} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <input
              type="number"
              min="1"
              step="any"
              value={amt}
              onChange={(e) => setAmt(e.target.value)}
              placeholder="Commission Amount (₹)"
              className="h-10 rounded-xl border border-slate-300 bg-white px-3 font-mono text-sm font-bold"
            />
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Commission note (optional)"
              className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs sm:col-span-2"
            />
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              + Add Commission
            </button>
          </form>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {vyaparAccounts.map((acc) => {
            const vis = getAccountVisualMeta(acc);
            return (
              <div key={acc.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div>
                  <div className="text-sm font-bold text-slate-900">{acc.name}</div>
                  <div className={`font-mono text-lg font-extrabold tabular-nums ${vis.textClass}`}>
                    {formatRawBalance(vis.raw)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenPassbook(acc)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
                >
                  Passbook
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-4 py-3 text-sm font-bold text-slate-900">
          Commission-Tagged Entries ({vyaparTxs.length})
        </div>
        {vyaparTxs.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">No Vyapar commission entries recorded yet.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {vyaparTxs.map((tx) => (
              <div key={tx.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-slate-900 truncate">{tx.source}</div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {tx.note} · {new Date(tx.created_at).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="font-mono font-bold text-emerald-700 tabular-nums shrink-0">
                  {tx.fee > 0 ? `+${formatINR(tx.fee)} Comm` : formatINR(tx.amount)}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

interface FocusedUndoRedoViewProps {
  undoStack: BucketUndoRedoAction[];
  redoStack: BucketUndoRedoAction[];
  latestBatchUndoAction: BucketUndoRedoAction | null;
  recentReversibleTxs: ShopTransaction[];
  accounts: ShopAccount[];
  onTriggerUndoRedo: (direction: 'undo' | 'redo', action: BucketUndoRedoAction, scopeLabel: string) => void;
  onRequestTxUndo: (tx: ShopTransaction) => void;
  onOpenBalanceHistory: () => void;
}

export const FocusedUndoRedoView: React.FC<FocusedUndoRedoViewProps> = ({
  undoStack,
  redoStack,
  latestBatchUndoAction,
  recentReversibleTxs,
  accounts,
  onTriggerUndoRedo,
  onRequestTxUndo,
  onOpenBalanceHistory,
}) => {
  const accMap = useMemo(() => {
    const m: Record<string, ShopAccount> = {};
    for (const a of accounts) m[a.id] = a;
    return m;
  }, [accounts]);

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-amber-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
              Undo / Redo Center (Including Full Rozamel Import Batch Undo)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Revert or redo recent entries, Cash Galla dual-account updates, or entire Rozamel/Excel imports cleanly.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {latestBatchUndoAction && (
              <button
                type="button"
                onClick={() => onTriggerUndoRedo('undo', latestBatchUndoAction, 'Full Import Batch')}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-rose-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-800"
              >
                <Undo2 className="h-3.5 w-3.5" />
                Undo Entire Rozamel Batch
              </button>
            )}
            <button
              type="button"
              onClick={onOpenBalanceHistory}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-800 hover:bg-blue-100"
            >
              Open Balance History →
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
            <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
              <Undo2 className="h-4 w-4 text-amber-700" />
              Undo Stack ({undoStack.length})
            </div>
            {undoStack.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-white p-4 text-center text-xs text-slate-500">
                No session undo actions queued. Recent saved entries below can still be undone anytime.
              </div>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {undoStack.map((act) => (
                  <div
                    key={act.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 truncate">{act.label}</div>
                      <div className="text-[11px] text-slate-500">
                        {act.accountChanges.length} accounts · {new Date(act.timestamp).toLocaleTimeString('en-IN')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onTriggerUndoRedo(
                          'undo',
                          act,
                          act.isBatchImport ? 'Full Import Batch' : 'Action Undo'
                        )
                      }
                      className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 shrink-0"
                    >
                      Undo
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
            <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
              <Redo2 className="h-4 w-4 text-indigo-700" />
              Redo Stack ({redoStack.length})
            </div>
            {redoStack.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-white p-4 text-center text-xs text-slate-500">
                Nothing to redo right now.
              </div>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {redoStack.map((act) => (
                  <div
                    key={act.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 truncate">{act.label}</div>
                      <div className="text-[11px] text-slate-500">
                        {act.accountChanges.length} accounts · {new Date(act.timestamp).toLocaleTimeString('en-IN')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onTriggerUndoRedo('redo', act, 'Redo Undone Action')}
                      className="rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-800 shrink-0"
                    >
                      Redo
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-4 py-3 text-sm font-bold text-slate-900">
          Reversible Recent Transactions ({recentReversibleTxs.length})
        </div>
        {recentReversibleTxs.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">No recent transactions found.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {recentReversibleTxs.map((tx) => {
              const tv = getTransactionVisualMeta(tx, accMap);
              return (
                <div key={tx.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900 truncate">
                      {accMap[tx.from_account_id]?.name || tx.from_account_id}
                      {tx.to_account_id !== tx.from_account_id ? (
                        <>
                          {' '}
                          <ArrowRight className="inline h-3 w-3 text-slate-400" />{' '}
                          {accMap[tx.to_account_id]?.name || tx.to_account_id}
                        </>
                      ) : null}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {tx.note || tx.source} · {new Date(tx.created_at).toLocaleString('en-IN')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`font-mono font-bold tabular-nums ${tv.amountClass}`}>
                      {formatINR(tx.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRequestTxUndo(tx)}
                      className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-900 hover:bg-amber-100"
                    >
                      Undo
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

interface FocusedLiveSyncViewProps {
  syncSource: CloudSyncStateSource;
  realtimeStatus: 'connecting' | 'live' | 'polling';
  bgSyncing: boolean;
  loading: boolean;
  pushingToCloud: boolean;
  downloadingZip: boolean;
  cloudAccountCount: number | null;
  accountsCount: number;
  lastSyncedAt: string | null;
  dbError: string;
  hasApiKey: boolean;
  onSyncCloud: () => void;
  onPushCloud: () => void;
  onOpenReports: () => void;
  onSendWhatsApp: () => void;
  onOpenApiKeyModal: () => void;
  onDownloadZip: () => void;
  alertsProps: React.ComponentProps<typeof AlertsPanel>;
}

export const FocusedLiveSyncView: React.FC<FocusedLiveSyncViewProps> = ({
  syncSource,
  realtimeStatus,
  bgSyncing,
  loading,
  pushingToCloud,
  downloadingZip,
  cloudAccountCount,
  accountsCount,
  lastSyncedAt,
  dbError,
  hasApiKey,
  onSyncCloud,
  onPushCloud,
  onOpenReports,
  onSendWhatsApp,
  onOpenApiKeyModal,
  onDownloadZip,
  alertsProps,
}) => {
  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              {syncSource === 'local_cache' || dbError ? (
                <CloudOff className="h-5 w-5 text-amber-700" />
              ) : (
                <Cloud className="h-5 w-5 text-emerald-700" />
              )}
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                Live Mobile ↔ PC Supabase Sync (DHANLAXMI-SHOP)
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Status:{' '}
              <strong>
                {bgSyncing || syncSource === 'syncing'
                  ? 'Syncing Cloud...'
                  : syncSource === 'local_cache'
                  ? `Local Cache (${accountsCount} accounts)`
                  : `Cloud Synced (${cloudAccountCount ?? accountsCount} accounts · Realtime ${realtimeStatus})`}
              </strong>
              {lastSyncedAt ? ` · Last synced ${new Date(lastSyncedAt).toLocaleString('en-IN')}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onSyncCloud}
              disabled={loading || bgSyncing}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-1.5 text-xs font-bold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading || bgSyncing ? 'animate-spin' : ''}`} />
              Sync Cloud
            </button>
            <button
              type="button"
              onClick={onPushCloud}
              disabled={pushingToCloud}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-1.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
            >
              <CloudUpload className="h-3.5 w-3.5" />
              {pushingToCloud ? 'Pushing...' : 'Push to Cloud'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <button
            type="button"
            onClick={onOpenReports}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-bold text-slate-800 hover:bg-slate-100"
          >
            <FileText className="h-4 w-4 text-blue-700" />
            CA &amp; ITR Reports
          </button>
          <button
            type="button"
            onClick={onSendWhatsApp}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 font-bold text-white hover:bg-emerald-800"
          >
            <CheckCircle2 className="h-4 w-4" />
            WhatsApp Report
          </button>
          <button
            type="button"
            onClick={onOpenApiKeyModal}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 font-bold ${
              hasApiKey
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            <KeyRound className="h-4 w-4" />
            {hasApiKey ? 'Gemini Key Set' : 'Set API Key'}
          </button>
          <button
            type="button"
            onClick={onDownloadZip}
            disabled={downloadingZip}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-60"
          >
            <Download className="h-4 w-4" />
            {downloadingZip ? 'Preparing...' : 'Download App ZIP'}
          </button>
        </div>
      </section>

      <div className="rounded-2xl border border-slate-200 bg-white p-1">
        <div className="flex items-center gap-2 px-4 pt-3 pb-1 text-xs font-bold text-slate-700">
          <Bell className="h-4 w-4 text-amber-700" />
          Live Mobile SMS / UPI Auto-Alerts
        </div>
        <AlertsPanel {...alertsProps} />
      </div>
    </div>
  );
};
