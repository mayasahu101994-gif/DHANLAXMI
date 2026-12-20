import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  Landmark,
  Layers,
  Loader2,
  ShieldCheck,
  Undo2,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  ExpenseMember,
  ShopAccount,
  ShopTransaction,
  StaffMember,
  WalkInCustomer,
} from '../types/hisab';
import {
  findVyaparAepsAccount,
  formatINR,
  formatRawBalance,
  getAccountBucket,
  getDisplayBalance,
  getSpecialKhataKind,
  isZeroImpactVerification,
} from '../lib/accounting';
import {
  EXPENSE_MEMBERS,
  extractBatchTxId,
  extractCdmLegLabel,
  extractCdmOwner,
  generateCdmBatchId,
  inferOwnerFromAccountName,
  isCdmBankCandidate,
  stripStructuredTags,
} from '../lib/expenseAndCdm';

export type CdmBeneficiaryMode = 'existing_account' | 'external_direct' | 'new_udhari_account';

export interface CdmTripleEntryExecutionPayload {
  batchTxId: string;
  amount: number;
  fee: number;
  includeFeeInVyapar: boolean;
  includeFeeInCashGalla: boolean;
  cashGallaAccountId: string;
  cdmBankAccountId: string;
  cdmBankOwner: ExpenseMember;
  beneficiaryMode: CdmBeneficiaryMode;
  beneficiaryAccountId?: string;
  beneficiaryName: string;
  customerName: string;
  customerPhone: string;
  idOrRef: string;
  note: string;
  kycCustomerId?: string;
}

interface CdmTripleEntrySectionProps {
  accounts: ShopAccount[];
  transactions: ShopTransaction[];
  walkInCustomers: WalkInCustomer[];
  staff: StaffMember;
  onExecuteCdmBatch: (payload: CdmTripleEntryExecutionPayload) => Promise<void>;
  onRequestBatchUndo: (batchTxs: ShopTransaction[]) => void;
  onOpenPassbook?: (account: ShopAccount) => void;
}

export const CdmTripleEntrySection: React.FC<CdmTripleEntrySectionProps> = ({
  accounts,
  transactions,
  walkInCustomers,
  onExecuteCdmBatch,
  onRequestBatchUndo,
  onOpenPassbook,
}) => {
  const nonSpecialAccounts = useMemo(
    () => accounts.filter((a) => getSpecialKhataKind(a) === null),
    [accounts]
  );

  const cashAccounts = useMemo(() => {
    const list = nonSpecialAccounts.filter(
      (a) =>
        getAccountBucket(a) === 'bucket1' &&
        (a.name.toLowerCase().includes('cash') || a.category.toLowerCase().includes('cash'))
    );
    return list.length > 0
      ? [...list].sort((a, b) =>
          a.name.toLowerCase().includes('cash galla') ? -1 : b.name.toLowerCase().includes('cash galla') ? 1 : 0
        )
      : nonSpecialAccounts.filter((a) => getAccountBucket(a) === 'bucket1');
  }, [nonSpecialAccounts]);

  const cdmBankCandidates = useMemo(() => {
    const banks = nonSpecialAccounts.filter(isCdmBankCandidate);
    return banks.length > 0
      ? banks
      : nonSpecialAccounts.filter((a) => getAccountBucket(a) === 'bucket1');
  }, [nonSpecialAccounts]);

  const vyaparAepsAcc = useMemo(() => findVyaparAepsAccount(accounts), [accounts]);

  const accMap = useMemo(() => {
    const m: Record<string, ShopAccount> = {};
    for (const a of accounts) m[a.id] = a;
    return m;
  }, [accounts]);

  const [amountText, setAmountText] = useState('200000');
  const [feeText, setFeeText] = useState('0');
  const [includeFeeInVyapar, setIncludeFeeInVyapar] = useState(true);
  const [includeFeeInCashGalla, setIncludeFeeInCashGalla] = useState(true);
  const [cashGallaAccountId, setCashGallaAccountId] = useState<string>(
    () => cashAccounts[0]?.id || ''
  );
  const [cdmBankOwner, setCdmBankOwner] = useState<ExpenseMember>('Suraj');
  const [cdmBankAccountId, setCdmBankAccountId] = useState<string>(
    () => cdmBankCandidates[0]?.id || ''
  );
  const [beneficiaryMode, setBeneficiaryMode] = useState<CdmBeneficiaryMode>('external_direct');
  const [beneficiaryAccountId, setBeneficiaryAccountId] = useState('');
  const [beneficiaryName, setBeneficiaryName] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [idOrRef, setIdOrRef] = useState('');
  const [kycCustomerId, setKycCustomerId] = useState('');
  const [noteText, setNoteText] = useState('');

  const [confirmPayload, setConfirmPayload] = useState<CdmTripleEntryExecutionPayload | null>(null);
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const resolvedCashId =
    cashGallaAccountId && cashAccounts.some((a) => a.id === cashGallaAccountId)
      ? cashGallaAccountId
      : cashAccounts[0]?.id || '';

  const sortedCdmBanks = useMemo(() => {
    return [...cdmBankCandidates].sort((a, b) => {
      const aOwner = inferOwnerFromAccountName(a.name) === cdmBankOwner ? 0 : 1;
      const bOwner = inferOwnerFromAccountName(b.name) === cdmBankOwner ? 0 : 1;
      if (aOwner !== bOwner) return aOwner - bOwner;
      return a.name.localeCompare(b.name);
    });
  }, [cdmBankCandidates, cdmBankOwner]);

  const resolvedBankId =
    cdmBankAccountId && sortedCdmBanks.some((a) => a.id === cdmBankAccountId)
      ? cdmBankAccountId
      : sortedCdmBanks[0]?.id || '';

  const cashAcc = accMap[resolvedCashId];
  const bankAcc = accMap[resolvedBankId];
  const benefAcc = beneficiaryAccountId ? accMap[beneficiaryAccountId] : undefined;

  const amount = Math.max(0, Number(amountText || 0));
  const fee = Math.max(0, Number(feeText || 0));

  const displayBeneficiaryName =
    beneficiaryMode === 'existing_account'
      ? benefAcc?.name || 'Select Beneficiary Account'
      : beneficiaryName.trim() || customerName.trim() || 'Beneficiary / Customer A/c';

  const handleSelectOwner = (owner: ExpenseMember) => {
    setCdmBankOwner(owner);
    const matched = cdmBankCandidates.find((a) => inferOwnerFromAccountName(a.name) === owner);
    if (matched) setCdmBankAccountId(matched.id);
  };

  const handlePickKyc = (id: string) => {
    setKycCustomerId(id);
    const found = walkInCustomers.find((c) => c.id === id);
    if (!found) return;
    setCustomerName(found.name);
    setCustomerPhone(found.phone || '');
    setIdOrRef(found.aadhaarNumber || (found.aadhaarLast4 ? `XXXX-${found.aadhaarLast4}` : found.pan || ''));
    if (!beneficiaryName.trim()) setBeneficiaryName(found.name);
  };

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg('');
    setSuccessMsg('');
    if (!amount || amount <= 0) {
      setErrMsg('Please enter a valid positive principal amount (₹).');
      return;
    }
    if (!resolvedCashId || !resolvedBankId) {
      setErrMsg('Please select both a Cash Galla account and a CDM/Bank account.');
      return;
    }
    if (resolvedCashId === resolvedBankId) {
      setErrMsg('Cash Galla account and CDM/Bank account must be different.');
      return;
    }
    if (beneficiaryMode === 'existing_account' && !beneficiaryAccountId) {
      setErrMsg('Please select a Beneficiary / Customer / Self account for Leg 3.');
      return;
    }
    if (beneficiaryMode === 'existing_account' && beneficiaryAccountId === resolvedBankId) {
      setErrMsg('Beneficiary account cannot be the same as the CDM/Bank account.');
      return;
    }
    if (beneficiaryMode !== 'existing_account' && !beneficiaryName.trim() && !customerName.trim()) {
      setErrMsg('Please enter Customer Name or Beneficiary Name for Leg 3 & Register.');
      return;
    }

    setConfirmPayload({
      batchTxId: generateCdmBatchId(),
      amount,
      fee,
      includeFeeInVyapar: fee > 0 && includeFeeInVyapar,
      includeFeeInCashGalla: fee > 0 && includeFeeInCashGalla,
      cashGallaAccountId: resolvedCashId,
      cdmBankAccountId: resolvedBankId,
      cdmBankOwner,
      beneficiaryMode,
      beneficiaryAccountId: beneficiaryMode === 'existing_account' ? beneficiaryAccountId : undefined,
      beneficiaryName:
        beneficiaryMode === 'existing_account'
          ? benefAcc?.name || 'Beneficiary'
          : beneficiaryName.trim() || customerName.trim(),
      customerName: customerName.trim() || beneficiaryName.trim() || 'Walk-in Customer',
      customerPhone: customerPhone.trim(),
      idOrRef: idOrRef.trim(),
      note: noteText.trim(),
      kycCustomerId: kycCustomerId || undefined,
    });
  };

  const handleConfirmExecute = async () => {
    if (!confirmPayload || saving) return;
    setSaving(true);
    setErrMsg('');
    try {
      await onExecuteCdmBatch(confirmPayload);
      setSuccessMsg(
        `Posted 3-Leg CDM Batch ${confirmPayload.batchTxId} for ${formatINR(
          confirmPayload.amount
        )}${
          confirmPayload.fee > 0 && confirmPayload.includeFeeInVyapar
            ? ` (+${formatINR(confirmPayload.fee)} fee posted ONLY to Vyapar)`
            : ''
        }. Atomic Undo ready!`
      );
      setConfirmPayload(null);
      setFeeText('0');
      setNoteText('');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to execute 3-leg CDM batch.');
    } finally {
      setSaving(false);
    }
  };

  // Group recent CDM 3-leg batches from transactions
  const groupedBatches = useMemo(() => {
    const map = new Map<string, ShopTransaction[]>();
    for (const tx of transactions) {
      if (isZeroImpactVerification(tx)) continue;
      const bid = extractBatchTxId(tx);
      if (!bid || !bid.toUpperCase().startsWith('CDM-')) continue;
      const arr = map.get(bid) || [];
      arr.push(tx);
      map.set(bid, arr);
    }
    return Array.from(map.entries())
      .map(([batchId, legs]) => {
        const sortedLegs = [...legs].sort((a, b) => {
          const la = extractCdmLegLabel(a.note) || '';
          const lb = extractCdmLegLabel(b.note) || '';
          return la.localeCompare(lb) || a.id - b.id;
        });
        const first = sortedLegs[0];
        const totalFee = sortedLegs.reduce((s, l) => s + Number(l.fee || 0), 0);
        return {
          batchId,
          legs: sortedLegs,
          amount: Number(first?.amount || 0),
          fee: totalFee,
          owner: extractCdmOwner(first?.note) || 'Suraj',
          createdAt: first?.created_at || new Date().toISOString(),
          cleanNote: stripStructuredTags(first?.note || ''),
        };
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [transactions]);

  const totalVolume = useMemo(
    () => groupedBatches.reduce((sum, b) => sum + b.amount, 0),
    [groupedBatches]
  );

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <section className="rounded-2xl border border-cyan-200 bg-gradient-to-r from-cyan-50 via-sky-50 to-indigo-50 p-4 sm:p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-600 to-blue-700 text-white shadow-xs">
                <Layers className="h-5 w-5" />
              </span>
              <div>
                <h2 className="font-display text-base sm:text-lg font-extrabold text-slate-900">
                  CDM / Bank Cash-to-Transfer (Triple-Entry 3-Leg Workflow)
                </h2>
                <p className="text-xs text-slate-600">
                  High-value customer cash (e.g. ₹2,00,000) when portal balance is unavailable —
                  all 3 legs grouped under one <code className="font-mono font-bold">batch_tx_id</code> with atomic Undo/Redo.
                </p>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <div className="rounded-xl border border-cyan-200 bg-white px-3 py-1.5 font-bold text-cyan-900 tabular-nums">
              {groupedBatches.length} Batches
            </div>
            <div className="rounded-xl border border-blue-200 bg-white px-3 py-1.5 font-bold text-blue-900 tabular-nums">
              Vol: {formatINR(totalVolume)}
            </div>
          </div>
        </div>

        {/* Live 3-Leg Flow Preview */}
        <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
          <div className="rounded-xl border border-emerald-200 bg-white p-3 shadow-2xs">
            <div className="flex items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
                <ArrowDownLeft className="h-3 w-3" />
                LEG 1/3 · Cash In
              </span>
              <span className="font-mono font-extrabold text-emerald-700 tabular-nums">
                +{formatINR(amount)}
              </span>
            </div>
            <div className="mt-1.5 font-bold text-slate-900">
              {cashAcc?.name || 'Cash Galla'} <span className="text-emerald-700">Dr.</span>
            </div>
            <div className="text-[11px] text-slate-500">
              Customer cash received · Linked to KYC/Register
            </div>
          </div>

          <div className="rounded-xl border border-blue-200 bg-white p-3 shadow-2xs">
            <div className="flex items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1 rounded-md bg-blue-100 px-2 py-0.5 text-[10px] font-extrabold text-blue-800">
                <Landmark className="h-3 w-3" />
                LEG 2/3 · CDM Deposit
              </span>
              <span className="font-mono font-extrabold text-blue-700 tabular-nums">
                {formatINR(amount)}
              </span>
            </div>
            <div className="mt-1.5 font-bold text-slate-900">
              {bankAcc?.name || `CDM Bank (${cdmBankOwner})`}{' '}
              <span className="text-blue-700">Dr.</span>
            </div>
            <div className="text-[11px] text-slate-500">
              &amp; {cashAcc?.name || 'Cash Galla'} <span className="text-rose-600 font-semibold">Cr.</span> (Cash deposited)
            </div>
          </div>

          <div className="rounded-xl border border-indigo-200 bg-white p-3 shadow-2xs">
            <div className="flex items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1 rounded-md bg-indigo-100 px-2 py-0.5 text-[10px] font-extrabold text-indigo-800">
                <ArrowUpRight className="h-3 w-3" />
                LEG 3/3 · Transfer Out
              </span>
              <span className="font-mono font-extrabold text-indigo-700 tabular-nums">
                {formatINR(amount)}
              </span>
            </div>
            <div className="mt-1.5 font-bold text-slate-900">
              {displayBeneficiaryName} <span className="text-indigo-700">Dr.</span>
            </div>
            <div className="text-[11px] text-slate-500">
              &amp; {bankAcc?.name || 'CDM Bank'} <span className="text-rose-600 font-semibold">Cr.</span>
              {fee > 0 && includeFeeInVyapar ? ` · Fee ${formatINR(fee)} → Vyapar ONLY` : ''}
            </div>
          </div>
        </div>
      </section>

      {/* Form Card */}
      <section className="rounded-2xl border border-slate-200/90 bg-white/95 p-4 sm:p-5 shadow-xs space-y-4">
        {successMsg && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-900">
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
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800">
            {errMsg}
          </div>
        )}

        <form onSubmit={handleOpenConfirm} className="space-y-4">
          {/* Amount & Optional Vyapar Commission */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
            <div className="md:col-span-6 space-y-1.5">
              <label className="block text-[11px] font-extrabold uppercase tracking-wide text-slate-700">
                Principal Cash Amount (₹)
              </label>
              <input
                type="number"
                min="1"
                step="any"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
                placeholder="200000"
                className="h-11 w-full rounded-xl border border-blue-300 bg-blue-50/30 px-3 font-mono text-base font-extrabold text-slate-900"
              />
              <div className="flex flex-wrap gap-1.5">
                {[50000, 100000, 200000, 500000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setAmountText(String(v))}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-mono text-[11px] font-bold text-slate-700 hover:bg-blue-50 hover:border-blue-300"
                  >
                    {formatINR(v)}
                  </button>
                ))}
              </div>
            </div>

            <div className="md:col-span-6 space-y-1.5">
              <label className="block text-[11px] font-extrabold uppercase tracking-wide text-slate-700">
                Optional Service Fee / Commission (₹ — Vyapar ONLY)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={feeText}
                onChange={(e) => setFeeText(e.target.value)}
                placeholder="0"
                className="h-11 w-full rounded-xl border border-amber-300 bg-amber-50/30 px-3 font-mono text-base font-extrabold text-amber-900"
              />
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-700">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeFeeInVyapar}
                    onChange={(e) => setIncludeFeeInVyapar(e.target.checked)}
                  />
                  <span>
                    Post fee ONLY to {vyaparAepsAcc?.name || 'Vyapar: AEPS & DMT'}
                  </span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeFeeInCashGalla}
                    onChange={(e) => setIncludeFeeInCashGalla(e.target.checked)}
                  />
                  <span>Fee received in Cash Galla</span>
                </label>
              </div>
            </div>
          </div>

          {/* Leg 1 & Leg 2 Account Selection */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-900">
                <Banknote className="h-3.5 w-3.5 text-emerald-600" />
                Leg 1 · Cash Galla Account (Dr. In → Leg 2 Cr. Out)
              </label>
              <select
                value={resolvedCashId}
                onChange={(e) => setCashGallaAccountId(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-900"
              >
                {cashAccounts.map((a) => {
                  const d = getDisplayBalance(a);
                  return (
                    <option key={a.id} value={a.id}>
                      {a.name} ({formatINR(d.absAmount)} {d.side})
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-[11px] font-extrabold text-blue-900">
                  <Landmark className="h-3.5 w-3.5 text-blue-600" />
                  Leg 2 · CDM / Bank Account Owner
                </label>
                <div className="inline-flex rounded-lg border border-blue-200 bg-white p-0.5 text-[10px] font-extrabold">
                  {EXPENSE_MEMBERS.map((owner) => (
                    <button
                      key={owner}
                      type="button"
                      onClick={() => handleSelectOwner(owner)}
                      className={`rounded-md px-2 py-0.5 transition-colors ${
                        cdmBankOwner === owner
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 hover:bg-blue-50'
                      }`}
                    >
                      {owner}
                    </button>
                  ))}
                </div>
              </div>
              <select
                value={resolvedBankId}
                onChange={(e) => {
                  setCdmBankAccountId(e.target.value);
                  const found = accMap[e.target.value];
                  const inf = inferOwnerFromAccountName(found?.name);
                  if (inf) setCdmBankOwner(inf);
                }}
                className="h-10 w-full rounded-xl border border-blue-300 bg-white px-2.5 text-xs font-bold text-slate-900"
              >
                {sortedCdmBanks.map((a) => {
                  const d = getDisplayBalance(a);
                  const ownerTag = inferOwnerFromAccountName(a.name);
                  return (
                    <option key={a.id} value={a.id}>
                      {ownerTag ? `[${ownerTag}] ` : ''}
                      {a.name} ({formatINR(d.absAmount)} {d.side})
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {/* Leg 3 Beneficiary & Customer KYC/Register */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-2.5">
              <div className="text-[11px] font-extrabold text-indigo-950">
                Leg 3 · Beneficiary / Customer / Self Account (Dr.)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'external_direct', label: 'External Transfer (No New A/c)' },
                    { id: 'existing_account', label: 'Existing Account / Self' },
                    { id: 'new_udhari_account', label: 'Create Party A/c (Udhari)' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setBeneficiaryMode(m.id)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                      beneficiaryMode === m.id
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-indigo-200 bg-white text-indigo-900 hover:bg-indigo-50'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {beneficiaryMode === 'existing_account' ? (
                <select
                  value={beneficiaryAccountId}
                  onChange={(e) => setBeneficiaryAccountId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-indigo-300 bg-white px-2.5 text-xs font-bold text-slate-900"
                >
                  <option value="">Select Beneficiary / Customer / Self Account...</option>
                  {nonSpecialAccounts
                    .filter((a) => a.id !== resolvedBankId)
                    .map((a) => {
                      const d = getDisplayBalance(a);
                      return (
                        <option key={a.id} value={a.id}>
                          {a.name} ({formatINR(d.absAmount)} {d.side})
                        </option>
                      );
                    })}
                </select>
              ) : (
                <input
                  type="text"
                  value={beneficiaryName}
                  onChange={(e) => setBeneficiaryName(e.target.value)}
                  placeholder="Beneficiary / Receiver Name or Bank A/c Ref"
                  className="h-10 w-full rounded-xl border border-indigo-300 bg-white px-3 text-xs font-semibold text-slate-900"
                />
              )}
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/35 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-950">
                  <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                  Customer Register &amp; KYC Link (Leg 1)
                </span>
                {walkInCustomers.length > 0 && (
                  <select
                    value={kycCustomerId}
                    onChange={(e) => handlePickKyc(e.target.value)}
                    className="h-7 max-w-[180px] rounded-lg border border-emerald-300 bg-white px-2 text-[10px] font-bold text-emerald-900"
                  >
                    <option value="">Pick from KYC Vault...</option>
                    {walkInCustomers.slice(0, 40).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.phone ? `(${c.phone})` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Customer Name"
                  className="h-9 rounded-lg border border-emerald-200 bg-white px-2.5 text-xs"
                />
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="Customer Mobile"
                  className="h-9 rounded-lg border border-emerald-200 bg-white px-2.5 font-mono text-xs"
                />
                <input
                  type="text"
                  value={idOrRef}
                  onChange={(e) => setIdOrRef(e.target.value)}
                  placeholder="Aadhaar / PAN / UTR Ref"
                  className="h-9 rounded-lg border border-emerald-200 bg-white px-2.5 font-mono text-xs"
                />
                <input
                  type="text"
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="Optional Note (e.g. CDM Slip #)"
                  className="h-9 rounded-lg border border-emerald-200 bg-white px-2.5 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
              <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
              All 3 legs share one <code className="font-mono font-bold">batch_tx_id</code> · Atomic Undo/Redo enabled
            </span>
            <button
              type="submit"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-600 via-blue-600 to-indigo-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm hover:from-cyan-700 hover:to-indigo-700"
            >
              <Layers className="h-4 w-4" />
              Review 3-Leg Batch &amp; Confirm →
            </button>
          </div>
        </form>
      </section>

      {/* Recent Triple-Entry Batches */}
      <section className="rounded-2xl border border-slate-200/90 bg-white/95 shadow-xs overflow-hidden">
        <div className="border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Recent CDM Cash-to-Transfer Batches ({groupedBatches.length})
            </h3>
            <p className="text-[11px] text-slate-500">
              1-click Undo reverts ALL 3 legs &amp; Vyapar commission atomically
            </p>
          </div>
        </div>
        {groupedBatches.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No triple-entry CDM batches recorded yet. Use the form above to post your first 3-leg batch.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {groupedBatches.map((batch) => (
              <div key={batch.batchId} className="p-4 space-y-2 hover:bg-slate-50/70">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md border border-cyan-300 bg-cyan-50 px-2 py-0.5 font-mono text-[10px] font-extrabold text-cyan-900">
                      {batch.batchId}
                    </span>
                    <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                      CDM Owner: {batch.owner}
                    </span>
                    <span className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                      {batch.legs.length} Legs
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {new Date(batch.createdAt).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-sm font-extrabold text-slate-900 tabular-nums">
                      {formatINR(batch.amount)}
                    </span>
                    {batch.fee > 0 && (
                      <span className="rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-800">
                        +{formatINR(batch.fee)} Vyapar
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onRequestBatchUndo(batch.legs)}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                    >
                      <Undo2 className="h-3 w-3" />
                      Undo All 3 Legs
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-1.5 text-[11px]">
                  {batch.legs.map((leg) => {
                    const fAcc = accMap[leg.from_account_id];
                    const tAcc = accMap[leg.to_account_id];
                    const legLabel = extractCdmLegLabel(leg.note) || 'Leg';
                    return (
                      <div
                        key={leg.id}
                        className="rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-extrabold text-indigo-700">Leg {legLabel}</div>
                          <div className="text-slate-700 truncate">
                            {leg.from_account_id === leg.to_account_id ? (
                              <button
                                type="button"
                                onClick={() => fAcc && onOpenPassbook?.(fAcc)}
                                className="hover:underline"
                              >
                                {fAcc?.name || leg.from_account_id}
                              </button>
                            ) : (
                              <>
                                {fAcc?.name || leg.from_account_id}{' '}
                                <ArrowRight className="inline h-3 w-3 text-slate-400" />{' '}
                                {tAcc?.name || leg.to_account_id}
                              </>
                            )}
                          </div>
                        </div>
                        <span className="font-mono font-bold text-slate-800 shrink-0">
                          {formatINR(leg.amount)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* One-Click Confirm Modal ("क्या यह सही है?") */}
      {confirmPayload && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-start justify-between gap-3 border-b border-cyan-200 bg-gradient-to-r from-cyan-50 via-sky-50 to-indigo-50 px-5 py-4">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  क्या यह सही है? (Confirm 3-Leg CDM Batch)
                </h3>
                <p className="mt-0.5 font-mono text-[11px] font-bold text-cyan-900">
                  batch_tx_id: {confirmPayload.batchTxId}
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmPayload(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs">
              <div className="space-y-2">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-extrabold text-emerald-900">
                      Leg 1/3 · Customer Cash Received (Register/KYC)
                    </div>
                    <div className="text-slate-700">
                      {accMap[confirmPayload.cashGallaAccountId]?.name} <strong>Dr.</strong> · Customer:{' '}
                      <strong>{confirmPayload.customerName}</strong>
                    </div>
                  </div>
                  <span className="font-mono font-extrabold text-emerald-700 tabular-nums">
                    +{formatINR(confirmPayload.amount)}
                  </span>
                </div>

                <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-extrabold text-blue-900">
                      Leg 2/3 · CDM / Bank Cash Deposit ({confirmPayload.cdmBankOwner})
                    </div>
                    <div className="text-slate-700">
                      {accMap[confirmPayload.cdmBankAccountId]?.name} <strong>Dr.</strong> &amp;{' '}
                      {accMap[confirmPayload.cashGallaAccountId]?.name} <strong>Cr.</strong>
                    </div>
                  </div>
                  <span className="font-mono font-extrabold text-blue-700 tabular-nums">
                    {formatINR(confirmPayload.amount)}
                  </span>
                </div>

                <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-extrabold text-indigo-900">
                      Leg 3/3 · Transfer to Beneficiary / Customer / Self
                    </div>
                    <div className="text-slate-700">
                      <strong>{confirmPayload.beneficiaryName}</strong> Dr. &amp;{' '}
                      {accMap[confirmPayload.cdmBankAccountId]?.name} <strong>Cr.</strong>
                    </div>
                  </div>
                  <span className="font-mono font-extrabold text-indigo-700 tabular-nums">
                    {formatINR(confirmPayload.amount)}
                  </span>
                </div>

                {confirmPayload.fee > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-extrabold text-amber-900">
                        Service Fee / Commission (Vyapar ONLY)
                      </div>
                      <div className="text-slate-700">
                        {confirmPayload.includeFeeInVyapar
                          ? `${vyaparAepsAcc?.name || 'Vyapar: AEPS & Money Transfer'} Dr. +${formatINR(
                              confirmPayload.fee
                            )}`
                          : 'No Vyapar posting selected'}
                        {confirmPayload.includeFeeInCashGalla
                          ? ` · Cash Galla Dr. +${formatINR(confirmPayload.fee)}`
                          : ''}
                      </div>
                    </div>
                    <span className="font-mono font-extrabold text-amber-800 tabular-nums">
                      +{formatINR(confirmPayload.fee)}
                    </span>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700">
                Net Principal Balance check on{' '}
                <strong>{accMap[confirmPayload.cdmBankAccountId]?.name}</strong>:{' '}
                <span className="font-mono font-bold">
                  {formatRawBalance(accMap[confirmPayload.cdmBankAccountId]?.balance || 0)}
                </span>{' '}
                →{' '}
                <span className="font-mono font-bold text-emerald-700">
                  {formatRawBalance(accMap[confirmPayload.cdmBankAccountId]?.balance || 0)} (₹0 net on principal)
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmPayload(null)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 font-bold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleConfirmExecute}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  Confirm &amp; Post All 3 Legs
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
