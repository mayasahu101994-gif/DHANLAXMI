import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  History,
  Loader2,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  BalanceHistoryCheckpoint,
  ShopAccount,
} from '../types/hisab';
import {
  formatINR,
  formatRawBalance,
  getAccountVisualMeta,
} from '../lib/accounting';
import {
  computeCheckpointDiffForAccounts,
  formatCheckpointDate,
  formatCheckpointTime,
} from '../lib/balanceHistoryVault';
import type { RecoverableMissingAccount } from '../lib/accountRecovery';

interface BalanceHistoryModalProps {
  open: boolean;
  inline?: boolean;
  checkpoints: BalanceHistoryCheckpoint[];
  accounts: ShopAccount[];
  recoverableAccounts?: RecoverableMissingAccount[];
  focusAccount?: ShopAccount | null;
  restoring?: boolean;
  canUndoLast?: boolean;
  onUndoLast?: () => Promise<void> | void;
  onSaveSnapshotNow: (customLabel?: string) => Promise<void> | void;
  onRestoreCheckpoint: (
    checkpoint: BalanceHistoryCheckpoint,
    targetAccountIds: string[]
  ) => Promise<void>;
  onRecoverMissingAccounts?: (items: RecoverableMissingAccount[]) => Promise<void>;
  onClose: () => void;
}

export const BalanceHistoryModal: React.FC<BalanceHistoryModalProps> = ({
  open,
  inline = false,
  checkpoints,
  accounts,
  recoverableAccounts = [],
  focusAccount = null,
  restoring = false,
  canUndoLast = false,
  onUndoLast,
  onSaveSnapshotNow,
  onRestoreCheckpoint,
  onRecoverMissingAccounts,
  onClose,
}) => {
  const [activeView, setActiveView] = useState<'snapshots' | 'recover'>('snapshots');
  const [selectedDateKey, setSelectedDateKey] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [manualLabel, setManualLabel] = useState('');
  const [savingSnap, setSavingSnap] = useState(false);

  const [previewCheckpoint, setPreviewCheckpoint] =
    useState<BalanceHistoryCheckpoint | null>(null);
  const [selectedRestoreIds, setSelectedRestoreIds] = useState<Record<string, boolean>>({});
  const [selectedRecoverKeys, setSelectedRecoverKeys] = useState<Record<string, boolean>>({});
  const [recoverCategoryOverrides, setRecoverCategoryOverrides] = useState<Record<string, string>>({});
  const [confirmRecoverOpen, setConfirmRecoverOpen] = useState(false);
  const [confirmError, setConfirmError] = useState('');

  const isVisible = open || inline;
  const scopedCheckpoints = useMemo(() => {
    if (!isVisible) return [];
    return checkpoints.filter((cp) => {
      if (focusAccount) {
        return cp.accountBalances.some((b) => b.id === focusAccount.id);
      }
      return cp.accountBalances.length > 0;
    });
  }, [isVisible, checkpoints, focusAccount]);

  const availableDates = useMemo(() => {
    const set = new Set<string>();
    for (const cp of scopedCheckpoints) {
      if (cp.dateKey) set.add(cp.dateKey);
    }
    return Array.from(set).sort((a, b) => (a < b ? 1 : -1));
  }, [scopedCheckpoints]);

  const filteredCheckpoints = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedCheckpoints.filter((cp) => {
      if (selectedDateKey !== 'ALL' && cp.dateKey !== selectedDateKey) return false;
      if (!q) return true;
      const dateStr = formatCheckpointDate(cp.dateKey).toLowerCase();
      const timeStr = formatCheckpointTime(cp.createdAt).toLowerCase();
      return (
        cp.actionLabel.toLowerCase().includes(q) ||
        cp.staff.toLowerCase().includes(q) ||
        cp.source.toLowerCase().includes(q) ||
        dateStr.includes(q) ||
        timeStr.includes(q)
      );
    });
  }, [scopedCheckpoints, selectedDateKey, searchQuery]);

  const previewDiffs = useMemo(() => {
    if (!previewCheckpoint) return [];
    return computeCheckpointDiffForAccounts(
      accounts,
      previewCheckpoint,
      focusAccount?.id || null
    );
  }, [accounts, previewCheckpoint, focusAccount]);

  const previewChangedDiffs = useMemo(
    () => previewDiffs.filter((d) => d.changed),
    [previewDiffs]
  );

  const selectedToApplyDiffs = useMemo(
    () =>
      previewChangedDiffs.filter((d) =>
        focusAccount ? d.accountId === focusAccount.id : Boolean(selectedRestoreIds[d.accountId])
      ),
    [previewChangedDiffs, focusAccount, selectedRestoreIds]
  );

  const effectiveRecoverableItems = useMemo(
    () =>
      recoverableAccounts.map((item) => ({
        ...item,
        category: recoverCategoryOverrides[item.id] || item.category,
      })),
    [recoverableAccounts, recoverCategoryOverrides]
  );

  const selectedRecoverItems = useMemo(() => {
    if (Object.keys(selectedRecoverKeys).length === 0) {
      return effectiveRecoverableItems;
    }
    return effectiveRecoverableItems.filter((item) => Boolean(selectedRecoverKeys[item.id]));
  }, [effectiveRecoverableItems, selectedRecoverKeys]);

  if (!isVisible) return null;

  const focusMeta = focusAccount ? getAccountVisualMeta(focusAccount) : null;

  const openRestorePreview = (cp: BalanceHistoryCheckpoint) => {
    setConfirmError('');
    const diffs = computeCheckpointDiffForAccounts(
      accounts,
      cp,
      focusAccount?.id || null
    );
    const nextSelected: Record<string, boolean> = {};
    for (const d of diffs) {
      if (d.changed) {
        nextSelected[d.accountId] = true;
      }
    }
    setSelectedRestoreIds(nextSelected);
    setPreviewCheckpoint(cp);
  };

  const handleSaveManualSnapshot = async () => {
    setSavingSnap(true);
    try {
      await onSaveSnapshotNow(
        manualLabel.trim() ||
          (focusAccount
            ? `Manual Checkpoint (${focusAccount.name})`
            : 'Manual Shop Balance Checkpoint')
      );
      setManualLabel('');
    } finally {
      setSavingSnap(false);
    }
  };

  const handleExecuteRestore = async () => {
    if (!previewCheckpoint || selectedToApplyDiffs.length === 0) return;
    setConfirmError('');
    try {
      await onRestoreCheckpoint(
        previewCheckpoint,
        selectedToApplyDiffs.map((d) => d.accountId)
      );
      setPreviewCheckpoint(null);
    } catch (err) {
      setConfirmError(
        err instanceof Error ? err.message : 'Failed to restore balance checkpoint.'
      );
    }
  };

  const handleExecuteRecoverMissing = async () => {
    if (!onRecoverMissingAccounts || selectedRecoverItems.length === 0) return;
    setConfirmError('');
    try {
      await onRecoverMissingAccounts(selectedRecoverItems);
      setConfirmRecoverOpen(false);
      setSelectedRecoverKeys({});
    } catch (err) {
      setConfirmError(
        err instanceof Error ? err.message : 'Failed to recover missing accounts.'
      );
    }
  };

  const innerContent = (
      <div
        className={
          inline
            ? 'flex w-full flex-col rounded-2xl border border-slate-200 bg-white overflow-hidden'
            : 'flex max-h-[92vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden'
        }
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <History className="h-5 w-5 text-blue-700 shrink-0" />
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                {focusAccount
                  ? `${focusAccount.name} — Balance History & Restore`
                  : 'Balance History & Recover Missing Accounts'}
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              {focusAccount && focusMeta ? (
                <>
                  Current Balance:{' '}
                  <strong className={`font-mono ${focusMeta.textClass}`}>
                    {formatRawBalance(focusMeta.raw)}
                  </strong>{' '}
                  · {scopedCheckpoints.length} saved checkpoints (Date + Exact Time)
                </>
              ) : (
                <>
                  Kisi bhi purani <strong>Date aur Time</strong> ke exact balance par restore karein ya missing Cash/Bank/Portal/Party accounts recover karein (Khatabook safe rahega).
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {canUndoLast && onUndoLast && (
              <button
                type="button"
                disabled={restoring}
                onClick={() => void onUndoLast()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Undo Last
              </button>
            )}
            {!inline && (
              <button
                type="button"
                disabled={restoring}
                onClick={onClose}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-900"
                aria-label="Close balance history"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Mode Switcher when not scoped to a single account */}
        {!focusAccount && !previewCheckpoint && !confirmRecoverOpen && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-5 py-2.5">
            <button
              type="button"
              onClick={() => setActiveView('snapshots')}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition-colors ${
                activeView === 'snapshots'
                  ? 'bg-blue-700 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              Date &amp; Time Snapshots ({scopedCheckpoints.length})
            </button>
            {onRecoverMissingAccounts && (
              <button
                type="button"
                onClick={() => setActiveView('recover')}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition-colors ${
                  activeView === 'recover'
                    ? 'bg-emerald-700 text-white'
                    : recoverableAccounts.length > 0
                    ? 'border border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Recover Missing Accounts &amp; Assets ({recoverableAccounts.length})
              </button>
            )}
          </div>
        )}

        {/* Snapshot Bookmark + Date & Search Filter Bar */}
        {!previewCheckpoint && activeView === 'snapshots' && (
          <div className="border-b border-slate-200 bg-white px-5 py-3 space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-1 flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={manualLabel}
                  onChange={(e) => setManualLabel(e.target.value)}
                  placeholder="Checkpoint note (e.g. Subah Galla OK / Before Import)..."
                  className="h-9 min-w-[200px] flex-1 rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={savingSnap}
                  onClick={handleSaveManualSnapshot}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {savingSnap ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  Save Current Snapshot Now
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 mr-1">
                  <Calendar className="h-3.5 w-3.5 text-blue-700" />
                  Date:
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedDateKey('ALL')}
                  className={`h-8 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                    selectedDateKey === 'ALL'
                      ? 'border-blue-700 bg-blue-700 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  All Dates ({scopedCheckpoints.length})
                </button>
                {availableDates.slice(0, 6).map((dk) => (
                  <button
                    key={dk}
                    type="button"
                    onClick={() => setSelectedDateKey(dk)}
                    className={`h-8 rounded-lg border px-2.5 font-mono text-xs font-semibold transition-colors ${
                      selectedDateKey === dk
                        ? 'border-blue-700 bg-blue-700 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {formatCheckpointDate(dk)}
                  </button>
                ))}
                <input
                  type="date"
                  value={selectedDateKey === 'ALL' ? '' : selectedDateKey}
                  onChange={(e) => setSelectedDateKey(e.target.value || 'ALL')}
                  aria-label="Filter checkpoints by exact calendar date"
                  className="h-8 rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs text-slate-700"
                />
              </div>

              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search time or action..."
                  className="h-8 w-full rounded-lg border border-slate-300 pl-8 pr-3 text-xs text-slate-900"
                />
              </div>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 bg-slate-50/40">
          {previewCheckpoint ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
                <h3 className="text-base font-extrabold text-slate-900">
                  क्या यह सही है? (Kya ye sahi hai?) — Restore Balance Confirmation
                </h3>
                <p className="mt-1 text-xs text-slate-700">
                  Target Checkpoint:{' '}
                  <strong className="font-mono text-slate-900">
                    {formatCheckpointDate(previewCheckpoint.dateKey)} ·{' '}
                    {formatCheckpointTime(previewCheckpoint.createdAt)}
                  </strong>{' '}
                  · {previewCheckpoint.actionLabel}
                </p>
                <p className="mt-1 text-[11px] font-medium text-amber-900">
                  Automatic &quot;Before Balance Restore&quot; checkpoint aur 1-Click Undo button save hoga, aur missing accounts bhi wapas create honge (Khatabook untouched rahega).
                </p>
              </div>

              {previewChangedDiffs.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-white p-6 text-center space-y-2">
                  <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-600" />
                  <p className="text-sm font-bold text-slate-900">
                    Current balance pehle se is Date &amp; Time checkpoint ke bilkul barabar hai.
                  </p>
                  <p className="text-xs text-slate-500">
                    Koi difference nahi mila, isliye kisi account ko update karne ki zaroorat nahi hai.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
                    <span className="font-bold text-slate-800">
                      Accounts to Restore ({selectedToApplyDiffs.length} of {previewChangedDiffs.length} differing)
                    </span>
                    {!focusAccount && previewChangedDiffs.length > 1 && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const next: Record<string, boolean> = {};
                            for (const d of previewChangedDiffs) next[d.accountId] = true;
                            setSelectedRestoreIds(next);
                          }}
                          className="text-xs font-bold text-blue-700 hover:underline"
                        >
                          Select All ({previewChangedDiffs.length})
                        </button>
                        <span className="text-slate-300">|</span>
                        <button
                          type="button"
                          onClick={() => setSelectedRestoreIds({})}
                          className="text-xs font-semibold text-slate-600 hover:underline"
                        >
                          Clear
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
                    {previewChangedDiffs.map((d) => {
                      const isChecked = focusAccount
                        ? d.accountId === focusAccount.id
                        : Boolean(selectedRestoreIds[d.accountId]);
                      return (
                        <label
                          key={d.accountId}
                          className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs cursor-pointer ${
                            isChecked ? 'bg-blue-50/40' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {!focusAccount && (
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) =>
                                  setSelectedRestoreIds((prev) => ({
                                    ...prev,
                                    [d.accountId]: e.target.checked,
                                  }))
                                }
                              />
                            )}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-slate-900 truncate">
                                  {d.accountName}
                                </span>
                                {!d.existsLive && (
                                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                    Missing — Will Re-create
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                Diff: {formatINR(Math.abs(d.rawDelta))}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 font-mono text-xs tabular-nums shrink-0">
                            <span className="text-slate-500 line-through">
                              {d.existsLive ? formatRawBalance(d.currentRaw) : 'Missing'}
                            </span>
                            <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                            <span className="text-sm font-extrabold text-blue-800">
                              {formatRawBalance(d.targetRaw)}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {confirmError && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{confirmError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={restoring}
                  onClick={() => setPreviewCheckpoint(null)}
                  className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Back to History List
                </button>
                <button
                  type="button"
                  disabled={restoring || selectedToApplyDiffs.length === 0}
                  onClick={handleExecuteRestore}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-5 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {restoring ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Restoring Supabase...
                    </>
                  ) : (
                    <>
                      <RotateCcw className="h-4 w-4" />
                      ✓ Haan, Restore Balance ({selectedToApplyDiffs.length} Account
                      {selectedToApplyDiffs.length === 1 ? '' : 's'})
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : activeView === 'recover' && !focusAccount ? (
            <div className="space-y-4">
              {confirmRecoverOpen ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4">
                    <h3 className="text-base font-extrabold text-slate-900">
                      क्या यह सही है? (Kya ye sahi hai?) — Recover Missing Accounts &amp; Assets
                    </h3>
                    <p className="mt-1 text-xs text-slate-700">
                      {selectedRecoverItems.length} missing account(s) ko unke exact ₹ balance ke saath Supabase mein wapas restore kiya jayega aur unki merged transactions wapas link hongi. Khatabook aur existing entries safe rahengi.
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 max-h-[320px] overflow-y-auto">
                    {selectedRecoverItems.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                        <div>
                          <div className="font-bold text-slate-900">{item.name}</div>
                          <div className="text-[11px] text-slate-500">
                            Category: {item.category} · {item.sourceDetail}
                          </div>
                        </div>
                        <div className="font-mono font-extrabold text-blue-800 tabular-nums">
                          {formatRawBalance(item.suggestedBalance)}
                        </div>
                      </div>
                    ))}
                  </div>

                  {confirmError && (
                    <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>{confirmError}</span>
                    </div>
                  )}

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={restoring}
                      onClick={() => setConfirmRecoverOpen(false)}
                      className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      disabled={restoring || selectedRecoverItems.length === 0}
                      onClick={handleExecuteRecoverMissing}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      {restoring ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Recovering...
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="h-4 w-4" />
                          ✓ Haan, Recover {selectedRecoverItems.length} Accounts
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ) : effectiveRecoverableItems.length === 0 ? (
                <div className="rounded-xl border border-emerald-200 bg-white p-8 text-center space-y-2">
                  <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" />
                  <p className="text-sm font-extrabold text-slate-900">
                    Sabhi accounts intact hain — koi missing ya merged account nahi mila.
                  </p>
                  <p className="text-xs text-slate-600">
                    Aapke sabhi Cash, Bank, Portal, Udhari aur Loan accounts Supabase mein safe maujood hain. Purane balance par jaane ke liye &quot;Date &amp; Time Snapshots&quot; tab use karein.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs">
                    <div>
                      <div className="font-extrabold text-emerald-950">
                        {effectiveRecoverableItems.length} Missing / Merged Account(s) Found
                      </div>
                      <div className="text-[11px] text-emerald-900">
                        Recovered from Balance History snapshots, local cache backup, and Supabase transactions — Khatabook safe rahega.
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={selectedRecoverItems.length === 0}
                      onClick={() => setConfirmRecoverOpen(true)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      Recover Selected ({selectedRecoverItems.length})
                    </button>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
                    {effectiveRecoverableItems.map((item) => {
                      const isChecked =
                        Object.keys(selectedRecoverKeys).length === 0 ||
                        Boolean(selectedRecoverKeys[item.id]);
                      return (
                        <div
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                        >
                          <label className="flex items-center gap-2.5 cursor-pointer min-w-0">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => {
                                const base: Record<string, boolean> =
                                  Object.keys(selectedRecoverKeys).length === 0
                                    ? Object.fromEntries(
                                        effectiveRecoverableItems.map((x) => [x.id, true])
                                      )
                                    : { ...selectedRecoverKeys };
                                base[item.id] = e.target.checked;
                                setSelectedRecoverKeys(base);
                              }}
                            />
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 truncate">{item.name}</div>
                              <div className="text-[11px] text-slate-500">
                                {item.sourceDetail}
                                {item.txIdsToUnmerge.length > 0
                                  ? ` · ${item.txIdsToUnmerge.length} tx to un-merge`
                                  : ''}
                              </div>
                            </div>
                          </label>

                          <div className="flex items-center gap-2 shrink-0">
                            <select
                              value={item.category}
                              onChange={(e) =>
                                setRecoverCategoryOverrides((prev) => ({
                                  ...prev,
                                  [item.id]: e.target.value,
                                }))
                              }
                              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700"
                            >
                              <option value="Cash">Cash</option>
                              <option value="Bank">Bank</option>
                              <option value="Portal">Portal</option>
                              <option value="Udhari">Udhari</option>
                              <option value="Credit Card">Credit Card</option>
                              <option value="Loan">Loan</option>
                            </select>
                            <span className="font-mono text-sm font-extrabold text-blue-800 tabular-nums">
                              {formatRawBalance(item.suggestedBalance)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : filteredCheckpoints.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-3">
              <History className="h-8 w-8 text-slate-300" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-800">
                  Is Date / Filter ke liye abhi koi balance checkpoint nahi mila.
                </p>
                <p className="text-xs text-slate-500">
                  Har import, closing adjust, edit ya bulk update par automatic Date + Time checkpoint save hota hai. Aap upar &quot;Save Current Snapshot Now&quot; bhi daba sakte hain.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredCheckpoints.map((cp, idx) => {
                const diffs = computeCheckpointDiffForAccounts(
                  accounts,
                  cp,
                  focusAccount?.id || null
                );
                const changedCount = diffs.filter((d) => d.changed).length;
                const missingCount = diffs.filter((d) => !d.existsLive).length;
                const focusSnap = focusAccount
                  ? cp.accountBalances.find((b) => b.id === focusAccount.id)
                  : null;
                const focusDiff = focusAccount ? diffs[0] : null;
                const cashDiff = focusAccount
                  ? null
                  : accounts.find((a) => a.name.toLowerCase().includes('cash galla'));
                const currentCashRaw = cashDiff ? Number(cashDiff.balance || 0) : 0;
                const cashChanged =
                  !focusAccount && Math.abs(currentCashRaw - cp.cashGallaRaw) >= 0.01;

                return (
                  <div
                    key={cp.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-blue-300"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1 font-mono font-bold text-slate-900 tabular-nums">
                            <Calendar className="h-3.5 w-3.5 text-blue-700" />
                            {formatCheckpointDate(cp.dateKey)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-mono font-bold text-blue-800 tabular-nums">
                            <Clock className="h-3.5 w-3.5" />
                            {formatCheckpointTime(cp.createdAt)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Staff: {cp.staff}</span>
                          {idx === 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-emerald-700">Latest</span>
                            </>
                          )}
                        </div>

                        <div className="text-sm font-extrabold text-slate-900">
                          {cp.actionLabel}
                        </div>

                        {focusAccount && focusSnap ? (
                          <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
                            <span>
                              Balance at this Time:{' '}
                              <strong className="text-blue-800">
                                {formatRawBalance(focusSnap.balance)}
                              </strong>
                            </span>
                            {focusDiff && focusDiff.changed ? (
                              <span className="font-semibold text-amber-800">
                                Diff vs Now: {formatINR(Math.abs(focusDiff.rawDelta))}
                              </span>
                            ) : (
                              <span className="text-emerald-700 font-semibold">
                                Matches Current
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-700">
                            <span>
                              Cash Galla:{' '}
                              <strong className={cashChanged ? 'text-amber-800' : 'text-slate-900'}>
                                {formatRawBalance(cp.cashGallaRaw)}
                              </strong>
                            </span>
                            <span>
                              Assets: <strong className="text-blue-700">{formatINR(cp.bucket1Assets)}</strong>
                            </span>
                            <span>
                              Udhari: <strong className="text-rose-700">{formatINR(cp.bucket2Udhari)}</strong>
                            </span>
                            <span>
                              Loans: <strong className="text-emerald-700">{formatINR(cp.bucket3Liabilities)}</strong>
                            </span>
                            <span className="font-sans text-[11px] text-slate-500">
                              {changedCount > 0
                                ? `${changedCount} account${changedCount === 1 ? '' : 's'} differ${
                                    missingCount > 0 ? ` (${missingCount} missing)` : ''
                                  }`
                                : 'Matches current balances'}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={changedCount === 0}
                          onClick={() => openRestorePreview(cp)}
                          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                            changedCount > 0
                              ? 'bg-blue-700 text-white hover:bg-blue-800'
                              : 'border border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
                          }`}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          {changedCount > 0 ? 'Preview & Restore' : 'Same as Now'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
  );

  if (inline) {
    return innerContent;
  }

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/65 p-3 sm:p-4 backdrop-blur-xs">
      {innerContent}
    </div>
  );
};
