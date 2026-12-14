import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { callGeminiExtract, getStoredGeminiApiKey } from './geminiClient';
import { addDaysToLocalDate, getLocalDateKey } from './remindersAndEmiVault';
import { normalizeMobileNumber } from './accountMetaVault';
import { normalizeDateStr, parseNumericAmount } from './khatabookReconcile';

try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
} catch {
  // Fallback handled dynamically in openPdfSafely
}

export interface ScannedEmiRow {
  id: string;
  selected: boolean;
  title: string;
  partyName: string;
  mobile: string;
  monthlyAmount: number;
  dueDate: string; // YYYY-MM-DD
  remainingInstallments: number;
  totalInstallments: number;
  autoWhatsAppReminder: boolean;
  rawLine?: string;
}

export interface ScannedUdhariRow {
  id: string;
  selected: boolean;
  customerName: string;
  mobile: string;
  amount: number;
  dueDate: string; // YYYY-MM-DD
  autoWhatsAppReminder: boolean;
  note: string;
  rawLine?: string;
}

export interface BatchScanProgress {
  stage: 'reading' | 'scanning' | 'done';
  currentPage: number;
  totalPages: number;
  message: string;
}

export interface BatchScanResult<T> {
  rows: T[];
  sourceSummary: string;
  usedAi: boolean;
  warnings: string[];
}

function makeRowId(prefix: string, idx: number): string {
  return `${prefix}_${Date.now()}_${idx}_${Math.floor(Math.random() * 1000)}`;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out (${Math.round(ms / 1000)}s)`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function openPdfSafely(arrayBuffer: ArrayBuffer) {
  try {
    const task = pdfjsLib.getDocument({ data: arrayBuffer.slice(0) });
    return await withTimeout(task.promise, 12000, 'PDF load');
  } catch {
    const fallbackTask = pdfjsLib.getDocument({
      data: arrayBuffer.slice(0),
      disableWorker: true,
    } as Parameters<typeof pdfjsLib.getDocument>[0]);
    return await withTimeout(fallbackTask.promise, 15000, 'PDF fallback load');
  }
}

async function compressImageDataUrl(
  dataUrl: string,
  maxDim = 1536,
  quality = 0.84
): Promise<{ dataUrl: string; base64: string; mimeType: string }> {
  const fallback = {
    dataUrl,
    base64: dataUrl.split(',')[1] || '',
    mimeType: 'image/jpeg',
  };
  if (typeof window === 'undefined' || !dataUrl.startsWith('data:image/')) {
    return fallback;
  }
  return withTimeout(
    new Promise<{ dataUrl: string; base64: string; mimeType: string }>((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width || 1024;
          const h = img.naturalHeight || img.height || 768;
          const scale = Math.min(1, maxDim / Math.max(1, w, h));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(w * scale));
          canvas.height = Math.max(1, Math.round(h * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(fallback);
            return;
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const outUrl = canvas.toDataURL('image/jpeg', quality);
          canvas.width = 0;
          canvas.height = 0;
          resolve({
            dataUrl: outUrl,
            base64: outUrl.split(',')[1] || '',
            mimeType: 'image/jpeg',
          });
        } catch {
          resolve(fallback);
        }
      };
      img.onerror = () => resolve(fallback);
      img.src = dataUrl;
    }),
    10000,
    'Image compression'
  ).catch(() => fallback);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Unable to read file "${file.name}"`));
    reader.readAsDataURL(file);
  });
}

function buildTextLinesFromPdfTextItems(
  items: Array<{ str?: string; transform?: number[] }>
): string[] {
  const positioned = items
    .map((it) => ({
      str: String(it.str || '').trim(),
      x: Number(it.transform?.[4] ?? 0),
      y: Number(it.transform?.[5] ?? 0),
    }))
    .filter((it) => it.str.length > 0);

  if (positioned.length === 0) return [];
  positioned.sort((a, b) => b.y - a.y || a.x - b.x);

  const lines: Array<{ y: number; cells: Array<{ x: number; str: string }> }> = [];
  for (const item of positioned) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - item.y) <= 5) {
      last.cells.push({ x: item.x, str: item.str });
    } else {
      lines.push({ y: item.y, cells: [{ x: item.x, str: item.str }] });
    }
  }

  return lines.map((line) => {
    line.cells.sort((a, b) => a.x - b.x);
    return line.cells.map((c) => c.str).join('  ').trim();
  });
}

function normalizeAnyDateToIso(raw: string | undefined | null, fallbackDate: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return fallbackDate;
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;

  // Day-of-month only (e.g. "5", "5th", "Every 10th") -> upcoming occurrence of that day
  const dayOnly = /^(?:every\s*)?(\d{1,2})(?:st|nd|rd|th)?(?:\s*of\s*every\s*month)?$/i.exec(clean);
  if (dayOnly) {
    const dayNum = Math.max(1, Math.min(31, Number(dayOnly[1])));
    const now = new Date();
    const yr = now.getFullYear();
    const mo = now.getMonth();
    const daysInCurr = new Date(yr, mo + 1, 0).getDate();
    const clampedCurr = Math.min(dayNum, daysInCurr);
    if (clampedCurr >= now.getDate()) {
      return `${yr}-${String(mo + 1).padStart(2, '0')}-${String(clampedCurr).padStart(2, '0')}`;
    }
    const nextMo = (mo + 1) % 12;
    const nextYr = yr + (mo === 11 ? 1 : 0);
    const daysInNext = new Date(nextYr, nextMo + 1, 0).getDate();
    return `${nextYr}-${String(nextMo + 1).padStart(2, '0')}-${String(Math.min(dayNum, daysInNext)).padStart(2, '0')}`;
  }

  const normalized = normalizeDateStr(clean);
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return normalized;
  return fallbackDate;
}

function extractMobileFromString(raw: string): string {
  const match = /(?:\+91[\s-]?)?([6-9]\d{9})\b/.exec(raw.replace(/[^\d+\s-]/g, ' '));
  if (match?.[1]) return normalizeMobileNumber(match[1]);
  const loose = /\b(\d{10})\b/.exec(raw);
  if (loose?.[1]) return normalizeMobileNumber(loose[1]);
  return '';
}

function extractDateTokenFromString(raw: string): string {
  const isoMatch = /\b(\d{4}[-/]\d{1,2}[-/]\d{1,2})\b/.exec(raw);
  if (isoMatch?.[1]) return isoMatch[1];
  const dmyMatch = /\b(\d{1,2}[-/]\d{1,2}[-/]\d{2,4})\b/.exec(raw);
  if (dmyMatch?.[1]) return dmyMatch[1];
  const monthTextMatch =
    /\b(\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+\d{2,4})?)\b/i.exec(
      raw
    );
  if (monthTextMatch?.[1]) return monthTextMatch[1];
  return '';
}

// ============================================================================
// LOCAL TEXT PARSERS (Digital PDF text layer / Pasted lists / Offline fallback)
// ============================================================================

export function parseEmiRowsFromRawText(rawText: string): ScannedEmiRow[] {
  const todayKey = getLocalDateKey();
  const defaultDue = addDaysToLocalDate(todayKey, 5);
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 4);

  const out: ScannedEmiRow[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^(sr\.?\s*no|s\.?\s*no|emi\s*name|loan\s*name|particulars|total|page\s+\d)/i.test(line)) {
      continue;
    }

    const mobile = extractMobileFromString(line);
    const withoutMobile = mobile ? line.replace(mobile, ' ') : line;
    const dateToken = extractDateTokenFromString(withoutMobile);
    const dueDate = normalizeAnyDateToIso(dateToken, defaultDue);
    const withoutDate = dateToken ? withoutMobile.replace(dateToken, ' ') : withoutMobile;

    // Installments pattern like 6/12 or 8 left or 10/24
    let remainingInstallments = 12;
    let totalInstallments = 12;
    let cleaned = withoutDate;
    const instRatio = /\b(\d{1,3})\s*\/\s*(\d{1,3})\b/.exec(cleaned);
    if (instRatio) {
      const a = Number(instRatio[1]);
      const b = Number(instRatio[2]);
      if (b >= a && b <= 360) {
        remainingInstallments = Math.max(1, b - a);
        totalInstallments = Math.max(1, b);
      } else {
        remainingInstallments = Math.max(1, a);
        totalInstallments = Math.max(a, b);
      }
      cleaned = cleaned.replace(instRatio[0], ' ');
    } else {
      const remMatch = /\b(\d{1,3})\s*(?:rem|remaining|left|baaki|kist|inst)/i.exec(cleaned);
      if (remMatch) {
        remainingInstallments = Math.max(1, Number(remMatch[1]));
        totalInstallments = Math.max(12, remainingInstallments);
        cleaned = cleaned.replace(remMatch[0], ' ');
      }
    }

    // Extract rupee amounts (ignore serial numbers at very beginning like "1." or "1)")
    const noSerial = cleaned.replace(/^\s*\d{1,3}[.)\]]\s+/, '');
    const amtMatches = Array.from(noSerial.matchAll(/(?:₹|rs\.?\s*)?(\d{1,3}(?:,\d{3})+|\d{3,7})(?:\.\d{1,2})?/gi))
      .map((m) => ({ raw: m[0], val: parseNumericAmount(m[1]) }))
      .filter((x) => x.val >= 100 && x.val <= 50000000);

    if (amtMatches.length === 0) continue;
    // Choose the most plausible EMI amount (usually first/smallest >= 100 if principal + EMI both appear)
    const monthlyAmount =
      amtMatches.length >= 2 && amtMatches[0].val > amtMatches[1].val * 3
        ? amtMatches[1].val
        : amtMatches[0].val;

    let nameCandidate = noSerial;
    for (const am of amtMatches) {
      nameCandidate = nameCandidate.replace(am.raw, ' ');
    }
    nameCandidate = nameCandidate
      .replace(/[|•,:;]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!nameCandidate || nameCandidate.length < 2) continue;
    out.push({
      id: makeRowId('emi_scan', i),
      selected: true,
      title: nameCandidate.slice(0, 60),
      partyName: nameCandidate.slice(0, 50),
      mobile,
      monthlyAmount: Math.round(monthlyAmount),
      dueDate,
      remainingInstallments,
      totalInstallments,
      autoWhatsAppReminder: true,
      rawLine: line,
    });
  }
  return out;
}

export function parseUdhariRowsFromRawText(rawText: string): ScannedUdhariRow[] {
  const todayKey = getLocalDateKey();
  const defaultDue = addDaysToLocalDate(todayKey, 7);
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 3);

  const out: ScannedUdhariRow[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (
      /^(sr\.?\s*no|s\.?\s*no|customer|party|name|mobile|phone|total|grand\s*total|balance|page\s+\d)/i.test(
        line
      )
    ) {
      continue;
    }

    const mobile = extractMobileFromString(line);
    const withoutMobile = mobile ? line.replace(mobile, ' ') : line;
    const dateToken = extractDateTokenFromString(withoutMobile);
    const dueDate = normalizeAnyDateToIso(dateToken, defaultDue);
    const withoutDate = dateToken ? withoutMobile.replace(dateToken, ' ') : withoutMobile;

    const noSerial = withoutDate.replace(/^\s*\d{1,3}[.)\]]\s+/, '');
    const amtMatches = Array.from(
      noSerial.matchAll(/(?:₹|rs\.?\s*)?(\d{1,3}(?:,\d{3})+|\d{2,7})(?:\.\d{1,2})?/gi)
    )
      .map((m) => ({ raw: m[0], val: parseNumericAmount(m[1]) }))
      .filter((x) => x.val >= 1 && x.val <= 50000000);

    if (amtMatches.length === 0) continue;
    const amount = Math.round(amtMatches[amtMatches.length - 1].val);

    let nameCandidate = noSerial;
    for (const am of amtMatches) {
      nameCandidate = nameCandidate.replace(am.raw, ' ');
    }
    nameCandidate = nameCandidate
      .replace(/\b(dr|cr|due|udhari|baki|baaki|pending|you\s*will\s*get|you\s*gave)\b/gi, ' ')
      .replace(/[|•,:;()-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!nameCandidate || nameCandidate.length < 2) continue;
    out.push({
      id: makeRowId('udh_scan', i),
      selected: true,
      customerName: nameCandidate.slice(0, 60),
      mobile,
      amount,
      dueDate,
      autoWhatsAppReminder: true,
      note: '',
      rawLine: line,
    });
  }
  return out;
}

// ============================================================================
// GEMINI AI EXTRACTORS FOR IMAGES & PDFS
// ============================================================================

const EMI_GEMINI_PROMPT = `You are a precision Indian Loan / EMI Schedule & Finance Statement Extractor.
Extract EVERY EMI / recurring monthly installment row from this document or photo (Hindi, Hinglish, or English).
Rules:
1. Extract EVERY distinct EMI row into items[]. Never invent placeholder names like "EMI 1" or "Loan 1".
2. For each EMI row return:
   - title: Clear EMI name / lender + purpose (e.g., "Bajaj Finserv Bike EMI", "HDFC Home Loan", "SBI Car EMI")
   - partyName: Bank / NBFC / Financer name (e.g., "Bajaj Finserv", "HDFC Bank")
   - mobile: 10-digit contact/WhatsApp number if visible, else ""
   - monthlyAmount: Monthly EMI rupee amount as a clean number (no commas/₹)
   - dueDate: Next due date in "YYYY-MM-DD" format. If only a monthly day like "5th" or "10" is shown, convert it to the upcoming date in 2026-12 or next month.
   - remainingInstallments: Number of remaining EMIs (integer, default 12 if unknown)
   - totalInstallments: Total EMIs (integer >= remainingInstallments, default 12 if unknown)
   - rawLine: Short verbatim line snippet from the image/text
Return STRICT valid JSON only:
{ "items": [ { "title": "...", "partyName": "...", "mobile": "", "monthlyAmount": 4500, "dueDate": "2026-12-20", "remainingInstallments": 10, "totalInstallments": 12, "rawLine": "..." } ] }`;

const UDHARI_GEMINI_PROMPT = `You are a precision Indian Handwritten & Printed Udhari List / Khatabook Customer List Extractor (Hindi Devanagari, Hinglish, English).
Extract EVERY customer Udhari row from this list or photo.
Rules:
1. Read strictly TOP TO BOTTOM, keeping EACH line's Customer Name, Mobile Number, Amount, and Due Date locked together — NEVER swap lines or invent placeholders like "Customer 1".
2. Preserve Customer Name accurately in Hindi or English as written.
3. For each customer row return:
   - customerName: Exact customer name
   - mobile: 10-digit mobile number if visible on that row, else ""
   - amount: Pending Udhari amount in rupees as a clean positive number
   - dueDate: Payment reminder / due date in "YYYY-MM-DD" if visible, else ""
   - note: Short item/reason note if visible (e.g. "AEPS cash", "Form fee"), else ""
   - rawLine: Short verbatim line snippet
Return STRICT valid JSON only:
{ "items": [ { "customerName": "...", "mobile": "98...", "amount": 500, "dueDate": "2026-12-20", "note": "", "rawLine": "..." } ] }`;

interface GeminiEmiJson {
  items?: Array<{
    title?: string;
    partyName?: string;
    mobile?: string;
    monthlyAmount?: number | string;
    dueDate?: string;
    remainingInstallments?: number | string;
    totalInstallments?: number | string;
    rawLine?: string;
  }>;
}

interface GeminiUdhariJson {
  items?: Array<{
    customerName?: string;
    name?: string;
    partyName?: string;
    mobile?: string;
    phone?: string;
    amount?: number | string;
    dueDate?: string;
    date?: string;
    note?: string;
    rawLine?: string;
  }>;
}

function mapGeminiEmiItems(items: GeminiEmiJson['items'], prefix: string): ScannedEmiRow[] {
  const defaultDue = addDaysToLocalDate(getLocalDateKey(), 5);
  return (items || [])
    .map((it, idx): ScannedEmiRow | null => {
      const title = String(it.title || it.partyName || '').trim();
      const party = String(it.partyName || it.title || '').trim();
      const amt = Math.round(parseNumericAmount(it.monthlyAmount));
      if (!title || amt <= 0) return null;
      const rem = Math.max(1, Math.round(Number(it.remainingInstallments || 12)) || 12);
      const tot = Math.max(rem, Math.round(Number(it.totalInstallments || rem)) || rem);
      return {
        id: makeRowId(prefix, idx),
        selected: true,
        title,
        partyName: party || title,
        mobile: normalizeMobileNumber(String(it.mobile || '')),
        monthlyAmount: amt,
        dueDate: normalizeAnyDateToIso(it.dueDate, defaultDue),
        remainingInstallments: rem,
        totalInstallments: tot,
        autoWhatsAppReminder: true,
        rawLine: it.rawLine ? String(it.rawLine) : undefined,
      };
    })
    .filter((x): x is ScannedEmiRow => Boolean(x));
}

function mapGeminiUdhariItems(items: GeminiUdhariJson['items'], prefix: string): ScannedUdhariRow[] {
  const defaultDue = addDaysToLocalDate(getLocalDateKey(), 7);
  return (items || [])
    .map((it, idx): ScannedUdhariRow | null => {
      const name = String(it.customerName || it.name || it.partyName || '').trim();
      const amt = Math.round(parseNumericAmount(it.amount));
      if (!name || amt <= 0) return null;
      return {
        id: makeRowId(prefix, idx),
        selected: true,
        customerName: name,
        mobile: normalizeMobileNumber(String(it.mobile || it.phone || '')),
        amount: amt,
        dueDate: normalizeAnyDateToIso(it.dueDate || it.date, defaultDue),
        autoWhatsAppReminder: true,
        note: String(it.note || '').trim(),
        rawLine: it.rawLine ? String(it.rawLine) : undefined,
      };
    })
    .filter((x): x is ScannedUdhariRow => Boolean(x));
}

// ============================================================================
// UNIFIED FILE ENTRYPOINTS FOR EMI & UDHARI PDF / PHOTO / EXCEL
// ============================================================================

export async function scanEmiFileToRows(
  file: File,
  onProgress?: (p: BatchScanProgress) => void,
  signal?: AbortSignal
): Promise<BatchScanResult<ScannedEmiRow>> {
  const lower = file.name.toLowerCase();
  const warnings: string[] = [];

  // 1. Excel / CSV
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
    onProgress?.({ stage: 'reading', currentPage: 1, totalPages: 1, message: 'Reading spreadsheet...' });
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const rows: ScannedEmiRow[] = [];
    const defaultDue = addDaysToLocalDate(getLocalDateKey(), 5);
    for (const sheetName of wb.SheetNames) {
      const sheet = wb.Sheets[sheetName];
      const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
      jsonRows.forEach((r, idx) => {
        const vals = Object.entries(r);
        const findCol = (re: RegExp) =>
          vals.find(([k]) => re.test(k))?.[1];
        const title = String(findCol(/title|emi|loan|name|particular|lender/i) || '').trim();
        const party = String(findCol(/party|bank|financer|lender|company/i) || title).trim();
        const amt = Math.round(parseNumericAmount(findCol(/emi|amount|installment|rs|rupee/i)));
        if (title && amt > 0) {
          const rem = Math.max(1, Math.round(Number(findCol(/rem|left|baaki|pending/i) || 12)) || 12);
          const tot = Math.max(rem, Math.round(Number(findCol(/total|tenure|months/i) || rem)) || rem);
          rows.push({
            id: makeRowId('emi_xls', idx),
            selected: true,
            title,
            partyName: party || title,
            mobile: normalizeMobileNumber(String(findCol(/mobile|phone|wa|whatsapp/i) || '')),
            monthlyAmount: amt,
            dueDate: normalizeAnyDateToIso(String(findCol(/due|date/i) || ''), defaultDue),
            remainingInstallments: rem,
            totalInstallments: tot,
            autoWhatsAppReminder: true,
          });
        }
      });
    }
    if (rows.length === 0) {
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const csvText = firstSheet ? XLSX.utils.sheet_to_csv(firstSheet) : '';
      rows.push(...parseEmiRowsFromRawText(csvText));
    }
    return {
      rows,
      sourceSummary: `Excel/CSV (${file.name})`,
      usedAi: false,
      warnings,
    };
  }

  // 2. PDF
  if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
    onProgress?.({ stage: 'reading', currentPage: 1, totalPages: 1, message: 'Opening EMI PDF...' });
    const buf = await file.arrayBuffer();
    const pdf = await openPdfSafely(buf);
    const totalPages = pdf.numPages;
    const allRows: ScannedEmiRow[] = [];
    let usedAi = false;

    for (let p = 1; p <= totalPages; p++) {
      if (signal?.aborted) throw new Error('Scan stopped by user');
      onProgress?.({
        stage: 'scanning',
        currentPage: p,
        totalPages,
        message: `Scanning EMI PDF page ${p} of ${totalPages}...`,
      });
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent().catch(() => null);
      const lines = tc
        ? buildTextLinesFromPdfTextItems(tc.items as Array<{ str?: string; transform?: number[] }>)
        : [];
      const pageText = lines.join('\n').trim();

      if (pageText.length >= 40) {
        const localRows = parseEmiRowsFromRawText(pageText);
        if (localRows.length > 0) {
          allRows.push(...localRows);
          continue;
        }
        // Try Gemini on structured text if available
        if (getStoredGeminiApiKey()) {
          try {
            const aiRes = await callGeminiExtract<GeminiEmiJson>({
              task: 'scanner_page',
              text: `Extract all Monthly EMI rows from this PDF page ${p} text:\n\n${pageText}`,
              systemPrompt: EMI_GEMINI_PROMPT,
              signal,
            });
            usedAi = true;
            allRows.push(...mapGeminiEmiItems(aiRes.data?.items, `emi_p${p}`));
            continue;
          } catch (err) {
            warnings.push(`Page ${p} AI text fallback: ${err instanceof Error ? err.message : 'failed'}`);
          }
        }
      }

      // Scanned / Image PDF page -> render to JPEG and run Gemini Vision
      const viewport = page.getViewport({ scale: 2.0 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        const imgUrl = canvas.toDataURL('image/jpeg', 0.85);
        canvas.width = 0;
        canvas.height = 0;
        const comp = await compressImageDataUrl(imgUrl);
        try {
          const aiRes = await callGeminiExtract<GeminiEmiJson>({
            task: 'scanner_page',
            imageBase64: comp.base64,
            mimeType: comp.mimeType,
            text: `Extract all Monthly EMI rows from PDF page ${p}.`,
            systemPrompt: EMI_GEMINI_PROMPT,
            signal,
          });
          usedAi = true;
          allRows.push(...mapGeminiEmiItems(aiRes.data?.items, `emi_vp${p}`));
        } catch (err) {
          warnings.push(
            `Page ${p} image scan: ${err instanceof Error ? err.message : 'AI key needed for scanned PDF'}`
          );
        }
      }
    }

    return {
      rows: allRows,
      sourceSummary: `PDF (${totalPages} page${totalPages > 1 ? 's' : ''})`,
      usedAi,
      warnings,
    };
  }

  // 3. Image / Photo
  onProgress?.({ stage: 'scanning', currentPage: 1, totalPages: 1, message: 'Reading EMI Photo with AI...' });
  const rawDataUrl = await readFileAsDataUrl(file);
  const comp = await compressImageDataUrl(rawDataUrl);
  const aiRes = await callGeminiExtract<GeminiEmiJson>({
    task: 'scanner_page',
    imageBase64: comp.base64,
    mimeType: comp.mimeType,
    text: 'Extract every Monthly EMI row from this photo into JSON items[].',
    systemPrompt: EMI_GEMINI_PROMPT,
    signal,
  });
  const rows = mapGeminiEmiItems(aiRes.data?.items, 'emi_img');
  return {
    rows,
    sourceSummary: `Photo (${file.name}) via ${aiRes.modelUsed || 'Gemini Vision'}`,
    usedAi: true,
    warnings,
  };
}

export async function scanUdhariFileToRows(
  file: File,
  onProgress?: (p: BatchScanProgress) => void,
  signal?: AbortSignal
): Promise<BatchScanResult<ScannedUdhariRow>> {
  const lower = file.name.toLowerCase();
  const warnings: string[] = [];

  // 1. Excel / CSV
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
    onProgress?.({ stage: 'reading', currentPage: 1, totalPages: 1, message: 'Reading spreadsheet...' });
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const rows: ScannedUdhariRow[] = [];
    const defaultDue = addDaysToLocalDate(getLocalDateKey(), 7);
    for (const sheetName of wb.SheetNames) {
      const sheet = wb.Sheets[sheetName];
      const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
      jsonRows.forEach((r, idx) => {
        const vals = Object.entries(r);
        const findCol = (re: RegExp) => vals.find(([k]) => re.test(k))?.[1];
        const customerName = String(findCol(/customer|party|name|grahak/i) || '').trim();
        const amount = Math.round(parseNumericAmount(findCol(/amount|udhari|balance|due|pending|rs|dr/i)));
        if (customerName && amount > 0) {
          rows.push({
            id: makeRowId('udh_xls', idx),
            selected: true,
            customerName,
            mobile: normalizeMobileNumber(String(findCol(/mobile|phone|contact|wa|whatsapp/i) || '')),
            amount,
            dueDate: normalizeAnyDateToIso(String(findCol(/due|date|remind/i) || ''), defaultDue),
            autoWhatsAppReminder: true,
            note: String(findCol(/note|remark|item|particular/i) || '').trim(),
          });
        }
      });
    }
    if (rows.length === 0) {
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const csvText = firstSheet ? XLSX.utils.sheet_to_csv(firstSheet) : '';
      rows.push(...parseUdhariRowsFromRawText(csvText));
    }
    return {
      rows,
      sourceSummary: `Excel/CSV (${file.name})`,
      usedAi: false,
      warnings,
    };
  }

  // 2. PDF
  if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
    onProgress?.({ stage: 'reading', currentPage: 1, totalPages: 1, message: 'Opening Udhari PDF...' });
    const buf = await file.arrayBuffer();
    const pdf = await openPdfSafely(buf);
    const totalPages = pdf.numPages;
    const allRows: ScannedUdhariRow[] = [];
    let usedAi = false;

    for (let p = 1; p <= totalPages; p++) {
      if (signal?.aborted) throw new Error('Scan stopped by user');
      onProgress?.({
        stage: 'scanning',
        currentPage: p,
        totalPages,
        message: `Scanning Udhari PDF page ${p} of ${totalPages}...`,
      });
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent().catch(() => null);
      const lines = tc
        ? buildTextLinesFromPdfTextItems(tc.items as Array<{ str?: string; transform?: number[] }>)
        : [];
      const pageText = lines.join('\n').trim();

      if (pageText.length >= 40) {
        const localRows = parseUdhariRowsFromRawText(pageText);
        if (localRows.length > 0) {
          allRows.push(...localRows);
          continue;
        }
        if (getStoredGeminiApiKey()) {
          try {
            const aiRes = await callGeminiExtract<GeminiUdhariJson>({
              task: 'khatabook',
              text: `Extract all customer Udhari rows from this PDF page ${p} text:\n\n${pageText}`,
              systemPrompt: UDHARI_GEMINI_PROMPT,
              signal,
            });
            usedAi = true;
            allRows.push(...mapGeminiUdhariItems(aiRes.data?.items, `udh_p${p}`));
            continue;
          } catch (err) {
            warnings.push(`Page ${p} AI fallback: ${err instanceof Error ? err.message : 'failed'}`);
          }
        }
      }

      const viewport = page.getViewport({ scale: 2.0 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        const imgUrl = canvas.toDataURL('image/jpeg', 0.85);
        canvas.width = 0;
        canvas.height = 0;
        const comp = await compressImageDataUrl(imgUrl);
        try {
          const aiRes = await callGeminiExtract<GeminiUdhariJson>({
            task: 'khatabook',
            imageBase64: comp.base64,
            mimeType: comp.mimeType,
            text: `Extract every customer Udhari row from PDF page ${p}.`,
            systemPrompt: UDHARI_GEMINI_PROMPT,
            signal,
          });
          usedAi = true;
          allRows.push(...mapGeminiUdhariItems(aiRes.data?.items, `udh_vp${p}`));
        } catch (err) {
          warnings.push(
            `Page ${p} image scan: ${err instanceof Error ? err.message : 'AI key needed for scanned PDF'}`
          );
        }
      }
    }

    return {
      rows: allRows,
      sourceSummary: `PDF (${totalPages} page${totalPages > 1 ? 's' : ''})`,
      usedAi,
      warnings,
    };
  }

  // 3. Photo / Handwritten / Printed Image
  onProgress?.({
    stage: 'scanning',
    currentPage: 1,
    totalPages: 1,
    message: 'Scanning Udhari Photo with AI...',
  });
  const rawDataUrl = await readFileAsDataUrl(file);
  const comp = await compressImageDataUrl(rawDataUrl);
  const aiRes = await callGeminiExtract<GeminiUdhariJson>({
    task: 'khatabook',
    imageBase64: comp.base64,
    mimeType: comp.mimeType,
    text: 'Extract every customer Udhari row (name, mobile, amount, due date) from this photo into JSON items[].',
    systemPrompt: UDHARI_GEMINI_PROMPT,
    signal,
  });
  const rows = mapGeminiUdhariItems(aiRes.data?.items, 'udh_img');
  return {
    rows,
    sourceSummary: `Photo (${file.name}) via ${aiRes.modelUsed || 'Gemini Vision'}`,
    usedAi: true,
    warnings,
  };
}
