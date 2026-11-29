import React, { useState, useRef, useEffect } from 'react';
import { X, Send, Mic, MicOff, Bot, Loader2 } from 'lucide-react';
import type { ChatMessage, ShopAccount, ShopTransaction } from '../types/hisab';
import { callGeminiChat } from '../lib/geminiClient';
import { computeBucketTotals, formatINR, getDisplayBalance } from '../lib/accounting';

interface HisabAssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  accounts: ShopAccount[];
  transactions: ShopTransaction[];
  onOpenApiKeyModal?: () => void;
}

export const HisabAssistantDrawer: React.FC<HisabAssistantDrawerProps> = ({
  open,
  onClose,
  accounts,
  transactions,
  onOpenApiKeyModal,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Namaste! Main Dhanlaxmi Hisab AI hoon. Aaj ka Cash Galla, Udhari, Credit Card Dena, ya ITR Profit-Loss ke baare mein kuch bhi poochhein (Hindi ya English mein).',
      timestamp: new Date().toISOString(),
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open]);

  if (!open) return null;

  const buildLedgerContext = () => {
    const totals = computeBucketTotals(accounts);
    const accSummary = accounts
      .map((a) => {
        const d = getDisplayBalance(a);
        return `- ${a.name} [${a.category} | ${d.bucket}]: ${formatINR(d.absAmount)} ${d.side}`;
      })
      .join('\n');

    const recentTx = transactions
      .slice(0, 25)
      .map(
        (t) =>
          `#${t.id} (${new Date(t.created_at).toLocaleDateString('en-IN')}) ${t.from_account_id}->${t.to_account_id} ₹${t.amount} (Fee ₹${t.fee}) [${t.staff}] ${t.source}: ${t.note}`
      )
      .join('\n');

    return `Bucket 1 Apne Assets: ${formatINR(totals.bucket1Assets)}
Bucket 2 Udhari & Maal: ${formatINR(totals.bucket2Udhari)}
Bucket 3 Liabilities (Dena): ${formatINR(totals.bucket3Liabilities)}
Net Shuddh Hisab: ${formatINR(totals.netShuddhHisab)}

ACCOUNTS (${accounts.length}):
${accSummary}

RECENT TRANSACTIONS:
${recentTx}`;
  };

  const handleSend = async (customText?: string) => {
    const query = (customText ?? input).trim();
    if (!query || loading) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: query,
      timestamp: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!customText) setInput('');
    setLoading(true);

    try {
      const res = await callGeminiChat({
        messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
        ledgerContext: buildLedgerContext(),
      });

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: res.reply,
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          content: `Error: ${err instanceof Error ? err.message : 'Unable to reach Gemini AI.'}`,
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleVoiceMic = () => {
    const SpeechRecognition =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRecognition) return;
    const rec = new SpeechRecognition() as {
      lang: string;
      interimResults: boolean;
      onresult: (e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
      onend: () => void;
      start: () => void;
    };
    rec.lang = 'hi-IN';
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const text = ev.results[0]?.[0]?.transcript || '';
      if (text) setInput((prev) => (prev ? `${prev} ${text}` : text));
    };
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  };

  const quickPrompts = [
    'Aaj ka Cash Galla aur Net Shuddh Hisab batao',
    'Kis kis credit card aur loan ka kitna dena baki hai?',
    'Portals aur Banks mein total kitna balance hai?',
  ];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-xs">
      <div className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-700 text-white">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">Hisab AI Assistant</h3>
              <p className="text-xs text-slate-500">Live Supabase Ledger Context · Hindi &amp; English</p>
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

        <div className="border-b border-slate-100 bg-slate-50 px-4 py-2.5 flex flex-wrap gap-1.5">
          {quickPrompts.map((qp) => (
            <button
              key={qp}
              type="button"
              onClick={() => handleSend(qp)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700"
            >
              {qp}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-blue-700 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-800'
                }`}
              >
                {msg.content}
                {msg.role === 'assistant' &&
                  onOpenApiKeyModal &&
                  (msg.content.includes('API Key') || msg.content.includes('401') || msg.content.includes('403') || msg.content.includes('404')) && (
                    <div className="mt-2">
                      <button
                        type="button"
                        onClick={onOpenApiKeyModal}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                      >
                        🔑 Set API Key
                      </button>
                    </div>
                  )}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex items-center gap-2 text-xs text-slate-500 px-2">
              <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
              Analyzing live ledger balances...
            </div>
          )}
          <div ref={endRef} />
        </div>

        <div className="border-t border-slate-200 p-3 bg-white">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="flex items-center gap-2"
          >
            <button
              type="button"
              onClick={handleVoiceMic}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
                listening
                  ? 'border-rose-600 bg-rose-600 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
              title="Voice Input (Hindi)"
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Poochein (Hindi / English)..."
              className="h-11 flex-1 rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
