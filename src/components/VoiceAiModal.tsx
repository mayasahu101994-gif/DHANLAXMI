import React, { useState, useRef, useEffect } from 'react';
import { Mic, MicOff, X, Sparkles, Check, Loader2, Volume2 } from 'lucide-react';
import type { EntryMode, ItrClass, ShopAccount, StaffMember } from '../types/hisab';
import { callGeminiExtract } from '../lib/geminiClient';
import { formatINR } from '../lib/accounting';

interface VoiceAiModalProps {
  open: boolean;
  initialMode?: 'live' | 'transcribe';
  onClose: () => void;
  accounts: ShopAccount[];
  staff: StaffMember;
  onPostEntry: (payload: {
    mode: EntryMode;
    amount: number;
    fee: number;
    fromAccountId: string;
    toAccountId: string;
    itrClass: ItrClass;
    note: string;
    source: string;
  }) => Promise<unknown>;
  onOpenApiKeyModal?: () => void;
}

interface VoiceParsedResult {
  transcript: string;
  mode: EntryMode;
  amount: number;
  fee: number;
  fromAccountId: string;
  toAccountId: string;
  itrClass: ItrClass;
  note: string;
  confidence?: number;
}

export const VoiceAiModal: React.FC<VoiceAiModalProps> = ({
  open,
  initialMode = 'live',
  onClose,
  accounts,
  staff,
  onPostEntry,
  onOpenApiKeyModal,
}) => {
  const [listening, setListening] = useState(false);
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [processing, setProcessing] = useState(false);
  const [posting, setPosting] = useState(false);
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
      setError('Live Web Speech API not supported in this browser. Use "Record Audio (AI Transcribe)" instead.');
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

    recognition.onresult = (event) => {
      let text = '';
      for (let i = 0; i < event.results.length; i++) {
        text += event.results[i][0].transcript + ' ';
      }
      setTranscript(text.trim());
    };

    recognition.onerror = (ev) => {
      setError(`Mic error: ${ev.error}`);
      setListening(false);
    };

    recognition.onend = () => {
      setListening(false);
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

      const res = await callGeminiExtract<VoiceParsedResult>({
        task: 'audio_transcribe',
        audioBase64: base64,
        audioMimeType: blob.type || 'audio/webm',
        text: 'Transcribe this Hindi/Hinglish/English voice command accurately and convert it to a Dhanlaxmi shop accounting entry.',
        accountsContext: accounts.map((a) => ({ id: a.id, name: a.name, category: a.category })),
      });
      setTranscript(res.data.transcript || transcript);
      setParsed(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI audio transcription failed');
    } finally {
      setProcessing(false);
    }
  };

  const parseTranscriptWithAi = async () => {
    if (!transcript.trim()) {
      setError('Speak or type a Hindi/Hinglish command first.');
      return;
    }
    setProcessing(true);
    setError('');
    try {
      const res = await callGeminiExtract<VoiceParsedResult>({
        task: 'voice_entry',
        text: `Parse this Hindi/Hinglish shop command into a transaction: "${transcript.trim()}"`,
        accountsContext: accounts.map((a) => ({ id: a.id, name: a.name, category: a.category })),
      });
      setParsed(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI parsing failed');
    } finally {
      setProcessing(false);
    }
  };

  const handleConfirmPost = async () => {
    if (!parsed || !parsed.amount || parsed.amount <= 0) return;
    setPosting(true);
    setError('');
    try {
      const defaultCash =
        accounts.find((a) => a.name.toLowerCase().includes('cash galla'))?.id || accounts[0]?.id || '';
      const fromId = parsed.fromAccountId || defaultCash;
      const toId = parsed.toAccountId || fromId;

      await onPostEntry({
        mode: parsed.mode || 'debit',
        amount: Number(parsed.amount),
        fee: Number(parsed.fee || 0),
        fromAccountId: fromId,
        toAccountId: toId,
        itrClass: parsed.itrClass || 'party_other',
        note: parsed.note || `[Voice AI] ${transcript}`,
        source: `Voice AI (${staff})`,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post voice entry');
    } finally {
      setPosting(false);
    }
  };

  const getAccName = (id: string) => accounts.find((a) => a.id === id)?.name || id || 'Select Account';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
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
                Live Speech Dictation + Gemini Audio Transcribe · Staff: {staff}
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
              className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors ${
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
              className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors ${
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
              Bolkar ya type karke command likhein (e.g. &quot;Raju ko 5000 AEPS cash diya, 50 rupay fee&quot; ya &quot;Dukan bijli bill 1800 Cash Galla se diya&quot;)
            </label>
            <textarea
              rows={3}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="माया के खाते में ₹2500 डेबिट करो / SBI Bank se 10000 Cash Galla me transfer..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={parseTranscriptWithAi}
              disabled={processing || !transcript.trim()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {processing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {processing ? 'Understanding Hindi/Hinglish...' : 'Analyze with Gemini AI'}
            </button>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 space-y-2">
              <div>{error}</div>
              {onOpenApiKeyModal && (error.includes('API Key') || error.includes('401') || error.includes('403') || error.includes('404')) && (
                <button
                  type="button"
                  onClick={onOpenApiKeyModal}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  🔑 Set API Key
                </button>
              )}
            </div>
          )}

          {parsed && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
                  AI Entry Preview
                </span>
                <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                  {formatINR(parsed.amount)}
                  {parsed.fee > 0 ? ` (+₹${parsed.fee} Fee)` : ''}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700">
                <div>
                  <span className="text-slate-500">Mode:</span>{' '}
                  <select
                    value={parsed.mode}
                    onChange={(e) => setParsed({ ...parsed, mode: e.target.value as EntryMode })}
                    className="ml-1 rounded-md border border-slate-300 bg-white px-2 py-1 font-medium"
                  >
                    <option value="aeps">AEPS Withdrawal</option>
                    <option value="dmt">DMT Money Transfer</option>
                    <option value="debit">DEBIT (Diya / Kharch)</option>
                    <option value="credit">CREDIT (Aaya / Jama)</option>
                    <option value="transfer">TRANSFER</option>
                  </select>
                </div>
                <div>
                  <span className="text-slate-500">Amount (₹):</span>{' '}
                  <input
                    type="number"
                    value={parsed.amount}
                    onChange={(e) => setParsed({ ...parsed, amount: Number(e.target.value) })}
                    className="ml-1 w-28 rounded-md border border-slate-300 bg-white px-2 py-1 font-mono font-semibold"
                  />
                </div>
                <div>
                  <span className="text-slate-500">From (Cr.):</span>{' '}
                  <select
                    value={parsed.fromAccountId}
                    onChange={(e) => setParsed({ ...parsed, fromAccountId: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <span className="text-slate-500">To (Dr.):</span>{' '}
                  <select
                    value={parsed.toAccountId}
                    onChange={(e) => setParsed({ ...parsed, toAccountId: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="text-xs text-slate-600">
                <span className="font-medium">Note:</span> {parsed.note} ({getAccName(parsed.fromAccountId)} → {getAccName(parsed.toAccountId)})
              </div>

              <button
                type="button"
                onClick={handleConfirmPost}
                disabled={posting}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                {posting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                {posting ? 'Posting to Live Supabase...' : 'Confirm & Post Entry'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
