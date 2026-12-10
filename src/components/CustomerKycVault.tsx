import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  UserPlus,
  Copy,
  Check,
  Printer,
  FileDown,
  Pencil,
  Trash2,
  Zap,
  Eye,
  EyeOff,
  Camera,
  BookOpen,
  X,
  Users,
  CheckCircle2,
  Loader2,
  Maximize2,
} from 'lucide-react';
import type { GovDocType, ShopAccount, ShopTransaction, StaffMember, WalkInCustomer } from '../types/hisab';
import { formatINR, formatRawBalance, getAccountVisualMeta, getDisplayBalance, isZeroImpactVerification } from '../lib/accounting';
import {
  compressImageTo150KB,
  downloadKycProofSlipPdf,
  printKycProofSlip,
} from '../lib/exportUtils';
import {
  deriveAadhaarLast4,
  formatAadhaarDisplay,
  formatGovDocTypeLabel,
  normalizeGovDocType,
  resolveLinkedKhataAccount,
  searchKycCustomers,
  type KycSearchFieldFilter,
} from '../lib/kycVault';
import { DigitalSignaturePad } from './DigitalSignaturePad';
import { GovDocPicker } from './GovDocPicker';

interface CustomerKycVaultProps {
  customers: WalkInCustomer[];
  accounts: ShopAccount[];
  transactions?: ShopTransaction[];
  staff: StaffMember;
  externalSearch?: string;
  focusTrigger?: number;
  onSaveCustomer: (customer: WalkInCustomer, isNew: boolean) => Promise<void>;
  onDeleteCustomer: (customer: WalkInCustomer) => Promise<void>;
  onUseInCurrentEntry: (customer: WalkInCustomer) => void;
  onOpenPassbook: (account: ShopAccount) => void;
}

const FILTER_TABS: { id: KycSearchFieldFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'name', label: 'By Name' },
  { id: 'mobile', label: 'By Mobile' },
  { id: 'aadhaar', label: 'By Aadhaar' },
  { id: 'village_other', label: 'By Village / Other' },
];

export const CustomerKycVault: React.FC<CustomerKycVaultProps> = ({
  customers,
  accounts,
  transactions = [],
  staff,
  externalSearch = '',
  focusTrigger = 0,
  onSaveCustomer,
  onDeleteCustomer,
  onUseInCurrentEntry,
  onOpenPassbook,
}) => {
  const [query, setQuery] = useState(externalSearch);
  const [fieldFilter, setFieldFilter] = useState<KycSearchFieldFilter>('all');
  const [selectedId, setSelectedId] = useState<string>(customers[0]?.id || '');
  const [showFullAadhaar, setShowFullAadhaar] = useState(false);
  const [copiedField, setCopiedField] = useState('');
  const [zoomImage, setZoomImage] = useState<{ src: string; title: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [vaultError, setVaultError] = useState('');
  const [vaultSuccess, setVaultSuccess] = useState('');

  // Add / Edit Modal State
  const [formOpen, setFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<WalkInCustomer | null>(null);
  const [fName, setFName] = useState('');
  const [fFather, setFFather] = useState('');
  const [fPhone, setFPhone] = useState('');
  const [fAadhaar, setFAadhaar] = useState('');
  const [fAadhaar4, setFAadhaar4] = useState('');
  const [fVillage, setFVillage] = useState('');
  const [fPan, setFPan] = useState('');
  const [fJanAadhaar, setFJanAadhaar] = useState('');
  const [fService, setFService] = useState('AEPS / CSC Walk-In');
  const [fAccountId, setFAccountId] = useState('');
  const [fTxId, setFTxId] = useState<number | undefined>(undefined);
  const [fNote, setFNote] = useState('');
  const [fPhoto, setFPhoto] = useState('');
  const [fDocPhoto, setFDocPhoto] = useState('');
  const [fGovDocType, setFGovDocType] = useState<GovDocType>('aadhaar');
  const [fGovDocLabel, setFGovDocLabel] = useState('');
  const [fSignature, setFSignature] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const searchInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (externalSearch) setQuery(externalSearch);
  }, [externalSearch]);

  useEffect(() => {
    if (focusTrigger > 0) {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 120);
    }
  }, [focusTrigger]);

  const matches = useMemo(
    () => searchKycCustomers(customers, query, fieldFilter, accounts),
    [customers, query, fieldFilter, accounts]
  );

  useEffect(() => {
    if (matches.length === 0) {
      setSelectedId('');
      return;
    }
    if (!matches.some((m) => m.customer.id === selectedId)) {
      setSelectedId(matches[0].customer.id);
    }
  }, [matches, selectedId]);

  const activeMatch = useMemo(
    () => matches.find((m) => m.customer.id === selectedId) || matches[0] || null,
    [matches, selectedId]
  );
  const activeCustomer = activeMatch?.customer || null;

  const activeLinkedAccount = useMemo(
    () => (activeCustomer ? resolveLinkedKhataAccount(activeCustomer, accounts) : null),
    [activeCustomer, accounts]
  );

  const copyValue = async (key: string, value: string) => {
    if (!value || value === '-') return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(key);
      setTimeout(() => setCopiedField((c) => (c === key ? '' : c)), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const openAddForm = () => {
    setEditingCustomer(null);
    setFName('');
    setFFather('');
    setFPhone('');
    setFAadhaar('');
    setFAadhaar4('');
    setFVillage('');
    setFPan('');
    setFJanAadhaar('');
    setFService('AEPS / CSC Walk-In');
    setFAccountId('');
    setFTxId(undefined);
    setFNote('');
    setFPhoto('');
    setFDocPhoto('');
    setFGovDocType('aadhaar');
    setFGovDocLabel('');
    setFSignature('');
    setFormError('');
    setFormOpen(true);
  };

  const openEditForm = (c: WalkInCustomer) => {
    setEditingCustomer(c);
    setFName(c.name || '');
    setFFather(c.fatherOrHusbandName || '');
    setFPhone(c.phone || '');
    setFAadhaar(c.aadhaarNumber || '');
    setFAadhaar4(c.aadhaarLast4 || '');
    setFVillage(c.villageOrAddress || '');
    setFPan(c.pan || '');
    setFJanAadhaar(c.janAadhaarOrAccount || '');
    setFService(c.serviceType || 'AEPS / CSC Walk-In');
    setFAccountId(c.accountId || '');
    setFTxId(c.txId);
    setFNote(c.note || '');
    setFPhoto(c.photoDataUrl || '');
    setFDocPhoto(c.docPhotoDataUrl || '');
    setFGovDocType(normalizeGovDocType(c.govDocType) || 'aadhaar');
    setFGovDocLabel(c.govDocLabel || '');
    setFSignature(c.signatureDataUrl || '');
    setFormError('');
    setFormOpen(true);
  };

  const handlePhotoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'face' | 'doc'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError('');
    try {
      const compressed = await compressImageTo150KB(file);
      if (target === 'face') setFPhoto(compressed);
      else setFDocPhoto(compressed);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to compress image');
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!fName.trim()) {
      setFormError('Customer Full Name is required.');
      return;
    }
    const cleanAadhaarDigits = fAadhaar.replace(/\D/g, '').slice(0, 12);
    const derivedLast4 = deriveAadhaarLast4(cleanAadhaarDigits, fAadhaar4);

    if (cleanAadhaarDigits.length > 0 && cleanAadhaarDigits.length !== 12) {
      setFormError('Full Aadhaar Number must be 12 digits (or leave blank and enter Last 4 digits).');
      return;
    }

    const nowIso = new Date().toISOString();
    const record: WalkInCustomer = {
      id: editingCustomer?.id || `KYC-${Date.now().toString().slice(-6)}`,
      name: fName.trim(),
      fatherOrHusbandName: fFather.trim() || undefined,
      phone: fPhone.trim(),
      aadhaarNumber: cleanAadhaarDigits || undefined,
      aadhaarLast4: derivedLast4,
      villageOrAddress: fVillage.trim() || undefined,
      pan: fPan.trim().toUpperCase(),
      janAadhaarOrAccount: fJanAadhaar.trim() || undefined,
      serviceType: fService.trim() || 'AEPS / CSC Walk-In',
      amount: editingCustomer?.amount || 0,
      photoDataUrl: fPhoto,
      docPhotoDataUrl: fDocPhoto || undefined,
      govDocType: fDocPhoto ? fGovDocType : undefined,
      govDocLabel: fDocPhoto && fGovDocLabel.trim() ? fGovDocLabel.trim() : undefined,
      signatureDataUrl: fSignature || undefined,
      note: fNote.trim(),
      staff: editingCustomer?.staff || staff,
      accountId: fAccountId || undefined,
      txId: fTxId || editingCustomer?.txId,
      supabaseId: editingCustomer?.supabaseId,
      createdAt: editingCustomer?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    setSaving(true);
    try {
      await onSaveCustomer(record, !editingCustomer);
      setSelectedId(record.id);
      setFormOpen(false);
      setVaultSuccess(
        editingCustomer
          ? `KYC updated & synced to Supabase for "${record.name}"`
          : `New KYC saved & synced to Supabase for "${record.name}"`
      );
      setTimeout(() => setVaultSuccess(''), 3500);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save KYC to Supabase');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async (c: WalkInCustomer) => {
    setDeleting(true);
    setVaultError('');
    try {
      await onDeleteCustomer(c);
      setConfirmDeleteId(null);
      setVaultSuccess(`KYC profile "${c.name}" deleted.`);
      setTimeout(() => setVaultSuccess(''), 3000);
    } catch (err) {
      setVaultError(err instanceof Error ? err.message : 'Failed to delete KYC record');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Search & Filter Control Strip */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Customer KYC Search &amp; Vault ({customers.length} Saved)
            </h3>
            <p className="text-xs text-slate-500">
              Search in Hindi or English by Name, Mobile (or last 4-5 digits), Aadhaar (12 or last 4), Father Name, Village, PAN or Jan Aadhaar
            </p>
          </div>

          <button
            type="button"
            onClick={openAddForm}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            <UserPlus className="h-4 w-4" />
            Add New Customer KYC
          </button>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id="kyc-search-input"
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search Name (रमेश / Ramesh), Mobile last 4-5 digits, Aadhaar, Father Name, Village, PAN, Jan Aadhaar..."
              className="h-11 w-full rounded-xl border border-slate-300 bg-white pl-10 pr-9 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFieldFilter(tab.id)}
                className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  fieldFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {vaultSuccess && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-900">
            <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
            <span>{vaultSuccess}</span>
          </div>
        )}
        {vaultError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800">
            {vaultError}
          </div>
        )}
      </div>

      {/* Empty State or Split Master-Detail Vault */}
      {customers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-14 px-6 text-center space-y-3">
          <Users className="mx-auto h-9 w-9 text-slate-300" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-800">
              No Customer KYC profiles saved yet.
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Add a customer profile here or expand &quot;Add Customer Photo &amp; KYC&quot; in Quick Entry to sync profiles across PC and Mobile.
            </p>
          </div>
          <button
            type="button"
            onClick={openAddForm}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
          >
            <UserPlus className="h-4 w-4" />
            Add First Customer KYC
          </button>
        </div>
      ) : matches.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-12 px-6 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-800">
            No matching KYC profile found for &quot;{query}&quot;
          </p>
          <p className="text-xs text-slate-500">
            Try fewer digits, switch filter to &quot;All&quot;, or add a new KYC profile.
          </p>
          <div className="pt-2 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setFieldFilter('all');
              }}
              className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Reset Search
            </button>
            <button
              type="button"
              onClick={openAddForm}
              className="min-h-[38px] rounded-xl bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
            >
              + Add New Customer KYC
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Column: Search Results List */}
          <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5 text-xs text-slate-500">
              <span className="font-semibold text-slate-700">
                {matches.length} {matches.length === 1 ? 'Customer Match' : 'Customer Matches'}
              </span>
              <span>Click any profile to open</span>
            </div>

            <div className="divide-y divide-slate-100 max-h-[620px] overflow-y-auto">
              {matches.map(({ customer: c, matchedFields }) => {
                const isSelected = activeCustomer?.id === c.id;
                const linkedAcc = resolveLinkedKhataAccount(c, accounts);
                const linkedDisp = linkedAcc ? getDisplayBalance(linkedAcc) : null;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(c.id);
                      setConfirmDeleteId(null);
                    }}
                    className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors ${
                      isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    {c.photoDataUrl ? (
                      <img
                        src={c.photoDataUrl}
                        alt={c.name}
                        className="h-12 w-12 rounded-xl border border-slate-200 object-cover shrink-0"
                      />
                    ) : (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-xs font-bold text-slate-600">
                        {(c.name || 'KY').slice(0, 2).toUpperCase()}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-slate-900 truncate">{c.name}</span>
                        {linkedAcc && linkedDisp && (
                          <span
                            className={`font-mono text-xs font-bold tabular-nums shrink-0 ${
                              getAccountVisualMeta(linkedAcc).textClass
                            }`}
                          >
                            {formatRawBalance(linkedDisp.raw)}
                          </span>
                        )}
                      </div>

                      <div className="mt-0.5 text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-mono tabular-nums">{c.phone || 'No mobile'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatAadhaarDisplay(c, true)}
                        </span>
                      </div>

                      <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                        {[
                          c.fatherOrHusbandName ? `S/o ${c.fatherOrHusbandName}` : '',
                          c.villageOrAddress || '',
                          matchedFields.length > 0 ? `Match: ${matchedFields.join(', ')}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || c.serviceType}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Column: Full Customer KYC Profile Card */}
          {activeCustomer && (
            <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 space-y-5">
              {/* Top Header with Photo & Identity */}
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
                <div className="flex items-start gap-4 min-w-0">
                  {activeCustomer.photoDataUrl ? (
                    <button
                      type="button"
                      onClick={() =>
                        setZoomImage({
                          src: activeCustomer.photoDataUrl,
                          title: `${activeCustomer.name} — Customer Photo`,
                        })
                      }
                      className="group relative shrink-0"
                      title="Click to enlarge photo"
                    >
                      <img
                        src={activeCustomer.photoDataUrl}
                        alt={activeCustomer.name}
                        className="h-20 w-20 rounded-2xl border border-slate-200 object-cover"
                      />
                      <span className="absolute bottom-1 right-1 rounded-md bg-slate-900/70 p-1 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                        <Maximize2 className="h-3 w-3" />
                      </span>
                    </button>
                  ) : (
                    <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-slate-100 text-lg font-bold text-slate-500">
                      {(activeCustomer.name || 'KY').slice(0, 2).toUpperCase()}
                    </div>
                  )}

                  <div className="min-w-0 space-y-1">
                    <h4 className="text-lg font-extrabold text-slate-900 leading-tight">
                      {activeCustomer.name}
                    </h4>
                    {activeCustomer.fatherOrHusbandName && (
                      <p className="text-xs font-medium text-slate-600">
                        Father / Husband: <span className="text-slate-900">{activeCustomer.fatherOrHusbandName}</span>
                      </p>
                    )}
                    <p className="text-xs text-slate-500">
                      {activeCustomer.id} · {activeCustomer.serviceType} · Staff: {activeCustomer.staff}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Saved: {new Date(activeCustomer.updatedAt || activeCustomer.createdAt).toLocaleString('en-IN')}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onUseInCurrentEntry(activeCustomer)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 whitespace-nowrap"
                  >
                    <Zap className="h-3.5 w-3.5" />
                    Use in Current Entry
                  </button>
                </div>
              </div>

              {/* Linked Khata / Udhaar Balance Banner */}
              {activeLinkedAccount && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3">
                  <div>
                    <div className="text-xs font-semibold text-amber-900">
                      Linked Khata / Udhaar Account: {activeLinkedAccount.name}
                    </div>
                    <div className="text-[11px] text-amber-800">
                      {activeLinkedAccount.category}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {(() => {
                      const d = getDisplayBalance(activeLinkedAccount);
                      return (
                        <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
                          {formatINR(d.absAmount)} {d.side}
                        </span>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={() => onOpenPassbook(activeLinkedAccount)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-slate-800 hover:bg-amber-100"
                    >
                      <BookOpen className="h-3.5 w-3.5 text-blue-700" />
                      Passbook
                    </button>
                  </div>
                </div>
              )}

              {/* Structured KYC Details Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-slate-500">Mobile Number</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {activeCustomer.phone || '-'}
                    </div>
                  </div>
                  {activeCustomer.phone && (
                    <button
                      type="button"
                      onClick={() => copyValue('phone', activeCustomer.phone)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
                    >
                      {copiedField === 'phone' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-700" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedField === 'phone' ? 'Copied' : 'Copy'}
                    </button>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-slate-500">Aadhaar Number</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {formatAadhaarDisplay(activeCustomer, !showFullAadhaar)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {activeCustomer.aadhaarNumber && (
                      <button
                        type="button"
                        onClick={() => setShowFullAadhaar((v) => !v)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                        title={showFullAadhaar ? 'Mask Aadhaar' : 'Show Full 12 Digits'}
                      >
                        {showFullAadhaar ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    )}
                    {(activeCustomer.aadhaarNumber || activeCustomer.aadhaarLast4) && (
                      <button
                        type="button"
                        onClick={() =>
                          copyValue(
                            'aadhaar',
                            activeCustomer.aadhaarNumber || activeCustomer.aadhaarLast4
                          )
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        {copiedField === 'aadhaar' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-700" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedField === 'aadhaar' ? 'Copied' : 'Copy'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-slate-500">PAN / Jan Aadhaar / Account No.</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 truncate">
                      {[activeCustomer.pan, activeCustomer.janAadhaarOrAccount].filter(Boolean).join(' · ') || '-'}
                    </div>
                  </div>
                  {(activeCustomer.pan || activeCustomer.janAadhaarOrAccount) && (
                    <button
                      type="button"
                      onClick={() =>
                        copyValue(
                          'pan_jan',
                          activeCustomer.janAadhaarOrAccount || activeCustomer.pan
                        )
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
                    >
                      {copiedField === 'pan_jan' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-700" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedField === 'pan_jan' ? 'Copied' : 'Copy'}
                    </button>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-slate-500">Village / Address</div>
                  <div className="mt-0.5 text-sm font-semibold text-slate-900">
                    {activeCustomer.villageOrAddress || '-'}
                  </div>
                </div>
              </div>

              {activeCustomer.note && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                  <div className="text-slate-500">Staff Remark / Note</div>
                  <div className="mt-0.5 text-slate-800">{activeCustomer.note}</div>
                </div>
              )}

              {/* Optional Attached Document Photo & Digital Signature */}
              {(activeCustomer.docPhotoDataUrl || activeCustomer.signatureDataUrl) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {activeCustomer.docPhotoDataUrl && (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                        <span>Saved Gov Document</span>
                        <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                          {formatGovDocTypeLabel(
                            activeCustomer.govDocType,
                            activeCustomer.govDocLabel
                          )}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setZoomImage({
                            src: activeCustomer.docPhotoDataUrl!,
                            title: `${activeCustomer.name} — ${formatGovDocTypeLabel(
                              activeCustomer.govDocType,
                              activeCustomer.govDocLabel
                            )}`,
                          })
                        }
                        className="group relative inline-block overflow-hidden rounded-xl border border-slate-200"
                      >
                        <img
                          src={activeCustomer.docPhotoDataUrl}
                          alt="ID Document"
                          className="h-36 w-auto max-w-full object-contain bg-slate-50"
                        />
                        <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg bg-slate-900/75 px-2 py-1 text-[11px] font-semibold text-white">
                          <Maximize2 className="h-3 w-3" />
                          View Full
                        </span>
                      </button>
                    </div>
                  )}

                  {activeCustomer.signatureDataUrl && (
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-slate-700">
                        Customer Digital Signature
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setZoomImage({
                            src: activeCustomer.signatureDataUrl!,
                            title: `${activeCustomer.name} — Digital Signature`,
                          })
                        }
                        className="group relative inline-block overflow-hidden rounded-xl border border-slate-200 bg-white p-2"
                      >
                        <img
                          src={activeCustomer.signatureDataUrl}
                          alt="Customer Signature"
                          className="h-32 w-auto max-w-full object-contain bg-white"
                        />
                        <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg bg-slate-900/75 px-2 py-1 text-[11px] font-semibold text-white">
                          <Maximize2 className="h-3 w-3" />
                          View Sign
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Footer Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => printKycProofSlip(activeCustomer, activeLinkedAccount)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print A4 KYC Proof Slip
                  </button>

                  <button
                    type="button"
                    onClick={() => downloadKycProofSlipPdf(activeCustomer, activeLinkedAccount)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    Download A4 PDF
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditForm(activeCustomer)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit / Update KYC
                  </button>
                </div>

                {confirmDeleteId === activeCustomer.id ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleConfirmDelete(activeCustomer)}
                      disabled={deleting}
                      className="min-h-[36px] rounded-lg bg-rose-700 px-3 py-1 text-xs font-bold text-white hover:bg-rose-800"
                    >
                      {deleting ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="min-h-[36px] rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(activeCustomer.id)}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Customer KYC Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveForm}
            className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xl space-y-4 my-auto max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingCustomer ? `Edit KYC: ${editingCustomer.name}` : 'Add New Customer KYC Profile'}
                </h3>
                <p className="text-xs text-slate-500">
                  Saves directly to Supabase so KYC stays synced on PC &amp; Mobile
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Customer Full Name (Hindi / English) *
                </label>
                <input
                  type="text"
                  required
                  value={fName}
                  onChange={(e) => setFName(e.target.value)}
                  placeholder="e.g. Ramesh Kumar / रमेश कुमार"
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Father / Husband Name
                </label>
                <input
                  type="text"
                  value={fFather}
                  onChange={(e) => setFFather(e.target.value)}
                  placeholder="e.g. Ram Lal / राम लाल"
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">Mobile Number</label>
                <input
                  type="tel"
                  value={fPhone}
                  onChange={(e) => setFPhone(e.target.value)}
                  placeholder="e.g. 9876543210"
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Full 12-Digit Aadhaar (or Last 4 below)
                </label>
                <input
                  type="text"
                  maxLength={14}
                  value={fAadhaar}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 12);
                    setFAadhaar(digits);
                    if (digits.length >= 4) setFAadhaar4(digits.slice(-4));
                  }}
                  placeholder="12-digit Aadhaar Number"
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Aadhaar Last 4 Digits (if full not entered)
                </label>
                <input
                  type="text"
                  maxLength={4}
                  value={fAadhaar4}
                  onChange={(e) => setFAadhaar4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="e.g. 4321"
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">Village / Address</label>
                <input
                  type="text"
                  value={fVillage}
                  onChange={(e) => setFVillage(e.target.value)}
                  placeholder="e.g. Bagru / Main Market"
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">PAN Number</label>
                <input
                  type="text"
                  maxLength={10}
                  value={fPan}
                  onChange={(e) => setFPan(e.target.value.toUpperCase())}
                  placeholder="e.g. ABCDE1234F"
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm uppercase"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Jan Aadhaar / Bank Account No.
                </label>
                <input
                  type="text"
                  value={fJanAadhaar}
                  onChange={(e) => setFJanAadhaar(e.target.value)}
                  placeholder="Jan Aadhaar ID or Bank A/c"
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">Service Category</label>
                <input
                  type="text"
                  value={fService}
                  onChange={(e) => setFService(e.target.value)}
                  placeholder="AEPS / DMT / e-Mitra / Udhari"
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Link Khata / Udhari Account (Optional)
                </label>
                <select
                  value={fAccountId}
                  onChange={(e) => setFAccountId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                >
                  <option value="">Auto-match by name (if available)</option>
                  {accounts.map((acc) => {
                    const d = getDisplayBalance(acc);
                    return (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({formatINR(d.absAmount)} {d.side})
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            {transactions.length > 0 && (
              <div className="text-xs">
                <label className="mb-1 block font-semibold text-slate-700">
                  Link Existing Recent Transaction (No Double Count — Optional)
                </label>
                <select
                  value={fTxId ? String(fTxId) : ''}
                  onChange={(e) => setFTxId(e.target.value ? Number(e.target.value) : undefined)}
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
                >
                  <option value="">No Transaction Linked (KYC Profile Only)</option>
                  {transactions
                    .filter((t) => !isZeroImpactVerification(t))
                    .slice(0, 25)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        #{t.id} · {formatINR(t.amount)} · {t.note || t.source} (
                        {new Date(t.created_at).toLocaleTimeString('en-IN', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                        )
                      </option>
                    ))}
                </select>
              </div>
            )}

            <div className="text-xs">
              <label className="mb-1 block font-semibold text-slate-700">Remark / Note</label>
              <input
                type="text"
                value={fNote}
                onChange={(e) => setFNote(e.target.value)}
                placeholder="Any verification note or customer detail..."
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>

            {/* Photos & Gov Document Upload Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700">Customer Photo (&lt;150KB)</span>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    capture="user"
                    onChange={(e) => handlePhotoUpload(e, 'face')}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    {fPhoto ? 'Change' : 'Capture / Upload'}
                  </button>
                </div>
                {fPhoto && (
                  <div className="flex items-center gap-2">
                    <img
                      src={fPhoto}
                      alt="Preview"
                      className="h-12 w-12 rounded-lg border border-slate-300 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setFPhoto('')}
                      className="text-[11px] font-semibold text-rose-700 hover:underline"
                    >
                      Remove Photo
                    </button>
                  </div>
                )}
              </div>

              <GovDocPicker
                compact
                docType={fGovDocType}
                onDocTypeChange={setFGovDocType}
                docLabel={fGovDocLabel}
                onDocLabelChange={setFGovDocLabel}
                docPhotoDataUrl={fDocPhoto}
                onDocPhotoChange={setFDocPhoto}
              />
            </div>

            <DigitalSignaturePad
              compact
              label="Customer Digital Signature (Touch / Finger or Upload)"
              value={fSignature}
              onChange={setFSignature}
            />

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="min-h-[40px] rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-5 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {saving ? 'Syncing to Supabase...' : 'Save Customer KYC'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Photo Zoom Lightbox Modal */}
      {zoomImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-4"
          onClick={() => setZoomImage(null)}
        >
          <div
            className="max-w-xl w-full rounded-2xl bg-white p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900">{zoomImage.title}</span>
              <button
                type="button"
                onClick={() => setZoomImage(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={zoomImage.src}
              alt={zoomImage.title}
              className="max-h-[70vh] w-full rounded-xl object-contain bg-slate-50"
            />
          </div>
        </div>
      )}
    </div>
  );
};
