import React, { useMemo, useRef, useState } from 'react';
import {
  X,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  MessageCircle,
  CheckSquare,
  Square,
  Undo2,
  Trash2,
  Pencil,
  ArrowUpRight,
  ArrowLeftRight,
  Phone,
  History,
} from 'lucide-react';
import type {
  MainHisabPushRequest,
  ShopAccount,
  ShopTransaction,
  StaffMember,
  SwipeConvertModalRequest,
  WalkInCustomer,
} from '../types/hisab';
import { resolveAccountEffectiveMobile } from '../lib/accountSearch';
import { extractMobileDigits } from '../lib/accountMetaVault';
import { AccountMobileModal } from './AccountMobileModal';
import {
  formatINR,
  formatRawBalance,
  getAccountVisualMeta,
  getDisplayBalance,
  getSpecialKhataKind,
  isSingleAccountDebit,
  isZeroImpactVerification,
} from '../lib/accounting';
import {
  exportElementToPng,
  exportPassbookExcel,
  exportPassbookPdf,
  type PassbookEntryRow,
} from '../lib/exportUtils';

interface PassbookModalProps {
  account: ShopAccount | null;
  transactions: ShopTransaction[];
  accounts: ShopAccount[];
  accountMobiles?: Record<string, string>;
  walkInCustomers?: WalkInCustomer[];
  onClose: () => void;
  onRequestTxAction?: (
    mode: 'undo' | 'delete',
    txs: ShopTransaction[],
    onCompleted?: () => void
  ) => void;
  onEditTx?: (tx: ShopTransaction) => void;
  onRequestMainPush?: (req: MainHisabPushRequest) => void;
  onOpenSwipeConvert?: (req: SwipeConvertModalRequest) => void;
  onUpdateAccountMobile?: (account: ShopAccount, nextMobile: string) => Promise<void>;
  onDeleteAccount?: (account: ShopAccount) => Promise<void>;
  onOpenBalanceHistory?: (account: ShopAccount) => void;
}

export const PassbookModal: React.FC<PassbookModalProps> = ({
  account,
  transactions,
  accounts,
  accountMobiles = {},
  walkInCustomers = [],
  onClose,
  onRequestTxAction,
  onEditTx,
  onRequestMainPush,
  onOpenSwipeConvert,
  onUpdateAccountMobile,
  onDeleteAccount,
  onOpenBalanceHistory,
}) => {
  const [reconciledIds, setReconciledIds] = useState<Record<number, boolean>>(() => {
    try {
      const saved = localStorage.getItem('dhanlaxmi_reconciled_ids');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [selectedIds, setSelectedIds] = useState<Record<number, boolean>>({});
  const [mobileModalOpen, setMobileModalOpen] = useState(false);
  const [deleteAccountConfirmOpen, setDeleteAccountConfirmOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);

  const accountNameMap = useMemo(() => {
    const m: Record<string, string> = {};
    for (const a of accounts) m[a.id] = a.name;
    return m;
  }, [accounts]);

  const relatedTxs = useMemo(() => {
    if (!account) return [];
    return transactions
      .filter((t) => t.from_account_id === account.id || t.to_account_id === account.id)
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  }, [account, transactions]);

  const txMap = useMemo(() => {
    const m: Record<number, ShopTransaction> = {};
    for (const t of relatedTxs) m[t.id] = t;
    return m;
  }, [relatedTxs]);

  const rows: PassbookEntryRow[] = useMemo(() => {
    if (!account) return [];

    // Compute running balance backwards from current account.balance so final row always matches live balance
    const currentRaw = Number(account.balance || 0);
    const deltas: number[] = relatedTxs.map((tx) => {
      if (isZeroImpactVerification(tx)) return 0;
      const amt = Number(tx.amount || 0);
      const fee = Number(tx.fee || 0);
      const src = (tx.source || '').toLowerCase();

      if (tx.from_account_id === tx.to_account_id) {
        return isSingleAccountDebit(tx) ? -amt : amt;
      }

      let d = 0;
      if (tx.from_account_id === account.id) d += amt; // Credited
      if (tx.to_account_id === account.id) d -= amt; // Debited

      if (fee > 0 && (src.includes('aeps') || src.includes('dmt'))) {
        const cashId = src.includes('aeps') ? tx.from_account_id : tx.to_account_id;
        if (cashId === account.id) d -= fee;
      }
      return d;
    });

    const totalDelta = deltas.reduce((acc, v) => acc + v, 0);
    let runningRaw = currentRaw - totalDelta;

    return relatedTxs.map((tx, idx) => {
      const zeroImpact = isZeroImpactVerification(tx);
      const delta = deltas[idx];
      runningRaw += delta;

      let debit = 0;
      let credit = 0;
      if (!zeroImpact) {
        if (delta < 0) debit = Math.abs(delta);
        else if (delta > 0) credit = delta;
      }

      const otherAccId =
        tx.from_account_id === account.id ? tx.to_account_id : tx.from_account_id;
      const otherName =
        tx.from_account_id === tx.to_account_id
          ? tx.source
          : `${tx.from_account_id === account.id ? 'To' : 'From'}: ${accountNameMap[otherAccId] || otherAccId}`;

      const runningDisplay = formatRawBalance(runningRaw);

      return {
        id: tx.id,
        date: tx.created_at,
        particulars: `${tx.note || otherName}`,
        source: tx.source || '-',
        staff: tx.staff || '-',
        debit,
        credit,
        runningRaw,
        runningDisplay,
        zeroImpact,
      };
    });
  }, [account, relatedTxs, accountNameMap]);

  if (!account) return null;

  const disp = getDisplayBalance(account);
  const visual = getAccountVisualMeta(account);
  const specialKind = getSpecialKhataKind(account);
  const effectiveMobile = resolveAccountEffectiveMobile(account, accountMobiles, walkInCustomers);
  const latestReversibleTx =
    [...relatedTxs].reverse().find((t) => !isZeroImpactVerification(t)) || null;
  const selectedTxs = relatedTxs.filter((t) => selectedIds[t.id]);
  const allSelected = relatedTxs.length > 0 && selectedTxs.length === relatedTxs.length;

  const toggleAllSelect = () => {
    if (allSelected) {
      setSelectedIds({});
    } else {
      const next: Record<number, boolean> = {};
      for (const t of relatedTxs) next[t.id] = true;
      setSelectedIds(next);
    }
  };

  const toggleReconcile = (id: number) => {
    setReconciledIds((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        localStorage.setItem('dhanlaxmi_reconciled_ids', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleWhatsAppReminder = () => {
    const msg = `Namaste! Dhanlaxmi CSC / Sewa Kendra Account Statement:\n*Account:* ${account.name}\n*Current Balance:* ${formatRawBalance(visual.raw)}\n*Recent Entries:* ${rows.length} transactions.\nKripya milan kar lein.`;
    const digits = extractMobileDigits(effectiveMobile);
    const waTarget = digits.length === 10 ? `91${digits}` : '';
    window.open(
      `https://wa.me/${waTarget}?text=${encodeURIComponent(msg)}`,
      '_blank',
      'noopener,noreferrer'
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-6">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold text-slate-900">{account.name} — Account Passbook</h3>
              <span className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${visual.badgeClass}`}>
                {visual.badgeText}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {account.category} · Current Balance:{' '}
              <span className={`font-mono font-bold ${visual.textClass}`}>
                {formatRawBalance(visual.raw)}
              </span>{' '}
              · {rows.length} entries
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${
                  effectiveMobile
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 font-mono'
                    : 'border-slate-200 bg-slate-50 text-slate-500'
                }`}
              >
                <Phone className="h-3 w-3" />
                {effectiveMobile ? `📱 ${effectiveMobile}` : 'No Mobile Saved'}
              </span>
              {onUpdateAccountMobile && (
                <button
                  type="button"
                  onClick={() => setMobileModalOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-blue-800 hover:bg-blue-100"
                >
                  <Pencil className="h-3 w-3" />
                  {effectiveMobile ? 'Edit / Update Mobile' : '+ Add Mobile'}
                </button>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenBalanceHistory && (
              <button
                type="button"
                onClick={() => onOpenBalanceHistory(account)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-800 hover:bg-blue-100 whitespace-nowrap shrink-0"
                title="View date-wise & time-wise balance history and restore earlier balance"
              >
                <History className="h-4 w-4 text-blue-700" />
                History &amp; Restore
              </button>
            )}
            {onRequestTxAction && latestReversibleTx && (
              <button
                type="button"
                onClick={() => onRequestTxAction('undo', [latestReversibleTx])}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
                title={`Revert latest entry (${formatINR(latestReversibleTx.amount)}) with confirmation`}
              >
                <Undo2 className="h-4 w-4 text-amber-800" />
                ↩️ Undo Last Entry ({formatINR(latestReversibleTx.amount)})
              </button>
            )}
            {onOpenSwipeConvert && (
              <button
                type="button"
                onClick={() =>
                  onOpenSwipeConvert({
                    accounts: [account],
                    initialMode: 'convert_type',
                  })
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100 whitespace-nowrap shrink-0"
              >
                <ArrowLeftRight className="h-4 w-4" />
                ↔ Swipe Type
              </button>
            )}
            {specialKind && onRequestMainPush && (
              <button
                type="button"
                onClick={() =>
                  onRequestMainPush({
                    sourceKind: specialKind,
                    title: `${account.name} (${specialKind.toUpperCase()} Khata)`,
                    subtitle: `Standalone balance ${formatRawBalance(visual.raw)} — Main totals par 0 automatic asar.`,
                    partyName: account.name,
                    amount: visual.absAmount,
                    suggestedDirection: visual.side === 'Cr.' ? 'mila' : 'diya',
                    date: new Date().toISOString().slice(0, 10),
                    note: `${account.name} Push`,
                    staff: 'Suraj',
                    sourceAccount: account,
                  })
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 whitespace-nowrap shrink-0"
              >
                <ArrowUpRight className="h-4 w-4" />
                Push to Main Hisab
              </button>
            )}
            <button
              type="button"
              onClick={() => exportPassbookExcel(account, rows)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
              Excel
            </button>
            <button
              type="button"
              onClick={() => exportPassbookPdf(account, rows)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <FileText className="h-4 w-4 text-rose-700" />
              PDF
            </button>
            <button
              type="button"
              onClick={() =>
                printRef.current &&
                exportElementToPng(printRef.current, `${account.name.replace(/\s+/g, '_')}_Passbook.png`)
              }
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ImageIcon className="h-4 w-4 text-blue-700" />
              PNG
            </button>
            <button
              type="button"
              onClick={handleWhatsAppReminder}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
            >
              <MessageCircle className="h-4 w-4" />
              WhatsApp Reminder
            </button>
            {onDeleteAccount && (
              <button
                type="button"
                onClick={() => setDeleteAccountConfirmOpen(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 whitespace-nowrap shrink-0"
                title="Delete this entire account and its entries"
              >
                <Trash2 className="h-4 w-4" />
                Delete Account
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {specialKind && (
          <div className={`border-b px-6 py-2.5 text-xs font-semibold ${visual.badgeClass}`}>
            Non-Intrusive Standalone Mode: Entries in this{' '}
            {specialKind === 'vyapar'
              ? 'Vyapar Khata (Green)'
              : specialKind === 'kharcha'
              ? 'Kharcha Khata (Red)'
              : 'Mal Khata (Yellow)'}{' '}
            do NOT change Main Credit, Debit, Assets, Udhari, or Loan totals unless you click &quot;Push to Main Hisab&quot;.
          </div>
        )}

        {/* Select All & Bulk Delete Bar inside Passbook */}
        {onRequestTxAction && relatedTxs.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-6 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={toggleAllSelect}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-bold text-slate-800 hover:bg-slate-100"
              >
                {allSelected ? (
                  <CheckSquare className="h-3.5 w-3.5 text-indigo-700" />
                ) : (
                  <Square className="h-3.5 w-3.5 text-slate-500" />
                )}
                {allSelected ? 'Deselect All' : `Select All (${relatedTxs.length})`}
              </button>
              {selectedTxs.length > 0 && (
                <span className="font-bold text-amber-950">
                  {selectedTxs.length} entries selected in {account.name}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {selectedTxs.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      onRequestTxAction('undo', selectedTxs, () => setSelectedIds({}))
                    }
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1 text-xs font-bold text-white hover:bg-amber-800"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    ↩️ Undo Selected ({selectedTxs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onRequestTxAction('delete', selectedTxs, () => setSelectedIds({}))
                    }
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-1 text-xs font-bold text-white hover:bg-rose-800"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    🗑️ Delete Selected ({selectedTxs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds({})}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700"
                  >
                    Clear
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() =>
                  onRequestTxAction('delete', relatedTxs, () => setSelectedIds({}))
                }
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete All Entries ({relatedTxs.length})
              </button>
            </div>
          </div>
        )}

        <div ref={printRef} className="flex-1 overflow-auto bg-white p-4 sm:p-6">
          {rows.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-center">
              <Download className="h-8 w-8 text-slate-300 mb-2" />
              <p className="text-sm font-medium text-slate-700">No passbook entries found for this account yet.</p>
              <p className="text-xs text-slate-500 mt-1">
                Opening / Current Balance stands at {formatINR(disp.absAmount)} {disp.side}.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    {onRequestTxAction && (
                      <th className="px-3 py-2.5 w-10 text-center">
                        <input
                          type="checkbox"
                          checked={allSelected}
                          onChange={toggleAllSelect}
                          aria-label="Select all passbook entries"
                        />
                      </th>
                    )}
                    <th className="px-3 py-2.5 w-10 text-center">Tick</th>
                    <th className="px-3 py-2.5">Date &amp; Time</th>
                    <th className="px-3 py-2.5">Particulars / Note</th>
                    <th className="px-3 py-2.5">Staff</th>
                    <th className="px-3 py-2.5 text-right">Debit (Dr.)</th>
                    <th className="px-3 py-2.5 text-right">Credit (Cr.)</th>
                    <th className="px-3 py-2.5 text-right">Running Bal</th>
                    {onRequestTxAction && <th className="px-3 py-2.5 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {[...rows].reverse().map((r) => {
                    const checked = Boolean(reconciledIds[r.id]);
                    const isRowSelected = Boolean(selectedIds[r.id]);
                    const txObj = txMap[r.id];
                    return (
                      <tr
                        key={r.id}
                        className={`hover:bg-slate-50/70 ${
                          isRowSelected ? 'bg-amber-50/60' : checked ? 'bg-emerald-50/40' : ''
                        }`}
                      >
                        {onRequestTxAction && (
                          <td className="px-3 py-2.5 text-center">
                            <input
                              type="checkbox"
                              checked={isRowSelected}
                              onChange={(e) =>
                                setSelectedIds((prev) => ({ ...prev, [r.id]: e.target.checked }))
                              }
                              aria-label={`Select passbook row ${r.id}`}
                            />
                          </td>
                        )}
                        <td className="px-3 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleReconcile(r.id)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:text-emerald-700"
                            title="Reconcile / Verify"
                          >
                            {checked ? (
                              <CheckSquare className="h-4 w-4 text-emerald-700" />
                            ) : (
                              <Square className="h-4 w-4" />
                            )}
                          </button>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-slate-500 whitespace-nowrap">
                          {new Date(r.date).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="px-3 py-2.5 text-slate-800 max-w-sm">
                          <div className="font-medium leading-snug">{r.particulars}</div>
                          <div className="text-xs text-slate-500">{r.source}</div>
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-600 whitespace-nowrap">{r.staff}</td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono font-medium tabular-nums whitespace-nowrap ${
                            specialKind === 'vyapar' || disp.bucket === 'bucket3'
                              ? 'text-emerald-700'
                              : specialKind === 'mal'
                              ? 'text-amber-700'
                              : specialKind === 'kharcha' || disp.bucket === 'bucket2'
                              ? 'text-rose-700'
                              : 'text-blue-700'
                          }`}
                        >
                          {r.zeroImpact ? 'Verify (0)' : r.debit > 0 ? formatINR(r.debit) : '-'}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono font-medium tabular-nums whitespace-nowrap ${
                            disp.bucket === 'bucket2' && !specialKind
                              ? 'text-rose-700'
                              : specialKind === 'mal'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {r.zeroImpact ? '-' : r.credit > 0 ? formatINR(r.credit) : '-'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {r.runningDisplay}
                        </td>
                        {onRequestTxAction && (
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            {txObj && (
                              <div className="inline-flex items-center gap-1">
                                {onOpenSwipeConvert && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenSwipeConvert({
                                        accounts: [account],
                                        initialMode: Number(txObj.amount || 0) > 0 ? 'swipe_amount' : 'convert_type',
                                        prefillAmount: Number(txObj.amount || 0),
                                        prefillNote: `Swipe from Passbook #${txObj.id} (${r.particulars})`,
                                      })
                                    }
                                    className="inline-flex h-7 w-7 items-center justify-center rounded text-indigo-700 hover:bg-indigo-100"
                                    title="Swipe / Convert Type or Amount"
                                  >
                                    <ArrowLeftRight className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {specialKind && onRequestMainPush && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onRequestMainPush({
                                        sourceKind: specialKind,
                                        title: `${account.name} Entry #${txObj.id}`,
                                        subtitle: `${r.particulars} · ${formatINR(txObj.amount)}`,
                                        partyName: account.name,
                                        amount: Number(txObj.amount || 0),
                                        suggestedDirection: r.credit > 0 ? 'mila' : 'diya',
                                        date: txObj.created_at.slice(0, 10),
                                        note: txObj.note || account.name,
                                        staff: (txObj.staff as StaffMember) || 'Suraj',
                                        sourceAccount: account,
                                      })
                                    }
                                    className="inline-flex h-7 items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100"
                                    title="Push this entry to Main Hisab"
                                  >
                                    <ArrowUpRight className="h-3 w-3" />
                                    Push
                                  </button>
                                )}
                                {onEditTx && (
                                  <button
                                    type="button"
                                    onClick={() => onEditTx(txObj)}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-blue-100 hover:text-blue-700"
                                    title="Edit Entry & Recalculate"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onRequestTxAction('undo', [txObj])}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-amber-100 hover:text-amber-800"
                                  title="Undo & Revert Balance"
                                >
                                  <Undo2 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onRequestTxAction('delete', [txObj])}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-rose-100 hover:text-rose-700"
                                  title="Delete Entry"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      {onUpdateAccountMobile && (
        <AccountMobileModal
          account={mobileModalOpen ? account : null}
          currentMobile={effectiveMobile}
          onClose={() => setMobileModalOpen(false)}
          onSaveMobile={onUpdateAccountMobile}
        />
      )}
      {onDeleteAccount && deleteAccountConfirmOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-5 shadow-2xl space-y-4">
            <h4 className="text-base font-extrabold text-rose-900">
              क्या यह सही है? (Delete Account &amp; Entries?)
            </h4>
            <p className="text-xs font-semibold text-slate-700">
              Account <strong className="text-rose-700">&quot;{account.name}&quot;</strong> aur iski{' '}
              <strong>{relatedTxs.length}</strong> entries Supabase (DHANLAXMI-SHOP) aur local cache se permanently remove ho jayengi.
            </p>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Account:</span>
                <span className="font-bold text-slate-900">{account.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Current Balance:</span>
                <span className="font-mono font-bold text-slate-900">
                  {formatRawBalance(visual.raw)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Entries to Remove:</span>
                <span className="font-bold text-rose-700">{relatedTxs.length}</span>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setDeleteAccountConfirmOpen(false)}
                className="min-h-[40px] rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingAccount}
                onClick={async () => {
                  setDeletingAccount(true);
                  try {
                    await onDeleteAccount(account);
                    setDeleteAccountConfirmOpen(false);
                    onClose();
                  } finally {
                    setDeletingAccount(false);
                  }
                }}
                className="min-h-[40px] rounded-xl bg-rose-700 px-4 py-2 text-xs font-bold text-white hover:bg-rose-800 disabled:opacity-50"
              >
                {deletingAccount ? 'Deleting...' : 'Haan, Delete Account'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
