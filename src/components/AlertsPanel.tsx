import React, { useState, useMemo } from 'react';
import {
  Bell,
  Copy,
  Check,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  Send,
  ArrowRight,
  Zap,
  Volume2,
  BellRing,
  Smartphone,
  QrCode,
} from 'lucide-react';
import type {
  PendingAlert,
  PendingScannerConfirm,
  ShopAccount,
  ShopQrScanner,
  StaffMember,
} from '../types/hisab';
import { SHOP_ID, SUPABASE_ANON_KEY, SUPABASE_URL } from '../lib/supabase';
import {
  extractUtr,
  formatINR,
  getAccountBucket,
  getDisplayBalance,
} from '../lib/accounting';
import { buildConfirmFromAlert, matchScannerForAlert } from '../lib/scanners';

export const DEFAULT_TRUSTED_APPS = [
  'PhonePe',
  'Google Pay',
  'Paytm',
  'SBI Bank SMS',
  'HDFC SMS',
  'Axis SMS',
  'BharatPe',
  'PayPoint / AEPS',
];

interface AlertsPanelProps {
  alerts: PendingAlert[];
  accounts: ShopAccount[];
  scanners: ShopQrScanner[];
  staff: StaffMember;
  autoPostEnabled: boolean;
  onToggleAutoPost: (enabled: boolean) => void;
  trustedApps: string[];
  onToggleTrustedApp: (app: string) => void;
  soundAlertEnabled: boolean;
  onToggleSoundAlert: (enabled: boolean) => void;
  voiceAlertEnabled: boolean;
  onToggleVoiceAlert: (enabled: boolean) => void;
  browserNotifEnabled: boolean;
  onToggleBrowserNotif: (enabled: boolean) => void;
  onOpenScannersModal: () => void;
  onReviewConfirmAlert: (confirmData: PendingScannerConfirm) => void;
  onApproveAlert: (
    alert: PendingAlert,
    fromAccountId: string,
    toAccountId: string,
    mode: 'credit_single' | 'debit_single' | 'transfer'
  ) => Promise<void>;
  onDismissAlert: (alertId: number) => Promise<void>;
  onSettleUdhaar: (
    udhariAccount: ShopAccount,
    receiveToAccountId: string,
    amount: number
  ) => Promise<void>;
}

export const AlertsPanel: React.FC<AlertsPanelProps> = ({
  alerts,
  accounts,
  scanners,
  staff,
  autoPostEnabled,
  onToggleAutoPost,
  trustedApps,
  onToggleTrustedApp,
  soundAlertEnabled,
  onToggleSoundAlert,
  voiceAlertEnabled,
  onToggleVoiceAlert,
  browserNotifEnabled,
  onToggleBrowserNotif,
  onOpenScannersModal,
  onReviewConfirmAlert,
  onApproveAlert,
  onDismissAlert,
  onSettleUdhaar,
}) => {
  const [copiedKey, setCopiedKey] = useState<string>('');
  const [testSmsText, setTestSmsText] = useState(
    'A/c XX1234 credited with Rs. 2,500.00 on 25-11-26 via UPI Ref No 632918472910 - SBI'
  );
  const [testSource, setTestSource] = useState('SBI Bank SMS');
  const [sendingTest, setSendingTest] = useState(false);
  const [testFeedback, setTestFeedback] = useState('');

  const [selectedAccounts, setSelectedAccounts] = useState<
    Record<number, { from: string; to: string; mode: 'credit_single' | 'debit_single' | 'transfer' }>
  >({});
  const [processingId, setProcessingId] = useState<number | null>(null);

  const [settleTargetId, setSettleTargetId] = useState<string>('');
  const [settlingId, setSettlingId] = useState<string | null>(null);

  const webhookUrl = useMemo(() => `${window.location.origin}/api/sms-webhook`, []);
  const supabaseRestUrl = `${SUPABASE_URL}/rest/v1/pending_alerts`;

  const supabaseHeadersText = `apikey: ${SUPABASE_ANON_KEY}\nAuthorization: Bearer ${SUPABASE_ANON_KEY}\nContent-Type: application/json\nPrefer: return=representation`;

  const macroDroidRestJson = JSON.stringify(
    {
      shop_id: SHOP_ID,
      source_app: '{not_app_name}',
      raw_text: '{not_title} {notification}',
      detected_type: 'CREDIT',
      detected_amount: 0,
      status: 'pending',
    },
    null,
    2
  );

  const macroDroidWebhookJson = JSON.stringify(
    {
      raw_text: '{sms_text}',
      source_app: '{sms_from}',
      shop_id: SHOP_ID,
      auto_post: true,
    },
    null,
    2
  );

  const defaultCashId = useMemo(
    () => accounts.find((a) => a.name.toLowerCase().includes('cash galla'))?.id || accounts[0]?.id || '',
    [accounts]
  );

  const defaultUpiId = useMemo(
    () =>
      accounts.find((a) => a.name.toLowerCase().includes('upi bank'))?.id ||
      accounts.find((a) => a.category.toLowerCase().includes('bank'))?.id ||
      defaultCashId,
    [accounts, defaultCashId]
  );

  const udhariAccounts = useMemo(
    () =>
      accounts.filter((a) => {
        const b = getAccountBucket(a);
        const d = getDisplayBalance(a);
        return b === 'bucket2' && d.absAmount > 0;
      }),
    [accounts]
  );

  const pendingAlerts = useMemo(() => alerts.filter((a) => a.status === 'pending'), [alerts]);
  const pastAlerts = useMemo(() => alerts.filter((a) => a.status !== 'pending').slice(0, 15), [alerts]);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 2000);
    } catch {
      // ignore
    }
  };

  const handleSendTestSms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testSmsText.trim()) return;
    setSendingTest(true);
    setTestFeedback('');
    try {
      const res = await fetch('/api/sms-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          raw_text: testSmsText.trim(),
          source_app: testSource.trim() || 'MacroDroid SMS',
          shop_id: SHOP_ID,
          auto_post: autoPostEnabled,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setTestFeedback(`Error: ${json.error || res.statusText}`);
      } else if (json.duplicateBlocked) {
        setTestFeedback(`Duplicate Shield Triggered: ${json.reason}`);
      } else {
        setTestFeedback(
          json.autoPosted
            ? 'Alert captured and Auto-Posted to live ledger!'
            : 'Alert captured in Pending Alerts queue via Supabase Realtime!'
        );
      }
    } catch (err) {
      setTestFeedback(err instanceof Error ? err.message : 'Failed to send test alert');
    } finally {
      setSendingTest(false);
    }
  };

  const getAlertSelection = (alert: PendingAlert) => {
    if (selectedAccounts[alert.id]) return selectedAccounts[alert.id];
    const matchInfo = matchScannerForAlert(alert, scanners, accounts);
    const defaultFrom =
      matchInfo.matchedScanner?.linkedAccountId ||
      alert.suggested_from_account ||
      defaultUpiId;
    const defaultTo =
      matchInfo.matchedScanner?.linkedAccountId ||
      alert.suggested_to_account ||
      defaultUpiId;
    const isDebit = matchInfo.flow === 'upi_debit';
    return {
      from: defaultFrom,
      to: defaultTo,
      mode: (isDebit ? 'credit_single' : 'debit_single') as 'credit_single' | 'debit_single' | 'transfer',
    };
  };

  const handleApprove = async (alert: PendingAlert) => {
    const sel = getAlertSelection(alert);
    if (sel.mode === 'transfer') {
      setProcessingId(alert.id);
      try {
        await onApproveAlert(alert, sel.from, sel.to, sel.mode);
      } finally {
        setProcessingId(null);
      }
      return;
    }

    const baseConfirm = buildConfirmFromAlert(alert, scanners, accounts);
    onReviewConfirmAlert({
      ...baseConfirm,
      flow: sel.mode === 'debit_single' ? 'scanner_credit' : 'upi_debit',
      linkedAccountId: sel.from,
    });
  };

  const handleSettle = async (acc: ShopAccount) => {
    const d = getDisplayBalance(acc);
    if (d.absAmount <= 0) return;
    const destId = settleTargetId || defaultCashId;
    setSettlingId(acc.id);
    try {
      await onSettleUdhaar(acc, destId, d.absAmount);
    } finally {
      setSettlingId(null);
    }
  };

  const CopyBtn = ({ id, text, label = 'Copy' }: { id: string; text: string; label?: string }) => (
    <button
      type="button"
      onClick={() => copyText(id, text)}
      className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
    >
      {copiedKey === id ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
      {copiedKey === id ? 'Copied' : label}
    </button>
  );

  return (
    <div className="space-y-6">
      {/* Top Bar: Live Mobile Auto-Connect & Background Sync + Quick Test Simulator */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                <Bell className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Live Mobile Auto-Connect &amp; Background Sync
                </h2>
                <p className="text-xs text-slate-500">
                  Supabase Realtime active · 12-digit UTR &amp; 3-minute Duplicate Alert Shield enabled
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onToggleAutoPost(!autoPostEnabled)}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                autoPostEnabled
                  ? 'border-emerald-600 bg-emerald-700 text-white'
                  : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Zap className="h-3.5 w-3.5" />
              {autoPostEnabled ? 'Auto-Post: ON' : 'OFF - Review Queue'}
            </button>
          </div>

          {/* Sound / Voice / Browser Notifications */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onToggleSoundAlert(!soundAlertEnabled)}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                soundAlertEnabled
                  ? 'border-blue-600 bg-blue-50 text-blue-800'
                  : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              <Volume2 className="h-3.5 w-3.5" />
              Sound Chime: {soundAlertEnabled ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={() => onToggleVoiceAlert(!voiceAlertEnabled)}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                voiceAlertEnabled
                  ? 'border-blue-600 bg-blue-50 text-blue-800'
                  : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              Hindi Voice Alert: {voiceAlertEnabled ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={() => onToggleBrowserNotif(!browserNotifEnabled)}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                browserNotifEnabled
                  ? 'border-blue-600 bg-blue-50 text-blue-800'
                  : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              <BellRing className="h-3.5 w-3.5" />
              Browser Notifications: {browserNotifEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* Trusted Apps Filter List */}
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-slate-700">
              Trusted Payment &amp; Bank SMS Apps (for Auto-Post &amp; Capture):
            </p>
              <div className="flex flex-wrap gap-1.5">
              {DEFAULT_TRUSTED_APPS.map((app) => {
                const active = trustedApps.includes(app);
                return (
                  <button
                    key={app}
                    type="button"
                    onClick={() => onToggleTrustedApp(app)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {active ? '✓ ' : '+ '}
                    {app}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Attached QR Scanners / UPI IDs Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/40 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-bold text-emerald-900 flex items-center gap-1">
                <QrCode className="h-3.5 w-3.5" />
                Attached Scanners:
              </span>
              {scanners.map((sc) => {
                const acc = accounts.find((a) => a.id === sc.linkedAccountId);
                return (
                  <span
                    key={sc.id}
                    className="rounded-lg border border-emerald-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-800"
                  >
                    {sc.label} → {acc?.name || sc.linkedAccountId}
                  </span>
                );
              })}
            </div>
            <button
              type="button"
              onClick={onOpenScannersModal}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1 text-xs font-bold text-emerald-800 hover:bg-emerald-50 shrink-0"
            >
              <QrCode className="h-3.5 w-3.5" />
              Manage QR Scanners / UPI IDs
            </button>
          </div>
        </div>

        {/* Quick Test Simulator */}
        <form
          onSubmit={handleSendTestSms}
          className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Quick Test Simulator</h3>
            <ShieldCheck className="h-4 w-4 text-emerald-700" />
          </div>
          <input
            type="text"
            value={testSource}
            onChange={(e) => setTestSource(e.target.value)}
            placeholder="Source App (e.g. PhonePe, SBI Bank SMS)"
            className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
          />
          <textarea
            rows={3}
            value={testSmsText}
            onChange={(e) => setTestSmsText(e.target.value)}
            className="w-full rounded-lg border border-slate-300 p-2 text-xs font-mono"
          />
          {testFeedback && (
            <p className="text-xs font-medium text-blue-700">{testFeedback}</p>
          )}
          <button
            type="submit"
            disabled={sendingTest}
            className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            <Send className="h-3.5 w-3.5" />
            {sendingTest ? 'Sending...' : 'Test Webhook & Duplicate Shield'}
          </button>

          <div className="grid grid-cols-2 gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => {
                const digi =
                  scanners.find((s) => s.label.toLowerCase().includes('digikhata')) || scanners[0];
                if (digi) {
                  onReviewConfirmAlert({
                    id: `sim_digi_${Date.now()}`,
                    flow: 'scanner_credit',
                    scannerId: digi.id,
                    scannerName: digi.label,
                    linkedAccountId: digi.linkedAccountId,
                    amount: 500,
                    note: `Received ₹500 on ${digi.label} (${digi.upiId})`,
                    timestamp: new Date().toISOString(),
                  });
                }
              }}
              className="min-h-[34px] rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
            >
              📲 Test Digikhata QR
            </button>
            <button
              type="button"
              onClick={() =>
                onReviewConfirmAlert({
                  id: `sim_upi_out_${Date.now()}`,
                  flow: 'upi_debit',
                  scannerName: 'UPI Transfer (Auto Debit)',
                  linkedAccountId: defaultUpiId,
                  itrClass: 'dukan_kharch',
                  amount: 350,
                  note: 'Paid ₹350 via UPI Transfer to Party / Vendor',
                  timestamp: new Date().toISOString(),
                })
              }
              className="min-h-[34px] rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-800 hover:bg-rose-100"
            >
              📤 Test UPI Debit
            </button>
          </div>
        </form>
      </div>

      {/* Live Queue & Auto-Synced */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-4 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Live Queue &amp; Auto-Synced ({pendingAlerts.length} Pending)
            </h3>
            <p className="text-xs text-slate-500">
              Review detected amount &amp; UTR, pick account, and click Post Entry (Staff: {staff})
            </p>
          </div>
        </div>

        {pendingAlerts.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm font-medium text-slate-700">No pending alerts in queue.</p>
            <p className="text-xs text-slate-500 mt-1">
              New MacroDroid / SMS Forwarder notifications appear here instantly via Supabase Realtime.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {pendingAlerts.map((alert) => {
              const sel = getAlertSelection(alert);
              const utr = extractUtr(alert.raw_text);
              const matchInfo = matchScannerForAlert(alert, scanners, accounts);
              return (
                <div key={alert.id} className="p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 max-w-2xl">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-semibold text-slate-900">{alert.source_app}</span>
                        <span>·</span>
                        <span>{alert.detected_type}</span>
                        {matchInfo.matchedScanner && (
                          <>
                            <span>·</span>
                            <span className="rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 font-semibold text-emerald-800">
                              📲 {matchInfo.matchedScanner.label}
                            </span>
                          </>
                        )}
                        {utr && (
                          <>
                            <span>·</span>
                            <span className="font-mono text-blue-700">UTR: {utr}</span>
                          </>
                        )}
                        <span>·</span>
                        <span>{new Date(alert.created_at).toLocaleString('en-IN')}</span>
                      </div>
                      <p className="font-mono text-xs text-slate-700 bg-slate-50 rounded-lg p-2.5 border border-slate-200">
                        {alert.raw_text}
                      </p>
                    </div>

                    <div className="text-right">
                      <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                        {formatINR(alert.detected_amount)}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center pt-1">
                    <select
                      value={sel.mode}
                      onChange={(e) =>
                        setSelectedAccounts((prev) => ({
                          ...prev,
                          [alert.id]: {
                            ...sel,
                            mode: e.target.value as 'credit_single' | 'debit_single' | 'transfer',
                          },
                        }))
                      }
                      className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
                    >
                      <option value="debit_single">Bank Credit (Dr. +Asset)</option>
                      <option value="credit_single">Bank Debit (Cr. -Asset)</option>
                      <option value="transfer">Transfer (From → To)</option>
                    </select>

                    <select
                      value={sel.from}
                      onChange={(e) =>
                        setSelectedAccounts((prev) => ({
                          ...prev,
                          [alert.id]: { ...sel, from: e.target.value },
                        }))
                      }
                      className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs"
                    >
                      {accounts.map((a) => {
                        const d = getDisplayBalance(a);
                        return (
                          <option key={a.id} value={a.id}>
                            {sel.mode === 'transfer' ? `From: ${a.name}` : a.name} ({formatINR(d.absAmount)} {d.side})
                          </option>
                        );
                      })}
                    </select>

                    {sel.mode === 'transfer' ? (
                      <select
                        value={sel.to}
                        onChange={(e) =>
                          setSelectedAccounts((prev) => ({
                            ...prev,
                            [alert.id]: { ...sel, to: e.target.value },
                          }))
                        }
                        className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs"
                      >
                        {accounts.map((a) => {
                          const d = getDisplayBalance(a);
                          return (
                            <option key={a.id} value={a.id}>
                              To: {a.name} ({formatINR(d.absAmount)} {d.side})
                            </option>
                          );
                        })}
                      </select>
                    ) : (
                      <div className="hidden sm:block text-xs text-slate-500 px-2">
                        Single-account post to selected bank/wallet
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => onDismissAlert(alert.id)}
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                      >
                        <XCircle className="h-4 w-4" />
                        Dismiss
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApprove(alert)}
                        disabled={processingId === alert.id}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        {processingId === alert.id
                          ? 'Posting...'
                          : sel.mode === 'transfer'
                          ? 'Post Entry'
                          : 'Confirm & Post'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 1-Click Udhaar Settlement */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              1-Click Udhaar Settlement (Bucket 2 Receivables)
            </h3>
            <p className="text-xs text-slate-500">
              Clear customer Udhaar when payment arrives in Cash Galla or UPI Bank
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-600">Settle Into:</span>
            <select
              value={settleTargetId || defaultCashId}
              onChange={(e) => setSettleTargetId(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium"
            >
              {accounts
                .filter((a) => getAccountBucket(a) === 'bucket1')
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          </div>
        </div>

        {udhariAccounts.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            All Bucket 2 Udhari accounts currently have ₹0 balance.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {udhariAccounts.map((acc) => {
              const d = getDisplayBalance(acc);
              return (
                <div
                  key={acc.id}
                  className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50/40 p-3.5"
                >
                  <div>
                    <div className="text-sm font-bold text-slate-900">{acc.name}</div>
                    <div className="font-mono text-sm font-bold text-rose-700 tabular-nums">
                      {formatINR(d.absAmount)} {d.side}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSettle(acc)}
                    disabled={settlingId === acc.id}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {settlingId === acc.id ? 'Settling...' : 'Settle'}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 24/7 Background Mobile Setup Guide (Direct Supabase REST) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
          <Smartphone className="h-5 w-5 text-blue-700" />
          <div>
            <h3 className="text-base font-bold text-slate-900">
              24/7 Background Mobile Setup Guide (Direct Supabase REST)
            </h3>
            <p className="text-xs text-slate-500">
              Configure MacroDroid or SMS Forwarder on Android to push PhonePe, GPay &amp; Bank SMS alerts 24×7 even when browser is closed
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800">Supabase URL</span>
              <CopyBtn id="sb_url" text={SUPABASE_URL} />
            </div>
            <code className="block truncate font-mono text-slate-700">{SUPABASE_URL}</code>

            <div className="flex items-center justify-between pt-2 border-t border-slate-200">
              <span className="font-bold text-slate-800">Direct REST Endpoint (POST)</span>
              <CopyBtn id="sb_rest" text={supabaseRestUrl} />
            </div>
            <code className="block truncate font-mono text-slate-700">{supabaseRestUrl}</code>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800">Anon Key</span>
              <CopyBtn id="sb_anon" text={SUPABASE_ANON_KEY} />
            </div>
            <code className="block truncate font-mono text-slate-700">{SUPABASE_ANON_KEY}</code>

            <div className="flex items-center justify-between pt-2 border-t border-slate-200">
              <span className="font-bold text-slate-800">Live Webhook URL (Smart Parser)</span>
              <CopyBtn id="webhook" text={webhookUrl} />
            </div>
            <code className="block truncate font-mono text-slate-700">{webhookUrl}</code>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800">HTTP Headers (Direct Supabase)</span>
              <CopyBtn id="headers" text={supabaseHeadersText} />
            </div>
            <pre className="overflow-x-auto font-mono text-[11px] text-slate-700 whitespace-pre-wrap break-all">
              {supabaseHeadersText}
            </pre>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800">MacroDroid REST JSON Body</span>
              <CopyBtn id="rest_json" text={macroDroidRestJson} />
            </div>
            <pre className="overflow-x-auto font-mono text-[11px] text-slate-700">
              {macroDroidRestJson}
            </pre>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800">Webhook / SMS Forwarder JSON</span>
              <CopyBtn id="wh_json" text={macroDroidWebhookJson} />
            </div>
            <pre className="overflow-x-auto font-mono text-[11px] text-slate-700">
              {macroDroidWebhookJson}
            </pre>
          </div>
        </div>
      </div>

      {pastAlerts.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Recent Auto-Synced &amp; Processed History</h3>
          <div className="divide-y divide-slate-100 text-xs">
            {pastAlerts.map((a) => (
              <div key={a.id} className="flex items-center justify-between py-2 gap-3">
                <span className="truncate text-slate-600">{a.raw_text}</span>
                <span className="font-mono font-semibold text-slate-900 shrink-0">
                  {formatINR(a.detected_amount)} · {a.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
