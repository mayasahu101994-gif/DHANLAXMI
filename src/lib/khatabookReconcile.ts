import type {
  AccountMatchCandidate,
  BalanceActionMode,
  BucketType,
  ParsedScannerRow,
  ScanPartyMode,
  ScannerAccountPreview,
  ShopAccount,
  StatementPerspective,
} from '../types/hisab';
import { getAccountBucket, getBaseCategory } from './buckets';
import {
  loadGreenDebitRules,
  matchesLearnedGreenDebitRule,
  type GreenDebitRuleStore,
} from './greenDebitRules';

export interface PagePartySummaryHint {
  partyName: string;
  openingBalance: number | null;
  openingSide?: 'Dr' | 'Cr' | null;
  closingBalance: number | null;
  closingSide?: 'Dr' | 'Cr' | null;
}

export interface PageExtractPayload {
  accountHint?: string;
  reportType?: 'single_customer' | 'multi_customer' | 'bank_statement' | 'rojmel' | string;
  openingBalance?: number | null;
  openingBalanceSide?: 'Dr' | 'Cr' | string | null;
  closingBalance?: number | null;
  closingBalanceSide?: 'Dr' | 'Cr' | string | null;
  partySummaries?: PagePartySummaryHint[];
  rows?: Array<{
    lineNumber?: number;
    date?: string;
    partyName?: string;
    particulars?: string;
    breakdown?: string;
    rawText?: string;
    debit?: number | string;
    credit?: number | string;
    balance?: number | string | null;
    balanceSide?: 'Dr' | 'Cr' | string | null;
    utr?: string;
  }>;
}

const GENERIC_HINT_WORDS = new Set([
  '',
  'unknown',
  'na',
  'n/a',
  'none',
  'nil',
  'statement',
  'customer',
  'party',
  'ledger',
  'account',
  'khatabook',
  'okcredit',
  'vyapar',
  'rojmel',
  'daybook',
  'entries',
  'entry',
  'report',
  'summary',
  'total',
  'grand total',
  'sub total',
  'subtotal',
  'page total',
  'opening balance',
  'closing balance',
  'net balance',
  'customer statement',
  'account statement',
  'transaction history',
  'transaction report',
  'transaction statement',
  'ledger statement',
  'ledger report',
  'you gave',
  'you got',
  'you will get',
  'you will give',
  'particulars',
  'details',
  'date',
  'debit',
  'credit',
  'balance',
  'general party',
  'customer ledger',
  'unnamed',
]);

// Devanagari -> Roman Transliteration Engine
const DEV_CONSONANTS: Record<string, string> = {
  क: 'k',
  क़: 'q',
  ख: 'kh',
  ख़: 'kh',
  ग: 'g',
  ग़: 'g',
  घ: 'gh',
  ङ: 'n',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  ज़: 'z',
  झ: 'jh',
  ञ: 'n',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ड़: 'r',
  ढ: 'dh',
  ढ़: 'rh',
  ण: 'n',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'ph',
  फ़: 'f',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
};

const DEV_INDEP_VOWELS: Record<string, string> = {
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'ee',
  उ: 'u',
  ऊ: 'oo',
  ऋ: 'ri',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
  अं: 'an',
  अः: 'ah',
};

const DEV_MATRAS: Record<string, string> = {
  'ा': 'a',
  'ि': 'i',
  'ी': 'i',
  'ु': 'u',
  'ू': 'u',
  'ृ': 'ri',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
  'ं': 'n',
  'ँ': 'n',
  'ः': 'h',
};

const HALANT = '्';
const NUKTA = '़';

const GUJ_CONSONANTS: Record<string, string> = {
  ક: 'k', ખ: 'kh', ગ: 'g', ઘ: 'gh', ઙ: 'n',
  ચ: 'ch', છ: 'chh', જ: 'j', ઝ: 'jh', ઞ: 'n',
  ટ: 't', ઠ: 'th', ડ: 'd', ઢ: 'dh', ણ: 'n',
  ત: 't', થ: 'th', દ: 'd', ધ: 'dh', ન: 'n',
  પ: 'p', ફ: 'ph', બ: 'b', ભ: 'bh', મ: 'm',
  ય: 'y', ર: 'r', લ: 'l', ળ: 'l', વ: 'v',
  શ: 'sh', ષ: 'sh', સ: 's', હ: 'h',
};

const GUJ_INDEP_VOWELS: Record<string, string> = {
  અ: 'a', આ: 'aa', ઇ: 'i', ઈ: 'ee', ઉ: 'u', ઊ: 'oo',
  ઋ: 'ri', એ: 'e', ઐ: 'ai', ઓ: 'o', ઔ: 'au', અં: 'an', અઃ: 'ah',
};

const GUJ_MATRAS: Record<string, string> = {
  'ા': 'a', 'િ': 'i', 'ી': 'i', 'ુ': 'u', 'ૂ': 'u', 'ૃ': 'ri',
  'ે': 'e', 'ૈ': 'ai', 'ો': 'o', 'ૌ': 'au', 'ં': 'n', 'ઁ': 'n', 'ઃ': 'h',
};

const GUJ_HALANT = '્';

export function normalizeIndicDigits(input: string): string {
  if (!input) return '';
  return String(input).replace(/[\u0966-\u096F\u0AE6-\u0AEF\uFF10-\uFF19]/g, (ch) => {
    const code = ch.charCodeAt(0);
    if (code >= 0x0966 && code <= 0x096f) return String(code - 0x0966);
    if (code >= 0x0ae6 && code <= 0x0aef) return String(code - 0x0ae6);
    if (code >= 0xff10 && code <= 0xff19) return String(code - 0xff10);
    return ch;
  });
}

export function hasDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text || '');
}

export function hasGujarati(text: string): boolean {
  return /[\u0A80-\u0AFF]/.test(text || '');
}

export function transliterateGujaratiToLatin(input: string): string {
  if (!input) return '';
  const chars = Array.from(normalizeIndicDigits(input));
  let out = '';

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];

    if (GUJ_INDEP_VOWELS[ch]) {
      out += GUJ_INDEP_VOWELS[ch];
      continue;
    }

    if (GUJ_CONSONANTS[ch]) {
      out += GUJ_CONSONANTS[ch];
      if (next === GUJ_HALANT) {
        i += 1;
      } else if (next && GUJ_MATRAS[next]) {
        out += GUJ_MATRAS[next];
        i += 1;
      } else if (next && (GUJ_CONSONANTS[next] || GUJ_INDEP_VOWELS[next])) {
        out += 'a';
      }
      continue;
    }

    if (GUJ_MATRAS[ch]) {
      out += GUJ_MATRAS[ch];
      continue;
    }

    if (ch !== GUJ_HALANT) {
      out += ch;
    }
  }

  return out;
}

export function transliterateDevanagariToLatin(input: string): string {
  if (!input) return '';
  const chars = Array.from(input);
  let out = '';

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];

    // Check nukta combinations (e.g. फ + ़ = फ़)
    if (next === NUKTA && DEV_CONSONANTS[ch + NUKTA]) {
      const base = DEV_CONSONANTS[ch + NUKTA];
      const afterNukta = chars[i + 2];
      out += base;
      if (afterNukta === HALANT) {
        i += 2;
      } else if (afterNukta && DEV_MATRAS[afterNukta]) {
        out += DEV_MATRAS[afterNukta];
        i += 2;
      } else {
        if (afterNukta && (DEV_CONSONANTS[afterNukta] || DEV_INDEP_VOWELS[afterNukta])) {
          out += 'a';
        }
        i += 1;
      }
      continue;
    }

    if (DEV_INDEP_VOWELS[ch]) {
      out += DEV_INDEP_VOWELS[ch];
      continue;
    }

    if (DEV_CONSONANTS[ch]) {
      out += DEV_CONSONANTS[ch];
      if (next === HALANT) {
        i += 1; // skip schwa
      } else if (next && DEV_MATRAS[next]) {
        out += DEV_MATRAS[next];
        i += 1;
      } else if (next && (DEV_CONSONANTS[next] || DEV_INDEP_VOWELS[next])) {
        // Inherent 'a' inside a word (not at word end)
        out += 'a';
      }
      continue;
    }

    if (DEV_MATRAS[ch]) {
      out += DEV_MATRAS[ch];
      continue;
    }

    if (ch !== HALANT && ch !== NUKTA) {
      out += ch;
    }
  }

  return out;
}

// Hindi <-> English common shop ledger term equivalences
const SHOP_SYNONYM_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\b(galla|nakad|rokad|cash\s*galla|kesh\s*galla|kaish\s*galla|kash\s*galla|kes\s*galla|kesgalla|dookan\s*galla|dukan\s*galla)\b/g, 'cash galla'],
  [/\b(s\.?b\.?i\.?\s*card|sbi\s*cc)\b/g, 'sbi card'],
  [/\b(h\.?d\.?f\.?c\.?\s*card|hdfc\s*cc)\b/g, 'hdfc card'],
  [/\b(axis\s*card|axis\s*cc)\b/g, 'axis card'],
  [/\b(s\.?b\.?i\.?|state\s*bank|esbi|esbiai)\b/g, 'sbi bank'],
  [/\b(digikhata|dighikhata|digi\s*khata|dighi\s*khata)\b/g, 'digikhata'],
  [/\b(digipay|digi\s*pay)\b/g, 'digipay'],
  [/\b(a2z|a\s*2\s*z|a\s*to\s*z)\b/g, 'a2z'],
  [/\b(e\s*stamp|e-stamp|estamp)\b/g, 'estamp'],
  [/\b(airtel\s*payment|airtel\s*bank|airtel\s*portal)\b/g, 'airtel'],
  [/\b(paypoint|pay\s*point)\b/g, 'paypoint'],
  [/\b(bharatpe|bharat\s*pe)\b/g, 'bharatpe'],
  [/\b(emitra|e\s*mitra|e-mitra)\b/g, 'emitra'],
  [/\b(phonepe|phone\s*pe|fonpe)\b/g, 'phonepe'],
  [/\b(gpay|google\s*pay|gugal\s*pe)\b/g, 'gpay'],
  [/\b(paytm|petiem)\b/g, 'paytm'],
  [/\b(vishwakarma|vishvkarma|vishvakarma|biswakarma|bishwakarma)\b/g, 'vishvkarma'],
  [/\b(ji|shri|sri|mr|mrs|smt|bhai|sir|sahab)\b/g, ''],
];

const GENERIC_LEDGER_NOUNS = new Set([
  'bank',
  'card',
  'portal',
  'account',
  'khata',
  'loan',
  'upi',
  'scanner',
  'qr',
  'cash',
  'and',
  'the',
  'for',
  'pay',
  'seva',
  'sewa',
  'kendra',
]);

export function phoneticNormalize(input: string): string {
  const digitFixed = normalizeIndicDigits(input || '');
  let latin = digitFixed;
  if (hasDevanagari(latin)) latin = transliterateDevanagariToLatin(latin);
  if (hasGujarati(latin)) latin = transliterateGujaratiToLatin(latin);
  let s = latin
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  for (const [pattern, rep] of SHOP_SYNONYM_REPLACEMENTS) {
    s = s.replace(pattern, rep);
  }

  // Collapse Indian spelling differences (ee->i, oo->u, aa->a, w->v, ph->f, sh->s, double chars)
  s = s
    .replace(/w/g, 'v')
    .replace(/ph/g, 'f')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/aa/g, 'a')
    .replace(/sh/g, 's')
    .replace(/([a-z])\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  return s;
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const matrix: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array(b.length + 1).fill(0)
  );
  for (let i = 0; i <= a.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  return matrix[a.length][b.length];
}

export function isPlaceholderPartyLabel(raw?: string): boolean {
  const s = normalizeIndicDigits(String(raw || ''))
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return true;
  if (GENERIC_HINT_WORDS.has(s.toLowerCase())) return true;
  if (/^\d+$/.test(s)) return true;
  if (
    /^(?:account|acc|a\/c|ac|party|customer|client|entry|row|item|khata|ledger|person|name|user|line|unknown|test|temp|sample|sl|sr|no)\s*(?:no\.?|number|#|:|-|\.)*\s*\d+$/i.test(
      s
    )
  ) {
    return true;
  }
  if (/^(?:unknown|unnamed|unlabelled|misc|other|temp|sample)\s+(?:account|party|customer|entry|name|item)$/i.test(s)) {
    return true;
  }
  if (
    /^(?:खाता|खातेदार|पार्टी|ग्राहक|नाम|एंट्री|मद|खातं|ખાતું|ખાતેદાર|પાર્ટી|ગ્રાહક|નામ)\s*(?:नं\.?|नंबर|क्रमांक|#|:|-|\.)*\s*\d+$/i.test(
      s
    )
  ) {
    return true;
  }
  return false;
}

export function cleanPartyName(raw?: string): string {
  if (!raw) return '';
  const trimmedRaw = normalizeIndicDigits(String(raw)).replace(/\s+/g, ' ').trim();
  if (isPlaceholderPartyLabel(trimmedRaw)) return '';
  let name = trimmedRaw
    .replace(
      /^(?:statement\s+(?:for|of)|ledger\s+(?:of|for)|khata\s+(?:of|for)|customer\s*name|party\s*name|account\s*holder(?:\s*name)?|account\s*name|party|customer|client|name|account|ledger|a\/c|ग्राहक\s*का\s*नाम|पार्टी\s*का\s*नाम|खातेदार(?:\s*का\s*नाम)?|नाम|खाता|ग्राहक|पार्टी|ખાતેદાર(?:\s*નું\s*નામ)?|ગ્રાહક(?:\s*નું\s*નામ)?|પાર્ટી(?:\s*નું\s*નામ)?|ખાતું|નામ)\s*[:\-]?\s*/i,
      ''
    )
    .trim();
  name = name
    .replace(/\s*(?:\(|\[)?(?:mob|mo|ph|phone|mobile)?\s*[:\-]?\s*(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?:\)|\])?\s*$/gi, '')
    .replace(/\s*\((?:\+?91[\s-]?)?\d{10}\)\s*$/g, '')
    .replace(/\s*[-|]\s*(?:₹|rs\.?|inr)\s*[0-9,]+(?:\.[0-9]+)?\s*(?:\/-)?\s*(?:dr|cr)?\.?$/gi, '')
    .replace(/^[:\-–—•|]+\s*/, '')
    .replace(/\s*[:\-–—•|]+$/, '')
    .trim();
  if (isPlaceholderPartyLabel(name)) return '';
  return name.slice(0, 80);
}

const NON_PARTY_PARTICULAR_PREFIXES = new Set([
  'cash',
  'upi',
  'neft',
  'rtgs',
  'imps',
  'aeps',
  'dmt',
  'atm',
  'pos',
  'bill',
  'payment',
  'paid',
  'received',
  'got',
  'gave',
  'diya',
  'mila',
  'aaya',
  'gaya',
  'kharch',
  'expense',
  'deposit',
  'withdrawal',
  'transfer',
  'opening',
  'closing',
  'total',
  'balance',
  'entry',
  'khatabook',
  'khatabook entry',
  'imported row',
  'opening balance',
  'closing balance',
  'bank',
  'interest',
  'charges',
  'fee',
  'commission',
  'refund',
  'recharge',
  'online',
  'udhar',
  'udhari',
  'jama',
  'baki',
  'rokad',
  'breakup',
  'break-up',
  'breakdown',
  'calc',
  'calculation',
  'account',
  'party',
]);

export function extractPartyFromParticulars(particulars?: string): string {
  const txt = normalizeIndicDigits(String(particulars || '')).replace(/\s+/g, ' ').trim();
  if (!txt || txt.length < 3) return '';

  // 1. Explicit embedded labels inside description/remark (Hindi + Gujarati + English)
  const labeled = txt.match(
    /(?:party|customer|name|client|khatedar|ग्राहक|पार्टी|खातेदार|नाम|ગ્રાહક|પાર્ટી|ખાતેદાર|નામ)\s*[:\-]\s*([A-Za-z\u0900-\u097F\u0A80-\u0AFF][A-Za-z0-9\u0900-\u097F\u0A80-\u0AFF\s.&]{1,42}?)(?=\s*(?:\||\/|-|\(|₹|\b(?:rs\.?|inr)\b|\d{2,}|$))/i
  );
  if (labeled?.[1]) {
    const c = cleanPartyName(labeled[1]);
    if (c && !NON_PARTY_PARTICULAR_PREFIXES.has(c.toLowerCase())) return c;
  }

  // 2. UPI / Transfer style narration: "UPI/RAMESH KUMAR/..." or "UPI-RAMESH-..."
  const upiMatch = txt.match(/(?:^|\b)(?:UPI|IMPS|NEFT|RTGS)\s*[/-]\s*([A-Za-z\u0900-\u097F\u0A80-\u0AFF][A-Za-z\u0900-\u097F\u0A80-\u0AFF\s.]{2,36}?)(?=\s*[/-]|$)/i);
  if (upiMatch?.[1]) {
    const c = cleanPartyName(upiMatch[1]);
    if (c && !NON_PARTY_PARTICULAR_PREFIXES.has(c.toLowerCase()) && !/^(dr|cr|pay|ok|sbi|hdfc|icici|axis)$/i.test(c)) {
      return c;
    }
  }

  // 3. "To <Name>" / "By <Name>" / "From <Name>" / "Paid to <Name>" / "Received from <Name>"
  const prepMatch = txt.match(
    /^(?:paid\s+to|received\s+from|sent\s+to|got\s+from|to|by|from)\s+([A-Za-z\u0900-\u097F\u0A80-\u0AFF][A-Za-z\u0900-\u097F\u0A80-\u0AFF\s.&]{1,36}?)(?=\s*(?:[-–—|(/₹]|\b(?:for|via|on|rs\.?|inr)\b|\d{2,}|$))/i
  );
  if (prepMatch?.[1]) {
    const c = cleanPartyName(prepMatch[1]);
    if (c && !NON_PARTY_PARTICULAR_PREFIXES.has(c.toLowerCase())) return c;
  }

  // 4. "<Name> - <remark>" or "<Name> : <remark>" or Bahi-Khata side "<Name> 1500/-"
  const sepMatch = txt.match(/^([A-Za-z\u0900-\u097F\u0A80-\u0AFF][A-Za-z\u0900-\u097F\u0A80-\u0AFF\s.&]{1,32}?)\s*(?:-|–|:|\|)\s+.+$/);
  if (sepMatch?.[1]) {
    const c = cleanPartyName(sepMatch[1]);
    if (c && !NON_PARTY_PARTICULAR_PREFIXES.has(c.toLowerCase()) && c.split(' ').length <= 4) {
      return c;
    }
  }

  // 5. Traditional Bahi-Khata "<amount> ) <Name>" or "<amount> - <Name>"
  const amtRightPartyMatch = txt.match(
    /^(?:₹|rs\.?|inr)?\s*\d[\d,]*(?:\.\d{1,2})?\s*(?:\/-)?\s*[)\]}>|–—:-]+\s*([A-Za-z\u0900-\u097F\u0A80-\u0AFF][A-Za-z0-9\u0900-\u097F\u0A80-\u0AFF\s.&]{1,36}?)(?=\s*(?:\(|\[|\||\/|-|₹|\b(?:rs\.?|inr)\b|\d{3,}|$))/i
  );
  if (amtRightPartyMatch?.[1]) {
    const c = cleanPartyName(amtRightPartyMatch[1]);
    if (c && !NON_PARTY_PARTICULAR_PREFIXES.has(c.toLowerCase()) && c.split(' ').length <= 4) {
      return c;
    }
  }

  // 6. Traditional side name followed directly by amount: "रमेश भाई 500/-" or "મહેશ પટેલ 1200 જમા"
  const sideAmtMatch = txt.match(
    /^([A-Za-z\u0900-\u097F\u0A80-\u0AFF][A-Za-z\u0900-\u097F\u0A80-\u0AFF\s.&]{1,30}?)\s+(?:₹|rs\.?|inr)?\s*\d[\d,]*(?:\.\d{1,2})?(?:\s*\/-)?/i
  );
  if (sideAmtMatch?.[1]) {
    const c = cleanPartyName(sideAmtMatch[1]);
    if (c && !NON_PARTY_PARTICULAR_PREFIXES.has(c.toLowerCase()) && c.split(' ').length <= 3) {
      return c;
    }
  }

  return '';
}

export function normalizePartyKey(raw?: string): string {
  const cleaned = cleanPartyName(raw);
  if (!cleaned) return '';
  return phoneticNormalize(cleaned);
}

function extractNumericIdTs(id: string): number {
  const m = String(id || '').match(/(\d{10,13})/);
  return m ? Number(m[1]) : 0;
}

export function findAccountMatchCandidates(
  partyName: string,
  accounts: ShopAccount[],
  recentAccountIds: Set<string> = new Set()
): AccountMatchCandidate[] {
  const cleaned = cleanPartyName(partyName);
  if (!cleaned || accounts.length === 0) return [];

  const queryRawLower = cleaned.toLowerCase();
  const queryPhonetic = phoneticNormalize(cleaned);
  const allQueryTokens = queryPhonetic.split(' ').filter((t) => t.length >= 2);
  const distinctQueryTokens = allQueryTokens.filter((t) => !GENERIC_LEDGER_NOUNS.has(t));
  const queryTokens = distinctQueryTokens;
  if (!queryPhonetic && allQueryTokens.length === 0) return [];

  const totalCount = accounts.length;
  const candidates: AccountMatchCandidate[] = [];

  accounts.forEach((acc, idx) => {
    const accClean = cleanPartyName(acc.name);
    const accRawLower = accClean.toLowerCase();
    const accPhonetic = phoneticNormalize(accClean);
    const allAccTokens = accPhonetic.split(' ').filter((t) => t.length >= 2);
    const distinctAccTokens = allAccTokens.filter((t) => !GENERIC_LEDGER_NOUNS.has(t));
    const accTokens = distinctAccTokens;

    let score = 0;
    let reason = '';

    if (accRawLower === queryRawLower) {
      score = 100;
      reason = 'Exact Name Match';
    } else if (accPhonetic && accPhonetic === queryPhonetic) {
      score = 96;
      reason = hasDevanagari(cleaned)
        ? `Hindi ↔ English Match ("${cleaned}" = "${acc.name}")`
        : 'Phonetic Exact Match';
    } else if (
      queryTokens.length > 0 &&
      accTokens.length > 0 &&
      queryTokens.every((qt) =>
        accTokens.some((at) => at === qt || (qt.length >= 3 && at.startsWith(qt)))
      )
    ) {
      // Short / partial name e.g. "Maya" or "माया" matching "Maya Vishvkarma", or "Airtel" -> "Airtel Portal"
      score = 88;
      reason = `Short / Partial Name Match ("${cleaned}" → "${acc.name}")`;
    } else if (
      accTokens.length > 0 &&
      queryTokens.length > 0 &&
      accTokens.every((at) =>
        queryTokens.some((qt) => qt === at || (at.length >= 3 && qt.startsWith(at)))
      )
    ) {
      score = 84;
      reason = `Contains Existing Account Name ("${acc.name}")`;
    } else if (
      queryPhonetic.length >= 4 &&
      distinctQueryTokens.length > 0 &&
      distinctAccTokens.length > 0 &&
      (accPhonetic.includes(queryPhonetic) || queryPhonetic.includes(accPhonetic))
    ) {
      score = 78;
      reason = `Partial Name Match ("${cleaned}" ~ "${acc.name}")`;
    } else if (queryTokens.length > 0 && accTokens.length > 0) {
      // Check distinct-token fuzzy / Levenshtein similarity (e.g. "सूरज" vs "Suraj", "माया" vs "Maya")
      let bestTokenScore = 0;
      for (const qt of queryTokens) {
        for (const at of accTokens) {
          if (qt === at) {
            bestTokenScore = Math.max(bestTokenScore, 76);
          } else if (Math.min(qt.length, at.length) >= 3) {
            const dist = levenshteinDistance(qt, at);
            const maxLen = Math.max(qt.length, at.length);
            const sim = 1 - dist / maxLen;
            if (sim >= 0.75) {
              bestTokenScore = Math.max(bestTokenScore, Math.round(60 + sim * 22));
            }
          }
        }
      }
      if (bestTokenScore >= 65) {
        score = bestTokenScore;
        reason = hasDevanagari(cleaned)
          ? `Hindi ↔ English Token Match`
          : `Similar Name Match`;
      }
    }

    if (score >= 65) {
      const isActive = Math.abs(Number(acc.balance || 0)) > 0 || recentAccountIds.has(acc.id);
      const idTs = extractNumericIdTs(acc.id);
      const isRecent = idx >= Math.max(0, totalCount - 4) || idTs > 0;
      candidates.push({
        account: acc,
        score,
        reason,
        isActive,
        isRecent,
      });
    }
  });

  // Sort: primary by match score band (within 6 pts prefer active over settled, and newer/latest over older)
  candidates.sort((a, b) => {
    const bandA = Math.floor(a.score / 8);
    const bandB = Math.floor(b.score / 8);
    if (bandA !== bandB) return bandB - bandA;
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    if (a.isRecent !== b.isRecent) return a.isRecent ? -1 : 1;
    if (a.score !== b.score) return b.score - a.score;
    return extractNumericIdTs(b.account.id) - extractNumericIdTs(a.account.id);
  });

  return candidates.slice(0, 6);
}

export function findMatchingAccount(
  partyName: string,
  accounts: ShopAccount[]
): ShopAccount | null {
  const candidates = findAccountMatchCandidates(partyName, accounts);
  return candidates.length > 0 ? candidates[0].account : null;
}

export function parseBalanceSide(val?: string | null): 'Dr' | 'Cr' | null {
  if (!val) return null;
  const s = String(val).trim().toLowerCase();
  if (!s) return null;
  if (
    s === 'dr' ||
    s === 'dr.' ||
    s === 'debit' ||
    s.includes('you will get') ||
    s.includes('will get') ||
    s.includes('lena') ||
    s.includes('लेना') ||
    s.includes('बाकी') ||
    s.includes('લેવાના') ||
    s.includes('બાકી') ||
    s.includes('receivable')
  ) {
    return 'Dr';
  }
  if (
    s === 'cr' ||
    s === 'cr.' ||
    s === 'credit' ||
    s.includes('you will give') ||
    s.includes('will give') ||
    s.includes('dena') ||
    s.includes('देना') ||
    s.includes('આપવાના') ||
    s.includes('જમા') ||
    s.includes('payable') ||
    s.includes('advance')
  ) {
    return 'Cr';
  }
  return null;
}

export function parseNumericAmount(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val === null || val === undefined) return 0;
  const normalized = normalizeIndicDigits(String(val));
  // If string contains an explicit calculation result like "1,00,000 + 26,504 = 1,26,504", extract the final RHS result
  const eqParts = normalized.split('=');
  const targetStr = eqParts.length > 1 ? eqParts[eqParts.length - 1] : normalized;
  const cleaned = targetStr
    .replace(/\/-+/g, '')
    .replace(/\b(?:rs\.?|inr|only)\b/gi, '')
    .replace(/[₹,\s]/g, '')
    .replace(/(dr|cr)\.?$/i, '')
    .trim();
  const direct = Number(cleaned);
  if (Number.isFinite(direct) && cleaned !== '') return direct;
  const fallbackMatch = targetStr.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  if (fallbackMatch) {
    const parsed = Number(fallbackMatch[0]);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function toSignedDr(
  amount: number | null | undefined,
  explicitSide?: 'Dr' | 'Cr' | string | null,
  defaultPositiveSide: 'Dr' | 'Cr' = 'Dr',
  perspective: StatementPerspective = 'our_books'
): number {
  const num = Number(amount || 0);
  if (!Number.isFinite(num) || num === 0) return 0;
  const side = parseBalanceSide(explicitSide);
  if (perspective === 'bank_statement') {
    // On Bank/Portal/Wallet statements, "Cr" means positive funds held in our account (+Dr in our books)
    if (side === 'Cr') return Math.abs(num);
    if (side === 'Dr') return -Math.abs(num);
  } else {
    if (side === 'Dr') return Math.abs(num);
    if (side === 'Cr') return -Math.abs(num);
  }
  if (num < 0) {
    return defaultPositiveSide === 'Dr' ? -Math.abs(num) : Math.abs(num);
  }
  return defaultPositiveSide === 'Dr' ? Math.abs(num) : -Math.abs(num);
}

export function formatSignedDr(signedDr: number): string {
  const abs = Math.abs(Math.round(signedDr));
  const side = signedDr >= 0 ? 'Dr.' : 'Cr.';
  return `₹${abs.toLocaleString('en-IN')} ${side}`;
}

export function hasVerifiedZeroClosingChain(rows: ParsedScannerRow[]): boolean {
  if (rows.length < 2) return false;
  const last = rows[rows.length - 1];
  const prev = rows[rows.length - 2];
  return (
    last.balance !== null &&
    Math.abs(Number(last.balance)) < 0.01 &&
    last.mathValid === true &&
    prev.balance !== null &&
    Math.abs(Number(prev.balance)) > 0.01
  );
}

export function resolveEffectiveStatementSignedDr(params: {
  ovStatementSignedDr?: number | null;
  alignedLastClosing?: number | null;
  alignedPartyClosing?: number | null;
  latestRowBal?: number | null;
  calculatedSignedDr: number;
  totalDebit: number;
  totalCredit: number;
  rows: ParsedScannerRow[];
}): number | null {
  const {
    ovStatementSignedDr,
    alignedLastClosing,
    alignedPartyClosing,
    latestRowBal,
    calculatedSignedDr,
    totalDebit,
    totalCredit,
    rows,
  } = params;

  const hasCalc = Math.abs(calculatedSignedDr) >= 0.5;
  const verifiedZero = hasVerifiedZeroClosingChain(rows);
  const singleSided = totalDebit <= 0 || totalCredit <= 0;

  if (ovStatementSignedDr !== undefined) {
    if (
      ovStatementSignedDr === 0 &&
      hasCalc &&
      (singleSided || !verifiedZero)
    ) {
      return null;
    }
    return ovStatementSignedDr;
  }

  const pickNonBogus = (candidate: number | null | undefined): number | null => {
    if (candidate === null || candidate === undefined) return null;
    if (Math.abs(candidate) < 0.01 && hasCalc && (singleSided || !verifiedZero)) {
      return null;
    }
    return candidate;
  };

  return (
    pickNonBogus(alignedLastClosing) ??
    pickNonBogus(alignedPartyClosing) ??
    pickNonBogus(latestRowBal) ??
    null
  );
}

export function computeBalanceActionOutcome(params: {
  account: ShopAccount;
  scannedAmountAbs: number;
  scannedSignedDr?: number | null;
  action: BalanceActionMode | null;
}): {
  currentSignedDr: number;
  currentBucketVal: number;
  currentDisplay: string;
  scannedDisplay: string;
  resultingRaw: number;
  resultingSignedDr: number;
  resultingDisplay: string;
  diffRaw: number;
  diffDisplayAmount: number;
} {
  const { account, scannedAmountAbs, scannedSignedDr, action } = params;
  const bucket = getAccountBucket(account);
  const currentRaw = Number(account.balance || 0);
  const currentSignedDr = -currentRaw;
  const currentBucketVal = bucket === 'bucket3' ? currentRaw : -currentRaw;
  const currentDisplay = `${formatINRLabel(Math.abs(currentRaw))} ${currentRaw <= 0 ? 'Dr.' : 'Cr.'}`;

  const amt = Math.abs(Math.round(scannedAmountAbs));
  const targetSigned =
    scannedSignedDr !== null && scannedSignedDr !== undefined
      ? scannedSignedDr
      : bucket === 'bucket3'
      ? -amt
      : amt;

  const scannedDisplay = `${formatINRLabel(amt)} ${
    bucket === 'bucket3' ? 'Cr.' : targetSigned >= 0 ? 'Dr.' : 'Cr.'
  }`;

  let resultingRaw = currentRaw;
  if (action === 'add') {
    // Asset/Udhari (Dr-normal): Add increases Dr (raw -= amt)
    // Liability (Cr-normal): Add increases Cr (raw += amt)
    resultingRaw = bucket === 'bucket3' ? currentRaw + amt : currentRaw - amt;
  } else if (action === 'minus') {
    // Asset/Udhari: Minus decreases Dr (raw += amt)
    // Liability: Minus decreases Cr (raw -= amt)
    resultingRaw = bucket === 'bucket3' ? currentRaw - amt : currentRaw + amt;
  } else if (action === 'replace') {
    resultingRaw = bucket === 'bucket3' ? amt : -targetSigned;
  }

  const resultingSignedDr = -resultingRaw;
  const resultingDisplay = `${formatINRLabel(Math.abs(resultingRaw))} ${
    resultingRaw <= 0 ? 'Dr.' : 'Cr.'
  }`;
  const diffRaw = resultingRaw - currentRaw;

  return {
    currentSignedDr,
    currentBucketVal,
    currentDisplay,
    scannedDisplay,
    resultingRaw,
    resultingSignedDr,
    resultingDisplay,
    diffRaw,
    diffDisplayAmount: Math.abs(Math.round(diffRaw)),
  };
}

function formatINRLabel(val: number): string {
  return `₹${Math.abs(Math.round(val)).toLocaleString('en-IN')}`;
}

export function isNoiseSummaryRow(
  particulars: string,
  debit = 0,
  credit = 0
): boolean {
  const p = (particulars || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!p) return true;

  if (Number(debit || 0) <= 0 && Number(credit || 0) <= 0) {
    return true;
  }

  const exactOrPrefixNoise = [
    'opening balance',
    'opening bal',
    'op. bal',
    'op bal',
    'previous balance',
    'prev balance',
    'prev. bal',
    'closing balance',
    'closing bal',
    'cl. bal',
    'cl bal',
    'final balance',
    'net balance',
    'page total',
    'grand total',
    'sub total',
    'subtotal',
    'total debit',
    'total credit',
    'total amount',
    'total',
    'carried forward',
    'brought forward',
    'balance c/f',
    'balance b/f',
    'bal c/f',
    'bal b/f',
    'c/f',
    'b/f',
    't&c apply',
    'terms and conditions',
    'statement summary',
    'report generated',
    'generated on',
    'powered by khatabook',
    'you will get',
    'you will give',
    'कुल योग',
    'योग',
    'पिछला बाकी',
    'अंतिम शेष',
    'ओपनिंग बैलेंस',
    'क्लोजिंग बैलेंस',
    'કુલ સરવાળો',
    'સરવાળો',
    'કુલ',
    'ઓપનિંગ બેલેન્સ',
    'ક્લોઝિંગ બેલેન્સ',
  ];

  if (
    exactOrPrefixNoise.some(
      (n) => p === n || p.startsWith(`${n}:`) || p.startsWith(`${n} -`) || p.startsWith(`${n} (`)
    )
  ) {
    return true;
  }

  if (/^(page\s*\d+\s*)?(sub\s*)?total(\s*\(|$)/i.test(p)) {
    return true;
  }
  if (/^(opening|closing)\s+balance\b/i.test(p) && !p.includes('paid') && !p.includes('received')) {
    return true;
  }

  return false;
}

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

export function normalizeDateStr(raw?: string): string {
  const fallback = new Date().toISOString().slice(0, 10);
  if (!raw) return fallback;
  const s = normalizeIndicDigits(String(raw)).trim();
  if (!s) return fallback;

  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  const dmyMatch = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (dmyMatch) {
    const dd = dmyMatch[1].padStart(2, '0');
    const mm = dmyMatch[2].padStart(2, '0');
    const yyyy = dmyMatch[3].length === 2 ? `20${dmyMatch[3]}` : dmyMatch[3];
    if (Number(mm) >= 1 && Number(mm) <= 12 && Number(dd) >= 1 && Number(dd) <= 31) {
      return `${yyyy}-${mm}-${dd}`;
    }
  }

  const textMonthMatch = s.match(/^(\d{1,2})[\s,-]+([a-zA-Z]{3,9})[\s,-]+(\d{2,4})/);
  if (textMonthMatch) {
    const dd = textMonthMatch[1].padStart(2, '0');
    const mm = MONTH_MAP[textMonthMatch[2].toLowerCase()];
    const yyyy = textMonthMatch[3].length === 2 ? `20${textMonthMatch[3]}` : textMonthMatch[3];
    if (mm) return `${yyyy}-${mm}-${dd}`;
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return fallback;
}

export function verifyMathRunningBalances(
  inputRows: ParsedScannerRow[],
  perspective: StatementPerspective = 'our_books'
): ParsedScannerRow[] {
  if (inputRows.length === 0) return [];

  let reverseOrder = false;
  if (inputRows.length >= 2) {
    const firstDate = inputRows[0].date;
    const lastDate = inputRows[inputRows.length - 1].date;
    if (firstDate && lastDate && firstDate > lastDate) {
      reverseOrder = true;
    }
  }

  return inputRows.map((row, idx) => {
    const neighborIdx = reverseOrder ? idx + 1 : idx - 1;
    if (
      row.balance === null ||
      neighborIdx < 0 ||
      neighborIdx >= inputRows.length ||
      inputRows[neighborIdx].balance === null
    ) {
      return { ...row, mathValid: row.balance !== null ? true : null, mathNote: '' };
    }

    const prevSigned = toSignedDr(inputRows[neighborIdx].balance, inputRows[neighborIdx].balanceSide, 'Dr');
    const curSigned = toSignedDr(row.balance, row.balanceSide, 'Dr');

    const delta =
      perspective === 'bank_statement'
        ? Number(row.credit || 0) - Number(row.debit || 0)
        : Number(row.debit || 0) - Number(row.credit || 0);

    const expectedSigned = prevSigned + delta;
    const curAbs = Math.abs(Number(row.balance));
    const prevAbs = Math.abs(Number(inputRows[neighborIdx].balance));
    const match =
      Math.abs(curSigned - expectedSigned) <= 2 ||
      Math.abs(curAbs - Math.abs(prevAbs + delta)) <= 2 ||
      Math.abs(curAbs - Math.abs(prevAbs - delta)) <= 2;

    return {
      ...row,
      mathValid: match,
      mathNote: match
        ? 'Math Verified'
        : `Check Bal: Exp ${Math.abs(Math.round(expectedSigned)).toLocaleString('en-IN')}`,
    };
  });
}

export function sortRowsChronological(rows: ParsedScannerRow[]): ParsedScannerRow[] {
  if (rows.length <= 1) return rows;
  const firstDate = rows[0].date;
  const lastDate = rows[rows.length - 1].date;
  if (firstDate && lastDate && firstDate > lastDate) {
    return [...rows].reverse();
  }
  return [...rows].sort((a, b) => {
    const d = a.date.localeCompare(b.date);
    if (d !== 0) return d;
    if (a.lineNumber !== undefined && b.lineNumber !== undefined) {
      return a.lineNumber - b.lineNumber;
    }
    return 0;
  });
}

export function inferBucketFromName(
  name: string,
  matchedAcc: ShopAccount | null
): { bucket: BucketType; category: string } {
  if (matchedAcc) {
    return {
      bucket: getAccountBucket(matchedAcc),
      category: getBaseCategory(matchedAcc.category),
    };
  }
  const p = phoneticNormalize(name || '');
  if (
    /\b(card|hdfc|axis|sbi card|bharatpe|loan|emi|financer|bajaj|karz|credit card|cc)\b/.test(p)
  ) {
    return {
      bucket: 'bucket3',
      category: /\b(card|bharatpe|cc)\b/.test(p) ? 'Credit Card' : 'Loan',
    };
  }
  if (/\b(cash|galla|nakad|rokad)\b/.test(p)) {
    return { bucket: 'bucket1', category: 'Cash' };
  }
  if (/\b(bank|sbi|fd|au|bob|icici|kotak|pnb)\b/.test(p)) {
    return { bucket: 'bucket1', category: 'Bank' };
  }
  if (
    /\b(airtel|digipay|a2z|cms|estamp|digikhata|paypoint|emitra|spice|fino|paytm|phonepe|gpay|upi|portal|wallet)\b/.test(
      p
    )
  ) {
    return { bucket: 'bucket1', category: 'Portal' };
  }
  return { bucket: 'bucket2', category: 'Udhari' };
}

export interface GroupManualOverride {
  partyName?: string;
  matchedAccountId?: string | null;
  selectedAccountIds?: string[];
  multiAccountSplitMode?: 'split' | 'each' | 'custom';
  perAccountAmounts?: Record<string, number>;
  matchConfirmed?: boolean;
  bucket?: BucketType;
  bucketVerified?: boolean;
  category?: string;
  reconcileMode?: 'exact_statement' | 'append_only';
  balanceAction?: BalanceActionMode | null;
  perspective?: StatementPerspective;
  openingSignedDr?: number;
  statementSignedDr?: number | null;
}

export function extractPartyHintFromFileName(fileName: string): string | null {
  if (!fileName) return null;
  const stem = fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\d{1,2}\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s*\d{0,4}\b/gi, ' ')
    .replace(
      /\b(khatabook|okcredit|vyapar|khata|statement|ledger|report|export|passbook|rojmel|daybook|account|customer|party|entries|entry|history|pdf|csv|xlsx|xls|img|scan|photo|page|jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)\b/gi,
      ' '
    )
    .replace(/\d+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cleaned = cleanPartyName(stem);
  if (cleaned.length < 2) return null;
  if (!/[A-Za-z\u0900-\u097F\u0A80-\u0AFF]{2,}/.test(cleaned)) return null;
  return cleaned;
}

export interface BahiKhataRowNormalizerOptions {
  accountHint?: string;
  reportType?: string;
  fileFallbackHint?: string | null;
  pageNumber?: number;
}

function isBreakupContinuationLine(
  text: string,
  hasExplicitDifferentParty: boolean
): boolean {
  if (hasExplicitDifferentParty) return false;
  const norm = normalizeIndicDigits(String(text || '')).replace(/\s+/g, ' ').trim();
  if (!norm) return false;
  if (/^\s*[+(=\[]\s*[\d,]+/.test(norm)) return true;
  if (/^\s*[\d,]+(?:\.\d+)?\s*(?:[+\-*×/]\s*[\d,]+(?:\.\d+)?)+\s*(?:=\s*[\d,]+(?:\.\d+)?)?\s*$/.test(norm)) {
    return true;
  }
  if (/^(?:break\s*-?\s*up|breakdown|calc(?:ulation)?|sub\s*breakup|जोड़|हिसाब\s*जोड़)\b/i.test(norm)) {
    return true;
  }
  return false;
}

/**
 * Spatial Bahi-Khata & Mixed Hindi/Marathi/Gujarati/English row normalizer:
 * 1) Preserves exact handwritten digits & Indic numerals (०-९ / ૦-૯) without rounding or swapping.
 * 2) Rejects placeholder labels ("Account 1", "Party N") so genuine names stay in original script.
 * 3) Only carries forward 0-amount Khatedar section headers to stacked sub-lines — never bleeds
 *    one customer's priced entry name onto an unrelated line below.
 * 4) Keeps calculation/break-up lines inside the parent row's `breakdown` / `particulars` instead
 *    of spawning fake extra accounts or overwriting the main amount.
 */
export function normalizeBahiKhataRows(
  rawRows: PageExtractPayload['rows'],
  opts: BahiKhataRowNormalizerOptions = {}
): ParsedScannerRow[] {
  const inputRows = Array.isArray(rawRows) ? rawRows : [];
  const hasLineNumbers =
    inputRows.length > 1 && inputRows.every((r) => typeof r?.lineNumber === 'number' && Number.isFinite(r.lineNumber));
  const rows = hasLineNumbers
    ? [...inputRows].sort((a, b) => Number(a.lineNumber) - Number(b.lineNumber))
    : inputRows;

  const cleanPageHint = cleanPartyName(opts.accountHint);
  const cleanFileHint = cleanPartyName(opts.fileFallbackHint || '');

  // Detect if rows themselves explicitly name multiple different parties/accounts —
  // never let a misclassified reportType="single_customer" overwrite distinct row names!
  const distinctExplicitParties = new Set<string>();
  for (const r of rows) {
    const p =
      cleanPartyName(r?.partyName) ||
      extractPartyFromParticulars(r?.rawText) ||
      extractPartyFromParticulars(r?.particulars);
    const k = normalizePartyKey(p);
    if (k) distinctExplicitParties.add(k);
  }
  const hasMultipleExplicitParties = distinctExplicitParties.size > 1;
  const isSingleCustomer = opts.reportType === 'single_customer' && !hasMultipleExplicitParties;
  const isMultiCustomer =
    hasMultipleExplicitParties ||
    opts.reportType === 'multi_customer' ||
    opts.reportType === 'rojmel';
  const pageNum = opts.pageNumber ?? 1;

  let headerOnlyKhatedar = isSingleCustomer ? cleanPageHint : '';
  const result: ParsedScannerRow[] = [];

  for (let idx = 0; idx < rows.length; idx++) {
    const r = rows[idx];
    const rawText = String(r.rawText || '').replace(/\s+/g, ' ').trim();
    const breakdownRaw = String(r.breakdown || '').replace(/\s+/g, ' ').trim();
    const particularsRaw = String(r.particulars || '').replace(/\s+/g, ' ').trim();
    const particularsBase = particularsRaw || rawText || 'Entry';

    let debit = Math.abs(parseNumericAmount(r.debit));
    let credit = Math.abs(parseNumericAmount(r.credit));

    // Recover Indic/handwritten numerals from rawText/particulars ONLY if model left both columns 0
    if (debit === 0 && credit === 0 && !isBreakupContinuationLine(particularsRaw || rawText, false)) {
      const sourceText = normalizeIndicDigits(rawText || particularsBase);
      const amtCandidate = sourceText.match(/(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)\s*(?:\/-)?/i);
      if (amtCandidate?.[1]) {
        const val = Math.abs(parseNumericAmount(amtCandidate[1]));
        if (val > 0 && val < 100000000) {
          const low = sourceText.toLowerCase();
          if (
            /\b(cr|credit|jama|mila|liya|aaya|received|got)\b/.test(low) ||
            /(जमा|मिला|लिया|आया|આવ્યા|જમા|મેળવ્યા)/.test(sourceText)
          ) {
            credit = val;
          } else {
            debit = val;
          }
        }
      }
    }

    const explicitFromField = cleanPartyName(r.partyName);
    const explicitParty =
      explicitFromField ||
      extractPartyFromParticulars(rawText) ||
      extractPartyFromParticulars(particularsBase);

    // Only fold genuine 0-amount unlabelled arithmetic continuation sub-lines into prevRow;
    // never swallow a priced transaction row (debit > 0 || credit > 0) even if it carries breakdown!
    const prevRow = result.length > 0 ? result[result.length - 1] : null;
    if (
      prevRow &&
      debit === 0 &&
      credit === 0 &&
      !explicitParty &&
      isBreakupContinuationLine(breakdownRaw || particularsRaw || rawText, false)
    ) {
      const frag = breakdownRaw || rawText || particularsRaw;
      if (frag) {
        const nextBreakdown = prevRow.breakdown
          ? prevRow.breakdown.includes(frag)
            ? prevRow.breakdown
            : `${prevRow.breakdown}; ${frag}`
          : frag;
        const breakupTag = `[Breakup: ${frag}]`;
        prevRow.breakdown = nextBreakdown;
        if (!prevRow.particulars.includes(frag)) {
          prevRow.particulars = `${prevRow.particulars} ${breakupTag}`.trim();
        }
      }
      continue;
    }

    // Pure 0-amount Khatedar heading above stacked sub-lines
    if (debit <= 0 && credit <= 0) {
      if (explicitParty && !isNoiseSummaryRow(particularsBase, 1, 0)) {
        headerOnlyKhatedar = explicitParty;
      }
      continue;
    }

    if (isNoiseSummaryRow(particularsBase, debit, credit)) continue;

    // Never allow one row's explicit name to be overwritten by pageHint or bleed onto unrelated rows
    const rowParty = isSingleCustomer
      ? explicitParty || cleanPageHint || cleanFileHint
      : isMultiCustomer
      ? explicitParty || headerOnlyKhatedar || ''
      : explicitParty || headerOnlyKhatedar || cleanPageHint || cleanFileHint;

    const finalParticulars =
      breakdownRaw && !particularsBase.includes(breakdownRaw)
        ? `${particularsBase} [Breakup: ${breakdownRaw}]`.trim()
        : particularsBase;

    const balRaw =
      r.balance !== null && r.balance !== undefined && String(r.balance).trim() !== ''
        ? parseNumericAmount(r.balance)
        : null;
    const balSide = parseBalanceSide(r.balanceSide);

    result.push({
      id: `pg${pageNum}_r${idx}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ...(typeof r.lineNumber === 'number' && Number.isFinite(r.lineNumber) ? { lineNumber: r.lineNumber } : {}),
      date: normalizeDateStr(r.date),
      partyName: rowParty,
      particulars: finalParticulars,
      ...(breakdownRaw ? { breakdown: breakdownRaw } : {}),
      ...(rawText ? { rawText } : {}),
      debit,
      credit,
      balance: balRaw,
      balanceSide: balSide,
      utr: String(r.utr || '').trim(),
      selected: true,
      pageNumber: pageNum,
    });
  }

  return result;
}

/**
 * Merges horizontally split page bands (e.g. Top Half + Bottom Half, or 3 bands)
 * cleanly in top-to-bottom order, carrying active 0-amount Khatedar headings across cuts
 * and removing overlap-zone duplicates without swapping or dropping genuine entries.
 */
export function mergeBandPayloads(bandPayloads: PageExtractPayload[]): PageExtractPayload {
  const validBands = (bandPayloads || []).filter(Boolean);
  if (validBands.length === 0) return { rows: [] };
  if (validBands.length === 1) return validBands[0];

  let accountHint = '';
  let reportType: string | undefined;
  let openingBalance: number | null = null;
  let openingBalanceSide: 'Dr' | 'Cr' | string | null = null;
  let closingBalance: number | null = null;
  let closingBalanceSide: 'Dr' | 'Cr' | string | null = null;
  const partySummariesMap = new Map<string, PagePartySummaryHint>();

  type RawPayloadRow = NonNullable<PageExtractPayload['rows']>[number];
  const mergedRows: RawPayloadRow[] = [];
  let prevBandTailStart = 0;
  let activeHeaderAcrossBands = '';

  for (let bIdx = 0; bIdx < validBands.length; bIdx++) {
    const band = validBands[bIdx];
    const bandHint = cleanPartyName(band.accountHint);
    if (!accountHint && bandHint) accountHint = bandHint;
    if (!reportType && band.reportType) reportType = band.reportType;
    if (openingBalance === null && band.openingBalance !== null && band.openingBalance !== undefined) {
      openingBalance = band.openingBalance;
      openingBalanceSide = band.openingBalanceSide ?? null;
    }
    if (band.closingBalance !== null && band.closingBalance !== undefined) {
      closingBalance = band.closingBalance;
      closingBalanceSide = band.closingBalanceSide ?? null;
    }
    if (Array.isArray(band.partySummaries)) {
      for (const ps of band.partySummaries) {
        const cleanSummaryName = cleanPartyName(ps.partyName);
        const k = normalizePartyKey(cleanSummaryName);
        if (!k) continue;
        const prev = partySummariesMap.get(k);
        if (!prev) {
          partySummariesMap.set(k, { ...ps, partyName: cleanSummaryName });
        } else {
          partySummariesMap.set(k, {
            partyName: prev.partyName || cleanSummaryName,
            openingBalance: prev.openingBalance ?? ps.openingBalance,
            openingSide: prev.openingSide ?? ps.openingSide,
            closingBalance: ps.closingBalance ?? prev.closingBalance,
            closingSide: ps.closingSide ?? prev.closingSide,
          });
        }
      }
    }

    const bandRows = Array.isArray(band.rows) ? band.rows : [];
    const consumedTailIndices = new Set<number>();
    const tailStart = Math.max(prevBandTailStart, mergedRows.length - 8);
    const tailSliceEnd = mergedRows.length;
    const isBandSingleCustomer = (band.reportType || reportType) === 'single_customer';

    const bandAddedStart = mergedRows.length;
    for (let rIdx = 0; rIdx < bandRows.length; rIdx++) {
      const r = bandRows[rIdx];
      const debit = Math.abs(parseNumericAmount(r.debit));
      const credit = Math.abs(parseNumericAmount(r.credit));
      const explicitRowParty =
        cleanPartyName(r.partyName) ||
        extractPartyFromParticulars(r.rawText) ||
        extractPartyFromParticulars(r.particulars);

      if (debit === 0 && credit === 0 && explicitRowParty) {
        activeHeaderAcrossBands = explicitRowParty;
      } else if (explicitRowParty) {
        activeHeaderAcrossBands = '';
      }

      const resolvedParty =
        explicitRowParty ||
        activeHeaderAcrossBands ||
        (isBandSingleCustomer ? bandHint || accountHint : '');
      const candidateRow: RawPayloadRow = {
        ...r,
        partyName: resolvedParty,
        lineNumber: mergedRows.length + 1,
      };

      // Cross-band overlap deduplication only on the first 8 rows of subsequent bands
      let isSeamDupe = false;
      if (bIdx > 0 && rIdx < 8 && (debit > 0 || credit > 0)) {
        const cPartyKey = normalizePartyKey(candidateRow.partyName);
        const cBal =
          candidateRow.balance !== null && candidateRow.balance !== undefined && String(candidateRow.balance).trim() !== ''
            ? parseNumericAmount(candidateRow.balance)
            : null;
        const cText = phoneticNormalize(candidateRow.rawText || candidateRow.particulars || '');
        const cDate = candidateRow.date ? normalizeDateStr(candidateRow.date) : '';

        for (let t = tailStart; t < tailSliceEnd; t++) {
          if (consumedTailIndices.has(t)) continue;
          const tail = mergedRows[t];
          const tDebit = Math.abs(parseNumericAmount(tail.debit));
          const tCredit = Math.abs(parseNumericAmount(tail.credit));
          if (Math.abs(debit - tDebit) > 1 || Math.abs(credit - tCredit) > 1) continue;

          const tPartyKey = normalizePartyKey(tail.partyName);
          const partyMatches = !cPartyKey || !tPartyKey || cPartyKey === tPartyKey;
          if (!partyMatches) continue;

          const tBal =
            tail.balance !== null && tail.balance !== undefined && String(tail.balance).trim() !== ''
              ? parseNumericAmount(tail.balance)
              : null;
          const balMatches = cBal !== null && tBal !== null && Math.abs(cBal - tBal) <= 1;

          const tText = phoneticNormalize(tail.rawText || tail.particulars || '');
          const textMatches =
            cText.length >= 3 &&
            tText.length >= 3 &&
            (cText === tText || cText.includes(tText) || tText.includes(cText));

          const tDate = tail.date ? normalizeDateStr(tail.date) : '';
          const dateAndPartyMatch = Boolean(cDate && tDate && cDate === tDate && cPartyKey && tPartyKey && cPartyKey === tPartyKey);

          if (balMatches || textMatches || dateAndPartyMatch || (!cText && !tText)) {
            consumedTailIndices.add(t);
            isSeamDupe = true;
            break;
          }
        }
      }

      if (!isSeamDupe) {
        mergedRows.push(candidateRow);
      }
    }
    prevBandTailStart = bandAddedStart;
  }

  return {
    accountHint: accountHint || undefined,
    reportType,
    openingBalance,
    openingBalanceSide,
    closingBalance,
    closingBalanceSide,
    partySummaries: Array.from(partySummariesMap.values()),
    rows: mergedRows,
  };
}

export interface PartySummaryEntry {
  openingSignedDr: number | null;
  closingSignedDr: number | null;
  openingRawSide?: 'Dr' | 'Cr' | null;
  closingRawSide?: 'Dr' | 'Cr' | null;
}

export function buildScannerAccountGroups(params: {
  rows: ParsedScannerRow[];
  accounts: ShopAccount[];
  recentAccountIds?: Set<string>;
  scanPartyMode: ScanPartyMode;
  targetShopAccount: ShopAccount | null;
  pageAccountHints: string[];
  pageReportTypes: string[];
  firstPageOpeningSignedDr: number | null;
  lastReportedClosingSignedDr: number | null;
  firstPageOpeningRawSide?: 'Dr' | 'Cr' | null;
  lastReportedClosingRawSide?: 'Dr' | 'Cr' | null;
  partySummaryMap: Record<string, PartySummaryEntry>;
  manualOverrides?: Record<string, GroupManualOverride>;
  greenDebitRules?: GreenDebitRuleStore;
  defaultToPartyMode?: boolean;
  forceSingleTargetAccount?: boolean;
}): {
  detectedMode: Exclude<ScanPartyMode, 'auto'>;
  groups: ScannerAccountPreview[];
} {
  const {
    rows,
    accounts,
    recentAccountIds = new Set<string>(),
    scanPartyMode,
    targetShopAccount,
    pageAccountHints,
    pageReportTypes,
    firstPageOpeningSignedDr,
    lastReportedClosingSignedDr,
    firstPageOpeningRawSide,
    lastReportedClosingRawSide,
    partySummaryMap,
    manualOverrides = {},
    greenDebitRules = loadGreenDebitRules(),
    defaultToPartyMode = false,
    forceSingleTargetAccount = false,
  } = params;

  const activeRows = rows.filter((r) => r.selected);

  // Group normalized party names using Hindi + English phonetic key
  const rowParties = new Set<string>();
  const rowPartyDisplay: Record<string, string> = {};
  for (const r of rows) {
    const key = normalizePartyKey(r.partyName);
    if (key) {
      rowParties.add(key);
      if (!rowPartyDisplay[key]) rowPartyDisplay[key] = cleanPartyName(r.partyName);
    }
  }

  const hintParties = new Set<string>();
  const hintPartyDisplay: Record<string, string> = {};
  for (const h of pageAccountHints) {
    const key = normalizePartyKey(h);
    if (key) {
      hintParties.add(key);
      if (!hintPartyDisplay[key]) hintPartyDisplay[key] = cleanPartyName(h);
    }
  }

  const hasBankReport = pageReportTypes.some((t) => t === 'bank_statement');
  const hasMultiReport = pageReportTypes.some((t) => t === 'multi_customer' || t === 'rojmel');

  let detectedMode: Exclude<ScanPartyMode, 'auto'>;
  if (scanPartyMode !== 'auto') {
    detectedMode = scanPartyMode;
  } else if (hasBankReport && !defaultToPartyMode) {
    detectedMode = 'shop_account';
  } else if (forceSingleTargetAccount) {
    detectedMode = 'single_party';
  } else if (rowParties.size > 1 || (hasMultiReport && rowParties.size >= 1)) {
    detectedMode = 'multi_party';
  } else if (rowParties.size === 1 || hintParties.size === 1) {
    detectedMode = 'single_party';
  } else if (hintParties.size > 1) {
    detectedMode = 'multi_party';
  } else if (defaultToPartyMode) {
    detectedMode = 'single_party';
  } else {
    detectedMode = 'shop_account';
  }

  const isPortalOrBankAsset = (
    account: ShopAccount | null,
    bucket?: BucketType,
    category?: string
  ): boolean => {
    const effectiveBucket = bucket || (account ? getAccountBucket(account) : 'bucket2');
    if (effectiveBucket !== 'bucket1') return false;
    const base = getBaseCategory(category || account?.category || '').toLowerCase();
    return base.includes('bank') || base.includes('portal') || base.includes('wallet');
  };

  const inferPerspective = (
    account: ShopAccount | null,
    bucket?: BucketType,
    category?: string
  ): StatementPerspective => {
    const effectiveBucket = bucket || (account ? getAccountBucket(account) : 'bucket2');
    if (effectiveBucket === 'bucket2' || effectiveBucket === 'bucket3') {
      return 'our_books';
    }
    if (hasBankReport) return 'bank_statement';
    if (isPortalOrBankAsset(account, effectiveBucket, category)) return 'bank_statement';
    return 'our_books';
  };

  const alignSummarySignedForPerspective = (
    signedVal: number | null | undefined,
    rawSide: 'Dr' | 'Cr' | null | undefined,
    perspective: StatementPerspective,
    bucket: BucketType
  ): number | null => {
    if (signedVal === null || signedVal === undefined) return null;
    if (perspective === 'bank_statement' && bucket === 'bucket1') {
      if (rawSide === 'Cr') return Math.abs(signedVal);
      if (rawSide === 'Dr') return -Math.abs(signedVal);
    }
    return signedVal;
  };

  if (detectedMode === 'shop_account') {
    const groupKey = '__shop_target__';
    const ov = manualOverrides[groupKey] || {};
    const matchedAcc =
      (ov.matchedAccountId ? accounts.find((a) => a.id === ov.matchedAccountId) : null) ||
      targetShopAccount ||
      accounts[0] ||
      null;
    const bucket = ov.bucket || (matchedAcc ? getAccountBucket(matchedAcc) : 'bucket1');
    const category = ov.category || (matchedAcc ? getBaseCategory(matchedAcc.category) : 'Bank');
    const perspective = ov.perspective || inferPerspective(matchedAcc, bucket, category);
    const chronoRows = sortRowsChronological(activeRows);

    const debitCount = chronoRows.filter((r) => r.debit > 0).length;
    const creditCount = chronoRows.filter((r) => r.credit > 0).length;
    const totalDebit = chronoRows.reduce((s, r) => s + Number(r.debit || 0), 0);
    const totalCredit = chronoRows.reduce((s, r) => s + Number(r.credit || 0), 0);

    const alignedFirstOpening = alignSummarySignedForPerspective(
      firstPageOpeningSignedDr,
      firstPageOpeningRawSide,
      perspective,
      bucket
    );
    const openingSignedDr =
      ov.openingSignedDr !== undefined ? ov.openingSignedDr : alignedFirstOpening ?? 0;

    const netTxSignedDelta =
      perspective === 'bank_statement' ? totalCredit - totalDebit : totalDebit - totalCredit;
    const calculatedSignedDr = openingSignedDr + netTxSignedDelta;

    const latestRowBal =
      chronoRows.length > 0 && chronoRows[chronoRows.length - 1].balance !== null
        ? toSignedDr(
            chronoRows[chronoRows.length - 1].balance,
            chronoRows[chronoRows.length - 1].balanceSide,
            'Dr',
            perspective
          )
        : null;

    const alignedLastClosing = alignSummarySignedForPerspective(
      lastReportedClosingSignedDr,
      lastReportedClosingRawSide,
      perspective,
      bucket
    );

    const statementSignedDr = resolveEffectiveStatementSignedDr({
      ovStatementSignedDr: ov.statementSignedDr,
      alignedLastClosing,
      latestRowBal,
      calculatedSignedDr,
      totalDebit,
      totalCredit,
      rows: chronoRows,
    });

    const candidates = findAccountMatchCandidates(
      matchedAcc?.name || pageAccountHints[0] || '',
      accounts,
      recentAccountIds
    );
    const selectedAccountIds =
      ov.selectedAccountIds && ov.selectedAccountIds.length > 0
        ? ov.selectedAccountIds
        : matchedAcc
        ? [matchedAcc.id]
        : [];
    const resolvedShopPartyName =
      ov.partyName ||
      matchedAcc?.name ||
      pageAccountHints[0] ||
      activeRows[0]?.partyName ||
      'Shop Account';
    const ruleMatch = matchesLearnedGreenDebitRule(
      {
        id: matchedAcc?.id,
        name: resolvedShopPartyName,
        category,
        bucket,
      },
      greenDebitRules
    );
    const effectiveStatementSignedDr =
      ruleMatch.matched && bucket === 'bucket1' && statementSignedDr !== null && statementSignedDr < 0
        ? Math.abs(statementSignedDr)
        : statementSignedDr;
    const balanceAction = selectedAccountIds.length > 0 ? (ov.balanceAction ?? null) : 'new_account';
    const isAmbiguousCreditDebit =
      balanceAction === null ||
      (bucket === 'bucket1' && effectiveStatementSignedDr !== null && effectiveStatementSignedDr < 0) ||
      (totalDebit > 0 && totalCredit > 0);

    return {
      detectedMode,
      groups: [
        {
          groupKey,
          partyName: resolvedShopPartyName,
          englishNameHint: phoneticNormalize(resolvedShopPartyName),
          matchedAccountId: selectedAccountIds[0] || matchedAcc?.id || null,
          matchedAccountName: matchedAcc?.name || null,
          selectedAccountIds,
          multiAccountSplitMode: ov.multiAccountSplitMode || 'each',
          perAccountAmounts: ov.perAccountAmounts,
          matchConfirmed: ov.matchConfirmed ?? true,
          candidates,
          bucket,
          bucketVerified: ov.bucketVerified ?? Boolean(ov.matchConfirmed && matchedAcc),
          category,
          reconcileMode: ov.reconcileMode || (effectiveStatementSignedDr !== null ? 'exact_statement' : 'append_only'),
          balanceAction,
          perspective,
          openingSignedDr,
          calculatedSignedDr,
          statementSignedDr: effectiveStatementSignedDr,
          debitCount,
          creditCount,
          totalDebit,
          totalCredit,
          rows: chronoRows,
          learnedGreenDebitReason: ruleMatch.reason,
          isAmbiguousCreditDebit,
        },
      ],
    };
  }

  if (detectedMode === 'single_party') {
    const groupKey = '__single_party__';
    const ov = manualOverrides[groupKey] || {};
    const firstRowKey = Array.from(rowParties)[0] || '';
    const firstHintKey = Array.from(hintParties)[0] || '';
    const isConsolidatedMultiParty = rowParties.size > 1 || hintParties.size > 1;
    const detectedPartyName =
      (isConsolidatedMultiParty ? hintPartyDisplay[firstHintKey] : '') ||
      rowPartyDisplay[firstRowKey] ||
      hintPartyDisplay[firstHintKey] ||
      (!(defaultToPartyMode || forceSingleTargetAccount) ? targetShopAccount?.name : '') ||
      'Customer Ledger';
    const finalPartyName = ov.partyName !== undefined ? ov.partyName : detectedPartyName;

    const candidates = findAccountMatchCandidates(finalPartyName, accounts, recentAccountIds);
    const topMatch = candidates.length > 0 ? candidates[0].account : null;

    const matchedAcc =
      ov.matchedAccountId !== undefined
        ? accounts.find((a) => a.id === ov.matchedAccountId) || null
        : topMatch;

    // If an account match candidate was found, require explicit user confirmation unless overridden
    const matchConfirmed =
      ov.matchConfirmed !== undefined
        ? ov.matchConfirmed
        : candidates.length === 0;

    const inferred = inferBucketFromName(finalPartyName, matchedAcc);
    const bucket: BucketType = ov.bucket || inferred.bucket;
    const category = ov.category || (matchedAcc ? getBaseCategory(matchedAcc.category) : inferred.category);
    const perspective = ov.perspective || inferPerspective(matchedAcc, bucket, category);
    const chronoRows = sortRowsChronological(activeRows);
    const selectedAccountIds =
      ov.selectedAccountIds !== undefined
        ? ov.selectedAccountIds
        : matchedAcc
        ? [matchedAcc.id]
        : [];
    const primaryMatchedAcc =
      selectedAccountIds.length > 0
        ? accounts.find((a) => a.id === selectedAccountIds[0]) || matchedAcc
        : matchedAcc;

    const debitCount = chronoRows.filter((r) => r.debit > 0).length;
    const creditCount = chronoRows.filter((r) => r.credit > 0).length;
    const totalDebit = chronoRows.reduce((s, r) => s + Number(r.debit || 0), 0);
    const totalCredit = chronoRows.reduce((s, r) => s + Number(r.credit || 0), 0);

    const partySum = partySummaryMap[normalizePartyKey(finalPartyName)];
    const hintMatchedAcc = firstHintKey
      ? accounts.find(
          (a) =>
            normalizePartyKey(a.name) === firstHintKey ||
            a.name.trim().toLowerCase() === (hintPartyDisplay[firstHintKey] || '').trim().toLowerCase()
        ) || null
      : null;
    const pageSummaryBelongsToOtherAccount = Boolean(
      !isConsolidatedMultiParty &&
        hintMatchedAcc &&
        primaryMatchedAcc &&
        hintMatchedAcc.id !== primaryMatchedAcc.id
    );

    const alignedFirstOpening = pageSummaryBelongsToOtherAccount
      ? null
      : alignSummarySignedForPerspective(
          firstPageOpeningSignedDr,
          firstPageOpeningRawSide,
          perspective,
          bucket
        );
    const alignedPartyOpening = alignSummarySignedForPerspective(
      partySum?.openingSignedDr,
      partySum?.openingRawSide,
      perspective,
      bucket
    );

    const inferredOpening = (() => {
      if (isConsolidatedMultiParty) {
        if (alignedFirstOpening !== null) return alignedFirstOpening;
        const summaryEntries = Object.values(partySummaryMap || {});
        if (summaryEntries.length > 1 && summaryEntries.every((s) => s.openingSignedDr !== null)) {
          return summaryEntries.reduce((acc, s) => acc + Number(s.openingSignedDr || 0), 0);
        }
        return 0;
      }
      if (alignedFirstOpening !== null) return alignedFirstOpening;
      if (alignedPartyOpening !== null) {
        return alignedPartyOpening;
      }
      if (!pageSummaryBelongsToOtherAccount && chronoRows.length > 0 && chronoRows[0].balance !== null) {
        const firstBal = toSignedDr(chronoRows[0].balance, chronoRows[0].balanceSide, 'Dr', perspective);
        const firstDelta =
          perspective === 'bank_statement'
            ? chronoRows[0].credit - chronoRows[0].debit
            : chronoRows[0].debit - chronoRows[0].credit;
        if (Math.abs(firstBal) < 0.01 && Math.abs(firstDelta) > 0.5) {
          // Only treat a 0 balance on row 0 as genuine if there's a verified running-balance chain continuing from 0
          if (chronoRows.length < 2 || chronoRows[1].balance === null) {
            return 0;
          }
          const secondBal = toSignedDr(chronoRows[1].balance, chronoRows[1].balanceSide, 'Dr', perspective);
          const secondDelta =
            perspective === 'bank_statement'
              ? chronoRows[1].credit - chronoRows[1].debit
              : chronoRows[1].debit - chronoRows[1].credit;
          if (Math.abs(secondBal) < 0.01 || Math.abs(secondBal - secondDelta) > 2) {
            return 0;
          }
        }
        return firstBal - firstDelta;
      }
      return 0;
    })();

    const openingSignedDr = ov.openingSignedDr !== undefined ? ov.openingSignedDr : inferredOpening;
    const netTxSignedDelta =
      perspective === 'bank_statement' ? totalCredit - totalDebit : totalDebit - totalCredit;
    const calculatedSignedDr = openingSignedDr + netTxSignedDelta;

    const latestRowBal =
      !pageSummaryBelongsToOtherAccount &&
      chronoRows.length > 0 &&
      chronoRows[chronoRows.length - 1].balance !== null
        ? toSignedDr(
            chronoRows[chronoRows.length - 1].balance,
            chronoRows[chronoRows.length - 1].balanceSide,
            'Dr',
            perspective
          )
        : null;

    const alignedLastClosing = pageSummaryBelongsToOtherAccount
      ? null
      : alignSummarySignedForPerspective(
          lastReportedClosingSignedDr,
          lastReportedClosingRawSide,
          perspective,
          bucket
        );
    const alignedPartyClosing = alignSummarySignedForPerspective(
      partySum?.closingSignedDr,
      partySum?.closingRawSide,
      perspective,
      bucket
    );

    const statementSignedDr = (() => {
      if (ov.statementSignedDr !== undefined) {
        return resolveEffectiveStatementSignedDr({
          ovStatementSignedDr: ov.statementSignedDr,
          calculatedSignedDr,
          totalDebit,
          totalCredit,
          rows: chronoRows,
        });
      }
      if (isConsolidatedMultiParty) {
        const summaryValues = Object.values(partySummaryMap || {});
        if (
          summaryValues.length > 1 &&
          rowParties.size <= summaryValues.length &&
          summaryValues.every((s) => s.closingSignedDr !== null)
        ) {
          const sumVal = summaryValues.reduce((acc, s) => acc + Number(s.closingSignedDr || 0), 0);
          return resolveEffectiveStatementSignedDr({
            alignedLastClosing: sumVal,
            calculatedSignedDr,
            totalDebit,
            totalCredit,
            rows: chronoRows,
          });
        }
        return null;
      }
      return resolveEffectiveStatementSignedDr({
        alignedLastClosing,
        alignedPartyClosing,
        latestRowBal,
        calculatedSignedDr,
        totalDebit,
        totalCredit,
        rows: chronoRows,
      });
    })();

    const ruleMatch = matchesLearnedGreenDebitRule(
      {
        id: primaryMatchedAcc?.id,
        name: finalPartyName,
        category: ov.category || (primaryMatchedAcc ? getBaseCategory(primaryMatchedAcc.category) : inferred.category),
        bucket,
      },
      greenDebitRules
    );
    const effectiveBucket: BucketType =
      !ov.bucket && ruleMatch.matched && bucket !== 'bucket3' ? 'bucket1' : bucket;
    const effectiveStatementSignedDr =
      ruleMatch.matched && effectiveBucket === 'bucket1' && statementSignedDr !== null && statementSignedDr < 0
        ? Math.abs(statementSignedDr)
        : statementSignedDr;
    const balanceAction = selectedAccountIds.length > 0 ? (ov.balanceAction ?? null) : 'new_account';
    const isAmbiguousCreditDebit =
      balanceAction === null ||
      (effectiveBucket === 'bucket1' && effectiveStatementSignedDr !== null && effectiveStatementSignedDr < 0) ||
      (totalDebit > 0 && totalCredit > 0);

    const displayNameHint =
      hasDevanagari(finalPartyName) || hasGujarati(finalPartyName)
        ? phoneticNormalize(finalPartyName)
        : undefined;

    return {
      detectedMode,
      groups: [
        {
          groupKey,
          partyName: finalPartyName,
          englishNameHint: displayNameHint,
          matchedAccountId: primaryMatchedAcc?.id || null,
          matchedAccountName: primaryMatchedAcc?.name || null,
          selectedAccountIds,
          multiAccountSplitMode: ov.multiAccountSplitMode || 'each',
          perAccountAmounts: ov.perAccountAmounts,
          matchConfirmed,
          candidates,
          bucket: effectiveBucket,
          bucketVerified: ov.bucketVerified ?? Boolean(matchConfirmed && (primaryMatchedAcc || matchedAcc)),
          category: ov.category || (primaryMatchedAcc ? getBaseCategory(primaryMatchedAcc.category) : inferred.category),
          reconcileMode: ov.reconcileMode || 'exact_statement',
          balanceAction,
          perspective,
          openingSignedDr,
          calculatedSignedDr,
          statementSignedDr: effectiveStatementSignedDr,
          debitCount,
          creditCount,
          totalDebit,
          totalCredit,
          rows: chronoRows,
          learnedGreenDebitReason: ruleMatch.reason,
          isAmbiguousCreditDebit,
        },
      ],
    };
  }

  // Multi-party mode: group rows by Hindi+Gujarati+English normalized party name;
  // never silently fold an unlabelled row into another party when multiple parties exist
  const groupedMap = new Map<string, { displayName: string; rows: ParsedScannerRow[] }>();
  const summaryNames = Object.keys(partySummaryMap || {});
  const fallbackPartyName =
    rowParties.size <= 1
      ? cleanPartyName(pageAccountHints.find((h) => Boolean(cleanPartyName(h)))) ||
        (summaryNames.length === 1 ? cleanPartyName(summaryNames[0]) : '') ||
        ''
      : '';

  activeRows.forEach((r, idx) => {
    const extracted =
      cleanPartyName(r.partyName) ||
      extractPartyFromParticulars(r.rawText) ||
      extractPartyFromParticulars(r.particulars);
    const rawName = extracted || fallbackPartyName || `Unassigned Entry ${idx + 1}`;
    const key = extracted
      ? normalizePartyKey(extracted) || `row_${r.id}`
      : fallbackPartyName
      ? normalizePartyKey(fallbackPartyName) || 'general_party'
      : `unassigned_${r.id}`;
    const existing = groupedMap.get(key);
    if (existing) {
      existing.rows.push(r);
    } else {
      groupedMap.set(key, { displayName: rawName, rows: [r] });
    }
  });

  const groups: ScannerAccountPreview[] = [];
  for (const [key, entry] of groupedMap.entries()) {
    const ov = manualOverrides[key] || {};
    const finalPartyName = ov.partyName !== undefined ? ov.partyName : entry.displayName;
    const candidates = findAccountMatchCandidates(finalPartyName, accounts, recentAccountIds);
    const topMatch = candidates.length > 0 ? candidates[0].account : null;

    const matchedAcc =
      ov.matchedAccountId !== undefined
        ? accounts.find((a) => a.id === ov.matchedAccountId) || null
        : topMatch;

    const matchConfirmed =
      ov.matchConfirmed !== undefined
        ? ov.matchConfirmed
        : candidates.length === 0;

    const inferred = inferBucketFromName(finalPartyName, matchedAcc);
    const bucket: BucketType = ov.bucket || inferred.bucket;
    const category = ov.category || (matchedAcc ? getBaseCategory(matchedAcc.category) : inferred.category);
    const perspective = ov.perspective || inferPerspective(matchedAcc, bucket, category);
    const chronoRows = sortRowsChronological(entry.rows);
    const selectedAccountIds =
      ov.selectedAccountIds !== undefined
        ? ov.selectedAccountIds
        : matchedAcc
        ? [matchedAcc.id]
        : [];
    const primaryMatchedAcc =
      selectedAccountIds.length > 0
        ? accounts.find((a) => a.id === selectedAccountIds[0]) || matchedAcc
        : matchedAcc;

    const debitCount = chronoRows.filter((r) => r.debit > 0).length;
    const creditCount = chronoRows.filter((r) => r.credit > 0).length;
    const totalDebit = chronoRows.reduce((s, r) => s + Number(r.debit || 0), 0);
    const totalCredit = chronoRows.reduce((s, r) => s + Number(r.credit || 0), 0);

    const partySum = partySummaryMap[key];
    const alignedPartyOpening = alignSummarySignedForPerspective(
      partySum?.openingSignedDr,
      partySum?.openingRawSide,
      perspective,
      bucket
    );
    const inferredOpening = (() => {
      if (alignedPartyOpening !== null) {
        return alignedPartyOpening;
      }
      if (chronoRows.length > 0 && chronoRows[0].balance !== null) {
        const firstBal = toSignedDr(chronoRows[0].balance, chronoRows[0].balanceSide, 'Dr', perspective);
        const firstDelta =
          perspective === 'bank_statement'
            ? chronoRows[0].credit - chronoRows[0].debit
            : chronoRows[0].debit - chronoRows[0].credit;
        if (Math.abs(firstBal) < 0.01 && Math.abs(firstDelta) > 0.5) {
          if (chronoRows.length < 2 || chronoRows[1].balance === null) {
            return 0;
          }
          const secondBal = toSignedDr(chronoRows[1].balance, chronoRows[1].balanceSide, 'Dr', perspective);
          const secondDelta =
            perspective === 'bank_statement'
              ? chronoRows[1].credit - chronoRows[1].debit
              : chronoRows[1].debit - chronoRows[1].credit;
          if (Math.abs(secondBal) < 0.01 || Math.abs(secondBal - secondDelta) > 2) {
            return 0;
          }
        }
        if (Math.abs(firstBal - firstDelta) > 1 && chronoRows.length > 1) {
          return firstBal - firstDelta;
        }
      }
      return 0;
    })();

    const openingSignedDr = ov.openingSignedDr !== undefined ? ov.openingSignedDr : inferredOpening;
    const netTxSignedDelta =
      perspective === 'bank_statement' ? totalCredit - totalDebit : totalDebit - totalCredit;
    const calculatedSignedDr = openingSignedDr + netTxSignedDelta;

    const latestRowBal =
      chronoRows.length > 0 && chronoRows[chronoRows.length - 1].balance !== null
        ? toSignedDr(
            chronoRows[chronoRows.length - 1].balance,
            chronoRows[chronoRows.length - 1].balanceSide,
            'Dr',
            perspective
          )
        : null;

    const alignedPartyClosing = alignSummarySignedForPerspective(
      partySum?.closingSignedDr,
      partySum?.closingRawSide,
      perspective,
      bucket
    );

    const statementSignedDr = resolveEffectiveStatementSignedDr({
      ovStatementSignedDr: ov.statementSignedDr,
      alignedPartyClosing,
      latestRowBal,
      calculatedSignedDr,
      totalDebit,
      totalCredit,
      rows: chronoRows,
    });

    const ruleMatch = matchesLearnedGreenDebitRule(
      {
        id: primaryMatchedAcc?.id,
        name: finalPartyName,
        category: ov.category || (primaryMatchedAcc ? getBaseCategory(primaryMatchedAcc.category) : inferred.category),
        bucket,
      },
      greenDebitRules
    );
    const effectiveBucket: BucketType =
      !ov.bucket && ruleMatch.matched && bucket !== 'bucket3' ? 'bucket1' : bucket;
    const effectiveStatementSignedDr =
      ruleMatch.matched && effectiveBucket === 'bucket1' && statementSignedDr !== null && statementSignedDr < 0
        ? Math.abs(statementSignedDr)
        : statementSignedDr;
    const balanceAction = selectedAccountIds.length > 0 ? (ov.balanceAction ?? null) : 'new_account';
    const isAmbiguousCreditDebit =
      balanceAction === null ||
      (effectiveBucket === 'bucket1' && effectiveStatementSignedDr !== null && effectiveStatementSignedDr < 0) ||
      (totalDebit > 0 && totalCredit > 0);

    groups.push({
      groupKey: key,
      partyName: finalPartyName,
      englishNameHint:
        hasDevanagari(finalPartyName) || hasGujarati(finalPartyName)
          ? phoneticNormalize(finalPartyName)
          : undefined,
      matchedAccountId: primaryMatchedAcc?.id || null,
      matchedAccountName: primaryMatchedAcc?.name || null,
      selectedAccountIds,
      multiAccountSplitMode: ov.multiAccountSplitMode || 'each',
      perAccountAmounts: ov.perAccountAmounts,
      matchConfirmed,
      candidates,
      bucket: effectiveBucket,
      bucketVerified: ov.bucketVerified ?? Boolean(matchConfirmed && (primaryMatchedAcc || matchedAcc)),
      category: ov.category || (primaryMatchedAcc ? getBaseCategory(primaryMatchedAcc.category) : inferred.category),
      reconcileMode: ov.reconcileMode || 'exact_statement',
      balanceAction,
      perspective,
      openingSignedDr,
      calculatedSignedDr,
      statementSignedDr: effectiveStatementSignedDr,
      debitCount,
      creditCount,
      totalDebit,
      totalCredit,
      rows: chronoRows,
      learnedGreenDebitReason: ruleMatch.reason,
      isAmbiguousCreditDebit,
    });
  }

  groups.sort((a, b) => b.rows.length - a.rows.length);
  return { detectedMode, groups };
}

/**
 * Extracts all distinct inner party names detected in a PDF/document
 * excluding the chosen single target account name so they can be merged
 * cleanly into entry notes and checked for extra-account cleanup.
 */
export function extractDistinctPdfPartyNames(
  rows: ParsedScannerRow[],
  pageAccountHints: string[],
  excludeTargetName?: string
): string[] {
  const excludeKey = excludeTargetName ? normalizePartyKey(excludeTargetName) : '';
  const seen = new Map<string, string>();

  const addCandidate = (raw?: string | null) => {
    const cleaned = cleanPartyName(raw || '');
    if (!cleaned) return;
    const key = normalizePartyKey(cleaned);
    if (!key || (excludeKey && key === excludeKey)) return;
    if (!seen.has(key)) {
      seen.set(key, cleaned);
    }
  };

  for (const h of pageAccountHints || []) addCandidate(h);
  for (const r of rows || []) addCandidate(r.partyName);

  return Array.from(seen.values());
}

/**
 * Formats a merged transaction note preserving the original row's party name,
 * particulars, and UTR when consolidated into a single target account.
 */
export function formatMergedEntryNote(params: {
  sourceLabel?: string;
  date?: string;
  particulars?: string;
  rawText?: string;
  rowPartyName?: string;
  targetAccountName?: string;
  utr?: string;
}): string {
  const sourcePrefix = params.sourceLabel ? `[${params.sourceLabel}] ` : '';
  const datePart = params.date ? `${params.date} — ` : '';
  const cleanRowParty = cleanPartyName(params.rowPartyName || '');
  const cleanTarget = cleanPartyName(params.targetAccountName || '');
  const rowKey = normalizePartyKey(cleanRowParty);
  const targetKey = normalizePartyKey(cleanTarget);

  const partText = String(params.particulars || '').trim() || String(params.rawText || '').trim() || 'Entry';
  const partyTag =
    cleanRowParty &&
    rowKey &&
    rowKey !== targetKey &&
    !partText.toLowerCase().includes(cleanRowParty.toLowerCase())
      ? `[Party: ${cleanRowParty}] `
      : '';
  const rawTag =
    params.rawText &&
    params.rawText.trim() &&
    params.rawText.trim() !== partText &&
    !partText.includes(params.rawText.trim())
      ? ` (${params.rawText.trim().slice(0, 80)})`
      : '';
  const utrPart = params.utr ? ` (UTR: ${params.utr})` : '';

  return `${sourcePrefix}${datePart}${partyTag}${partText}${rawTag}${utrPart}`.trim();
}

export interface PdfTextItemLike {
  str: string;
  transform?: number[];
}

interface PositionedLine {
  y: number;
  items: Array<{ x: number; text: string }>;
  fullText: string;
}

function parseInlineAmountWithSide(raw: string): { amount: number; side: 'Dr' | 'Cr' | null } | null {
  const s = normalizeIndicDigits(raw || '').trim();
  if (!s) return null;
  const m = s.match(/(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:\/-)?\s*(dr\.?|cr\.?|you\s+will\s+get|you\s+will\s+give|lena|dena|लेना|देना|લેવાના|આપવાના)?/i);
  if (!m) return null;
  const num = Number(m[1].replace(/,/g, ''));
  if (!Number.isFinite(num)) return null;
  const side = m[2] ? parseBalanceSide(m[2]) : null;
  return { amount: num, side };
}

function extractDatePrefixFromLine(lineText: string): { date: string; rest: string } | null {
  const s = lineText.trim();
  const patterns: RegExp[] = [
    /^(\d{1,2}\s+[a-zA-Z]{3,9}\s+\d{2,4})(?:\s*,?\s*\d{1,2}:\d{2}\s*(?:am|pm)?)?\s+(.*)$/i,
    /^(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})(?:\s+\d{1,2}:\d{2}(?:\s*(?:am|pm))?)?\s+(.*)$/i,
    /^(\d{4}[-/]\d{1,2}[-/]\d{1,2})\s+(.*)$/i,
  ];
  for (const pat of patterns) {
    const m = s.match(pat);
    if (m) {
      return { date: normalizeDateStr(m[1]), rest: (m[2] || '').trim() };
    }
  }
  return null;
}

/**
 * Local fallback parser for digital Khatabook / Ledger / Bank PDFs using pdf.js text coordinates.
 * Groups text items into horizontal lines and aligns Debit/Credit/Balance columns without AI.
 */
export function extractDigitalKhatabookPageFromTextContent(
  items: PdfTextItemLike[],
  pageNumber = 1
): PageExtractPayload {
  const cleanItems = (items || [])
    .map((it) => ({
      text: String(it.str || '').replace(/\s+/g, ' ').trim(),
      x: Array.isArray(it.transform) ? Number(it.transform[4] || 0) : 0,
      y: Array.isArray(it.transform) ? Number(it.transform[5] || 0) : 0,
    }))
    .filter((it) => it.text.length > 0);

  if (cleanItems.length === 0) {
    return { rows: [] };
  }

  // Group into horizontal lines by Y coordinate (within 5pt)
  cleanItems.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: PositionedLine[] = [];
  for (const item of cleanItems) {
    const existing = lines.find((ln) => Math.abs(ln.y - item.y) <= 5);
    if (existing) {
      existing.items.push({ x: item.x, text: item.text });
    } else {
      lines.push({ y: item.y, items: [{ x: item.x, text: item.text }], fullText: '' });
    }
  }
  for (const ln of lines) {
    ln.items.sort((a, b) => a.x - b.x);
    ln.fullText = ln.items.map((i) => i.text).join(' ').replace(/\s+/g, ' ').trim();
  }

  // Detect column X positions from header row if available
  let debitColX: number | null = null;
  let creditColX: number | null = null;
  let balColX: number | null = null;
  let partyColX: number | null = null;
  let headerRowY: number | null = null;

  for (const ln of lines.slice(0, 28)) {
    const lower = ln.fullText.toLowerCase();
    if (
      (lower.includes('gave') || lower.includes('debit') || lower.includes('diya') || lower.includes('withdraw') || lower.includes('दिया')) &&
      (lower.includes('got') || lower.includes('credit') || lower.includes('mila') || lower.includes('deposit') || lower.includes('मिला') || lower.includes('जमा'))
    ) {
      headerRowY = ln.y;
      for (const cell of ln.items) {
        const cl = cell.text.toLowerCase();
        if (cl.includes('gave') || cl.includes('debit') || cl.includes('diya') || cl.includes('withdraw') || cl.includes('दिया')) {
          debitColX = cell.x;
        } else if (cl.includes('got') || cl.includes('credit') || cl.includes('mila') || cl.includes('deposit') || cl.includes('मिला') || cl.includes('जमा')) {
          creditColX = cell.x;
        } else if (cl.includes('bal') || cl.includes('शेष') || cl.includes('बाकी')) {
          balColX = cell.x;
        } else if (
          cl.includes('party') ||
          cl.includes('name') ||
          cl.includes('customer') ||
          cl.includes('client') ||
          cl.includes('पार्टी') ||
          cl.includes('ग्राहक') ||
          cl.includes('नाम')
        ) {
          partyColX = cell.x;
        }
      }
      break;
    }
  }

  // Detect party hint, opening & closing balance from header/footer lines
  let accountHint = '';
  let openingBalance: number | null = null;
  let openingBalanceSide: 'Dr' | 'Cr' | null = null;
  let closingBalance: number | null = null;
  let closingBalanceSide: 'Dr' | 'Cr' | null = null;

  const isHeaderCandidateNoise = (candidate: string): boolean => {
    const low = candidate.toLowerCase().trim();
    if (!low || low.length < 2) return true;
    if (GENERIC_HINT_WORDS.has(low)) return true;
    if (/^(khatabook|okcredit|vyapar|account statement|customer statement|ledger|transaction|statement|page\s*\d+|generated\s+on|powered\s+by)/i.test(low)) {
      return true;
    }
    if (/@|https?:\/\/|www\.|gstin|ifsc|micr|₹|rs\.?\s*\d/i.test(low)) return true;
    if (/^\d{1,2}\s+[a-z]{3,9}\s+\d{2,4}/i.test(low) || /^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/.test(low)) {
      return true;
    }
    if (!/[A-Za-z\u0900-\u097F\u0A80-\u0AFF]{2,}/.test(candidate)) return true;
    return false;
  };

  const headerLines =
    headerRowY !== null
      ? lines.filter((ln) => ln.y > headerRowY! + 2)
      : lines.slice(0, 18);

  // Pass 1 on top/header lines: explicit labels or Name + Mobile lines
  for (let i = 0; i < headerLines.length; i++) {
    const txt = headerLines[i].fullText;
    const mLabeled = txt.match(
      /(?:statement\s+(?:for|of)|ledger\s+(?:of|for)|khata\s+(?:of|for)|customer\s*name|party\s*name|account\s*holder(?:\s*name)?|account\s*name|customer|party|client|ग्राहक(?:\s*का\s*नाम)?|पार्टी(?:\s*का\s*नाम)?|खातेदार|खाता(?:\s*नाम)?|नाम|ખાતેદાર(?:\s*નું\s*નામ)?|ગ્રાહક(?:\s*નું\s*નામ)?|પાર્ટી(?:\s*નું\s*નામ)?|ખાતું|નામ)\s*[:\-]\s*(.+)$/i
    ) ||
      txt.match(/(?:statement\s+(?:for|of)|ledger\s+(?:of|for))\s+([A-Za-z\u0900-\u097F\u0A80-\u0AFF].+)$/i) ||
      txt.match(/^(?:M\/s\.?|Shri|Smt\.?|Mr\.?|Mrs\.?|श्री|श्रीमती|શ્રી|શ્રીમતી)\s+([A-Za-z\u0900-\u097F\u0A80-\u0AFF][A-Za-z\u0900-\u097F\u0A80-\u0AFF\s.&]{1,45})$/i);

    if (mLabeled?.[1]) {
      const candidate = cleanPartyName(mLabeled[1]);
      if (!isHeaderCandidateNoise(candidate)) {
        accountHint = candidate;
        break;
      }
    }

    const mPhoneInline = txt.match(
      /^([A-Za-z\u0900-\u097F\u0A80-\u0AFF][A-Za-z\u0900-\u097F\u0A80-\u0AFF\s.&]{1,42}?)\s*(?:\(|\[)?(?:mob|mo|ph|phone|mobile)?\s*[:\-]?\s*(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?:\)|\])?$/i
    );
    if (mPhoneInline?.[1]) {
      const candidate = cleanPartyName(mPhoneInline[1]);
      if (!isHeaderCandidateNoise(candidate)) {
        accountHint = candidate;
        break;
      }
    }

    // Check if current header line is ONLY a phone number, and previous line is the customer's name
    if (/^(?:mob|mo|ph|phone|mobile)?\s*[:\-]?\s*(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}$/i.test(txt) && i > 0) {
      const candidate = cleanPartyName(headerLines[i - 1].fullText);
      if (!isHeaderCandidateNoise(candidate)) {
        accountHint = candidate;
        break;
      }
    }
  }

  // Pass 2 on top/header lines: line immediately after "Customer Statement" / "Account Statement" / "Statement"
  if (!accountHint) {
    for (let i = 0; i < headerLines.length - 1; i++) {
      const low = headerLines[i].fullText.toLowerCase();
      if (
        low.includes('account statement') ||
        low.includes('customer statement') ||
        low.includes('ledger statement') ||
        low.includes('ledger report') ||
        low === 'statement'
      ) {
        const nextCand = cleanPartyName(headerLines[i + 1].fullText);
        if (!isHeaderCandidateNoise(nextCand)) {
          accountHint = nextCand;
          break;
        }
      }
    }
  }

  for (const ln of lines) {
    const txt = ln.fullText;
    const lower = txt.toLowerCase();

    if (openingBalance === null && (lower.includes('opening bal') || lower.includes('op. bal') || lower.includes('previous bal') || lower.includes('पिछला बाकी'))) {
      const parsed = parseInlineAmountWithSide(txt);
      if (parsed) {
        openingBalance = parsed.amount;
        openingBalanceSide = parsed.side || 'Dr';
      }
    }

    if (lower.includes('closing bal') || lower.includes('net balance') || lower.includes('final balance') || lower.includes('you will get') || lower.includes('you will give') || lower.includes('अंतिम शेष')) {
      const parsed = parseInlineAmountWithSide(txt);
      if (parsed) {
        closingBalance = parsed.amount;
        closingBalanceSide = parsed.side || parseBalanceSide(txt) || 'Dr';
      }
    }
  }

  const rows: NonNullable<PageExtractPayload['rows']> = [];
  for (const ln of lines) {
    const dateParsed = extractDatePrefixFromLine(ln.fullText);
    if (!dateParsed) continue;

    // Extract numeric cells with their x coordinates
    const numCells: Array<{ x: number; amount: number; side: 'Dr' | 'Cr' | null; raw: string }> = [];
    const textCells: Array<{ x: number; text: string }> = [];

    for (const cell of ln.items) {
      if (extractDatePrefixFromLine(cell.text)) continue;
      // Ignore pure date fragments inside first 80pt
      if (/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(cell.text) || /^\d{1,2}:\d{2}/.test(cell.text)) {
        continue;
      }
      const amtMatch = cell.text.match(/^(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(dr\.?|cr\.?)?$/i);
      if (amtMatch) {
        const val = Number(amtMatch[1].replace(/,/g, ''));
        if (Number.isFinite(val)) {
          numCells.push({
            x: cell.x,
            amount: val,
            side: amtMatch[2] ? parseBalanceSide(amtMatch[2]) : null,
            raw: cell.text,
          });
          continue;
        }
      }
      textCells.push(cell);
    }

    if (numCells.length === 0) continue;

    let debit = 0;
    let credit = 0;
    let balance: number | null = null;
    let balanceSide: 'Dr' | 'Cr' | null = null;

    if (debitColX !== null && creditColX !== null) {
      for (const nc of numCells) {
        const dDebit = Math.abs(nc.x - debitColX);
        const dCredit = Math.abs(nc.x - creditColX);
        const dBal = balColX !== null ? Math.abs(nc.x - balColX) : Infinity;

        if (dBal < dDebit && dBal < dCredit && dBal < 95) {
          balance = nc.amount;
          balanceSide = nc.side;
        } else if (dDebit <= dCredit) {
          debit += nc.amount;
        } else {
          credit += nc.amount;
        }
      }
    } else if (numCells.length === 1) {
      const lower = ln.fullText.toLowerCase();
      if (lower.includes('got') || lower.includes('cr') || lower.includes('received') || lower.includes('jama') || lower.includes('मिला')) {
        credit = numCells[0].amount;
      } else {
        debit = numCells[0].amount;
      }
    } else if (numCells.length === 2) {
      const lower = ln.fullText.toLowerCase();
      if (numCells[1].side) {
        balance = numCells[1].amount;
        balanceSide = numCells[1].side;
        if (lower.includes('got') || lower.includes('received') || lower.includes('mila') || lower.includes('jama')) {
          credit = numCells[0].amount;
        } else {
          debit = numCells[0].amount;
        }
      } else {
        debit = numCells[0].amount;
        credit = numCells[1].amount;
      }
    } else {
      debit = numCells[0].amount;
      credit = numCells[1].amount;
      balance = numCells[numCells.length - 1].amount;
      balanceSide = numCells[numCells.length - 1].side;
    }

    const particulars =
      textCells
        .map((c) => c.text)
        .join(' ')
        .replace(dateParsed.date, '')
        .replace(/\s+/g, ' ')
        .trim() || 'Khatabook Entry';

    if (isNoiseSummaryRow(particulars, debit, credit)) continue;

    // Build partyName from column -> row remarks/description -> header accountHint
    let rowParty = '';
    if (partyColX !== null) {
      const partyItem = textCells.find((c) => Math.abs(c.x - partyColX!) < 95);
      if (partyItem) {
        const cleaned = cleanPartyName(partyItem.text);
        if (cleaned) rowParty = cleaned;
      }
    }
    if (!rowParty) {
      rowParty = extractPartyFromParticulars(particulars);
    }
    if (!rowParty && accountHint) {
      rowParty = accountHint;
    }

    rows.push({
      date: dateParsed.date,
      partyName: rowParty,
      particulars,
      debit,
      credit,
      balance,
      balanceSide,
      utr: '',
    });
  }

  return {
    accountHint: accountHint || undefined,
    reportType: partyColX !== null ? 'multi_customer' : accountHint ? 'single_customer' : 'rojmel',
    openingBalance,
    openingBalanceSide,
    closingBalance,
    closingBalanceSide,
    rows,
  };
}

export interface ScanErrorSummary {
  codeTag: string;
  summary: string;
  isRateLimit: boolean;
  isTimeout: boolean;
  isAuthOrMissingKey: boolean;
}

export function summarizeScanError(err: unknown): ScanErrorSummary {
  const raw = (err instanceof Error ? err.message : String(err || 'Unknown scan error'))
    .replace(/\s+/g, ' ')
    .trim();
  const lower = raw.toLowerCase();

  const isAuthOrMissingKey =
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated') ||
    lower.includes('अमान्य') ||
    lower.includes('सेट नहीं') ||
    lower.includes('no api key');

  const isRateLimit =
    !isAuthOrMissingKey &&
    (lower.includes('429') ||
      lower.includes('quota') ||
      lower.includes('rate limit') ||
      lower.includes('rate-limit') ||
      lower.includes('resource_exhausted') ||
      lower.includes('too many requests'));

  const isTimeout =
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('http 504') ||
    /\b504\b/.test(lower);

  const isJsonOrEmpty =
    lower.includes('empty response') ||
    lower.includes('malformed json') ||
    lower.includes('invalid json') ||
    lower.includes('unexpected end') ||
    lower.includes('http 502') ||
    /\b502\b/.test(lower);

  const isNetworkOrCors =
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network error') ||
    lower.includes('unable to reach') ||
    lower.includes('cors') ||
    lower.includes('net::');

  const httpMatch = raw.match(/(?:HTTP\s*|\b)(400|401|403|404|429|500|502|503|504)\b/i);
  const httpCode = httpMatch ? httpMatch[1] : '';

  let codeTag = 'Scan Error';
  if (isAuthOrMissingKey) {
    codeTag = `API Key / Permission (${httpCode || '401/403'})`;
  } else if (isRateLimit) {
    codeTag = 'Quota / Rate-Limit (429)';
  } else if (isTimeout) {
    codeTag = `Timeout (${httpCode || '504'})`;
  } else if (isJsonOrEmpty) {
    codeTag = 'Empty / Invalid JSON (502)';
  } else if (isNetworkOrCors) {
    codeTag = 'Network / CORS Error';
  } else if (httpCode) {
    codeTag = `HTTP ${httpCode}`;
  }

  // Preserve exact tried-model tags (e.g. [Tried: gemini-3.5-flash-lite (v1beta)]) across truncation
  const triedMatch = raw.match(/\[(?:Tried|Model):[^\]]+\]/i)?.[0] || '';

  // Strip generic trailing instructions so the actual root cause fits cleanly in error banners
  const concise = raw
    .replace(/\[(?:Tried|Model):[^\]]+\]/gi, '')
    .replace(/—\s*Excel\/CSV Import.*$/i, '')
    .replace(/।\s*थोड़ी देर बाद Retry करें.*$/i, '')
    .replace(/Google AI Studio में.*$/i, '')
    .replace(/\s+at\s+\/.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  const triedTag = triedMatch ? ` ${triedMatch}` : '';
  let summary = concise
    ? concise.toLowerCase().includes(codeTag.toLowerCase()) ||
      (httpCode && concise.includes(httpCode))
      ? `${concise.slice(0, 175)}${triedTag}`
      : `${codeTag}: ${concise.slice(0, 145)}${triedTag}`
    : `${codeTag}${triedTag}`;

  if (isRateLimit) {
    summary = `HTTP 429 API Quota / Rate Limit समाप्त${triedTag}: Google AI Studio में billing/quota चेक करें या दूसरा Google AI Studio billing project चुनें (${concise.slice(0, 110) || 'Quota exceeded'})। नीचे "Excel / CSV Import" और "Manual Khatabook Entry" चालू हैं।`;
  }

  return {
    codeTag,
    summary,
    isRateLimit,
    isTimeout,
    isAuthOrMissingKey,
  };
}

export function formatSplitFailureMessage(
  pageNumber: number,
  bandErrors: Array<{ label: string; summary: string }>,
  fullPageError?: unknown
): string {
  const parts: string[] = [];
  if (bandErrors.length > 0) {
    const uniqueSummaries = Array.from(new Set(bandErrors.map((b) => b.summary).filter(Boolean)));
    if (uniqueSummaries.length === 1) {
      const labels = bandErrors.map((b) => b.label).join(', ');
      parts.push(`Sections (${labels}): ${uniqueSummaries[0]}`);
    } else {
      parts.push(bandErrors.map((b) => `${b.label}: ${b.summary}`).join(' | '));
    }
  }
  if (fullPageError) {
    const fullSum = summarizeScanError(fullPageError).summary;
    if (fullSum && !parts.some((p) => p.includes(fullSum))) {
      parts.push(`Full-page fallback: ${fullSum}`);
    }
  }
  if (parts.length === 0) {
    return `Page ${pageNumber} scan failed (no response from Gemini Vision).`;
  }
  return `Page ${pageNumber} scan failed — ${parts.join(' · ')}`;
}

