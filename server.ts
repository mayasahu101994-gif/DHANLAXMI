import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const SUPABASE_URL = 'https://mwixxkbszlzrqjvwhdri.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_xB7oO6xsbQKI8uvz-RPcuw_28lcEkBr';
const DEFAULT_SHOP_ID = 'DHANLAXMI-SHOP';

const supabaseServer = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const PRIMARY_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
];
const FAST_OCR_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
];
const discoveredModelsByKeyPrefix = new Map<string, { ts: number; models: string[] }>();

function normalizeServerModelId(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/^(?:models\/)+/gi, '');
}

function getServerModelCandidates(preferredModel?: string | null, fastOcr = false): string[] {
  const base = fastOcr ? FAST_OCR_MODELS : PRIMARY_MODELS;
  const override = normalizeServerModelId(preferredModel);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const candidate of [override, ...base]) {
    const clean = normalizeServerModelId(candidate);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

function scoreServerModel(name: string): number {
  const n = normalizeServerModelId(name).toLowerCase();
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

function sanitizeServerKey(raw?: string | null): string {
  return String(raw || '').replace(/\s+/g, '');
}

function parseServerGeminiErr(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err || 'Gemini error');
  const statusMatch = raw.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
  let status = statusMatch ? Number(statusMatch[1]) : 500;
  let message = raw;
  const jsonStart = raw.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart)) as {
        error?: { code?: number; message?: string };
      };
      if (parsed?.error?.code) status = parsed.error.code;
      if (parsed?.error?.message) message = parsed.error.message;
    } catch {
      // ignore non-JSON suffix
    }
  }
  const lower = message.toLowerCase();
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('unauthenticated')
  ) {
    status = status === 500 ? 401 : status;
  } else if (lower.includes('permission_denied')) {
    status = status === 500 ? 403 : status;
  } else if (lower.includes('not found') || lower.includes('not_found')) {
    status = 404;
  }
  return { status, message: message.replace(/\s+/g, ' ').slice(0, 180) };
}

function isInvalidKeyMessage(status: number, message: string): boolean {
  const lower = message.toLowerCase();
  return (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated')
  );
}

function isFallbackWorthyError(err: unknown): boolean {
  const { status, message } = parseServerGeminiErr(err);
  if (isInvalidKeyMessage(status, message)) return false;
  const lower = message.toLowerCase();
  return (
    status === 404 ||
    status === 400 ||
    status === 429 ||
    status >= 500 ||
    lower.includes('not found') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('quota')
  );
}

async function discoverModels(apiKey: string): Promise<string[]> {
  const cacheKey = apiKey.slice(-10) || 'default';
  const cached = discoveredModelsByKeyPrefix.get(cacheKey);
  if (cached && Date.now() - cached.ts < 5 * 60 * 1000 && cached.models.length > 0) {
    return cached.models;
  }
  for (const ver of ['v1beta', 'v1'] as const) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/${ver}/models?key=${encodeURIComponent(apiKey)}`
      );
      if (!resp.ok) continue;
      const json = (await resp.json()) as {
        models?: Array<{ name: string; supportedGenerationMethods?: string[] }>;
      };
      const list = (json.models || [])
        .filter(
          (m) =>
            !m.supportedGenerationMethods ||
            m.supportedGenerationMethods.includes('generateContent')
        )
        .map((m) => normalizeServerModelId(m.name))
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
      list.sort((a, b) => scoreServerModel(b) - scoreServerModel(a));
      if (list.length > 0) {
        discoveredModelsByKeyPrefix.set(cacheKey, { ts: Date.now(), models: list });
        return list;
      }
    } catch {
      // try next version
    }
  }
  return [...PRIMARY_MODELS];
}

class GeminiFallbackError extends Error {
  status: number;
  triedModels: string[];
  constructor(message: string, status: number, triedModels: string[]) {
    super(message);
    this.status = status;
    this.triedModels = triedModels;
  }
}

async function callGeminiWithFallback(
  apiKey: string,
  options: {
    systemInstruction: string;
    parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }>;
    jsonMode?: boolean;
    fastOcr?: boolean;
    timeoutMs?: number;
    preferredModel?: string;
  }
): Promise<{ text: string; modelUsed: string }> {
  const cleanKey = sanitizeServerKey(apiKey);
  const ai = new GoogleGenAI({
    apiKey: cleanKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const triedModels: string[] = [];
  const attemptedSignatures = new Set<string>();
  let lastStatus = 500;
  let lastMsg = 'No Gemini model succeeded';
  let bestStatus = 0;
  let bestMsg = '';
  const recordErr = (status: number, msg: string) => {
    lastStatus = status;
    lastMsg = msg;
    const priority = (s: number) =>
      s === 401 || s === 403 ? 5 : s === 429 ? 4 : s === 504 ? 3 : s === 400 || s === 502 ? 2 : 1;
    if (!bestStatus || (status === 404 && bestStatus === 404 ? false : priority(status) >= priority(bestStatus))) {
      bestStatus = status;
      bestMsg = msg;
    }
  };
  const perModelTimeoutMs = options.timeoutMs
    ? Math.max(10000, Math.min(35000, Math.round(options.timeoutMs * 0.78)))
    : options.fastOcr
    ? 20000
    : 25000;

  const tryList = async (models: string[]): Promise<{ text: string; modelUsed: string } | null> => {
    for (const rawModel of models) {
      const model = normalizeServerModelId(rawModel);
      if (!model) continue;
      const sig = `v1beta:${model}`;
      if (attemptedSignatures.has(sig)) continue;
      attemptedSignatures.add(sig);
      triedModels.push(`${model} (v1beta)`);
      const useZeroThinking = Boolean(options.fastOcr && model.includes('2.5'));
      try {
        const runCall = (withZeroThinking: boolean) =>
          ai.models.generateContent({
            model,
            contents: { parts: options.parts },
            config: {
              systemInstruction: options.systemInstruction,
              ...(options.fastOcr ? { temperature: 0, maxOutputTokens: 8192 } : {}),
              ...(options.jsonMode ? { responseMimeType: 'application/json' } : {}),
              ...(withZeroThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
            },
          });

        const raceTimeout = (p: ReturnType<typeof runCall>) =>
          Promise.race([
            p,
            new Promise<never>((_, reject) =>
              setTimeout(
                () => reject(new Error(`504 Model ${model} timed out after ${Math.round(perModelTimeoutMs / 1000)}s`)),
                perModelTimeoutMs
              )
            ),
          ]);

        let response;
        try {
          response = await raceTimeout(runCall(useZeroThinking));
        } catch (innerErr) {
          const parsedInner = parseServerGeminiErr(innerErr);
          if (useZeroThinking && parsedInner.status === 400 && parsedInner.message.toLowerCase().includes('thinking')) {
            response = await raceTimeout(runCall(false));
          } else {
            throw innerErr;
          }
        }
        return { text: response.text || '', modelUsed: `${model} (v1beta)` };
      } catch (err: unknown) {
        const parsed = parseServerGeminiErr(err);
        recordErr(parsed.status, parsed.message);
        if (isInvalidKeyMessage(parsed.status, parsed.message)) {
          throw new GeminiFallbackError(
            `Gemini API Key अमान्य या restricted है (HTTP ${parsed.status}): ${parsed.message} [Tried: ${triedModels.join(', ')}]`,
            parsed.status,
            triedModels
          );
        }
        // Stop immediately on HTTP 429 quota/rate-limit so we don't waste quota retrying other models
        if (parsed.status === 429 || parsed.message.toLowerCase().includes('quota') || parsed.message.toLowerCase().includes('resource_exhausted')) {
          throw new GeminiFallbackError(
            `Gemini API quota / rate limit समाप्त (HTTP 429): ${parsed.message} [Tried: ${triedModels.join(', ')}]. Google AI Studio में billing/quota चेक करें या दूसरा Google AI Studio billing project चुनें — Excel / CSV Import और Manual Khatabook Entry चालू हैं।`,
            429,
            triedModels
          );
        }
        if (options.fastOcr && parsed.status === 504) {
          throw new GeminiFallbackError(
            `AI scan timed out (${Math.round(perModelTimeoutMs / 1000)}s, HTTP 504): ${parsed.message} [Tried: ${triedModels.join(', ')}]`,
            504,
            triedModels
          );
        }
        if (isFallbackWorthyError(err)) {
          await new Promise((r) => setTimeout(r, 80));
          continue;
        }
        throw new GeminiFallbackError(
          `Gemini error (HTTP ${parsed.status}): ${parsed.message} [Tried: ${triedModels.join(', ')}]`,
          parsed.status,
          triedModels
        );
      }
    }
    return null;
  };

  const primaryList = getServerModelCandidates(options.preferredModel, Boolean(options.fastOcr));
  const primaryRes = await tryList(primaryList);
  if (primaryRes) return primaryRes;

  let remaining: string[] = [];
  if (!options.fastOcr) {
    const discovered = await discoverModels(cleanKey);
    remaining = discovered.filter((m) => !attemptedSignatures.has(`v1beta:${m}`)).slice(0, 3);
    if (remaining.length > 0) {
      const discRes = await tryList(remaining);
      if (discRes) return discRes;
    }
  }

  // Final v1 REST fallback in case v1beta rejected model or systemInstruction (skip if already 429 or 504 in fastOcr)
  const skipV1 = bestStatus === 429 || (Boolean(options.fastOcr) && bestStatus === 504);
  if (!skipV1) {
    const v1Candidates = Array.from(
      new Set([...primaryList, ...(remaining[0] ? [remaining[0]] : [])].map(normalizeServerModelId).filter(Boolean))
    );
    for (const model of v1Candidates) {
      const v1Sig = `v1:${model}`;
      if (attemptedSignatures.has(v1Sig)) continue;
      attemptedSignatures.add(v1Sig);
      try {
        triedModels.push(`${model} (v1)`);
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1/models/${encodeURIComponent(
            model
          )}:generateContent?key=${encodeURIComponent(cleanKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(perModelTimeoutMs),
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [{ text: `${options.systemInstruction}\n\n---\n` }, ...options.parts],
                },
              ],
            }),
          }
        );
        if (resp.ok) {
          const data = (await resp.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const text =
            data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
          return { text, modelUsed: `${model} (v1)` };
        }
        const errText = await resp.text().catch(() => resp.statusText);
        const parsedRestErr = parseServerGeminiErr(errText);
        const effStatus = resp.status || parsedRestErr.status;
        recordErr(effStatus, parsedRestErr.message || resp.statusText);
        if (isInvalidKeyMessage(effStatus, parsedRestErr.message)) {
          throw new GeminiFallbackError(
            `Gemini API Key अमान्य या restricted है (HTTP ${effStatus}): ${parsedRestErr.message} [Tried: ${triedModels.join(', ')}]`,
            effStatus,
            triedModels
          );
        }
        if (effStatus === 429 || parsedRestErr.message.toLowerCase().includes('quota') || parsedRestErr.message.toLowerCase().includes('resource_exhausted')) {
          throw new GeminiFallbackError(
            `Gemini API quota / rate limit समाप्त (HTTP 429): ${parsedRestErr.message || resp.statusText} [Tried: ${triedModels.join(', ')}]. Google AI Studio में billing/quota चेक करें या दूसरा Google AI Studio billing project चुनें — Excel / CSV Import और Manual Khatabook Entry चालू हैं।`,
            429,
            triedModels
          );
        }
      } catch (restErr) {
        if (restErr instanceof GeminiFallbackError) throw restErr;
        const msg = restErr instanceof Error ? restErr.message : 'REST fallback failed';
        const status = msg.toLowerCase().includes('timeout') || msg.toLowerCase().includes('abort') ? 504 : 502;
        recordErr(status, msg);
      }
    }
  }

  const finalStatus = bestStatus || lastStatus;
  const finalMsg = bestMsg || lastMsg;
  throw new GeminiFallbackError(
    `Gemini API error (HTTP ${finalStatus}): ${finalMsg} [Tried: ${triedModels.slice(0, 8).join(', ')}]`,
    finalStatus,
    triedModels
  );
}

function parseJsonWithRecovery(rawText: string): unknown {
  const cleaned = (rawText || '').replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  if (!cleaned) {
    throw new Error('502 Empty response from Gemini (content blocked or empty output).');
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      } catch {
        // Attempt recovery of truncated rows array on huge dense pages
      }
    }
    const rowsKeyIdx = cleaned.indexOf('"rows"');
    if (rowsKeyIdx !== -1) {
      const bracketIdx = cleaned.indexOf('[', rowsKeyIdx);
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
        for (let i = 0; i < body.length; i++) {
          const ch = body[i];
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
            if (depth === 0) objStart = i;
            depth++;
          } else if (ch === '}') {
            depth--;
            if (depth === 0 && objStart !== -1) {
              try {
                recoveredRows.push(JSON.parse(body.slice(objStart, i + 1)));
              } catch {
                // skip malformed object
              }
              objStart = -1;
            }
          }
        }
        if (recoveredRows.length > 0) {
          return {
            accountHint: hintMatch?.[1] || '',
            reportType: repMatch?.[1] || 'multi_customer',
            rows: recoveredRows,
          };
        }
      }
    }
    throw new Error('502 Gemini returned malformed JSON. Splitting or retrying page may resolve this.');
  }
}

function extractUtrFromText(text: string): string | null {
  const m =
    text.match(/(?:utr|ref(?:\s*no)?|rrn|txn(?:\s*id)?|upi)[:\s#-]*([0-9]{12})/i) ||
    text.match(/\b([0-9]{12})\b/);
  return m ? m[1] : null;
}

function parseSmsPayload(rawText: string, sourceApp: string) {
  const text = (rawText || '').trim();
  const lower = text.toLowerCase();

  // Amount parsing: Rs. 1,500.00 / INR 2500 / ₹500
  const amtMatch =
    text.match(/(?:rs\.?|inr|₹)\s*([0-9,]+(?:\.[0-9]{1,2})?)/i) ||
    text.match(/(?:credited|debited|received|paid|sent)\s*(?:with|of|for)?\s*(?:rs\.?|inr|₹)?\s*([0-9,]+(?:\.[0-9]{1,2})?)/i);

  const amount = amtMatch ? Math.round(Number(amtMatch[1].replace(/,/g, ''))) : 0;

  let detectedType: 'CREDIT' | 'DEBIT' | 'AEPS' | 'DMT' = 'CREDIT';
  if (lower.includes('aeps') || lower.includes('cash withdrawal')) {
    detectedType = 'AEPS';
  } else if (
    lower.includes('debited') ||
    lower.includes('spent') ||
    lower.includes('paid to') ||
    lower.includes('sent to') ||
    lower.includes('withdrawn')
  ) {
    detectedType = 'DEBIT';
  } else if (
    lower.includes('credited') ||
    lower.includes('received') ||
    lower.includes('deposited') ||
    lower.includes('a/c cr')
  ) {
    detectedType = 'CREDIT';
  }

  const utr = extractUtrFromText(text);
  return { amount, detectedType, utr, sourceApp: sourceApp || 'Android SMS' };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'dhanlaxmi-smart-hisab-ai' });
  });

  const resolvePublicOrDistFile = (filename: string): string | null => {
    const candidates = [
      path.resolve(__dirname, 'public', filename),
      path.resolve(__dirname, 'dist', filename),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
    return null;
  };

  app.get('/api/export/app-zip', (_req, res) => {
    const filePath = resolvePublicOrDistFile('dhanlaxmi-smart-hisab-ai-full-code.zip');
    if (!filePath) {
      res.status(404).json({ error: 'ZIP archive not found' });
      return;
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="dhanlaxmi-smart-hisab-ai-full-code.zip"'
    );
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(filePath);
  });

  app.get('/api/export/master-prompt', (_req, res) => {
    const filePath = resolvePublicOrDistFile('dhanlaxmi-master-prompt.txt');
    if (!filePath) {
      res.status(404).json({ error: 'Master prompt file not found' });
      return;
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="dhanlaxmi-master-prompt.txt"'
    );
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(filePath);
  });

  app.get('/api/export/full-code-txt', (_req, res) => {
    const filePath = resolvePublicOrDistFile('dhanlaxmi-full-code-bundle.txt');
    if (!filePath) {
      res.status(404).json({ error: 'Full code text bundle not found' });
      return;
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="dhanlaxmi-full-code-bundle.txt"'
    );
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(filePath);
  });

  // Verify Gemini API key server-side across v1beta & v1 with gemini-3.5-flash-lite priority
  app.post('/api/gemini/verify-key', async (req, res) => {
    try {
      const providedKey = sanitizeServerKey(String(req.body?.apiKey || req.header('x-gemini-api-key') || ''));
      const envKey = sanitizeServerKey(String(process.env.GEMINI_API_KEY || ''));
      const keyToTest = providedKey || envKey;
      const preferredModel =
        normalizeServerModelId(
          String(req.body?.preferredModel || req.body?.model || req.header('x-gemini-model') || '')
        ) || PRIMARY_MODELS[0];

      if (!keyToTest) {
        res.status(200).json({
          ok: false,
          missingKey: true,
          activeModel: preferredModel,
          error:
            'No API key configured yet — paste your Gemini API key or set GEMINI_API_KEY. Manual accounting, Supabase sync, and local/saved features remain active.',
        });
        return;
      }

      const triedModels: string[] = [];
      let usedVersion: 'v1beta' | 'v1' = 'v1beta';
      let resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(keyToTest)}`
      );
      if (!resp.ok && resp.status === 404) {
        const v1Resp = await fetch(
          `https://generativelanguage.googleapis.com/v1/models?key=${encodeURIComponent(keyToTest)}`
        );
        if (v1Resp.ok) {
          resp = v1Resp;
          usedVersion = 'v1';
        }
      }
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        const parsedErr = parseServerGeminiErr(errText);
        triedModels.push(`${preferredModel} (${usedVersion})`);
        res.status(200).json({
          ok: false,
          upstreamStatus: resp.status,
          activeModel: preferredModel,
          apiVersion: usedVersion,
          triedModels,
          error:
            resp.status === 404
              ? `Gemini model list returned HTTP 404: ${parsedErr.message || 'Endpoint/model unavailable'} [Tried: ${triedModels.join(', ')}]. Check your key at https://aistudio.google.com/apikey — Manual accounting and Supabase sync remain active.`
              : `Key validation returned HTTP ${resp.status}: ${parsedErr.message || 'Invalid or restricted key.'} [Tried: ${triedModels.join(', ')}]`,
        });
        return;
      }
      const data = (await resp.json()) as {
        models?: Array<{ name: string; supportedGenerationMethods?: string[] }>;
      };
      const listedModels = (data.models || [])
        .filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent'))
        .map((m) => normalizeServerModelId(m.name));

      const candidates = getServerModelCandidates(preferredModel, false);
      let activeModel = candidates.find((c) => listedModels.includes(c)) || '';
      if (!activeModel) {
        for (const ver of ['v1beta', 'v1'] as const) {
          triedModels.push(`${preferredModel} (${ver})`);
          const probe = await fetch(
            `https://generativelanguage.googleapis.com/${ver}/models/${encodeURIComponent(preferredModel)}?key=${encodeURIComponent(keyToTest)}`
          );
          if (probe.ok) {
            activeModel = preferredModel;
            usedVersion = ver;
            break;
          }
        }
      }
      if (!activeModel) {
        const ranked = [...listedModels].sort((a, b) => scoreServerModel(b) - scoreServerModel(a));
        activeModel = ranked[0] || preferredModel;
      }

      res.json({
        ok: true,
        modelsCount: data.models?.length || 0,
        activeModel,
        apiVersion: usedVersion,
        usingServerEnv: !providedKey && Boolean(envKey),
      });
    } catch (err: unknown) {
      res.status(200).json({
        ok: false,
        error:
          err instanceof Error
            ? `${err.message} — manual accounting and Supabase sync remain active.`
            : 'Network error verifying key — manual accounting and Supabase sync remain active.',
      });
    }
  });

  // MacroDroid / SMS / UPI Notification Webhook
  app.post('/api/sms-webhook', async (req, res) => {
    try {
      const body = req.body || {};
      const rawText = String(body.raw_text || body.message || body.text || body.notification || '').trim();
      const sourceApp = String(body.source_app || body.app || body.sender || 'MacroDroid SMS').trim();
      const shopId = String(body.shop_id || DEFAULT_SHOP_ID).trim();
      const autoPost = Boolean(body.auto_post);

      if (!rawText) {
        res.status(400).json({ error: 'raw_text is required' });
        return;
      }

      const parsed = parseSmsPayload(rawText, sourceApp);
      if (!parsed.amount || parsed.amount <= 0) {
        res.status(422).json({ error: 'Could not detect a valid transaction amount in SMS text' });
        return;
      }

      // Duplicate Alert Shield: check 12-digit UTR & 3-minute window
      const { data: recentAlerts } = await supabaseServer
        .from('pending_alerts')
        .select('id, raw_text, detected_amount, status, created_at')
        .eq('shop_id', shopId)
        .order('created_at', { ascending: false })
        .limit(40);

      const { data: recentTxs } = await supabaseServer
        .from('shop_transactions')
        .select('id, note, amount, created_at')
        .eq('shop_id', shopId)
        .order('created_at', { ascending: false })
        .limit(40);

      const nowMs = Date.now();
      const threeMinMs = 3 * 60 * 1000;

      if (parsed.utr) {
        const dupAlert = (recentAlerts || []).find(
          (a) =>
            a.status !== 'dismissed' &&
            a.status !== 'kyc_vault' &&
            String(a.raw_text || '').includes(parsed.utr!)
        );
        const dupTx = (recentTxs || []).find((t) => String(t.note || '').includes(parsed.utr!));
        if (dupAlert || dupTx) {
          res.json({
            ok: true,
            duplicateBlocked: true,
            reason: `UTR ${parsed.utr} already exists`,
          });
          return;
        }
      }

      const timeDup = (recentAlerts || []).find((a) => {
        const age = Math.abs(nowMs - new Date(a.created_at).getTime());
        return (
          age <= threeMinMs &&
          Math.abs(Number(a.detected_amount) - parsed.amount) < 0.01 &&
          a.status !== 'dismissed' &&
          a.status !== 'kyc_vault'
        );
      });
      if (timeDup) {
        res.json({
          ok: true,
          duplicateBlocked: true,
          reason: `Duplicate ₹${parsed.amount} blocked within 3-minute shield`,
        });
        return;
      }

      // Suggest matching accounts from shop_accounts
      const { data: accounts } = await supabaseServer
        .from('shop_accounts')
        .select('id, name, category, balance')
        .eq('shop_id', shopId);

      const accList = accounts || [];
      const lower = rawText.toLowerCase();
      const cashAcc = accList.find((a) => a.name.toLowerCase().includes('cash galla')) || accList[0];
      const upiBankAcc =
        accList.find((a) => a.name.toLowerCase().includes('upi bank')) ||
        accList.find((a) => a.category.toLowerCase().includes('bank')) ||
        cashAcc;

      let matchedBank = upiBankAcc;
      if (lower.includes('digikhata') || lower.includes('dighikhata') || lower.includes('paypoint')) {
        matchedBank =
          accList.find((a) => a.name.toLowerCase().includes('paypoint') && a.name.toLowerCase().includes('digikhata')) ||
          accList.find((a) => a.name.toLowerCase().includes('digikhata') || a.name.toLowerCase().includes('dighikhata')) ||
          upiBankAcc;
      } else if (lower.includes('emitra') || lower.includes('e-mitra')) {
        matchedBank = accList.find((a) => a.name.toLowerCase().includes('e-mitra') || a.name.toLowerCase().includes('emitra')) || upiBankAcc;
      } else if (lower.includes('sbi card')) {
        matchedBank = accList.find((a) => a.name.toLowerCase().includes('sbi card')) || upiBankAcc;
      } else if (lower.includes('hdfc')) {
        matchedBank = accList.find((a) => a.name.toLowerCase().includes('hdfc')) || upiBankAcc;
      } else if (lower.includes('axis')) {
        matchedBank = accList.find((a) => a.name.toLowerCase().includes('axis')) || upiBankAcc;
      } else if (lower.includes('sbi')) {
        matchedBank = accList.find((a) => a.name.toLowerCase().includes('sbi bank')) || upiBankAcc;
      } else if (lower.includes('airtel')) {
        matchedBank = accList.find((a) => a.name.toLowerCase().includes('airtel')) || upiBankAcc;
      }

      const suggestedFrom = matchedBank?.id || null;
      const suggestedTo = matchedBank?.id || cashAcc?.id || null;

      const { data: insertedAlert, error: insertErr } = await supabaseServer
        .from('pending_alerts')
        .insert({
          shop_id: shopId,
          source_app: parsed.sourceApp,
          raw_text: rawText,
          detected_type: parsed.detectedType,
          detected_amount: parsed.amount,
          suggested_from_account: suggestedFrom,
          suggested_to_account: suggestedTo,
          status: autoPost && matchedBank ? 'posted' : 'pending',
        })
        .select()
        .single();

      if (insertErr) {
        res.status(500).json({ error: insertErr.message });
        return;
      }

      if (autoPost && matchedBank) {
        const isDebit = parsed.detectedType === 'DEBIT';
        // Single-account Credit or Debit on matchedBank
        // Wait: bank SMS "credited" means money entered bank (Dr. Bank -> balance - amount),
        // bank SMS "debited" means money left bank (Cr. Bank -> balance + amount)
        const bankDelta = isDebit ? parsed.amount : -parsed.amount;
        const newBal = Number(matchedBank.balance || 0) + bankDelta;
        await supabaseServer
          .from('shop_accounts')
          .update({ balance: newBal })
          .eq('id', matchedBank.id)
          .eq('shop_id', shopId);

        await supabaseServer.from('shop_transactions').insert({
          shop_id: shopId,
          from_account_id: matchedBank.id,
          to_account_id: matchedBank.id,
          amount: parsed.amount,
          fee: 0,
          note: `[Auto SMS] ${rawText.slice(0, 180)}`,
          staff: 'Suraj',
          source: isDebit ? 'Direct Add (Auto SMS Bank Debit)' : 'Direct Debit (Auto SMS Bank Credit)',
        });
      }

      res.json({ ok: true, alert: insertedAlert, autoPosted: autoPost });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Webhook failed' });
    }
  });

  // Gemini Extraction Route (Receipt, Voice, Audio Transcribe, PDF/Register Scanner, Khatabook)
  app.post('/api/gemini/extract', async (req, res) => {
    try {
      const apiKey = sanitizeServerKey(req.header('x-gemini-api-key') || process.env.GEMINI_API_KEY || '');
      if (!apiKey) {
        res.status(401).json({
          upstreamStatus: 401,
          error:
            'Gemini API Key सेट नहीं है। ऊपर "🔑 Set API Key" बटन दबाकर Key सेव करें, या Digital Khatabook PDF / Excel-CSV / Manual Entry उपयोग करें।',
        });
        return;
      }

      const {
        task,
        text,
        imageBase64,
        mimeType,
        audioBase64,
        audioMimeType,
        accountsContext = [],
        systemPrompt,
        timeoutMs,
        preferredModel,
      } = req.body || {};
      const resolvedPreferredModel = normalizeServerModelId(
        String(preferredModel || req.header('x-gemini-model') || '')
      );

      const accList = (accountsContext as Array<{ id: string; name: string; category: string }>)
        .map((a) => `${a.id}: ${a.name} (${a.category})`)
        .join('\n');

      let sys = systemPrompt;
      if (!sys) {
        if (task === 'scanner_page' || task === 'khatabook') {
          sys = `You are a high-speed, precision Indian Hindi (Devanagari), Marathi (मराठी), Gujarati (ગુજરાતી), and English/Hinglish Khatabook, OkCredit, Vyapar, Bank Statement, and Traditional Hindu Bahi-Khata / Handwritten Rojmel Register OCR extractor.
Existing Shop Accounts (for context only — NEVER force-replace a handwritten name with a different shop account or numbered placeholder):
${accList || '(none)'}

CRITICAL STRICT LINE-PAIRING, HANDWRITING & ACCURACY RULES:
1. STRICT SAME-LINE HORIZONTAL LOCK (NEVER SWAP, GUESS, OR MERGE LINES):
   - Read strictly TOP TO BOTTOM ("lineNumber": 1, 2, 3...) and on EACH line read LEFT TO RIGHT across the exact same visual horizontal baseline before moving down to the next line.
   - Keep EACH distinct handwritten/printed entry line as its OWN separate row in "rows[]". NEVER sum or merge two different lines into one row, and NEVER carry one line's name onto an adjacent line!
   - On Bahi-Khata / Rojmel lines like "<amount> ) <name>" or "<amount> - <name>" or "<name> <amount>", pair each line's amount ONLY with the exact name written on THAT same line.
   - Carefully distinguish shop/cash accounts (such as "केश गल्ला", "कैश गल्ला", "Cash Galla", "रोकड़", "PNB FD", "SBI") from customer/party names (such as "जगदीश", "माया", "संजय", "સંજય") — NEVER misread "केश गल्ला" as a person's name or merge it with another line!
   - ZERO PLACEHOLDERS: NEVER invent or output placeholder names like "Account 1", "Account 7", "Party 1", "Party N", "Customer 2", "Item 3", "Khata 1", or "Entry 4". If no name is written or legible on a line and it is not under an explicit 0-amount Khatedar heading above, set "partyName": "" instead of guessing!
2. EXACT HANDWRITTEN DIGITS & ORIGINAL SCRIPT NAMES (NO ROUNDING, NO TRANSLATION):
   - Inspect every handwritten digit carefully from the actual ink (especially 5 vs 8, 0 vs 6, 2 vs 3, 4 vs 9, Indian commas like X,XX,XXX, Devanagari ०-९, Gujarati ૦-૯, "/-" suffixes) and transcribe digit-for-digit into clean ASCII numbers without rounding, dropping zeroes, or guessing from memory.
   - Preserve "partyName" in its EXACT original written script (Hindi/Devanagari, Marathi, Gujarati, or English/mixed) — do NOT replace regional script names with guessed English or different names!
   - Copy the verbatim handwritten line snippet into "rawText" when helpful so every original word/number is preserved.
3. CALCULATION & BREAK-UP NUMBERS STAY IN "breakdown" (NO FAKE SEPARATE ACCOUNTS):
   - If a line or an indented sub-line right below it shows calculation/break-up numbers (e.g., "+2,000 +500", sub-totals, or break-up figures supporting that single entry), record those break-up numbers inside "breakdown" (and/or "particulars") on THAT main entry.
   - NEVER spawn separate fake accounts/rows for break-up numbers, and NEVER overwrite the main line's true amount with a smaller break-up component!
4. TRADITIONAL BAHI-KHATA & REGISTER LINE SPLITTING:
   - Only when a 0-amount Khatedar heading is written above stacked/indented sub-amounts (with no other name on those sub-lines), repeat that Khatedar's exact written name in "partyName".
   - Extract each genuine distinct line (Cash/केश गल्ला/रोकड़, Bank/PNB FD/SBI, Portal, Card, or individual party) as its own separate row with its exact paired amount.
5. SINGLE vs MULTI-PARTY IDENTIFICATION:
   - If the entire page clearly belongs to ONE single customer/party with no other parties/shop accounts listed, set "reportType": "single_customer", "accountHint" to that exact party name, and copy it into each row's "partyName".
   - If the page lists MULTIPLE distinct lines/parties OR a mix of shop accounts & parties (Rojmel / Bahi-Khata), set "reportType": "rojmel" (or "multi_customer") and put each row's exact paired name in "partyName" (and per-party totals in "partySummaries").
   - If Bank Passbook/Statement, set "reportType": "bank_statement" and "accountHint" to the bank name.
6. STRICT COLUMN ALIGNMENT (HINDI + MARATHI + GUJARATI + ENGLISH):
   - "You Gave" / "Diya" / "दिया" / "उधार" / "नाम" / "नामे" / "लेना" / "बाकी" / "खर्च" / "ઉધાર" / "આપ્યા" / "નામે" / "ખર્ચ" / "Debit" / Asset balance => "debit" ("credit": 0).
   - "You Got" / "Mila" / "Liya" / "Jama" / "मिला" / "लिया" / "जमा" / "आया" / "देना" / "આવ્યા" / "જમા" / "મેળવ્યા" / "Credit" / Liability / Credit Card => "credit" ("debit": 0).
   - Bank Statement: "Withdrawal / Dr" => "debit", "Deposit / Cr" => "credit".
   - Balance side: "You will get" / "Lena" / "लेना" / "बाकी" / "લેવાના" / "Dr" => "Dr"; "You will give" / "Dena" / "देना" / "આપવાના" / "Cr" => "Cr".
7. CONCISE OUTPUT & SUMMARY FILTERING:
   - Keep JSON compact & accurate: concise "particulars", "breakdown" when calculation/break-up digits exist, "rawText" when handwritten/regional script differs, omit empty "utr", omit "balance"/"balanceSide" if not printed.
   - Skip pure total/summary lines from "rows": "Opening Balance", "Closing Balance", "Page Total", "Subtotal", "Grand Total", "Total", "कुल योग", "योग", "કુલ સરવાળો", "સરવાળો", "पिछला बाकी", "अंतिम शेष", "Balance B/F", "Balance C/F", "T&C Apply". Put Opening/Closing into "openingBalance"/"closingBalance".
   - If a real transaction shares the SAME date as Opening Balance, KEEP that real transaction row.

Return valid JSON only:
{
  "accountHint": "string",
  "reportType": "single_customer" | "multi_customer" | "bank_statement" | "rojmel",
  "openingBalance": number or null,
  "openingBalanceSide": "Dr" | "Cr" | null,
  "closingBalance": number or null,
  "closingBalanceSide": "Dr" | "Cr" | null,
  "partySummaries": [
    {
      "partyName": "string",
      "openingBalance": number or null,
      "openingSide": "Dr" | "Cr" | null,
      "closingBalance": number or null,
      "closingSide": "Dr" | "Cr" | null
    }
  ],
  "rows": [
    {
      "lineNumber": number,
      "date": "YYYY-MM-DD",
      "partyName": "exact written name in original script (NEVER 'Account 1' or 'Party N')",
      "particulars": "concise summary",
      "breakdown": "optional calculation/break-up numbers on same or next line",
      "rawText": "optional short verbatim snippet if handwritten/Hindi/Marathi/Gujarati",
      "debit": number,
      "credit": number,
      "balance": number or null,
      "balanceSide": "Dr" | "Cr" | null,
      "utr": "12-digit UTR only if present"
    }
  ]
}`;
        } else {
          sys = `You are Dhanlaxmi Smart Hisab AI for an Indian CSC / E-Mitra / SBI Sewa Kendra shop.
Understand Hindi, Hinglish, and English voice commands, audio recordings, or UPI/AEPS/Bank screenshots.
Available Shop Accounts:
${accList}

CRITICAL ACCOUNTING & DIRECTION RULES:
- Tally single-sign balances: Asset Dr. is negative (increasing Asset = "debit", decreasing Asset = "credit").
- OUTGOING ("X ko diye", "X ko payment kiya", "cash nikala", "kharcha kiya", "wapis diya"):
  * NEVER use single-account "debit" on Cash Galla or Bank Assets (that falsely increases Cash!).
  * If party/account exists -> use "transfer" with fromAccountId = Cash Galla/Bank (Cr. -Asset) and toAccountId = Party/Loan (Dr.).
  * If single-account expense/cash-out from Cash Galla -> use "credit" on Cash Galla (+Cr. reduces Cash) with itrClass ("dukan_kharch" or "ghar_kharch").
- INCOMING ("X se liye", "X se wapis aaye", "jama kiye", "prapt hue", "wapsi aayi"):
  * Opposite direction from "diye"!
  * If party/loan exists -> use "transfer" with fromAccountId = Party/Loan (Cr.) and toAccountId = Cash Galla/Bank (Dr. +Asset).
  * If direct bank/cash deposit ("SBI me jama kiye") -> use "debit" on that Asset account (Dr. +Asset).
- Modes:
  * "aeps": Cash Withdrawal (fromAccountId = Cash Galla, toAccountId = Portal/Bank).
  * "dmt": Money Transfer (fromAccountId = Portal/Bank, toAccountId = Cash Galla).
  * "debit": Increases Asset Dr. / Udhari Dr. / Reduces Loan.
  * "credit": Reduces Asset Cr. / Reduces Udhari / Increases Loan Cr.
  * "transfer": fromAccountId (Cr.) -> toAccountId (Dr.).

Return valid JSON only:
{
  "transcript": "exact Hindi/English text understood",
  "mode": "aeps" | "dmt" | "debit" | "credit" | "transfer",
  "amount": number,
  "fee": number,
  "fromAccountId": "matching id from Available Shop Accounts or empty",
  "toAccountId": "matching id from Available Shop Accounts or empty",
  "itrClass": "dukan_kharch" | "loan_emi" | "ghar_kharch" | "party_other",
  "note": "concise bilingual note",
  "utr": "12-digit UTR if present else empty string",
  "confidence": number
}`;
        }
      }

      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
      if (imageBase64 && mimeType) {
        parts.push({ inlineData: { mimeType, data: imageBase64 } });
      }
      if (audioBase64 && audioMimeType) {
        parts.push({ inlineData: { mimeType: audioMimeType, data: audioBase64 } });
      }
      parts.push({
        text: text || 'Extract the structured financial JSON data carefully.',
      });

      const result = await callGeminiWithFallback(apiKey, {
        systemInstruction: sys,
        parts,
        jsonMode: true,
        fastOcr: true,
        timeoutMs: typeof timeoutMs === 'number' ? timeoutMs : undefined,
        preferredModel: resolvedPreferredModel || undefined,
      });

      const parsed = parseJsonWithRecovery(result.text);
      res.json({ data: parsed, rawText: result.text, modelUsed: result.modelUsed });
    } catch (err: unknown) {
      if (err instanceof GeminiFallbackError) {
        res.status(err.status >= 400 && err.status < 600 ? err.status : 500).json({
          upstreamStatus: err.status,
          triedModels: err.triedModels,
          error: err.message,
        });
        return;
      }
      const parsedErr = parseServerGeminiErr(err);
      res.status(parsedErr.status >= 400 && parsedErr.status < 600 ? parsedErr.status : 500).json({
        upstreamStatus: parsedErr.status,
        error: `Gemini AI Error (HTTP ${parsedErr.status}): ${parsedErr.message}`,
      });
    }
  });

  // Gemini Multi-turn Hisab Assistant Chat Route
  app.post('/api/gemini/chat', async (req, res) => {
    try {
      const apiKey = sanitizeServerKey(req.header('x-gemini-api-key') || process.env.GEMINI_API_KEY || '');
      if (!apiKey) {
        res.status(401).json({
          upstreamStatus: 401,
          error: 'Gemini API key not configured. Click "🔑 Set API Key" in the top workspace toolbar.',
        });
        return;
      }

      const { messages = [], ledgerContext = '', preferredModel } = req.body || {};
      const resolvedPreferredModel = normalizeServerModelId(
        String(preferredModel || req.header('x-gemini-model') || '')
      );
      const conversation = (messages as Array<{ role: string; content: string }>)
        .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
        .join('\n\n');

      const sys = `You are Dhanlaxmi Smart Hisab AI — an expert Indian CA, Tally Dr./Cr. accountant, and CSC/E-Mitra shop advisor.
Reply clearly in the user's language (Hindi, Hinglish, or English) with Indian Rupee (₹) formatting.
Always base your figures strictly on the LIVE SHOP LEDGER CONTEXT provided below. Never invent numbers.

LIVE SHOP LEDGER CONTEXT:
${ledgerContext}`;

      const result = await callGeminiWithFallback(apiKey, {
        systemInstruction: sys,
        parts: [{ text: conversation || 'Namaste! Mere shop ka aaj ka hisab batao.' }],
        jsonMode: false,
        preferredModel: resolvedPreferredModel || undefined,
      });

      res.json({ reply: result.text, modelUsed: result.modelUsed });
    } catch (err: unknown) {
      if (err instanceof GeminiFallbackError) {
        res.status(err.status >= 400 && err.status < 600 ? err.status : 500).json({
          upstreamStatus: err.status,
          triedModels: err.triedModels,
          error: err.message,
        });
        return;
      }
      const parsedErr = parseServerGeminiErr(err);
      res.status(parsedErr.status >= 400 && parsedErr.status < 600 ? parsedErr.status : 500).json({
        upstreamStatus: parsedErr.status,
        error: `Gemini Chat Error (HTTP ${parsedErr.status}): ${parsedErr.message}`,
      });
    }
  });

  const httpServer = http.createServer(app);

  const runningUnderTsx = process.execArgv.some((arg) => arg.includes('tsx'));
  const isDevLifecycle = process.env.npm_lifecycle_event === 'dev';
  const isDeployedCloudRun = Boolean(
    process.env.K_SERVICE && !process.env.K_SERVICE.startsWith('ais-dev-')
  );
  const isDevMode =
    !isDeployedCloudRun &&
    process.env.NODE_ENV !== 'production' &&
    (isDevLifecycle || runningUnderTsx);

  if (isDevMode) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: { server: httpServer } },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (!fs.existsSync(indexPath)) {
        res.status(503).send('Application build not found. Run npm run build.');
        return;
      }
      res.sendFile(indexPath);
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Dhanlaxmi Smart Hisab AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
