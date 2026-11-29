import React, { useEffect, useMemo, useState } from 'react';
import { Pencil, X, Check, Loader2, ArrowRight } from 'lucide-react';
import type { EditTransactionDraft, ShopAccount, ShopTransaction } from '../types/hisab';
import {
  formatINR,
  formatRawBalance,
  getAccountVisualMeta,
  getDisplayBalance,
  getTransactionRawDeltas,
  isSingleAccountDebit,
  isZeroImpactVerification,
} from '../lib/accounting';

interface EditTransactionModalProps {
  transaction: ShopTransaction | null;
  accounts: ShopAccount[];
  loading: boolean;
  onSave: (original: ShopTransaction, draft: EditTransactionDraft) => Promise<void>;
  onCancel: () => void;
}

export const EditTransactionModal: React.FC<EditTransactionModalProps> = ({
  transaction,
  accounts,
  loading,
  onSave,
  onCancel,
}) => {
  const [amount, setAmount] = useState('');
  const [fee, setFee] = useState('0');
  const [fromAccountId, setFromAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [singleDirection, setSingleDirection] = useState<'debit' | 'credit'>('debit');
  const [note, setNote] = useState('');
  const [errMsg, setErrMsg] = useState('');

  useEffect(() => {
    if (!transaction) return;
    setAmount(String(transaction.amount || 0));
    setFee(String(transaction.fee || 0));
    setFromAccountId(transaction.from_account_id);
    setToAccountId(transaction.to_account_id);
    setSingleDirection(isSingleAccountDebit(transaction) ? 'debit' : 'credit');
    setNote(transaction.note || '');
    setErrMsg('');
  }, [transaction]);

  const accMap = useMemo(() => {
    const m: Record<string, ShopAccount> = {};
    for (const a of accounts) m[a.id] = a;
    return m;
  }, [accounts]);

  const isSingleAccount = transaction ? fromAccountId === toAccountId : false;
  const zeroImpact = transaction ? isZeroImpactVerification(transaction) : false;

  const impactPreview = useMemo(() => {
    if (!transaction || zeroImpact) return [];
    const parsedAmt = Math.max(0, Number(amount || 0));
    const parsedFee = Math.max(0, Number(fee || 0));
    const oldDeltas = getTransactionRawDeltas(transaction);

    const nextSource =
      fromAccountId === toAccountId
        ? singleDirection === 'debit'
          ? transaction.source.toLowerCase().includes('debit')
            ? transaction.source
            : 'Direct Debit (Edited)'
          : transaction.source.toLowerCase().includes('debit')
          ? 'Direct Add (Edited)'
          : transaction.source
        : transaction.source;

    const nextNote =
      fromAccountId === toAccountId
        ? singleDirection === 'debit'
          ? note.replace(/^\[Direct Add\]\s*/i, '[Direct Debit] ')
          : note.replace(/^\[Direct Debit\]\s*/i, '[Direct Add] ')
        : note;

    const candidateTx: ShopTransaction = {
      ...transaction,
      amount: parsedAmt,
      fee: parsedFee,
      from_account_id: fromAccountId,
      to_account_id: toAccountId,
      source: nextSource,
      note: nextNote,
    };
    const newDeltas = getTransactionRawDeltas(candidateTx);

    const allIds = new Set([...Object.keys(oldDeltas), ...Object.keys(newDeltas)]);
    const items: Array<{
      accId: string;
      name: string;
      beforeRaw: number;
      afterRaw: number;
      diffRaw: number;
      afterTextClass: string;
    }> = [];

    for (const accId of allIds) {
      const diffRaw = (newDeltas[accId] || 0) - (oldDeltas[accId] || 0);
      const acc = accMap[accId];
      if (!acc || Math.abs(diffRaw) < 0.01) continue;
      const beforeRaw = Number(acc.balance || 0);
      const afterRaw = beforeRaw + diffRaw;
      const afterMeta = getAccountVisualMeta({ ...acc, balance: afterRaw });
      items.push({
        accId,
        name: acc.name,
        beforeRaw,
        afterRaw,
        diffRaw,
        afterTextClass: afterMeta.textClass,
      });
    }
    return items;
  }, [transaction, zeroImpact, amount, fee, fromAccountId, toAccountId, singleDirection, note, accMap]);

  if (!transaction) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmt = Number(amount || 0);
    const parsedFee = Number(fee || 0);
    if (Number.isNaN(parsedAmt) || parsedAmt < 0) {
      setErrMsg('Valid amount (₹) dalein.');
      return;
    }
    if (Number.isNaN(parsedFee) || parsedFee < 0) {
      setErrMsg('Fee negative nahi ho sakti.');
      return;
    }
    setErrMsg('');
    await onSave(transaction, {
      amount: parsedAmt,
      fee: parsedFee,
      fromAccountId,
      toAccountId,
      singleDirection: isSingleAccount ? singleDirection : undefined,
      note: note.trim(),
    });
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
              <Pencil className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Edit Entry #{transaction.id} (Live Balance Recalculation)
              </h3>
              <p className="text-xs text-slate-500">
                Updates both transaction &amp; live Supabase account balances immediately
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {zeroImpact && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-amber-900 font-medium">
              Note: This is a 0-Impact Night Closing Verification row. Editing its note/amount updates the verification log only.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Amount (₹) *</label>
              <input
                type="number"
                min="0"
                step="any"
                required
                autoFocus
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-base font-bold text-slate-900"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Commission / Fee (₹)</label>
              <input
                type="number"
                min="0"
                step="any"
                value={fee}
                onChange={(e) => setFee(e.target.value)}
                className="h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-base font-semibold text-slate-900"
              />
            </div>
          </div>

          {isSingleAccount ? (
            <div className="space-y-3">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Account</label>
                <select
                  value={fromAccountId}
                  onChange={(e) => {
                    setFromAccountId(e.target.value);
                    setToAccountId(e.target.value);
                  }}
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
                >
                  {accounts.map((a) => {
                    const d = getDisplayBalance(a);
                    return (
                      <option key={a.id} value={a.id}>
                        {a.name} ({formatINR(d.absAmount)} {d.side})
                      </option>
                    );
                  })}
                </select>
              </div>

              {!zeroImpact && (
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Entry Side / Type</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setSingleDirection('debit')}
                      className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                        singleDirection === 'debit'
                          ? 'border-blue-700 bg-blue-700 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      − Minus / DEBIT (Dr.)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSingleDirection('credit')}
                      className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                        singleDirection === 'credit'
                          ? 'border-emerald-700 bg-emerald-700 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      + Add / CREDIT (Cr.)
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">From Account (Cr.)</label>
                <select
                  value={fromAccountId}
                  onChange={(e) => setFromAccountId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
                >
                  {accounts.map((a) => {
                    const d = getDisplayBalance(a);
                    return (
                      <option key={a.id} value={a.id}>
                        {a.name} ({formatINR(d.absAmount)} {d.side})
                      </option>
                    );
                  })}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">To Account (Dr.)</label>
                <select
                  value={toAccountId}
                  onChange={(e) => setToAccountId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
                >
                  {accounts.map((a) => {
                    const d = getDisplayBalance(a);
                    return (
                      <option key={a.id} value={a.id}>
                        {a.name} ({formatINR(d.absAmount)} {d.side})
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block font-semibold text-slate-700">Note / Narration</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900"
            />
          </div>

          {/* Live Balance Impact Preview */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
            <div className="font-bold text-slate-800">
              Live Account Balance Impact Preview:
            </div>
            {impactPreview.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                No balance delta change (only note/metadata updated).
              </p>
            ) : (
              <div className="space-y-1.5">
                {impactPreview.map((item) => (
                  <div
                    key={item.accId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2"
                  >
                    <span className="font-semibold text-slate-900">{item.name}</span>
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold">
                      <span className="text-slate-500">{formatRawBalance(item.beforeRaw)}</span>
                      <ArrowRight className="h-3 w-3 text-slate-400" />
                      <span className={`font-bold ${item.afterTextClass}`}>
                        {formatRawBalance(item.afterRaw)}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {errMsg && (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700">
              {errMsg}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            {loading ? 'Updating Live Balances...' : 'Save & Recalculate Balances'}
          </button>
        </div>
      </form>
    </div>
  );
};
