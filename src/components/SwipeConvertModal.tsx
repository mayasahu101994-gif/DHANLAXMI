import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  Loader2,
  PlusCircle,
  X,
} from 'lucide-react';
import type {
  ShopAccount,
  StaffMember,
  SwipeConvertExecutionPayload,
  SwipeConvertModalRequest,
  UniversalAccountType,
} from '../types/hisab';
import {
  formatINR,
  formatRawBalance,
  getAccountVisualMeta,
} from '../lib/accounting';
import {
  UNIVERSAL_TYPE_OPTIONS,
  buildTargetCategoryString,
  computeFullTypeConversionOutcome,
  computeSwipeAmountOutcome,
  getUniversalAccountType,
  getUniversalTypeMeta,
} from '../lib/swipeConvert';

interface SwipeConvertModalProps {
  request: SwipeConvertModalRequest | null;
  allAccounts: ShopAccount[];
  staff: StaffMember;
  saving?: boolean;
  onClose: () => void;
  onExecute: (payload: SwipeConvertExecutionPayload) => Promise<void>;
}

export const SwipeConvertModal: React.FC<SwipeConvertModalProps> = ({
  request,
  allAccounts,
  staff,
  saving = false,
  onClose,
  onExecute,
}) => {
  const [step, setStep] = useState<'form' | 'confirm'>('form');
  const [mode, setMode] = useState<'convert_type' | 'swipe_amount'>('convert_type');
  const [sourceAccountId, setSourceAccountId] = useState('');
  const [targetType, setTargetType] = useState<UniversalAccountType>('bucket2');
  const [subCategory, setSubCategory] = useState('');
  const [alignSignWithTarget, setAlignSignWithTarget] = useState(true);
  const [amount, setAmount] = useState('');
  const [targetMode, setTargetMode] = useState<'existing' | 'new'>('existing');
  const [targetAccountId, setTargetAccountId] = useState('');
  const [newTargetName, setNewTargetName] = useState('');
  const [swipeBehavior, setSwipeBehavior] = useState<'move_balance' | 'double_entry_cr_to_dr'>(
    'move_balance'
  );
  const [note, setNote] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const sourceAccounts = request?.accounts || [];
  const isMultiSource = sourceAccounts.length > 1;

  const primarySourceAccount = useMemo(() => {
    if (sourceAccounts.length === 0) return null;
    return sourceAccounts.find((a) => a.id === sourceAccountId) || sourceAccounts[0];
  }, [sourceAccounts, sourceAccountId]);

  useEffect(() => {
    if (!request || request.accounts.length === 0) return;
    const first = request.accounts[0];
    const currentType = getUniversalAccountType(first);
    const defaultTargetType: UniversalAccountType =
      currentType === 'bucket3'
        ? 'bucket2'
        : currentType === 'bucket2'
        ? 'bucket3'
        : 'bucket2';
    const targetMeta = getUniversalTypeMeta(defaultTargetType);

    setStep('form');
    setMode(
      request.accounts.length > 1
        ? 'convert_type'
        : request.initialMode || 'convert_type'
    );
    setSourceAccountId(first.id);
    setTargetType(defaultTargetType);
    setSubCategory(targetMeta.defaultSubCategories[0] || '');
    setAlignSignWithTarget(true);
    setAmount(
      request.prefillAmount && request.prefillAmount > 0
        ? String(Math.round(request.prefillAmount))
        : Math.abs(Number(first.balance || 0)) >= 1
        ? String(Math.round(Math.abs(Number(first.balance || 0))))
        : ''
    );
    setTargetMode('existing');
    setNewTargetName('');
    setSwipeBehavior('move_balance');
    setNote(request.prefillNote || '');
    setErrorMsg('');
  }, [request]);

  // Auto-pick best matching target account whenever targetType or primarySourceAccount changes
  const matchingTypeAccounts = useMemo(() => {
    return allAccounts.filter(
      (a) =>
        a.id !== primarySourceAccount?.id && getUniversalAccountType(a) === targetType
    );
  }, [allAccounts, primarySourceAccount?.id, targetType]);

  const otherAvailableAccounts = useMemo(() => {
    return allAccounts.filter((a) => a.id !== primarySourceAccount?.id);
  }, [allAccounts, primarySourceAccount?.id]);

  useEffect(() => {
    if (!request) return;
    if (matchingTypeAccounts.length > 0) {
      if (!matchingTypeAccounts.some((a) => a.id === targetAccountId)) {
        setTargetAccountId(matchingTypeAccounts[0].id);
      }
      setTargetMode((prev) => (prev === 'new' && newTargetName.trim() ? 'new' : 'existing'));
    } else if (otherAvailableAccounts.length > 0) {
      if (!otherAvailableAccounts.some((a) => a.id === targetAccountId)) {
        setTargetAccountId(otherAvailableAccounts[0].id);
      }
    } else {
      setTargetMode('new');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetType, primarySourceAccount?.id, request]);

  const targetMeta = useMemo(() => getUniversalTypeMeta(targetType), [targetType]);

  const targetCategory = useMemo(
    () =>
      buildTargetCategoryString(
        targetType,
        subCategory,
        primarySourceAccount?.category
      ),
    [targetType, subCategory, primarySourceAccount?.category]
  );

  // Full Type Conversion Previews (supports 1 or N accounts)
  const conversionOutcomes = useMemo(() => {
    return sourceAccounts.map((acc) => {
      const cat = buildTargetCategoryString(targetType, subCategory, acc.category);
      return computeFullTypeConversionOutcome(acc, targetType, cat, alignSignWithTarget);
    });
  }, [sourceAccounts, targetType, subCategory, alignSignWithTarget]);

  // Swipe Specific Amount Preview (1 source -> 1 target)
  const effectiveTargetAccount: ShopAccount | null = useMemo(() => {
    if (targetMode === 'new') {
      return {
        id: 'new_preview',
        shop_id: primarySourceAccount?.shop_id || '',
        name: newTargetName.trim() || `New ${targetMeta.shortLabel} Account`,
        category: targetCategory,
        opening: 0,
        balance: 0,
      };
    }
    return (
      allAccounts.find((a) => a.id === targetAccountId) ||
      matchingTypeAccounts[0] ||
      otherAvailableAccounts[0] ||
      null
    );
  }, [
    targetMode,
    newTargetName,
    targetMeta.shortLabel,
    targetCategory,
    primarySourceAccount?.shop_id,
    allAccounts,
    targetAccountId,
    matchingTypeAccounts,
    otherAvailableAccounts,
  ]);

  const parsedAmount = Math.max(0, Number(amount || 0));

  const swipeOutcome = useMemo(() => {
    if (!primarySourceAccount || !effectiveTargetAccount) return null;
    return computeSwipeAmountOutcome(
      primarySourceAccount,
      effectiveTargetAccount,
      parsedAmount,
      swipeBehavior
    );
  }, [primarySourceAccount, effectiveTargetAccount, parsedAmount, swipeBehavior]);

  if (!request || sourceAccounts.length === 0 || !primarySourceAccount) return null;

  const sourceVisual = getAccountVisualMeta(primarySourceAccount);
  const sourceTypeMeta = getUniversalTypeMeta(getUniversalAccountType(primarySourceAccount));

  const handleProceedToConfirm = () => {
    setErrorMsg('');
    if (mode === 'swipe_amount') {
      if (!parsedAmount || parsedAmount <= 0) {
        setErrorMsg('Please enter a valid positive amount (₹) to swipe.');
        return;
      }
      if (targetMode === 'new' && !newTargetName.trim()) {
        setErrorMsg('Please enter a name for the new target account.');
        return;
      }
      if (targetMode === 'existing' && !effectiveTargetAccount) {
        setErrorMsg('Please select a target account or create a new one.');
        return;
      }
    }
    setStep('confirm');
  };

  const handleConfirmExecute = async () => {
    setErrorMsg('');
    try {
      await onExecute({
        mode,
        sourceAccounts: mode === 'convert_type' ? sourceAccounts : [primarySourceAccount],
        targetType,
        targetCategory,
        alignSignWithTarget,
        amount: mode === 'swipe_amount' ? parsedAmount : undefined,
        targetAccountId:
          mode === 'swipe_amount' && targetMode === 'existing'
            ? effectiveTargetAccount?.id
            : undefined,
        createNewTargetName:
          mode === 'swipe_amount' && targetMode === 'new'
            ? newTargetName.trim()
            : undefined,
        swipeBehavior,
        note: note.trim(),
        staff,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Swipe / Convert failed');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-5">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white">
              <ArrowLeftRight className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold text-slate-900 truncate">
                {step === 'confirm'
                  ? 'क्या यह सही है? (Kya ye sahi hai?)'
                  : '↔ Swipe / Convert Account Type & Balance'}
              </h3>
              <p className="text-xs font-medium text-slate-600 truncate">
                {isMultiSource
                  ? `${sourceAccounts.length} accounts selected · Bulk Type Conversion`
                  : `${primarySourceAccount.name} (${sourceTypeMeta.shortLabel} · ${formatRawBalance(
                      sourceVisual.raw
                    )})`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200"
            aria-label="Close Swipe / Convert dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {step === 'form' ? (
            <>
              {/* Mode Switcher */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMode('convert_type');
                    setErrorMsg('');
                  }}
                  className={`rounded-xl border p-3 text-left transition-colors ${
                    mode === 'convert_type'
                      ? 'border-blue-700 bg-blue-700 text-white shadow-xs'
                      : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <div className="text-xs font-extrabold">
                    a) Convert Full Account Type / Bucket
                  </div>
                  <div
                    className={`mt-0.5 text-[11px] ${
                      mode === 'convert_type' ? 'text-blue-100' : 'text-slate-500'
                    }`}
                  >
                    Move {isMultiSource ? `${sourceAccounts.length} accounts` : 'full account'} to Financer/Loan, Udhari, Assets, or Special Khata
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMode('swipe_amount');
                    setErrorMsg('');
                  }}
                  className={`rounded-xl border p-3 text-left transition-colors ${
                    mode === 'swipe_amount'
                      ? 'border-indigo-700 bg-indigo-700 text-white shadow-xs'
                      : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <div className="text-xs font-extrabold">
                    b) Swipe / Transfer Specific Amount (₹)
                  </div>
                  <div
                    className={`mt-0.5 text-[11px] ${
                      mode === 'swipe_amount' ? 'text-indigo-100' : 'text-slate-500'
                    }`}
                  >
                    Move exact ₹ amount between Financer/Loan, Udhari, and Assets
                  </div>
                </button>
              </div>

              {/* Source Account Selector (if multi-selected and switching to swipe_amount) */}
              {mode === 'swipe_amount' && isMultiSource && (
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    Source Account to Swipe Amount From:
                  </label>
                  <select
                    value={primarySourceAccount.id}
                    onChange={(e) => setSourceAccountId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
                  >
                    {sourceAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({formatRawBalance(Number(a.balance || 0))})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Current Source Summary */}
              {!isMultiSource && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-500">Current Source:</span>
                    <span className="font-bold text-slate-900">{primarySourceAccount.name}</span>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${sourceVisual.badgeClass}`}
                    >
                      {sourceVisual.badgeText}
                    </span>
                  </div>
                  <span className={`font-mono text-sm font-extrabold ${sourceVisual.textClass}`}>
                    {formatRawBalance(sourceVisual.raw)}
                  </span>
                </div>
              )}

              {/* Target Type / Bucket Grid (Exact Forced Colors) */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700">
                  Select Target Type / Bucket (नया टाइप चुनें):
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {UNIVERSAL_TYPE_OPTIONS.map((opt) => {
                    const active = targetType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setTargetType(opt.id);
                          setSubCategory(opt.defaultSubCategories[0] || '');
                        }}
                        className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                          active ? opt.activePillClass : opt.pillClass
                        }`}
                      >
                        <div className="text-xs font-extrabold">{opt.label}</div>
                        <div
                          className={`mt-0.5 text-[10px] ${
                            active ? 'opacity-90' : 'opacity-80'
                          }`}
                        >
                          {opt.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sub-category / Sign Alignment for Convert Type */}
              {mode === 'convert_type' ? (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block font-bold text-slate-700">
                        Category Tag
                      </label>
                      <select
                        value={subCategory}
                        onChange={(e) => setSubCategory(e.target.value)}
                        className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
                      >
                        {targetMeta.defaultSubCategories.map((sub) => (
                          <option key={sub} value={sub}>
                            {sub}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block font-bold text-slate-700">
                        Balance Sign Handling (Dr. / Cr.)
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setAlignSignWithTarget(true)}
                          className={`h-10 rounded-xl border px-2 text-[11px] font-bold transition-colors ${
                            alignSignWithTarget
                              ? 'border-blue-700 bg-blue-700 text-white'
                              : 'border-slate-300 bg-white text-slate-700'
                          }`}
                        >
                          Auto-Align ({targetType === 'bucket3' ? 'Cr.' : 'Dr.'})
                        </button>
                        <button
                          type="button"
                          onClick={() => setAlignSignWithTarget(false)}
                          className={`h-10 rounded-xl border px-2 text-[11px] font-bold transition-colors ${
                            !alignSignWithTarget
                              ? 'border-indigo-700 bg-indigo-700 text-white'
                              : 'border-slate-300 bg-white text-slate-700'
                          }`}
                        >
                          Keep Current Sign
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Live Preview of Full Type Conversion */}
                  <div className="space-y-1.5">
                    <div className="font-bold text-slate-700">
                      Live Preview ({conversionOutcomes.length} account{conversionOutcomes.length > 1 ? 's' : ''}):
                    </div>
                    <div className="max-h-40 overflow-y-auto divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                      {conversionOutcomes.map((out) => (
                        <div
                          key={out.account.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">{out.account.name}</div>
                            <div className="text-[10px] text-slate-500">
                              {out.beforeVisual.badgeText} →{' '}
                              <span className={`font-bold ${out.afterVisual.textClass}`}>
                                {out.afterVisual.badgeText}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
                            <span className={out.beforeVisual.textClass}>
                              {formatRawBalance(out.beforeRaw)}
                            </span>
                            <ArrowRight className="h-3 w-3 text-slate-400" />
                            <span className={`font-bold ${out.afterVisual.textClass}`}>
                              {formatRawBalance(out.afterRaw)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                /* Swipe Specific Amount Controls */
                <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block font-bold text-slate-700">
                        Amount to Swipe (₹)
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="any"
                        value={amount}
                        onChange={(e) => {
                          setAmount(e.target.value);
                          setErrorMsg('');
                        }}
                        placeholder="e.g. 5000"
                        className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-base font-bold text-slate-900"
                      />
                      {sourceVisual.absAmount > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {[0.25, 0.5, 1].map((pct) => {
                            const val = Math.round(sourceVisual.absAmount * pct);
                            return (
                              <button
                                key={pct}
                                type="button"
                                onClick={() => setAmount(String(val))}
                                className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                              >
                                {pct === 1 ? '100% Full' : `${pct * 100}%`} ({formatINR(val)})
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="font-bold text-slate-700">
                          Target {targetMeta.shortLabel} Account
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setTargetMode((m) => (m === 'existing' ? 'new' : 'existing'))
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:underline"
                        >
                          <PlusCircle className="h-3 w-3" />
                          {targetMode === 'existing' ? 'Create New Account' : 'Pick Existing'}
                        </button>
                      </div>

                      {targetMode === 'existing' ? (
                        <select
                          value={effectiveTargetAccount?.id || ''}
                          onChange={(e) => setTargetAccountId(e.target.value)}
                          className="h-10 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                        >
                          {matchingTypeAccounts.length > 0 && (
                            <optgroup label={`${targetMeta.emoji} ${targetMeta.shortLabel} Accounts`}>
                              {matchingTypeAccounts.map((a) => (
                                <option key={a.id} value={a.id}>
                                  {a.name} ({formatRawBalance(Number(a.balance || 0))})
                                </option>
                              ))}
                            </optgroup>
                          )}
                          <optgroup label="Other Accounts">
                            {otherAvailableAccounts
                              .filter((a) => !matchingTypeAccounts.some((m) => m.id === a.id))
                              .map((a) => (
                                <option key={a.id} value={a.id}>
                                  {a.name} ({formatRawBalance(Number(a.balance || 0))})
                                </option>
                              ))}
                          </optgroup>
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={newTargetName}
                          onChange={(e) => setNewTargetName(e.target.value)}
                          placeholder={`New ${targetMeta.shortLabel} account name...`}
                          className="h-10 w-full rounded-xl border border-blue-300 bg-white px-3 text-xs font-semibold"
                        />
                      )}
                    </div>
                  </div>

                  {/* Swipe Behavior Rule */}
                  <div>
                    <label className="mb-1 block font-bold text-slate-700">
                      Swipe Balance Effect:
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSwipeBehavior('move_balance')}
                        className={`rounded-xl border px-3 py-2 text-left text-[11px] font-bold transition-colors ${
                          swipeBehavior === 'move_balance'
                            ? 'border-blue-700 bg-blue-700 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        Move / Convert Balance (Source −₹ → Target +₹)
                        <span className="block font-normal opacity-85">
                          Shifts ₹{parsedAmount || 0} from Source type into Target type
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSwipeBehavior('double_entry_cr_to_dr')}
                        className={`rounded-xl border px-3 py-2 text-left text-[11px] font-bold transition-colors ${
                          swipeBehavior === 'double_entry_cr_to_dr'
                            ? 'border-indigo-700 bg-indigo-700 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        Standard Transfer / Settle (Source Cr. → Target Dr.)
                        <span className="block font-normal opacity-85">
                          Standard Tally Cr. on Source, Dr. on Target
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Live Preview of Both Accounts */}
                  {swipeOutcome && effectiveTargetAccount && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                        <div className="text-[10px] font-bold uppercase text-slate-500">
                          Source: {primarySourceAccount.name}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 font-mono text-xs">
                          <span className={swipeOutcome.sourceBeforeVisual.textClass}>
                            {formatRawBalance(swipeOutcome.sourceBeforeRaw)}
                          </span>
                          <ArrowRight className="h-3 w-3 text-slate-400" />
                          <span className={`font-bold ${swipeOutcome.sourceAfterVisual.textClass}`}>
                            {formatRawBalance(swipeOutcome.sourceAfterRaw)}
                          </span>
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                        <div className="text-[10px] font-bold uppercase text-slate-500">
                          Target: {effectiveTargetAccount.name}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 font-mono text-xs">
                          <span className={swipeOutcome.targetBeforeVisual.textClass}>
                            {formatRawBalance(swipeOutcome.targetBeforeRaw)}
                          </span>
                          <ArrowRight className="h-3 w-3 text-slate-400" />
                          <span className={`font-bold ${swipeOutcome.targetAfterVisual.textClass}`}>
                            {formatRawBalance(swipeOutcome.targetAfterRaw)}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Note */}
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  Note / Reason (Staff: {staff})
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={
                    mode === 'convert_type'
                      ? `Convert ${sourceTypeMeta.shortLabel} → ${targetMeta.shortLabel}`
                      : `Swipe ₹${parsedAmount || 0} from ${primarySourceAccount.name} → ${
                          effectiveTargetAccount?.name || targetMeta.shortLabel
                        }`
                  }
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs"
                />
              </div>
            </>
          ) : (
            /* STEP 2: KYA YE SAHI HAI? CONFIRMATION POPUP */
            <div className="space-y-4">
              <div className="rounded-xl border border-amber-300 bg-amber-50/80 px-4 py-3 text-xs font-bold text-amber-950">
                क्या यह सही है? (Kya ye sahi hai?) — Please review Source, Target, Amount, Resulting Balances &amp; Resulting Colors before updating Supabase.
              </div>

              {mode === 'convert_type' ? (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <div className="text-[11px] font-bold text-slate-500">Source Type / Accounts</div>
                      <div className="mt-1 font-bold text-slate-900">
                        {conversionOutcomes.length} account(s)
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-600">
                        From: {sourceTypeMeta.label}
                      </div>
                    </div>
                    <div className={`rounded-xl border p-3 ${targetMeta.badgeClass}`}>
                      <div className="text-[11px] font-bold opacity-80">Target Type &amp; Color</div>
                      <div className="mt-1 font-extrabold">{targetMeta.label}</div>
                      <div className="mt-0.5 text-[11px] opacity-90">{targetMeta.hint}</div>
                    </div>
                  </div>

                  <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white overflow-hidden text-xs">
                    {conversionOutcomes.map((out) => (
                      <div
                        key={out.account.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                      >
                        <div>
                          <div className="font-bold text-slate-900">{out.account.name}</div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${out.beforeVisual.badgeClass}`}
                            >
                              {out.beforeVisual.badgeText}
                            </span>
                            <ArrowRight className="h-3 w-3 text-slate-400" />
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${out.afterVisual.badgeClass}`}
                            >
                              {out.afterVisual.badgeText}
                            </span>
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <div className={`text-[11px] ${out.beforeVisual.textClass}`}>
                            Before: {formatRawBalance(out.beforeRaw)}
                          </div>
                          <div className={`text-sm font-extrabold ${out.afterVisual.textClass}`}>
                            After: {formatRawBalance(out.afterRaw)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                swipeOutcome &&
                effectiveTargetAccount && (
                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3">
                      <span className="font-bold text-blue-950">Swiped Amount (₹):</span>
                      <span className="font-mono text-2xl font-extrabold text-blue-800">
                        {formatINR(parsedAmount)}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold uppercase text-slate-500">
                            Source Account
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${swipeOutcome.sourceAfterVisual.badgeClass}`}
                          >
                            {swipeOutcome.sourceAfterVisual.badgeText}
                          </span>
                        </div>
                        <div className="text-sm font-extrabold text-slate-900">
                          {primarySourceAccount.name}
                        </div>
                        <div className="rounded-lg bg-slate-50 px-2.5 py-2 font-mono space-y-1">
                          <div className="flex justify-between text-[11px]">
                            <span className="text-slate-500">Before:</span>
                            <span className={swipeOutcome.sourceBeforeVisual.textClass}>
                              {formatRawBalance(swipeOutcome.sourceBeforeRaw)}
                            </span>
                          </div>
                          <div className="flex justify-between text-xs font-extrabold">
                            <span className="text-slate-600">After:</span>
                            <span className={swipeOutcome.sourceAfterVisual.textClass}>
                              {formatRawBalance(swipeOutcome.sourceAfterRaw)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold uppercase text-slate-500">
                            Target Account {targetMode === 'new' ? '(New)' : ''}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${swipeOutcome.targetAfterVisual.badgeClass}`}
                          >
                            {swipeOutcome.targetAfterVisual.badgeText}
                          </span>
                        </div>
                        <div className="text-sm font-extrabold text-slate-900">
                          {effectiveTargetAccount.name}
                        </div>
                        <div className="rounded-lg bg-slate-50 px-2.5 py-2 font-mono space-y-1">
                          <div className="flex justify-between text-[11px]">
                            <span className="text-slate-500">Before:</span>
                            <span className={swipeOutcome.targetBeforeVisual.textClass}>
                              {formatRawBalance(swipeOutcome.targetBeforeRaw)}
                            </span>
                          </div>
                          <div className="flex justify-between text-xs font-extrabold">
                            <span className="text-slate-600">After:</span>
                            <span className={swipeOutcome.targetAfterVisual.textClass}>
                              {formatRawBalance(swipeOutcome.targetAfterRaw)}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )
              )}

              {note.trim() && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-700">
                  <span className="font-bold">Note:</span> {note.trim()}
                </div>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          {step === 'form' ? (
            <>
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleProceedToConfirm}
                disabled={saving}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-5 text-xs font-bold text-white hover:bg-blue-800"
              >
                Review &amp; Confirm (क्या यह सही है?) →
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setStep('form')}
                disabled={saving}
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                ← Back / Edit
              </button>
              <button
                type="button"
                onClick={handleConfirmExecute}
                disabled={saving}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-700 px-5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                {saving ? 'Syncing Supabase...' : '✓ Haan, Sahi Hai (Apply & Sync)'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
