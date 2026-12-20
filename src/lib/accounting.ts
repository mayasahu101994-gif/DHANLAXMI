import type { DatePeriod, ShopAccount, ShopTransaction, SpecialKhataKind } from '../types/hisab';
import {
  computeBucketTotals,
  findVyaparAccount,
  findVyaparAepsAccount,
  findVyaparPhotocopyAccount,
  getAccountBucket,
  getBaseCategory,
  getEffectiveBucketBalance,
  getSpecialKhataKind,
  getVyaparSubKind,
  withBucketSuffix,
  withSpecialKhataSuffix,
  type VyaparSubKind,
} from './buckets';

export {
  computeBucketTotals,
  findVyaparAccount,
  findVyaparAepsAccount,
  findVyaparPhotocopyAccount,
  getAccountBucket,
  getBaseCategory,
  getEffectiveBucketBalance,
  getSpecialKhataKind,
  getVyaparSubKind,
  withBucketSuffix,
  withSpecialKhataSuffix,
  type VyaparSubKind,
};

export type BalanceSide = 'Dr.' | 'Cr.' | 'Settled';

export interface AccountVisualMeta {
  raw: number;
  absAmount: number;
  side: BalanceSide;
  isSettled: boolean;
  bucket: ReturnType<typeof getAccountBucket>;
  specialKind: SpecialKhataKind | null;
  badgeText: string;
  textClass: string;
  badgeClass: string;
  cardAccentClass: string;
}

export function getDisplayBalance(
  account?: (Partial<Pick<ShopAccount, 'balance' | 'category'>> & { name?: string | null }) | null
) {
  const rawNum = Number(account?.balance ?? 0);
  const raw = Number.isFinite(rawNum) ? rawNum : 0;
  const bucket = getAccountBucket(account);
  const specialKind = getSpecialKhataKind(account);
  const isAssetNormal = bucket === 'bucket1' || bucket === 'bucket2';
  const isSettled = Math.abs(raw) < 0.01;

  // In Tally single-sign storage:
  // raw < 0 means Debit (Dr.) balance; raw > 0 means Credit (Cr.) balance; 0 means Settled
  const side: BalanceSide = isSettled ? 'Settled' : raw < 0 ? 'Dr.' : 'Cr.';
  const absAmount = isSettled ? 0 : Math.abs(raw);
  const bucketValue = getEffectiveBucketBalance(account);

  return {
    raw,
    absAmount,
    side,
    isSettled,
    bucket,
    specialKind,
    isAssetNormal,
    bucketValue,
  };
}

export function getAccountVisualMeta(
  account?: (Partial<Pick<ShopAccount, 'balance' | 'category'>> & { name?: string | null }) | null
): AccountVisualMeta {
  const { raw, absAmount, side, isSettled, bucket, specialKind } = getDisplayBalance(account);

  // 1. FORCE SPECIAL KHATA COLORS FIRST (Vyapar = GREEN, Kharcha = RED, Mal = YELLOW)
  if (specialKind === 'vyapar') {
    return {
      raw,
      absAmount,
      side,
      isSettled,
      bucket,
      specialKind,
      badgeText: isSettled ? '🟢 Vyapar Khata (₹0)' : `🟢 Vyapar Khata (${side})`,
      textClass: 'text-emerald-700',
      badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-800',
      cardAccentClass: 'border-emerald-300 bg-emerald-50/40 text-emerald-900',
    };
  }

  if (specialKind === 'kharcha') {
    return {
      raw,
      absAmount,
      side,
      isSettled,
      bucket,
      specialKind,
      badgeText: isSettled ? '🔴 Kharcha Khata (₹0)' : `🔴 Kharcha Khata (${side})`,
      textClass: 'text-rose-700',
      badgeClass: 'border-rose-300 bg-rose-50 text-rose-800',
      cardAccentClass: 'border-rose-300 bg-rose-50/40 text-rose-900',
    };
  }

  if (specialKind === 'mal') {
    return {
      raw,
      absAmount,
      side,
      isSettled,
      bucket,
      specialKind,
      badgeText: isSettled ? '🟡 Mal Khata (₹0)' : `🟡 Mal Khata (${side})`,
      textClass: 'text-amber-700',
      badgeClass: 'border-amber-300 bg-amber-100 text-amber-900',
      cardAccentClass: 'border-amber-300 bg-amber-50/50 text-amber-950',
    };
  }

  // 2. FORCE FINANCE, LOAN & DENA (CREDIT) = GREEN (NEVER RED)
  if (bucket === 'bucket3') {
    return {
      raw,
      absAmount,
      side,
      isSettled,
      bucket,
      specialKind: null,
      badgeText: isSettled
        ? '🟢 Finance / Loan (Settled)'
        : side === 'Cr.'
        ? '🟢 Finance / Loan (Dena Cr.)'
        : '🟢 Finance / Loan (Dr.)',
      textClass: 'text-emerald-700',
      badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-800',
      cardAccentClass: 'border-emerald-300 bg-emerald-50/35 text-emerald-900',
    };
  }

  // 3. FORCE UDHARI = RED
  if (bucket === 'bucket2') {
    return {
      raw,
      absAmount,
      side,
      isSettled,
      bucket,
      specialKind: null,
      badgeText: isSettled
        ? '🔴 Udhari (₹0)'
        : side === 'Dr.'
        ? '🔴 Udhari Dr.'
        : '🔴 Udhari Cr.',
      textClass: 'text-rose-700',
      badgeClass: 'border-rose-300 bg-rose-50 text-rose-800',
      cardAccentClass: 'border-rose-300 bg-rose-50/35 text-rose-900',
    };
  }

  // 4. SHOP ASSETS (Bucket 1: Cash, Bank, Portal) = BLUE for Dr.
  if (isSettled) {
    return {
      raw,
      absAmount,
      side,
      isSettled,
      bucket,
      specialKind: null,
      badgeText: '⚪ Settled (₹0)',
      textClass: 'text-slate-500',
      badgeClass: 'border-slate-200 bg-slate-100 text-slate-600',
      cardAccentClass: 'border-slate-200 bg-slate-50 text-slate-700',
    };
  }

  if (side === 'Dr.') {
    return {
      raw,
      absAmount,
      side,
      isSettled,
      bucket,
      specialKind: null,
      badgeText: '🔵 Asset Dr.',
      textClass: 'text-blue-700',
      badgeClass: 'border-blue-200 bg-blue-50 text-blue-800',
      cardAccentClass: 'border-blue-200 bg-blue-50/50 text-blue-900',
    };
  }

  return {
    raw,
    absAmount,
    side,
    isSettled,
    bucket,
    specialKind: null,
    badgeText: '🔴 Credit Balance (Cr.)',
    textClass: 'text-rose-700',
    badgeClass: 'border-rose-200 bg-rose-50 text-rose-800',
    cardAccentClass: 'border-rose-200 bg-rose-50/50 text-rose-900',
  };
}

export interface TransactionVisualMeta {
  isCreditInflow: boolean;
  isAssetIncrease: boolean;
  amountClass: string;
  fromClass: string;
  toClass: string;
  badgeText: string;
  badgeClass: string;
}

export function getTransactionVisualMeta(
  tx: ShopTransaction,
  accMap: Record<string, ShopAccount>
): TransactionVisualMeta {
  if (isZeroImpactVerification(tx)) {
    return {
      isCreditInflow: false,
      isAssetIncrease: false,
      amountClass: 'text-slate-600',
      fromClass: 'text-slate-600',
      toClass: 'text-slate-600',
      badgeText: '⚪ Verified',
      badgeClass: 'border-slate-200 bg-slate-50 text-slate-700',
    };
  }

  const fromAcc = accMap[tx.from_account_id];
  const toAcc = accMap[tx.to_account_id];
  const fromSpecial = fromAcc ? getSpecialKhataKind(fromAcc) : null;
  const toSpecial = toAcc ? getSpecialKhataKind(toAcc) : null;
  const fromBucket = fromAcc ? getAccountBucket(fromAcc) : 'bucket1';
  const toBucket = toAcc ? getAccountBucket(toAcc) : 'bucket1';
  const srcLower = (tx.source || '').toLowerCase();
  const noteLower = (tx.note || '').toLowerCase();

  // Single-account special khata visual override
  if (tx.from_account_id === tx.to_account_id && toSpecial) {
    if (toSpecial === 'vyapar') {
      return {
        isCreditInflow: true,
        isAssetIncrease: false,
        amountClass: 'text-emerald-700',
        fromClass: 'text-emerald-700',
        toClass: 'text-emerald-700',
        badgeText: '🟢 Vyapar Khata (Standalone)',
        badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-800',
      };
    }
    if (toSpecial === 'kharcha') {
      return {
        isCreditInflow: false,
        isAssetIncrease: false,
        amountClass: 'text-rose-700',
        fromClass: 'text-rose-700',
        toClass: 'text-rose-700',
        badgeText: '🔴 Kharcha Khata (Standalone)',
        badgeClass: 'border-rose-300 bg-rose-50 text-rose-800',
      };
    }
    return {
      isCreditInflow: false,
      isAssetIncrease: false,
      amountClass: 'text-amber-700',
      fromClass: 'text-amber-700',
      toClass: 'text-amber-700',
      badgeText: '🟡 Mal Khata (Standalone)',
      badgeClass: 'border-amber-300 bg-amber-100 text-amber-900',
    };
  }

  if (tx.from_account_id === tx.to_account_id) {
    if (toBucket === 'bucket3') {
      return {
        isCreditInflow: isSingleAccountCredit(tx),
        isAssetIncrease: false,
        amountClass: 'text-emerald-700',
        fromClass: 'text-emerald-700',
        toClass: 'text-emerald-700',
        badgeText: isSingleAccountCredit(tx) ? '🟢 Finance / Loan (Credit Cr.)' : '🟢 Finance / Loan (Debit Dr.)',
        badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-800',
      };
    }

    if (isSingleAccountCredit(tx)) {
      return {
        isCreditInflow: true,
        isAssetIncrease: false,
        amountClass: toBucket === 'bucket2' ? 'text-rose-700' : 'text-emerald-700',
        fromClass: toBucket === 'bucket2' ? 'text-rose-700' : 'text-emerald-700',
        toClass: toBucket === 'bucket2' ? 'text-rose-700' : 'text-emerald-700',
        badgeText: toBucket === 'bucket2' ? '🔴 Udhari (Credit Cr.)' : '🟢 Credit (Received Cr.)',
        badgeClass:
          toBucket === 'bucket2'
            ? 'border-rose-300 bg-rose-50 text-rose-800'
            : 'border-emerald-200 bg-emerald-50 text-emerald-800',
      };
    }

    const isScannerInflow =
      srcLower.includes('scanner auto credit') || noteLower.includes('[scanner auto credit]');
    if (isScannerInflow) {
      return {
        isCreditInflow: true,
        isAssetIncrease: toBucket === 'bucket1',
        amountClass: 'text-blue-700',
        fromClass: 'text-blue-700',
        toClass: toBucket === 'bucket1' ? 'text-blue-700' : 'text-rose-700',
        badgeText: '🔵 Received → Asset Dr.',
        badgeClass: 'border-blue-200 bg-blue-50 text-blue-800',
      };
    }

    if (toBucket === 'bucket2') {
      return {
        isCreditInflow: false,
        isAssetIncrease: false,
        amountClass: 'text-rose-700',
        fromClass: 'text-rose-700',
        toClass: 'text-rose-700',
        badgeText: '🔴 Udhari (Dr.)',
        badgeClass: 'border-rose-300 bg-rose-50 text-rose-800',
      };
    }

    return {
      isCreditInflow: false,
      isAssetIncrease: true,
      amountClass: 'text-blue-700',
      fromClass: 'text-blue-700',
      toClass: 'text-blue-700',
      badgeText: '🔵 Asset (Dr.)',
      badgeClass: 'border-blue-200 bg-blue-50 text-blue-800',
    };
  }

  const isCustomerCreditInflow =
    (fromBucket === 'bucket2' && toBucket === 'bucket1') ||
    srcLower.includes('scanner') ||
    srcLower.includes('received') ||
    srcLower.includes('aeps');

  const getAccColor = (special: SpecialKhataKind | null, bkt: ReturnType<typeof getAccountBucket>, fallback: string) => {
    if (special === 'vyapar') return 'text-emerald-700';
    if (special === 'kharcha') return 'text-rose-700';
    if (special === 'mal') return 'text-amber-700';
    if (bkt === 'bucket3') return 'text-emerald-700';
    if (bkt === 'bucket2') return 'text-rose-700';
    if (bkt === 'bucket1') return 'text-blue-700';
    return fallback;
  };

  const fromClass = getAccColor(fromSpecial, fromBucket, 'text-slate-700');
  const toClass = getAccColor(toSpecial, toBucket, 'text-blue-700');

  if (fromBucket === 'bucket3' || toBucket === 'bucket3') {
    return {
      isCreditInflow: isCustomerCreditInflow,
      isAssetIncrease: toBucket === 'bucket1',
      amountClass: 'text-emerald-700',
      fromClass,
      toClass,
      badgeText: '🟢 Finance / Loan / Dena',
      badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-800',
    };
  }

  if (toSpecial === 'mal' || fromSpecial === 'mal') {
    return {
      isCreditInflow: false,
      isAssetIncrease: false,
      amountClass: 'text-amber-700',
      fromClass,
      toClass,
      badgeText: '🟡 Mal Khata',
      badgeClass: 'border-amber-300 bg-amber-100 text-amber-900',
    };
  }

  return {
    isCreditInflow: isCustomerCreditInflow,
    isAssetIncrease: toBucket === 'bucket1',
    amountClass: isCustomerCreditInflow
      ? 'text-emerald-700'
      : toBucket === 'bucket1'
      ? 'text-blue-700'
      : 'text-rose-700',
    fromClass,
    toClass,
    badgeText: isCustomerCreditInflow
      ? '🟢 Received (Cr. → Asset)'
      : toBucket === 'bucket1'
      ? '🔵 Asset Transfer'
      : '🔴 Udhari / Outgoing',
    badgeClass: isCustomerCreditInflow
      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
      : toBucket === 'bucket1'
      ? 'border-blue-200 bg-blue-50 text-blue-800'
      : 'border-rose-300 bg-rose-50 text-rose-800',
  };
}

export function formatINR(value: number, showSign = false): string {
  const num = Number(value || 0);
  const abs = Math.abs(Math.round(num));
  const formatted = abs.toLocaleString('en-IN');
  if (num < 0) return `-₹${formatted}`;
  if (showSign && num > 0) return `+₹${formatted}`;
  return `₹${formatted}`;
}

export function formatRawBalance(raw: number): string {
  const num = Number(raw || 0);
  if (Math.abs(num) < 0.01) return '₹0 Settled';
  return `${formatINR(Math.abs(num))} ${num < 0 ? 'Dr.' : 'Cr.'}`;
}

export function isZeroImpactVerification(tx: Pick<ShopTransaction, 'source' | 'note'>): boolean {
  const src = (tx.source || '').toLowerCase();
  const note = (tx.note || '').toLowerCase();
  if (src.includes('closing adjust')) return false;
  if (src === 'debit (dr.) — physical cash-in-hand closing') return true;
  if (src.includes('physical cash-in-hand closing') && !src.includes('adjust')) return true;
  if (note.includes('closing cash verified:') && !note.includes('closing cash adjusted:')) return true;
  return false;
}

export function isSingleAccountDebit(tx: Pick<ShopTransaction, 'from_account_id' | 'to_account_id' | 'source' | 'note'>): boolean {
  if (tx.from_account_id !== tx.to_account_id) return false;
  if (isZeroImpactVerification(tx)) return false;
  const src = (tx.source || '').toLowerCase();
  const note = (tx.note || '').toLowerCase();
  if (note.includes('[singledir:cr]')) return false;
  if (note.includes('[singledir:dr]')) return true;
  const srcSanitized = src.replace(/debit\s*card/g, '').replace(/credit\s*card/g, '');
  if (
    srcSanitized.includes('debit') ||
    src.includes('dr. +asset') ||
    src.includes('scanner auto credit') ||
    note.startsWith('[direct debit]') ||
    note.includes('debit (dr.)') ||
    note.includes('[scanner auto credit]')
  ) {
    return true;
  }
  return false;
}

export function isSingleAccountCredit(tx: Pick<ShopTransaction, 'from_account_id' | 'to_account_id' | 'source' | 'note'>): boolean {
  if (tx.from_account_id !== tx.to_account_id) return false;
  if (isZeroImpactVerification(tx)) return false;
  return !isSingleAccountDebit(tx);
}

/**
 * Given a transaction, returns the delta applied to account.balance (raw DB sign)
 * when that transaction was originally posted.
 * Reversing a transaction subtracts these deltas from the respective accounts.
 */
export function getTransactionRawDeltas(tx: ShopTransaction): Record<string, number> {
  const deltas: Record<string, number> = {};
  if (isZeroImpactVerification(tx)) return deltas;

  const amt = Number(tx.amount || 0);
  const fee = Number(tx.fee || 0);
  const src = (tx.source || '').toLowerCase();
  const rawNote = tx.note || '';
  const noteLower = rawNote.toLowerCase();

  const applyCommissionLegs = (isTwoAccount: boolean) => {
    if (fee <= 0) return;

    // 1. Explicit Cash Galla commission tag [Comm→Cash:accountId] or [Comm→Cash:NONE]
    const explicitCashMatch = rawNote.match(/\[Comm→Cash:([^\s\]₹]+)\]/i);
    if (explicitCashMatch) {
      const cashId = explicitCashMatch[1].trim();
      if (cashId && cashId.toUpperCase() !== 'NONE') {
        deltas[cashId] = (deltas[cashId] || 0) - fee;
      }
    } else if (isTwoAccount && !noteLower.includes('[comm→cash:none]')) {
      // Legacy AEPS/DMT/Money Transfer Cash Galla leg
      const includesCommInCash =
        src.includes('aeps') ||
        src.includes('dmt') ||
        src.includes('money transfer + comm') ||
        noteLower.includes('[comm→cash');
      if (includesCommInCash) {
        const cashId = src.includes('aeps') ? tx.from_account_id : tx.to_account_id;
        deltas[cashId] = (deltas[cashId] || 0) - fee;
      }
    }

    // 2. Explicit Vyapar commission tag [Comm→Vyapar:accountId]
    const explicitVyaparMatch = rawNote.match(/\[Comm→Vyapar:([^\s\]]+)\]/i);
    if (explicitVyaparMatch) {
      const vyaparId = explicitVyaparMatch[1].trim();
      if (vyaparId && vyaparId.toUpperCase() !== 'NONE') {
        deltas[vyaparId] = (deltas[vyaparId] || 0) - fee;
      }
    }
  };

  if (tx.from_account_id === tx.to_account_id) {
    if (isSingleAccountDebit(tx)) {
      deltas[tx.from_account_id] = (deltas[tx.from_account_id] || 0) - amt;
    } else {
      deltas[tx.from_account_id] = (deltas[tx.from_account_id] || 0) + amt;
    }
    applyCommissionLegs(false);
    return deltas;
  }

  // Two-account transfer:
  // from_account_id is CREDITED (+amt)
  // to_account_id is DEBITED (-amt)
  deltas[tx.from_account_id] = (deltas[tx.from_account_id] || 0) + amt;

  const pMatch = noteLower.match(/principal[:\s₹]*([0-9,]+(?:\.[0-9]+)?)/i);
  if ((src.includes('loan emi & byaj') || noteLower.includes('[itr: loan emi & byaj]')) && pMatch) {
    const principal = Number(pMatch[1].replace(/,/g, ''));
    if (principal > 0) {
      deltas[tx.to_account_id] = (deltas[tx.to_account_id] || 0) - principal;
    }
    applyCommissionLegs(true);
    return deltas;
  }

  deltas[tx.to_account_id] = (deltas[tx.to_account_id] || 0) - amt;
  applyCommissionLegs(true);

  return deltas;
}

export function getDateRangeForPeriod(
  period: DatePeriod,
  customStart?: string,
  customEnd?: string
): { start: Date; end: Date; label: string } {
  const now = new Date();
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);

  if (period === 'today') {
    return { start: startOfToday, end: endOfToday, label: 'Today' };
  }

  if (period === 'yesterday') {
    const start = new Date(startOfToday);
    start.setDate(start.getDate() - 1);
    const end = new Date(endOfToday);
    end.setDate(end.getDate() - 1);
    return { start, end, label: 'Yesterday' };
  }

  if (period === '7days') {
    const start = new Date(startOfToday);
    start.setDate(start.getDate() - 6);
    return { start, end: endOfToday, label: 'Last 7 Days' };
  }

  if (period === '1month') {
    const start = new Date(startOfToday);
    start.setDate(start.getDate() - 29);
    return { start, end: endOfToday, label: 'Last 1 Month' };
  }

  if (period === '1year') {
    // Indian Financial Year: April 1 to March 31
    const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    const start = new Date(fyStartYear, 3, 1, 0, 0, 0, 0);
    const end = new Date(fyStartYear + 1, 2, 31, 23, 59, 59, 999);
    return { start, end, label: `FY ${fyStartYear}-${String(fyStartYear + 1).slice(-2)}` };
  }

  // custom
  const start = customStart ? new Date(`${customStart}T00:00:00`) : new Date(startOfToday);
  const end = customEnd ? new Date(`${customEnd}T23:59:59.999`) : new Date(endOfToday);
  return { start, end, label: 'Custom Range' };
}

export function extractUtr(text: string): string | null {
  if (!text) return null;
  const match = text.match(/(?:utr|ref(?:\s*no)?|rrn|txn(?:\s*id)?|upi)[:\s#-]*([0-9]{12})/i) || text.match(/\b([0-9]{12})\b/);
  return match ? match[1] : null;
}

export function isDuplicateAlertOrTx(
  rawText: string,
  amount: number,
  existingAlerts: { raw_text: string; detected_amount: number; created_at: string; status: string }[],
  existingTxs: { note: string; amount: number; created_at: string }[]
): { duplicate: boolean; reason?: string } {
  const utr = extractUtr(rawText);
  const nowMs = Date.now();
  const THREE_MIN_MS = 3 * 60 * 1000;

  if (utr) {
    const dupAlert = existingAlerts.find((a) => a.status !== 'dismissed' && a.raw_text?.includes(utr));
    if (dupAlert) return { duplicate: true, reason: `12-digit UTR ${utr} already captured in Alerts` };

    const dupTx = existingTxs.find((t) => t.note?.includes(utr));
    if (dupTx) return { duplicate: true, reason: `12-digit UTR ${utr} already posted in Ledger` };
  }

  const recentAlert = existingAlerts.find((a) => {
    const age = Math.abs(nowMs - new Date(a.created_at).getTime());
    return age <= THREE_MIN_MS && Math.abs(Number(a.detected_amount) - amount) < 0.01 && a.status !== 'dismissed';
  });
  if (recentAlert) {
    return { duplicate: true, reason: `Duplicate ₹${amount} alert blocked within 3-minute shield` };
  }

  return { duplicate: false };
}

export function getItrTagLabel(note: string): { tag: string; colorClass: string } | null {
  const raw = String(note || '');
  const lower = raw.toLowerCase();
  const memberMatch = raw.match(/\[ExpMember:(Suraj|Jagdish|Sanjay)\]/i);
  const memberSuffix = memberMatch ? ` · ${memberMatch[1]}` : '';
  if (
    lower.includes('[expcat:ghar]') ||
    lower.includes('[itr: ghar kharch]') ||
    lower.includes('ghar kharch') ||
    lower.includes('drawings')
  ) {
    return {
      tag: `🏠 Ghar Kharch${memberSuffix}`,
      colorClass: 'text-rose-700',
    };
  }
  if (
    lower.includes('[expcat:vyapar]') ||
    lower.includes('[itr: dukan kharch]') ||
    lower.includes('dukan kharch') ||
    lower.includes('vyapar kharch')
  ) {
    return {
      tag: `🏪 Vyapar Kharch${memberSuffix}`,
      colorClass: 'text-amber-700',
    };
  }
  if (lower.includes('[itr: loan emi') || lower.includes('loan emi')) {
    return { tag: 'Loan EMI & Byaj', colorClass: 'text-rose-700' };
  }
  return null;
}
