import React, { useMemo } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, Loader2, Sparkles, X } from 'lucide-react';
import type {
  BulkPortalActionMode,
  BulkPortalUpdateItem,
  BulkPortalUpdateMeta,
  ShopAccount,
} from '../types/hisab';
import {
  computeBucketTotals,
  formatINR,
  formatRawBalance,
  getAccountVisualMeta,
} from '../lib/accounting';

interface MultiPortalBulkModalProps {
  open: boolean;
  items: BulkPortalUpdateItem[];
  meta: BulkPortalUpdateMeta | null;
  allAccounts: ShopAccount[];
  saving: boolean;
  errorMsg?: string;
  onSwitchActionMode?: (mode: BulkPortalActionMode) => void;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}

export const MultiPortalBulkModal: React.FC<MultiPortalBulkModalProps> = ({
  open,
  items,
  meta,
  allAccounts,
  saving,
  errorMsg,
  onSwitchActionMode,
  onConfirm,
  onCancel,
}) => {
  const impactSummary = useMemo(() => {
    if (!open || items.length === 0) return null;
    const beforeTotals = computeBucketTotals(allAccounts);
    const updatedMap = new Map(items.map((it) => [it.account.id, it.targetRaw]));
    const projectedAccounts = allAccounts.map((a) =>
      updatedMap.has(a.id) ? { ...a, balance: updatedMap.get(a.id)! } : a
    );
    const afterTotals = computeBucketTotals(projectedAccounts);
    return { beforeTotals, afterTotals };
  }, [open, items, allAccounts]);

  if (!open || !meta || items.length === 0) return null;

  const actionLabel =
    meta.actionMode === 'add'
      ? 'DEBIT (Dr.) / Add (+) — Asset Increase (Blue)'
      : meta.actionMode === 'minus'
      ? 'CREDIT (Cr.) / Minus (-) — Asset Decrease'
      : meta.actionMode === 'make_dr'
      ? 'Make Green Debit (Dr.) — Convert Cr. to Blue Asset (Dr.) & Learn Rule'
      : meta.actionMode === 'flip_sign'
      ? 'Flip Dr. ↔ Cr. — Reverse Balance Sign'
      : 'Set / Replace Exact Balance';

  const nonZeroCount = items.filter((i) => Math.abs(i.rawDelta) >= 0.01).length;
  const canToggleCreditDebit =
    Boolean(onSwitchActionMode) &&
    (meta.actionMode === 'add' ||
      meta.actionMode === 'minus' ||
      meta.actionMode === 'make_dr' ||
      meta.actionMode === 'flip_sign');

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-4">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              क्या यह सही है? (Kya ye sahi hai?)
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Confirm Update for <strong>{items.length}</strong> Selected Account
              {items.length > 1 ? 's' : ''} · {actionLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-900"
            aria-label="Close confirmation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Explicit DEBIT vs CREDIT toggle */}
          {canToggleCreditDebit && onSwitchActionMode && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-800">
                <span>Apply DEBIT or CREDIT? (चुनें: Debit या Credit)</span>
                {(meta.actionMode === 'make_dr' || meta.actionMode === 'add') && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                    <Sparkles className="h-3 w-3" />
                    Auto-Remembers Green Debit Rule
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onSwitchActionMode(meta.actionMode === 'minus' ? 'add' : meta.actionMode === 'flip_sign' ? 'make_dr' : meta.actionMode)
                  }
                  className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                    meta.actionMode === 'add' || meta.actionMode === 'make_dr'
                      ? 'border-blue-700 bg-blue-700 text-white'
                      : 'border-blue-200 bg-white text-blue-800 hover:bg-blue-50'
                  }`}
                >
                  🔵 DEBIT (Make Green Debit / +Asset Dr.)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSwitchActionMode(meta.actionMode === 'make_dr' ? 'flip_sign' : 'minus')
                  }
                  className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                    meta.actionMode === 'minus' || meta.actionMode === 'flip_sign'
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-50'
                  }`}
                >
                  🟢 CREDIT (Received / −Asset Cr.)
                </button>
              </div>
            </div>
          )}

          {/* Metadata strip */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-700">
            <span>
              <strong>Date:</strong> <span className="font-mono">{meta.date}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong>Staff:</strong> {meta.staff}
            </span>
            {meta.note && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  <strong>Note:</strong> {meta.note}
                </span>
              </>
            )}
          </div>

          {/* Live Portals Subtotal & 24x7 Assets Impact */}
          {impactSummary && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-blue-200 bg-white p-3">
                <div className="text-[11px] font-semibold text-blue-800">
                  Portals Dr. Subtotal Impact
                </div>
                <div className="mt-1 flex items-center gap-2 font-mono text-sm font-bold tabular-nums">
                  <span className="text-slate-600">
                    {formatINR(impactSummary.beforeTotals.portalTotal)} Dr.
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <span className="text-blue-700">
                    {formatINR(impactSummary.afterTotals.portalTotal)} Dr.
                  </span>
                </div>
                {impactSummary.afterTotals.portalCrTotal > 0 && (
                  <div className="mt-0.5 font-mono text-[11px] font-semibold text-rose-700 tabular-nums">
                    Cr. Portals: {formatINR(impactSummary.afterTotals.portalCrTotal)} Cr.
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3">
                <div className="text-[11px] font-semibold text-blue-800">
                  24×7 Apne Assets Impact
                </div>
                <div className="mt-1 flex items-center gap-2 font-mono text-sm font-bold tabular-nums">
                  <span className="text-slate-600">
                    {formatINR(impactSummary.beforeTotals.bucket1Assets)}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <span className="text-blue-700">
                    {formatINR(impactSummary.afterTotals.bucket1Assets)}
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                  Net Change:{' '}
                  {formatINR(
                    impactSummary.afterTotals.bucket1Assets -
                      impactSummary.beforeTotals.bucket1Assets,
                    true
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Per-Portal Detailed List */}
          <div className="space-y-2">
            <div className="font-bold text-slate-800">
              Account-wise Balance &amp; Transaction Preview:
            </div>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white overflow-hidden">
              {items.map((item) => {
                const curMeta = getAccountVisualMeta(item.account);
                const nextMeta = getAccountVisualMeta({
                  ...item.account,
                  balance: item.targetRaw,
                });
                const noChange = Math.abs(item.rawDelta) < 0.01;
                return (
                  <div
                    key={item.account.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-slate-900 truncate">
                        {item.account.name}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px]">
                        <span
                          className={`rounded border px-1.5 py-0.5 font-bold ${
                            noChange
                              ? 'border-slate-200 bg-slate-100 text-slate-500'
                              : item.rawDelta < 0
                              ? 'border-blue-200 bg-blue-50 text-blue-800'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          }`}
                        >
                          {item.changeDirectionLabel}
                        </span>
                        <span className={`font-semibold ${nextMeta.textClass}`}>
                          {nextMeta.badgeText}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 font-mono text-xs tabular-nums shrink-0">
                      <span className={`font-semibold ${curMeta.textClass}`}>
                        {formatRawBalance(item.currentRaw)}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                      <span className={`text-sm font-extrabold ${nextMeta.textClass}`}>
                        {formatRawBalance(item.targetRaw)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {nonZeroCount === 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-amber-900 font-semibold">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>All selected accounts have ₹0 change. Enter an amount or exact balance first.</span>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-800 font-semibold">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Cancel / Badlein
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={saving || nonZeroCount === 0}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            {saving
              ? 'Updating Supabase...'
              : `Haan, Sahi Hai — Update ${nonZeroCount} Account${nonZeroCount > 1 ? 's' : ''}`}
          </button>
        </div>
      </div>
    </div>
  );
};

