import React, { useMemo, useState } from 'react';
import {
  Bell,
  BellRing,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  ScanLine,
  Search,
  Sparkles,
  Undo2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  BucketUndoRedoAction,
  MonthlyEmiSchedule,
  ShopAccount,
  ShopTransaction,
  StaffMember,
  UdhariReminderMeta,
  WalkInCustomer,
} from '../types/hisab';
import {
  formatINR,
  formatRawBalance,
  getAccountBucket,
  getAccountVisualMeta,
  getBaseCategory,
  getSpecialKhataKind,
  isZeroImpactVerification,
} from '../lib/accounting';
import { matchesAccountMultiFieldQuery, resolveAccountEffectiveMobile } from '../lib/accountSearch';
import {
  addDaysToLocalDate,
  buildUdhariWhatsAppMessage,
  buildWhatsAppUrl,
  formatReadableDate,
  getDueReminderStatus,
  getLocalDateKey,
} from '../lib/remindersAndEmiVault';
import {
  DhanlaxmiSmartCommandBar,
  type SmartCommandConfirmExecution,
} from './DhanlaxmiSmartCommandBar';
import {
  BatchScanReminderModal,
  type BatchUdhariImportConfirmPayload,
} from './BatchScanReminderModal';

export interface SourceToUdhariPayload {
  direction: 'give' | 'receive';
  existingAccountId?: string;
  customerName: string;
  mobile: string;
  amount: number;
  sourceAccountId: string;
  dueDate: string;
  autoWhatsAppEnabled: boolean;
  note: string;
}

interface DedicatedUdhariSectionProps {
  accounts: ShopAccount[];
  transactions: ShopTransaction[];
  walkInCustomers: WalkInCustomer[];
  accountMobiles: Record<string, string>;
  udhariReminders: Record<string, UdhariReminderMeta>;
  emiSchedules: MonthlyEmiSchedule[];
  staff: StaffMember;
  onSourceToUdhari: (payload: SourceToUdhariPayload) => Promise<void>;
  onSaveUdhariReminder: (accountId: string, patch: Partial<UdhariReminderMeta>) => Promise<void>;
  onUpdateAccountMobile: (account: ShopAccount, nextMobile: string) => Promise<void>;
  onOpenPassbook: (account: ShopAccount) => void;
  onExecuteSmartCommand: (payload: SmartCommandConfirmExecution) => Promise<void>;
  onBatchImportUdhari?: (payload: BatchUdhariImportConfirmPayload) => Promise<void>;
  latestBatchUdhariUndo?: BucketUndoRedoAction | null;
  onUndoBatchUdhariImport?: (action: BucketUndoRedoAction) => void;
}

type SourceFilterTab = 'all' | 'cash_galla' | 'portal' | 'bank_upi';
type UdhariFilterTab = 'all' | 'overdue' | 'due_today' | 'upcoming' | 'pending';

export const DedicatedUdhariSection: React.FC<DedicatedUdhariSectionProps> = ({
  accounts,
  transactions,
  walkInCustomers,
  accountMobiles,
  udhariReminders,
  emiSchedules,
  staff,
  onSourceToUdhari,
  onSaveUdhariReminder,
  onUpdateAccountMobile,
  onOpenPassbook,
  onExecuteSmartCommand,
  onBatchImportUdhari,
  latestBatchUdhariUndo,
  onUndoBatchUdhariImport,
}) => {
  const todayKey = getLocalDateKey();

  const udhariAccounts = useMemo(
    () =>
      accounts
        .filter((a) => getAccountBucket(a) === 'bucket2' && getSpecialKhataKind(a) === null)
        .sort((a, b) => Math.abs(Number(b.balance || 0)) - Math.abs(Number(a.balance || 0))),
    [accounts]
  );

  const assetAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => getAccountBucket(a) === 'bucket1' && getSpecialKhataKind(a) === null
      ),
    [accounts]
  );

  const cashGallaAcc = useMemo(
    () =>
      assetAccounts.find((a) => /cash\s*galla/i.test(a.name)) ||
      assetAccounts.find((a) => getBaseCategory(a.category).toLowerCase().includes('cash')) ||
      assetAccounts[0],
    [assetAccounts]
  );

  // Form state for Source-to-Udhari accounting
  const [direction, setDirection] = useState<'give' | 'receive'>('give');
  const [selectedExistingId, setSelectedExistingId] = useState<string>('');
  const [customerName, setCustomerName] = useState('');
  const [mobile, setMobile] = useState('');
  const [amountText, setAmountText] = useState('');
  const [sourceGroup, setSourceGroup] = useState<SourceFilterTab>('cash_galla');
  const [sourceAccountId, setSourceAccountId] = useState<string>(cashGallaAcc?.id || '');
  const [dueDate, setDueDate] = useState<string>(() => addDaysToLocalDate(todayKey, 1));
  const [autoWhatsApp, setAutoWhatsApp] = useState(true);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // Table filter & inline edit state
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<UdhariFilterTab>('all');
  const [editingDateId, setEditingDateId] = useState<string | null>(null);
  const [editingMobileId, setEditingMobileId] = useState<string | null>(null);
  const [editingMobileVal, setEditingMobileVal] = useState('');
  const [waPreviewModal, setWaPreviewModal] = useState<{
    account: ShopAccount;
    mobile: string;
    message: string;
    waUrl: string | null;
  } | null>(null);
  const [copiedWa, setCopiedWa] = useState(false);
  const [scanModalOpen, setScanModalOpen] = useState(false);

  const filteredSources = useMemo(() => {
    if (sourceGroup === 'all') return assetAccounts;
    if (sourceGroup === 'cash_galla') {
      const list = assetAccounts.filter(
        (a) =>
          /cash|galla/i.test(a.name) || getBaseCategory(a.category).toLowerCase().includes('cash')
      );
      return list.length > 0 ? list : assetAccounts;
    }
    if (sourceGroup === 'portal') {
      const list = assetAccounts.filter((a) =>
        getBaseCategory(a.category).toLowerCase().includes('portal')
      );
      return list.length > 0 ? list : assetAccounts;
    }
    const list = assetAccounts.filter((a) =>
      getBaseCategory(a.category).toLowerCase().includes('bank')
    );
    return list.length > 0 ? list : assetAccounts;
  }, [assetAccounts, sourceGroup]);

  const effectiveSourceId =
    filteredSources.find((a) => a.id === sourceAccountId)?.id ||
    filteredSources[0]?.id ||
    assetAccounts[0]?.id ||
    '';

  const handlePickSourceGroup = (grp: SourceFilterTab) => {
    setSourceGroup(grp);
    if (grp === 'cash_galla' && cashGallaAcc) {
      setSourceAccountId(cashGallaAcc.id);
    } else if (grp === 'portal') {
      const firstPortal = assetAccounts.find((a) =>
        getBaseCategory(a.category).toLowerCase().includes('portal')
      );
      if (firstPortal) setSourceAccountId(firstPortal.id);
    } else if (grp === 'bank_upi') {
      const firstBank = assetAccounts.find((a) =>
        getBaseCategory(a.category).toLowerCase().includes('bank')
      );
      if (firstBank) setSourceAccountId(firstBank.id);
    }
  };

  const handleSelectExistingCustomer = (accId: string) => {
    setSelectedExistingId(accId);
    if (!accId) {
      setCustomerName('');
      setMobile('');
      return;
    }
    const acc = udhariAccounts.find((a) => a.id === accId);
    if (acc) {
      setCustomerName(acc.name);
      const effMob = resolveAccountEffectiveMobile(acc, accountMobiles, walkInCustomers);
      setMobile(effMob);
      const existingRem = udhariReminders[acc.id];
      if (existingRem?.dueDate) setDueDate(existingRem.dueDate);
      if (existingRem) setAutoWhatsApp(existingRem.autoWhatsAppEnabled);
    }
  };

  const latestUdhariTxByAcc = useMemo(() => {
    const map: Record<string, ShopTransaction> = {};
    for (const tx of transactions) {
      if (isZeroImpactVerification(tx)) continue;
      if (tx.from_account_id && !map[tx.from_account_id]) map[tx.from_account_id] = tx;
      if (tx.to_account_id && !map[tx.to_account_id]) map[tx.to_account_id] = tx;
    }
    return map;
  }, [transactions]);

  const dueSummary = useMemo(() => {
    let overdue = 0;
    let dueToday = 0;
    let upcoming = 0;
    let totalReceivable = 0;
    const autoDueList: Array<{
      account: ShopAccount;
      pendingAmt: number;
      dueDate: string;
      status: 'overdue' | 'due_today';
      mobile: string;
      message: string;
      waUrl: string | null;
    }> = [];

    for (const acc of udhariAccounts) {
      const raw = Number(acc.balance || 0);
      const pendingAmt = raw < 0 ? Math.abs(raw) : 0;
      totalReceivable += pendingAmt;
      const rem = udhariReminders[acc.id];
      const dInfo = getDueReminderStatus(rem?.dueDate, todayKey);
      if (dInfo.status === 'overdue' && pendingAmt > 0.01) overdue++;
      if (dInfo.status === 'due_today' && pendingAmt > 0.01) dueToday++;
      if ((dInfo.status === 'due_tomorrow' || dInfo.status === 'upcoming') && pendingAmt > 0.01)
        upcoming++;

      if (
        pendingAmt > 0.01 &&
        (dInfo.status === 'overdue' || dInfo.status === 'due_today')
      ) {
        const mob = resolveAccountEffectiveMobile(acc, accountMobiles, walkInCustomers);
        const msg = buildUdhariWhatsAppMessage({
          customerName: acc.name,
          pendingAmount: pendingAmt,
          dueDate: rem?.dueDate,
        });
        autoDueList.push({
          account: acc,
          pendingAmt,
          dueDate: rem?.dueDate || todayKey,
          status: dInfo.status,
          mobile: mob,
          message: msg,
          waUrl: buildWhatsAppUrl(mob, msg),
        });
      }
    }

    return { overdue, dueToday, upcoming, totalReceivable, autoDueList };
  }, [udhariAccounts, udhariReminders, todayKey, accountMobiles, walkInCustomers]);

  const visibleAccounts = useMemo(() => {
    const q = search.trim();
    return udhariAccounts.filter((acc) => {
      const raw = Number(acc.balance || 0);
      const pendingAmt = raw < 0 ? Math.abs(raw) : 0;
      const rem = udhariReminders[acc.id];
      const dInfo = getDueReminderStatus(rem?.dueDate, todayKey);

      if (tab === 'overdue' && !(dInfo.status === 'overdue' && pendingAmt > 0.01)) return false;
      if (tab === 'due_today' && !(dInfo.status === 'due_today' && pendingAmt > 0.01)) return false;
      if (
        tab === 'upcoming' &&
        !((dInfo.status === 'due_tomorrow' || dInfo.status === 'upcoming') && pendingAmt > 0.01)
      )
        return false;
      if (tab === 'pending' && pendingAmt < 0.01) return false;

      if (q) {
        const matchesAcc = matchesAccountMultiFieldQuery(acc, q, accountMobiles, walkInCustomers);
        const matchesDate = (rem?.dueDate || '').includes(q);
        if (!matchesAcc && !matchesDate) return false;
      }
      return true;
    });
  }, [udhariAccounts, udhariReminders, todayKey, tab, search, accountMobiles, walkInCustomers]);

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Math.max(0, Number(amountText || 0));
    const cleanName = customerName.trim();
    if (!cleanName) {
      setFeedback({ ok: false, msg: 'Customer name darj karein (e.g. Ramesh).' });
      return;
    }
    if (amt <= 0) {
      setFeedback({ ok: false, msg: 'Valid Udhari amount (₹) darj karein.' });
      return;
    }
    if (!effectiveSourceId) {
      setFeedback({ ok: false, msg: 'Source Assets account chunein (Cash Galla / Bank / Portal).' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      await onSourceToUdhari({
        direction,
        existingAccountId: selectedExistingId || undefined,
        customerName: cleanName,
        mobile: mobile.trim(),
        amount: amt,
        sourceAccountId: effectiveSourceId,
        dueDate,
        autoWhatsAppEnabled: autoWhatsApp,
        note: note.trim(),
      });
      const srcName = assetAccounts.find((a) => a.id === effectiveSourceId)?.name || 'Assets';
      setFeedback({
        ok: true,
        msg:
          direction === 'give'
            ? `Saved! ${formatINR(amt)} deducted from ${srcName} → Debited to "${cleanName}" Udhari (Due: ${formatReadableDate(dueDate)}).`
            : `Saved! ${formatINR(amt)} received from "${cleanName}" → Credited into ${srcName}.`,
      });
      setAmountText('');
      setNote('');
      if (!selectedExistingId) {
        setCustomerName('');
        setMobile('');
      }
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setSaving(false);
    }
  };

  const openWhatsAppReminder = (acc: ShopAccount) => {
    const mob = resolveAccountEffectiveMobile(acc, accountMobiles, walkInCustomers);
    const pendingAmt = Math.abs(Number(acc.balance || 0));
    const rem = udhariReminders[acc.id];
    const message = buildUdhariWhatsAppMessage({
      customerName: acc.name,
      pendingAmount: pendingAmt,
      dueDate: rem?.dueDate,
    });
    const waUrl = buildWhatsAppUrl(mob, message);
    setCopiedWa(false);
    setWaPreviewModal({ account: acc, mobile: mob, message, waUrl });
  };

  const markReminderSent = async (accId: string) => {
    await onSaveUdhariReminder(accId, { lastRemindedAt: new Date().toISOString() });
  };

  return (
    <div className="space-y-4">
      {/* 1. Prominent Dhanlaxmi AI Voice / Smart Command Bar inside Udhari */}
      <DhanlaxmiSmartCommandBar
        accounts={accounts}
        emiSchedules={emiSchedules}
        accountMobiles={accountMobiles}
        contextHint="udhari"
        onExecuteSmartCommand={onExecuteSmartCommand}
      />

      {/* 2. Summary Header + Automated Due-Date WhatsApp Trigger Banner */}
      <section className="rounded-2xl border border-amber-200 bg-white/95 p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-extrabold text-slate-900">
              Udhari (Market) — Customer Khata, Due Dates &amp; Auto WhatsApp Reminders
            </h2>
            <p className="text-xs text-slate-600">
              Individual customer Udhari accounts with source deduction (Cash Galla / Portal / Bank) &amp; Undo/Redo
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 font-mono font-extrabold text-amber-900 tabular-nums">
              Total Receivable: {formatINR(dueSummary.totalReceivable)} Dr.
            </div>
            {dueSummary.overdue > 0 && (
              <span className="rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 font-bold text-rose-800">
                {dueSummary.overdue} Overdue
              </span>
            )}
            {dueSummary.dueToday > 0 && (
              <span className="rounded-xl border border-orange-200 bg-orange-50 px-2.5 py-1.5 font-bold text-orange-800">
                {dueSummary.dueToday} Due Today
              </span>
            )}
            {onBatchImportUdhari && (
              <button
                type="button"
                onClick={() => setScanModalOpen(true)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-600 via-orange-600 to-rose-600 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-sm hover:opacity-95"
              >
                <ScanLine className="h-4 w-4" />
                <span>Scan / Upload Udhari List (PDF / Photo)</span>
              </button>
            )}
          </div>
        </div>

        {latestBatchUdhariUndo && onUndoBatchUdhariImport && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs">
            <div className="font-bold text-rose-900">
              Last Batch Udhari Import: {latestBatchUdhariUndo.label}
            </div>
            <button
              type="button"
              onClick={() => onUndoBatchUdhariImport(latestBatchUdhariUndo)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1 text-[11px] font-extrabold text-white hover:bg-rose-700"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Undo Entire Import
            </button>
          </div>
        )}

        {/* Auto WhatsApp Due-Date Alert Queue */}
        {dueSummary.autoDueList.length > 0 && (
          <div className="rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50 via-amber-50/70 to-emerald-50 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-950">
                <BellRing className="h-4 w-4 text-emerald-700 shrink-0" />
                <span>
                  Auto WhatsApp Reminder Trigger: {dueSummary.autoDueList.length} customer(s) due today or overdue
                </span>
              </div>
              <span className="text-[11px] font-semibold text-emerald-800">
                Includes Shop Name &amp; Exact Due Amount
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {dueSummary.autoDueList.slice(0, 5).map((item) =>
                item.waUrl ? (
                  <a
                    key={item.account.id}
                    href={item.waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => markReminderSent(item.account.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-2xs hover:bg-emerald-700"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>
                      WhatsApp {item.account.name} ({formatINR(item.pendingAmt)})
                    </span>
                  </a>
                ) : (
                  <button
                    key={item.account.id}
                    type="button"
                    onClick={() => openWhatsAppReminder(item.account)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-bold text-amber-900 hover:bg-amber-50"
                  >
                    <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                    <span>
                      Remind {item.account.name} ({formatINR(item.pendingAmt)})
                    </span>
                  </button>
                )
              )}
            </div>
          </div>
        )}
      </section>

      {/* 3. Source-to-Udhari Quick Entry Form (Cash Galla / Portal / Bank -> Individual Udhari Account) */}
      <section className="rounded-2xl border border-blue-200/90 bg-white/95 p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-blue-700" />
            <h3 className="text-sm font-extrabold text-slate-900">
              Give / Recover Udhari (Auto Account + Source Deduction + Due Reminder)
            </h3>
          </div>
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setDirection('give')}
              className={`rounded-lg px-3 py-1.5 transition-colors ${
                direction === 'give'
                  ? 'bg-amber-600 text-white shadow-2xs'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              Udhari Diya (+Receivable)
            </button>
            <button
              type="button"
              onClick={() => setDirection('receive')}
              className={`rounded-lg px-3 py-1.5 transition-colors ${
                direction === 'receive'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              Udhari Wapsi (Jama Mila)
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmitForm} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Existing Udhari Customer (Optional)
              </label>
              <select
                value={selectedExistingId}
                onChange={(e) => handleSelectExistingCustomer(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900"
              >
                <option value="">+ Create / Match by Name</option>
                {udhariAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({formatRawBalance(acc.balance)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Customer Name *
              </label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => {
                  setCustomerName(e.target.value);
                  if (selectedExistingId) setSelectedExistingId('');
                }}
                placeholder="e.g. Ramesh Kumar"
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-900"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Mobile Number (WhatsApp)
              </label>
              <input
                type="tel"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="10-digit mobile"
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-xs font-semibold text-slate-900"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Amount (₹) *</label>
              <input
                type="number"
                min="1"
                step="any"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
                placeholder="e.g. 500"
                className="h-10 w-full rounded-xl border border-amber-300 bg-white px-3 font-mono text-sm font-extrabold text-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end text-xs">
            {/* Explicit Source Account Picker */}
            <div className="lg:col-span-5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <label className="font-bold text-slate-700">
                  {direction === 'give'
                    ? 'Source Account (Deduct Assets From):'
                    : 'Deposit Into (Add Assets To):'}
                </label>
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[10px] font-bold">
                  {(
                    [
                      { id: 'cash_galla', label: 'Cash Galla' },
                      { id: 'portal', label: 'Portal' },
                      { id: 'bank_upi', label: 'Bank / UPI' },
                      { id: 'all', label: 'All Assets' },
                    ] as const
                  ).map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => handlePickSourceGroup(g.id)}
                      className={`rounded-md px-2 py-0.5 transition-colors ${
                        sourceGroup === g.id
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>
              <select
                value={effectiveSourceId}
                onChange={(e) => setSourceAccountId(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900"
              >
                {filteredSources.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({getBaseCategory(acc.category)} · {formatRawBalance(acc.balance)})
                  </option>
                ))}
              </select>
            </div>

            {/* Due Date & Quick Chips */}
            <div className="lg:col-span-4 space-y-1.5">
              <div className="flex items-center justify-between gap-1">
                <label className="font-bold text-slate-700">Reminder Due Date:</label>
                <div className="flex items-center gap-1">
                  {[
                    { label: 'Aaj', days: 0 },
                    { label: 'Kal', days: 1 },
                    { label: 'Parso', days: 2 },
                    { label: '+7d', days: 7 },
                  ].map((c) => {
                    const dk = addDaysToLocalDate(todayKey, c.days);
                    return (
                      <button
                        key={c.label}
                        type="button"
                        onClick={() => setDueDate(dk)}
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                          dueDate === dk
                            ? 'border-amber-600 bg-amber-600 text-white'
                            : 'border-amber-200 bg-amber-50 text-amber-900'
                        }`}
                      >
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="h-10 flex-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-900"
                />
                <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 whitespace-nowrap cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoWhatsApp}
                    onChange={(e) => setAutoWhatsApp(e.target.checked)}
                    className="h-4 w-4 rounded border-emerald-400 text-emerald-600"
                  />
                  <span>Auto WA</span>
                </label>
              </div>
            </div>

            <div className="lg:col-span-3 flex flex-col gap-1.5">
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Note (optional)"
                className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800"
              />
            </div>
          </div>

          {feedback && (
            <div
              className={`rounded-xl border px-3 py-2 text-xs font-bold ${
                feedback.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {feedback.msg}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <span className="text-[11px] font-medium text-slate-500">
              Staff: <strong className="text-slate-800">{staff}</strong> · Full Undo/Redo + Balance History active
            </span>
            <button
              type="submit"
              disabled={saving}
              className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-5 py-2 text-xs font-extrabold text-white shadow-xs transition-opacity hover:opacity-95 disabled:opacity-50 ${
                direction === 'give'
                  ? 'bg-gradient-to-r from-amber-500 via-amber-600 to-orange-600'
                  : 'bg-gradient-to-r from-emerald-600 to-teal-600'
              }`}
            >
              <Plus className="h-4 w-4" />
              <span>
                {saving
                  ? 'Posting to Supabase...'
                  : direction === 'give'
                  ? 'Give Udhari & Set Reminder'
                  : 'Record Udhari Wapsi'}
              </span>
            </button>
          </div>
        </form>
      </section>

      {/* 4. Udhari Accounts Table with Dedicated Reminder & Due Date Column + Auto WhatsApp */}
      <section className="rounded-2xl border border-slate-200 bg-white/95 shadow-xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `All (${udhariAccounts.length})` },
                { id: 'overdue', label: `Overdue (${dueSummary.overdue})` },
                { id: 'due_today', label: `Due Today (${dueSummary.dueToday})` },
                { id: 'upcoming', label: `Upcoming (${dueSummary.upcoming})` },
                { id: 'pending', label: 'Pending > ₹0' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                  tab === t.id
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, mobile or YYYY-MM-DD..."
              className="h-9 w-full rounded-xl border border-slate-300 bg-white pl-8 pr-3 text-xs font-medium text-slate-900"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-extrabold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-4 py-3">Customer &amp; Mobile</th>
                <th className="px-4 py-3">Pending Udhari</th>
                <th className="px-4 py-3">Reminder &amp; Due Date</th>
                <th className="px-4 py-3 text-right">Auto WhatsApp &amp; Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleAccounts.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-500">
                    No Udhari accounts match this filter. Use the form or Dhanlaxmi AI above to add one!
                  </td>
                </tr>
              ) : (
                visibleAccounts.map((acc) => {
                  const vis = getAccountVisualMeta(acc);
                  const mob = resolveAccountEffectiveMobile(acc, accountMobiles, walkInCustomers);
                  const rem = udhariReminders[acc.id];
                  const dueInfo = getDueReminderStatus(rem?.dueDate, todayKey);
                  const pendingAmt = Number(acc.balance || 0) < 0 ? Math.abs(Number(acc.balance || 0)) : 0;
                  const msg = buildUdhariWhatsAppMessage({
                    customerName: acc.name,
                    pendingAmount: pendingAmt || Math.abs(Number(acc.balance || 0)),
                    dueDate: rem?.dueDate,
                  });
                  const waUrl = buildWhatsAppUrl(mob, msg);
                  const lastTx = latestUdhariTxByAcc[acc.id];

                  return (
                    <tr key={acc.id} className="hover:bg-sky-50/35 transition-colors">
                      {/* 1. Customer & Mobile */}
                      <td className="px-4 py-3 align-top">
                        <div className="font-extrabold text-slate-900 text-sm">{acc.name}</div>
                        {editingMobileId === acc.id ? (
                          <div className="mt-1 flex items-center gap-1">
                            <input
                              type="tel"
                              value={editingMobileVal}
                              onChange={(e) => setEditingMobileVal(e.target.value)}
                              placeholder="10-digit mobile"
                              className="h-7 w-32 rounded-lg border border-blue-300 px-2 font-mono text-[11px]"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                await onUpdateAccountMobile(acc, editingMobileVal);
                                setEditingMobileId(null);
                              }}
                              className="inline-flex h-7 items-center rounded-lg bg-emerald-600 px-2 text-[10px] font-bold text-white"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingMobileId(null)}
                              className="inline-flex h-7 items-center rounded-lg border border-slate-200 px-1.5 text-[10px] text-slate-600"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMobileId(acc.id);
                              setEditingMobileVal(mob);
                            }}
                            className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline"
                          >
                            <Phone className="h-3 w-3" />
                            <span>{mob || 'Add Mobile Number'}</span>
                            <Pencil className="h-2.5 w-2.5 opacity-70" />
                          </button>
                        )}
                        {lastTx && (
                          <div className="mt-0.5 text-[10px] text-slate-500 truncate max-w-[230px]">
                            Last: {formatINR(lastTx.amount)} · {new Date(lastTx.created_at).toLocaleDateString('en-IN')}
                          </div>
                        )}
                      </td>

                      {/* 2. Pending Balance */}
                      <td className="px-4 py-3 align-top">
                        <div className={`font-mono text-sm font-extrabold tabular-nums ${vis.textClass}`}>
                          {formatRawBalance(vis.raw)}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setDirection('give');
                              handleSelectExistingCustomer(acc.id);
                            }}
                            className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-900 hover:bg-amber-100"
                          >
                            + Give Udhari
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDirection('receive');
                              handleSelectExistingCustomer(acc.id);
                            }}
                            className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-900 hover:bg-emerald-100"
                          >
                            − Recover
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenPassbook(acc)}
                            className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                          >
                            <BookOpen className="h-2.5 w-2.5" />
                            Passbook
                          </button>
                        </div>
                      </td>

                      {/* 3. Dedicated Reminder & Due Date Column */}
                      <td className="px-4 py-3 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-extrabold ${
                              dueInfo.status === 'overdue'
                                ? 'border-rose-300 bg-rose-50 text-rose-800'
                                : dueInfo.status === 'due_today'
                                ? 'border-orange-300 bg-orange-50 text-orange-800'
                                : dueInfo.status === 'due_tomorrow' || dueInfo.status === 'upcoming'
                                ? 'border-blue-200 bg-blue-50 text-blue-800'
                                : 'border-slate-200 bg-slate-100 text-slate-600'
                            }`}
                          >
                            <Calendar className="h-3 w-3" />
                            {dueInfo.label}
                          </span>
                          {rem?.dueDate && (
                            <span className="font-mono text-[11px] font-bold text-slate-800">
                              {formatReadableDate(rem.dueDate)}
                            </span>
                          )}
                        </div>

                        {/* One-Tap Date Editing */}
                        {editingDateId === acc.id ? (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1">
                            <input
                              type="date"
                              value={rem?.dueDate || todayKey}
                              onChange={async (e) => {
                                await onSaveUdhariReminder(acc.id, { dueDate: e.target.value });
                                setEditingDateId(null);
                              }}
                              className="h-7 rounded-lg border border-blue-300 px-1.5 text-[11px] font-bold"
                            />
                            <button
                              type="button"
                              onClick={() => setEditingDateId(null)}
                              className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-600"
                            >
                              Done
                            </button>
                          </div>
                        ) : (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1">
                            {[
                              { label: 'Aaj', days: 0 },
                              { label: 'Kal', days: 1 },
                              { label: '+7d', days: 7 },
                            ].map((chip) => {
                              const targetDate = addDaysToLocalDate(todayKey, chip.days);
                              return (
                                <button
                                  key={chip.label}
                                  type="button"
                                  onClick={() =>
                                    onSaveUdhariReminder(acc.id, {
                                      dueDate: targetDate,
                                      autoWhatsAppEnabled: rem?.autoWhatsAppEnabled ?? true,
                                    })
                                  }
                                  className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                                    rem?.dueDate === targetDate
                                      ? 'border-amber-600 bg-amber-600 text-white'
                                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  {chip.label}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              onClick={() => setEditingDateId(acc.id)}
                              className="rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-800 hover:bg-blue-100"
                            >
                              Pick Date
                            </button>
                          </div>
                        )}
                      </td>

                      {/* 4. Auto WhatsApp Reminder Toggle + Instant Send Button */}
                      <td className="px-4 py-3 align-top text-right space-y-1.5">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onSaveUdhariReminder(acc.id, {
                                autoWhatsAppEnabled: !(rem?.autoWhatsAppEnabled ?? false),
                              })
                            }
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold ${
                              rem?.autoWhatsAppEnabled
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                : 'border-slate-200 bg-slate-50 text-slate-600'
                            }`}
                          >
                            <Bell className="h-3 w-3" />
                            <span>Auto WA: {rem?.autoWhatsAppEnabled ? 'ON' : 'OFF'}</span>
                          </button>

                          {waUrl ? (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => markReminderSent(acc.id)}
                              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-extrabold text-white shadow-2xs hover:bg-emerald-700"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              <span>Send WhatsApp Reminder</span>
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openWhatsAppReminder(acc)}
                              className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-[11px] font-extrabold text-emerald-900 hover:bg-emerald-100"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              <span>Send WhatsApp Reminder</span>
                            </button>
                          )}
                        </div>
                        {rem?.lastRemindedAt && (
                          <div className="text-[10px] text-emerald-700 font-medium">
                            Last sent: {new Date(rem.lastRemindedAt).toLocaleString('en-IN')}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* WhatsApp Preview / Mobile Prompt Modal */}
      {waPreviewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border-2 border-emerald-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-600 text-white">
                  <Sparkles className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    WhatsApp Udhari Reminder
                  </h3>
                  <div className="text-[11px] text-slate-500">
                    {waPreviewModal.account.name} ·{' '}
                    {waPreviewModal.mobile || 'No 10-digit mobile saved yet'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWaPreviewModal(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!waPreviewModal.mobile && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
                <div className="font-bold">
                  Mobile number missing — add mobile below or copy message:
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const val = (e.currentTarget.elements.namedItem('mobInput') as HTMLInputElement)
                      ?.value;
                    if (!val?.trim()) return;
                    await onUpdateAccountMobile(waPreviewModal.account, val.trim());
                    const nextUrl = buildWhatsAppUrl(val.trim(), waPreviewModal.message);
                    setWaPreviewModal({
                      ...waPreviewModal,
                      mobile: val.trim(),
                      waUrl: nextUrl,
                    });
                  }}
                  className="flex gap-2"
                >
                  <input
                    name="mobInput"
                    type="tel"
                    placeholder="Enter 10-digit mobile"
                    className="h-9 flex-1 rounded-lg border border-amber-300 bg-white px-2.5 font-mono text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-blue-600 px-3 text-xs font-bold text-white"
                  >
                    Save Mobile
                  </button>
                </form>
              </div>
            )}

            <pre className="whitespace-pre-wrap rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 font-sans text-xs text-slate-800 leading-relaxed">
              {waPreviewModal.message}
            </pre>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(waPreviewModal.message).catch(() => {});
                  setCopiedWa(true);
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                {copiedWa ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Message
                  </>
                )}
              </button>

              {waPreviewModal.waUrl && (
                <a
                  href={waPreviewModal.waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    markReminderSent(waPreviewModal.account.id);
                    setWaPreviewModal(null);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-extrabold text-white hover:bg-emerald-700"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Open WhatsApp &amp; Send</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {scanModalOpen && onBatchImportUdhari && (
        <BatchScanReminderModal
          mode="udhari"
          accounts={accounts}
          onClose={() => setScanModalOpen(false)}
          onConfirmUdhariImport={async (payload) => {
            await onBatchImportUdhari(payload);
            setFeedback({
              ok: true,
              msg: `Imported ${payload.items.length} Customer Udhari account(s) & set Due Date WhatsApp Reminders!`,
            });
          }}
        />
      )}
    </div>
  );
};
