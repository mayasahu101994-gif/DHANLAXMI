import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Home,
  Loader2,
  Plus,
  Search,
  ShieldCheck,
  Store,
  Undo2,
  User,
  Users,
  X,
} from 'lucide-react';
import type {
  ExpenseCategory,
  ExpenseMember,
  ShopAccount,
  ShopTransaction,
  StaffMember,
} from '../types/hisab';
import {
  formatINR,
  formatRawBalance,
  getAccountBucket,
  getDisplayBalance,
  getSpecialKhataKind,
  isZeroImpactVerification,
} from '../lib/accounting';
import { EXPENSE_MEMBERS, parseExpenseMeta } from '../lib/expenseAndCdm';

export interface PostExpensePayload {
  category: ExpenseCategory;
  member: ExpenseMember;
  paidFromAccountId: string;
  amount: number;
  note: string;
}

interface ExpensesSplitSectionProps {
  accounts: ShopAccount[];
  transactions: ShopTransaction[];
  staff: StaffMember;
  onPostExpense: (payload: PostExpensePayload) => Promise<void>;
  onRequestTxAction: (mode: 'undo' | 'delete', txs: ShopTransaction[]) => void;
  onOpenPassbook?: (account: ShopAccount) => void;
}

const GHAR_PRESETS = [
  'Ration / Grocery',
  'Electricity Bill (Home)',
  'Gas Cylinder',
  'Medical / Medicine',
  'Kids School Fee',
  'Personal Use / Pocket',
];

const VYAPAR_PRESETS = [
  'Tea / Snacks (Shop)',
  'Electricity Bill (Shop)',
  'Internet / WiFi',
  'Paper / Ink / Toner',
  'Shop Rent',
  'Fuel / Petrol (Work)',
];

const MEMBER_BADGE_STYLES: Record<ExpenseMember, string> = {
  Suraj: 'border-blue-200 bg-blue-50 text-blue-800',
  Jagdish: 'border-violet-200 bg-violet-50 text-violet-800',
  Sanjay: 'border-teal-200 bg-teal-50 text-teal-800',
};

export const ExpensesSplitSection: React.FC<ExpensesSplitSectionProps> = ({
  accounts,
  transactions,
  staff,
  onPostExpense,
  onRequestTxAction,
  onOpenPassbook,
}) => {
  const defaultMember: ExpenseMember = staff === 'Sanjay' ? 'Sanjay' : 'Suraj';

  const eligiblePayAccounts = useMemo(() => {
    const list = accounts.filter(
      (a) => getSpecialKhataKind(a) === null && getAccountBucket(a) === 'bucket1'
    );
    return [...list].sort((a, b) => {
      const aCash = a.name.toLowerCase().includes('cash galla') ? 0 : 1;
      const bCash = b.name.toLowerCase().includes('cash galla') ? 0 : 1;
      if (aCash !== bCash) return aCash - bCash;
      return a.name.localeCompare(b.name);
    });
  }, [accounts]);

  const accMap = useMemo(() => {
    const m: Record<string, ShopAccount> = {};
    for (const a of accounts) m[a.id] = a;
    return m;
  }, [accounts]);

  const [category, setCategory] = useState<ExpenseCategory>('ghar');
  const [member, setMember] = useState<ExpenseMember>(defaultMember);
  const [paidFromAccountId, setPaidFromAccountId] = useState<string>(
    () => eligiblePayAccounts[0]?.id || ''
  );
  const [amountText, setAmountText] = useState('');
  const [noteText, setNoteText] = useState('');
  const [confirmPending, setConfirmPending] = useState<PostExpensePayload | null>(null);
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Independent filter state
  const [filterCategory, setFilterCategory] = useState<'all' | ExpenseCategory>('all');
  const [filterMember, setFilterMember] = useState<'all' | ExpenseMember>('all');
  const [filterPeriod, setFilterPeriod] = useState<'today' | '7days' | '30days' | 'all'>('30days');
  const [search, setSearch] = useState('');

  const resolvedPayAccId =
    paidFromAccountId && eligiblePayAccounts.some((a) => a.id === paidFromAccountId)
      ? paidFromAccountId
      : eligiblePayAccounts[0]?.id || '';

  const allExpenseItems = useMemo(() => {
    return transactions
      .filter((tx) => !isZeroImpactVerification(tx))
      .map((tx) => ({ tx, meta: parseExpenseMeta(tx) }))
      .filter((item) => item.meta.isExpense);
  }, [transactions]);

  const periodFilteredItems = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return allExpenseItems.filter(({ tx }) => {
      if (filterPeriod === 'all') return true;
      const ts = new Date(tx.created_at).getTime();
      if (filterPeriod === 'today') return ts >= startOfToday;
      if (filterPeriod === '7days') return ts >= startOfToday - 6 * 86400000;
      return ts >= startOfToday - 29 * 86400000;
    });
  }, [allExpenseItems, filterPeriod]);

  const summary = useMemo(() => {
    let gharTotal = 0;
    let vyaparTotal = 0;
    const byMember: Record<ExpenseMember, { ghar: number; vyapar: number; total: number }> = {
      Suraj: { ghar: 0, vyapar: 0, total: 0 },
      Jagdish: { ghar: 0, vyapar: 0, total: 0 },
      Sanjay: { ghar: 0, vyapar: 0, total: 0 },
    };
    for (const { tx, meta } of periodFilteredItems) {
      const amt = Math.max(0, Number(tx.amount || 0));
      const m = meta.member || 'Suraj';
      if (meta.category === 'ghar') {
        gharTotal += amt;
        byMember[m].ghar += amt;
      } else if (meta.category === 'vyapar') {
        vyaparTotal += amt;
        byMember[m].vyapar += amt;
      }
      byMember[m].total += amt;
    }
    return { gharTotal, vyaparTotal, combined: gharTotal + vyaparTotal, byMember };
  }, [periodFilteredItems]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return periodFilteredItems.filter(({ tx, meta }) => {
      if (filterCategory !== 'all' && meta.category !== filterCategory) return false;
      if (filterMember !== 'all' && meta.member !== filterMember) return false;
      if (!q) return true;
      const fromName = accMap[tx.from_account_id]?.name || '';
      return (
        meta.cleanNote.toLowerCase().includes(q) ||
        fromName.toLowerCase().includes(q) ||
        (meta.member || '').toLowerCase().includes(q) ||
        String(tx.amount).includes(q)
      );
    });
  }, [periodFilteredItems, filterCategory, filterMember, search, accMap]);

  const filteredTotal = useMemo(
    () => filteredItems.reduce((sum, item) => sum + Math.max(0, Number(item.tx.amount || 0)), 0),
    [filteredItems]
  );

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg('');
    setSuccessMsg('');
    const amt = Number(amountText || 0);
    if (!amt || amt <= 0) {
      setErrMsg('Please enter a valid positive amount (₹).');
      return;
    }
    if (!resolvedPayAccId) {
      setErrMsg('Please select a Cash / Bank account to pay from.');
      return;
    }
    setConfirmPending({
      category,
      member,
      paidFromAccountId: resolvedPayAccId,
      amount: amt,
      note:
        noteText.trim() ||
        (category === 'ghar' ? `Ghar Kharch (${member})` : `Vyapar Kharch (${member})`),
    });
  };

  const handleExecuteConfirm = async () => {
    if (!confirmPending || saving) return;
    setSaving(true);
    setErrMsg('');
    try {
      await onPostExpense(confirmPending);
      setSuccessMsg(
        `Saved ${confirmPending.category === 'ghar' ? '🏠 Ghar Kharch' : '🏪 Vyapar Kharch'} · ${
          confirmPending.member
        } (${formatINR(confirmPending.amount)}). Vyapar commission untouched!`
      );
      setAmountText('');
      setNoteText('');
      setConfirmPending(null);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save expense.');
    } finally {
      setSaving(false);
    }
  };

  const presets = category === 'ghar' ? GHAR_PRESETS : VYAPAR_PRESETS;
  const pendingAcc = confirmPending ? accMap[confirmPending.paidFromAccountId] : null;
  const pendingBeforeRaw = Number(pendingAcc?.balance ?? 0);
  const pendingAfterRaw = confirmPending ? pendingBeforeRaw + confirmPending.amount : pendingBeforeRaw;

  return (
    <div className="space-y-4">
      {/* Top 3 Summary Hero Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <button
          type="button"
          onClick={() => setFilterCategory((prev) => (prev === 'ghar' ? 'all' : 'ghar'))}
          className={`rounded-2xl bg-gradient-to-br from-rose-500 via-pink-500 to-rose-600 p-4 text-left text-white shadow-sm transition-all ${
            filterCategory === 'ghar' ? 'ring-4 ring-rose-300/70' : 'hover:-translate-y-0.5'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-rose-50">
              <Home className="h-4 w-4" />
              Ghar Kharch (घर खर्च)
            </span>
            <span className="rounded-md bg-white/20 px-2 py-0.5 text-[10px] font-bold">
              Drawings
            </span>
          </div>
          <div className="mt-1.5 font-display text-2xl font-extrabold tabular-nums">
            {formatINR(summary.gharTotal)}
          </div>
          <div className="mt-1 text-[11px] font-medium text-rose-50/95">
            Personal / Family spend · NEVER mixed into Vyapar commission
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFilterCategory((prev) => (prev === 'vyapar' ? 'all' : 'vyapar'))}
          className={`rounded-2xl bg-gradient-to-br from-amber-500 via-orange-500 to-amber-600 p-4 text-left text-white shadow-sm transition-all ${
            filterCategory === 'vyapar' ? 'ring-4 ring-amber-300/70' : 'hover:-translate-y-0.5'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-50">
              <Store className="h-4 w-4" />
              Vyapar Kharch (व्यापार खर्च)
            </span>
            <span className="rounded-md bg-white/20 px-2 py-0.5 text-[10px] font-bold">
              ITR Expense
            </span>
          </div>
          <div className="mt-1.5 font-display text-2xl font-extrabold tabular-nums">
            {formatINR(summary.vyaparTotal)}
          </div>
          <div className="mt-1 text-[11px] font-medium text-amber-50/95">
            Shop operating expense · Separate from commission income
          </div>
        </button>

        <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 via-white to-violet-50 p-4 shadow-sm flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-indigo-900">
              <Users className="h-4 w-4 text-indigo-600" />
              Member Split (Suraj · Jagdish · Sanjay)
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {EXPENSE_MEMBERS.map((m) => {
              const active = filterMember === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setFilterMember((prev) => (prev === m ? 'all' : m))}
                  className={`rounded-xl border px-2 py-1.5 text-left transition-all ${
                    active
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                      : 'border-indigo-100 bg-white text-slate-800 hover:border-indigo-300'
                  }`}
                >
                  <div className={`text-[10px] font-bold ${active ? 'text-indigo-100' : 'text-slate-500'}`}>
                    {m}
                  </div>
                  <div className="font-mono text-xs font-extrabold tabular-nums">
                    {formatINR(summary.byMember[m].total)}
                  </div>
                  <div className={`text-[9px] tabular-nums ${active ? 'text-indigo-100' : 'text-slate-500'}`}>
                    G:{formatINR(summary.byMember[m].ghar).replace('₹', '')} · V:
                    {formatINR(summary.byMember[m].vyapar).replace('₹', '')}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Add Expense Form */}
      <section className="rounded-2xl border border-slate-200/90 bg-white/95 p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="font-display text-base font-extrabold text-slate-900">
              Record New Expense (Category + Member Sub-Head)
            </h2>
            <p className="text-xs text-slate-600">
              Every expense tags <strong>Ghar</strong> or <strong>Vyapar</strong> + Member (
              <strong>Suraj / Jagdish / Sanjay</strong>). Personal/family spend never touches Vyapar
              commission.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
            <ShieldCheck className="h-3.5 w-3.5" />
            Commission-Safe Separation
          </span>
        </div>

        {successMsg && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-900">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              {successMsg}
            </span>
            <button type="button" onClick={() => setSuccessMsg('')}>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        {errMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800">
            {errMsg}
          </div>
        )}

        <form onSubmit={handleOpenConfirm} className="space-y-3.5">
          {/* Category + Member Pills */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-extrabold uppercase tracking-wide text-slate-600">
                1. Expense Category
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCategory('ghar')}
                  className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-extrabold transition-all ${
                    category === 'ghar'
                      ? 'border-rose-500 bg-gradient-to-r from-rose-500 to-pink-600 text-white shadow-xs'
                      : 'border-rose-200 bg-rose-50/70 text-rose-900 hover:bg-rose-100'
                  }`}
                >
                  <Home className="h-4 w-4 shrink-0" />
                  <span>Ghar Kharch</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCategory('vyapar')}
                  className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-extrabold transition-all ${
                    category === 'vyapar'
                      ? 'border-amber-500 bg-gradient-to-r from-amber-500 to-orange-600 text-white shadow-xs'
                      : 'border-amber-200 bg-amber-50/70 text-amber-900 hover:bg-amber-100'
                  }`}
                >
                  <Store className="h-4 w-4 shrink-0" />
                  <span>Vyapar Kharch</span>
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-extrabold uppercase tracking-wide text-slate-600">
                2. Person / Member Tag
              </label>
              <div className="grid grid-cols-3 gap-2">
                {EXPENSE_MEMBERS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMember(m)}
                    className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs font-extrabold transition-all ${
                      member === m
                        ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                        : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/60'
                    }`}
                  >
                    <User className="h-3.5 w-3.5 shrink-0" />
                    <span>{m}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Account + Amount + Note */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-4 space-y-1">
              <label className="block text-[11px] font-bold text-slate-600">
                Paid From (Cash / Bank / Portal)
              </label>
              <select
                value={resolvedPayAccId}
                onChange={(e) => setPaidFromAccountId(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900"
              >
                {eligiblePayAccounts.map((a) => {
                  const d = getDisplayBalance(a);
                  return (
                    <option key={a.id} value={a.id}>
                      {a.name} ({formatINR(d.absAmount)} {d.side})
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="sm:col-span-3 space-y-1">
              <label className="block text-[11px] font-bold text-slate-600">Amount (₹)</label>
              <input
                type="number"
                min="1"
                step="any"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
                placeholder="e.g. 500"
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-sm font-extrabold text-slate-900"
              />
            </div>

            <div className="sm:col-span-5 space-y-1">
              <label className="block text-[11px] font-bold text-slate-600">Reason / Narration</label>
              <input
                type="text"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder={
                  category === 'ghar' ? 'e.g. Ration, Electricity, Medicine' : 'e.g. Tea, Paper, WiFi'
                }
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {presets.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setNoteText(p)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-blue-300 hover:bg-blue-50"
                >
                  + {p}
                </button>
              ))}
            </div>
            <button
              type="submit"
              className={`inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold text-white shadow-sm ${
                category === 'ghar'
                  ? 'bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-700 hover:to-pink-700'
                  : 'bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700'
              }`}
            >
              <Plus className="h-4 w-4" />
              Review &amp; Save {category === 'ghar' ? 'Ghar Kharch' : 'Vyapar Kharch'}
            </button>
          </div>
        </form>
      </section>

      {/* Independent Filters + Expense List */}
      <section className="rounded-2xl border border-slate-200/90 bg-white/95 shadow-xs overflow-hidden">
        <div className="border-b border-slate-200 px-4 py-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Expense History ({filteredItems.length} entries · Filtered Total:{' '}
                <span className="font-mono text-rose-700">{formatINR(filteredTotal)}</span>)
              </h3>
              <p className="text-[11px] text-slate-500">
                Filter independently by Category (Ghar / Vyapar) and Member (Suraj / Jagdish / Sanjay)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(['today', '7days', '30days', 'all'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setFilterPeriod(p)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                    filterPeriod === p
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {p === 'today' ? 'Today' : p === '7days' ? '7 Days' : p === '30days' ? '30 Days' : 'All'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Category Filter */}
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-bold">
              {(
                [
                  { id: 'all', label: 'All Types' },
                  { id: 'ghar', label: '🏠 Ghar Kharch' },
                  { id: 'vyapar', label: '🏪 Vyapar Kharch' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilterCategory(opt.id)}
                  className={`rounded-lg px-2.5 py-1 transition-colors ${
                    filterCategory === opt.id
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Member Filter */}
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-bold">
              {(['all', ...EXPENSE_MEMBERS] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setFilterMember(m)}
                  className={`rounded-lg px-2.5 py-1 transition-colors ${
                    filterMember === m
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m === 'all' ? 'All Members' : m}
                </button>
              ))}
            </div>

            <div className="relative flex-1 min-w-[180px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search expense reason, account, ₹..."
                className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 text-xs"
              />
            </div>
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No expenses match the selected Category, Member &amp; Period filters.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredItems.map(({ tx, meta }) => {
              const fromAcc = accMap[tx.from_account_id];
              const isGhar = meta.category === 'ghar';
              const m = meta.member || 'Suraj';
              return (
                <div
                  key={tx.id}
                  className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 hover:bg-slate-50/80"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-extrabold ${
                          isGhar
                            ? 'border-rose-200 bg-rose-50 text-rose-800'
                            : 'border-amber-200 bg-amber-50 text-amber-800'
                        }`}
                      >
                        {isGhar ? '🏠 Ghar Kharch' : '🏪 Vyapar Kharch'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-extrabold ${MEMBER_BADGE_STYLES[m]}`}
                      >
                        <User className="h-2.5 w-2.5" />
                        {m}
                      </span>
                      {fromAcc && (
                        <button
                          type="button"
                          onClick={() => onOpenPassbook?.(fromAcc)}
                          className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:text-blue-700"
                        >
                          Paid via: {fromAcc.name}
                        </button>
                      )}
                    </div>
                    <div className="text-xs font-bold text-slate-900">
                      {meta.cleanNote || (isGhar ? 'Ghar Kharch' : 'Vyapar Kharch')}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {new Date(tx.created_at).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      · Entry #{tx.id}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`font-mono text-sm font-extrabold tabular-nums ${
                        isGhar ? 'text-rose-700' : 'text-amber-700'
                      }`}
                    >
                      -{formatINR(tx.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRequestTxAction('undo', [tx])}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                      title="Undo expense & restore paid-from balance"
                    >
                      <Undo2 className="h-3 w-3" />
                      Undo
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Confirmation Modal ("क्या यह सही है?") */}
      {confirmPending && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div
              className={`flex items-center justify-between gap-2 border-b px-5 py-3.5 ${
                confirmPending.category === 'ghar'
                  ? 'border-rose-200 bg-rose-50'
                  : 'border-amber-200 bg-amber-50'
              }`}
            >
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  क्या यह सही है? (Confirm Expense)
                </h3>
                <p className="text-xs font-semibold text-slate-600">
                  {confirmPending.category === 'ghar' ? '🏠 Ghar Kharch (Personal)' : '🏪 Vyapar Kharch (Shop)'}{' '}
                  · {confirmPending.member}
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmPending(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-600 font-semibold">Category:</span>
                  <span className="font-extrabold text-slate-900">
                    {confirmPending.category === 'ghar' ? 'Ghar Kharch (Drawings)' : 'Vyapar Kharch (ITR)'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 font-semibold">Member:</span>
                  <span className="font-extrabold text-indigo-700">{confirmPending.member}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 font-semibold">Amount:</span>
                  <span className="font-mono font-extrabold text-rose-700">
                    {formatINR(confirmPending.amount)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 font-semibold">Reason:</span>
                  <span className="font-bold text-slate-800 text-right">{confirmPending.note}</span>
                </div>
              </div>

              {pendingAcc && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3">
                  <div className="text-[11px] font-bold text-blue-900 mb-1">
                    Account Impact ({pendingAcc.name})
                  </div>
                  <div className="font-mono text-xs font-extrabold text-slate-900">
                    {formatRawBalance(pendingBeforeRaw)} → {formatRawBalance(pendingAfterRaw)}
                  </div>
                  <div className="mt-1 text-[10px] font-semibold text-emerald-700">
                    ✓ Vyapar Commission accounts remain completely untouched.
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmPending(null)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 font-bold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleExecuteConfirm}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Confirm &amp; Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
