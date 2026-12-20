import React, { useMemo, useState } from 'react';
import { Search, Trash2, MessageCircle, BookOpen, Undo2, X, Pencil, ArrowLeftRight, ArrowUpRight } from 'lucide-react';
import type { BucketType, ShopAccount, ShopTransaction, SwipeConvertModalRequest } from '../types/hisab';
import type { BatchBucketPushModalRequest } from './BatchBucketPushModal';
import type { KioskPresetId } from './QuickEntryPanel';
import {
  formatINR,
  getItrTagLabel,
  getTransactionRawDeltas,
  getTransactionVisualMeta,
  isSingleAccountDebit,
  isZeroImpactVerification,
} from '../lib/accounting';
import {
  extractBatchTxId,
  extractCdmLegLabel,
  parseExpenseMeta,
} from '../lib/expenseAndCdm';

interface LedgerFeedProps {
  transactions: ShopTransaction[];
  accounts: ShopAccount[];
  periodLabel: string;
  onRequestTxAction: (
    mode: 'undo' | 'delete',
    txs: ShopTransaction[],
    onCompleted?: () => void
  ) => void;
  onRequestBatchPush?: (req: BatchBucketPushModalRequest) => void;
  onEditTx?: (tx: ShopTransaction) => void;
  onOpenPassbook: (account: ShopAccount) => void;
  onOpenSwipeConvert?: (req: SwipeConvertModalRequest) => void;
  onOpenScanner: () => void;
  onOpenExport: () => void;
  onQuickKioskChip: (preset: KioskPresetId) => void;
}

export const LedgerFeed: React.FC<LedgerFeedProps> = ({
  transactions,
  accounts,
  periodLabel,
  onRequestTxAction,
  onRequestBatchPush,
  onEditTx,
  onOpenPassbook,
  onOpenSwipeConvert,
  onOpenScanner,
  onOpenExport,
  onQuickKioskChip,
}) => {
  const [search, setSearch] = useState('');
  const [accountFilter, setAccountFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'ghar' | 'vyapar' | 'cdm'>('all');
  const [selectedIds, setSelectedIds] = useState<Record<number, boolean>>({});

  const accMap = useMemo(() => {
    const m: Record<string, ShopAccount> = {};
    for (const a of accounts) m[a.id] = a;
    return m;
  }, [accounts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (accountFilter !== 'all' && tx.from_account_id !== accountFilter && tx.to_account_id !== accountFilter) {
        return false;
      }
      if (typeFilter === 'ghar' || typeFilter === 'vyapar') {
        const em = parseExpenseMeta(tx);
        if (em.category !== typeFilter) return false;
      } else if (typeFilter === 'cdm') {
        const bid = extractBatchTxId(tx);
        if (!bid || !bid.toUpperCase().startsWith('CDM-')) return false;
      }
      if (!q) return true;
      const fromName = accMap[tx.from_account_id]?.name || '';
      const toName = accMap[tx.to_account_id]?.name || '';
      return (
        (tx.note || '').toLowerCase().includes(q) ||
        (tx.source || '').toLowerCase().includes(q) ||
        (tx.staff || '').toLowerCase().includes(q) ||
        fromName.toLowerCase().includes(q) ||
        toName.toLowerCase().includes(q) ||
        String(tx.amount).includes(q)
      );
    });
  }, [transactions, search, accountFilter, typeFilter, accMap]);

  const selectedTxs = useMemo(
    () => filtered.filter((tx) => selectedIds[tx.id]),
    [filtered, selectedIds]
  );

  const allSelected = filtered.length > 0 && selectedTxs.length === filtered.length;

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds({});
    } else {
      const next: Record<number, boolean> = {};
      for (const t of filtered) next[t.id] = true;
      setSelectedIds(next);
    }
  };

  const shareWhatsApp = (tx: ShopTransaction) => {
    const fromName = accMap[tx.from_account_id]?.name || tx.from_account_id;
    const toName = accMap[tx.to_account_id]?.name || tx.to_account_id;
    const text = `Dhanlaxmi CSC Ledger Entry #${tx.id}\nDate: ${new Date(tx.created_at).toLocaleString('en-IN')}\nAmount: ${formatINR(tx.amount)}${tx.fee > 0 ? ` (Fee ${formatINR(tx.fee)})` : ''}\nAccounts: ${fromName}${tx.from_account_id !== tx.to_account_id ? ` -> ${toName}` : ''}\nNote: ${tx.note || tx.source}\nStaff: ${tx.staff}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const kioskChips: { id: KioskPresetId; label: string }[] = [
    { id: 'aeps_sbi', label: '🏧 AEPS · SBI CSP' },
    { id: 'aeps_paypoint', label: '🏧 AEPS · PayPoint' },
    { id: 'aeps_spice', label: '🏧 AEPS · Spice Money' },
    { id: 'dmt_transfer', label: '💸 DMT Transfer' },
    { id: 'credit_card', label: '💳 Credit Card' },
    { id: 'debit_card', label: '💳 Debit Card' },
    { id: 'emitra_bill', label: '🏛️ e-Mitra / Bill Pay' },
  ];

  return (
    <div className="space-y-4">
      {/* 1-Tap Kiosk Entry Chips Bar */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-4 py-3">
        <span className="text-[11px] font-bold text-slate-600 mr-1 whitespace-nowrap">
          ⚡ 1-TAP KIOSK ENTRY:
        </span>
        {kioskChips.map((chip) => (
          <button
            key={chip.id}
            type="button"
            onClick={() => onQuickKioskChip(chip.id)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-800 whitespace-nowrap shrink-0"
          >
            {chip.label}
          </button>
        ))}
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Daybook &amp; Live Ledger - {periodLabel} ({filtered.length})
            </h2>
            <p className="text-xs text-slate-500">
              Select 1 or All entries for Bulk Undo (revert balances) or Delete with confirmation
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenScanner}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              📸 AI Scanner &amp; Importer
            </button>

            <button
              type="button"
              onClick={onOpenExport}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
            >
              📥 Export Report
            </button>

            {filtered.length > 0 && (
              <button
                type="button"
                onClick={() => onRequestTxAction('undo', [filtered[0]])}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
              >
                <Undo2 className="h-3.5 w-3.5" />
                1-Click Undo Last
              </button>
            )}

            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-bold">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'ghar', label: '🏠 Ghar' },
                  { id: 'vyapar', label: '🏪 Vyapar' },
                  { id: 'cdm', label: 'CDM 3-Leg' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTypeFilter(f.id)}
                  className={`rounded-lg px-2 py-1 whitespace-nowrap ${
                    typeFilter === f.id
                      ? 'bg-white text-blue-800 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search note, UTR, party, ₹..."
                className="h-9 w-52 rounded-xl border border-slate-300 pl-9 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              className="h-9 max-w-[190px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800"
            >
              <option value="all">All Accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Sticky/Top Bulk Action Bar */}
        {selectedTxs.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200 bg-amber-50/90 px-5 py-3">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
              <span className="rounded-lg bg-amber-200 px-2.5 py-1 font-mono">
                {selectedTxs.length} entries selected
              </span>
              <button
                type="button"
                onClick={toggleAll}
                className="text-blue-700 hover:underline font-semibold"
              >
                {allSelected ? 'Deselect All' : `Select All (${filtered.length})`}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onRequestBatchPush && (
                <>
                  {(
                    [
                      {
                        bucket: 'bucket1' as BucketType,
                        label: `🔵 Push → Assets (${selectedTxs.length})`,
                        cls: 'bg-blue-600 hover:bg-blue-700',
                      },
                      {
                        bucket: 'bucket3' as BucketType,
                        label: `🟢 Push → Loan (${selectedTxs.length})`,
                        cls: 'bg-emerald-600 hover:bg-emerald-700',
                      },
                      {
                        bucket: 'bucket2' as BucketType,
                        label: `🔴 Push → Udhari (${selectedTxs.length})`,
                        cls: 'bg-rose-600 hover:bg-rose-700',
                      },
                    ] as const
                  ).map((btn) => (
                    <button
                      key={btn.bucket}
                      type="button"
                      onClick={() =>
                        onRequestBatchPush({
                          targetBucket: btn.bucket,
                          sourceOrigin: 'ledger',
                          title: `Ledger (${selectedTxs.length} entries)`,
                          items: selectedTxs.map((tx) => {
                            const deltas = getTransactionRawDeltas(tx);
                            const primaryAccId = tx.to_account_id || tx.from_account_id;
                            const primaryDelta = deltas[primaryAccId] ?? 0;
                            const party =
                              accMap[tx.to_account_id]?.name ||
                              accMap[tx.from_account_id]?.name ||
                              `Tx #${tx.id}`;
                            return {
                              id: String(tx.id),
                              partyName: party,
                              amount: Math.abs(Math.round(Number(tx.amount || 0))),
                              direction: primaryDelta > 0 ? 'mila' : 'diya',
                              date: (tx.created_at || new Date().toISOString()).slice(0, 10),
                              note: tx.note || tx.source || party,
                            };
                          }),
                        })
                      }
                      className={`inline-flex min-h-[36px] items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold text-white ${btn.cls}`}
                    >
                      <ArrowUpRight className="h-3.5 w-3.5" />
                      {btn.label}
                    </button>
                  ))}
                </>
              )}
              <button
                type="button"
                onClick={() =>
                  onRequestTxAction('undo', selectedTxs, () => setSelectedIds({}))
                }
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-amber-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-amber-800"
              >
                <Undo2 className="h-3.5 w-3.5" />
                ↩️ Undo Selected (Revert Balances &amp; Delete)
              </button>
              <button
                type="button"
                onClick={() =>
                  onRequestTxAction('delete', selectedTxs, () => setSelectedIds({}))
                }
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-rose-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-800"
              >
                <Trash2 className="h-3.5 w-3.5" />
                🗑️ Delete Selected
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds({})}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <X className="h-3.5 w-3.5" />
                Clear
              </button>
            </div>
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-medium text-slate-700">
              No transactions recorded for {periodLabel}.
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Switch the Date-Period filter above (e.g. 7 Days, 1 Month, or 1 Year (FY)) or use 1-Tap Kiosk Entry.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-3 py-3 w-12 text-center">
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={toggleAll}
                        aria-label="Select all transactions"
                      />
                    </label>
                  </th>
                  <th className="px-4 py-3">Date &amp; Staff</th>
                  <th className="px-4 py-3">Accounts (Cr. → Dr.)</th>
                  <th className="px-4 py-3">Narration &amp; Source</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Commission / Fee</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((tx) => {
                  const fromAcc = accMap[tx.from_account_id];
                  const toAcc = accMap[tx.to_account_id];
                  const zeroImpact = isZeroImpactVerification(tx);
                  const singleDebit = isSingleAccountDebit(tx);
                  const txVisual = getTransactionVisualMeta(tx, accMap);
                  const itrTag = getItrTagLabel(tx.note);
                  const batchId = extractBatchTxId(tx);
                  const legLabel = extractCdmLegLabel(tx.note);

                  return (
                    <tr
                      key={tx.id}
                      className={`hover:bg-slate-50/70 ${selectedIds[tx.id] ? 'bg-amber-50/60' : ''}`}
                    >
                      <td className="px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedIds[tx.id])}
                          onChange={(e) =>
                            setSelectedIds((prev) => ({ ...prev, [tx.id]: e.target.checked }))
                          }
                          aria-label={`Select transaction ${tx.id}`}
                        />
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono text-xs font-medium text-slate-900">
                          {new Date(tx.created_at).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                          })}{' '}
                          {new Date(tx.created_at).toLocaleTimeString('en-IN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                        <div className="text-xs text-slate-500">
                          {tx.staff || 'Suraj'} · #{tx.id}
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        {tx.from_account_id === tx.to_account_id ? (
                          <button
                            type="button"
                            onClick={() => fromAcc && onOpenPassbook(fromAcc)}
                            className={`text-left font-semibold hover:underline ${txVisual.toClass}`}
                          >
                            {fromAcc?.name || tx.from_account_id}
                          </button>
                        ) : (
                          <div className="text-xs">
                            <button
                              type="button"
                              onClick={() => fromAcc && onOpenPassbook(fromAcc)}
                              className={`font-medium hover:underline ${txVisual.fromClass}`}
                            >
                              {fromAcc?.name || tx.from_account_id} (Cr.)
                            </button>
                            <span className="mx-1.5 text-slate-400">→</span>
                            <button
                              type="button"
                              onClick={() => toAcc && onOpenPassbook(toAcc)}
                              className={`font-medium hover:underline ${txVisual.toClass}`}
                            >
                              {toAcc?.name || tx.to_account_id} (Dr.)
                            </button>
                          </div>
                        )}
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${txVisual.badgeClass}`}
                          >
                            {zeroImpact ? '0-Impact Verification' : txVisual.badgeText}
                          </span>
                          {itrTag && (
                            <span className={`font-semibold ${itrTag.colorClass}`}>{itrTag.tag}</span>
                          )}
                          {batchId && (
                            <span className="rounded border border-cyan-300 bg-cyan-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-cyan-900">
                              {legLabel ? `CDM ${legLabel}` : 'Batch'} · {batchId}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3 max-w-md">
                        <div className="text-sm text-slate-800 line-clamp-2">{tx.note || '-'}</div>
                        <div className="text-xs text-slate-500">{tx.source}</div>
                      </td>

                      <td
                        className={`px-4 py-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${txVisual.amountClass}`}
                      >
                        {formatINR(tx.amount)}
                      </td>

                      <td className="px-4 py-3 text-right font-mono text-xs text-emerald-700 tabular-nums whitespace-nowrap">
                        {tx.fee > 0 ? `+${formatINR(tx.fee)}` : '-'}
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {fromAcc && onOpenSwipeConvert && (
                            <button
                              type="button"
                              onClick={() => {
                                const targetAcc = toAcc || fromAcc;
                                onOpenSwipeConvert({
                                  accounts: [targetAcc],
                                  initialMode: Number(tx.amount || 0) > 0 ? 'swipe_amount' : 'convert_type',
                                  prefillAmount: Number(tx.amount || 0),
                                  prefillNote: `Swipe from Ledger #${tx.id} (${tx.note || tx.source})`,
                                });
                              }}
                              className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] font-bold text-indigo-700 hover:bg-indigo-50"
                              title="Swipe / Convert Type or Move Amount"
                            >
                              <ArrowLeftRight className="h-3.5 w-3.5" />
                              Swipe
                            </button>
                          )}
                          {fromAcc && (
                            <button
                              type="button"
                              onClick={() => onOpenPassbook(fromAcc)}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-blue-700"
                              title="Open Account Passbook"
                            >
                              <BookOpen className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => shareWhatsApp(tx)}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"
                            title="Share on WhatsApp"
                          >
                            <MessageCircle className="h-4 w-4" />
                          </button>
                          {onEditTx && (
                            <button
                              type="button"
                              onClick={() => onEditTx(tx)}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-blue-50 hover:text-blue-700"
                              title="Edit Amount / Account & Recalculate"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onRequestTxAction('undo', [tx])}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-amber-50 hover:text-amber-700"
                            title="Undo & Revert Balance"
                          >
                            <Undo2 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRequestTxAction('delete', [tx])}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                            title="Delete Entry"
                          >
                            <Trash2 className="h-4 w-4" />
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
    </div>
  );
};
