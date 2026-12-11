import React, { useMemo, useState } from 'react';
import { ArrowRight, Calculator, Check, CheckCircle2 } from 'lucide-react';
import { formatINR } from '../lib/accounting';

interface DashboardEveningTallyCardProps {
  cashGallaDisplay: number;
  assetsTotal: number;
  vyaparPhotocopyTotal: number;
  mainUpiBankLabel: string;
  onPostEveningDiffToVyaparPhotocopy: (payload: {
    amount: number;
    calculatedDiff: number;
    registerTotalEntered: number | null;
    reason: string;
  }) => Promise<void>;
  onOpenFullClosing: () => void;
  compact?: boolean;
}

export const DashboardEveningTallyCard: React.FC<DashboardEveningTallyCardProps> = ({
  cashGallaDisplay,
  assetsTotal,
  vyaparPhotocopyTotal,
  mainUpiBankLabel,
  onPostEveningDiffToVyaparPhotocopy,
  onOpenFullClosing,
  compact = false,
}) => {
  const [tallyBasis, setTallyBasis] = useState<'cash_galla' | 'register_assets'>('cash_galla');
  const [countedText, setCountedText] = useState('');
  const [postAmountText, setPostAmountText] = useState('');
  const [customEdited, setCustomEdited] = useState(false);
  const [reasonText, setReasonText] = useState(
    'Photocopy, Stationery & Evening Register Tally'
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [posting, setPosting] = useState(false);
  const [feedback, setFeedback] = useState('');

  const bookBaseline = tallyBasis === 'cash_galla' ? cashGallaDisplay : assetsTotal;

  const parsedCounted = useMemo(() => {
    const cleaned = countedText.replace(/,/g, '').trim();
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }, [countedText]);

  const calculatedDiff = useMemo(() => {
    if (parsedCounted === null) return 0;
    return parsedCounted - bookBaseline;
  }, [parsedCounted, bookBaseline]);

  const effectivePostAmount = useMemo(() => {
    if (customEdited) {
      return Math.max(0, Number(postAmountText.replace(/,/g, '').trim() || 0));
    }
    const explicit = Number(postAmountText.replace(/,/g, '').trim() || 0);
    if (explicit > 0) return explicit;
    return parsedCounted !== null ? Math.abs(calculatedDiff) : 0;
  }, [customEdited, postAmountText, parsedCounted, calculatedDiff]);

  const handleCountedChange = (val: string) => {
    setCountedText(val);
    setFeedback('');
    const num = Number(val.replace(/,/g, '').trim());
    if (!customEdited) {
      if (val.trim() !== '' && Number.isFinite(num) && num >= 0) {
        const diffVal = Math.abs(num - bookBaseline);
        setPostAmountText(diffVal > 0 ? String(Math.round(diffVal)) : '');
      } else {
        setPostAmountText('');
      }
    }
  };

  const applyPresetAmount = (amt: number | 'full' | 'custom') => {
    setFeedback('');
    if (amt === 'full') {
      const full = Math.round(Math.abs(calculatedDiff));
      setCustomEdited(false);
      setPostAmountText(full > 0 ? String(full) : '');
    } else if (amt === 'custom') {
      setCustomEdited(true);
      setPostAmountText('');
    } else {
      setCustomEdited(true);
      setPostAmountText(String(amt));
    }
  };

  const handleConfirmAndPost = async () => {
    if (!effectivePostAmount || effectivePostAmount <= 0) return;
    setPosting(true);
    try {
      await onPostEveningDiffToVyaparPhotocopy({
        amount: effectivePostAmount,
        calculatedDiff,
        registerTotalEntered:
          tallyBasis === 'register_assets' && parsedCounted !== null ? parsedCounted : null,
        reason: reasonText.trim() || 'Photocopy & Other — Evening Tally',
      });
      setFeedback(
        `Posted ${formatINR(effectivePostAmount)} into Vyapar: Photocopy & Other (Auto-added to 24×7 Assets).`
      );
      setConfirmOpen(false);
      setPostAmountText('');
      setCustomEdited(false);
    } finally {
      setPosting(false);
    }
  };

  const diffStatusBadge =
    parsedCounted === null ? (
      <span className="rounded-lg border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-600">
        Enter physical / register count
      </span>
    ) : calculatedDiff === 0 ? (
      <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-700">
        ₹0 Exact Match
      </span>
    ) : calculatedDiff > 0 ? (
      <span className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-0.5 font-mono text-[11px] font-extrabold text-amber-800">
        {formatINR(calculatedDiff)} Surplus (ज़्यादा)
      </span>
    ) : (
      <span className="rounded-lg border border-rose-300 bg-rose-50 px-2 py-0.5 font-mono text-[11px] font-extrabold text-rose-800">
        {formatINR(Math.abs(calculatedDiff))} Short (कम)
      </span>
    );

  return (
    <section
      className={`rounded-2xl border border-slate-200/90 bg-white/95 shadow-xs ${
        compact ? 'p-3 space-y-2.5' : 'p-5 space-y-4'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div className="min-w-0">
          <h2
            className={`font-display font-extrabold text-slate-900 ${
              compact ? 'text-xs' : 'text-base'
            }`}
          >
            Evening Register Total Reconciliation &amp; Cash Tally{' '}
            <span className="font-semibold text-slate-500">(शाम का हिसाब मिलान)</span>
          </h2>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[10px] font-bold">
            <button
              type="button"
              onClick={() => {
                setTallyBasis('cash_galla');
                setCustomEdited(false);
              }}
              className={`rounded-md px-2 py-1 transition-colors ${
                tallyBasis === 'cash_galla'
                  ? 'bg-white text-blue-800 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Cash Galla Tally
            </button>
            <button
              type="button"
              onClick={() => {
                setTallyBasis('register_assets');
                setCustomEdited(false);
              }}
              className={`rounded-md px-2 py-1 transition-colors ${
                tallyBasis === 'register_assets'
                  ? 'bg-white text-blue-800 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Full Register Total
            </button>
          </div>
          {!compact && (
            <button
              type="button"
              onClick={onOpenFullClosing}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-800 hover:bg-blue-100"
            >
              <Calculator className="h-3.5 w-3.5" />
              Note Counter
            </button>
          )}
        </div>
      </div>

      <div className={compact ? 'space-y-2.5' : 'grid grid-cols-1 lg:grid-cols-2 gap-5 items-start'}>
        {/* Left: Book vs Physical / Register Input + Calculated Difference */}
        <div className="rounded-xl border border-slate-200/80 bg-slate-50/75 p-3 space-y-2">
          <div className="text-[11px] font-extrabold text-slate-800">
            Calculated {tallyBasis === 'cash_galla' ? 'Cash Tally' : 'Register'} Difference
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600 font-medium">
                {tallyBasis === 'cash_galla' ? 'Book Cash Galla (Dr.):' : 'System 24×7 Assets (Dr.):'}
              </span>
              <span className="font-mono font-extrabold text-slate-900 tabular-nums">
                {formatINR(bookBaseline)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={compact ? 'dash_counted_mobile' : 'dash_counted_pc'}
                className="text-slate-600 font-medium whitespace-nowrap"
              >
                {tallyBasis === 'cash_galla'
                  ? 'Physical Cash Counted (₹):'
                  : 'Evening Register Total (₹):'}
              </label>
              <input
                id={compact ? 'dash_counted_mobile' : 'dash_counted_pc'}
                type="number"
                min="0"
                step="any"
                value={countedText}
                onChange={(e) => handleCountedChange(e.target.value)}
                placeholder={String(Math.round(bookBaseline))}
                className="h-8 w-32 rounded-lg border border-slate-300 bg-white px-2 text-right font-mono text-xs font-extrabold text-slate-900"
              />
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-1.5">
              <span className="font-bold text-slate-700">Calculated Difference:</span>
              {diffStatusBadge}
            </div>
          </div>
        </div>

        {/* Right: Ask how much to post into Vyapar: Photocopy & Other */}
        <div className="space-y-2">
          <div>
            <div className="text-xs font-extrabold text-slate-900">
              How much to post into &apos;Vyapar: Photocopy &amp; Other&apos;?
            </div>
            <div className="text-[11px] text-slate-500">
              फोटोकॉपी व अन्य व्यापार में कितना जमा करना है? (Photocopy Live:{' '}
              <strong className="font-mono text-emerald-700">
                {formatINR(Math.max(0, vyaparPhotocopyTotal))} Dr.
              </strong>
              )
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative flex-1 min-w-[110px]">
              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-slate-500">
                ₹
              </span>
              <input
                type="number"
                min="1"
                step="any"
                value={postAmountText}
                onChange={(e) => {
                  setCustomEdited(true);
                  setPostAmountText(e.target.value);
                  setFeedback('');
                }}
                placeholder="Amount"
                className="h-9 w-full rounded-lg border border-amber-300 bg-white pl-6 pr-2.5 font-mono text-sm font-extrabold text-slate-900"
              />
            </div>
            {parsedCounted !== null && Math.abs(calculatedDiff) > 0 && (
              <button
                type="button"
                onClick={() => applyPresetAmount('full')}
                className="h-9 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
              >
                {formatINR(Math.abs(calculatedDiff))} (Full Diff)
              </button>
            )}
            <button
              type="button"
              onClick={() => applyPresetAmount(500)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              ₹500
            </button>
            <button
              type="button"
              onClick={() => applyPresetAmount(300)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              ₹300
            </button>
            <button
              type="button"
              onClick={() => applyPresetAmount('custom')}
              className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Custom
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <button
              type="button"
              disabled={!effectivePostAmount || effectivePostAmount <= 0}
              onClick={() => setConfirmOpen(true)}
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-500 via-orange-600 to-amber-600 px-4 py-2 text-xs font-extrabold text-white shadow-xs hover:opacity-95 disabled:opacity-45"
            >
              <span>
                Confirm &amp; Post{' '}
                {effectivePostAmount > 0 ? formatINR(effectivePostAmount) : 'Amount'} to Vyapar:
                Photocopy &amp; Other (&apos;क्या यह सही है?&apos;)
              </span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </button>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 whitespace-nowrap">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              Auto-add into Apne Assets
            </span>
          </div>

          {feedback && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-800">
              {feedback}
            </div>
          )}
        </div>
      </div>

      {/* Live Settlement Footer Line */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] font-semibold text-slate-700 tabular-nums">
        <span className="inline-flex items-center gap-1.5">
          <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
          <span>
            Live Settlement Status: {mainUpiBankLabel} • Cash Galla ({formatINR(cashGallaDisplay)} Dr.)
          </span>
        </span>
      </div>

      {/* "क्या यह सही है?" Confirmation Modal */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-2xl border-2 border-amber-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <div className="text-xs font-extrabold uppercase tracking-wide text-amber-700">
                Evening Tally Confirmation
              </div>
              <h3 className="mt-1 text-base font-extrabold text-slate-900">
                क्या यह सही है? — Post to Vyapar: Photocopy &amp; Other
              </h3>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2">
                <span className="font-semibold text-amber-900">Amount to Post:</span>
                <span className="font-mono text-base font-extrabold text-amber-800 tabular-nums">
                  {formatINR(effectivePostAmount)}
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Reason / Note
                </label>
                <input
                  type="text"
                  value={reasonText}
                  onChange={(e) => setReasonText(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800"
                />
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-1">
                <div className="font-extrabold text-emerald-900">
                  Live Auto-Add Preview (24×7 Assets):
                </div>
                <div className="flex items-center justify-between text-emerald-800">
                  <span>Vyapar: Photocopy &amp; Other:</span>
                  <span className="font-mono font-bold tabular-nums">
                    {formatINR(vyaparPhotocopyTotal)} →{' '}
                    {formatINR(vyaparPhotocopyTotal + effectivePostAmount)} Dr.
                  </span>
                </div>
                <div className="flex items-center justify-between text-blue-800">
                  <span>Total 24×7 Apne Assets:</span>
                  <span className="font-mono font-bold tabular-nums">
                    {formatINR(assetsTotal)} →{' '}
                    {formatINR(assetsTotal + effectivePostAmount)} Dr.
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={posting}
                onClick={() => setConfirmOpen(false)}
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={posting}
                onClick={handleConfirmAndPost}
                className="min-h-[40px] rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {posting ? 'Posting...' : 'हाँ, सही है — Confirm & Post'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
