import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  Eye,
  FileUp,
  GitMerge,
  Loader2,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  Square,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type {
  BucketType,
  KhatabookAccountMode,
  KhatabookAccountModeRecord,
  MainHisabPushRequest,
  StaffMember,
  StandaloneKhatabookEntry,
} from '../types/hisab';
import type { BatchBucketPushModalRequest } from './BatchBucketPushModal';
import { formatINR } from '../lib/accounting';
import {
  computeStandaloneKhatabookParties,
  normalizeKhatabookPartyKey,
  resolveKhatabookAccountMode,
} from '../lib/khatabookVault';

interface StandaloneKhatabookSectionProps {
  entries: StandaloneKhatabookEntry[];
  accountModes?: Record<string, KhatabookAccountModeRecord>;
  onChangeAccountMode?: (partyName: string, nextMode: KhatabookAccountMode) => Promise<void> | void;
  activeStaff: StaffMember;
  onAddEntry: (entry: Omit<StandaloneKhatabookEntry, 'id' | 'createdAt'>) => Promise<StandaloneKhatabookEntry | null>;
  onDeleteEntry: (entry: StandaloneKhatabookEntry) => Promise<void>;
  onDeleteEntriesBatch?: (
    entries: StandaloneKhatabookEntry[],
    deletedAccountName?: string
  ) => Promise<void>;
  onMergePartiesToSingleTarget?: (params: {
    targetPartyName: string;
    extraPartyKeys: string[];
  }) => Promise<{ movedEntries: number; addedEntries: number; deletedParties: number }>;
  onRequestMainPush: (req: MainHisabPushRequest) => void;
  onRequestBatchPush?: (req: BatchBucketPushModalRequest) => void;
  onOpenKhatabookImporter: () => void;
}

const PUSH_OPTION_LABELS: Record<string, { text: string; badgeClass: string }> = {
  view_only: {
    text: 'Sirf View Only',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-700',
  },
  credit: {
    text: 'Pushed → Credit',
    badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  },
  debit: {
    text: 'Pushed → Debit',
    badgeClass: 'border-blue-300 bg-blue-50 text-blue-800',
  },
  udhari: {
    text: 'Pushed → Udhari (Red)',
    badgeClass: 'border-rose-300 bg-rose-50 text-rose-800',
  },
  assets: {
    text: 'Pushed → Assets (Blue)',
    badgeClass: 'border-blue-300 bg-blue-50 text-blue-800',
  },
  loan: {
    text: 'Pushed → Loan / Dena (Green)',
    badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  },
  replace: {
    text: 'Pushed → Balance Update',
    badgeClass: 'border-amber-300 bg-amber-50 text-amber-900',
  },
};

export const StandaloneKhatabookSection: React.FC<StandaloneKhatabookSectionProps> = ({
  entries,
  accountModes = {},
  onChangeAccountMode,
  activeStaff,
  onAddEntry,
  onDeleteEntry,
  onDeleteEntriesBatch,
  onMergePartiesToSingleTarget,
  onRequestMainPush,
  onRequestBatchPush,
  onOpenKhatabookImporter,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | KhatabookAccountMode>('all');
  const [selectedPartyFilter, setSelectedPartyFilter] = useState<string>('ALL');
  const [selectedEntryIds, setSelectedEntryIds] = useState<Record<string, boolean>>({});
  const [confirmDeleteModal, setConfirmDeleteModal] = useState<{
    kind: 'bulk_entries' | 'delete_account';
    targetEntries: StandaloneKhatabookEntry[];
    partyName?: string;
  } | null>(null);
  const [deletingBatch, setDeletingBatch] = useState(false);

  // Quick switch confirmation modal ("क्या यह सही है?") between Only View and Transaction
  const [modeSwitchConfirmModal, setModeSwitchConfirmModal] = useState<{
    partyName: string;
    currentMode: KhatabookAccountMode;
    nextMode: KhatabookAccountMode;
  } | null>(null);
  const [switchingMode, setSwitchingMode] = useState(false);

  // Merge extra Khatabook accounts into 1 target account state
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [mergeStep, setMergeStep] = useState<'select' | 'confirm'>('select');
  const [mergeTargetName, setMergeTargetName] = useState('');
  const [mergeExtraPartyKeys, setMergeExtraPartyKeys] = useState<Record<string, boolean>>({});
  const [mergingAccounts, setMergingAccounts] = useState(false);

  const [partyName, setPartyName] = useState('');
  const [phone, setPhone] = useState('');
  const [direction, setDirection] = useState<'diya' | 'mila'>('diya');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const summary = useMemo(() => computeStandaloneKhatabookParties(entries), [entries]);

  const modeCounts = useMemo(() => {
    let onlyView = 0;
    let transaction = 0;
    for (const p of summary.parties) {
      const m = resolveKhatabookAccountMode(p.partyKey, accountModes);
      if (m === 'transaction') transaction += 1;
      else onlyView += 1;
    }
    return {
      all: summary.parties.length,
      viewOnly: onlyView,
      transaction,
    };
  }, [summary.parties, accountModes]);

  const filteredParties = useMemo(() => {
    if (modeFilter === 'all') return summary.parties;
    return summary.parties.filter(
      (p) => resolveKhatabookAccountMode(p.partyKey, accountModes) === modeFilter
    );
  }, [summary.parties, modeFilter, accountModes]);

  const openedPartySummary = useMemo(
    () =>
      selectedPartyFilter !== 'ALL'
        ? summary.parties.find((p) => p.partyKey === selectedPartyFilter) || null
        : null,
    [summary.parties, selectedPartyFilter]
  );

  const openedPartyMode: KhatabookAccountMode = openedPartySummary
    ? resolveKhatabookAccountMode(openedPartySummary.partyKey, accountModes)
    : 'viewOnly';

  const typedExistingParty = useMemo(() => {
    const key = normalizeKhatabookPartyKey(partyName);
    if (!key) return null;
    return summary.parties.find((p) => p.partyKey === key) || null;
  }, [partyName, summary.parties]);

  const addEntryBlockedByParty = useMemo(() => {
    if (typedExistingParty) {
      return resolveKhatabookAccountMode(typedExistingParty.partyKey, accountModes) === 'viewOnly'
        ? typedExistingParty.partyName
        : null;
    }
    if (openedPartySummary && !partyName.trim() && openedPartyMode === 'viewOnly') {
      return openedPartySummary.partyName;
    }
    return null;
  }, [typedExistingParty, accountModes, openedPartySummary, partyName, openedPartyMode]);

  const openedAccountAllEntries = useMemo(() => {
    if (selectedPartyFilter === 'ALL') return [];
    return entries.filter(
      (item) => normalizeKhatabookPartyKey(item.partyName || '') === selectedPartyFilter
    );
  }, [entries, selectedPartyFilter]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((item) => {
      const itemKey = normalizeKhatabookPartyKey(item.partyName || '');
      if (selectedPartyFilter !== 'ALL') {
        if (itemKey !== selectedPartyFilter) return false;
      } else if (modeFilter !== 'all') {
        if (resolveKhatabookAccountMode(itemKey, accountModes) !== modeFilter) return false;
      }
      if (!q) return true;
      return (
        item.partyName.toLowerCase().includes(q) ||
        (item.phone || '').toLowerCase().includes(q) ||
        (item.note || '').toLowerCase().includes(q)
      );
    });
  }, [entries, searchQuery, selectedPartyFilter, modeFilter, accountModes]);

  const selectableFilteredEntries = useMemo(
    () =>
      filteredEntries.filter(
        (e) => resolveKhatabookAccountMode(e.partyName, accountModes) === 'transaction'
      ),
    [filteredEntries, accountModes]
  );

  // Clear selection when switching opened Khatabook account or mode filter
  useEffect(() => {
    setSelectedEntryIds({});
  }, [selectedPartyFilter, modeFilter]);

  useEffect(() => {
    const validIds = new Set(
      entries
        .filter((e) => resolveKhatabookAccountMode(e.partyName, accountModes) === 'transaction')
        .map((e) => e.id)
    );
    setSelectedEntryIds((prev) => {
      const next: Record<string, boolean> = {};
      let changed = false;
      for (const [id, checked] of Object.entries(prev)) {
        if (checked && validIds.has(id)) {
          next[id] = true;
        } else if (checked) {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [entries, accountModes]);

  const selectedVisibleEntries = useMemo(
    () => selectableFilteredEntries.filter((e) => Boolean(selectedEntryIds[e.id])),
    [selectableFilteredEntries, selectedEntryIds]
  );

  const allVisibleSelected =
    selectableFilteredEntries.length > 0 &&
    selectedVisibleEntries.length === selectableFilteredEntries.length;

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedEntryIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const e of selectableFilteredEntries) next[e.id] = true;
      setSelectedEntryIds(next);
    }
  };

  const requestModeSwitch = (targetPartyName: string) => {
    const currentMode = resolveKhatabookAccountMode(targetPartyName, accountModes);
    const nextMode: KhatabookAccountMode =
      currentMode === 'viewOnly' ? 'transaction' : 'viewOnly';
    setModeSwitchConfirmModal({
      partyName: targetPartyName,
      currentMode,
      nextMode,
    });
  };

  const executeModeSwitch = async () => {
    if (!modeSwitchConfirmModal || !onChangeAccountMode) return;
    setSwitchingMode(true);
    try {
      await onChangeAccountMode(
        modeSwitchConfirmModal.partyName,
        modeSwitchConfirmModal.nextMode
      );
      setModeSwitchConfirmModal(null);
    } finally {
      setSwitchingMode(false);
    }
  };

  const executeConfirmDelete = async () => {
    if (!confirmDeleteModal) return;
    const { kind, targetEntries, partyName: targetPartyName } = confirmDeleteModal;
    setDeletingBatch(true);
    try {
      if (onDeleteEntriesBatch) {
        await onDeleteEntriesBatch(
          targetEntries,
          kind === 'delete_account' ? targetPartyName : undefined
        );
      } else {
        for (const item of targetEntries) {
          await onDeleteEntry(item);
        }
      }
      setSelectedEntryIds({});
      if (kind === 'delete_account') {
        setSelectedPartyFilter('ALL');
      }
      setConfirmDeleteModal(null);
    } finally {
      setDeletingBatch(false);
    }
  };

  const openMergeAccountsModal = (preferredTargetPartyName?: string) => {
    const defaultTarget =
      preferredTargetPartyName ||
      openedPartySummary?.partyName ||
      summary.parties[0]?.partyName ||
      '';
    const defaultTargetKey = defaultTarget.trim().toLowerCase();
    const initialExtras: Record<string, boolean> = {};
    for (const p of summary.parties) {
      if (p.partyKey !== defaultTargetKey) {
        initialExtras[p.partyKey] = true;
      }
    }
    setMergeTargetName(defaultTarget);
    setMergeExtraPartyKeys(initialExtras);
    setMergeStep('select');
    setMergeModalOpen(true);
  };

  const selectedMergeExtraParties = useMemo(() => {
    const targetKey = mergeTargetName.trim().toLowerCase();
    return summary.parties.filter(
      (p) => p.partyKey !== targetKey && Boolean(mergeExtraPartyKeys[p.partyKey])
    );
  }, [summary.parties, mergeTargetName, mergeExtraPartyKeys]);

  const executeMergeAccounts = async () => {
    if (!onMergePartiesToSingleTarget) return;
    const cleanTarget = mergeTargetName.trim();
    if (!cleanTarget || selectedMergeExtraParties.length === 0) return;
    setMergingAccounts(true);
    try {
      await onMergePartiesToSingleTarget({
        targetPartyName: cleanTarget,
        extraPartyKeys: selectedMergeExtraParties.map((p) => p.partyKey),
      });
      setMergeModalOpen(false);
      setSelectedPartyFilter(cleanTarget.toLowerCase());
    } finally {
      setMergingAccounts(false);
    }
  };

  const handleSaveNewEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = partyName.trim();
    const numericAmt = Number(amount || 0);
    if (!cleanName || !Number.isFinite(numericAmt) || numericAmt <= 0) return;

    const existingMatch = summary.parties.find(
      (p) => p.partyKey === normalizeKhatabookPartyKey(cleanName)
    );
    if (
      existingMatch &&
      resolveKhatabookAccountMode(existingMatch.partyKey, accountModes) === 'viewOnly'
    ) {
      requestModeSwitch(existingMatch.partyName);
      return;
    }

    setSaving(true);
    try {
      const created = await onAddEntry({
        partyName: cleanName,
        phone: phone.trim() || undefined,
        amount: numericAmt,
        direction,
        date,
        note: note.trim(),
        staff: activeStaff,
        pushedToMain: null,
      });

      setPartyName('');
      setPhone('');
      setAmount('');
      setNote('');

      if (created) {
        onRequestMainPush({
          sourceKind: 'khatabook',
          title: `Khatabook Entry Saved: ${created.partyName}`,
          subtitle: `Standalone Khatabook me save ho gaya (${created.direction === 'diya' ? 'Diya / Out' : 'Mila / In'} ${formatINR(created.amount)}).`,
          partyName: created.partyName,
          amount: created.amount,
          suggestedDirection: created.direction,
          date: created.date,
          note: created.note || `[Khatabook] ${created.partyName}`,
          staff: created.staff,
          khatabookEntryId: created.id,
        });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Standalone Non-Intrusive Header */}
      <div className="rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50 via-white to-amber-50 p-4 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <BookOpen className="h-5 w-5 text-indigo-700" />
              <h2 className="text-lg font-extrabold text-slate-900">
                📒 Separate Khatabook Section (Standalone Vault)
              </h2>
              <span className="rounded-full border border-indigo-200 bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                Non-Intrusive · 0 Auto Impact
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Yahan ki entries sirf Khatabook record me rehti hain. Main Credit, Debit, Udhari, Assets, ya Loan totals par{' '}
              <span className="font-bold text-slate-900">koi asar nahi padta</span> jab tak aap khud popup se confirm na karein.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenKhatabookImporter}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-indigo-300 bg-white px-3.5 py-2 text-xs font-bold text-indigo-700 shadow-sm hover:bg-indigo-50"
          >
            <FileUp className="h-3.5 w-3.5" />
            Import Khatabook PDF / Photo
          </button>
        </div>

        {/* Summary Strip */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3">
            <p className="text-[11px] font-bold text-rose-700">Khatabook Diya (You Gave)</p>
            <p className="mt-0.5 text-lg font-extrabold text-rose-800">{formatINR(summary.totalDiya)}</p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
            <p className="text-[11px] font-bold text-emerald-700">Khatabook Mila (You Got)</p>
            <p className="mt-0.5 text-lg font-extrabold text-emerald-800">{formatINR(summary.totalMila)}</p>
          </div>
          <div className="rounded-xl border border-indigo-200 bg-white p-3">
            <p className="text-[11px] font-bold text-indigo-700">Net Khatabook</p>
            <p className="mt-0.5 text-lg font-extrabold text-slate-900">
              {formatINR(Math.abs(summary.netBalance))}{' '}
              <span className="text-xs font-bold text-slate-500">
                {summary.netBalance >= 0 ? 'Lena' : 'Dena'}
              </span>
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-[11px] font-bold text-slate-600">Accounts &amp; Modes</p>
            <p className="mt-0.5 text-sm font-extrabold text-slate-900">
              {summary.parties.length} Total · {modeCounts.viewOnly} Only View ·{' '}
              <span className="text-emerald-700">{modeCounts.transaction} Transaction</span>
            </p>
          </div>
        </div>

        {/* Top Mode Filter Bar: All / Only View / Transaction */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200/80 bg-white/90 px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-extrabold uppercase tracking-wide text-slate-600">
              Mode Filter:
            </span>
            {(
              [
                { id: 'all' as const, label: 'All', count: modeCounts.all },
                { id: 'viewOnly' as const, label: 'Only View', count: modeCounts.viewOnly },
                { id: 'transaction' as const, label: 'Transaction', count: modeCounts.transaction },
              ] as const
            ).map((opt) => {
              const active = modeFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setModeFilter(opt.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? opt.id === 'transaction'
                        ? 'border-emerald-700 bg-emerald-700 text-white shadow-xs'
                        : opt.id === 'viewOnly'
                        ? 'border-amber-600 bg-amber-600 text-white shadow-xs'
                        : 'border-indigo-700 bg-indigo-700 text-white shadow-xs'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {opt.id === 'viewOnly' && <Eye className="h-3.5 w-3.5" />}
                  {opt.id === 'transaction' && <ArrowLeftRight className="h-3.5 w-3.5" />}
                  <span>{opt.label}</span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] ${
                      active ? 'bg-white/20 text-white' : 'bg-white text-slate-700 border border-slate-200'
                    }`}
                  >
                    {opt.count}
                  </span>
                </button>
              );
            })}
          </div>
          <span className="text-[11px] text-slate-500">
            Only View = Read-Only Safe · Transaction = Edit, Delete &amp; Push Unlocked
          </span>
        </div>
      </div>

      {/* Add New Standalone Khatabook Entry */}
      <form
        onSubmit={handleSaveNewEntry}
        className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-indigo-700" />
            <h3 className="text-sm font-bold text-slate-900">
              New Khatabook Entry (Save &amp; Choose Main Hisab Action)
            </h3>
          </div>
          <span className="text-[11px] font-semibold text-slate-500">Staff: {activeStaff}</span>
        </div>

        {addEntryBlockedByParty && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
            <div className="flex items-center gap-2 font-semibold">
              <Lock className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                <strong>&quot;{addEntryBlockedByParty}&quot;</strong> abhi{' '}
                <strong>Only View</strong> mode me hai — accidental entries prevented.
              </span>
            </div>
            {onChangeAccountMode && (
              <button
                type="button"
                onClick={() => requestModeSwitch(addEntryBlockedByParty)}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
              >
                <ArrowLeftRight className="h-3 w-3" />
                Switch to Transaction
              </button>
            )}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">
              Customer / Party Name *
            </label>
            <input
              type="text"
              required
              value={partyName}
              onChange={(e) => setPartyName(e.target.value)}
              placeholder="e.g. Ramesh Kirana / Kharch Khata"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">
              Mobile (Optional)
            </label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="10-digit mobile"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">
              Diya / Mila *
            </label>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setDirection('diya')}
                className={`rounded-lg border px-2 py-2 text-xs font-bold ${
                  direction === 'diya'
                    ? 'border-rose-600 bg-rose-600 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
                }`}
              >
                Diya (Out)
              </button>
              <button
                type="button"
                onClick={() => setDirection('mila')}
                className={`rounded-lg border px-2 py-2 text-xs font-bold ${
                  direction === 'mila'
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
                }`}
              >
                Mila (In)
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">
              Amount (₹) *
            </label>
            <input
              type="number"
              required
              min={1}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
          </div>
        </div>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Remark / Bill No / Item detail (optional)"
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-800"
          />
          <button
            type="submit"
            disabled={saving || Boolean(typedExistingParty && resolveKhatabookAccountMode(typedExistingParty.partyKey, accountModes) === 'viewOnly')}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Save Khatabook Entry
          </button>
        </div>
      </form>

      {/* Party Chips + Opened Account View & Entries List */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              Khatabook Accounts ({filteredParties.length}
              {modeFilter !== 'all' ? ` / ${summary.parties.length}` : ''})
            </h3>
            <div className="flex items-center gap-2">
              {onMergePartiesToSingleTarget && summary.parties.length > 1 && (
                <button
                  type="button"
                  onClick={() => openMergeAccountsModal()}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100"
                >
                  <GitMerge className="h-3 w-3" />
                  Merge into 1 Account
                </button>
              )}
              {selectedPartyFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setSelectedPartyFilter('ALL')}
                  className="text-[11px] font-bold text-indigo-600 hover:underline"
                >
                  Show All
                </button>
              )}
            </div>
          </div>
          {filteredParties.length === 0 ? (
            <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
              {summary.parties.length === 0
                ? 'Abhi koi standalone Khatabook entry nahi hai. Upar form se pehli entry save karein.'
                : `Is "${modeFilter === 'viewOnly' ? 'Only View' : 'Transaction'}" filter me koi Khatabook account nahi mila.`}
            </p>
          ) : (
            <div className="max-h-[480px] space-y-2 overflow-y-auto pr-1">
              {filteredParties.map((p) => {
                const isSelected = selectedPartyFilter === p.partyKey;
                const pMode = resolveKhatabookAccountMode(p.partyKey, accountModes);
                const isTxMode = pMode === 'transaction';
                return (
                  <div
                    key={p.partyKey}
                    className={`rounded-xl border p-2.5 transition ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-300'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedPartyFilter((prev) => (prev === p.partyKey ? 'ALL' : p.partyKey))
                      }
                      className="w-full text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold text-slate-900">
                          {p.partyName}
                        </span>
                        <span
                          className={`text-xs font-extrabold shrink-0 ${
                            p.netDiyaMinusMila >= 0 ? 'text-rose-700' : 'text-emerald-700'
                          }`}
                        >
                          {formatINR(Math.abs(p.netDiyaMinusMila))}{' '}
                          {p.netDiyaMinusMila >= 0 ? 'Lena' : 'Dena'}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          {p.entryCount} entries · Diya {formatINR(p.totalDiya)} · Mila{' '}
                          {formatINR(p.totalMila)}
                        </span>
                        {p.phone && <span>{p.phone}</span>}
                      </div>
                    </button>

                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                          isTxMode
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-amber-300 bg-amber-50 text-amber-900'
                        }`}
                      >
                        {isTxMode ? (
                          <>
                            <ArrowLeftRight className="h-3 w-3" />
                            Transaction
                          </>
                        ) : (
                          <>
                            <Eye className="h-3 w-3" />
                            Only View
                          </>
                        )}
                      </span>

                      {onChangeAccountMode && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            requestModeSwitch(p.partyName);
                          }}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold transition ${
                            isTxMode
                              ? 'border-amber-300 bg-white text-amber-800 hover:bg-amber-50'
                              : 'border-emerald-300 bg-emerald-600 text-white hover:bg-emerald-700'
                          }`}
                        >
                          <ArrowLeftRight className="h-3 w-3" />
                          {isTxMode ? 'Switch to Only View' : 'Switch to Transaction'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Opened Khatabook Account Header + Entries List */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-2 space-y-3">
          {/* Opened Khatabook Account View Banner with Mode Badge, Switch & Account Actions */}
          {openedPartySummary && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedPartyFilter('ALL')}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2 py-1 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100"
                    >
                      <ArrowLeft className="h-3 w-3" />
                      All Accounts
                    </button>
                    <h4 className="text-base font-extrabold text-slate-900">
                      {openedPartySummary.partyName}
                    </h4>
                    <span
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                        openedPartyMode === 'transaction'
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          : 'border-amber-300 bg-amber-50 text-amber-900'
                      }`}
                    >
                      {openedPartyMode === 'transaction' ? (
                        <>
                          <ArrowLeftRight className="h-3 w-3" />
                          Transaction Mode
                        </>
                      ) : (
                        <>
                          <Eye className="h-3 w-3" />
                          Only View Mode
                        </>
                      )}
                    </span>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                        openedPartySummary.netDiyaMinusMila >= 0
                          ? 'border-rose-300 bg-rose-50 text-rose-800'
                          : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      }`}
                    >
                      Net: {formatINR(Math.abs(openedPartySummary.netDiyaMinusMila))}{' '}
                      {openedPartySummary.netDiyaMinusMila >= 0 ? 'Lena (Dr.)' : 'Dena (Cr.)'}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600">
                    {openedPartySummary.entryCount} entries · Total Diya{' '}
                    <strong className="text-rose-700">
                      {formatINR(openedPartySummary.totalDiya)}
                    </strong>{' '}
                    · Total Mila{' '}
                    <strong className="text-emerald-700">
                      {formatINR(openedPartySummary.totalMila)}
                    </strong>
                    {openedPartySummary.phone ? ` · 📞 ${openedPartySummary.phone}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {onChangeAccountMode && (
                    <button
                      type="button"
                      onClick={() => requestModeSwitch(openedPartySummary.partyName)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-[11px] font-bold transition ${
                        openedPartyMode === 'transaction'
                          ? 'border-amber-300 bg-white text-amber-900 hover:bg-amber-50'
                          : 'border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800'
                      }`}
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                      {openedPartyMode === 'transaction'
                        ? 'Switch to Only View'
                        : 'Switch to Transaction'}
                    </button>
                  )}

                  {openedPartyMode === 'transaction' && (
                    <>
                      {onMergePartiesToSingleTarget && summary.parties.length > 1 && (
                        <button
                          type="button"
                          onClick={() => openMergeAccountsModal(openedPartySummary.partyName)}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100"
                        >
                          <GitMerge className="h-3.5 w-3.5" />
                          Merge Others Here
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onRequestMainPush({
                            sourceKind: 'khatabook',
                            title: `Khatabook Account: ${openedPartySummary.partyName}`,
                            subtitle: `Single-account push (${openedPartySummary.entryCount} entries · Net ${formatINR(Math.abs(openedPartySummary.netDiyaMinusMila))})`,
                            partyName: openedPartySummary.partyName,
                            amount: Math.abs(Math.round(openedPartySummary.netDiyaMinusMila)),
                            suggestedDirection:
                              openedPartySummary.netDiyaMinusMila >= 0 ? 'diya' : 'mila',
                            date: openedPartySummary.lastDate || new Date().toISOString().slice(0, 10),
                            note: `[Khatabook Account] ${openedPartySummary.partyName}`,
                            staff: activeStaff,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700"
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" />
                        Push Account to Main Hisab
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDeleteModal({
                            kind: 'delete_account',
                            targetEntries: openedAccountAllEntries,
                            partyName: openedPartySummary.partyName,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-rose-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete Account
                      </button>
                    </>
                  )}
                </div>
              </div>

              {openedPartyMode === 'viewOnly' && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-950">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <Lock className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                    Read-Only Mode active: Entries edit, bulk/single delete, account delete, aur Main Hisab push locked hain jab tak aap &quot;Transaction&quot; mode me switch na karein.
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Header & Search */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              {openedPartySummary
                ? `${openedPartySummary.partyName} — Entries (${filteredEntries.length})`
                : `Khatabook Entries (${filteredEntries.length})`}
            </h3>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search party, phone, note..."
                className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs text-slate-900"
              />
            </div>
          </div>

          {/* Select All & Bulk Delete Toolbar (only active for Transaction mode accounts) */}
          {selectableFilteredEntries.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={toggleSelectAllVisible}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
                >
                  {allVisibleSelected ? (
                    <CheckSquare className="h-3.5 w-3.5 text-indigo-700" />
                  ) : (
                    <Square className="h-3.5 w-3.5 text-slate-500" />
                  )}
                  {allVisibleSelected
                    ? 'Deselect All'
                    : `Select All (${selectableFilteredEntries.length})`}
                </button>
                {selectedVisibleEntries.length > 0 && (
                  <span className="text-xs font-bold text-indigo-800">
                    {selectedVisibleEntries.length} selected
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedVisibleEntries.length > 0 && onRequestBatchPush && (
                  <>
                    {(
                      [
                        {
                          bucket: 'bucket1' as BucketType,
                          label: `🔵 Assets (${selectedVisibleEntries.length})`,
                          cls: 'border-blue-300 bg-blue-600 text-white hover:bg-blue-700',
                        },
                        {
                          bucket: 'bucket3' as BucketType,
                          label: `🟢 Loan (${selectedVisibleEntries.length})`,
                          cls: 'border-emerald-300 bg-emerald-600 text-white hover:bg-emerald-700',
                        },
                        {
                          bucket: 'bucket2' as BucketType,
                          label: `🔴 Udhari (${selectedVisibleEntries.length})`,
                          cls: 'border-rose-300 bg-rose-600 text-white hover:bg-rose-700',
                        },
                      ] as const
                    ).map((btn) => (
                      <button
                        key={btn.bucket}
                        type="button"
                        onClick={() =>
                          onRequestBatchPush({
                            targetBucket: btn.bucket,
                            sourceOrigin: 'khatabook',
                            title: openedPartySummary
                              ? `${openedPartySummary.partyName} (${selectedVisibleEntries.length} selected)`
                              : `Khatabook (${selectedVisibleEntries.length} selected)`,
                            items: selectedVisibleEntries.map((e) => ({
                              id: e.id,
                              partyName: e.partyName,
                              amount: Number(e.amount || 0),
                              direction: e.direction,
                              date: e.date,
                              note: e.note || `[Khatabook] ${e.partyName}`,
                              khatabookEntryId: e.id,
                            })),
                          })
                        }
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${btn.cls}`}
                      >
                        <ArrowUpRight className="h-3 w-3" />
                        {btn.label}
                      </button>
                    ))}
                  </>
                )}

                {selectedVisibleEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmDeleteModal({
                        kind: 'bulk_entries',
                        targetEntries: selectedVisibleEntries,
                        partyName: openedPartySummary?.partyName,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-800"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Selected ({selectedVisibleEntries.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setConfirmDeleteModal({
                      kind: 'bulk_entries',
                      targetEntries: selectableFilteredEntries,
                      partyName: openedPartySummary?.partyName,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete All Entries ({selectableFilteredEntries.length})
                </button>
              </div>
            </div>
          )}

          {filteredEntries.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center">
              <ShieldAlert className="h-7 w-7 text-slate-400" />
              <p className="mt-2 text-xs font-semibold text-slate-600">
                Koi Khatabook entry nahi mili.
              </p>
            </div>
          ) : (
            <div className="max-h-[460px] space-y-2.5 overflow-y-auto pr-1">
              {filteredEntries.map((entry) => {
                const pushMeta = entry.pushedToMain
                  ? PUSH_OPTION_LABELS[entry.pushedToMain.option]
                  : null;
                const entryMode = resolveKhatabookAccountMode(entry.partyName, accountModes);
                const isEntryTxMode = entryMode === 'transaction';
                const isChecked = isEntryTxMode && Boolean(selectedEntryIds[entry.id]);
                return (
                  <div
                    key={entry.id}
                    className={`rounded-xl border p-3 transition ${
                      isChecked
                        ? 'border-indigo-400 bg-indigo-50/50'
                        : 'border-slate-200 bg-slate-50/50 hover:border-indigo-200'
                    }`}
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-start gap-2.5">
                        {isEntryTxMode ? (
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) =>
                              setSelectedEntryIds((prev) => ({
                                ...prev,
                                [entry.id]: e.target.checked,
                              }))
                            }
                            aria-label={`Select entry ${entry.partyName} ${entry.amount}`}
                            className="mt-1 h-4 w-4 rounded border-slate-300 text-indigo-600 cursor-pointer"
                          />
                        ) : (
                          <span
                            title="Only View mode — switch account to Transaction mode to select or delete"
                            className="mt-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-amber-300 bg-amber-50 text-amber-700"
                          >
                            <Lock className="h-2.5 w-2.5" />
                          </span>
                        )}
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">
                              {entry.partyName}
                            </span>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                entry.direction === 'mila'
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                  : 'border-rose-200 bg-rose-50 text-rose-800'
                              }`}
                            >
                              {entry.direction === 'mila' ? 'Mila (Received)' : 'Diya (Given)'}
                            </span>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                isEntryTxMode
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                  : 'border-amber-200 bg-amber-50 text-amber-800'
                              }`}
                            >
                              {isEntryTxMode ? 'Transaction' : 'Only View'}
                            </span>
                            {pushMeta && (
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${pushMeta.badgeClass}`}
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                {pushMeta.text}
                                {entry.pushedToMain?.targetAccountName
                                  ? ` (${entry.pushedToMain.targetAccountName})`
                                  : ''}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-[11px] text-slate-500">
                            {entry.date} · Staff: {entry.staff}
                            {entry.phone ? ` · 📞 ${entry.phone}` : ''}
                            {entry.note ? ` · ${entry.note}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pl-6 sm:pl-0">
                        <span
                          className={`text-base font-extrabold ${
                            entry.direction === 'mila' ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {formatINR(entry.amount)}
                        </span>
                        {isEntryTxMode ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                onRequestMainPush({
                                  sourceKind: 'khatabook',
                                  title: `Khatabook Entry: ${entry.partyName}`,
                                  subtitle: `Khatabook ${entry.direction === 'diya' ? 'Diya' : 'Mila'} · ${formatINR(entry.amount)} (${entry.date})`,
                                  partyName: entry.partyName,
                                  amount: entry.amount,
                                  suggestedDirection: entry.direction,
                                  date: entry.date,
                                  note: entry.note || `[Khatabook] ${entry.partyName}`,
                                  staff: entry.staff,
                                  khatabookEntryId: entry.id,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700"
                            >
                              <ArrowUpRight className="h-3 w-3" />
                              Main Hisab Action / Push
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteEntry(entry)}
                              title="Delete single Khatabook entry"
                              className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : (
                          onChangeAccountMode && (
                            <button
                              type="button"
                              onClick={() => requestModeSwitch(entry.partyName)}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                            >
                              <Lock className="h-3 w-3" />
                              Switch to Transaction
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Confirmation Popup ("क्या यह सही है?") for Bulk Delete Entries OR Full Khatabook Account Delete */}
      {confirmDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-rose-900">
                  क्या यह सही है? (Kya ye sahi hai?)
                </h3>
                <p className="mt-1 text-xs font-semibold text-slate-700">
                  {confirmDeleteModal.kind === 'delete_account' ? (
                    <>
                      Khatabook account{' '}
                      <strong className="text-rose-700">
                        &quot;{confirmDeleteModal.partyName}&quot;
                      </strong>{' '}
                      aur iski saari{' '}
                      <strong>{confirmDeleteModal.targetEntries.length}</strong> entries
                      permanently delete ho jayengi.
                    </>
                  ) : (
                    <>
                      <strong>{confirmDeleteModal.targetEntries.length}</strong> Khatabook{' '}
                      {confirmDeleteModal.targetEntries.length === 1 ? 'entry' : 'entries'}
                      {confirmDeleteModal.partyName
                        ? ` ("${confirmDeleteModal.partyName}" se)`
                        : ''}{' '}
                      permanently delete ho jayengi.
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
              {confirmDeleteModal.partyName && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Khatabook Account:</span>
                  <span className="font-bold text-slate-900">{confirmDeleteModal.partyName}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Entries to Remove:</span>
                <span className="font-bold text-rose-700">
                  {confirmDeleteModal.targetEntries.length} entries
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Total Diya / Mila Removed:</span>
                <span className="font-mono font-bold text-slate-900">
                  Diya{' '}
                  {formatINR(
                    confirmDeleteModal.targetEntries
                      .filter((e) => e.direction === 'diya')
                      .reduce((s, e) => s + Number(e.amount || 0), 0)
                  )}{' '}
                  · Mila{' '}
                  {formatINR(
                    confirmDeleteModal.targetEntries
                      .filter((e) => e.direction === 'mila')
                      .reduce((s, e) => s + Number(e.amount || 0), 0)
                  )}
                </span>
              </div>
              <p className="border-t border-slate-200 pt-1.5 text-[11px] text-slate-600">
                Local storage aur Supabase (DHANLAXMI-SHOP) dono se sync delete hoga — kisi dusre account par koi asar nahi padega.
              </p>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingBatch}
                onClick={() => setConfirmDeleteModal(null)}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingBatch}
                onClick={executeConfirmDelete}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2 text-xs font-bold text-white hover:bg-rose-800 disabled:opacity-50"
              >
                {deletingBatch ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Deleting...
                  </>
                ) : confirmDeleteModal.kind === 'delete_account' ? (
                  'Haan, Delete Account & Entries'
                ) : (
                  `Haan, Delete ${confirmDeleteModal.targetEntries.length} Entries`
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Merge Extra Khatabook Accounts into 1 Target Account & Delete Extras Modal */}
      {mergeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-indigo-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
                <GitMerge className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {mergeStep === 'confirm'
                    ? 'क्या यह सही है? (Kya ye sahi hai?) — Merge & Delete Extra Accounts'
                    : 'Merge Extra Khatabook Accounts into 1 Account'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  {mergeStep === 'confirm'
                    ? 'Confirm the 1 target account receiving all entries and the extra accounts that will be deleted cleanly.'
                    : 'Choose 1 single target account to receive all entries, and check extra accounts to delete after moving.'}
                </p>
              </div>
            </div>

            {mergeStep === 'select' ? (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="mb-1 block font-bold text-slate-700">
                    1 Target Account Receiving All Entries *
                  </label>
                  <select
                    value={
                      summary.parties.some((p) => p.partyName === mergeTargetName)
                        ? mergeTargetName
                        : '__custom__'
                    }
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') {
                        const nextName = e.target.value;
                        setMergeTargetName(nextName);
                        setMergeExtraPartyKeys((prev) => {
                          const next = { ...prev };
                          delete next[nextName.trim().toLowerCase()];
                          return next;
                        });
                      } else {
                        setMergeTargetName('');
                      }
                    }}
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-900"
                  >
                    {summary.parties.map((p) => (
                      <option key={p.partyKey} value={p.partyName}>
                        {p.partyName} ({p.entryCount} entries · Diya {formatINR(p.totalDiya)} · Mila {formatINR(p.totalMila)})
                      </option>
                    ))}
                    <option value="__custom__">+ Type Custom Single Target Name</option>
                  </select>
                  <input
                    type="text"
                    value={mergeTargetName}
                    onChange={(e) => setMergeTargetName(e.target.value)}
                    placeholder="Single target account name..."
                    className="mt-2 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-900"
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="font-bold text-rose-900">
                      Extra Accounts to Merge &amp; Delete Cleanly ({selectedMergeExtraParties.length} selected):
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const targetKey = mergeTargetName.trim().toLowerCase();
                        const allChecked =
                          selectedMergeExtraParties.length ===
                          summary.parties.filter((p) => p.partyKey !== targetKey).length;
                        const next: Record<string, boolean> = {};
                        if (!allChecked) {
                          for (const p of summary.parties) {
                            if (p.partyKey !== targetKey) next[p.partyKey] = true;
                          }
                        }
                        setMergeExtraPartyKeys(next);
                      }}
                      className="text-[11px] font-bold text-indigo-700 hover:underline"
                    >
                      Toggle All Extras
                    </button>
                  </div>
                  <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2">
                    {summary.parties
                      .filter((p) => p.partyKey !== mergeTargetName.trim().toLowerCase())
                      .map((p) => {
                        const checked = Boolean(mergeExtraPartyKeys[p.partyKey]);
                        return (
                          <label
                            key={p.partyKey}
                            className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 cursor-pointer ${
                              checked
                                ? 'border-rose-400 bg-rose-50 text-rose-950 font-semibold'
                                : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setMergeExtraPartyKeys((prev) => ({
                                    ...prev,
                                    [p.partyKey]: e.target.checked,
                                  }))
                                }
                              />
                              <span className="truncate">{p.partyName}</span>
                            </span>
                            <span className="font-mono text-[11px] text-slate-600 shrink-0">
                              {p.entryCount} entries · Net {formatINR(Math.abs(p.netDiyaMinusMila))}
                            </span>
                          </label>
                        );
                      })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-1">
                  <div className="font-bold text-emerald-950">
                    🎯 1 Account Receiving All Entries:
                  </div>
                  <div className="text-sm font-extrabold text-slate-900">
                    {mergeTargetName.trim()}
                  </div>
                  <div className="text-[11px] text-emerald-900">
                    {selectedMergeExtraParties.reduce((s, p) => s + p.entryCount, 0)} entries moved with exact amounts, dates, Dr./Cr., and original party name in note.
                  </div>
                </div>

                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 space-y-1">
                  <div className="font-bold text-rose-900">
                    🗑️ Extra Accounts That Will Be Deleted Cleanly ({selectedMergeExtraParties.length}):
                  </div>
                  <div className="font-semibold text-rose-800">
                    {selectedMergeExtraParties.map((p) => `${p.partyName} (${p.entryCount})`).join(', ')}
                  </div>
                </div>

                <p className="text-[11px] text-slate-600">
                  Local storage aur Supabase (DHANLAXMI-SHOP) dono update honge — deleted extra accounts dobara nahi banenge.
                </p>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={mergingAccounts}
                onClick={() => {
                  if (mergeStep === 'confirm') {
                    setMergeStep('select');
                  } else {
                    setMergeModalOpen(false);
                  }
                }}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {mergeStep === 'confirm' ? 'Back / Edit' : 'Cancel'}
              </button>
              {mergeStep === 'select' ? (
                <button
                  type="button"
                  disabled={!mergeTargetName.trim() || selectedMergeExtraParties.length === 0}
                  onClick={() => setMergeStep('confirm')}
                  className="min-h-[40px] rounded-xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-50"
                >
                  Review Merge Confirmation →
                </button>
              ) : (
                <button
                  type="button"
                  disabled={mergingAccounts || selectedMergeExtraParties.length === 0}
                  onClick={executeMergeAccounts}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2 text-xs font-bold text-white hover:bg-rose-800 disabled:opacity-50"
                >
                  {mergingAccounts ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Merging &amp; Deleting...
                    </>
                  ) : (
                    'Haan, Merge into 1 & Delete Extras'
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Popup ("क्या यह सही है?") for Mode Switch (Only View <-> Transaction) */}
      {modeSwitchConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-indigo-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  modeSwitchConfirmModal.nextMode === 'transaction'
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'bg-amber-100 text-amber-700'
                }`}
              >
                <ArrowLeftRight className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  क्या यह सही है? (Kya ye sahi hai?)
                </h3>
                <p className="mt-1 text-xs font-semibold text-slate-700">
                  Khatabook account{' '}
                  <strong className="text-indigo-800">
                    &quot;{modeSwitchConfirmModal.partyName}&quot;
                  </strong>{' '}
                  ko{' '}
                  <strong>
                    {modeSwitchConfirmModal.currentMode === 'viewOnly'
                      ? 'Only View'
                      : 'Transaction'}
                  </strong>{' '}
                  se{' '}
                  <strong
                    className={
                      modeSwitchConfirmModal.nextMode === 'transaction'
                        ? 'text-emerald-700'
                        : 'text-amber-800'
                    }
                  >
                    {modeSwitchConfirmModal.nextMode === 'transaction'
                      ? 'Transaction'
                      : 'Only View'}
                  </strong>{' '}
                  mode me switch karein?
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
              {modeSwitchConfirmModal.nextMode === 'transaction' ? (
                <p className="text-slate-700">
                  ⚡ <strong>Transaction Mode:</strong> Entries add karna, Select All / Bulk Delete, Account Delete, Merge aur Main Hisab Push sab unlock ho jayega (exact amounts locked rahenge).
                </p>
              ) : (
                <p className="text-slate-700">
                  👁️ <strong>Only View Mode:</strong> Ye account read-only protected ho jayega — accidental edits, deletions, ya Main Hisab push blocked rahenge.
                </p>
              )}
              <p className="border-t border-slate-200 pt-1.5 text-[11px] text-slate-500">
                Local storage aur Supabase (DHANLAXMI-SHOP) par sync hoga (Mobile &amp; PC dono par intact rahega).
              </p>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={switchingMode}
                onClick={() => setModeSwitchConfirmModal(null)}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={switchingMode}
                onClick={executeModeSwitch}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-50 ${
                  modeSwitchConfirmModal.nextMode === 'transaction'
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                {switchingMode ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Switching...
                  </>
                ) : modeSwitchConfirmModal.nextMode === 'transaction' ? (
                  'Haan, Switch to Transaction'
                ) : (
                  'Haan, Switch to Only View'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
