import type { ShopTransaction, WalkInCustomer } from '../types/hisab';
import { isZeroImpactVerification } from './accounting';

export function buildKycRefTag(
  customer: Pick<WalkInCustomer, 'name' | 'phone' | 'aadhaarLast4'>,
  kycId: string
): string {
  const parts = [customer.name.trim()];
  if (customer.phone?.trim()) parts.push(customer.phone.trim());
  if (customer.aadhaarLast4?.trim()) parts.push(`UID..${customer.aadhaarLast4.trim()}`);
  return `[KYC: ${parts.join(' · ')} | Ref: ${kycId}]`;
}

export function appendKycTagToNote(existingNote: string, kycTag: string): string {
  const cleanNote = (existingNote || '').trim();
  if (!kycTag) return cleanNote;
  if (cleanNote.includes(kycTag)) return cleanNote;
  return cleanNote ? `${cleanNote} ${kycTag}` : kycTag;
}

export interface RecentMatchOptions {
  amount: number;
  windowMinutes?: number;
  accountIds?: string[];
  nowMs?: number;
}

/**
 * Finds recent non-zero-impact transactions matching the exact amount within a short time window
 * so Customer KYC can be attached to an existing entry (AEPS / DMT / Scanner / UPI) instead of double counting.
 */
export function findMatchingRecentTransactions(
  transactions: ShopTransaction[],
  opts: RecentMatchOptions
): ShopTransaction[] {
  const targetAmt = Number(opts.amount || 0);
  if (!Number.isFinite(targetAmt) || targetAmt <= 0) return [];

  const windowMs = (opts.windowMinutes ?? 15) * 60 * 1000;
  const nowMs = opts.nowMs ?? Date.now();
  const preferredSet = new Set((opts.accountIds || []).filter(Boolean));

  const candidates = transactions.filter((tx) => {
    if (isZeroImpactVerification(tx)) return false;
    if (Math.abs(Number(tx.amount || 0) - targetAmt) >= 0.01) return false;
    const txMs = new Date(tx.created_at).getTime();
    if (!Number.isFinite(txMs)) return false;
    const diff = nowMs - txMs;
    return diff >= -60_000 && diff <= windowMs;
  });

  // Sort: account overlap first, then most recent
  return candidates.sort((a, b) => {
    const aHit =
      preferredSet.has(a.from_account_id) || preferredSet.has(a.to_account_id) ? 1 : 0;
    const bHit =
      preferredSet.has(b.from_account_id) || preferredSet.has(b.to_account_id) ? 1 : 0;
    if (bHit !== aHit) return bHit - aHit;
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });
}
