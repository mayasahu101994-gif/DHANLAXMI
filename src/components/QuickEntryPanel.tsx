import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Loader2,
  CheckCircle2,
  UserCheck,
  FileDown,
  Upload,
  Mic,
  QrCode,
  ArrowUpRight,
  ArrowDownLeft,
  Search,
  X,
  Sparkles,
} from 'lucide-react';
import type {
  BalanceChangeRecord,
  CardPayoutType,
  CustomerRegisterDraftMeta,
  EntryMode,
  GovDocType,
  ItrClass,
  KycPrefillEntryPayload,
  PendingScannerConfirm,
  PostEntrySectionRequest,
  ShopAccount,
  ShopQrScanner,
  ShopTransaction,
  StaffMember,
  TransferRecipientScope,
  WalkInCustomer,
} from '../types/hisab';
import { callGeminiExtract } from '../lib/geminiClient';
import { compressImageTo150KB, downloadKycProofSlipPdf } from '../lib/exportUtils';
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
import {
  learnGreenDebitAccounts,
  matchesLearnedGreenDebitRule,
  resolveAmbiguousCreditOrDebitSuggestion,
} from '../lib/greenDebitRules';
import { deriveAadhaarLast4, formatAadhaarDisplay, searchKycCustomers } from '../lib/kycVault';
import { sortAccountsForScannerReceive } from '../lib/scanners';
import { findMatchingRecentTransactions } from '../lib/txDedup';
import { parseQuickCustomerText, sanitizeCustomerRegisterNote } from '../lib/customerRegisterVault';

export type KioskPresetId =
  | 'aeps_sbi'
  | 'aeps_paypoint'
  | 'aeps_spice'
  | 'dmt_transfer'
  | 'credit_card'
  | 'debit_card'
  | 'emitra_bill';

interface QuickEntryPanelProps {
  accounts: ShopAccount[];
  transactions?: ShopTransaction[];
  scanners: ShopQrScanner[];
  walkInCustomers?: WalkInCustomer[];
  staff: StaffMember;
  activePresetRequest?: { preset: KioskPresetId; nonce: number } | null;
  prefilledKyc?: KycPrefillEntryPayload | null;
  onOpenVoiceAi: () => void;
  onOpenScannersModal: () => void;
  onOpenKycVault?: () => void;
  onTriggerScannerConfirm: (confirmData: PendingScannerConfirm) => void;
  onRequestPostSectionUpdate?: (req: PostEntrySectionRequest) => void;
  onAttachKycToExistingTx?: (
    tx: ShopTransaction,
    kycCustomer: Omit<WalkInCustomer, 'id' | 'createdAt' | 'txId'> & { id?: string }
  ) => Promise<WalkInCustomer>;
  onPostEntry: (payload: {
    mode: EntryMode;
    amount: number;
    fee: number;
    includeCommissionInCashGalla?: boolean;
    includeCommissionInVyapar?: boolean;
    vyaparAccountId?: string;
    fromAccountId: string;
    toAccountId: string;
    cardPayoutType?: CardPayoutType;
    itrClass: ItrClass;
    loanPrincipal?: number;
    loanInterest?: number;
    loanLiabilityAccountId?: string;
    paidFromAccountId?: string;
    note: string;
    source: string;
    kycCustomer?: Omit<WalkInCustomer, 'id' | 'createdAt' | 'txId'> & { id?: string };
    customerRegisterMeta?: CustomerRegisterDraftMeta;
  }) => Promise<{ kycRecord?: WalkInCustomer; changes?: BalanceChangeRecord[] } | WalkInCustomer | void>;
}

const FEE_CHIPS = [0, 10, 20, 30, 50, 100];

export const QuickEntryPanel: React.FC<QuickEntryPanelProps> = ({
  accounts,
  transactions = [],
  scanners,
  walkInCustomers = [],
  staff,
  activePresetRequest,
  prefilledKyc,
  onOpenVoiceAi,
  onOpenScannersModal,
  onOpenKycVault,
  onTriggerScannerConfirm,
  onRequestPostSectionUpdate,
  onAttachKycToExistingTx,
  onPostEntry,
}) => {
  const nonSpecialAccounts = useMemo(
    () => accounts.filter((a) => getSpecialKhataKind(a) === null),
    [accounts]
  );

  const defaultCashAcc = useMemo(
    () =>
      nonSpecialAccounts.find((a) => a.name.toLowerCase().includes('cash galla')) ||
      nonSpecialAccounts[0] ||
      null,
    [nonSpecialAccounts]
  );
  const defaultCash = defaultCashAcc?.id || '';
  const cashGallaVisual = useMemo(
    () => (defaultCashAcc ? getAccountVisualMeta(defaultCashAcc) : null),
    [defaultCashAcc]
  );

  const defaultPortal = useMemo(
    () =>
      nonSpecialAccounts.find((a) => a.name.toLowerCase().includes('sbi bank'))?.id ||
      nonSpecialAccounts.find((a) => a.name.toLowerCase().includes('e-mitra'))?.id ||
      nonSpecialAccounts.find((a) => a.id !== defaultCash)?.id ||
      defaultCash,
    [nonSpecialAccounts, defaultCash]
  );

  const defaultLoanAcc = useMemo(
    () => accounts.find((a) => getAccountBucket(a) === 'bucket3')?.id || '',
    [accounts]
  );

  const [mode, setMode] = useState<EntryMode>('aeps');
  const [activePreset, setActivePreset] = useState<KioskPresetId | null>('aeps_sbi');
  const [amount, setAmount] = useState('');
  const [fee, setFee] = useState('');
  const [fromAcc, setFromAcc] = useState('');
  const [toAcc, setToAcc] = useState('');
  const [paidFromAcc, setPaidFromAcc] = useState('');
  const [itrClass, setItrClass] = useState<ItrClass>('dukan_kharch');
  const [loanPrincipal, setLoanPrincipal] = useState('');
  const [loanInterest, setLoanInterest] = useState('');
  const [loanLiabilityAcc, setLoanLiabilityAcc] = useState('');
  const [note, setNote] = useState('');
  const [customerQuickInfo, setCustomerQuickInfo] = useState('');

  // Card Withdrawal / Transfer + Cross-Person Role State
  const [cardPayoutType, setCardPayoutType] = useState<CardPayoutType>('cash_diya');
  const [transferRecipientScope, setTransferRecipientScope] =
    useState<TransferRecipientScope>('same_customer');
  const [cardInfoText, setCardInfoText] = useState('');
  const [depositorName, setDepositorName] = useState('');
  const [requesterName, setRequesterName] = useState('');
  const [transferReceiverName, setTransferReceiverName] = useState('');
  const [cashReceiverName, setCashReceiverName] = useState('');
  const [cashGiverName, setCashGiverName] = useState('');

  // Optional Customer KYC Drawer + Quick Lookup
  const [kycOpen, setKycOpen] = useState(false);
  const [loadedKycId, setLoadedKycId] = useState<string | undefined>(undefined);
  const [loadedKycSupabaseId, setLoadedKycSupabaseId] = useState<number | undefined>(undefined);
  const [custName, setCustName] = useState('');
  const [custFather, setCustFather] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custAadhaarFull, setCustAadhaarFull] = useState('');
  const [custAadhaar4, setCustAadhaar4] = useState('');
  const [custVillage, setCustVillage] = useState('');
  const [custPan, setCustPan] = useState('');
  const [custJanAadhaar, setCustJanAadhaar] = useState('');
  const [custService, setCustService] = useState('AEPS Cash Withdrawal');
  const [custPhoto, setCustPhoto] = useState('');
  const [custDocPhoto, setCustDocPhoto] = useState('');
  const [custGovDocType, setCustGovDocType] = useState<GovDocType>('aadhaar');
  const [custGovDocLabel, setCustGovDocLabel] = useState('');
  const [custSignature, setCustSignature] = useState('');
  const [lastSavedKyc, setLastSavedKyc] = useState<WalkInCustomer | null>(null);

  const [kycLookupOpen, setKycLookupOpen] = useState(false);
  const [kycLookupQuery, setKycLookupQuery] = useState('');

  const [extracting, setExtracting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const vyaparAcc = useMemo(() => findVyaparAccount(accounts), [accounts]);

  // Scanner Auto-Credit & UPI Transfer Auto-Debit Quick Action Drawer
  const [upiQuickMode, setUpiQuickMode] = useState<'none' | 'scanner_credit' | 'upi_debit'>('none');
  const [selectedScannerId, setSelectedScannerId] = useState('');
  const [upiQuickCreditToAcc, setUpiQuickCreditToAcc] = useState('');
  const [upiQuickDeductGalla, setUpiQuickDeductGalla] = useState(false);
  const [upiQuickAmt, setUpiQuickAmt] = useState('');
  const [upiQuickFee, setUpiQuickFee] = useState('');
  const [upiQuickFromAcc, setUpiQuickFromAcc] = useState('');
  const [upiQuickToAcc, setUpiQuickToAcc] = useState('');
  const [upiQuickManualExternal, setUpiQuickManualExternal] = useState(false);
  const [upiQuickIncludeCashComm, setUpiQuickIncludeCashComm] = useState(true);
  const [upiQuickIncludeVyaparComm, setUpiQuickIncludeVyaparComm] = useState(true);
  const [upiQuickItr, setUpiQuickItr] = useState<ItrClass>('party_other');
  const [upiQuickNote, setUpiQuickNote] = useState('');
  const [upiQuickCustName, setUpiQuickCustName] = useState('');
  const [upiQuickCustPhone, setUpiQuickCustPhone] = useState('');
  const [upiQuickCustIdRef, setUpiQuickCustIdRef] = useState('');
  const [upiQuickCustPhoto, setUpiQuickCustPhoto] = useState('');
  const [upiQuickDocPhoto, setUpiQuickDocPhoto] = useState('');
  const [upiQuickGovDocType, setUpiQuickGovDocType] = useState<GovDocType>('aadhaar');
  const [upiQuickGovDocLabel, setUpiQuickGovDocLabel] = useState('');
  const [upiQuickSignature, setUpiQuickSignature] = useState('');
  const [upiQuickProofOpen, setUpiQuickProofOpen] = useState(false);
  const [upiQuickDepositor, setUpiQuickDepositor] = useState('');
  const [upiQuickRequester, setUpiQuickRequester] = useState('');
  const [upiQuickTransferReceiver, setUpiQuickTransferReceiver] = useState('');
  const [upiQuickCashReceiver, setUpiQuickCashReceiver] = useState('');
  const [upiQuickCashGiver, setUpiQuickCashGiver] = useState('');

  const receiptInputRef = useRef<HTMLInputElement>(null);
  const kycPhotoRef = useRef<HTMLInputElement>(null);
  const upiQuickPhotoRef = useRef<HTMLInputElement>(null);
  const submitLockRef = useRef(false);

  const sortedScannerReceiveAccounts = useMemo(
    () => sortAccountsForScannerReceive(nonSpecialAccounts),
    [nonSpecialAccounts]
  );

  const defaultCardPortal = useMemo(
    () =>
      nonSpecialAccounts.find((a) =>
        ['pos', 'swipe', 'bharatpe', 'paypoint', 'sbi bank', 'upi bank'].some((kw) =>
          a.name.toLowerCase().includes(kw)
        )
      )?.id || defaultPortal,
    [nonSpecialAccounts, defaultPortal]
  );

  const isCardMode = mode === 'credit_card' || mode === 'debit_card';
  const effectiveFrom =
    fromAcc ||
    (mode === 'aeps' ||
    mode === 'debit' ||
    mode === 'credit' ||
    (isCardMode && cardPayoutType === 'cash_diya')
      ? defaultCash
      : isCardMode
      ? defaultCardPortal
      : defaultPortal);
  const effectiveTo =
    toAcc ||
    (mode === 'aeps'
      ? defaultPortal
      : isCardMode && cardPayoutType === 'cash_diya'
      ? defaultCardPortal
      : isCardMode && cardPayoutType === 'account_transfer'
      ? '__external__'
      : defaultCash);
  const effectivePaidFrom = paidFromAcc || defaultCash;
  const effectiveLoanLiability = loanLiabilityAcc || defaultLoanAcc;
  const activeScanner =
    scanners.find((s) => s.id === selectedScannerId) || scanners[0] || null;
  const effectiveScannerCreditDest =
    upiQuickCreditToAcc || activeScanner?.linkedAccountId || defaultPortal;
  const effectiveUpiDebitFrom =
    upiQuickFromAcc ||
    nonSpecialAccounts.find((a) => a.name.toLowerCase().includes('upi bank'))?.id ||
    defaultPortal;

  // Auto-preselect Cash Galla when an outgoing UPI Transfer amount is entered (unless manually set to external)
  useEffect(() => {
    if (upiQuickMode !== 'upi_debit') return;
    const amt = Number(upiQuickAmt || 0);
    if (
      amt > 0 &&
      !upiQuickToAcc &&
      !upiQuickManualExternal &&
      defaultCashAcc &&
      defaultCashAcc.id !== effectiveUpiDebitFrom
    ) {
      setUpiQuickToAcc(defaultCashAcc.id);
    }
  }, [upiQuickMode, upiQuickAmt, upiQuickToAcc, upiQuickManualExternal, defaultCashAcc, effectiveUpiDebitFrom]);

  const findAccountByKeywords = (keywords: string[]) => {
    const found = nonSpecialAccounts.find((a) =>
      keywords.some((kw) => a.name.toLowerCase().includes(kw.toLowerCase()))
    );
    return found?.id || defaultPortal;
  };

  // Auto-resolve AEPS portal when accounts finish loading on initial mount
  useEffect(() => {
    if (mode !== 'aeps' || accounts.length === 0 || toAcc) return;
    if (activePreset === 'aeps_sbi') {
      setToAcc(findAccountByKeywords(['sbi bank', 'bc portal', 'sbi']));
    } else if (activePreset === 'aeps_paypoint') {
      setToAcc(findAccountByKeywords(['paypoint', 'digikhata']));
    } else if (activePreset === 'aeps_spice') {
      setToAcc(findAccountByKeywords(['spice', 'digipay', 'rapipay', 'a2z']));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts.length, mode, activePreset, toAcc]);

  const applyKioskPreset = (preset: KioskPresetId) => {
    setUpiQuickMode('none');
    setActivePreset(preset);
    setFeedback(null);
    const isDefaultPresetNote =
      !note ||
      note.startsWith('AEPS · ') ||
      note === 'DMT Money Transfer' ||
      note === 'Credit Card Withdrawal' ||
      note === 'Debit Card Withdrawal' ||
      note === 'e-Mitra / Bill Pay';
    if (preset === 'aeps_sbi') {
      setMode('aeps');
      setFromAcc(defaultCash);
      setToAcc(findAccountByKeywords(['sbi bank', 'bc portal', 'sbi']));
      setCustService('AEPS · SBI CSP');
      if (isDefaultPresetNote) setNote('AEPS · SBI CSP');
    } else if (preset === 'aeps_paypoint') {
      setMode('aeps');
      setFromAcc(defaultCash);
      setToAcc(findAccountByKeywords(['paypoint', 'digikhata']));
      setCustService('AEPS · PayPoint');
      if (isDefaultPresetNote) setNote('AEPS · PayPoint');
    } else if (preset === 'aeps_spice') {
      setMode('aeps');
      setFromAcc(defaultCash);
      setToAcc(findAccountByKeywords(['spice', 'digipay', 'rapipay', 'a2z']));
      setCustService('AEPS · Spice Money');
      if (isDefaultPresetNote) setNote('AEPS · Spice Money');
    } else if (preset === 'dmt_transfer') {
      setMode('dmt');
      setFromAcc(findAccountByKeywords(['upi bank', 'sbi bank', 'paypoint']));
      setToAcc(defaultCash);
      setCustService('DMT Money Transfer');
      if (isDefaultPresetNote) setNote('DMT Money Transfer');
    } else if (preset === 'credit_card') {
      setMode('credit_card');
      setCardPayoutType('cash_diya');
      setFromAcc(defaultCash);
      setToAcc(defaultCardPortal);
      setCustService('Credit Card Withdrawal');
      if (isDefaultPresetNote) setNote('Credit Card Withdrawal');
    } else if (preset === 'debit_card') {
      setMode('debit_card');
      setCardPayoutType('cash_diya');
      setFromAcc(defaultCash);
      setToAcc(defaultCardPortal);
      setCustService('Debit Card Withdrawal');
      if (isDefaultPresetNote) setNote('Debit Card Withdrawal');
    } else if (preset === 'emitra_bill') {
      setMode('dmt');
      setFromAcc(findAccountByKeywords(['e-mitra', 'emitra', 'cms']));
      setToAcc(defaultCash);
      setCustService('e-Mitra / Bill Pay');
      if (isDefaultPresetNote) setNote('e-Mitra / Bill Pay');
    }
  };

  const applyLoadedKyc = (customer: WalkInCustomer) => {
    setLoadedKycId(customer.id);
    setLoadedKycSupabaseId(customer.supabaseId);
    setCustName(customer.name || '');
    setCustFather(customer.fatherOrHusbandName || '');
    setCustPhone(customer.phone || '');
    setCustAadhaarFull(customer.aadhaarNumber || '');
    setCustAadhaar4(deriveAadhaarLast4(customer.aadhaarNumber, customer.aadhaarLast4));
    setCustVillage(customer.villageOrAddress || '');
    setCustPan(customer.pan || '');
    setCustJanAadhaar(customer.janAadhaarOrAccount || '');
    if (customer.serviceType) setCustService(customer.serviceType);
    setCustPhoto(customer.photoDataUrl || '');
    setCustDocPhoto(customer.docPhotoDataUrl || '');
    setCustGovDocType(customer.govDocType || 'aadhaar');
    setCustGovDocLabel(customer.govDocLabel || '');
    setCustSignature(customer.signatureDataUrl || '');
    const quickStr = [customer.name, customer.phone].filter(Boolean).join(' · ');
    setCustomerQuickInfo(quickStr);
    setKycOpen(true);
    setKycLookupOpen(false);
    setKycLookupQuery('');
    setFeedback({
      type: 'ok',
      msg: `Loaded KYC profile for "${customer.name}"${customer.phone ? ` (${customer.phone})` : ''}.`,
    });
  };

  useEffect(() => {
    if (prefilledKyc?.customer) {
      applyLoadedKyc(prefilledKyc.customer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefilledKyc?.nonce]);

  const kycLookupMatches = useMemo(
    () => searchKycCustomers(walkInCustomers, kycLookupQuery, 'all', accounts).slice(0, 12),
    [walkInCustomers, kycLookupQuery, accounts]
  );

  useEffect(() => {
    if (activePresetRequest) {
      applyKioskPreset(activePresetRequest.preset);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePresetRequest?.nonce]);

  const handleModeSwitch = (nextMode: EntryMode) => {
    setUpiQuickMode('none');
    setMode(nextMode);
    setActivePreset(null);
    setFeedback(null);
    if (nextMode === 'aeps') {
      setFromAcc(defaultCash);
      setToAcc(defaultPortal);
      setCustService('AEPS Cash Withdrawal');
    } else if (nextMode === 'dmt') {
      setFromAcc(defaultPortal);
      setToAcc(defaultCash);
      setCustService('DMT Money Transfer');
    } else if (nextMode === 'credit_card' || nextMode === 'debit_card') {
      const lbl = nextMode === 'credit_card' ? 'Credit Card' : 'Debit Card';
      if (cardPayoutType === 'cash_diya') {
        setFromAcc(defaultCash);
        setToAcc(defaultCardPortal);
      } else {
        setFromAcc(defaultCardPortal);
        setToAcc('__external__');
      }
      setCustService(`${lbl} ${cardPayoutType === 'cash_diya' ? 'Cash Withdrawal' : 'Account Transfer'}`);
    } else if (nextMode === 'debit') {
      setFromAcc(defaultCash);
      setToAcc(accounts.find((a) => getAccountBucket(a) === 'bucket2')?.id || defaultCash);
      setCustService('Cash / Expense Payment');
    } else if (nextMode === 'credit') {
      setFromAcc(defaultCash);
      setToAcc(defaultCash);
      setCustService('Payment Received');
    } else {
      setFromAcc(defaultPortal);
      setToAcc(defaultCash);
    }
  };

  const handleCardPayoutSwitch = (nextPayout: CardPayoutType) => {
    setCardPayoutType(nextPayout);
    const lbl = mode === 'credit_card' ? 'Credit Card' : 'Debit Card';
    if (nextPayout === 'cash_diya') {
      setFromAcc(defaultCash);
      setToAcc(defaultCardPortal);
      setCustService(`${lbl} Cash Withdrawal`);
    } else {
      setFromAcc(defaultCardPortal);
      setToAcc('__external__');
      setCustService(`${lbl} Account Transfer`);
    }
  };

  const handleReceiptAiUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExtracting(true);
    setFeedback(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve((reader.result as string).split(',')[1] || '');
        reader.onerror = () => reject(new Error('Failed to read image'));
        reader.readAsDataURL(file);
      });

      const res = await callGeminiExtract<{
        mode: EntryMode;
        amount: number;
        fee: number;
        fromAccountId: string;
        toAccountId: string;
        itrClass: ItrClass;
        note: string;
        utr?: string;
      }>({
        task: 'receipt',
        imageBase64: base64,
        mimeType: file.type || 'image/jpeg',
        text: 'Extract transaction amount, fee/commission, mode (AEPS/DMT/UPI/Debit/Credit), UTR, and best matching shop accounts from this receipt/screenshot.',
        accountsContext: accounts.map((a) => ({ id: a.id, name: a.name, category: a.category })),
      });

      const d = res.data;
      if (d.mode) setMode(d.mode);
      if (d.amount) setAmount(String(d.amount));
      if (d.fee) setFee(String(d.fee));
      if (d.fromAccountId) setFromAcc(d.fromAccountId);
      if (d.toAccountId) setToAcc(d.toAccountId);
      if (d.itrClass) setItrClass(d.itrClass);
      const utrSuffix = d.utr ? ` [UTR: ${d.utr}]` : '';
      setNote(`${d.note || 'AI Receipt Extracted'}${utrSuffix}`);
      setFeedback({ type: 'ok', msg: `AI extracted ₹${d.amount || 0} (${res.modelUsed}). Review and save.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Receipt AI extraction failed',
      });
    } finally {
      setExtracting(false);
      e.target.value = '';
    }
  };

  const handleKycPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageTo150KB(file);
      setCustPhoto(compressed);
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Photo compression failed',
      });
    } finally {
      e.target.value = '';
    }
  };

  const [pendingSingleConfirm, setPendingSingleConfirm] = useState<{
    chosenMode: 'debit' | 'credit';
    finalAmt: number;
    parsedFee: number;
    includeCashGalla: boolean;
    includeVyapar: boolean;
    pPrincipal: number;
    pInterest: number;
    combinedNote: string;
    hasKyc: boolean;
    cleanFullAadhaar: string;
    learnedReason: string | null;
  } | null>(null);

  const [pendingCommissionFormConfirm, setPendingCommissionFormConfirm] = useState<{
    resolvedMode: EntryMode;
    finalAmt: number;
    parsedFee: number;
    includeCashGalla: boolean;
    includeVyapar: boolean;
    pPrincipal: number;
    pInterest: number;
    combinedNote: string;
    hasKyc: boolean;
    cleanFullAadhaar: string;
  } | null>(null);

  const [pendingDuplicateGuard, setPendingDuplicateGuard] = useState<{
    existingMatches: ShopTransaction[];
    resolvedMode: EntryMode;
    finalAmt: number;
    parsedFee: number;
    includeCashGalla?: boolean;
    includeVyapar?: boolean;
    pPrincipal: number;
    pInterest: number;
    combinedNote: string;
    hasKyc: boolean;
    cleanFullAadhaar: string;
  } | null>(null);

  const buildKycPayload = (
    finalAmt: number,
    combinedNote: string,
    cleanFullAadhaar: string
  ): Omit<WalkInCustomer, 'id' | 'createdAt' | 'txId'> & { id?: string } => ({
    id: loadedKycId,
    supabaseId: loadedKycSupabaseId,
    name: custName.trim() || customerQuickInfo.trim() || 'Walk-In Customer',
    fatherOrHusbandName: custFather.trim() || undefined,
    phone: custPhone.trim(),
    aadhaarNumber: cleanFullAadhaar || undefined,
    aadhaarLast4: deriveAadhaarLast4(cleanFullAadhaar, custAadhaar4),
    villageOrAddress: custVillage.trim() || undefined,
    pan: custPan.trim().toUpperCase(),
    janAadhaarOrAccount: custJanAadhaar.trim() || undefined,
    serviceType: custService,
    amount: finalAmt,
    photoDataUrl: custPhoto,
    docPhotoDataUrl: custDocPhoto || undefined,
    govDocType: custDocPhoto || custGovDocLabel.trim() ? custGovDocType : undefined,
    govDocLabel: custGovDocLabel.trim() || undefined,
    signatureDataUrl: custSignature || undefined,
    note: combinedNote,
    staff,
    accountId: effectiveTo,
  });

  const clearFormFieldsAfterSuccess = () => {
    setAmount('');
    setFee('');
    setLoanPrincipal('');
    setLoanInterest('');
    setNote('');
    setCustomerQuickInfo('');
    setCardInfoText('');
    setDepositorName('');
    setRequesterName('');
    setTransferReceiverName('');
    setCashReceiverName('');
    setCashGiverName('');
    setLoadedKycId(undefined);
    setLoadedKycSupabaseId(undefined);
    setCustName('');
    setCustFather('');
    setCustPhone('');
    setCustAadhaarFull('');
    setCustAadhaar4('');
    setCustVillage('');
    setCustPan('');
    setCustJanAadhaar('');
    setCustPhoto('');
    setCustDocPhoto('');
    setCustGovDocType('aadhaar');
    setCustGovDocLabel('');
    setCustSignature('');
  };

  const executePostEntry = async (
    resolvedMode: EntryMode,
    finalAmt: number,
    parsedFee: number,
    pPrincipal: number,
    pInterest: number,
    combinedNote: string,
    hasKyc: boolean,
    cleanFullAadhaar: string,
    includeCommInCashGalla = true,
    includeCommInVyapar = true
  ) => {
    if (submitLockRef.current || submitting) return;
    submitLockRef.current = true;
    setSubmitting(true);
    try {
      const isCardEntry = resolvedMode === 'credit_card' || resolvedMode === 'debit_card';
      const resolvedCardLabel = resolvedMode === 'credit_card' ? 'Credit Card' : 'Debit Card';
      const sourceMap: Record<EntryMode, string> = {
        aeps: 'AEPS Cash Withdrawal',
        dmt: 'DMT Money Transfer',
        credit_card:
          cardPayoutType === 'cash_diya'
            ? 'Credit Card Withdrawal (Cash Diya)'
            : 'Credit Card Account Transfer',
        debit_card:
          cardPayoutType === 'cash_diya'
            ? 'Debit Card Withdrawal (Cash Diya)'
            : 'Debit Card Account Transfer',
        debit:
          itrClass === 'loan_emi'
            ? 'DEBIT (Dr.) — Loan EMI & Byaj'
            : itrClass === 'dukan_kharch'
            ? 'DEBIT (Dr.) — Dukan Kharch (ITR)'
            : itrClass === 'ghar_kharch'
            ? 'DEBIT (Dr.) — Ghar Kharch (Drawings)'
            : 'Direct Debit',
        credit: 'Direct Add (Credit)',
        transfer: 'Account Transfer',
      };

      const cleanDepositor = depositorName.trim();
      const cleanRequester = requesterName.trim();
      const cleanTransferReceiver = transferReceiverName.trim();
      const cleanCashReceiver = cashReceiverName.trim();
      const cleanCashGiver = cashGiverName.trim();
      const cleanCardInfo = cardInfoText.trim();

      const hasRegisterMeta = Boolean(
        custName.trim() ||
          custPhone.trim() ||
          custPhoto ||
          custDocPhoto ||
          custSignature ||
          custGovDocLabel.trim() ||
          customerQuickInfo.trim() ||
          custAadhaar4.trim() ||
          cleanFullAadhaar ||
          custJanAadhaar.trim() ||
          custPan.trim() ||
          cleanDepositor ||
          cleanRequester ||
          cleanTransferReceiver ||
          cleanCashReceiver ||
          cleanCashGiver ||
          loadedKycId
      );

      const quickParsed = parseQuickCustomerText(customerQuickInfo);
      const regName =
        custName.trim() ||
        quickParsed.name ||
        cleanDepositor ||
        cleanRequester ||
        cleanCashReceiver ||
        cleanCashGiver ||
        cleanTransferReceiver ||
        undefined;
      const regPhone = custPhone.trim() || quickParsed.phone || undefined;

      const isCustomerServiceMode =
        resolvedMode === 'aeps' ||
        resolvedMode === 'dmt' ||
        resolvedMode === 'credit_card' ||
        resolvedMode === 'debit_card';

      const regServiceType =
        resolvedMode === 'aeps'
          ? 'AEPS'
          : resolvedMode === 'dmt'
          ? 'DMT'
          : resolvedMode === 'credit_card'
          ? 'CREDIT_CARD'
          : resolvedMode === 'debit_card'
          ? 'DEBIT_CARD'
          : undefined;

      const showTransferReceiver =
        resolvedMode === 'dmt' ||
        (isCardEntry && cardPayoutType === 'account_transfer') ||
        Boolean(cleanTransferReceiver);

      const postResult = await onPostEntry({
        mode: resolvedMode,
        amount: finalAmt,
        fee: parsedFee,
        includeCommissionInCashGalla: parsedFee > 0 ? includeCommInCashGalla : false,
        includeCommissionInVyapar: parsedFee > 0 ? includeCommInVyapar : false,
        vyaparAccountId: vyaparAcc?.id,
        fromAccountId: effectiveFrom,
        toAccountId:
          resolvedMode === 'debit' || resolvedMode === 'credit'
            ? effectiveFrom
            : isCardEntry && cardPayoutType === 'account_transfer' && effectiveTo === '__external__'
            ? effectiveFrom
            : effectiveTo,
        cardPayoutType: isCardEntry ? cardPayoutType : undefined,
        itrClass,
        loanPrincipal: pPrincipal,
        loanInterest: pInterest,
        loanLiabilityAccountId: effectiveLoanLiability,
        paidFromAccountId: effectivePaidFrom,
        note: combinedNote,
        source: sourceMap[resolvedMode],
        kycCustomer: hasKyc ? buildKycPayload(finalAmt, combinedNote, cleanFullAadhaar) : undefined,
        customerRegisterMeta:
          hasRegisterMeta && isCustomerServiceMode
            ? {
                customerName: regName,
                customerPhone: regPhone,
                idOrRef:
                  custJanAadhaar.trim() ||
                  (cleanFullAadhaar
                    ? `UID XXXX-${cleanFullAadhaar.slice(-4)}`
                    : custAadhaar4.trim()
                    ? `UID XXXX-${custAadhaar4.trim()}`
                    : custPan.trim()
                    ? `PAN:${custPan.trim().toUpperCase()}`
                    : undefined),
                customerPhotoDataUrl: custPhoto || undefined,
                docPhotoDataUrl: custDocPhoto || undefined,
                govDocType: custDocPhoto || custGovDocLabel.trim() ? custGovDocType : undefined,
                govDocLabel: custGovDocLabel.trim() || undefined,
                signatureDataUrl: custSignature || undefined,
                serviceType: regServiceType,
                kycCustomerId: loadedKycId,
                depositorName: cleanDepositor || undefined,
                requesterName: cleanRequester || undefined,
                transferReceiverName: showTransferReceiver ? cleanTransferReceiver || undefined : undefined,
                cashReceiverName: cleanCashReceiver || undefined,
                cashGiverName: cleanCashGiver || undefined,
                payoutType: isCardEntry
                  ? cardPayoutType
                  : resolvedMode === 'aeps'
                  ? 'cash_diya'
                  : resolvedMode === 'dmt'
                  ? 'account_transfer'
                  : undefined,
                transferRecipientScope:
                  isCardEntry && cardPayoutType === 'account_transfer'
                    ? transferRecipientScope
                    : undefined,
                cardInfo: isCardEntry ? cleanCardInfo || resolvedCardLabel : undefined,
              }
            : undefined,
      });

      if (resolvedMode === 'debit') {
        const targetAcc = accounts.find((a) => a.id === effectiveFrom);
        if (targetAcc && getAccountBucket(targetAcc) === 'bucket1') {
          learnGreenDebitAccounts([targetAcc]);
        }
      }

      const savedKyc =
        postResult && typeof postResult === 'object' && 'kycRecord' in postResult
          ? postResult.kycRecord
          : (postResult as WalkInCustomer | undefined);
      const changes =
        postResult && typeof postResult === 'object' && 'changes' in postResult
          ? postResult.changes || []
          : [];

      if (savedKyc) {
        setLastSavedKyc(savedKyc);
      }
      clearFormFieldsAfterSuccess();
      const changeStr = changes
        .map((c) => `Updated ${c.accountName}: ${c.beforeLabel} → ${c.afterLabel}`)
        .join(' | ');
      setFeedback({
        type: 'ok',
        msg: changeStr
          ? `${changeStr} (Saved by ${staff})`
          : `Entry posted (${formatINR(finalAmt)}) by ${staff}.`,
      });

      if (onRequestPostSectionUpdate) {
        const fromAccObj = accounts.find((a) => a.id === effectiveFrom);
        const toAccObj = accounts.find((a) => a.id === effectiveTo);
        const isCustomerTxnMode =
          resolvedMode === 'aeps' ||
          resolvedMode === 'dmt' ||
          resolvedMode === 'credit_card' ||
          resolvedMode === 'debit_card';

        if (isCustomerTxnMode) {
          // Only prompt to Create/Link Customer Account OR Skip when customer details were entered;
          // never push AEPS/DMT/Card principal into Vyapar Khata!
          if (hasRegisterMeta || hasKyc) {
            const customerPartyLabel = regName || 'Walk-in Customer';
            const cleanCustomerNote = sanitizeCustomerRegisterNote(combinedNote) || sourceMap[resolvedMode];
            onRequestPostSectionUpdate({
              id: `cust_sec_${Date.now()}`,
              origin: 'manual',
              promptVariant: 'customer_account',
              title: `Customer Transaction: ${customerPartyLabel} · ${formatINR(finalAmt)}`,
              direction: 'transfer',
              directionLabel: sourceMap[resolvedMode],
              partyName: customerPartyLabel,
              amount: finalAmt,
              fee: parsedFee,
              date: new Date().toISOString().slice(0, 10),
              note: cleanCustomerNote,
              staff,
              suggestedSection: 'skip',
              primaryChanges: changes,
            });
          }
        } else {
          const partyLabel =
            custName.trim() ||
            customerQuickInfo.trim() ||
            cleanDepositor ||
            cleanRequester ||
            cleanCashReceiver ||
            cleanCashGiver ||
            (resolvedMode === 'debit' || resolvedMode === 'credit'
              ? fromAccObj?.name
              : toAccObj?.name) ||
            'Shop Entry';
          const fromBucket = fromAccObj ? getAccountBucket(fromAccObj) : 'bucket1';
          const fromIsSpecial = Boolean(fromAccObj && getSpecialKhataKind(fromAccObj) !== null);
          const dir: 'outgoing' | 'incoming' | 'transfer' =
            resolvedMode === 'transfer'
              ? 'transfer'
              : resolvedMode === 'debit'
              ? itrClass === 'dukan_kharch' || itrClass === 'ghar_kharch' || itrClass === 'loan_emi'
                ? 'outgoing'
                : 'incoming'
              : fromBucket === 'bucket1'
              ? 'outgoing'
              : 'incoming';

          const suggestedSec =
            resolvedMode === 'transfer' || fromIsSpecial
              ? 'skip'
              : itrClass === 'loan_emi'
              ? 'loan'
              : itrClass === 'dukan_kharch' || itrClass === 'ghar_kharch'
              ? 'vyapar_kharch'
              : fromBucket === 'bucket2'
              ? 'udhari'
              : fromBucket === 'bucket3'
              ? 'loan'
              : 'skip';

          onRequestPostSectionUpdate({
            id: `manual_sec_${Date.now()}`,
            origin: 'manual',
            title: `Manual Entry: ${partyLabel} · ${formatINR(finalAmt)}`,
            direction: dir,
            directionLabel: sourceMap[resolvedMode],
            partyName: partyLabel,
            amount: finalAmt,
            fee: parsedFee,
            date: new Date().toISOString().slice(0, 10),
            note: combinedNote || sourceMap[resolvedMode],
            staff,
            suggestedSection: suggestedSec,
            suggestedVyaparKind:
              itrClass === 'dukan_kharch' || itrClass === 'ghar_kharch' || dir === 'outgoing'
                ? 'kharcha'
                : undefined,
            primaryChanges: changes,
          });
        }
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to post entry',
      });
    } finally {
      setSubmitting(false);
      submitLockRef.current = false;
    }
  };

  const checkDuplicateBeforePost = (
    resolvedMode: EntryMode,
    finalAmt: number,
    parsedFee: number,
    pPrincipal: number,
    pInterest: number,
    combinedNote: string,
    hasKyc: boolean,
    cleanFullAadhaar: string,
    includeCashGalla = true,
    includeVyapar = true
  ): boolean => {
    const matches = findMatchingRecentTransactions(transactions, {
      amount: finalAmt,
      windowMinutes: hasKyc ? 15 : 1.5,
      accountIds: [effectiveFrom, effectiveTo],
    });
    if (matches.length === 0) return false;
    setPendingDuplicateGuard({
      existingMatches: matches,
      resolvedMode,
      finalAmt,
      parsedFee,
      includeCashGalla,
      includeVyapar,
      pPrincipal,
      pInterest,
      combinedNote,
      hasKyc,
      cleanFullAadhaar,
    });
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || submitting) return;
    setFeedback(null);

    const parsedAmt = Number(amount);
    const parsedFee = Math.max(0, Number(fee || 0));
    const pPrincipal = Number(loanPrincipal || 0);
    const pInterest = Number(loanInterest || 0);

    const finalAmt =
      mode === 'debit' && itrClass === 'loan_emi' && (pPrincipal > 0 || pInterest > 0)
        ? pPrincipal + pInterest
        : parsedAmt;

    if (!finalAmt || finalAmt <= 0) {
      setFeedback({ type: 'err', msg: 'Please enter a valid positive amount (₹).' });
      return;
    }

    const roleNoteParts = [
      cardInfoText.trim() ? `Card: ${cardInfoText.trim()}` : '',
      depositorName.trim() ? `Kisne Dalwaya: ${depositorName.trim()}` : '',
      transferReceiverName.trim() ? `Kisko Dalwaya/Transfer: ${transferReceiverName.trim()}` : '',
      requesterName.trim() ? `Kisse Mangwaya: ${requesterName.trim()}` : '',
      cashReceiverName.trim() ? `Cash Kisne Liya: ${cashReceiverName.trim()}` : '',
      cashGiverName.trim() ? `Cash Kisne Diya: ${cashGiverName.trim()}` : '',
      mode === 'credit_card' || mode === 'debit_card'
        ? cardPayoutType === 'cash_diya'
          ? 'Payout: Cash Diya'
          : `Payout: Account Transfer (${
              transferRecipientScope === 'same_customer' ? 'Same Customer' : 'Other Person'
            })`
        : '',
    ].filter(Boolean);
    const combinedNote = [customerQuickInfo.trim(), ...roleNoteParts, note.trim()]
      .filter(Boolean)
      .join(' · ');
    const hasKyc = Boolean(
      custName.trim() ||
        custPhone.trim() ||
        custPhoto ||
        custDocPhoto ||
        custSignature ||
        custGovDocLabel.trim() ||
        loadedKycId ||
        depositorName.trim() ||
        requesterName.trim() ||
        transferReceiverName.trim() ||
        cashReceiverName.trim() ||
        cashGiverName.trim()
    );
    const cleanFullAadhaar = custAadhaarFull.replace(/\D/g, '').slice(0, 12);

    if ((mode === 'debit' || mode === 'credit') && !(mode === 'debit' && itrClass === 'loan_emi')) {
      const targetAcc = accounts.find((a) => a.id === effectiveFrom);
      const suggestion = resolveAmbiguousCreditOrDebitSuggestion(targetAcc, mode);
      setPendingSingleConfirm({
        chosenMode: suggestion.learnedMatch.matched ? suggestion.defaultChoice : mode,
        finalAmt,
        parsedFee,
        includeCashGalla: parsedFee > 0,
        includeVyapar: parsedFee > 0,
        pPrincipal,
        pInterest,
        combinedNote,
        hasKyc,
        cleanFullAadhaar,
        learnedReason: suggestion.learnedMatch.reason,
      });
      return;
    }

    // Whenever Commission > 0 on AEPS / DMT / Credit Card / Debit Card / Transfer, confirm with "क्या यह सही है?" preview for Cash Galla + Vyapar
    if (parsedFee > 0) {
      setPendingCommissionFormConfirm({
        resolvedMode: mode,
        finalAmt,
        parsedFee,
        includeCashGalla: true,
        includeVyapar: true,
        pPrincipal,
        pInterest,
        combinedNote,
        hasKyc,
        cleanFullAadhaar,
      });
      return;
    }

    if (
      checkDuplicateBeforePost(
        mode,
        finalAmt,
        parsedFee,
        pPrincipal,
        pInterest,
        combinedNote,
        hasKyc,
        cleanFullAadhaar
      )
    ) {
      return;
    }

    await executePostEntry(
      mode,
      finalAmt,
      parsedFee,
      pPrincipal,
      pInterest,
      combinedNote,
      hasKyc,
      cleanFullAadhaar
    );
  };

  const renderAccountOption = (a: ShopAccount) => {
    const d = getDisplayBalance(a);
    const isVyapar = getSpecialKhataKind(a) === 'vyapar';
    const isGalla = defaultCashAcc?.id === a.id;
    const baseCat = getBaseCategory(a.category);
    const prefix = isGalla
      ? '💵 '
      : isVyapar
      ? '🟢 Vyapar (Assets): '
      : baseCat === 'Portal' || baseCat === 'Bank'
      ? `${baseCat}: `
      : '';
    return (
      <option key={a.id} value={a.id}>
        {prefix}
        {a.name} ({formatINR(d.absAmount)} {d.side})
      </option>
    );
  };

  const submitButtonLabel = () => {
    if (submitting) return 'Saving to Live Supabase...';
    if (mode === 'aeps') return 'Save Cash Withdrawal (AEPS / UPI)';
    if (mode === 'dmt') return 'Save Money Transfer (DMT / UPI)';
    if (mode === 'credit_card') {
      return cardPayoutType === 'cash_diya'
        ? 'Save Credit Card Withdrawal (Cash Diya)'
        : 'Save Credit Card Account Transfer';
    }
    if (mode === 'debit_card') {
      return cardPayoutType === 'cash_diya'
        ? 'Save Debit Card Withdrawal (Cash Diya)'
        : 'Save Debit Card Account Transfer';
    }
    if (mode === 'debit') return 'Save DEBIT (Diya / Kharch)';
    if (mode === 'credit') return 'Save CREDIT (Aaya / Jama)';
    return 'Save TRANSFER (Khate Se Khate)';
  };

  const kioskChips: { id: KioskPresetId; label: string }[] = [
    { id: 'aeps_sbi', label: '🏧 AEPS · SBI CSP' },
    { id: 'aeps_paypoint', label: '🏧 AEPS · PayPoint' },
    { id: 'aeps_spice', label: '🏧 AEPS · Spice Money' },
    { id: 'dmt_transfer', label: '💸 DMT Transfer' },
    { id: 'credit_card', label: '💳 Credit Card' },
    { id: 'debit_card', label: '💳 Debit Card' },
    { id: 'emitra_bill', label: '🏛️ e-Mitra / Bill Pay' },
  ];

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 pb-3.5 sm:pb-4 border-b border-slate-100">
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-bold text-slate-900">
            Quick Auto Debit &amp; Credit Entry
          </h2>
          <p className="text-[11px] sm:text-xs text-slate-500">
            Live direct balance update · Staff: <span className="font-semibold text-slate-700">{staff}</span>
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setKycLookupOpen((v) => !v)}
            className="inline-flex min-h-[40px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-indigo-800 hover:bg-indigo-100 whitespace-nowrap shrink-0"
          >
            <Search className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Saved KYC ({walkInCustomers.length})</span>
          </button>

          <button
            type="button"
            onClick={onOpenScannersModal}
            className="inline-flex min-h-[40px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap shrink-0"
          >
            <QrCode className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">QR / UPI ({scanners.length})</span>
          </button>

          <input
            ref={receiptInputRef}
            type="file"
            accept="image/*"
            onChange={handleReceiptAiUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => receiptInputRef.current?.click()}
            disabled={extracting}
            className="inline-flex min-h-[40px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {extracting ? <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" /> : <Camera className="h-3.5 w-3.5 text-blue-700 shrink-0" />}
            <span className="truncate">{extracting ? 'Scanning...' : 'Receipt / Screenshot'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenVoiceAi}
            className="inline-flex min-h-[40px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap shrink-0"
          >
            <Mic className="h-3.5 w-3.5 shrink-0" />
            <span>Hindi Voice</span>
          </button>
        </div>
      </div>

      {/* Inline Quick KYC Lookup Drawer */}
      {kycLookupOpen && (
        <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-slate-900">
                🔍 Quick Customer KYC Lookup — 1-Tap Auto-Fill
              </h3>
              <p className="text-[11px] text-slate-600">
                Search by Name (Hindi/English), Mobile last 4-5 digits, Aadhaar, Father Name, Village or Jan Aadhaar
              </p>
            </div>
            <div className="flex items-center gap-2">
              {onOpenKycVault && (
                <button
                  type="button"
                  onClick={onOpenKycVault}
                  className="text-xs font-semibold text-blue-700 hover:underline"
                >
                  Open Full KYC Vault →
                </button>
              )}
              <button
                type="button"
                onClick={() => setKycLookupOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              autoFocus
              value={kycLookupQuery}
              onChange={(e) => setKycLookupQuery(e.target.value)}
              placeholder="Type name (रमेश / Ramesh), last 4-5 mobile digits, Aadhaar, village..."
              className="h-10 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm"
            />
          </div>

          {kycLookupMatches.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">
              No saved KYC customer matches &quot;{kycLookupQuery}&quot;.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-60 overflow-y-auto">
              {kycLookupMatches.map(({ customer: c, matchedFields }) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => applyLoadedKyc(c)}
                  className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-2.5 text-left hover:border-indigo-400 hover:bg-indigo-50/40"
                >
                  {c.photoDataUrl ? (
                    <img
                      src={c.photoDataUrl}
                      alt={c.name}
                      className="h-10 w-10 rounded-lg object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-bold text-slate-600">
                      {(c.name || 'KY').slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-900 truncate">{c.name}</div>
                    <div className="font-mono text-[11px] text-slate-600 truncate">
                      {c.phone || 'No mobile'} · {formatAadhaarDisplay(c, true)}
                    </div>
                    <div className="text-[10px] text-indigo-700 truncate">
                      {matchedFields.length > 0 ? `Match: ${matchedFields.join(', ')}` : c.villageOrAddress || c.serviceType}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Mode Selector (Customer Kiosk Row: AEPS, DMT, Credit Card, Debit Card + Direct Ledger Row) */}
      <div className="mt-3.5 sm:mt-4 space-y-2">
        <div className="text-[11px] font-bold text-slate-500 sm:hidden">
          Kiosk &amp; Payments Mode
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() => handleModeSwitch('aeps')}
            className={`min-h-[44px] sm:min-h-[42px] rounded-xl px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-bold transition-colors border truncate ${
              upiQuickMode === 'none' && mode === 'aeps'
                ? 'border-teal-700 bg-teal-700 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            🏧 Cash Withdrawal (AEPS / UPI)
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('dmt')}
            className={`min-h-[44px] sm:min-h-[42px] rounded-xl px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-bold transition-colors border truncate ${
              upiQuickMode === 'none' && mode === 'dmt'
                ? 'border-blue-700 bg-blue-700 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            💸 Money Transfer (DMT / UPI)
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('credit_card')}
            className={`min-h-[44px] sm:min-h-[42px] rounded-xl px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-bold transition-colors border truncate ${
              upiQuickMode === 'none' && mode === 'credit_card'
                ? 'border-amber-700 bg-amber-700 text-white'
                : 'border-amber-200 bg-amber-50/50 text-amber-900 hover:bg-amber-100/70'
            }`}
          >
            💳 Credit Card (Cash / Transfer)
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('debit_card')}
            className={`min-h-[44px] sm:min-h-[42px] rounded-xl px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-bold transition-colors border truncate ${
              upiQuickMode === 'none' && mode === 'debit_card'
                ? 'border-cyan-700 bg-cyan-700 text-white'
                : 'border-cyan-200 bg-cyan-50/50 text-cyan-900 hover:bg-cyan-100/70'
            }`}
          >
            💳 Debit Card (Cash / Transfer)
          </button>
        </div>

        <div className="text-[11px] font-bold text-slate-500 sm:hidden pt-0.5">
          Direct Ledger Mode
        </div>
        <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => handleModeSwitch('debit')}
            className={`min-h-[42px] sm:min-h-[40px] rounded-xl px-2 sm:px-3 py-2 text-[11px] sm:text-xs font-semibold transition-colors border truncate ${
              upiQuickMode === 'none' && mode === 'debit'
                ? 'border-blue-700 bg-blue-700 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            DEBIT (Asset Dr. / Diya)
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('credit')}
            className={`min-h-[42px] sm:min-h-[40px] rounded-xl px-2 sm:px-3 py-2 text-[11px] sm:text-xs font-semibold transition-colors border truncate ${
              upiQuickMode === 'none' && mode === 'credit'
                ? 'border-emerald-700 bg-emerald-700 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            CREDIT (Aaya / Received)
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('transfer')}
            className={`min-h-[42px] sm:min-h-[40px] rounded-xl px-2 sm:px-3 py-2 text-[11px] sm:text-xs font-semibold transition-colors border truncate ${
              upiQuickMode === 'none' && mode === 'transfer'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            TRANSFER (Khate Se Khate)
          </button>
        </div>
      </div>

      {/* 1-TAP KIOSK ENTRY CHIPS (Horizontally swipeable single row on mobile) */}
      <div className="mt-3 flex items-center gap-1.5 overflow-x-auto flex-nowrap sm:flex-wrap rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 sm:px-3 py-2">
        <span className="text-[11px] font-bold text-slate-600 mr-1 whitespace-nowrap shrink-0">
          ⚡ 1-TAP KIOSK:
        </span>
        {kioskChips.map((chip) => (
          <button
            key={chip.id}
            type="button"
            onClick={() => applyKioskPreset(chip.id)}
            className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              upiQuickMode === 'none' && activePreset === chip.id
                ? 'border-teal-600 bg-teal-50 text-teal-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {chip.label}
          </button>
        ))}

        <button
          type="button"
          onClick={() => {
            setActivePreset(null);
            setUpiQuickMode((prev) => (prev === 'scanner_credit' ? 'none' : 'scanner_credit'));
          }}
          className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            upiQuickMode === 'scanner_credit'
              ? 'border-emerald-700 bg-emerald-700 text-white'
              : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
          }`}
        >
          <ArrowDownLeft className="h-3.5 w-3.5" />
          Scanner Payment Received
        </button>

        <button
          type="button"
          onClick={() => {
            setActivePreset(null);
            setUpiQuickMode((prev) => (prev === 'upi_debit' ? 'none' : 'upi_debit'));
          }}
          className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            upiQuickMode === 'upi_debit'
              ? 'border-rose-700 bg-rose-700 text-white'
              : 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100'
          }`}
        >
          <ArrowUpRight className="h-3.5 w-3.5" />
          UPI Payment
        </button>
      </div>

      {/* Inline Scanner Payment (Auto Credit) OR UPI Transfer (Auto Debit) Pre-Fill Bar */}
      {upiQuickMode !== 'none' && (
        <div
          className={`mt-3 rounded-xl border p-4 space-y-3 ${
            upiQuickMode === 'scanner_credit'
              ? 'border-emerald-200 bg-emerald-50/50'
              : 'border-rose-200 bg-rose-50/50'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-slate-900">
                {upiQuickMode === 'scanner_credit'
                  ? '📲 Scanner Payment Incoming -> Auto Credit (with "Kya ye sahi hai?" Confirmation)'
                  : '📤 UPI Transfer Outgoing -> Auto Debit (with "Kya ye sahi hai?" Confirmation)'}
              </h3>
              <p className="text-[11px] text-slate-600">
                {upiQuickMode === 'scanner_credit'
                  ? 'Dr. Linked Scanner / Portal (+Asset) · Cr. Customer / Sales'
                  : 'Cr. Selected UPI / Bank / Portal (−Asset) · Dr. Receiver / Expense / Party'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setUpiQuickMode('none')}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            {upiQuickMode === 'scanner_credit' ? (
              <>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Credit To (All Portals / Banks / Accounts — +Dr.)
                  </label>
                  <select
                    value={effectiveScannerCreditDest}
                    onChange={(e) => setUpiQuickCreditToAcc(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                  >
                    {sortedScannerReceiveAccounts.map((a) => {
                      const d = getDisplayBalance(a);
                      return (
                        <option key={a.id} value={a.id}>
                          {getBaseCategory(a.category)}: {a.name} ({formatINR(d.absAmount)} {d.side})
                        </option>
                      );
                    })}
                  </select>
                </div>
                {scanners.length > 0 && (
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      QR Scanner Preset
                    </label>
                    <select
                      value={activeScanner?.id || ''}
                      onChange={(e) => {
                        const sc = scanners.find((x) => x.id === e.target.value);
                        setSelectedScannerId(e.target.value);
                        if (sc?.linkedAccountId) setUpiQuickCreditToAcc(sc.linkedAccountId);
                      }}
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                    >
                      {scanners.map((sc) => {
                        const acc = accounts.find((a) => a.id === sc.linkedAccountId);
                        return (
                          <option key={sc.id} value={sc.id}>
                            {sc.label} → {acc?.name || sc.linkedAccountId}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}
              </>
            ) : (
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  From UPI / Bank / Portal (Cr. −)
                </label>
                <select
                  value={effectiveUpiDebitFrom}
                  onChange={(e) => setUpiQuickFromAcc(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                >
                  {nonSpecialAccounts.map(renderAccountOption)}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Amount (₹)
              </label>
              <input
                type="number"
                min="1"
                step="any"
                value={upiQuickAmt}
                onChange={(e) => setUpiQuickAmt(e.target.value)}
                placeholder="e.g. 2000"
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm font-bold"
              />
            </div>

            {upiQuickMode === 'upi_debit' && (
              <div>
                <label className="mb-1 block font-semibold text-emerald-800">
                  Commission (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={upiQuickFee}
                  onChange={(e) => setUpiQuickFee(e.target.value)}
                  placeholder="e.g. 20 (optional)"
                  className="h-10 w-full rounded-lg border border-emerald-300 bg-white px-3 font-mono text-sm font-semibold text-emerald-900"
                />
                <div className="mt-1 flex flex-wrap gap-1">
                  {FEE_CHIPS.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setUpiQuickFee(String(val))}
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        Number(upiQuickFee) === val && upiQuickFee !== ''
                          ? 'border-emerald-700 bg-emerald-100 text-emerald-900'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      ₹{val}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {upiQuickMode === 'upi_debit' && (
              <div>
                <div className="mb-1 flex items-center justify-between gap-1.5">
                  <label className="font-semibold text-slate-700">
                    To / Target Account Select
                  </label>
                  {defaultCashAcc && defaultCashAcc.id !== effectiveUpiDebitFrom && (
                    <button
                      type="button"
                      onClick={() => {
                        setUpiQuickManualExternal(false);
                        setUpiQuickToAcc(defaultCashAcc.id);
                      }}
                      className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold transition-colors ${
                        upiQuickToAcc === defaultCashAcc.id
                          ? 'border-blue-700 bg-blue-600 text-white'
                          : 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                      }`}
                    >
                      💵 {defaultCashAcc.name}
                    </button>
                  )}
                </div>
                <select
                  value={upiQuickToAcc ? `acc:${upiQuickToAcc}` : `itr:${upiQuickItr}`}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val.startsWith('acc:')) {
                      setUpiQuickManualExternal(false);
                      setUpiQuickToAcc(val.slice(4));
                    } else {
                      setUpiQuickManualExternal(true);
                      setUpiQuickToAcc('');
                      setUpiQuickItr(val.slice(4) as ItrClass);
                    }
                  }}
                  className={`h-10 w-full rounded-lg border px-2.5 text-xs ${
                    defaultCashAcc && upiQuickToAcc === defaultCashAcc.id
                      ? 'border-blue-500 bg-blue-50/40 font-semibold text-blue-950'
                      : 'border-slate-300 bg-white'
                  }`}
                >
                  <option value="itr:party_other">➖ External Receiver / Party / UPI Paid</option>
                  <option value="itr:dukan_kharch">🏪 Dukan Kharch (ITR Expense)</option>
                  <option value="itr:ghar_kharch">🏠 Ghar Kharch (Drawings)</option>
                  {nonSpecialAccounts
                    .filter((a) => a.id !== effectiveUpiDebitFrom)
                    .map((a) => {
                      const d = getDisplayBalance(a);
                      const isGalla = defaultCashAcc?.id === a.id;
                      return (
                        <option key={a.id} value={`acc:${a.id}`}>
                          {isGalla ? '💵 ' : 'Khata: '}
                          {a.name} ({formatINR(d.absAmount)} {d.side})
                        </option>
                      );
                    })}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Note / Customer / Receiver
              </label>
              <input
                type="text"
                value={upiQuickNote}
                onChange={(e) => setUpiQuickNote(e.target.value)}
                placeholder={
                  upiQuickMode === 'scanner_credit'
                    ? 'Customer name / UTR / QR'
                    : 'Receiver / Shop expense / UTR'
                }
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
              />
            </div>
          </div>

          {upiQuickMode === 'upi_debit' && (Number(upiQuickAmt || 0) > 0 || Number(upiQuickFee || 0) > 0) && (() => {
            const qAmt = Math.max(0, Number(upiQuickAmt || 0));
            const qFee = Math.max(0, Number(upiQuickFee || 0));
            const fromA = accounts.find((a) => a.id === effectiveUpiDebitFrom);
            const toA = upiQuickToAcc ? accounts.find((a) => a.id === upiQuickToAcc) : null;
            const toIsCash = Boolean(defaultCashAcc && toA?.id === defaultCashAcc.id);
            const toDelta = qAmt > 0 ? -(qAmt + (toIsCash && upiQuickIncludeCashComm ? qFee : 0)) : 0;
            return (
              <div className="space-y-2 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 font-mono">
                  <span className="font-sans font-bold text-slate-600">Selected A/c Live Status:</span>
                  {fromA && (
                    <span className="rounded border border-rose-200 bg-rose-50/60 px-2 py-0.5 font-semibold text-slate-900">
                      {fromA.name} (Cr.−): {formatRawBalance(Number(fromA.balance || 0))} →{' '}
                      <strong className="text-rose-700">{formatRawBalance(Number(fromA.balance || 0) + qAmt)}</strong>
                    </span>
                  )}
                  {toA && (
                    <span className="rounded border border-blue-200 bg-blue-50/60 px-2 py-0.5 font-semibold text-blue-950">
                      {toA.name} (Dr.+): {formatRawBalance(Number(toA.balance || 0))} →{' '}
                      <strong className="text-blue-800">{formatRawBalance(Number(toA.balance || 0) + toDelta)}</strong>
                    </span>
                  )}
                  {qFee > 0 && upiQuickIncludeCashComm && defaultCashAcc && !toIsCash && (
                    <span className="rounded border border-blue-200 bg-blue-50/60 px-2 py-0.5 font-semibold text-blue-900">
                      💵 {defaultCashAcc.name} (+Comm): {formatRawBalance(Number(defaultCashAcc.balance || 0))} →{' '}
                      <strong>{formatRawBalance(Number(defaultCashAcc.balance || 0) - qFee)}</strong>
                    </span>
                  )}
                  {qFee > 0 && upiQuickIncludeVyaparComm && (
                    <span className="rounded border border-emerald-200 bg-emerald-50/70 px-2 py-0.5 font-semibold text-emerald-900">
                      🟢 {vyaparAcc?.name || 'Vyapar (Assets)'} (+Comm): {vyaparAcc ? formatRawBalance(Number(vyaparAcc.balance || 0)) : '₹0'} →{' '}
                      <strong>{formatRawBalance(Number(vyaparAcc?.balance || 0) - qFee)}</strong>
                    </span>
                  )}
                </div>
                {qFee > 0 && (
                  <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-1.5">
                    <label className="inline-flex items-center gap-1.5 font-semibold text-blue-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={upiQuickIncludeCashComm}
                        onChange={(e) => setUpiQuickIncludeCashComm(e.target.checked)}
                      />
                      <span>Add Comm (+{formatINR(qFee)}) to {defaultCashAcc?.name || 'Cash Galla'}</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 font-semibold text-emerald-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={upiQuickIncludeVyaparComm}
                        onChange={(e) => setUpiQuickIncludeVyaparComm(e.target.checked)}
                      />
                      <span>Add Comm (+{formatINR(qFee)}) to {vyaparAcc?.name || 'Vyapar (Assets)'}</span>
                    </label>
                  </div>
                )}
              </div>
            );
          })()}

          {upiQuickMode === 'scanner_credit' && (() => {
            const destAcc = accounts.find((a) => a.id === effectiveScannerCreditDest);
            const parsedAmt = Number(upiQuickAmt || 0);
            const canDeductCash = Boolean(defaultCashAcc && defaultCashAcc.id !== effectiveScannerCreditDest);
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  {destAcc && (
                    <span className="font-mono">
                      <strong className="font-sans text-slate-800">{destAcc.name} (+Dr.):</strong>{' '}
                      {formatRawBalance(Number(destAcc.balance || 0))}
                      {parsedAmt > 0 && (
                        <>
                          {' '}→{' '}
                          <strong className="text-blue-800">
                            {formatRawBalance(Number(destAcc.balance || 0) - parsedAmt)}
                          </strong>
                        </>
                      )}
                    </span>
                  )}
                  {canDeductCash && defaultCashAcc && (
                    <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={upiQuickDeductGalla}
                        onChange={(e) => setUpiQuickDeductGalla(e.target.checked)}
                      />
                      <span>
                        Cash Galla se Cash Diya? (−{defaultCashAcc.name})
                      </span>
                    </label>
                  )}
                </div>
                {!upiQuickDeductGalla && (
                  <select
                    value={upiQuickToAcc}
                    onChange={(e) => setUpiQuickToAcc(e.target.value)}
                    className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-[11px]"
                    aria-label="Optional Counterparty Khata"
                  >
                    <option value="">General Customer / Sales (+Asset Dr. Only)</option>
                    {nonSpecialAccounts
                      .filter((a) => a.id !== effectiveScannerCreditDest)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          From Khata: {a.name}
                        </option>
                      ))}
                  </select>
                )}
              </div>
            );
          })()}

          {/* Optional Customer Register Details for UPI / Scanner Transactions */}
          <div className="rounded-lg border border-slate-200 bg-white/90 p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-bold text-slate-700">
                📒 Customer Register Details (Optional — Logs Walk-In Customer Only)
              </span>
              <div className="flex items-center gap-2">
                <input
                  ref={upiQuickPhotoRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    try {
                      const compressed = await compressImageTo150KB(file);
                      setUpiQuickCustPhoto(compressed);
                    } catch {
                      // ignore
                    }
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => upiQuickPhotoRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Camera className="h-3 w-3" />
                  {upiQuickCustPhoto ? 'Change Photo' : '📷 Photo'}
                </button>
                {upiQuickCustPhoto && (
                  <img
                    src={upiQuickCustPhoto}
                    alt="Customer"
                    className="h-7 w-7 rounded border border-slate-300 object-cover"
                  />
                )}
                <button
                  type="button"
                  onClick={() => setUpiQuickProofOpen((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold ${
                    upiQuickSignature || upiQuickDocPhoto
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
                  }`}
                >
                  ✍️ {upiQuickProofOpen ? 'Hide Sign / Gov ID' : upiQuickSignature || upiQuickDocPhoto ? 'Sign / Gov ID ✓' : '+ Sign & Gov Doc'}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <input
                type="text"
                value={upiQuickCustName}
                onChange={(e) => setUpiQuickCustName(e.target.value)}
                placeholder="Customer Name (for Register)"
                className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
              />
              <input
                type="tel"
                value={upiQuickCustPhone}
                onChange={(e) => setUpiQuickCustPhone(e.target.value)}
                placeholder="Customer Mobile No."
                className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs"
              />
              <input
                type="text"
                value={upiQuickCustIdRef}
                onChange={(e) => setUpiQuickCustIdRef(e.target.value)}
                placeholder="ID / Aadhaar / UTR Ref"
                className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-xs">
              <div>
                <label className="mb-1 block text-[10px] font-semibold text-slate-600">
                  Kisne Dalwaya
                </label>
                <input
                  type="text"
                  value={upiQuickDepositor}
                  onChange={(e) => setUpiQuickDepositor(e.target.value)}
                  placeholder="Depositor / Sender"
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-semibold text-blue-800">
                  Kisko Dalwaya / Transfer Kiya
                </label>
                <input
                  type="text"
                  value={upiQuickTransferReceiver}
                  onChange={(e) => setUpiQuickTransferReceiver(e.target.value)}
                  placeholder="Beneficiary / Receiver"
                  className="h-9 w-full rounded-lg border border-blue-200 bg-blue-50/30 px-2.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-semibold text-slate-600">
                  Kisse Mangwaya
                </label>
                <input
                  type="text"
                  value={upiQuickRequester}
                  onChange={(e) => setUpiQuickRequester(e.target.value)}
                  placeholder="Requester"
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-semibold text-slate-600">
                  Cash Kisne Liya
                </label>
                <input
                  type="text"
                  value={upiQuickCashReceiver}
                  onChange={(e) => setUpiQuickCashReceiver(e.target.value)}
                  placeholder="Who took cash"
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-semibold text-slate-600">
                  Cash Kisne Diya
                </label>
                <input
                  type="text"
                  value={upiQuickCashGiver}
                  onChange={(e) => setUpiQuickCashGiver(e.target.value)}
                  placeholder="Who gave cash"
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                />
              </div>
            </div>

            {(upiQuickProofOpen || upiQuickSignature || upiQuickDocPhoto) && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
                <DigitalSignaturePad
                  value={upiQuickSignature}
                  onChange={setUpiQuickSignature}
                  compact
                />
                <GovDocPicker
                  docType={upiQuickGovDocType}
                  onDocTypeChange={setUpiQuickGovDocType}
                  docLabel={upiQuickGovDocLabel}
                  onDocLabelChange={setUpiQuickGovDocLabel}
                  docPhotoDataUrl={upiQuickDocPhoto}
                  onDocPhotoChange={setUpiQuickDocPhoto}
                  compact
                />
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                const amt = Number(upiQuickAmt || 0);
                if (!amt || amt <= 0) {
                  setFeedback({ type: 'err', msg: 'Please enter a valid positive amount (₹).' });
                  return;
                }
                const hasRegCust = Boolean(
                  upiQuickCustName.trim() ||
                    upiQuickCustPhone.trim() ||
                    upiQuickCustIdRef.trim() ||
                    upiQuickCustPhoto ||
                    upiQuickDocPhoto ||
                    upiQuickSignature ||
                    upiQuickGovDocLabel.trim() ||
                    upiQuickDepositor.trim() ||
                    upiQuickRequester.trim() ||
                    upiQuickTransferReceiver.trim() ||
                    upiQuickCashReceiver.trim() ||
                    upiQuickCashGiver.trim()
                );
                const regMeta: CustomerRegisterDraftMeta | undefined = hasRegCust
                  ? {
                      customerName:
                        upiQuickCustName.trim() ||
                        upiQuickDepositor.trim() ||
                        upiQuickRequester.trim() ||
                        upiQuickCashReceiver.trim() ||
                        upiQuickCashGiver.trim() ||
                        upiQuickTransferReceiver.trim() ||
                        undefined,
                      customerPhone: upiQuickCustPhone.trim() || undefined,
                      idOrRef: upiQuickCustIdRef.trim() || undefined,
                      customerPhotoDataUrl: upiQuickCustPhoto || undefined,
                      docPhotoDataUrl: upiQuickDocPhoto || undefined,
                      govDocType:
                        upiQuickDocPhoto || upiQuickGovDocLabel.trim()
                          ? upiQuickGovDocType
                          : undefined,
                      govDocLabel: upiQuickGovDocLabel.trim() || undefined,
                      signatureDataUrl: upiQuickSignature || undefined,
                      serviceType: 'UPI' as const,
                      depositorName: upiQuickDepositor.trim() || undefined,
                      requesterName: upiQuickRequester.trim() || undefined,
                      transferReceiverName: upiQuickTransferReceiver.trim() || undefined,
                      cashReceiverName: upiQuickCashReceiver.trim() || undefined,
                      cashGiverName: upiQuickCashGiver.trim() || undefined,
                    }
                  : undefined;

                const upiCrossNote = [
                  upiQuickNote.trim(),
                  upiQuickDepositor.trim() ? `Kisne Dalwaya: ${upiQuickDepositor.trim()}` : '',
                  upiQuickTransferReceiver.trim()
                    ? `Kisko Dalwaya/Transfer: ${upiQuickTransferReceiver.trim()}`
                    : '',
                  upiQuickRequester.trim() ? `Kisse Mangwaya: ${upiQuickRequester.trim()}` : '',
                  upiQuickCashReceiver.trim() ? `Cash Kisne Liya: ${upiQuickCashReceiver.trim()}` : '',
                  upiQuickCashGiver.trim() ? `Cash Kisne Diya: ${upiQuickCashGiver.trim()}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ');

                if (upiQuickMode === 'scanner_credit') {
                  const targetAccId = effectiveScannerCreditDest;
                  const gallaId =
                    upiQuickDeductGalla && defaultCashAcc && defaultCashAcc.id !== targetAccId
                      ? defaultCashAcc.id
                      : undefined;
                  const destName = accounts.find((a) => a.id === targetAccId)?.name || targetAccId;
                  onTriggerScannerConfirm({
                    id: `manual_scan_${Date.now()}`,
                    flow: 'scanner_credit',
                    scannerId: activeScanner?.id,
                    scannerName: activeScanner?.label || destName,
                    linkedAccountId: targetAccId,
                    counterpartyAccountId: gallaId || upiQuickToAcc || undefined,
                    purposeType: gallaId ? 'scanner_galla_deduct' : undefined,
                    amount: amt,
                    note:
                      upiCrossNote ||
                      `QR Payment received → ${destName}${gallaId ? ` (Cash Galla Deducted −₹${amt})` : ''}`,
                    timestamp: new Date().toISOString(),
                    customerRegisterMeta: regMeta,
                    kycCustomer: hasRegCust
                      ? {
                          name:
                            upiQuickCustName.trim() ||
                            upiQuickDepositor.trim() ||
                            upiQuickRequester.trim() ||
                            upiQuickCashReceiver.trim() ||
                            upiQuickCashGiver.trim() ||
                            upiQuickTransferReceiver.trim() ||
                            `Customer (${upiQuickCustPhone.trim() || upiQuickCustIdRef.trim()})`,
                          phone: upiQuickCustPhone.trim(),
                          aadhaarLast4: '',
                          pan: '',
                          serviceType: 'UPI Scanner Receipt',
                          amount: amt,
                          photoDataUrl: upiQuickCustPhoto || '',
                          docPhotoDataUrl: upiQuickDocPhoto || undefined,
                          govDocType:
                            upiQuickDocPhoto || upiQuickGovDocLabel.trim()
                              ? upiQuickGovDocType
                              : undefined,
                          govDocLabel: upiQuickGovDocLabel.trim() || undefined,
                          signatureDataUrl: upiQuickSignature || undefined,
                          note: upiCrossNote,
                          staff,
                          accountId: targetAccId,
                        }
                      : undefined,
                  });
                } else {
                  const quickFee = Math.max(0, Number(upiQuickFee || 0));
                  const cashTarget =
                    defaultCashAcc && upiQuickToAcc === defaultCashAcc.id;
                  onTriggerScannerConfirm({
                    id: `manual_upi_debit_${Date.now()}`,
                    flow: 'upi_debit',
                    scannerName: cashTarget
                      ? `Money Transfer (${accounts.find((a) => a.id === effectiveUpiDebitFrom)?.name || 'UPI/Bank'} → ${defaultCashAcc?.name || 'Cash Galla'})`
                      : 'UPI Transfer (Auto Debit)',
                    linkedAccountId: effectiveUpiDebitFrom,
                    counterpartyAccountId: upiQuickToAcc || undefined,
                    purposeType: cashTarget ? 'money_transfer' : undefined,
                    itrClass: upiQuickItr,
                    amount: amt,
                    fee: quickFee,
                    includeCommissionInCashGalla: quickFee > 0 && upiQuickIncludeCashComm,
                    includeCommissionInVyapar: quickFee > 0 && upiQuickIncludeVyaparComm,
                    vyaparAccountId: vyaparAcc?.id,
                    note: upiCrossNote || (cashTarget ? 'Money Transfer / UPI Out' : 'Outgoing UPI Transfer'),
                    timestamp: new Date().toISOString(),
                    customerRegisterMeta: regMeta,
                    kycCustomer: hasRegCust
                      ? {
                          name:
                            upiQuickCustName.trim() ||
                            upiQuickDepositor.trim() ||
                            upiQuickRequester.trim() ||
                            upiQuickCashReceiver.trim() ||
                            upiQuickCashGiver.trim() ||
                            upiQuickTransferReceiver.trim() ||
                            `Customer (${upiQuickCustPhone.trim() || upiQuickCustIdRef.trim()})`,
                          phone: upiQuickCustPhone.trim(),
                          aadhaarLast4: '',
                          pan: '',
                          serviceType: 'UPI Transfer',
                          amount: amt,
                          photoDataUrl: upiQuickCustPhoto || '',
                          docPhotoDataUrl: upiQuickDocPhoto || undefined,
                          govDocType:
                            upiQuickDocPhoto || upiQuickGovDocLabel.trim()
                              ? upiQuickGovDocType
                              : undefined,
                          govDocLabel: upiQuickGovDocLabel.trim() || undefined,
                          signatureDataUrl: upiQuickSignature || undefined,
                          note: upiCrossNote,
                          staff,
                          accountId: effectiveUpiDebitFrom,
                        }
                      : undefined,
                  });
                }
                setUpiQuickAmt('');
                setUpiQuickFee('');
                setUpiQuickNote('');
                setUpiQuickCustName('');
                setUpiQuickCustPhone('');
                setUpiQuickCustIdRef('');
                setUpiQuickCustPhoto('');
                setUpiQuickDocPhoto('');
                setUpiQuickGovDocType('aadhaar');
                setUpiQuickGovDocLabel('');
                setUpiQuickSignature('');
                setUpiQuickProofOpen(false);
                setUpiQuickDepositor('');
                setUpiQuickRequester('');
                setUpiQuickTransferReceiver('');
                setUpiQuickCashReceiver('');
                setUpiQuickCashGiver('');
                setUpiQuickManualExternal(false);
                setUpiQuickIncludeCashComm(true);
                setUpiQuickIncludeVyaparComm(true);
                setUpiQuickMode('none');
              }}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white ${
                upiQuickMode === 'scanner_credit'
                  ? 'bg-emerald-700 hover:bg-emerald-800'
                  : 'bg-rose-700 hover:bg-rose-800'
              }`}
            >
              {upiQuickMode === 'scanner_credit'
                ? 'Confirm Scanner Credit ("Kya ye sahi hai?") →'
                : 'Confirm UPI Debit ("Kya ye sahi hai?") →'}
            </button>
          </div>
        </div>
      )}

      {/* Hide lower form while inline UPI Payment / Scanner Payment card is active (prevents duplicate Portal/Cash Galla block) */}
      {upiQuickMode === 'none' && (
      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        {mode === 'aeps' && (
          <div className="space-y-3">
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700">
                  1. Select Portal / UPI App / Account (+Dr. Balance Aaya) · 2. Cash Galla se gaya (Cash Out −)
                </label>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums ${
                    cashGallaVisual ? cashGallaVisual.textClass : 'text-slate-700'
                  }`}
                >
                  💵 Cash Galla se gaya: {cashGallaVisual ? formatRawBalance(cashGallaVisual.raw) : '₹0'}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <label className="mb-1 block text-[11px] font-bold text-teal-800">
                    Portal / UPI App / Account Selector (+Dr. Balance Aaya)
                  </label>
                  <select
                    value={effectiveTo}
                    onChange={(e) => setToAcc(e.target.value)}
                    className="h-11 w-full rounded-xl border border-teal-300 bg-white px-3 text-sm font-semibold text-slate-900"
                  >
                    {nonSpecialAccounts.map(renderAccountOption)}
                  </select>
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between gap-1">
                    <label className="text-[11px] font-bold text-rose-800">
                      Cash Galla se gaya (Cash Out −)
                    </label>
                    {defaultCashAcc && effectiveFrom !== defaultCashAcc.id && (
                      <button
                        type="button"
                        onClick={() => setFromAcc(defaultCashAcc.id)}
                        className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 hover:bg-amber-100"
                      >
                        Reset Cash Galla
                      </button>
                    )}
                  </div>
                  <select
                    value={effectiveFrom}
                    onChange={(e) => setFromAcc(e.target.value)}
                    aria-label="Cash Galla se gaya Account"
                    className={`h-11 w-full rounded-xl border px-3 text-xs font-semibold ${
                      defaultCashAcc && effectiveFrom === defaultCashAcc.id
                        ? 'border-amber-400 bg-amber-50/60 text-amber-950'
                        : 'border-slate-300 bg-slate-50 text-slate-700'
                    }`}
                  >
                    {nonSpecialAccounts.map(renderAccountOption)}
                  </select>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-start">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Amount (₹)
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="e.g. 5000"
                  className="h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Commission / Fee (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={fee}
                  onChange={(e) => setFee(e.target.value)}
                  placeholder="e.g. 50"
                  className="h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm text-slate-900"
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {FEE_CHIPS.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setFee(String(val))}
                      className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold transition-colors ${
                        Number(fee) === val && fee !== ''
                          ? 'border-teal-600 bg-teal-50 text-teal-800'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      ₹{val}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-slate-600">
                    Customer Name / Mobile (Register)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setKycOpen(true)}
                      className="text-[11px] font-semibold text-blue-700 hover:underline"
                    >
                      + Roles / KYC
                    </button>
                    <button
                      type="button"
                      onClick={() => setKycLookupOpen(true)}
                      className="text-[11px] font-semibold text-indigo-700 hover:underline"
                    >
                      🔍 Lookup Saved KYC
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  value={customerQuickInfo}
                  onChange={(e) => setCustomerQuickInfo(e.target.value)}
                  placeholder="Name / Mobile (auto-logs to Register)"
                  className="h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900"
                />
                <div className="mt-1.5 flex items-center gap-1.5">
                  <input
                    type="text"
                    value={custJanAadhaar}
                    onChange={(e) => setCustJanAadhaar(e.target.value)}
                    placeholder="ID / Aadhaar / UTR Ref"
                    className="h-8 flex-1 rounded-lg border border-slate-300 px-2.5 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => kycPhotoRef.current?.click()}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    {custPhoto ? 'Photo ✓' : 'Photo'}
                  </button>
                  {custPhoto && (
                    <img
                      src={custPhoto}
                      alt="Customer"
                      className="h-8 w-8 rounded border border-slate-300 object-cover shrink-0"
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {mode === 'dmt' && (
          <div className="space-y-3">
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700">
                  1. From Portal / UPI / Bank (Cr. − Money Out) · 2. Cash Received In (Dr. +)
                </label>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums ${
                    cashGallaVisual ? cashGallaVisual.textClass : 'text-slate-700'
                  }`}
                >
                  💵 Cash Galla: {cashGallaVisual ? formatRawBalance(cashGallaVisual.raw) : '₹0'}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-rose-800">
                    1. From Portal / UPI / Bank (Cr. −)
                  </label>
                  <select
                    value={effectiveFrom}
                    onChange={(e) => setFromAcc(e.target.value)}
                    className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
                  >
                    {nonSpecialAccounts.map(renderAccountOption)}
                  </select>
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between gap-1">
                    <label className="text-[11px] font-bold text-blue-800">
                      2. Cash Received In / Target A/c (+Dr.)
                    </label>
                    {defaultCashAcc && effectiveTo !== defaultCashAcc.id && (
                      <button
                        type="button"
                        onClick={() => setToAcc(defaultCashAcc.id)}
                        className="rounded border border-blue-300 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-900 hover:bg-blue-100"
                      >
                        Reset Cash Galla
                      </button>
                    )}
                  </div>
                  <select
                    value={effectiveTo}
                    onChange={(e) => setToAcc(e.target.value)}
                    className={`h-11 w-full rounded-xl border px-3 text-sm font-semibold ${
                      defaultCashAcc && effectiveTo === defaultCashAcc.id
                        ? 'border-blue-400 bg-blue-50/50 text-blue-950'
                        : 'border-slate-300 bg-white text-slate-900'
                    }`}
                  >
                    {nonSpecialAccounts.map(renderAccountOption)}
                  </select>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-start">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Transfer Amount (₹)
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={amount}
                  onChange={(e) => {
                    const val = e.target.value;
                    setAmount(val);
                    if (Number(val || 0) > 0 && !toAcc && defaultCashAcc && effectiveFrom !== defaultCashAcc.id) {
                      setToAcc(defaultCashAcc.id);
                    }
                  }}
                  placeholder="e.g. 5000"
                  className="h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Commission / Fee (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={fee}
                  onChange={(e) => setFee(e.target.value)}
                  placeholder="e.g. 50"
                  className="h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm text-slate-900"
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {FEE_CHIPS.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setFee(String(val))}
                      className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold transition-colors ${
                        Number(fee) === val && fee !== ''
                          ? 'border-indigo-700 bg-indigo-50 text-indigo-800'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      ₹{val}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-slate-600">
                    Customer Name / Mobile (Register)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setKycOpen(true)}
                      className="text-[11px] font-semibold text-blue-700 hover:underline"
                    >
                      + Roles / KYC
                    </button>
                    <button
                      type="button"
                      onClick={() => setKycLookupOpen(true)}
                      className="text-[11px] font-semibold text-indigo-700 hover:underline"
                    >
                      🔍 Lookup Saved KYC
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  value={customerQuickInfo}
                  onChange={(e) => setCustomerQuickInfo(e.target.value)}
                  placeholder="Name / Mobile (auto-logs to Register)"
                  className="h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900"
                />
                <div className="mt-1.5 flex items-center gap-1.5">
                  <input
                    type="text"
                    value={custJanAadhaar}
                    onChange={(e) => setCustJanAadhaar(e.target.value)}
                    placeholder="ID / A/c No. / UTR Ref"
                    className="h-8 flex-1 rounded-lg border border-slate-300 px-2.5 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => kycPhotoRef.current?.click()}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    {custPhoto ? 'Photo ✓' : 'Photo'}
                  </button>
                  {custPhoto && (
                    <img
                      src={custPhoto}
                      alt="Customer"
                      className="h-8 w-8 rounded border border-slate-300 object-cover shrink-0"
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {(mode === 'credit_card' || mode === 'debit_card') && (
          <div className="space-y-3 rounded-xl border border-amber-200/80 bg-amber-50/30 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-slate-900">
                  {mode === 'credit_card'
                    ? '💳 Credit Card Withdrawal / Account Transfer'
                    : '💳 Debit Card Withdrawal / Account Transfer'}
                </span>
                <span
                  className={`font-mono text-xs font-bold tabular-nums ${
                    cashGallaVisual ? cashGallaVisual.textClass : 'text-slate-600'
                  }`}
                >
                  Cash Galla: {cashGallaVisual ? formatRawBalance(cashGallaVisual.raw) : '₹0'}
                </span>
              </div>

              {/* Payout Choice: Cash Diya vs Account Transfer */}
              <div className="flex items-center gap-1 rounded-xl bg-white p-1 border border-slate-200">
                <button
                  type="button"
                  onClick={() => handleCardPayoutSwitch('cash_diya')}
                  className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-bold transition-colors ${
                    cardPayoutType === 'cash_diya'
                      ? 'bg-emerald-700 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  💵 Cash Diya (Cash Out)
                </button>
                <button
                  type="button"
                  onClick={() => handleCardPayoutSwitch('account_transfer')}
                  className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-bold transition-colors ${
                    cardPayoutType === 'account_transfer'
                      ? 'bg-blue-700 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  🏦 Account Transfer
                </button>
              </div>
            </div>

            {cardPayoutType === 'cash_diya' ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <label className="mb-1 block text-[11px] font-bold text-teal-800">
                    1. Settlement Portal / Bank / Card Account (+Dr. Balance Aaya)
                  </label>
                  <select
                    value={effectiveTo}
                    onChange={(e) => setToAcc(e.target.value)}
                    className="h-11 w-full rounded-xl border border-teal-300 bg-white px-3 text-sm font-semibold text-slate-900"
                  >
                    {nonSpecialAccounts.map(renderAccountOption)}
                  </select>
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between gap-1">
                    <label className="text-[11px] font-bold text-rose-800">
                      2. Cash Diya From (Cash Galla −)
                    </label>
                    {defaultCashAcc && effectiveFrom !== defaultCashAcc.id && (
                      <button
                        type="button"
                        onClick={() => setFromAcc(defaultCashAcc.id)}
                        className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 hover:bg-amber-100"
                      >
                        Reset Cash Galla
                      </button>
                    )}
                  </div>
                  <select
                    value={effectiveFrom}
                    onChange={(e) => setFromAcc(e.target.value)}
                    className={`h-11 w-full rounded-xl border px-3 text-xs font-semibold ${
                      defaultCashAcc && effectiveFrom === defaultCashAcc.id
                        ? 'border-amber-400 bg-amber-50/70 text-amber-950'
                        : 'border-slate-300 bg-white text-slate-800'
                    }`}
                  >
                    {nonSpecialAccounts.map(renderAccountOption)}
                  </select>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-700">Transfer To Whose Account?</span>
                  <button
                    type="button"
                    onClick={() => setTransferRecipientScope('same_customer')}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${
                      transferRecipientScope === 'same_customer'
                        ? 'border-blue-700 bg-blue-700 text-white'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    👤 Same Customer Account
                  </button>
                  <button
                    type="button"
                    onClick={() => setTransferRecipientScope('other_person')}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${
                      transferRecipientScope === 'other_person'
                        ? 'border-indigo-700 bg-indigo-700 text-white'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    👥 Another Person&apos;s Account
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-700">
                      1. Paid From Card / Bank / Portal (Cr. −)
                    </label>
                    <select
                      value={effectiveFrom}
                      onChange={(e) => setFromAcc(e.target.value)}
                      className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
                    >
                      {nonSpecialAccounts.map(renderAccountOption)}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-blue-800">
                      2. Destination (External Bank/UPI OR Shop Khata +Dr.)
                    </label>
                    <select
                      value={effectiveTo}
                      onChange={(e) => setToAcc(e.target.value)}
                      className="h-11 w-full rounded-xl border border-blue-300 bg-white px-3 text-sm font-semibold text-slate-900"
                    >
                      <option value="__external__">
                        🏦 External {transferRecipientScope === 'same_customer' ? "Customer's" : "Other Person's"} Bank / UPI Account (Cr. − Only)
                      </option>
                      {nonSpecialAccounts
                        .filter((a) => a.id !== effectiveFrom)
                        .map(renderAccountOption)}
                    </select>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-start">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Amount (₹) *
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="e.g. 5000"
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-sm font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Commission / Fee (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={fee}
                  onChange={(e) => setFee(e.target.value)}
                  placeholder="e.g. 100"
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900"
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {FEE_CHIPS.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setFee(String(val))}
                      className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold transition-colors ${
                        Number(fee) === val && fee !== ''
                          ? 'border-amber-700 bg-amber-100 text-amber-900'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      ₹{val}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Card Bank / Last 4 (Optional)
                </label>
                <input
                  type="text"
                  value={cardInfoText}
                  onChange={(e) => setCardInfoText(e.target.value)}
                  placeholder="e.g. HDFC Visa *4321"
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-900"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-slate-600">
                    Customer Name / Mobile (Register)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setKycOpen(true)}
                      className="text-[11px] font-semibold text-blue-700 hover:underline"
                    >
                      + Roles / KYC
                    </button>
                    <button
                      type="button"
                      onClick={() => setKycLookupOpen(true)}
                      className="text-[11px] font-semibold text-indigo-700 hover:underline"
                    >
                      🔍 Lookup KYC
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  value={customerQuickInfo}
                  onChange={(e) => setCustomerQuickInfo(e.target.value)}
                  placeholder="Name / Mobile (logs to Register)"
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
                />
                <div className="mt-1.5 flex items-center gap-1.5">
                  <input
                    type="text"
                    value={custJanAadhaar}
                    onChange={(e) => setCustJanAadhaar(e.target.value)}
                    placeholder="ID / Aadhaar / UTR Ref"
                    className="h-8 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => kycPhotoRef.current?.click()}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    {custPhoto ? 'Photo ✓' : 'Photo'}
                  </button>
                  {custPhoto && (
                    <img
                      src={custPhoto}
                      alt="Customer"
                      className="h-8 w-8 rounded border border-slate-300 object-cover shrink-0"
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Unified Cross-Person Roles, Signature & Gov Doc are integrated inside the Customer KYC section below */}

        {mode === 'debit' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { id: 'dukan_kharch' as const, label: '🏪 Dukan Kharch' },
                { id: 'loan_emi' as const, label: '🏦 Loan EMI & Byaj' },
                { id: 'ghar_kharch' as const, label: '🏠 Ghar Kharch' },
                { id: 'party_other' as const, label: '➖ Party / Other' },
              ].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setItrClass(c.id)}
                  className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                    itrClass === c.id
                      ? 'border-blue-700 bg-blue-50 text-blue-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            {itrClass === 'loan_emi' ? (
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 rounded-xl border border-rose-200 bg-rose-50/40 p-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Loan / Credit Card (Bucket 3)
                  </label>
                  <select
                    value={effectiveLoanLiability}
                    onChange={(e) => setLoanLiabilityAcc(e.target.value)}
                    className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    {accounts.map(renderAccountOption)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Paid From (Cash / Bank)
                  </label>
                  <select
                    value={effectivePaidFrom}
                    onChange={(e) => setPaidFromAcc(e.target.value)}
                    className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    {accounts.map(renderAccountOption)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Principal (Reduces Liability ₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={loanPrincipal}
                    onChange={(e) => setLoanPrincipal(e.target.value)}
                    placeholder="e.g. 8500"
                    className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Interest / Byaj (ITR Expense ₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={loanInterest}
                    onChange={(e) => setLoanInterest(e.target.value)}
                    placeholder="e.g. 1500"
                    className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-sm font-semibold"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Debit Account (Dr. Khata)
                  </label>
                  <select
                    value={effectiveFrom}
                    onChange={(e) => setFromAcc(e.target.value)}
                    className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
                  >
                    {accounts.map(renderAccountOption)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Amount (₹)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="e.g. 1200"
                    className="h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm font-semibold text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Customer / Party Name (Optional)
                  </label>
                  <input
                    type="text"
                    value={customerQuickInfo}
                    onChange={(e) => setCustomerQuickInfo(e.target.value)}
                    placeholder="Party / Purpose"
                    className="h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {mode === 'credit' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Credit Account (Cr. Jama Khata)
              </label>
              <select
                value={effectiveFrom}
                onChange={(e) => setFromAcc(e.target.value)}
                className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
              >
                {accounts.map(renderAccountOption)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Credit Amount (₹)
              </label>
              <input
                type="number"
                min="1"
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 2500"
                className="h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm font-semibold text-slate-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Fee / Commission (Optional ₹)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={fee}
                onChange={(e) => setFee(e.target.value)}
                placeholder="0"
                className="h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm text-slate-900"
              />
            </div>
          </div>
        )}

        {mode === 'transfer' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-700">
                TRANSFER (Khate Se Khate) — Cr. From Account (−) · Dr. To Account (+)
              </label>
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums ${
                  cashGallaVisual ? cashGallaVisual.textClass : 'text-slate-700'
                }`}
              >
                💵 Cash Galla: {cashGallaVisual ? formatRawBalance(cashGallaVisual.raw) : '₹0'}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-start">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  From Account (Cr. — Money Out)
                </label>
                <select
                  value={effectiveFrom}
                  onChange={(e) => setFromAcc(e.target.value)}
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
                >
                  {nonSpecialAccounts.map(renderAccountOption)}
                </select>
              </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-1">
                <label className="text-xs font-medium text-slate-600">
                  To Account (Dr. — Money In)
                </label>
                {defaultCashAcc && effectiveFrom !== defaultCashAcc.id && (
                  <button
                    type="button"
                    onClick={() => setToAcc(defaultCashAcc.id)}
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                      effectiveTo === defaultCashAcc.id
                        ? 'border-blue-700 bg-blue-600 text-white'
                        : 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                    }`}
                  >
                    💵 Cash Galla
                  </button>
                )}
              </div>
              <select
                value={effectiveTo}
                onChange={(e) => setToAcc(e.target.value)}
                className={`h-11 w-full rounded-xl border px-3 text-sm ${
                  defaultCashAcc && effectiveTo === defaultCashAcc.id
                    ? 'border-blue-400 bg-blue-50/50 font-semibold text-blue-950'
                    : 'border-slate-300 bg-white text-slate-900'
                }`}
              >
                {nonSpecialAccounts.map(renderAccountOption)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Transfer Amount (₹)
              </label>
              <input
                type="number"
                min="1"
                step="any"
                value={amount}
                onChange={(e) => {
                  const val = e.target.value;
                  setAmount(val);
                  if (Number(val || 0) > 0 && !toAcc && defaultCashAcc && effectiveFrom !== defaultCashAcc.id) {
                    setToAcc(defaultCashAcc.id);
                  }
                }}
                placeholder="e.g. 2000"
                className="h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm font-semibold text-slate-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-emerald-800">
                Commission (₹)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={fee}
                onChange={(e) => setFee(e.target.value)}
                placeholder="e.g. 20"
                className="h-11 w-full rounded-xl border border-emerald-300 bg-emerald-50/30 px-3 font-mono text-sm font-semibold text-emerald-900"
              />
              <div className="mt-1.5 flex flex-wrap gap-1">
                {FEE_CHIPS.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setFee(String(val))}
                    className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold transition-colors ${
                      Number(fee) === val && fee !== ''
                        ? 'border-emerald-700 bg-emerald-100 text-emerald-900'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    ₹{val}
                  </button>
                ))}
              </div>
            </div>
          </div>
          </div>
        )}

        {/* Narration */}
        <div>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Walk-in Portal Service / Narration / UTR / Purpose..."
            className="h-10 w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900"
          />
        </div>

        {/* Live Account Balance & Projected Impact Strip */}
        {(() => {
          const previewItems: Array<{ acc: ShopAccount; delta: number; role: string }> = [];
          const pAmt = Number(amount || 0);
          const pFee = Math.max(0, Number(fee || 0));
          const pPrin = Number(loanPrincipal || 0);
          const pInt = Number(loanInterest || 0);
          const byId = (id: string) => accounts.find((a) => a.id === id);

          if (mode === 'aeps' || ((mode === 'credit_card' || mode === 'debit_card') && cardPayoutType === 'cash_diya')) {
            const portal = byId(effectiveTo);
            const cash = byId(effectiveFrom);
            if (portal) previewItems.push({ acc: portal, delta: pAmt > 0 ? -pAmt : 0, role: 'Portal / Card Pool (Dr.+)' });
            if (cash && cash.id !== portal?.id) {
              const cashIsDefault = defaultCashAcc?.id === cash.id;
              previewItems.push({
                acc: cash,
                delta: pAmt > 0 ? (cashIsDefault ? pAmt - pFee : pAmt) : 0,
                role: 'Cash Diya (Cr.−)',
              });
            }
            if (pFee > 0 && defaultCashAcc && defaultCashAcc.id !== effectiveFrom) {
              previewItems.push({ acc: defaultCashAcc, delta: -pFee, role: 'Comm → Cash Galla (+Dr.)' });
            }
          } else if (mode === 'credit_card' || mode === 'debit_card') {
            const fromA = byId(effectiveFrom);
            const toA = effectiveTo && effectiveTo !== '__external__' ? byId(effectiveTo) : undefined;
            if (fromA) previewItems.push({ acc: fromA, delta: pAmt > 0 ? pAmt : 0, role: 'Paid From (Cr.−)' });
            if (toA && toA.id !== fromA?.id) {
              const cashIsTo = defaultCashAcc?.id === toA.id;
              previewItems.push({
                acc: toA,
                delta: pAmt > 0 ? (cashIsTo ? -(pAmt + pFee) : -pAmt) : 0,
                role: 'Target A/c (+Dr.)',
              });
            }
            if (pFee > 0 && defaultCashAcc && defaultCashAcc.id !== toA?.id) {
              previewItems.push({ acc: defaultCashAcc, delta: -pFee, role: 'Comm → Cash Galla (+Dr.)' });
            }
          } else if (mode === 'dmt') {
            const portal = byId(effectiveFrom);
            const cash = byId(effectiveTo);
            if (portal) previewItems.push({ acc: portal, delta: pAmt > 0 ? pAmt : 0, role: 'Portal (Cr.−)' });
            if (cash && cash.id !== portal?.id) {
              const cashIsDefault = defaultCashAcc?.id === cash.id;
              previewItems.push({
                acc: cash,
                delta: pAmt > 0 ? (cashIsDefault ? -(pAmt + pFee) : -pAmt) : 0,
                role: 'Cash In (Dr.+)',
              });
            }
            if (pFee > 0 && defaultCashAcc && defaultCashAcc.id !== effectiveTo) {
              previewItems.push({ acc: defaultCashAcc, delta: -pFee, role: 'Comm → Cash Galla (+Dr.)' });
            }
          } else if (mode === 'debit') {
            if (itrClass === 'loan_emi') {
              const paidAcc = byId(effectivePaidFrom);
              const loanAcc = byId(effectiveLoanLiability);
              const totalOut = pPrin + pInt || pAmt;
              if (paidAcc) previewItems.push({ acc: paidAcc, delta: totalOut > 0 ? totalOut : 0, role: 'Paid From (Cr.−)' });
              if (loanAcc && loanAcc.id !== paidAcc?.id) {
                previewItems.push({ acc: loanAcc, delta: pPrin > 0 ? -pPrin : 0, role: 'Loan Principal (Dr.+)' });
              }
            } else {
              const acc = byId(effectiveFrom);
              if (acc) previewItems.push({ acc, delta: pAmt > 0 ? -pAmt : 0, role: 'Debit (Dr.)' });
            }
          } else if (mode === 'credit') {
            const acc = byId(effectiveFrom);
            if (acc) previewItems.push({ acc, delta: pAmt > 0 ? pAmt : 0, role: 'Credit (Cr.)' });
            if (pFee > 0 && defaultCashAcc) {
              previewItems.push({ acc: defaultCashAcc, delta: -pFee, role: 'Comm → Cash Galla (+Dr.)' });
            }
          } else {
            const fromA = byId(effectiveFrom);
            const toA = byId(effectiveTo);
            if (fromA) previewItems.push({ acc: fromA, delta: pAmt > 0 ? pAmt : 0, role: 'From (Cr.−)' });
            if (toA && toA.id !== fromA?.id) {
              const extraComm = pFee > 0 && defaultCashAcc?.id === toA.id ? pFee : 0;
              previewItems.push({ acc: toA, delta: pAmt > 0 ? -(pAmt + extraComm) : 0, role: 'To (Dr.+)' });
            }
            if (pFee > 0 && defaultCashAcc && defaultCashAcc.id !== effectiveTo) {
              previewItems.push({ acc: defaultCashAcc, delta: -pFee, role: 'Comm → Cash Galla (+Dr.)' });
            }
          }

          if (pFee > 0) {
            const previewVyapar: ShopAccount = vyaparAcc || {
              id: '__vyapar_new__',
              shop_id: accounts[0]?.shop_id || 'DHANLAXMI-SHOP',
              name: 'Vyapar (Auto Under Assets)',
              category: 'Vyapar Khata::vyapar',
              opening: 0,
              balance: 0,
            };
            previewItems.push({ acc: previewVyapar, delta: -pFee, role: 'Comm → Vyapar (Assets +Dr.)' });
          }

          if (previewItems.length === 0) return null;
          return (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
              <span className="font-bold text-slate-600 mr-1">Selected A/c Live Status:</span>
              {previewItems.map(({ acc, delta, role }) => {
                const curVisual = getAccountVisualMeta(acc);
                const nextRaw = curVisual.raw + delta;
                const nextVisual = getAccountVisualMeta({ ...acc, balance: nextRaw });
                return (
                  <div
                    key={`${acc.id}-${role}`}
                    className={`inline-flex flex-wrap items-center gap-1.5 rounded-lg border px-2.5 py-1 ${curVisual.cardAccentClass}`}
                  >
                    <span className="font-bold text-slate-900">{acc.name}</span>
                    <span className="text-[10px] font-semibold text-slate-500">({role})</span>
                    <span className={`font-mono font-bold ${curVisual.textClass}`}>
                      {formatRawBalance(curVisual.raw)}
                    </span>
                    {delta !== 0 && (
                      <>
                        <span className="text-slate-400">→</span>
                        <span className={`font-mono font-bold ${nextVisual.textClass}`}>
                          {formatRawBalance(nextRaw)}
                        </span>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })()}

        {/* Unified Customer KYC + Cross-Person Roles + Photo + Signature + Gov Doc */}
        <div>
          <button
            type="button"
            onClick={() => setKycOpen(!kycOpen)}
            className="flex h-11 w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <span className="flex items-center gap-2 truncate">
              <UserCheck className="h-4 w-4 text-blue-700 shrink-0" />
              {(() => {
                const roleFilledCount = [
                  depositorName,
                  transferReceiverName,
                  requesterName,
                  cashReceiverName,
                  cashGiverName,
                ].filter((v) => v.trim().length > 0).length;
                const proofCount =
                  (custPhoto ? 1 : 0) + (custSignature ? 1 : 0) + (custDocPhoto ? 1 : 0);
                if (loadedKycId && custName) {
                  return `✓ Customer KYC: ${custName}${custPhone ? ` (${custPhone})` : ''}${
                    roleFilledCount > 0 ? ` · ${roleFilledCount} Roles` : ''
                  }${proofCount > 0 ? ` · ${proofCount} Proofs` : ''}`;
                }
                if (roleFilledCount > 0 || proofCount > 0 || custName.trim()) {
                  return `✓ Customer KYC & Cross-Person Details (${[
                    custName.trim() || '',
                    roleFilledCount > 0 ? `${roleFilledCount} Cross-Person Roles` : '',
                    custPhoto ? 'Photo' : '',
                    custSignature ? 'Sign' : '',
                    custDocPhoto ? 'Gov Doc' : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')})`;
                }
                return '📷 Customer KYC, Cross-Person Roles (Dalwaya / Mangwaya / Cash), Photo, Signature & Gov Doc';
              })()}
            </span>
            <span className="inline-flex items-center gap-1 text-slate-500 shrink-0">
              {kycOpen ? 'Collapse' : 'Expand'}
              {kycOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </span>
          </button>

          {kycOpen && (
            <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-700">
                  Customer KYC &amp; Cross-Person Details (Synced to Supabase · Register + A4 KYC Slip)
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setKycLookupOpen(true)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                  >
                    <Search className="h-3.5 w-3.5" />
                    Search Saved KYC
                  </button>
                  <input
                    ref={kycPhotoRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleKycPhotoUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => kycPhotoRef.current?.click()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {custPhoto ? 'Change Photo' : 'Capture / Upload Photo (<150KB)'}
                  </button>
                </div>
              </div>

              {/* All 5 Cross-Person Roles Directly Inside Customer KYC */}
              <div className="rounded-xl border border-indigo-200 bg-white p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-indigo-950">
                    👥 Cross-Person Roles (Optional — All 5 Roles Logged to Customer Register)
                  </span>
                  {(depositorName.trim() ||
                    transferReceiverName.trim() ||
                    requesterName.trim() ||
                    cashReceiverName.trim() ||
                    cashGiverName.trim()) && (
                    <span className="text-[11px] font-semibold text-emerald-700">
                      ✓ Recorded for Register
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-xs">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Kisne Dalwaya
                    </label>
                    <input
                      type="text"
                      value={depositorName}
                      onChange={(e) => setDepositorName(e.target.value)}
                      placeholder="Depositor / Sender"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-blue-800">
                      Kisko Dalwaya / Transfer Kiya
                    </label>
                    <input
                      type="text"
                      value={transferReceiverName}
                      onChange={(e) => setTransferReceiverName(e.target.value)}
                      placeholder="Beneficiary / A/c"
                      className="h-9 w-full rounded-lg border border-blue-200 bg-blue-50/20 px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Kisse Mangwaya
                    </label>
                    <input
                      type="text"
                      value={requesterName}
                      onChange={(e) => setRequesterName(e.target.value)}
                      placeholder="Who requested"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Cash Kisne Liya
                    </label>
                    <input
                      type="text"
                      value={cashReceiverName}
                      onChange={(e) => setCashReceiverName(e.target.value)}
                      placeholder="Who took cash"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Cash Kisne Diya
                    </label>
                    <input
                      type="text"
                      value={cashGiverName}
                      onChange={(e) => setCashGiverName(e.target.value)}
                      placeholder="Who gave cash"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  placeholder="Customer Full Name *"
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                />
                <input
                  type="text"
                  value={custFather}
                  onChange={(e) => setCustFather(e.target.value)}
                  placeholder="Father / Husband Name"
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                />
                <input
                  type="tel"
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                  placeholder="Mobile Number"
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm"
                />
                <input
                  type="text"
                  maxLength={12}
                  value={custAadhaarFull}
                  onChange={(e) => {
                    const d = e.target.value.replace(/\D/g, '').slice(0, 12);
                    setCustAadhaarFull(d);
                    if (d.length >= 4) setCustAadhaar4(d.slice(-4));
                  }}
                  placeholder="12-Digit Aadhaar (Optional)"
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm"
                />
                <input
                  type="text"
                  maxLength={4}
                  value={custAadhaar4}
                  onChange={(e) => setCustAadhaar4(e.target.value.replace(/\D/g, ''))}
                  placeholder="Aadhaar Last 4"
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm"
                />
                <input
                  type="text"
                  value={custVillage}
                  onChange={(e) => setCustVillage(e.target.value)}
                  placeholder="Village / Address"
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                />
                <input
                  type="text"
                  maxLength={10}
                  value={custPan}
                  onChange={(e) => setCustPan(e.target.value.toUpperCase())}
                  placeholder="PAN (Optional)"
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm uppercase"
                />
                <input
                  type="text"
                  value={custJanAadhaar}
                  onChange={(e) => setCustJanAadhaar(e.target.value)}
                  placeholder="Jan Aadhaar / A/c No."
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={custService}
                  onChange={(e) => setCustService(e.target.value)}
                  placeholder="Service Type"
                  className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                />
                {loadedKycId && (
                  <div className="flex items-center justify-between rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
                    <span className="truncate font-semibold">
                      Using Saved Profile ({loadedKycId})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setLoadedKycId(undefined);
                        setLoadedKycSupabaseId(undefined);
                        setCustName('');
                        setCustFather('');
                        setCustPhone('');
                        setCustAadhaarFull('');
                        setCustAadhaar4('');
                        setCustVillage('');
                        setCustPan('');
                        setCustJanAadhaar('');
                        setCustPhoto('');
                        setCustDocPhoto('');
                        setCustGovDocType('aadhaar');
                        setCustGovDocLabel('');
                        setCustSignature('');
                      }}
                      className="text-[11px] font-bold text-indigo-700 hover:underline shrink-0 ml-2"
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>

              {custPhoto && (
                <div className="flex items-center gap-3 pt-1">
                  <img
                    src={custPhoto}
                    alt="Customer KYC Preview"
                    className="h-14 w-14 rounded-lg border border-slate-300 object-cover"
                  />
                  <span className="text-xs text-emerald-700 font-medium">
                    Compressed ({Math.round((custPhoto.length * 0.75) / 1024)} KB) · Ready for A4 KYC Slip
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
                <DigitalSignaturePad
                  value={custSignature}
                  onChange={setCustSignature}
                  compact
                />
                <GovDocPicker
                  docType={custGovDocType}
                  onDocTypeChange={setCustGovDocType}
                  docLabel={custGovDocLabel}
                  onDocLabelChange={setCustGovDocLabel}
                  docPhotoDataUrl={custDocPhoto}
                  onDocPhotoChange={setCustDocPhoto}
                  compact
                />
              </div>
            </div>
          )}
        </div>

        {feedback && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-sm ${
              feedback.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{feedback.msg}</span>
            </div>
            {lastSavedKyc && feedback.type === 'ok' && (
              <button
                type="button"
                onClick={() => downloadKycProofSlipPdf(lastSavedKyc)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <FileDown className="h-3.5 w-3.5" />
                Download A4 KYC Proof Slip PDF
              </button>
            )}
          </div>
        )}

        {/* Full-Width Submit Button */}
        <button
          type="submit"
          disabled={submitting}
          className={`inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold text-white disabled:opacity-60 transition-colors ${
            mode === 'credit'
              ? 'bg-emerald-700 hover:bg-emerald-800'
              : 'bg-blue-700 hover:bg-blue-800'
          }`}
        >
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {submitButtonLabel()}
        </button>
      </form>
      )}

      {/* "क्या यह सही है?" Confirmation Modal for Commission Auto-Add (Vyapar + Cash Galla) on AEPS / DMT / Transfer */}
      {pendingCommissionFormConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  क्या यह सही है? (Commission Auto-Add Preview)
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Principal: {formatINR(pendingCommissionFormConfirm.finalAmt)} · Commission:{' '}
                  <strong className="text-emerald-700">+{formatINR(pendingCommissionFormConfirm.parsedFee)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingCommissionFormConfirm(null)}
                disabled={submitting}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs">
              <div className="font-bold text-slate-800">Commission (+{formatINR(pendingCommissionFormConfirm.parsedFee)}) Auto-Add Targets:</div>
              <label className="flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2 font-semibold text-blue-950 cursor-pointer">
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={pendingCommissionFormConfirm.includeCashGalla}
                    onChange={(e) =>
                      setPendingCommissionFormConfirm({
                        ...pendingCommissionFormConfirm,
                        includeCashGalla: e.target.checked,
                      })
                    }
                  />
                  <span>💵 {defaultCashAcc?.name || 'Cash Galla'} (+{formatINR(pendingCommissionFormConfirm.parsedFee)} Dr.)</span>
                </span>
                {defaultCashAcc && (
                  <span className="font-mono text-[11px] text-blue-800">
                    {formatRawBalance(Number(defaultCashAcc.balance || 0))}
                  </span>
                )}
              </label>

              <label className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 font-semibold text-emerald-950 cursor-pointer">
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={pendingCommissionFormConfirm.includeVyapar}
                    onChange={(e) =>
                      setPendingCommissionFormConfirm({
                        ...pendingCommissionFormConfirm,
                        includeVyapar: e.target.checked,
                      })
                    }
                  />
                  <span>🟢 {vyaparAcc?.name || 'Vyapar (Auto Under Assets)'} (+{formatINR(pendingCommissionFormConfirm.parsedFee)} Dr.)</span>
                </span>
                <span className="font-mono text-[11px] text-emerald-700">
                  {vyaparAcc ? formatRawBalance(Number(vyaparAcc.balance || 0)) : 'New ₹0 → +Dr.'}
                </span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingCommissionFormConfirm(null)}
                disabled={submitting}
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  const snap = pendingCommissionFormConfirm;
                  setPendingCommissionFormConfirm(null);
                  if (
                    checkDuplicateBeforePost(
                      snap.resolvedMode,
                      snap.finalAmt,
                      snap.parsedFee,
                      snap.pPrincipal,
                      snap.pInterest,
                      snap.combinedNote,
                      snap.hasKyc,
                      snap.cleanFullAadhaar,
                      snap.includeCashGalla,
                      snap.includeVyapar
                    )
                  ) {
                    return;
                  }
                  await executePostEntry(
                    snap.resolvedMode,
                    snap.finalAmt,
                    snap.parsedFee,
                    snap.pPrincipal,
                    snap.pInterest,
                    snap.combinedNote,
                    snap.hasKyc,
                    snap.cleanFullAadhaar,
                    snap.includeCashGalla,
                    snap.includeVyapar
                  );
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-700 px-5 text-xs font-bold text-white hover:bg-emerald-800"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                Haan, Sahi Hai (Save Entry)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unified "क्या यह सही है?" CREDIT vs DEBIT Confirmation Modal for Single-Account Entries */}
      {pendingSingleConfirm && (() => {
        const targetAcc = accounts.find((a) => a.id === effectiveFrom);
        const curRaw = Number(targetAcc?.balance || 0);
        const delta =
          pendingSingleConfirm.chosenMode === 'credit'
            ? pendingSingleConfirm.finalAmt
            : -pendingSingleConfirm.finalAmt;
        const afterRaw = curRaw + delta;
        const curVis = targetAcc ? getAccountVisualMeta(targetAcc) : null;
        const afterVis = targetAcc
          ? getAccountVisualMeta({ ...targetAcc, balance: afterRaw })
          : null;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    क्या यह सही है? (Kya ye sahi hai?)
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {targetAcc?.name || effectiveFrom} · {formatINR(pendingSingleConfirm.finalAmt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingSingleConfirm(null)}
                  disabled={submitting}
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold text-slate-700">
                  <span>Apply DEBIT or CREDIT? (चुनें: Debit या Credit)</span>
                  {(pendingSingleConfirm.learnedReason ||
                    (targetAcc &&
                      matchesLearnedGreenDebitRule({
                        id: targetAcc.id,
                        name: targetAcc.name,
                        category: targetAcc.category,
                        bucket: getAccountBucket(targetAcc),
                      }).matched)) && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                      <Sparkles className="h-3 w-3" />
                      Green Debit Rule
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {(() => {
                    const bkt = targetAcc ? getAccountBucket(targetAcc) : 'bucket1';
                    const debLbl =
                      bkt === 'bucket1'
                        ? '🔵 DEBIT (+Asset Dr. · Aaya)'
                        : bkt === 'bucket3'
                        ? '🔵 DEBIT (−Loan Dr. · Chuka)'
                        : '🔴 DEBIT (+Udhari Dr. · Diya)';
                    const credLbl =
                      bkt === 'bucket1'
                        ? '🔴 CREDIT (−Asset Cr. · Gaya)'
                        : bkt === 'bucket3'
                        ? '🟢 CREDIT (+Loan Cr. · Liya)'
                        : '🟢 CREDIT (−Udhari Cr. · Jama)';
                    return (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingSingleConfirm({ ...pendingSingleConfirm, chosenMode: 'debit' })
                          }
                          className={`min-h-[40px] rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                            pendingSingleConfirm.chosenMode === 'debit'
                              ? 'border-blue-700 bg-blue-700 text-white'
                              : 'border-blue-200 bg-white text-blue-800 hover:bg-blue-50'
                          }`}
                        >
                          {debLbl}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingSingleConfirm({ ...pendingSingleConfirm, chosenMode: 'credit' })
                          }
                          className={`min-h-[40px] rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                            pendingSingleConfirm.chosenMode === 'credit'
                              ? 'border-emerald-700 bg-emerald-700 text-white'
                              : 'border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-50'
                          }`}
                        >
                          {credLbl}
                        </button>
                      </>
                    );
                  })()}
                </div>
              </div>

              {targetAcc && curVis && afterVis && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Current Balance:</span>
                    <span className={`font-mono font-semibold ${curVis.textClass}`}>
                      {formatRawBalance(curRaw)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">New Balance After Save:</span>
                    <span className={`font-mono font-bold ${afterVis.textClass}`}>
                      {formatRawBalance(afterRaw)}
                    </span>
                  </div>
                </div>
              )}

              {pendingSingleConfirm.parsedFee > 0 && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 space-y-2 text-xs">
                  <div className="font-bold text-slate-800">
                    Commission (+{formatINR(pendingSingleConfirm.parsedFee)}) Auto-Add Targets:
                  </div>
                  <label className="flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2 font-semibold text-blue-950 cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={pendingSingleConfirm.includeCashGalla}
                        onChange={(e) =>
                          setPendingSingleConfirm({
                            ...pendingSingleConfirm,
                            includeCashGalla: e.target.checked,
                          })
                        }
                      />
                      <span>💵 {defaultCashAcc?.name || 'Cash Galla'} (+{formatINR(pendingSingleConfirm.parsedFee)} Dr.)</span>
                    </span>
                  </label>
                  <label className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 font-semibold text-emerald-950 cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={pendingSingleConfirm.includeVyapar}
                        onChange={(e) =>
                          setPendingSingleConfirm({
                            ...pendingSingleConfirm,
                            includeVyapar: e.target.checked,
                          })
                        }
                      />
                      <span>🟢 {vyaparAcc?.name || 'Vyapar (Auto Under Assets)'} (+{formatINR(pendingSingleConfirm.parsedFee)} Dr.)</span>
                    </span>
                  </label>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingSingleConfirm(null)}
                  disabled={submitting}
                  className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={async () => {
                    const snap = pendingSingleConfirm;
                    setPendingSingleConfirm(null);
                    if (
                      checkDuplicateBeforePost(
                        snap.chosenMode,
                        snap.finalAmt,
                        snap.parsedFee,
                        snap.pPrincipal,
                        snap.pInterest,
                        snap.combinedNote,
                        snap.hasKyc,
                        snap.cleanFullAadhaar,
                        snap.includeCashGalla,
                        snap.includeVyapar
                      )
                    ) {
                      return;
                    }
                    await executePostEntry(
                      snap.chosenMode,
                      snap.finalAmt,
                      snap.parsedFee,
                      snap.pPrincipal,
                      snap.pInterest,
                      snap.combinedNote,
                      snap.hasKyc,
                      snap.cleanFullAadhaar,
                      snap.includeCashGalla,
                      snap.includeVyapar
                    );
                  }}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-5 text-xs font-bold text-white ${
                    pendingSingleConfirm.chosenMode === 'credit'
                      ? 'bg-emerald-700 hover:bg-emerald-800'
                      : 'bg-blue-700 hover:bg-blue-800'
                  }`}
                >
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Haan, Sahi Hai (Save Entry)
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Duplicate Entry Prevention & KYC Link-to-Existing Guard Modal */}
      {pendingDuplicateGuard && (() => {
        const latestMatch = pendingDuplicateGuard.existingMatches[0];
        const fromAccName =
          accounts.find((a) => a.id === latestMatch.from_account_id)?.name ||
          latestMatch.from_account_id;
        const toAccName =
          accounts.find((a) => a.id === latestMatch.to_account_id)?.name ||
          latestMatch.to_account_id;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
            <div className="w-full max-w-lg rounded-2xl border border-amber-300 bg-white p-5 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-extrabold text-amber-950">
                    Double Entry Guard — Same {formatINR(pendingDuplicateGuard.finalAmt)} Entry Already Exists!
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {pendingDuplicateGuard.hasKyc
                      ? 'Attach Customer KYC directly to this existing transaction so balance is NOT counted twice.'
                      : 'A matching entry was just posted. Confirm whether to attach or save separately.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingDuplicateGuard(null)}
                  disabled={submitting}
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs space-y-1">
                <div className="font-bold text-slate-900">
                  Existing Entry #{latestMatch.id}: {fromAccName}
                  {latestMatch.to_account_id !== latestMatch.from_account_id ? ` → ${toAccName}` : ''}
                </div>
                <div className="font-mono font-bold text-amber-900">
                  {formatINR(latestMatch.amount)} · {latestMatch.source} ·{' '}
                  {new Date(latestMatch.created_at).toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </div>
                <div className="text-slate-600 break-words">{latestMatch.note || '-'}</div>
              </div>

              <div className="flex flex-col gap-2">
                {pendingDuplicateGuard.hasKyc && onAttachKycToExistingTx && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={async () => {
                      const guard = pendingDuplicateGuard;
                      setSubmitting(true);
                      try {
                        const savedKyc = await onAttachKycToExistingTx(
                          latestMatch,
                          buildKycPayload(guard.finalAmt, guard.combinedNote, guard.cleanFullAadhaar)
                        );
                        setLastSavedKyc(savedKyc);
                        clearFormFieldsAfterSuccess();
                        setPendingDuplicateGuard(null);
                        setFeedback({
                          type: 'ok',
                          msg: `Customer KYC "${savedKyc.name}" linked to Entry #${latestMatch.id} (${formatINR(latestMatch.amount)}) — No duplicate balance change!`,
                        });
                      } catch (err) {
                        setFeedback({
                          type: 'err',
                          msg: err instanceof Error ? err.message : 'Failed to link KYC to existing entry',
                        });
                      } finally {
                        setSubmitting(false);
                      }
                    }}
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Attach Customer KYC to Existing Entry #{latestMatch.id} (Prevent Double Count)
                  </button>
                )}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setPendingDuplicateGuard(null)}
                    className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel (Don&apos;t Save)
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={async () => {
                      const guard = pendingDuplicateGuard;
                      setPendingDuplicateGuard(null);
                      await executePostEntry(
                        guard.resolvedMode,
                        guard.finalAmt,
                        guard.parsedFee,
                        guard.pPrincipal,
                        guard.pInterest,
                        guard.combinedNote,
                        guard.hasKyc,
                        guard.cleanFullAadhaar,
                        guard.includeCashGalla ?? true,
                        guard.includeVyapar ?? true
                      );
                    }}
                    className="min-h-[38px] rounded-xl border border-amber-300 bg-amber-50 px-4 text-xs font-bold text-amber-900 hover:bg-amber-100"
                  >
                    Save as New Separate Entry
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </section>
  );
};
