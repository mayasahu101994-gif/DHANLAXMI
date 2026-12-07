import React from 'react';
import { Loader2, Redo2, ShieldCheck, Undo2, X } from 'lucide-react';
import type { BucketUndoRedoAction } from '../types/hisab';
import { formatRawBalance } from '../lib/accounting';

export interface PendingUndoRedoRequest {
  direction: 'undo' | 'redo';
  action: BucketUndoRedoAction;
  scopeLabel?: string;
}

interface UndoRedoConfirmModalProps {
  request: PendingUndoRedoRequest | null;
  loading: boolean;
  onConfirm: () => Promise<void> | void;
  onCancel: () => void;
}

const BUCKET_BADGE_LABELS: Record<'bucket1' | 'bucket2' | 'bucket3', string> = {
  bucket1: '🔵 Assets',
  bucket2: '🔴 Udhari',
  bucket3: '🟢 Loan / Dena',
};

export const UndoRedoConfirmModal: React.FC<UndoRedoConfirmModalProps> = ({
  request,
  loading,
  onConfirm,
  onCancel,
}) => {
  if (!request) return null;

  const isUndo = request.direction === 'undo';
  const { action } = request;
  const createdOrDeletedCount = action.accountChanges.filter((c) =>
    isUndo ? !c.existedBefore && c.existedAfter : c.existedAfter && !c.existedBefore
  ).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div
          className={`flex items-start justify-between gap-3 border-b px-5 py-4 ${
            isUndo ? 'border-amber-200 bg-amber-50/80' : 'border-indigo-200 bg-indigo-50/80'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                isUndo ? 'bg-amber-600 text-white' : 'bg-indigo-600 text-white'
              }`}
            >
              {isUndo ? <Undo2 className="h-4 w-4" /> : <Redo2 className="h-4 w-4" />}
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                क्या यह सही है? (Kya ye sahi hai?)
              </h3>
              <p className="text-xs font-semibold text-slate-700 mt-0.5">
                {action.isBatchImport && isUndo
                  ? `Undo Entire Import / Batch: "${action.label}"`
                  : isUndo
                  ? `${request.scopeLabel ? `${request.scopeLabel} · ` : ''}Undo "${action.label}"`
                  : `${request.scopeLabel ? `${request.scopeLabel} · ` : ''}Redo "${action.label}"`}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="rounded-lg p-1 text-slate-500 hover:bg-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {action.buckets.map((b) => (
              <span
                key={b}
                className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-800"
              >
                {BUCKET_BADGE_LABELS[b]}
              </span>
            ))}
            {action.isBatchImport && (
              <span className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                Full Rozamel / Scan Batch
              </span>
            )}
          </div>

          <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 divide-y divide-slate-200">
            {action.accountChanges.map((ch) => {
              const fromBal = isUndo ? ch.afterRaw : ch.beforeRaw;
              const toBal = isUndo ? ch.beforeRaw : ch.afterRaw;
              const willDeleteCreated = isUndo && !ch.existedBefore && ch.existedAfter;
              const willRecreate = !isUndo && !ch.existedBefore && ch.existedAfter;
              return (
                <div key={ch.accountId} className="flex items-center justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">{ch.accountName}</div>
                    {willDeleteCreated && (
                      <div className="text-[10px] font-bold text-rose-700">
                        New account from batch — will be removed cleanly
                      </div>
                    )}
                    {willRecreate && (
                      <div className="text-[10px] font-bold text-emerald-700">
                        Will be re-created with batch balance
                      </div>
                    )}
                  </div>
                  <div className="text-right font-mono font-bold shrink-0">
                    <span className="text-slate-500">{formatRawBalance(fromBal)}</span>
                    <span className="mx-1.5 text-slate-400">→</span>
                    <span className={isUndo ? 'text-amber-800' : 'text-indigo-700'}>
                      {willDeleteCreated ? 'Removed' : formatRawBalance(toBal)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-1 text-[11px] text-slate-700">
            <div className="flex items-center gap-1.5 font-bold text-slate-900">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
              Supabase &amp; Local Sync Impact
            </div>
            <p>
              {isUndo
                ? `${action.accountChanges.length} account(s) reverted${
                    createdOrDeletedCount > 0 ? ` (${createdOrDeletedCount} newly added batch account removed)` : ''
                  } and ${action.txIds.length} transaction row(s) removed from Supabase.`
                : `${action.accountChanges.length} account(s) re-applied and ${action.txSnapshots.length} transaction row(s) restored cleanly in Supabase.`}
            </p>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-50 ${
              isUndo ? 'bg-amber-600 hover:bg-amber-700' : 'bg-indigo-700 hover:bg-indigo-800'
            }`}
          >
            {loading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {isUndo ? 'Undoing...' : 'Redoing...'}
              </>
            ) : isUndo ? (
              <>
                <Undo2 className="h-3.5 w-3.5" />
                {action.isBatchImport ? 'Haan, Undo Entire Batch' : 'Haan, Undo Karein'}
              </>
            ) : (
              <>
                <Redo2 className="h-3.5 w-3.5" />
                Haan, Redo Karein
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
