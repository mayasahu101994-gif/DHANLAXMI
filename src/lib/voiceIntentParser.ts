import type {
  EntryMode,
  ItrClass,
  ShopAccount,
  SpecialKhataKind,
} from '../types/hisab';
import { getAccountBucket, getBaseCategory, getSpecialKhataKind } from './buckets';
import { cleanPartyName, findAccountMatchCandidates, phoneticNormalize } from './khatabookReconcile';

export type VoiceDirectionIntent = 'outgoing' | 'incoming' | 'transfer' | 'aeps' | 'dmt';

export interface VoiceClarificationCandidate {
  account: ShopAccount;
  reason: string;
}

export interface VoiceParsedResult {
  transcript: string;
  mode: EntryMode;
  direction: VoiceDirectionIntent;
  directionLabel: string;
  amount: number;
  fee: number;
  fromAccountId: string;
  toAccountId: string;
  itrClass: ItrClass;
  note: string;
  utr?: string;
  partyName: string;
  suggestedSection: 'assets' | 'udhari' | 'vyapar_kharch' | 'loan';
  suggestedVyaparKind?: SpecialKhataKind;
  needsClarification: boolean;
  clarificationType?: 'ambiguous_account' | 'unclear_direction' | 'account_not_found' | null;
  clarificationQuestion?: string;
  clarificationCandidates?: VoiceClarificationCandidate[];
  confidence: number;
}

const HINDI_MULTIPLIERS: Array<[RegExp, number]> = [
  [/([0-9]+(?:\.[0-9]+)?)\s*(?:lakh|lac|लाख)\b/i, 100000],
  [/([0-9]+(?:\.[0-9]+)?)\s*(?:hajar|hazaar|hazar|हजार|हज़ार|k)\b/i, 1000],
  [/([0-9]+(?:\.[0-9]+)?)\s*(?:sau|सौ)\b/i, 100],
];

const NON_PARTY_STOPWORDS = new Set([
  '',
  'cash',
  'galla',
  'cash galla',
  'nakad',
  'rokad',
  'money',
  'rupay',
  'rupaye',
  'rupees',
  'rs',
  'inr',
  'aeps',
  'dmt',
  'upi',
  'transfer',
  'payment',
  'kharch',
  'kharcha',
  'expense',
  'bill',
  'bijli',
  'kiraya',
  'dukan',
  'ghar',
  'loan',
  'emi',
  'byaj',
  'interest',
  'udhari',
  'udhar',
  'fee',
  'commission',
  'charge',
  'wapis',
  'wapas',
  'wapsi',
  'jama',
  'diye',
  'diya',
  'liye',
  'liya',
  'aaye',
  'aaya',
  'mila',
  'mile',
  'nikala',
  'nikale',
  'karo',
  'kiya',
  'kiye',
  'hue',
  'hua',
  'mein',
  'me',
  'se',
  'ko',
  'ne',
  'ka',
  'ke',
  'ki',
  'par',
  'pe',
  'to',
  'from',
  'in',
  'for',
  'paid',
  'received',
  'given',
  'returned',
  'deposit',
  'deposited',
  'withdraw',
  'withdrawn',
  'customer',
  'party',
  'account',
  'khata',
  'khatabook',
  'नकद',
  'गल्ला',
  'कैश',
  'रुपये',
  'रुपए',
  'रुपया',
  'खर्च',
  'खर्चा',
  'दुकान',
  'घर',
  'बिजली',
  'बिल',
  'लोन',
  'उधारी',
  'उधार',
  'दिए',
  'दिया',
  'लिए',
  'लिया',
  'वापस',
  'वापिस',
  'वाप्सी',
  'आए',
  'आया',
  'मिला',
  'मिले',
  'जमा',
  'निकाला',
  'निकाले',
  'प्राप्त',
  'किया',
  'किए',
  'हुए',
  'हुआ',
  'से',
  'को',
  'ने',
  'में',
  'पे',
  'का',
  'के',
  'की',
  'खाते',
  'खाता',
]);

function normalizeHindiNumberText(raw: string): string {
  // Convert Devanagari digits to ASCII digits
  return raw.replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)));
}

export function extractAmountsFromCommand(text: string): { amount: number; fee: number; utr?: string } {
  const normalized = normalizeHindiNumberText(text);
  const utrMatch = normalized.match(/\b(\d{12})\b/);
  const utr = utrMatch ? utrMatch[1] : undefined;

  let fee = 0;
  const feeMatch = normalized.match(
    /(?:fee|commission|comm|charge|charges|फीस|कमीशन|चार्ज)\s*[:\-]?\s*(?:₹|rs\.?)?\s*([0-9,]+(?:\.[0-9]+)?)|([0-9,]+(?:\.[0-9]+)?)\s*(?:₹|rs\.?|rupay|rupaye|रुपये|रुपए)?\s*(?:fee|commission|comm|charge|charges|फीस|कमीशन|चार्ज)/i
  );
  if (feeMatch) {
    const rawFee = (feeMatch[1] || feeMatch[2] || '').replace(/,/g, '');
    fee = Math.max(0, Math.round(Number(rawFee) || 0));
  }

  let working = normalized;
  if (feeMatch) {
    working = working.replace(feeMatch[0], ' ');
  }
  if (utr) {
    working = working.replace(utr, ' ');
  }

  // Check multiplier words first (e.g. 5 hajar, 2 lakh)
  for (const [regex, mult] of HINDI_MULTIPLIERS) {
    const m = working.match(regex);
    if (m) {
      const val = Math.round(Number(m[1]) * mult);
      if (val > 0) return { amount: val, fee, utr };
    }
  }

  // Otherwise take currency or plain number tokens
  const nums = Array.from(working.matchAll(/(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)/gi))
    .map((m) => Number(m[1].replace(/,/g, '')))
    .filter((n) => Number.isFinite(n) && n > 0 && n < 100000000);

  const amount = nums.length > 0 ? Math.round(nums[0]) : 0;
  return { amount, fee, utr };
}

function findCashGallaAccount(accounts: ShopAccount[]): ShopAccount | undefined {
  return (
    accounts.find((a) => /cash\s*galla/i.test(a.name)) ||
    accounts.find((a) => getBaseCategory(a.category).toLowerCase() === 'cash' && getSpecialKhataKind(a) === null) ||
    accounts.find((a) => getAccountBucket(a) === 'bucket1' && getSpecialKhataKind(a) === null) ||
    accounts[0]
  );
}

function findDefaultPortalAccount(accounts: ShopAccount[], excludeId?: string): ShopAccount | undefined {
  return (
    accounts.find((a) => a.id !== excludeId && /sbi\s*bank|bc\s*portal/i.test(a.name)) ||
    accounts.find((a) => a.id !== excludeId && getBaseCategory(a.category).toLowerCase().includes('portal') && getSpecialKhataKind(a) === null) ||
    accounts.find((a) => a.id !== excludeId && getBaseCategory(a.category).toLowerCase().includes('bank') && getSpecialKhataKind(a) === null) ||
    accounts.find((a) => a.id !== excludeId)
  );
}

function findSpecialKhataAccount(accounts: ShopAccount[], kind: SpecialKhataKind): ShopAccount | undefined {
  return accounts.find((a) => getSpecialKhataKind(a) === kind);
}

function stripCommandFiller(fragment: string): string {
  const cleaned = normalizeHindiNumberText(fragment)
    .replace(/(?:₹|rs\.?|inr)\s*[0-9,]+(?:\.[0-9]+)?/gi, ' ')
    .replace(/\b[0-9,]+(?:\.[0-9]+)?\b/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = cleaned
    .split(' ')
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !NON_PARTY_STOPWORDS.has(w.toLowerCase()));

  return cleanPartyName(words.join(' ')) || words.join(' ');
}

function detectAllNamedAccountsInText(
  text: string,
  accounts: ShopAccount[]
): Array<{ account: ShopAccount; score: number; index: number }> {
  const normText = phoneticNormalize(text);
  const hits: Array<{ account: ShopAccount; score: number; index: number }> = [];

  for (const acc of accounts) {
    const accNorm = phoneticNormalize(acc.name);
    if (!accNorm || accNorm.length < 2) continue;

    // Exact phrase match inside text
    const exactIdx = normText.indexOf(accNorm);
    if (exactIdx !== -1) {
      hits.push({ account: acc, score: 100 + accNorm.length, index: exactIdx });
      continue;
    }

    // Distinct token match (e.g. "Maya" -> "Maya Vishvkarma")
    const tokens = accNorm.split(' ').filter((t) => t.length >= 3 && !NON_PARTY_STOPWORDS.has(t));
    for (const tok of tokens) {
      const idx = normText.search(new RegExp(`\\b${tok}\\b`, 'i'));
      if (idx !== -1) {
        hits.push({ account: acc, score: 80 + tok.length, index: idx });
        break;
      }
    }
  }

  return hits.sort((a, b) => b.score - a.score || a.index - b.index);
}

function resolveAccountPhrase(
  phrase: string,
  accounts: ShopAccount[]
): {
  matched: ShopAccount | null;
  ambiguous: VoiceClarificationCandidate[];
  cleanName: string;
} {
  const clean = stripCommandFiller(phrase);
  if (!clean) {
    // Check explicit generic asset keywords
    const lower = phrase.toLowerCase();
    if (/cash|galla|गल्ला|नकद|कैश/i.test(lower)) {
      const cg = findCashGallaAccount(accounts);
      return { matched: cg || null, ambiguous: [], cleanName: cg?.name || 'Cash Galla' };
    }
    return { matched: null, ambiguous: [], cleanName: '' };
  }

  // Prefer Cash Galla shortcut
  if (/^(?:cash|galla|cash\s*galla|nakad|rokad|नकद|गल्ला)$/i.test(clean)) {
    const cg = findCashGallaAccount(accounts);
    if (cg) return { matched: cg, ambiguous: [], cleanName: cg.name };
  }

  const candidates = findAccountMatchCandidates(clean, accounts);
  if (candidates.length === 0) {
    return { matched: null, ambiguous: [], cleanName: clean };
  }

  const top = candidates[0];
  // Check if there are multiple close candidates (e.g. "Maya Udhari" vs "Maya Loan", or "SBI Bank" vs "SBI Card")
  const closeCompetitors = candidates.filter(
    (c) =>
      c.account.id !== top.account.id &&
      (c.score >= top.score - 8 ||
        (top.score < 98 && c.score >= 76))
  );

  // If clean query is NOT an exact match (score < 98) and multiple distinct accounts share the token, mark ambiguous!
  if (top.score < 98 && closeCompetitors.length > 0) {
    const allChoices = [top, ...closeCompetitors].slice(0, 5).map((c) => ({
      account: c.account,
      reason: c.reason,
    }));
    return { matched: top.account, ambiguous: allChoices, cleanName: clean };
  }

  return { matched: top.account, ambiguous: [], cleanName: top.account.name };
}

export interface RawIntentSignals {
  isAeps: boolean;
  isDmt: boolean;
  hasOutgoingVerb: boolean;
  hasIncomingVerb: boolean;
  isExpense: boolean;
  isLoanWord: boolean;
  isUdhariWord: boolean;
  isVyaparWord: boolean;
  isMalWord: boolean;
  itrClass: ItrClass;
  fromPhrase: string;
  toPhrase: string;
  plainTargetPhrase: string;
}

export function extractIntentSignals(transcript: string): RawIntentSignals {
  const txt = normalizeHindiNumberText(transcript).trim();
  const lower = txt.toLowerCase();

  const isAeps = /\b(aeps|aadhar\s*withdraw|aadhaar\s*withdraw|nikasi|angutha)\b|निकासी|अंगूठा|एईपीएस/i.test(txt);
  const isDmt = /\b(dmt|money\s*transfer)\b|मनी\s*ट्रांसफर|डीएमटी/i.test(txt);

  const isLoanWord = /\b(loan|emi|financer|byaj|interest|credit\s*card|dena)\b|लोन|किस्त|ब्याज|फाइनेंस/i.test(txt);
  const isUdhariWord = /\b(udhari|udhar|baki|lena)\b|उधारी|उधार|बाकी/i.test(txt);
  const isVyaparWord = /\b(vyapar|sale|bikri|business)\b|व्यापार|बिक्री/i.test(txt);
  const isMalWord = /\b(mal|maal|stock|purchase)\b|माल|स्टॉक/i.test(txt);

  const isDukanKharch = /\b(dukan|bijli|electricity|rent|kiraya|recharge|internet|wifi|tea|chai|staff|salary|stationery|paper|printer|ink)\b|दुकान|बिजली|किराया|चाय|वेतन/i.test(txt);
  const isGharKharch = /\b(ghar|home|personal|drawing|family|ration|rashan)\b|घर|राशन|निजी/i.test(txt);

  const isExpense =
    /\b(kharch|kharcha|expense|spent|bill|bijli|kiraya|rent)\b|खर्च|खर्चा|बिल|किराया/i.test(txt) ||
    isDukanKharch ||
    isGharKharch;

  let itrClass: ItrClass = 'party_other';
  if (isLoanWord && /\b(emi|byaj|chuka|diya|diye|paid|repay)\b|चुक|दिया|दिए|किस्त/i.test(txt)) {
    itrClass = 'loan_emi';
  } else if (isGharKharch) {
    itrClass = 'ghar_kharch';
  } else if (isDukanKharch || isExpense) {
    itrClass = 'dukan_kharch';
  }

  // EXPLICIT INCOMING VERBS ("se liye", "se 2000 liye", "ne ... wapis diye", "wapis aaye", "jama kiye", "prapt hue", "mila")
  const hasNeSubjectGive =
    /(?:ने|ne)\b[^\n]{0,45}?\b(?:दिए|दिया|दी|diye|diya|di|wapis\s+diye|wapas\s+diye|wapis\s+diya|wapas\s+diya)\b/iu.test(
      txt
    ) && !/\b(?:को|ko)\b|को/iu.test(txt);

  const hasIncomingVerb =
    hasNeSubjectGive ||
    /\b(se\s+liya|se\s+liye|se\s+li|wapis\s+aaye|wapas\s+aaye|wapis\s+aaya|wapas\s+aaya|wapsi\s+aayi|wapsi|wapis\s+mila|wapas\s+mila|wapis\s+mile|jama\s+kiye|jama\s+kiya|jama\s+hue|jama\s+hua|jama\s+karo|prapt\s+hue|prapt\s+hua|received|got\s+from|recovered|deposit|deposited|credit\s+karo|credited|aaye|aaya|mila|mile|liye|liya)\b|से\s+लिए|से\s+लिया|से\s+ली|वापस\s+आए|वापिस\s+आए|वापस\s+आया|वापसी|वापस\s+मिला|जमा\s+किए|जमा\s+किया|जमा\s+हुए|प्राप्त\s+हुए|आए|आया|मिला|मिले|लिए|लिया|(?:से|se|from)\b[^\n]{0,45}?\b(?:लिए|लिया|ली|liye|liya|li)\b/iu.test(
      txt
    );

  // EXPLICIT OUTGOING VERBS ("ko diye", "ko 2000 diye", "nikala", "kharcha kiya", "wapis diya", "payment kiya")
  const hasOutgoingVerb =
    /\b(ko\s+diya|ko\s+diye|ko\s+di|ko\s+de\s+diya|ko\s+de\s+diye|payment\s+kiya|pay\s+kiya|paid\s+to|sent\s+to|given\s+to|se\s+nikala|se\s+nikale|nikala|nikale|withdraw|withdrawn|kharcha\s+kiya|kharch\s+kiya|kharcha|kharch|spent|wapis\s+diya|wapas\s+diya|wapis\s+diye|wapas\s+diye|chuka\s+diya|chuka\s+diye|chukai|bhugtan|udhari\s+diya|udhar\s+diya|diye|diya|debit\s+karo)\b|को\s+दिए|को\s+दिया|को\s+दी|पेमेंट\s+किया|से\s+निकाला|से\s+निकाले|निकाला|निकाले|खर्च\s+किया|खर्चा\s+किया|खर्च|खर्चा|वापस\s+दिया|वापस\s+दिए|चुका\s+दिया|चुकाई|दिए|दिया|(?:को|ko)\b[^\n]{0,45}?\b(?:दिए|दिया|दी|diye|diya|di)\b|(?:से|se|from)\b[^\n]{0,45}?\b(?:निकाला|निकाले|nikala|nikale)\b/iu.test(
      txt
    );

  // Extract explicit "<From> se ..." and "<To> ko/me ..." clauses
  const seMatch = txt.match(/([\p{L}\p{N}\s.&-]{2,40}?)\s+(?:से|se|from)\b/iu);
  const koMatch = txt.match(/([\p{L}\p{N}\s.&-]{2,40}?)\s+(?:को|ko|में|me|mein|to)\b/iu);
  const neMatch = txt.match(/([\p{L}\p{N}\s.&-]{2,40}?)\s+(?:ने|ne)\b/iu);

  let fromPhrase = seMatch?.[1] ? seMatch[1].trim() : '';
  let toPhrase = koMatch?.[1] ? koMatch[1].trim() : '';

  // Avoid bleeding "fromPhrase se toPhrase ko" into toPhrase
  if (seMatch && koMatch && koMatch.index !== undefined && seMatch.index !== undefined && koMatch.index > seMatch.index) {
    const afterSe = txt.slice(seMatch.index + seMatch[0].length);
    const localTo = afterSe.match(/([\p{L}\p{N}\s.&-]{2,40}?)\s+(?:को|ko|में|me|mein|to)\b/iu);
    if (localTo?.[1]) {
      toPhrase = localTo[1].trim();
    }
  }

  // If user says "<Party> ne 2000 jama kiye / diye (to shop)" -> party is the sender/source!
  if (!fromPhrase && neMatch?.[1]) {
    fromPhrase = neMatch[1].trim();
  }

  // Fallback plain phrase when no explicit se/ko/ne postposition exists
  const plainTargetPhrase =
    !fromPhrase && !toPhrase
      ? stripCommandFiller(lower)
      : '';

  return {
    isAeps,
    isDmt,
    hasOutgoingVerb,
    hasIncomingVerb,
    isExpense,
    isLoanWord,
    isUdhariWord,
    isVyaparWord,
    isMalWord,
    itrClass,
    fromPhrase,
    toPhrase,
    plainTargetPhrase,
  };
}

export function parseVoiceCommandIntent(
  rawTranscript: string,
  accounts: ShopAccount[]
): VoiceParsedResult {
  const transcript = rawTranscript.trim();
  const { amount, fee, utr } = extractAmountsFromCommand(transcript);
  const sig = extractIntentSignals(transcript);

  const cashGalla = findCashGallaAccount(accounts);
  const defaultPortal = findDefaultPortalAccount(accounts, cashGalla?.id);
  const kharchaAcc = findSpecialKhataAccount(accounts, 'kharcha');
  const vyaparAcc = findSpecialKhataAccount(accounts, 'vyapar');

  const fromResolved = sig.fromPhrase ? resolveAccountPhrase(sig.fromPhrase, accounts) : null;
  const toResolved = sig.toPhrase ? resolveAccountPhrase(sig.toPhrase, accounts) : null;
  const plainResolved = sig.plainTargetPhrase
    ? resolveAccountPhrase(sig.plainTargetPhrase, accounts)
    : null;

  // Fallback scan of all account names anywhere in text
  const textHits = detectAllNamedAccountsInText(transcript, accounts);

  const chooseSuggestedSection = (
    acc: ShopAccount | null | undefined,
    direction: VoiceDirectionIntent
  ): {
    section: VoiceParsedResult['suggestedSection'];
    vyaparKind?: SpecialKhataKind;
  } => {
    if (sig.isExpense || sig.isVyaparWord || (acc && getSpecialKhataKind(acc))) {
      const sk = acc ? getSpecialKhataKind(acc) : null;
      return {
        section: 'vyapar_kharch',
        vyaparKind: sk || (sig.isExpense && direction === 'outgoing' ? 'kharcha' : 'vyapar'),
      };
    }
    if (sig.isLoanWord || (acc && getAccountBucket(acc) === 'bucket3')) {
      return { section: 'loan' };
    }
    if (sig.isUdhariWord || (acc && getAccountBucket(acc) === 'bucket2')) {
      return { section: 'udhari' };
    }
    if (acc && getAccountBucket(acc) === 'bucket1') {
      return { section: 'assets' };
    }
    return { section: direction === 'incoming' ? 'assets' : 'udhari' };
  };

  // 1. AEPS Cash Withdrawal
  if (sig.isAeps) {
    const portal =
      toResolved?.matched && toResolved.matched.id !== cashGalla?.id
        ? toResolved.matched
        : textHits.find((h) => h.account.id !== cashGalla?.id && getAccountBucket(h.account) === 'bucket1')?.account ||
          defaultPortal ||
          cashGalla;
    const partyHint =
      toResolved?.matched ? '' : toResolved?.cleanName || fromResolved?.cleanName || '';
    return {
      transcript,
      mode: 'aeps',
      direction: 'aeps',
      directionLabel: '🏧 AEPS Withdrawal (Cash Out → Portal In)',
      amount,
      fee,
      fromAccountId: cashGalla?.id || '',
      toAccountId: portal?.id || cashGalla?.id || '',
      itrClass: 'party_other',
      note: `[Voice AEPS] ${partyHint ? `${partyHint} — ` : ''}${transcript}`.slice(0, 180),
      utr,
      partyName: partyHint || portal?.name || 'AEPS Customer',
      suggestedSection: 'assets',
      needsClarification: false,
      clarificationType: null,
      confidence: 0.92,
    };
  }

  // 2. DMT Money Transfer
  if (sig.isDmt) {
    const portal =
      fromResolved?.matched && fromResolved.matched.id !== cashGalla?.id
        ? fromResolved.matched
        : textHits.find((h) => h.account.id !== cashGalla?.id && getAccountBucket(h.account) === 'bucket1')?.account ||
          defaultPortal ||
          cashGalla;
    const partyHint = toResolved?.cleanName || fromResolved?.cleanName || '';
    return {
      transcript,
      mode: 'dmt',
      direction: 'dmt',
      directionLabel: '💸 DMT Money Transfer (Portal Out → Cash In)',
      amount,
      fee,
      fromAccountId: portal?.id || '',
      toAccountId: cashGalla?.id || portal?.id || '',
      itrClass: 'party_other',
      note: `[Voice DMT] ${partyHint ? `${partyHint} — ` : ''}${transcript}`.slice(0, 180),
      utr,
      partyName: partyHint || portal?.name || 'DMT Customer',
      suggestedSection: 'assets',
      needsClarification: false,
      clarificationType: null,
      confidence: 0.92,
    };
  }

  // 3. Determine clear Outgoing vs Incoming vs Ambiguous
  const hasAnyVerb = sig.hasOutgoingVerb || sig.hasIncomingVerb || sig.isExpense;

  // Priority: Explicit "wapis aaye / se liye / jama kiye / mila" vs "ko diye / nikala / kharcha / wapis diya"
  // Note: "wapis aaye" is incoming even if someone wrote partial words; "wapis diya" is outgoing.
  let isIncoming = false;
  let isOutgoing = false;

  if (sig.hasIncomingVerb && !sig.hasOutgoingVerb) {
    isIncoming = true;
  } else if (sig.hasOutgoingVerb && !sig.hasIncomingVerb) {
    isOutgoing = true;
  } else if (sig.hasIncomingVerb && sig.hasOutgoingVerb) {
    // Both regexes triggered (e.g., "SBI se 5000 Cash Galla me aaye" -> incoming/transfer,
    // "Maya ne 500 wapis diye" -> incoming, or "Cash se Maya ko diya" -> outgoing).
    const neGiveWithoutKo =
      /(?:ने|ne)\b[^\n]{0,45}?\b(?:दिए|दिया|दी|diye|diya|di|wapis\s+diye|wapas\s+diye|wapis\s+diya|wapas\s+diya)\b/iu.test(
        transcript
      ) && !/\b(?:को|ko)\b|को/iu.test(transcript);

    if (
      neGiveWithoutKo ||
      /\b(wapis\s+aay|wapas\s+aay|wapsi|jama\s+kiy|prapt|received|mila|mile|liye|liya)\b|वापस\s+आ|जमा\s+कि|लिए|लिया|(?:से|se|from)\b[^\n]{0,45}?\b(?:लिए|लिया|ली|liye|liya|li)\b/iu.test(
        transcript
      )
    ) {
      isIncoming = true;
    } else {
      isOutgoing = true;
    }
  } else if (sig.isExpense) {
    isOutgoing = true;
  }

  // Handle ambiguous account resolution first
  const ambiguousFrom = fromResolved && fromResolved.ambiguous.length > 1 ? fromResolved.ambiguous : [];
  const ambiguousTo = toResolved && toResolved.ambiguous.length > 1 ? toResolved.ambiguous : [];
  const ambiguousPlain = plainResolved && plainResolved.ambiguous.length > 1 ? plainResolved.ambiguous : [];
  const firstAmbiguous = ambiguousTo.length > 1 ? ambiguousTo : ambiguousFrom.length > 1 ? ambiguousFrom : ambiguousPlain;

  // Case A: Both From and To accounts resolved cleanly (explicit Transfer / Party Entry!)
  if (fromResolved?.matched && toResolved?.matched && fromResolved.matched.id !== toResolved.matched.id) {
    const fAcc = fromResolved.matched;
    const tAcc = toResolved.matched;
    const sec = chooseSuggestedSection(
      getAccountBucket(tAcc) !== 'bucket1' ? tAcc : fAcc,
      isIncoming ? 'incoming' : 'outgoing'
    );
    return {
      transcript,
      mode: 'transfer',
      direction: 'transfer',
      directionLabel: `🔁 ${fAcc.name} (Cr. −) → ${tAcc.name} (Dr. +)`,
      amount,
      fee,
      fromAccountId: fAcc.id,
      toAccountId: tAcc.id,
      itrClass: sig.itrClass,
      note: `[Voice Transfer] ${transcript}`.slice(0, 180),
      utr,
      partyName: getAccountBucket(tAcc) !== 'bucket1' ? tAcc.name : fAcc.name,
      suggestedSection: sec.section,
      suggestedVyaparKind: sec.vyaparKind,
      needsClarification: firstAmbiguous.length > 1 || !hasAnyVerb,
      clarificationType: firstAmbiguous.length > 1 ? 'ambiguous_account' : !hasAnyVerb ? 'unclear_direction' : null,
      clarificationQuestion:
        firstAmbiguous.length > 1
          ? `Multiple accounts match "${toResolved?.cleanName || fromResolved?.cleanName}". Confirm exact account:`
          : !hasAnyVerb
          ? 'Direction स्पष्ट करें: पैसे दिए (Outgoing) या पैसे मिले/वापस आए (Incoming)?'
          : undefined,
      clarificationCandidates: firstAmbiguous.length > 1 ? firstAmbiguous : undefined,
      confidence: firstAmbiguous.length > 1 ? 0.65 : 0.94,
    };
  }

  // Case B: Explicit INCOMING ("X se liye", "X se wapis aaye", "X ne jama kiye", "SBI me jama kiye")
  if (isIncoming) {
    // Source party/account ("X se ...")
    const sourceAcc =
      fromResolved?.matched ||
      (plainResolved?.matched && getAccountBucket(plainResolved.matched) !== 'bucket1'
        ? plainResolved.matched
        : null) ||
      (!sig.fromPhrase && toResolved?.matched && getAccountBucket(toResolved.matched) !== 'bucket1'
        ? toResolved.matched
        : null);

    // Destination Asset ("... SBI me jama kiye" or default Cash Galla)
    const destAsset =
      (toResolved?.matched && getAccountBucket(toResolved.matched) === 'bucket1' ? toResolved.matched : null) ||
      (plainResolved?.matched && getAccountBucket(plainResolved.matched) === 'bucket1'
        ? plainResolved.matched
        : null) ||
      cashGalla;

    // Subcase B1: Direct Asset Deposit ("SBI me 5000 jama kiye" or "Cash Galla me 5000 aaye") with NO external party
    if (!sourceAcc && !fromResolved?.cleanName && destAsset) {
      const sec = chooseSuggestedSection(destAsset, 'incoming');
      return {
        transcript,
        mode: 'debit', // In Tally single-sign Bucket 1 Assets: Dr. (-amt) = Asset INCREASES!
        direction: 'incoming',
        directionLabel: `⬇️ Incoming Deposit → ${destAsset.name} (+Asset Dr.)`,
        amount,
        fee,
        fromAccountId: destAsset.id,
        toAccountId: destAsset.id,
        itrClass: 'party_other',
        note: `[Voice Received / Jama] ${transcript}`.slice(0, 180),
        utr,
        partyName: destAsset.name,
        suggestedSection: sec.section,
        suggestedVyaparKind: sec.vyaparKind,
        needsClarification: firstAmbiguous.length > 1,
        clarificationType: firstAmbiguous.length > 1 ? 'ambiguous_account' : null,
        clarificationQuestion:
          firstAmbiguous.length > 1
            ? `Multiple accounts match. Confirm exact account:`
            : undefined,
        clarificationCandidates: firstAmbiguous.length > 1 ? firstAmbiguous : undefined,
        confidence: firstAmbiguous.length > 1 ? 0.65 : 0.9,
      };
    }

    // Subcase B2: Money came FROM Party/Loan/Account into Dest Asset (Cash Galla / Bank)
    if (sourceAcc && destAsset && sourceAcc.id !== destAsset.id) {
      const sec = chooseSuggestedSection(sourceAcc, 'incoming');
      const sourceBucket = getAccountBucket(sourceAcc);
      return {
        transcript,
        mode: 'transfer', // From sourceAcc (+amt Cr., reduces Udhari OR increases Loan) -> To destAsset (-amt Dr., increases Cash/Bank!)
        direction: 'incoming',
        directionLabel:
          sourceBucket === 'bucket3'
            ? `⬇️ Loan / Finance Received: ${sourceAcc.name} (Cr.) → ${destAsset.name} (+Asset)`
            : `⬇️ Wapsi / Received: ${sourceAcc.name} (Cr. −Udhari) → ${destAsset.name} (+Asset Dr.)`,
        amount,
        fee,
        fromAccountId: sourceAcc.id,
        toAccountId: destAsset.id,
        itrClass: 'party_other',
        note: `[Voice Received / Wapsi] ${sourceAcc.name} → ${destAsset.name} · ${transcript}`.slice(0, 180),
        utr,
        partyName: sourceAcc.name,
        suggestedSection: sec.section,
        suggestedVyaparKind: sec.vyaparKind,
        needsClarification: firstAmbiguous.length > 1,
        clarificationType: firstAmbiguous.length > 1 ? 'ambiguous_account' : null,
        clarificationQuestion:
          firstAmbiguous.length > 1
            ? `Multiple accounts match "${fromResolved?.cleanName || sourceAcc.name}". Confirm exact account:`
            : undefined,
        clarificationCandidates: firstAmbiguous.length > 1 ? firstAmbiguous : undefined,
        confidence: firstAmbiguous.length > 1 ? 0.65 : 0.93,
      };
    }

    // Subcase B3: Named party in voice isn't in accounts yet (e.g. "Ramesh se 2000 wapis aaye")
    const missingParty = fromResolved?.cleanName || plainResolved?.cleanName || toResolved?.cleanName || 'Party';
    const fallbackTarget = destAsset || cashGalla;
    return {
      transcript,
      mode: 'debit', // Increases Asset if Cash Galla; popup lets user also credit/adjust Udhari/Loan/Assets!
      direction: 'incoming',
      directionLabel: `⬇️ Received from "${missingParty}" → ${fallbackTarget?.name || 'Cash Galla'} (+Asset)`,
      amount,
      fee,
      fromAccountId: fallbackTarget?.id || '',
      toAccountId: fallbackTarget?.id || '',
      itrClass: 'party_other',
      note: `[Voice Received] From ${missingParty} — ${transcript}`.slice(0, 180),
      utr,
      partyName: missingParty,
      suggestedSection: sig.isLoanWord ? 'loan' : sig.isVyaparWord ? 'vyapar_kharch' : 'udhari',
      suggestedVyaparKind: sig.isVyaparWord ? 'vyapar' : undefined,
      needsClarification: Boolean(missingParty && missingParty !== fallbackTarget?.name),
      clarificationType: 'account_not_found',
      clarificationQuestion: `"${missingParty}" नाम का कोई खाता नहीं मिला। अभी ${fallbackTarget?.name || 'Cash Galla'} बढ़ेगा — या नीचे सही खाता चुनें / अगले स्टेप में नया Udhari/Loan खाता जोड़ें:`,
      clarificationCandidates: accounts.slice(0, 5).map((a) => ({ account: a, reason: getBaseCategory(a.category) })),
      confidence: 0.7,
    };
  }

  // Case C: Explicit OUTGOING ("X ko diye", "Cash Galla se nikala", "kharcha kiya", "wapis diya", "loan chuka diya")
  if (isOutgoing) {
    // Source asset ("Cash/Bank se ...") defaults to Cash Galla
    const sourceAsset =
      (fromResolved?.matched && getAccountBucket(fromResolved.matched) === 'bucket1'
        ? fromResolved.matched
        : null) || cashGalla;

    // Destination party / loan / khata ("Maya ko diye", "Bajaj Loan wapis diya", "Kharcha")
    const destAcc =
      (toResolved?.matched && toResolved.matched.id !== sourceAsset?.id ? toResolved.matched : null) ||
      (plainResolved?.matched && plainResolved.matched.id !== sourceAsset?.id ? plainResolved.matched : null) ||
      (sig.isExpense && kharchaAcc ? kharchaAcc : null) ||
      (sig.isVyaparWord && vyaparAcc ? vyaparAcc : null);

    // Subcase C1: Outgoing to an explicit different destination account (Party Udhari / Loan repayment / Bank / Kharcha Khata)
    if (sourceAsset && destAcc && sourceAsset.id !== destAcc.id) {
      const destBucket = getAccountBucket(destAcc);
      const destSpecial = getSpecialKhataKind(destAcc);
      // Note: If destAcc is standalone Kharcha Khata, do single-account credit (+amt = reduce Cash Asset)
      // on sourceAsset and recommend Vyapar Kharch in the Section Popup, OR if destAcc is non-special (Udhari/Loan/Bank),
      // do double-entry Transfer: sourceAsset (+amt Cr., Cash Galla DECREASES) -> destAcc (-amt Dr., Udhari increases / Loan decreases)!
      if (destSpecial) {
        return {
          transcript,
          mode: 'credit', // Reduces sourceAsset (+amt Cr.)! NEVER -amt on Cash Galla!
          direction: 'outgoing',
          directionLabel: `⬆️ Outgoing / Kharcha from ${sourceAsset.name} (Cr. −Asset)`,
          amount,
          fee,
          fromAccountId: sourceAsset.id,
          toAccountId: sourceAsset.id,
          itrClass: sig.itrClass,
          note: `[Voice Outgoing / Kharch] ${transcript}`.slice(0, 180),
          utr,
          partyName: destAcc.name,
          suggestedSection: 'vyapar_kharch',
          suggestedVyaparKind: destSpecial,
          needsClarification: firstAmbiguous.length > 1,
          clarificationType: firstAmbiguous.length > 1 ? 'ambiguous_account' : null,
          clarificationQuestion:
            firstAmbiguous.length > 1 ? 'Multiple accounts match. Confirm exact account:' : undefined,
          clarificationCandidates: firstAmbiguous.length > 1 ? firstAmbiguous : undefined,
          confidence: 0.92,
        };
      }

      const sec = chooseSuggestedSection(destAcc, 'outgoing');
      return {
        transcript,
        mode: 'transfer', // sourceAsset (+amt Cr. = DECREASES Cash/Bank) -> destAcc (-amt Dr. = Udhari increases / Loan decreases)
        direction: 'outgoing',
        directionLabel:
          destBucket === 'bucket3'
            ? `⬆️ Loan / Dena Paid: ${sourceAsset.name} (Cr. −Asset) → ${destAcc.name} (Dr. −Loan)`
            : `⬆️ Given / Paid: ${sourceAsset.name} (Cr. −Asset) → ${destAcc.name} (Dr. +Udhari)`,
        amount,
        fee,
        fromAccountId: sourceAsset.id,
        toAccountId: destAcc.id,
        itrClass: sig.itrClass,
        note: `[Voice Diya / Paid] ${sourceAsset.name} → ${destAcc.name} · ${transcript}`.slice(0, 180),
        utr,
        partyName: destAcc.name,
        suggestedSection: sec.section,
        suggestedVyaparKind: sec.vyaparKind,
        needsClarification: firstAmbiguous.length > 1,
        clarificationType: firstAmbiguous.length > 1 ? 'ambiguous_account' : null,
        clarificationQuestion:
          firstAmbiguous.length > 1
            ? `Multiple accounts match "${toResolved?.cleanName || destAcc.name}". Confirm exact account:`
            : undefined,
        clarificationCandidates: firstAmbiguous.length > 1 ? firstAmbiguous : undefined,
        confidence: firstAmbiguous.length > 1 ? 0.65 : 0.94,
      };
    }

    // Subcase C2: Cash / Bank Withdrawn or Shop Expense from single Asset ("Cash Galla se 3000 nikala", "Dukan bijli bill 1800 kharcha kiya")
    const targetAsset = fromResolved?.matched || toResolved?.matched || sourceAsset;
    const missingParty = toResolved?.cleanName || plainResolved?.cleanName || '';
    const isMissingParty =
      Boolean(missingParty) &&
      !sig.isExpense &&
      !/^(cash|galla|cash galla|bank|sbi|portal)$/i.test(missingParty) &&
      missingParty.toLowerCase() !== (targetAsset?.name || '').toLowerCase();

    return {
      transcript,
      mode: 'credit', // CRITICAL FIX: For Bucket 1 Assets, mode='credit' applies +amt (Cr.), which REDUCES Cash Galla / Bank! NEVER mode='debit'!
      direction: 'outgoing',
      directionLabel: `⬆️ Outgoing / Nikala / Kharch: ${targetAsset?.name || 'Cash Galla'} (Cr. −Asset)`,
      amount,
      fee,
      fromAccountId: targetAsset?.id || '',
      toAccountId: targetAsset?.id || '',
      itrClass: sig.itrClass,
      note: `[Voice ${sig.isExpense ? 'Kharch' : 'Cash Out'}] ${missingParty ? `To ${missingParty} — ` : ''}${transcript}`.slice(0, 180),
      utr,
      partyName: missingParty || (sig.isExpense ? 'Dukan Kharch' : targetAsset?.name || 'Cash Out'),
      suggestedSection: sig.isExpense
        ? 'vyapar_kharch'
        : sig.isLoanWord
        ? 'loan'
        : isMissingParty
        ? 'udhari'
        : 'vyapar_kharch',
      suggestedVyaparKind: sig.isExpense ? 'kharcha' : undefined,
      needsClarification: firstAmbiguous.length > 1 || isMissingParty,
      clarificationType:
        firstAmbiguous.length > 1
          ? 'ambiguous_account'
          : isMissingParty
          ? 'account_not_found'
          : null,
      clarificationQuestion:
        firstAmbiguous.length > 1
          ? 'Multiple accounts match. Confirm exact account:'
          : isMissingParty
          ? `"${missingParty}" खाता नहीं मिला — नीचे से मौजूदा खाता चुनें या Confirm पर Udhari/Loan में जोड़ें:`
          : undefined,
      clarificationCandidates:
        firstAmbiguous.length > 1
          ? firstAmbiguous
          : isMissingParty
          ? accounts.filter((a) => getAccountBucket(a) !== 'bucket1').slice(0, 5).map((a) => ({
              account: a,
              reason: getBaseCategory(a.category),
            }))
          : undefined,
      confidence: isMissingParty || firstAmbiguous.length > 1 ? 0.68 : 0.9,
    };
  }

  // Case D: Unclear Direction (e.g. user said "Maya 2000" without "diye" / "liye" / "wapis" / "jama" / "kharch")
  const mentionedAcc =
    toResolved?.matched || fromResolved?.matched || plainResolved?.matched || textHits[0]?.account || cashGalla;
  const partyLabel =
    toResolved?.cleanName ||
    fromResolved?.cleanName ||
    plainResolved?.cleanName ||
    mentionedAcc?.name ||
    'Party';
  const sec = chooseSuggestedSection(mentionedAcc, 'outgoing');

  return {
    transcript,
    mode: mentionedAcc && cashGalla && mentionedAcc.id !== cashGalla.id ? 'transfer' : 'credit',
    direction: 'outgoing',
    directionLabel: '❓ Direction Confirm Karein (Diye vs Liye / Wapis Aaye)',
    amount,
    fee,
    fromAccountId: cashGalla?.id || mentionedAcc?.id || '',
    toAccountId: mentionedAcc?.id || cashGalla?.id || '',
    itrClass: sig.itrClass,
    note: `[Voice Entry] ${transcript}`.slice(0, 180),
    utr,
    partyName: partyLabel,
    suggestedSection: sec.section,
    suggestedVyaparKind: sec.vyaparKind,
    needsClarification: true,
    clarificationType: firstAmbiguous.length > 1 ? 'ambiguous_account' : 'unclear_direction',
    clarificationQuestion:
      firstAmbiguous.length > 1
        ? `"${partyLabel}" से मिलते कई खाते हैं और दिशा स्पष्ट नहीं है — सही विकल्प चुनें:`
        : `"${partyLabel}" के साथ ₹${amount} का लेन-देन स्पष्ट करें: पैसे दिए (Outgoing) या मिले/वापस आए (Incoming)?`,
    clarificationCandidates: firstAmbiguous.length > 1 ? firstAmbiguous : undefined,
    confidence: 0.45,
  };
}

/**
 * Validates and guards Gemini AI parsed output against explicit Hindi/Hinglish/English
 * direction rules so AI never flips "diye" vs "se liye / wapis aaye / jama kiye" or
 * increases Cash Galla / Assets on outgoing cash.
 */
export function harmonizeAiWithVoiceRules(
  transcript: string,
  aiRaw: Partial<{
    transcript: string;
    mode: EntryMode;
    amount: number;
    fee: number;
    fromAccountId: string;
    toAccountId: string;
    itrClass: ItrClass;
    note: string;
    utr: string;
    confidence: number;
  }>,
  accounts: ShopAccount[]
): VoiceParsedResult {
  const effectiveTranscript = (aiRaw.transcript || transcript || '').trim();
  const deterministic = parseVoiceCommandIntent(effectiveTranscript, accounts);
  const sig = extractIntentSignals(effectiveTranscript);

  const validAccIds = new Set(accounts.map((a) => a.id));
  const amount =
    Number(aiRaw.amount || 0) > 0 ? Math.round(Number(aiRaw.amount)) : deterministic.amount;
  const fee =
    Number(aiRaw.fee || 0) >= 0 && aiRaw.fee !== undefined
      ? Math.round(Number(aiRaw.fee))
      : deterministic.fee;

  // Always trust deterministic direction guardrail when explicit Hindi/Hinglish direction tokens are present
  const hasStrongRuleDirection =
    sig.isAeps || sig.isDmt || sig.hasIncomingVerb || sig.hasOutgoingVerb || sig.isExpense;

  if (hasStrongRuleDirection) {
    // Allow AI account pick ONLY if deterministic didn't resolve a concrete non-cash account and AI picked a valid different one
    let fromId = deterministic.fromAccountId;
    let toId = deterministic.toAccountId;
    if (
      deterministic.clarificationType === 'account_not_found' &&
      aiRaw.fromAccountId &&
      validAccIds.has(aiRaw.fromAccountId) &&
      aiRaw.toAccountId &&
      validAccIds.has(aiRaw.toAccountId)
    ) {
      // Guardrail: on outgoing expense/nikala, never let single-account mode='debit' increase a Bucket 1 Asset!
      const toAcc = accounts.find((a) => a.id === aiRaw.toAccountId);
      const isDangerousAssetIncrease =
        deterministic.direction === 'outgoing' &&
        aiRaw.mode === 'debit' &&
        toAcc &&
        getAccountBucket(toAcc) === 'bucket1';
      if (!isDangerousAssetIncrease) {
        fromId = aiRaw.fromAccountId;
        toId = aiRaw.toAccountId;
      }
    }

    return {
      ...deterministic,
      amount,
      fee,
      fromAccountId: fromId,
      toAccountId: toId,
      note: aiRaw.note?.trim() || deterministic.note,
      utr: aiRaw.utr || deterministic.utr,
    };
  }

  // Otherwise if direction wasn't strongly stated, keep clarification flag active unless AI is very confident
  const fromValid = aiRaw.fromAccountId && validAccIds.has(aiRaw.fromAccountId) ? aiRaw.fromAccountId : deterministic.fromAccountId;
  const toValid = aiRaw.toAccountId && validAccIds.has(aiRaw.toAccountId) ? aiRaw.toAccountId : deterministic.toAccountId;

  return {
    ...deterministic,
    mode: aiRaw.mode || deterministic.mode,
    amount,
    fee,
    fromAccountId: fromValid,
    toAccountId: toValid,
    itrClass: aiRaw.itrClass || deterministic.itrClass,
    note: aiRaw.note?.trim() || deterministic.note,
    utr: aiRaw.utr || deterministic.utr,
  };
}
