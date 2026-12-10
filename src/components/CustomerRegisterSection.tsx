import React, { useMemo, useRef, useState } from 'react';
import {
  Camera,
  Download,
  FileSpreadsheet,
  FileText,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  Upload,
  UserCheck,
  X,
  ArrowUpDown,
  PenTool,
  FileBadge,
} from 'lucide-react';
import type {
  CardPayoutType,
  CustomerRegisterEntry,
  CustomerRegisterPeriod,
  CustomerRegisterServiceType,
  GovDocType,
  StaffMember,
  WalkInCustomer,
} from '../types/hisab';
import { formatINR } from '../lib/accounting';
import {
  filterCustomerRegisterEntries,
  getPeriodLabelForRegister,
  summarizeCustomerRegisterEntries,
  toLocalDateKey,
} from '../lib/customerRegisterVault';
import {
  compressImageTo150KB,
  downloadCustomerRegisterExcel,
  downloadCustomerRegisterPdf,
  printCustomerRegister,
} from '../lib/exportUtils';
import {
  formatAadhaarDisplay,
  formatGovDocTypeLabel,
  normalizeGovDocType,
  searchKycCustomers,
} from '../lib/kycVault';
import { DigitalSignaturePad } from './DigitalSignaturePad';
import { GovDocPicker } from './GovDocPicker';

interface CustomerRegisterSectionProps {
  entries: CustomerRegisterEntry[];
  walkInCustomers: WalkInCustomer[];
  staff: StaffMember;
  onSaveEntry: (entry: CustomerRegisterEntry) => Promise<void>;
  onDeleteEntry: (entry: CustomerRegisterEntry) => Promise<void>;
  onOpenQuickEntry?: () => void;
}

const SERVICE_BADGE: Record<CustomerRegisterServiceType, string> = {
  AEPS: 'border-teal-300 bg-teal-50 text-teal-800',
  UPI: 'border-blue-300 bg-blue-50 text-blue-800',
  DMT: 'border-indigo-300 bg-indigo-50 text-indigo-800',
  CREDIT_CARD: 'border-amber-300 bg-amber-50 text-amber-900',
  DEBIT_CARD: 'border-purple-300 bg-purple-50 text-purple-800',
};

const SERVICE_LABEL: Record<CustomerRegisterServiceType, string> = {
  AEPS: 'AEPS',
  UPI: 'UPI',
  DMT: 'DMT',
  CREDIT_CARD: 'Credit Card',
  DEBIT_CARD: 'Debit Card',
};

export const CustomerRegisterSection: React.FC<CustomerRegisterSectionProps> = ({
  entries,
  walkInCustomers,
  staff,
  onSaveEntry,
  onDeleteEntry,
  onOpenQuickEntry,
}) => {
  const todayKey = toLocalDateKey(new Date());
  const yesterdayDt = new Date();
  yesterdayDt.setDate(yesterdayDt.getDate() - 1);
  const yesterdayKey = toLocalDateKey(yesterdayDt);

  const [period, setPeriod] = useState<CustomerRegisterPeriod>('daily');
  const [dailyDate, setDailyDate] = useState<string>(todayKey);
  const [monthKey, setMonthKey] = useState<string>(todayKey.slice(0, 7));
  const [yearKey, setYearKey] = useState<string>(todayKey.slice(0, 4));
  const [customStart, setCustomStart] = useState<string>(todayKey);
  const [customEnd, setCustomEnd] = useState<string>(todayKey);

  const [serviceFilter, setServiceFilter] = useState<'ALL' | CustomerRegisterServiceType>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');

  const [photoUploadTargetId, setPhotoUploadTargetId] = useState<string | null>(null);
  const rowPhotoInputRef = useRef<HTMLInputElement>(null);

  const [lightboxState, setLightboxState] = useState<{
    entry: CustomerRegisterEntry;
    focus: 'photo' | 'signature' | 'doc';
  } | null>(null);
  const [editingEntry, setEditingEntry] = useState<CustomerRegisterEntry | null>(null);
  const [addingOpen, setAddingOpen] = useState(false);
  const [deleteConfirmEntry, setDeleteConfirmEntry] = useState<CustomerRegisterEntry | null>(null);

  // Add / Edit Form State
  const [formDateTime, setFormDateTime] = useState('');
  const [formService, setFormService] = useState<CustomerRegisterServiceType>('AEPS');
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formIdRef, setFormIdRef] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formCommission, setFormCommission] = useState('0');
  const [formPortal, setFormPortal] = useState('SBI CSP');
  const [formDepositor, setFormDepositor] = useState('');
  const [formRequester, setFormRequester] = useState('');
  const [formTransferReceiver, setFormTransferReceiver] = useState('');
  const [formCashReceiver, setFormCashReceiver] = useState('');
  const [formCashGiver, setFormCashGiver] = useState('');
  const [formPayoutType, setFormPayoutType] = useState<'' | CardPayoutType>('');
  const [formCardInfo, setFormCardInfo] = useState('');
  const [formNote, setFormNote] = useState('');
  const [formPhoto, setFormPhoto] = useState('');
  const [formDocPhoto, setFormDocPhoto] = useState('');
  const [formGovDocType, setFormGovDocType] = useState<GovDocType>('aadhaar');
  const [formGovDocLabel, setFormGovDocLabel] = useState('');
  const [formSignature, setFormSignature] = useState('');
  const [formKycSearch, setFormKycSearch] = useState('');
  const [savingForm, setSavingForm] = useState(false);
  const [formError, setFormError] = useState('');
  const modalPhotoInputRef = useRef<HTMLInputElement>(null);

  const filterOpts = useMemo(
    () => ({
      period,
      dailyDate,
      monthKey,
      yearKey,
      customStart,
      customEnd,
      serviceFilter,
      searchQuery,
      sortOrder,
    }),
    [period, dailyDate, monthKey, yearKey, customStart, customEnd, serviceFilter, searchQuery, sortOrder]
  );

  const filteredEntries = useMemo(
    () => filterCustomerRegisterEntries(entries, filterOpts),
    [entries, filterOpts]
  );

  const periodLabel = useMemo(() => getPeriodLabelForRegister(filterOpts), [filterOpts]);
  const summary = useMemo(() => summarizeCustomerRegisterEntries(filteredEntries), [filteredEntries]);

  const yearOptions = useMemo(() => {
    const curYear = new Date().getFullYear();
    const set = new Set<string>([String(curYear), String(curYear - 1), String(curYear + 1)]);
    for (const e of entries) {
      const y = toLocalDateKey(e.createdAt).slice(0, 4);
      if (y) set.add(y);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [entries]);

  const kycMatches = useMemo(() => {
    if (!formKycSearch.trim()) return [];
    return searchKycCustomers(walkInCustomers, formKycSearch, 'all').slice(0, 5);
  }, [walkInCustomers, formKycSearch]);

  const openAddModal = () => {
    setEditingEntry(null);
    const now = new Date();
    const localIso = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
    setFormDateTime(localIso);
    setFormService('AEPS');
    setFormName('');
    setFormPhone('');
    setFormIdRef('');
    setFormAmount('');
    setFormCommission('0');
    setFormPortal('SBI CSP');
    setFormDepositor('');
    setFormRequester('');
    setFormTransferReceiver('');
    setFormCashReceiver('');
    setFormCashGiver('');
    setFormPayoutType('');
    setFormCardInfo('');
    setFormNote('');
    setFormPhoto('');
    setFormDocPhoto('');
    setFormGovDocType('aadhaar');
    setFormGovDocLabel('');
    setFormSignature('');
    setFormKycSearch('');
    setFormError('');
    setAddingOpen(true);
  };

  const openEditModal = (entry: CustomerRegisterEntry) => {
    setEditingEntry(entry);
    const dt = new Date(entry.createdAt);
    const validDt = Number.isNaN(dt.getTime()) ? new Date() : dt;
    const localIso = new Date(validDt.getTime() - validDt.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
    setFormDateTime(localIso);
    setFormService(entry.serviceType);
    setFormName(entry.customerName);
    setFormPhone(entry.customerPhone);
    setFormIdRef(entry.idOrRef === '-' ? '' : entry.idOrRef);
    setFormAmount(String(entry.amount || ''));
    setFormCommission(String(entry.commission || 0));
    setFormPortal(entry.portalOrMode || entry.serviceType);
    setFormDepositor(entry.depositorName || '');
    setFormRequester(entry.requesterName || '');
    setFormTransferReceiver(entry.transferReceiverName || '');
    setFormCashReceiver(entry.cashReceiverName || '');
    setFormCashGiver(entry.cashGiverName || '');
    setFormPayoutType(entry.payoutType || '');
    setFormCardInfo(entry.cardInfo || '');
    setFormNote(entry.note || '');
    setFormPhoto(entry.customerPhotoDataUrl || '');
    setFormDocPhoto(entry.docPhotoDataUrl || '');
    setFormGovDocType(normalizeGovDocType(entry.govDocType) || 'aadhaar');
    setFormGovDocLabel(entry.govDocLabel || '');
    setFormSignature(entry.signatureDataUrl || '');
    setFormKycSearch('');
    setFormError('');
    setAddingOpen(true);
  };

  const handleQuickRowPhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = photoUploadTargetId;
    e.target.value = '';
    setPhotoUploadTargetId(null);
    if (!file || !targetId) return;
    const targetEntry = entries.find((x) => x.id === targetId);
    if (!targetEntry) return;
    try {
      const compressed = await compressImageTo150KB(file);
      await onSaveEntry({
        ...targetEntry,
        customerPhotoDataUrl: compressed,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // ignore compression error
    }
  };

  const handleModalPhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressImageTo150KB(file);
      setFormPhoto(compressed);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to compress photo');
    }
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(formAmount || 0);
    const comm = Math.max(0, Number(formCommission || 0));
    if (!amt || amt <= 0) {
      setFormError('Please enter a valid positive Amount (₹).');
      return;
    }
    if (
      !formName.trim() &&
      !formPhone.trim() &&
      !formIdRef.trim() &&
      !formPhoto &&
      !formDocPhoto &&
      !formSignature &&
      !formDepositor.trim() &&
      !formRequester.trim() &&
      !formTransferReceiver.trim() &&
      !formCashReceiver.trim() &&
      !formCashGiver.trim()
    ) {
      setFormError(
        'Please enter Customer Name, Mobile, ID/UTR, Photo, Signature, Gov Doc, or Cross-Person role.'
      );
      return;
    }

    setSavingForm(true);
    setFormError('');
    try {
      const isoDate = formDateTime ? new Date(formDateTime).toISOString() : new Date().toISOString();
      const nextEntry: CustomerRegisterEntry = {
        ...(editingEntry || {}),
        id: editingEntry?.id || `CREG-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        createdAt: editingEntry ? isoDate : isoDate,
        updatedAt: new Date().toISOString(),
        serviceType: formService,
        customerName:
          formName.trim() ||
          formDepositor.trim() ||
          formTransferReceiver.trim() ||
          formRequester.trim() ||
          formCashReceiver.trim() ||
          formCashGiver.trim() ||
          (formPhone.trim()
            ? `Customer (${formPhone.trim()})`
            : formIdRef.trim()
            ? `Customer (${formIdRef.trim()})`
            : 'Walk-in Customer'),
        customerPhone: formPhone.trim(),
        customerPhotoDataUrl: formPhoto,
        docPhotoDataUrl: formDocPhoto || undefined,
        govDocType: formDocPhoto ? formGovDocType : undefined,
        govDocLabel: formDocPhoto && formGovDocLabel.trim() ? formGovDocLabel.trim() : undefined,
        signatureDataUrl: formSignature || undefined,
        idOrRef: formIdRef.trim() || '-',
        amount: amt,
        commission: comm,
        portalOrMode: formPortal.trim() || SERVICE_LABEL[formService],
        depositorName: formDepositor.trim() || undefined,
        requesterName: formRequester.trim() || undefined,
        transferReceiverName: formTransferReceiver.trim() || undefined,
        cashReceiverName: formCashReceiver.trim() || undefined,
        cashGiverName: formCashGiver.trim() || undefined,
        payoutType: formPayoutType || undefined,
        cardInfo: formCardInfo.trim() || undefined,
        note: formNote.trim() || undefined,
        staff: editingEntry?.staff || staff,
        txId: editingEntry?.txId,
        kycCustomerId: editingEntry?.kycCustomerId,
        supabaseId: editingEntry?.supabaseId,
      };
      await onSaveEntry(nextEntry);
      setAddingOpen(false);
      setEditingEntry(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save register entry');
    } finally {
      setSavingForm(false);
    }
  };

  return (
    <div className="space-y-4">
      <input
        ref={rowPhotoInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleQuickRowPhotoSelected}
        className="hidden"
      />

      {/* Top Register Header & Export Actions */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold text-slate-900">
                Date-Wise Customer Transaction Register
              </h2>
              <span className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-0.5 font-mono text-xs font-bold text-blue-800">
                AEPS / UPI / DMT / Card Only · {filteredEntries.length} Shown ({entries.length} Total)
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Logs ONLY walk-in customer AEPS, UPI, DMT, Credit Card &amp; Debit Card transactions with customer / cross-person details — internal Vyapar, Assets, Cash Galla, Loans &amp; Khata entries are excluded.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenQuickEntry && (
              <button
                type="button"
                onClick={onOpenQuickEntry}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                ⚡ Quick Entry
              </button>
            )}
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-blue-800"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Customer Entry
            </button>
            <button
              type="button"
              onClick={() => printCustomerRegister(filteredEntries, periodLabel)}
              disabled={filteredEntries.length === 0}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5 text-slate-700" />
              Print Register
            </button>
            <button
              type="button"
              onClick={() => downloadCustomerRegisterPdf(filteredEntries, periodLabel)}
              disabled={filteredEntries.length === 0}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-rose-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-800 disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5" />
              Export PDF
            </button>
            <button
              type="button"
              onClick={() => downloadCustomerRegisterExcel(filteredEntries, periodLabel, 'xlsx')}
              disabled={filteredEntries.length === 0}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export Excel
            </button>
            <button
              type="button"
              onClick={() => downloadCustomerRegisterExcel(filteredEntries, periodLabel, 'csv')}
              disabled={filteredEntries.length === 0}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>
          </div>
        </div>

        {/* Period Filter Controls: Daily, Weekly, Monthly, Yearly, Custom */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'daily', label: 'Daily' },
                { id: 'weekly', label: 'Weekly' },
                { id: 'monthly', label: 'Monthly' },
                { id: 'yearly', label: 'Yearly' },
                { id: 'custom', label: 'Custom Range' },
              ] as Array<{ id: CustomerRegisterPeriod; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`min-h-[36px] rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                  period === opt.id
                    ? 'border-blue-700 bg-blue-700 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}

            {/* Contextual Period Picker */}
            {(period === 'daily' || period === 'weekly') && (
              <div className="flex flex-wrap items-center gap-1.5 ml-1">
                <input
                  type="date"
                  value={dailyDate}
                  onChange={(e) => setDailyDate(e.target.value)}
                  className="h-9 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800"
                />
                {period === 'daily' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setDailyDate(todayKey)}
                      className={`h-9 rounded-lg border px-2.5 text-xs font-semibold ${
                        dailyDate === todayKey
                          ? 'border-blue-600 bg-blue-50 text-blue-800'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      onClick={() => setDailyDate(yesterdayKey)}
                      className={`h-9 rounded-lg border px-2.5 text-xs font-semibold ${
                        dailyDate === yesterdayKey
                          ? 'border-blue-600 bg-blue-50 text-blue-800'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      Yesterday
                    </button>
                  </>
                )}
              </div>
            )}

            {period === 'monthly' && (
              <input
                type="month"
                value={monthKey}
                onChange={(e) => setMonthKey(e.target.value)}
                className="ml-1 h-9 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800"
              />
            )}

            {period === 'yearly' && (
              <select
                value={yearKey}
                onChange={(e) => setYearKey(e.target.value)}
                className="ml-1 h-9 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    Year {y}
                  </option>
                ))}
              </select>
            )}

            {period === 'custom' && (
              <div className="ml-1 flex items-center gap-1.5">
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="h-9 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                />
                <span className="text-xs text-slate-400">to</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="h-9 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                />
              </div>
            )}
          </div>

          {/* Service Type Filter + Search + Sort */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
              {(['ALL', 'AEPS', 'UPI', 'DMT', 'CREDIT_CARD', 'DEBIT_CARD'] as const).map((svc) => (
                <button
                  key={svc}
                  type="button"
                  onClick={() => setServiceFilter(svc)}
                  className={`min-h-[30px] rounded-lg px-2.5 text-xs font-bold transition-colors ${
                    serviceFilter === svc
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {svc === 'ALL' ? 'All Services' : SERVICE_LABEL[svc]}
                </button>
              ))}
            </div>

            <div className="relative min-w-[200px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search customer, role, card, mobile, UTR..."
                className="h-9 w-full rounded-xl border border-slate-300 bg-white pl-8 pr-3 text-xs"
              />
            </div>

            <button
              type="button"
              onClick={() => setSortOrder((s) => (s === 'desc' ? 'asc' : 'desc'))}
              className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
              {sortOrder === 'desc' ? 'Newest First' : 'Oldest First'}
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="text-[11px] font-semibold text-slate-500">{periodLabel}</div>
            <div className="font-mono text-lg font-extrabold text-slate-900 tabular-nums">
              {summary.count} Entries
            </div>
            <div className="text-[11px] text-slate-600">
              AEPS: {summary.aepsCount} · UPI: {summary.upiCount} · DMT: {summary.dmtCount} · CC: {summary.creditCardCount} · DC: {summary.debitCardCount}
            </div>
          </div>

          <div className="rounded-xl border border-blue-200 bg-blue-50/50 px-3.5 py-2.5">
            <div className="text-[11px] font-semibold text-blue-800">Total Customer Volume</div>
            <div className="font-mono text-lg font-extrabold text-blue-900 tabular-nums">
              {formatINR(summary.totalAmount)}
            </div>
            <div className="text-[11px] text-blue-700">Exact Principal Total</div>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5">
            <div className="text-[11px] font-semibold text-emerald-800">Total Commission</div>
            <div className="font-mono text-lg font-extrabold text-emerald-900 tabular-nums">
              {formatINR(summary.totalCommission)}
            </div>
            <div className="text-[11px] text-emerald-700">Fee / Comm Recorded</div>
          </div>

          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 px-3.5 py-2.5">
            <div className="text-[11px] font-semibold text-indigo-800">Visual &amp; KYC Proofs</div>
            <div className="font-mono text-base sm:text-lg font-extrabold text-indigo-900 tabular-nums">
              {summary.photoCount} Photos · {summary.signatureCount} Signs
            </div>
            <div className="text-[11px] text-indigo-700">
              Gov Docs Attached: {summary.docCount} / {summary.count}
            </div>
          </div>
        </div>
      </div>

      {/* Unified Details Register Table */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        {filteredEntries.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <p className="text-sm font-bold text-slate-800">
              No customer register transactions found for {periodLabel}
            </p>
            <p className="text-xs text-slate-500 max-w-lg mx-auto">
              Whenever Suraj bhai enters customer or cross-person details during an AEPS, UPI, DMT, Credit Card, or Debit Card entry, it appears here automatically in a register row.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-900 text-white whitespace-nowrap">
                  <th className="px-3 py-2.5 font-bold w-36">Date &amp; Time</th>
                  <th className="px-3 py-2.5 font-bold">
                    Customer, Cross-Person Roles, Service &amp; KYC Details
                  </th>
                  <th className="px-3 py-2.5 font-bold text-right w-28">Amount (₹)</th>
                  <th className="px-3 py-2.5 font-bold text-right w-24">Comm (₹)</th>
                  <th className="px-3 py-2.5 font-bold text-center w-24">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredEntries.map((entry) => {
                  const dt = new Date(entry.createdAt);
                  const dateLabel = Number.isNaN(dt.getTime())
                    ? entry.createdAt
                    : dt.toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: '2-digit',
                      });
                  const timeLabel = Number.isNaN(dt.getTime())
                    ? ''
                    : dt.toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: true,
                      });

                  const serviceDisplay =
                    entry.serviceType === 'AEPS'
                      ? 'AEPS · Cash Withdrawal'
                      : entry.serviceType === 'DMT'
                      ? 'Money Transfer (DMT)'
                      : SERVICE_LABEL[entry.serviceType];

                  const payoutDetail =
                    entry.payoutType === 'cash_diya'
                      ? 'Cash Diya'
                      : entry.payoutType === 'account_transfer'
                      ? entry.transferRecipientScope === 'other_person'
                        ? 'A/c Transfer (Other Person)'
                        : 'A/c Transfer'
                      : '';

                  const portalMetaParts = [
                    entry.portalOrMode &&
                    entry.portalOrMode.toLowerCase() !== SERVICE_LABEL[entry.serviceType].toLowerCase()
                      ? entry.portalOrMode
                      : '',
                    payoutDetail,
                    entry.cardInfo &&
                    !(entry.portalOrMode || '').toLowerCase().includes(entry.cardInfo.toLowerCase())
                      ? entry.cardInfo
                      : '',
                  ].filter(Boolean);

                  const roleItems = [
                    entry.depositorName
                      ? { label: 'Kisne Dalwaya', value: entry.depositorName, tone: 'text-indigo-900' }
                      : null,
                    entry.transferReceiverName
                      ? {
                          label: 'Kisko Dalwaya / Transfer Kiya',
                          value: entry.transferReceiverName,
                          tone: 'text-blue-900',
                        }
                      : null,
                    entry.requesterName
                      ? { label: 'Kisse Mangwaya', value: entry.requesterName, tone: 'text-amber-900' }
                      : null,
                    entry.cashReceiverName
                      ? { label: 'Cash Kisne Liya', value: entry.cashReceiverName, tone: 'text-emerald-900' }
                      : null,
                    entry.cashGiverName
                      ? { label: 'Cash Kisne Diya', value: entry.cashGiverName, tone: 'text-slate-800' }
                      : null,
                  ].filter((r): r is { label: string; value: string; tone: string } => r !== null);

                  return (
                    <tr
                      key={entry.id}
                      className="hover:bg-blue-50/25 transition-colors align-top"
                    >
                      {/* 1. Date & Time */}
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="font-mono text-[11px] font-bold text-slate-800">
                          {dateLabel}
                        </div>
                        {timeLabel && (
                          <div className="font-mono text-[11px] text-slate-500">{timeLabel}</div>
                        )}
                        <div className="mt-1 text-[10px] font-semibold text-slate-400">
                          Staff: {entry.staff || 'Suraj'}
                        </div>
                      </td>

                      {/* 2. ONE Unified Details Column: Photo + Customer Info + Service + All 5 Roles + Gov Doc + Digital Signature */}
                      <td className="px-3 py-3 min-w-[360px]">
                        <div className="flex items-start gap-3">
                          {/* Left: Customer Photo Thumbnail or 1-tap Camera */}
                          <div className="shrink-0">
                            {entry.customerPhotoDataUrl ? (
                              <button
                                type="button"
                                onClick={() => setLightboxState({ entry, focus: 'photo' })}
                                className="block rounded-xl border border-slate-200 p-0.5 hover:border-blue-500 bg-white"
                                title="View Customer Photo"
                              >
                                <img
                                  src={entry.customerPhotoDataUrl}
                                  alt={entry.customerName}
                                  className="h-12 w-12 rounded-lg object-cover"
                                />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setPhotoUploadTargetId(entry.id);
                                  rowPhotoInputRef.current?.click();
                                }}
                                className="flex h-12 w-12 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-[10px] font-semibold text-slate-500 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700"
                                title="Capture / Upload Customer Photo"
                              >
                                <Camera className="h-3.5 w-3.5" />
                                <span>Photo</span>
                              </button>
                            )}
                          </div>

                          {/* Right: Complete Unified Stack */}
                          <div className="min-w-0 flex-1 space-y-1.5">
                            {/* Row A: Customer Name, Mobile, Service & Portal/Payout */}
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                              <span className="text-[13px] font-extrabold text-slate-900">
                                {entry.customerName || 'Walk-in Customer'}
                              </span>
                              {entry.customerPhone && (
                                <span className="font-mono text-[11px] font-semibold text-slate-700 tabular-nums">
                                  📞 {entry.customerPhone}
                                </span>
                              )}
                              <span
                                className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                                  SERVICE_BADGE[entry.serviceType]
                                }`}
                              >
                                {serviceDisplay}
                              </span>
                              {portalMetaParts.length > 0 && (
                                <span className="text-[11px] font-semibold text-slate-600">
                                  {portalMetaParts.join(' · ')}
                                </span>
                              )}
                            </div>

                            {/* Row B: All Cross-Person Roles */}
                            {roleItems.length > 0 && (
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-700 bg-slate-50/90 border border-slate-200/80 rounded-lg px-2.5 py-1.5">
                                {roleItems.map((r) => (
                                  <span key={r.label} className={r.tone}>
                                    <span className="font-semibold text-slate-500">{r.label}:</span>{' '}
                                    <strong className="font-bold">{r.value}</strong>
                                  </span>
                                ))}
                              </div>
                            )}

                            {/* Row C: ID / UTR + Gov Doc + Digital Signature */}
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              {entry.idOrRef && entry.idOrRef !== '-' && (
                                <span className="font-mono text-[11px] text-slate-600">
                                  <span className="font-semibold text-slate-400">ID/UTR:</span>{' '}
                                  {entry.idOrRef}
                                </span>
                              )}

                              {entry.docPhotoDataUrl ? (
                                <button
                                  type="button"
                                  onClick={() => setLightboxState({ entry, focus: 'doc' })}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-2 py-0.5 hover:border-blue-500"
                                  title="View Gov Document"
                                >
                                  <img
                                    src={entry.docPhotoDataUrl}
                                    alt="Gov Doc"
                                    className="h-6 w-8 rounded object-cover border border-slate-200 bg-white"
                                  />
                                  <span className="text-[10px] font-bold text-blue-900">
                                    {formatGovDocTypeLabel(entry.govDocType, entry.govDocLabel)}
                                  </span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openEditModal(entry)}
                                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-2 text-[10px] font-semibold text-slate-500 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700"
                                  title="Add Aadhaar / PAN / Gov Document"
                                >
                                  <FileBadge className="h-3 w-3" />
                                  <span>+ Gov Doc</span>
                                </button>
                              )}

                              {entry.signatureDataUrl ? (
                                <button
                                  type="button"
                                  onClick={() => setLightboxState({ entry, focus: 'signature' })}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-1.5 py-0.5 hover:border-blue-500"
                                  title="View Digital Signature"
                                >
                                  <img
                                    src={entry.signatureDataUrl}
                                    alt={`${entry.customerName} signature`}
                                    className="h-6 w-16 rounded object-contain bg-white"
                                  />
                                  <span className="text-[10px] font-semibold text-slate-500">Sign</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openEditModal(entry)}
                                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-2 text-[10px] font-semibold text-slate-500 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700"
                                  title="Add Digital Signature"
                                >
                                  <PenTool className="h-3 w-3" />
                                  <span>+ Sign</span>
                                </button>
                              )}

                              {entry.note && (
                                <span className="text-[11px] text-slate-500 truncate max-w-[260px]">
                                  Note: {entry.note}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* 3. Amount */}
                      <td className="px-3 py-3 text-right font-mono text-sm font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatINR(Number(entry.amount || 0))}
                      </td>

                      {/* 4. Commission */}
                      <td className="px-3 py-3 text-right font-mono text-xs font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                        {entry.commission > 0 ? `+${formatINR(Number(entry.commission || 0))}` : '-'}
                      </td>

                      {/* 5. Actions */}
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setPhotoUploadTargetId(entry.id);
                              rowPhotoInputRef.current?.click();
                            }}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-indigo-100 hover:text-indigo-700"
                            title="Add / Replace Customer Photo"
                          >
                            <Camera className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(entry)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-blue-100 hover:text-blue-700"
                            title="Edit Customer Details"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmEntry(entry)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-100 hover:text-rose-700"
                            title="Delete Register Row"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-100 font-bold text-slate-900 whitespace-nowrap">
                  <td className="px-3 py-2.5">TOTAL ({summary.count})</td>
                  <td className="px-3 py-2.5 text-xs text-slate-700 whitespace-normal">
                    {periodLabel} · Photos: {summary.photoCount} · Signs: {summary.signatureCount} · Gov Docs:{' '}
                    {summary.docCount} · AEPS: {summary.aepsCount} · UPI: {summary.upiCount} · DMT:{' '}
                    {summary.dmtCount} · CC: {summary.creditCardCount} · DC: {summary.debitCardCount}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-extrabold text-blue-900 tabular-nums">
                    {formatINR(summary.totalAmount)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-extrabold text-emerald-800 tabular-nums">
                    {formatINR(summary.totalCommission)}
                  </td>
                  <td className="px-3 py-2.5 text-center text-xs text-slate-500">-</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Photo / Signature / Gov Doc & Complete Details Lightbox */}
      {lightboxState && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-4"
          onClick={() => setLightboxState(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white p-4 space-y-3 shadow-2xl max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-slate-100 pb-2.5 gap-2">
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-slate-900">
                  {lightboxState.entry.customerName}
                </h4>
                <p className="text-xs text-slate-600 font-mono">
                  {SERVICE_LABEL[lightboxState.entry.serviceType]}
                  {lightboxState.entry.portalOrMode ? ` (${lightboxState.entry.portalOrMode})` : ''} ·{' '}
                  {formatINR(lightboxState.entry.amount)}
                  {lightboxState.entry.customerPhone ? ` · ${lightboxState.entry.customerPhone}` : ''}
                  {lightboxState.entry.idOrRef && lightboxState.entry.idOrRef !== '-'
                    ? ` · ${lightboxState.entry.idOrRef}`
                    : ''}
                </p>
                {(lightboxState.entry.depositorName ||
                  lightboxState.entry.transferReceiverName ||
                  lightboxState.entry.requesterName ||
                  lightboxState.entry.cashReceiverName ||
                  lightboxState.entry.cashGiverName) && (
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-700 pt-0.5">
                    {lightboxState.entry.depositorName && (
                      <span>
                        <strong>Kisne Dalwaya:</strong> {lightboxState.entry.depositorName}
                      </span>
                    )}
                    {lightboxState.entry.transferReceiverName && (
                      <span>
                        <strong>Kisko Dalwaya / Transfer:</strong>{' '}
                        {lightboxState.entry.transferReceiverName}
                      </span>
                    )}
                    {lightboxState.entry.requesterName && (
                      <span>
                        <strong>Kisse Mangwaya:</strong> {lightboxState.entry.requesterName}
                      </span>
                    )}
                    {lightboxState.entry.cashReceiverName && (
                      <span>
                        <strong>Cash Kisne Liya:</strong> {lightboxState.entry.cashReceiverName}
                      </span>
                    )}
                    {lightboxState.entry.cashGiverName && (
                      <span>
                        <strong>Cash Kisne Diya:</strong> {lightboxState.entry.cashGiverName}
                      </span>
                    )}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLightboxState(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              {lightboxState.entry.customerPhotoDataUrl && (
                <div
                  className={`rounded-xl border p-2.5 space-y-1.5 ${
                    lightboxState.focus === 'photo'
                      ? 'border-blue-400 bg-blue-50/40'
                      : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <div className="text-[11px] font-bold text-slate-700">Customer Photo</div>
                  <img
                    src={lightboxState.entry.customerPhotoDataUrl}
                    alt={lightboxState.entry.customerName}
                    className="w-full max-h-60 rounded-lg object-contain bg-white"
                  />
                </div>
              )}

              {lightboxState.entry.signatureDataUrl && (
                <div
                  className={`rounded-xl border p-2.5 space-y-1.5 ${
                    lightboxState.focus === 'signature'
                      ? 'border-blue-400 bg-blue-50/40'
                      : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <div className="text-[11px] font-bold text-slate-700">Digital Signature</div>
                  <img
                    src={lightboxState.entry.signatureDataUrl}
                    alt="Customer Signature"
                    className="w-full max-h-40 rounded-lg border border-slate-200 object-contain bg-white p-2"
                  />
                </div>
              )}

              {lightboxState.entry.docPhotoDataUrl && (
                <div
                  className={`rounded-xl border p-2.5 space-y-1.5 ${
                    lightboxState.focus === 'doc'
                      ? 'border-blue-400 bg-blue-50/40'
                      : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-700">Gov Document Proof</span>
                    <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                      {formatGovDocTypeLabel(
                        lightboxState.entry.govDocType,
                        lightboxState.entry.govDocLabel
                      )}
                    </span>
                  </div>
                  <img
                    src={lightboxState.entry.docPhotoDataUrl}
                    alt="Gov Document"
                    className="w-full max-h-60 rounded-lg object-contain bg-white"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  const target = lightboxState.entry;
                  setLightboxState(null);
                  openEditModal(target);
                }}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-800 hover:bg-blue-100"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit Proofs / Details
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Customer Register Row Modal */}
      {addingOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-5">
          <form
            onSubmit={handleSaveModal}
            className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5 shrink-0">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  {editingEntry ? 'Edit Customer Register Entry' : 'Add Customer Register Entry (AEPS / UPI / DMT / Card)'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Synced across Mobile &amp; PC · Register metadata only (does not alter shop ledger balances)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddingOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-200/70"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs overflow-y-auto">
              {/* Saved KYC Quick Auto-Fill */}
              {walkInCustomers.length > 0 && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-2.5 space-y-1.5">
                  <div className="flex items-center gap-1.5 font-bold text-indigo-900">
                    <UserCheck className="h-3.5 w-3.5" />
                    <span>Quick Auto-Fill from Saved KYC Vault</span>
                  </div>
                  <input
                    type="text"
                    value={formKycSearch}
                    onChange={(e) => setFormKycSearch(e.target.value)}
                    placeholder="Type customer name / mobile / Aadhaar to fill..."
                    className="h-8 w-full rounded-lg border border-indigo-200 bg-white px-2.5 text-xs"
                  />
                  {kycMatches.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {kycMatches.map(({ customer: c }) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setFormName(c.name);
                            setFormPhone(c.phone || '');
                            setFormIdRef(formatAadhaarDisplay(c, true));
                            if (c.photoDataUrl) setFormPhoto(c.photoDataUrl);
                            if (c.docPhotoDataUrl) setFormDocPhoto(c.docPhotoDataUrl);
                            setFormGovDocType(normalizeGovDocType(c.govDocType) || 'aadhaar');
                            setFormGovDocLabel(c.govDocLabel || '');
                            if (c.signatureDataUrl) setFormSignature(c.signatureDataUrl);
                            setFormKycSearch('');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-2 py-1 text-[11px] font-semibold text-indigo-900 hover:bg-indigo-100"
                        >
                          {c.name} {c.phone ? `(${c.phone})` : ''}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center gap-3">
                {formPhoto ? (
                  <img
                    src={formPhoto}
                    alt="Customer"
                    className="h-16 w-16 rounded-xl border border-slate-300 object-cover shrink-0"
                  />
                ) : (
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-slate-400">
                    <Camera className="h-6 w-6" />
                  </div>
                )}
                <div className="space-y-1.5">
                  <input
                    ref={modalPhotoInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleModalPhotoSelected}
                    className="hidden"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => modalPhotoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {formPhoto ? 'Change Photo' : 'Capture / Upload Photo'}
                    </button>
                    {formPhoto && (
                      <button
                        type="button"
                        onClick={() => setFormPhoto('')}
                        className="text-xs font-semibold text-rose-700 hover:underline"
                      >
                        Remove Photo
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">Auto-compressed under 150 KB for fast mobile sync</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <DigitalSignaturePad
                  compact
                  label="Customer Digital Signature (Touch / Finger or Upload)"
                  value={formSignature}
                  onChange={setFormSignature}
                />
                <GovDocPicker
                  compact
                  docType={formGovDocType}
                  onDocTypeChange={setFormGovDocType}
                  docLabel={formGovDocLabel}
                  onDocLabelChange={setFormGovDocLabel}
                  docPhotoDataUrl={formDocPhoto}
                  onDocPhotoChange={setFormDocPhoto}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold text-slate-700">Service Type *</label>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                    {(['AEPS', 'UPI', 'DMT', 'CREDIT_CARD', 'DEBIT_CARD'] as const).map((svc) => (
                      <button
                        key={svc}
                        type="button"
                        onClick={() => {
                          setFormService(svc);
                          if ((svc === 'CREDIT_CARD' || svc === 'DEBIT_CARD') && !formPayoutType) {
                            setFormPayoutType('cash_diya');
                          }
                        }}
                        className={`h-9 rounded-lg border px-2 text-xs font-bold ${
                          formService === svc
                            ? 'border-blue-700 bg-blue-700 text-white'
                            : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        {SERVICE_LABEL[svc]}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Date &amp; Time *</label>
                  <input
                    type="datetime-local"
                    value={formDateTime}
                    onChange={(e) => setFormDateTime(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-300 px-2.5 font-mono text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Customer Name *</label>
                  <input
                    type="text"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="e.g. Ramesh Kumar"
                    className="h-9 w-full rounded-lg border border-slate-300 px-2.5 text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Mobile Number</label>
                  <input
                    type="tel"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="98XXXXXXXX"
                    className="h-9 w-full rounded-lg border border-slate-300 px-2.5 font-mono text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-700">ID / Aadhaar / UTR Ref</label>
                  <input
                    type="text"
                    value={formIdRef}
                    onChange={(e) => setFormIdRef(e.target.value)}
                    placeholder="UID XXXX-1234 / UTR..."
                    className="h-9 w-full rounded-lg border border-slate-300 px-2.5 font-mono text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Portal / Mode</label>
                  <input
                    type="text"
                    value={formPortal}
                    onChange={(e) => setFormPortal(e.target.value)}
                    placeholder="SBI CSP / POS / PhonePe QR"
                    className="h-9 w-full rounded-lg border border-slate-300 px-2.5 text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Amount (₹) *</label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={formAmount}
                    onChange={(e) => setFormAmount(e.target.value)}
                    placeholder="e.g. 2000"
                    className="h-9 w-full rounded-lg border border-slate-300 px-2.5 font-mono text-xs font-bold"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-emerald-800">Commission (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formCommission}
                    onChange={(e) => setFormCommission(e.target.value)}
                    placeholder="0"
                    className="h-9 w-full rounded-lg border border-emerald-300 px-2.5 font-mono text-xs font-bold text-emerald-900"
                  />
                </div>
              </div>

              {/* Consolidated Customer KYC & All 5 Cross-Person Roles */}
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 space-y-2.5">
                <div className="text-[11px] font-bold text-indigo-950">
                  Customer KYC · Cross-Person Roles &amp; Payout Mode (Optional)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Kisne Dalwaya
                    </label>
                    <input
                      type="text"
                      value={formDepositor}
                      onChange={(e) => setFormDepositor(e.target.value)}
                      placeholder="Depositor / Sender"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-blue-800">
                      Kisko Dalwaya / Transfer Kiya
                    </label>
                    <input
                      type="text"
                      value={formTransferReceiver}
                      onChange={(e) => setFormTransferReceiver(e.target.value)}
                      placeholder="Beneficiary / A/c"
                      className="h-9 w-full rounded-lg border border-blue-200 bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Kisse Mangwaya
                    </label>
                    <input
                      type="text"
                      value={formRequester}
                      onChange={(e) => setFormRequester(e.target.value)}
                      placeholder="Who requested"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Cash Kisne Liya
                    </label>
                    <input
                      type="text"
                      value={formCashReceiver}
                      onChange={(e) => setFormCashReceiver(e.target.value)}
                      placeholder="Who took cash"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Cash Kisne Diya
                    </label>
                    <input
                      type="text"
                      value={formCashGiver}
                      onChange={(e) => setFormCashGiver(e.target.value)}
                      placeholder="Who gave cash"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Payout Choice
                    </label>
                    <select
                      value={formPayoutType}
                      onChange={(e) => setFormPayoutType(e.target.value as '' | CardPayoutType)}
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    >
                      <option value="">Standard / Auto</option>
                      <option value="cash_diya">Cash Diya (Cash Out)</option>
                      <option value="account_transfer">Account Transfer</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Card Bank / Last 4 (if Card)
                    </label>
                    <input
                      type="text"
                      value={formCardInfo}
                      onChange={(e) => setFormCardInfo(e.target.value)}
                      placeholder="e.g. HDFC Visa *4321"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">Note (Optional)</label>
                <input
                  type="text"
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  placeholder="Extra remarks..."
                  className="h-9 w-full rounded-lg border border-slate-300 px-2.5 text-xs"
                />
              </div>

              {formError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                  {formError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddingOpen(false)}
                  className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="min-h-[38px] rounded-xl bg-blue-700 px-5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {savingForm ? 'Saving...' : editingEntry ? 'Update Register Entry' : 'Save to Register'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal (avoids window.confirm / window.alert) */}
      {deleteConfirmEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-2xl">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Remove from Customer Register?
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Remove <strong>{deleteConfirmEntry.customerName}</strong> ({deleteConfirmEntry.serviceType} ·{' '}
                {formatINR(deleteConfirmEntry.amount)}) from Customer Register? Main ledger account balances will NOT change.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmEntry(null)}
                className="min-h-[36px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = deleteConfirmEntry;
                  setDeleteConfirmEntry(null);
                  await onDeleteEntry(target);
                }}
                className="min-h-[36px] rounded-xl bg-rose-700 px-4 text-xs font-bold text-white hover:bg-rose-800"
              >
                Delete Entry
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
