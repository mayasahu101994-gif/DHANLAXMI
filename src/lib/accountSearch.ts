import type { ShopAccount, WalkInCustomer } from '../types/hisab';
import { getAccountBucket, getBaseCategory, getSpecialKhataKind } from './buckets';
import { extractMobileDigits } from './accountMetaVault';
import { hasDevanagari, transliterateDevanagariToLatin } from './khatabookReconcile';

export function getAccountTypeSearchKeywords(acc?: ShopAccount | null): string {
  if (!acc) return '';
  const base = getBaseCategory(acc.category);
  const special = getSpecialKhataKind(acc);
  const bucket = getAccountBucket(acc);

  if (special === 'vyapar') {
    return `${base} vyapar khata green non-intrusive standalone`;
  }
  if (special === 'kharcha') {
    return `${base} kharcha khata kharch expense red non-intrusive standalone`;
  }
  if (special === 'mal') {
    return `${base} mal maal khata stock yellow non-intrusive standalone`;
  }
  if (bucket === 'bucket1') {
    return `${base} asset assets apne assets 24x7 blue cash bank portal wallet`;
  }
  if (bucket === 'bucket2') {
    return `${base} udhari udhar customer grahak market red len-den`;
  }
  return `${base} finance loan dena credit card financer liability green`;
}

export function resolveAccountEffectiveMobile(
  acc?: ShopAccount | null,
  accountMobiles: Record<string, string> = {},
  walkInCustomers: WalkInCustomer[] = []
): string {
  if (!acc) return '';
  const id = String(acc.id || '');
  const direct = String((id ? accountMobiles?.[id] : '') ?? acc.mobile ?? '').trim();
  if (direct) return direct;

  const safeKycs = Array.isArray(walkInCustomers) ? walkInCustomers : [];
  if (id) {
    const linkedByAccId = safeKycs.find(
      (c) => c && c.accountId === id && String(c.phone || '').trim()
    );
    if (linkedByAccId?.phone) return String(linkedByAccId.phone).trim();
  }

  const accLower = String(acc.name || '').trim().toLowerCase();
  if (accLower) {
    const exactNameKyc = safeKycs.find(
      (c) => c && String(c.name || '').trim().toLowerCase() === accLower && String(c.phone || '').trim()
    );
    if (exactNameKyc?.phone) return String(exactNameKyc.phone).trim();
  }

  return '';
}

export function matchesAccountMultiFieldQuery(
  acc?: ShopAccount | null,
  rawQuery?: string | null,
  accountMobiles: Record<string, string> = {},
  walkInCustomers: WalkInCustomer[] = []
): boolean {
  if (!acc) return false;
  const q = String(rawQuery || '').trim();
  if (!q) return true;

  const qLower = q.toLowerCase();
  const qLatin = hasDevanagari(q) ? transliterateDevanagariToLatin(q).toLowerCase() : qLower;
  const qDigits = extractMobileDigits(q);
  const rawDigitsOnly = q.replace(/\D/g, '');

  // 1. Account / Party / Customer Name
  const safeName = String(acc.name || acc.id || '');
  const accNameLower = safeName.toLowerCase();
  const accNameLatin = hasDevanagari(safeName)
    ? transliterateDevanagariToLatin(safeName).toLowerCase()
    : accNameLower;
  if (accNameLower.includes(qLower) || (qLatin && accNameLatin.includes(qLatin))) {
    return true;
  }

  // Linked KYC customer name on this account
  const safeKycs = Array.isArray(walkInCustomers) ? walkInCustomers : [];
  const linkedKycs = safeKycs.filter((c) => c && c.accountId === acc.id);
  for (const kyc of linkedKycs) {
    if (kyc.name && String(kyc.name).toLowerCase().includes(qLower)) {
      return true;
    }
  }

  // 2. Mobile Number (ignoring spaces, dashes, +91 prefix)
  const effectiveMobile = resolveAccountEffectiveMobile(acc, accountMobiles, safeKycs);
  const candidateMobiles = [
    effectiveMobile,
    ...linkedKycs.map((k) => String(k.phone || '')),
  ].filter(Boolean);

  for (const mob of candidateMobiles) {
    if (mob.toLowerCase().includes(qLower)) return true;
    const mobDigits = extractMobileDigits(mob);
    const mobRawDigits = mob.replace(/\D/g, '');
    if (qDigits.length > 0 && (mobDigits.includes(qDigits) || mobRawDigits.includes(qDigits))) {
      return true;
    }
    if (
      rawDigitsOnly.length > 0 &&
      (mobDigits.includes(rawDigitsOnly) || mobRawDigits.includes(rawDigitsOnly))
    ) {
      return true;
    }
  }

  // 3. Account Type / Category / Bucket keywords
  const typeText = `${String(acc.category || '')} ${getAccountTypeSearchKeywords(acc)} ${String(
    acc.id || ''
  )}`.toLowerCase();
  const tokens = qLower.split(/\s+/).filter(Boolean);
  if (typeText.includes(qLower)) return true;
  if (tokens.length > 1 && tokens.every((tok) => `${accNameLower} ${typeText}`.includes(tok))) {
    return true;
  }

  return false;
}
