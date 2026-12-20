import type {
  ExpenseCategory,
  ExpenseMember,
  ShopAccount,
  ShopTransaction,
} from '../types/hisab';
import { getSpecialKhataKind } from './buckets';

export const EXPENSE_MEMBERS: readonly ExpenseMember[] = ['Suraj', 'Jagdish', 'Sanjay'];

export function normalizeExpenseMember(raw?: string | null): ExpenseMember | null {
  const lower = String(raw || '').trim().toLowerCase();
  if (!lower) return null;
  if (lower.includes('suraj')) return 'Suraj';
  if (lower.includes('jagdish')) return 'Jagdish';
  if (lower.includes('sanjay')) return 'Sanjay';
  return null;
}

export function buildExpenseTags(category: ExpenseCategory, member: ExpenseMember): string {
  const itrTag = category === 'ghar' ? '[ITR: Ghar Kharch]' : '[ITR: Dukan Kharch]';
  return `${itrTag} [ExpCat:${category}] [ExpMember:${member}]`;
}

export interface ParsedExpenseMeta {
  isExpense: boolean;
  category: ExpenseCategory | null;
  member: ExpenseMember | null;
  cleanNote: string;
}

export function stripStructuredTags(raw?: string | null): string {
  return String(raw || '')
    .replace(/\[Batch:[^\]]+\]/gi, '')
    .replace(/\[CDM-Leg:[^\]]+\]/gi, '')
    .replace(/\[CDM-Owner:[^\]]+\]/gi, '')
    .replace(/\[ExpCat:[^\]]+\]/gi, '')
    .replace(/\[ExpMember:[^\]]+\]/gi, '')
    .replace(/\[ITR:\s*(?:Ghar|Dukan)\s*Kharch\]/gi, '')
    .replace(/\[Direct\s*(?:Debit|Add)\]/gi, '')
    .replace(/\[UPI Transfer Out\]/gi, '')
    .replace(/\[Comm(?:→|->)[^\]]*\]/gi, '')
    .replace(/\[KYC:[^\]]*\]/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function parseExpenseMeta(
  tx: Pick<ShopTransaction, 'note' | 'source' | 'staff'>
): ParsedExpenseMeta {
  const rawNote = String(tx.note || '');
  const lowerNote = rawNote.toLowerCase();
  const lowerSrc = String(tx.source || '').toLowerCase();

  let category: ExpenseCategory | null = null;
  const catMatch = rawNote.match(/\[ExpCat:(ghar|vyapar)\]/i);
  if (catMatch) {
    category = catMatch[1].toLowerCase() === 'ghar' ? 'ghar' : 'vyapar';
  } else if (
    lowerNote.includes('[itr: ghar kharch]') ||
    lowerNote.includes('ghar kharch') ||
    lowerNote.includes('drawings') ||
    lowerSrc.includes('ghar kharch')
  ) {
    category = 'ghar';
  } else if (
    lowerNote.includes('[itr: dukan kharch]') ||
    lowerNote.includes('dukan kharch') ||
    lowerNote.includes('vyapar kharch') ||
    lowerSrc.includes('dukan kharch') ||
    lowerSrc.includes('vyapar kharch')
  ) {
    category = 'vyapar';
  }

  let member: ExpenseMember | null = null;
  const memberMatch = rawNote.match(/\[ExpMember:(Suraj|Jagdish|Sanjay)\]/i);
  if (memberMatch) {
    member = normalizeExpenseMember(memberMatch[1]);
  } else if (category) {
    // Best-effort inference for older untagged expense rows
    member = normalizeExpenseMember(tx.staff) || 'Suraj';
  }

  return {
    isExpense: category !== null,
    category,
    member,
    cleanNote: stripStructuredTags(rawNote),
  };
}

export function generateCdmBatchId(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `CDM-${yy}${mm}${dd}-${hh}${min}${ss}-${rand}`;
}

export function extractBatchTxId(
  tx?: Partial<Pick<ShopTransaction, 'note' | 'batch_tx_id'>> | null
): string | null {
  if (!tx) return null;
  if (tx.batch_tx_id && tx.batch_tx_id.trim()) return tx.batch_tx_id.trim();
  const match = String(tx.note || '').match(/\[Batch:([^\]]+)\]/i);
  return match ? match[1].trim() : null;
}

export function extractCdmLegLabel(note?: string | null): string | null {
  const match = String(note || '').match(/\[CDM-Leg:([^\]]+)\]/i);
  return match ? match[1].trim() : null;
}

export function extractCdmOwner(note?: string | null): ExpenseMember | null {
  const match = String(note || '').match(/\[CDM-Owner:([^\]]+)\]/i);
  return match ? normalizeExpenseMember(match[1]) : null;
}

/**
 * Ensures atomic Undo/Delete across multi-leg batches (such as 3-leg CDM Cash-to-Transfer):
 * If any transaction in `selected` belongs to a `batch_tx_id`, includes all sibling legs.
 */
export function expandBatchTransactions(
  selected: ShopTransaction[],
  allTxs: ShopTransaction[]
): { expanded: ShopTransaction[]; expandedBatchIds: string[] } {
  const batchIds = new Set<string>();
  for (const tx of selected) {
    const bid = extractBatchTxId(tx);
    if (bid) batchIds.add(bid);
  }
  if (batchIds.size === 0) {
    return { expanded: selected, expandedBatchIds: [] };
  }
  const seen = new Set<number>();
  const out: ShopTransaction[] = [];
  for (const tx of allTxs) {
    const bid = extractBatchTxId(tx);
    if (bid && batchIds.has(bid)) {
      if (!seen.has(tx.id)) {
        seen.add(tx.id);
        out.push(tx);
      }
    }
  }
  for (const tx of selected) {
    if (!seen.has(tx.id)) {
      seen.add(tx.id);
      out.push(tx);
    }
  }
  return { expanded: out, expandedBatchIds: Array.from(batchIds) };
}

export function inferOwnerFromAccountName(name?: string | null): ExpenseMember | null {
  return normalizeExpenseMember(name);
}

export function isCdmBankCandidate(acc: ShopAccount): boolean {
  if (getSpecialKhataKind(acc) !== null) return false;
  const cat = String(acc.category || '').toLowerCase();
  const name = String(acc.name || '').toLowerCase();
  if (cat.includes('liability') || cat.includes('loan') || cat.includes('udhari')) return false;
  return (
    cat.includes('bank') ||
    name.includes('bank') ||
    name.includes('cdm') ||
    name.includes('sbi') ||
    name.includes('hdfc') ||
    name.includes('icici') ||
    name.includes('bob') ||
    name.includes('pnb') ||
    name.includes('axis') ||
    name.includes('kotak') ||
    name.includes('au ') ||
    name.includes('upi')
  );
}
