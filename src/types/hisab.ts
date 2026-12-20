export type StaffMember = 'Suraj' | 'Sanjay' | 'Bhai';

export type LeftMenuOptionId =
  | 'dashboard_overview'
  | 'aeps_withdrawal'
  | 'upi_transfer'
  | 'dmt_transfer'
  | 'credit_debit_card'
  | 'assets_24x7'
  | 'udhari_market'
  | 'loans_dena'
  | 'monthly_emis'
  | 'vyapar_comm'
  | 'vyapar_aeps_dmt'
  | 'vyapar_photocopy'
  | 'expenses_split'
  | 'cdm_triple_entry'
  | 'cash_galla'
  | 'customer_kyc'
  | 'cross_person'
  | 'photo_sign'
  | 'gov_docs'
  | 'customer_register'
  | 'rozamel_scan'
  | 'khatabook_pdf'
  | 'undo_redo'
  | 'balance_history'
  | 'live_sync'
  | 'ledger'
  | 'closing'
  | 'shop_modules';

export type ExpenseCategory = 'ghar' | 'vyapar';

export type ExpenseMember = 'Suraj' | 'Jagdish' | 'Sanjay';

export type BucketType = 'bucket1' | 'bucket2' | 'bucket3';

export type DatePeriod = 'today' | 'yesterday' | '7days' | '1month' | '1year' | 'custom';

export type EntryMode =
  | 'aeps'
  | 'dmt'
  | 'credit_card'
  | 'debit_card'
  | 'debit'
  | 'credit'
  | 'transfer';

export type ItrClass = 'dukan_kharch' | 'loan_emi' | 'ghar_kharch' | 'party_other';

export interface QuickEntryDraftState {
  mode: EntryMode;
  activePreset:
    | 'aeps_sbi'
    | 'aeps_paypoint'
    | 'aeps_spice'
    | 'dmt_transfer'
    | 'credit_card'
    | 'debit_card'
    | 'emitra_bill'
    | null;
  amount: string;
  fee: string;
  fromAcc: string;
  toAcc: string;
  paidFromAcc: string;
  itrClass: ItrClass;
  expenseMember?: ExpenseMember;
  loanPrincipal: string;
  loanInterest: string;
  loanLiabilityAcc: string;
  note: string;
  customerQuickInfo: string;
  cardPayoutType: CardPayoutType;
  transferRecipientScope: TransferRecipientScope;
  cardInfoText: string;
  depositorName: string;
  requesterName: string;
  transferReceiverName: string;
  cashReceiverName: string;
  cashGiverName: string;
  kycOpen: boolean;
  loadedKycId?: string;
  loadedKycSupabaseId?: number;
  custName: string;
  custFather: string;
  custPhone: string;
  custAadhaarFull: string;
  custAadhaar4: string;
  custVillage: string;
  custPan: string;
  custJanAadhaar: string;
  custService: string;
  custPhoto: string;
  custDocPhoto: string;
  custGovDocType: GovDocType;
  custGovDocLabel: string;
  custSignature: string;
  upiQuickMode: 'none' | 'scanner_credit' | 'upi_debit';
  selectedScannerId: string;
  upiQuickCreditToAcc: string;
  upiQuickDeductGalla: boolean;
  upiQuickAmt: string;
  upiQuickFee: string;
  upiQuickFromAcc: string;
  upiQuickToAcc: string;
  upiQuickManualExternal: boolean;
  upiQuickIncludeCashComm: boolean;
  upiQuickIncludeVyaparComm: boolean;
  upiQuickItr: ItrClass;
  upiQuickNote: string;
  upiQuickCustName: string;
  upiQuickCustPhone: string;
  upiQuickCustIdRef: string;
  upiQuickCustPhoto: string;
  upiQuickDocPhoto: string;
  upiQuickGovDocType: GovDocType;
  upiQuickGovDocLabel: string;
  upiQuickSignature: string;
  upiQuickProofOpen: boolean;
  upiQuickDepositor: string;
  upiQuickRequester: string;
  upiQuickTransferReceiver: string;
  upiQuickCashReceiver: string;
  upiQuickCashGiver: string;
}

export interface ShopAccount {
  id: string;
  shop_id: string;
  name: string;
  category: string;
  opening: number;
  balance: number;
  mobile?: string;
}

export interface ShopTransaction {
  id: number;
  shop_id: string;
  from_account_id: string;
  to_account_id: string;
  amount: number;
  fee: number;
  note: string;
  staff: string;
  source: string;
  created_at: string;
  batch_tx_id?: string;
}

export interface PendingAlert {
  id: number;
  shop_id: string;
  source_app: string;
  raw_text: string;
  detected_type: string;
  detected_amount: number;
  suggested_from_account: string | null;
  suggested_to_account: string | null;
  status: 'pending' | 'posted' | 'dismissed' | 'duplicate' | string;
  created_at: string;
}

export type GovDocType = 'aadhaar' | 'pan' | 'other';

export interface WalkInCustomer {
  id: string;
  name: string;
  phone: string;
  aadhaarLast4: string;
  aadhaarNumber?: string;
  fatherOrHusbandName?: string;
  villageOrAddress?: string;
  pan: string;
  janAadhaarOrAccount?: string;
  serviceType: string;
  amount: number;
  photoDataUrl: string;
  docPhotoDataUrl?: string;
  govDocType?: GovDocType;
  govDocLabel?: string;
  signatureDataUrl?: string;
  note: string;
  staff: StaffMember;
  accountId?: string;
  txId?: number;
  supabaseId?: number;
  createdAt: string;
  updatedAt?: string;
}

export interface KycPrefillEntryPayload {
  customer: WalkInCustomer;
  nonce: number;
}

export type ScanPartyMode = 'auto' | 'single_party' | 'multi_party' | 'shop_account';

export type StatementPerspective = 'our_books' | 'bank_statement';

export interface ParsedScannerRow {
  id: string;
  lineNumber?: number;
  date: string;
  partyName?: string;
  particulars: string;
  breakdown?: string;
  rawText?: string;
  debit: number;
  credit: number;
  balance: number | null;
  balanceSide?: 'Dr' | 'Cr' | null;
  utr?: string;
  mathValid?: boolean | null;
  mathNote?: string;
  selected: boolean;
  pageNumber?: number;
}

export type BalanceActionMode = 'add' | 'minus' | 'replace' | 'new_account';

export interface AccountMatchCandidate {
  account: ShopAccount;
  score: number;
  reason: string;
  isActive: boolean;
  isRecent: boolean;
}

export interface ScannerAccountPreview {
  groupKey: string;
  partyName: string;
  englishNameHint?: string;
  matchedAccountId: string | null;
  matchedAccountName: string | null;
  selectedAccountIds: string[];
  multiAccountSplitMode: 'split' | 'each' | 'custom';
  perAccountAmounts?: Record<string, number>;
  matchConfirmed: boolean;
  candidates: AccountMatchCandidate[];
  bucket: BucketType;
  bucketVerified?: boolean;
  category: string;
  reconcileMode: 'exact_statement' | 'append_only';
  balanceAction: BalanceActionMode | null;
  perspective: StatementPerspective;
  openingSignedDr: number;
  calculatedSignedDr: number;
  statementSignedDr: number | null;
  debitCount: number;
  creditCount: number;
  totalDebit: number;
  totalCredit: number;
  rows: ParsedScannerRow[];
  learnedGreenDebitReason?: string | null;
  isAmbiguousCreditDebit?: boolean;
}

export interface AccountImportBatch {
  partyName: string;
  matchedAccountId: string | null;
  selectedAccountIds?: string[];
  multiAccountSplitMode?: 'split' | 'each' | 'custom';
  perAccountAmounts?: Record<string, number>;
  bucket: BucketType;
  category: string;
  reconcileMode: 'exact_statement' | 'append_only';
  balanceAction: BalanceActionMode;
  perspective: StatementPerspective;
  openingSignedDr: number;
  calculatedSignedDr: number;
  statementSignedDr: number | null;
  rows: ParsedScannerRow[];
  sourceLabel: string;
  forceCreateNew?: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export interface ShopQrScanner {
  id: string;
  label: string;
  upiId: string;
  merchantName: string;
  keywords: string[];
  linkedAccountId: string;
  qrImageDataUrl?: string;
  createdAt: string;
}

export type CustomerRegisterServiceType = 'AEPS' | 'UPI' | 'DMT' | 'CREDIT_CARD' | 'DEBIT_CARD';

export type CustomerRegisterPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom';

export type CardPayoutType = 'cash_diya' | 'account_transfer';

export type TransferRecipientScope = 'same_customer' | 'other_person';

export interface CustomerRegisterDraftMeta {
  customerName?: string;
  customerPhone?: string;
  idOrRef?: string;
  customerPhotoDataUrl?: string;
  docPhotoDataUrl?: string;
  govDocType?: GovDocType;
  govDocLabel?: string;
  signatureDataUrl?: string;
  serviceType?: CustomerRegisterServiceType;
  kycCustomerId?: string;
  depositorName?: string;
  requesterName?: string;
  transferReceiverName?: string;
  cashReceiverName?: string;
  cashGiverName?: string;
  payoutType?: CardPayoutType;
  transferRecipientScope?: TransferRecipientScope;
  cardInfo?: string;
}

export interface CustomerRegisterEntry {
  id: string;
  createdAt: string;
  updatedAt?: string;
  serviceType: CustomerRegisterServiceType;
  customerName: string;
  customerPhone: string;
  customerPhotoDataUrl: string;
  docPhotoDataUrl?: string;
  govDocType?: GovDocType;
  govDocLabel?: string;
  signatureDataUrl?: string;
  idOrRef: string;
  amount: number;
  commission: number;
  portalOrMode: string;
  note?: string;
  depositorName?: string;
  requesterName?: string;
  transferReceiverName?: string;
  cashReceiverName?: string;
  cashGiverName?: string;
  payoutType?: CardPayoutType;
  transferRecipientScope?: TransferRecipientScope;
  cardInfo?: string;
  staff: StaffMember;
  txId?: number;
  kycCustomerId?: string;
  supabaseId?: number;
}

export interface PendingScannerConfirm {
  id: string;
  flow: 'scanner_credit' | 'upi_debit';
  scannerId?: string;
  scannerName: string;
  linkedAccountId: string;
  counterpartyAccountId?: string;
  itrClass?: ItrClass;
  expenseMember?: ExpenseMember;
  purposeType?: 'money_transfer' | 'scanner_galla_deduct' | string;
  receiverInfo?: string;
  purposeLabel?: string;
  amount: number;
  fee?: number;
  includeCommissionInCashGalla?: boolean;
  includeCommissionInVyapar?: boolean;
  vyaparAccountId?: string;
  note: string;
  timestamp: string;
  alertId?: number;
  sourceApp?: string;
  rawText?: string;
  kycCustomer?: Omit<WalkInCustomer, 'id' | 'createdAt' | 'txId'> & { id?: string };
  customerRegisterMeta?: CustomerRegisterDraftMeta;
}

export interface BalanceChangeRecord {
  accountId: string;
  accountName: string;
  beforeRaw: number;
  afterRaw: number;
  beforeLabel: string;
  afterLabel: string;
}

export interface BalanceUpdateNotice {
  id: string;
  actionLabel: string;
  changes: BalanceChangeRecord[];
  timestamp: string;
  txIds?: number[];
}

export interface EditTransactionDraft {
  amount: number;
  fee: number;
  fromAccountId: string;
  toAccountId: string;
  singleDirection?: 'debit' | 'credit';
  note: string;
}

export type BulkPortalActionMode = 'add' | 'minus' | 'replace' | 'make_dr' | 'flip_sign';

export interface BulkPortalUpdateItem {
  account: ShopAccount;
  currentRaw: number;
  targetRaw: number;
  rawDelta: number;
  changeAmount: number;
  changeDirectionLabel: string;
}

export interface BulkPortalUpdateMeta {
  actionMode: BulkPortalActionMode;
  note: string;
  date: string;
  staff: StaffMember;
}

export type SpecialKhataKind = 'vyapar' | 'kharcha' | 'mal';

export type MainHisabPushOption =
  | 'view_only'
  | 'credit'
  | 'debit'
  | 'udhari'
  | 'assets'
  | 'loan'
  | 'replace';

export interface StandaloneKhatabookPushMeta {
  option: MainHisabPushOption;
  targetAccountId?: string;
  targetAccountName?: string;
  pushedAt: string;
  txId?: number;
}

export interface StandaloneKhatabookEntry {
  id: string;
  partyName: string;
  phone?: string;
  amount: number;
  direction: 'diya' | 'mila';
  date: string;
  note: string;
  staff: StaffMember;
  pushedToMain?: StandaloneKhatabookPushMeta | null;
  supabaseId?: number;
  createdAt: string;
  updatedAt?: string;
}

export type KhatabookAccountMode = 'viewOnly' | 'transaction';

export interface KhatabookAccountModeRecord {
  mode: KhatabookAccountMode;
  updatedAt: string;
}

export interface MainHisabPushRequest {
  sourceKind: 'khatabook' | SpecialKhataKind;
  title: string;
  subtitle?: string;
  partyName: string;
  amount: number;
  suggestedDirection?: 'diya' | 'mila';
  date: string;
  note: string;
  staff: StaffMember;
  sourceAccount?: ShopAccount;
  khatabookEntryId?: string;
}

export type UniversalAccountType = BucketType | SpecialKhataKind;

export interface SwipeConvertModalRequest {
  accounts: ShopAccount[];
  initialMode?: 'convert_type' | 'swipe_amount';
  prefillAmount?: number;
  prefillNote?: string;
}

export interface SwipeConvertExecutionPayload {
  mode: 'convert_type' | 'swipe_amount';
  sourceAccounts: ShopAccount[];
  targetType: UniversalAccountType;
  targetCategory: string;
  alignSignWithTarget?: boolean;
  amount?: number;
  targetAccountId?: string;
  createNewTargetName?: string;
  swipeBehavior?: 'move_balance' | 'double_entry_cr_to_dr';
  note: string;
  staff: StaffMember;
}

export type PostEntrySectionChoice =
  | 'assets'
  | 'udhari'
  | 'vyapar_kharch'
  | 'loan'
  | 'skip';

export interface PostEntryPendingPrimary {
  mode: EntryMode;
  amount: number;
  fee: number;
  fromAccountId: string;
  toAccountId: string;
  itrClass: ItrClass;
  note: string;
  source: string;
}

export interface PostEntrySectionRequest {
  id: string;
  origin: 'voice' | 'manual' | 'scanner';
  title: string;
  subtitle?: string;
  spokenText?: string;
  direction: 'outgoing' | 'incoming' | 'transfer';
  directionLabel: string;
  partyName: string;
  amount: number;
  fee?: number;
  date: string;
  note: string;
  staff: StaffMember;
  suggestedSection?: PostEntrySectionChoice;
  suggestedVyaparKind?: 'vyapar' | 'kharcha';
  /** When 'customer_account', renders a focused 2-option prompt: Create/Link Account (Assets/Udhari/Loan) vs Skip (Account Mat Banao), never Vyapar */
  promptVariant?: 'section' | 'customer_account';
  /** Present for Voice AI when the primary entry itself awaits "क्या यह सही है?" confirmation before committing */
  pendingPrimaryEntry?: PostEntryPendingPrimary;
  /** Accounts already updated by the primary entry so we show accurate Before->After & avoid blind double-posting */
  primaryChanges?: BalanceChangeRecord[];
}

export interface PostEntrySectionConfirmPayload {
  request: PostEntrySectionRequest;
  sectionChoice: PostEntrySectionChoice;
  /** For 'vyapar_kharch', whether to record into Green Vyapar Khata or Red Kharcha Khata */
  vyaparKind?: 'vyapar' | 'kharcha';
  targetAccountId: string;
  createNewAccountName?: string;
  /** 'add_dr' applies -amount (Assets Dr., Udhari Dr., Loan Dr. repayment, Khata Dr.), 'add_cr' applies +amount (Loan Cr., Udhari recovery Cr., Asset out Cr.) */
  sectionOperation: 'add' | 'minus';
  amount: number;
  note: string;
  /** When true on Voice pendingPrimaryEntry + skip, aborts without saving primary entry (Preview Only) */
  discardPendingPrimary?: boolean;
}

export type BalanceHistorySource =
  | 'scanner'
  | 'khatabook'
  | 'closing'
  | 'edit'
  | 'undo'
  | 'restore'
  | 'entry'
  | 'merge'
  | 'manual'
  | 'auto';

export interface BalanceCheckpointAccount {
  id: string;
  name: string;
  category: string;
  balance: number;
}

export interface BalanceHistoryCheckpoint {
  id: string;
  createdAt: string;
  dateKey: string;
  actionLabel: string;
  source: BalanceHistorySource;
  staff: StaffMember;
  accountBalances: BalanceCheckpointAccount[];
  bucket1Assets: number;
  bucket2Udhari: number;
  bucket3Liabilities: number;
  netShuddhHisab: number;
  cashGallaRaw: number;
  khatabookTotalDiya?: number;
  khatabookTotalMila?: number;
  khatabookCount?: number;
}

export interface BucketUndoRedoAccountSnapshot {
  accountId: string;
  accountName: string;
  category: string;
  opening: number;
  existedBefore: boolean;
  existedAfter: boolean;
  beforeRaw: number;
  afterRaw: number;
}

export interface BucketUndoRedoTxSnapshot {
  from_account_id: string;
  to_account_id: string;
  amount: number;
  fee: number;
  note: string;
  staff: string;
  source: string;
  created_at?: string;
}

export interface BucketUndoRedoAction {
  id: string;
  label: string;
  buckets: BucketType[];
  isBatchImport?: boolean;
  sourceLabel?: string;
  timestamp: string;
  accountChanges: BucketUndoRedoAccountSnapshot[];
  txIds: number[];
  txSnapshots: BucketUndoRedoTxSnapshot[];
  emiPaymentUndo?: {
    scheduleId: string;
    prevDueDate: string;
    prevPaidInstallments: number;
    prevLastPaidAt?: string;
    prevLastPaidFromAccountId?: string;
    nextDueDate: string;
    nextPaidInstallments: number;
    nextLastPaidAt?: string;
    nextLastPaidFromAccountId?: string;
  };
  emiBatchUndo?: {
    addedSchedules: MonthlyEmiSchedule[];
    prevMobiles?: Record<string, string | undefined>;
    nextMobiles?: Record<string, string>;
  };
  udhariBatchUndo?: {
    prevReminders: Record<string, UdhariReminderMeta | undefined>;
    nextReminders: Record<string, UdhariReminderMeta>;
    prevMobiles: Record<string, string | undefined>;
    nextMobiles: Record<string, string>;
  };
}

export type CloudSyncStateSource = 'cloud_synced' | 'local_cache' | 'syncing';

export interface CloudSyncStateMeta {
  source: CloudSyncStateSource;
  savedAt: string | null;
  accountCount: number;
}

export interface BatchBucketPushEntryItem {
  id: string;
  partyName: string;
  amount: number;
  direction: 'diya' | 'mila';
  date: string;
  note: string;
  khatabookEntryId?: string;
}

export interface BatchBucketPushPayload {
  targetBucket: BucketType;
  targetAccountId: string;
  createNewAccountName?: string;
  items: BatchBucketPushEntryItem[];
  sourceOrigin: 'khatabook' | 'scanner' | 'ledger';
}

export interface UdhariReminderMeta {
  accountId: string;
  dueDate: string; // YYYY-MM-DD
  autoWhatsAppEnabled: boolean;
  lastRemindedAt?: string;
  note?: string;
  updatedAt: string;
}

export interface MonthlyEmiSchedule {
  id: string;
  title: string;
  partyName: string;
  mobile?: string;
  linkedLoanAccountId?: string;
  monthlyAmount: number;
  dueDate: string; // YYYY-MM-DD
  dueDayOfMonth: number;
  totalInstallments: number;
  paidInstallments: number;
  autoWhatsAppReminder: boolean;
  reminderNote?: string;
  lastPaidAt?: string;
  lastPaidFromAccountId?: string;
  lastRemindedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SidebarPreviewMetrics {
  b1Count: number;
  b2Count: number;
  b3Count: number;
  activeUdhariCount: number;
  udhariDueCount: number;
  udhariOverdueCount: number;
  monthlyEmiCount: number;
  monthlyEmiTotalOutgo: number;
  monthlyEmiDueCount: number;
  monthlyEmiNextDueDate: string;
  bucket1CrCount: number;
  bucket1CrTotal: number;
  netBucket1Assets: number;
  cashTotal: number;
  bankTotal: number;
  portalTotal: number;
  cardsTotal: number;
  loansOnlyTotal: number;
  netShuddhHisab: number;
  totalAccountsCount: number;
  cashGallaDisplay: number;
  cashGallaOpeningDisplay: number;
  todayCommTotal: number;
  todayCommTxnCount: number;
  vyaparAepsTotal: number;
  vyaparPhotocopyTotal: number;
  periodCommTotal: number;
  periodLabel: string;
  mainUpiBankLabel: string;
  todayKiosk: {
    aeps: { count: number; amount: number };
    upi: { count: number; amount: number };
    dmt: { count: number; amount: number };
    card: { count: number; amount: number };
  };
  todayRegisterCount: number;
  todayTxCount: number;
  totalTxCount: number;
  gharKharchToday: number;
  vyaparKharchToday: number;
  gharKharchTotal: number;
  vyaparKharchTotal: number;
  cdmBatchCount: number;
  cdmTotalVolume: number;
}


