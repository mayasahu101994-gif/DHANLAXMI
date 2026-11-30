import type {
  PostEntryPendingPrimary,
  PostEntrySectionChoice,
  ShopAccount,
} from '../types/hisab';
import {
  formatRawBalance,
  getAccountBucket,
  getAccountVisualMeta,
  getSpecialKhataKind,
} from './accounting';

export interface AccountDeltaPreview {
  accountId: string;
  accountName: string;
  beforeRaw: number;
  afterRaw: number;
  rawDelta: number;
  beforeLabel: string;
  afterLabel: string;
  textClass: string;
  badgeText: string;
  badgeClass: string;
  isNonIntrusive: boolean;
}

export function previewPendingPrimaryChanges(
  pending: PostEntryPendingPrimary | undefined,
  accounts: ShopAccount[]
): AccountDeltaPreview[] {
  if (!pending || pending.amount <= 0) return [];
  const amt = Number(pending.amount);
  const fee = Number(pending.fee || 0);
  const deltaById: Record<string, number> = {};

  if (pending.mode === 'aeps') {
    deltaById[pending.fromAccountId] = (deltaById[pending.fromAccountId] || 0) + (amt - fee);
    deltaById[pending.toAccountId] = (deltaById[pending.toAccountId] || 0) - amt;
  } else if (pending.mode === 'dmt') {
    deltaById[pending.fromAccountId] = (deltaById[pending.fromAccountId] || 0) + amt;
    deltaById[pending.toAccountId] = (deltaById[pending.toAccountId] || 0) - (amt + fee);
  } else if (pending.mode === 'debit') {
    deltaById[pending.fromAccountId] = (deltaById[pending.fromAccountId] || 0) - amt;
  } else if (pending.mode === 'credit') {
    deltaById[pending.fromAccountId] = (deltaById[pending.fromAccountId] || 0) + amt;
  } else {
    deltaById[pending.fromAccountId] = (deltaById[pending.fromAccountId] || 0) + amt;
    deltaById[pending.toAccountId] = (deltaById[pending.toAccountId] || 0) - amt;
  }

  const out: AccountDeltaPreview[] = [];
  for (const [accId, rawDelta] of Object.entries(deltaById)) {
    const acc = accounts.find((a) => a.id === accId);
    if (!acc) continue;
    const beforeRaw = Number(acc.balance || 0);
    const afterRaw = beforeRaw + rawDelta;
    const afterVis = getAccountVisualMeta({ ...acc, balance: afterRaw });
    out.push({
      accountId: acc.id,
      accountName: acc.name,
      beforeRaw,
      afterRaw,
      rawDelta,
      beforeLabel: formatRawBalance(beforeRaw),
      afterLabel: formatRawBalance(afterRaw),
      textClass: afterVis.textClass,
      badgeText: afterVis.badgeText,
      badgeClass: afterVis.badgeClass,
      isNonIntrusive: getSpecialKhataKind(acc) !== null,
    });
  }
  return out;
}

export function computeSectionUpdateDelta(params: {
  sectionChoice: PostEntrySectionChoice;
  sectionOperation: 'add' | 'minus';
  amount: number;
  targetAccount: Pick<ShopAccount, 'id' | 'name' | 'category' | 'balance'> | null;
  vyaparKind?: 'vyapar' | 'kharcha';
  fallbackAccountName?: string;
  pendingPrimaryDeltaOffset?: number;
}): AccountDeltaPreview | null {
  const {
    sectionChoice,
    sectionOperation,
    amount,
    targetAccount,
    vyaparKind = 'kharcha',
    fallbackAccountName = 'New Account',
    pendingPrimaryDeltaOffset = 0,
  } = params;

  if (sectionChoice === 'skip' || amount <= 0) return null;

  let rawDelta = 0;
  if (sectionChoice === 'loan') {
    // Bucket 3 (Green Finance / Loan / Dena): Cr. (+raw) increases loan owed; Dr. (-raw) reduces loan owed
    rawDelta = sectionOperation === 'add' ? amount : -amount;
  } else {
    // Assets (Bucket 1 Dr.), Udhari (Bucket 2 Dr.), Vyapar Khata / Kharcha Khata (Dr.):
    // 'add' increases Dr. balance (-amount), 'minus' decreases/credits (+amount)
    rawDelta = sectionOperation === 'add' ? -amount : amount;
  }

  const syntheticCategory =
    sectionChoice === 'assets'
      ? 'Cash::asset'
      : sectionChoice === 'udhari'
      ? 'Udhari::udhari'
      : sectionChoice === 'loan'
      ? 'Loan::liability'
      : vyaparKind === 'vyapar'
      ? 'Vyapar Khata::vyapar'
      : 'Kharcha Khata::kharcha';

  const accForMeta: Pick<ShopAccount, 'name' | 'category' | 'balance'> = targetAccount
    ? {
        name: targetAccount.name,
        category: targetAccount.category,
        balance: Number(targetAccount.balance || 0) + pendingPrimaryDeltaOffset,
      }
    : {
        name: fallbackAccountName,
        category: syntheticCategory,
        balance: 0,
      };

  const beforeRaw = Number(accForMeta.balance || 0);
  const afterRaw = beforeRaw + rawDelta;
  const afterVis = getAccountVisualMeta({ ...accForMeta, balance: afterRaw });
  const isNonIntrusive =
    sectionChoice === 'vyapar_kharch' || getSpecialKhataKind(accForMeta) !== null;

  return {
    accountId: targetAccount?.id || '__create_new__',
    accountName: accForMeta.name,
    beforeRaw,
    afterRaw,
    rawDelta,
    beforeLabel: formatRawBalance(beforeRaw),
    afterLabel: formatRawBalance(afterRaw),
    textClass: afterVis.textClass,
    badgeText: afterVis.badgeText,
    badgeClass: afterVis.badgeClass,
    isNonIntrusive,
  };
}

export function suggestDefaultOperationForSection(
  sectionChoice: PostEntrySectionChoice,
  direction: 'outgoing' | 'incoming' | 'transfer',
  targetAccount?: Pick<ShopAccount, 'category' | 'name'> | null
): 'add' | 'minus' {
  if (sectionChoice === 'assets') {
    return direction === 'incoming' ? 'add' : 'minus';
  }
  if (sectionChoice === 'udhari') {
    return direction === 'incoming' ? 'minus' : 'add';
  }
  if (sectionChoice === 'loan') {
    // If outgoing payment ("loan diya / chuka diya"), reduce Loan ('minus' = -amt Dr.); if incoming ("loan liya"), add Loan ('add' = +amt Cr.)
    return direction === 'incoming' ? 'add' : 'minus';
  }
  if (sectionChoice === 'vyapar_kharch') {
    if (targetAccount && getSpecialKhataKind(targetAccount) === 'vyapar') {
      return direction === 'outgoing' ? 'minus' : 'add';
    }
    return 'add';
  }
  if (targetAccount && getAccountBucket(targetAccount) === 'bucket3') {
    return direction === 'incoming' ? 'add' : 'minus';
  }
  return 'add';
}
