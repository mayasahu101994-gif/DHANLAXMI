import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  FileUp,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type {
  MainHisabPushRequest,
  StaffMember,
  StandaloneKhatabookEntry,
} from '../types/hisab';
import { formatINR } from '../lib/accounting';
import { computeStandaloneKhatabookParties } from '../lib/khatabookVault';

interface StandaloneKhatabookSectionProps {
  entries: StandaloneKhatabookEntry[];
  activeStaff: StaffMember;
  onAddEntry: (entry: Omit<StandaloneKhatabookEntry, 'id' | 'createdAt'>) => Promise<StandaloneKhatabookEntry | null>;
  onDeleteEntry: (entry: StandaloneKhatabookEntry) => Promise<void>;
  onRequestMainPush: (req: MainHisabPushRequest) => void;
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
  activeStaff,
  onAddEntry,
  onDeleteEntry,
  onRequestMainPush,
  onOpenKhatabookImporter,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPartyFilter, setSelectedPartyFilter] = useState<string>('ALL');

  const [partyName, setPartyName] = useState('');
  const [phone, setPhone] = useState('');
  const [direction, setDirection] = useState<'diya' | 'mila'>('diya');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const summary = useMemo(() => computeStandaloneKhatabookParties(entries), [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((item) => {
      if (selectedPartyFilter !== 'ALL') {
        if ((item.partyName || '').trim().toLowerCase() !== selectedPartyFilter) return false;
      }
      if (!q) return true;
      return (
        item.partyName.toLowerCase().includes(q) ||
        (item.phone || '').toLowerCase().includes(q) ||
        (item.note || '').toLowerCase().includes(q)
      );
    });
  }, [entries, searchQuery, selectedPartyFilter]);

  const handleSaveNewEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = partyName.trim();
    const numericAmt = Number(amount || 0);
    if (!cleanName || !Number.isFinite(numericAmt) || numericAmt <= 0) return;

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
            <p className="text-[11px] font-bold text-slate-600">Parties / Pushed</p>
            <p className="mt-0.5 text-lg font-extrabold text-slate-900">
              {summary.parties.length} Parties · {summary.pushedCount} Pushed
            </p>
          </div>
        </div>
      </div>

      {/* Add New Standalone Khatabook Entry */}
      <form
        onSubmit={handleSaveNewEntry}
        className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-indigo-700" />
            <h3 className="text-sm font-bold text-slate-900">
              New Khatabook Entry (Save &amp; Choose Main Hisab Action)
            </h3>
          </div>
          <span className="text-[11px] font-semibold text-slate-500">Staff: {activeStaff}</span>
        </div>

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
              placeholder="e.g. Ramesh Kirana / Mohan Sharma"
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
            disabled={saving}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Save Khatabook Entry
          </button>
        </div>
      </form>

      {/* Party Chips + Search */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Khatabook Parties ({summary.parties.length})
            </h3>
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
          {summary.parties.length === 0 ? (
            <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
              Abhi koi standalone Khatabook entry nahi hai. Upar form se pehli entry save karein.
            </p>
          ) : (
            <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
              {summary.parties.map((p) => {
                const isSelected = selectedPartyFilter === p.partyKey;
                return (
                  <button
                    key={p.partyKey}
                    type="button"
                    onClick={() =>
                      setSelectedPartyFilter((prev) => (prev === p.partyKey ? 'ALL' : p.partyKey))
                    }
                    className={`w-full rounded-xl border p-2.5 text-left transition ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-50'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-bold text-slate-900">
                        {p.partyName}
                      </span>
                      <span
                        className={`text-xs font-extrabold ${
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
                );
              })}
            </div>
          )}
        </div>

        {/* Entries List */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-2">
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Khatabook Entries ({filteredEntries.length})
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
                return (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 transition hover:border-indigo-200"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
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

                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-base font-extrabold ${
                            entry.direction === 'mila' ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {formatINR(entry.amount)}
                        </span>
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
                          title="Delete Khatabook entry"
                          className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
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
    </div>
  );
};
