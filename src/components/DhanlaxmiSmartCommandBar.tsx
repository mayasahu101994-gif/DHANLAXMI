import React, { useMemo, useRef, useState } from 'react';
import {
  BellRing,
  CalendarClock,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Send,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import type { MonthlyEmiSchedule, ShopAccount } from '../types/hisab';
import { formatINR, formatRawBalance, getAccountBucket, getBaseCategory, getSpecialKhataKind } from '../lib/accounting';
import {
  addDaysToLocalDate,
  formatReadableDate,
  getLocalDateKey,
} from '../lib/remindersAndEmiVault';
import {
  parseDhanlaxmiSmartCommand,
  type ParsedSmartCommand,
  type SmartCommandIntentKind,
} from '../lib/smartCommandParser';
import { callGeminiExtract, getStoredGeminiApiKey } from '../lib/geminiClient';

export interface SmartCommandConfirmExecution {
  intentKind: SmartCommandIntentKind;
  partyName: string;
  emiTitle: string;
  mobile: string;
  amount: number;
  reminderDate: string;
  hasReminderRequest: boolean;
  autoWhatsAppEnabled: boolean;
  sourceAccountId: string;
  matchedTargetAccountId?: string;
  matchedEmiScheduleId?: string;
  note: string;
}

interface DhanlaxmiSmartCommandBarProps {
  accounts: ShopAccount[];
  emiSchedules: MonthlyEmiSchedule[];
  accountMobiles: Record<string, string>;
  contextHint?: 'dashboard' | 'udhari' | 'emi';
  compact?: boolean;
  onExecuteSmartCommand: (payload: SmartCommandConfirmExecution) => Promise<void>;
}

const EXAMPLE_COMMANDS: Record<'dashboard' | 'udhari' | 'emi', string[]> = {
  dashboard: [
    'Dhanlaxmi AI Ramesh ke 500 udhari likho aur kal ki date ka reminder bhi add kar do',
    'Monthly EMI 4500 kal ki date ka reminder lagao',
  ],
  udhari: [
    'Dhanlaxmi AI Ramesh ke 500 udhari likho aur kal ki date ka reminder bhi add kar do',
    'Suresh ne 800 udhari wapis diye Cash Galla me',
  ],
  emi: [
    'Monthly EMI 4500 kal ki date ka reminder lagao',
    'Bajaj Finserv EMI 3200 SBI Bank UPI se jama karo',
  ],
};

export const DhanlaxmiSmartCommandBar: React.FC<DhanlaxmiSmartCommandBarProps> = ({
  accounts,
  emiSchedules,
  accountMobiles,
  contextHint = 'dashboard',
  compact = false,
  onExecuteSmartCommand,
}) => {
  const [commandText, setCommandText] = useState('');
  const [listening, setListening] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Confirmation modal draft state
  const [confirmDraft, setConfirmDraft] = useState<{
    parsed: ParsedSmartCommand;
    intentKind: SmartCommandIntentKind;
    partyName: string;
    emiTitle: string;
    mobile: string;
    amountText: string;
    reminderDate: string;
    hasReminder: boolean;
    autoWhatsApp: boolean;
    sourceAccountId: string;
    matchedTargetAccountId: string;
    matchedEmiScheduleId: string;
    note: string;
  } | null>(null);
  const [executing, setExecuting] = useState(false);

  const recognitionRef = useRef<{ stop?: () => void } | null>(null);

  const assetAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => getAccountBucket(a) === 'bucket1' && getSpecialKhataKind(a) === null
      ),
    [accounts]
  );

  const openConfirmFromParsed = (parsed: ParsedSmartCommand) => {
    const matchedMobile = parsed.matchedTargetAccount
      ? accountMobiles[parsed.matchedTargetAccount.id] || parsed.matchedTargetAccount.mobile || ''
      : parsed.matchedEmiSchedule?.mobile || '';

    setConfirmDraft({
      parsed,
      intentKind: parsed.intentKind,
      partyName: parsed.partyName,
      emiTitle: parsed.emiTitle,
      mobile: matchedMobile,
      amountText: parsed.amount > 0 ? String(parsed.amount) : '',
      reminderDate: parsed.reminderDate || addDaysToLocalDate(getLocalDateKey(), 1),
      hasReminder: parsed.hasReminderRequest || parsed.intentKind === 'emi_reminder',
      autoWhatsApp: true,
      sourceAccountId: parsed.sourceAccountId || assetAccounts[0]?.id || '',
      matchedTargetAccountId: parsed.matchedTargetAccount?.id || '',
      matchedEmiScheduleId: parsed.matchedEmiSchedule?.id || '',
      note: parsed.note,
    });
  };

  const handleRunCommand = async (overrideText?: string, useGeminiAssist = false) => {
    const text = (overrideText ?? commandText).trim();
    if (!text) {
      setError('Boliye ya likhiye — jaise: "Dhanlaxmi AI Ramesh ke 500 udhari likho aur kal ki date ka reminder bhi add kar do"');
      return;
    }
    setError('');
    setSuccessMsg('');

    const deterministic = parseDhanlaxmiSmartCommand(text, accounts, emiSchedules, contextHint);

    if (!useGeminiAssist || !getStoredGeminiApiKey()) {
      openConfirmFromParsed(deterministic);
      return;
    }

    setAiBusy(true);
    try {
      const todayKey = getLocalDateKey();
      const res = await callGeminiExtract<{
        intentKind?: SmartCommandIntentKind;
        partyName?: string;
        emiTitle?: string;
        amount?: number;
        reminderDate?: string;
        sourceAccountId?: string;
      }>({
        task: 'voice_entry',
        text: `Today is ${todayKey}. Parse this Dhanlaxmi AI Hindi/Hinglish shop command for Udhari, Monthly EMI, or Reminder. Command: "${text}". Return JSON: { "intentKind": "udhari_give"|"udhari_receive"|"emi_reminder"|"emi_pay", "partyName": string, "emiTitle": string, "amount": number, "reminderDate": "YYYY-MM-DD", "sourceAccountId": string }`,
        accountsContext: accounts.map((a) => ({ id: a.id, name: a.name, category: a.category })),
      });
      const ai = res.data || {};
      const merged: ParsedSmartCommand = {
        ...deterministic,
        intentKind: ai.intentKind || deterministic.intentKind,
        partyName: ai.partyName?.trim() || deterministic.partyName,
        emiTitle: ai.emiTitle?.trim() || deterministic.emiTitle,
        amount: Number(ai.amount || 0) > 0 ? Math.round(Number(ai.amount)) : deterministic.amount,
        reminderDate:
          ai.reminderDate && /^\d{4}-\d{2}-\d{2}$/.test(ai.reminderDate)
            ? ai.reminderDate
            : deterministic.reminderDate,
        sourceAccountId:
          ai.sourceAccountId && assetAccounts.some((a) => a.id === ai.sourceAccountId)
            ? ai.sourceAccountId
            : deterministic.sourceAccountId,
      };
      openConfirmFromParsed(merged);
    } catch {
      openConfirmFromParsed(deterministic);
    } finally {
      setAiBusy(false);
    }
  };

  const toggleVoiceMic = () => {
    setError('');
    if (listening) {
      recognitionRef.current?.stop?.();
      setListening(false);
      return;
    }

    const SpeechRecognition =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setError('Live mic dictation is not supported on this browser — type your Hindi/Hinglish command directly.');
      return;
    }

    const rec = new SpeechRecognition() as {
      lang: string;
      interimResults: boolean;
      continuous: boolean;
      onresult: (e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
      onerror: (e: { error: string }) => void;
      onend: () => void;
      start: () => void;
      stop: () => void;
    };

    rec.lang = 'hi-IN';
    rec.interimResults = true;
    rec.continuous = false;

    let latest = '';
    rec.onresult = (ev) => {
      let combined = '';
      for (let i = 0; i < ev.results.length; i++) {
        combined += ev.results[i][0].transcript + ' ';
      }
      latest = combined.trim();
      setCommandText(latest);
    };

    rec.onerror = (ev) => {
      setError(`Mic error: ${ev.error}`);
      setListening(false);
    };

    rec.onend = () => {
      setListening(false);
      if (latest.trim()) {
        handleRunCommand(latest.trim(), false);
      }
    };

    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleConfirmSubmit = async () => {
    if (!confirmDraft) return;
    const amt = Math.max(0, Number(confirmDraft.amountText || 0));
    if (amt <= 0) {
      setError('Valid amount (₹) darj karein.');
      return;
    }
    setExecuting(true);
    setError('');
    try {
      await onExecuteSmartCommand({
        intentKind: confirmDraft.intentKind,
        partyName: confirmDraft.partyName.trim() || 'Customer',
        emiTitle: confirmDraft.emiTitle.trim() || confirmDraft.partyName.trim() || 'Monthly EMI',
        mobile: confirmDraft.mobile.trim(),
        amount: amt,
        reminderDate: confirmDraft.reminderDate || getLocalDateKey(),
        hasReminderRequest: confirmDraft.hasReminder,
        autoWhatsAppEnabled: confirmDraft.autoWhatsApp,
        sourceAccountId: confirmDraft.sourceAccountId,
        matchedTargetAccountId: confirmDraft.matchedTargetAccountId || undefined,
        matchedEmiScheduleId: confirmDraft.matchedEmiScheduleId || undefined,
        note: confirmDraft.note.trim(),
      });
      setSuccessMsg(
        `Saved & Synced: ${
          confirmDraft.intentKind === 'emi_reminder'
            ? `${confirmDraft.emiTitle} (${formatINR(amt)} · Reminder ${formatReadableDate(confirmDraft.reminderDate)})`
            : confirmDraft.intentKind === 'emi_pay'
            ? `EMI Paid ${formatINR(amt)} (${confirmDraft.emiTitle})`
            : `${confirmDraft.partyName} ${formatINR(amt)} Udhari${
                confirmDraft.hasReminder ? ` + Reminder ${formatReadableDate(confirmDraft.reminderDate)}` : ''
              }`
        }`
      );
      setConfirmDraft(null);
      setCommandText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Smart command failed');
    } finally {
      setExecuting(false);
    }
  };

  const examples = EXAMPLE_COMMANDS[contextHint];
  const selectedSourceAcc = confirmDraft
    ? assetAccounts.find((a) => a.id === confirmDraft.sourceAccountId)
    : undefined;
  const confirmAmountNum = confirmDraft ? Math.max(0, Number(confirmDraft.amountText || 0)) : 0;

  return (
    <>
      <section
        className={`rounded-2xl border border-indigo-200/90 bg-gradient-to-r from-indigo-50/95 via-sky-50/95 to-emerald-50/90 shadow-xs no-print ${
          compact ? 'p-3 space-y-2' : 'p-4 space-y-2.5'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white shadow-2xs">
              <Sparkles className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-indigo-950 truncate">
                Dhanlaxmi AI Voice &amp; Smart Command
              </div>
              {!compact && (
                <div className="text-[11px] font-medium text-slate-600 truncate">
                  Bolkar ya type karke Udhari, Monthly EMI aur Date Reminder turant set karein
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {examples.map((ex, i) => (
              <button
                key={i}
                type="button"
                onClick={() => {
                  setCommandText(ex);
                  handleRunCommand(ex, false);
                }}
                className="hidden lg:inline-flex max-w-[240px] truncate rounded-lg border border-indigo-200 bg-white/90 px-2.5 py-1 text-[10px] font-bold text-indigo-800 hover:bg-indigo-50"
                title={ex}
              >
                &ldquo;{ex}&rdquo;
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleRunCommand();
          }}
          className="flex flex-wrap sm:flex-nowrap items-center gap-2"
        >
          <button
            type="button"
            onClick={toggleVoiceMic}
            className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold shadow-2xs transition-colors ${
              listening
                ? 'bg-rose-600 text-white animate-pulse'
                : 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white hover:opacity-95'
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            <span>{listening ? 'Sun raha hu...' : 'Bolkar Likho'}</span>
          </button>

          <input
            type="text"
            value={commandText}
            onChange={(e) => setCommandText(e.target.value)}
            placeholder='e.g. "Dhanlaxmi AI Ramesh ke 500 udhari likho aur kal ki date ka reminder bhi add kar do"'
            className="h-10 min-w-[180px] flex-1 rounded-xl border border-indigo-200 bg-white px-3 text-xs sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />

          <button
            type="submit"
            disabled={aiBusy}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-extrabold text-white shadow-2xs hover:bg-emerald-700 disabled:opacity-60"
          >
            {aiBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            <span>Run AI</span>
          </button>
        </form>

        {/* Quick tap examples on mobile/compact screens */}
        <div className="flex lg:hidden flex-wrap gap-1.5">
          {examples.map((ex, i) => (
            <button
              key={i}
              type="button"
              onClick={() => {
                setCommandText(ex);
                handleRunCommand(ex, false);
              }}
              className="rounded-lg border border-indigo-200 bg-white/90 px-2 py-1 text-[10px] font-bold text-indigo-800 hover:bg-indigo-50 text-left line-clamp-1"
            >
              Try: &ldquo;{ex.slice(0, 48)}...&rdquo;
            </button>
          ))}
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-800">
            {error}
          </div>
        )}
        {successMsg && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-bold text-emerald-900">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              {successMsg}
            </span>
            <button
              type="button"
              onClick={() => setSuccessMsg('')}
              className="text-emerald-700 hover:text-emerald-950"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </section>

      {/* "क्या यह सही है?" Confirmation Modal */}
      {confirmDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-3 sm:p-4 backdrop-blur-xs no-print">
          <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border-2 border-indigo-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-indigo-100 bg-gradient-to-r from-indigo-600 via-blue-600 to-emerald-600 px-5 py-3.5 text-white">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-blue-100">
                  Dhanlaxmi AI Smart Command Preview
                </div>
                <h3 className="text-base font-extrabold">
                  क्या यह सही है? — Verify &amp; Save to Supabase
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDraft(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 text-white hover:bg-white/25"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-3.5 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                Command: <strong className="text-slate-900">&ldquo;{confirmDraft.parsed.rawCommand}&rdquo;</strong>
              </div>

              {/* Action Type Selector */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {(
                  [
                    { id: 'udhari_give', label: 'Udhari Diya' },
                    { id: 'udhari_receive', label: 'Udhari Mila' },
                    { id: 'emi_reminder', label: 'EMI + Reminder' },
                    { id: 'emi_pay', label: 'Pay Monthly EMI' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      setConfirmDraft({ ...confirmDraft, intentKind: opt.id })
                    }
                    className={`rounded-xl border px-2 py-2 text-[11px] font-bold transition-colors ${
                      confirmDraft.intentKind === opt.id
                        ? 'border-blue-600 bg-blue-600 text-white shadow-2xs'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {confirmDraft.intentKind === 'emi_reminder' || confirmDraft.intentKind === 'emi_pay'
                      ? 'EMI Title / Financer'
                      : 'Customer Name (Udhari Account)'}
                  </label>
                  <input
                    type="text"
                    value={
                      confirmDraft.intentKind === 'emi_reminder' || confirmDraft.intentKind === 'emi_pay'
                        ? confirmDraft.emiTitle
                        : confirmDraft.partyName
                    }
                    onChange={(e) =>
                      confirmDraft.intentKind === 'emi_reminder' || confirmDraft.intentKind === 'emi_pay'
                        ? setConfirmDraft({
                            ...confirmDraft,
                            emiTitle: e.target.value,
                            partyName: e.target.value,
                          })
                        : setConfirmDraft({
                            ...confirmDraft,
                            partyName: e.target.value,
                            matchedTargetAccountId: '',
                          })
                    }
                    className="h-10 w-full rounded-xl border border-slate-300 px-3 text-xs font-bold text-slate-900"
                  />
                  {!confirmDraft.matchedTargetAccountId &&
                    (confirmDraft.intentKind === 'udhari_give' || confirmDraft.intentKind === 'udhari_receive') && (
                      <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-amber-700">
                        <UserPlus className="h-3 w-3" />
                        Auto-create new Udhari account under &ldquo;{confirmDraft.partyName}&rdquo;
                      </div>
                    )}
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Amount (₹)</label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={confirmDraft.amountText}
                    onChange={(e) =>
                      setConfirmDraft({ ...confirmDraft, amountText: e.target.value })
                    }
                    className="h-10 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm font-extrabold text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Mobile Number (WhatsApp Reminder)
                  </label>
                  <input
                    type="tel"
                    value={confirmDraft.mobile}
                    onChange={(e) =>
                      setConfirmDraft({ ...confirmDraft, mobile: e.target.value })
                    }
                    placeholder="e.g. 9876543210"
                    className="h-10 w-full rounded-xl border border-slate-300 px-3 font-mono text-xs font-semibold text-slate-900"
                  />
                </div>

                {confirmDraft.intentKind !== 'emi_reminder' && (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {confirmDraft.intentKind === 'udhari_receive'
                        ? 'Deposit Into (Cash Galla / Bank / Portal)'
                        : 'Paid From Source (Cash Galla / Portal / Bank)'}
                    </label>
                    <select
                      value={confirmDraft.sourceAccountId}
                      onChange={(e) =>
                        setConfirmDraft({ ...confirmDraft, sourceAccountId: e.target.value })
                      }
                      className="h-10 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900"
                    >
                      {assetAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} ({getBaseCategory(acc.category)} · {formatRawBalance(acc.balance)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Reminder Date & Quick Relative Buttons */}
              <div className="rounded-xl border border-amber-200 bg-amber-50/75 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 font-extrabold text-amber-950">
                    <CalendarClock className="h-4 w-4 text-amber-700" />
                    <span>Reminder / Due Date</span>
                  </label>
                  <div className="flex items-center gap-1">
                    {[
                      { label: 'Aaj', days: 0 },
                      { label: 'Kal', days: 1 },
                      { label: 'Parso', days: 2 },
                      { label: '+7d', days: 7 },
                    ].map((chip) => {
                      const val = addDaysToLocalDate(getLocalDateKey(), chip.days);
                      return (
                        <button
                          key={chip.label}
                          type="button"
                          onClick={() =>
                            setConfirmDraft({
                              ...confirmDraft,
                              reminderDate: val,
                              hasReminder: true,
                            })
                          }
                          className={`rounded-lg px-2 py-1 text-[10px] font-bold border ${
                            confirmDraft.reminderDate === val
                              ? 'border-amber-600 bg-amber-600 text-white'
                              : 'border-amber-200 bg-white text-amber-900'
                          }`}
                        >
                          {chip.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
                  <input
                    type="date"
                    value={confirmDraft.reminderDate}
                    onChange={(e) =>
                      setConfirmDraft({
                        ...confirmDraft,
                        reminderDate: e.target.value,
                        hasReminder: true,
                      })
                    }
                    className="h-9 rounded-lg border border-amber-300 bg-white px-2.5 text-xs font-bold text-slate-900"
                  />
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-emerald-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmDraft.autoWhatsApp}
                      onChange={(e) =>
                        setConfirmDraft({ ...confirmDraft, autoWhatsApp: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-emerald-400 text-emerald-600"
                    />
                    <BellRing className="h-3.5 w-3.5 text-emerald-700" />
                    <span>Enable Auto WhatsApp Reminder</span>
                  </label>
                </div>
              </div>

              {/* Live Accounting Impact Preview */}
              {confirmAmountNum > 0 && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 p-3 space-y-1">
                  <div className="font-extrabold text-emerald-900">
                    Accounting &amp; Reminder Summary:
                  </div>
                  {confirmDraft.intentKind === 'udhari_give' && selectedSourceAcc && (
                    <>
                      <div className="flex justify-between text-rose-800">
                        <span>{selectedSourceAcc.name} (Source Assets −):</span>
                        <span className="font-mono font-bold">
                          {formatRawBalance(selectedSourceAcc.balance)} →{' '}
                          {formatRawBalance(Number(selectedSourceAcc.balance || 0) + confirmAmountNum)}
                        </span>
                      </div>
                      <div className="flex justify-between text-amber-900">
                        <span>{confirmDraft.partyName} (Udhari Dr. +):</span>
                        <span className="font-mono font-bold">+{formatINR(confirmAmountNum)} Dr.</span>
                      </div>
                    </>
                  )}
                  {confirmDraft.intentKind === 'udhari_receive' && selectedSourceAcc && (
                    <>
                      <div className="flex justify-between text-emerald-800">
                        <span>{selectedSourceAcc.name} (Assets +):</span>
                        <span className="font-mono font-bold">
                          {formatRawBalance(selectedSourceAcc.balance)} →{' '}
                          {formatRawBalance(Number(selectedSourceAcc.balance || 0) - confirmAmountNum)}
                        </span>
                      </div>
                      <div className="flex justify-between text-amber-900">
                        <span>{confirmDraft.partyName} (Udhari Cr. −):</span>
                        <span className="font-mono font-bold">−{formatINR(confirmAmountNum)} Cr.</span>
                      </div>
                    </>
                  )}
                  {confirmDraft.intentKind === 'emi_reminder' && (
                    <div className="text-indigo-900 font-semibold">
                      Creates Monthly EMI schedule for <strong>{confirmDraft.emiTitle}</strong> (
                      {formatINR(confirmAmountNum)} / month · Due{' '}
                      {formatReadableDate(confirmDraft.reminderDate)}) in Monthly EMIs + Loans/Dena!
                    </div>
                  )}
                  {confirmDraft.intentKind === 'emi_pay' && selectedSourceAcc && (
                    <div className="text-blue-900 font-semibold">
                      Pays {formatINR(confirmAmountNum)} from <strong>{selectedSourceAcc.name}</strong>{' '}
                      into <strong>{confirmDraft.emiTitle}</strong> and rolls EMI due date to next month!
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={executing}
                  onClick={() => setConfirmDraft(null)}
                  className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={executing || confirmAmountNum <= 0}
                  onClick={handleConfirmSubmit}
                  className="min-h-[40px] rounded-xl bg-emerald-700 px-4 text-xs font-extrabold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {executing ? 'Saving & Syncing...' : 'हाँ, सही है — Save & Sync'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
