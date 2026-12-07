import React, { useMemo, useState, useEffect } from 'react';
import { Undo2, Trash2, X, AlertTriangle, Loader2, Check } from 'lucide-react';
import type { ShopAccount, ShopTransaction } from '../types/hisab';
import { formatINR, formatRawBalance, getTransactionRawDeltas, isZeroImpactVerification } from '../lib/accounting';

export interface TxActionConfirmRequest {
  mode: 'undo' | 'delete';
  transactions: ShopTransaction[];
  onCompleted?: () => void;
}

interface TxActionConfirmModalProps {
  request: TxActionConfirmRequest | null;
  accounts: ShopAccount[];
  loading: boolean;
  onConfirm: (mode: 'undo' | 'delete', transactions: ShopTransaction[]) => Promise<void>;
  onCancel: () => void;
}

export const TxActionConfirmModal: React.FC<TxActionConfirmModalProps> = ({
  request,
  accounts,
  loading,
  onConfirm,
  onCancel,
}) => {
  const [selectedMode, setSelectedMode] = useState<'undo' | 'delete'>('undo');

  useEffect(() => {
    if (request) {
      setSelectedMode(request.mode);
    }
  }, [request]);

  const accMap = useMemo(() => {
    const m: Record<string, ShopAccount> = {};
    for (const a of accounts) m[a.id] = a;
    return m;
  }, [accounts]);

  const revertSummary = useMemo(() => {
    if (!request) return [];
    const netRevertByAcc: Record<string, number> = {};
    for (const tx of request.transactions) {
      if (isZeroImpactVerification(tx)) continue;
      const deltas = getTransactionRawDeltas(tx);
      for (const [accId, rawDelta] of Object.entries(deltas)) {
        if (!rawDelta) continue;
        netRevertByAcc[accId] = (netRevertByAcc[accId] || 0) - rawDelta;
      }
    }
    return Object.entries(netRevertByAcc)
      .filter(([, rev]) => Math.abs(rev) > 0.01)
      .map(([accId, revRaw]) => {
        const acc = accMap[accId];
        const currentRaw = Number(acc?.balance || 0);
        const afterRaw = currentRaw + revRaw;
        return {
          accId,
          name: acc?.name || accId,
          beforeLabel: formatRawBalance(currentRaw),
          afterLabel: formatRawBalance(afterRaw),
        };
      });
  }, [request, accMap]);

  if (!request) return null;

  const txs = request.transactions;
  const totalAmt = txs.reduce((s, t) => s + Number(t.amount || 0), 0);

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-amber-50/80 px-5 py-4">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-200/80 text-amber-900">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                क्या यह सही है? (Kya ye sahi hai?) — Selected entries delete/undo karein?
              </h3>
              <p className="mt-0.5 text-xs text-slate-600">
                {txs.length} transaction(s) selected · Total {formatINR(totalAmt)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-white"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-5 space-y-4 text-xs">
          {/* Action Toggle: Undo vs Delete Only */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSelectedMode('undo')}
              className={`flex flex-col items-start rounded-xl border p-3 text-left transition-colors ${
                selectedMode === 'undo'
                  ? 'border-amber-600 bg-amber-50 ring-1 ring-amber-600'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                <Undo2 className="h-4 w-4 text-amber-700" />
                ↩️ Undo Selected (Revert Balances)
              </span>
              <span className="mt-1 text-[11px] text-slate-600">
                Reverts Dr./Cr. balances on all affected accounts AND deletes entries.
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSelectedMode('delete')}
              className={`flex flex-col items-start rounded-xl border p-3 text-left transition-colors ${
                selectedMode === 'delete'
                  ? 'border-rose-700 bg-rose-50 ring-1 ring-rose-700'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                <Trash2 className="h-4 w-4 text-rose-700" />
                🗑️ Delete Selected (Log Only)
              </span>
              <span className="mt-1 text-[11px] text-slate-600">
                Removes entry rows only. Keeps current account balances untouched.
              </span>
            </button>
          </div>

          {selectedMode === 'undo' && revertSummary.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 space-y-1.5">
              <div className="font-bold text-amber-950">
                Account Balance Revert Preview ({revertSummary.length} accounts):
              </div>
              <div className="space-y-1 max-h-32 overflow-y-auto">
                {revertSummary.map((item) => (
                  <div key={item.accId} className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="font-sans font-semibold text-slate-800 truncate">{item.name}</span>
                    <span className="text-slate-700 shrink-0">
                      {item.beforeLabel} → <strong className="text-blue-800">{item.afterLabel}</strong>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Selected entries preview list */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
            <div className="font-semibold text-slate-700">Selected Entries Preview:</div>
            <div className="divide-y divide-slate-200/70 max-h-40 overflow-y-auto">
              {txs.slice(0, 10).map((tx) => {
                const fromName = accMap[tx.from_account_id]?.name || tx.from_account_id;
                const toName = accMap[tx.to_account_id]?.name || tx.to_account_id;
                return (
                  <div key={tx.id} className="flex items-center justify-between gap-2 py-1.5">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800 truncate">
                        #{tx.id} · {tx.from_account_id === tx.to_account_id ? fromName : `${fromName} → ${toName}`}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{tx.note || tx.source}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-bold text-slate-900">
                        {formatINR(tx.amount)}
                      </div>
                      {tx.fee > 0 && (
                        <div className="font-mono text-[10px] font-semibold text-emerald-700">
                          + Comm {formatINR(tx.fee)}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              {txs.length > 10 && (
                <div className="pt-1.5 text-center text-[11px] font-semibold text-slate-500">
                  + {txs.length - 10} more entries
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            ✕ Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(selectedMode, txs)}
            disabled={loading}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-5 text-xs font-bold text-white disabled:opacity-60 ${
              selectedMode === 'undo' ? 'bg-amber-700 hover:bg-amber-800' : 'bg-rose-700 hover:bg-rose-800'
            }`}
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Processing...
              </>
            ) : (
              <>
                <Check className="h-4 w-4" />
                {selectedMode === 'undo'
                  ? `Haan, Undo ${txs.length} Entry(s)`
                  : `Haan, Delete ${txs.length} Entry(s)`}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
