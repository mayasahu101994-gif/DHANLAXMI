export const GEMINI_KEY_STORAGE_KEY = 'dhanlaxmi_gemini_api_key';
export const GEMINI_MODEL_STORAGE_KEY = 'dhanlaxmi_gemini_model';

export const DEFAULT_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
] as const;

export const PRIMARY_DEFAULT_GEMINI_MODEL = DEFAULT_GEMINI_MODELS[0];

export function normalizeGeminiModelId(raw?: string | null): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/^(?:models\/)+/gi, '');
  return cleaned;
}

export function getStoredGeminiModel(): string {
  try {
    return normalizeGeminiModelId(localStorage.getItem(GEMINI_MODEL_STORAGE_KEY));
  } catch {
    return '';
  }
}

export function setStoredGeminiModel(model?: string | null): void {
  try {
    const clean = normalizeGeminiModelId(model);
    if (clean) {
      localStorage.setItem(GEMINI_MODEL_STORAGE_KEY, clean);
    } else {
      localStorage.removeItem(GEMINI_MODEL_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export function getEffectiveGeminiModels(preferredModel?: string | null): string[] {
  const override = normalizeGeminiModelId(preferredModel) || getStoredGeminiModel();
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const candidate of [override, ...DEFAULT_GEMINI_MODELS]) {
    const clean = normalizeGeminiModelId(candidate);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      ordered.push(clean);
    }
  }
  return ordered;
}

export function sanitizeGeminiApiKey(raw?: string | null): string {
  return String(raw || '').replace(/\s+/g, '');
}

function getClientEnvApiKey(): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string> }).env;
    return sanitizeGeminiApiKey(env?.VITE_GEMINI_API_KEY || env?.VITE_API_KEY || '');
  } catch {
    return '';
  }
}

export function getBrowserLocalGeminiApiKey(): string {
  try {
    return sanitizeGeminiApiKey(localStorage.getItem(GEMINI_KEY_STORAGE_KEY));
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
    const clean = sanitizeGeminiApiKey(key);
    if (clean) {
      localStorage.setItem(GEMINI_KEY_STORAGE_KEY, clean);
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
  const model = getStoredGeminiModel();
  if (model) headers['x-gemini-model'] = model;
  return headers;
}

export interface KeyCheckResult {
  ok: boolean;
  savedLocally?: boolean;
  endpointMissing?: boolean;
  missingKey?: boolean;
  modelsCount?: number;
  usingServerEnv?: boolean;
  activeModel?: string;
  apiVersion?: 'v1beta' | 'v1';
  error?: string;
}

function parseGoogleErrorDetail(rawMsg?: string): {
  code?: number;
  status?: string;
  message: string;
} {
  const text = String(rawMsg || '').trim();
  if (!text) return { message: '' };
  try {
    const parsed = JSON.parse(text) as {
      error?: { code?: number; status?: string; message?: string };
      message?: string;
    };
    if (parsed?.error?.message) {
      return {
        code: parsed.error.code,
        status: parsed.error.status,
        message: parsed.error.message.trim(),
      };
    }
    if (parsed?.message) {
      return { message: parsed.message.trim() };
    }
  } catch {
    // not JSON, fall back to clean text
  }
  return { message: text.replace(/\s+/g, ' ').slice(0, 180) };
}

function isInvalidKeyError(status: number, rawMsg: string): boolean {
  const lower = rawMsg.toLowerCase();
  return (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated')
  );
}

function formatGeminiHttpError(
  status: number,
  rawMsg?: string,
  triedModels?: string[]
): string {
  const detail = parseGoogleErrorDetail(rawMsg);
  const conciseReason = detail.message || 'Unknown Gemini error';
  const effectiveStatus = detail.code && status === 500 ? detail.code : status;
  const triedSuffix =
    triedModels && triedModels.length > 0
      ? ` [Tried: ${triedModels.slice(0, 8).join(', ')}${triedModels.length > 8 ? ` +${triedModels.length - 8}` : ''}]`
      : '';

  if (isInvalidKeyError(effectiveStatus, conciseReason)) {
    return `Gemini API Key अमान्य या restricted है (HTTP ${effectiveStatus || 403}): ${conciseReason.slice(0, 140)}${triedSuffix}। "🔑 Set API Key" में सही Key सेव करें — तब तक Excel/CSV Import, Manual Khatabook और Supabase Sync चालू हैं।`;
  }
  if (effectiveStatus === 404) {
    return `Gemini model/endpoint उपलब्ध नहीं है (HTTP 404): ${conciseReason.slice(0, 150)}${triedSuffix}। "🔑 Set API Key" में Model बदलें या Retry करें — Excel/CSV Import और Manual Khatabook Entry चालू हैं।`;
  }
  if (effectiveStatus === 400) {
    return `Gemini request अमान्य है (HTTP 400): ${conciseReason.slice(0, 150)}${triedSuffix}`;
  }
  if (effectiveStatus === 429) {
    return `Gemini API quota / rate limit समाप्त है (HTTP 429): ${conciseReason.slice(0, 120)}${triedSuffix}। कृपया Google AI Studio में अपना billing/quota चेक करें या दूसरा Google AI Studio billing project चुनें — तब तक "Excel / CSV Import" और "Manual Khatabook Entry" चालू हैं।`;
  }
  if (effectiveStatus === 0) {
    return `Gemini से नेटवर्क संपर्क नहीं हो पाया: ${conciseReason.slice(0, 140)}${triedSuffix}। Internet जांचें या Retry Scan दबाएं — Excel/CSV Import और Manual Khatabook चालू हैं।`;
  }
  return `Gemini AI त्रुटि (HTTP ${effectiveStatus}): ${conciseReason.slice(0, 150)}${triedSuffix} — Excel/CSV Import और Manual Khatabook चालू हैं।`;
}

function scoreDiscoveredModel(name: string): number {
  const n = normalizeGeminiModelId(name).toLowerCase();
  if (n === 'gemini-3.5-flash-lite' || n.includes('3.5-flash-lite')) return 200;
  if (n === 'gemini-3.5-flash' || n.includes('3.5-flash')) return 190;
  if (n === 'gemini-2.5-flash-lite' || n.includes('2.5-flash-lite')) return 160;
  if (n === 'gemini-2.5-flash' || n.includes('2.5-flash')) return 150;
  if (n.includes('3.1-flash-lite')) return 140;
  if (n.includes('4-hydrogen')) return 135;
  if (n.includes('flash-latest')) return 110;
  if (n.includes('flash') && !n.includes('2.0') && !n.includes('1.5')) return 80;
  if (n.includes('2.0') || n.includes('1.5') || n.includes('thinking') || n.includes('exp')) return -50;
  return 20;
}

async function fetchModelsFromEndpoint(
  key: string,
  apiVersion: 'v1beta' | 'v1',
  signal?: AbortSignal
): Promise<{
  ok: boolean;
  status: number;
  rawErr: string;
  models: string[];
}> {
  const resp = await fetch(
    `https://generativelanguage.googleapis.com/${apiVersion}/models?key=${encodeURIComponent(key)}`,
    { signal }
  );
  if (!resp.ok) {
    const rawErr = await resp.text().catch(() => resp.statusText);
    return { ok: false, status: resp.status, rawErr, models: [] };
  }
  const data = (await resp.json().catch(() => ({}))) as {
    models?: Array<{ name: string; supportedGenerationMethods?: string[] }>;
  };
  const models = (data.models || [])
    .filter((m) =>
      !m.supportedGenerationMethods ||
      m.supportedGenerationMethods.includes('generateContent')
    )
    .map((m) => normalizeGeminiModelId(m.name))
    .filter(
      (n) =>
        n.includes('gemini') &&
        !n.includes('gemini-2.0') &&
        !n.includes('gemini-1.5') &&
        !n.includes('embedding') &&
        !n.includes('tts') &&
        !n.includes('imagen') &&
        !n.includes('lyria') &&
        !n.includes('veo')
    );

  models.sort((a, b) => scoreDiscoveredModel(b) - scoreDiscoveredModel(a));

  return { ok: true, status: resp.status, rawErr: '', models };
}

async function probeModelMetadata(
  key: string,
  model: string,
  apiVersion: 'v1beta' | 'v1'
): Promise<{ ok: boolean; status: number; rawErr: string }> {
  const cleanModel = normalizeGeminiModelId(model);
  const resp = await fetch(
    `https://generativelanguage.googleapis.com/${apiVersion}/models/${encodeURIComponent(cleanModel)}?key=${encodeURIComponent(key)}`
  );
  if (resp.ok) return { ok: true, status: resp.status, rawErr: '' };
  const rawErr = await resp.text().catch(() => resp.statusText);
  return { ok: false, status: resp.status, rawErr };
}

async function verifyKeyDirectWithGemini(
  key: string,
  preferredModel?: string
): Promise<KeyCheckResult> {
  const cleanKey = sanitizeGeminiApiKey(key);
  const candidates = getEffectiveGeminiModels(preferredModel);
  const primaryModel = candidates[0] || PRIMARY_DEFAULT_GEMINI_MODEL;
  const triedModels: string[] = [];
  try {
    let check = await fetchModelsFromEndpoint(cleanKey, 'v1beta');
    let usedVer: 'v1beta' | 'v1' = 'v1beta';
    if (!check.ok && check.status === 404) {
      const v1Check = await fetchModelsFromEndpoint(cleanKey, 'v1');
      if (v1Check.ok) {
        check = v1Check;
        usedVer = 'v1';
      }
    }
    if (!check.ok) {
      triedModels.push(`${primaryModel} (${usedVer})`);
      return {
        ok: false,
        savedLocally: true,
        activeModel: primaryModel,
        apiVersion: usedVer,
        error: formatGeminiHttpError(check.status, check.rawErr, triedModels),
      };
    }

    let resolvedModel = candidates.find((c) => check.models.includes(c)) || '';
    if (!resolvedModel) {
      for (const ver of ['v1beta', 'v1'] as const) {
        triedModels.push(`${primaryModel} (${ver})`);
        const probe = await probeModelMetadata(cleanKey, primaryModel, ver);
        if (probe.ok) {
          resolvedModel = primaryModel;
          usedVer = ver;
          break;
        }
      }
    }
    if (!resolvedModel) {
      resolvedModel = check.models[0] || primaryModel;
    }

    return {
      ok: true,
      savedLocally: true,
      modelsCount: check.models.length,
      activeModel: resolvedModel,
      apiVersion: usedVer,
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

export async function verifyGeminiApiKey(
  apiKey?: string,
  preferredModel?: string
): Promise<KeyCheckResult> {
  const candidate = sanitizeGeminiApiKey(apiKey) || getStoredGeminiApiKey();
  const cleanPreferred =
    normalizeGeminiModelId(preferredModel) || getStoredGeminiModel() || PRIMARY_DEFAULT_GEMINI_MODEL;
  const headers = getHeaders();
  if (candidate) {
    headers['x-gemini-api-key'] = candidate;
  }
  headers['x-gemini-model'] = cleanPreferred;

  try {
    const res = await fetch('/api/gemini/verify-key', {
      method: 'POST',
      headers,
      body: JSON.stringify({ apiKey: candidate, preferredModel: cleanPreferred }),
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
      return await verifyKeyDirectWithGemini(candidate, cleanPreferred);
    }

    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      missingKey?: boolean;
      modelsCount?: number;
      usingServerEnv?: boolean;
      activeModel?: string;
      apiVersion?: 'v1beta' | 'v1';
      upstreamStatus?: number;
      triedModels?: string[];
      error?: string;
    };

    if (!res.ok || !body.ok) {
      if (candidate) setStoredGeminiApiKey(candidate);
      return {
        ok: false,
        savedLocally: Boolean(candidate),
        missingKey: Boolean(body.missingKey),
        activeModel: body.activeModel || cleanPreferred,
        apiVersion: body.apiVersion,
        error:
          body.error ||
          formatGeminiHttpError(body.upstreamStatus || res.status, undefined, body.triedModels),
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
      activeModel: body.activeModel || cleanPreferred,
      apiVersion: body.apiVersion || 'v1beta',
    };
  } catch (err) {
    if (candidate) {
      setStoredGeminiApiKey(candidate);
      return await verifyKeyDirectWithGemini(candidate, cleanPreferred);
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
    return `You are a fast, precision Indian Hindi (Devanagari), Marathi (मराठी), Gujarati (ગુજરાતી), and English/Hinglish Khatabook, Bank Statement, and Traditional Hindu Bahi-Khata / Handwritten Register OCR extractor.
Existing Shop Accounts (context only — NEVER overwrite handwritten names with a guessed account or placeholder):
${accList || '(none)'}
CRITICAL STRICT LINE-PAIRING, HANDWRITING & ACCURACY RULES:
1. STRICT SAME-LINE HORIZONTAL LOCK (NEVER SWAP, GUESS, OR MERGE LINES): Read strictly TOP TO BOTTOM (lineNumber: 1, 2, 3...) and on EACH line read LEFT TO RIGHT across the exact same visual horizontal baseline. Keep EACH distinct line (e.g. "<amount> ) <name>") as its OWN separate row in rows[] — NEVER sum/merge two different lines into one row, NEVER swap adjacent lines, and NEVER misread shop/cash names like "केश गल्ला" / "कैश गल्ला" / "PNB FD" as a person's name!
2. ZERO PLACEHOLDER NAMES: NEVER output "Account 1", "Account 7", "Party 1", "Party N", "Customer 2", "Item 3", "Khata 1", or similar placeholders. Leave "partyName": "" if genuinely missing rather than guessing.
3. EXACT HANDWRITTEN DIGITS & ORIGINAL SCRIPT: Read every handwritten digit carefully from the actual ink (especially 5 vs 8, 0 vs 6, 2 vs 3, Devanagari ०-९, Gujarati ૦-૯) into clean ASCII numbers without rounding or altering digits. Preserve "partyName" in its exact written script (Hindi/Devanagari, Marathi, Gujarati, or English/mixed) and put verbatim handwritten snippets in "rawText".
4. MULTI-LINE ROJMEL / BAHI-KHATA: When a page lists multiple names or shop accounts across lines, set "reportType": "rojmel" (or "multi_customer") and keep each line's own exact partyName. Put calculation/break-up sub-numbers in "breakdown" rather than spawning fake rows or overwriting the main line's amount.
5. COLUMN ALIGNMENT: "Diya/दिया/उधार/नाम/खर्च/ઉધાર/આપ્યા/નામે/ખર્ચ/You Gave/Dr" -> debit; "Mila/मिला/लिया/जमा/આવ્યા/જમા/મેળવ્યા/You Got/Cr" -> credit.
Extract rows[] with { lineNumber: number, date: "YYYY-MM-DD", partyName, particulars, breakdown, rawText, debit, credit, balance, balanceSide: "Dr"|"Cr"|null, utr } plus accountHint, reportType, openingBalance, openingBalanceSide, closingBalance, closingBalanceSide, partySummaries[]. Return valid JSON only.`;
  }
  return `You are Dhanlaxmi Smart Hisab AI for an Indian CSC / E-Mitra shop.
Available Shop Accounts:
${accList}
DIRECTION RULES:
- Outgoing ("X ko diye", "nikala", "kharcha kiya", "wapis diya"): NEVER use "debit" on Cash Galla / Bank Assets (use "transfer" from Cash/Bank -> Party/Loan, or "credit" on Cash/Bank to reduce Asset).
- Incoming ("X se liye", "wapis aaye", "jama kiye", "prapt hue"): Opposite of "diye" (use "transfer" from Party/Loan -> Cash/Bank, or "debit" on Asset for direct deposit).
Modes: "aeps" | "dmt" | "debit" | "credit" | "transfer".
Return valid JSON only: { "transcript": string, "mode": string, "amount": number, "fee": number, "fromAccountId": string, "toAccountId": string, "itrClass": "dukan_kharch"|"loan_emi"|"ghar_kharch"|"party_other", "note": string, "utr": string, "confidence": number }`;
}

async function directGeminiGenerate<T>(
  apiKey: string,
  systemInstruction: string,
  parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }>,
  jsonMode: boolean,
  signal?: AbortSignal,
  fastMode = false,
  preferredModel?: string
): Promise<{ text: string; modelUsed: string; parsed?: T }> {
  const cleanKey = sanitizeGeminiApiKey(apiKey);
  if (!cleanKey) {
    throw new Error(
      'Gemini API Key सेट नहीं है। ऊपर "🔑 Set API Key" दबाकर अपनी Key सेव करें — Excel/CSV Import और Manual Khatabook चालू हैं।'
    );
  }

  let lastStatus = 0;
  let lastErrMsg = 'Gemini request failed';
  let bestStatus = 0;
  let bestErrMsg = '';
  const recordDirectErr = (status: number, msg: string) => {
    lastStatus = status;
    lastErrMsg = msg;
    const priority = (s: number) =>
      s === 401 || s === 403 ? 5 : s === 429 ? 4 : s === 504 ? 3 : s === 400 || s === 502 ? 2 : s === 0 ? 1 : 2;
    if (!bestStatus && status === 0) {
      bestStatus = 0;
      bestErrMsg = msg;
    } else if (!bestErrMsg || (status === 404 && bestStatus === 404 ? false : priority(status) >= priority(bestStatus))) {
      bestStatus = status;
      bestErrMsg = msg;
    }
  };
  const triedModels: string[] = [];
  const attemptedSignatures = new Set<string>();

  const runCandidate = async (
    model: string,
    apiVersion: 'v1beta' | 'v1'
  ): Promise<{ text: string; modelUsed: string; parsed?: T } | null> => {
    const cleanModel = normalizeGeminiModelId(model);
    if (!cleanModel) return null;
    const sig = `${apiVersion}:${cleanModel}`;
    if (attemptedSignatures.has(sig)) return null;
    attemptedSignatures.add(sig);
    triedModels.push(`${cleanModel} (${apiVersion})`);

    if (signal?.aborted) {
      const abortErr = new Error('Scan stopped by user');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    const useZeroThinking = jsonMode && cleanModel.includes('2.5');
    const buildPayload = (includeZeroThinking: boolean) =>
      apiVersion === 'v1beta'
        ? {
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents: [{ role: 'user', parts }],
            generationConfig: jsonMode
              ? {
                  responseMimeType: 'application/json',
                  temperature: 0,
                  maxOutputTokens: 8192,
                  ...(includeZeroThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
                }
              : undefined,
          }
        : {
            contents: [
              {
                role: 'user',
                parts: [{ text: `${systemInstruction}\n\n---\n` }, ...parts],
              },
            ],
          };

    try {
      const sendFetch = (payload: unknown) =>
        fetch(
          `https://generativelanguage.googleapis.com/${apiVersion}/models/${encodeURIComponent(
            cleanModel
          )}:generateContent?key=${encodeURIComponent(cleanKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal,
            body: JSON.stringify(payload),
          }
        );

      let resp = await sendFetch(buildPayload(useZeroThinking));
      if (!resp.ok && resp.status === 400 && useZeroThinking) {
        const previewErr = await resp.text().catch(() => '');
        if (previewErr.toLowerCase().includes('thinking')) {
          resp = await sendFetch(buildPayload(false));
        } else {
          recordDirectErr(resp.status, previewErr);
          return null;
        }
      }

      if (!resp.ok) {
        const errBodyText = await resp.text().catch(() => resp.statusText);
        recordDirectErr(resp.status, errBodyText);
        if (isInvalidKeyError(resp.status, errBodyText)) {
          throw new Error(formatGeminiHttpError(resp.status, errBodyText, triedModels));
        }
        // Stop immediately on HTTP 429 quota/rate-limit to avoid wasting quota on extra fallback calls
        if (resp.status === 429 || errBodyText.toLowerCase().includes('quota') || errBodyText.toLowerCase().includes('resource_exhausted')) {
          throw new Error(formatGeminiHttpError(429, errBodyText, triedModels));
        }
        // Retry next model/version on 404, 400 (model/schema unsupported), or 5xx
        if (
          resp.status === 404 ||
          resp.status === 400 ||
          resp.status >= 500
        ) {
          return null;
        }
        throw new Error(formatGeminiHttpError(resp.status, errBodyText, triedModels));
      }

      const json = (await resp.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text =
        json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      if (!jsonMode) {
        return { text, modelUsed: `${cleanModel} (${apiVersion})` };
      }
      const cleaned = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
      if (!cleaned) {
        recordDirectErr(502, 'Empty response from Gemini (content blocked or empty output)');
        return null;
      }
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(cleaned);
      } catch {
        const firstBrace = cleaned.indexOf('{');
        const lastBrace = cleaned.lastIndexOf('}');
        let recovered: unknown = null;
        if (firstBrace !== -1 && lastBrace > firstBrace) {
          try {
            recovered = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
          } catch {
            recovered = null;
          }
        }
        if (!recovered) {
          const rowsKeyIdx = cleaned.indexOf('"rows"');
          const bracketIdx = rowsKeyIdx !== -1 ? cleaned.indexOf('[', rowsKeyIdx) : -1;
          if (bracketIdx !== -1) {
            const prefix = cleaned.slice(Math.max(0, firstBrace), bracketIdx);
            const hintMatch = prefix.match(/"accountHint"\s*:\s*"([^"]*)"/);
            const repMatch = prefix.match(/"reportType"\s*:\s*"([^"]*)"/);
            const body = cleaned.slice(bracketIdx + 1);
            const recoveredRows: unknown[] = [];
            let depth = 0;
            let inStr = false;
            let escaped = false;
            let objStart = -1;
            for (let idx = 0; idx < body.length; idx++) {
              const ch = body[idx];
              if (escaped) {
                escaped = false;
                continue;
              }
              if (ch === '\\' && inStr) {
                escaped = true;
                continue;
              }
              if (ch === '"') {
                inStr = !inStr;
                continue;
              }
              if (inStr) continue;
              if (ch === '{') {
                if (depth === 0) objStart = idx;
                depth++;
              } else if (ch === '}') {
                depth--;
                if (depth === 0 && objStart !== -1) {
                  try {
                    recoveredRows.push(JSON.parse(body.slice(objStart, idx + 1)));
                  } catch {
                    // ignore partial object
                  }
                  objStart = -1;
                }
              }
            }
            if (recoveredRows.length > 0) {
              recovered = {
                accountHint: hintMatch?.[1] || '',
                reportType: repMatch?.[1] || 'multi_customer',
                rows: recoveredRows,
              };
            }
          }
        }
        if (!recovered) {
          throw new SyntaxError('Malformed JSON');
        }
        parsedJson = recovered;
      }
      return {
        text,
        modelUsed: `${cleanModel} (${apiVersion})`,
        parsed: parsedJson as T,
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      if (
        err instanceof Error &&
        (err.message.includes('HTTP 401') ||
          err.message.includes('HTTP 403') ||
          err.message.includes('HTTP 429') ||
          err.message.includes('अमान्य'))
      ) {
        throw err;
      }
      if (err instanceof SyntaxError) {
        recordDirectErr(502, 'Model returned invalid JSON format');
      } else {
        recordDirectErr(0, err instanceof Error ? err.message : 'Network error calling Gemini API');
      }
      return null;
    }
  };

  // Phase 1: Try gemini-3.5-flash-lite first (or override), then ordered fallback candidates on v1beta
  const initialModels = getEffectiveGeminiModels(preferredModel);
  for (const model of initialModels) {
    const out = await runCandidate(model, 'v1beta');
    if (out) return out;
  }

  // Phase 2: Dynamically discover available generateContent models for this API key (skip in fastMode)
  if (!fastMode) {
    try {
      const discBeta = await fetchModelsFromEndpoint(cleanKey, 'v1beta', signal);
      if (!discBeta.ok && isInvalidKeyError(discBeta.status, discBeta.rawErr)) {
        throw new Error(formatGeminiHttpError(discBeta.status, discBeta.rawErr, triedModels));
      }
      if (discBeta.ok && discBeta.models.length > 0) {
        for (const m of discBeta.models.slice(0, 4)) {
          const out = await runCandidate(m, 'v1beta');
          if (out) return out;
        }
      }

      const discV1 = await fetchModelsFromEndpoint(cleanKey, 'v1', signal);
      if (discV1.ok && discV1.models.length > 0) {
        for (const m of discV1.models.slice(0, 3)) {
          const out = await runCandidate(m, 'v1');
          if (out) return out;
        }
      }
    } catch (discErr) {
      if (discErr instanceof Error && discErr.name === 'AbortError') throw discErr;
      if (
        discErr instanceof Error &&
        (discErr.message.includes('HTTP 401') ||
          discErr.message.includes('HTTP 403') ||
          discErr.message.includes('HTTP 429'))
      ) {
        throw discErr;
      }
    }
  }

  // Phase 3: Try ordered models on v1 endpoint as fallback (skip on 429 or fastMode 504)
  if (bestStatus !== 429 && !(fastMode && bestStatus === 504)) {
    for (const model of initialModels) {
      const out = await runCandidate(model, 'v1');
      if (out) return out;
    }
  }

  throw new Error(formatGeminiHttpError(bestStatus || lastStatus, bestErrMsg || lastErrMsg, triedModels));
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
  preferredModel?: string;
}): Promise<{ data: T; rawText: string; modelUsed: string }> {
  const controller = new AbortController();
  const isFastScan = params.task === 'scanner_page' || params.task === 'khatabook';
  const timeoutMs = params.timeoutMs ?? (isFastScan ? 24000 : 45000);
  const preferredModel = normalizeGeminiModelId(params.preferredModel) || getStoredGeminiModel();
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

  const tryDirectBrowserCall = async () => {
    const key = getStoredGeminiApiKey();
    if (!key) return null;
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
    const direct = await directGeminiGenerate<T>(
      key,
      sys,
      parts,
      true,
      controller.signal,
      isFastScan,
      preferredModel
    );
    return {
      data: direct.parsed as T,
      rawText: direct.text,
      modelUsed: direct.modelUsed,
    };
  };

  try {
    const { signal: _s, ...payloadBody } = params;
    let res: Response;
    try {
      res = await fetch('/api/gemini/extract', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ ...payloadBody, timeoutMs, preferredModel }),
        signal: controller.signal,
      });
    } catch (fetchErr) {
      if (fetchErr instanceof Error && fetchErr.name === 'AbortError') throw fetchErr;
      // Only try direct browser call when local backend endpoint is unreachable (static build / network error)
      const directRes = await tryDirectBrowserCall();
      if (directRes) return directRes;
      throw new Error(
        `Network / Backend Error: ${fetchErr instanceof Error ? fetchErr.message : 'Unable to reach Gemini proxy'}`
      );
    }

    if (res.ok) {
      return (await res.json()) as { data: T; rawText: string; modelUsed: string };
    }

    const errBody = (await res.json().catch(() => null)) as {
      error?: string;
      upstreamStatus?: number;
      triedModels?: string[];
    } | null;

    // Only invoke direct client fallback if /api/gemini/extract route itself returned 404 without upstream JSON
    const endpointMissing = res.status === 404 && !errBody?.error && !errBody?.upstreamStatus;
    if (endpointMissing) {
      const directRes = await tryDirectBrowserCall();
      if (directRes) return directRes;
      throw new Error(
        'Gemini API Key सेट नहीं है। ऊपर "🔑 Set API Key" बटन दबाकर अपनी Key सेव करें — Excel/CSV Import, Digital PDF और Manual Khatabook चालू हैं।'
      );
    }

    throw new Error(
      errBody?.error ||
        formatGeminiHttpError(
          errBody?.upstreamStatus || res.status,
          res.statusText,
          errBody?.triedModels
        )
    );
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      if (timedOut) {
        throw new Error(
          `AI scan timed out (${Math.round(timeoutMs / 1000)}s) [Model: ${
            preferredModel || PRIMARY_DEFAULT_GEMINI_MODEL
          }]. Retry Scan दबाएं या 1–2 पेज बैच स्कैन करें।`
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
  preferredModel?: string;
}): Promise<{ reply: string; modelUsed: string }> {
  const preferredModel = normalizeGeminiModelId(params.preferredModel) || getStoredGeminiModel();
  const tryDirectChat = async () => {
    const key = getStoredGeminiApiKey();
    if (!key) return null;
    const conversation = params.messages
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
      .join('\n\n');
    const sys = `You are Dhanlaxmi Smart Hisab AI — an expert Indian CA, Tally Dr./Cr. accountant, and CSC/E-Mitra shop advisor. Reply in the user's language (Hindi, Hinglish, or English) with ₹ formatting based strictly on:\n${params.ledgerContext}`;
    const direct = await directGeminiGenerate(
      key,
      sys,
      [{ text: conversation || 'Namaste! Mere shop ka aaj ka hisab batao.' }],
      false,
      undefined,
      false,
      preferredModel
    );
    return { reply: direct.text, modelUsed: direct.modelUsed };
  };

  try {
    let res: Response;
    try {
      res = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ ...params, preferredModel }),
      });
    } catch {
      const directRes = await tryDirectChat();
      if (directRes) return directRes;
      throw new Error('Unable to reach Gemini AI chat backend — manual accounting remains active.');
    }

    if (res.ok) {
      return (await res.json()) as { reply: string; modelUsed: string };
    }
    const errBody = (await res.json().catch(() => null)) as {
      error?: string;
      upstreamStatus?: number;
      triedModels?: string[];
    } | null;

    const endpointMissing = res.status === 404 && !errBody?.error && !errBody?.upstreamStatus;
    if (endpointMissing) {
      const directRes = await tryDirectChat();
      if (directRes) return directRes;
      throw new Error(
        'Gemini API Key सेट नहीं है। ऊपर "🔑 Set API Key" बटन दबाकर अपनी Key सेव करें — Manual Accounting, Khatabook और Supabase Sync चालू हैं।'
      );
    }

    throw new Error(
      errBody?.error ||
        formatGeminiHttpError(
          errBody?.upstreamStatus || res.status,
          res.statusText,
          errBody?.triedModels
        )
    );
  } catch (err) {
    if (err instanceof Error) throw err;
    throw new Error('AI Chat unavailable — manual accounting and Supabase sync remain active.');
  }
}
