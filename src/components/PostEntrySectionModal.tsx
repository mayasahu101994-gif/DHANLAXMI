import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  PostEntrySectionChoice,
  PostEntrySectionConfirmPayload,
  PostEntrySectionRequest,
  ShopAccount,
} from '../types/hisab';
import {
  formatINR,
  formatRawBalance,
  getAccountBucket,
  getBaseCategory,
  getSpecialKhataKind,
} from '../lib/accounting';
import { findMatchingAccount } from '../lib/khatabookReconcile';
import {
  computeSectionUpdateDelta,
  previewPendingPrimaryChanges,
  suggestDefaultOperationForSection,
} from '../lib/postEntrySectionMath';

interface PostEntrySectionModalProps {
  request: PostEntrySectionRequest | null;
  accounts: ShopAccount[];
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (payload: PostEntrySectionConfirmPayload) => Promise<void> | void;
}

const SECTION_CARDS: Array<{
  id: PostEntrySectionChoice;
  title: string;
  subtitle: string;
  idleClass: string;
  activeClass: string;
}> = [
  {
    id: 'assets',
    title: '🔵 Assets',
    subtitle: 'Cash Galla / Bank / Portal (Dr.)',
    idleClass: 'border-blue-200 bg-blue-50/70 text-blue-900 hover:bg-blue-100/70',
    activeClass: 'border-blue-700 bg-blue-700 text-white shadow-sm',
  },
  {
    id: 'udhari',
    title: '🔴 Udhari',
    subtitle: 'Customer / Party Udhari (Red)',
    idleClass: 'border-rose-300 bg-rose-50/75 text-rose-900 hover:bg-rose-100/80',
    activeClass: 'border-rose-700 bg-rose-700 text-white shadow-sm',
  },
  {
    id: 'vyapar_kharch',
    title: '🟢🔴 Vyapar Kharch',
    subtitle: 'Vyapar Khata (Green) / Kharcha (Red) · Non-Intrusive',
    idleClass: 'border-emerald-300 bg-gradient-to-r from-emerald-50 to-rose-50 text-slate-900 hover:opacity-95',
    activeClass: 'border-indigo-700 bg-indigo-700 text-white shadow-sm',
  },
  {
    id: 'loan',
    title: '🟢 Loan',
    subtitle: 'Finance / Loan / Dena (Green Cr.)',
    idleClass: 'border-emerald-300 bg-emerald-50/80 text-emerald-900 hover:bg-emerald-100/80',
    activeClass: 'border-emerald-700 bg-emerald-700 text-white shadow-sm',
  },
  {
    id: 'skip',
    title: '⚪ No / Skip Section Update',
    subtitle: 'Keep entry / preview only (0 extra section change)',
    idleClass: 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100',
    activeClass: 'border-slate-800 bg-slate-800 text-white shadow-sm',
  },
];

export const PostEntrySectionModal: React.FC<PostEntrySectionModalProps> = ({
  request,
  accounts,
  isSubmitting,
  onClose,
  onConfirm,
}) => {
  const [sectionChoice, setSectionChoice] = useState<PostEntrySectionChoice>('skip');
  const [vyaparKind, setVyaparKind] = useState<'vyapar' | 'kharcha'>('kharcha');
  const [targetAccountId, setTargetAccountId] = useState<string>('__create_new__');
  const [createNewName, setCreateNewName] = useState<string>('');
  const [sectionOperation, setSectionOperation] = useState<'add' | 'minus'>('add');
  const [amountInput, setAmountInput] = useState<string>('0');
  const [noteInput, setNoteInput] = useState<string>('');

  const lastInitReqIdRef = useRef<string | null>(null);
  const lastSectionInitKeyRef = useRef<string>('');

  const primaryPreviews = useMemo(
    () => (request?.pendingPrimaryEntry ? previewPendingPrimaryChanges(request.pendingPrimaryEntry, accounts) : []),
    [request?.pendingPrimaryEntry, accounts]
  );

  const isCustomerAccountPrompt = request?.promptVariant === 'customer_account';

  // Determine default section whenever a new request opens
  useEffect(() => {
    if (!request) {
      lastInitReqIdRef.current = null;
      lastSectionInitKeyRef.current = '';
      return;
    }
    if (lastInitReqIdRef.current === request.id) return;
    lastInitReqIdRef.current = request.id;

    const initialChoice: PostEntrySectionChoice =
      request.promptVariant === 'customer_account'
        ? 'skip'
        : request.suggestedSection && request.suggestedSection !== 'skip'
        ? request.suggestedSection
        : 'skip';
    setSectionChoice(initialChoice);
    setVyaparKind(
      request.suggestedVyaparKind ||
        (request.direction === 'incoming' ? 'vyapar' : 'kharcha')
    );
    setAmountInput(String(Math.max(0, Math.round(Number(request.amount || 0)))));
    setCreateNewName(request.partyName || 'New Khata');
    setNoteInput(request.note || `${request.partyName} — ${request.directionLabel}`);
  }, [request]);

  const prioritizedAccounts = useMemo(() => {
    const matchesChoice = (acc: ShopAccount): number => {
      const sk = getSpecialKhataKind(acc);
      const b = getAccountBucket(acc);
      if (sectionChoice === 'vyapar_kharch' && !isCustomerAccountPrompt) {
        if (sk === vyaparKind) return 100;
        if (sk !== null) return 60;
        return 10;
      }
      if (sk !== null) return -10;
      if (sectionChoice === 'assets' && b === 'bucket1') return 90;
      if (sectionChoice === 'udhari' && b === 'bucket2') return 90;
      if (sectionChoice === 'loan' && b === 'bucket3') return 90;
      return 20;
    };

    const partyLower = (request?.partyName || '').trim().toLowerCase();
    const baseList = isCustomerAccountPrompt
      ? accounts.filter((a) => getSpecialKhataKind(a) === null)
      : accounts;
    return [...baseList].sort((a, b) => {
      const pA = matchesChoice(a) + (partyLower && a.name.toLowerCase().includes(partyLower) ? 15 : 0);
      const pB = matchesChoice(b) + (partyLower && b.name.toLowerCase().includes(partyLower) ? 15 : 0);
      return pB - pA || a.name.localeCompare(b.name);
    });
  }, [accounts, sectionChoice, vyaparKind, request?.partyName, isCustomerAccountPrompt]);

  // Auto-select ONLY exact/matching account; NEVER fall back to pool[0] (e.g. Suraj SBI / Dhanlaxmi)
  useEffect(() => {
    if (!request || sectionChoice === 'skip') return;
    const initKey = `${request.id}:${sectionChoice}:${vyaparKind}`;
    if (lastSectionInitKeyRef.current === initKey) return;
    lastSectionInitKeyRef.current = initKey;

    const party = (request.partyName || '').trim();
    const partyLower = party.toLowerCase();

    let pool: ShopAccount[] = [];
    if (sectionChoice === 'vyapar_kharch' && !isCustomerAccountPrompt) {
      pool = accounts.filter((a) => getSpecialKhataKind(a) === vyaparKind);
    } else if (sectionChoice === 'assets') {
      pool = accounts.filter((a) => getSpecialKhataKind(a) === null && getAccountBucket(a) === 'bucket1');
    } else if (sectionChoice === 'udhari') {
      pool = accounts.filter((a) => getSpecialKhataKind(a) === null && getAccountBucket(a) === 'bucket2');
    } else if (sectionChoice === 'loan') {
      pool = accounts.filter((a) => getSpecialKhataKind(a) === null && getAccountBucket(a) === 'bucket3');
    }

    const exactMatch = partyLower
      ? pool.find((a) => (a.name || '').trim().toLowerCase() === partyLower) || null
      : null;
    const partyMatch = exactMatch || (party ? findMatchingAccount(party, pool) : null);
    const isGenericEmptyParty =
      !party || /^(new khata|customer|party|khatabook party|imported party)$/i.test(party);
    const picked =
      partyMatch ||
      (sectionChoice === 'vyapar_kharch' && !isCustomerAccountPrompt && isGenericEmptyParty
        ? pool[0] || null
        : null);

    if (picked) {
      setTargetAccountId(picked.id);
    } else {
      setTargetAccountId('__create_new__');
      setCreateNewName(
        party ||
          (sectionChoice === 'vyapar_kharch'
            ? vyaparKind === 'vyapar'
              ? 'Vyapar Khata'
              : 'Kharcha Khata'
            : sectionChoice === 'loan'
            ? 'Loan Khata'
            : sectionChoice === 'udhari'
            ? 'Udhari Party'
            : 'Cash / Bank')
      );
    }

    setSectionOperation(
      suggestDefaultOperationForSection(sectionChoice, request.direction, picked)
    );
  }, [sectionChoice, vyaparKind, request, accounts, isCustomerAccountPrompt]);

  if (!request) return null;

  const amount = Math.max(0, Math.round(Number(amountInput || 0)));
  const selectedAcc =
    targetAccountId !== '__create_new__'
      ? accounts.find((a) => a.id === targetAccountId) || null
      : null;

  const pendingOffset =
    selectedAcc && primaryPreviews.length > 0
      ? primaryPreviews.find((p) => p.accountId === selectedAcc.id)?.rawDelta || 0
      : 0;

  const sectionPreview = computeSectionUpdateDelta({
    sectionChoice,
    sectionOperation,
    amount,
    targetAccount: selectedAcc,
    vyaparKind,
    fallbackAccountName:
      createNewName.trim() ||
      (sectionChoice === 'vyapar_kharch'
        ? vyaparKind === 'vyapar'
          ? 'Vyapar Khata'
          : 'Kharcha Khata'
        : request.partyName || 'New Khata'),
    pendingPrimaryDeltaOffset: pendingOffset,
  });

  const primaryAlreadyTouchedTarget = Boolean(
    selectedAcc &&
      (request.primaryChanges?.some((c) => c.accountId === selectedAcc.id) ||
        primaryPreviews.some((p) => p.accountId === selectedAcc.id))
  );

  const originBadge =
    request.origin === 'voice'
      ? '🎙️ Voice AI'
      : request.origin === 'scanner'
      ? '📸 Scanned / Imported'
      : '✍️ Manual Quick Entry';

  const handleSubmitConfirm = async (discardPendingPrimary = false) => {
    const safeChoice: PostEntrySectionChoice =
      isCustomerAccountPrompt && sectionChoice === 'vyapar_kharch' ? 'skip' : sectionChoice;
    await onConfirm({
      request,
      sectionChoice: safeChoice,
      vyaparKind: safeChoice === 'vyapar_kharch' ? vyaparKind : undefined,
      targetAccountId,
      createNewAccountName:
        targetAccountId === '__create_new__'
          ? createNewName.trim() ||
            (safeChoice === 'vyapar_kharch'
              ? vyaparKind === 'vyapar'
                ? 'Vyapar Khata'
                : 'Kharcha Khata'
              : request.partyName || 'New Khata')
          : undefined,
      sectionOperation,
      amount,
      note: noteInput,
      discardPendingPrimary,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 backdrop-blur-xs sm:p-4">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Top Grabber Bar & Header */}
        <div className="sticky top-0 z-10 border-b border-slate-100 bg-white/95 px-5 py-3.5 backdrop-blur-sm">
          <div className="mx-auto mb-2 h-1 w-12 rounded-full bg-slate-300 sm:hidden" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                  {originBadge}
                </span>
                <span
                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                    request.direction === 'incoming'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : request.direction === 'outgoing'
                      ? 'border-rose-200 bg-rose-50 text-rose-800'
                      : 'border-blue-200 bg-blue-50 text-blue-800'
                  }`}
                >
                  {request.directionLabel}
                </span>
              </div>
              <h3 className="mt-1 text-base font-extrabold text-slate-900 truncate">
                {request.title}
              </h3>
              {request.spokenText && (
                <p className="text-xs text-slate-600 truncate">
                  &quot;{request.spokenText}&quot;
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              aria-label="Close"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="space-y-4 p-5">
          {/* Primary Entry Impact (Pending for Voice AI or Completed for Manual/Scanner) */}
          {(primaryPreviews.length > 0 || (request.primaryChanges && request.primaryChanges.length > 0)) && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  {request.pendingPrimaryEntry
                    ? 'Primary Entry Before → After Preview (Confirm Below):'
                    : 'Primary Entry Saved (Before → After):'}
                </span>
                <span className="font-mono text-sm font-extrabold text-slate-900">
                  {formatINR(request.amount)}
                  {request.fee ? ` (+₹${request.fee} Comm)` : ''}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(primaryPreviews.length > 0
                  ? primaryPreviews
                  : (request.primaryChanges || []).map((c) => ({
                      accountId: c.accountId,
                      accountName: c.accountName,
                      beforeLabel: c.beforeLabel,
                      afterLabel: c.afterLabel,
                      textClass: 'text-slate-900',
                    }))
                ).map((item) => (
                  <div
                    key={item.accountId}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    <div className="font-bold text-slate-900">{item.accountName}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-600">
                      {item.beforeLabel} →{' '}
                      <span className={`font-bold ${item.textClass}`}>{item.afterLabel}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Section / Customer Account Selection Question */}
          {isCustomerAccountPrompt ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs sm:text-sm font-extrabold text-slate-900">
                    क्या इस Customer का Ledger Account बनाना या Link करना है?
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Customer Register &amp; Portal/Cash balances already saved (Vyapar receives Commission only).
                  </p>
                </div>
                <span className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                  Customer: {request.partyName}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setSectionChoice('skip')}
                  className={`flex items-start justify-between gap-2 rounded-xl border p-3.5 text-left transition ${
                    sectionChoice === 'skip'
                      ? 'border-indigo-700 bg-indigo-700 text-white shadow-sm'
                      : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold">⚪ Skip (Account Mat Banao)</div>
                    <div
                      className={`mt-0.5 text-[11px] ${
                        sectionChoice === 'skip' ? 'text-white/90' : 'text-slate-600'
                      }`}
                    >
                      Walk-in customer only · Ledger mein extra account nahi banega
                    </div>
                  </div>
                  {sectionChoice === 'skip' && <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (sectionChoice === 'skip' || sectionChoice === 'vyapar_kharch') {
                      setSectionChoice('udhari');
                    }
                  }}
                  className={`flex items-start justify-between gap-2 rounded-xl border p-3.5 text-left transition ${
                    sectionChoice !== 'skip'
                      ? 'border-blue-700 bg-blue-700 text-white shadow-sm'
                      : 'border-blue-300 bg-blue-50/70 text-blue-950 hover:bg-blue-100/70'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold">👤 Create / Link Account</div>
                    <div
                      className={`mt-0.5 text-[11px] ${
                        sectionChoice !== 'skip' ? 'text-white/90' : 'text-blue-800'
                      }`}
                    >
                      Udhari / Assets / Loan mein naya account banao ya existing se jodo
                    </div>
                  </div>
                  {sectionChoice !== 'skip' && <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />}
                </button>
              </div>

              {sectionChoice !== 'skip' && (
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'udhari', label: '🔴 Udhari (Red)', active: 'border-rose-700 bg-rose-700 text-white', idle: 'border-rose-200 bg-rose-50 text-rose-900' },
                      { id: 'assets', label: '🔵 Assets (Blue)', active: 'border-blue-700 bg-blue-700 text-white', idle: 'border-blue-200 bg-blue-50 text-blue-900' },
                      { id: 'loan', label: '🟢 Loan / Dena', active: 'border-emerald-700 bg-emerald-700 text-white', idle: 'border-emerald-200 bg-emerald-50 text-emerald-900' },
                    ] as const
                  ).map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setSectionChoice(b.id)}
                      className={`rounded-lg border px-2.5 py-2 text-xs font-bold transition ${
                        sectionChoice === b.id ? b.active : b.idle
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs sm:text-sm font-extrabold text-slate-900">
                  क्या इस entry को नीचे दिए Section में भी Update / Add करना है?
                </p>
                <span className="text-[11px] font-semibold text-slate-500">
                  Party: {request.partyName}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {SECTION_CARDS.map((card) => {
                  const active = sectionChoice === card.id;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => setSectionChoice(card.id)}
                      className={`flex items-start justify-between gap-2 rounded-xl border p-3 text-left transition ${
                        card.id === 'skip' ? 'sm:col-span-2' : ''
                      } ${active ? card.activeClass : card.idleClass}`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold">{card.title}</div>
                        <div
                          className={`mt-0.5 text-[11px] ${
                            active ? 'text-white/90' : 'opacity-80'
                          }`}
                        >
                          {card.subtitle}
                        </div>
                      </div>
                      {active && <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Section Update Configuration + Exact Before/After Preview */}
          {sectionChoice !== 'skip' && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
              {sectionChoice === 'vyapar_kharch' && !isCustomerAccountPrompt && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700">
                      Vyapar Kharch Khata Type (Non-Intrusive Standalone):
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700">
                      <Sparkles className="h-3 w-3 text-emerald-700" />
                      Main Totals Par 0 Asar
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setVyaparKind('vyapar')}
                      className={`rounded-lg border px-3 py-2 text-xs font-bold transition ${
                        vyaparKind === 'vyapar'
                          ? 'border-emerald-700 bg-emerald-700 text-white'
                          : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      }`}
                    >
                      🟢 Vyapar Khata (Green)
                    </button>
                    <button
                      type="button"
                      onClick={() => setVyaparKind('kharcha')}
                      className={`rounded-lg border px-3 py-2 text-xs font-bold transition ${
                        vyaparKind === 'kharcha'
                          ? 'border-rose-700 bg-rose-700 text-white'
                          : 'border-rose-300 bg-rose-50 text-rose-800'
                      }`}
                    >
                      🔴 Kharcha Khata (Red)
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {isCustomerAccountPrompt ? 'Select Existing or Create New Account' : 'Target Account in Section'}
                  </label>
                  <select
                    value={targetAccountId}
                    onChange={(e) => setTargetAccountId(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900"
                  >
                    <option value="__create_new__">
                      + Create New ({request.partyName || 'New Khata'})
                    </option>
                    {prioritizedAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({getBaseCategory(acc.category)}) · {formatRawBalance(acc.balance)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Amount (₹) &amp; Update Action
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs font-bold text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setSectionOperation('add')}
                      className={`h-10 shrink-0 rounded-lg border px-2.5 text-xs font-bold ${
                        sectionOperation === 'add'
                          ? 'border-blue-700 bg-blue-700 text-white'
                          : 'border-slate-300 bg-white text-slate-700'
                      }`}
                    >
                      + Add
                    </button>
                    <button
                      type="button"
                      onClick={() => setSectionOperation('minus')}
                      className={`h-10 shrink-0 rounded-lg border px-2.5 text-xs font-bold ${
                        sectionOperation === 'minus'
                          ? 'border-emerald-700 bg-emerald-700 text-white'
                          : 'border-slate-300 bg-white text-slate-700'
                      }`}
                    >
                      − Minus
                    </button>
                  </div>
                </div>
              </div>

              {targetAccountId === '__create_new__' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    New Account Name
                  </label>
                  <input
                    type="text"
                    value={createNewName}
                    onChange={(e) => setCreateNewName(e.target.value)}
                    placeholder="Enter new account name..."
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold"
                  />
                </div>
              )}

              {primaryAlreadyTouchedTarget && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">
                  ⚠️ Note: &quot;{selectedAcc?.name}&quot; is already updated by the primary entry above. Selecting +Add / −Minus here will apply an additional section adjustment (shown in Before → After below). Choose another section or &quot;Skip&quot; if not needed.
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Section Ledger Note
                </label>
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800"
                />
              </div>

              {/* Exact Before / After Impact + "क्या यह सही है?" */}
              {sectionPreview && (
                <div className="rounded-xl border border-amber-300 bg-amber-50/90 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-amber-950">
                      <ShieldCheck className="h-4 w-4 text-amber-700" />
                      <span className="text-xs font-extrabold">
                        क्या यह सही है? (Exact Before → After Impact)
                      </span>
                    </div>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${sectionPreview.badgeClass}`}
                    >
                      {sectionPreview.badgeText}
                    </span>
                  </div>

                  <div className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Single Target Account:</span>
                      <span className="font-bold text-slate-900">
                        {sectionPreview.accountName}{' '}
                        <span className="text-[11px] font-semibold text-emerald-700">
                          ({selectedAcc ? 'Existing Account' : 'New Single Account Only'})
                        </span>
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Before Balance:</span>
                      <span className="font-mono font-semibold text-slate-700">
                        {sectionPreview.beforeLabel}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-100 pt-1">
                      <span className="font-semibold text-slate-700">After Save Balance:</span>
                      <span className={`font-mono font-extrabold ${sectionPreview.textClass}`}>
                        {sectionPreview.afterLabel}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Skip Mode Confirmation Strip */}
          {sectionChoice === 'skip' && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-slate-900">
                <Eye className="h-4 w-4 text-slate-600" />
                {isCustomerAccountPrompt
                  ? 'Account Mat Banao — Transaction sirf Customer Register aur Portal/Cash/Commission mein save rahega.'
                  : request.pendingPrimaryEntry
                  ? 'क्या यह सही है? — Voice Entry confirm karein (0 extra section update):'
                  : 'No extra section update — sirf upar ki entry / preview rakhi jayegi.'}
              </div>
            </div>
          )}

          {/* Bottom Action Buttons */}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
            {request.pendingPrimaryEntry && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSubmitConfirm(true)}
                className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Discard / Preview Only (Don&apos;t Save)
              </button>
            )}
            {!request.pendingPrimaryEntry && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onClose}
                className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Close
              </button>
            )}
            <button
              type="button"
              disabled={isSubmitting || (sectionChoice !== 'skip' && amount <= 0)}
              onClick={() => handleSubmitConfirm(false)}
              className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-5 py-2 text-xs font-extrabold text-white disabled:opacity-50 ${
                sectionChoice === 'skip'
                  ? request.pendingPrimaryEntry
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-blue-700 hover:bg-blue-800'
                  : 'bg-emerald-700 hover:bg-emerald-800'
              }`}
            >
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              {sectionChoice === 'skip'
                ? isCustomerAccountPrompt
                  ? '✓ Skip (Account Mat Banao)'
                  : request.pendingPrimaryEntry
                  ? '✓ Haan, Sahi Hai (Save Voice Entry Only)'
                  : '✓ Skip Extra Section Update'
                : isCustomerAccountPrompt
                ? '✓ Save & Link Customer Account'
                : '✓ Haan, Sahi Hai (Commit to Supabase)'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
