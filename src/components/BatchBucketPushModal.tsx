import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Loader2, ShieldCheck, X } from 'lucide-react';
import type {
  BatchBucketPushEntryItem,
  BatchBucketPushPayload,
  BucketType,
  ShopAccount,
} from '../types/hisab';
import {
  formatINR,
  formatRawBalance,
  getAccountBucket,
  getSpecialKhataKind,
} from '../lib/accounting';
import { findMatchingAccount } from '../lib/khatabookReconcile';

export interface BatchBucketPushModalRequest {
  targetBucket: BucketType;
  sourceOrigin: 'khatabook' | 'scanner' | 'ledger';
  title: string;
  items: BatchBucketPushEntryItem[];
}

interface BatchBucketPushModalProps {
  request: BatchBucketPushModalRequest | null;
  accounts: ShopAccount[];
  submitting: boolean;
  onConfirm: (payload: BatchBucketPushPayload) => Promise<void> | void;
  onClose: () => void;
}

const BUCKET_META: Record<
  BucketType,
  {
    title: string;
    badgeClass: string;
    btnClass: string;
    hint: string;
  }
> = {
  bucket1: {
    title: '🔵 Push Selected → 24×7 Apne Assets',
    badgeClass: 'border-blue-200 bg-blue-50 text-blue-900',
    btnClass: 'bg-blue-700 hover:bg-blue-800',
    hint: 'Selected entries Cash / Bank / Portal (Assets) me post hongi.',
  },
  bucket2: {
    title: '🔴 Push Selected → Udhari (Market)',
    badgeClass: 'border-rose-200 bg-rose-50 text-rose-900',
    btnClass: 'bg-rose-700 hover:bg-rose-800',
    hint: 'Selected entries Udhari (Market Len-Den) khate me post hongi.',
  },
  bucket3: {
    title: '🟢 Push Selected → Finance & Loans (Dena)',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    btnClass: 'bg-emerald-700 hover:bg-emerald-800',
    hint: 'Selected entries Finance / Loan / Dena khate me post hongi.',
  },
};

export const BatchBucketPushModal: React.FC<BatchBucketPushModalProps> = ({
  request,
  accounts,
  submitting,
  onConfirm,
  onClose,
}) => {
  const [targetAccountId, setTargetAccountId] = useState<string>('__create_new__');
  const [newAccountName, setNewAccountName] = useState<string>('');

  const bucketAccounts = useMemo(() => {
    if (!request) return [];
    const sameBucket = accounts.filter(
      (a) => getSpecialKhataKind(a) === null && getAccountBucket(a) === request.targetBucket
    );
    const otherBucket = accounts.filter(
      (a) => getSpecialKhataKind(a) === null && getAccountBucket(a) !== request.targetBucket
    );
    return [...sameBucket, ...otherBucket];
  }, [accounts, request]);

  useEffect(() => {
    if (!request) return;
    const distinctParties = Array.from(
      new Set(request.items.map((i) => i.partyName.trim()).filter(Boolean))
    );
    const primaryParty =
      distinctParties.length === 1
        ? distinctParties[0]
        : distinctParties[0] || 'Merged Batch Account';
    setNewAccountName(primaryParty);

    const sameBucketPool = accounts.filter(
      (a) => getSpecialKhataKind(a) === null && getAccountBucket(a) === request.targetBucket
    );
    const match =
      sameBucketPool.find((a) => a.name.trim().toLowerCase() === primaryParty.toLowerCase()) ||
      findMatchingAccount(primaryParty, sameBucketPool);
    if (match) {
      setTargetAccountId(match.id);
    } else {
      setTargetAccountId('__create_new__');
    }
  }, [request, accounts]);

  if (!request) return null;

  const meta = BUCKET_META[request.targetBucket];
  const selectedAccount =
    targetAccountId !== '__create_new__'
      ? accounts.find((a) => a.id === targetAccountId) || null
      : null;

  const totalDiya = request.items
    .filter((i) => i.direction === 'diya')
    .reduce((s, i) => s + Number(i.amount || 0), 0);
  const totalMila = request.items
    .filter((i) => i.direction === 'mila')
    .reduce((s, i) => s + Number(i.amount || 0), 0);

  // Raw Tally delta: Diya = -amount (Dr.), Mila = +amount (Cr.)
  const netRawDelta = totalMila - totalDiya;
  const beforeRaw = selectedAccount ? Number(selectedAccount.balance || 0) : 0;
  const afterRaw = beforeRaw + netRawDelta;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className={`flex items-start justify-between gap-3 border-b px-5 py-4 ${meta.badgeClass}`}>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider">
              क्या यह सही है? (Kya ye sahi hai?) — Batch Bucket Push
            </p>
            <h3 className="text-base font-extrabold mt-0.5">{meta.title}</h3>
            <p className="text-xs opacity-90 mt-0.5">{meta.hint}</p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-1 hover:bg-white/70"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
            <div className="flex justify-between gap-2">
              <span className="text-slate-600">Selected Entries:</span>
              <span className="font-bold text-slate-900">
                {request.items.length} entries ({request.title})
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-600">Total Diya (Dr.) / Mila (Cr.):</span>
              <span className="font-mono font-bold text-slate-900">
                Diya {formatINR(totalDiya)} · Mila {formatINR(totalMila)}
              </span>
            </div>
            <div className="flex justify-between gap-2 border-t border-slate-200 pt-1.5">
              <span className="text-slate-600">Net Batch Impact:</span>
              <span className="font-mono font-bold text-indigo-700">
                {formatINR(Math.abs(netRawDelta))} {netRawDelta <= 0 ? 'Dr.' : 'Cr.'}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block font-bold text-slate-800">
              1 Target Account Choose Karein ({request.targetBucket === 'bucket1' ? 'Assets' : request.targetBucket === 'bucket3' ? 'Loan / Dena' : 'Udhari'}):
            </label>
            <select
              value={targetAccountId}
              onChange={(e) => setTargetAccountId(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-900"
            >
              <option value="__create_new__">
                + Create 1 New Single Account ({newAccountName.trim() || 'New Account'})
              </option>
              {bucketAccounts.map((acc) => {
                const b = getAccountBucket(acc);
                const tag = b === 'bucket1' ? 'Assets' : b === 'bucket3' ? 'Loan' : 'Udhari';
                return (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} [{tag}] · {formatRawBalance(acc.balance)}
                  </option>
                );
              })}
            </select>

            {targetAccountId === '__create_new__' && (
              <input
                type="text"
                value={newAccountName}
                onChange={(e) => setNewAccountName(e.target.value)}
                placeholder="Type 1 target account name..."
                className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-900"
              />
            )}
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-1">
            <div className="flex items-center gap-1.5 font-bold text-amber-950">
              <ShieldCheck className="h-3.5 w-3.5 text-amber-700" />
              Resulting Balance Preview (1 Target Account Only)
            </div>
            <div className="flex justify-between font-mono font-bold text-slate-900">
              <span>{selectedAccount ? selectedAccount.name : newAccountName.trim() || 'New Account'}:</span>
              <span>
                {formatRawBalance(beforeRaw)} → {formatRawBalance(afterRaw)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={
              submitting ||
              request.items.length === 0 ||
              (targetAccountId === '__create_new__' && !newAccountName.trim())
            }
            onClick={() =>
              onConfirm({
                targetBucket: request.targetBucket,
                targetAccountId,
                createNewAccountName:
                  targetAccountId === '__create_new__' ? newAccountName.trim() : undefined,
                items: request.items,
                sourceOrigin: request.sourceOrigin,
              })
            }
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-50 ${meta.btnClass}`}
          >
            {submitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Pushing...
              </>
            ) : (
              <>
                <ArrowUpRight className="h-3.5 w-3.5" />
                Haan, Push {request.items.length} Entries
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
