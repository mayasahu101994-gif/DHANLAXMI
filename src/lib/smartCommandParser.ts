import type { MonthlyEmiSchedule, ShopAccount } from '../types/hisab';
import { getAccountBucket, getBaseCategory, getSpecialKhataKind } from './buckets';
import { cleanPartyName, findAccountMatchCandidates } from './khatabookReconcile';
import {
  addDaysToLocalDate,
  addOneMonthToLocalDate,
  getLocalDateKey,
} from './remindersAndEmiVault';
import { extractAmountsFromCommand } from './voiceIntentParser';

export type SmartCommandIntentKind =
  | 'udhari_give'
  | 'udhari_receive'
  | 'emi_reminder'
  | 'emi_pay'
  | 'general_hisab';

export interface ParsedSmartCommand {
  rawCommand: string;
  intentKind: SmartCommandIntentKind;
  partyName: string;
  emiTitle: string;
  amount: number;
  reminderDate: string; // YYYY-MM-DD
  dateLabel: string;
  hasReminderRequest: boolean;
  sourceAccountId: string;
  sourceLabel: string;
  matchedTargetAccount: ShopAccount | null;
  matchedEmiSchedule: MonthlyEmiSchedule | null;
  willCreateNewAccount: boolean;
  note: string;
  confidence: number;
}

const MONTH_MAP: Record<string, number> = {
  jan: 0,
  january: 0,
  जनवरी: 0,
  feb: 1,
  february: 1,
  फरवरी: 1,
  mar: 2,
  march: 2,
  मार्च: 2,
  apr: 3,
  april: 3,
  अप्रैल: 3,
  may: 4,
  मई: 4,
  jun: 5,
  june: 5,
  जून: 5,
  jul: 6,
  july: 6,
  जुलाई: 6,
  aug: 7,
  august: 7,
  अगस्त: 7,
  sep: 8,
  sept: 8,
  september: 8,
  सितंबर: 8,
  oct: 9,
  october: 9,
  अक्टूबर: 9,
  nov: 10,
  november: 10,
  नवंबर: 10,
  dec: 11,
  december: 11,
  दिसंबर: 11,
};

function normalizeDigits(raw: string): string {
  return raw.replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)));
}

export function extractSmartDateFromCommand(rawText: string): {
  dateKey: string;
  dateLabel: string;
  hasExplicitDate: boolean;
  strippedText: string;
} {
  const txt = normalizeDigits(rawText);
  const todayKey = getLocalDateKey();

  // 1. Parso (day after tomorrow)
  if (/\b(parso|parson|day\s*after\s*tomorrow)\b|परसों/iu.test(txt)) {
    const dk = addDaysToLocalDate(todayKey, 2);
    return {
      dateKey: dk,
      dateLabel: `Parso (${dk})`,
      hasExplicitDate: true,
      strippedText: txt.replace(/\b(parso|parson|day\s*after\s*tomorrow)\b|परसों/giu, ' '),
    };
  }

  // 2. Kal (tomorrow in reminder context)
  if (/\b(kal|tomorrow)\b|कल/iu.test(txt)) {
    const dk = addDaysToLocalDate(todayKey, 1);
    return {
      dateKey: dk,
      dateLabel: `Kal (${dk})`,
      hasExplicitDate: true,
      strippedText: txt.replace(/\b(kal|tomorrow)\b|कल/giu, ' '),
    };
  }

  // 3. Aaj (today)
  if (/\b(aaj|today)\b|आज/iu.test(txt)) {
    return {
      dateKey: todayKey,
      dateLabel: `Aaj (${todayKey})`,
      hasExplicitDate: true,
      strippedText: txt.replace(/\b(aaj|today)\b|आज/giu, ' '),
    };
  }

  // 4. Agla mahina / next month
  if (/\b(agla\s*mahin[ae]|agale\s*mahin[ae]|next\s*month)\b|अगले\s*महीने|अगला\s*महीना/iu.test(txt)) {
    const dk = addOneMonthToLocalDate(todayKey);
    return {
      dateKey: dk,
      dateLabel: `Next Month (${dk})`,
      hasExplicitDate: true,
      strippedText: txt.replace(/\b(agla\s*mahin[ae]|agale\s*mahin[ae]|next\s*month)\b|अगले\s*महीने|अगला\s*महीना/giu, ' '),
    };
  }

  // 5. YYYY-MM-DD or DD/MM/YYYY or DD-MM-YYYY
  const isoMatch = txt.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Math.max(1, Math.min(12, Number(isoMatch[2])));
    const d = Math.max(1, Math.min(31, Number(isoMatch[3])));
    const dk = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return {
      dateKey: dk,
      dateLabel: dk,
      hasExplicitDate: true,
      strippedText: txt.replace(isoMatch[0], ' '),
    };
  }

  const dmyMatch = txt.match(/\b(\d{1,2})[-/](\d{1,2})(?:[-/](20\d{2}|\d{2}))?\b/);
  if (dmyMatch) {
    const d = Math.max(1, Math.min(31, Number(dmyMatch[1])));
    const m = Math.max(1, Math.min(12, Number(dmyMatch[2])));
    let y = new Date().getFullYear();
    if (dmyMatch[3]) {
      y = dmyMatch[3].length === 2 ? 2000 + Number(dmyMatch[3]) : Number(dmyMatch[3]);
    }
    const dk = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return {
      dateKey: dk,
      dateLabel: dk,
      hasExplicitDate: true,
      strippedText: txt.replace(dmyMatch[0], ' '),
    };
  }

  // 6. "15 tarikh" or "15 december"
  const monthRegex = new RegExp(
    `\\b(\\d{1,2})\\s*(?:st|nd|rd|th)?\\s*(${Object.keys(MONTH_MAP).join('|')})\\b`,
    'iu'
  );
  const mMatch = txt.match(monthRegex);
  if (mMatch) {
    const d = Math.max(1, Math.min(31, Number(mMatch[1])));
    const mIdx = MONTH_MAP[mMatch[2].toLowerCase()] ?? new Date().getMonth();
    const now = new Date();
    let y = now.getFullYear();
    if (mIdx < now.getMonth()) y += 1;
    const dk = getLocalDateKey(new Date(y, mIdx, d));
    return {
      dateKey: dk,
      dateLabel: dk,
      hasExplicitDate: true,
      strippedText: txt.replace(mMatch[0], ' '),
    };
  }

  const tarikhMatch = txt.match(/\b(\d{1,2})\s*(?:tarikh|tareekh|तारीख)\b/iu);
  if (tarikhMatch) {
    const dayNum = Math.max(1, Math.min(31, Number(tarikhMatch[1])));
    const now = new Date();
    let candidate = new Date(now.getFullYear(), now.getMonth(), dayNum);
    if (candidate.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) {
      candidate = new Date(now.getFullYear(), now.getMonth() + 1, dayNum);
    }
    const dk = getLocalDateKey(candidate);
    return {
      dateKey: dk,
      dateLabel: `${dayNum} Tarikh (${dk})`,
      hasExplicitDate: true,
      strippedText: txt.replace(tarikhMatch[0], ' '),
    };
  }

  // Default: tomorrow if reminder requested, else today
  return {
    dateKey: addDaysToLocalDate(todayKey, 1),
    dateLabel: 'Tomorrow (Default)',
    hasExplicitDate: false,
    strippedText: txt,
  };
}

const SMART_COMMAND_STOPWORDS = new Set([
  'dhanlaxmi',
  'ai',
  'hey',
  'hello',
  'namaste',
  'suno',
  'sunno',
  'ke',
  'ka',
  'ki',
  'ko',
  'se',
  'ne',
  'me',
  'mein',
  'par',
  'pe',
  'aur',
  'and',
  'bhi',
  'ek',
  'udhari',
  'udhar',
  'baki',
  'khata',
  'khatabook',
  'likho',
  'likh',
  'likhna',
  'do',
  'de',
  'diya',
  'diye',
  'lena',
  'liya',
  'liye',
  'mila',
  'mile',
  'wapis',
  'wapas',
  'jama',
  'pay',
  'paid',
  'add',
  'kar',
  'karo',
  'kardo',
  'lagao',
  'laga',
  'set',
  'create',
  'date',
  'tarikh',
  'tareekh',
  'reminder',
  'yaad',
  'aaj',
  'kal',
  'parso',
  'monthly',
  'emi',
  'emis',
  'kist',
  'loan',
  'installment',
  'cash',
  'galla',
  'upi',
  'bank',
  'portal',
  'rupay',
  'rupaye',
  'rupees',
  'rs',
  'inr',
  'please',
  'plz',
  'धनलक्ष्मी',
  'उधारी',
  'उधार',
  'लिखो',
  'की',
  'के',
  'का',
  'को',
  'से',
  'और',
  'भी',
  'रिमाइंडर',
  'तारीख',
  'लगाओ',
  'मासिक',
  'किस्त',
  'लोन',
  'ऐड',
  'करो',
  'दिया',
  'दिए',
  'मिला',
  'मिले',
  'जमा',
]);

function pickSourceAssetAccount(
  txt: string,
  accounts: ShopAccount[]
): { account: ShopAccount | undefined; label: string } {
  const b1 = accounts.filter(
    (a) => getAccountBucket(a) === 'bucket1' && getSpecialKhataKind(a) === null
  );
  const cashGalla =
    b1.find((a) => /cash\s*galla/i.test(a.name)) ||
    b1.find((a) => getBaseCategory(a.category).toLowerCase().includes('cash')) ||
    b1[0];

  if (/\b(upi|phonepe|gpay|paytm|sbi|bank|hdfc|icici|axis|kotak)\b|बैंक|यूपीआई/iu.test(txt)) {
    const bankAcc =
      b1.find((a) => /main\s*upi|upi/i.test(a.name)) ||
      b1.find((a) => getBaseCategory(a.category).toLowerCase().includes('bank')) ||
      b1.find((a) => a.id !== cashGalla?.id) ||
      cashGalla;
    return { account: bankAcc, label: bankAcc?.name || 'Bank / UPI' };
  }

  if (/\b(portal|spice|paypoint|emitra|csc|bc|fino|wallet)\b|पोर्टल/iu.test(txt)) {
    const portalAcc =
      b1.find((a) => getBaseCategory(a.category).toLowerCase().includes('portal')) ||
      b1.find((a) => a.id !== cashGalla?.id) ||
      cashGalla;
    return { account: portalAcc, label: portalAcc?.name || 'Portal' };
  }

  return { account: cashGalla, label: cashGalla?.name || 'Cash Galla' };
}

function extractEntityName(strippedText: string): string {
  const clean = strippedText
    .replace(/(?:₹|rs\.?|inr)\s*[0-9,]+(?:\.[0-9]+)?/gi, ' ')
    .replace(/\b[0-9,]+(?:\.[0-9]+)?\b/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const kept = clean
    .split(' ')
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !SMART_COMMAND_STOPWORDS.has(w.toLowerCase()));

  const joined = kept.join(' ').trim();
  return cleanPartyName(joined) || joined;
}

export function parseDhanlaxmiSmartCommand(
  rawInput: string,
  accounts: ShopAccount[],
  emiSchedules: MonthlyEmiSchedule[] = [],
  contextHint?: 'dashboard' | 'udhari' | 'emi'
): ParsedSmartCommand {
  const rawCommand = rawInput.trim();
  const normalized = normalizeDigits(rawCommand);

  const dateParsed = extractSmartDateFromCommand(normalized);
  const { amount } = extractAmountsFromCommand(dateParsed.strippedText);
  const sourcePick = pickSourceAssetAccount(normalized, accounts);

  const hasEmiWord =
    /\b(emi|emis|kist|installment|monthly\s*emi|finance|financer|bajaj|tvs|hero|tractor|loan)\b|मासिक|किस्त|ईएमआई|लोन/iu.test(
      normalized
    );
  const hasUdhariWord = /\b(udhari|udhar|baki|dues?|khata)\b|उधारी|उधार|बाकी/iu.test(normalized);
  const hasReminderRequest =
    dateParsed.hasExplicitDate ||
    /\b(reminder|remind|yaad|alarm|alert|whatsapp|lagao|laga\s*do|add\s*kar|set\s*kar)\b|रिमाइंडर|याद|लगाओ|तारीख/iu.test(
      normalized
    );
  const hasIncomingVerb =
    /\b(wapis|wapas|mila|mile|jama|received|recover|aaye|aaya)\b|वापस|मिला|मिले|जमा|आए|आया/iu.test(
      normalized
    );
  const hasPayVerb =
    /\b(pay|paid|chuka|jama|bhugtan|diya|diye|bhej|transfer)\b|चुका|जमा|दिया|दिए/iu.test(
      normalized
    );

  const extractedName = extractEntityName(dateParsed.strippedText);

  // Determine intentKind
  let intentKind: SmartCommandIntentKind = 'udhari_give';
  if (hasEmiWord || (contextHint === 'emi' && !hasUdhariWord)) {
    intentKind = hasPayVerb && !/\b(reminder|yaad|lagao|set)\b|रिमाइंडर|लगाओ/iu.test(normalized)
      ? 'emi_pay'
      : 'emi_reminder';
  } else if (hasUdhariWord || contextHint === 'udhari' || extractedName) {
    intentKind = hasIncomingVerb ? 'udhari_receive' : 'udhari_give';
  } else {
    intentKind = 'general_hisab';
  }

  // Match existing Udhari or Loan account
  let matchedTargetAccount: ShopAccount | null = null;
  let matchedEmiSchedule: MonthlyEmiSchedule | null = null;

  if (intentKind === 'emi_reminder' || intentKind === 'emi_pay') {
    const b3Accounts = accounts.filter((a) => getAccountBucket(a) === 'bucket3');
    if (extractedName) {
      matchedEmiSchedule =
        emiSchedules.find(
          (e) =>
            e.title.toLowerCase().includes(extractedName.toLowerCase()) ||
            e.partyName.toLowerCase().includes(extractedName.toLowerCase())
        ) || null;
      const loanMatches = findAccountMatchCandidates(extractedName, b3Accounts);
      if (loanMatches.length > 0 && loanMatches[0].score >= 82) {
        matchedTargetAccount = loanMatches[0].account;
      }
    } else if (amount > 0) {
      matchedEmiSchedule =
        emiSchedules.find((e) => Math.abs(e.monthlyAmount - amount) < 1) || null;
    }

    const emiTitle =
      matchedEmiSchedule?.title ||
      (extractedName ? `${extractedName} Monthly EMI` : 'Monthly Shop / Finance EMI');
    const partyName = matchedEmiSchedule?.partyName || extractedName || 'Finance / Loan EMI';
    const finalAmt = amount > 0 ? amount : matchedEmiSchedule?.monthlyAmount || 0;

    return {
      rawCommand,
      intentKind,
      partyName,
      emiTitle,
      amount: finalAmt,
      reminderDate: dateParsed.dateKey,
      dateLabel: dateParsed.dateLabel,
      hasReminderRequest: true,
      sourceAccountId: sourcePick.account?.id || '',
      sourceLabel: sourcePick.label,
      matchedTargetAccount,
      matchedEmiSchedule,
      willCreateNewAccount: !matchedTargetAccount && !matchedEmiSchedule?.linkedLoanAccountId,
      note:
        intentKind === 'emi_pay'
          ? `[AI Command EMI Paid] ${emiTitle} · Due ${dateParsed.dateKey}`
          : `[AI Command EMI Reminder] ${emiTitle} · Due ${dateParsed.dateKey}`,
      confidence: finalAmt > 0 ? 0.93 : 0.72,
    };
  }

  // Udhari match (prefer Bucket 2 Udhari accounts)
  const b2Accounts = accounts.filter(
    (a) => getAccountBucket(a) === 'bucket2' && getSpecialKhataKind(a) === null
  );
  if (extractedName) {
    const udhariMatches = findAccountMatchCandidates(extractedName, b2Accounts);
    if (udhariMatches.length > 0 && udhariMatches[0].score >= 82) {
      matchedTargetAccount = udhariMatches[0].account;
    }
  }

  const partyName = matchedTargetAccount?.name || extractedName || 'Customer';

  return {
    rawCommand,
    intentKind,
    partyName,
    emiTitle: partyName,
    amount,
    reminderDate: dateParsed.dateKey,
    dateLabel: dateParsed.dateLabel,
    hasReminderRequest,
    sourceAccountId: sourcePick.account?.id || '',
    sourceLabel: sourcePick.label,
    matchedTargetAccount,
    matchedEmiSchedule: null,
    willCreateNewAccount: !matchedTargetAccount,
    note:
      intentKind === 'udhari_receive'
        ? `[AI Udhari Wapsi] ${partyName} → ${sourcePick.label}`
        : `[AI Udhari] ${partyName} (${sourcePick.label} se diya)${
            hasReminderRequest ? ` · Reminder: ${dateParsed.dateKey}` : ''
          }`,
    confidence: amount > 0 && partyName !== 'Customer' ? 0.94 : 0.74,
  };
}
