import React, { useEffect, useState } from 'react';
import { Check, Phone, ShieldCheck, X } from 'lucide-react';
import type { ShopAccount } from '../types/hisab';
import { getAccountVisualMeta, getBaseCategory } from '../lib/accounting';
import { normalizeMobileNumber } from '../lib/accountMetaVault';

interface AccountMobileModalProps {
  account: ShopAccount | null;
  currentMobile: string;
  onClose: () => void;
  onSaveMobile: (account: ShopAccount, nextMobile: string) => Promise<void>;
}

export const AccountMobileModal: React.FC<AccountMobileModalProps> = ({
  account,
  currentMobile,
  onClose,
  onSaveMobile,
}) => {
  const [mobileInput, setMobileInput] = useState('');
  const [step, setStep] = useState<'edit' | 'confirm'>('edit');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (account) {
      setMobileInput(currentMobile || '');
      setStep('edit');
      setError('');
      setSaving(false);
    }
  }, [account?.id, currentMobile]);

  if (!account) return null;

  const visual = getAccountVisualMeta(account);
  const baseCat = getBaseCategory(account.category);
  const trimmed = mobileInput.trim();
  const normalized = trimmed ? normalizeMobileNumber(trimmed) : '';
  const digitsOnly = normalized.replace(/\D/g, '');

  const handleProceedConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (trimmed) {
      if (!digitsOnly || digitsOnly.length < 6 || digitsOnly.length > 15) {
        setError('Please enter a valid mobile number (e.g. 9876543210), or leave blank to remove.');
        return;
      }
    }
    setStep('confirm');
  };

  const handleFinalSave = async () => {
    setSaving(true);
    setError('');
    try {
      await onSaveMobile(account, normalized);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update mobile number');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                <Phone className="h-4 w-4" />
              </span>
              <h3 className="text-base font-extrabold text-slate-900">
                {step === 'confirm'
                  ? 'क्या यह सही है? (Confirm Mobile Update)'
                  : currentMobile
                  ? 'Edit / Update Mobile Number'
                  : 'Add Mobile Number'}
              </h3>
            </div>
            <p className="mt-1 text-xs font-semibold text-slate-600 truncate">
              {account.name} · {baseCat}
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
          <span className="text-slate-600 font-medium">Account Type:</span>
          <span className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${visual.badgeClass}`}>
            {visual.badgeText}
          </span>
        </div>

        {step === 'edit' ? (
          <form onSubmit={handleProceedConfirm} className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs flex items-center justify-between">
              <span className="text-slate-500">Current Saved Mobile:</span>
              <span className="font-mono font-bold text-slate-800">
                {currentMobile ? `📱 ${currentMobile}` : 'Not saved yet'}
              </span>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Mobile Number (10 digits, +91 optional)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="tel"
                  autoFocus
                  value={mobileInput}
                  onChange={(e) => {
                    setMobileInput(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="e.g. 9876543210"
                  className="h-11 flex-1 rounded-xl border border-slate-300 px-3 font-mono text-sm font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                {mobileInput && (
                  <button
                    type="button"
                    onClick={() => setMobileInput('')}
                    className="h-11 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                    title="Clear mobile number"
                  >
                    Clear
                  </button>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                Saves to local storage &amp; syncs across Mobile and PC via Supabase.
              </p>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                {error}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-800"
              >
                <Check className="h-4 w-4" />
                Review &amp; Confirm
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-4 space-y-2.5 text-xs">
              <div className="flex items-center gap-2 font-extrabold text-amber-950 text-sm">
                <ShieldCheck className="h-4 w-4 text-amber-700 shrink-0" />
                <span>क्या यह सही है? (Kya ye sahi hai?)</span>
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-slate-600">Account / Party:</span>
                <span className="font-bold text-slate-900">{account.name}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Previous Mobile:</span>
                <span className="font-mono font-semibold text-slate-600">
                  {currentMobile || 'Not saved'}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-amber-200 pt-2">
                <span className="font-semibold text-slate-700">New Mobile:</span>
                <span className="font-mono text-sm font-extrabold text-blue-800">
                  {normalized ? `📱 ${normalized}` : 'Remove Mobile'}
                </span>
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                {error}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={saving}
                onClick={() => setStep('edit')}
                className="min-h-[40px] rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Back / Edit
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleFinalSave}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                <Check className="h-4 w-4" />
                {saving ? 'Syncing...' : 'Haan, Sahi Hai (Save)'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
