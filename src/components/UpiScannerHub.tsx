import React, { useMemo, useRef, useState } from 'react';
import {
  QrCode,
  Plus,
  Pencil,
  Trash2,
  Upload,
  Image as ImageIcon,
  ArrowDownLeft,
  ArrowUpRight,
  ExternalLink,
  Check,
  X,
  Loader2,
  Maximize2,
  Smartphone,
  Wallet,
  Copy,
  CheckCircle2,
  Camera,
} from 'lucide-react';
import type {
  GovDocType,
  ItrClass,
  PendingScannerConfirm,
  ShopAccount,
  ShopQrScanner,
} from '../types/hisab';
import { DigitalSignaturePad } from './DigitalSignaturePad';
import { GovDocPicker } from './GovDocPicker';
import {
  findVyaparAccount,
  formatINR,
  formatRawBalance,
  getAccountBucket,
  getAccountVisualMeta,
  getBaseCategory,
  getDisplayBalance,
  getSpecialKhataKind,
} from '../lib/accounting';
import { compressImageTo150KB } from '../lib/exportUtils';
import { callGeminiExtract } from '../lib/geminiClient';
import { sortAccountsForScannerReceive } from '../lib/scanners';

interface UpiScannerHubProps {
  accounts: ShopAccount[];
  scanners: ShopQrScanner[];
  initialSubTab?: 'scanners' | 'pay';
  onSaveScanners: (next: ShopQrScanner[]) => void;
  onTriggerConfirm: (confirmData: PendingScannerConfirm) => void;
  onOpenBulkPortals?: () => void;
}

const SCANNER_TEMPLATES = [
  {
    label: 'Digikhata Scanner',
    upiId: 'digikhata.dhanlaxmi@okaxis',
    merchantName: 'Dhanlaxmi CSC — Digikhata',
    keywords: 'digikhata, dighikhata, paypoint, soundbox',
    accKeywords: ['paypoint', 'digikhata', 'dighikhata'],
  },
  {
    label: 'PhonePe QR',
    upiId: 'dhanlaxmi@ybl',
    merchantName: 'Dhanlaxmi Shop PhonePe',
    keywords: 'phonepe, ybl, soundbox',
    accKeywords: ['upi bank', 'paypoint'],
  },
  {
    label: 'Google Pay QR',
    upiId: 'dhanlaxmi@okicici',
    merchantName: 'Dhanlaxmi Shop GPay',
    keywords: 'gpay, google pay, okicici, okaxis, oksbi',
    accKeywords: ['upi bank', 'sbi bank'],
  },
  {
    label: 'Paytm QR',
    upiId: 'dhanlaxmi@paytm',
    merchantName: 'Dhanlaxmi Shop Paytm',
    keywords: 'paytm, ptsbi, ptyes',
    accKeywords: ['upi bank', 'paypoint'],
  },
  {
    label: 'SBI Bank UPI',
    upiId: 'dhanlaxmicsc@sbi',
    merchantName: 'Dhanlaxmi SBI Sewa Kendra',
    keywords: 'sbi, yono, bhim sbi',
    accKeywords: ['sbi bank', 'sbi'],
  },
  {
    label: 'Custom Scanner',
    upiId: '',
    merchantName: '',
    keywords: '',
    accKeywords: ['cash galla', 'upi'],
  },
];

type PayPurpose =
  | 'party_udhari'
  | 'money_transfer'
  | 'dukan_kharch'
  | 'supplier_payment'
  | 'self_transfer'
  | 'ghar_kharch';

const PURPOSE_META: Record<PayPurpose, { label: string; itrClass: ItrClass }> = {
  party_udhari: { label: 'Party Udhari', itrClass: 'party_other' },
  money_transfer: { label: 'Money Transfer', itrClass: 'party_other' },
  dukan_kharch: { label: 'Dukan Kharch (ITR)', itrClass: 'dukan_kharch' },
  supplier_payment: { label: 'Supplier Payment', itrClass: 'party_other' },
  self_transfer: { label: 'Self Transfer (Khata)', itrClass: 'party_other' },
  ghar_kharch: { label: 'Ghar Kharch (Drawings)', itrClass: 'ghar_kharch' },
};

const QUICK_AMOUNTS = [100, 500, 1000, 2000, 5000];

export const UpiScannerHub: React.FC<UpiScannerHubProps> = ({
  accounts,
  scanners,
  initialSubTab = 'scanners',
  onSaveScanners,
  onTriggerConfirm,
  onOpenBulkPortals,
}) => {
  const [subTab, setSubTab] = useState<'scanners' | 'pay'>(initialSubTab);

  React.useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  // --- Scanner Manager State ---
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [upiId, setUpiId] = useState('');
  const [merchantName, setMerchantName] = useState('');
  const [keywordsText, setKeywordsText] = useState('');
  const [linkedAccountId, setLinkedAccountId] = useState('');
  const [qrImageDataUrl, setQrImageDataUrl] = useState('');
  const [uploadError, setUploadError] = useState('');

  const [receiveAmtById, setReceiveAmtById] = useState<Record<string, string>>({});
  const [receiveNoteById, setReceiveNoteById] = useState<Record<string, string>>({});
  const [receiveCreditToById, setReceiveCreditToById] = useState<Record<string, string>>({});
  const [deductGallaById, setDeductGallaById] = useState<Record<string, boolean>>({});
  const [receiveCustOpenById, setReceiveCustOpenById] = useState<Record<string, boolean>>({});
  const [receiveCustNameById, setReceiveCustNameById] = useState<Record<string, string>>({});
  const [receiveCustPhoneById, setReceiveCustPhoneById] = useState<Record<string, string>>({});
  const [receiveCustIdRefById, setReceiveCustIdRefById] = useState<Record<string, string>>({});
  const [receiveCustPhotoById, setReceiveCustPhotoById] = useState<Record<string, string>>({});
  const [receiveDepositorById, setReceiveDepositorById] = useState<Record<string, string>>({});
  const [receiveRequesterById, setReceiveRequesterById] = useState<Record<string, string>>({});
  const [receiveTransferReceiverById, setReceiveTransferReceiverById] = useState<Record<string, string>>({});
  const [receiveCashReceiverById, setReceiveCashReceiverById] = useState<Record<string, string>>({});
  const [receiveCashGiverById, setReceiveCashGiverById] = useState<Record<string, string>>({});
  const [receiveDocPhotoById, setReceiveDocPhotoById] = useState<Record<string, string>>({});
  const [receiveGovDocTypeById, setReceiveGovDocTypeById] = useState<Record<string, GovDocType>>({});
  const [receiveGovDocLabelById, setReceiveGovDocLabelById] = useState<Record<string, string>>({});
  const [receiveSignatureById, setReceiveSignatureById] = useState<Record<string, string>>({});
  const [receiveProofOpenById, setReceiveProofOpenById] = useState<Record<string, boolean>>({});
  const [scannerPhotoTargetId, setScannerPhotoTargetId] = useState<string | null>(null);
  const scannerCustPhotoInputRef = useRef<HTMLInputElement>(null);
  const [displayQrScanner, setDisplayQrScanner] = useState<ShopQrScanner | null>(null);
  const qrFileInputRef = useRef<HTMLInputElement>(null);
  const scannersSectionRef = useRef<HTMLDivElement>(null);
  const formSectionRef = useRef<HTMLFormElement>(null);
  const paySectionRef = useRef<HTMLFormElement>(null);

  const cashGallaAcc = useMemo(
    () =>
      accounts.find((a) => a.name.toLowerCase().includes('cash galla')) ||
      accounts.find(
        (a) => a.name.toLowerCase().includes('galla') && getAccountBucket(a) === 'bucket1'
      ) ||
      accounts.find((a) => getBaseCategory(a.category).toLowerCase() === 'cash') ||
      null,
    [accounts]
  );

  const mainUpiBankAcc = useMemo(
    () =>
      accounts.find((a) => a.name.toLowerCase().includes('main upi')) ||
      accounts.find((a) => a.name.toLowerCase().includes('upi bank')) ||
      accounts.find((a) => a.name.toLowerCase().includes('sbi bank')) ||
      null,
    [accounts]
  );

  // List ALL active shop accounts, portals, wallets, and banks as "Credit To" destinations
  const creditToDestinations = useMemo(
    () => sortAccountsForScannerReceive(accounts),
    [accounts]
  );

  const vyaparAcc = useMemo(() => findVyaparAccount(accounts), [accounts]);

  // --- PhonePe / GPay Style UPI Transfer / Pay State ---
  const payAccounts = useMemo(
    () =>
      accounts.filter((a) => {
        const b = getAccountBucket(a);
        const cat = getBaseCategory(a.category).toLowerCase();
        const isVyapar = getSpecialKhataKind(a) === 'vyapar';
        return b === 'bucket1' && (cat === 'bank' || cat === 'portal' || cat === 'cash' || isVyapar);
      }),
    [accounts]
  );

  const defaultPayFromId = useMemo(
    () =>
      accounts.find((a) => a.name.toLowerCase().includes('upi bank'))?.id ||
      accounts.find((a) => a.name.toLowerCase().includes('sbi bank'))?.id ||
      payAccounts[0]?.id ||
      accounts[0]?.id ||
      '',
    [accounts, payAccounts]
  );

  const [payFromAccId, setPayFromAccId] = useState('');
  const [receiverKhataId, setReceiverKhataId] = useState('');
  const [receiverManualExternal, setReceiverManualExternal] = useState(false);
  const [receiverUpiOrPhone, setReceiverUpiOrPhone] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payCommission, setPayCommission] = useState('');
  const [includeCommInGalla, setIncludeCommInGalla] = useState(true);
  const [includeCommInVyapar, setIncludeCommInVyapar] = useState(true);
  const [payPurpose, setPayPurpose] = useState<PayPurpose>('party_udhari');
  const [payNote, setPayNote] = useState('');
  const [payCustIdRef, setPayCustIdRef] = useState('');
  const [payCustPhoto, setPayCustPhoto] = useState('');
  const [payDepositor, setPayDepositor] = useState('');
  const [payRequester, setPayRequester] = useState('');
  const [payTransferReceiver, setPayTransferReceiver] = useState('');
  const [payCashReceiver, setPayCashReceiver] = useState('');
  const [payCashGiver, setPayCashGiver] = useState('');
  const [payDocPhoto, setPayDocPhoto] = useState('');
  const [payGovDocType, setPayGovDocType] = useState<GovDocType>('aadhaar');
  const [payGovDocLabel, setPayGovDocLabel] = useState('');
  const [paySignature, setPaySignature] = useState('');
  const [payProofOpen, setPayProofOpen] = useState(false);
  const payCustPhotoRef = useRef<HTMLInputElement>(null);
  const [scanningReceiverQr, setScanningReceiverQr] = useState(false);
  const [payError, setPayError] = useState('');
  const [upiNotice, setUpiNotice] = useState<{ text: string; deepLink: string; copied?: boolean } | null>(null);
  const receiverQrInputRef = useRef<HTMLInputElement>(null);

  const effectivePayFrom = payFromAccId || defaultPayFromId;
  const effectivePayFromAcc = accounts.find((a) => a.id === effectivePayFrom);

  // Auto-preselect Cash Galla when an outgoing transfer amount is entered (unless manually set to external)
  React.useEffect(() => {
    const amt = Number(payAmount || 0);
    if (
      amt > 0 &&
      !receiverKhataId &&
      !receiverManualExternal &&
      !receiverUpiOrPhone.trim() &&
      cashGallaAcc &&
      cashGallaAcc.id !== effectivePayFrom
    ) {
      setReceiverKhataId(cashGallaAcc.id);
    }
  }, [payAmount, receiverKhataId, receiverManualExternal, receiverUpiOrPhone, cashGallaAcc, effectivePayFrom]);

  const linkedScannersSummary = useMemo(() => {
    const uniqueIds = new Set(scanners.map((s) => s.linkedAccountId).filter(Boolean));
    let netEffective = 0;
    let drCount = 0;
    let crCount = 0;
    for (const id of uniqueIds) {
      const acc = accounts.find((a) => a.id === id);
      if (acc) {
        const d = getDisplayBalance(acc);
        netEffective += -d.raw;
        if (d.side === 'Dr.') drCount++;
        else if (d.side === 'Cr.') crCount++;
      }
    }
    const isSettled = Math.abs(netEffective) < 0.01;
    const isCrNet = netEffective < -0.01;
    return { netEffective, drCount, crCount, isSettled, isCrNet };
  }, [scanners, accounts]);

  const findAccountByKw = (kws: string[]) => {
    const match = accounts.find((a) =>
      kws.some((k) => a.name.toLowerCase().includes(k.toLowerCase()))
    );
    return match?.id || accounts[0]?.id || '';
  };

  const switchSubTab = (next: 'scanners' | 'pay') => {
    setSubTab(next);
    requestAnimationFrame(() => {
      const target = next === 'pay' ? paySectionRef.current : scannersSectionRef.current;
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const startNewFromTemplate = (tpl: (typeof SCANNER_TEMPLATES)[number]) => {
    setEditingId(null);
    setLabel(tpl.label === 'Custom Scanner' ? '' : tpl.label);
    setUpiId(tpl.upiId);
    setMerchantName(tpl.merchantName);
    setKeywordsText(tpl.keywords);
    setLinkedAccountId(findAccountByKw(tpl.accKeywords));
    setQrImageDataUrl('');
    setUploadError('');
    setFormOpen(true);
    requestAnimationFrame(() => {
      formSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const startEdit = (scanner: ShopQrScanner) => {
    setEditingId(scanner.id);
    setLabel(scanner.label);
    setUpiId(scanner.upiId);
    setMerchantName(scanner.merchantName);
    setKeywordsText((scanner.keywords || []).join(', '));
    setLinkedAccountId(scanner.linkedAccountId);
    setQrImageDataUrl(scanner.qrImageDataUrl || '');
    setUploadError('');
    setFormOpen(true);
    requestAnimationFrame(() => {
      formSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const handleQrImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    try {
      const compressed = await compressImageTo150KB(file);
      setQrImageDataUrl(compressed);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to process QR image');
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveScannerForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || !linkedAccountId) return;

    const keywords = keywordsText
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);

    if (editingId) {
      onSaveScanners(
        scanners.map((s) =>
          s.id === editingId
            ? {
                ...s,
                label: label.trim(),
                upiId: upiId.trim(),
                merchantName: merchantName.trim(),
                keywords,
                linkedAccountId,
                qrImageDataUrl: qrImageDataUrl || undefined,
              }
            : s
        )
      );
    } else {
      onSaveScanners([
        ...scanners,
        {
          id: `scanner_${Date.now()}`,
          label: label.trim(),
          upiId: upiId.trim(),
          merchantName: merchantName.trim(),
          keywords: keywords.length > 0 ? keywords : [label.trim().toLowerCase()],
          linkedAccountId,
          qrImageDataUrl: qrImageDataUrl || undefined,
          createdAt: new Date().toISOString(),
        },
      ]);
    }
    setFormOpen(false);
    setEditingId(null);
    setQrImageDataUrl('');
  };

  const handleReceiveOnScanner = (scanner: ShopQrScanner) => {
    const amt = Number(receiveAmtById[scanner.id] || 0);
    if (!amt || amt <= 0) return;
    const creditToId = receiveCreditToById[scanner.id] || scanner.linkedAccountId;
    const creditToAcc = accounts.find((a) => a.id === creditToId);
    const customNote = (receiveNoteById[scanner.id] || '').trim();
    const shouldDeductGalla =
      deductGallaById[scanner.id] ?? Boolean(cashGallaAcc && cashGallaAcc.id !== creditToId);
    const gallaId =
      shouldDeductGalla && cashGallaAcc && cashGallaAcc.id !== creditToId
        ? cashGallaAcc.id
        : undefined;

    const cName = (receiveCustNameById[scanner.id] || '').trim();
    const cPhone = (receiveCustPhoneById[scanner.id] || '').trim();
    const cIdRef = (receiveCustIdRefById[scanner.id] || '').trim();
    const cPhoto = receiveCustPhotoById[scanner.id] || '';
    const cDep = (receiveDepositorById[scanner.id] || '').trim();
    const cReq = (receiveRequesterById[scanner.id] || '').trim();
    const cTransferRec = (receiveTransferReceiverById[scanner.id] || '').trim();
    const cCashRec = (receiveCashReceiverById[scanner.id] || '').trim();
    const cCashGiver = (receiveCashGiverById[scanner.id] || '').trim();
    const cDocPhoto = receiveDocPhotoById[scanner.id] || '';
    const cGovDocType: GovDocType = receiveGovDocTypeById[scanner.id] || 'aadhaar';
    const cGovDocLabel = (receiveGovDocLabelById[scanner.id] || '').trim();
    const cSignature = receiveSignatureById[scanner.id] || '';
    const hasCust = Boolean(
      cName ||
        cPhone ||
        cIdRef ||
        cPhoto ||
        cDep ||
        cReq ||
        cTransferRec ||
        cCashRec ||
        cCashGiver ||
        cDocPhoto ||
        cSignature
    );
    const crossNote = [
      customNote,
      cDep ? `Kisne Dalwaya: ${cDep}` : '',
      cTransferRec ? `Kisko Dalwaya/Transfer: ${cTransferRec}` : '',
      cReq ? `Kisse Mangwaya: ${cReq}` : '',
      cCashRec ? `Cash Kisne Liya: ${cCashRec}` : '',
      cCashGiver ? `Cash Kisne Diya: ${cCashGiver}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    onTriggerConfirm({
      id: `hub_scan_credit_${Date.now()}`,
      flow: 'scanner_credit',
      scannerId: scanner.id,
      scannerName: scanner.label,
      linkedAccountId: creditToId,
      counterpartyAccountId: gallaId,
      purposeType: gallaId ? 'scanner_galla_deduct' : undefined,
      receiverInfo: gallaId
        ? `${cashGallaAcc?.name || 'Cash Galla'} (Cash Out −₹${amt})`
        : 'Direct QR Receipt (+Portal Dr. Only)',
      amount: amt,
      note:
        crossNote ||
        `Scanner Payment Received on ${scanner.label} → Credit To ${
          creditToAcc?.name || creditToId
        }${gallaId ? ` (Cash Galla Deducted −₹${amt})` : ''}${
          scanner.upiId ? ` (${scanner.upiId})` : ''
        }`,
      timestamp: new Date().toISOString(),
      customerRegisterMeta: hasCust
        ? {
            customerName: cName || cDep || cReq || cCashRec || cCashGiver || cTransferRec || undefined,
            customerPhone: cPhone || undefined,
            idOrRef: cIdRef || undefined,
            customerPhotoDataUrl: cPhoto || undefined,
            docPhotoDataUrl: cDocPhoto || undefined,
            govDocType: cDocPhoto ? cGovDocType : undefined,
            govDocLabel: cDocPhoto && cGovDocLabel ? cGovDocLabel : undefined,
            signatureDataUrl: cSignature || undefined,
            serviceType: 'UPI',
            depositorName: cDep || undefined,
            requesterName: cReq || undefined,
            transferReceiverName: cTransferRec || undefined,
            cashReceiverName: cCashRec || undefined,
            cashGiverName: cCashGiver || undefined,
          }
        : undefined,
      kycCustomer: hasCust
        ? {
            name:
              cName ||
              cDep ||
              cReq ||
              cCashRec ||
              cCashGiver ||
              cTransferRec ||
              (cPhone || cIdRef ? `Customer (${cPhone || cIdRef})` : 'Walk-in Customer'),
            phone: cPhone,
            aadhaarLast4: '',
            pan: '',
            serviceType: 'Scanner QR Receipt',
            amount: amt,
            photoDataUrl: cPhoto,
            docPhotoDataUrl: cDocPhoto || undefined,
            govDocType: cDocPhoto ? cGovDocType : undefined,
            govDocLabel: cDocPhoto && cGovDocLabel ? cGovDocLabel : undefined,
            signatureDataUrl: cSignature || undefined,
            note: crossNote,
            staff: 'Suraj',
            accountId: creditToId,
          }
        : undefined,
    });
    setReceiveAmtById((prev) => ({ ...prev, [scanner.id]: '' }));
    setReceiveNoteById((prev) => ({ ...prev, [scanner.id]: '' }));
    setReceiveCustNameById((prev) => ({ ...prev, [scanner.id]: '' }));
    setReceiveCustPhoneById((prev) => ({ ...prev, [scanner.id]: '' }));
    setReceiveCustIdRefById((prev) => ({ ...prev, [scanner.id]: '' }));
    setReceiveCustPhotoById((prev) => ({ ...prev, [scanner.id]: '' }));
    setReceiveDepositorById((prev) => ({ ...prev, [scanner.id]: '' }));
    setReceiveRequesterById((prev) => ({ ...prev, [scanner.id]: '' }));
    setReceiveTransferReceiverById((prev) => ({ ...prev, [scanner.id]: '' }));
    setReceiveCashReceiverById((prev) => ({ ...prev, [scanner.id]: '' }));
    setReceiveCashGiverById((prev) => ({ ...prev, [scanner.id]: '' }));
    setReceiveDocPhotoById((prev) => ({ ...prev, [scanner.id]: '' }));
    setReceiveGovDocTypeById((prev) => ({ ...prev, [scanner.id]: 'aadhaar' }));
    setReceiveGovDocLabelById((prev) => ({ ...prev, [scanner.id]: '' }));
    setReceiveSignatureById((prev) => ({ ...prev, [scanner.id]: '' }));
    setReceiveProofOpenById((prev) => ({ ...prev, [scanner.id]: false }));
    setReceiveCustOpenById((prev) => ({ ...prev, [scanner.id]: false }));
  };

  const handleScanReceiverQr = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanningReceiverQr(true);
    setPayError('');
    setUpiNotice(null);
    try {
      const compressedDataUrl = await compressImageTo150KB(file);
      const base64 = compressedDataUrl.split(',')[1] || '';
      const res = await callGeminiExtract<{
        amount?: number;
        note?: string;
        utr?: string;
      }>({
        task: 'receipt',
        imageBase64: base64,
        mimeType: 'image/jpeg',
        text: 'Read this UPI QR code or payment slip. Extract payee/merchant name, UPI ID (like xxx@upi) into note, and amount if pre-filled.',
        accountsContext: accounts.map((a) => ({ id: a.id, name: a.name, category: a.category })),
      });
      const noteText = res.data?.note || '';
      const upiMatch = noteText.match(/[a-zA-Z0-9._-]+@[a-zA-Z0-9]+/);
      if (upiMatch) setReceiverUpiOrPhone(upiMatch[0]);
      if (noteText) setReceiverName(noteText.slice(0, 60));
      if (res.data?.amount && res.data.amount > 0) setPayAmount(String(res.data.amount));
      if (!upiMatch && !noteText) {
        setPayError('QR image loaded, par UPI ID clear nahi dikhi — niche Receiver UPI ID / Name manually bhar sakte hain.');
      }
    } catch (err) {
      setPayError(
        err instanceof Error
          ? `${err.message} — Aap Receiver UPI ID / Name niche manually bhi bhar sakte hain.`
          : 'Could not read receiver QR automatically. Please enter Receiver UPI ID / Name manually below.'
      );
    } finally {
      setScanningReceiverQr(false);
      e.target.value = '';
    }
  };

  const buildUpiDeepLink = () => {
    const cleanVpa = receiverUpiOrPhone.trim();
    const isVpa = cleanVpa.includes('@');
    const pa = isVpa ? cleanVpa : '';
    const pn = receiverName.trim() || accounts.find((a) => a.id === receiverKhataId)?.name || 'Merchant';
    const am = Number(payAmount || 0) > 0 ? String(Number(payAmount)) : '';
    const tn = payNote.trim() || PURPOSE_META[payPurpose].label;
    const params = new URLSearchParams();
    if (pa) params.set('pa', pa);
    params.set('pn', pn);
    if (am) params.set('am', am);
    params.set('tn', tn);
    params.set('cu', 'INR');
    return `upi://pay?${params.toString()}`;
  };

  const handleOpenUpiApp = () => {
    setPayError('');
    const link = buildUpiDeepLink();
    setUpiNotice({
      text: receiverUpiOrPhone.trim().includes('@')
        ? `UPI Payment Link ready for ${receiverUpiOrPhone.trim()}. Opening UPI app (Phone/Android) — desktop browser par neeche Copy karke phone se scan/pay karein.`
        : 'Opening PhonePe / GPay / UPI App. Tip: Receiver UPI ID (e.g. name@ybl) bharne se direct pre-filled UPI intent khulta hai.',
      deepLink: link,
      copied: false,
    });
    try {
      window.location.href = link;
    } catch {
      // Ignore if desktop iframe blocks custom scheme
    }
  };

  const handleCopyUpiText = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setUpiNotice((prev) => (prev ? { ...prev, copied: true } : null));
    } catch {
      // ignore clipboard errors
    }
  };

  const triggerRecordUpiDebit = () => {
    const amt = Number(payAmount || 0);
    const comm = Number(payCommission || 0);
    if (!amt || amt <= 0) {
      setPayError('Kripya valid Amount (₹) dalein — e.g. 500 ya 1500.');
      return;
    }
    if (Number.isNaN(comm) || comm < 0) {
      setPayError('Commission (₹) negative nahi ho sakti.');
      return;
    }

    const isMoneyTransfer = payPurpose === 'money_transfer';
    if (isMoneyTransfer) {
      if (!cashGallaAcc) {
        setPayError('Cash Galla (नकद गल्ला) account nahi mila. Pehle Cash Galla account check karein.');
        return;
      }
      if (effectivePayFrom === cashGallaAcc.id) {
        setPayError('Money Transfer ke liye "Pay From" me source UPI / Bank account chunein (Cash Galla nahi).');
        return;
      }
    }

    setPayError('');

    const targetAccountId = isMoneyTransfer
      ? cashGallaAcc!.id
      : receiverKhataId || undefined;
    const khataAcc = accounts.find((a) => a.id === targetAccountId);
    const receiverSummary = [
      khataAcc ? khataAcc.name : receiverName.trim(),
      receiverUpiOrPhone.trim(),
    ]
      .filter(Boolean)
      .join(' · ');

    const purposeMeta = PURPOSE_META[payPurpose];
    const commGallaTag =
      comm > 0 && includeCommInGalla && cashGallaAcc
        ? isMoneyTransfer
          ? `[Comm→Cash: ₹${comm}]`
          : `[Comm→Cash:${cashGallaAcc.id}]`
        : '';
    const commVyaparTag =
      comm > 0 && includeCommInVyapar
        ? `[Comm→Vyapar:${vyaparAcc?.id || 'AUTO'}]`
        : '';
    const cleanPayDep = payDepositor.trim();
    const cleanPayReq = payRequester.trim();
    const cleanPayRec = payTransferReceiver.trim();
    const cleanPayCashRec = payCashReceiver.trim();
    const cleanPayCashGiver = payCashGiver.trim();
    const finalNote = [
      purposeMeta.label,
      isMoneyTransfer && cashGallaAcc
        ? `${effectivePayFromAcc?.name || 'UPI/Bank'} (−${formatINR(amt)}) → ${cashGallaAcc.name} (+${formatINR(
            includeCommInGalla ? amt + comm : amt
          )})`
        : receiverSummary
        ? `To: ${receiverSummary}`
        : '',
      cleanPayDep ? `Kisne Dalwaya: ${cleanPayDep}` : '',
      cleanPayRec ? `Kisko Dalwaya/Transfer: ${cleanPayRec}` : '',
      cleanPayReq ? `Kisse Mangwaya: ${cleanPayReq}` : '',
      cleanPayCashRec ? `Cash Kisne Liya: ${cleanPayCashRec}` : '',
      cleanPayCashGiver ? `Cash Kisne Diya: ${cleanPayCashGiver}` : '',
      comm > 0 ? `Commission: ${formatINR(comm)}` : '',
      commGallaTag,
      commVyaparTag,
      payNote.trim(),
    ]
      .filter(Boolean)
      .join(' — ');

    const phoneMatch = receiverUpiOrPhone.trim().match(/\b[6-9]\d{9}\b/);
    const derivedPhone = phoneMatch ? phoneMatch[0] : '';
    const derivedRef =
      payCustIdRef.trim() ||
      (receiverUpiOrPhone.trim() && !phoneMatch ? receiverUpiOrPhone.trim() : '');
    const hasCust = Boolean(
      receiverName.trim() ||
        derivedPhone ||
        payCustIdRef.trim() ||
        payCustPhoto ||
        payDocPhoto ||
        paySignature ||
        cleanPayDep ||
        cleanPayReq ||
        cleanPayRec ||
        cleanPayCashRec ||
        cleanPayCashGiver
    );

    onTriggerConfirm({
      id: `hub_upi_pay_${Date.now()}`,
      flow: 'upi_debit',
      scannerName: isMoneyTransfer
        ? `Money Transfer (${effectivePayFromAcc?.name || 'UPI/Bank'} → Cash Galla)`
        : `UPI Transfer / Pay (${effectivePayFromAcc?.name || 'Bank/UPI'})`,
      linkedAccountId: effectivePayFrom,
      counterpartyAccountId: targetAccountId,
      itrClass: purposeMeta.itrClass,
      purposeType: isMoneyTransfer ? 'money_transfer' : undefined,
      receiverInfo: isMoneyTransfer
        ? `${cashGallaAcc?.name || 'Cash Galla (नकद गल्ला)'} (+)`
        : receiverSummary || purposeMeta.label,
      purposeLabel: purposeMeta.label,
      amount: amt,
      fee: comm,
      includeCommissionInCashGalla: comm > 0 ? includeCommInGalla : false,
      includeCommissionInVyapar: comm > 0 ? includeCommInVyapar : false,
      vyaparAccountId: vyaparAcc?.id,
      note: finalNote,
      timestamp: new Date().toISOString(),
      customerRegisterMeta: hasCust
        ? {
            customerName:
              receiverName.trim() ||
              cleanPayDep ||
              cleanPayReq ||
              cleanPayCashRec ||
              cleanPayCashGiver ||
              cleanPayRec ||
              undefined,
            customerPhone: derivedPhone || undefined,
            idOrRef: derivedRef || undefined,
            customerPhotoDataUrl: payCustPhoto || undefined,
            docPhotoDataUrl: payDocPhoto || undefined,
            govDocType: payDocPhoto ? payGovDocType : undefined,
            govDocLabel: payDocPhoto && payGovDocLabel.trim() ? payGovDocLabel.trim() : undefined,
            signatureDataUrl: paySignature || undefined,
            serviceType: 'UPI',
            depositorName: cleanPayDep || undefined,
            requesterName: cleanPayReq || undefined,
            transferReceiverName: cleanPayRec || receiverName.trim() || undefined,
            cashReceiverName: cleanPayCashRec || undefined,
            cashGiverName: cleanPayCashGiver || undefined,
          }
        : undefined,
      kycCustomer: hasCust
        ? {
            name:
              receiverName.trim() ||
              cleanPayDep ||
              cleanPayReq ||
              cleanPayCashRec ||
              cleanPayCashGiver ||
              cleanPayRec ||
              (derivedPhone || derivedRef
                ? `Customer (${derivedPhone || derivedRef})`
                : 'Walk-in Customer'),
            phone: derivedPhone,
            aadhaarLast4: '',
            pan: '',
            serviceType: 'UPI Transfer',
            amount: amt,
            photoDataUrl: payCustPhoto,
            docPhotoDataUrl: payDocPhoto || undefined,
            govDocType: payDocPhoto ? payGovDocType : undefined,
            govDocLabel: payDocPhoto && payGovDocLabel.trim() ? payGovDocLabel.trim() : undefined,
            signatureDataUrl: paySignature || undefined,
            note: finalNote,
            staff: 'Suraj',
            accountId: effectivePayFrom,
          }
        : undefined,
    });

    setPayAmount('');
    setPayCommission('');
    setPayNote('');
    setPayCustIdRef('');
    setPayCustPhoto('');
    setPayDocPhoto('');
    setPayGovDocType('aadhaar');
    setPayGovDocLabel('');
    setPaySignature('');
    setPayProofOpen(false);
    setPayDepositor('');
    setPayRequester('');
    setPayTransferReceiver('');
    setPayCashReceiver('');
    setPayCashGiver('');
    setReceiverManualExternal(false);
  };

  const handleRecordUpiDebit = (e: React.FormEvent) => {
    e.preventDefault();
    triggerRecordUpiDebit();
  };

  return (
    <div className="space-y-5">
      {/* Top PhonePe / GPay Hub Header */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-700 text-white">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">
                UPI &amp; Scanner App Hub (PhonePe / GPay / Digikhata)
              </h2>
              <p className="text-xs text-slate-500">
                Manage shop QR scanners with live QR images, auto-credit incoming payments, and send UPI payouts with &quot;क्या यह सही है?&quot; confirmation
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              className={`rounded-xl border px-3.5 py-2 text-right ${
                linkedScannersSummary.isSettled
                  ? 'border-slate-200 bg-slate-50'
                  : linkedScannersSummary.isCrNet
                  ? 'border-rose-200 bg-rose-50'
                  : 'border-blue-200 bg-blue-50'
              }`}
            >
              <div
                className={`text-[11px] font-semibold ${
                  linkedScannersSummary.isSettled
                    ? 'text-slate-600'
                    : linkedScannersSummary.isCrNet
                    ? 'text-rose-800'
                    : 'text-blue-800'
                }`}
              >
                Linked Scanners Net ({linkedScannersSummary.drCount} Dr · {linkedScannersSummary.crCount} Cr)
              </div>
              <div
                className={`font-mono text-base font-bold tabular-nums ${
                  linkedScannersSummary.isSettled
                    ? 'text-slate-600'
                    : linkedScannersSummary.isCrNet
                    ? 'text-rose-700'
                    : 'text-blue-700'
                }`}
              >
                {linkedScannersSummary.isSettled
                  ? '₹0 Settled'
                  : `${formatINR(Math.abs(linkedScannersSummary.netEffective))} ${
                      linkedScannersSummary.isCrNet ? 'Cr.' : 'Dr.'
                    }`}
              </div>
            </div>

            {onOpenBulkPortals && (
              <button
                type="button"
                onClick={onOpenBulkPortals}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100 whitespace-nowrap"
              >
                ☑ Bulk Update Portals →
              </button>
            )}

            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => switchSubTab('scanners')}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  subTab === 'scanners'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <QrCode className="h-4 w-4 text-emerald-700" />
                My UPI Scanners ({scanners.length})
              </button>
              <button
                type="button"
                onClick={() => switchSubTab('pay')}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  subTab === 'pay'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ArrowUpRight className="h-4 w-4 text-rose-700" />
                UPI Transfer / Pay
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* TAB 1: MY UPI SCANNERS & APPS */}
      {subTab === 'scanners' && (
        <div ref={scannersSectionRef} className="space-y-4 scroll-mt-20">
          {/* Quick-Add Starter Templates */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-bold text-slate-800">
              + Add / Upload Shop QR Scanner Profile:
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SCANNER_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  onClick={() => startNewFromTemplate(tpl)}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          {/* Add / Edit Scanner Form with QR Image Upload */}
          {formOpen && (
            <form
              ref={formSectionRef}
              onSubmit={handleSaveScannerForm}
              className="rounded-2xl border border-blue-200 bg-white p-5 space-y-4 shadow-xs scroll-mt-20"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-sm font-bold text-slate-900">
                  {editingId ? 'Edit UPI Scanner Profile' : 'Create & Upload New UPI Scanner'}
                </h3>
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                >
                  Close
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-4 rounded-xl border border-dashed border-blue-300 bg-blue-50/40 p-4">
                {qrImageDataUrl ? (
                  <img
                    src={qrImageDataUrl}
                    alt="QR Code Preview"
                    className="h-24 w-24 rounded-xl border border-slate-200 bg-white object-contain p-1"
                  />
                ) : (
                  <div className="flex h-24 w-24 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-400">
                    <ImageIcon className="h-8 w-8" />
                  </div>
                )}

                <div className="flex-1 min-w-[220px] space-y-1.5">
                  <div className="text-xs font-bold text-slate-900">
                    Upload Actual Shop QR Code Image (Digikhata / PhonePe / GPay / Paytm / SBI)
                  </div>
                  <p className="text-xs text-slate-500">
                    Customers can scan this QR directly from the counter screen anytime
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      ref={qrFileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleQrImageUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => qrFileInputRef.current?.click()}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {qrImageDataUrl ? 'Change QR Image' : 'Upload QR Image'}
                    </button>
                    {qrImageDataUrl && (
                      <button
                        type="button"
                        onClick={() => setQrImageDataUrl('')}
                        className="text-xs font-semibold text-rose-700 hover:underline"
                      >
                        Remove QR
                      </button>
                    )}
                  </div>
                  {uploadError && <p className="text-xs text-rose-700 font-medium">{uploadError}</p>}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Scanner / App Name *</label>
                  <input
                    type="text"
                    required
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="e.g. Digikhata Scanner"
                    className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">UPI ID</label>
                  <input
                    type="text"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="merchant@upi"
                    className="h-10 w-full rounded-xl border border-slate-300 px-3 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Linked Shop Account *</label>
                  <select
                    value={linkedAccountId}
                    onChange={(e) => setLinkedAccountId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                  >
                    {creditToDestinations.map((a) => {
                      const d = getDisplayBalance(a);
                      return (
                        <option key={a.id} value={a.id}>
                          {getBaseCategory(a.category)}: {a.name} ({formatINR(d.absAmount)} {d.side})
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Merchant / Display Name</label>
                  <input
                    type="text"
                    value={merchantName}
                    onChange={(e) => setMerchantName(e.target.value)}
                    placeholder="Dhanlaxmi CSC"
                    className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold text-slate-700">
                    Notification / SMS Keyword Matcher (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={keywordsText}
                    onChange={(e) => setKeywordsText(e.target.value)}
                    placeholder="digikhata, phonepe, gpay, paytm, sbi"
                    className="h-10 w-full rounded-xl border border-slate-300 px-3 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-700 px-5 text-xs font-bold text-white hover:bg-blue-800"
                >
                  <Check className="h-4 w-4" />
                  Save Scanner Profile
                </button>
              </div>
            </form>
          )}

          {/* Scanner Profile Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {scanners.map((sc) => {
              const linked = accounts.find((a) => a.id === sc.linkedAccountId);
              const linkedVisual = linked ? getAccountVisualMeta(linked) : null;
              const amtVal = receiveAmtById[sc.id] || '';
              const noteVal = receiveNoteById[sc.id] || '';

              return (
                <div
                  key={sc.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col justify-between space-y-3.5"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        {sc.qrImageDataUrl ? (
                          <button
                            type="button"
                            onClick={() => setDisplayQrScanner(sc)}
                            className="group relative shrink-0 rounded-xl border border-slate-200 bg-white p-1 hover:border-blue-400"
                            title="Show Full QR for Customer to Scan"
                          >
                            <img
                              src={sc.qrImageDataUrl}
                              alt={`${sc.label} QR`}
                              className="h-16 w-16 rounded-lg object-contain"
                            />
                            <span className="absolute bottom-1 right-1 rounded bg-slate-900/75 p-0.5 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                              <Maximize2 className="h-3 w-3" />
                            </span>
                          </button>
                        ) : (
                          <div className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-slate-400">
                            <QrCode className="h-6 w-6 text-blue-700" />
                            <button
                              type="button"
                              onClick={() => startEdit(sc)}
                              className="mt-0.5 text-[10px] font-semibold text-blue-700 hover:underline"
                            >
                              + Upload
                            </button>
                          </div>
                        )}

                        <div className="min-w-0">
                          <h4 className="text-sm font-bold text-slate-900 truncate">{sc.label}</h4>
                          <p className="font-mono text-xs text-slate-600 truncate">
                            {sc.upiId || 'No UPI ID set'}
                          </p>
                          {sc.merchantName && (
                            <p className="text-[11px] text-slate-500 truncate">{sc.merchantName}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {sc.qrImageDataUrl && (
                          <button
                            type="button"
                            onClick={() => setDisplayQrScanner(sc)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 text-[11px] font-semibold text-blue-800 hover:bg-blue-100"
                            title="Show Customer Scan QR"
                          >
                            <Maximize2 className="h-3 w-3" />
                            Show QR
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => startEdit(sc)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                          title="Edit Scanner & Upload QR"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onSaveScanners(scanners.filter((x) => x.id !== sc.id))}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                          title="Delete Scanner"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div
                      className={`rounded-xl border px-3 py-2 text-xs ${
                        linkedVisual ? linkedVisual.cardAccentClass : 'border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">
                          Linked Shop Account {linkedVisual ? `(${linkedVisual.badgeText})` : ''}:
                        </span>
                        {linkedVisual && (
                          <span className={`font-mono font-bold tabular-nums ${linkedVisual.textClass}`}>
                            {formatRawBalance(linkedVisual.raw)}
                          </span>
                        )}
                      </div>
                      <div className="font-bold text-slate-900 mt-0.5 truncate">
                        {linked?.name || sc.linkedAccountId}
                      </div>
                    </div>

                    {sc.keywords?.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[11px] text-slate-500 mr-1">Auto-Match:</span>
                        {sc.keywords.map((kw) => (
                          <span
                            key={kw}
                            className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600"
                          >
                            {kw}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Receive on Scanner -> Add Portal/Bank Dr. (+Asset) & Optional Cash Galla Cash-Out (−Cash) */}
                  <div className="space-y-2.5 border-t border-slate-100 pt-3">
                    {(() => {
                      const selectedDestId = receiveCreditToById[sc.id] || sc.linkedAccountId;
                      const selectedDestAcc = accounts.find((a) => a.id === selectedDestId);
                      const shouldDeductGalla =
                        deductGallaById[sc.id] ??
                        Boolean(cashGallaAcc && cashGallaAcc.id !== selectedDestId);
                      const parsedAmt = Number(amtVal || 0);
                      const destBeforeRaw = Number(selectedDestAcc?.balance || 0);
                      const destAfterRaw = destBeforeRaw - parsedAmt;
                      const destAfterMeta = selectedDestAcc
                        ? getAccountVisualMeta({ ...selectedDestAcc, balance: destAfterRaw })
                        : null;

                      return (
                        <>
                          <div>
                            <label className="mb-1 block text-[11px] font-bold text-slate-700">
                              Scanner par payment lene ke liye (All Portals / Banks / Accounts — +Dr.):
                            </label>
                            <select
                              value={selectedDestId}
                              onChange={(e) =>
                                setReceiveCreditToById((prev) => ({
                                  ...prev,
                                  [sc.id]: e.target.value,
                                }))
                              }
                              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900"
                            >
                              {linked && (
                                <option value={linked.id}>
                                  Linked: {linked.name} ({formatINR(getDisplayBalance(linked).absAmount)}{' '}
                                  {getDisplayBalance(linked).side})
                                </option>
                              )}
                              {mainUpiBankAcc && mainUpiBankAcc.id !== linked?.id && (
                                <option value={mainUpiBankAcc.id}>
                                  Main UPI Bank: {mainUpiBankAcc.name} (
                                  {formatINR(getDisplayBalance(mainUpiBankAcc).absAmount)}{' '}
                                  {getDisplayBalance(mainUpiBankAcc).side})
                                </option>
                              )}
                              {creditToDestinations
                                .filter(
                                  (a) => a.id !== linked?.id && a.id !== mainUpiBankAcc?.id
                                )
                                .map((a) => {
                                  const d = getDisplayBalance(a);
                                  return (
                                    <option key={a.id} value={a.id}>
                                      {getBaseCategory(a.category)}: {a.name} (
                                      {formatINR(d.absAmount)} {d.side})
                                    </option>
                                  );
                                })}
                            </select>
                            {selectedDestAcc && parsedAmt > 0 && (
                              <div className="mt-1 flex items-center justify-between rounded-md bg-blue-50/70 px-2 py-1 font-mono text-[11px]">
                                <span className="font-sans font-semibold text-slate-700">
                                  {selectedDestAcc.name} (+Dr.):
                                </span>
                                <span>
                                  {formatRawBalance(destBeforeRaw)} →{' '}
                                  <strong className={destAfterMeta?.textClass || 'text-blue-800'}>
                                    {formatRawBalance(destAfterRaw)}
                                  </strong>
                                </span>
                              </div>
                            )}
                            {cashGallaAcc && cashGallaAcc.id !== selectedDestId && (
                              <label className="mt-1.5 flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 cursor-pointer">
                                <span className="flex items-center gap-1.5">
                                  <input
                                    type="checkbox"
                                    checked={shouldDeductGalla}
                                    onChange={(e) =>
                                      setDeductGallaById((prev) => ({
                                        ...prev,
                                        [sc.id]: e.target.checked,
                                      }))
                                    }
                                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                                  />
                                  <span>
                                    Cash Galla se Cash diya? (−{cashGallaAcc.name})
                                  </span>
                                </span>
                                {shouldDeductGalla ? (
                                  <span className="font-mono text-rose-700">
                                    −{parsedAmt > 0 ? formatINR(parsedAmt) : '₹0'} Cash
                                  </span>
                                ) : (
                                  <span className="text-emerald-700">+Direct QR Only</span>
                                )}
                              </label>
                            )}
                          </div>
                        </>
                      );
                    })()}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="number"
                        min="1"
                        step="any"
                        value={amtVal}
                        onChange={(e) =>
                          setReceiveAmtById((prev) => ({ ...prev, [sc.id]: e.target.value }))
                        }
                        placeholder="Received ₹ (e.g. 500)"
                        className="h-9 rounded-lg border border-slate-300 px-3 font-mono text-xs font-bold"
                      />
                      <input
                        type="text"
                        value={noteVal}
                        onChange={(e) =>
                          setReceiveNoteById((prev) => ({ ...prev, [sc.id]: e.target.value }))
                        }
                        placeholder="Customer / Note (optional)"
                        className="h-9 rounded-lg border border-slate-300 px-3 text-xs"
                      />
                    </div>

                    <div className="flex items-center justify-between text-[11px]">
                      <button
                        type="button"
                        onClick={() =>
                          setReceiveCustOpenById((prev) => ({ ...prev, [sc.id]: !prev[sc.id] }))
                        }
                        className="font-semibold text-indigo-700 hover:underline"
                      >
                        📷 {receiveCustOpenById[sc.id] ? 'Hide Customer Register Fields' : '+ Add Customer Name, Mobile & Photo (Register)'}
                      </button>
                      {receiveCustPhotoById[sc.id] && (
                        <span className="font-semibold text-emerald-700">Photo ✓</span>
                      )}
                    </div>

                    {receiveCustOpenById[sc.id] && (
                      <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                          <input
                            type="text"
                            value={receiveCustNameById[sc.id] || ''}
                            onChange={(e) =>
                              setReceiveCustNameById((prev) => ({ ...prev, [sc.id]: e.target.value }))
                            }
                            placeholder="Customer Name"
                            className="h-8 rounded-md border border-slate-300 bg-white px-2 text-[11px]"
                          />
                          <input
                            type="tel"
                            value={receiveCustPhoneById[sc.id] || ''}
                            onChange={(e) =>
                              setReceiveCustPhoneById((prev) => ({ ...prev, [sc.id]: e.target.value }))
                            }
                            placeholder="Mobile No."
                            className="h-8 rounded-md border border-slate-300 bg-white px-2 font-mono text-[11px]"
                          />
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={receiveCustIdRefById[sc.id] || ''}
                              onChange={(e) =>
                                setReceiveCustIdRefById((prev) => ({ ...prev, [sc.id]: e.target.value }))
                              }
                              placeholder="ID / UTR"
                              className="h-8 flex-1 min-w-0 rounded-md border border-slate-300 bg-white px-2 font-mono text-[11px]"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setScannerPhotoTargetId(sc.id);
                                scannerCustPhotoInputRef.current?.click();
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-[10px] font-semibold text-slate-700 shrink-0"
                            >
                              <Camera className="h-3 w-3" />
                              {receiveCustPhotoById[sc.id] ? '✓' : 'Photo'}
                            </button>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            value={receiveDepositorById[sc.id] || ''}
                            onChange={(e) =>
                              setReceiveDepositorById((prev) => ({ ...prev, [sc.id]: e.target.value }))
                            }
                            placeholder="Kisne Dalwaya"
                            className="h-8 rounded-md border border-slate-300 bg-white px-2 text-[11px]"
                          />
                          <input
                            type="text"
                            value={receiveTransferReceiverById[sc.id] || ''}
                            onChange={(e) =>
                              setReceiveTransferReceiverById((prev) => ({ ...prev, [sc.id]: e.target.value }))
                            }
                            placeholder="Kisko Dalwaya / Transfer Kiya"
                            className="h-8 rounded-md border border-blue-200 bg-white px-2 text-[11px]"
                          />
                          <input
                            type="text"
                            value={receiveRequesterById[sc.id] || ''}
                            onChange={(e) =>
                              setReceiveRequesterById((prev) => ({ ...prev, [sc.id]: e.target.value }))
                            }
                            placeholder="Kisse Mangwaya"
                            className="h-8 rounded-md border border-slate-300 bg-white px-2 text-[11px]"
                          />
                          <input
                            type="text"
                            value={receiveCashReceiverById[sc.id] || ''}
                            onChange={(e) =>
                              setReceiveCashReceiverById((prev) => ({ ...prev, [sc.id]: e.target.value }))
                            }
                            placeholder="Cash Kisne Liya"
                            className="h-8 rounded-md border border-slate-300 bg-white px-2 text-[11px]"
                          />
                          <input
                            type="text"
                            value={receiveCashGiverById[sc.id] || ''}
                            onChange={(e) =>
                              setReceiveCashGiverById((prev) => ({ ...prev, [sc.id]: e.target.value }))
                            }
                            placeholder="Cash Kisne Diya"
                            className="h-8 sm:col-span-2 rounded-md border border-slate-300 bg-white px-2 text-[11px]"
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              setReceiveProofOpenById((prev) => ({ ...prev, [sc.id]: !prev[sc.id] }))
                            }
                            className="text-[11px] font-semibold text-blue-700 hover:underline"
                          >
                            ✍️ {receiveProofOpenById[sc.id] ? 'Hide Signature & Gov Doc' : '+ Signature & Gov Doc (Aadhaar / PAN)'}
                          </button>
                          {(receiveSignatureById[sc.id] || receiveDocPhotoById[sc.id]) && (
                            <span className="text-[10px] font-semibold text-emerald-700">
                              {[
                                receiveSignatureById[sc.id] ? 'Sign ✓' : '',
                                receiveDocPhotoById[sc.id] ? 'Doc ✓' : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          )}
                        </div>
                        {receiveProofOpenById[sc.id] && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                            <DigitalSignaturePad
                              compact
                              value={receiveSignatureById[sc.id] || ''}
                              onChange={(val) =>
                                setReceiveSignatureById((prev) => ({ ...prev, [sc.id]: val }))
                              }
                            />
                            <GovDocPicker
                              compact
                              docType={receiveGovDocTypeById[sc.id] || 'aadhaar'}
                              onDocTypeChange={(val) =>
                                setReceiveGovDocTypeById((prev) => ({ ...prev, [sc.id]: val }))
                              }
                              docLabel={receiveGovDocLabelById[sc.id] || ''}
                              onDocLabelChange={(val) =>
                                setReceiveGovDocLabelById((prev) => ({ ...prev, [sc.id]: val }))
                              }
                              docPhotoDataUrl={receiveDocPhotoById[sc.id] || ''}
                              onDocPhotoChange={(val) =>
                                setReceiveDocPhotoById((prev) => ({ ...prev, [sc.id]: val }))
                              }
                            />
                          </div>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={!amtVal || Number(amtVal) <= 0}
                      onClick={() => handleReceiveOnScanner(sc)}
                      className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <ArrowDownLeft className="h-4 w-4" />
                      Receive on Scanner (Credit To Destination){amtVal ? ` · ₹${amtVal}` : ''}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <input
            ref={scannerCustPhotoInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              const targetId = scannerPhotoTargetId;
              e.target.value = '';
              setScannerPhotoTargetId(null);
              if (!file || !targetId) return;
              try {
                const compressed = await compressImageTo150KB(file);
                setReceiveCustPhotoById((prev) => ({ ...prev, [targetId]: compressed }));
              } catch {
                // ignore
              }
            }}
            className="hidden"
          />
        </div>
      )}

      {/* TAB 2: PHONEPE / GPAY STYLE "UPI TRANSFER / PAY" -> AUTO DEBIT */}
      {subTab === 'pay' && (
        <form
          ref={paySectionRef}
          noValidate
          onSubmit={handleRecordUpiDebit}
          className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5 scroll-mt-20"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-700">
                <Wallet className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  UPI Transfer / Pay (Auto Debit from Bank / UPI / Portal)
                </h3>
                <p className="text-xs text-slate-500">
                  Cr. Selected UPI/Bank (−Asset) · Dr. Party / Khata / Expense · Confirms with &quot;क्या यह सही है?&quot; before saving
                </p>
              </div>
            </div>

            <div>
              <input
                ref={receiverQrInputRef}
                type="file"
                accept="image/*"
                onChange={handleScanReceiverQr}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => receiverQrInputRef.current?.click()}
                disabled={scanningReceiverQr}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-60"
              >
                {scanningReceiverQr ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <QrCode className="h-3.5 w-3.5" />
                )}
                {scanningReceiverQr ? 'Reading QR...' : 'Scan / Upload Receiver QR'}
              </button>
            </div>
          </div>

          {/* Step 1: Pay From UPI App / Bank */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-800">
              1. Pay From UPI App / Bank (Cr. −Asset):
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {payAccounts.slice(0, 8).map((acc) => {
                const visual = getAccountVisualMeta(acc);
                const selected = effectivePayFrom === acc.id;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => setPayFromAccId(acc.id)}
                    className={`rounded-xl border p-2.5 text-left transition-colors ${
                      selected
                        ? 'border-blue-700 bg-blue-50 ring-1 ring-blue-700'
                        : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900 truncate">{acc.name}</div>
                    <div className={`font-mono text-xs font-semibold tabular-nums mt-0.5 ${visual.textClass}`}>
                      {formatRawBalance(visual.raw)}
                    </div>
                  </button>
                );
              })}
            </div>
            <select
              value={effectivePayFrom}
              onChange={(e) => setPayFromAccId(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800"
            >
              {accounts.map((a) => {
                const d = getDisplayBalance(a);
                const isVyapar = getSpecialKhataKind(a) === 'vyapar';
                const isGalla = cashGallaAcc?.id === a.id;
                return (
                  <option key={a.id} value={a.id}>
                    Pay From: {isGalla ? '💵 ' : isVyapar ? '🟢 Vyapar (Assets): ' : ''}
                    {a.name} ({formatINR(d.absAmount)} {d.side})
                  </option>
                );
              })}
            </select>
          </div>

          {/* Step 2: Receiver Details & Account Select */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="font-semibold text-slate-700">
                  2. To / Target Account (Dr. +)
                </label>
                {cashGallaAcc && cashGallaAcc.id !== effectivePayFrom && (
                  <button
                    type="button"
                    onClick={() => {
                      setReceiverManualExternal(false);
                      setReceiverKhataId(cashGallaAcc.id);
                    }}
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                      receiverKhataId === cashGallaAcc.id
                        ? 'border-blue-700 bg-blue-600 text-white'
                        : 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                    }`}
                  >
                    💵 {cashGallaAcc.name}
                  </button>
                )}
              </div>
              <select
                value={receiverKhataId}
                onChange={(e) => {
                  const val = e.target.value;
                  setReceiverKhataId(val);
                  setReceiverManualExternal(val === '');
                }}
                className={`h-11 w-full rounded-xl border px-3 text-xs font-medium ${
                  cashGallaAcc && receiverKhataId === cashGallaAcc.id
                    ? 'border-blue-500 bg-blue-50/40 font-semibold text-blue-950'
                    : 'border-slate-300 bg-white'
                }`}
              >
                <option value="">External Receiver / Expense (No Khata)</option>
                {accounts
                  .filter((a) => a.id !== effectivePayFrom)
                  .map((a) => {
                    const d = getDisplayBalance(a);
                    const isVyapar = getSpecialKhataKind(a) === 'vyapar';
                    const isGalla = cashGallaAcc?.id === a.id;
                    return (
                      <option key={a.id} value={a.id}>
                        {isGalla ? '💵 ' : isVyapar ? '🟢 Vyapar (Assets): ' : ''}
                        {a.name} ({formatINR(d.absAmount)} {d.side})
                      </option>
                    );
                  })}
              </select>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Receiver UPI ID / Mobile Number
              </label>
              <input
                type="text"
                value={receiverUpiOrPhone}
                onChange={(e) => setReceiverUpiOrPhone(e.target.value)}
                placeholder="e.g. name@ybl or 98XXXXXXXX"
                className="h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Receiver / Customer Name
              </label>
              <input
                type="text"
                value={receiverName}
                onChange={(e) => setReceiverName(e.target.value)}
                placeholder="Customer / Party / Vendor Name"
                className="h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-700">📒 Customer Register (Optional):</span>
              <input
                type="text"
                value={payCustIdRef}
                onChange={(e) => setPayCustIdRef(e.target.value)}
                placeholder="Customer ID / Aadhaar / UTR Ref"
                className="h-8 flex-1 min-w-[160px] rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs"
              />
              <input
                ref={payCustPhotoRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  try {
                    setPayCustPhoto(await compressImageTo150KB(file));
                  } catch {
                    // ignore
                  }
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => payCustPhotoRef.current?.click()}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Camera className="h-3.5 w-3.5" />
                {payCustPhoto ? 'Change Photo' : '📷 Customer Photo'}
              </button>
              {payCustPhoto && (
                <img
                  src={payCustPhoto}
                  alt="Customer"
                  className="h-8 w-8 rounded border border-slate-300 object-cover"
                />
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              <div>
                <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">
                  Kisne Dalwaya
                </label>
                <input
                  type="text"
                  value={payDepositor}
                  onChange={(e) => setPayDepositor(e.target.value)}
                  placeholder="Depositor / Sender"
                  className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[10px] font-semibold text-blue-800">
                  Kisko Dalwaya / Transfer Kiya
                </label>
                <input
                  type="text"
                  value={payTransferReceiver}
                  onChange={(e) => setPayTransferReceiver(e.target.value)}
                  placeholder="Beneficiary / Receiver"
                  className="h-8 w-full rounded-lg border border-blue-200 bg-white px-2.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">
                  Kisse Mangwaya
                </label>
                <input
                  type="text"
                  value={payRequester}
                  onChange={(e) => setPayRequester(e.target.value)}
                  placeholder="Who requested"
                  className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">
                  Cash Kisne Liya
                </label>
                <input
                  type="text"
                  value={payCashReceiver}
                  onChange={(e) => setPayCashReceiver(e.target.value)}
                  placeholder="Who took cash"
                  className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">
                  Cash Kisne Diya
                </label>
                <input
                  type="text"
                  value={payCashGiver}
                  onChange={(e) => setPayCashGiver(e.target.value)}
                  placeholder="Who gave cash"
                  className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setPayProofOpen((v) => !v)}
                className="text-xs font-semibold text-blue-700 hover:underline"
              >
                ✍️ {payProofOpen ? 'Hide Signature & Gov Doc' : '+ Add Digital Signature & Gov Document (Aadhaar / PAN / Other)'}
              </button>
              {(paySignature || payDocPhoto) && (
                <span className="text-[11px] font-semibold text-emerald-700">
                  {[paySignature ? 'Signature ✓' : '', payDocPhoto ? 'Gov Doc ✓' : '']
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              )}
            </div>
            {payProofOpen && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                <DigitalSignaturePad
                  compact
                  value={paySignature}
                  onChange={setPaySignature}
                />
                <GovDocPicker
                  compact
                  docType={payGovDocType}
                  onDocTypeChange={setPayGovDocType}
                  docLabel={payGovDocLabel}
                  onDocLabelChange={setPayGovDocLabel}
                  docPhotoDataUrl={payDocPhoto}
                  onDocPhotoChange={setPayDocPhoto}
                />
              </div>
            )}
          </div>

          {/* Step 3: Amount, Commission & Purpose */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">3. Amount (₹) *</label>
              <input
                type="number"
                min="1"
                step="any"
                value={payAmount}
                onChange={(e) => {
                  setPayAmount(e.target.value);
                  if (payError) setPayError('');
                }}
                placeholder="e.g. 2000"
                className="h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-base font-bold text-slate-900"
              />
              <div className="mt-1.5 flex flex-wrap gap-1">
                {QUICK_AMOUNTS.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => {
                      setPayAmount(String(v));
                      if (payError) setPayError('');
                    }}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    ₹{v}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-emerald-800">
                Commission (₹)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={payCommission}
                onChange={(e) => {
                  setPayCommission(e.target.value);
                  if (payError) setPayError('');
                }}
                placeholder="e.g. 20 (optional)"
                className="h-11 w-full rounded-xl border border-emerald-300 bg-emerald-50/30 px-3 font-mono text-base font-bold text-emerald-900"
              />
              <div className="mt-1.5 flex flex-wrap gap-1">
                {[0, 10, 20, 30, 50, 100].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => {
                      setPayCommission(String(v));
                      if (payError) setPayError('');
                    }}
                    className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                      Number(payCommission || 0) === v && payCommission !== ''
                        ? 'border-emerald-700 bg-emerald-100 text-emerald-900'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    ₹{v}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">Purpose / Category</label>
              <div className="grid grid-cols-2 gap-1.5">
                {(Object.keys(PURPOSE_META) as PayPurpose[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setPayPurpose(key);
                      setPayError('');
                      if (key === 'money_transfer' && cashGallaAcc) {
                        setReceiverKhataId(cashGallaAcc.id);
                      }
                    }}
                    className={`rounded-lg border px-2.5 py-2 text-[11px] font-semibold transition-colors ${
                      payPurpose === key
                        ? key === 'money_transfer'
                          ? 'border-blue-700 bg-blue-50 text-blue-900'
                          : 'border-rose-700 bg-rose-50 text-rose-800'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {PURPOSE_META[key].label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">Note / UTR / Remarks</label>
              <input
                type="text"
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                placeholder="Bill no, invoice, or UPI Ref..."
                className="h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
          </div>

          {(Number(payAmount || 0) > 0 || Number(payCommission || 0) > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-3 font-mono">
                <span className="font-bold text-slate-800">
                  Principal Transfer: {formatINR(Number(payAmount || 0))} (Exact)
                </span>
                <span className="font-bold text-emerald-700">
                  + Commission: {formatINR(Math.max(0, Number(payCommission || 0)))}
                </span>
                {(payPurpose === 'money_transfer' || receiverKhataId === cashGallaAcc?.id) && (
                  <span className="font-bold text-blue-800">
                    · {cashGallaAcc?.name || 'Cash Galla'} (+):{' '}
                    {formatINR(
                      Number(payAmount || 0) +
                        (includeCommInGalla ? Math.max(0, Number(payCommission || 0)) : 0)
                    )}
                  </span>
                )}
                {Number(payCommission || 0) > 0 && includeCommInVyapar && (
                  <span className="font-bold text-emerald-800">
                    · 🟢 {vyaparAcc?.name || 'Vyapar (Assets)'} (+):{' '}
                    {formatINR(Math.max(0, Number(payCommission || 0)))}
                  </span>
                )}
              </div>
              {Number(payCommission || 0) > 0 && (
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 font-semibold text-blue-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeCommInGalla}
                      onChange={(e) => setIncludeCommInGalla(e.target.checked)}
                    />
                    <span>Add Comm (+{formatINR(Number(payCommission || 0))}) to Cash Galla</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 font-semibold text-emerald-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeCommInVyapar}
                      onChange={(e) => setIncludeCommInVyapar(e.target.checked)}
                    />
                    <span>Add Comm (+{formatINR(Number(payCommission || 0))}) to {vyaparAcc?.name || 'Vyapar'}</span>
                  </label>
                </div>
              )}
            </div>
          )}

          {payPurpose === 'money_transfer' && (
            <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-[11px] font-semibold text-blue-900">
              Money Transfer: Debits {effectivePayFromAcc?.name || 'UPI/Bank'} (−
              {formatINR(Number(payAmount || 0))}) &amp; Credits{' '}
              {cashGallaAcc?.name || 'Cash Galla (नकद गल्ला)'} (+
              {formatINR(
                Number(payAmount || 0) +
                  (includeCommInGalla ? Math.max(0, Number(payCommission || 0)) : 0)
              )}
              ) upon saving.
            </p>
          )}

          {payError && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {payError}
            </p>
          )}

          {upiNotice && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900">
              <span className="flex-1 min-w-[200px]">{upiNotice.text}</span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    handleCopyUpiText(receiverUpiOrPhone.trim() || upiNotice.deepLink)
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-300 bg-white px-2.5 py-1 text-[11px] font-bold text-blue-800 hover:bg-blue-100"
                >
                  {upiNotice.copied ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy UPI Link
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setUpiNotice(null)}
                  className="text-slate-500 hover:text-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Action Buttons: Active Open UPI App + Record & Debit Now */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={handleOpenUpiApp}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-4 py-2 text-xs font-bold text-blue-800 hover:bg-blue-100"
            >
              <ExternalLink className="h-4 w-4" />
              Open UPI App (PhonePe / GPay)
            </button>

            <button
              type="submit"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-rose-700 px-6 py-2 text-xs font-bold text-white hover:bg-rose-800"
            >
              <ArrowUpRight className="h-4 w-4" />
              Record &amp; Debit Now (&quot;क्या यह सही है?&quot;)
            </button>
          </div>
        </form>
      )}

      {/* Full QR Counter Display Modal */}
      {displayQrScanner?.qrImageDataUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 text-center space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="text-left">
                <h4 className="text-sm font-bold text-slate-900">{displayQrScanner.label}</h4>
                <p className="text-xs text-slate-500">{displayQrScanner.merchantName}</p>
              </div>
              <button
                type="button"
                onClick={() => setDisplayQrScanner(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={displayQrScanner.qrImageDataUrl}
              alt={displayQrScanner.label}
              className="mx-auto max-h-72 w-full rounded-xl border border-slate-200 bg-white object-contain p-2"
            />
            {displayQrScanner.upiId && (
              <p className="font-mono text-xs font-bold text-blue-800 bg-blue-50 rounded-lg py-1.5 px-3">
                UPI ID: {displayQrScanner.upiId}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
