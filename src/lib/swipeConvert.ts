import type { ShopAccount, UniversalAccountType } from '../types/hisab';
import {
  getAccountBucket,
  getAccountVisualMeta,
  getBaseCategory,
  getSpecialKhataKind,
  withBucketSuffix,
  withSpecialKhataSuffix,
} from './accounting';

export interface UniversalTypeMeta {
  id: UniversalAccountType;
  label: string;
  shortLabel: string;
  emoji: string;
  hint: string;
  defaultSubCategories: string[];
  pillClass: string;
  activePillClass: string;
  textClass: string;
  badgeClass: string;
}

export const UNIVERSAL_TYPE_OPTIONS: UniversalTypeMeta[] = [
  {
    id: 'bucket1',
    label: '🔵 Shop Assets (Cash / Bank / Portal)',
    shortLabel: 'Shop Assets',
    emoji: '🔵',
    hint: 'Blue Color · 24×7 Apne Assets (Dr.)',
    defaultSubCategories: ['Portal', 'Bank', 'Cash'],
    pillClass: 'border-blue-200 bg-blue-50/60 text-blue-900 hover:bg-blue-100',
    activePillClass: 'border-blue-700 bg-blue-700 text-white shadow-xs',
    textClass: 'text-blue-700',
    badgeClass: 'border-blue-200 bg-blue-50 text-blue-800',
  },
  {
    id: 'bucket2',
    label: '🔴 Udhari (Market / Customer)',
    shortLabel: 'Udhari',
    emoji: '🔴',
    hint: 'Red Color · Bucket 2 Udhari (Dr.)',
    defaultSubCategories: ['Udhari'],
    pillClass: 'border-rose-300 bg-rose-50/70 text-rose-900 hover:bg-rose-100',
    activePillClass: 'border-rose-700 bg-rose-700 text-white shadow-xs',
    textClass: 'text-rose-700',
    badgeClass: 'border-rose-300 bg-rose-50 text-rose-800',
  },
  {
    id: 'bucket3',
    label: '🟢 Financer / Loan / Dena (Cr.)',
    shortLabel: 'Financer / Loan',
    emoji: '🟢',
    hint: 'Green Color · Finance, Loan & Credit Cards (Cr.)',
    defaultSubCategories: ['Loan', 'Credit Card', 'Financer'],
    pillClass: 'border-emerald-300 bg-emerald-50/70 text-emerald-900 hover:bg-emerald-100',
    activePillClass: 'border-emerald-700 bg-emerald-700 text-white shadow-xs',
    textClass: 'text-emerald-700',
    badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  },
  {
    id: 'vyapar',
    label: '🟢 Vyapar Khata (Standalone)',
    shortLabel: 'Vyapar Khata',
    emoji: '🟢',
    hint: 'Green Color · Non-Intrusive Standalone',
    defaultSubCategories: ['Vyapar Khata'],
    pillClass: 'border-emerald-300 bg-emerald-50/70 text-emerald-900 hover:bg-emerald-100',
    activePillClass: 'border-emerald-700 bg-emerald-700 text-white shadow-xs',
    textClass: 'text-emerald-700',
    badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  },
  {
    id: 'kharcha',
    label: '🔴 Kharcha Khata (Standalone)',
    shortLabel: 'Kharcha Khata',
    emoji: '🔴',
    hint: 'Red Color · Non-Intrusive Standalone',
    defaultSubCategories: ['Kharcha Khata'],
    pillClass: 'border-rose-300 bg-rose-50/70 text-rose-900 hover:bg-rose-100',
    activePillClass: 'border-rose-700 bg-rose-700 text-white shadow-xs',
    textClass: 'text-rose-700',
    badgeClass: 'border-rose-300 bg-rose-50 text-rose-800',
  },
  {
    id: 'mal',
    label: '🟡 Mal Khata (Standalone)',
    shortLabel: 'Mal Khata',
    emoji: '🟡',
    hint: 'Yellow Color · Non-Intrusive Standalone',
    defaultSubCategories: ['Mal Khata'],
    pillClass: 'border-amber-300 bg-amber-50/80 text-amber-950 hover:bg-amber-100',
    activePillClass: 'border-amber-600 bg-amber-600 text-white shadow-xs',
    textClass: 'text-amber-700',
    badgeClass: 'border-amber-300 bg-amber-100 text-amber-900',
  },
];

export function getUniversalAccountType(
  account: Pick<ShopAccount, 'category'> & { name?: string }
): UniversalAccountType {
  const special = getSpecialKhataKind(account);
  if (special) return special;
  return getAccountBucket(account);
}

export function getUniversalTypeMeta(type: UniversalAccountType): UniversalTypeMeta {
  return UNIVERSAL_TYPE_OPTIONS.find((t) => t.id === type) || UNIVERSAL_TYPE_OPTIONS[0];
}

export function buildTargetCategoryString(
  targetType: UniversalAccountType,
  subCategory?: string,
  existingCategory?: string
): string {
  const cleanSub = (subCategory || '').trim();
  if (targetType === 'vyapar') {
    return withSpecialKhataSuffix(cleanSub || 'Vyapar Khata', 'vyapar');
  }
  if (targetType === 'kharcha') {
    return withSpecialKhataSuffix(cleanSub || 'Kharcha Khata', 'kharcha');
  }
  if (targetType === 'mal') {
    return withSpecialKhataSuffix(cleanSub || 'Mal Khata', 'mal');
  }
  if (targetType === 'bucket1') {
    const existingBase = existingCategory ? getBaseCategory(existingCategory) : '';
    const safeBase =
      cleanSub ||
      (existingBase &&
      !existingBase.toLowerCase().includes('udhari') &&
      !existingBase.toLowerCase().includes('loan') &&
      !existingBase.toLowerCase().includes('credit card') &&
      !existingBase.toLowerCase().includes('vyapar') &&
      !existingBase.toLowerCase().includes('kharcha') &&
      !existingBase.toLowerCase().includes('mal')
        ? existingBase
        : 'Portal');
    return withBucketSuffix(safeBase, 'bucket1');
  }
  if (targetType === 'bucket2') {
    return withBucketSuffix(cleanSub || 'Udhari', 'bucket2');
  }
  return withBucketSuffix(cleanSub || 'Loan', 'bucket3');
}

export interface FullTypeConversionOutcome {
  account: ShopAccount;
  sourceType: UniversalAccountType;
  targetType: UniversalAccountType;
  targetCategory: string;
  beforeRaw: number;
  afterRaw: number;
  rawDelta: number;
  beforeVisual: ReturnType<typeof getAccountVisualMeta>;
  afterVisual: ReturnType<typeof getAccountVisualMeta>;
}

export function computeFullTypeConversionOutcome(
  account: ShopAccount,
  targetType: UniversalAccountType,
  targetCategory: string,
  alignSignWithTarget: boolean
): FullTypeConversionOutcome {
  const sourceType = getUniversalAccountType(account);
  const beforeRaw = Number(account.balance || 0);
  let afterRaw = beforeRaw;

  if (alignSignWithTarget && Math.abs(beforeRaw) >= 0.01) {
    afterRaw = targetType === 'bucket3' ? Math.abs(beforeRaw) : -Math.abs(beforeRaw);
  }

  const rawDelta = afterRaw - beforeRaw;
  const beforeVisual = getAccountVisualMeta(account);
  const afterVisual = getAccountVisualMeta({
    ...account,
    category: targetCategory,
    balance: afterRaw,
  });

  return {
    account,
    sourceType,
    targetType,
    targetCategory,
    beforeRaw,
    afterRaw,
    rawDelta,
    beforeVisual,
    afterVisual,
  };
}

export interface SwipeAmountOutcome {
  sourceType: UniversalAccountType;
  targetType: UniversalAccountType;
  sourceBeforeRaw: number;
  sourceAfterRaw: number;
  sourceRawDelta: number;
  targetBeforeRaw: number;
  targetAfterRaw: number;
  targetRawDelta: number;
  sourceBeforeVisual: ReturnType<typeof getAccountVisualMeta>;
  sourceAfterVisual: ReturnType<typeof getAccountVisualMeta>;
  targetBeforeVisual: ReturnType<typeof getAccountVisualMeta>;
  targetAfterVisual: ReturnType<typeof getAccountVisualMeta>;
}

export function computeSwipeAmountOutcome(
  sourceAccount: ShopAccount,
  targetAccount: ShopAccount,
  amount: number,
  swipeBehavior: 'move_balance' | 'double_entry_cr_to_dr' = 'move_balance'
): SwipeAmountOutcome {
  const amt = Math.max(0, Number(amount || 0));
  const sourceType = getUniversalAccountType(sourceAccount);
  const targetType = getUniversalAccountType(targetAccount);

  const sourceBeforeRaw = Number(sourceAccount.balance || 0);
  const targetBeforeRaw = Number(targetAccount.balance || 0);

  let sourceRawDelta = 0;
  let targetRawDelta = 0;

  if (amt > 0) {
    if (swipeBehavior === 'double_entry_cr_to_dr') {
      sourceRawDelta = amt;
      targetRawDelta = -amt;
    } else {
      // Move/Convert balance out of Source Type and into Target Type:
      // - bucket3 (Financer/Loan) stores Credit-normal (+raw), so reducing Source = -amt, increasing Target = +amt
      // - bucket1/bucket2/special store Debit-normal (-raw), so reducing Source = +amt, increasing Target = -amt
      sourceRawDelta = sourceType === 'bucket3' ? -amt : amt;
      targetRawDelta = targetType === 'bucket3' ? amt : -amt;
    }
  }

  const sourceAfterRaw = sourceBeforeRaw + sourceRawDelta;
  const targetAfterRaw = targetBeforeRaw + targetRawDelta;

  return {
    sourceType,
    targetType,
    sourceBeforeRaw,
    sourceAfterRaw,
    sourceRawDelta,
    targetBeforeRaw,
    targetAfterRaw,
    targetRawDelta,
    sourceBeforeVisual: getAccountVisualMeta(sourceAccount),
    sourceAfterVisual: getAccountVisualMeta({ ...sourceAccount, balance: sourceAfterRaw }),
    targetBeforeVisual: getAccountVisualMeta(targetAccount),
    targetAfterVisual: getAccountVisualMeta({ ...targetAccount, balance: targetAfterRaw }),
  };
}
