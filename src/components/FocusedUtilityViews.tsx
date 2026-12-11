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
  Printer,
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
  findVyaparAepsAccount,
  findVyaparPhotocopyAccount,
  formatINR,
  formatRawBalance,
  getAccountVisualMeta,
  getSpecialKhataKind,
  getTransactionVisualMeta,
  getVyaparSubKind,
  isZeroImpactVerification,
  type VyaparSubKind,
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
  onEnsureVyaparAccount: (subKind: VyaparSubKind) => Promise<ShopAccount>;
  onOpenPassbook: (account: ShopAccount) => void;
  onOpenAccountsVyapar: () => void;
  onOpenEveningClosing?: () => void;
  initialSection?: 'all' | 'aeps_dmt' | 'photocopy_other';
}

const PHOTOCOPY_PRESETS = [
  'Photocopy',
  'Print / Scan',
  'Lamination',
  'Stationery / Form',
  'Other Shop Income',
] as const;

export const FocusedVyaparView: React.FC<FocusedVyaparViewProps> = ({
  accounts,
  transactions,
  onQuickAdjust,
  onEnsureVyaparAccount,
  onOpenPassbook,
  onOpenAccountsVyapar,
  onOpenEveningClosing,
  initialSection = 'all',
}) => {
  const vyaparAccounts = useMemo(
    () => accounts.filter((a) => getSpecialKhataKind(a) === 'vyapar'),
    [accounts]
  );

  const aepsAcc = useMemo(() => findVyaparAepsAccount(accounts), [accounts]);
  const photocopyAcc = useMemo(() => findVyaparPhotocopyAccount(accounts), [accounts]);

  const aepsDr = useMemo(() => {
    return vyaparAccounts
      .filter((a) => getVyaparSubKind(a) !== 'photocopy_other')
      .reduce((sum, a) => sum + -Number(a.balance || 0), 0);
  }, [vyaparAccounts]);

  const photocopyDr = useMemo(() => {
    return vyaparAccounts
      .filter((a) => getVyaparSubKind(a) === 'photocopy_other')
      .reduce((sum, a) => sum + -Number(a.balance || 0), 0);
  }, [vyaparAccounts]);

  const totalVyaparDr = useMemo(
    () => vyaparAccounts.reduce((sum, a) => sum + -Number(a.balance || 0), 0),
    [vyaparAccounts]
  );

  const otherVyaparAccounts = useMemo(
    () =>
      vyaparAccounts.filter(
        (a) => a.id !== aepsAcc?.id && a.id !== photocopyAcc?.id
      ),
    [vyaparAccounts, aepsAcc?.id, photocopyAcc?.id]
  );

  const [txTab, setTxTab] = useState<'all' | 'aeps_dmt' | 'photocopy_other'>(initialSection);
  React.useEffect(() => {
    setTxTab(initialSection);
  }, [initialSection]);

  const taggedVyaparTxs = useMemo(() => {
    const aepsIds = new Set(
      vyaparAccounts
        .filter((a) => getVyaparSubKind(a) !== 'photocopy_other')
        .map((a) => a.id)
    );
    const photoIds = new Set(
      vyaparAccounts
        .filter((a) => getVyaparSubKind(a) === 'photocopy_other')
        .map((a) => a.id)
    );
    const allIds = new Set(vyaparAccounts.map((a) => a.id));

    return transactions
      .filter(
        (t) =>
          !isZeroImpactVerification(t) &&
          (allIds.has(t.from_account_id) ||
            allIds.has(t.to_account_id) ||
            (t.note || '').includes('[Comm→Vyapar:'))
      )
      .map((t) => {
        const noteLower = (t.note || '').toLowerCase();
        const srcLower = (t.source || '').toLowerCase();
        const isPhoto =
          photoIds.has(t.from_account_id) ||
          photoIds.has(t.to_account_id) ||
          srcLower.includes('photocopy') ||
          noteLower.includes('photocopy') ||
          noteLower.includes('evening register');
        const subKind: VyaparSubKind =
          isPhoto && !aepsIds.has(t.to_account_id) ? 'photocopy_other' : isPhoto ? 'photocopy_other' : 'aeps_dmt';
        return { tx: t, subKind };
      })
      .slice(0, 45);
  }, [transactions, vyaparAccounts]);

  const visibleTxs = useMemo(() => {
    if (txTab === 'all') return taggedVyaparTxs;
    return taggedVyaparTxs.filter((item) => item.subKind === txTab);
  }, [taggedVyaparTxs, txTab]);

  const [amtAeps, setAmtAeps] = useState('');
  const [noteAeps, setNoteAeps] = useState('');
  const [savingAeps, setSavingAeps] = useState(false);

  const [amtPhoto, setAmtPhoto] = useState('');
  const [notePhoto, setNotePhoto] = useState('');
  const [savingPhoto, setSavingPhoto] = useState(false);

  const handleAddAepsComm = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(amtAeps || 0);
    if (!val || val <= 0) return;
    setSavingAeps(true);
    try {
      const target = aepsAcc || (await onEnsureVyaparAccount('aeps_dmt'));
      await onQuickAdjust(
        target,
        'debit',
        val,
        noteAeps.trim() || 'Vyapar: AEPS & Money Transfer Commission'
      );
      setAmtAeps('');
      setNoteAeps('');
    } finally {
      setSavingAeps(false);
    }
  };

  const handleAddPhotocopyIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(amtPhoto || 0);
    if (!val || val <= 0) return;
    setSavingPhoto(true);
    try {
      const target = photocopyAcc || (await onEnsureVyaparAccount('photocopy_other'));
      await onQuickAdjust(
        target,
        'debit',
        val,
        notePhoto.trim() || 'Vyapar: Photocopy & Other Income'
      );
      setAmtPhoto('');
      setNotePhoto('');
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleActivateSubAccount = async (subKind: VyaparSubKind) => {
    if (subKind === 'aeps_dmt') {
      setSavingAeps(true);
      try {
        await onEnsureVyaparAccount('aeps_dmt');
      } finally {
        setSavingAeps(false);
      }
    } else {
      setSavingPhoto(true);
      try {
        await onEnsureVyaparAccount('photocopy_other');
      } finally {
        setSavingPhoto(false);
      }
    }
  };

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-emerald-200 bg-white p-4 sm:p-5 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-emerald-700" />
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                Vyapar (Split in 2 Sections — Both Auto-Add Into 24×7 Assets)
              </h2>
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              1) AEPS / UPI / DMT / Card Commission only · 2) Photocopy, Stationery &amp; Evening Register Difference
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenEveningClosing && (
              <button
                type="button"
                onClick={onOpenEveningClosing}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
              >
                <Calculator className="h-3.5 w-3.5" />
                Evening Register Diff → Photocopy
              </button>
            )}
            <button
              type="button"
              onClick={onOpenAccountsVyapar}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
            >
              Manage Vyapar Khatas →
            </button>
          </div>
        </div>

        {/* Combined Total Banner */}
        <div className="rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 via-teal-50/70 to-amber-50/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold uppercase tracking-wide text-emerald-900">
                Combined Vyapar Balance (Auto-Included in 24×7 Apne Assets)
              </div>
              <div className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold text-emerald-800 tabular-nums">
                {formatRawBalance(-totalVyaparDr)}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="rounded-xl border border-teal-200 bg-white/90 px-3 py-2">
                <div className="text-[11px] font-semibold text-teal-800">AEPS &amp; Money Transfer</div>
                <div className="font-mono text-sm font-extrabold text-teal-900 tabular-nums">
                  {formatRawBalance(-aepsDr)}
                </div>
              </div>
              <span className="font-bold text-slate-400">+</span>
              <div className="rounded-xl border border-amber-200 bg-white/90 px-3 py-2">
                <div className="text-[11px] font-semibold text-amber-800">Photocopy &amp; Other</div>
                <div className="font-mono text-sm font-extrabold text-amber-900 tabular-nums">
                  {formatRawBalance(-photocopyDr)}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Two Dedicated Split Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* SECTION 1: AEPS & Money Transfer */}
          <div className="rounded-2xl border-2 border-teal-200 bg-gradient-to-br from-teal-50/50 via-white to-blue-50/40 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2 border-b border-teal-100 pb-3">
              <div>
                <span className="inline-flex items-center gap-1 rounded-lg bg-teal-100 px-2 py-0.5 text-[10px] font-extrabold uppercase text-teal-800">
                  Section 1 · Auto-Adds to Assets
                </span>
                <h3 className="mt-1 text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-1.5">
                  <TrendingUp className="h-4 w-4 text-teal-700" />
                  Vyapar: AEPS &amp; Money Transfer
                </h3>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  AEPS, UPI, DMT &amp; Card commission only (never principal amount).
                </p>
              </div>
              {aepsAcc ? (
                <button
                  type="button"
                  onClick={() => onOpenPassbook(aepsAcc)}
                  className="rounded-xl border border-teal-200 bg-white px-3 py-1.5 text-xs font-bold text-teal-900 hover:bg-teal-50 shrink-0"
                >
                  Passbook
                </button>
              ) : (
                <button
                  type="button"
                  disabled={savingAeps}
                  onClick={() => handleActivateSubAccount('aeps_dmt')}
                  className="rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60 shrink-0"
                >
                  Activate Account
                </button>
              )}
            </div>

            <div className="flex items-center justify-between rounded-xl border border-teal-200/80 bg-white px-3.5 py-2.5">
              <div>
                <div className="text-[11px] font-semibold text-slate-500">
                  {aepsAcc ? aepsAcc.name : 'Vyapar: AEPS & Money Transfer (Auto-created on post)'}
                </div>
                <div className="font-mono text-xl font-extrabold text-teal-800 tabular-nums">
                  {formatRawBalance(aepsAcc ? aepsAcc.balance : 0)}
                </div>
              </div>
              <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-800">
                In 24×7 Assets
              </span>
            </div>

            <form onSubmit={handleAddAepsComm} className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={amtAeps}
                  onChange={(e) => setAmtAeps(e.target.value)}
                  placeholder="Commission ₹"
                  className="h-10 rounded-xl border border-teal-200 bg-white px-3 font-mono text-sm font-bold text-slate-900"
                />
                <input
                  type="text"
                  value={noteAeps}
                  onChange={(e) => setNoteAeps(e.target.value)}
                  placeholder="Note (e.g. AEPS / DMT Comm)"
                  className="h-10 rounded-xl border border-teal-200 bg-white px-3 text-xs sm:col-span-2"
                />
              </div>
              <button
                type="submit"
                disabled={savingAeps || !Number(amtAeps)}
                className="w-full inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Commission → AEPS &amp; Money Transfer (+Assets)
              </button>
            </form>
          </div>

          {/* SECTION 2: Photocopy & Other */}
          <div className="rounded-2xl border-2 border-amber-200 bg-gradient-to-br from-amber-50/50 via-white to-emerald-50/40 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2 border-b border-amber-100 pb-3">
              <div>
                <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold uppercase text-amber-900">
                  Section 2 · Auto-Adds to Assets
                </span>
                <h3 className="mt-1 text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Printer className="h-4 w-4 text-amber-700" />
                  Vyapar: Photocopy &amp; Other
                </h3>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Photocopy, stationery, misc shop income &amp; evening register differences.
                </p>
              </div>
              {photocopyAcc ? (
                <button
                  type="button"
                  onClick={() => onOpenPassbook(photocopyAcc)}
                  className="rounded-xl border border-amber-200 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-50 shrink-0"
                >
                  Passbook
                </button>
              ) : (
                <button
                  type="button"
                  disabled={savingPhoto}
                  onClick={() => handleActivateSubAccount('photocopy_other')}
                  className="rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-60 shrink-0"
                >
                  Activate Account
                </button>
              )}
            </div>

            <div className="flex items-center justify-between rounded-xl border border-amber-200/80 bg-white px-3.5 py-2.5">
              <div>
                <div className="text-[11px] font-semibold text-slate-500">
                  {photocopyAcc
                    ? photocopyAcc.name
                    : 'Vyapar: Photocopy & Other (Auto-created on post)'}
                </div>
                <div className="font-mono text-xl font-extrabold text-amber-800 tabular-nums">
                  {formatRawBalance(photocopyAcc ? photocopyAcc.balance : 0)}
                </div>
              </div>
              <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-800">
                In 24×7 Assets
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {PHOTOCOPY_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setNotePhoto(preset)}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
                    notePhoto === preset
                      ? 'border-amber-400 bg-amber-100 text-amber-950'
                      : 'border-amber-200 bg-white text-amber-900 hover:bg-amber-50'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <form onSubmit={handleAddPhotocopyIncome} className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={amtPhoto}
                  onChange={(e) => setAmtPhoto(e.target.value)}
                  placeholder="Amount ₹"
                  className="h-10 rounded-xl border border-amber-200 bg-white px-3 font-mono text-sm font-bold text-slate-900"
                />
                <input
                  type="text"
                  value={notePhoto}
                  onChange={(e) => setNotePhoto(e.target.value)}
                  placeholder="Reason (Photocopy / Stationery / Other)"
                  className="h-10 rounded-xl border border-amber-200 bg-white px-3 text-xs sm:col-span-2"
                />
              </div>
              <button
                type="submit"
                disabled={savingPhoto || !Number(amtPhoto)}
                className="w-full inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-4 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Income → Photocopy &amp; Other (+Assets)
              </button>
            </form>
          </div>
        </div>

        {otherVyaparAccounts.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            {otherVyaparAccounts.map((acc) => {
              const vis = getAccountVisualMeta(acc);
              return (
                <div
                  key={acc.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
                >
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
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <div className="text-sm font-bold text-slate-900">
            Vyapar Tagged Entries ({visibleTxs.length})
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setTxTab('all')}
              className={`rounded-lg px-2.5 py-1 font-bold ${
                txTab === 'all'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              All ({taggedVyaparTxs.length})
            </button>
            <button
              type="button"
              onClick={() => setTxTab('aeps_dmt')}
              className={`rounded-lg px-2.5 py-1 font-bold ${
                txTab === 'aeps_dmt'
                  ? 'bg-teal-700 text-white'
                  : 'bg-teal-50 text-teal-800 hover:bg-teal-100'
              }`}
            >
              AEPS &amp; MT ({taggedVyaparTxs.filter((i) => i.subKind === 'aeps_dmt').length})
            </button>
            <button
              type="button"
              onClick={() => setTxTab('photocopy_other')}
              className={`rounded-lg px-2.5 py-1 font-bold ${
                txTab === 'photocopy_other'
                  ? 'bg-amber-600 text-white'
                  : 'bg-amber-50 text-amber-900 hover:bg-amber-100'
              }`}
            >
              Photocopy &amp; Other (
              {taggedVyaparTxs.filter((i) => i.subKind === 'photocopy_other').length})
            </button>
          </div>
        </div>
        {visibleTxs.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No Vyapar entries recorded in this section yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {visibleTxs.map(({ tx, subKind }) => (
              <div key={tx.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        subKind === 'photocopy_other'
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-teal-100 text-teal-900'
                      }`}
                    >
                      {subKind === 'photocopy_other' ? 'Photocopy & Other' : 'AEPS & Money Transfer'}
                    </span>
                    <span className="font-semibold text-slate-900 truncate">{tx.source}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 truncate mt-0.5">
                    {tx.note} · {new Date(tx.created_at).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="font-mono font-bold text-emerald-700 tabular-nums shrink-0">
                  {tx.fee > 0 ? `+${formatINR(tx.fee)} Comm` : `+${formatINR(tx.amount)} Dr.`}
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
