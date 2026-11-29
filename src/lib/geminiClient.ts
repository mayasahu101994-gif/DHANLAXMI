export const GEMINI_KEY_STORAGE_KEY = 'dhanlaxmi_gemini_api_key';

const DIRECT_FALLBACK_MODELS = [
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-flash-latest',
  'gemini-2.0-flash',
];

function getClientEnvApiKey(): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string> }).env;
    return env?.VITE_GEMINI_API_KEY?.trim() || env?.VITE_API_KEY?.trim() || '';
  } catch {
    return '';
  }
}

export function getBrowserLocalGeminiApiKey(): string {
  try {
    return localStorage.getItem(GEMINI_KEY_STORAGE_KEY)?.trim() || '';
  } catch {
    return '';
  }
}

export function hasEnvGeminiApiKey(): boolean {
  return Boolean(getClientEnvApiKey());
}

export function getStoredGeminiApiKey(): string {
  const local = getBrowserLocalGeminiApiKey();
  if (local) return local;
  return getClientEnvApiKey();
}

export function setStoredGeminiApiKey(key: string): void {
  try {
    if (key.trim()) {
      localStorage.setItem(GEMINI_KEY_STORAGE_KEY, key.trim());
    } else {
      localStorage.removeItem(GEMINI_KEY_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

function getHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const key = getStoredGeminiApiKey();
  if (key) headers['x-gemini-api-key'] = key;
  return headers;
}

export interface KeyCheckResult {
  ok: boolean;
  savedLocally?: boolean;
  endpointMissing?: boolean;
  missingKey?: boolean;
  modelsCount?: number;
  usingServerEnv?: boolean;
  error?: string;
}

function formatGeminiHttpError(status: number, rawMsg?: string): string {
  if (status === 401 || status === 403) {
    return 'Gemini API Key अमान्य या restricted है (401/403)। "🔑 Set API Key" में सही Key पेस्ट करें — तब तक Manual Accounting, Khatabook और Supabase Sync चालू हैं।';
  }
  if (status === 404) {
    return 'Gemini API endpoint/model उपलब्ध नहीं है (404)। अपनी API Key या Internet जांचें — Manual Accounting, Digital PDF/Excel, Khatabook और Supabase Sync पूरी तरह चालू हैं।';
  }
  if (status === 400) {
    return `Gemini request अमान्य है (400): ${(rawMsg || 'Invalid request or API key').slice(0, 140)}`;
  }
  if (status === 429) {
    return 'Gemini API rate limit / quota समाप्त हो गया है (429)। थोड़ी देर बाद प्रयास करें या Manual / Digital PDF का उपयोग करें।';
  }
  return rawMsg || `AI request failed (${status}) — Manual Accounting और Supabase Sync चालू हैं।`;
}

async function verifyKeyDirectWithGemini(key: string): Promise<KeyCheckResult> {
  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`
    );
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        ok: false,
        savedLocally: true,
        error: formatGeminiHttpError(resp.status, errText),
      };
    }
    const data = (await resp.json().catch(() => ({}))) as { models?: Array<{ name: string }> };
    return {
      ok: true,
      savedLocally: true,
      modelsCount: data.models?.length || 0,
    };
  } catch (err) {
    return {
      ok: false,
      savedLocally: true,
      endpointMissing: true,
      error: `${
        err instanceof Error ? err.message : 'Network error verifying key'
      } — Key saved locally; manual accounting and Supabase sync remain active.`,
    };
  }
}

export async function verifyGeminiApiKey(apiKey?: string): Promise<KeyCheckResult> {
  const candidate = apiKey?.trim() || getStoredGeminiApiKey();
  const headers = getHeaders();
  if (candidate) {
    headers['x-gemini-api-key'] = candidate;
  }

  try {
    const res = await fetch('/api/gemini/verify-key', {
      method: 'POST',
      headers,
      body: JSON.stringify({ apiKey: candidate }),
    });

    if (res.status === 404) {
      if (!candidate) {
        return {
          ok: false,
          endpointMissing: true,
          missingKey: true,
          error:
            'अभी कोई Gemini API Key सेट नहीं है। ऊपर अपनी Key पेस्ट करके Save करें — Manual Accounting, Khatabook और Supabase Sync बिना Key के भी चालू हैं।',
        };
      }
      setStoredGeminiApiKey(candidate);
      return await verifyKeyDirectWithGemini(candidate);
    }

    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      missingKey?: boolean;
      modelsCount?: number;
      usingServerEnv?: boolean;
      error?: string;
    };

    if (!res.ok || !body.ok) {
      if (candidate) setStoredGeminiApiKey(candidate);
      return {
        ok: false,
        savedLocally: Boolean(candidate),
        missingKey: Boolean(body.missingKey),
        error:
          body.error ||
          formatGeminiHttpError(res.status),
      };
    }

    if (candidate) {
      setStoredGeminiApiKey(candidate);
    }
    return {
      ok: true,
      savedLocally: Boolean(candidate),
      modelsCount: body.modelsCount || 0,
      usingServerEnv: Boolean(body.usingServerEnv),
    };
  } catch (err) {
    if (candidate) {
      setStoredGeminiApiKey(candidate);
      return await verifyKeyDirectWithGemini(candidate);
    }
    return {
      ok: false,
      endpointMissing: true,
      missingKey: true,
      error: `${
        err instanceof Error ? err.message : 'Network error checking API key'
      } — Manual Accounting, Khatabook और Supabase Sync चालू हैं।`,
    };
  }
}

function buildDirectExtractSystemPrompt(
  task: string,
  accountsContext: { id: string; name: string; category: string }[],
  customPrompt?: string
): string {
  if (customPrompt) return customPrompt;
  const accList = accountsContext.map((a) => `${a.id}: ${a.name} (${a.category})`).join('\n');
  if (task === 'scanner_page' || task === 'khatabook') {
    return `You are a precision Indian Hindi (Devanagari) + English/Hinglish Khatabook, Bank Statement, and Handwritten Register OCR extractor.
Existing Shop Accounts:
${accList || '(none)'}
Extract rows[] with { date: "YYYY-MM-DD", partyName, particulars, debit, credit, balance, balanceSide: "Dr"|"Cr"|null, utr } plus accountHint, reportType, openingBalance, openingBalanceSide, closingBalance, closingBalanceSide, partySummaries[]. Return valid JSON only.`;
  }
  return `You are Dhanlaxmi Smart Hisab AI for an Indian CSC / E-Mitra shop.
Available Shop Accounts:
${accList}
Modes: "aeps" | "dmt" | "debit" | "credit" | "transfer".
Return valid JSON only: { "transcript": string, "mode": string, "amount": number, "fee": number, "fromAccountId": string, "toAccountId": string, "itrClass": "dukan_kharch"|"loan_emi"|"ghar_kharch"|"party_other", "note": string, "utr": string, "confidence": number }`;
}

async function directGeminiGenerate<T>(
  apiKey: string,
  systemInstruction: string,
  parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }>,
  jsonMode: boolean,
  signal?: AbortSignal
): Promise<{ text: string; modelUsed: string; parsed?: T }> {
  let lastStatus = 500;
  let lastErrMsg = 'Gemini request failed';

  for (const model of DIRECT_FALLBACK_MODELS) {
    if (signal?.aborted) {
      const abortErr = new Error('Scan stopped by user');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
          apiKey
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents: [{ role: 'user', parts }],
            generationConfig: jsonMode ? { responseMimeType: 'application/json' } : undefined,
          }),
        }
      );

      if (!resp.ok) {
        lastStatus = resp.status;
        lastErrMsg = await resp.text().catch(() => resp.statusText);
        if (resp.status === 404 || resp.status === 429 || resp.status >= 500) {
          continue;
        }
        throw new Error(formatGeminiHttpError(resp.status, lastErrMsg));
      }

      const json = (await resp.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text =
        json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      if (!jsonMode) {
        return { text, modelUsed: model };
      }
      const cleaned = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      const slice =
        firstBrace !== -1 && lastBrace > firstBrace
          ? cleaned.slice(firstBrace, lastBrace + 1)
          : cleaned;
      return { text, modelUsed: model, parsed: JSON.parse(slice) as T };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      if (err instanceof Error && err.message.includes('अमान्य')) throw err;
      lastErrMsg = err instanceof Error ? err.message : 'Network error';
    }
  }

  throw new Error(formatGeminiHttpError(lastStatus, lastErrMsg));
}

export async function callGeminiExtract<T = unknown>(params: {
  task: 'receipt' | 'voice_entry' | 'audio_transcribe' | 'scanner_page' | 'khatabook';
  text?: string;
  imageBase64?: string;
  mimeType?: string;
  audioBase64?: string;
  audioMimeType?: string;
  accountsContext?: { id: string; name: string; category: string }[];
  systemPrompt?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<{ data: T; rawText: string; modelUsed: string }> {
  const controller = new AbortController();
  const timeoutMs = params.timeoutMs ?? 25000;
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (params.signal) {
    if (params.signal.aborted) {
      controller.abort();
    } else {
      params.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const { signal: _s, timeoutMs: _t, ...payloadBody } = params;
    const res = await fetch('/api/gemini/extract', {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(payloadBody),
      signal: controller.signal,
    });

    if (res.ok) {
      return (await res.json()) as { data: T; rawText: string; modelUsed: string };
    }

    if (res.status === 404) {
      const key = getStoredGeminiApiKey();
      if (!key) {
        throw new Error(
          'Gemini API Key सेट नहीं है। ऊपर "🔑 Set API Key" बटन दबाकर अपनी Key सेव करें — Manual Accounting, Khatabook और Digital PDF/Excel चालू हैं।'
        );
      }
      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
      if (params.imageBase64 && params.mimeType) {
        parts.push({ inlineData: { mimeType: params.mimeType, data: params.imageBase64 } });
      }
      if (params.audioBase64 && params.audioMimeType) {
        parts.push({ inlineData: { mimeType: params.audioMimeType, data: params.audioBase64 } });
      }
      parts.push({ text: params.text || 'Extract the structured financial JSON data carefully.' });
      const sys = buildDirectExtractSystemPrompt(
        params.task,
        params.accountsContext || [],
        params.systemPrompt
      );
      const direct = await directGeminiGenerate<T>(key, sys, parts, true, controller.signal);
      return {
        data: direct.parsed as T,
        rawText: direct.text,
        modelUsed: direct.modelUsed,
      };
    }

    const errBody = (await res.json().catch(() => ({ error: res.statusText }))) as {
      error?: string;
    };
    throw new Error(errBody.error || formatGeminiHttpError(res.status));
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      if (timedOut) {
        throw new Error(
          `AI scan timed out (${Math.round(timeoutMs / 1000)}s). Retry करें या 1-2 पेज बैच स्कैन करें।`
        );
      }
      const cancelled = new Error('Scan stopped by user');
      cancelled.name = 'AbortError';
      throw cancelled;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    params.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function callGeminiChat(params: {
  messages: { role: 'user' | 'assistant'; content: string }[];
  ledgerContext: string;
}): Promise<{ reply: string; modelUsed: string }> {
  try {
    const res = await fetch('/api/gemini/chat', {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(params),
    });
    if (res.ok) {
      return (await res.json()) as { reply: string; modelUsed: string };
    }
    if (res.status === 404) {
      const key = getStoredGeminiApiKey();
      if (!key) {
        throw new Error(
          'Gemini API Key सेट नहीं है। ऊपर "🔑 Set API Key" बटन दबाकर अपनी Key सेव करें — Manual Accounting, Khatabook और Supabase Sync चालू हैं।'
        );
      }
      const conversation = params.messages
        .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
        .join('\n\n');
      const sys = `You are Dhanlaxmi Smart Hisab AI — an expert Indian CA, Tally Dr./Cr. accountant, and CSC/E-Mitra shop advisor. Reply in the user's language (Hindi, Hinglish, or English) with ₹ formatting based strictly on:\n${params.ledgerContext}`;
      const direct = await directGeminiGenerate(
        key,
        sys,
        [{ text: conversation || 'Namaste! Mere shop ka aaj ka hisab batao.' }],
        false
      );
      return { reply: direct.text, modelUsed: direct.modelUsed };
    }
    const errBody = (await res.json().catch(() => ({ error: res.statusText }))) as {
      error?: string;
    };
    throw new Error(errBody.error || formatGeminiHttpError(res.status));
  } catch (err) {
    if (err instanceof Error) throw err;
    throw new Error('AI Chat unavailable — manual accounting and Supabase sync remain active.');
  }
}
