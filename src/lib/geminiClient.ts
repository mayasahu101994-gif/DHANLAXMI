export const GEMINI_KEY_STORAGE_KEY = 'dhanlaxmi_gemini_api_key';

export function getStoredGeminiApiKey(): string {
  try {
    const local = localStorage.getItem(GEMINI_KEY_STORAGE_KEY)?.trim() || '';
    if (local) return local;
  } catch {
    // ignore storage errors
  }
  const envKey =
    (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_GEMINI_API_KEY?.trim() ||
    '';
  return envKey;
}

export function setStoredGeminiApiKey(key: string): void {
  try {
    if (key.trim()) {
      localStorage.setItem(GEMINI_KEY_STORAGE_KEY, key.trim());
    } else {
      localStorage.removeItem(GEMINI_KEY_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

function getHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const key = getStoredGeminiApiKey();
  if (key) headers['x-gemini-api-key'] = key;
  return headers;
}

export async function verifyGeminiApiKey(apiKey?: string): Promise<{
  ok: boolean;
  modelsCount?: number;
  usingServerEnv?: boolean;
  error?: string;
}> {
  const headers = getHeaders();
  if (apiKey && apiKey.trim()) {
    headers['x-gemini-api-key'] = apiKey.trim();
  }
  const res = await fetch('/api/gemini/verify-key', {
    method: 'POST',
    headers,
    body: JSON.stringify({ apiKey: apiKey?.trim() || '' }),
  });
  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    modelsCount?: number;
    usingServerEnv?: boolean;
    error?: string;
  };
  if (!res.ok || !body.ok) {
    return {
      ok: false,
      error: body.error || `Key check failed (${res.status})`,
    };
  }
  return {
    ok: true,
    modelsCount: body.modelsCount || 0,
    usingServerEnv: Boolean(body.usingServerEnv),
  };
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
}): Promise<{ data: T; rawText: string; modelUsed: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35000);
  try {
    const res = await fetch('/api/gemini/extract', {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(params),
      signal: controller.signal,
    });

    if (res.ok) {
      return (await res.json()) as { data: T; rawText: string; modelUsed: string };
    }

    const errBody = (await res.json().catch(() => ({ error: res.statusText }))) as {
      error?: string;
    };
    throw new Error(errBody.error || `AI request failed (${res.status})`);
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        'AI server request timed out (35s). Please try scanning again or reduce PDF page batch.'
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function callGeminiChat(params: {
  messages: { role: 'user' | 'assistant'; content: string }[];
  ledgerContext: string;
}): Promise<{ reply: string; modelUsed: string }> {
  const res = await fetch('/api/gemini/chat', {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify(params),
  });
  if (res.ok) {
    return (await res.json()) as { reply: string; modelUsed: string };
  }
  const errBody = (await res.json().catch(() => ({ error: res.statusText }))) as {
    error?: string;
  };
  throw new Error(errBody.error || `Chat failed (${res.status})`);
}
