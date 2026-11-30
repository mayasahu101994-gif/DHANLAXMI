import type { PendingAlert, PendingScannerConfirm, ShopAccount, ShopQrScanner } from '../types/hisab';
import { getAccountBucket, getBaseCategory } from './buckets';
import { SHOP_ID, supabase } from './supabase';

const STORAGE_KEY = 'dhanlaxmi_qr_scanners';
export const SCANNER_VAULT_STATUS = 'qr_scanner_vault';
export const SCANNER_VAULT_SOURCE_APP = 'QR_SCANNER_VAULT';

export function sortAccountsForScannerReceive(accounts: ShopAccount[]): ShopAccount[] {
  return [...accounts].sort((a, b) => {
    const rank = (acc: ShopAccount): number => {
      const bucket = getAccountBucket(acc);
      const cat = getBaseCategory(acc.category).toLowerCase();
      if (bucket === 'bucket1' && (cat.includes('portal') || cat.includes('wallet') || cat.includes('upi'))) return 1;
      if (bucket === 'bucket1' && cat.includes('bank')) return 2;
      if (bucket === 'bucket1') return 3;
      if (bucket === 'bucket2') return 4;
      return 5;
    };
    const rDiff = rank(a) - rank(b);
    if (rDiff !== 0) return rDiff;
    return a.name.localeCompare(b.name);
  });
}

export function findDefaultDigikhataAccountId(accounts: ShopAccount[]): string {
  const paypointDigikhata = accounts.find(
    (a) => a.name.toLowerCase().includes('paypoint') && a.name.toLowerCase().includes('digikhata')
  );
  if (paypointDigikhata) return paypointDigikhata.id;

  const exactDigikhata = accounts.find(
    (a) =>
      a.name.toLowerCase().includes('digikhata') ||
      a.name.toLowerCase().includes('dighikhata') ||
      a.name.toLowerCase().includes('digi khata')
  );
  if (exactDigikhata) return exactDigikhata.id;

  const portal = accounts.find((a) => a.category.toLowerCase().includes('portal'));
  return portal?.id || accounts[0]?.id || '';
}

export function findDefaultUpiAccountId(accounts: ShopAccount[]): string {
  const mainUpi = accounts.find((a) => a.name.toLowerCase().includes('upi bank'));
  if (mainUpi) return mainUpi.id;

  const sbiBank = accounts.find((a) => a.name.toLowerCase().includes('sbi bank'));
  if (sbiBank) return sbiBank.id;

  const anyBank = accounts.find((a) => a.category.toLowerCase().includes('bank'));
  return anyBank?.id || accounts[0]?.id || '';
}

export function buildDefaultScanners(accounts: ShopAccount[]): ShopQrScanner[] {
  const digikhataAccId = findDefaultDigikhataAccountId(accounts);
  const upiAccId = findDefaultUpiAccountId(accounts);

  const list: ShopQrScanner[] = [
    {
      id: 'scanner_digikhata',
      label: 'Digikhata Scanner',
      upiId: 'digikhata.dhanlaxmi@okaxis',
      merchantName: 'Dhanlaxmi CSC — Digikhata',
      keywords: ['digikhata', 'dighikhata', 'paypoint', 'vyapar', 'soundbox'],
      linkedAccountId: digikhataAccId,
      createdAt: new Date().toISOString(),
    },
  ];

  if (upiAccId && upiAccId !== digikhataAccId) {
    list.push({
      id: 'scanner_main_upi',
      label: 'Main UPI / PhonePe QR',
      upiId: 'dhanlaxmicsc@ybl',
      merchantName: 'Dhanlaxmi Smart Kendra',
      keywords: ['phonepe', 'gpay', 'google pay', 'paytm', 'bharatpe', 'upi'],
      linkedAccountId: upiAccId,
      createdAt: new Date().toISOString(),
    });
  }

  return list;
}

export function normalizeScannersWithAccounts(
  list: ShopQrScanner[],
  accounts: ShopAccount[]
): ShopQrScanner[] {
  if (accounts.length === 0) return list;
  const validIds = new Set(accounts.map((a) => a.id));
  return list.map((s) => {
    if (validIds.has(s.linkedAccountId)) return s;
    const fallback = s.label.toLowerCase().includes('digikhata')
      ? findDefaultDigikhataAccountId(accounts)
      : findDefaultUpiAccountId(accounts);
    return { ...s, linkedAccountId: fallback };
  });
}

export function loadStoredScanners(accounts: ShopAccount[]): ShopQrScanner[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ShopQrScanner[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return normalizeScannersWithAccounts(parsed, accounts);
      }
    }
  } catch {
    // ignore storage errors
  }
  const defaults = buildDefaultScanners(accounts);
  if (accounts.length > 0) {
    saveStoredScanners(defaults);
  }
  return defaults;
}

export function saveStoredScanners(scanners: ShopQrScanner[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(scanners));
  } catch {
    // ignore storage errors
  }
}

export function parseScannerVaultRow(row: PendingAlert): ShopQrScanner[] | null {
  if (row.status !== SCANNER_VAULT_STATUS && row.source_app !== SCANNER_VAULT_SOURCE_APP) {
    return null;
  }
  try {
    const parsed = JSON.parse(row.raw_text || '[]');
    return Array.isArray(parsed) ? (parsed as ShopQrScanner[]) : null;
  } catch {
    return null;
  }
}

export async function syncScannersToSupabase(scanners: ShopQrScanner[]): Promise<void> {
  const payload = JSON.stringify(scanners);
  const { data: existing } = await supabase
    .from('pending_alerts')
    .select('id')
    .eq('shop_id', SHOP_ID)
    .eq('status', SCANNER_VAULT_STATUS)
    .order('id', { ascending: false })
    .limit(1);

  if (existing && existing.length > 0) {
    const id = (existing[0] as { id: number }).id;
    await supabase
      .from('pending_alerts')
      .update({ raw_text: payload })
      .eq('id', id)
      .eq('shop_id', SHOP_ID);
  } else {
    await supabase.from('pending_alerts').insert({
      shop_id: SHOP_ID,
      source_app: SCANNER_VAULT_SOURCE_APP,
      raw_text: payload,
      detected_type: 'SCANNER_CONFIG',
      detected_amount: 0,
      suggested_from_account: null,
      suggested_to_account: 'scanners_v1',
      status: SCANNER_VAULT_STATUS,
    });
  }
}

export function matchScannerForAlert(
  alert: Pick<PendingAlert, 'source_app' | 'raw_text' | 'detected_type' | 'suggested_from_account' | 'suggested_to_account'>,
  scanners: ShopQrScanner[],
  accounts: ShopAccount[]
): {
  matchedScanner: ShopQrScanner | null;
  flow: 'scanner_credit' | 'upi_debit';
  linkedAccountId: string;
} {
  const combined = `${alert.source_app || ''} ${alert.raw_text || ''}`.toLowerCase();
  const dtype = (alert.detected_type || '').toUpperCase();

  const isOutgoing =
    dtype === 'DEBIT' ||
    combined.includes('debited') ||
    combined.includes('paid to') ||
    combined.includes('sent to') ||
    combined.includes('transferred to') ||
    combined.includes('upi transfer out') ||
    combined.includes('withdrawn') ||
    combined.includes('spent');

  let matchedScanner: ShopQrScanner | null = null;
  for (const sc of scanners) {
    const tokens = [
      sc.label,
      sc.upiId,
      sc.merchantName,
      ...(sc.keywords || []),
    ]
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    if (tokens.some((tok) => combined.includes(tok))) {
      matchedScanner = sc;
      break;
    }
  }

  const fallbackAccId =
    matchedScanner?.linkedAccountId ||
    alert.suggested_to_account ||
    alert.suggested_from_account ||
    findDefaultUpiAccountId(accounts);

  return {
    matchedScanner,
    flow: isOutgoing ? 'upi_debit' : 'scanner_credit',
    linkedAccountId: fallbackAccId,
  };
}

export function buildConfirmFromAlert(
  alert: PendingAlert,
  scanners: ShopQrScanner[],
  accounts: ShopAccount[]
): PendingScannerConfirm {
  const { matchedScanner, flow, linkedAccountId } = matchScannerForAlert(alert, scanners, accounts);

  return {
    id: `alert_confirm_${alert.id}_${Date.now()}`,
    flow,
    scannerId: matchedScanner?.id,
    scannerName:
      matchedScanner?.label ||
      (flow === 'upi_debit' ? 'UPI Transfer (Auto Debit)' : alert.source_app || 'UPI / QR Scanner'),
    linkedAccountId,
    counterpartyAccountId: '',
    itrClass: flow === 'upi_debit' ? 'party_other' : undefined,
    amount: Number(alert.detected_amount || 0),
    fee: 0,
    note: alert.raw_text || `${alert.source_app} ${alert.detected_type}`,
    timestamp: alert.created_at || new Date().toISOString(),
    alertId: alert.id,
    sourceApp: alert.source_app,
    rawText: alert.raw_text,
  };
}
