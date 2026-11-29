import React, { useMemo, useState } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import type { ItrClass, PendingScannerConfirm, ShopAccount } from '../types/hisab';
import { formatINR, getDisplayBalance } from '../lib/accounting';

interface UpiPaymentModalProps {
  open: boolean;
  accounts: ShopAccount[];
  onClose: () => void;
  onTriggerConfirm: (confirmData: PendingScannerConfirm) => void;
}

export const UpiPaymentModal: React.FC<UpiPaymentModalProps> = ({
  open,
  accounts,
  onClose,
  onTriggerConfirm,
}) => {
  const defaultFromId = useMemo(
    () =>
      accounts.find((a) => a.name.toLowerCase().includes('upi bank'))?.id ||
      accounts.find((a) => a.name.toLowerCase().includes('sbi bank'))?.id ||
      accounts.find((a) => a.name.toLowerCase().includes('paypoint'))?.id ||
      accounts[0]?.id ||
      '',
    [accounts]
  );

  const [fromAccId, setFromAccId] = useState('');
  const [amount, setAmount] = useState('');
  const [toKhataId, setToKhataId] = useState('');
  const [itrClass, setItrClass] = useState<ItrClass>('party_other');
  const [note, setNote] = useState('');
  const [errMsg, setErrMsg] = useState('');

  if (!open) return null;

  const effectiveFrom = fromAccId || defaultFromId;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(amount || 0);
    if (!amt || amt <= 0) {
      setErrMsg('Please enter a valid positive amount (₹).');
      return;
    }
    setErrMsg('');
    onClose();
    onTriggerConfirm({
      id: `upi_pay_${Date.now()}`,
      flow: 'upi_debit',
      scannerName: 'UPI Payment (Auto Debit)',
      linkedAccountId: effectiveFrom,
      counterpartyAccountId: toKhataId || undefined,
      itrClass,
      amount: amt,
      note: note.trim() || 'UPI Payment Outgoing',
      timestamp: new Date().toISOString(),
    });
    setAmount('');
    setNote('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3 sm:p-5">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-rose-200 bg-rose-50 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-700 text-white">
              <ArrowUpRight className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">UPI Payment (Auto Debit)</h3>
              <p className="text-xs text-slate-600">
                Cr. Selected Account −Amount · Dr. Receiver / Expense / Khata
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-white/80"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5 text-xs">
          <div>
            <label className="mb-1 block font-semibold text-slate-700">
              From Account (Bank / Portal / UPI — Cr. −)
            </label>
            <select
              value={effectiveFrom}
              onChange={(e) => setFromAccId(e.target.value)}
              className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-900"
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
            <label className="mb-1 block font-semibold text-slate-700">Amount (₹)</label>
            <input
              type="number"
              min="1"
              step="any"
              required
              autoFocus
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 1500"
              className="h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-base font-bold text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700">
              To / Receiver / Khata / Category
            </label>
            <select
              value={toKhataId ? `acc:${toKhataId}` : `itr:${itrClass}`}
              onChange={(e) => {
                const val = e.target.value;
                if (val.startsWith('acc:')) {
                  setToKhataId(val.slice(4));
                } else {
                  setToKhataId('');
                  setItrClass(val.slice(4) as ItrClass);
                }
              }}
              className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900"
            >
              <option value="itr:party_other">➖ Party / Receiver / External UPI</option>
              <option value="itr:dukan_kharch">🏪 Dukan Kharch (ITR Expense)</option>
              <option value="itr:ghar_kharch">🏠 Ghar Kharch (Drawings)</option>
              {accounts
                .filter((a) => a.id !== effectiveFrom)
                .map((a) => (
                  <option key={a.id} value={`acc:${a.id}`}>
                    Khata: {a.name}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700">
              To / Note / UTR / Purpose
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Receiver name, bill purpose, or UPI Ref..."
              className="h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900"
            />
          </div>

          {errMsg && <p className="text-xs font-semibold text-rose-700">{errMsg}</p>}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-rose-700 px-5 text-xs font-bold text-white hover:bg-rose-800"
            >
              Review &amp; Confirm (&quot;Kya ye sahi hai?&quot;) →
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
