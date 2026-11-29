import type { BucketType, ShopAccount } from '../types/hisab';
import { getAccountBucket, getBaseCategory } from './buckets';

const STORAGE_KEY = 'dhanlaxmi_green_debit_rules_v1';

export interface GreenDebitRuleStore {
  accountIds: string[];
  normalizedNames: string[];
  learnedTokens: string[];
  learnedCategories: string[];
  updatedAt: string;
}

export interface GreenDebitMatchResult {
  matched: boolean;
  confidence: 'exact_id' | 'exact_name' | 'pattern' | 'none';
  reason: string | null;
}

const GENERIC_IGNORE_TOKENS = new Set([
  'account',
  'ac',
  'a/c',
  'and',
  'the',
  'for',
  'with',
  'shop',
  'dukan',
  'new',
  'main',
  'old',
  'khata',
  'balance',
  'rs',
  'inr',
  'asset',
  'udhari',
  'dr',
  'cr',
  'pe',
  'ka',
  'ke',
  'ki',
  'hai',
]);

const LIABILITY_BLOCK_KEYWORDS = [
  'loan',
  'credit card',
  'card',
  'financer',
  'emi',
  'bharatpe',
  'bharat pay',
  'liability',
  'byaj',
];

let memoryFallbackStore: GreenDebitRuleStore = {
  accountIds: [],
  normalizedNames: [],
  learnedTokens: [],
  learnedCategories: [],
  updatedAt: new Date(0).toISOString(),
};

export function normalizeAccountRuleName(value: string): string {
  return (value || '')
    .toLowerCase()
    .replace(/::(asset|udhari|working|liability)\b/g, ' ')
    .replace(/[^a-z0-9\u0900-\u097f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractRuleTokens(name: string): string[] {
  const norm = normalizeAccountRuleName(name)
    .replace(/dighikhata/g, 'digikhata')
    .replace(/digi\s+khata/g, 'digikhata')
    .replace(/e\s+mitra/g, 'emitra')
    .replace(/pay\s+point/g, 'paypoint')
    .replace(/mobi\s+safar/g, 'mobisafar')
    .replace(/rapi\s+pay/g, 'rapipay')
    .replace(/use\s+to\s+pay/g, 'usetopay');

  const rawTokens = norm.split(' ').filter((t) => t.length >= 3 && !GENERIC_IGNORE_TOKENS.has(t));
  return Array.from(new Set(rawTokens));
}

function hasLiabilityKeyword(text: string): boolean {
  const lower = (text || '').toLowerCase();
  return LIABILITY_BLOCK_KEYWORDS.some((kw) => lower.includes(kw));
}

export function loadGreenDebitRules(): GreenDebitRuleStore {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<GreenDebitRuleStore>;
        return {
          accountIds: Array.isArray(parsed.accountIds) ? parsed.accountIds : [],
          normalizedNames: Array.isArray(parsed.normalizedNames) ? parsed.normalizedNames : [],
          learnedTokens: Array.isArray(parsed.learnedTokens) ? parsed.learnedTokens : [],
          learnedCategories: Array.isArray(parsed.learnedCategories) ? parsed.learnedCategories : [],
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { ...memoryFallbackStore };
}

export function saveGreenDebitRules(store: GreenDebitRuleStore): GreenDebitRuleStore {
  const next: GreenDebitRuleStore = {
    accountIds: Array.from(new Set(store.accountIds.filter(Boolean))),
    normalizedNames: Array.from(new Set(store.normalizedNames.filter(Boolean))),
    learnedTokens: Array.from(new Set(store.learnedTokens.filter(Boolean))),
    learnedCategories: Array.from(new Set(store.learnedCategories.filter(Boolean))),
    updatedAt: new Date().toISOString(),
  };
  memoryFallbackStore = next;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage errors
  }
  return next;
}

export function clearGreenDebitRulesForTest(): void {
  memoryFallbackStore = {
    accountIds: [],
    normalizedNames: [],
    learnedTokens: [],
    learnedCategories: [],
    updatedAt: new Date(0).toISOString(),
  };
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

/**
 * Learns exact account IDs, normalized names, base categories (Portal/Cash/Bank),
 * and meaningful name patterns whenever the user confirms "Make Green Debit" (Dr.)
 * or marks an Asset account as Debit (Dr.).
 */
export function learnGreenDebitAccounts(
  accounts: Array<Pick<ShopAccount, 'id' | 'name' | 'category'>>
): GreenDebitRuleStore {
  const current = loadGreenDebitRules();
  const ids = new Set(current.accountIds);
  const names = new Set(current.normalizedNames);
  const tokens = new Set(current.learnedTokens);
  const cats = new Set(current.learnedCategories);

  for (const acc of accounts) {
    if (!acc || hasLiabilityKeyword(`${acc.name} ${acc.category}`)) continue;
    const bucket = getAccountBucket(acc);
    if (bucket === 'bucket3') continue;

    if (acc.id) ids.add(acc.id);
    const norm = normalizeAccountRuleName(acc.name);
    if (norm) names.add(norm);

    for (const tk of extractRuleTokens(acc.name)) {
      if (!hasLiabilityKeyword(tk)) {
        tokens.add(tk);
      }
    }

    const baseCat = getBaseCategory(acc.category || '').toLowerCase();
    if (
      baseCat &&
      (baseCat.includes('portal') ||
        baseCat.includes('wallet') ||
        baseCat.includes('cash') ||
        baseCat.includes('bank') ||
        baseCat.includes('fd'))
    ) {
      cats.add(baseCat);
    }
  }

  return saveGreenDebitRules({
    accountIds: Array.from(ids),
    normalizedNames: Array.from(names),
    learnedTokens: Array.from(tokens),
    learnedCategories: Array.from(cats),
    updatedAt: new Date().toISOString(),
  });
}

export function matchesLearnedGreenDebitRule(
  target: {
    id?: string | null;
    name: string;
    category?: string | null;
    bucket?: BucketType;
  },
  store?: GreenDebitRuleStore
): GreenDebitMatchResult {
  const rules = store || loadGreenDebitRules();
  const combinedText = `${target.name || ''} ${target.category || ''}`;
  if (target.bucket === 'bucket3' || hasLiabilityKeyword(combinedText)) {
    return { matched: false, confidence: 'none', reason: null };
  }

  if (target.id && rules.accountIds.includes(target.id)) {
    return {
      matched: true,
      confidence: 'exact_id',
      reason: `Learned Green Debit rule (saved for ${target.name})`,
    };
  }

  const norm = normalizeAccountRuleName(target.name);
  if (norm && rules.normalizedNames.includes(norm)) {
    return {
      matched: true,
      confidence: 'exact_name',
      reason: `Learned Green Debit rule (exact name "${target.name}")`,
    };
  }

  const candidateTokens = extractRuleTokens(target.name);
  const matchedTokens = candidateTokens.filter((tk) => rules.learnedTokens.includes(tk));
  if (matchedTokens.length > 0) {
    return {
      matched: true,
      confidence: 'pattern',
      reason: `Auto-applied Green Debit rule (matched "${matchedTokens[0]}")`,
    };
  }

  const baseCat = getBaseCategory(target.category || '').toLowerCase();
  if (
    baseCat &&
    rules.learnedCategories.length > 0 &&
    rules.learnedCategories.some((cat) => baseCat.includes(cat) || cat.includes(baseCat))
  ) {
    return {
      matched: true,
      confidence: 'pattern',
      reason: `Auto-applied Green Debit rule (${getBaseCategory(target.category || '')} type)`,
    };
  }

  return { matched: false, confidence: 'none', reason: null };
}

export function resolveAmbiguousCreditOrDebitSuggestion(
  account: Pick<ShopAccount, 'id' | 'name' | 'category' | 'balance'> | null | undefined,
  requestedSide?: 'debit' | 'credit',
  store?: GreenDebitRuleStore
): {
  defaultChoice: 'debit' | 'credit';
  learnedMatch: GreenDebitMatchResult;
} {
  if (!account) {
    return {
      defaultChoice: requestedSide || 'debit',
      learnedMatch: { matched: false, confidence: 'none', reason: null },
    };
  }

  const bucket = getAccountBucket(account);
  const learnedMatch = matchesLearnedGreenDebitRule(
    { id: account.id, name: account.name, category: account.category, bucket },
    store
  );

  // If account is an Asset (bucket1) and currently Cr. or matches learned Green Debit rule -> pre-select DEBIT
  if (learnedMatch.matched && bucket !== 'bucket3') {
    return { defaultChoice: 'debit', learnedMatch };
  }
  if (bucket === 'bucket1' && Number(account.balance || 0) > 0.01) {
    return {
      defaultChoice: 'debit',
      learnedMatch: {
        matched: true,
        confidence: 'pattern',
        reason: 'Asset account currently has Cr. balance — Make Green Debit (Dr.) recommended',
      },
    };
  }

  return {
    defaultChoice: requestedSide || (bucket === 'bucket1' ? 'debit' : 'credit'),
    learnedMatch,
  };
}
