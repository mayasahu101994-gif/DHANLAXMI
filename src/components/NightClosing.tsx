import React, { useMemo, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  MessageCircle,
  AlertCircle,
  BarChart3,
  Copy,
  Check,
  Download,
  History,
} from 'lucide-react';
import type { ShopAccount, ShopTransaction, StaffMember } from '../types/hisab';
import {
  computeBucketTotals,
  formatINR,
  formatRawBalance,
  getAccountBucket,
  getAccountVisualMeta,
  getBaseCategory,
  getDateRangeForPeriod,
  getEffectiveBucketBalance,
  getSpecialKhataKind,
  getTransactionRawDeltas,
  isZeroImpactVerification,
} from '../lib/accounting';
import {
  computeCaItrSummary,
  exportCaItrAuditExcel,
  exportCaItrAuditPdf,
} from '../lib/exportUtils';

interface NightClosingProps {
  accounts: ShopAccount[];
  periodTransactions: ShopTransaction[];
  allTransactions: ShopTransaction[];
  periodLabel: string;
  staff: StaffMember;
  initialSubTab?: 'daily' | 'monthly' | 'ca_itr';
  targetRegisterTotal?: number | null;
  onOpenExport?: () => void;
  onOpenBalanceHistory?: () => void;
  onLogZeroImpactVerify: (
    cashAccount: ShopAccount,
    verifiedAmount: number,
    systemAmount: number,
    breakdownText: string
  ) => Promise<void>;
  onAdjustCashGallaClosing: (
    cashAccount: ShopAccount,
    verifiedAmount: number,
    systemAmount: number,
    breakdownText: string
  ) => Promise<void>;
  onPostEveningDiffToVyaparPhotocopy: (payload: {
    amount: number;
    calculatedDiff: number;
    registerTotalEntered: number | null;
    reason: string;
  }) => Promise<void>;
}

const DENOMS = [500, 200, 100, 50, 20, 10] as const;

export const NightClosing: React.FC<NightClosingProps> = ({
  accounts,
  periodTransactions,
  allTransactions,
  periodLabel,
  staff,
  initialSubTab = 'daily',
  targetRegisterTotal = null,
  onOpenExport,
  onOpenBalanceHistory,
  onLogZeroImpactVerify,
  onAdjustCashGallaClosing,
  onPostEveningDiffToVyaparPhotocopy,
}) => {
  const [subTab, setSubTab] = useState<'daily' | 'monthly' | 'ca_itr'>(initialSubTab);

  React.useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const [counts, setCounts] = useState<Record<number, string>>({
    500: '',
    200: '',
    100: '',
    50: '',
    20: '',
    10: '',
  });
  const [coinsAmount, setCoinsAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [copiedReport, setCopiedReport] = useState(false);

  const [eveningRegInput, setEveningRegInput] = useState<string>(() =>
    typeof targetRegisterTotal === 'number' && targetRegisterTotal > 0
      ? String(Math.round(targetRegisterTotal))
      : ''
  );
  React.useEffect(() => {
    if (typeof targetRegisterTotal === 'number' && targetRegisterTotal > 0) {
      setEveningRegInput(String(Math.round(targetRegisterTotal)));
    }
  }, [targetRegisterTotal]);

  const [eveningVyaparPrompt, setEveningVyaparPrompt] = useState<{
    calculatedDiff: number;
    diffSourceLabel: string;
    registerTotalEntered: number | null;
    amountInput: string;
    reasonInput: string;
  } | null>(null);
  const [postingEveningVyapar, setPostingEveningVyapar] = useState(false);

  const cashAccount = useMemo(
    () => accounts.find((a) => a.name.toLowerCase().includes('cash galla')) || accounts[0] || null,
    [accounts]
  );

  // Live Cash in Hand strictly reflects Cash Galla balance (never double-counting other Cash accounts)
  const cashGallaVisual = cashAccount ? getAccountVisualMeta(cashAccount) : null;
  const cashInHandDr = cashAccount ? Math.max(0, getEffectiveBucketBalance(cashAccount)) : 0;

  const hasNoteInput = useMemo(
    () => DENOMS.some((d) => counts[d] !== '') || coinsAmount !== '',
    [counts, coinsAmount]
  );

  const physicalTotal = useMemo(() => {
    const notesSum = DENOMS.reduce((sum, d) => sum + d * Math.max(0, Number(counts[d] || 0)), 0);
    return notesSum + Math.max(0, Number(coinsAmount || 0));
  }, [counts, coinsAmount]);

  const diff = physicalTotal - cashInHandDr;

  const breakdownText = useMemo(() => {
    const parts = DENOMS.filter((d) => Number(counts[d] || 0) > 0).map(
      (d) => `${d}×${Math.max(0, Number(counts[d]))}`
    );
    if (Number(coinsAmount || 0) > 0) parts.push(`Coins ₹${Math.max(0, Number(coinsAmount))}`);
    return parts.join(', ') || 'No notes entered';
  }, [counts, coinsAmount]);

  const totals = useMemo(() => computeBucketTotals(accounts), [accounts]);
  const itrSummary = useMemo(
    () => computeCaItrSummary(accounts, periodTransactions, periodLabel),
    [accounts, periodTransactions, periodLabel]
  );

  const accountMap = useMemo(() => {
    const map: Record<string, ShopAccount> = {};
    for (const a of accounts) map[a.id] = a;
    return map;
  }, [accounts]);

  const todayClosingMetrics = useMemo(() => {
    const { start, end } = getDateRangeForPeriod('today');
    const startMs = start.getTime();
    const endMs = end.getTime();

    const isStandaloneSpecialTx = (t: ShopTransaction) => {
      if (t.from_account_id !== t.to_account_id) return false;
      const acc = accountMap[t.to_account_id];
      return Boolean(acc && getSpecialKhataKind(acc) !== null);
    };

    const todayTxs = allTransactions.filter((t) => {
      const ms = new Date(t.created_at).getTime();
      return ms >= startMs && ms <= endMs && !isZeroImpactVerification(t) && !isStandaloneSpecialTx(t);
    });

    // Net Asset Change Today across Bucket 1 accounts (Dr. positive = -rawDelta)
    // Total UPI Received today across Bank/Portal/UPI/Scanner incoming Dr. flows
    let netAssetChangeToday = 0;
    let totalUpiReceivedToday = 0;
    for (const tx of todayTxs) {
      const deltas = getTransactionRawDeltas(tx);
      const srcLower = (tx.source || '').toLowerCase();
      const noteLower = (tx.note || '').toLowerCase();
      const isUpiOrScannerKeyword =
        srcLower.includes('upi') ||
        srcLower.includes('scanner') ||
        srcLower.includes('sms') ||
        noteLower.includes('upi') ||
        noteLower.includes('qr') ||
        noteLower.includes('digikhata') ||
        noteLower.includes('scanner');

      for (const [accId, rawDelta] of Object.entries(deltas)) {
        if (!rawDelta) continue;
        const acc = accountMap[accId];
        if (acc && !getSpecialKhataKind(acc) && getAccountBucket(acc) === 'bucket1') {
          const eff = -rawDelta;
          netAssetChangeToday += eff;

          if (eff > 0) {
            const baseCat = getBaseCategory(acc.category).toLowerCase();
            const accNameLower = acc.name.toLowerCase();
            const isUpiBankOrQrAcc =
              baseCat === 'bank' ||
              accNameLower.includes('upi') ||
              accNameLower.includes('digikhata') ||
              accNameLower.includes('dighikhata') ||
              accNameLower.includes('paypoint');
            if (isUpiOrScannerKeyword || isUpiBankOrQrAcc) {
              totalUpiReceivedToday += eff;
            }
          }
        }
      }
    }

    const closingAssetsDr = totals.bucket1Assets;
    const openingAssetsDr = closingAssetsDr - netAssetChangeToday;

    const todayItr = computeCaItrSummary(accounts, todayTxs, 'Today');
    const todaysExpenses = todayItr.dukanKharchTotal + todayItr.loanInterestPaid;
    const todaysCommissionGross = todayItr.totalCommissionEarned;
    const todaysCommissionProfit = todayItr.netShopProfit;

    return {
      todayTxCount: todayTxs.length,
      openingAssetsDr,
      closingAssetsDr,
      netAssetChangeToday,
      totalUpiReceivedToday,
      todaysExpenses,
      todaysCommissionGross,
      todaysCommissionProfit,
    };
  }, [accounts, accountMap, allTransactions, totals.bucket1Assets]);

  const currentMonthStats = useMemo(() => {
    const now = new Date();
    const mStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime();
    const monthTxs = allTransactions.filter((t) => {
      if (new Date(t.created_at).getTime() < mStart || isZeroImpactVerification(t)) return false;
      if (t.from_account_id === t.to_account_id) {
        const acc = accountMap[t.to_account_id];
        if (acc && getSpecialKhataKind(acc) !== null) return false;
      }
      return true;
    });
    const volume = monthTxs.reduce((s, t) => s + Number(t.amount || 0), 0);
    let aggregateNetBalanceChange = 0;
    for (const tx of monthTxs) {
      const deltas = getTransactionRawDeltas(tx);
      for (const [accId, rawDelta] of Object.entries(deltas)) {
        if (!rawDelta) continue;
        const acc = accountMap[accId];
        if (acc && !getSpecialKhataKind(acc) && getAccountBucket(acc) === 'bucket1') {
          aggregateNetBalanceChange += -rawDelta;
        }
      }
    }
    const summary = computeCaItrSummary(accounts, monthTxs, 'Current Month');
    return {
      txCount: monthTxs.length,
      volume,
      aggregateNetBalanceChange,
      ...summary,
    };
  }, [accounts, accountMap, allTransactions]);

  const chartBars = useMemo(() => {
    const map = new Map<string, { label: string; volume: number; commission: number }>();
    for (const tx of allTransactions) {
      if (isZeroImpactVerification(tx)) continue;
      const d = new Date(tx.created_at);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
      const prev = map.get(key) || { label, volume: 0, commission: 0 };
      prev.volume += Number(tx.amount || 0);
      prev.commission += Number(tx.fee || 0);
      map.set(key, prev);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-8)
      .map(([, v]) => v);
  }, [allTransactions]);

  const maxBarVolume = Math.max(1, ...chartBars.map((b) => b.volume));

  const buildNightClosingText = () => {
    const diffLabel =
      diff === 0
        ? 'Matched (₹0)'
        : diff < 0
        ? `Cash Short (Kam Hai): -${formatINR(Math.abs(diff))}`
        : `Cash Excess (Zyada Hai): +${formatINR(diff)}`;

    return `*DHANLAXMI CSC — SHAM KA EXACT HISAB (NIGHT CLOSING)*
Date: ${new Date().toLocaleDateString('en-IN')} | Staff: ${staff}

*1. Cash in Hand (Cash Galla Milan):*
• Physical Cash Counted: ${formatINR(physicalTotal)} (${breakdownText})
• Cash in Hand (Cash Galla Dr.): ${formatINR(cashInHandDr)} Dr.
• Difference: ${diffLabel}

*2. 24×7 Apne Assets & Today Summary:*
• Total UPI Received: ${formatINR(todayClosingMetrics.totalUpiReceivedToday)}
• Portal Balances: ${formatINR(totals.portalTotal)} Dr.
• Opening 24×7 Apne Assets (Dr.): ${formatINR(todayClosingMetrics.openingAssetsDr)} Dr.
• Closing 24×7 Apne Assets (Dr.): ${formatINR(todayClosingMetrics.closingAssetsDr)} Dr.
• Net Asset Change Today: ${formatINR(todayClosingMetrics.netAssetChangeToday, true)}
• Today's Expenses: ${formatINR(todayClosingMetrics.todaysExpenses)}
• Net Day Profit / Today's Commission Profit: ${formatINR(todayClosingMetrics.todaysCommissionProfit)} (Comm +${formatINR(todayClosingMetrics.todaysCommissionGross)})

*3. 3-Bucket Tally Position:*
• 🔵 Bucket 1 (Apne Assets): ${formatINR(totals.bucket1Assets)} Dr.
• 🔴 Bucket 2 (Udhari): ${formatINR(totals.bucket2Udhari)} Dr.
• 🟢 Bucket 3 (Finance, Loans & Cards Dena): ${formatINR(totals.bucket3Liabilities)} Cr.
• ⚖️ *Net Shuddh Hisab:* ${formatINR(totals.netShuddhHisab)}`;
  };

  const handleVerifyZeroImpact = async () => {
    if (!cashAccount || !hasNoteInput) return;
    setSaving(true);
    setStatusMsg('');
    try {
      await onLogZeroImpactVerify(cashAccount, physicalTotal, cashInHandDr, breakdownText);
      setStatusMsg('0-Impact DEBIT (Dr.) Closing Verification logged in Ledger (no balance double-count)!');
    } finally {
      setSaving(false);
    }
  };

  const handleAdjustClosing = async () => {
    if (!cashAccount || !hasNoteInput) return;
    setSaving(true);
    setStatusMsg('');
    try {
      await onAdjustCashGallaClosing(cashAccount, physicalTotal, cashInHandDr, breakdownText);
      setStatusMsg(`Cash Galla adjusted to exact physical count ${formatINR(physicalTotal)} Dr.!`);
    } finally {
      setSaving(false);
    }
  };

  const handleWhatsAppNightReport = () => {
    window.open(
      `https://wa.me/?text=${encodeURIComponent(buildNightClosingText())}`,
      '_blank',
      'noopener,noreferrer'
    );
  };

  const handleCopyNightText = async () => {
    try {
      await navigator.clipboard.writeText(buildNightClosingText());
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
          {[
            { id: 'daily' as const, label: 'Daily Closing & Note Counter' },
            { id: 'monthly' as const, label: 'Monthly Performance' },
            { id: 'ca_itr' as const, label: 'CA & ITR Report' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`min-h-[38px] rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                subTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 px-2">
          <div className="text-xs text-slate-500">
            Cash in Hand (Cash Galla):{' '}
            <span className={`font-mono font-bold ${cashGallaVisual ? cashGallaVisual.textClass : 'text-slate-600'}`}>
              {cashGallaVisual ? formatRawBalance(cashGallaVisual.raw) : '₹0'}
            </span>
          </div>
          {onOpenBalanceHistory && (
            <button
              type="button"
              onClick={onOpenBalanceHistory}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-3.5 py-1.5 text-xs font-bold text-blue-800 hover:bg-blue-100 whitespace-nowrap shrink-0"
            >
              <History className="h-3.5 w-3.5" />
              Balance History (Date &amp; Time)
            </button>
          )}
          {onOpenExport && (
            <button
              type="button"
              onClick={onOpenExport}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Export Report
            </button>
          )}
        </div>
      </div>

      {subTab === 'daily' && (
        <div className="space-y-6">
          {/* Current Month Summary + Sham Ka Exact Hisab */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h2 className="text-base font-bold text-slate-900">Current Month Summary</h2>
                <span className="font-mono text-xs font-semibold text-slate-500">
                  {currentMonthStats.txCount} tx
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Total Transactions</div>
                  <div className="font-mono text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                    {currentMonthStats.txCount}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Aggregate Net Balance Change</div>
                  <div
                    className={`font-mono text-lg font-bold tabular-nums mt-0.5 ${
                      currentMonthStats.aggregateNetBalanceChange >= 0
                        ? 'text-emerald-700'
                        : 'text-rose-700'
                    }`}
                  >
                    {formatINR(currentMonthStats.aggregateNetBalanceChange, true)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Total Volume</div>
                  <div className="font-mono text-base font-bold text-slate-900 tabular-nums mt-0.5">
                    {formatINR(currentMonthStats.volume)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Commission Income</div>
                  <div className="font-mono text-base font-bold text-emerald-700 tabular-nums mt-0.5">
                    +{formatINR(currentMonthStats.totalCommissionEarned)}
                  </div>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3">
                  <div className="text-xs font-semibold text-rose-800">Dukan Kharch</div>
                  <div className="font-mono text-base font-bold text-rose-700 tabular-nums mt-0.5">
                    {formatINR(currentMonthStats.dukanKharchTotal)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Net Est. Profit</div>
                  <div className="font-mono text-base font-bold text-blue-700 tabular-nums mt-0.5">
                    {formatINR(currentMonthStats.netShopProfit)}
                  </div>
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <h2 className="text-base font-bold text-slate-900">
                    Sham Ka Exact Hisab (Evening Closing)
                  </h2>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyNightText}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {copiedReport ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedReport ? 'Copied' : 'Copy Text'}
                    </button>
                    <button
                      type="button"
                      onClick={handleWhatsAppNightReport}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      WhatsApp Closing Report
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-3">
                    <div className="text-blue-800 font-semibold">Total UPI Received</div>
                    <div className="font-mono text-base font-bold text-blue-900 mt-1 tabular-nums">
                      {formatINR(todayClosingMetrics.totalUpiReceivedToday)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                    <div className="text-slate-600 font-semibold">Cash in Hand</div>
                    <div
                      className={`font-mono text-base font-bold mt-1 tabular-nums ${
                        cashGallaVisual ? cashGallaVisual.textClass : 'text-slate-900'
                      }`}
                    >
                      {cashGallaVisual ? formatRawBalance(cashGallaVisual.raw) : `${formatINR(cashInHandDr)} Dr.`}
                    </div>
                  </div>
                  <div
                    className={`rounded-xl border p-3 ${
                      totals.portalCrTotal > totals.portalTotal
                        ? 'bg-rose-50/70 border-rose-200'
                        : totals.portalTotal === 0 && totals.portalCrTotal === 0
                        ? 'bg-slate-50 border-slate-200'
                        : 'bg-blue-50/70 border-blue-200'
                    }`}
                  >
                    <div
                      className={`font-semibold ${
                        totals.portalCrTotal > totals.portalTotal ? 'text-rose-800' : 'text-blue-800'
                      }`}
                    >
                      Portal Balances (Dr. / Cr.)
                    </div>
                    <div
                      className={`font-mono text-base font-bold mt-1 tabular-nums ${
                        totals.portalCrTotal > totals.portalTotal
                          ? 'text-rose-700'
                          : totals.portalTotal > 0
                          ? 'text-blue-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {totals.portalTotal > 0 ? `${formatINR(totals.portalTotal)} Dr.` : '₹0 Dr.'}
                    </div>
                    {totals.portalCrTotal > 0 && (
                      <div className="text-[11px] font-mono font-semibold text-rose-700">
                        Cr. Portals: {formatINR(totals.portalCrTotal)} Cr.
                      </div>
                    )}
                  </div>
                  <div className="rounded-xl bg-rose-50/70 border border-rose-200 p-3">
                    <div className="text-rose-800 font-semibold">Today&apos;s Expenses</div>
                    <div className="font-mono text-base font-bold text-rose-700 mt-1 tabular-nums">
                      {formatINR(todayClosingMetrics.todaysExpenses)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3">
                    <div className="text-emerald-800 font-semibold">Net Day Profit</div>
                    <div className="font-mono text-base font-bold text-emerald-700 mt-1 tabular-nums">
                      {formatINR(todayClosingMetrics.todaysCommissionProfit)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3">
                    <div className="text-emerald-800 font-semibold">Today&apos;s Commission Profit</div>
                    <div className="font-mono text-base font-bold text-emerald-700 mt-1 tabular-nums">
                      {formatINR(todayClosingMetrics.todaysCommissionProfit)}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      Comm +{formatINR(todayClosingMetrics.todaysCommissionGross)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                    <div className="text-slate-600 font-semibold">Opening 24×7 Apne Assets (Dr.)</div>
                    <div className="font-mono text-base font-bold text-slate-900 mt-1 tabular-nums">
                      {formatINR(todayClosingMetrics.openingAssetsDr)} Dr.
                    </div>
                  </div>
                  <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-3">
                    <div className="text-blue-800 font-semibold">Closing 24×7 Apne Assets (Dr.)</div>
                    <div className="font-mono text-base font-bold text-blue-700 mt-1 tabular-nums">
                      {formatINR(todayClosingMetrics.closingAssetsDr)} Dr.
                    </div>
                    {typeof targetRegisterTotal === 'number' && targetRegisterTotal > 0 && (() => {
                      const regDiff = targetRegisterTotal - todayClosingMetrics.closingAssetsDr;
                      return (
                        <div
                          className={`text-[11px] font-mono font-semibold mt-0.5 ${
                            Math.abs(regDiff) < 1 ? 'text-blue-700' : 'text-amber-800'
                          }`}
                        >
                          Target {formatINR(targetRegisterTotal)} · Diff{' '}
                          {Math.abs(regDiff) < 1 ? '₹0 Match' : formatINR(regDiff, true)}
                        </div>
                      );
                    })()}
                  </div>
                  <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-3">
                    <div className="text-blue-800 font-semibold">Net Asset Change Today</div>
                    <div
                      className={`font-mono text-base font-bold mt-1 tabular-nums ${
                        todayClosingMetrics.netAssetChangeToday >= 0 ? 'text-blue-700' : 'text-rose-700'
                      }`}
                    >
                      {formatINR(todayClosingMetrics.netAssetChangeToday, true)}
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* Note Counter + Night Closing Reconciliation */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <Calculator className="h-5 w-5 text-blue-700" />
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Night Cash Note Counter (गल्ला नोट गिनती)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Enter physical note counts &amp; coins for exact Cash Galla tally
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {DENOMS.map((denom) => {
                  const qty = Number(counts[denom] || 0);
                  return (
                    <div key={denom} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-mono text-sm font-bold text-slate-900">₹{denom}</span>
                        <span className="font-mono text-xs text-slate-500 tabular-nums">
                          = {formatINR(denom * qty)}
                        </span>
                      </div>
                      <input
                        type="number"
                        min="0"
                        value={counts[denom]}
                        onChange={(e) => setCounts({ ...counts, [denom]: e.target.value })}
                        placeholder="Qty"
                        className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-sm font-semibold"
                      />
                    </div>
                  );
                })}

                <div className="col-span-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-bold text-slate-900">Coins / Chillhar (₹)</span>
                  </div>
                  <input
                    type="number"
                    min="0"
                    value={coinsAmount}
                    onChange={(e) => setCoinsAmount(e.target.value)}
                    placeholder="e.g. 9000"
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-sm font-semibold"
                  />
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="border-b border-slate-100 pb-3">
                  <h2 className="text-base font-bold text-slate-900">
                    Night Closing Reconciliation
                  </h2>
                  <p className="text-xs text-slate-500">
                    Verify physical count with 0-impact log or adjust Cash Galla directly
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-600">Physical Cash Counted:</span>
                    <span className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                      {formatINR(physicalTotal)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-600">Cash in Hand (Cash Galla Dr.):</span>
                    <span className="font-mono font-semibold text-slate-800 tabular-nums">
                      {formatINR(cashInHandDr)} Dr.
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-200 pt-2.5 text-sm">
                    <span className="font-semibold text-slate-700">Difference / Status:</span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        diff === 0
                          ? 'text-emerald-700'
                          : diff < 0
                          ? 'text-rose-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {diff === 0
                        ? '✓ Exact Match (₹0)'
                        : diff < 0
                        ? `Cash Short (Kam Hai): ${formatINR(diff)}`
                        : `Cash Excess (Zyada Hai): +${formatINR(diff)}`}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 pt-1">Notes: {breakdownText}</div>
                </div>

                {statusMsg && (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{statusMsg}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleVerifyZeroImpact}
                  disabled={saving || !hasNoteInput}
                  className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 disabled:opacity-50"
                >
                  Log 0-Impact DEBIT (Dr.) Closing Verify
                </button>
                <button
                  type="button"
                  onClick={handleAdjustClosing}
                  disabled={saving || !hasNoteInput}
                  className="min-h-[44px] rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  Adjust Cash Galla to Physical Count
                </button>
              </div>
            </section>
          </div>

          {/* Evening Register Total Difference -> Vyapar: Photocopy & Other Reconciliation */}
          {(() => {
            const parsedEveningReg = Number(eveningRegInput.replace(/,/g, '').trim());
            const hasValidRegTotal =
              eveningRegInput.trim() !== '' && Number.isFinite(parsedEveningReg) && parsedEveningReg > 0;
            const regCalcDiff = hasValidRegTotal ? parsedEveningReg - totals.bucket1Assets : null;
            const activeDiff =
              regCalcDiff !== null ? regCalcDiff : hasNoteInput && diff !== 0 ? diff : 0;
            const diffSourceLabel =
              regCalcDiff !== null
                ? 'Evening Register Total − System 24×7 Apne Assets'
                : hasNoteInput && diff !== 0
                ? 'Physical Cash Counter − Cash Galla (Dr.)'
                : 'Manual Evening Difference Entry';

            return (
              <section className="rounded-2xl border-2 border-amber-200 bg-gradient-to-br from-amber-50/60 via-white to-emerald-50/50 p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-amber-100 pb-3">
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900">
                      Evening Register Total Tally → Vyapar: Photocopy &amp; Other
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5">
                      शाम को रजिस्टर / कॉपी टोटल मिलाकर difference निकालें और पूछकर{' '}
                      <strong>Vyapar: Photocopy &amp; Other</strong> (auto-added to 24×7 Assets) में जोड़ें।
                    </p>
                  </div>
                  <span className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
                    Photocopy &amp; Other Live: {formatINR(Math.max(0, totals.vyaparPhotocopyTotal))} Dr.
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Evening Register Total (कॉपी टोटल ₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={eveningRegInput}
                      onChange={(e) => setEveningRegInput(e.target.value)}
                      placeholder="e.g. 742000"
                      className="h-11 w-full rounded-xl border border-amber-300 bg-white px-3 font-mono text-sm font-bold text-slate-900"
                    />
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs">
                    <div className="text-slate-500 font-semibold">Calculated Difference</div>
                    <div
                      className={`font-mono text-lg font-extrabold tabular-nums mt-0.5 ${
                        activeDiff === 0
                          ? 'text-emerald-700'
                          : activeDiff > 0
                          ? 'text-amber-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {regCalcDiff !== null
                        ? `${formatINR(regCalcDiff, true)} (Reg vs Assets)`
                        : hasNoteInput
                        ? `${formatINR(diff, true)} (Cash Counter Diff)`
                        : 'Enter Register Total or Note Count'}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setEveningVyaparPrompt({
                        calculatedDiff: activeDiff,
                        diffSourceLabel,
                        registerTotalEntered: hasValidRegTotal ? parsedEveningReg : null,
                        amountInput:
                          Math.abs(activeDiff) > 0 ? String(Math.round(Math.abs(activeDiff))) : '',
                        reasonInput: 'Photocopy, Stationery & Evening Register Difference',
                      })
                    }
                    className="min-h-[44px] rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-amber-700"
                  >
                    Tally &amp; Ask Amount for Photocopy &amp; Other →
                  </button>
                </div>
              </section>
            );
          })()}

          {eveningVyaparPrompt && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]">
              <div className="w-full max-w-md rounded-2xl border-2 border-amber-200 bg-white p-5 shadow-2xl space-y-4">
                <div className="border-b border-slate-100 pb-3">
                  <div className="text-xs font-extrabold uppercase tracking-wide text-amber-700">
                    Evening Register Difference Confirmation
                  </div>
                  <h3 className="mt-1 text-base font-extrabold text-slate-900">
                    Vyapar: Photocopy &amp; Other में कितना Amount जोड़ें?
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {eveningVyaparPrompt.diffSourceLabel}
                  </p>
                </div>

                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-amber-900">Calculated Difference:</span>
                    <span className="font-mono text-sm font-extrabold text-amber-800 tabular-nums">
                      {formatINR(eveningVyaparPrompt.calculatedDiff, true)}
                    </span>
                  </div>
                  {eveningVyaparPrompt.registerTotalEntered !== null && (
                    <div className="flex items-center justify-between text-[11px] text-slate-600">
                      <span>Register Total Entered:</span>
                      <span className="font-mono font-bold">
                        {formatINR(eveningVyaparPrompt.registerTotalEntered)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      How much amount to post into &quot;Vyapar: Photocopy &amp; Other&quot;? (₹)
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      value={eveningVyaparPrompt.amountInput}
                      onChange={(e) =>
                        setEveningVyaparPrompt({
                          ...eveningVyaparPrompt,
                          amountInput: e.target.value,
                        })
                      }
                      placeholder="Enter amount (₹)"
                      className="h-11 w-full rounded-xl border-2 border-emerald-300 bg-white px-3 font-mono text-base font-extrabold text-emerald-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Reason / Note
                    </label>
                    <input
                      type="text"
                      value={eveningVyaparPrompt.reasonInput}
                      onChange={(e) =>
                        setEveningVyaparPrompt({
                          ...eveningVyaparPrompt,
                          reasonInput: e.target.value,
                        })
                      }
                      className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800"
                    />
                  </div>
                </div>

                {(() => {
                  const postAmt = Math.max(0, Number(eveningVyaparPrompt.amountInput || 0));
                  return (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs space-y-1.5">
                      <div className="font-extrabold text-emerald-900">
                        क्या यह सही है? (Auto-Adds to 24×7 Assets)
                      </div>
                      <div className="flex items-center justify-between text-emerald-800">
                        <span>Vyapar: Photocopy &amp; Other:</span>
                        <span className="font-mono font-bold tabular-nums">
                          {formatINR(totals.vyaparPhotocopyTotal)} →{' '}
                          {formatINR(totals.vyaparPhotocopyTotal + postAmt)} Dr.
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-blue-800">
                        <span>Total 24×7 Apne Assets:</span>
                        <span className="font-mono font-bold tabular-nums">
                          {formatINR(totals.bucket1Assets)} →{' '}
                          {formatINR(totals.bucket1Assets + postAmt)} Dr.
                        </span>
                      </div>
                    </div>
                  );
                })()}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={postingEveningVyapar}
                    onClick={() => setEveningVyaparPrompt(null)}
                    className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={
                      postingEveningVyapar || Number(eveningVyaparPrompt.amountInput || 0) <= 0
                    }
                    onClick={async () => {
                      const amt = Number(eveningVyaparPrompt.amountInput || 0);
                      if (!amt || amt <= 0) return;
                      setPostingEveningVyapar(true);
                      try {
                        await onPostEveningDiffToVyaparPhotocopy({
                          amount: amt,
                          calculatedDiff: eveningVyaparPrompt.calculatedDiff,
                          registerTotalEntered: eveningVyaparPrompt.registerTotalEntered,
                          reason:
                            eveningVyaparPrompt.reasonInput.trim() ||
                            'Evening Register Tally — Photocopy & Other',
                        });
                        setStatusMsg(
                          `Posted ${formatINR(amt)} into Vyapar: Photocopy & Other (Auto-added to 24×7 Apne Assets).`
                        );
                        setEveningVyaparPrompt(null);
                      } catch (err) {
                        setStatusMsg(
                          err instanceof Error ? err.message : 'Failed to post evening difference'
                        );
                      } finally {
                        setPostingEveningVyapar(false);
                      }
                    }}
                    className="min-h-[40px] rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {postingEveningVyapar ? 'Posting...' : 'हाँ, सही है — Post to Photocopy & Assets'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'monthly' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-blue-700" />
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Monthly Performance &amp; Transaction Volume
                </h3>
                <p className="text-xs text-slate-500">
                  Computed live from Supabase shop_transactions (excluding 0-impact verifications)
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-xs text-slate-500">This Month Transactions</div>
              <div className="font-mono text-lg font-bold text-slate-900 mt-1">{currentMonthStats.txCount}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-xs text-slate-500">This Month Volume</div>
              <div className="font-mono text-lg font-bold text-slate-900 mt-1">{formatINR(currentMonthStats.volume)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-xs text-slate-500">Month Commission</div>
              <div className="font-mono text-lg font-bold text-emerald-700 mt-1">+{formatINR(currentMonthStats.totalCommissionEarned)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="text-xs text-slate-500">Month Net Profit</div>
              <div className="font-mono text-lg font-bold text-blue-700 mt-1">{formatINR(currentMonthStats.netShopProfit)}</div>
            </div>
          </div>

          {chartBars.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              Not enough transaction history yet to plot chart.
            </p>
          ) : (
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-3 pt-2 items-end h-56">
              {chartBars.map((bar) => {
                const heightPct = Math.max(8, Math.round((bar.volume / maxBarVolume) * 100));
                return (
                  <div key={bar.label} className="flex flex-col items-center justify-end h-full gap-1.5">
                    <span className="font-mono text-[10px] font-semibold text-slate-600 tabular-nums">
                      {bar.volume >= 100000
                        ? `₹${(bar.volume / 100000).toFixed(1)}L`
                        : `₹${Math.round(bar.volume / 1000)}k`}
                    </span>
                    <div className="w-full max-w-[44px] flex-1 flex items-end">
                      <div
                        className="w-full rounded-t-lg bg-blue-700 transition-all hover:bg-blue-800"
                        style={{ height: `${heightPct}%` }}
                        title={`${bar.label}: Volume ${formatINR(bar.volume)} | Commission ${formatINR(
                          bar.commission
                        )}`}
                      />
                    </div>
                    <span className="text-[11px] font-medium text-slate-600 whitespace-nowrap">
                      {bar.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {subTab === 'ca_itr' && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                CA &amp; ITR P&amp;L / Balance Sheet Audit Pack
              </h2>
              <p className="text-xs text-slate-500">
                Period: {periodLabel} · Ready for Chartered Accountant filing
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => exportCaItrAuditExcel(accounts, periodTransactions, itrSummary)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                Excel Pack
              </button>
              <button
                type="button"
                onClick={() => exportCaItrAuditPdf(accounts, itrSummary)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800"
              >
                <FileText className="h-4 w-4" />
                PDF Audit
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-slate-600">AEPS / DMT / CSC Commission Income</span>
              <span className="font-mono font-bold text-emerald-700 tabular-nums">
                +{formatINR(itrSummary.totalCommissionEarned)}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-slate-600">🏪 Dukan Kharch (Allowable Expense)</span>
              <span className="font-mono font-semibold text-amber-700 tabular-nums">
                -{formatINR(itrSummary.dukanKharchTotal)}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-slate-600">🏦 Loan Byaj / Interest Paid (Sec 36)</span>
              <span className="font-mono font-semibold text-rose-700 tabular-nums">
                -{formatINR(itrSummary.loanInterestPaid)}
              </span>
            </div>
            <div className="flex items-center justify-between bg-slate-50 px-4 py-3">
              <span className="font-bold text-slate-900">Net Estimated Shop Profit</span>
              <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
                {formatINR(itrSummary.netShopProfit)}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-2.5 text-xs text-slate-500">
              <span>Memo: Loan Principal Repaid (Reduces Bucket 3)</span>
              <span className="font-mono tabular-nums">{formatINR(itrSummary.loanPrincipalPaid)}</span>
            </div>
            <div className="flex items-center justify-between px-4 py-2.5 text-xs text-slate-500">
              <span>Memo: 🏠 Ghar Kharch / Personal Drawings</span>
              <span className="font-mono tabular-nums">{formatINR(itrSummary.gharKharchDrawings)}</span>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-blue-100 bg-blue-50/60 p-3 text-xs text-blue-900">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
            <span>
              Tip: Classify DEBIT entries as <strong>Dukan Kharch</strong>, <strong>Loan EMI &amp; Byaj</strong>, or <strong>Ghar Kharch</strong> in Quick Entry for automatic ITR P&amp;L schedules.
            </span>
          </div>
        </section>
      )}
    </div>
  );
};
