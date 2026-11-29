import type { PendingAlert, PendingScannerConfirm, ShopAccount, ShopQrScanner } from '../types/hisab';

const STORAGE_KEY = 'dhanlaxmi_qr_scanners';

export function findDefaultDigikhataAccountId(accounts: ShopAccount[]): string {
  const paypointDigikhata = accounts.find(
    (a) => a.name.toLowerCase().includes('paypoint') && a.name.toLowerCase().includes('digikhata')
  );
  if (paypointDigikhata) return paypointDigikhata.id;

  const exactDigikhata = accounts.find(
    (a) =>
      a.name.toLowerCase().includes('digikhata') ||
      a.name.toLowerCase().includes('dighikhata')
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

export function loadStoredScanners(accounts: ShopAccount[]): ShopQrScanner[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ShopQrScanner[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        // Ensure linkedAccountId points to a valid live account if accounts have loaded
        if (accounts.length > 0) {
          const validIds = new Set(accounts.map((a) => a.id));
          return parsed.map((s) => {
            if (validIds.has(s.linkedAccountId)) return s;
            const fallback =
              s.label.toLowerCase().includes('digikhata')
                ? findDefaultDigikhataAccountId(accounts)
                : findDefaultUpiAccountId(accounts);
            return { ...s, linkedAccountId: fallback };
          });
        }
        return parsed;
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
