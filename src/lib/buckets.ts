import type { BucketType, ShopAccount, SpecialKhataKind } from '../types/hisab';

export function getBaseCategory(category?: string | null): string {
  return String(category || 'Cash').split('::')[0].trim() || 'Cash';
}

export function getSpecialKhataKind(
  account?: (Partial<Pick<ShopAccount, 'category'>> & { name?: string | null }) | null
): SpecialKhataKind | null {
  if (!account) return null;
  const cat = String(account.category || '').trim();
  const lower = cat.toLowerCase();
  const baseLower = getBaseCategory(cat).toLowerCase();
  const nameLower = String(account.name || '').trim().toLowerCase();

  if (lower.endsWith('::vyapar')) return 'vyapar';
  if (lower.endsWith('::kharcha') || lower.endsWith('::kharch')) return 'kharcha';
  if (lower.endsWith('::mal') || lower.endsWith('::maal')) return 'mal';

  // Explicit category / account name checks without breaking portals like "DigiKhata Vyapar" or "Digi Khata Vyapar"
  const isPortalOrBankLike =
    baseLower.includes('portal') ||
    baseLower.includes('bank') ||
    baseLower.includes('wallet') ||
    baseLower.includes('cash') ||
    baseLower.includes('upi') ||
    baseLower.includes('digikhata') ||
    baseLower.includes('dighikhata') ||
    nameLower.includes('dighikhata') ||
    nameLower.includes('digikhata') ||
    nameLower.includes('digi khata') ||
    nameLower.includes('dighi khata') ||
    nameLower.includes('paypoint') ||
    nameLower.includes('bharatpe') ||
    nameLower.includes('phonepe') ||
    nameLower.includes('paytm') ||
    nameLower.includes('gpay') ||
    nameLower.includes('scanner') ||
    nameLower.includes('qr');

  if (
    baseLower === 'vyapar' ||
    baseLower.includes('vyapar khata') ||
    nameLower.includes('vyapar khata') ||
    (nameLower.includes('vyapar') && !isPortalOrBankLike)
  ) {
    return 'vyapar';
  }

  if (
    baseLower.includes('kharcha') ||
    nameLower.includes('kharcha khata') ||
    (baseLower === 'kharch' || (nameLower.includes('kharch') && !baseLower.includes('udhari')))
  ) {
    return 'kharcha';
  }

  if (
    baseLower === 'mal' ||
    baseLower === 'maal' ||
    baseLower.includes('mal khata') ||
    baseLower.includes('maal khata') ||
    baseLower.includes('stock') ||
    /\b(mal|maal)\s+khata\b/i.test(nameLower)
  ) {
    return 'mal';
  }

  return null;
}

export function getAccountBucket(
  account?: (Partial<Pick<ShopAccount, 'category'>> & { name?: string | null }) | null
): BucketType {
  if (!account) return 'bucket1';
  const cat = String(account.category || '').trim();
  const lower = cat.toLowerCase();
  const nameLower = String(account.name || '').toLowerCase();

  if (lower.endsWith('::liability')) return 'bucket3';
  if (lower.endsWith('::udhari') || lower.endsWith('::working')) return 'bucket2';
  if (lower.endsWith('::asset')) return 'bucket1';

  const specialKind = getSpecialKhataKind(account);
  if (specialKind === 'vyapar') return 'bucket1';
  if (specialKind === 'kharcha' || specialKind === 'mal') return 'bucket2';

  if (
    lower.includes('credit card') ||
    lower.includes('loan') ||
    lower.includes('financer') ||
    lower.includes('liability') ||
    lower.includes('emi') ||
    nameLower.includes('loan') ||
    nameLower.includes('credit card') ||
    nameLower.includes('financer')
  ) {
    return 'bucket3';
  }

  if (
    lower.includes('udhari') ||
    lower.includes('kharch') ||
    lower.includes('maal') ||
    lower.includes('expense') ||
    lower.includes('stock')
  ) {
    return 'bucket2';
  }

  return 'bucket1';
}

export function withBucketSuffix(category: string, targetBucket: BucketType): string {
  const base = getBaseCategory(category) || 'Cash';
  if (targetBucket === 'bucket1') return `${base}::asset`;
  if (targetBucket === 'bucket2') return `${base}::udhari`;
  return `${base}::liability`;
}

export function withSpecialKhataSuffix(category: string, kind: SpecialKhataKind): string {
  const base = getBaseCategory(category) || (kind === 'vyapar' ? 'Vyapar Khata' : kind === 'kharcha' ? 'Kharcha Khata' : 'Mal Khata');
  return `${base}::${kind}`;
}

/**
 * Returns the effective signed balance within the account's assigned bucket:
 * - Bucket 1 (Apne Assets) & Bucket 2 (Udhari): Debit-normal (-raw)
 * - Bucket 3 (Financer, Loans & Credit Cards): Credit-normal (+raw)
 * - Special Khatas (Vyapar, Kharcha, Mal): Non-intrusive standalone signed value (-raw)
 */
export function getEffectiveBucketBalance(
  account?: (Partial<Pick<ShopAccount, 'balance' | 'category'>> & { name?: string | null }) | null
): number {
  if (!account) return 0;
  const rawNum = Number(account.balance ?? 0);
  const raw = Number.isFinite(rawNum) ? rawNum : 0;
  const specialKind = getSpecialKhataKind(account);
  if (specialKind) {
    return -raw;
  }
  const bucket = getAccountBucket(account);
  if (bucket === 'bucket3') {
    return raw;
  }
  return -raw;
}

export type VyaparSubKind = 'aeps_dmt' | 'photocopy_other';

export function getVyaparSubKind(
  account?: (Partial<Pick<ShopAccount, 'category'>> & { name?: string | null }) | null
): VyaparSubKind | null {
  if (!account || getSpecialKhataKind(account) !== 'vyapar') return null;
  const nameLower = String(account.name || '').trim().toLowerCase();
  const baseLower = getBaseCategory(account.category).toLowerCase();
  if (
    nameLower.includes('photocopy') ||
    nameLower.includes('stationery') ||
    nameLower.includes('other') ||
    nameLower.includes('evening') ||
    baseLower.includes('photocopy')
  ) {
    return 'photocopy_other';
  }
  return 'aeps_dmt';
}

export function findVyaparAepsAccount(accounts: ShopAccount[]): ShopAccount | null {
  const list = Array.isArray(accounts) ? accounts : [];
  const exactSplit = list.find(
    (a) =>
      getSpecialKhataKind(a) === 'vyapar' &&
      a.name.trim().toLowerCase() === 'vyapar: aeps & money transfer'
  );
  if (exactSplit) return exactSplit;
  const exactLegacy = list.find(
    (a) => getSpecialKhataKind(a) === 'vyapar' && a.name.trim().toLowerCase() === 'vyapar'
  );
  if (exactLegacy) return exactLegacy;
  const anyAeps = list.find((a) => getVyaparSubKind(a) === 'aeps_dmt');
  if (anyAeps) return anyAeps;
  return null;
}

export function findVyaparPhotocopyAccount(accounts: ShopAccount[]): ShopAccount | null {
  const list = Array.isArray(accounts) ? accounts : [];
  const exactSplit = list.find(
    (a) =>
      getSpecialKhataKind(a) === 'vyapar' &&
      a.name.trim().toLowerCase() === 'vyapar: photocopy & other'
  );
  if (exactSplit) return exactSplit;
  const anyPhoto = list.find((a) => getVyaparSubKind(a) === 'photocopy_other');
  if (anyPhoto) return anyPhoto;
  return null;
}

export function findVyaparAccount(accounts: ShopAccount[]): ShopAccount | null {
  return findVyaparAepsAccount(accounts) || findVyaparPhotocopyAccount(accounts) || null;
}

export function computeBucketTotals(accounts: ShopAccount[]) {
  let totalAssets = 0;
  let bucket1CrTotal = 0;
  let bucket1CrCount = 0;
  let workingReceivableAndStockTotal = 0;
  let totalLiabilities = 0;

  let b1Count = 0;
  let b2Count = 0;
  let b3Count = 0;

  let cashTotal = 0;
  let bankTotal = 0;
  let portalTotal = 0;
  let cashCrTotal = 0;
  let bankCrTotal = 0;
  let portalCrTotal = 0;
  let cardsTotal = 0;
  let loansTotal = 0;

  let vyaparKhataTotal = 0;
  let vyaparAepsTotal = 0;
  let vyaparPhotocopyTotal = 0;
  let vyaparCount = 0;
  let kharchaKhataTotal = 0;
  let kharchaCount = 0;
  let malKhataTotal = 0;
  let malCount = 0;

  for (const acc of Array.isArray(accounts) ? accounts : []) {
    if (!acc) continue;
    const specialKind = getSpecialKhataKind(acc);
    const balNum = Number(acc.balance ?? 0);
    const safeBal = Number.isFinite(balNum) ? balNum : 0;
    if (specialKind) {
      const effectiveSpecial = getEffectiveBucketBalance(acc);
      if (specialKind === 'vyapar') {
        vyaparCount++;
        const vVal = Math.abs(safeBal) > 0.005 ? effectiveSpecial : 0;
        vyaparKhataTotal += vVal;
        if (getVyaparSubKind(acc) === 'photocopy_other') {
          vyaparPhotocopyTotal += vVal;
        } else {
          vyaparAepsTotal += vVal;
        }
        // Vyapar updates directly inside 24x7 Apne Assets (bucket1)
      } else if (specialKind === 'kharcha') {
        kharchaCount++;
        kharchaKhataTotal += Math.abs(safeBal);
        continue;
      } else if (specialKind === 'mal') {
        malCount++;
        malKhataTotal += Math.abs(safeBal);
        continue;
      }
    }

    const bucket = getAccountBucket(acc);
    const effective = getEffectiveBucketBalance(acc);
    const baseLower = getBaseCategory(acc.category).toLowerCase();
    const accNameLower = String(acc.name || '').toLowerCase();

    if (bucket === 'bucket1') {
      b1Count++;
      const pos = Math.max(0, effective);
      const negCr = effective < -0.005 ? Math.abs(effective) : 0;
      totalAssets += pos;
      if (negCr > 0) {
        bucket1CrCount++;
        bucket1CrTotal += negCr;
      }
      if (specialKind === 'vyapar') {
        // Vyapar updates directly inside 24x7 Apne Assets (totalAssets / b1Count) without conflating physical Cash
      } else if (baseLower.includes('bank')) {
        bankTotal += pos;
        bankCrTotal += negCr;
      } else if (baseLower.includes('portal')) {
        portalTotal += pos;
        portalCrTotal += negCr;
      } else {
        cashTotal += pos;
        cashCrTotal += negCr;
      }
    } else if (bucket === 'bucket2') {
      b2Count++;
      workingReceivableAndStockTotal += effective;
    } else {
      b3Count++;
      totalLiabilities += effective;
      if (baseLower.includes('credit card') || accNameLower.includes('card') || accNameLower.includes('bharat pay')) {
        cardsTotal += effective;
      } else {
        loansTotal += effective;
      }
    }
  }

  const netShuddhHisab = totalAssets + workingReceivableAndStockTotal - totalLiabilities;
  const netBucket1Assets = totalAssets - bucket1CrTotal;

  return {
    totalAssets,
    bucket1CrTotal,
    bucket1CrCount,
    netBucket1Assets,
    workingReceivableAndStockTotal,
    totalLiabilities,
    bucket1Assets: totalAssets,
    bucket2Udhari: workingReceivableAndStockTotal,
    bucket3Liabilities: totalLiabilities,
    netShuddhHisab,
    b1Count,
    b2Count,
    b3Count,
    cashTotal,
    bankTotal,
    portalTotal,
    cashCrTotal,
    bankCrTotal,
    portalCrTotal,
    cardsTotal,
    loansTotal,
    vyaparKhataTotal,
    vyaparAepsTotal,
    vyaparPhotocopyTotal,
    vyaparCount,
    kharchaKhataTotal,
    kharchaCount,
    malKhataTotal,
    malCount,
  };
}
