import 'dotenv/config';
import express from 'express';
import fs from 'fs';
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
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-flash-latest',
];
let cachedDiscoveredModels: string[] | null = null;

function isFallbackWorthyError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg.includes('404') ||
    msg.includes('400') ||
    msg.includes('429') ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('not found') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('resource_exhausted') ||
    msg.includes('rate limit') ||
    msg.includes('quota')
  );
}

async function discoverModels(apiKey: string): Promise<string[]> {
  if (cachedDiscoveredModels && cachedDiscoveredModels.length > 0) {
    return cachedDiscoveredModels;
  }
  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
    );
    if (!resp.ok) return ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-flash-latest'];
    const json = (await resp.json()) as {
      models?: Array<{ name: string; supportedGenerationMethods?: string[] }>;
    };
    const list = (json.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''))
      .filter(
        (n) =>
          n.includes('gemini') &&
          !n.includes('embedding') &&
          !n.includes('tts') &&
          !n.includes('image')
      );
    list.sort((a, b) => {
      const score = (n: string) =>
        (n.includes('3.5-flash-lite') ? 100 : 0) +
        (n.includes('3.5-flash') ? 90 : 0) +
        (n.includes('flash-latest') ? 85 : 0) +
        (n.includes('2.5-flash-lite') ? 80 : 0) +
        (n.includes('2.5-flash') ? 70 : 0) +
        (n.includes('flash') ? 50 : 0) +
        (n.includes('hydrogen') ? 40 : 0);
      return score(b) - score(a);
    });
    cachedDiscoveredModels =
      list.length > 0 ? list : ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-flash-latest'];
    return cachedDiscoveredModels;
  } catch {
    return ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-flash-latest'];
  }
}

async function callGeminiWithFallback(
  apiKey: string,
  options: {
    systemInstruction: string;
    parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }>;
    jsonMode?: boolean;
  }
): Promise<{ text: string; modelUsed: string }> {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const tryList = async (models: string[]) => {
    let lastErr: unknown = null;
    for (const model of models) {
      try {
        const generatePromise = ai.models.generateContent({
          model,
          contents: { parts: options.parts },
          config: {
            systemInstruction: options.systemInstruction,
            ...(options.jsonMode ? { responseMimeType: 'application/json' } : {}),
          },
        });
        const response = await Promise.race([
          generatePromise,
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`504 Model ${model} timed out after 20s`)), 20000)
          ),
        ]);
        return { text: response.text || '', modelUsed: model };
      } catch (err: unknown) {
        lastErr = err;
        if (isFallbackWorthyError(err)) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        throw err;
      }
    }
    throw lastErr || new Error('No Gemini model succeeded');
  };

  try {
    return await tryList(PRIMARY_MODELS);
  } catch (err: unknown) {
    if (isFallbackWorthyError(err)) {
      const discovered = await discoverModels(apiKey);
      const remaining = discovered.filter((m) => !PRIMARY_MODELS.includes(m)).slice(0, 2);
      if (remaining.length > 0) {
        return await tryList(remaining);
      }
    }
    throw err;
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

  // Verify Gemini API key server-side (zero browser calls to generativelanguage.googleapis.com)
  app.post('/api/gemini/verify-key', async (req, res) => {
    try {
      const providedKey = String(req.body?.apiKey || req.header('x-gemini-api-key') || '').trim();
      const envKey = String(process.env.GEMINI_API_KEY || '').trim();
      const keyToTest = providedKey || envKey;

      if (!keyToTest) {
        res.status(200).json({
          ok: false,
          missingKey: true,
          error:
            'No API key configured yet — paste your Gemini API key or set GEMINI_API_KEY. Manual accounting, Supabase sync, and local/saved features remain active.',
        });
        return;
      }

      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(keyToTest)}`
      );
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        res.status(200).json({
          ok: false,
          upstreamStatus: resp.status,
          error:
            resp.status === 404
              ? 'Gemini model list returned 404 for this key/endpoint — check your key from https://aistudio.google.com/apikey. Manual accounting and Supabase sync remain active.'
              : `Key validation returned status ${resp.status}: ${errText.slice(0, 140) || 'Invalid or restricted key.'}`,
        });
        return;
      }
      const data = (await resp.json()) as { models?: Array<{ name: string }> };
      res.json({
        ok: true,
        modelsCount: data.models?.length || 0,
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
      const apiKey = (req.header('x-gemini-api-key') || process.env.GEMINI_API_KEY || '').trim();
      if (!apiKey) {
        res.status(401).json({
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
      } = req.body || {};

      const accList = (accountsContext as Array<{ id: string; name: string; category: string }>)
        .map((a) => `${a.id}: ${a.name} (${a.category})`)
        .join('\n');

      let sys = systemPrompt;
      if (!sys) {
        if (task === 'scanner_page' || task === 'khatabook') {
          sys = `You are a precision Indian Hindi (Devanagari) + English/Hinglish Khatabook (single & multi-customer PDF), OkCredit, Vyapar, Bank Statement, and Hand-written Rojmel / Daily Register / Balance Sheet OCR extractor.
Existing Shop Accounts (for reference only — keep extracted party/account names faithful to the document):
${accList || '(none)'}

CRITICAL RULES:
1. BILINGUAL HINDI + ENGLISH EXTRACTION:
   - Read handwritten or printed Hindi (Devanagari e.g. "माया विश्वकर्मा", "माया", "सूरज", "गल्ला", "नकद", "उधारी") AND English/Hinglish accurately.
   - Keep each item/customer name faithful in "partyName" / "accountHint".
2. HANDWRITTEN REGISTER / PORTAL / CARD / CASH LINE SPLITTING (CRITICAL):
   - Extract EVERY individual account, portal, bank, cash line, or credit card sub-item as its OWN separate row with its OWN "partyName":
     * Cash / Galla lines ("Cash", "Cash Galla", "गल्ला", "नकद") -> partyName: "Cash Galla" (or exact label).
     * Banks / FD ("SBI", "AU Bank", "BOB", "FD") -> separate row per bank.
     * Portals SEPARATELY ("Airtel", "DigiPay", "A2Z", "CMS E-Stamp", "Digikhata", "PayPoint", "e-Mitra", "Spice Money", "Fino") -> NEVER merge different portals into one combined row!
     * Credit Cards SEPARATELY ("HDFC Card", "Axis Card", "SBI Card", "BharatPe") -> NEVER merge distinct credit card lines together! Put Credit Card / Loan / Dena amounts in "credit" (and "balanceSide": "Cr"), or in "debit" if it is a repayment.
     * Udhaar / Customers / Loans -> separate row per customer/party.
   - INLINE BREAKDOWNS & CALCULATIONS:
     * If a handwritten line shows inline breakdowns like "Airtel 14,500 (+2,000 +500)" or "Cash 45,000 (-3,000 kharch)" or "HDFC 18,000 (+1,200)":
       preserve the full arithmetic breakdown in "particulars" (e.g. "Airtel 14,500 (+2,000 +500)") AND output the final/net line amount cleanly!
3. SINGLE vs MULTI-PARTY IDENTIFICATION:
   - If the entire page/statement belongs to ONE customer/party (e.g. "Suraj", "सूरज", "Maya Vishvkarma"), set "reportType": "single_customer", "accountHint" to that exact party name, and put that same party name in each row's "partyName".
   - If the page lists MULTIPLE customers/parties OR multiple shop accounts/portals/cards on a handwritten Rojmel/register page, set "reportType": "rojmel" (or "multi_customer") and put each row's exact account/portal/party name in "partyName" (and any per-party header opening/closing in "partySummaries").
   - If it is a Bank Passbook/Statement (SBI, HDFC, Axis, etc.), set "reportType": "bank_statement" and "accountHint" to the bank/account name.
4. STRICT COLUMN ALIGNMENT (ZERO COLUMN SHIFT):
   - In Khatabook / Rojmel: "You Gave" / "Diya" / "दिया" / "नाम" / "खर्च" / "Debit" / Asset balance => "debit" (set "credit": 0).
   - "You Got" / "Mila" / "Jama" / "मिला" / "जमा" / "आया" / "Credit" / Liability / Credit Card / Dena => "credit" (set "debit": 0).
   - In Bank Statement: "Withdrawal / Dr" => "debit", "Deposit / Cr" => "credit".
   - For balance sides: "You will get" / "Lena" / "लेना" / "बाकी" / "Dr" => "Dr"; "You will give" / "Dena" / "देना" / "Cr" => "Cr".
5. STRICT NOISE FILTERING:
   - NEVER include non-transaction summary lines inside "rows": skip "Opening Balance", "Closing Balance", "Page Total", "Subtotal", "Sub Total", "Grand Total", "Total", "कुल योग", "योग", "पिछला बाकी", "अंतिम शेष", "Balance B/F", "Balance C/F", "Brought Forward", "Carried Forward", "T&C Apply", or "Statement Summary".
   - Put statement/page Opening Balance into "openingBalance" + "openingBalanceSide", and statement Net/Closing Balance into "closingBalance" + "closingBalanceSide".
6. OPENING BALANCE DATE PROTECTION:
   - If a real transaction shares the SAME date as the Opening Balance line, KEEP that real transaction row and only skip the Opening Balance summary line itself.
7. Preserve exact numeric amounts without altering digits.

Return valid JSON only:
{
  "accountHint": "string or empty",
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
      "date": "YYYY-MM-DD",
      "partyName": "string or empty",
      "particulars": "string",
      "debit": number,
      "credit": number,
      "balance": number or null,
      "balanceSide": "Dr" | "Cr" | null,
      "utr": "12-digit UTR if present else empty string"
    }
  ]
}`;
        } else {
          sys = `You are Dhanlaxmi Smart Hisab AI for an Indian CSC / E-Mitra / SBI Sewa Kendra shop.
Understand Hindi, Hinglish, and English voice commands, audio recordings, or UPI/AEPS/Bank screenshots.
Available Shop Accounts:
${accList}

Modes:
- "aeps": Cash Withdrawal (customer takes cash from Cash Galla, money goes into Portal/Bank). fromAccountId = Cash Galla, toAccountId = Portal/Bank.
- "dmt": Money Transfer (customer gives cash to Cash Galla, Portal/Bank sends money). fromAccountId = Portal/Bank, toAccountId = Cash Galla.
- "debit": Diya / Kharch / Paid / Udhari Given (itrClass: "dukan_kharch" | "loan_emi" | "ghar_kharch" | "party_other").
- "credit": Aaya / Jama / Received.
- "transfer": Khate Se Khate (fromAccountId -> toAccountId).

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
      });

      const cleaned = result.text.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
      let parsed: unknown;
      try {
        parsed = JSON.parse(cleaned);
      } catch {
        const firstBrace = cleaned.indexOf('{');
        const lastBrace = cleaned.lastIndexOf('}');
        if (firstBrace !== -1 && lastBrace > firstBrace) {
          parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
        } else {
          throw new Error('Gemini returned malformed JSON. Retrying page may resolve this.');
        }
      }
      res.json({ data: parsed, rawText: result.text, modelUsed: result.modelUsed });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'AI extraction failed' });
    }
  });

  // Gemini Multi-turn Hisab Assistant Chat Route
  app.post('/api/gemini/chat', async (req, res) => {
    try {
      const apiKey = (req.header('x-gemini-api-key') || process.env.GEMINI_API_KEY || '').trim();
      if (!apiKey) {
        res.status(401).json({
          error: 'Gemini API key not configured. Click "🔑 Set API Key" in the top workspace toolbar.',
        });
        return;
      }

      const { messages = [], ledgerContext = '' } = req.body || {};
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
      });

      res.json({ reply: result.text, modelUsed: result.modelUsed });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'AI chat failed' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Dhanlaxmi Smart Hisab AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
