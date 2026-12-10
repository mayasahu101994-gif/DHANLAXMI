import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  Plus,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  MainHisabPushOption,
  MainHisabPushRequest,
  ShopAccount,
} from '../types/hisab';
import {
  formatINR,
  formatRawBalance,
  getAccountBucket,
  getAccountVisualMeta,
  getBaseCategory,
  getSpecialKhataKind,
} from '../lib/accounting';
import { findMatchingAccount } from '../lib/khatabookReconcile';

interface MainHisabPushModalProps {
  request: MainHisabPushRequest | null;
  accounts: ShopAccount[];
  isSubmitting: boolean;
  onClose: () => void;
  onConfirmPush: (params: {
    option: MainHisabPushOption;
    targetAccountId: string;
    createNewAccountName?: string;
    replaceSide?: 'Dr.' | 'Cr.';
    amount: number;
    note: string;
  }) => Promise<void> | void;
}

const PUSH_OPTIONS: {
  id: MainHisabPushOption;
  label: string;
  hint: string;
  badgeClass: string;
  activeClass: string;
}[] = [
  {
    id: 'view_only',
    label: 'Sirf Record / View Only (Main Hisab Me Koi Badlav Nahi)',
    hint: 'Sirf standalone record me rahega — Credit, Debit, Udhari, Assets, Loan par 0 asar.',
    badgeClass: 'border-slate-200 bg-slate-50 text-slate-700',
    activeClass: 'border-indigo-700 bg-indigo-700 text-white',
  },
  {
    id: 'credit',
    label: 'Credit Me Add Karein',
    hint: 'Selected single account me Credit (+Cr.) entry post hogi.',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    activeClass: 'border-emerald-700 bg-emerald-600 text-white',
  },
  {
    id: 'debit',
    label: 'Debit Me Add Karein',
    hint: 'Selected single account me Debit (Dr.) entry post hogi.',
    badgeClass: 'border-blue-200 bg-blue-50 text-blue-800',
    activeClass: 'border-blue-700 bg-blue-600 text-white',
  },
  {
    id: 'udhari',
    label: 'Udhari Me Add Karein',
    hint: 'Main Udhari (Red) khate me single account entry add hogi.',
    badgeClass: 'border-rose-300 bg-rose-50 text-rose-800',
    activeClass: 'border-rose-700 bg-rose-600 text-white',
  },
  {
    id: 'assets',
    label: 'Assets Me Add Karein',
    hint: 'Cash / Bank / Portal (Blue Assets) me single account Dr. asset add hoga.',
    badgeClass: 'border-blue-300 bg-blue-50 text-blue-800',
    activeClass: 'border-blue-700 bg-blue-600 text-white',
  },
  {
    id: 'loan',
    label: 'Loan / Dena Me Add Karein',
    hint: 'Finance / Loan / Dena (Green) khate me single account Cr. dena add hoga.',
    badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-800',
    activeClass: 'border-emerald-700 bg-emerald-600 text-white',
  },
  {
    id: 'replace',
    label: 'Balance Update / Replace Karein',
    hint: 'Selected single account ka exact balance set/replace karein.',
    badgeClass: 'border-amber-300 bg-amber-50 text-amber-900',
    activeClass: 'border-amber-700 bg-amber-600 text-white',
  },
];

export const MainHisabPushModal: React.FC<MainHisabPushModalProps> = ({
  request,
  accounts,
  isSubmitting,
  onClose,
  onConfirmPush,
}) => {
  const [selectedOption, setSelectedOption] = useState<MainHisabPushOption>('view_only');
  const [targetAccountId, setTargetAccountId] = useState<string>('__create_new__');
  const [newAccountName, setNewAccountName] = useState<string>('');
  const [amountInput, setAmountInput] = useState<string>('0');
  const [replaceSide, setReplaceSide] = useState<'Dr.' | 'Cr.'>('Dr.');
  const [noteInput, setNoteInput] = useState<string>('');
  const [step, setStep] = useState<'choose' | 'confirm'>('choose');

  const lastInitReqRef = useRef<MainHisabPushRequest | null>(null);
  const manualPickerTouchedRef = useRef(false);

  const selectableAccounts = useMemo(() => {
    if (!request) return accounts.filter((a) => getSpecialKhataKind(a) === null);
    if (request.sourceKind === 'khatabook') {
      return accounts;
    }
    return accounts.filter(
      (a) => getSpecialKhataKind(a) === null && a.id !== request.sourceAccount?.id
    );
  }, [accounts, request]);

  const filteredAccounts = useMemo(() => {
    const scoreAcc = (acc: ShopAccount) => {
      const b = getAccountBucket(acc);
      const partyLower = (request?.partyName || '').trim().toLowerCase();
      const nameLower = (acc.name || '').trim().toLowerCase();
      const exactMatch = partyLower && nameLower === partyLower ? 200 : 0;
      const nameMatch = partyLower && nameLower.includes(partyLower) ? 100 : 0;
      if (selectedOption === 'assets') return (b === 'bucket1' ? 50 : 0) + exactMatch + nameMatch;
      if (selectedOption === 'udhari') return (b === 'bucket2' ? 50 : 0) + exactMatch + nameMatch;
      if (selectedOption === 'loan') return (b === 'bucket3' ? 50 : 0) + exactMatch + nameMatch;
      return exactMatch + nameMatch;
    };
    return [...selectableAccounts].sort(
      (a, b) => scoreAcc(b) - scoreAcc(a) || (a.name || '').localeCompare(b.name || '')
    );
  }, [selectableAccounts, request?.partyName, selectedOption]);

  // Initialize state ONLY when a new request opens (never reset on 12s background polling)
  useEffect(() => {
    if (!request) {
      lastInitReqRef.current = null;
      manualPickerTouchedRef.current = false;
      return;
    }
    if (lastInitReqRef.current === request) return;
    lastInitReqRef.current = request;
    manualPickerTouchedRef.current = false;

    setSelectedOption('view_only');
    setStep('choose');
    setAmountInput(String(Math.max(0, Math.round(Number(request.amount || 0)))));
    setNewAccountName(request.partyName || '');
    setNoteInput(
      request.note ||
        `[${request.sourceKind === 'khatabook' ? 'Khatabook' : request.sourceKind.toUpperCase()} Push] ${request.partyName}`
    );

    const cleanParty = (request.partyName || '').trim();
    const partyLower = cleanParty.toLowerCase();
    const exactMatched = partyLower
      ? selectableAccounts.find((a) => (a.name || '').trim().toLowerCase() === partyLower)
      : undefined;
    const fuzzyMatched =
      !exactMatched && cleanParty
        ? findMatchingAccount(cleanParty, selectableAccounts)
        : null;
    const matched = exactMatched || fuzzyMatched || null;

    if (matched) {
      setTargetAccountId(matched.id);
    } else {
      // Strictly create ONLY this exact new party/account; never fall back to accounts[0] (e.g. Suraj SBI / Dhanlaxmi)
      setTargetAccountId('__create_new__');
    }
  }, [request, selectableAccounts]);

  // Adjust replaceSide when option changes; NEVER inject unrelated bucket[0] accounts
  useEffect(() => {
    if (!request) return;
    if (selectedOption === 'loan') {
      setReplaceSide('Cr.');
    } else if (selectedOption === 'udhari' || selectedOption === 'assets') {
      setReplaceSide('Dr.');
    }

    if (manualPickerTouchedRef.current) return;
    if (selectedOption !== 'loan' && selectedOption !== 'udhari' && selectedOption !== 'assets') {
      return;
    }

    const desiredBucket =
      selectedOption === 'loan'
        ? 'bucket3'
        : selectedOption === 'udhari'
        ? 'bucket2'
        : 'bucket1';

    const currentSelected =
      targetAccountId !== '__create_new__'
        ? selectableAccounts.find((a) => a.id === targetAccountId) || null
        : null;

    if (currentSelected && getAccountBucket(currentSelected) === desiredBucket) {
      return;
    }

    const cleanParty = (request.partyName || '').trim();
    const bucketPool = selectableAccounts.filter((a) => getAccountBucket(a) === desiredBucket);
    const partyMatchInBucket = cleanParty ? findMatchingAccount(cleanParty, bucketPool) : null;

    if (partyMatchInBucket) {
      setTargetAccountId(partyMatchInBucket.id);
    } else {
      setTargetAccountId('__create_new__');
    }
  }, [selectedOption, selectableAccounts, request, targetAccountId]);

  if (!request) return null;

  const amount = Math.max(0, Number(amountInput || 0));
  const selectedAccount =
    targetAccountId !== '__create_new__'
      ? selectableAccounts.find((a) => a.id === targetAccountId) || null
      : null;

  const previewTarget = (() => {
    if (selectedOption === 'view_only') {
      return { beforeRaw: 0, afterRaw: 0 };
    }
    const beforeRaw = selectedAccount ? Number(selectedAccount.balance || 0) : 0;
    let afterRaw = beforeRaw;
    if (selectedOption === 'credit' || selectedOption === 'loan') {
      afterRaw = beforeRaw + amount;
    } else if (selectedOption === 'debit' || selectedOption === 'udhari' || selectedOption === 'assets') {
      afterRaw = beforeRaw - amount;
    } else if (selectedOption === 'replace') {
      afterRaw = replaceSide === 'Dr.' ? -amount : amount;
    }
    return { beforeRaw, afterRaw };
  })();

  const selectedOptionMeta = PUSH_OPTIONS.find((o) => o.id === selectedOption)!;
  const effectiveNewName = newAccountName.trim() || request.partyName;
  const targetDisplayName = selectedAccount
    ? selectedAccount.name
    : `${effectiveNewName} (New Single Account)`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">
              Main Hisab Integration Check
            </p>
            <h3 className="text-base font-bold text-slate-900">
              {request.title}
            </h3>
            {request.subtitle && (
              <p className="mt-0.5 text-xs text-slate-500">{request.subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {/* Mandatory Hindi Question Prompt */}
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5">
            <p className="text-sm font-bold text-indigo-950">
              क्या इस entry को अपने main hisab में Credit, Debit, Udhari, Update, Assets, या Loan में add करना है?
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-indigo-800">
              <span className="rounded-lg bg-white px-2.5 py-1 font-semibold border border-indigo-200">
                Party: {request.partyName}
              </span>
              <span className="rounded-lg bg-white px-2.5 py-1 font-semibold border border-indigo-200">
                Amount: {formatINR(amount)}
              </span>
              <span className="rounded-lg bg-white px-2.5 py-1 font-semibold border border-indigo-200">
                Date: {request.date}
              </span>
            </div>
          </div>

          {step === 'choose' ? (
            <>
              <div className="grid gap-2">
                {PUSH_OPTIONS.map((opt) => {
                  const isActive = selectedOption === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSelectedOption(opt.id)}
                      className={`flex items-start justify-between gap-3 rounded-xl border p-3 text-left transition ${
                        isActive ? opt.activeClass : `${opt.badgeClass} hover:opacity-90`
                      }`}
                    >
                      <div>
                        <p className="text-xs font-bold sm:text-sm">{opt.label}</p>
                        <p className={`mt-0.5 text-[11px] ${isActive ? 'text-white/90' : 'opacity-80'}`}>
                          {opt.hint}
                        </p>
                      </div>
                      {isActive && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
                    </button>
                  );
                })}
              </div>

              {selectedOption !== 'view_only' && (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-[11px] font-semibold text-emerald-950">
                    🎯 Single Account Only:{' '}
                    {selectedAccount ? (
                      <>
                        Updating existing <strong>{selectedAccount.name}</strong>
                      </>
                    ) : (
                      <>
                        Creating 1 new account ONLY: <strong>+ {effectiveNewName}</strong>
                      </>
                    )}{' '}
                    — koi extra ya default account add nahi hoga.
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Main Hisab Account Select Karein
                      </label>
                      <select
                        value={targetAccountId}
                        onChange={(e) => {
                          manualPickerTouchedRef.current = true;
                          setTargetAccountId(e.target.value);
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900"
                      >
                        <option value="__create_new__">
                          + Create New Single Account ({effectiveNewName})
                        </option>
                        {filteredAccounts.map((acc) => {
                          const vis = getAccountVisualMeta(acc);
                          return (
                            <option key={acc.id} value={acc.id}>
                              {acc.name} ({getBaseCategory(acc.category)}) · {formatRawBalance(acc.balance)} · {vis.badgeText}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Amount (₹)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={amountInput}
                        onChange={(e) => setAmountInput(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900"
                      />
                    </div>
                  </div>

                  {targetAccountId === '__create_new__' && (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        New Account Name (Only This Single Account Will Be Created)
                      </label>
                      <input
                        type="text"
                        value={newAccountName}
                        onChange={(e) => setNewAccountName(e.target.value)}
                        placeholder="Enter exact account name"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900"
                      />
                    </div>
                  )}

                  {selectedOption === 'replace' && (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Exact Balance Side
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setReplaceSide('Dr.')}
                          className={`rounded-lg border px-3 py-2 text-xs font-bold ${
                            replaceSide === 'Dr.'
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          Debit (Dr. / Asset / Udhari)
                        </button>
                        <button
                          type="button"
                          onClick={() => setReplaceSide('Cr.')}
                          className={`rounded-lg border px-3 py-2 text-xs font-bold ${
                            replaceSide === 'Cr.'
                              ? 'border-emerald-600 bg-emerald-600 text-white'
                              : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          Credit (Cr. / Loan / Jama)
                        </button>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Main Ledger Note
                    </label>
                    <input
                      type="text"
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                {selectedOption === 'view_only' ? (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() =>
                      onConfirmPush({
                        option: 'view_only',
                        targetAccountId: '',
                        amount,
                        note: noteInput,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-50"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Sirf Record Me Rakhein (Main Hisab No Change)
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={amount <= 0 && selectedOption !== 'replace'}
                    onClick={() => setStep('confirm')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    Next: Verify ("क्या यह सही है?")
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
                <div className="flex items-center gap-2 text-amber-900">
                  <ShieldCheck className="h-5 w-5" />
                  <h4 className="text-sm font-bold">क्या यह सही है? (Kya ye sahi hai?)</h4>
                </div>
                <p className="mt-1 text-xs text-amber-800">
                  Confirm karne par <strong>sirf yehi 1 selected account</strong> Main Hisab ({selectedOptionMeta.label}) me live save hoga — koi extra ya default account add nahi hoga.
                </p>

                <div className="mt-3 space-y-2 rounded-lg border border-amber-200 bg-white p-3 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Action:</span>
                    <span className="font-bold text-slate-900">{selectedOptionMeta.label}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Single Target Account:</span>
                    <span className="font-bold text-slate-900">{targetDisplayName}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Account Mode:</span>
                    <span className="font-bold text-emerald-700">
                      {selectedAccount
                        ? 'Update 1 Existing Account Only'
                        : `Create 1 New Account Only (+${effectiveNewName})`}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Amount:</span>
                    <span className="font-bold text-indigo-700">{formatINR(amount)}</span>
                  </div>
                  <div className="flex justify-between gap-2 border-t border-slate-100 pt-2">
                    <span className="text-slate-500">Balance Before → After:</span>
                    <span className="font-bold text-slate-900">
                      {formatRawBalance(previewTarget.beforeRaw)} → {formatRawBalance(previewTarget.afterRaw)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setStep('choose')}
                  disabled={isSubmitting}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Back / Edit
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() =>
                    onConfirmPush({
                      option: selectedOption,
                      targetAccountId,
                      createNewAccountName:
                        targetAccountId === '__create_new__'
                          ? effectiveNewName
                          : undefined,
                      replaceSide,
                      amount,
                      note: noteInput,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  Haan, Sirf Ye 1 Khata Add Karein
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
