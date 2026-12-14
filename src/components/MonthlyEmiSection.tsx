import React, { useMemo, useState } from 'react';
import {
  Bell,
  BellRing,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  IndianRupee,
  Landmark,
  MessageCircle,
  Pencil,
  Plus,
  ScanLine,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type {
  BucketUndoRedoAction,
  MonthlyEmiSchedule,
  ShopAccount,
  StaffMember,
} from '../types/hisab';
import {
  formatINR,
  formatRawBalance,
  getAccountBucket,
  getAccountVisualMeta,
  getBaseCategory,
  getSpecialKhataKind,
} from '../lib/accounting';
import {
  addDaysToLocalDate,
  addOneMonthToLocalDate,
  buildEmiWhatsAppMessage,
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
  type BatchEmiImportConfirmPayload,
} from './BatchScanReminderModal';

export interface CreateOrUpdateEmiInput {
  id?: string;
  title: string;
  partyName: string;
  mobile?: string;
  linkedLoanAccountId?: string;
  createLoanAccountOpening?: number;
  monthlyAmount: number;
  dueDate: string;
  totalInstallments: number;
  paidInstallments: number;
  autoWhatsAppReminder: boolean;
  reminderNote?: string;
}

export interface PayMonthlyEmiPayload {
  schedule: MonthlyEmiSchedule;
  amount: number;
  sourceAccountId: string;
  note: string;
  rollToNextMonth: boolean;
}

interface MonthlyEmiSectionProps {
  accounts: ShopAccount[];
  emiSchedules: MonthlyEmiSchedule[];
  accountMobiles: Record<string, string>;
  staff: StaffMember;
  onSaveEmiSchedule: (input: CreateOrUpdateEmiInput) => Promise<void>;
  onDeleteEmiSchedule: (scheduleId: string) => Promise<void>;
  onPayMonthlyEmi: (payload: PayMonthlyEmiPayload) => Promise<void>;
  onMarkEmiReminded: (scheduleId: string) => Promise<void>;
  onOpenPassbook: (account: ShopAccount) => void;
  onExecuteSmartCommand: (payload: SmartCommandConfirmExecution) => Promise<void>;
  onBatchImportEmis?: (payload: BatchEmiImportConfirmPayload) => Promise<void>;
  latestBatchEmiUndo?: BucketUndoRedoAction | null;
  onUndoBatchEmiImport?: (action: BucketUndoRedoAction) => void;
}

type SourceFilterTab = 'all' | 'cash_galla' | 'bank_upi' | 'portal';

export const MonthlyEmiSection: React.FC<MonthlyEmiSectionProps> = ({
  accounts,
  emiSchedules,
  accountMobiles,
  staff,
  onSaveEmiSchedule,
  onDeleteEmiSchedule,
  onPayMonthlyEmi,
  onMarkEmiReminded,
  onOpenPassbook,
  onExecuteSmartCommand,
  onBatchImportEmis,
  latestBatchEmiUndo,
  onUndoBatchEmiImport,
}) => {
  const todayKey = getLocalDateKey();

  const loanAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => getAccountBucket(a) === 'bucket3' && getSpecialKhataKind(a) === null
      ),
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

  // Add / Edit EMI Form
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState('');
  const [partyName, setPartyName] = useState('');
  const [mobile, setMobile] = useState('');
  const [linkedLoanId, setLinkedLoanId] = useState('');
  const [monthlyAmtText, setMonthlyAmtText] = useState('');
  const [dueDate, setDueDate] = useState(() => addDaysToLocalDate(todayKey, 1));
  const [totalInstText, setTotalInstText] = useState('12');
  const [paidInstText, setPaidInstText] = useState('0');
  const [autoWa, setAutoWa] = useState(true);
  const [remNote, setRemNote] = useState('');
  const [savingForm, setSavingForm] = useState(false);

  // Pay EMI Modal
  const [payTarget, setPayTarget] = useState<MonthlyEmiSchedule | null>(null);
  const [payAmtText, setPayAmtText] = useState('');
  const [sourceGroup, setSourceGroup] = useState<SourceFilterTab>('cash_galla');
  const [sourceAccountId, setSourceAccountId] = useState(cashGallaAcc?.id || '');
  const [rollNextMonth, setRollNextMonth] = useState(true);
  const [payNote, setPayNote] = useState('');
  const [paying, setPaying] = useState(false);

  // Alert / WhatsApp Preview Modal
  const [alertModal, setAlertModal] = useState<{
    schedule: MonthlyEmiSchedule;
    message: string;
    waUrl: string | null;
  } | null>(null);
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [scanModalOpen, setScanModalOpen] = useState(false);

  const summary = useMemo(() => {
    let totalMonthlyOutgo = 0;
    let overdueCount = 0;
    let dueTodayCount = 0;
    let totalRemainingCount = 0;
    const activeAlerts: MonthlyEmiSchedule[] = [];

    for (const emi of emiSchedules) {
      const remCount = Math.max(0, emi.totalInstallments - emi.paidInstallments);
      if (remCount <= 0 && emi.totalInstallments > 0) continue;
      totalMonthlyOutgo += emi.monthlyAmount;
      totalRemainingCount += remCount;
      const dInfo = getDueReminderStatus(emi.dueDate, todayKey);
      if (dInfo.status === 'overdue') {
        overdueCount++;
        activeAlerts.push(emi);
      } else if (dInfo.status === 'due_today' || dInfo.status === 'due_tomorrow') {
        if (dInfo.status === 'due_today') dueTodayCount++;
        activeAlerts.push(emi);
      }
    }

    return {
      totalMonthlyOutgo,
      overdueCount,
      dueTodayCount,
      totalRemainingCount,
      activeAlerts,
    };
  }, [emiSchedules, todayKey]);

  const filteredSources = useMemo(() => {
    if (sourceGroup === 'all') return assetAccounts;
    if (sourceGroup === 'cash_galla') {
      const list = assetAccounts.filter(
        (a) =>
          /cash|galla/i.test(a.name) || getBaseCategory(a.category).toLowerCase().includes('cash')
      );
      return list.length > 0 ? list : assetAccounts;
    }
    if (sourceGroup === 'bank_upi') {
      const list = assetAccounts.filter((a) =>
        getBaseCategory(a.category).toLowerCase().includes('bank')
      );
      return list.length > 0 ? list : assetAccounts;
    }
    const list = assetAccounts.filter((a) =>
      getBaseCategory(a.category).toLowerCase().includes('portal')
    );
    return list.length > 0 ? list : assetAccounts;
  }, [assetAccounts, sourceGroup]);

  const effectiveSourceId =
    filteredSources.find((a) => a.id === sourceAccountId)?.id ||
    filteredSources[0]?.id ||
    assetAccounts[0]?.id ||
    '';

  const openNewForm = () => {
    setEditingId(undefined);
    setTitle('');
    setPartyName('');
    setMobile('');
    setLinkedLoanId('');
    setMonthlyAmtText('');
    setDueDate(addDaysToLocalDate(todayKey, 1));
    setTotalInstText('12');
    setPaidInstText('0');
    setAutoWa(true);
    setRemNote('');
    setFormOpen(true);
  };

  const openEditForm = (emi: MonthlyEmiSchedule) => {
    setEditingId(emi.id);
    setTitle(emi.title);
    setPartyName(emi.partyName);
    setMobile(emi.mobile || '');
    setLinkedLoanId(emi.linkedLoanAccountId || '');
    setMonthlyAmtText(String(emi.monthlyAmount));
    setDueDate(emi.dueDate);
    setTotalInstText(String(emi.totalInstallments));
    setPaidInstText(String(emi.paidInstallments));
    setAutoWa(emi.autoWhatsAppReminder);
    setRemNote(emi.reminderNote || '');
    setFormOpen(true);
  };

  const handleSubmitEmiForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Math.max(0, Number(monthlyAmtText || 0));
    const cleanTitle = title.trim() || partyName.trim();
    if (!cleanTitle) {
      setFeedback({ ok: false, msg: 'EMI Title ya Financer Party ka naam darj karein.' });
      return;
    }
    if (amt <= 0) {
      setFeedback({ ok: false, msg: 'Valid Monthly EMI amount (₹) darj karein.' });
      return;
    }

    setSavingForm(true);
    setFeedback(null);
    try {
      await onSaveEmiSchedule({
        id: editingId,
        title: cleanTitle,
        partyName: partyName.trim() || cleanTitle,
        mobile: mobile.trim() || undefined,
        linkedLoanAccountId: linkedLoanId || undefined,
        monthlyAmount: amt,
        dueDate: dueDate || todayKey,
        totalInstallments: Math.max(1, Number(totalInstText || 12)),
        paidInstallments: Math.max(0, Number(paidInstText || 0)),
        autoWhatsAppReminder: autoWa,
        reminderNote: remNote.trim() || undefined,
      });
      setFeedback({
        ok: true,
        msg: editingId
          ? `Updated Monthly EMI "${cleanTitle}" (${formatINR(amt)} · Due ${formatReadableDate(dueDate)}).`
          : `Added Monthly EMI "${cleanTitle}" (${formatINR(amt)} · Due ${formatReadableDate(dueDate)}) & synced to Supabase.`,
      });
      setFormOpen(false);
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setSavingForm(false);
    }
  };

  const openPayModal = (emi: MonthlyEmiSchedule) => {
    setPayTarget(emi);
    setPayAmtText(String(emi.monthlyAmount));
    setSourceGroup('cash_galla');
    setSourceAccountId(cashGallaAcc?.id || assetAccounts[0]?.id || '');
    setRollNextMonth(true);
    setPayNote(`Monthly EMI #${emi.paidInstallments + 1} (${emi.title})`);
  };

  const handleConfirmPayEmi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    const amt = Math.max(0, Number(payAmtText || 0));
    if (amt <= 0 || !effectiveSourceId) return;

    setPaying(true);
    setFeedback(null);
    try {
      await onPayMonthlyEmi({
        schedule: payTarget,
        amount: amt,
        sourceAccountId: effectiveSourceId,
        note: payNote.trim() || `Monthly EMI Paid: ${payTarget.title}`,
        rollToNextMonth: rollNextMonth,
      });
      const srcName = assetAccounts.find((a) => a.id === effectiveSourceId)?.name || 'Source';
      const nextDuePreview = rollNextMonth
        ? addOneMonthToLocalDate(payTarget.dueDate, payTarget.dueDayOfMonth)
        : payTarget.dueDate;
      setFeedback({
        ok: true,
        msg: `EMI Paid! ${formatINR(amt)} deducted from ${srcName} → settled in ${payTarget.title}${
          rollNextMonth ? ` (Next Due: ${formatReadableDate(nextDuePreview)})` : ''
        }.`,
      });
      setPayTarget(null);
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof Error ? err.message : 'Payment failed' });
    } finally {
      setPaying(false);
    }
  };

  const openEmiAlertModal = (emi: MonthlyEmiSchedule) => {
    const remaining = Math.max(0, emi.totalInstallments - emi.paidInstallments);
    const message = buildEmiWhatsAppMessage({
      title: emi.title,
      partyName: emi.partyName,
      monthlyAmount: emi.monthlyAmount,
      dueDate: emi.dueDate,
      remainingInstallments: remaining,
    });
    const effMob =
      emi.mobile || (emi.linkedLoanAccountId ? accountMobiles[emi.linkedLoanAccountId] : '') || '';
    const waUrl = buildWhatsAppUrl(effMob, message);
    setCopiedMsg(false);
    setAlertModal({ schedule: emi, message, waUrl });
  };

  return (
    <div className="space-y-4">
      {/* 1. Prominent Dhanlaxmi AI Voice / Smart Command Bar */}
      <DhanlaxmiSmartCommandBar
        accounts={accounts}
        emiSchedules={emiSchedules}
        accountMobiles={accountMobiles}
        contextHint="emi"
        onExecuteSmartCommand={onExecuteSmartCommand}
      />

      {/* 2. Monthly EMI Overview & Due Alerts Banner */}
      <section className="rounded-2xl border border-indigo-200 bg-white/95 p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white">
                <CalendarClock className="h-4 w-4" />
              </span>
              <div>
                <h2 className="font-display text-base sm:text-lg font-extrabold text-slate-900">
                  Monthly EMIs — Recurring Loan &amp; Finance Tracker
                </h2>
                <p className="text-xs text-slate-600">
                  Monthly due dates (auto-roll next month), remaining installments, reminders &amp; source-to-EMI accounting
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 font-mono text-xs font-extrabold text-indigo-900 tabular-nums">
              Monthly Outgo: {formatINR(summary.totalMonthlyOutgo)}
            </div>
            {onBatchImportEmis && (
              <button
                type="button"
                onClick={() => setScanModalOpen(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-600 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-sm hover:opacity-95"
              >
                <ScanLine className="h-4 w-4" />
                <span>Scan / Upload EMI PDF or Photo</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => (formOpen ? setFormOpen(false) : openNewForm())}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-2xs hover:opacity-95"
            >
              <Plus className="h-4 w-4" />
              <span>{formOpen ? 'Close Form' : 'Add Monthly EMI'}</span>
            </button>
          </div>
        </div>

        {latestBatchEmiUndo && onUndoBatchEmiImport && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs">
            <div className="font-bold text-rose-900">
              Last Batch EMI Import: {latestBatchEmiUndo.label}
            </div>
            <button
              type="button"
              onClick={() => onUndoBatchEmiImport(latestBatchEmiUndo)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1 text-[11px] font-extrabold text-white hover:bg-rose-700"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Undo Entire Import
            </button>
          </div>
        )}

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="rounded-xl border border-slate-200 bg-slate-50/75 px-3 py-2">
            <div className="text-[10px] font-bold uppercase text-slate-500">Active Schedules</div>
            <div className="mt-0.5 font-mono text-base font-extrabold text-slate-900">
              {emiSchedules.length} EMIs
            </div>
          </div>
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/75 px-3 py-2">
            <div className="text-[10px] font-bold uppercase text-indigo-700">Monthly EMI Total</div>
            <div className="mt-0.5 font-mono text-base font-extrabold text-indigo-900 tabular-nums">
              {formatINR(summary.totalMonthlyOutgo)}
            </div>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/75 px-3 py-2">
            <div className="text-[10px] font-bold uppercase text-rose-700">Due / Overdue</div>
            <div className="mt-0.5 font-mono text-base font-extrabold text-rose-800">
              {summary.overdueCount + summary.dueTodayCount} Due
            </div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 px-3 py-2">
            <div className="text-[10px] font-bold uppercase text-emerald-700">Remaining Kists</div>
            <div className="mt-0.5 font-mono text-base font-extrabold text-emerald-900">
              {summary.totalRemainingCount} Left
            </div>
          </div>
        </div>

        {/* In-App / WhatsApp Active Due Alerts */}
        {summary.activeAlerts.length > 0 && (
          <div className="rounded-xl border border-amber-300 bg-gradient-to-r from-amber-50 via-orange-50/70 to-amber-50 p-3 space-y-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-amber-950">
              <BellRing className="h-4 w-4 text-amber-700 shrink-0" />
              <span>
                Upcoming / Due EMI Alert ({summary.activeAlerts.length}): Pay from Cash Galla / Bank / Portal or send WhatsApp alert
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {summary.activeAlerts.map((emi) => {
                const st = getDueReminderStatus(emi.dueDate, todayKey);
                return (
                  <div
                    key={`alert_${emi.id}`}
                    className="inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-white px-2.5 py-1.5 text-[11px] shadow-2xs"
                  >
                    <span className="font-extrabold text-slate-900">{emi.title}</span>
                    <span className="font-mono font-bold text-indigo-800">
                      {formatINR(emi.monthlyAmount)}
                    </span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                        st.status === 'overdue'
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {st.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => openPayModal(emi)}
                      className="rounded-lg bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-emerald-700"
                    >
                      Pay Now
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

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
      </section>

      {/* 3. Add / Edit Monthly EMI Form */}
      {formOpen && (
        <section className="rounded-2xl border-2 border-indigo-200 bg-white p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h3 className="text-sm font-extrabold text-indigo-950">
              {editingId ? 'Edit Monthly EMI Schedule' : 'Add New Monthly EMI Schedule'}
            </h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handleSubmitEmiForm} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">EMI Title *</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Bajaj Finserv EMI / Tractor EMI"
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 font-bold text-slate-900"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Party / Financer</label>
                <input
                  type="text"
                  value={partyName}
                  onChange={(e) => setPartyName(e.target.value)}
                  placeholder="e.g. Bajaj Finance / HDFC Loan"
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 font-semibold text-slate-900"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Monthly EMI Amount (₹) *
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={monthlyAmtText}
                  onChange={(e) => setMonthlyAmtText(e.target.value)}
                  placeholder="e.g. 4500"
                  className="h-10 w-full rounded-xl border border-indigo-300 px-3 font-mono text-sm font-extrabold text-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Link Loans / Dena A/c (Bucket 3)
                </label>
                <select
                  value={linkedLoanId}
                  onChange={(e) => setLinkedLoanId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-2.5 font-semibold text-slate-900"
                >
                  <option value="">+ Auto-create Loan/EMI A/c</option>
                  {loanAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({formatRawBalance(acc.balance)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Next Monthly Due Date</label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 px-2.5 font-bold text-slate-900"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Total Installments</label>
                <input
                  type="number"
                  min="1"
                  value={totalInstText}
                  onChange={(e) => setTotalInstText(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 font-mono font-bold text-slate-900"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Paid So Far</label>
                <input
                  type="number"
                  min="0"
                  value={paidInstText}
                  onChange={(e) => setPaidInstText(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 font-mono font-bold text-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Alert Mobile (WhatsApp)
                </label>
                <input
                  type="tel"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="Optional 10-digit mobile"
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Reminder Note</label>
                <input
                  type="text"
                  value={remNote}
                  onChange={(e) => setRemNote(e.target.value)}
                  placeholder="e.g. Auto-debit / Shop Bike EMI"
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs"
                />
              </div>
              <label className="mt-4 inline-flex items-center gap-2 font-bold text-emerald-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoWa}
                  onChange={(e) => setAutoWa(e.target.checked)}
                  className="h-4 w-4 rounded border-emerald-400 text-emerald-600"
                />
                <span>WhatsApp / In-App Reminder Alert ON</span>
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="min-h-[38px] rounded-xl border border-slate-300 px-4 font-bold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingForm}
                className="min-h-[38px] rounded-xl bg-indigo-700 px-5 font-extrabold text-white hover:bg-indigo-800 disabled:opacity-50"
              >
                {savingForm ? 'Saving...' : editingId ? 'Update EMI' : 'Save Monthly EMI'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* 4. Monthly EMIs Schedules List / Table */}
      <section className="rounded-2xl border border-slate-200 bg-white/95 shadow-xs overflow-hidden">
        <div className="border-b border-slate-100 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-slate-900">
            All Monthly EMI Schedules ({emiSchedules.length})
          </h3>
          <span className="text-[11px] font-medium text-slate-500">
            Paying an EMI automatically deducts your chosen Assets source, settles Loans/Dena, and rolls Due Date +1 month
          </span>
        </div>

        {emiSchedules.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <Landmark className="mx-auto h-8 w-8 text-indigo-300" />
            <div className="text-sm font-bold text-slate-700">No Monthly EMIs scheduled yet</div>
            <p className="text-xs text-slate-500">
              Click &ldquo;Add Monthly EMI&rdquo; above or say &ldquo;Monthly EMI 4500 kal ki date ka reminder lagao&rdquo; in Dhanlaxmi AI!
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-extrabold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-4 py-3">EMI Title / Party</th>
                  <th className="px-4 py-3">Monthly EMI &amp; Loan Bal</th>
                  <th className="px-4 py-3">Monthly Due Date &amp; Reminder</th>
                  <th className="px-4 py-3">Installments</th>
                  <th className="px-4 py-3 text-right">Pay / Alert / Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {emiSchedules.map((emi) => {
                  const linkedAcc = emi.linkedLoanAccountId
                    ? accounts.find((a) => a.id === emi.linkedLoanAccountId)
                    : undefined;
                  const dueInfo = getDueReminderStatus(emi.dueDate, todayKey);
                  const remaining = Math.max(0, emi.totalInstallments - emi.paidInstallments);
                  const vis = linkedAcc ? getAccountVisualMeta(linkedAcc) : null;

                  return (
                    <tr key={emi.id} className="hover:bg-indigo-50/30 transition-colors">
                      <td className="px-4 py-3 align-top">
                        <div className="font-extrabold text-sm text-slate-900">{emi.title}</div>
                        <div className="text-[11px] font-medium text-slate-600">
                          {emi.partyName}
                          {emi.mobile ? ` · ${emi.mobile}` : ''}
                        </div>
                        {linkedAcc && (
                          <button
                            type="button"
                            onClick={() => onOpenPassbook(linkedAcc)}
                            className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 hover:underline"
                          >
                            <BookOpen className="h-3 w-3" />
                            <span>{linkedAcc.name} Passbook</span>
                          </button>
                        )}
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="font-mono text-sm font-extrabold text-indigo-900 tabular-nums">
                          {formatINR(emi.monthlyAmount)}
                          <span className="text-[10px] font-semibold text-slate-500"> /mo</span>
                        </div>
                        {linkedAcc && vis && (
                          <div className={`mt-0.5 font-mono text-[11px] font-bold ${vis.textClass}`}>
                            Loan Bal: {formatRawBalance(vis.raw)}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 align-top space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-extrabold ${
                              dueInfo.status === 'overdue'
                                ? 'border-rose-300 bg-rose-50 text-rose-800'
                                : dueInfo.status === 'due_today'
                                ? 'border-orange-300 bg-orange-50 text-orange-800'
                                : 'border-blue-200 bg-blue-50 text-blue-800'
                            }`}
                          >
                            <Bell className="h-3 w-3" />
                            {dueInfo.label}
                          </span>
                          <span className="font-mono text-[11px] font-bold text-slate-900">
                            {formatReadableDate(emi.dueDate)}
                          </span>
                        </div>
                        <div className="text-[10px] font-semibold text-slate-500">
                          Auto Alert: {emi.autoWhatsAppReminder ? 'ON' : 'OFF'}
                          {emi.lastPaidAt
                            ? ` · Last Paid ${new Date(emi.lastPaidAt).toLocaleDateString('en-IN')}`
                            : ''}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="font-mono font-extrabold text-slate-900 tabular-nums">
                          {emi.paidInstallments} / {emi.totalInstallments} Paid
                        </div>
                        <div className="mt-1 h-1.5 w-28 overflow-hidden rounded-full bg-slate-200">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-emerald-500"
                            style={{
                              width: `${Math.min(
                                100,
                                Math.round(
                                  (emi.paidInstallments / Math.max(1, emi.totalInstallments)) * 100
                                )
                              )}%`,
                            }}
                          />
                        </div>
                        <div className="mt-0.5 text-[10px] font-bold text-emerald-700">
                          {remaining} Remaining
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openPayModal(emi)}
                            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-extrabold text-white shadow-2xs hover:bg-emerald-700"
                          >
                            <IndianRupee className="h-3 w-3" />
                            <span>Pay EMI</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEmiAlertModal(emi)}
                            className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                          >
                            <MessageCircle className="h-3 w-3 text-emerald-700" />
                            <span>Remind</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditForm(emi)}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                            aria-label="Edit EMI"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteEmiSchedule(emi.id)}
                            className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                            aria-label="Delete EMI"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 5. Pay Monthly EMI Modal (Source-to-EMI Accounting + Auto Next Month Roll + Undo/Redo) */}
      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border-2 border-indigo-200 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between bg-gradient-to-r from-indigo-700 to-blue-600 px-5 py-3.5 text-white">
              <div>
                <div className="text-[10px] font-bold uppercase text-blue-100">
                  Source-to-EMI Payment ({staff})
                </div>
                <h3 className="text-base font-extrabold">{payTarget.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="rounded-lg p-1.5 text-white hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmPayEmi} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  EMI Payment Amount (₹)
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={payAmtText}
                  onChange={(e) => setPayAmtText(e.target.value)}
                  className="h-10 w-full rounded-xl border border-indigo-300 px-3 font-mono text-base font-extrabold text-slate-900"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <label className="font-bold text-slate-700">Pay From Source Account:</label>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[10px] font-bold">
                    {(
                      [
                        { id: 'cash_galla', label: 'Cash Galla' },
                        { id: 'bank_upi', label: 'Bank / UPI' },
                        { id: 'portal', label: 'Portal' },
                        { id: 'all', label: 'All Assets' },
                      ] as const
                    ).map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setSourceGroup(g.id)}
                        className={`rounded-md px-2 py-0.5 ${
                          sourceGroup === g.id ? 'bg-blue-600 text-white' : 'text-slate-600'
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

              <div>
                <label className="block font-bold text-slate-700 mb-1">Payment Note</label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs font-medium text-slate-900"
                />
              </div>

              <label className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 font-bold text-emerald-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rollNextMonth}
                  onChange={(e) => setRollNextMonth(e.target.checked)}
                  className="h-4 w-4 rounded border-emerald-400 text-emerald-600"
                />
                <span>
                  Auto-roll due date to next month (
                  {formatReadableDate(
                    addOneMonthToLocalDate(payTarget.dueDate, payTarget.dueDayOfMonth)
                  )}
                  ) &amp; mark kist #{payTarget.paidInstallments + 1} paid
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={paying}
                  onClick={() => setPayTarget(null)}
                  className="min-h-[40px] rounded-xl border border-slate-300 px-4 font-bold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={paying}
                  className="min-h-[40px] rounded-xl bg-emerald-700 px-5 font-extrabold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {paying ? 'Recording Payment...' : 'Confirm & Pay EMI'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 6. EMI WhatsApp / In-App Reminder Preview Modal */}
      {alertModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border-2 border-amber-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <div className="text-[11px] font-bold uppercase text-amber-700">
                  Monthly EMI Reminder
                </div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  {alertModal.schedule.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAlertModal(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <pre className="whitespace-pre-wrap rounded-xl border border-amber-200 bg-amber-50/70 p-3 font-sans text-xs text-slate-800 leading-relaxed">
              {alertModal.message}
            </pre>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(alertModal.message).catch(() => {});
                  setCopiedMsg(true);
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700"
              >
                {copiedMsg ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Alert
                  </>
                )}
              </button>

              {alertModal.waUrl && (
                <a
                  href={alertModal.waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    onMarkEmiReminded(alertModal.schedule.id);
                    setAlertModal(null);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-extrabold text-white hover:bg-emerald-700"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Send WhatsApp Alert</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {scanModalOpen && onBatchImportEmis && (
        <BatchScanReminderModal
          mode="emi"
          accounts={accounts}
          onClose={() => setScanModalOpen(false)}
          onConfirmEmiImport={async (payload) => {
            await onBatchImportEmis(payload);
            setFeedback({
              ok: true,
              msg: `Imported ${payload.items.length} Monthly EMI schedule(s) & set Monthly Date Reminders!`,
            });
          }}
        />
      )}
    </div>
  );
};
