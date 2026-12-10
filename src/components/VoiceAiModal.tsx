import React, { useState, useRef, useEffect } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Mic,
  MicOff,
  X,
  Sparkles,
  Loader2,
  Volume2,
  Zap,
} from 'lucide-react';
import type {
  EntryMode,
  PostEntrySectionRequest,
  ShopAccount,
  StaffMember,
} from '../types/hisab';
import { callGeminiExtract } from '../lib/geminiClient';
import {
  formatINR,
  getAccountBucket,
  getAccountVisualMeta,
  formatRawBalance,
} from '../lib/accounting';
import {
  harmonizeAiWithVoiceRules,
  parseVoiceCommandIntent,
  type VoiceParsedResult,
} from '../lib/voiceIntentParser';
import { previewPendingPrimaryChanges } from '../lib/postEntrySectionMath';

interface VoiceAiModalProps {
  open: boolean;
  initialMode?: 'live' | 'transcribe';
  onClose: () => void;
  accounts: ShopAccount[];
  staff: StaffMember;
  onProceedToSectionConfirm: (request: PostEntrySectionRequest) => void;
  onOpenApiKeyModal?: () => void;
}

export const VoiceAiModal: React.FC<VoiceAiModalProps> = ({
  open,
  initialMode = 'live',
  onClose,
  accounts,
  staff,
  onProceedToSectionConfirm,
  onOpenApiKeyModal,
}) => {
  const [listening, setListening] = useState(false);
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const [parsed, setParsed] = useState<VoiceParsedResult | null>(null);

  const recognitionRef = useRef<unknown>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (!open) {
      stopAllCapture();
      setError('');
      setParsed(null);
      setTranscript('');
    }
  }, [open]);

  if (!open) return null;

  function stopAllCapture() {
    try {
      const rec = recognitionRef.current as { stop?: () => void } | null;
      rec?.stop?.();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setListening(false);

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setRecordingAudio(false);
  }

  const startWebSpeech = () => {
    setError('');
    const SpeechRecognition =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setError('Live Web Speech API not supported in this browser. Type your Hindi/Hinglish command or use "Transcribe Audio (Gemini)".');
      return;
    }

    const recognition = new SpeechRecognition() as {
      lang: string;
      interimResults: boolean;
      continuous: boolean;
      onresult: (e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
      onerror: (e: { error: string }) => void;
      onend: () => void;
      start: () => void;
      stop: () => void;
    };

    recognition.lang = 'hi-IN';
    recognition.interimResults = true;
    recognition.continuous = false;

    let latestText = '';
    recognition.onresult = (event) => {
      let text = '';
      for (let i = 0; i < event.results.length; i++) {
        text += event.results[i][0].transcript + ' ';
      }
      latestText = text.trim();
      setTranscript(latestText);
    };

    recognition.onerror = (ev) => {
      setError(`Mic error: ${ev.error}`);
      setListening(false);
    };

    recognition.onend = () => {
      setListening(false);
      if (latestText.trim()) {
        setParsed(parseVoiceCommandIntent(latestText.trim(), accounts));
      }
    };

    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  };

  const startAudioRecording = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        await transcribeAndParseAudio(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingAudio(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Microphone permission denied.');
    }
  };

  const stopAudioRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setRecordingAudio(false);
  };

  const transcribeAndParseAudio = async (blob: Blob) => {
    setProcessing(true);
    setError('');
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result as string;
          resolve(result.split(',')[1] || '');
        };
        reader.onerror = () => reject(new Error('Audio read error'));
        reader.readAsDataURL(blob);
      });

      const res = await callGeminiExtract<Partial<VoiceParsedResult>>({
        task: 'audio_transcribe',
        audioBase64: base64,
        audioMimeType: blob.type || 'audio/webm',
        text: 'Transcribe this Hindi/Hinglish/English voice command accurately and convert it to a Dhanlaxmi shop accounting entry.',
        accountsContext: accounts.map((a) => ({ id: a.id, name: a.name, category: a.category })),
      });
      const finalTranscript = (res.data.transcript || transcript || '').trim();
      setTranscript(finalTranscript);
      setParsed(harmonizeAiWithVoiceRules(finalTranscript, res.data, accounts));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI audio transcription failed');
    } finally {
      setProcessing(false);
    }
  };

  const runInstantSmartParse = () => {
    if (!transcript.trim()) {
      setError('Speak or type a Hindi/Hinglish command first.');
      return;
    }
    setError('');
    setParsed(parseVoiceCommandIntent(transcript.trim(), accounts));
  };

  const parseTranscriptWithAi = async () => {
    if (!transcript.trim()) {
      setError('Speak or type a Hindi/Hinglish command first.');
      return;
    }
    // Immediately compute deterministic parse so UI is responsive even if AI fails
    const localGuess = parseVoiceCommandIntent(transcript.trim(), accounts);
    setParsed(localGuess);
    setProcessing(true);
    setError('');
    try {
      const res = await callGeminiExtract<Partial<VoiceParsedResult>>({
        task: 'voice_entry',
        text: `Parse this Hindi/Hinglish shop command into a transaction carefully respecting outgoing (ko diye / nikala / kharcha) vs incoming (se liye / wapis aaye / jama kiye): "${transcript.trim()}"`,
        accountsContext: accounts.map((a) => ({ id: a.id, name: a.name, category: a.category })),
      });
      setParsed(harmonizeAiWithVoiceRules(transcript.trim(), res.data, accounts));
    } catch (err) {
      setError(
        `${err instanceof Error ? err.message : 'AI parsing unavailable'} — Instant Hindi/Hinglish Smart Parser result niche ready hai.`
      );
    } finally {
      setProcessing(false);
    }
  };

  const applyClarificationDirection = (dir: 'outgoing' | 'incoming') => {
    if (!parsed) return;
    const cashGalla =
      accounts.find((a) => /cash\s*galla/i.test(a.name)) ||
      accounts.find((a) => getAccountBucket(a) === 'bucket1') ||
      accounts[0];
    const otherAcc =
      accounts.find((a) => a.id === parsed.toAccountId && a.id !== cashGalla?.id) ||
      accounts.find((a) => a.id === parsed.fromAccountId && a.id !== cashGalla?.id) ||
      cashGalla;

    if (!cashGalla || !otherAcc) return;

    if (otherAcc.id === cashGalla.id) {
      setParsed({
        ...parsed,
        direction: dir,
        mode: dir === 'outgoing' ? 'credit' : 'debit',
        directionLabel:
          dir === 'outgoing'
            ? `⬆️ Outgoing / Nikala: ${cashGalla.name} (Cr. −Asset)`
            : `⬇️ Incoming / Jama: ${cashGalla.name} (Dr. +Asset)`,
        fromAccountId: cashGalla.id,
        toAccountId: cashGalla.id,
        needsClarification: false,
        clarificationType: null,
      });
    } else if (dir === 'outgoing') {
      setParsed({
        ...parsed,
        direction: 'outgoing',
        mode: 'transfer',
        directionLabel: `⬆️ Diye / Paid: ${cashGalla.name} (Cr. −Asset) → ${otherAcc.name} (Dr.)`,
        fromAccountId: cashGalla.id,
        toAccountId: otherAcc.id,
        needsClarification: false,
        clarificationType: null,
      });
    } else {
      setParsed({
        ...parsed,
        direction: 'incoming',
        mode: 'transfer',
        directionLabel: `⬇️ Liye / Wapis Aaye: ${otherAcc.name} (Cr.) → ${cashGalla.name} (Dr. +Asset)`,
        fromAccountId: otherAcc.id,
        toAccountId: cashGalla.id,
        needsClarification: false,
        clarificationType: null,
      });
    }
  };

  const applyClarificationAccount = (acc: ShopAccount) => {
    if (!parsed) return;
    const cashGalla =
      accounts.find((a) => /cash\s*galla/i.test(a.name)) ||
      accounts.find((a) => getAccountBucket(a) === 'bucket1') ||
      accounts[0];

    const isOut = parsed.direction === 'outgoing';
    const b = getAccountBucket(acc);
    const nextSection =
      b === 'bucket3'
        ? 'loan'
        : b === 'bucket2'
        ? 'udhari'
        : 'assets';

    if (cashGalla && acc.id !== cashGalla.id) {
      setParsed({
        ...parsed,
        mode: 'transfer',
        fromAccountId: isOut ? cashGalla.id : acc.id,
        toAccountId: isOut ? acc.id : cashGalla.id,
        partyName: acc.name,
        suggestedSection: nextSection,
        directionLabel: isOut
          ? `⬆️ Given / Paid: ${cashGalla.name} (Cr. −Asset) → ${acc.name} (Dr.)`
          : `⬇️ Received / Wapsi: ${acc.name} (Cr.) → ${cashGalla.name} (Dr. +Asset)`,
        needsClarification: false,
        clarificationType: null,
      });
    } else {
      setParsed({
        ...parsed,
        mode: isOut ? 'credit' : 'debit',
        fromAccountId: acc.id,
        toAccountId: acc.id,
        partyName: acc.name,
        suggestedSection: nextSection,
        needsClarification: false,
        clarificationType: null,
      });
    }
  };

  const handleContinueToSectionConfirm = () => {
    if (!parsed || !parsed.amount || parsed.amount <= 0) return;
    const defaultCash =
      accounts.find((a) => a.name.toLowerCase().includes('cash galla'))?.id || accounts[0]?.id || '';
    const fromId = parsed.fromAccountId || defaultCash;
    const toId =
      parsed.mode === 'debit' || parsed.mode === 'credit'
        ? fromId
        : parsed.toAccountId || fromId;

    const todayStr = new Date().toISOString().slice(0, 10);
    const req: PostEntrySectionRequest = {
      id: `voice_sec_${Date.now()}`,
      origin: 'voice',
      title: `Voice Entry: ${parsed.partyName || 'Entry'} · ${formatINR(parsed.amount)}`,
      spokenText: transcript.trim(),
      direction:
        parsed.direction === 'incoming' || parsed.direction === 'dmt'
          ? 'incoming'
          : parsed.direction === 'transfer'
          ? 'transfer'
          : 'outgoing',
      directionLabel: parsed.directionLabel,
      partyName: parsed.partyName || 'Customer',
      amount: Number(parsed.amount),
      fee: Number(parsed.fee || 0),
      date: todayStr,
      note: parsed.note || `[Voice AI] ${transcript}`,
      staff,
      suggestedSection: parsed.suggestedSection,
      suggestedVyaparKind:
        parsed.suggestedVyaparKind === 'vyapar' || parsed.suggestedVyaparKind === 'kharcha'
          ? parsed.suggestedVyaparKind
          : undefined,
      pendingPrimaryEntry: {
        mode: parsed.mode || 'credit',
        amount: Number(parsed.amount),
        fee: Number(parsed.fee || 0),
        fromAccountId: fromId,
        toAccountId: toId,
        itrClass: parsed.itrClass || 'party_other',
        note: parsed.note || `[Voice AI] ${transcript}`,
        source: `Voice AI (${staff})`,
      },
    };

    onClose();
    onProceedToSectionConfirm(req);
  };

  const getAccName = (id: string) => accounts.find((a) => a.id === id)?.name || id || 'Select Account';
  const liveImpactPreviews = parsed
    ? previewPendingPrimaryChanges(
        {
          mode: parsed.mode,
          amount: Number(parsed.amount || 0),
          fee: Number(parsed.fee || 0),
          fromAccountId: parsed.fromAccountId,
          toAccountId:
            parsed.mode === 'debit' || parsed.mode === 'credit'
              ? parsed.fromAccountId
              : parsed.toAccountId,
          itrClass: parsed.itrClass,
          note: parsed.note,
          source: 'Voice AI',
        },
        accounts
      )
    : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
              <Volume2 className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Smart Hindi &amp; Hinglish Voice AI
              </h3>
              <p className="text-xs text-slate-500">
                Exact Diye vs Liye / Wapsi Direction Guard · Staff: {staff}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={listening ? stopAllCapture : startWebSpeech}
              className={`flex min-h-[46px] items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors ${
                listening
                  ? 'border-rose-600 bg-rose-600 text-white'
                  : initialMode === 'live'
                  ? 'border-blue-600 bg-blue-50 text-blue-900 hover:bg-blue-100'
                  : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4 text-blue-700" />}
              {listening ? 'Stop Live Voice' : 'Live Voice (Hindi Dictation)'}
            </button>

            <button
              type="button"
              onClick={recordingAudio ? stopAudioRecording : startAudioRecording}
              className={`flex min-h-[46px] items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors ${
                recordingAudio
                  ? 'border-rose-600 bg-rose-600 text-white'
                  : initialMode === 'transcribe'
                  ? 'border-blue-600 bg-blue-50 text-blue-900 hover:bg-blue-100'
                  : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
              }`}
            >
              {recordingAudio ? <MicOff className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
              {recordingAudio ? 'Stop & AI Transcribe' : 'Transcribe Audio (Gemini)'}
            </button>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">
              Bolkar ya type karein — e.g. &quot;Maya ko 2000 diye&quot;, &quot;Maya se 2000 wapis aaye&quot;, &quot;Cash Galla se 3000 nikala&quot;, &quot;Dukan bijli bill 1800 kharcha kiya&quot;
            </label>
            <textarea
              rows={3}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="माया को 2000 दिए / माया से 2000 वापस आए / Cash Galla se 3000 nikala..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={runInstantSmartParse}
              disabled={!transcript.trim()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-900 hover:bg-blue-100 disabled:opacity-50"
            >
              <Zap className="h-3.5 w-3.5" />
              Instant Smart Parse
            </button>
            <button
              type="button"
              onClick={parseTranscriptWithAi}
              disabled={processing || !transcript.trim()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {processing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {processing ? 'Understanding Hindi/Hinglish...' : 'Analyze with Gemini AI'}
            </button>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 space-y-2">
              <div>{error}</div>
              {onOpenApiKeyModal &&
                (error.includes('API Key') ||
                  error.includes('401') ||
                  error.includes('403') ||
                  error.includes('404') ||
                  error.includes('429')) && (
                  <button
                    type="button"
                    onClick={onOpenApiKeyModal}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    🔑 Set API Key / Model
                  </button>
                )}
            </div>
          )}

          {parsed && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                    parsed.direction === 'incoming' || parsed.direction === 'dmt'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : parsed.direction === 'outgoing' || parsed.direction === 'aeps'
                      ? 'border-rose-300 bg-rose-50 text-rose-800'
                      : 'border-blue-300 bg-blue-50 text-blue-800'
                  }`}
                >
                  {parsed.directionLabel}
                </span>
                <span className="font-mono text-lg font-extrabold text-slate-900 tabular-nums">
                  {formatINR(parsed.amount)}
                  {parsed.fee > 0 ? ` (+₹${parsed.fee} Fee)` : ''}
                </span>
              </div>

              {/* Clarification Box for Ambiguous Account / Direction */}
              {parsed.needsClarification && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2">
                  <div className="flex items-start gap-2 text-xs font-bold text-amber-950">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
                    <span>{parsed.clarificationQuestion}</span>
                  </div>

                  {parsed.clarificationType === 'unclear_direction' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => applyClarificationDirection('outgoing')}
                        className="rounded-lg border border-rose-300 bg-white px-3 py-2 text-xs font-bold text-rose-800 hover:bg-rose-50"
                      >
                        ⬆️ Diye / Payment (Outgoing)
                      </button>
                      <button
                        type="button"
                        onClick={() => applyClarificationDirection('incoming')}
                        className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-50"
                      >
                        ⬇️ Liye / Wapis Aaye / Jama (Incoming)
                      </button>
                    </div>
                  )}

                  {parsed.clarificationCandidates && parsed.clarificationCandidates.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {parsed.clarificationCandidates.map(({ account, reason }) => {
                        const vis = getAccountVisualMeta(account);
                        return (
                          <button
                            key={account.id}
                            type="button"
                            onClick={() => applyClarificationAccount(account)}
                            className={`rounded-lg border px-2.5 py-1.5 text-left text-xs font-bold hover:opacity-90 ${vis.cardAccentClass}`}
                          >
                            <div>{account.name}</div>
                            <div className="text-[10px] font-normal opacity-80">
                              {formatRawBalance(account.balance)} · {reason}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700">
                <div>
                  <span className="text-slate-500 font-medium">Mode:</span>{' '}
                  <select
                    value={parsed.mode}
                    onChange={(e) => setParsed({ ...parsed, mode: e.target.value as EntryMode })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-semibold"
                  >
                    <option value="transfer">TRANSFER (From Cr. → To Dr.)</option>
                    <option value="credit">CREDIT (Cr. −Asset / Jama / Nikala)</option>
                    <option value="debit">DEBIT (Dr. +Asset / Udhari / Jama In)</option>
                    <option value="aeps">AEPS Withdrawal</option>
                    <option value="dmt">DMT Money Transfer</option>
                    <option value="credit_card">Credit Card Withdrawal / Transfer</option>
                    <option value="debit_card">Debit Card Withdrawal / Transfer</option>
                  </select>
                </div>
                <div>
                  <span className="text-slate-500 font-medium">Amount (₹):</span>{' '}
                  <input
                    type="number"
                    value={parsed.amount}
                    onChange={(e) => setParsed({ ...parsed, amount: Number(e.target.value) })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono font-bold"
                  />
                </div>
                <div>
                  <span className="text-slate-500 font-medium">
                    {parsed.mode === 'debit' ? 'Target Account (Dr.):' : 'From / Primary (Cr.):'}
                  </span>{' '}
                  <select
                    value={parsed.fromAccountId}
                    onChange={(e) => setParsed({ ...parsed, fromAccountId: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({formatRawBalance(a.balance)})
                      </option>
                    ))}
                  </select>
                </div>
                {parsed.mode !== 'debit' && parsed.mode !== 'credit' && (
                  <div>
                    <span className="text-slate-500 font-medium">To Account (Dr.):</span>{' '}
                    <select
                      value={parsed.toAccountId}
                      onChange={(e) => setParsed({ ...parsed, toAccountId: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5"
                    >
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({formatRawBalance(a.balance)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Live Projected Balance Impact Before Confirming */}
              {liveImpactPreviews.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs space-y-1">
                  <div className="text-[11px] font-bold text-slate-600">
                    Projected Impact (Before → After):
                  </div>
                  {liveImpactPreviews.map((p) => (
                    <div key={p.accountId} className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">{p.accountName}</span>
                      <span className="font-mono text-[11px]">
                        {p.beforeLabel} → <span className={`font-bold ${p.textClass}`}>{p.afterLabel}</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="text-xs text-slate-600">
                <span className="font-medium">Note:</span> {parsed.note} (
                {parsed.mode === 'debit' || parsed.mode === 'credit'
                  ? getAccName(parsed.fromAccountId)
                  : `${getAccName(parsed.fromAccountId)} → ${getAccName(parsed.toAccountId)}`}
                )
              </div>

              <button
                type="button"
                onClick={handleContinueToSectionConfirm}
                disabled={!parsed.amount || parsed.amount <= 0}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                Next: Choose Section Update &amp; Confirm (&quot;क्या यह सही है?&quot;)
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
