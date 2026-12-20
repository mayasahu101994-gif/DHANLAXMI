import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  Bot,
  BookOpen,
  Wallet,
  Bell,
  RefreshCw,
  AlertTriangle,
  ArrowLeft,
  Users,
  Layers,
  ScanLine,
  FileSpreadsheet,
  BookOpenCheck,
  BarChart2,
  Calculator,
  AudioLines,
  QrCode,
  Undo2,
  Redo2,
  Trash2,
  CheckCircle2,
  Check,
  X,
  Pencil,
  ArrowRight,
  ArrowLeftRight,
  Download,
  History,
  Cloud,
  CloudUpload,
  CloudOff,
  Menu,
  Banknote,
  IndianRupee,
  UserCheck,
  CalendarClock,
  BellRing,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
} from 'lucide-react';
import { KioskDeskIllustrations } from './components/KioskDeskIllustration';
import { DashboardEveningTallyCard } from './components/DashboardEveningTallyCard';
import type {
  AccountImportBatch,
  BalanceChangeRecord,
  BalanceHistoryCheckpoint,
  BalanceHistorySource,
  BalanceUpdateNotice,
  BatchBucketPushPayload,
  BucketType,
  BucketUndoRedoAccountSnapshot,
  BucketUndoRedoAction,
  BucketUndoRedoTxSnapshot,
  BulkPortalUpdateItem,
  BulkPortalUpdateMeta,
  CloudSyncStateSource,
  CustomerRegisterDraftMeta,
  CustomerRegisterEntry,
  DatePeriod,
  EditTransactionDraft,
  EntryMode,
  ExpenseMember,
  ItrClass,
  KhatabookAccountMode,
  KhatabookAccountModeRecord,
  KycPrefillEntryPayload,
  LeftMenuOptionId,
  MainHisabPushOption,
  MainHisabPushRequest,
  MonthlyEmiSchedule,
  ParsedScannerRow,
  PendingAlert,
  PendingScannerConfirm,
  PostEntrySectionConfirmPayload,
  PostEntrySectionRequest,
  QuickEntryDraftState,
  ShopAccount,
  ShopQrScanner,
  ShopTransaction,
  SidebarPreviewMetrics,
  StaffMember,
  StandaloneKhatabookEntry,
  StatementPerspective,
  SwipeConvertExecutionPayload,
  SwipeConvertModalRequest,
  UdhariReminderMeta,
  WalkInCustomer,
} from './types/hisab';
import { SHOP_ID, supabase } from './lib/supabase';
import {
  computeBucketTotals,
  findVyaparAepsAccount,
  findVyaparPhotocopyAccount,
  formatINR,
  formatRawBalance,
  getAccountBucket,
  getAccountVisualMeta,
  getBaseCategory,
  getDateRangeForPeriod,
  getDisplayBalance,
  getSpecialKhataKind,
  getTransactionRawDeltas,
  getTransactionVisualMeta,
  isSingleAccountDebit,
  isZeroImpactVerification,
  withBucketSuffix,
  withSpecialKhataSuffix,
  type VyaparSubKind,
} from './lib/accounting';
import {
  buildConfirmFromAlert,
  loadStoredScanners,
  normalizeScannersWithAccounts,
  parseScannerVaultRow,
  saveStoredScanners,
  SCANNER_VAULT_SOURCE_APP,
  SCANNER_VAULT_STATUS,
  syncScannersToSupabase,
} from './lib/scanners';
import { appendKycTagToNote, buildKycRefTag } from './lib/txDedup';
import {
  computeBalanceActionOutcome,
  findMatchingAccount,
  formatMergedEntryNote,
} from './lib/khatabookReconcile';
import { learnGreenDebitAccounts } from './lib/greenDebitRules';
import {
  KYC_VAULT_SOURCE_APP,
  KYC_VAULT_STATUS,
  deleteKycCustomerFromSupabase,
  loadLocalKycCustomers,
  mergeKycCustomers,
  parseKycAlertRow,
  saveLocalKycCustomers,
  upsertKycCustomerToSupabase,
} from './lib/kycVault';
import {
  KHATABOOK_MODES_VAULT_SOURCE_APP,
  KHATABOOK_MODES_VAULT_STATUS,
  KHATABOOK_VAULT_SOURCE_APP,
  KHATABOOK_VAULT_STATUS,
  deleteKhatabookEntriesBatchFromSupabase,
  deleteKhatabookEntryFromSupabase,
  loadLocalKhatabookAccountModes,
  loadLocalKhatabookEntries,
  mergeKhatabookAccountModes,
  mergeKhatabookEntries,
  normalizeKhatabookPartyKey,
  parseKhatabookAlertRow,
  parseKhatabookModesAlertRow,
  saveLocalKhatabookAccountModes,
  saveLocalKhatabookEntries,
  syncKhatabookAccountModesToSupabase,
  upsertKhatabookEntryToSupabase,
} from './lib/khatabookVault';
import {
  ACCOUNT_META_VAULT_SOURCE_APP,
  ACCOUNT_META_VAULT_STATUS,
  loadLocalAccountMobiles,
  normalizeMobileNumber,
  parseAccountMetaVaultRow,
  saveLocalAccountMobiles,
  syncAccountMobilesToSupabase,
} from './lib/accountMetaVault';
import {
  loadLocalAccountsCache,
  loadLocalAccountsCacheMeta,
  loadLocalTransactionsCache,
  mergeAccountsSafely,
  mergeTransactionsSafely,
  overwriteLocalAccountsCache,
  overwriteLocalTransactionsCache,
  sanitizeShopAccount,
  sanitizeShopTransaction,
  saveLocalAccountsCache,
  saveLocalTransactionsCache,
} from './lib/accountsCache';
import {
  discoverRecoverableMissingAccounts,
  loadAccountsBackupRing,
  saveAccountsBackupSnapshot,
  type RecoverableMissingAccount,
} from './lib/accountRecovery';
import { getStoredGeminiApiKey } from './lib/geminiClient';
import { computeCaItrSummary } from './lib/exportUtils';
import { ApiKeyModal } from './components/ApiKeyModal';
import { VoiceAiModal } from './components/VoiceAiModal';
import { HisabAssistantDrawer } from './components/HisabAssistantDrawer';
import { QuickEntryPanel, type KioskPresetId } from './components/QuickEntryPanel';
import { LedgerFeed } from './components/LedgerFeed';
import {
  AccountsDirectory,
  type CategoryFilter,
  type PrefillNewAccountDraft,
} from './components/AccountsDirectory';
import { PassbookModal } from './components/PassbookModal';
import { AlertsPanel, DEFAULT_TRUSTED_APPS } from './components/AlertsPanel';
import { UniversalScanner, type UniversalScannerCache } from './components/UniversalScanner';
import {
  VerticalLeftMenu,
  LEFT_MENU_OPTION_LABELS,
} from './components/VerticalLeftMenu';
import {
  FocusedCashGallaView,
  FocusedLiveSyncView,
  FocusedUndoRedoView,
  FocusedVyaparView,
} from './components/FocusedUtilityViews';
import { NightClosing } from './components/NightClosing';
import { ReportsCenterModal } from './components/ReportsCenterModal';
import { QrScannersModal } from './components/QrScannersModal';
import { EntryConfirmModal } from './components/EntryConfirmModal';
import { UpiPaymentModal } from './components/UpiPaymentModal';
import { EditTransactionModal } from './components/EditTransactionModal';
import { MainHisabPushModal } from './components/MainHisabPushModal';
import { StandaloneKhatabookSection } from './components/StandaloneKhatabookSection';
import {
  ExpensesSplitSection,
  type PostExpensePayload,
} from './components/ExpensesSplitSection';
import {
  CdmTripleEntrySection,
  type CdmTripleEntryExecutionPayload,
} from './components/CdmTripleEntrySection';
import {
  buildExpenseTags,
  expandBatchTransactions,
  extractBatchTxId,
  parseExpenseMeta,
} from './lib/expenseAndCdm';
import { SwipeConvertModal } from './components/SwipeConvertModal';
import {
  buildTargetCategoryString,
  computeFullTypeConversionOutcome,
  computeSwipeAmountOutcome,
  getUniversalTypeMeta,
} from './lib/swipeConvert';
import {
  TxActionConfirmModal,
  type TxActionConfirmRequest,
} from './components/TxActionConfirmModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { downloadVerifiedZip } from './lib/downloadBackup';
import { PostEntrySectionModal } from './components/PostEntrySectionModal';
import { computeSectionUpdateDelta } from './lib/postEntrySectionMath';
import {
  BALANCE_HISTORY_VAULT_SOURCE_APP,
  BALANCE_HISTORY_VAULT_STATUS,
  appendBalanceCheckpoint,
  buildBalanceCheckpoint,
  formatCheckpointDate,
  formatCheckpointTime,
  loadLocalBalanceCheckpoints,
  mergeBalanceCheckpoints,
  parseBalanceHistoryVaultRow,
  saveLocalBalanceCheckpoints,
  syncBalanceCheckpointsToSupabase,
} from './lib/balanceHistoryVault';
import { BalanceHistoryModal } from './components/BalanceHistoryModal';
import {
  UndoRedoConfirmModal,
  type PendingUndoRedoRequest,
} from './components/UndoRedoConfirmModal';
import {
  BatchBucketPushModal,
  type BatchBucketPushModalRequest,
} from './components/BatchBucketPushModal';
import {
  CUSTOMER_REGISTER_SOURCE_APP,
  CUSTOMER_REGISTER_VAULT_STATUS,
  deleteCustomerRegisterEntryFromSupabase,
  evaluateCustomerRegisterEligibility,
  loadDeletedCustomerRegisterIds,
  loadLocalCustomerRegister,
  markDeletedCustomerRegisterIds,
  mergeCustomerRegisterEntries,
  parseCustomerRegisterAlertRow,
  sanitizeCustomerRegisterNote,
  saveLocalCustomerRegister,
  upsertCustomerRegisterEntryToSupabase,
} from './lib/customerRegisterVault';
import { CustomerRegisterSection } from './components/CustomerRegisterSection';
import {
  MobileMoreDrawer,
  type MobileHubProps,
} from './components/MobileServiceHub';
import {
  MONTHLY_EMI_VAULT_STATUS,
  UDHARI_META_VAULT_STATUS,
  addOneMonthToLocalDate,
  getDueReminderStatus,
  getLocalDateKey,
  loadLocalMonthlyEmis,
  loadLocalUdhariReminders,
  mergeMonthlyEmis,
  mergeUdhariReminders,
  parseMonthlyEmisVaultRow,
  parseUdhariRemindersVaultRow,
  saveLocalMonthlyEmis,
  saveLocalUdhariReminders,
  syncMonthlyEmisToSupabase,
  syncUdhariRemindersToSupabase,
} from './lib/remindersAndEmiVault';
import {
  DhanlaxmiSmartCommandBar,
  type SmartCommandConfirmExecution,
} from './components/DhanlaxmiSmartCommandBar';
import {
  DedicatedUdhariSection,
  type SourceToUdhariPayload,
} from './components/DedicatedUdhariSection';
import {
  MonthlyEmiSection,
  type CreateOrUpdateEmiInput,
  type PayMonthlyEmiPayload,
} from './components/MonthlyEmiSection';
import type {
  BatchEmiImportConfirmPayload,
  BatchUdhariImportConfirmPayload,
} from './components/BatchScanReminderModal';

type WorkspaceTab =
  | 'overview'
  | 'accounts'
  | 'khatabook'
  | 'customer_register'
  | 'alerts'
  | 'ledger'
  | 'closing'
  | 'scanner'
  | 'upi_hub';

export default function App() {
  const [activeOption, setActiveOption] = useState<LeftMenuOptionId>('dashboard_overview');
  const [leftMenuMobileOpen, setLeftMenuMobileOpen] = useState(false);
  const [desktopSidebarHidden, setDesktopSidebarHidden] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dhanlaxmi_desktop_sidebar_hidden') === 'true';
    } catch {
      return false;
    }
  });
  const toggleDesktopSidebarHidden = () => {
    setDesktopSidebarHidden((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('dhanlaxmi_desktop_sidebar_hidden', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [accountsSubTab, setAccountsSubTab] = useState<'buckets' | 'kyc'>('buckets');
  const [closingSubTab, setClosingSubTab] = useState<'daily' | 'monthly' | 'ca_itr'>('daily');
  const [upiHubSubTab, setUpiHubSubTab] = useState<'scanners' | 'pay'>('scanners');
  const [scannerInitialMode, setScannerInitialMode] = useState<'universal' | 'khatabook'>('universal');
  const [kioskPresetReq, setKioskPresetReq] = useState<{ preset: KioskPresetId; nonce: number } | null>(null);
  const quickEntryDraftRef = useRef<Partial<QuickEntryDraftState> | null>(null);
  const scannerCacheRef = useRef<UniversalScannerCache | null>(null);

  const [staff, setStaff] = useState<StaffMember>('Suraj');
  const [period, setPeriod] = useState<DatePeriod>('today');
  const [customStart, setCustomStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [customEnd, setCustomEnd] = useState(() => new Date().toISOString().slice(0, 10));

  const [accounts, setAccounts] = useState<ShopAccount[]>(() => loadLocalAccountsCache());
  const [transactions, setTransactions] = useState<ShopTransaction[]>(() =>
    loadLocalTransactionsCache()
  );
  const [alerts, setAlerts] = useState<PendingAlert[]>([]);
  const [loading, setLoading] = useState<boolean>(() => loadLocalAccountsCache().length === 0);
  const [bgSyncing, setBgSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(
    () => loadLocalAccountsCacheMeta()?.savedAt || null
  );
  const [syncSource, setSyncSource] = useState<CloudSyncStateSource>(() =>
    loadLocalAccountsCache().length > 0 ? 'local_cache' : 'syncing'
  );
  const [cloudAccountCount, setCloudAccountCount] = useState<number | null>(
    () => loadLocalAccountsCacheMeta()?.accountCount ?? null
  );
  const [pushingToCloud, setPushingToCloud] = useState(false);
  const [realtimeStatus, setRealtimeStatus] = useState<'connecting' | 'live' | 'polling'>('connecting');
  const [dbError, setDbError] = useState('');

  const [walkInCustomers, setWalkInCustomers] = useState<WalkInCustomer[]>(() =>
    loadLocalKycCustomers()
  );
  const [customerRegisterEntries, setCustomerRegisterEntries] = useState<CustomerRegisterEntry[]>(() =>
    loadLocalCustomerRegister()
  );
  const [accountMobiles, setAccountMobiles] = useState<Record<string, string>>(() =>
    loadLocalAccountMobiles()
  );
  const [standaloneKhatabookEntries, setStandaloneKhatabookEntries] = useState<StandaloneKhatabookEntry[]>(() =>
    loadLocalKhatabookEntries()
  );
  const [khatabookAccountModes, setKhatabookAccountModes] = useState<
    Record<string, KhatabookAccountModeRecord>
  >(() => loadLocalKhatabookAccountModes());
  const [udhariReminders, setUdhariReminders] = useState<Record<string, UdhariReminderMeta>>(() =>
    loadLocalUdhariReminders()
  );
  const [monthlyEmis, setMonthlyEmis] = useState<MonthlyEmiSchedule[]>(() =>
    loadLocalMonthlyEmis()
  );
  const [pushModalRequest, setPushModalRequest] = useState<MainHisabPushRequest | null>(null);
  const [pushModalSubmitting, setPushModalSubmitting] = useState(false);
  const [postSectionRequest, setPostSectionRequest] = useState<PostEntrySectionRequest | null>(null);
  const [postSectionSubmitting, setPostSectionSubmitting] = useState(false);
  const [swipeConvertRequest, setSwipeConvertRequest] = useState<SwipeConvertModalRequest | null>(null);
  const [swipeConvertSaving, setSwipeConvertSaving] = useState(false);

  const [autoPostEnabled, setAutoPostEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dhanlaxmi_auto_post_alerts') === 'true';
    } catch {
      return false;
    }
  });

  const [trustedApps, setTrustedApps] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('dhanlaxmi_trusted_apps');
      return saved ? JSON.parse(saved) : DEFAULT_TRUSTED_APPS;
    } catch {
      return DEFAULT_TRUSTED_APPS;
    }
  });

  const [soundAlertEnabled, setSoundAlertEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dhanlaxmi_sound_alert') !== 'false';
    } catch {
      return true;
    }
  });

  const [voiceAlertEnabled, setVoiceAlertEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dhanlaxmi_voice_alert') === 'true';
    } catch {
      return false;
    }
  });

  const [browserNotifEnabled, setBrowserNotifEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dhanlaxmi_browser_notif') === 'true';
    } catch {
      return false;
    }
  });

  const [hasApiKey, setHasApiKey] = useState<boolean>(() => Boolean(getStoredGeminiApiKey()));
  const [apiKeyModalOpen, setApiKeyModalOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [voiceModalMode, setVoiceModalMode] = useState<'live' | 'transcribe'>('live');
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [reportsModalOpen, setReportsModalOpen] = useState(false);
  const [passbookAccount, setPassbookAccount] = useState<ShopAccount | null>(null);

  const [scanners, setScanners] = useState<ShopQrScanner[]>(() => loadStoredScanners([]));
  const [scannersModalOpen, setScannersModalOpen] = useState(false);
  const [upiPaymentModalOpen, setUpiPaymentModalOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [pendingConfirmQueue, setPendingConfirmQueue] = useState<PendingScannerConfirm[]>([]);
  const [todaySelectedIds, setTodaySelectedIds] = useState<Record<number, boolean>>({});
  const [showAllToday, setShowAllToday] = useState(false);
  const [pendingTxAction, setPendingTxAction] = useState<TxActionConfirmRequest | null>(null);
  const [txActionLoading, setTxActionLoading] = useState(false);
  const [editingTx, setEditingTx] = useState<ShopTransaction | null>(null);
  const [editTxLoading, setEditTxLoading] = useState(false);
  const [prefillNewAccount, setPrefillNewAccount] = useState<PrefillNewAccountDraft | null>(null);
  const [accountsCategoryReq, setAccountsCategoryReq] = useState<{
    category: CategoryFilter;
    nonce: number;
  } | null>(null);
  const [accountsBucketReq, setAccountsBucketReq] = useState<{
    bucket: 'all' | BucketType;
    nonce: number;
  } | null>(null);
  const [prefilledKyc, setPrefilledKyc] = useState<KycPrefillEntryPayload | null>(null);
  const [kycFocusTrigger, setKycFocusTrigger] = useState(0);
  const [toastMsg, setToastMsg] = useState('');
  const [lastBalanceUpdate, setLastBalanceUpdate] = useState<BalanceUpdateNotice | null>(null);
  const [balanceHistory, setBalanceHistory] = useState<BalanceHistoryCheckpoint[]>(() =>
    loadLocalBalanceCheckpoints()
  );
  const [balanceHistoryModalOpen, setBalanceHistoryModalOpen] = useState(false);
  const [balanceHistoryFocusAccount, setBalanceHistoryFocusAccount] =
    useState<ShopAccount | null>(null);
  const [restoringCheckpoint, setRestoringCheckpoint] = useState(false);
  const [undoStack, setUndoStack] = useState<BucketUndoRedoAction[]>([]);
  const [redoStack, setRedoStack] = useState<BucketUndoRedoAction[]>([]);
  const [pendingUndoRedo, setPendingUndoRedo] = useState<PendingUndoRedoRequest | null>(null);
  const [undoRedoLoading, setUndoRedoLoading] = useState(false);
  const [batchBucketPushRequest, setBatchBucketPushRequest] =
    useState<BatchBucketPushModalRequest | null>(null);
  const [batchBucketPushLoading, setBatchBucketPushLoading] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [targetRegisterTotalInput, setTargetRegisterTotalInput] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('dhanlaxmi_target_register_total');
      return saved !== null ? saved : '850974';
    } catch {
      return '850974';
    }
  });

  const parsedTargetRegister = useMemo(() => {
    const cleaned = targetRegisterTotalInput.replace(/,/g, '').trim();
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [targetRegisterTotalInput]);

  const handleTargetRegisterChange = (val: string) => {
    setTargetRegisterTotalInput(val);
    try {
      localStorage.setItem('dhanlaxmi_target_register_total', val);
    } catch {
      // ignore
    }
  };

  const workspaceAnchorRef = useRef<HTMLDivElement>(null);
  const migratedLocalKycIdsRef = useRef<Set<string>>(new Set());
  const migratedLocalKhatabookIdsRef = useRef<Set<string>>(new Set());
  const migratedLocalRegisterIdsRef = useRef<Set<string>>(new Set());
  const deletedAccountIdsRef = useRef<Set<string>>(new Set());
  const knownRemoteAccountIdsRef = useRef<Set<string>>(new Set());
  const pendingLocalAccountIdsRef = useRef<Set<string>>(new Set());
  const deletedTxIdsRef = useRef<Set<number>>(new Set());
  const deletedKhatabookIdsRef = useRef<Set<string>>(new Set());
  const deletedCustomerRegisterIdsRef = useRef<Set<string>>(loadDeletedCustomerRegisterIds());
  const deletedEmiIdsRef = useRef<Set<string>>(new Set());
  const autoPostedAlertIdsRef = useRef<Set<number>>(new Set());
  const soundEnabledRef = useRef(soundAlertEnabled);
  const voiceEnabledRef = useRef(voiceAlertEnabled);
  const browserNotifRef = useRef(browserNotifEnabled);
  const accountsRef = useRef<ShopAccount[]>(accounts);
  const scannersRef = useRef<ShopQrScanner[]>(scanners);
  const khatabookModesRef = useRef<Record<string, KhatabookAccountModeRecord>>(khatabookAccountModes);
  const khatabookEntriesRef = useRef<StandaloneKhatabookEntry[]>(standaloneKhatabookEntries);
  const balanceHistoryRef = useRef<BalanceHistoryCheckpoint[]>(balanceHistory);
  const udhariRemindersRef = useRef<Record<string, UdhariReminderMeta>>(udhariReminders);
  const monthlyEmisRef = useRef<MonthlyEmiSchedule[]>(monthlyEmis);
  const autoPostRef = useRef<boolean>(autoPostEnabled);
  const hasRemoteScannersRef = useRef<boolean>(false);
  const inFlightFetchRef = useRef<Promise<void> | null>(null);
  const lastSyncMsRef = useRef<number>(0);

  soundEnabledRef.current = soundAlertEnabled;
  voiceEnabledRef.current = voiceAlertEnabled;
  browserNotifRef.current = browserNotifEnabled;
  accountsRef.current = accounts;
  scannersRef.current = scanners;
  khatabookModesRef.current = khatabookAccountModes;
  khatabookEntriesRef.current = standaloneKhatabookEntries;
  balanceHistoryRef.current = balanceHistory;
  udhariRemindersRef.current = udhariReminders;
  monthlyEmisRef.current = monthlyEmis;
  autoPostRef.current = autoPostEnabled;

  useEffect(() => {
    if (accounts.length > 0) {
      saveLocalAccountsCache(accounts, syncSource === 'cloud_synced' ? 'cloud' : 'local');
    }
  }, [accounts, syncSource]);

  useEffect(() => {
    if (transactions.length > 0) {
      saveLocalTransactionsCache(transactions);
    }
  }, [transactions]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? '' : cur));
    }, 3600);
  };

  const inferBalanceSourceFromLabel = (label: string): BalanceHistorySource => {
    const low = label.toLowerCase();
    if (low.includes('restore')) return 'restore';
    if (low.includes('merge')) return 'merge';
    if (low.includes('closing') || low.includes('galla')) return 'closing';
    if (low.includes('undo')) return 'undo';
    if (low.includes('scan') || low.includes('import') || low.includes('batch')) return 'scanner';
    if (low.includes('khatabook')) return 'khatabook';
    if (low.includes('edit') || low.includes('swipe') || low.includes('bulk')) return 'edit';
    return 'entry';
  };

  const recordBalanceCheckpoint = (
    actionLabel: string,
    source: BalanceHistorySource,
    accountsOverride?: ShopAccount[],
    opts?: { force?: boolean; syncRemote?: boolean }
  ): BalanceHistoryCheckpoint | null => {
    const targetAccs = accountsOverride || accountsRef.current;
    if (!targetAccs || targetAccs.length === 0) return null;
    saveAccountsBackupSnapshot(targetAccs, source);
    const cp = buildBalanceCheckpoint({
      accounts: targetAccs,
      khatabookEntries: khatabookEntriesRef.current,
      actionLabel,
      source,
      staff,
    });
    const res = appendBalanceCheckpoint(balanceHistoryRef.current, cp, {
      force: opts?.force,
    });
    if (!res.added) return null;
    balanceHistoryRef.current = res.list;
    setBalanceHistory(res.list);
    saveLocalBalanceCheckpoints(res.list);
    if (opts?.syncRemote !== false) {
      syncBalanceCheckpointsToSupabase(res.list).catch(() => {});
    }
    return cp;
  };

  const openBalanceHistoryModal = (focusAcc?: ShopAccount | null) => {
    setBalanceHistoryFocusAccount(focusAcc || null);
    setBalanceHistoryModalOpen(true);
  };

  const pushUndoRedoAction = (
    action: Omit<BucketUndoRedoAction, 'id' | 'timestamp'>
  ) => {
    if (action.accountChanges.length === 0 && action.txIds.length === 0) return;
    const fullAction: BucketUndoRedoAction = {
      ...action,
      id: `act_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      timestamp: new Date().toISOString(),
    };
    setUndoStack((prev) => [fullAction, ...prev].slice(0, 25));
    setRedoStack([]);
  };

  const deriveBucketsFromChanges = (
    changes: Array<{ accountId: string; category?: string }>
  ): BucketType[] => {
    const set = new Set<BucketType>();
    for (const c of changes) {
      const acc = accountsRef.current.find((a) => a.id === c.accountId);
      const cat = c.category || acc?.category || '';
      const synthetic: ShopAccount = acc || {
        id: c.accountId,
        shop_id: SHOP_ID,
        name: c.accountId,
        category: cat,
        opening: 0,
        balance: 0,
      };
      if (getSpecialKhataKind(synthetic) !== null) continue;
      set.add(getAccountBucket(synthetic));
    }
    return Array.from(set);
  };

  const publishBalanceUpdate = (
    actionLabel: string,
    changes: BalanceChangeRecord[],
    txIds?: number[]
  ) => {
    const valid = changes.filter((c) => Math.abs(c.afterRaw - c.beforeRaw) >= 0.01);
    if (valid.length === 0) return;
    setLastBalanceUpdate({
      id: `bal_${Date.now()}`,
      actionLabel,
      changes: valid,
      txIds: txIds && txIds.length > 0 ? txIds : undefined,
      timestamp: new Date().toISOString(),
    });
    const afterMap = new Map(valid.map((c) => [c.accountId, c.afterRaw]));
    const updatedAccSnapshot = accountsRef.current.map((a) =>
      afterMap.has(a.id) ? { ...a, balance: afterMap.get(a.id)! } : a
    );
    recordBalanceCheckpoint(
      actionLabel,
      inferBalanceSourceFromLabel(actionLabel),
      updatedAccSnapshot
    );
    const summary = valid
      .slice(0, 2)
      .map((c) => `Updated ${c.accountName}: ${c.beforeLabel} → ${c.afterLabel}`)
      .join(' | ');
    showToast(valid.length > 2 ? `${summary} (+${valid.length - 2} more)` : summary);
  };

  const selectLeftOption = (
    opt: LeftMenuOptionId,
    opts?: {
      accountsCategory?: CategoryFilter;
      closingSub?: 'daily' | 'monthly' | 'ca_itr';
      scannerMode?: 'universal' | 'khatabook';
      kioskPreset?: KioskPresetId;
    }
  ) => {
    setActiveOption(opt);
    setLeftMenuMobileOpen(false);
    setMobileMoreOpen(false);

    if (opt === 'customer_kyc') {
      setAccountsSubTab('kyc');
      setKycFocusTrigger((n) => n + 1);
    } else if (
      opt === 'assets_24x7' ||
      opt === 'udhari_market' ||
      opt === 'loans_dena' ||
      opt === 'vyapar_comm' ||
      opt === 'vyapar_aeps_dmt' ||
      opt === 'vyapar_photocopy' ||
      opt === 'cash_galla'
    ) {
      setAccountsSubTab('buckets');
    }

    if (opts?.accountsCategory) {
      setAccountsBucketReq(null);
      setAccountsCategoryReq({ category: opts.accountsCategory, nonce: Date.now() });
    } else if (opt === 'assets_24x7') {
      setAccountsCategoryReq(null);
      setAccountsBucketReq({ bucket: 'bucket1', nonce: Date.now() });
    } else if (opt === 'udhari_market') {
      setAccountsCategoryReq(null);
      setAccountsBucketReq({ bucket: 'bucket2', nonce: Date.now() });
    } else if (opt === 'loans_dena') {
      setAccountsCategoryReq(null);
      setAccountsBucketReq({ bucket: 'bucket3', nonce: Date.now() });
    }

    if (opts?.closingSub) setClosingSubTab(opts.closingSub);
    if (opts?.scannerMode) setScannerInitialMode(opts.scannerMode);
    if (opts?.kioskPreset) setKioskPresetReq({ preset: opts.kioskPreset, nonce: Date.now() });
    if (opt === 'balance_history') {
      setBalanceHistoryFocusAccount(null);
      setBalanceHistoryModalOpen(false);
    }

    const mappedTab: WorkspaceTab =
      opt === 'dashboard_overview' ||
      opt === 'shop_modules' ||
      opt === 'aeps_withdrawal' ||
      opt === 'upi_transfer' ||
      opt === 'dmt_transfer' ||
      opt === 'credit_debit_card' ||
      opt === 'monthly_emis' ||
      opt === 'expenses_split' ||
      opt === 'cdm_triple_entry' ||
      opt === 'cross_person' ||
      opt === 'photo_sign' ||
      opt === 'gov_docs'
        ? 'overview'
        : opt === 'assets_24x7' ||
          opt === 'udhari_market' ||
          opt === 'loans_dena' ||
          opt === 'vyapar_comm' ||
          opt === 'vyapar_aeps_dmt' ||
          opt === 'vyapar_photocopy' ||
          opt === 'cash_galla' ||
          opt === 'customer_kyc'
        ? 'accounts'
        : opt === 'customer_register'
        ? 'customer_register'
        : opt === 'khatabook_pdf'
        ? 'khatabook'
        : opt === 'rozamel_scan'
        ? 'scanner'
        : opt === 'live_sync'
        ? 'alerts'
        : opt === 'ledger'
        ? 'ledger'
        : opt === 'closing'
        ? 'closing'
        : 'overview';
    setActiveTab(mappedTab);

    requestAnimationFrame(() => {
      workspaceAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const navigateToTab = (
    tab: WorkspaceTab,
    opts?: {
      accountsSub?: 'buckets' | 'kyc';
      accountsCategory?: CategoryFilter;
      accountsBucket?: 'all' | BucketType;
      closingSub?: 'daily' | 'monthly' | 'ca_itr';
      upiSub?: 'scanners' | 'pay';
      scannerMode?: 'universal' | 'khatabook';
      kioskPreset?: KioskPresetId;
    }
  ) => {
    if (opts?.upiSub) setUpiHubSubTab(opts.upiSub);

    let targetOpt: LeftMenuOptionId = 'dashboard_overview';
    if (tab === 'overview') {
      if (opts?.kioskPreset) {
        if (opts.kioskPreset.startsWith('aeps_')) targetOpt = 'aeps_withdrawal';
        else if (opts.kioskPreset === 'dmt_transfer' || opts.kioskPreset === 'emitra_bill')
          targetOpt = 'dmt_transfer';
        else if (opts.kioskPreset === 'credit_card' || opts.kioskPreset === 'debit_card')
          targetOpt = 'credit_debit_card';
      } else {
        targetOpt = 'dashboard_overview';
      }
    } else if (tab === 'accounts') {
      if (opts?.accountsSub === 'kyc') targetOpt = 'customer_kyc';
      else if (opts?.accountsBucket === 'bucket2') targetOpt = 'udhari_market';
      else if (opts?.accountsBucket === 'bucket3') targetOpt = 'loans_dena';
      else if (opts?.accountsCategory === 'Vyapar Khata') targetOpt = 'vyapar_comm';
      else targetOpt = 'assets_24x7';
    } else if (tab === 'khatabook') {
      targetOpt = 'khatabook_pdf';
    } else if (tab === 'customer_register') {
      targetOpt = 'customer_register';
    } else if (tab === 'alerts') {
      targetOpt = 'live_sync';
    } else if (tab === 'ledger') {
      targetOpt = 'ledger';
    } else if (tab === 'closing') {
      targetOpt = 'closing';
    } else if (tab === 'scanner') {
      targetOpt = 'rozamel_scan';
    } else if (tab === 'upi_hub') {
      if (opts?.upiSub === 'scanners') {
        setScannersModalOpen(true);
        return;
      }
      targetOpt = 'upi_transfer';
    }

    selectLeftOption(targetOpt, {
      accountsCategory: opts?.accountsCategory,
      closingSub: opts?.closingSub,
      scannerMode: opts?.scannerMode,
      kioskPreset: opts?.kioskPreset,
    });
  };

  useEffect(() => {
    if (accounts.length > 0) {
      if (hasRemoteScannersRef.current && scannersRef.current.length > 0) {
        const normalized = normalizeScannersWithAccounts(scannersRef.current, accounts);
        setScanners(normalized);
        saveStoredScanners(normalized);
      } else {
        setScanners(loadStoredScanners(accounts));
      }
    }
  }, [accounts]);

  const handleSaveScanners = (next: ShopQrScanner[]) => {
    const normalized = accounts.length > 0 ? normalizeScannersWithAccounts(next, accounts) : next;
    hasRemoteScannersRef.current = true;
    setScanners(normalized);
    saveStoredScanners(normalized);
    syncScannersToSupabase(normalized).catch(() => {});
  };

  const enqueueConfirmPopup = (confirmItem: PendingScannerConfirm) => {
    setPendingConfirmQueue((prev) =>
      prev.some((p) => p.id === confirmItem.id || (confirmItem.alertId && p.alertId === confirmItem.alertId))
        ? prev
        : [...prev, confirmItem]
    );
  };

  const triggerIncomingAlertFeedback = (alertRow: PendingAlert) => {
    if (soundEnabledRef.current) {
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(880, ctx.currentTime);
          osc.frequency.setValueAtTime(1174, ctx.currentTime + 0.12);
          gain.gain.setValueAtTime(0.15, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.36);
        }
      } catch {
        // ignore audio errors
      }
    }

    if (voiceEnabledRef.current && 'speechSynthesis' in window) {
      try {
        const utter = new SpeechSynthesisUtterance(
          `Naya bank alert aaya hai, ${alertRow.detected_amount} rupaye, ${alertRow.source_app}`
        );
        utter.lang = 'hi-IN';
        window.speechSynthesis.speak(utter);
      } catch {
        // ignore speech errors
      }
    }

    if (browserNotifRef.current && 'Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(`Dhanlaxmi Alert: ₹${alertRow.detected_amount}`, {
          body: `${alertRow.source_app} · ${alertRow.raw_text.slice(0, 80)}`,
        });
      } catch {
        // ignore notification errors
      }
    }
  };

  const fetchAllData = async (manualRefresh = false, silent = false) => {
    if (inFlightFetchRef.current && !manualRefresh) {
      return inFlightFetchRef.current;
    }

    const run = async () => {
      if (!silent) setDbError('');
      if (manualRefresh) setLoading(true);
      else if (silent) setBgSyncing(true);
      setSyncSource('syncing');

      try {
        const [accRes, txRes, alertRes, kycRes, kbRes, scannerRes, metaRes, kbModesRes, bhRes, regRes, udhariRemRes, emiRes] = await Promise.all([
          supabase
            .from('shop_accounts')
            .select('*')
            .eq('shop_id', SHOP_ID)
            .order('id', { ascending: true }),
          supabase
            .from('shop_transactions')
            .select('*')
            .eq('shop_id', SHOP_ID)
            .order('created_at', { ascending: false })
            .limit(1000),
          supabase
            .from('pending_alerts')
            .select('*')
            .eq('shop_id', SHOP_ID)
            .not(
              'status',
              'in',
              `(${KYC_VAULT_STATUS},${KHATABOOK_VAULT_STATUS},${KHATABOOK_MODES_VAULT_STATUS},${SCANNER_VAULT_STATUS},${ACCOUNT_META_VAULT_STATUS},${BALANCE_HISTORY_VAULT_STATUS},${CUSTOMER_REGISTER_VAULT_STATUS},${UDHARI_META_VAULT_STATUS},${MONTHLY_EMI_VAULT_STATUS})`
            )
            .order('created_at', { ascending: false })
            .limit(200),
          supabase
            .from('pending_alerts')
            .select('*')
            .eq('shop_id', SHOP_ID)
            .eq('status', KYC_VAULT_STATUS)
            .order('created_at', { ascending: false })
            .limit(1000),
          supabase
            .from('pending_alerts')
            .select('*')
            .eq('shop_id', SHOP_ID)
            .eq('status', KHATABOOK_VAULT_STATUS)
            .order('created_at', { ascending: false })
            .limit(1000),
          supabase
            .from('pending_alerts')
            .select('*')
            .eq('shop_id', SHOP_ID)
            .eq('status', SCANNER_VAULT_STATUS)
            .order('id', { ascending: false })
            .limit(1),
          supabase
            .from('pending_alerts')
            .select('*')
            .eq('shop_id', SHOP_ID)
            .eq('status', ACCOUNT_META_VAULT_STATUS)
            .order('id', { ascending: false })
            .limit(1),
          supabase
            .from('pending_alerts')
            .select('*')
            .eq('shop_id', SHOP_ID)
            .eq('status', KHATABOOK_MODES_VAULT_STATUS)
            .order('id', { ascending: false })
            .limit(1),
          supabase
            .from('pending_alerts')
            .select('*')
            .eq('shop_id', SHOP_ID)
            .eq('status', BALANCE_HISTORY_VAULT_STATUS)
            .order('id', { ascending: false })
            .limit(1),
          supabase
            .from('pending_alerts')
            .select('*')
            .eq('shop_id', SHOP_ID)
            .eq('status', CUSTOMER_REGISTER_VAULT_STATUS)
            .order('created_at', { ascending: false })
            .limit(1000),
          supabase
            .from('pending_alerts')
            .select('*')
            .eq('shop_id', SHOP_ID)
            .eq('status', UDHARI_META_VAULT_STATUS)
            .order('id', { ascending: false })
            .limit(1),
          supabase
            .from('pending_alerts')
            .select('*')
            .eq('shop_id', SHOP_ID)
            .eq('status', MONTHLY_EMI_VAULT_STATUS)
            .order('id', { ascending: false })
            .limit(1),
        ]);

        const errors: string[] = [];

        let nextAccounts: ShopAccount[] = accountsRef.current;
        if (accRes.error) {
          errors.push(accRes.error.message);
          setSyncSource('local_cache');
        } else {
          const rawRemote = Array.isArray(accRes.data) ? accRes.data : [];
          if (rawRemote.length > 0) {
            for (const item of rawRemote) {
              const s = sanitizeShopAccount(item);
              if (s) {
                knownRemoteAccountIdsRef.current.add(s.id);
                pendingLocalAccountIdsRef.current.delete(s.id);
              }
            }
          }
          const cached = loadLocalAccountsCache();
          const baseline = accountsRef.current.length > 0 ? accountsRef.current : cached;
          const mergedAccs = mergeAccountsSafely(rawRemote, baseline, {
            deletedIds: deletedAccountIdsRef.current,
            knownRemoteIds: knownRemoteAccountIdsRef.current,
            pendingLocalIds: pendingLocalAccountIdsRef.current,
          });
          nextAccounts = mergedAccs;
          accountsRef.current = mergedAccs;
          setAccounts(mergedAccs);
          if (rawRemote.length > 0) {
            overwriteLocalAccountsCache(mergedAccs, 'cloud');
            saveAccountsBackupSnapshot(mergedAccs, 'cloud-sync');
            setSyncSource('cloud_synced');
            setCloudAccountCount(rawRemote.length);
          } else {
            saveLocalAccountsCache(mergedAccs, 'local');
            setSyncSource('local_cache');
          }
        }

        if (txRes.error) {
          errors.push(txRes.error.message);
        } else {
          const rawTxs = Array.isArray(txRes.data) ? txRes.data : [];
          const cachedTxs = loadLocalTransactionsCache();
          const txBaseline = cachedTxs;
          setTransactions((prev) => {
            const base = prev.length > 0 ? prev : txBaseline;
            const mergedTxs = mergeTransactionsSafely(rawTxs, base, deletedTxIdsRef.current);
            if (rawTxs.length > 0) overwriteLocalTransactionsCache(mergedTxs);
            else saveLocalTransactionsCache(mergedTxs);
            return mergedTxs;
          });
        }

        if (alertRes.error) {
          errors.push(alertRes.error.message);
        } else {
          setAlerts((alertRes.data || []) as PendingAlert[]);
        }

        if (errors.length > 0 && !silent) {
          setDbError(errors[0]);
        }

        if (!metaRes.error && metaRes.data && metaRes.data.length > 0) {
          const parsedMobiles = parseAccountMetaVaultRow(metaRes.data[0] as PendingAlert);
          if (parsedMobiles) {
            setAccountMobiles(parsedMobiles);
            saveLocalAccountMobiles(parsedMobiles);
          }
        }

        if (!kbModesRes.error && kbModesRes.data && kbModesRes.data.length > 0) {
          const parsedModes = parseKhatabookModesAlertRow(kbModesRes.data[0] as PendingAlert);
          if (parsedModes) {
            const mergedModes = mergeKhatabookAccountModes(
              parsedModes,
              loadLocalKhatabookAccountModes()
            );
            khatabookModesRef.current = mergedModes;
            setKhatabookAccountModes(mergedModes);
            saveLocalKhatabookAccountModes(mergedModes);
          }
        }

        if (!bhRes.error && bhRes.data && bhRes.data.length > 0) {
          const parsedHistory = parseBalanceHistoryVaultRow(bhRes.data[0] as PendingAlert);
          if (parsedHistory) {
            const mergedHistory = mergeBalanceCheckpoints(
              parsedHistory,
              loadLocalBalanceCheckpoints()
            );
            balanceHistoryRef.current = mergedHistory;
            setBalanceHistory(mergedHistory);
            saveLocalBalanceCheckpoints(mergedHistory);
          }
        }

        if (nextAccounts.length > 0) {
          recordBalanceCheckpoint('Auto Sync Baseline', 'auto', nextAccounts, {
            syncRemote: !bhRes.error && (!bhRes.data || bhRes.data.length === 0),
          });
        }

        if (!scannerRes.error && scannerRes.data && scannerRes.data.length > 0) {
          const parsedScanners = parseScannerVaultRow(scannerRes.data[0] as PendingAlert);
          if (parsedScanners && parsedScanners.length > 0) {
            hasRemoteScannersRef.current = true;
            const normalized = normalizeScannersWithAccounts(parsedScanners, nextAccounts);
            setScanners(normalized);
            saveStoredScanners(normalized);
          }
        }

        if (!kycRes.error && kycRes.data) {
          const remoteKycs = (kycRes.data as PendingAlert[])
            .map(parseKycAlertRow)
            .filter((x): x is WalkInCustomer => Boolean(x));
          const localKycs = loadLocalKycCustomers();
          const merged = mergeKycCustomers(remoteKycs, localKycs);
          setWalkInCustomers(merged);
          saveLocalKycCustomers(merged);

          const remoteIdSet = new Set(remoteKycs.map((r) => r.id));
          const toMigrate = merged.filter(
            (c) => !remoteIdSet.has(c.id) && !c.supabaseId && !migratedLocalKycIdsRef.current.has(c.id)
          );
          if (toMigrate.length > 0) {
            for (const item of toMigrate) {
              migratedLocalKycIdsRef.current.add(item.id);
              upsertKycCustomerToSupabase(item)
                .then((saved) => {
                  setWalkInCustomers((prev) => {
                    const next = prev.map((p) => (p.id === saved.id ? saved : p));
                    saveLocalKycCustomers(next);
                    return next;
                  });
                })
                .catch(() => {});
            }
          }
        }

        if (!kbRes.error && kbRes.data) {
          const remoteKbs = (kbRes.data as PendingAlert[])
            .map(parseKhatabookAlertRow)
            .filter((x): x is StandaloneKhatabookEntry => Boolean(x))
            .filter((x) => !deletedKhatabookIdsRef.current.has(x.id));
          const localKbs = loadLocalKhatabookEntries().filter(
            (x) => !deletedKhatabookIdsRef.current.has(x.id)
          );
          const mergedKb = mergeKhatabookEntries(remoteKbs, localKbs).filter(
            (x) => !deletedKhatabookIdsRef.current.has(x.id)
          );
          setStandaloneKhatabookEntries(mergedKb);
          saveLocalKhatabookEntries(mergedKb);

          const remoteKbIdSet = new Set(remoteKbs.map((r) => r.id));
          const toMigrateKb = mergedKb.filter(
            (c) =>
              !remoteKbIdSet.has(c.id) &&
              !c.supabaseId &&
              !migratedLocalKhatabookIdsRef.current.has(c.id)
          );
          if (toMigrateKb.length > 0) {
            for (const item of toMigrateKb) {
              migratedLocalKhatabookIdsRef.current.add(item.id);
              upsertKhatabookEntryToSupabase(item)
                .then((saved) => {
                  setStandaloneKhatabookEntries((prev) => {
                    const next = prev.map((p) => (p.id === saved.id ? saved : p));
                    saveLocalKhatabookEntries(next);
                    return next;
                  });
                })
                .catch(() => {});
            }
          }
        }

        if (!regRes.error && regRes.data) {
          const remoteRegs = (regRes.data as PendingAlert[])
            .map(parseCustomerRegisterAlertRow)
            .filter((x): x is CustomerRegisterEntry => Boolean(x))
            .filter((x) => !deletedCustomerRegisterIdsRef.current.has(x.id));
          const localRegs = loadLocalCustomerRegister().filter(
            (x) => !deletedCustomerRegisterIdsRef.current.has(x.id)
          );
          const mergedRegs = mergeCustomerRegisterEntries(
            remoteRegs,
            localRegs,
            deletedCustomerRegisterIdsRef.current
          );
          setCustomerRegisterEntries(mergedRegs);
          saveLocalCustomerRegister(mergedRegs);

          const remoteRegIdSet = new Set(remoteRegs.map((r) => r.id));
          const toMigrateReg = mergedRegs.filter(
            (c) =>
              !remoteRegIdSet.has(c.id) &&
              !c.supabaseId &&
              !migratedLocalRegisterIdsRef.current.has(c.id)
          );
          if (toMigrateReg.length > 0) {
            for (const item of toMigrateReg) {
              migratedLocalRegisterIdsRef.current.add(item.id);
              upsertCustomerRegisterEntryToSupabase(item)
                .then((saved) => {
                  setCustomerRegisterEntries((prev) => {
                    const next = prev.map((p) => (p.id === saved.id ? saved : p));
                    saveLocalCustomerRegister(next);
                    return next;
                  });
                })
                .catch(() => {});
            }
          }
        }

        if (!udhariRemRes.error && udhariRemRes.data && udhariRemRes.data.length > 0) {
          const parsedRem = parseUdhariRemindersVaultRow(udhariRemRes.data[0] as PendingAlert);
          if (parsedRem) {
            const mergedRem = mergeUdhariReminders(parsedRem, loadLocalUdhariReminders());
            udhariRemindersRef.current = mergedRem;
            setUdhariReminders(mergedRem);
            saveLocalUdhariReminders(mergedRem);
          }
        }

        if (!emiRes.error && emiRes.data && emiRes.data.length > 0) {
          const parsedEmis = parseMonthlyEmisVaultRow(emiRes.data[0] as PendingAlert);
          if (parsedEmis) {
            const mergedEmis = mergeMonthlyEmis(
              parsedEmis,
              loadLocalMonthlyEmis(),
              deletedEmiIdsRef.current
            );
            monthlyEmisRef.current = mergedEmis;
            setMonthlyEmis(mergedEmis);
            saveLocalMonthlyEmis(mergedEmis);
          }
        }

        const nowIso = new Date().toISOString();
        setLastSyncedAt(nowIso);
        lastSyncMsRef.current = Date.now();
        if (!silent && errors.length === 0) setDbError('');

        if (manualRefresh && errors.length === 0) {
          showToast(`☁️ Live Cloud Data Synced! (${nextAccounts.length} accounts · Mobile & PC aligned)`);
        }
      } catch (err) {
        setSyncSource('local_cache');
        if (!silent) {
          setDbError(err instanceof Error ? err.message : 'Failed to connect to Supabase');
        }
      } finally {
        setLoading(false);
        setBgSyncing(false);
        inFlightFetchRef.current = null;
      }
    };

    const promise = run();
    inFlightFetchRef.current = promise;
    return promise;
  };

  const handleSyncLatestFromCloud = async () => {
    deletedAccountIdsRef.current.clear();
    pendingLocalAccountIdsRef.current.clear();
    deletedTxIdsRef.current.clear();
    await fetchAllData(true, false);
  };

  const handlePushCurrentStateToCloud = async () => {
    if (pushingToCloud) return;
    setPushingToCloud(true);
    setDbError('');
    try {
      let kbSynced = 0;
      for (const item of standaloneKhatabookEntries) {
        if (!item.supabaseId) {
          const saved = await upsertKhatabookEntryToSupabase(item);
          kbSynced++;
          setStandaloneKhatabookEntries((prev) => {
            const next = prev.map((e) => (e.id === saved.id ? saved : e));
            saveLocalKhatabookEntries(next);
            return next;
          });
        }
      }
      for (const item of customerRegisterEntries) {
        if (!item.supabaseId) {
          const saved = await upsertCustomerRegisterEntryToSupabase(item);
          setCustomerRegisterEntries((prev) => {
            const next = prev.map((e) => (e.id === saved.id ? saved : e));
            saveLocalCustomerRegister(next);
            return next;
          });
        }
      }
      await Promise.all([
        syncKhatabookAccountModesToSupabase(khatabookModesRef.current).catch(() => {}),
        syncAccountMobilesToSupabase(accountMobiles).catch(() => {}),
        syncScannersToSupabase(scannersRef.current).catch(() => {}),
        syncUdhariRemindersToSupabase(udhariRemindersRef.current).catch(() => {}),
        syncMonthlyEmisToSupabase(monthlyEmisRef.current).catch(() => {}),
      ]);
      recordBalanceCheckpoint('Manual Cloud Sync Snapshot', 'manual', accountsRef.current, {
        force: true,
        syncRemote: true,
      });
      await fetchAllData(false, false);
      showToast(
        `☁️ Pushed state & synced with Cloud (${accountsRef.current.length} a/c${
          kbSynced > 0 ? `, ${kbSynced} Khatabook entries` : ''
        }).`
      );
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Failed to push state to cloud');
    } finally {
      setPushingToCloud(false);
    }
  };

  useEffect(() => {
    fetchAllData();

    const markRealtimePulse = () => {
      setLastSyncedAt(new Date().toISOString());
      lastSyncMsRef.current = Date.now();
    };

    const channel = supabase
      .channel('dhanlaxmi-live-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'shop_accounts', filter: `shop_id=eq.${SHOP_ID}` },
        (payload) => {
          markRealtimePulse();
          if (payload.eventType === 'INSERT') {
            const row = sanitizeShopAccount(payload.new);
            if (!row) return;
            deletedAccountIdsRef.current.delete(row.id);
            knownRemoteAccountIdsRef.current.add(row.id);
            setAccounts((prev) => (prev.some((a) => a.id === row.id) ? prev : [...prev, row]));
          } else if (payload.eventType === 'UPDATE') {
            const row = sanitizeShopAccount(payload.new);
            if (!row) return;
            knownRemoteAccountIdsRef.current.add(row.id);
            setAccounts((prev) => prev.map((a) => (a.id === row.id ? row : a)));
          } else if (payload.eventType === 'DELETE') {
            const row = payload.old as { id: string };
            if (!row?.id) return;
            deletedAccountIdsRef.current.add(row.id);
            setAccounts((prev) => {
              const next = prev.filter((a) => a.id !== row.id);
              overwriteLocalAccountsCache(next);
              return next;
            });
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'shop_transactions', filter: `shop_id=eq.${SHOP_ID}` },
        (payload) => {
          markRealtimePulse();
          if (payload.eventType === 'INSERT') {
            const row = sanitizeShopTransaction(payload.new);
            if (!row) return;
            setTransactions((prev) => (prev.some((t) => t.id === row.id) ? prev : [row, ...prev]));
          } else if (payload.eventType === 'UPDATE') {
            const row = sanitizeShopTransaction(payload.new);
            if (!row) return;
            setTransactions((prev) => prev.map((t) => (t.id === row.id ? row : t)));
          } else if (payload.eventType === 'DELETE') {
            const row = payload.old as { id: number };
            if (!row?.id) return;
            deletedTxIdsRef.current.add(row.id);
            setTransactions((prev) => prev.filter((t) => t.id !== row.id));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pending_alerts', filter: `shop_id=eq.${SHOP_ID}` },
        (payload) => {
          markRealtimePulse();
          if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
            const row = payload.new as PendingAlert;
            if (row.status === SCANNER_VAULT_STATUS || row.source_app === SCANNER_VAULT_SOURCE_APP) {
              const parsedScanners = parseScannerVaultRow(row);
              if (parsedScanners && parsedScanners.length > 0) {
                hasRemoteScannersRef.current = true;
                const normalized = normalizeScannersWithAccounts(parsedScanners, accountsRef.current);
                setScanners(normalized);
                saveStoredScanners(normalized);
              }
              return;
            }
            if (row.status === KYC_VAULT_STATUS || row.source_app === KYC_VAULT_SOURCE_APP) {
              const kycObj = parseKycAlertRow(row);
              if (kycObj) {
                setWalkInCustomers((prev) => {
                  const next = mergeKycCustomers([kycObj], prev);
                  saveLocalKycCustomers(next);
                  return next;
                });
              }
              return;
            }
            if (row.status === KHATABOOK_VAULT_STATUS || row.source_app === KHATABOOK_VAULT_SOURCE_APP) {
              const kbObj = parseKhatabookAlertRow(row);
              if (kbObj && !deletedKhatabookIdsRef.current.has(kbObj.id)) {
                setStandaloneKhatabookEntries((prev) => {
                  const next = mergeKhatabookEntries([kbObj], prev).filter(
                    (x) => !deletedKhatabookIdsRef.current.has(x.id)
                  );
                  saveLocalKhatabookEntries(next);
                  return next;
                });
              }
              return;
            }
            if (row.status === KHATABOOK_MODES_VAULT_STATUS || row.source_app === KHATABOOK_MODES_VAULT_SOURCE_APP) {
              const parsedModes = parseKhatabookModesAlertRow(row);
              if (parsedModes) {
                const mergedModes = mergeKhatabookAccountModes(
                  parsedModes,
                  khatabookModesRef.current
                );
                khatabookModesRef.current = mergedModes;
                setKhatabookAccountModes(mergedModes);
                saveLocalKhatabookAccountModes(mergedModes);
              }
              return;
            }
            if (row.status === ACCOUNT_META_VAULT_STATUS || row.source_app === ACCOUNT_META_VAULT_SOURCE_APP) {
              const parsedMobiles = parseAccountMetaVaultRow(row);
              if (parsedMobiles) {
                setAccountMobiles(parsedMobiles);
                saveLocalAccountMobiles(parsedMobiles);
              }
              return;
            }
            if (row.status === BALANCE_HISTORY_VAULT_STATUS || row.source_app === BALANCE_HISTORY_VAULT_SOURCE_APP) {
              const parsedHistory = parseBalanceHistoryVaultRow(row);
              if (parsedHistory) {
                const mergedHistory = mergeBalanceCheckpoints(
                  parsedHistory,
                  balanceHistoryRef.current
                );
                balanceHistoryRef.current = mergedHistory;
                setBalanceHistory(mergedHistory);
                saveLocalBalanceCheckpoints(mergedHistory);
              }
              return;
            }
            if (row.status === CUSTOMER_REGISTER_VAULT_STATUS || row.source_app === CUSTOMER_REGISTER_SOURCE_APP) {
              const regObj = parseCustomerRegisterAlertRow(row);
              if (regObj && !deletedCustomerRegisterIdsRef.current.has(regObj.id)) {
                setCustomerRegisterEntries((prev) => {
                  const next = mergeCustomerRegisterEntries(
                    [regObj],
                    prev,
                    deletedCustomerRegisterIdsRef.current
                  );
                  saveLocalCustomerRegister(next);
                  return next;
                });
              }
              return;
            }
          }

          if (payload.eventType === 'INSERT') {
            const row = payload.new as PendingAlert;
            setAlerts((prev) => {
              if (prev.some((al) => al.id === row.id)) return prev;
              if (row.status === 'pending') {
                triggerIncomingAlertFeedback(row);
                if (!autoPostRef.current && Number(row.detected_amount || 0) > 0 && accountsRef.current.length > 0) {
                  const confirmItem = buildConfirmFromAlert(
                    row,
                    scannersRef.current,
                    accountsRef.current
                  );
                  enqueueConfirmPopup(confirmItem);
                }
              }
              return [row, ...prev];
            });
          } else if (payload.eventType === 'UPDATE') {
            const row = payload.new as PendingAlert;
            setAlerts((prev) => prev.map((al) => (al.id === row.id ? row : al)));
          } else if (payload.eventType === 'DELETE') {
            const row = payload.old as { id: number };
            setAlerts((prev) => prev.filter((al) => al.id !== row.id));
            setWalkInCustomers((prev) => {
              if (!prev.some((c) => c.supabaseId === row.id)) return prev;
              const next = prev.filter((c) => c.supabaseId !== row.id);
              saveLocalKycCustomers(next);
              return next;
            });
            setStandaloneKhatabookEntries((prev) => {
              if (!prev.some((c) => c.supabaseId === row.id)) return prev;
              const next = prev.filter((c) => c.supabaseId !== row.id);
              saveLocalKhatabookEntries(next);
              return next;
            });
            setCustomerRegisterEntries((prev) => {
              if (!prev.some((c) => c.supabaseId === row.id)) return prev;
              const next = prev.filter((c) => c.supabaseId !== row.id);
              saveLocalCustomerRegister(next);
              return next;
            });
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setRealtimeStatus('live');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setRealtimeStatus('polling');
        }
      });

    const triggerSilentRefreshIfStale = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (Date.now() - lastSyncMsRef.current < 2500) return;
      fetchAllData(false, true).catch(() => {});
    };

    const pollTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      fetchAllData(false, true).catch(() => {});
    }, 12000);

    const onVisibility = () => {
      if (!document.hidden) triggerSilentRefreshIfStale();
    };
    const onFocus = () => triggerSilentRefreshIfStale();
    const onOnline = () => fetchAllData(false, true).catch(() => {});

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);

    return () => {
      window.clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      supabase.removeChannel(channel);
    };
  }, []);

  const toggleAutoPost = (enabled: boolean) => {
    setAutoPostEnabled(enabled);
    try {
      localStorage.setItem('dhanlaxmi_auto_post_alerts', String(enabled));
    } catch {
      // ignore
    }
  };

  const toggleTrustedApp = (app: string) => {
    setTrustedApps((prev) => {
      const next = prev.includes(app) ? prev.filter((x) => x !== app) : [...prev, app];
      try {
        localStorage.setItem('dhanlaxmi_trusted_apps', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleSoundAlert = (enabled: boolean) => {
    setSoundAlertEnabled(enabled);
    try {
      localStorage.setItem('dhanlaxmi_sound_alert', String(enabled));
    } catch {
      // ignore
    }
  };

  const toggleVoiceAlert = (enabled: boolean) => {
    setVoiceAlertEnabled(enabled);
    try {
      localStorage.setItem('dhanlaxmi_voice_alert', String(enabled));
    } catch {
      // ignore
    }
  };

  const toggleBrowserNotif = async (enabled: boolean) => {
    if (enabled && 'Notification' in window && Notification.permission !== 'granted') {
      await Notification.requestPermission().catch(() => {});
    }
    setBrowserNotifEnabled(enabled);
    try {
      localStorage.setItem('dhanlaxmi_browser_notif', String(enabled));
    } catch {
      // ignore
    }
  };

  const hydratedAccounts = useMemo(
    () =>
      accounts.map((a) =>
        accountMobiles[a.id] ? { ...a, mobile: accountMobiles[a.id] } : a
      ),
    [accounts, accountMobiles]
  );

  const livePassbookAccount = useMemo(() => {
    if (!passbookAccount) return null;
    return hydratedAccounts.find((a) => a.id === passbookAccount.id) || passbookAccount;
  }, [passbookAccount, hydratedAccounts]);

  const accMap = useMemo(() => {
    const m: Record<string, ShopAccount> = {};
    for (const a of accounts) m[a.id] = a;
    return m;
  }, [accounts]);

  const dateRange = useMemo(
    () => getDateRangeForPeriod(period, customStart, customEnd),
    [period, customStart, customEnd]
  );

  const periodTransactions = useMemo(() => {
    const startMs = dateRange.start.getTime();
    const endMs = dateRange.end.getTime();
    return transactions.filter((tx) => {
      const t = new Date(tx.created_at).getTime();
      return t >= startMs && t <= endMs;
    });
  }, [transactions, dateRange]);

  const todayTransactions = useMemo(() => {
    const todayRange = getDateRangeForPeriod('today');
    const startMs = todayRange.start.getTime();
    const endMs = todayRange.end.getTime();
    return transactions.filter((tx) => {
      const t = new Date(tx.created_at).getTime();
      return t >= startMs && t <= endMs;
    });
  }, [transactions]);

  const last5TodayEntries = useMemo(() => todayTransactions.slice(0, 5), [todayTransactions]);

  const totals = useMemo(() => computeBucketTotals(accounts), [accounts]);

  const reversibleTxs = useMemo(
    () => transactions.filter((t) => !isZeroImpactVerification(t)),
    [transactions]
  );

  const overallLatestReversibleTx = reversibleTxs[0] || null;

  const { latestBucket1Tx, latestBucket2Tx, latestBucket3Tx } = useMemo<{
    latestBucket1Tx: ShopTransaction | null;
    latestBucket2Tx: ShopTransaction | null;
    latestBucket3Tx: ShopTransaction | null;
  }>(() => {
    let b1: ShopTransaction | null = null;
    let b2: ShopTransaction | null = null;
    let b3: ShopTransaction | null = null;

    for (const tx of reversibleTxs) {
      const deltas = getTransactionRawDeltas(tx);
      for (const accId of Object.keys(deltas)) {
        if (!deltas[accId]) continue;
        const acc = accMap[accId];
        if (!acc || getSpecialKhataKind(acc) !== null) continue;
        const b = getAccountBucket(acc);
        if (b === 'bucket1' && !b1) b1 = tx;
        else if (b === 'bucket2' && !b2) b2 = tx;
        else if (b === 'bucket3' && !b3) b3 = tx;
      }
      if (b1 && b2 && b3) break;
    }

    return { latestBucket1Tx: b1, latestBucket2Tx: b2, latestBucket3Tx: b3 };
  }, [reversibleTxs, accMap]);

  const recoverableAccounts = useMemo(
    () =>
      discoverRecoverableMissingAccounts({
        liveAccounts: accounts,
        transactions,
        checkpoints: balanceHistory,
        backupSnapshots: loadAccountsBackupRing(),
      }),
    [accounts, balanceHistory, transactions]
  );

  const latestUndoAny = undoStack[0] || null;
  const latestBatchUndoAction = useMemo(
    () => undoStack.find((a) => a.isBatchImport) || null,
    [undoStack]
  );
  const latestBatchEmiUndo = useMemo(
    () => undoStack.find((a) => Boolean(a.emiBatchUndo)) || null,
    [undoStack]
  );
  const latestBatchUdhariUndo = useMemo(
    () => undoStack.find((a) => Boolean(a.udhariBatchUndo)) || null,
    [undoStack]
  );
  const latestRedoAny = redoStack[0] || null;
  const latestUndoBucket1 = useMemo(
    () => undoStack.find((a) => a.buckets.includes('bucket1')) || null,
    [undoStack]
  );
  const latestUndoBucket2 = useMemo(
    () => undoStack.find((a) => a.buckets.includes('bucket2')) || null,
    [undoStack]
  );
  const latestUndoBucket3 = useMemo(
    () => undoStack.find((a) => a.buckets.includes('bucket3')) || null,
    [undoStack]
  );
  const latestRedoBucket1 = useMemo(
    () => redoStack.find((a) => a.buckets.includes('bucket1')) || null,
    [redoStack]
  );
  const latestRedoBucket2 = useMemo(
    () => redoStack.find((a) => a.buckets.includes('bucket2')) || null,
    [redoStack]
  );
  const latestRedoBucket3 = useMemo(
    () => redoStack.find((a) => a.buckets.includes('bucket3')) || null,
    [redoStack]
  );

  const periodFlows = useMemo(() => {
    let assetsIn = 0;
    let assetsOut = 0;
    let financerLiya = 0;
    let financerChuka = 0;

    for (const tx of periodTransactions) {
      if (isZeroImpactVerification(tx)) continue;
      if (tx.from_account_id === tx.to_account_id) {
        const selfAcc = accMap[tx.to_account_id];
        if (selfAcc && getSpecialKhataKind(selfAcc) !== null) continue;
      }
      const deltas = getTransactionRawDeltas(tx);
      for (const [accId, rawDelta] of Object.entries(deltas)) {
        if (!rawDelta) continue;
        const acc = accMap[accId];
        if (!acc || getSpecialKhataKind(acc) !== null) continue;
        const bucket = getAccountBucket(acc);
        if (bucket === 'bucket1') {
          const eff = -rawDelta;
          if (eff > 0) assetsIn += eff;
          else if (eff < 0) assetsOut += Math.abs(eff);
        } else if (bucket === 'bucket3') {
          if (rawDelta > 0) financerLiya += rawDelta;
          else if (rawDelta < 0) financerChuka += Math.abs(rawDelta);
        }
      }
    }

    return { assetsIn, assetsOut, financerLiya, financerChuka };
  }, [periodTransactions, accMap]);

  const periodItrSummary = useMemo(
    () => computeCaItrSummary(accounts, periodTransactions, dateRange.label),
    [accounts, periodTransactions, dateRange.label]
  );

  const cashGallaAccount = useMemo(
    () => accounts.find((a) => a.name.toLowerCase().includes('cash galla')) || null,
    [accounts]
  );

  const cashGallaDisplay = useMemo(
    () => (cashGallaAccount ? getDisplayBalance(cashGallaAccount).absAmount : 0),
    [cashGallaAccount]
  );

  const todayItrSummary = useMemo(
    () => computeCaItrSummary(accounts, todayTransactions, 'Today'),
    [accounts, todayTransactions]
  );

  const todayKioskCounters = useMemo(() => {
    const aeps = { count: 0, amount: 0 };
    const upi = { count: 0, amount: 0 };
    const dmt = { count: 0, amount: 0 };
    const card = { count: 0, amount: 0 };
    let commTxnCount = 0;

    for (const tx of todayTransactions) {
      if (isZeroImpactVerification(tx)) continue;
      const amt = Number(tx.amount || 0);
      const fee = Number(tx.fee || 0);
      const src = (tx.source || '').toLowerCase();
      const note = (tx.note || '').toLowerCase();
      const toAcc = accMap[tx.to_account_id];
      const fromAcc = accMap[tx.from_account_id];
      const isDirectVyapar =
        tx.from_account_id === tx.to_account_id &&
        toAcc &&
        getSpecialKhataKind(toAcc) === 'vyapar';

      if (fee > 0 || isDirectVyapar) {
        commTxnCount += 1;
      }

      if (src.includes('aeps') || note.includes('[aeps') || note.includes('aeps')) {
        aeps.count += 1;
        aeps.amount += amt;
      } else if (
        src.includes('dmt') ||
        src.includes('money transfer') ||
        note.includes('[dmt') ||
        note.includes('dmt')
      ) {
        dmt.count += 1;
        dmt.amount += amt;
      } else if (
        src.includes('credit card') ||
        src.includes('debit card') ||
        src.includes('card swipe') ||
        note.includes('credit card') ||
        note.includes('debit card') ||
        (fromAcc && getBaseCategory(fromAcc.category).toLowerCase().includes('credit card'))
      ) {
        card.count += 1;
        card.amount += amt;
      } else if (
        src.includes('upi') ||
        src.includes('scanner') ||
        note.includes('[upi') ||
        note.includes('[scanner') ||
        note.includes('upi')
      ) {
        upi.count += 1;
        upi.amount += amt;
      }
    }

    return { aeps, upi, dmt, card, commTxnCount };
  }, [todayTransactions, accMap]);

  const cashGallaOpeningDisplay = useMemo(() => {
    if (!cashGallaAccount) return 0;
    let todayRawDelta = 0;
    for (const tx of todayTransactions) {
      const deltas = getTransactionRawDeltas(tx);
      todayRawDelta += Number(deltas[cashGallaAccount.id] || 0);
    }
    const currentRaw = Number(cashGallaAccount.balance || 0);
    const openingRaw = currentRaw - todayRawDelta;
    return Math.max(0, -openingRaw);
  }, [cashGallaAccount, todayTransactions]);

  const mainUpiBankAccount = useMemo(() => {
    return (
      accounts.find((a) => /main\s*upi|upi\s*bank/i.test(a.name)) ||
      accounts.find((a) => getBaseCategory(a.category).toLowerCase().includes('bank')) ||
      null
    );
  }, [accounts]);

  const pendingAlertsCount = useMemo(
    () => alerts.filter((a) => a.status === 'pending').length,
    [alerts]
  );

  const sidebarPreviewMetrics = useMemo<SidebarPreviewMetrics>(() => {
    const todayRange = getDateRangeForPeriod('today');
    const startMs = todayRange.start.getTime();
    const endMs = todayRange.end.getTime();
    const todayRegisterCount = customerRegisterEntries.filter((e) => {
      const ts = new Date(e.createdAt).getTime();
      return ts >= startMs && ts <= endMs;
    }).length;
    const activeUdhariAccounts = accounts.filter(
      (a) =>
        getAccountBucket(a) === 'bucket2' &&
        getSpecialKhataKind(a) === null &&
        Math.abs(Number(a.balance || 0)) >= 0.01
    );
    const activeUdhariCount = activeUdhariAccounts.length;
    const todayKey = getLocalDateKey();
    let udhariDueCount = 0;
    let udhariOverdueCount = 0;
    for (const acc of activeUdhariAccounts) {
      const rem = udhariReminders[acc.id];
      if (!rem?.dueDate) continue;
      const st = getDueReminderStatus(rem.dueDate, todayKey);
      if (st.status === 'overdue') {
        udhariOverdueCount += 1;
        udhariDueCount += 1;
      } else if (st.status === 'due_today' || st.status === 'due_tomorrow') {
        udhariDueCount += 1;
      }
    }

    const monthlyEmiCount = monthlyEmis.length;
    const monthlyEmiTotalOutgo = monthlyEmis.reduce(
      (sum, e) => sum + Math.max(0, Number(e.monthlyAmount || 0)),
      0
    );
    let monthlyEmiDueCount = 0;
    let monthlyEmiNextDueDate = '';
    for (const emi of monthlyEmis) {
      if (!monthlyEmiNextDueDate || emi.dueDate < monthlyEmiNextDueDate) {
        monthlyEmiNextDueDate = emi.dueDate;
      }
      const st = getDueReminderStatus(emi.dueDate, todayKey);
      if (st.status === 'overdue' || st.status === 'due_today' || st.status === 'due_tomorrow') {
        monthlyEmiDueCount += 1;
      }
    }

    let gharKharchToday = 0;
    let vyaparKharchToday = 0;
    let gharKharchTotal = 0;
    let vyaparKharchTotal = 0;
    const cdmBatchTotals: Record<string, number> = {};
    for (const tx of transactions) {
      if (isZeroImpactVerification(tx)) continue;
      const amt = Number(tx.amount || 0);
      const ts = new Date(tx.created_at).getTime();
      const inToday = ts >= startMs && ts <= endMs;
      const expMeta = parseExpenseMeta(tx);
      if (expMeta.category === 'ghar') {
        gharKharchTotal += amt;
        if (inToday) gharKharchToday += amt;
      } else if (expMeta.category === 'vyapar') {
        vyaparKharchTotal += amt;
        if (inToday) vyaparKharchToday += amt;
      }
      const batchId = extractBatchTxId(tx);
      if (batchId && batchId.startsWith('CDM-')) {
        if (cdmBatchTotals[batchId] === undefined) {
          cdmBatchTotals[batchId] = amt;
        }
      }
    }
    const cdmBatchValues = Object.values(cdmBatchTotals);
    const cdmBatchCount = cdmBatchValues.length;
    const cdmTotalVolume = cdmBatchValues.reduce((s, v) => s + v, 0);

    return {
      b1Count: totals.b1Count,
      b2Count: totals.b2Count,
      b3Count: totals.b3Count,
      activeUdhariCount,
      udhariDueCount,
      udhariOverdueCount,
      monthlyEmiCount,
      monthlyEmiTotalOutgo,
      monthlyEmiDueCount,
      monthlyEmiNextDueDate,
      gharKharchToday,
      vyaparKharchToday,
      gharKharchTotal,
      vyaparKharchTotal,
      cdmBatchCount,
      cdmTotalVolume,
      bucket1CrCount: totals.bucket1CrCount,
      bucket1CrTotal: totals.bucket1CrTotal,
      netBucket1Assets: totals.netBucket1Assets,
      cashTotal: totals.cashTotal,
      bankTotal: totals.bankTotal,
      portalTotal: totals.portalTotal,
      cardsTotal: totals.cardsTotal,
      loansOnlyTotal: totals.loansTotal,
      netShuddhHisab: totals.netShuddhHisab,
      totalAccountsCount: accounts.length,
      cashGallaDisplay,
      cashGallaOpeningDisplay,
      todayCommTotal: todayItrSummary.totalCommissionEarned,
      todayCommTxnCount: todayKioskCounters.commTxnCount,
      vyaparAepsTotal: totals.vyaparAepsTotal,
      vyaparPhotocopyTotal: totals.vyaparPhotocopyTotal,
      periodCommTotal: periodItrSummary.totalCommissionEarned,
      periodLabel: dateRange.label,
      mainUpiBankLabel: mainUpiBankAccount
        ? `${mainUpiBankAccount.name} (${formatRawBalance(mainUpiBankAccount.balance)})`
        : `Banks (${formatINR(totals.bankTotal)} Dr.)`,
      todayKiosk: {
        aeps: todayKioskCounters.aeps,
        upi: todayKioskCounters.upi,
        dmt: todayKioskCounters.dmt,
        card: todayKioskCounters.card,
      },
      todayRegisterCount,
      todayTxCount: todayTransactions.length,
      totalTxCount: transactions.length,
    };
  }, [
    accounts,
    totals,
    customerRegisterEntries,
    udhariReminders,
    monthlyEmis,
    cashGallaDisplay,
    cashGallaOpeningDisplay,
    todayItrSummary.totalCommissionEarned,
    todayKioskCounters,
    periodItrSummary.totalCommissionEarned,
    dateRange.label,
    mainUpiBankAccount,
    todayTransactions.length,
    transactions,
  ]);

  const applyAccountDelta = async (
    accountId: string,
    rawDelta: number
  ): Promise<BalanceChangeRecord> => {
    const { data: freshAcc, error: fetchErr } = await supabase
      .from('shop_accounts')
      .select('*')
      .eq('id', accountId)
      .eq('shop_id', SHOP_ID)
      .single();

    if (fetchErr || !freshAcc) throw new Error(fetchErr?.message || `Account ${accountId} not found`);

    const beforeRaw = Number(freshAcc.balance || 0);
    const nextBal = beforeRaw + rawDelta;
    const { data: updated, error: updErr } = await supabase
      .from('shop_accounts')
      .update({ balance: nextBal })
      .eq('id', accountId)
      .eq('shop_id', SHOP_ID)
      .select()
      .single();

    if (updErr) throw new Error(updErr.message);
    const normalizedRow: ShopAccount = updated
      ? { ...(updated as ShopAccount), balance: Number((updated as ShopAccount).balance ?? nextBal) }
      : { ...(freshAcc as ShopAccount), balance: nextBal };

    accountsRef.current = accountsRef.current.map((a) =>
      a.id === accountId ? normalizedRow : a
    );
    setAccounts((prev) => {
      const next = prev.map((a) => (a.id === accountId ? normalizedRow : a));
      overwriteLocalAccountsCache(next, 'cloud');
      return next;
    });

    const afterRaw = Number(normalizedRow.balance || 0);
    return {
      accountId,
      accountName: normalizedRow.name,
      beforeRaw,
      afterRaw,
      beforeLabel: formatRawBalance(beforeRaw),
      afterLabel: formatRawBalance(afterRaw),
    };
  };

  const findCashGallaAccount = (list: ShopAccount[]) =>
    list.find((a) => a.name.toLowerCase().includes('cash galla')) ||
    list.find((a) => a.name.toLowerCase().includes('galla') && getAccountBucket(a) === 'bucket1') ||
    list.find((a) => getBaseCategory(a.category).toLowerCase() === 'cash') ||
    null;

  const ensureOrFindVyaparAccount = async (
    preferredId?: string,
    subKind: VyaparSubKind = 'aeps_dmt'
  ): Promise<{ account: ShopAccount; createdNow: boolean }> => {
    const currentList = accountsRef.current;
    const matched =
      (preferredId ? currentList.find((a) => a.id === preferredId) : null) ||
      (subKind === 'photocopy_other'
        ? findVyaparPhotocopyAccount(currentList)
        : findVyaparAepsAccount(currentList));
    if (matched) return { account: matched, createdNow: false };

    const id =
      subKind === 'photocopy_other'
        ? `acc_vyapar_photo_${Date.now()}`
        : `acc_vyapar_${Date.now()}`;
    const name =
      subKind === 'photocopy_other'
        ? 'Vyapar: Photocopy & Other'
        : 'Vyapar: AEPS & Money Transfer';
    const category = withSpecialKhataSuffix('Vyapar Khata', 'vyapar');
    const { data, error } = await supabase
      .from('shop_accounts')
      .insert({
        id,
        shop_id: SHOP_ID,
        name,
        category,
        opening: 0,
        balance: 0,
      })
      .select()
      .single();
    if (error || !data) {
      throw new Error(error?.message || `Failed to create ${name} account in Supabase`);
    }
    const created = data as ShopAccount;
    deletedAccountIdsRef.current.delete(created.id);
    knownRemoteAccountIdsRef.current.add(created.id);
    pendingLocalAccountIdsRef.current.add(created.id);
    accountsRef.current = [...accountsRef.current, created];
    setAccounts((prev) => {
      const next = prev.some((a) => a.id === created.id) ? prev : [...prev, created];
      overwriteLocalAccountsCache(next, 'cloud');
      return next;
    });
    return { account: created, createdNow: true };
  };

  const handlePostEntry = async (payload: {
    mode: EntryMode;
    amount: number;
    fee: number;
    includeCommissionInCashGalla?: boolean;
    includeCommissionInVyapar?: boolean;
    vyaparAccountId?: string;
    fromAccountId: string;
    toAccountId: string;
    cardPayoutType?: 'cash_diya' | 'account_transfer';
    itrClass: ItrClass;
    expenseMember?: ExpenseMember;
    loanPrincipal?: number;
    loanInterest?: number;
    loanLiabilityAccountId?: string;
    paidFromAccountId?: string;
    note: string;
    source: string;
    kycCustomer?: Omit<WalkInCustomer, 'id' | 'createdAt' | 'txId'> & { id?: string };
    customerRegisterMeta?: CustomerRegisterDraftMeta;
  }): Promise<{ kycRecord?: WalkInCustomer; changes: BalanceChangeRecord[]; txId?: number }> => {
    const amt = Number(payload.amount);
    const fee = Math.max(0, Number(payload.fee || 0));
    const addCommToCash = fee > 0 && payload.includeCommissionInCashGalla !== false;
    const addCommToVyapar = fee > 0 && payload.includeCommissionInVyapar !== false;

    recordBalanceCheckpoint('Before Quick Entry', 'entry', accountsRef.current, { force: true });

    let insertFrom = payload.fromAccountId;
    let insertTo = payload.toAccountId;
    let finalNote = (payload.note || '')
      .replace(/\s*\[Comm→(?:Cash|Vyapar):[^\]]+\]/gi, '')
      .replace(/\s*\[SingleDir:(?:Cr|Dr)\]/gi, '')
      .trim();
    const changes: BalanceChangeRecord[] = [];
    const cashAcc = findCashGallaAccount(accountsRef.current);
    let commCashAccId: string | null = null;
    let createdVyaparId: string | null = null;
    let commVyaparAccId: string | null = null;

    if (
      payload.mode === 'aeps' ||
      payload.mode === 'dmt' ||
      payload.mode === 'credit_card' ||
      payload.mode === 'debit_card'
    ) {
      const fromAccGuard = accountsRef.current.find((a) => a.id === payload.fromAccountId);
      const toAccGuard = accountsRef.current.find((a) => a.id === payload.toAccountId);
      if (
        (fromAccGuard && getSpecialKhataKind(fromAccGuard) === 'vyapar') ||
        (toAccGuard && getSpecialKhataKind(toAccGuard) === 'vyapar')
      ) {
        throw new Error(
          'Vyapar Khata केवल Commission के लिए है — Principal राशि Portal/Bank/Cash में चुनें।'
        );
      }
    }

    if (payload.mode === 'aeps') {
      const fromIsCash = Boolean(cashAcc && payload.fromAccountId === cashAcc.id);
      if (fromIsCash && addCommToCash) {
        changes.push(await applyAccountDelta(payload.fromAccountId, amt - fee));
        commCashAccId = payload.fromAccountId;
      } else {
        changes.push(await applyAccountDelta(payload.fromAccountId, amt));
        if (addCommToCash && cashAcc) {
          changes.push(await applyAccountDelta(cashAcc.id, -fee));
          commCashAccId = cashAcc.id;
        }
      }
      changes.push(await applyAccountDelta(payload.toAccountId, -amt));
      if (!finalNote) finalNote = 'AEPS Cash Withdrawal';
    } else if (payload.mode === 'credit_card' || payload.mode === 'debit_card') {
      const payout =
        payload.cardPayoutType || payload.customerRegisterMeta?.payoutType || 'cash_diya';
      const cardLabel = payload.mode === 'credit_card' ? 'Credit Card' : 'Debit Card';
      if (payout === 'cash_diya') {
        const fromIsCash = Boolean(cashAcc && payload.fromAccountId === cashAcc.id);
        if (fromIsCash && addCommToCash) {
          changes.push(await applyAccountDelta(payload.fromAccountId, amt - fee));
          commCashAccId = payload.fromAccountId;
        } else {
          changes.push(await applyAccountDelta(payload.fromAccountId, amt));
          if (addCommToCash && cashAcc) {
            changes.push(await applyAccountDelta(cashAcc.id, -fee));
            commCashAccId = cashAcc.id;
          }
        }
        changes.push(await applyAccountDelta(payload.toAccountId, -amt));
        if (!finalNote) finalNote = `${cardLabel} Withdrawal (Cash Diya)`;
      } else {
        const hasInternalTarget =
          Boolean(payload.toAccountId) &&
          payload.toAccountId !== '__external__' &&
          payload.toAccountId !== payload.fromAccountId;
        if (hasInternalTarget) {
          const toIsCash = Boolean(cashAcc && payload.toAccountId === cashAcc.id);
          changes.push(await applyAccountDelta(payload.fromAccountId, amt));
          if (toIsCash && addCommToCash) {
            changes.push(await applyAccountDelta(payload.toAccountId, -(amt + fee)));
            commCashAccId = payload.toAccountId;
          } else {
            changes.push(await applyAccountDelta(payload.toAccountId, -amt));
            if (addCommToCash && cashAcc) {
              changes.push(await applyAccountDelta(cashAcc.id, -fee));
              commCashAccId = cashAcc.id;
            }
          }
        } else {
          insertTo = insertFrom;
          changes.push(await applyAccountDelta(insertFrom, amt));
          if (addCommToCash && cashAcc) {
            changes.push(await applyAccountDelta(cashAcc.id, -fee));
            commCashAccId = cashAcc.id;
          }
          finalNote = `${finalNote || `${cardLabel} Account Transfer`} [SingleDir:Cr]`.trim();
        }
        if (!finalNote) finalNote = `${cardLabel} Account Transfer`;
      }
    } else if (payload.mode === 'dmt') {
      const toIsCash = Boolean(cashAcc && payload.toAccountId === cashAcc.id);
      changes.push(await applyAccountDelta(payload.fromAccountId, amt));
      if (toIsCash && addCommToCash) {
        changes.push(await applyAccountDelta(payload.toAccountId, -(amt + fee)));
        commCashAccId = payload.toAccountId;
      } else {
        changes.push(await applyAccountDelta(payload.toAccountId, -amt));
        if (addCommToCash && cashAcc) {
          changes.push(await applyAccountDelta(cashAcc.id, -fee));
          commCashAccId = cashAcc.id;
        }
      }
      if (!finalNote) finalNote = 'DMT Money Transfer';
    } else if (payload.mode === 'debit') {
      if (
        payload.itrClass === 'loan_emi' &&
        payload.loanLiabilityAccountId &&
        payload.paidFromAccountId
      ) {
        const principal = Number(payload.loanPrincipal || 0);
        const interest = Number(payload.loanInterest || 0);
        const totalOut = principal + interest || amt;
        changes.push(await applyAccountDelta(payload.paidFromAccountId, totalOut));
        if (principal > 0) {
          changes.push(await applyAccountDelta(payload.loanLiabilityAccountId, -principal));
        }
        insertFrom = payload.paidFromAccountId;
        insertTo = payload.loanLiabilityAccountId;
        finalNote = `[ITR: Loan EMI & Byaj] Principal: ₹${principal} | Interest: ₹${interest}${
          payload.note ? ` — ${payload.note}` : ''
        }`;
      } else {
        insertTo = insertFrom;
        changes.push(await applyAccountDelta(insertFrom, -amt));
        const resolvedExpMember: ExpenseMember =
          payload.expenseMember || (staff === 'Sanjay' ? 'Sanjay' : 'Suraj');
        const itrPrefix =
          payload.itrClass === 'dukan_kharch'
            ? `${buildExpenseTags('vyapar', resolvedExpMember)} `
            : payload.itrClass === 'ghar_kharch'
            ? `${buildExpenseTags('ghar', resolvedExpMember)} `
            : '[Direct Debit] ';
        finalNote = `${itrPrefix}${payload.note || 'Debit Entry'}`;
        if (addCommToCash && cashAcc) {
          changes.push(await applyAccountDelta(cashAcc.id, -fee));
          commCashAccId = cashAcc.id;
        }
      }
    } else if (payload.mode === 'credit') {
      insertTo = insertFrom;
      changes.push(await applyAccountDelta(insertFrom, amt));
      const resolvedCreditMember: ExpenseMember =
        payload.expenseMember || (staff === 'Sanjay' ? 'Sanjay' : 'Suraj');
      const creditItrPrefix =
        payload.itrClass === 'dukan_kharch'
          ? `${buildExpenseTags('vyapar', resolvedCreditMember)} `
          : payload.itrClass === 'ghar_kharch'
          ? `${buildExpenseTags('ghar', resolvedCreditMember)} `
          : '[Direct Add] ';
      finalNote = `${creditItrPrefix}${payload.note || 'Credit Entry'}`;
      if (addCommToCash && cashAcc) {
        changes.push(await applyAccountDelta(cashAcc.id, -fee));
        commCashAccId = cashAcc.id;
      }
    } else {
      const toIsCash = Boolean(cashAcc && payload.toAccountId === cashAcc.id);
      changes.push(await applyAccountDelta(payload.fromAccountId, amt));
      if (toIsCash && addCommToCash) {
        changes.push(await applyAccountDelta(payload.toAccountId, -(amt + fee)));
        commCashAccId = payload.toAccountId;
      } else {
        changes.push(await applyAccountDelta(payload.toAccountId, -amt));
        if (addCommToCash && cashAcc) {
          changes.push(await applyAccountDelta(cashAcc.id, -fee));
          commCashAccId = cashAcc.id;
        }
      }
      if (!finalNote) finalNote = 'Account Transfer';
    }

    if (addCommToVyapar) {
      const { account: vyaparAcc, createdNow } = await ensureOrFindVyaparAccount(
        payload.vyaparAccountId,
        'aeps_dmt'
      );
      if (createdNow) createdVyaparId = vyaparAcc.id;
      commVyaparAccId = vyaparAcc.id;
      changes.push(await applyAccountDelta(vyaparAcc.id, -fee));
    }

    if (fee > 0) {
      const tags = [
        commCashAccId ? `[Comm→Cash:${commCashAccId}]` : '[Comm→Cash:NONE]',
        commVyaparAccId ? `[Comm→Vyapar:${commVyaparAccId}]` : '[Comm→Vyapar:NONE]',
      ]
        .filter(Boolean)
        .join(' ');
      if (tags) finalNote = `${finalNote} ${tags}`.trim();
    }

    let prebuiltKycId: string | undefined;
    const existingKycMatch = payload.kycCustomer?.id
      ? walkInCustomers.find((c) => c.id === payload.kycCustomer?.id)
      : undefined;
    if (payload.kycCustomer) {
      prebuiltKycId =
        existingKycMatch?.id || payload.kycCustomer.id || `KYC-${Date.now().toString().slice(-6)}`;
      finalNote = appendKycTagToNote(
        finalNote,
        buildKycRefTag(payload.kycCustomer, prebuiltKycId)
      );
    }

    const { data: insertedTx, error: txErr } = await supabase
      .from('shop_transactions')
      .insert({
        shop_id: SHOP_ID,
        from_account_id: insertFrom,
        to_account_id: insertTo,
        amount: amt,
        fee,
        note: finalNote,
        staff,
        source: payload.source,
      })
      .select()
      .single();

    if (txErr) throw new Error(txErr.message);

    const insertedTxId = (insertedTx as ShopTransaction | undefined)?.id;
    if (insertedTx) {
      setTransactions((prev) => {
        const nextTxs = prev.some((t) => t.id === (insertedTx as ShopTransaction).id)
          ? prev
          : [insertedTx as ShopTransaction, ...prev];
        overwriteLocalTransactionsCache(nextTxs);
        return nextTxs;
      });
    }
    overwriteLocalAccountsCache(accountsRef.current, 'cloud');
    saveAccountsBackupSnapshot(accountsRef.current, 'quick-entry');
    setSyncSource('cloud_synced');
    setLastSyncedAt(new Date().toISOString());

    publishBalanceUpdate(
      'Quick Entry',
      changes,
      insertedTxId ? [insertedTxId] : undefined
    );

    if (changes.length > 0) {
      pushUndoRedoAction({
        label: finalNote || 'Quick Entry',
        buckets: deriveBucketsFromChanges(changes),
        accountChanges: changes.map((c) => {
          const acc = accountsRef.current.find((a) => a.id === c.accountId);
          return {
            accountId: c.accountId,
            accountName: c.accountName,
            category: acc?.category || 'Cash',
            opening: acc?.opening ?? 0,
            existedBefore: createdVyaparId === c.accountId ? false : true,
            existedAfter: true,
            beforeRaw: c.beforeRaw,
            afterRaw: c.afterRaw,
          };
        }),
        txIds: insertedTxId ? [insertedTxId] : [],
        txSnapshots: [
          {
            from_account_id: insertFrom,
            to_account_id: insertTo,
            amount: amt,
            fee,
            note: finalNote,
            staff,
            source: payload.source,
            created_at: (insertedTx as ShopTransaction | undefined)?.created_at,
          },
        ],
      });
    }

    if (payload.kycCustomer) {
      const nowIso = new Date().toISOString();
      const kycRecord: WalkInCustomer = {
        ...existingKycMatch,
        ...payload.kycCustomer,
        id: prebuiltKycId || `KYC-${Date.now().toString().slice(-6)}`,
        txId: insertedTxId,
        createdAt: existingKycMatch?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      setWalkInCustomers((prev) => {
        const next = mergeKycCustomers([kycRecord], prev);
        saveLocalKycCustomers(next);
        return next;
      });

      upsertKycCustomerToSupabase(kycRecord)
        .then((saved) => {
          setWalkInCustomers((prev) => {
            const next = mergeKycCustomers([saved], prev);
            saveLocalKycCustomers(next);
            return next;
          });
        })
        .catch(() => {});

      const isCardCashDiya =
        (payload.mode === 'credit_card' || payload.mode === 'debit_card') &&
        (payload.cardPayoutType || payload.customerRegisterMeta?.payoutType || 'cash_diya') ===
          'cash_diya';
      const basePortalName =
        (payload.mode === 'aeps' || isCardCashDiya
          ? accountsRef.current.find((a) => a.id === payload.toAccountId)?.name
          : accountsRef.current.find((a) => a.id === payload.fromAccountId)?.name) ||
        payload.source;
      const portalSuffix =
        payload.mode === 'credit_card' || payload.mode === 'debit_card'
          ? isCardCashDiya
            ? 'Cash Diya'
            : 'A/c Transfer'
          : '';
      const portalName = [
        basePortalName,
        portalSuffix,
        payload.customerRegisterMeta?.cardInfo,
      ]
        .filter(Boolean)
        .join(' · ');
      const regEval = evaluateCustomerRegisterEligibility({
        modeOrFlow: payload.mode,
        itrClass: payload.itrClass,
        source: payload.source,
        note: finalNote,
        amount: amt,
        commission: fee,
        portalOrMode: portalName,
        staff,
        txId: insertedTxId,
        accounts: accountsRef.current,
        kycCustomer: kycRecord,
        customerRegisterMeta: payload.customerRegisterMeta,
      });
      if (regEval.eligible && regEval.entry) {
        const regEntry = regEval.entry;
        setCustomerRegisterEntries((prev) => {
          const next = mergeCustomerRegisterEntries([regEntry], prev, deletedCustomerRegisterIdsRef.current);
          saveLocalCustomerRegister(next);
          return next;
        });
        upsertCustomerRegisterEntryToSupabase(regEntry)
          .then((saved) => {
            setCustomerRegisterEntries((prev) => {
              const next = mergeCustomerRegisterEntries([saved], prev, deletedCustomerRegisterIdsRef.current);
              saveLocalCustomerRegister(next);
              return next;
            });
          })
          .catch(() => {});
      }

      return { kycRecord, changes, txId: insertedTxId };
    }

    if (payload.customerRegisterMeta) {
      const isCardCashDiya =
        (payload.mode === 'credit_card' || payload.mode === 'debit_card') &&
        (payload.cardPayoutType || payload.customerRegisterMeta?.payoutType || 'cash_diya') ===
          'cash_diya';
      const basePortalName =
        (payload.mode === 'aeps' || isCardCashDiya
          ? accountsRef.current.find((a) => a.id === payload.toAccountId)?.name
          : accountsRef.current.find((a) => a.id === payload.fromAccountId)?.name) ||
        payload.source;
      const portalSuffix =
        payload.mode === 'credit_card' || payload.mode === 'debit_card'
          ? isCardCashDiya
            ? 'Cash Diya'
            : 'A/c Transfer'
          : '';
      const portalName = [
        basePortalName,
        portalSuffix,
        payload.customerRegisterMeta?.cardInfo,
      ]
        .filter(Boolean)
        .join(' · ');
      const regEval = evaluateCustomerRegisterEligibility({
        modeOrFlow: payload.mode,
        itrClass: payload.itrClass,
        source: payload.source,
        note: finalNote,
        amount: amt,
        commission: fee,
        portalOrMode: portalName,
        staff,
        txId: insertedTxId,
        accounts: accountsRef.current,
        customerRegisterMeta: payload.customerRegisterMeta,
      });
      if (regEval.eligible && regEval.entry) {
        const regEntry = regEval.entry;
        setCustomerRegisterEntries((prev) => {
          const next = mergeCustomerRegisterEntries([regEntry], prev, deletedCustomerRegisterIdsRef.current);
          saveLocalCustomerRegister(next);
          return next;
        });
        upsertCustomerRegisterEntryToSupabase(regEntry)
          .then((saved) => {
            setCustomerRegisterEntries((prev) => {
              const next = mergeCustomerRegisterEntries([saved], prev, deletedCustomerRegisterIdsRef.current);
              saveLocalCustomerRegister(next);
              return next;
            });
          })
          .catch(() => {});
      }
    }

    return { changes, txId: insertedTxId };
  };

  const handleSaveCustomerRegisterEntry = async (entry: CustomerRegisterEntry) => {
    setCustomerRegisterEntries((prev) => {
      const next = mergeCustomerRegisterEntries([entry], prev, deletedCustomerRegisterIdsRef.current);
      saveLocalCustomerRegister(next);
      return next;
    });
    try {
      const saved = await upsertCustomerRegisterEntryToSupabase(entry);
      setCustomerRegisterEntries((prev) => {
        const next = mergeCustomerRegisterEntries([saved], prev, deletedCustomerRegisterIdsRef.current);
        saveLocalCustomerRegister(next);
        return next;
      });
      showToast(`📒 Customer Register updated for "${saved.customerName}"`);
    } catch {
      showToast(`📒 Saved "${entry.customerName}" locally (will sync to Cloud)`);
    }
  };

  const handleDeleteCustomerRegisterEntry = async (entry: CustomerRegisterEntry) => {
    deletedCustomerRegisterIdsRef.current.add(entry.id);
    markDeletedCustomerRegisterIds([entry.id]);
    setCustomerRegisterEntries((prev) => {
      const next = prev.filter((e) => e.id !== entry.id);
      saveLocalCustomerRegister(next);
      return next;
    });
    await deleteCustomerRegisterEntryFromSupabase(entry).catch(() => {});
    showToast(`🗑️ Removed "${entry.customerName}" from Customer Register`);
  };

  const handleSaveKycCustomer = async (customer: WalkInCustomer) => {
    const saved = await upsertKycCustomerToSupabase(customer);
    setWalkInCustomers((prev) => {
      const next = mergeKycCustomers([saved], prev);
      saveLocalKycCustomers(next);
      return next;
    });
    showToast(`KYC Vault synced to Supabase for "${saved.name}"`);
  };

  const handleSaveKycDraft = async (
    kycDraft: Omit<WalkInCustomer, 'id' | 'createdAt' | 'txId'> & { id?: string }
  ): Promise<WalkInCustomer | void> => {
    const existingMatch = kycDraft.id
      ? walkInCustomers.find((c) => c.id === kycDraft.id)
      : undefined;
    const nowIso = new Date().toISOString();
    const kycRecord: WalkInCustomer = {
      ...existingMatch,
      ...kycDraft,
      id: existingMatch?.id || kycDraft.id || `KYC-${Date.now().toString().slice(-6)}`,
      createdAt: existingMatch?.createdAt || nowIso,
      updatedAt: nowIso,
    };
    const saved = await upsertKycCustomerToSupabase(kycRecord).catch(() => kycRecord);
    setWalkInCustomers((prev) => {
      const next = mergeKycCustomers([saved], prev);
      saveLocalKycCustomers(next);
      return next;
    });
    showToast(`KYC Vault synced to Supabase for "${saved.name}"`);
    return saved;
  };

  const handleDeleteKycCustomer = async (customer: WalkInCustomer) => {
    await deleteKycCustomerFromSupabase(customer);
    setWalkInCustomers((prev) => {
      const next = prev.filter((c) => c.id !== customer.id);
      saveLocalKycCustomers(next);
      return next;
    });
    showToast(`KYC profile "${customer.name}" removed.`);
  };

  const handleUseKycInEntry = (customer: WalkInCustomer) => {
    setPrefilledKyc({ customer, nonce: Date.now() });
    selectLeftOption('aeps_withdrawal');
    showToast(`Loaded "${customer.name}" KYC into Quick Entry`);
  };

  const handleAttachKycToExistingTx = async (
    tx: ShopTransaction,
    kycDraft: Omit<WalkInCustomer, 'id' | 'createdAt' | 'txId'> & { id?: string }
  ): Promise<WalkInCustomer> => {
    const existingMatch = kycDraft.id
      ? walkInCustomers.find((c) => c.id === kycDraft.id)
      : undefined;
    const nowIso = new Date().toISOString();
    const kycId = existingMatch?.id || kycDraft.id || `KYC-${Date.now().toString().slice(-6)}`;
    const kycRecord: WalkInCustomer = {
      ...existingMatch,
      ...kycDraft,
      id: kycId,
      txId: tx.id,
      createdAt: existingMatch?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    const kycTag = buildKycRefTag(kycRecord, kycId);
    const updatedNote = appendKycTagToNote(tx.note || '', kycTag);

    if (updatedNote !== (tx.note || '').trim()) {
      const { data: updatedTxRow, error: updErr } = await supabase
        .from('shop_transactions')
        .update({ note: updatedNote })
        .eq('id', tx.id)
        .eq('shop_id', SHOP_ID)
        .select()
        .single();
      if (updErr) throw new Error(updErr.message);
      if (updatedTxRow) {
        setTransactions((prev) =>
          prev.map((t) => (t.id === tx.id ? (updatedTxRow as ShopTransaction) : t))
        );
      }
    }

    setWalkInCustomers((prev) => {
      const next = mergeKycCustomers([kycRecord], prev);
      saveLocalKycCustomers(next);
      return next;
    });

    const saved = await upsertKycCustomerToSupabase(kycRecord).catch(() => kycRecord);
    setWalkInCustomers((prev) => {
      const next = mergeKycCustomers([saved], prev);
      saveLocalKycCustomers(next);
      return next;
    });
    showToast(
      `✅ Customer KYC (${saved.name}) linked to existing Entry #${tx.id} — No double entry!`
    );
    return saved;
  };

  const handleBatchUndo = async (txs: ShopTransaction[]) => {
    if (txs.length === 0) return;
    recordBalanceCheckpoint(`Before Undo (${txs.length} entry)`, 'undo', accountsRef.current, {
      force: true,
    });
    // Accumulate net revert delta per account across all selected entries cleanly
    const revertByAcc: Record<string, number> = {};
    for (const tx of txs) {
      const deltas = getTransactionRawDeltas(tx);
      for (const [accId, delta] of Object.entries(deltas)) {
        if (Math.abs(delta) >= 0.01) {
          revertByAcc[accId] = (revertByAcc[accId] || 0) - delta;
        }
      }
    }

    const affectedAccIds = Object.entries(revertByAcc)
      .filter(([, revDelta]) => Math.abs(revDelta) > 0.01)
      .map(([accId]) => accId);

    // Pre-verify all affected accounts exist in Supabase before mutating so both accounts always revert atomically
    if (affectedAccIds.length > 0) {
      const { data: verifiedAccs, error: verifyErr } = await supabase
        .from('shop_accounts')
        .select('id')
        .eq('shop_id', SHOP_ID)
        .in('id', affectedAccIds);
      if (verifyErr) throw new Error(verifyErr.message);
      const foundSet = new Set(((verifiedAccs || []) as Array<{ id: string }>).map((a) => a.id));
      const missingIds = affectedAccIds.filter((id) => !foundSet.has(id));
      if (missingIds.length > 0) {
        const missingNames = missingIds.map((id) => accMap[id]?.name || id).join(', ');
        throw new Error(`Cannot revert — linked account missing in Supabase: ${missingNames}`);
      }
    }

    const changes: BalanceChangeRecord[] = [];
    for (const accId of affectedAccIds) {
      const revDelta = revertByAcc[accId];
      changes.push(await applyAccountDelta(accId, revDelta));
    }

    const ids = txs.map((t) => t.id);
    const { error } = await supabase
      .from('shop_transactions')
      .delete()
      .in('id', ids)
      .eq('shop_id', SHOP_ID);
    if (error) throw new Error(error.message);
    for (const id of ids) deletedTxIdsRef.current.add(id);

    const idSet = new Set(ids);
    setTransactions((prev) => {
      const nextTxs = prev.filter((t) => !idSet.has(t.id));
      overwriteLocalTransactionsCache(nextTxs);
      return nextTxs;
    });

    // Unlink any WalkInCustomer records referencing undone transaction IDs without deleting their KYC profile
    const affectedKycs = walkInCustomers.filter((c) => c.txId && idSet.has(c.txId));
    if (affectedKycs.length > 0) {
      const cleared = affectedKycs.map((c) => ({ ...c, txId: undefined }));
      setWalkInCustomers((prev) => {
        const next = prev.map((c) => (c.txId && idSet.has(c.txId) ? { ...c, txId: undefined } : c));
        saveLocalKycCustomers(next);
        return next;
      });
      for (const c of cleared) {
        upsertKycCustomerToSupabase(c).catch(() => {});
      }
    }

    // Remove Customer Register rows linked to undone transactions
    const undoneRegEntries = customerRegisterEntries.filter((e) => e.txId && idSet.has(e.txId));
    if (undoneRegEntries.length > 0) {
      const undoneIds = undoneRegEntries.map((e) => e.id);
      for (const uid of undoneIds) deletedCustomerRegisterIdsRef.current.add(uid);
      markDeletedCustomerRegisterIds(undoneIds);
      setCustomerRegisterEntries((prev) => {
        const next = prev.filter((e) => !(e.txId && idSet.has(e.txId)));
        saveLocalCustomerRegister(next);
        return next;
      });
      for (const re of undoneRegEntries) {
        deleteCustomerRegisterEntryFromSupabase(re).catch(() => {});
      }
    }

    // Keep undoStack & redoStack aligned so Redo restores BOTH accounts & transactions cleanly
    const redoAccountSnapshots: BucketUndoRedoAccountSnapshot[] = changes.map((c) => {
      const acc = accountsRef.current.find((a) => a.id === c.accountId);
      return {
        accountId: c.accountId,
        accountName: c.accountName,
        category: acc?.category || 'Cash',
        opening: acc?.opening ?? 0,
        existedBefore: true,
        existedAfter: true,
        // After Undo: restored prior balance is c.afterRaw; post-entry balance for Redo is c.beforeRaw
        beforeRaw: c.afterRaw,
        afterRaw: c.beforeRaw,
      };
    });
    const redoAction: BucketUndoRedoAction = {
      id: `act_undo_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      label:
        txs.length === 1
          ? `${txs[0].note || txs[0].source || `Entry #${txs[0].id}`}`
          : `${txs.length} Entries`,
      buckets: deriveBucketsFromChanges(changes),
      accountChanges: redoAccountSnapshots,
      txIds: [],
      txSnapshots: txs.map((t) => ({
        from_account_id: t.from_account_id,
        to_account_id: t.to_account_id,
        amount: t.amount,
        fee: t.fee,
        note: t.note,
        staff: t.staff,
        source: t.source,
        created_at: t.created_at,
      })),
      timestamp: new Date().toISOString(),
    };
    setUndoStack((prev) =>
      prev.filter((a) => {
        if (a.txIds.length === 0) return true;
        return !a.txIds.every((txId) => idSet.has(txId));
      })
    );
    if (redoAccountSnapshots.length > 0 || redoAction.txSnapshots.length > 0) {
      setRedoStack((prev) => [redoAction, ...prev].slice(0, 25));
    }

    overwriteLocalAccountsCache(accountsRef.current, 'cloud');
    saveAccountsBackupSnapshot(accountsRef.current, 'undo');
    setSyncSource('cloud_synced');
    setLastSyncedAt(new Date().toISOString());

    if (changes.length > 0) {
      publishBalanceUpdate(`Undo (${txs.length} entry)`, changes);
    } else {
      recordBalanceCheckpoint(`After Undo (${txs.length} entry)`, 'undo', accountsRef.current, {
        force: true,
      });
      setLastBalanceUpdate(null);
      showToast(`↩️ Undid ${txs.length} entry cleanly.`);
    }
  };

  const handleBatchDeleteOnly = async (txs: ShopTransaction[]) => {
    if (txs.length === 0) return;
    const ids = txs.map((t) => t.id);
    const { error } = await supabase
      .from('shop_transactions')
      .delete()
      .in('id', ids)
      .eq('shop_id', SHOP_ID);
    if (error) throw new Error(error.message);
    const idSet = new Set(ids);
    setTransactions((prev) => prev.filter((t) => !idSet.has(t.id)));
  };

  const handlePostExpenseEntry = async (payload: PostExpensePayload) => {
    await handlePostEntry({
      mode: 'debit',
      amount: payload.amount,
      fee: 0,
      includeCommissionInCashGalla: false,
      includeCommissionInVyapar: false,
      fromAccountId: payload.paidFromAccountId,
      toAccountId: payload.paidFromAccountId,
      itrClass: payload.category === 'ghar' ? 'ghar_kharch' : 'dukan_kharch',
      expenseMember: payload.member,
      note: payload.note,
      source:
        payload.category === 'ghar' ? 'Ghar Kharch (Drawings)' : 'Vyapar Kharch (ITR)',
    });
    showToast(
      `✅ Posted ${payload.category === 'ghar' ? '🏠 Ghar Kharch' : '🏪 Vyapar Kharch'} (${payload.member}): ${formatINR(payload.amount)}`
    );
  };

  const handleExecuteCdmTripleEntry = async (payload: CdmTripleEntryExecutionPayload) => {
    const amt = Number(payload.amount);
    const fee = Math.max(0, Number(payload.fee || 0));
    if (!amt || amt <= 0) throw new Error('Enter a valid positive amount for CDM 3-leg entry.');
    if (!payload.cashGallaAccountId || !payload.cdmBankAccountId) {
      throw new Error('Both Cash Galla and CDM/Bank account are required.');
    }

    const cashAcc = accountsRef.current.find((a) => a.id === payload.cashGallaAccountId);
    const cdmAcc = accountsRef.current.find((a) => a.id === payload.cdmBankAccountId);
    if (!cashAcc || !cdmAcc) {
      throw new Error('Selected Cash Galla or CDM/Bank account not found.');
    }

    recordBalanceCheckpoint(`Before CDM 3-Leg ${payload.batchTxId}`, 'entry', accountsRef.current, {
      force: true,
    });

    let beneficiaryTargetId: string | null = null;
    let beneficiaryLabel = payload.beneficiaryName.trim() || payload.customerName.trim() || 'Beneficiary';
    let createdBeneficiaryId: string | null = null;

    if (payload.beneficiaryMode === 'existing_account') {
      if (!payload.beneficiaryAccountId) {
        throw new Error('Select an existing beneficiary / customer account.');
      }
      beneficiaryTargetId = payload.beneficiaryAccountId;
      const foundBen = accountsRef.current.find((a) => a.id === beneficiaryTargetId);
      if (foundBen) beneficiaryLabel = foundBen.name;
    } else if (payload.beneficiaryMode === 'new_udhari_account') {
      const newAccName = (payload.beneficiaryName || payload.customerName || 'CDM Party').trim();
      const { data: createdAcc, error: createErr } = await supabase
        .from('shop_accounts')
        .insert({
          shop_id: SHOP_ID,
          name: newAccName,
          category: withBucketSuffix('Udhari', 'bucket2'),
          opening: 0,
          balance: 0,
        })
        .select()
        .single();
      if (createErr || !createdAcc) {
        throw new Error(createErr?.message || 'Could not create new Udhari beneficiary account.');
      }
      const typedAcc = createdAcc as ShopAccount;
      createdBeneficiaryId = typedAcc.id;
      beneficiaryTargetId = typedAcc.id;
      beneficiaryLabel = typedAcc.name;
      setAccounts((prev) => {
        const next = [...prev, typedAcc];
        accountsRef.current = next;
        return next;
      });
    }

    let commVyaparAccId: string | null = null;
    let createdVyaparId: string | null = null;
    const addCommToVyapar = fee > 0 && payload.includeFeeInVyapar;
    const addCommToCash = fee > 0 && payload.includeFeeInCashGalla;
    if (addCommToVyapar) {
      const { account: vyaparAcc, createdNow } = await ensureOrFindVyaparAccount(
        undefined,
        'aeps_dmt'
      );
      if (createdNow) createdVyaparId = vyaparAcc.id;
      commVyaparAccId = vyaparAcc.id;
    }

    // Net raw deltas across all 3 legs (Dr = negative raw, Cr = positive raw)
    const deltaMap: Record<string, number> = {};
    // Leg 1: Cash Galla Dr. (-amt)
    deltaMap[payload.cashGallaAccountId] = (deltaMap[payload.cashGallaAccountId] || 0) - amt;
    // Leg 2: CDM/Bank Dr. (-amt) & Cash Galla Cr. (+amt)
    deltaMap[payload.cdmBankAccountId] = (deltaMap[payload.cdmBankAccountId] || 0) - amt;
    deltaMap[payload.cashGallaAccountId] = (deltaMap[payload.cashGallaAccountId] || 0) + amt;
    // Leg 3: CDM/Bank Cr. (+amt) & Beneficiary Dr. (-amt if internal/new account)
    deltaMap[payload.cdmBankAccountId] = (deltaMap[payload.cdmBankAccountId] || 0) + amt;
    if (beneficiaryTargetId) {
      deltaMap[beneficiaryTargetId] = (deltaMap[beneficiaryTargetId] || 0) - amt;
    }
    // Optional fee strictly to Cash Galla and/or Vyapar: AEPS & DMT
    if (addCommToCash) {
      deltaMap[payload.cashGallaAccountId] = (deltaMap[payload.cashGallaAccountId] || 0) - fee;
    }
    if (addCommToVyapar && commVyaparAccId) {
      deltaMap[commVyaparAccId] = (deltaMap[commVyaparAccId] || 0) - fee;
    }

    const changes: BalanceChangeRecord[] = [];
    for (const [accId, rawDelta] of Object.entries(deltaMap)) {
      if (Math.abs(rawDelta) >= 0.01) {
        changes.push(await applyAccountDelta(accId, rawDelta));
      }
    }

    const baseTags = `[Batch:${payload.batchTxId}] [CDM-Owner:${payload.cdmBankOwner}]`;
    const cleanNote = (payload.note || '').trim();
    const custName = payload.customerName.trim();
    const custPhone = payload.customerPhone.trim();
    const custRef = payload.idOrRef.trim();

    let leg1Note = `[CDM-Leg:1/3] ${baseTags} [SingleDir:Dr] Customer Cash Received${
      custName ? ` (${custName}${custPhone ? ` · ${custPhone}` : ''})` : ''
    }${custRef ? ` [Ref:${custRef}]` : ''}${cleanNote ? ` — ${cleanNote}` : ''}`;

    let kycRefId: string | undefined;
    if (custName) {
      const existingKyc = payload.kycCustomerId
        ? walkInCustomers.find((c) => c.id === payload.kycCustomerId)
        : undefined;
      kycRefId = existingKyc?.id || `KYC-${Date.now().toString().slice(-6)}`;
      leg1Note = appendKycTagToNote(
        leg1Note,
        buildKycRefTag(
          {
            name: custName,
            phone: custPhone || existingKyc?.phone || '',
            aadhaarLast4: existingKyc?.aadhaarLast4 || '',
          },
          kycRefId
        )
      );
    }

    const leg2Note = `[CDM-Leg:2/3] ${baseTags} Cash Deposited via CDM/Bank (${payload.cdmBankOwner}) → ${cdmAcc.name}${
      cleanNote ? ` — ${cleanNote}` : ''
    }`;

    const commTagStr =
      fee > 0
        ? ` ${addCommToCash ? `[Comm→Cash:${payload.cashGallaAccountId}]` : '[Comm→Cash:NONE]'} ${
            addCommToVyapar && commVyaparAccId
              ? `[Comm→Vyapar:${commVyaparAccId}]`
              : '[Comm→Vyapar:NONE]'
          }`
        : '';

    const leg3Note = `[CDM-Leg:3/3] ${baseTags}${
      beneficiaryTargetId ? '' : ' [SingleDir:Cr]'
    } Transfer Executed → ${beneficiaryLabel}${
      custRef ? ` [Ref:${custRef}]` : ''
    }${cleanNote ? ` — ${cleanNote}` : ''}${commTagStr}`;

    const baseCreatedMs = Date.now();
    const rowsToInsert = [
      {
        shop_id: SHOP_ID,
        from_account_id: payload.cashGallaAccountId,
        to_account_id: payload.cashGallaAccountId,
        amount: amt,
        fee: 0,
        note: leg1Note,
        staff,
        source: 'CDM Triple-Entry Leg 1/3 (Cash In)',
        created_at: new Date(baseCreatedMs).toISOString(),
      },
      {
        shop_id: SHOP_ID,
        from_account_id: payload.cashGallaAccountId,
        to_account_id: payload.cdmBankAccountId,
        amount: amt,
        fee: 0,
        note: leg2Note,
        staff,
        source: 'CDM Triple-Entry Leg 2/3 (CDM Deposit)',
        created_at: new Date(baseCreatedMs + 10).toISOString(),
      },
      {
        shop_id: SHOP_ID,
        from_account_id: payload.cdmBankAccountId,
        to_account_id: beneficiaryTargetId || payload.cdmBankAccountId,
        amount: amt,
        fee,
        note: leg3Note,
        staff,
        source: 'CDM Triple-Entry Leg 3/3 (Transfer Out)',
        created_at: new Date(baseCreatedMs + 20).toISOString(),
      },
    ];

    const { data: insertedRows, error: insertErr } = await supabase
      .from('shop_transactions')
      .insert(rowsToInsert)
      .select();

    if (insertErr) {
      // Best-effort rollback of account balance deltas if transaction insert fails
      for (const c of changes) {
        const revertDelta = c.beforeRaw - c.afterRaw;
        if (Math.abs(revertDelta) >= 0.01) {
          await applyAccountDelta(c.accountId, revertDelta).catch(() => {});
        }
      }
      throw new Error(insertErr.message);
    }

    const typedInserted = ((insertedRows || []) as ShopTransaction[]).sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );
    const leg1Tx = typedInserted[0];

    setTransactions((prev) => {
      const existingIds = new Set(prev.map((t) => t.id));
      const newOnes = typedInserted.filter((t) => !existingIds.has(t.id));
      const nextTxs = [...newOnes.reverse(), ...prev];
      overwriteLocalTransactionsCache(nextTxs);
      return nextTxs;
    });

    // Save Customer Register row linked to Leg 1 when customer name provided
    if (custName && leg1Tx) {
      const existingKyc = payload.kycCustomerId
        ? walkInCustomers.find((c) => c.id === payload.kycCustomerId)
        : undefined;
      const nowIso = new Date().toISOString();
      const kycRecord: WalkInCustomer = {
        ...existingKyc,
        id: kycRefId || `KYC-${Date.now().toString().slice(-6)}`,
        name: custName,
        phone: custPhone || existingKyc?.phone || '',
        aadhaarLast4: existingKyc?.aadhaarLast4 || '',
        pan: existingKyc?.pan || '',
        photoDataUrl: existingKyc?.photoDataUrl || '',
        note: leg1Note,
        staff,
        serviceType: 'DMT',
        amount: amt,
        txId: leg1Tx.id,
        createdAt: existingKyc?.createdAt || nowIso,
        updatedAt: nowIso,
      };
      const regEval = evaluateCustomerRegisterEligibility({
        modeOrFlow: 'dmt',
        itrClass: 'party_other',
        source: 'CDM Triple-Entry Leg 1/3 (Cash In)',
        note: leg1Note,
        amount: amt,
        commission: fee,
        portalOrMode: `CDM 3-Leg (${payload.cdmBankOwner})`,
        staff,
        txId: leg1Tx.id,
        accounts: accountsRef.current,
        kycCustomer: kycRecord,
        customerRegisterMeta: {
          customerName: custName,
          customerPhone: custPhone || undefined,
          idOrRef: custRef || undefined,
          serviceType: 'DMT',
          kycCustomerId: kycRecord.id,
        },
      });
      if (regEval.eligible && regEval.entry) {
        const regEntry = regEval.entry;
        setCustomerRegisterEntries((prev) => {
          const next = mergeCustomerRegisterEntries(
            [regEntry],
            prev,
            deletedCustomerRegisterIdsRef.current
          );
          saveLocalCustomerRegister(next);
          return next;
        });
        upsertCustomerRegisterEntryToSupabase(regEntry)
          .then((saved) => {
            setCustomerRegisterEntries((prev) => {
              const next = mergeCustomerRegisterEntries(
                [saved],
                prev,
                deletedCustomerRegisterIdsRef.current
              );
              saveLocalCustomerRegister(next);
              return next;
            });
          })
          .catch(() => {});
      }
    }

    // Track newly created zero-impact accounts too if they didn't appear in `changes`
    const allAccountSnapshots: BucketUndoRedoAccountSnapshot[] = changes.map((c) => {
      const acc = accountsRef.current.find((a) => a.id === c.accountId);
      const isNew = c.accountId === createdVyaparId || c.accountId === createdBeneficiaryId;
      return {
        accountId: c.accountId,
        accountName: c.accountName,
        category: acc?.category || 'Cash',
        opening: acc?.opening ?? 0,
        existedBefore: !isNew,
        existedAfter: true,
        beforeRaw: c.beforeRaw,
        afterRaw: c.afterRaw,
      };
    });

    const insertedIds = typedInserted.map((t) => t.id);
    pushUndoRedoAction({
      label: `CDM 3-Leg ${payload.batchTxId} (${formatINR(amt)})`,
      buckets:
        allAccountSnapshots.length > 0
          ? deriveBucketsFromChanges(changes)
          : ['bucket1'],
      accountChanges: allAccountSnapshots,
      txIds: insertedIds,
      txSnapshots: typedInserted.map((t) => ({
        from_account_id: t.from_account_id,
        to_account_id: t.to_account_id,
        amount: t.amount,
        fee: t.fee,
        note: t.note,
        staff: t.staff,
        source: t.source,
        created_at: t.created_at,
      })),
    });

    overwriteLocalAccountsCache(accountsRef.current, 'cloud');
    saveAccountsBackupSnapshot(accountsRef.current, 'cdm-triple-entry');
    setSyncSource('cloud_synced');
    setLastSyncedAt(new Date().toISOString());

    publishBalanceUpdate(`CDM 3-Leg ${payload.batchTxId}`, changes, insertedIds);
    showToast(
      `✅ CDM 3-Leg batch ${payload.batchTxId} posted (${formatINR(amt)}${
        fee > 0 && addCommToVyapar ? ` · Fee ${formatINR(fee)} → Vyapar` : ''
      })`
    );
  };

  const requestTxAction = (
    mode: 'undo' | 'delete',
    txs: ShopTransaction[],
    onCompleted?: () => void
  ) => {
    if (txs.length === 0) return;
    const { expanded, expandedBatchIds } = expandBatchTransactions(txs, transactions);
    if (expanded.length > txs.length && expandedBatchIds.length > 0) {
      showToast(
        `🔗 Linked CDM batch ${expandedBatchIds[0]} — all ${expanded.length} legs selected together.`
      );
    }
    setPendingTxAction({ mode, transactions: expanded, onCompleted });
  };

  const executePendingTxAction = async (
    mode: 'undo' | 'delete',
    txs: ShopTransaction[]
  ) => {
    setTxActionLoading(true);
    try {
      if (mode === 'undo') {
        await handleBatchUndo(txs);
      } else {
        await handleBatchDeleteOnly(txs);
        showToast(`🗑️ Deleted ${txs.length} entry(s) cleanly.`);
      }
      pendingTxAction?.onCompleted?.();
      setPendingTxAction(null);
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Transaction action failed');
    } finally {
      setTxActionLoading(false);
    }
  };

  const handleEditTransaction = async (
    original: ShopTransaction,
    draft: EditTransactionDraft
  ) => {
    setEditTxLoading(true);
    try {
      const oldDeltas = getTransactionRawDeltas(original);
      const isSingle = draft.fromAccountId === draft.toAccountId;
      const zeroImpact = isZeroImpactVerification(original);

      let nextSource = original.source;
      let nextNote = draft.note;

      if (isSingle && !zeroImpact && draft.singleDirection) {
        if (draft.singleDirection === 'debit') {
          nextSource = original.source.toLowerCase().includes('debit')
            ? original.source
            : 'Direct Debit (Edited)';
          if (nextNote.toLowerCase().startsWith('[direct add]')) {
            nextNote = nextNote.replace(/^\[Direct Add\]\s*/i, '[Direct Debit] ');
          }
        } else {
          nextSource = original.source.toLowerCase().includes('debit')
            ? 'Direct Add (Edited)'
            : original.source;
          if (nextNote.toLowerCase().startsWith('[direct debit]')) {
            nextNote = nextNote.replace(/^\[Direct Debit\]\s*/i, '[Direct Add] ');
          }
        }
      }

      const candidateTx: ShopTransaction = {
        ...original,
        amount: draft.amount,
        fee: draft.fee,
        from_account_id: draft.fromAccountId,
        to_account_id: draft.toAccountId,
        source: nextSource,
        note: nextNote,
      };
      const newDeltas = getTransactionRawDeltas(candidateTx);

      const allAccIds = new Set([...Object.keys(oldDeltas), ...Object.keys(newDeltas)]);
      const hasAnyDiff = Array.from(allAccIds).some(
        (accId) => Math.abs((newDeltas[accId] || 0) - (oldDeltas[accId] || 0)) >= 0.01
      );
      if (hasAnyDiff) {
        recordBalanceCheckpoint(`Before Edit Entry #${original.id}`, 'edit', accountsRef.current, {
          force: true,
        });
      }
      const changes: BalanceChangeRecord[] = [];
      for (const accId of allAccIds) {
        const diff = (newDeltas[accId] || 0) - (oldDeltas[accId] || 0);
        if (Math.abs(diff) >= 0.01) {
          changes.push(await applyAccountDelta(accId, diff));
        }
      }

      const { data: updatedTx, error } = await supabase
        .from('shop_transactions')
        .update({
          amount: draft.amount,
          fee: draft.fee,
          from_account_id: draft.fromAccountId,
          to_account_id: draft.toAccountId,
          source: nextSource,
          note: nextNote,
        })
        .eq('id', original.id)
        .eq('shop_id', SHOP_ID)
        .select()
        .single();

      if (error) throw new Error(error.message);
      if (updatedTx) {
        setTransactions((prev) => {
          const nextTxs = prev.map((t) => (t.id === original.id ? (updatedTx as ShopTransaction) : t));
          overwriteLocalTransactionsCache(nextTxs);
          return nextTxs;
        });
      }
      saveAccountsBackupSnapshot(accountsRef.current, 'edit-tx');
      setSyncSource('cloud_synced');
      setLastSyncedAt(new Date().toISOString());

      if (changes.length > 0) {
        publishBalanceUpdate(`Edit Entry #${original.id}`, changes);
      } else {
        showToast(`Updated Entry #${original.id} note/metadata.`);
      }
      setEditingTx(null);
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Failed to edit transaction');
    } finally {
      setEditTxLoading(false);
    }
  };

  const handleQuickAdjust = async (
    account: ShopAccount,
    type: 'credit' | 'debit',
    amount: number,
    note: string
  ): Promise<BalanceChangeRecord> => {
    const delta = type === 'credit' ? amount : -amount;
    const change = await applyAccountDelta(account.id, delta);

    const { data: txData, error } = await supabase
      .from('shop_transactions')
      .insert({
        shop_id: SHOP_ID,
        from_account_id: account.id,
        to_account_id: account.id,
        amount,
        fee: 0,
        note:
          type === 'credit'
            ? `[Direct Add] ${note || `Quick Add to ${account.name}`}`
            : `[Direct Debit] ${note || `Direct debit from ${account.name}`}`,
        staff,
        source: type === 'credit' ? 'Direct Add (Quick Add)' : 'Direct Debit',
      })
      .select()
      .single();

    if (error) throw new Error(error.message);
    if (txData) {
      setTransactions((prev) =>
        prev.some((t) => t.id === (txData as ShopTransaction).id)
          ? prev
          : [txData as ShopTransaction, ...prev]
      );
    }
    const specialKind = getSpecialKhataKind(account);
    if (!specialKind && type === 'debit' && getAccountBucket(account) === 'bucket1') {
      learnGreenDebitAccounts([account]);
    }
    publishBalanceUpdate(
      specialKind
        ? `${account.name} (${specialKind.toUpperCase()} Khata Standalone)`
        : type === 'credit'
        ? '+ Add (Credit)'
        : '− Minus (Debit)',
      [change],
      txData ? [(txData as ShopTransaction).id] : undefined
    );
    if (Math.abs(change.afterRaw - change.beforeRaw) >= 0.01) {
      pushUndoRedoAction({
        label: `${type === 'credit' ? '+ Add' : '− Minus'} (${account.name})`,
        buckets: deriveBucketsFromChanges([change]),
        accountChanges: [
          {
            accountId: account.id,
            accountName: account.name,
            category: account.category,
            opening: account.opening,
            existedBefore: true,
            existedAfter: true,
            beforeRaw: change.beforeRaw,
            afterRaw: change.afterRaw,
          },
        ],
        txIds: txData ? [(txData as ShopTransaction).id] : [],
        txSnapshots: txData
          ? [
              {
                from_account_id: account.id,
                to_account_id: account.id,
                amount,
                fee: 0,
                note: (txData as ShopTransaction).note,
                staff,
                source: (txData as ShopTransaction).source,
                created_at: (txData as ShopTransaction).created_at,
              },
            ]
          : [],
      });
    }
    return change;
  };

  const handleBulkUpdateAccounts = async (
    items: BulkPortalUpdateItem[],
    meta: BulkPortalUpdateMeta
  ): Promise<BalanceChangeRecord[]> => {
    const actionable = items.filter((i) => Math.abs(i.rawDelta) >= 0.01);
    if (actionable.length === 0) return [];

    recordBalanceCheckpoint('Before Bulk Portal Update', 'edit', accountsRef.current, {
      force: true,
    });

    const todayStr = new Date().toISOString().slice(0, 10);
    const changes: BalanceChangeRecord[] = [];
    const txPayloads: Array<{
      shop_id: string;
      from_account_id: string;
      to_account_id: string;
      amount: number;
      fee: number;
      note: string;
      staff: string;
      source: string;
      created_at: string;
    }> = [];

    for (let i = 0; i < actionable.length; i++) {
      const item = actionable[i];
      const change = await applyAccountDelta(item.account.id, item.rawDelta);
      changes.push(change);

      const actualDelta = change.afterRaw - change.beforeRaw;
      const isDrIncrease = actualDelta < 0;
      const source =
        meta.actionMode === 'make_dr'
          ? 'Direct Debit (Make Green Dr. · Fix Sign)'
          : meta.actionMode === 'flip_sign'
          ? isDrIncrease
            ? 'Direct Debit (Flip Sign Cr. → Dr.)'
            : 'Direct Add (Flip Sign Dr. → Cr.)'
          : meta.actionMode === 'replace'
          ? isDrIncrease
            ? 'Direct Debit (Bulk Portal Exact Set · Dr.)'
            : 'Direct Add (Bulk Portal Exact Set · Cr.)'
          : isDrIncrease
          ? 'Direct Debit (Bulk Portal Add +Asset Dr.)'
          : 'Direct Add (Bulk Portal Cr. -Asset)';

      const prefix =
        meta.actionMode === 'make_dr'
          ? '[Make Green Dr. Fix]'
          : meta.actionMode === 'flip_sign'
          ? isDrIncrease
            ? '[Flip Cr. → Dr.]'
            : '[Flip Dr. → Cr.]'
          : meta.actionMode === 'replace'
          ? isDrIncrease
            ? '[Portal Exact Set Dr.]'
            : '[Portal Exact Set Cr.]'
          : isDrIncrease
          ? '[Portal Add +Asset Dr.]'
          : '[Portal Minus -Asset Cr.]';

      const ts =
        meta.date === todayStr
          ? new Date(Date.now() + i * 1000).toISOString()
          : new Date(`${meta.date}T18:00:0${i % 10}`).toISOString();

      txPayloads.push({
        shop_id: SHOP_ID,
        from_account_id: item.account.id,
        to_account_id: item.account.id,
        amount: Math.abs(Math.round(actualDelta)),
        fee: 0,
        note: `${prefix} ${meta.note ? `${meta.note} · ` : ''}${change.accountName}: ${
          change.beforeLabel
        } → ${change.afterLabel}`,
        staff: meta.staff,
        source,
        created_at: ts,
      });
    }

    let insertedTxIds: number[] = [];
    if (txPayloads.length > 0) {
      const { data: insertedTxs, error: txErr } = await supabase
        .from('shop_transactions')
        .insert(txPayloads)
        .select();

      if (txErr) throw new Error(txErr.message);
      if (insertedTxs && insertedTxs.length > 0) {
        insertedTxIds = (insertedTxs as ShopTransaction[]).map((t) => t.id);
        setTransactions((prev) => {
          const existingIds = new Set(prev.map((t) => t.id));
          const fresh = (insertedTxs as ShopTransaction[])
            .filter((t) => !existingIds.has(t.id))
            .reverse();
          return [...fresh, ...prev];
        });
      }
    }

    const learnedDrAccounts = actionable
      .filter((item) => {
        if (getAccountBucket(item.account) !== 'bucket1') return false;
        if (meta.actionMode === 'make_dr') return true;
        if (meta.actionMode === 'flip_sign' && item.rawDelta < 0) return true;
        if (meta.actionMode === 'add' && item.rawDelta < 0) return true;
        return false;
      })
      .map((item) => item.account);
    if (learnedDrAccounts.length > 0) {
      learnGreenDebitAccounts(learnedDrAccounts);
    }

    const bannerLabel =
      meta.actionMode === 'make_dr'
        ? `Make Green (Dr.) (${changes.length} Account${changes.length > 1 ? 's' : ''})`
        : meta.actionMode === 'flip_sign'
        ? `Flip Dr. ↔ Cr. (${changes.length} Account${changes.length > 1 ? 's' : ''})`
        : `Bulk Portal Update (${changes.length} Portals)`;

    publishBalanceUpdate(bannerLabel, changes, insertedTxIds);
    if (changes.length > 0) {
      pushUndoRedoAction({
        label: bannerLabel,
        buckets: deriveBucketsFromChanges(changes),
        isBatchImport: changes.length > 1,
        accountChanges: changes.map((c) => {
          const acc = accountsRef.current.find((a) => a.id === c.accountId);
          return {
            accountId: c.accountId,
            accountName: c.accountName,
            category: acc?.category || 'Portal',
            opening: acc?.opening ?? 0,
            existedBefore: true,
            existedAfter: true,
            beforeRaw: c.beforeRaw,
            afterRaw: c.afterRaw,
          };
        }),
        txIds: insertedTxIds,
        txSnapshots: txPayloads.map((p) => ({
          from_account_id: p.from_account_id,
          to_account_id: p.to_account_id,
          amount: p.amount,
          fee: p.fee,
          note: p.note,
          staff: p.staff,
          source: p.source,
          created_at: p.created_at,
        })),
      });
    }
    return changes;
  };

  const handleSwitchBucket = async (account: ShopAccount, targetBucket: BucketType) => {
    const nextCategory = withBucketSuffix(account.category, targetBucket);
    const { data, error } = await supabase
      .from('shop_accounts')
      .update({ category: nextCategory })
      .eq('id', account.id)
      .eq('shop_id', SHOP_ID)
      .select()
      .single();

    if (error) throw new Error(error.message);
    if (data) {
      setAccounts((prev) => prev.map((a) => (a.id === account.id ? (data as ShopAccount) : a)));
      showToast(`Moved "${account.name}" to ${targetBucket}.`);
    }
  };

  const handleUpdateAccountMobile = async (account: ShopAccount, nextMobile: string) => {
    const cleaned = nextMobile.trim() ? normalizeMobileNumber(nextMobile) : '';
    const nextMap = { ...accountMobiles };
    if (cleaned) {
      nextMap[account.id] = cleaned;
    } else {
      delete nextMap[account.id];
    }
    setAccountMobiles(nextMap);
    saveLocalAccountMobiles(nextMap);

    await syncAccountMobilesToSupabase(nextMap);

    if (cleaned) {
      const linkedKycs = walkInCustomers.filter((c) => c.accountId === account.id);
      for (const kyc of linkedKycs) {
        if ((kyc.phone || '').trim() !== cleaned) {
          const updatedKyc: WalkInCustomer = {
            ...kyc,
            phone: cleaned,
            updatedAt: new Date().toISOString(),
          };
          setWalkInCustomers((prev) => {
            const nextKycs = mergeKycCustomers([updatedKyc], prev);
            saveLocalKycCustomers(nextKycs);
            return nextKycs;
          });
          upsertKycCustomerToSupabase(updatedKyc).catch(() => {});
        }
      }
    }

    showToast(
      cleaned
        ? `📱 Mobile updated for "${account.name}": ${cleaned}`
        : `📱 Mobile removed for "${account.name}"`
    );
  };

  const handleCreateAccount = async (
    name: string,
    category: string,
    bucket: BucketType,
    opening: number,
    mobile?: string
  ) => {
    const hasSpecialSuffix =
      category.toLowerCase().endsWith('::vyapar') ||
      category.toLowerCase().endsWith('::kharcha') ||
      category.toLowerCase().endsWith('::mal');
    const suffixedCategory = hasSpecialSuffix ? category : withBucketSuffix(category, bucket);
    const rawOpening = !hasSpecialSuffix && bucket === 'bucket3' ? Math.abs(opening) : -Math.abs(opening);
    const id = `acc_${Date.now()}`;

    const { data, error } = await supabase
      .from('shop_accounts')
      .insert({
        id,
        shop_id: SHOP_ID,
        name,
        category: suffixedCategory,
        opening: rawOpening,
        balance: rawOpening,
      })
      .select()
      .single();

    if (error) throw new Error(error.message);
    if (data) {
      const created = data as ShopAccount;
      pendingLocalAccountIdsRef.current.add(created.id);
      setAccounts((prev) => [...prev, created]);
      const cleanedMobile = mobile?.trim() ? normalizeMobileNumber(mobile) : '';
      if (cleanedMobile) {
        const nextMap = { ...accountMobiles, [created.id]: cleanedMobile };
        setAccountMobiles(nextMap);
        saveLocalAccountMobiles(nextMap);
        syncAccountMobilesToSupabase(nextMap).catch(() => {});
      }
    }
  };

  const handleEditAccount = async (
    account: ShopAccount,
    name: string,
    category: string,
    nextRawBalance?: number
  ): Promise<BalanceChangeRecord | void> => {
    const beforeRaw = Number(account.balance || 0);
    const hasBalanceEdit =
      nextRawBalance !== undefined && Math.abs(nextRawBalance - beforeRaw) >= 0.01;

    const updatePayload: { name: string; category: string; balance?: number } = {
      name,
      category,
    };
    if (nextRawBalance !== undefined) {
      updatePayload.balance = nextRawBalance;
    }

    const { data, error } = await supabase
      .from('shop_accounts')
      .update(updatePayload)
      .eq('id', account.id)
      .eq('shop_id', SHOP_ID)
      .select()
      .single();

    if (error) throw new Error(error.message);
    if (data) {
      const normalized: ShopAccount = {
        ...(data as ShopAccount),
        balance: Number((data as ShopAccount).balance ?? nextRawBalance ?? beforeRaw),
      };
      setAccounts((prev) => prev.map((a) => (a.id === account.id ? normalized : a)));

      if (hasBalanceEdit && nextRawBalance !== undefined) {
        const diff = nextRawBalance - beforeRaw;
        const change: BalanceChangeRecord = {
          accountId: account.id,
          accountName: normalized.name,
          beforeRaw,
          afterRaw: nextRawBalance,
          beforeLabel: formatRawBalance(beforeRaw),
          afterLabel: formatRawBalance(nextRawBalance),
        };

        const { data: txData } = await supabase
          .from('shop_transactions')
          .insert({
            shop_id: SHOP_ID,
            from_account_id: account.id,
            to_account_id: account.id,
            amount: Math.abs(Math.round(diff)),
            fee: 0,
            note: `[Account Balance Edit] ${normalized.name}: ${change.beforeLabel} → ${change.afterLabel}`,
            staff,
            source:
              diff < 0
                ? 'Direct Debit (Account Balance Edit)'
                : 'Direct Add (Account Balance Edit)',
          })
          .select()
          .single();

        if (txData) {
          setTransactions((prev) =>
            prev.some((t) => t.id === (txData as ShopTransaction).id)
              ? prev
              : [txData as ShopTransaction, ...prev]
          );
        }
        if (getAccountBucket(normalized) === 'bucket1' && nextRawBalance < -0.01) {
          learnGreenDebitAccounts([normalized]);
        }
        publishBalanceUpdate(
          'Edit Account Balance',
          [change],
          txData ? [(txData as ShopTransaction).id] : undefined
        );
        return change;
      }
    }
  };

  const handleDeleteAccount = async (
    account: ShopAccount,
    options?: { deleteEntries?: boolean }
  ) => {
    if (options?.deleteEntries) {
      const { error: txDelErr } = await supabase
        .from('shop_transactions')
        .delete()
        .eq('shop_id', SHOP_ID)
        .or(`from_account_id.eq.${account.id},to_account_id.eq.${account.id}`);
      if (txDelErr) throw new Error(txDelErr.message);

      setTransactions((prev) =>
        prev.filter((t) => t.from_account_id !== account.id && t.to_account_id !== account.id)
      );
    }

    const { error } = await supabase
      .from('shop_accounts')
      .delete()
      .eq('id', account.id)
      .eq('shop_id', SHOP_ID);

    if (error) throw new Error(error.message);
    deletedAccountIdsRef.current.add(account.id);
    setAccounts((prev) => {
      const next = prev.filter((a) => a.id !== account.id);
      overwriteLocalAccountsCache(next);
      return next;
    });
  };

  const handleApproveAlert = async (
    alert: PendingAlert,
    fromAccountId: string,
    toAccountId: string,
    mode: 'credit_single' | 'debit_single' | 'transfer'
  ) => {
    const amt = Number(alert.detected_amount || 0);
    if (amt <= 0) return;
    recordBalanceCheckpoint(`Before SMS Alert (${alert.source_app})`, 'entry', accountsRef.current, {
      force: true,
    });
    const changes: BalanceChangeRecord[] = [];

    if (mode === 'transfer') {
      changes.push(await applyAccountDelta(fromAccountId, amt));
      changes.push(await applyAccountDelta(toAccountId, -amt));
    } else if (mode === 'debit_single') {
      changes.push(await applyAccountDelta(fromAccountId, -amt));
    } else {
      changes.push(await applyAccountDelta(fromAccountId, amt));
    }

    const { data: txData, error: txErr } = await supabase
      .from('shop_transactions')
      .insert({
        shop_id: SHOP_ID,
        from_account_id: fromAccountId,
        to_account_id: mode === 'transfer' ? toAccountId : fromAccountId,
        amount: amt,
        fee: 0,
        note: `[SMS Alert - ${alert.source_app}] ${alert.raw_text.slice(0, 180)}`,
        staff,
        source:
          mode === 'transfer'
            ? 'SMS Alert Transfer'
            : mode === 'debit_single'
            ? 'Direct Debit (SMS Alert)'
            : 'Direct Add (SMS Alert)',
      })
      .select()
      .single();

    if (txErr) throw new Error(txErr.message);

    await supabase
      .from('pending_alerts')
      .update({ status: 'posted' })
      .eq('id', alert.id)
      .eq('shop_id', SHOP_ID);

    setAlerts((prev) => prev.map((a) => (a.id === alert.id ? { ...a, status: 'posted' } : a)));
    const insertedTx = txData as ShopTransaction | undefined;
    if (insertedTx) {
      setTransactions((prev) => {
        const nextTxs = prev.some((t) => t.id === insertedTx.id)
          ? prev
          : [insertedTx, ...prev];
        overwriteLocalTransactionsCache(nextTxs);
        return nextTxs;
      });
    }
    saveAccountsBackupSnapshot(accountsRef.current, 'sms-alert');
    setSyncSource('cloud_synced');
    setLastSyncedAt(new Date().toISOString());

    publishBalanceUpdate(
      `SMS Alert (${alert.source_app})`,
      changes,
      insertedTx ? [insertedTx.id] : undefined
    );
    if (changes.length > 0) {
      pushUndoRedoAction({
        label: `SMS Alert (${alert.source_app})`,
        buckets: deriveBucketsFromChanges(changes),
        accountChanges: changes.map((c) => {
          const acc = accountsRef.current.find((a) => a.id === c.accountId);
          return {
            accountId: c.accountId,
            accountName: c.accountName,
            category: acc?.category || 'Bank',
            opening: acc?.opening ?? 0,
            existedBefore: true,
            existedAfter: true,
            beforeRaw: c.beforeRaw,
            afterRaw: c.afterRaw,
          };
        }),
        txIds: insertedTx ? [insertedTx.id] : [],
        txSnapshots: insertedTx
          ? [
              {
                from_account_id: insertedTx.from_account_id,
                to_account_id: insertedTx.to_account_id,
                amount: insertedTx.amount,
                fee: insertedTx.fee,
                note: insertedTx.note,
                staff: insertedTx.staff,
                source: insertedTx.source,
                created_at: insertedTx.created_at,
              },
            ]
          : [],
      });
    }
  };

  const handleConfirmScannerOrUpiEntry = async (finalData: PendingScannerConfirm) => {
    const amt = Number(finalData.amount || 0);
    const fee = Math.max(0, Number(finalData.fee || 0));
    if (!amt || amt <= 0) throw new Error('Valid positive amount is required');

    recordBalanceCheckpoint(
      `Before ${finalData.flow === 'scanner_credit' ? 'Scanner Credit' : 'UPI Transfer / Pay'}`,
      'entry',
      accountsRef.current,
      { force: true }
    );

    const hasCounterparty =
      Boolean(finalData.counterpartyAccountId) &&
      finalData.counterpartyAccountId !== finalData.linkedAccountId;
    const linkedAccForGuard = accountsRef.current.find((a) => a.id === finalData.linkedAccountId);
    const counterpartyForGuard = hasCounterparty
      ? accountsRef.current.find((a) => a.id === finalData.counterpartyAccountId)
      : undefined;
    if (
      (linkedAccForGuard && getSpecialKhataKind(linkedAccForGuard) === 'vyapar') ||
      (counterpartyForGuard && getSpecialKhataKind(counterpartyForGuard) === 'vyapar')
    ) {
      throw new Error(
        'Vyapar Khata केवल Commission के लिए है — Principal राशि UPI/Bank/Portal/Cash में चुनें।'
      );
    }

    const cashAcc = findCashGallaAccount(accountsRef.current);
    const addCommToCash = fee > 0 && finalData.includeCommissionInCashGalla !== false;
    const addCommToVyapar = fee > 0 && finalData.includeCommissionInVyapar !== false;
    const cleanedUserNote = (finalData.note || '')
      .replace(/\s*\[Comm→(?:Cash|Vyapar):[^\]]+\]/gi, '')
      .trim();

    let insertFrom = finalData.linkedAccountId;
    let insertTo = finalData.linkedAccountId;
    let finalNote = cleanedUserNote;
    let finalSource = '';
    const changes: BalanceChangeRecord[] = [];
    let commCashAccId: string | null = null;
    let createdVyaparId: string | null = null;
    let commVyaparAccId: string | null = null;

    if (finalData.flow === 'scanner_credit') {
      // Incoming Scanner Payment: Dr. Credit To Destination (+Asset => raw -amt)
      // If Cash Galla counterparty is set (Scanner Galla Deduction), deduct Cash Galla (+amt raw)
      changes.push(await applyAccountDelta(finalData.linkedAccountId, -amt));
      if (hasCounterparty && finalData.counterpartyAccountId) {
        changes.push(await applyAccountDelta(finalData.counterpartyAccountId, amt));
        insertFrom = finalData.counterpartyAccountId;
        insertTo = finalData.linkedAccountId;
      }
      if (addCommToCash && cashAcc) {
        changes.push(await applyAccountDelta(cashAcc.id, -fee));
        commCashAccId = cashAcc.id;
      }
      finalSource =
        finalData.purposeType === 'scanner_galla_deduct'
          ? 'Scanner Receipt (Cash Galla → Portal/Bank)'
          : finalData.alertId
          ? 'Scanner Auto Credit (Dr. +Asset · SMS/QR Alert)'
          : 'Scanner Auto Credit (Dr. +Asset)';
      finalNote = `[Scanner Auto Credit] ${finalData.scannerName}${
        cleanedUserNote ? ` — ${cleanedUserNote}` : ''
      }`;
    } else {
      // Outgoing UPI Transfer: Cr. Selected UPI/Bank/Portal (-Asset => raw +amt, principal EXACT)
      // When counterparty is Cash Galla (or Money Transfer), add +fee to Cash Galla; otherwise add +fee to Cash Galla separately.
      const isCounterpartyCash = Boolean(
        hasCounterparty && cashAcc && finalData.counterpartyAccountId === cashAcc.id
      );

      changes.push(await applyAccountDelta(finalData.linkedAccountId, amt));
      if (hasCounterparty && finalData.counterpartyAccountId) {
        const cashRawDelta = isCounterpartyCash && addCommToCash ? -(amt + fee) : -amt;
        changes.push(await applyAccountDelta(finalData.counterpartyAccountId, cashRawDelta));
        insertFrom = finalData.linkedAccountId;
        insertTo = finalData.counterpartyAccountId;
        if (isCounterpartyCash && addCommToCash) {
          commCashAccId = finalData.counterpartyAccountId;
        }
      }
      if (addCommToCash && !commCashAccId && cashAcc) {
        changes.push(await applyAccountDelta(cashAcc.id, -fee));
        commCashAccId = cashAcc.id;
      }

      const resolvedScannerMember: ExpenseMember =
        finalData.expenseMember || (staff === 'Sanjay' ? 'Sanjay' : 'Suraj');
      const itrPrefix =
        finalData.itrClass === 'dukan_kharch'
          ? `${buildExpenseTags('vyapar', resolvedScannerMember)} `
          : finalData.itrClass === 'ghar_kharch'
          ? `${buildExpenseTags('ghar', resolvedScannerMember)} `
          : finalData.itrClass === 'loan_emi'
          ? '[ITR: Loan EMI] '
          : '';
      finalSource =
        finalData.purposeType === 'money_transfer'
          ? addCommToCash
            ? 'Money Transfer + Comm (UPI/Bank → Cash Galla)'
            : 'Money Transfer (UPI/Bank → Cash Galla)'
          : finalData.alertId
          ? 'UPI Transfer Outgoing (Cr. -Asset · SMS Alert)'
          : 'UPI Transfer Outgoing (Cr. -Asset)';
      finalNote =
        finalData.purposeType === 'money_transfer'
          ? `[Money Transfer] ${
              cleanedUserNote || 'UPI/Bank Debited → Cash Galla Credited'
            }`
          : `${itrPrefix}[UPI Transfer Out] ${cleanedUserNote || 'Outgoing UPI Payment'}`;
    }

    if (addCommToVyapar) {
      const { account: vyaparAcc, createdNow } = await ensureOrFindVyaparAccount(
        finalData.vyaparAccountId,
        'aeps_dmt'
      );
      if (createdNow) createdVyaparId = vyaparAcc.id;
      commVyaparAccId = vyaparAcc.id;
      changes.push(await applyAccountDelta(vyaparAcc.id, -fee));
    }

    if (fee > 0) {
      const commTags = [
        commCashAccId ? `[Comm→Cash:${commCashAccId}]` : '',
        commVyaparAccId ? `[Comm→Vyapar:${commVyaparAccId}]` : '',
      ]
        .filter(Boolean)
        .join(' ');
      if (commTags) finalNote = `${finalNote} ${commTags}`.trim();
      else if (!finalNote.toLowerCase().includes('commission')) {
        finalNote = `${finalNote} [Commission: ₹${fee}]`.trim();
      }
    }

    let kycRecordToSave: WalkInCustomer | null = null;
    const hasKycProof = Boolean(
      finalData.kycCustomer &&
        (finalData.kycCustomer.name.trim() ||
          finalData.kycCustomer.photoDataUrl ||
          finalData.kycCustomer.docPhotoDataUrl ||
          finalData.kycCustomer.signatureDataUrl)
    );
    if (finalData.kycCustomer && hasKycProof) {
      const nowIso = new Date().toISOString();
      const kycId = `KYC-${Date.now().toString().slice(-6)}`;
      const candidateKyc: WalkInCustomer = {
        ...finalData.kycCustomer,
        id: kycId,
        name: finalData.kycCustomer.name.trim() || 'Walk-in Customer',
        phone: (finalData.kycCustomer.phone || '').trim(),
        aadhaarLast4: (finalData.kycCustomer.aadhaarLast4 || '').trim(),
        villageOrAddress: (finalData.kycCustomer.villageOrAddress || '').trim(),
        pan: (finalData.kycCustomer.pan || '').trim(),
        serviceType:
          finalData.kycCustomer.serviceType ||
          (finalData.flow === 'scanner_credit' ? 'Scanner QR Receipt' : 'UPI Transfer'),
        photoDataUrl: finalData.kycCustomer.photoDataUrl || '',
        docPhotoDataUrl: finalData.kycCustomer.docPhotoDataUrl || undefined,
        govDocType: finalData.kycCustomer.govDocType,
        govDocLabel: finalData.kycCustomer.govDocLabel,
        signatureDataUrl: finalData.kycCustomer.signatureDataUrl || undefined,
        note: (finalData.kycCustomer.note || finalNote).trim(),
        staff: finalData.kycCustomer.staff || staff,
        accountId: finalData.kycCustomer.accountId || finalData.linkedAccountId,
        amount: amt,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      kycRecordToSave = candidateKyc;
      finalNote = appendKycTagToNote(finalNote, buildKycRefTag(candidateKyc, kycId));
    }

    const { data: txData, error: txErr } = await supabase
      .from('shop_transactions')
      .insert({
        shop_id: SHOP_ID,
        from_account_id: insertFrom,
        to_account_id: insertTo,
        amount: amt,
        fee,
        note: finalNote,
        staff,
        source: finalSource,
      })
      .select()
      .single();

    if (txErr) throw new Error(txErr.message);

    if (finalData.alertId) {
      await supabase
        .from('pending_alerts')
        .update({ status: 'posted' })
        .eq('id', finalData.alertId)
        .eq('shop_id', SHOP_ID);
      setAlerts((prev) =>
        prev.map((a) => (a.id === finalData.alertId ? { ...a, status: 'posted' } : a))
      );
    }

    const insertedTx = txData as ShopTransaction | undefined;
    let loggedRegisterEntry: CustomerRegisterEntry | null = null;
    if (insertedTx) {
      setTransactions((prev) => {
        const nextTxs = prev.some((t) => t.id === insertedTx.id)
          ? prev
          : [insertedTx, ...prev];
        overwriteLocalTransactionsCache(nextTxs);
        return nextTxs;
      });
      if (kycRecordToSave) {
        const linkedKyc: WalkInCustomer = {
          ...kycRecordToSave,
          txId: insertedTx.id,
        };
        setWalkInCustomers((prev) => {
          const next = mergeKycCustomers([linkedKyc], prev);
          saveLocalKycCustomers(next);
          return next;
        });
        upsertKycCustomerToSupabase(linkedKyc)
          .then((saved) => {
            setWalkInCustomers((prev) => {
              const next = mergeKycCustomers([saved], prev);
              saveLocalKycCustomers(next);
              return next;
            });
          })
          .catch(() => {});
      }

      const linkedAccObj = accountsRef.current.find((a) => a.id === finalData.linkedAccountId);
      const regEval = evaluateCustomerRegisterEligibility({
        modeOrFlow: finalData.flow,
        itrClass: finalData.itrClass,
        purposeType: finalData.purposeType,
        source: finalSource,
        note: finalNote,
        amount: amt,
        commission: fee,
        portalOrMode: finalData.scannerName || linkedAccObj?.name || 'UPI',
        staff,
        txId: insertedTx.id,
        createdAt: insertedTx.created_at,
        accounts: accountsRef.current,
        kycCustomer: kycRecordToSave || finalData.kycCustomer,
        customerRegisterMeta: finalData.customerRegisterMeta,
      });
      if (regEval.eligible && regEval.entry) {
        const regEntry = regEval.entry;
        loggedRegisterEntry = regEntry;
        setCustomerRegisterEntries((prev) => {
          const next = mergeCustomerRegisterEntries(
            [regEntry],
            prev,
            deletedCustomerRegisterIdsRef.current
          );
          saveLocalCustomerRegister(next);
          return next;
        });
        upsertCustomerRegisterEntryToSupabase(regEntry)
          .then((saved) => {
            setCustomerRegisterEntries((prev) => {
              const next = mergeCustomerRegisterEntries(
                [saved],
                prev,
                deletedCustomerRegisterIdsRef.current
              );
              saveLocalCustomerRegister(next);
              return next;
            });
          })
          .catch(() => {});
      }
    }

    overwriteLocalAccountsCache(accountsRef.current, 'cloud');
    saveAccountsBackupSnapshot(accountsRef.current, 'upi-scanner-entry');
    setSyncSource('cloud_synced');
    setLastSyncedAt(new Date().toISOString());

    const actionTitle = finalData.flow === 'scanner_credit' ? 'Scanner Credit' : 'UPI Transfer / Pay';
    publishBalanceUpdate(
      actionTitle,
      changes,
      insertedTx ? [insertedTx.id] : undefined
    );
    if (changes.length > 0) {
      pushUndoRedoAction({
        label: finalData.scannerName || actionTitle,
        buckets: deriveBucketsFromChanges(changes),
        accountChanges: changes.map((c) => {
          const acc = accountsRef.current.find((a) => a.id === c.accountId);
          return {
            accountId: c.accountId,
            accountName: c.accountName,
            category: acc?.category || 'Bank',
            opening: acc?.opening ?? 0,
            existedBefore: createdVyaparId === c.accountId ? false : true,
            existedAfter: true,
            beforeRaw: c.beforeRaw,
            afterRaw: c.afterRaw,
          };
        }),
        txIds: insertedTx ? [insertedTx.id] : [],
        txSnapshots: insertedTx
          ? [
              {
                from_account_id: insertedTx.from_account_id,
                to_account_id: insertedTx.to_account_id,
                amount: insertedTx.amount,
                fee: insertedTx.fee,
                note: insertedTx.note,
                staff: insertedTx.staff,
                source: insertedTx.source,
                created_at: insertedTx.created_at,
              },
            ]
          : [],
      });
    }
    setPendingConfirmQueue((prev) => prev.slice(1));

    const counterpartyIsCashGalla = Boolean(
      cashAcc && finalData.counterpartyAccountId === cashAcc.id
    );
    if (
      (kycRecordToSave || loggedRegisterEntry) &&
      (!hasCounterparty || counterpartyIsCashGalla)
    ) {
      const custPartyName =
        kycRecordToSave?.name ||
        loggedRegisterEntry?.customerName ||
        finalData.customerRegisterMeta?.customerName ||
        'Walk-in Customer';
      setPostSectionRequest({
        id: `upi_cust_sec_${Date.now()}`,
        origin: 'manual',
        promptVariant: 'customer_account',
        title: `Customer Transaction: ${custPartyName} · ${formatINR(amt)}`,
        direction: finalData.flow === 'scanner_credit' ? 'incoming' : 'outgoing',
        directionLabel: finalSource || actionTitle,
        partyName: custPartyName,
        amount: amt,
        fee,
        date: new Date().toISOString().slice(0, 10),
        note: sanitizeCustomerRegisterNote(finalNote) || actionTitle,
        staff,
        suggestedSection: 'skip',
        primaryChanges: changes,
      });
    }
  };

  useEffect(() => {
    if (!autoPostEnabled || accounts.length === 0) return;
    const pending = alerts.filter((a) => {
      if (a.status !== 'pending' || autoPostedAlertIdsRef.current.has(a.id)) return false;
      if (trustedApps.length === 0) return true;
      const src = (a.source_app || '').toLowerCase();
      return trustedApps.some((app) => src.includes(app.toLowerCase()) || app.toLowerCase().includes(src));
    });
    if (pending.length === 0) return;

    for (const alert of pending) {
      autoPostedAlertIdsRef.current.add(alert.id);
      const fallbackAcc =
        alert.suggested_from_account ||
        accounts.find((a) => a.name.toLowerCase().includes('upi bank'))?.id ||
        accounts[0]?.id;
      if (!fallbackAcc) continue;
      const isDebit = (alert.detected_type || '').toUpperCase() === 'DEBIT';
      handleApproveAlert(alert, fallbackAcc, fallbackAcc, isDebit ? 'credit_single' : 'debit_single').catch(
        () => {}
      );
    }
  }, [autoPostEnabled, alerts, accounts, trustedApps]);

  const handleDismissAlert = async (alertId: number) => {
    await supabase
      .from('pending_alerts')
      .update({ status: 'dismissed' })
      .eq('id', alertId)
      .eq('shop_id', SHOP_ID);
    setAlerts((prev) => prev.map((a) => (a.id === alertId ? { ...a, status: 'dismissed' } : a)));
  };

  const handleSettleUdhaar = async (
    udhariAccount: ShopAccount,
    receiveToAccountId: string,
    amount: number
  ) => {
    recordBalanceCheckpoint(`Before Udhaar Settlement (${udhariAccount.name})`, 'entry', accountsRef.current, {
      force: true,
    });
    const c1 = await applyAccountDelta(udhariAccount.id, amount);
    const c2 = await applyAccountDelta(receiveToAccountId, -amount);

    const { data: txData, error } = await supabase
      .from('shop_transactions')
      .insert({
        shop_id: SHOP_ID,
        from_account_id: udhariAccount.id,
        to_account_id: receiveToAccountId,
        amount,
        fee: 0,
        note: `[1-Click Udhaar Settlement] ${udhariAccount.name} settled`,
        staff,
        source: 'Udhaar Settlement',
      })
      .select()
      .single();

    if (error) throw new Error(error.message);
    const insertedTx = txData as ShopTransaction | undefined;
    if (insertedTx) {
      setTransactions((prev) => {
        const nextTxs = [insertedTx, ...prev];
        overwriteLocalTransactionsCache(nextTxs);
        return nextTxs;
      });
    }
    saveAccountsBackupSnapshot(accountsRef.current, 'udhaar-settlement');
    setSyncSource('cloud_synced');
    setLastSyncedAt(new Date().toISOString());
    publishBalanceUpdate(
      'Udhaar Settlement',
      [c1, c2],
      insertedTx ? [insertedTx.id] : undefined
    );
    pushUndoRedoAction({
      label: `Udhaar Settlement (${udhariAccount.name})`,
      buckets: deriveBucketsFromChanges([c1, c2]),
      accountChanges: [c1, c2].map((c) => {
        const acc = accountsRef.current.find((a) => a.id === c.accountId);
        return {
          accountId: c.accountId,
          accountName: c.accountName,
          category: acc?.category || 'Udhari',
          opening: acc?.opening ?? 0,
          existedBefore: true,
          existedAfter: true,
          beforeRaw: c.beforeRaw,
          afterRaw: c.afterRaw,
        };
      }),
      txIds: insertedTx ? [insertedTx.id] : [],
      txSnapshots: insertedTx
        ? [
            {
              from_account_id: insertedTx.from_account_id,
              to_account_id: insertedTx.to_account_id,
              amount: insertedTx.amount,
              fee: insertedTx.fee,
              note: insertedTx.note,
              staff: insertedTx.staff,
              source: insertedTx.source,
              created_at: insertedTx.created_at,
            },
          ]
        : [],
    });
  };

  // =========================================================================
  // DEDICATED UDHARI REMINDERS, SOURCE-TO-UDHARI, MONTHLY EMIS & SMART AI COMMANDS
  // =========================================================================

  const handleSaveUdhariReminder = async (
    accountId: string,
    patch: Partial<UdhariReminderMeta>
  ) => {
    const existing = udhariRemindersRef.current[accountId];
    const nextRec: UdhariReminderMeta = {
      accountId,
      dueDate: patch.dueDate !== undefined ? patch.dueDate : existing?.dueDate || '',
      autoWhatsAppEnabled:
        patch.autoWhatsAppEnabled !== undefined
          ? patch.autoWhatsAppEnabled
          : existing?.autoWhatsAppEnabled ?? false,
      lastRemindedAt:
        patch.lastRemindedAt !== undefined ? patch.lastRemindedAt : existing?.lastRemindedAt,
      note: patch.note !== undefined ? patch.note : existing?.note,
      updatedAt: new Date().toISOString(),
    };
    const nextMap = { ...udhariRemindersRef.current, [accountId]: nextRec };
    udhariRemindersRef.current = nextMap;
    setUdhariReminders(nextMap);
    saveLocalUdhariReminders(nextMap);
    syncUdhariRemindersToSupabase(nextMap).catch(() => {});
  };

  const handleSourceToUdhari = async (payload: SourceToUdhariPayload) => {
    const amt = Math.round(Number(payload.amount || 0));
    if (!amt || amt <= 0) throw new Error('Valid amount zaroori hai.');
    const sourceAcc = accountsRef.current.find((a) => a.id === payload.sourceAccountId);
    if (!sourceAcc) throw new Error('Source account (Cash / Bank / Portal) nahi mila.');

    let udhariAcc = payload.existingAccountId
      ? accountsRef.current.find((a) => a.id === payload.existingAccountId)
      : undefined;

    if (!udhariAcc) {
      const cleanName = payload.customerName.trim().toLowerCase();
      udhariAcc = accountsRef.current.find(
        (a) =>
          getAccountBucket(a) === 'bucket2' &&
          getSpecialKhataKind(a) === null &&
          a.name.trim().toLowerCase() === cleanName
      );
    }

    let createdNewAcc = false;
    if (!udhariAcc) {
      const cleanName = payload.customerName.trim();
      if (!cleanName) throw new Error('Customer ka naam darj karein.');
      const newId = `acc_udh_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      const categoryStr = withBucketSuffix('Udhari', 'bucket2');
      const { data: createdData, error: createErr } = await supabase
        .from('shop_accounts')
        .insert({
          id: newId,
          shop_id: SHOP_ID,
          name: cleanName,
          category: categoryStr,
          opening: 0,
          balance: 0,
        })
        .select()
        .single();
      if (createErr || !createdData) {
        throw new Error(createErr?.message || 'Udhari customer account create nahi ho paya');
      }
      const normalizedCreated: ShopAccount = {
        ...(createdData as ShopAccount),
        balance: Number((createdData as ShopAccount).balance || 0),
        opening: Number((createdData as ShopAccount).opening || 0),
      };
      pendingLocalAccountIdsRef.current.add(normalizedCreated.id);
      accountsRef.current = [...accountsRef.current, normalizedCreated];
      setAccounts((prev) => {
        const next = [...prev, normalizedCreated];
        overwriteLocalAccountsCache(next, 'cloud');
        return next;
      });
      udhariAcc = normalizedCreated;
      createdNewAcc = true;
    }

    const cleanedMobile = payload.mobile.trim() ? normalizeMobileNumber(payload.mobile) : '';
    if (cleanedMobile) {
      const nextMobMap = { ...accountMobiles, [udhariAcc.id]: cleanedMobile };
      setAccountMobiles(nextMobMap);
      saveLocalAccountMobiles(nextMobMap);
      syncAccountMobilesToSupabase(nextMobMap).catch(() => {});
    }

    recordBalanceCheckpoint(
      `Before Udhari ${payload.direction === 'give' ? 'Given' : 'Recovery'} (${udhariAcc.name})`,
      'entry',
      accountsRef.current,
      { force: true }
    );

    const isGive = payload.direction === 'give';
    // Give Udhari: Source Assets decreases (+amt Cr), Customer Udhari increases (-amt Dr)
    // Receive Udhari: Customer Udhari decreases (+amt Cr), Target Assets increases (-amt Dr)
    const cSource = await applyAccountDelta(sourceAcc.id, isGive ? amt : -amt);
    const cUdhari = await applyAccountDelta(udhariAcc.id, isGive ? -amt : amt);

    const fromId = isGive ? sourceAcc.id : udhariAcc.id;
    const toId = isGive ? udhariAcc.id : sourceAcc.id;
    const noteText =
      payload.note.trim() ||
      (isGive
        ? `[Udhari Diya] ${udhariAcc.name} ← ${sourceAcc.name}${payload.dueDate ? ` · Due ${payload.dueDate}` : ''}`
        : `[Udhari Wapsi] ${udhariAcc.name} → ${sourceAcc.name}`);

    const { data: txData, error: txErr } = await supabase
      .from('shop_transactions')
      .insert({
        shop_id: SHOP_ID,
        from_account_id: fromId,
        to_account_id: toId,
        amount: amt,
        fee: 0,
        note: noteText,
        staff,
        source: isGive ? 'Udhari Section' : 'Udhari Recovery',
      })
      .select()
      .single();

    if (txErr) throw new Error(txErr.message);
    const insertedTx = txData as ShopTransaction | undefined;
    if (insertedTx) {
      setTransactions((prev) => {
        const nextTxs = [insertedTx, ...prev];
        overwriteLocalTransactionsCache(nextTxs);
        return nextTxs;
      });
    }

    if (payload.dueDate || payload.autoWhatsAppEnabled) {
      await handleSaveUdhariReminder(udhariAcc.id, {
        dueDate: payload.dueDate || udhariRemindersRef.current[udhariAcc.id]?.dueDate || '',
        autoWhatsAppEnabled: payload.autoWhatsAppEnabled,
        note: payload.note.trim() || udhariRemindersRef.current[udhariAcc.id]?.note,
      });
    }

    saveAccountsBackupSnapshot(accountsRef.current, 'udhari-section');
    setSyncSource('cloud_synced');
    setLastSyncedAt(new Date().toISOString());

    publishBalanceUpdate(
      `${isGive ? 'Udhari Diya' : 'Udhari Wapsi'} (${udhariAcc.name})`,
      [cSource, cUdhari],
      insertedTx ? [insertedTx.id] : undefined
    );

    const undoSnapshots: BucketUndoRedoAccountSnapshot[] = [
      {
        accountId: cSource.accountId,
        accountName: cSource.accountName,
        category: sourceAcc.category,
        opening: sourceAcc.opening,
        existedBefore: true,
        existedAfter: true,
        beforeRaw: cSource.beforeRaw,
        afterRaw: cSource.afterRaw,
      },
      {
        accountId: cUdhari.accountId,
        accountName: cUdhari.accountName,
        category: udhariAcc.category,
        opening: udhariAcc.opening,
        existedBefore: !createdNewAcc,
        existedAfter: true,
        beforeRaw: createdNewAcc ? 0 : cUdhari.beforeRaw,
        afterRaw: cUdhari.afterRaw,
      },
    ];

    pushUndoRedoAction({
      label: `${isGive ? 'Udhari Diya' : 'Udhari Wapsi'}: ${udhariAcc.name} ₹${amt}`,
      buckets: deriveBucketsFromChanges([cSource, cUdhari]),
      accountChanges: undoSnapshots,
      txIds: insertedTx ? [insertedTx.id] : [],
      txSnapshots: insertedTx
        ? [
            {
              from_account_id: insertedTx.from_account_id,
              to_account_id: insertedTx.to_account_id,
              amount: insertedTx.amount,
              fee: insertedTx.fee,
              note: insertedTx.note,
              staff: insertedTx.staff,
              source: insertedTx.source,
              created_at: insertedTx.created_at,
            },
          ]
        : [],
    });

    showToast(
      `✅ ${isGive ? 'Udhari Diya' : 'Udhari Recovery'} saved: ${udhariAcc.name} ₹${amt} (${sourceAcc.name})`
    );
  };

  const handleSaveEmiSchedule = async (input: CreateOrUpdateEmiInput) => {
    const cleanTitle = input.title.trim();
    if (!cleanTitle) throw new Error('EMI title darj karein.');
    const cleanParty = (input.partyName || cleanTitle).trim();
    let linkedLoanId = input.linkedLoanAccountId || undefined;

    if (!linkedLoanId) {
      const existingLoan = accountsRef.current.find(
        (a) =>
          getAccountBucket(a) === 'bucket3' &&
          getSpecialKhataKind(a) === null &&
          (a.name.toLowerCase().includes(cleanParty.toLowerCase()) ||
            cleanParty.toLowerCase().includes(a.name.toLowerCase()))
      );
      if (existingLoan) {
        linkedLoanId = existingLoan.id;
      } else {
        const openingAmt = Math.max(
          0,
          Number(input.createLoanAccountOpening ?? input.monthlyAmount * Math.max(1, input.totalInstallments - input.paidInstallments))
        );
        const newLoanId = `acc_emi_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
        const { data: loanData, error: loanErr } = await supabase
          .from('shop_accounts')
          .insert({
            id: newLoanId,
            shop_id: SHOP_ID,
            name: cleanTitle,
            category: withBucketSuffix('Loans & Finance', 'bucket3'),
            opening: openingAmt,
            balance: openingAmt,
          })
          .select()
          .single();
        if (!loanErr && loanData) {
          const createdLoan = {
            ...(loanData as ShopAccount),
            balance: Number((loanData as ShopAccount).balance || openingAmt),
            opening: Number((loanData as ShopAccount).opening || openingAmt),
          };
          pendingLocalAccountIdsRef.current.add(createdLoan.id);
          accountsRef.current = [...accountsRef.current, createdLoan];
          setAccounts((prev) => {
            const next = [...prev, createdLoan];
            overwriteLocalAccountsCache(next, 'cloud');
            return next;
          });
          linkedLoanId = createdLoan.id;
        }
      }
    }

    const dueDateStr = input.dueDate || getLocalDateKey();
    const dueDay = Number(dueDateStr.split('-')[2] || 1) || 1;
    const nowIso = new Date().toISOString();

    const existingSchedule = input.id
      ? monthlyEmisRef.current.find((e) => e.id === input.id)
      : undefined;

    const nextSchedule: MonthlyEmiSchedule = {
      id: existingSchedule?.id || `emi_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      title: cleanTitle,
      partyName: cleanParty,
      mobile: input.mobile?.trim() ? normalizeMobileNumber(input.mobile) : existingSchedule?.mobile,
      linkedLoanAccountId: linkedLoanId,
      monthlyAmount: Math.max(0, Number(input.monthlyAmount || 0)),
      dueDate: dueDateStr,
      dueDayOfMonth: dueDay,
      totalInstallments: Math.max(1, Number(input.totalInstallments || 12)),
      paidInstallments: Math.max(0, Number(input.paidInstallments || 0)),
      autoWhatsAppReminder: input.autoWhatsAppReminder,
      reminderNote: input.reminderNote?.trim() || existingSchedule?.reminderNote,
      lastPaidAt: existingSchedule?.lastPaidAt,
      lastPaidFromAccountId: existingSchedule?.lastPaidFromAccountId,
      lastRemindedAt: existingSchedule?.lastRemindedAt,
      createdAt: existingSchedule?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    const nextList = existingSchedule
      ? monthlyEmisRef.current.map((e) => (e.id === existingSchedule.id ? nextSchedule : e))
      : [...monthlyEmisRef.current, nextSchedule];
    nextList.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    monthlyEmisRef.current = nextList;
    setMonthlyEmis(nextList);
    saveLocalMonthlyEmis(nextList);
    await syncMonthlyEmisToSupabase(nextList).catch(() => {});

    if (linkedLoanId && nextSchedule.mobile) {
      const nextMobMap = { ...accountMobiles, [linkedLoanId]: nextSchedule.mobile };
      setAccountMobiles(nextMobMap);
      saveLocalAccountMobiles(nextMobMap);
      syncAccountMobilesToSupabase(nextMobMap).catch(() => {});
    }

    showToast(`📅 Monthly EMI "${nextSchedule.title}" saved (Due: ${nextSchedule.dueDate})`);
  };

  const handleDeleteEmiSchedule = async (scheduleId: string) => {
    deletedEmiIdsRef.current.add(scheduleId);
    const nextList = monthlyEmisRef.current.filter((e) => e.id !== scheduleId);
    monthlyEmisRef.current = nextList;
    setMonthlyEmis(nextList);
    saveLocalMonthlyEmis(nextList);
    await syncMonthlyEmisToSupabase(nextList).catch(() => {});
    showToast('🗑️ Monthly EMI schedule removed');
  };

  const handleMarkEmiReminded = async (scheduleId: string) => {
    const nowIso = new Date().toISOString();
    const nextList = monthlyEmisRef.current.map((e) =>
      e.id === scheduleId ? { ...e, lastRemindedAt: nowIso, updatedAt: nowIso } : e
    );
    monthlyEmisRef.current = nextList;
    setMonthlyEmis(nextList);
    saveLocalMonthlyEmis(nextList);
    syncMonthlyEmisToSupabase(nextList).catch(() => {});
  };

  const handlePayMonthlyEmi = async (payload: PayMonthlyEmiPayload) => {
    const amt = Math.round(Number(payload.amount || 0));
    if (!amt || amt <= 0) throw new Error('Valid EMI payment amount darj karein.');
    const sourceAcc = accountsRef.current.find((a) => a.id === payload.sourceAccountId);
    if (!sourceAcc) throw new Error('Source account (Cash Galla / Bank / Portal) nahi mila.');

    let loanAcc = payload.schedule.linkedLoanAccountId
      ? accountsRef.current.find((a) => a.id === payload.schedule.linkedLoanAccountId)
      : undefined;

    let createdLoanAcc = false;
    if (!loanAcc) {
      const newLoanId = `acc_emi_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      const remainingEst = Math.max(
        amt,
        payload.schedule.monthlyAmount *
          Math.max(1, payload.schedule.totalInstallments - payload.schedule.paidInstallments)
      );
      const { data: createdLoanData, error: loanErr } = await supabase
        .from('shop_accounts')
        .insert({
          id: newLoanId,
          shop_id: SHOP_ID,
          name: payload.schedule.title,
          category: withBucketSuffix('Loans & Finance', 'bucket3'),
          opening: remainingEst,
          balance: remainingEst,
        })
        .select()
        .single();
      if (loanErr || !createdLoanData) {
        throw new Error(loanErr?.message || 'Linked Loan account create nahi ho paya');
      }
      const normalizedLoan: ShopAccount = {
        ...(createdLoanData as ShopAccount),
        balance: Number((createdLoanData as ShopAccount).balance ?? remainingEst),
        opening: Number((createdLoanData as ShopAccount).opening ?? remainingEst),
      };
      pendingLocalAccountIdsRef.current.add(normalizedLoan.id);
      accountsRef.current = [...accountsRef.current, normalizedLoan];
      setAccounts((prev) => {
        const next = [...prev, normalizedLoan];
        overwriteLocalAccountsCache(next, 'cloud');
        return next;
      });
      loanAcc = normalizedLoan;
      createdLoanAcc = true;
    }

    recordBalanceCheckpoint(
      `Before Monthly EMI Payment (${payload.schedule.title})`,
      'entry',
      accountsRef.current,
      { force: true }
    );

    // Deduct chosen Assets source (+amt Cr), reduce Loan Dena liability (-amt Dr)
    const cSource = await applyAccountDelta(sourceAcc.id, amt);
    const cLoan = await applyAccountDelta(loanAcc.id, -amt);

    const noteText =
      payload.note.trim() ||
      `[Monthly EMI Paid] ${payload.schedule.title} (${payload.schedule.paidInstallments + 1}/${payload.schedule.totalInstallments}) via ${sourceAcc.name}`;

    const { data: txData, error: txErr } = await supabase
      .from('shop_transactions')
      .insert({
        shop_id: SHOP_ID,
        from_account_id: sourceAcc.id,
        to_account_id: loanAcc.id,
        amount: amt,
        fee: 0,
        note: noteText,
        staff,
        source: 'Monthly EMI',
      })
      .select()
      .single();

    if (txErr) throw new Error(txErr.message);
    const insertedTx = txData as ShopTransaction | undefined;
    if (insertedTx) {
      setTransactions((prev) => {
        const nextTxs = [insertedTx, ...prev];
        overwriteLocalTransactionsCache(nextTxs);
        return nextTxs;
      });
    }

    const prevDueDate = payload.schedule.dueDate;
    const prevPaidInstallments = payload.schedule.paidInstallments;
    const prevLastPaidAt = payload.schedule.lastPaidAt;
    const prevLastPaidFromAccountId = payload.schedule.lastPaidFromAccountId;

    const nextDueDate = payload.rollToNextMonth
      ? addOneMonthToLocalDate(payload.schedule.dueDate, payload.schedule.dueDayOfMonth)
      : payload.schedule.dueDate;
    const nextPaidInstallments = Math.min(
      payload.schedule.totalInstallments,
      payload.schedule.paidInstallments + 1
    );
    const nowIso = new Date().toISOString();

    const nextList = monthlyEmisRef.current.map((e) =>
      e.id === payload.schedule.id
        ? {
            ...e,
            linkedLoanAccountId: loanAcc!.id,
            dueDate: nextDueDate,
            paidInstallments: nextPaidInstallments,
            lastPaidAt: nowIso,
            lastPaidFromAccountId: sourceAcc.id,
            updatedAt: nowIso,
          }
        : e
    );
    nextList.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    monthlyEmisRef.current = nextList;
    setMonthlyEmis(nextList);
    saveLocalMonthlyEmis(nextList);
    syncMonthlyEmisToSupabase(nextList).catch(() => {});

    saveAccountsBackupSnapshot(accountsRef.current, 'monthly-emi');
    setSyncSource('cloud_synced');
    setLastSyncedAt(nowIso);

    publishBalanceUpdate(
      `Monthly EMI Paid (${payload.schedule.title})`,
      [cSource, cLoan],
      insertedTx ? [insertedTx.id] : undefined
    );

    pushUndoRedoAction({
      label: `Monthly EMI Paid: ${payload.schedule.title} ₹${amt}`,
      buckets: deriveBucketsFromChanges([cSource, cLoan]),
      accountChanges: [
        {
          accountId: cSource.accountId,
          accountName: cSource.accountName,
          category: sourceAcc.category,
          opening: sourceAcc.opening,
          existedBefore: true,
          existedAfter: true,
          beforeRaw: cSource.beforeRaw,
          afterRaw: cSource.afterRaw,
        },
        {
          accountId: cLoan.accountId,
          accountName: cLoan.accountName,
          category: loanAcc.category,
          opening: loanAcc.opening,
          existedBefore: !createdLoanAcc,
          existedAfter: true,
          beforeRaw: createdLoanAcc ? 0 : cLoan.beforeRaw,
          afterRaw: cLoan.afterRaw,
        },
      ],
      txIds: insertedTx ? [insertedTx.id] : [],
      txSnapshots: insertedTx
        ? [
            {
              from_account_id: insertedTx.from_account_id,
              to_account_id: insertedTx.to_account_id,
              amount: insertedTx.amount,
              fee: insertedTx.fee,
              note: insertedTx.note,
              staff: insertedTx.staff,
              source: insertedTx.source,
              created_at: insertedTx.created_at,
            },
          ]
        : [],
      emiPaymentUndo: {
        scheduleId: payload.schedule.id,
        prevDueDate,
        prevPaidInstallments,
        prevLastPaidAt,
        prevLastPaidFromAccountId,
        nextDueDate,
        nextPaidInstallments,
        nextLastPaidAt: nowIso,
        nextLastPaidFromAccountId: sourceAcc.id,
      },
    });

    showToast(
      `✅ EMI Paid: ${payload.schedule.title} ₹${amt} from ${sourceAcc.name} · Next Due: ${nextDueDate}`
    );
  };

  const handleExecuteSmartCommand = async (cmd: SmartCommandConfirmExecution) => {
    if (cmd.intentKind === 'emi_reminder') {
      await handleSaveEmiSchedule({
        id: cmd.matchedEmiScheduleId,
        title: cmd.emiTitle || cmd.partyName || 'Monthly EMI',
        partyName: cmd.partyName || cmd.emiTitle || 'EMI Financer',
        mobile: cmd.mobile,
        monthlyAmount: cmd.amount,
        dueDate: cmd.reminderDate || getLocalDateKey(),
        totalInstallments: 12,
        paidInstallments: 0,
        autoWhatsAppReminder: cmd.autoWhatsAppEnabled,
        reminderNote: cmd.note,
      });
      return;
    }

    if (cmd.intentKind === 'emi_pay') {
      let schedule = cmd.matchedEmiScheduleId
        ? monthlyEmisRef.current.find((e) => e.id === cmd.matchedEmiScheduleId)
        : undefined;
      if (!schedule) {
        const title = cmd.emiTitle || cmd.partyName || 'Monthly EMI';
        await handleSaveEmiSchedule({
          title,
          partyName: cmd.partyName || title,
          mobile: cmd.mobile,
          monthlyAmount: cmd.amount,
          dueDate: cmd.reminderDate || getLocalDateKey(),
          totalInstallments: 12,
          paidInstallments: 0,
          autoWhatsAppReminder: cmd.autoWhatsAppEnabled,
          reminderNote: cmd.note,
        });
        schedule =
          monthlyEmisRef.current.find(
            (e) => e.title.toLowerCase() === title.toLowerCase()
          ) || monthlyEmisRef.current[monthlyEmisRef.current.length - 1];
      }
      if (schedule) {
        await handlePayMonthlyEmi({
          schedule,
          amount: cmd.amount || schedule.monthlyAmount,
          sourceAccountId: cmd.sourceAccountId,
          note: cmd.note,
          rollToNextMonth: true,
        });
      }
      return;
    }

    // Default / Udhari Give or Receive (including general_hisab fallback to Udhari)
    await handleSourceToUdhari({
      direction: cmd.intentKind === 'udhari_receive' ? 'receive' : 'give',
      existingAccountId: cmd.matchedTargetAccountId,
      customerName: cmd.partyName || 'Customer',
      mobile: cmd.mobile,
      amount: cmd.amount,
      sourceAccountId: cmd.sourceAccountId,
      dueDate: cmd.reminderDate || '',
      autoWhatsAppEnabled: cmd.autoWhatsAppEnabled,
      note: cmd.note,
    });
  };

  const handleBatchImportEmis = async (payload: BatchEmiImportConfirmPayload) => {
    if (!payload.items.length) return;
    recordBalanceCheckpoint(
      `Before Batch EMI Import (${payload.items.length} EMIs)`,
      'scanner',
      accountsRef.current,
      { force: true }
    );

    const addedSchedules: MonthlyEmiSchedule[] = [];
    const createdAccountSnapshots: BucketUndoRedoAccountSnapshot[] = [];
    const prevMobiles: Record<string, string | undefined> = {};
    const nextMobiles: Record<string, string> = {};
    const nextMobMap = { ...accountMobiles };
    const nowIso = new Date().toISOString();

    const newLoanInserts: Array<{
      id: string;
      shop_id: string;
      name: string;
      category: string;
      opening: number;
      balance: number;
    }> = [];
    const pendingItemsWithLoan: Array<{
      item: (typeof payload.items)[number];
      loanAccountId: string;
      isNewLoan: boolean;
    }> = [];

    for (let idx = 0; idx < payload.items.length; idx++) {
      const item = payload.items[idx];
      const cleanTitle = item.title.trim();
      const cleanParty = (item.partyName || cleanTitle).trim();
      if (!cleanTitle || item.monthlyAmount <= 0) continue;

      const existingLoan = accountsRef.current.find(
        (a) =>
          getAccountBucket(a) === 'bucket3' &&
          getSpecialKhataKind(a) === null &&
          (a.name.trim().toLowerCase() === cleanTitle.toLowerCase() ||
            a.name.trim().toLowerCase() === cleanParty.toLowerCase())
      );

      if (existingLoan) {
        pendingItemsWithLoan.push({ item, loanAccountId: existingLoan.id, isNewLoan: false });
      } else {
        const newLoanId = `acc_emi_b_${Date.now()}_${idx}_${Math.floor(Math.random() * 1000)}`;
        const openingAmt = Math.max(
          item.monthlyAmount,
          item.monthlyAmount * Math.max(1, item.remainingInstallments)
        );
        const categoryStr = withBucketSuffix('Loans & Finance', 'bucket3');
        newLoanInserts.push({
          id: newLoanId,
          shop_id: SHOP_ID,
          name: cleanTitle,
          category: categoryStr,
          opening: openingAmt,
          balance: openingAmt,
        });
        pendingItemsWithLoan.push({ item, loanAccountId: newLoanId, isNewLoan: true });
      }
    }

    if (newLoanInserts.length > 0) {
      const { data: insertedLoans, error: insErr } = await supabase
        .from('shop_accounts')
        .insert(newLoanInserts)
        .select();
      if (insErr) throw new Error(insErr.message);

      const createdNormalized: ShopAccount[] = (
        (insertedLoans as ShopAccount[] | null) || newLoanInserts
      ).map((acc) => ({
        ...acc,
        opening: Number(acc.opening || 0),
        balance: Number(acc.balance || 0),
      }));

      for (const acc of createdNormalized) {
        pendingLocalAccountIdsRef.current.add(acc.id);
        createdAccountSnapshots.push({
          accountId: acc.id,
          accountName: acc.name,
          category: acc.category,
          opening: acc.opening,
          existedBefore: false,
          existedAfter: true,
          beforeRaw: 0,
          afterRaw: acc.balance,
        });
      }

      accountsRef.current = [...accountsRef.current, ...createdNormalized];
      setAccounts((prev) => {
        const next = [...prev, ...createdNormalized];
        overwriteLocalAccountsCache(next, 'cloud');
        return next;
      });
    }

    for (let idx = 0; idx < pendingItemsWithLoan.length; idx++) {
      const { item, loanAccountId } = pendingItemsWithLoan[idx];
      const dueDateStr = item.dueDate || getLocalDateKey();
      const dueDay = Number(dueDateStr.split('-')[2] || 1) || 1;
      const totInst = Math.max(1, Number(item.totalInstallments || 12));
      const remInst = Math.max(1, Math.min(totInst, Number(item.remainingInstallments || totInst)));
      const paidInst = Math.max(0, totInst - remInst);
      const cleanedMob = item.mobile.trim() ? normalizeMobileNumber(item.mobile) : '';

      const schedule: MonthlyEmiSchedule = {
        id: `emi_b_${Date.now()}_${idx}_${Math.floor(Math.random() * 1000)}`,
        title: item.title.trim(),
        partyName: (item.partyName || item.title).trim(),
        mobile: cleanedMob || undefined,
        linkedLoanAccountId: loanAccountId,
        monthlyAmount: Math.round(item.monthlyAmount),
        dueDate: dueDateStr,
        dueDayOfMonth: dueDay,
        totalInstallments: totInst,
        paidInstallments: paidInst,
        autoWhatsAppReminder: item.autoWhatsAppReminder,
        reminderNote: `Batch imported (${payload.sourceSummary})`,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      addedSchedules.push(schedule);

      if (cleanedMob && loanAccountId) {
        if (!(loanAccountId in prevMobiles)) {
          prevMobiles[loanAccountId] = accountMobiles[loanAccountId];
        }
        nextMobiles[loanAccountId] = cleanedMob;
        nextMobMap[loanAccountId] = cleanedMob;
      }
    }

    const nextEmis = [...monthlyEmisRef.current, ...addedSchedules].sort((a, b) =>
      a.dueDate.localeCompare(b.dueDate)
    );
    monthlyEmisRef.current = nextEmis;
    setMonthlyEmis(nextEmis);
    saveLocalMonthlyEmis(nextEmis);
    await syncMonthlyEmisToSupabase(nextEmis).catch(() => {});

    if (Object.keys(nextMobiles).length > 0) {
      setAccountMobiles(nextMobMap);
      saveLocalAccountMobiles(nextMobMap);
      syncAccountMobilesToSupabase(nextMobMap).catch(() => {});
    }

    saveAccountsBackupSnapshot(accountsRef.current, 'batch-emi-import');
    setSyncSource('cloud_synced');
    setLastSyncedAt(nowIso);

    if (createdAccountSnapshots.length > 0) {
      publishBalanceUpdate(
        `Batch EMI Import (${addedSchedules.length} EMIs)`,
        createdAccountSnapshots.map((s) => ({
          accountId: s.accountId,
          accountName: s.accountName,
          beforeRaw: 0,
          afterRaw: s.afterRaw,
          beforeLabel: 'New',
          afterLabel: formatRawBalance(s.afterRaw),
        }))
      );
    }

    pushUndoRedoAction({
      label: `Batch EMI Import (${addedSchedules.length} EMIs · ${payload.sourceSummary})`,
      buckets: ['bucket3'],
      isBatchImport: true,
      sourceLabel: payload.sourceSummary,
      accountChanges: createdAccountSnapshots,
      txIds: [],
      txSnapshots: [],
      emiBatchUndo: {
        addedSchedules,
        prevMobiles,
        nextMobiles,
      },
    });

    showToast(
      `✅ Batch Imported ${addedSchedules.length} Monthly EMIs & set Date Reminders!`
    );
  };

  const handleBatchImportUdhari = async (payload: BatchUdhariImportConfirmPayload) => {
    if (!payload.items.length) return;
    recordBalanceCheckpoint(
      `Before Batch Udhari Import (${payload.items.length} Customers)`,
      'scanner',
      accountsRef.current,
      { force: true }
    );

    const sourceAcc =
      payload.postingMode === 'from_source' && payload.sourceAccountId
        ? accountsRef.current.find((a) => a.id === payload.sourceAccountId)
        : undefined;
    if (payload.postingMode === 'from_source' && !sourceAcc) {
      throw new Error('Selected Source Account (Cash Galla / Bank / Portal) nahi mila.');
    }

    const accSnapMap = new Map<string, BucketUndoRedoAccountSnapshot>();
    const prevReminders: Record<string, UdhariReminderMeta | undefined> = {};
    const nextReminders: Record<string, UdhariReminderMeta> = {};
    const prevMobiles: Record<string, string | undefined> = {};
    const nextMobiles: Record<string, string> = {};
    const nextMobMap = { ...accountMobiles };
    const nextRemMap = { ...udhariRemindersRef.current };
    const txPayloads: Array<{
      shop_id: string;
      from_account_id: string;
      to_account_id: string;
      amount: number;
      fee: number;
      note: string;
      staff: string;
      source: string;
    }> = [];
    const nowIso = new Date().toISOString();

    for (let idx = 0; idx < payload.items.length; idx++) {
      const item = payload.items[idx];
      const cleanName = item.customerName.trim();
      const amt = Math.round(Number(item.amount || 0));
      if (!cleanName || amt <= 0) continue;

      let udhariAcc = accountsRef.current.find(
        (a) =>
          getAccountBucket(a) === 'bucket2' &&
          getSpecialKhataKind(a) === null &&
          a.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      let isNewAcc = false;

      if (!udhariAcc) {
        const newId = `acc_udh_b_${Date.now()}_${idx}_${Math.floor(Math.random() * 1000)}`;
        const categoryStr = withBucketSuffix('Udhari', 'bucket2');
        const { data: createdData, error: createErr } = await supabase
          .from('shop_accounts')
          .insert({
            id: newId,
            shop_id: SHOP_ID,
            name: cleanName,
            category: categoryStr,
            opening: 0,
            balance: 0,
          })
          .select()
          .single();
        if (createErr || !createdData) {
          throw new Error(createErr?.message || `Failed to create Udhari account for ${cleanName}`);
        }
        const normalizedCreated: ShopAccount = {
          ...(createdData as ShopAccount),
          opening: Number((createdData as ShopAccount).opening || 0),
          balance: Number((createdData as ShopAccount).balance || 0),
        };
        pendingLocalAccountIdsRef.current.add(normalizedCreated.id);
        accountsRef.current = [...accountsRef.current, normalizedCreated];
        setAccounts((prev) => {
          const next = [...prev, normalizedCreated];
          overwriteLocalAccountsCache(next, 'cloud');
          return next;
        });
        udhariAcc = normalizedCreated;
        isNewAcc = true;
      }

      if (!accSnapMap.has(udhariAcc.id)) {
        accSnapMap.set(udhariAcc.id, {
          accountId: udhariAcc.id,
          accountName: udhariAcc.name,
          category: udhariAcc.category,
          opening: udhariAcc.opening,
          existedBefore: !isNewAcc,
          existedAfter: true,
          beforeRaw: isNewAcc ? 0 : Number(udhariAcc.balance || 0),
          afterRaw: isNewAcc ? 0 : Number(udhariAcc.balance || 0),
        });
      }

      const cUdhari = await applyAccountDelta(udhariAcc.id, -amt);
      const uSnap = accSnapMap.get(udhariAcc.id)!;
      uSnap.afterRaw = cUdhari.afterRaw;

      if (sourceAcc) {
        if (!accSnapMap.has(sourceAcc.id)) {
          accSnapMap.set(sourceAcc.id, {
            accountId: sourceAcc.id,
            accountName: sourceAcc.name,
            category: sourceAcc.category,
            opening: sourceAcc.opening,
            existedBefore: true,
            existedAfter: true,
            beforeRaw: Number(sourceAcc.balance || 0),
            afterRaw: Number(sourceAcc.balance || 0),
          });
        }
        const cSource = await applyAccountDelta(sourceAcc.id, amt);
        accSnapMap.get(sourceAcc.id)!.afterRaw = cSource.afterRaw;

        txPayloads.push({
          shop_id: SHOP_ID,
          from_account_id: sourceAcc.id,
          to_account_id: udhariAcc.id,
          amount: amt,
          fee: 0,
          note:
            item.note.trim() ||
            `[Udhari Batch Import] ${udhariAcc.name} ← ${sourceAcc.name}${
              item.dueDate ? ` · Due ${item.dueDate}` : ''
            }`,
          staff,
          source: 'Udhari Batch Import',
        });
      } else {
        txPayloads.push({
          shop_id: SHOP_ID,
          from_account_id: udhariAcc.id,
          to_account_id: udhariAcc.id,
          amount: amt,
          fee: 0,
          note:
            item.note.trim() ||
            `[Udhari List Import] ${udhariAcc.name} +₹${amt} Dr.${
              item.dueDate ? ` · Due ${item.dueDate}` : ''
            }`,
          staff,
          source: 'Udhari List Import',
        });
      }

      const cleanedMob = item.mobile.trim() ? normalizeMobileNumber(item.mobile) : '';
      if (cleanedMob) {
        if (!(udhariAcc.id in prevMobiles)) {
          prevMobiles[udhariAcc.id] = accountMobiles[udhariAcc.id];
        }
        nextMobiles[udhariAcc.id] = cleanedMob;
        nextMobMap[udhariAcc.id] = cleanedMob;
      }

      if (!(udhariAcc.id in prevReminders)) {
        prevReminders[udhariAcc.id] = udhariRemindersRef.current[udhariAcc.id];
      }
      const nextRem: UdhariReminderMeta = {
        accountId: udhariAcc.id,
        dueDate: item.dueDate || udhariRemindersRef.current[udhariAcc.id]?.dueDate || '',
        autoWhatsAppEnabled: item.autoWhatsAppReminder,
        note: item.note.trim() || udhariRemindersRef.current[udhariAcc.id]?.note,
        updatedAt: nowIso,
      };
      nextReminders[udhariAcc.id] = nextRem;
      nextRemMap[udhariAcc.id] = nextRem;
    }

    const insertedTxs: ShopTransaction[] = [];
    if (txPayloads.length > 0) {
      for (let i = 0; i < txPayloads.length; i += 100) {
        const chunk = txPayloads.slice(i, i + 100);
        const { data: insChunk, error: txErr } = await supabase
          .from('shop_transactions')
          .insert(chunk)
          .select();
        if (txErr) throw new Error(txErr.message);
        if (insChunk) insertedTxs.push(...(insChunk as ShopTransaction[]));
      }
      if (insertedTxs.length > 0) {
        setTransactions((prev) => {
          const nextTxs = [...insertedTxs.slice().reverse(), ...prev];
          overwriteLocalTransactionsCache(nextTxs);
          return nextTxs;
        });
      }
    }

    udhariRemindersRef.current = nextRemMap;
    setUdhariReminders(nextRemMap);
    saveLocalUdhariReminders(nextRemMap);
    await syncUdhariRemindersToSupabase(nextRemMap).catch(() => {});

    if (Object.keys(nextMobiles).length > 0) {
      setAccountMobiles(nextMobMap);
      saveLocalAccountMobiles(nextMobMap);
      syncAccountMobilesToSupabase(nextMobMap).catch(() => {});
    }

    const finalSnapshots = Array.from(accSnapMap.values());
    const liveBalanceChanges: BalanceChangeRecord[] = finalSnapshots.map((s) => ({
      accountId: s.accountId,
      accountName: s.accountName,
      beforeRaw: s.beforeRaw,
      afterRaw: s.afterRaw,
      beforeLabel: s.existedBefore ? formatRawBalance(s.beforeRaw) : 'New',
      afterLabel: formatRawBalance(s.afterRaw),
    }));

    saveAccountsBackupSnapshot(accountsRef.current, 'batch-udhari-import');
    setSyncSource('cloud_synced');
    setLastSyncedAt(nowIso);

    publishBalanceUpdate(
      `Batch Udhari Import (${payload.items.length} Customers)`,
      liveBalanceChanges,
      insertedTxs.map((t) => t.id)
    );

    pushUndoRedoAction({
      label: `Batch Udhari Import (${payload.items.length} Customers · ${payload.sourceSummary})`,
      buckets: deriveBucketsFromChanges(liveBalanceChanges),
      isBatchImport: true,
      sourceLabel: payload.sourceSummary,
      accountChanges: finalSnapshots,
      txIds: insertedTxs.map((t) => t.id),
      txSnapshots: insertedTxs.map((t) => ({
        from_account_id: t.from_account_id,
        to_account_id: t.to_account_id,
        amount: t.amount,
        fee: t.fee,
        note: t.note,
        staff: t.staff,
        source: t.source,
        created_at: t.created_at,
      })),
      udhariBatchUndo: {
        prevReminders,
        nextReminders,
        prevMobiles,
        nextMobiles,
      },
    });

    showToast(
      `✅ Imported ${payload.items.length} Customer Udhari account(s) & set Date Reminders!`
    );
  };

  const handleImportOption1 = async (
    account: ShopAccount,
    targetClosingBalanceRaw: number,
    note: string
  ) => {
    const diff = targetClosingBalanceRaw - Number(account.balance || 0);
    if (diff === 0) return;

    const change = await applyAccountDelta(account.id, diff);
    const { data: txData, error } = await supabase
      .from('shop_transactions')
      .insert({
        shop_id: SHOP_ID,
        from_account_id: account.id,
        to_account_id: account.id,
        amount: Math.abs(diff),
        fee: 0,
        note: `${note} | Diff ${formatINR(Math.abs(diff))}`,
        staff,
        source: diff < 0 ? 'Direct Debit (Scanner Closing Set)' : 'Direct Add (Scanner Closing Set)',
      })
      .select()
      .single();

    if (error) throw new Error(error.message);
    if (txData) setTransactions((prev) => [txData as ShopTransaction, ...prev]);
    publishBalanceUpdate(
      'Scanner Closing Set',
      [change],
      txData ? [(txData as ShopTransaction).id] : undefined
    );
  };

  const handleImportOption2 = async (
    account: ShopAccount,
    rows: ParsedScannerRow[],
    sourceLabel: string,
    perspective: StatementPerspective = 'our_books'
  ) => {
    let totalDelta = 0;
    const txInserts = rows.map((r) => {
      const debit = Number(r.debit || 0);
      const credit = Number(r.credit || 0);
      const amt = debit > 0 ? debit : credit;
      // In Tally raw DB sign: - = Dr. (Debit), + = Cr. (Credit)
      const rawDelta =
        perspective === 'bank_statement' ? debit - credit : credit - debit;
      totalDelta += rawDelta;

      return {
        shop_id: SHOP_ID,
        from_account_id: account.id,
        to_account_id: account.id,
        amount: Math.abs(amt),
        fee: 0,
        note: `[${sourceLabel}] ${r.date} — ${r.particulars}${r.utr ? ` (UTR: ${r.utr})` : ''}`,
        staff,
        source: rawDelta < 0 ? `Direct Debit (${sourceLabel})` : `Direct Add (${sourceLabel})`,
        created_at: r.date ? new Date(`${r.date}T12:00:00`).toISOString() : new Date().toISOString(),
      };
    });

    const change = await applyAccountDelta(account.id, totalDelta);
    const { data: inserted, error } = await supabase
      .from('shop_transactions')
      .insert(txInserts)
      .select();

    if (error) throw new Error(error.message);
    if (inserted) {
      setTransactions((prev) => [...(inserted as ShopTransaction[]).reverse(), ...prev]);
    }
    publishBalanceUpdate(
      sourceLabel,
      [change],
      inserted ? (inserted as ShopTransaction[]).map((t) => t.id) : undefined
    );
  };

  const handleKhatabookMigrate = async (
    entries: Array<{ name: string; netBalance: number; note: string }>
  ) => {
    const { data: freshAccountsData } = await supabase
      .from('shop_accounts')
      .select('*')
      .eq('shop_id', SHOP_ID);
    const liveAccounts: ShopAccount[] = (freshAccountsData as ShopAccount[]) || [...accounts];

    let count = 0;
    for (const item of entries) {
      const cleanName = item.name.trim();
      if (!cleanName) continue;
      const existing = findMatchingAccount(cleanName, liveAccounts);
      const targetRaw = -item.netBalance;

      if (existing) {
        const diff = targetRaw - Number(existing.balance || 0);
        if (diff !== 0) {
          await applyAccountDelta(existing.id, diff);
        }
      } else {
        await handleCreateAccount(cleanName, 'Udhari', 'bucket2', item.netBalance);
      }
      count++;
    }
    return count;
  };

  const handleBatchImportAccounts = async (
    batches: AccountImportBatch[]
  ): Promise<{
    accountsCreated: number;
    accountsUpdated: number;
    transactionsSaved: number;
    targetAccountIds: string[];
  }> => {
    let accountsCreated = 0;
    let accountsUpdated = 0;
    let transactionsSaved = 0;
    const targetAccountIds: string[] = [];

    // Fetch current accounts snapshot so we never create duplicate party accounts
    const { data: freshAccountsData } = await supabase
      .from('shop_accounts')
      .select('*')
      .eq('shop_id', SHOP_ID);
    const liveAccounts: ShopAccount[] =
      freshAccountsData && (freshAccountsData as ShopAccount[]).length > 0
        ? (freshAccountsData as ShopAccount[])
        : [...accounts];

    recordBalanceCheckpoint('Before Scanner / Ledger Import', 'scanner', liveAccounts, {
      force: true,
    });

    const batchUndoSnapshots = new Map<string, BucketUndoRedoAccountSnapshot>();
    const allBatchTxIds: number[] = [];
    const allBatchTxSnapshots: BucketUndoRedoTxSnapshot[] = [];
    const batchNoticeChanges: BalanceChangeRecord[] = [];

    for (let bIdx = 0; bIdx < batches.length; bIdx++) {
      const batch = batches[bIdx];
      const cleanName = batch.partyName.trim() || 'Customer Ledger';

      // Expand multi-account selection if user checked multiple existing accounts
      const explicitIds = (batch.selectedAccountIds || []).filter((id) =>
        liveAccounts.some((a) => a.id === id)
      );
      let targetAccs: ShopAccount[] = explicitIds
        .map((id) => liveAccounts.find((a) => a.id === id))
        .filter((a): a is ShopAccount => Boolean(a));

      if (targetAccs.length === 0) {
        const exactNameMatch = liveAccounts.find(
          (a) => a.name.trim().toLowerCase() === cleanName.toLowerCase()
        );
        const singleExisting = batch.matchedAccountId
          ? liveAccounts.find((a) => a.id === batch.matchedAccountId)
          : exactNameMatch ||
            (batch.forceCreateNew ? undefined : findMatchingAccount(cleanName, liveAccounts) || undefined);
        if (singleExisting) {
          targetAccs = [singleExisting];
        }
      }

      if (targetAccs.length === 0) {
        const id = `acc_${Date.now()}_${bIdx}`;
        const batchCatLower = (batch.category || '').toLowerCase();
        const suffixedCategory =
          batchCatLower.includes('vyapar khata')
            ? withSpecialKhataSuffix('Vyapar Khata', 'vyapar')
            : batchCatLower.includes('kharcha khata')
            ? withSpecialKhataSuffix('Kharcha Khata', 'kharcha')
            : batchCatLower.includes('mal khata')
            ? withSpecialKhataSuffix('Mal Khata', 'mal')
            : withBucketSuffix(batch.category || 'Udhari', batch.bucket);
        const openingRaw = -Number(batch.openingSignedDr || 0);

        const { data: createdAcc, error: createErr } = await supabase
          .from('shop_accounts')
          .insert({
            id,
            shop_id: SHOP_ID,
            name: cleanName,
            category: suffixedCategory,
            opening: openingRaw,
            balance: openingRaw,
          })
          .select()
          .single();

        if (createErr || !createdAcc) {
          throw new Error(createErr?.message || `Failed to create account ${cleanName}`);
        }
        const created = createdAcc as ShopAccount;
        pendingLocalAccountIdsRef.current.add(created.id);
        liveAccounts.push(created);
        setAccounts((prev) => {
          const next = prev.some((a) => a.id === created.id) ? prev : [...prev, created];
          overwriteLocalAccountsCache(next);
          return next;
        });
        batchUndoSnapshots.set(created.id, {
          accountId: created.id,
          accountName: created.name,
          category: created.category,
          opening: created.opening,
          existedBefore: false,
          existedAfter: true,
          beforeRaw: 0,
          afterRaw: Number(created.balance || 0),
        });
        targetAccs = [created];
        accountsCreated++;
      } else {
        accountsUpdated += targetAccs.length;
      }

      for (const tAcc of targetAccs) {
        if (!targetAccountIds.includes(tAcc.id)) {
          targetAccountIds.push(tAcc.id);
        }
      }

      const isCustomPerAccountMode =
        targetAccs.length > 1 &&
        batch.multiAccountSplitMode === 'custom' &&
        Boolean(batch.perAccountAmounts);
      const splitDivisor =
        targetAccs.length > 1 && batch.multiAccountSplitMode === 'split'
          ? targetAccs.length
          : 1;

      for (const targetAcc of targetAccs) {
        const hasCustomAmt =
          isCustomPerAccountMode &&
          batch.perAccountAmounts?.[targetAcc.id] !== undefined &&
          Number.isFinite(Number(batch.perAccountAmounts?.[targetAcc.id]));
        const customAbs = hasCustomAmt
          ? Math.abs(Math.round(Number(batch.perAccountAmounts?.[targetAcc.id]) * 100) / 100)
          : null;
        if (isCustomPerAccountMode && (customAbs === null || customAbs <= 0)) {
          continue;
        }

        let totalTxRawDelta = 0;
        const baseDateMs = new Map<string, number>();

        const rawTxPayloads =
          customAbs !== null
            ? customAbs > 0
              ? (() => {
                  const baseSigned =
                    batch.statementSignedDr !== null &&
                    batch.statementSignedDr !== undefined &&
                    (Math.abs(batch.statementSignedDr) > 0 || Math.abs(batch.calculatedSignedDr) === 0)
                      ? batch.statementSignedDr
                      : batch.calculatedSignedDr;
                  const isDr = baseSigned >= 0;
                  const rawDelta =
                    batch.perspective === 'bank_statement'
                      ? isDr
                        ? customAbs
                        : -customAbs
                      : isDr
                      ? -customAbs
                      : customAbs;
                  totalTxRawDelta += rawDelta;
                  return [
                    {
                      shop_id: SHOP_ID,
                      from_account_id: targetAcc.id,
                      to_account_id: targetAcc.id,
                      amount: customAbs,
                      fee: 0,
                      note: `[${batch.sourceLabel}] ${targetAcc.name} — Multi-Account Individual Allocation (${formatINR(customAbs)})`,
                      staff,
                      source:
                        rawDelta < 0
                          ? `Direct Debit (${batch.sourceLabel})`
                          : `Direct Add (${batch.sourceLabel})`,
                      created_at: new Date().toISOString(),
                    },
                  ];
                })()
              : []
            : batch.rows
                .filter((r) => Number(r.debit || 0) > 0 || Number(r.credit || 0) > 0)
                .map((r) => {
                  const debit = Math.round(Number(r.debit || 0) / splitDivisor);
                  const credit = Math.round(Number(r.credit || 0) / splitDivisor);
                  const amt = debit > 0 ? debit : credit;
                  const rawDelta =
                    batch.perspective === 'bank_statement' ? debit - credit : credit - debit;
                  totalTxRawDelta += rawDelta;

                  const dayKey = r.date || new Date().toISOString().slice(0, 10);
                  const seq = baseDateMs.get(dayKey) || 0;
                  baseDateMs.set(dayKey, seq + 1);
                  const ts = new Date(`${dayKey}T10:00:00`);
                  ts.setSeconds(ts.getSeconds() + seq);

                  return {
                    shop_id: SHOP_ID,
                    from_account_id: targetAcc.id,
                    to_account_id: targetAcc.id,
                    amount: Math.abs(amt),
                    fee: 0,
                    note: formatMergedEntryNote({
                      sourceLabel: batch.sourceLabel,
                      date: dayKey,
                      particulars: r.particulars,
                      rawText: r.rawText,
                      rowPartyName: r.partyName,
                      targetAccountName: targetAcc.name,
                      utr: r.utr,
                    }),
                    staff,
                    source:
                      rawDelta < 0
                        ? `Direct Debit (${batch.sourceLabel})`
                        : `Direct Add (${batch.sourceLabel})`,
                    created_at: Number.isNaN(ts.getTime()) ? new Date().toISOString() : ts.toISOString(),
                  };
                });

        const startingRaw = Number(targetAcc.balance || 0);
        const baseScannedSigned =
          batch.statementSignedDr !== null &&
          batch.statementSignedDr !== undefined &&
          (Math.abs(batch.statementSignedDr) > 0 || Math.abs(batch.calculatedSignedDr) === 0)
            ? batch.statementSignedDr
            : batch.calculatedSignedDr;
        const scannedSigned =
          customAbs !== null
            ? baseScannedSigned < 0
              ? -customAbs
              : customAbs
            : Math.round(baseScannedSigned / splitDivisor);
        const scannedAbs = Math.abs(scannedSigned);
        const txPayloads = [...rawTxPayloads];

        let targetRaw: number;
        if (batch.balanceAction === 'add' || batch.balanceAction === 'minus' || batch.balanceAction === 'replace') {
          const outcome = computeBalanceActionOutcome({
            account: targetAcc,
            scannedAmountAbs: scannedAbs,
            scannedSignedDr: scannedSigned,
            action: batch.balanceAction,
          });
          targetRaw = outcome.resultingRaw;

          if (batch.balanceAction === 'replace' && rawTxPayloads.length <= 1) {
            txPayloads.length = 0;
            const diffRaw = targetRaw - startingRaw;
            if (Math.abs(diffRaw) > 0.01) {
              txPayloads.push({
                shop_id: SHOP_ID,
                from_account_id: targetAcc.id,
                to_account_id: targetAcc.id,
                amount: Math.abs(Math.round(diffRaw)),
                fee: 0,
                note: `[${batch.sourceLabel}] Update Balance: ${outcome.currentDisplay} → ${outcome.resultingDisplay}`,
                staff,
                source:
                  diffRaw < 0
                    ? `Direct Debit (${batch.sourceLabel} Replace)`
                    : `Direct Add (${batch.sourceLabel} Replace)`,
                created_at: new Date().toISOString(),
              });
            }
          } else {
            const expectedAfterTxRaw = startingRaw + totalTxRawDelta;
            const reconcileDiffRaw = targetRaw - expectedAfterTxRaw;
            if (Math.abs(reconcileDiffRaw) > 1) {
              const actionLabel =
                batch.balanceAction === 'add'
                  ? 'Add Adjust'
                  : batch.balanceAction === 'minus'
                  ? 'Minus Adjust'
                  : 'Statement Match Reconcile';
              txPayloads.push({
                shop_id: SHOP_ID,
                from_account_id: targetAcc.id,
                to_account_id: targetAcc.id,
                amount: Math.abs(Math.round(reconcileDiffRaw)),
                fee: 0,
                note: `[${batch.sourceLabel}] ${actionLabel} → Final ${outcome.resultingDisplay}`,
                staff,
                source:
                  reconcileDiffRaw < 0
                    ? `Direct Debit (${batch.sourceLabel} ${actionLabel})`
                    : `Direct Add (${batch.sourceLabel} ${actionLabel})`,
                created_at: new Date().toISOString(),
              });
            }
          }
        } else {
          targetRaw = -Number(scannedSigned);
          const expectedAfterTxRaw = startingRaw + totalTxRawDelta;
          const reconcileDiffRaw = targetRaw - expectedAfterTxRaw;
          if (Math.abs(reconcileDiffRaw) > 1) {
            txPayloads.push({
              shop_id: SHOP_ID,
              from_account_id: targetAcc.id,
              to_account_id: targetAcc.id,
              amount: Math.abs(Math.round(reconcileDiffRaw)),
              fee: 0,
              note: `[${batch.sourceLabel}] Khatabook Statement Balance Match Reconciliation (${formatINR(
                Math.abs(scannedSigned)
              )} ${scannedSigned >= 0 ? 'Dr.' : 'Cr.'})`,
              staff,
              source:
                reconcileDiffRaw < 0
                  ? `Direct Debit (${batch.sourceLabel} Reconcile)`
                  : `Direct Add (${batch.sourceLabel} Reconcile)`,
              created_at: new Date().toISOString(),
            });
          }
        }

        const currentBucket = getAccountBucket(targetAcc);
        const shouldSyncBucketCategory =
          getSpecialKhataKind(targetAcc) === null &&
          Boolean(batch.bucket) &&
          currentBucket !== batch.bucket;
        const nextCategory = shouldSyncBucketCategory
          ? withBucketSuffix(getBaseCategory(targetAcc.category) || batch.category || 'Account', batch.bucket)
          : targetAcc.category;

        const { data: updatedAcc, error: balErr } = await supabase
          .from('shop_accounts')
          .update(
            shouldSyncBucketCategory
              ? { balance: targetRaw, category: nextCategory }
              : { balance: targetRaw }
          )
          .eq('id', targetAcc.id)
          .eq('shop_id', SHOP_ID)
          .select()
          .single();

        if (balErr) throw new Error(balErr.message);
        if (updatedAcc) {
          const freshAccObj = updatedAcc as ShopAccount;
          targetAcc.balance = targetRaw;
          targetAcc.category = freshAccObj.category;
          setAccounts((prev) => {
            const next = prev.map((a) => (a.id === targetAcc.id ? freshAccObj : a));
            overwriteLocalAccountsCache(next, 'cloud');
            return next;
          });
          if (getAccountBucket(freshAccObj) === 'bucket1' && targetRaw < -0.01) {
            learnGreenDebitAccounts([freshAccObj]);
          }
          const existingSnap = batchUndoSnapshots.get(targetAcc.id);
          if (existingSnap) {
            existingSnap.afterRaw = targetRaw;
          } else {
            batchUndoSnapshots.set(targetAcc.id, {
              accountId: targetAcc.id,
              accountName: targetAcc.name,
              category: freshAccObj.category,
              opening: targetAcc.opening,
              existedBefore: true,
              existedAfter: true,
              beforeRaw: startingRaw,
              afterRaw: targetRaw,
            });
          }
          if (Math.abs(targetRaw - startingRaw) >= 0.01) {
            batchNoticeChanges.push({
              accountId: targetAcc.id,
              accountName: targetAcc.name,
              beforeRaw: startingRaw,
              afterRaw: targetRaw,
              beforeLabel: formatRawBalance(startingRaw),
              afterLabel: formatRawBalance(targetRaw),
            });
          }
        }

        const insertedAll: ShopTransaction[] = [];
        for (let i = 0; i < txPayloads.length; i += 100) {
          const chunk = txPayloads.slice(i, i + 100);
          const { data: insChunk, error: insErr } = await supabase
            .from('shop_transactions')
            .insert(chunk)
            .select();
          if (insErr) throw new Error(insErr.message);
          if (insChunk) insertedAll.push(...(insChunk as ShopTransaction[]));
        }

        for (const txRow of insertedAll) {
          allBatchTxIds.push(txRow.id);
          allBatchTxSnapshots.push({
            from_account_id: txRow.from_account_id,
            to_account_id: txRow.to_account_id,
            amount: txRow.amount,
            fee: txRow.fee,
            note: txRow.note,
            staff: txRow.staff,
            source: txRow.source,
            created_at: txRow.created_at,
          });
        }

        transactionsSaved += insertedAll.length;
        if (insertedAll.length > 0) {
          setTransactions((prev) => {
            const existingIds = new Set(prev.map((t) => t.id));
            const fresh = insertedAll.filter((t) => !existingIds.has(t.id)).reverse();
            const nextTxs = [...fresh, ...prev];
            overwriteLocalTransactionsCache(nextTxs);
            return nextTxs;
          });
        }
      }
    }

    const finalSnaps = Array.from(batchUndoSnapshots.values());
    const batchLabel =
      batches.length === 1
        ? `Import: ${batches[0].partyName}`
        : `Rozamel / Scan Batch (${batches.length} Accounts)`;
    overwriteLocalAccountsCache(liveAccounts, 'cloud');
    saveAccountsBackupSnapshot(liveAccounts, batchLabel);
    recordBalanceCheckpoint(`After ${batchLabel}`, 'scanner', liveAccounts, {
      force: true,
    });
    setSyncSource('cloud_synced');
    setCloudAccountCount(liveAccounts.length);
    setLastSyncedAt(new Date().toISOString());

    if (finalSnaps.length > 0 || allBatchTxIds.length > 0) {
      if (batchNoticeChanges.length > 0) {
        publishBalanceUpdate(batchLabel, batchNoticeChanges, allBatchTxIds);
      }
      pushUndoRedoAction({
        label: batchLabel,
        buckets: deriveBucketsFromChanges(finalSnaps),
        isBatchImport: true,
        sourceLabel: batches[0]?.sourceLabel || 'Batch Import',
        accountChanges: finalSnaps,
        txIds: allBatchTxIds,
        txSnapshots: allBatchTxSnapshots,
      });
    }

    return { accountsCreated, accountsUpdated, transactionsSaved, targetAccountIds };
  };

  const handleMergeExtraShopAccountsToSingleTarget = async (params: {
    targetAccountId: string;
    extraAccountIds: string[];
    combineBalances?: boolean;
  }): Promise<{ movedTransactions: number; deletedAccounts: number }> => {
    const cleanExtraIds = Array.from(
      new Set(
        (params.extraAccountIds || []).filter((id) => Boolean(id) && id !== params.targetAccountId)
      )
    );
    if (!params.targetAccountId || cleanExtraIds.length === 0) {
      return { movedTransactions: 0, deletedAccounts: 0 };
    }

    const { data: freshAccountsData } = await supabase
      .from('shop_accounts')
      .select('*')
      .eq('shop_id', SHOP_ID);
    const liveAccounts: ShopAccount[] = (freshAccountsData as ShopAccount[]) || [...accounts];

    recordBalanceCheckpoint('Before Single-Account Merge', 'merge', liveAccounts, {
      force: true,
    });

    const targetAcc =
      liveAccounts.find((a) => a.id === params.targetAccountId) ||
      accounts.find((a) => a.id === params.targetAccountId);
    if (!targetAcc) {
      throw new Error('Selected target account could not be found in Supabase.');
    }

    const extraSet = new Set(cleanExtraIds);
    const extraAccMap = new Map<string, ShopAccount>();
    for (const acc of liveAccounts) {
      if (extraSet.has(acc.id)) extraAccMap.set(acc.id, acc);
    }
    for (const acc of accounts) {
      if (extraSet.has(acc.id) && !extraAccMap.has(acc.id)) extraAccMap.set(acc.id, acc);
    }

    // Re-point all shop_transactions from extra accounts into the single target account, preserving exact amounts & origin party
    const extraFilterList = Array.from(extraSet).join(',');
    const { data: affectedRows, error: fetchTxErr } = await supabase
      .from('shop_transactions')
      .select('*')
      .eq('shop_id', SHOP_ID)
      .or(`from_account_id.in.(${extraFilterList}),to_account_id.in.(${extraFilterList})`);

    if (fetchTxErr) throw new Error(fetchTxErr.message);

    const updatedTxMap = new Map<number, ShopTransaction>();
    for (const tx of (affectedRows || []) as ShopTransaction[]) {
      const fromExtra = extraSet.has(tx.from_account_id) ? extraAccMap.get(tx.from_account_id) : null;
      const toExtra = extraSet.has(tx.to_account_id) ? extraAccMap.get(tx.to_account_id) : null;
      const nextFrom = extraSet.has(tx.from_account_id) ? targetAcc.id : tx.from_account_id;
      const nextTo = extraSet.has(tx.to_account_id) ? targetAcc.id : tx.to_account_id;
      const originNames = Array.from(
        new Set([fromExtra?.name, toExtra?.name].filter((n): n is string => Boolean(n)))
      );
      const originLabel = originNames.join(' / ');
      const nextNote =
        originLabel && !(tx.note || '').toLowerCase().includes(originLabel.toLowerCase())
          ? `[Merged from: ${originLabel}] ${tx.note || ''}`.trim()
          : tx.note;

      const { data: updatedTx, error: updTxErr } = await supabase
        .from('shop_transactions')
        .update({
          from_account_id: nextFrom,
          to_account_id: nextTo,
          note: nextNote,
        })
        .eq('id', tx.id)
        .eq('shop_id', SHOP_ID)
        .select()
        .single();
      if (updTxErr) throw new Error(updTxErr.message);
      if (updatedTx) {
        updatedTxMap.set(tx.id, updatedTx as ShopTransaction);
      }
    }

    if (updatedTxMap.size > 0) {
      setTransactions((prev) =>
        prev.map((t) => updatedTxMap.get(t.id) || t)
      );
    }

    // Optionally combine existing balances of deleted extra accounts into target account
    if (params.combineBalances) {
      const extraBalanceSum = Array.from(extraAccMap.values()).reduce(
        (sum, acc) => sum + Number(acc.balance || 0),
        0
      );
      if (Math.abs(extraBalanceSum) >= 0.01) {
        await applyAccountDelta(targetAcc.id, extraBalanceSum);
      }
    }

    // Delete the extra accounts cleanly in Supabase and local state/cache
    const idsToDelete = Array.from(extraSet);
    const { error: delErr } = await supabase
      .from('shop_accounts')
      .delete()
      .eq('shop_id', SHOP_ID)
      .in('id', idsToDelete);
    if (delErr) throw new Error(delErr.message);

    for (const id of idsToDelete) {
      deletedAccountIdsRef.current.add(id);
    }
    setAccounts((prev) => {
      const next = prev.filter((a) => !extraSet.has(a.id));
      overwriteLocalAccountsCache(next);
      return next;
    });

    return {
      movedTransactions: updatedTxMap.size,
      deletedAccounts: idsToDelete.length,
    };
  };

  const handleLogZeroImpactVerify = async (
    cashAccount: ShopAccount,
    verifiedAmount: number,
    systemAmount: number,
    breakdownText: string
  ) => {
    const diff = verifiedAmount - systemAmount;
    const diffText =
      diff === 0
        ? 'Matched: ₹0'
        : diff < 0
        ? `Cash Short (Kam Hai): -${formatINR(Math.abs(diff))}`
        : `Cash Excess (Zyada Hai): +${formatINR(diff)}`;

    const { data, error } = await supabase
      .from('shop_transactions')
      .insert({
        shop_id: SHOP_ID,
        from_account_id: cashAccount.id,
        to_account_id: cashAccount.id,
        amount: verifiedAmount,
        fee: 0,
        note: `DEBIT (Dr.) Closing Cash Verified: ${formatINR(verifiedAmount)} Dr. | System Galla: ${formatINR(
          systemAmount
        )} Dr. | ${diffText} | Notes: ${breakdownText}`,
        staff,
        source: 'DEBIT (Dr.) — Physical Cash-in-Hand Closing',
      })
      .select()
      .single();

    if (error) throw new Error(error.message);
    if (data) setTransactions((prev) => [data as ShopTransaction, ...prev]);
  };

  const handleAdjustCashGallaClosing = async (
    cashAccount: ShopAccount,
    verifiedAmount: number,
    systemAmount: number,
    breakdownText: string
  ) => {
    recordBalanceCheckpoint('Before Cash Galla Closing Adjust', 'closing', accountsRef.current, {
      force: true,
    });
    const targetRaw = -Math.abs(verifiedAmount);
    const rawDelta = targetRaw - Number(cashAccount.balance || 0);
    if (rawDelta !== 0) {
      const change = await applyAccountDelta(cashAccount.id, rawDelta);
      publishBalanceUpdate('Night Closing Cash Galla Adjust', [change]);
    }

    const diff = verifiedAmount - systemAmount;
    const diffText =
      diff === 0
        ? 'Matched: ₹0'
        : diff < 0
        ? `Cash Short (Kam Hai): -${formatINR(Math.abs(diff))}`
        : `Cash Excess (Zyada Hai): +${formatINR(diff)}`;

    const { data, error } = await supabase
      .from('shop_transactions')
      .insert({
        shop_id: SHOP_ID,
        from_account_id: cashAccount.id,
        to_account_id: cashAccount.id,
        amount: verifiedAmount,
        fee: 0,
        note: `DEBIT (Dr.) Closing Cash Adjusted: ${formatINR(verifiedAmount)} Dr. (Prev ${formatINR(
          systemAmount
        )} Dr., Diff ${diffText}) | Physical Cash-in-Hand Closing | Notes: ${breakdownText}`,
        staff,
        source: 'DEBIT (Dr.) — Physical Cash-in-Hand Closing Adjust',
      })
      .select()
      .single();

    if (error) throw new Error(error.message);
    if (data) setTransactions((prev) => [data as ShopTransaction, ...prev]);
  };

  const handlePostEveningDiffToVyaparPhotocopy = async (payload: {
    amount: number;
    calculatedDiff: number;
    registerTotalEntered: number | null;
    reason: string;
  }) => {
    const amt = Math.abs(Number(payload.amount || 0));
    if (!amt || amt <= 0) throw new Error('Please enter a valid positive amount.');

    recordBalanceCheckpoint('Before Evening Register Vyapar Entry', 'closing', accountsRef.current, {
      force: true,
    });

    const { account: photocopyAcc, createdNow } = await ensureOrFindVyaparAccount(
      undefined,
      'photocopy_other'
    );
    const change = await applyAccountDelta(photocopyAcc.id, -amt);

    const calcDiffText =
      payload.calculatedDiff !== 0
        ? `Calc Diff: ${formatINR(payload.calculatedDiff, true)}`
        : 'Manual Tally';
    const regText =
      payload.registerTotalEntered !== null
        ? `, Register Total: ${formatINR(payload.registerTotalEntered)}`
        : '';

    const noteText = `[Direct Debit] [SingleDir:Dr] ${
      payload.reason || 'Photocopy & Other Evening Difference'
    } | ${calcDiffText}${regText}`;
    const sourceText = 'Vyapar: Photocopy & Other (Evening Register Tally)';

    const { data: txData, error } = await supabase
      .from('shop_transactions')
      .insert({
        shop_id: SHOP_ID,
        from_account_id: photocopyAcc.id,
        to_account_id: photocopyAcc.id,
        amount: amt,
        fee: 0,
        note: noteText,
        staff,
        source: sourceText,
      })
      .select()
      .single();

    if (error) throw new Error(error.message);
    if (txData) {
      setTransactions((prev) =>
        prev.some((t) => t.id === (txData as ShopTransaction).id)
          ? prev
          : [txData as ShopTransaction, ...prev]
      );
    }

    publishBalanceUpdate(
      'Vyapar: Photocopy & Other (+24×7 Assets)',
      [change],
      txData ? [(txData as ShopTransaction).id] : undefined
    );

    pushUndoRedoAction({
      label: `Evening Diff → ${photocopyAcc.name} (+${formatINR(amt)} Dr.)`,
      buckets: ['bucket1'],
      accountChanges: [
        {
          accountId: photocopyAcc.id,
          accountName: photocopyAcc.name,
          category: photocopyAcc.category,
          opening: photocopyAcc.opening,
          existedBefore: !createdNow,
          existedAfter: true,
          beforeRaw: change.beforeRaw,
          afterRaw: change.afterRaw,
        },
      ],
      txIds: txData ? [(txData as ShopTransaction).id] : [],
      txSnapshots: txData
        ? [
            {
              from_account_id: photocopyAcc.id,
              to_account_id: photocopyAcc.id,
              amount: amt,
              fee: 0,
              note: (txData as ShopTransaction).note,
              staff,
              source: (txData as ShopTransaction).source,
              created_at: (txData as ShopTransaction).created_at,
            },
          ]
        : [],
    });

    showToast(
      `✅ Added ${formatINR(amt)} to Vyapar: Photocopy & Other (Auto-added to 24×7 Assets)`
    );
  };

  const handleRestoreBalanceCheckpoint = async (
    checkpoint: BalanceHistoryCheckpoint,
    targetAccountIds: string[]
  ) => {
    const targetSet = new Set(targetAccountIds);
    if (targetSet.size === 0) return;
    setRestoringCheckpoint(true);
    try {
      const { data: freshAccountsData } = await supabase
        .from('shop_accounts')
        .select('*')
        .eq('shop_id', SHOP_ID);
      const liveAccounts: ShopAccount[] =
        (freshAccountsData as ShopAccount[]) || [...accountsRef.current];

      recordBalanceCheckpoint('Before Balance Restore', 'restore', liveAccounts, {
        force: true,
      });

      const liveMap = new Map(liveAccounts.map((a) => [a.id, a]));
      const dateStr = formatCheckpointDate(checkpoint.dateKey);
      const timeStr = formatCheckpointTime(checkpoint.createdAt);
      const changes: BalanceChangeRecord[] = [];
      const undoSnapshots: BucketUndoRedoAccountSnapshot[] = [];
      const txPayloads: Array<{
        shop_id: string;
        from_account_id: string;
        to_account_id: string;
        amount: number;
        fee: number;
        note: string;
        staff: string;
        source: string;
      }> = [];

      for (const snap of checkpoint.accountBalances) {
        if (!targetSet.has(snap.id)) continue;
        const liveAcc = liveMap.get(snap.id);

        if (!liveAcc) {
          // Re-create missing account safely in Supabase without touching Khatabook
          const targetRaw = Number(snap.balance || 0);
          const { data: recreated, error: recErr } = await supabase
            .from('shop_accounts')
            .insert({
              id: snap.id,
              shop_id: SHOP_ID,
              name: snap.name,
              category: snap.category || 'Udhari',
              opening: targetRaw,
              balance: targetRaw,
            })
            .select()
            .single();
          if (recErr) throw new Error(recErr.message);
          const accObj: ShopAccount = (recreated as ShopAccount) || {
            id: snap.id,
            shop_id: SHOP_ID,
            name: snap.name,
            category: snap.category || 'Udhari',
            opening: targetRaw,
            balance: targetRaw,
          };
          deletedAccountIdsRef.current.delete(accObj.id);
          knownRemoteAccountIdsRef.current.add(accObj.id);
          pendingLocalAccountIdsRef.current.add(accObj.id);
          setAccounts((prev) => {
            const next = prev.some((a) => a.id === accObj.id) ? prev : [...prev, accObj];
            overwriteLocalAccountsCache(next);
            return next;
          });
          const change: BalanceChangeRecord = {
            accountId: accObj.id,
            accountName: accObj.name,
            beforeRaw: 0,
            afterRaw: targetRaw,
            beforeLabel: 'Missing',
            afterLabel: formatRawBalance(targetRaw),
          };
          changes.push(change);
          undoSnapshots.push({
            accountId: accObj.id,
            accountName: accObj.name,
            category: accObj.category,
            opening: accObj.opening,
            existedBefore: false,
            existedAfter: true,
            beforeRaw: 0,
            afterRaw: targetRaw,
          });
          txPayloads.push({
            shop_id: SHOP_ID,
            from_account_id: accObj.id,
            to_account_id: accObj.id,
            amount: Math.abs(Math.round(targetRaw)),
            fee: 0,
            note: `[Recover Missing Account → ${dateStr} ${timeStr}] ${accObj.name} restored (${formatRawBalance(targetRaw)})`,
            staff,
            source: targetRaw < 0 ? 'Direct Debit (Account Recover)' : 'Direct Add (Account Recover)',
          });
          continue;
        }

        const beforeRaw = Number(liveAcc.balance || 0);
        const targetRaw = Number(snap.balance || 0);
        const rawDelta = targetRaw - beforeRaw;
        if (Math.abs(rawDelta) < 0.01) continue;

        const change = await applyAccountDelta(liveAcc.id, rawDelta);
        changes.push(change);
        undoSnapshots.push({
          accountId: liveAcc.id,
          accountName: liveAcc.name,
          category: liveAcc.category,
          opening: liveAcc.opening,
          existedBefore: true,
          existedAfter: true,
          beforeRaw,
          afterRaw: targetRaw,
        });

        txPayloads.push({
          shop_id: SHOP_ID,
          from_account_id: liveAcc.id,
          to_account_id: liveAcc.id,
          amount: Math.abs(Math.round(rawDelta)),
          fee: 0,
          note: `[Balance Restore → ${dateStr} ${timeStr}] ${liveAcc.name}: ${change.beforeLabel} → ${change.afterLabel} (Ref: ${checkpoint.actionLabel})`,
          staff,
          source:
            rawDelta < 0
              ? 'Direct Debit (Balance Restore)'
              : 'Direct Add (Balance Restore)',
        });
      }

      if (changes.length === 0) {
        showToast('Selected accounts pehle se is Date & Time balance par hain.');
        return;
      }

      let restoredTxIds: number[] = [];
      let restoredTxSnaps: BucketUndoRedoTxSnapshot[] = [];
      if (txPayloads.length > 0) {
        const { data: insertedTxs, error: txErr } = await supabase
          .from('shop_transactions')
          .insert(txPayloads)
          .select();
        if (txErr) throw new Error(txErr.message);
        if (insertedTxs && insertedTxs.length > 0) {
          restoredTxIds = (insertedTxs as ShopTransaction[]).map((t) => t.id);
          restoredTxSnaps = (insertedTxs as ShopTransaction[]).map((t) => ({
            from_account_id: t.from_account_id,
            to_account_id: t.to_account_id,
            amount: t.amount,
            fee: t.fee,
            note: t.note,
            staff: t.staff,
            source: t.source,
            created_at: t.created_at,
          }));
          setTransactions((prev) => {
            const existingIds = new Set(prev.map((t) => t.id));
            const fresh = (insertedTxs as ShopTransaction[])
              .filter((t) => !existingIds.has(t.id))
              .reverse();
            return [...fresh, ...prev];
          });
        }
      }

      publishBalanceUpdate(
        `Restored to ${dateStr} · ${timeStr}`,
        changes,
        restoredTxIds
      );
      pushUndoRedoAction({
        label: `Restored to ${dateStr} · ${timeStr}`,
        buckets: deriveBucketsFromChanges(undoSnapshots),
        accountChanges: undoSnapshots,
        txIds: restoredTxIds,
        txSnapshots: restoredTxSnaps,
      });
      setBalanceHistoryModalOpen(false);
    } finally {
      setRestoringCheckpoint(false);
    }
  };

  const handleRecoverMissingAccounts = async (items: RecoverableMissingAccount[]) => {
    if (items.length === 0) return;
    setRestoringCheckpoint(true);
    try {
      recordBalanceCheckpoint('Before Missing Account Recovery', 'restore', accountsRef.current, {
        force: true,
      });
      const changes: BalanceChangeRecord[] = [];
      const undoSnapshots: BucketUndoRedoAccountSnapshot[] = [];
      for (const item of items) {
        const recoveredBal = Number(item.suggestedBalance || 0);
        const { data: created, error } = await supabase
          .from('shop_accounts')
          .insert({
            id: item.id,
            shop_id: SHOP_ID,
            name: item.name,
            category: item.category,
            opening: recoveredBal,
            balance: recoveredBal,
          })
          .select()
          .single();
        if (error) throw new Error(error.message);
        const accObj = (created as ShopAccount) || {
          id: item.id,
          shop_id: SHOP_ID,
          name: item.name,
          category: item.category,
          opening: recoveredBal,
          balance: recoveredBal,
        };
        deletedAccountIdsRef.current.delete(accObj.id);
        knownRemoteAccountIdsRef.current.add(accObj.id);
        pendingLocalAccountIdsRef.current.add(accObj.id);
        setAccounts((prev) => {
          const next = prev.some((a) => a.id === accObj.id) ? prev : [...prev, accObj];
          overwriteLocalAccountsCache(next);
          return next;
        });
        changes.push({
          accountId: accObj.id,
          accountName: accObj.name,
          beforeRaw: 0,
          afterRaw: recoveredBal,
          beforeLabel: 'Missing',
          afterLabel: formatRawBalance(recoveredBal),
        });
        undoSnapshots.push({
          accountId: accObj.id,
          accountName: accObj.name,
          category: accObj.category,
          opening: accObj.opening,
          existedBefore: false,
          existedAfter: true,
          beforeRaw: 0,
          afterRaw: recoveredBal,
        });
      }
      if (changes.length > 0) {
        publishBalanceUpdate(`Recovered ${changes.length} Missing Account(s)`, changes);
        pushUndoRedoAction({
          label: `Recovered ${changes.length} Missing Account(s)`,
          buckets: deriveBucketsFromChanges(undoSnapshots),
          accountChanges: undoSnapshots,
          txIds: [],
          txSnapshots: [],
        });
      }
    } finally {
      setRestoringCheckpoint(false);
    }
  };

  const executePendingUndoRedo = async () => {
    if (!pendingUndoRedo) return;
    setUndoRedoLoading(true);
    setDbError('');
    const { direction, action } = pendingUndoRedo;
    const isUndo = direction === 'undo';

    try {
      recordBalanceCheckpoint(
        `Before ${isUndo ? 'Undo' : 'Redo'}: ${action.label}`,
        'undo',
        accountsRef.current,
        { force: true }
      );

      const liveChanges: BalanceChangeRecord[] = [];
      for (const ch of action.accountChanges) {
        if (isUndo) {
          if (!ch.existedBefore && ch.existedAfter) {
            const { error } = await supabase
              .from('shop_accounts')
              .delete()
              .eq('id', ch.accountId)
              .eq('shop_id', SHOP_ID);
            if (error) throw new Error(error.message);
            deletedAccountIdsRef.current.add(ch.accountId);
            pendingLocalAccountIdsRef.current.delete(ch.accountId);
            accountsRef.current = accountsRef.current.filter((a) => a.id !== ch.accountId);
            setAccounts((prev) => {
              const next = prev.filter((a) => a.id !== ch.accountId);
              overwriteLocalAccountsCache(next);
              return next;
            });
            liveChanges.push({
              accountId: ch.accountId,
              accountName: ch.accountName,
              beforeRaw: ch.afterRaw,
              afterRaw: 0,
              beforeLabel: formatRawBalance(ch.afterRaw),
              afterLabel: 'Removed',
            });
          } else if (ch.existedBefore && !ch.existedAfter) {
            const { data, error } = await supabase
              .from('shop_accounts')
              .insert({
                id: ch.accountId,
                shop_id: SHOP_ID,
                name: ch.accountName,
                category: ch.category,
                opening: ch.opening,
                balance: ch.beforeRaw,
              })
              .select()
              .single();
            if (error) throw new Error(error.message);
            deletedAccountIdsRef.current.delete(ch.accountId);
            if (data) {
              const restored = data as ShopAccount;
              setAccounts((prev) => {
                const next = prev.some((a) => a.id === restored.id) ? prev : [...prev, restored];
                overwriteLocalAccountsCache(next);
                return next;
              });
            }
            liveChanges.push({
              accountId: ch.accountId,
              accountName: ch.accountName,
              beforeRaw: 0,
              afterRaw: ch.beforeRaw,
              beforeLabel: 'Removed',
              afterLabel: formatRawBalance(ch.beforeRaw),
            });
          } else {
            const { data, error } = await supabase
              .from('shop_accounts')
              .update({ balance: ch.beforeRaw })
              .eq('id', ch.accountId)
              .eq('shop_id', SHOP_ID)
              .select()
              .single();
            if (error) throw new Error(error.message);
            if (data) {
              const restoredAcc: ShopAccount = {
                ...(data as ShopAccount),
                balance: Number((data as ShopAccount).balance ?? ch.beforeRaw),
              };
              accountsRef.current = accountsRef.current.map((a) =>
                a.id === ch.accountId ? restoredAcc : a
              );
              setAccounts((prev) => {
                const next = prev.map((a) => (a.id === ch.accountId ? restoredAcc : a));
                overwriteLocalAccountsCache(next, 'cloud');
                return next;
              });
            }
            liveChanges.push({
              accountId: ch.accountId,
              accountName: ch.accountName,
              beforeRaw: ch.afterRaw,
              afterRaw: ch.beforeRaw,
              beforeLabel: formatRawBalance(ch.afterRaw),
              afterLabel: formatRawBalance(ch.beforeRaw),
            });
          }
        } else {
          // REDO
          if (!ch.existedBefore && ch.existedAfter) {
            const { data, error } = await supabase
              .from('shop_accounts')
              .insert({
                id: ch.accountId,
                shop_id: SHOP_ID,
                name: ch.accountName,
                category: ch.category,
                opening: ch.opening,
                balance: ch.afterRaw,
              })
              .select()
              .single();
            if (error) throw new Error(error.message);
            deletedAccountIdsRef.current.delete(ch.accountId);
            pendingLocalAccountIdsRef.current.add(ch.accountId);
            if (data) {
              const recreated = data as ShopAccount;
              setAccounts((prev) => {
                const next = prev.some((a) => a.id === recreated.id) ? prev : [...prev, recreated];
                overwriteLocalAccountsCache(next);
                return next;
              });
            }
            liveChanges.push({
              accountId: ch.accountId,
              accountName: ch.accountName,
              beforeRaw: 0,
              afterRaw: ch.afterRaw,
              beforeLabel: 'Removed',
              afterLabel: formatRawBalance(ch.afterRaw),
            });
          } else if (ch.existedBefore && !ch.existedAfter) {
            const { error } = await supabase
              .from('shop_accounts')
              .delete()
              .eq('id', ch.accountId)
              .eq('shop_id', SHOP_ID);
            if (error) throw new Error(error.message);
            deletedAccountIdsRef.current.add(ch.accountId);
            setAccounts((prev) => {
              const next = prev.filter((a) => a.id !== ch.accountId);
              overwriteLocalAccountsCache(next);
              return next;
            });
            liveChanges.push({
              accountId: ch.accountId,
              accountName: ch.accountName,
              beforeRaw: ch.beforeRaw,
              afterRaw: 0,
              beforeLabel: formatRawBalance(ch.beforeRaw),
              afterLabel: 'Removed',
            });
          } else {
            const { data, error } = await supabase
              .from('shop_accounts')
              .update({ balance: ch.afterRaw })
              .eq('id', ch.accountId)
              .eq('shop_id', SHOP_ID)
              .select()
              .single();
            if (error) throw new Error(error.message);
            if (data) {
              const redoneAcc: ShopAccount = {
                ...(data as ShopAccount),
                balance: Number((data as ShopAccount).balance ?? ch.afterRaw),
              };
              accountsRef.current = accountsRef.current.map((a) =>
                a.id === ch.accountId ? redoneAcc : a
              );
              setAccounts((prev) => {
                const next = prev.map((a) => (a.id === ch.accountId ? redoneAcc : a));
                overwriteLocalAccountsCache(next, 'cloud');
                return next;
              });
            }
            liveChanges.push({
              accountId: ch.accountId,
              accountName: ch.accountName,
              beforeRaw: ch.beforeRaw,
              afterRaw: ch.afterRaw,
              beforeLabel: formatRawBalance(ch.beforeRaw),
              afterLabel: formatRawBalance(ch.afterRaw),
            });
          }
        }
      }

      let nextAction = action;
      if (isUndo) {
        if (action.txIds.length > 0) {
          for (let i = 0; i < action.txIds.length; i += 100) {
            const chunk = action.txIds.slice(i, i + 100);
            const { error } = await supabase
              .from('shop_transactions')
              .delete()
              .in('id', chunk)
              .eq('shop_id', SHOP_ID);
            if (error) throw new Error(error.message);
            for (const id of chunk) deletedTxIdsRef.current.add(id);
          }
          const idSet = new Set(action.txIds);
          setTransactions((prev) => {
            const nextTxs = prev.filter((t) => !idSet.has(t.id));
            overwriteLocalTransactionsCache(nextTxs);
            return nextTxs;
          });
          const undoneRegEntries = customerRegisterEntries.filter(
            (e) => e.txId && idSet.has(e.txId)
          );
          if (undoneRegEntries.length > 0) {
            const undoneIds = undoneRegEntries.map((e) => e.id);
            for (const uid of undoneIds) deletedCustomerRegisterIdsRef.current.add(uid);
            markDeletedCustomerRegisterIds(undoneIds);
              setCustomerRegisterEntries((prev) => {
              const next = prev.filter((e) => !(e.txId && idSet.has(e.txId)));
              saveLocalCustomerRegister(next);
              return next;
            });
            for (const re of undoneRegEntries) {
              deleteCustomerRegisterEntryFromSupabase(re).catch(() => {});
            }
          }
        }
        if (action.emiPaymentUndo) {
          const emiSnap = action.emiPaymentUndo;
          const rolledBackEmis = monthlyEmisRef.current.map((e) =>
            e.id === emiSnap.scheduleId
              ? {
                  ...e,
                  dueDate: emiSnap.prevDueDate,
                  paidInstallments: emiSnap.prevPaidInstallments,
                  lastPaidAt: emiSnap.prevLastPaidAt,
                  lastPaidFromAccountId: emiSnap.prevLastPaidFromAccountId,
                  updatedAt: new Date().toISOString(),
                }
              : e
          );
          monthlyEmisRef.current = rolledBackEmis;
          setMonthlyEmis(rolledBackEmis);
          saveLocalMonthlyEmis(rolledBackEmis);
          syncMonthlyEmisToSupabase(rolledBackEmis).catch(() => {});
        }
        if (action.emiBatchUndo) {
          const addedIdSet = new Set(action.emiBatchUndo.addedSchedules.map((s) => s.id));
          for (const sid of addedIdSet) deletedEmiIdsRef.current.add(sid);
          const rolledBackEmis = monthlyEmisRef.current.filter((e) => !addedIdSet.has(e.id));
          monthlyEmisRef.current = rolledBackEmis;
          setMonthlyEmis(rolledBackEmis);
          saveLocalMonthlyEmis(rolledBackEmis);
          syncMonthlyEmisToSupabase(rolledBackEmis).catch(() => {});

          if (action.emiBatchUndo.prevMobiles) {
            const nextMob = { ...accountMobiles };
            for (const [k, prevVal] of Object.entries(action.emiBatchUndo.prevMobiles)) {
              if (prevVal === undefined) delete nextMob[k];
              else nextMob[k] = prevVal;
            }
            setAccountMobiles(nextMob);
            saveLocalAccountMobiles(nextMob);
            syncAccountMobilesToSupabase(nextMob).catch(() => {});
          }
        }
        if (action.udhariBatchUndo) {
          const nextRem = { ...udhariRemindersRef.current };
          for (const [k, prevVal] of Object.entries(action.udhariBatchUndo.prevReminders)) {
            if (prevVal === undefined) delete nextRem[k];
            else nextRem[k] = prevVal;
          }
          udhariRemindersRef.current = nextRem;
          setUdhariReminders(nextRem);
          saveLocalUdhariReminders(nextRem);
          syncUdhariRemindersToSupabase(nextRem).catch(() => {});

          const nextMob = { ...accountMobiles };
          for (const [k, prevVal] of Object.entries(action.udhariBatchUndo.prevMobiles)) {
            if (prevVal === undefined) delete nextMob[k];
            else nextMob[k] = prevVal;
          }
          setAccountMobiles(nextMob);
          saveLocalAccountMobiles(nextMob);
          syncAccountMobilesToSupabase(nextMob).catch(() => {});
        }
        setUndoStack((prev) => prev.filter((a) => a.id !== action.id));
        setRedoStack((prev) => [action, ...prev].slice(0, 25));
      } else {
        const newTxIds: number[] = [];
        if (action.txSnapshots.length > 0) {
          const payloads = action.txSnapshots.map((s) => ({
            shop_id: SHOP_ID,
            from_account_id: s.from_account_id,
            to_account_id: s.to_account_id,
            amount: s.amount,
            fee: s.fee,
            note: s.note,
            staff: s.staff,
            source: s.source,
            created_at: s.created_at || new Date().toISOString(),
          }));
          const insertedAll: ShopTransaction[] = [];
          for (let i = 0; i < payloads.length; i += 100) {
            const chunk = payloads.slice(i, i + 100);
            const { data: insChunk, error } = await supabase
              .from('shop_transactions')
              .insert(chunk)
              .select();
            if (error) throw new Error(error.message);
            if (insChunk) insertedAll.push(...(insChunk as ShopTransaction[]));
          }
          for (const t of insertedAll) newTxIds.push(t.id);
          if (insertedAll.length > 0) {
            setTransactions((prev) => {
              const existingIds = new Set(prev.map((t) => t.id));
              const fresh = insertedAll.filter((t) => !existingIds.has(t.id)).reverse();
              const nextTxs = [...fresh, ...prev];
              overwriteLocalTransactionsCache(nextTxs);
              return nextTxs;
            });
          }
        }
        if (action.emiPaymentUndo) {
          const emiSnap = action.emiPaymentUndo;
          const reappliedEmis = monthlyEmisRef.current.map((e) =>
            e.id === emiSnap.scheduleId
              ? {
                  ...e,
                  dueDate: emiSnap.nextDueDate,
                  paidInstallments: emiSnap.nextPaidInstallments,
                  lastPaidAt: emiSnap.nextLastPaidAt,
                  lastPaidFromAccountId: emiSnap.nextLastPaidFromAccountId,
                  updatedAt: new Date().toISOString(),
                }
              : e
          );
          monthlyEmisRef.current = reappliedEmis;
          setMonthlyEmis(reappliedEmis);
          saveLocalMonthlyEmis(reappliedEmis);
          syncMonthlyEmisToSupabase(reappliedEmis).catch(() => {});
        }
        if (action.emiBatchUndo) {
          const added = action.emiBatchUndo.addedSchedules;
          const byId = new Map(monthlyEmisRef.current.map((e) => [e.id, e]));
          for (const s of added) {
            deletedEmiIdsRef.current.delete(s.id);
            byId.set(s.id, s);
          }
          const reappliedEmis = Array.from(byId.values()).sort((a, b) =>
            a.dueDate.localeCompare(b.dueDate)
          );
          monthlyEmisRef.current = reappliedEmis;
          setMonthlyEmis(reappliedEmis);
          saveLocalMonthlyEmis(reappliedEmis);
          syncMonthlyEmisToSupabase(reappliedEmis).catch(() => {});

          if (action.emiBatchUndo.nextMobiles) {
            const nextMob = { ...accountMobiles, ...action.emiBatchUndo.nextMobiles };
            setAccountMobiles(nextMob);
            saveLocalAccountMobiles(nextMob);
            syncAccountMobilesToSupabase(nextMob).catch(() => {});
          }
        }
        if (action.udhariBatchUndo) {
          const nextRem = {
            ...udhariRemindersRef.current,
            ...action.udhariBatchUndo.nextReminders,
          };
          udhariRemindersRef.current = nextRem;
          setUdhariReminders(nextRem);
          saveLocalUdhariReminders(nextRem);
          syncUdhariRemindersToSupabase(nextRem).catch(() => {});

          const nextMob = {
            ...accountMobiles,
            ...action.udhariBatchUndo.nextMobiles,
          };
          setAccountMobiles(nextMob);
          saveLocalAccountMobiles(nextMob);
          syncAccountMobilesToSupabase(nextMob).catch(() => {});
        }
        nextAction = { ...action, txIds: newTxIds };
        setRedoStack((prev) => prev.filter((a) => a.id !== action.id));
        setUndoStack((prev) => [nextAction, ...prev].slice(0, 25));
      }

      overwriteLocalAccountsCache(accountsRef.current, 'cloud');
      saveAccountsBackupSnapshot(accountsRef.current, isUndo ? 'undo' : 'redo');
      setSyncSource('cloud_synced');
      setLastSyncedAt(new Date().toISOString());

      if (liveChanges.length > 0) {
        publishBalanceUpdate(
          `${isUndo ? 'Undo' : 'Redo'}: ${action.label}`,
          liveChanges,
          isUndo ? undefined : nextAction.txIds
        );
      } else {
        showToast(`${isUndo ? '↩️ Undid' : '↪️ Redid'} "${action.label}" cleanly.`);
      }
      setPendingUndoRedo(null);
    } catch (err) {
      setDbError(err instanceof Error ? err.message : `${direction} failed`);
    } finally {
      setUndoRedoLoading(false);
    }
  };

  const handleConfirmBatchBucketPush = async (payload: BatchBucketPushPayload) => {
    if (!payload.items.length) return;
    setBatchBucketPushLoading(true);
    setDbError('');
    try {
      recordBalanceCheckpoint(
        `Before Batch Push → ${payload.targetBucket}`,
        payload.sourceOrigin === 'khatabook' ? 'khatabook' : 'scanner',
        accountsRef.current,
        { force: true }
      );

      let targetAccount: ShopAccount | null =
        payload.targetAccountId && payload.targetAccountId !== '__create_new__'
          ? accounts.find((a) => a.id === payload.targetAccountId) || null
          : null;
      let existedBefore = Boolean(targetAccount);

      if (!targetAccount) {
        const cleanName = (
          payload.createNewAccountName ||
          payload.items[0]?.partyName ||
          'Batch Account'
        ).trim();
        const baseCat =
          payload.targetBucket === 'bucket1'
            ? 'Cash'
            : payload.targetBucket === 'bucket3'
            ? 'Loan'
            : 'Udhari';
        const suffixedCategory = withBucketSuffix(baseCat, payload.targetBucket);
        const id = `acc_${Date.now()}`;
        const { data: created, error: createErr } = await supabase
          .from('shop_accounts')
          .insert({
            id,
            shop_id: SHOP_ID,
            name: cleanName,
            category: suffixedCategory,
            opening: 0,
            balance: 0,
          })
          .select()
          .single();
        if (createErr || !created) {
          throw new Error(createErr?.message || 'Failed to create target account');
        }
        targetAccount = created as ShopAccount;
        existedBefore = false;
        pendingLocalAccountIdsRef.current.add(targetAccount.id);
        setAccounts((prev) => {
          const next = prev.some((a) => a.id === targetAccount!.id)
            ? prev
            : [...prev, targetAccount!];
          overwriteLocalAccountsCache(next);
          return next;
        });
      }

      const startingRaw = Number(targetAccount.balance || 0);
      let totalRawDelta = 0;
      const txPayloads = payload.items
        .filter((item) => Number(item.amount || 0) > 0)
        .map((item, idx) => {
          const amt = Math.abs(Math.round(Number(item.amount || 0)));
          const rawDelta = item.direction === 'mila' ? amt : -amt;
          totalRawDelta += rawDelta;
          const ts = new Date(`${item.date || new Date().toISOString().slice(0, 10)}T12:00:00`);
          ts.setSeconds(ts.getSeconds() + idx);
          return {
            shop_id: SHOP_ID,
            from_account_id: targetAccount!.id,
            to_account_id: targetAccount!.id,
            amount: amt,
            fee: 0,
            note: `[Batch Push → ${
              payload.targetBucket === 'bucket1'
                ? 'Assets'
                : payload.targetBucket === 'bucket3'
                ? 'Loan/Dena'
                : 'Udhari'
            }] ${item.partyName}: ${item.note || ''}`.trim(),
            staff,
            source:
              rawDelta < 0
                ? `Direct Debit (Batch Push ${payload.sourceOrigin})`
                : `Direct Add (Batch Push ${payload.sourceOrigin})`,
            created_at: Number.isNaN(ts.getTime()) ? new Date().toISOString() : ts.toISOString(),
          };
        });

      const change = await applyAccountDelta(targetAccount.id, totalRawDelta);
      const insertedAll: ShopTransaction[] = [];
      for (let i = 0; i < txPayloads.length; i += 100) {
        const chunk = txPayloads.slice(i, i + 100);
        const { data: insChunk, error: insErr } = await supabase
          .from('shop_transactions')
          .insert(chunk)
          .select();
        if (insErr) throw new Error(insErr.message);
        if (insChunk) insertedAll.push(...(insChunk as ShopTransaction[]));
      }

      if (insertedAll.length > 0) {
        setTransactions((prev) => {
          const existingIds = new Set(prev.map((t) => t.id));
          const fresh = insertedAll.filter((t) => !existingIds.has(t.id)).reverse();
          return [...fresh, ...prev];
        });
      }

      // Mark pushedToMain on Khatabook entries when pushed from Khatabook tab
      const kbIds = new Set(
        payload.items.map((i) => i.khatabookEntryId).filter((x): x is string => Boolean(x))
      );
      if (kbIds.size > 0) {
        const optionName: MainHisabPushOption =
          payload.targetBucket === 'bucket1'
            ? 'assets'
            : payload.targetBucket === 'bucket3'
            ? 'loan'
            : 'udhari';
        const nowIso = new Date().toISOString();
        const updatedKbItems: StandaloneKhatabookEntry[] = [];
        setStandaloneKhatabookEntries((prev) => {
          const next = prev.map((e) => {
            if (!kbIds.has(e.id)) return e;
            const upd: StandaloneKhatabookEntry = {
              ...e,
              pushedToMain: {
                option: optionName,
                targetAccountId: targetAccount!.id,
                targetAccountName: targetAccount!.name,
                pushedAt: nowIso,
                txId: insertedAll[0]?.id,
              },
            };
            updatedKbItems.push(upd);
            return upd;
          });
          saveLocalKhatabookEntries(next);
          return next;
        });
        for (const kbItem of updatedKbItems) {
          upsertKhatabookEntryToSupabase(kbItem).catch(() => {});
        }
      }

      const insertedIds = insertedAll.map((t) => t.id);
      const bucketName =
        payload.targetBucket === 'bucket1'
          ? 'Assets'
          : payload.targetBucket === 'bucket3'
          ? 'Loan / Dena'
          : 'Udhari';
      const label = `Push ${payload.items.length} → ${bucketName} (${targetAccount.name})`;
      publishBalanceUpdate(label, [change], insertedIds);
      pushUndoRedoAction({
        label,
        buckets: [payload.targetBucket],
        isBatchImport: payload.items.length > 1,
        accountChanges: [
          {
            accountId: targetAccount.id,
            accountName: targetAccount.name,
            category: targetAccount.category,
            opening: targetAccount.opening,
            existedBefore,
            existedAfter: true,
            beforeRaw: existedBefore ? startingRaw : 0,
            afterRaw: change.afterRaw,
          },
        ],
        txIds: insertedIds,
        txSnapshots: insertedAll.map((t) => ({
          from_account_id: t.from_account_id,
          to_account_id: t.to_account_id,
          amount: t.amount,
          fee: t.fee,
          note: t.note,
          staff: t.staff,
          source: t.source,
          created_at: t.created_at,
        })),
      });
      setBatchBucketPushRequest(null);
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Batch push failed');
    } finally {
      setBatchBucketPushLoading(false);
    }
  };

  const handleAddStandaloneKhatabookEntry = async (
    draft: Omit<StandaloneKhatabookEntry, 'id' | 'createdAt'>
  ): Promise<StandaloneKhatabookEntry | null> => {
    const baseEntry: StandaloneKhatabookEntry = {
      ...draft,
      id: `KB-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      createdAt: new Date().toISOString(),
    };
    const nextList = [baseEntry, ...standaloneKhatabookEntries];
    setStandaloneKhatabookEntries(nextList);
    saveLocalKhatabookEntries(nextList);

    try {
      const saved = await upsertKhatabookEntryToSupabase(baseEntry);
      setStandaloneKhatabookEntries((prev) => {
        const updated = prev.map((e) => (e.id === saved.id ? saved : e));
        saveLocalKhatabookEntries(updated);
        return updated;
      });
      showToast(`Khatabook entry saved (${saved.partyName} — Non-Intrusive)`);
      return saved;
    } catch {
      showToast(`Saved locally (${baseEntry.partyName})`);
      return baseEntry;
    }
  };

  const handleBatchSaveToKhatabookVault = async (
    drafts: Array<Omit<StandaloneKhatabookEntry, 'id' | 'createdAt'>>
  ): Promise<number> => {
    if (!drafts.length) return 0;
    const nowIso = new Date().toISOString();
    const createdBatch: StandaloneKhatabookEntry[] = drafts.map((draft, idx) => ({
      ...draft,
      partyName: draft.partyName.trim() || 'Khatabook Party',
      id: `KB-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
      createdAt: nowIso,
    }));

    setStandaloneKhatabookEntries((prev) => {
      const merged = [...createdBatch, ...prev];
      saveLocalKhatabookEntries(merged);
      return merged;
    });

    let synced = 0;
    for (const item of createdBatch) {
      try {
        const saved = await upsertKhatabookEntryToSupabase(item);
        synced++;
        setStandaloneKhatabookEntries((prev) => {
          const updated = prev.map((e) => (e.id === saved.id ? saved : e));
          saveLocalKhatabookEntries(updated);
          return updated;
        });
      } catch {
        // Keep local entry even if offline
      }
    }
    showToast(
      `📒 ${createdBatch.length} Khatabook entry saved (${synced} synced) — Main Hisab me 0 auto impact.`
    );
    return createdBatch.length;
  };

  const handleDeleteStandaloneKhatabookEntry = async (entry: StandaloneKhatabookEntry) => {
    deletedKhatabookIdsRef.current.add(entry.id);
    setStandaloneKhatabookEntries((prev) => {
      const next = prev.filter((e) => e.id !== entry.id);
      saveLocalKhatabookEntries(next);
      return next;
    });
    try {
      await deleteKhatabookEntryFromSupabase(entry);
      showToast(`Deleted Khatabook entry: ${entry.partyName}`);
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Failed to delete Khatabook entry');
    }
  };

  const pruneKhatabookModeKeys = async (partyKeys: string[]) => {
    const removeSet = new Set(
      partyKeys.map((k) => normalizeKhatabookPartyKey(k)).filter(Boolean)
    );
    if (removeSet.size === 0) return;
    let changed = false;
    const nextModes: Record<string, KhatabookAccountModeRecord> = {};
    for (const [k, rec] of Object.entries(khatabookModesRef.current)) {
      if (removeSet.has(k)) {
        changed = true;
      } else {
        nextModes[k] = rec;
      }
    }
    if (!changed) return;
    khatabookModesRef.current = nextModes;
    setKhatabookAccountModes(nextModes);
    saveLocalKhatabookAccountModes(nextModes);
    try {
      await syncKhatabookAccountModesToSupabase(nextModes);
    } catch {
      // keep local cleanup
    }
  };

  const handleChangeKhatabookAccountMode = async (
    partyName: string,
    nextMode: KhatabookAccountMode
  ) => {
    const key = normalizeKhatabookPartyKey(partyName);
    if (!key) return;
    const nextModes: Record<string, KhatabookAccountModeRecord> = {
      ...khatabookModesRef.current,
      [key]: {
        mode: nextMode,
        updatedAt: new Date().toISOString(),
      },
    };
    khatabookModesRef.current = nextModes;
    setKhatabookAccountModes(nextModes);
    saveLocalKhatabookAccountModes(nextModes);
    try {
      await syncKhatabookAccountModesToSupabase(nextModes);
      showToast(
        nextMode === 'transaction'
          ? `⚡ "${partyName}" switched to Transaction mode (entries, delete & push unlocked).`
          : `👁️ "${partyName}" switched to Only View mode (read-only protected).`
      );
    } catch {
      showToast(
        nextMode === 'transaction'
          ? `⚡ "${partyName}" switched to Transaction mode (saved locally).`
          : `👁️ "${partyName}" switched to Only View mode (saved locally).`
      );
    }
  };

  const handleDeleteStandaloneKhatabookEntriesBatch = async (
    entriesToDelete: StandaloneKhatabookEntry[],
    deletedAccountName?: string
  ) => {
    if (!entriesToDelete.length && !deletedAccountName) return;
    const idSet = new Set(entriesToDelete.map((e) => e.id));
    for (const id of idSet) deletedKhatabookIdsRef.current.add(id);
    setStandaloneKhatabookEntries((prev) => {
      const next = prev.filter((e) => !idSet.has(e.id));
      saveLocalKhatabookEntries(next);
      return next;
    });
    if (deletedAccountName) {
      await pruneKhatabookModeKeys([deletedAccountName]);
    }
    try {
      await deleteKhatabookEntriesBatchFromSupabase(entriesToDelete);
      if (deletedAccountName) {
        showToast(
          `🗑️ Deleted Khatabook account "${deletedAccountName}" & ${entriesToDelete.length} entry(s) cleanly.`
        );
      } else {
        showToast(
          `🗑️ Deleted ${entriesToDelete.length} Khatabook entry(s) cleanly.`
        );
      }
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Failed to delete Khatabook entries');
    }
  };

  const handleMergeKhatabookVaultPartiesToSingleTarget = async (params: {
    targetPartyName: string;
    extraPartyKeys: string[];
    newEntries?: Array<Omit<StandaloneKhatabookEntry, 'id' | 'createdAt'>>;
  }): Promise<{ movedEntries: number; addedEntries: number; deletedParties: number }> => {
    const cleanTargetName = params.targetPartyName.trim() || 'Khatabook Account';
    const targetKey = cleanTargetName.toLowerCase();
    const extraKeySet = new Set(
      (params.extraPartyKeys || [])
        .map((k) => k.trim().toLowerCase())
        .filter((k) => Boolean(k) && k !== targetKey)
    );
    const nowIso = new Date().toISOString();

    const entriesToMove = standaloneKhatabookEntries.filter((e) =>
      extraKeySet.has((e.partyName || '').trim().toLowerCase())
    );
    const movedIdSet = new Set(entriesToMove.map((e) => e.id));

    const updatedMovedEntries: StandaloneKhatabookEntry[] = entriesToMove.map((entry) => {
      const origParty = (entry.partyName || '').trim();
      const noteAlreadyHasOrig =
        !origParty || (entry.note || '').toLowerCase().includes(origParty.toLowerCase());
      const nextNote = noteAlreadyHasOrig
        ? entry.note
        : `[From: ${origParty}] ${entry.note || ''}`.trim();
      return {
        ...entry,
        partyName: cleanTargetName,
        note: nextNote,
        updatedAt: nowIso,
      };
    });

    const createdNewEntries: StandaloneKhatabookEntry[] = (params.newEntries || []).map(
      (draft, idx) => {
        const origParty = (draft.partyName || '').trim();
        const origDiffers = origParty && origParty.toLowerCase() !== targetKey;
        const noteAlreadyHasOrig =
          !origDiffers || (draft.note || '').toLowerCase().includes(origParty.toLowerCase());
        const nextNote = noteAlreadyHasOrig
          ? draft.note
          : `[Party: ${origParty}] ${draft.note || ''}`.trim();
        return {
          ...draft,
          partyName: cleanTargetName,
          note: nextNote,
          id: `KB-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      }
    );

    const movedById = new Map(updatedMovedEntries.map((e) => [e.id, e]));
    setStandaloneKhatabookEntries((prev) => {
      const remapped = prev.map((e) => (movedIdSet.has(e.id) ? movedById.get(e.id) || e : e));
      const next = [...createdNewEntries, ...remapped];
      saveLocalKhatabookEntries(next);
      return next;
    });

    if (extraKeySet.size > 0) {
      await pruneKhatabookModeKeys(Array.from(extraKeySet));
    }

    for (const item of [...updatedMovedEntries, ...createdNewEntries]) {
      try {
        const saved = await upsertKhatabookEntryToSupabase(item);
        setStandaloneKhatabookEntries((prev) => {
          const updated = prev.map((e) => (e.id === saved.id ? saved : e));
          saveLocalKhatabookEntries(updated);
          return updated;
        });
      } catch {
        // Keep local merged state even if offline
      }
    }

    const deletedParties = extraKeySet.size;
    showToast(
      `📒 Merged ${createdNewEntries.length + updatedMovedEntries.length} Khatabook entry(s) into "${cleanTargetName}"${
        deletedParties > 0 ? ` & removed ${deletedParties} extra account(s)` : ''
      }.`
    );

    return {
      movedEntries: updatedMovedEntries.length,
      addedEntries: createdNewEntries.length,
      deletedParties,
    };
  };

  const handleConfirmMainHisabPush = async ({
    option,
    targetAccountId,
    createNewAccountName,
    replaceSide,
    amount,
    note,
  }: {
    option: MainHisabPushOption;
    targetAccountId: string;
    createNewAccountName?: string;
    replaceSide?: 'Dr.' | 'Cr.';
    amount: number;
    note: string;
  }) => {
    if (!pushModalRequest) return;
    setPushModalSubmitting(true);
    try {
      const nowIso = new Date().toISOString();

      if (option === 'view_only') {
        if (pushModalRequest.khatabookEntryId) {
          const existing = standaloneKhatabookEntries.find(
            (e) => e.id === pushModalRequest.khatabookEntryId
          );
          if (existing) {
            const updatedEntry: StandaloneKhatabookEntry = {
              ...existing,
              pushedToMain: { option: 'view_only', pushedAt: nowIso },
            };
            const saved = await upsertKhatabookEntryToSupabase(updatedEntry).catch(() => updatedEntry);
            setStandaloneKhatabookEntries((prev) => {
              const next = prev.map((e) => (e.id === saved.id ? saved : e));
              saveLocalKhatabookEntries(next);
              return next;
            });
          }
        }
        showToast('Sirf standalone record me rakha gaya — Main Hisab me koi badlav nahi.');
        setPushModalRequest(null);
        return;
      }

      let targetAccount: ShopAccount | null =
        targetAccountId && targetAccountId !== '__create_new__'
          ? accounts.find((a) => a.id === targetAccountId) || null
          : null;

      if (!targetAccount) {
        const cleanName = (createNewAccountName || pushModalRequest.partyName || 'Main Account').trim();
        const targetBucket: BucketType =
          option === 'loan'
            ? 'bucket3'
            : option === 'udhari'
            ? 'bucket2'
            : option === 'assets' || option === 'debit'
            ? 'bucket1'
            : option === 'replace' && replaceSide === 'Cr.'
            ? 'bucket3'
            : 'bucket2';
        const baseCat =
          option === 'loan'
            ? 'Loan'
            : option === 'udhari'
            ? 'Udhari'
            : option === 'assets'
            ? 'Cash'
            : 'Udhari';
        const suffixedCategory = withBucketSuffix(baseCat, targetBucket);
        const id = `acc_${Date.now()}`;
        const { data: created, error: createErr } = await supabase
          .from('shop_accounts')
          .insert({
            id,
            shop_id: SHOP_ID,
            name: cleanName,
            category: suffixedCategory,
            opening: 0,
            balance: 0,
          })
          .select()
          .single();

        if (createErr || !created) {
          throw new Error(createErr?.message || 'Failed to create main account');
        }
        targetAccount = created as ShopAccount;
        setAccounts((prev) => {
          const next = prev.some((a) => a.id === targetAccount!.id)
            ? prev
            : [...prev, targetAccount!];
          overwriteLocalAccountsCache(next);
          return next;
        });
      }

      const currentRaw = Number(targetAccount.balance || 0);
      let rawDelta = 0;
      if (option === 'credit' || option === 'loan') {
        rawDelta = amount;
      } else if (option === 'debit' || option === 'udhari' || option === 'assets') {
        rawDelta = -amount;
      } else if (option === 'replace') {
        const targetRaw = replaceSide === 'Dr.' ? -amount : amount;
        rawDelta = targetRaw - currentRaw;
      }

      const change = await applyAccountDelta(targetAccount.id, rawDelta);
      const isDebitTx = rawDelta < 0;
      const optionSourceLabel =
        option === 'credit'
          ? 'Direct Add (Push to Credit)'
          : option === 'debit'
          ? 'Direct Debit (Push to Debit)'
          : option === 'udhari'
          ? 'Direct Debit (Push to Udhari)'
          : option === 'assets'
          ? 'Direct Debit (Push to Assets)'
          : option === 'loan'
          ? 'Direct Add (Push to Loan/Dena)'
          : isDebitTx
          ? 'Direct Debit (Push Balance Replace)'
          : 'Direct Add (Push Balance Replace)';

      const txNote = `${isDebitTx ? '[Direct Debit]' : '[Direct Add]'} ${note || pushModalRequest.note}`;
      const { data: txData, error: txErr } = await supabase
        .from('shop_transactions')
        .insert({
          shop_id: SHOP_ID,
          from_account_id: targetAccount.id,
          to_account_id: targetAccount.id,
          amount: Math.abs(Math.round(rawDelta)) || amount,
          fee: 0,
          note: txNote,
          staff: pushModalRequest.staff || staff,
          source: optionSourceLabel,
        })
        .select()
        .single();

      if (txErr) throw new Error(txErr.message);
      if (txData) {
        setTransactions((prev) =>
          prev.some((t) => t.id === (txData as ShopTransaction).id)
            ? prev
            : [txData as ShopTransaction, ...prev]
        );
      }

      if (isDebitTx && getAccountBucket(targetAccount) === 'bucket1') {
        learnGreenDebitAccounts([targetAccount]);
      }

      if (pushModalRequest.khatabookEntryId) {
        const existing = standaloneKhatabookEntries.find(
          (e) => e.id === pushModalRequest.khatabookEntryId
        );
        if (existing) {
          const updatedEntry: StandaloneKhatabookEntry = {
            ...existing,
            pushedToMain: {
              option,
              targetAccountId: targetAccount.id,
              targetAccountName: targetAccount.name,
              pushedAt: nowIso,
              txId: (txData as ShopTransaction | null)?.id,
            },
          };
          const saved = await upsertKhatabookEntryToSupabase(updatedEntry).catch(() => updatedEntry);
          setStandaloneKhatabookEntries((prev) => {
            const next = prev.map((e) => (e.id === saved.id ? saved : e));
            saveLocalKhatabookEntries(next);
            return next;
          });
        }
      }

      publishBalanceUpdate(
        `Main Hisab Push (${targetAccount.name})`,
        [change],
        txData ? [(txData as ShopTransaction).id] : undefined
      );
      if (Math.abs(change.afterRaw - change.beforeRaw) >= 0.01) {
        pushUndoRedoAction({
          label: `Main Hisab Push (${targetAccount.name})`,
          buckets: deriveBucketsFromChanges([change]),
          accountChanges: [
            {
              accountId: targetAccount.id,
              accountName: targetAccount.name,
              category: targetAccount.category,
              opening: targetAccount.opening,
              existedBefore: true,
              existedAfter: true,
              beforeRaw: change.beforeRaw,
              afterRaw: change.afterRaw,
            },
          ],
          txIds: txData ? [(txData as ShopTransaction).id] : [],
          txSnapshots: txData
            ? [
                {
                  from_account_id: targetAccount.id,
                  to_account_id: targetAccount.id,
                  amount: (txData as ShopTransaction).amount,
                  fee: 0,
                  note: (txData as ShopTransaction).note,
                  staff: (txData as ShopTransaction).staff,
                  source: (txData as ShopTransaction).source,
                  created_at: (txData as ShopTransaction).created_at,
                },
              ]
            : [],
        });
      }
      setPushModalRequest(null);
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Failed to push entry to Main Hisab');
    } finally {
      setPushModalSubmitting(false);
    }
  };

  const handleConfirmPostSectionUpdate = async (
    payload: PostEntrySectionConfirmPayload
  ) => {
    const { request } = payload;
    if (payload.discardPendingPrimary) {
      setPostSectionRequest(null);
      showToast('Preview only — koi entry save nahi ki gayi.');
      return;
    }

    setPostSectionSubmitting(true);
    setDbError('');
    try {
      const allChanges: BalanceChangeRecord[] = [];
      const secTxIds: number[] = [];
      let primarySummaryDeltaByAcc: Record<string, number> = {};

      // 1. If Voice AI pending primary entry hasn't been committed yet, commit it ONLY now after "क्या यह सही है?"
      if (request.pendingPrimaryEntry) {
        const res = await handlePostEntry(request.pendingPrimaryEntry);
        if (res.txId) secTxIds.push(res.txId);
        for (const ch of res.changes || []) {
          allChanges.push(ch);
          primarySummaryDeltaByAcc[ch.accountId] =
            (primarySummaryDeltaByAcc[ch.accountId] || 0) + (ch.afterRaw - ch.beforeRaw);
        }
      }

      // 2. If user picked a section update (Assets / Udhari / Vyapar Kharch / Loan), apply it cleanly
      if (payload.sectionChoice !== 'skip' && payload.amount > 0) {
        let targetAcc: ShopAccount | null =
          payload.targetAccountId && payload.targetAccountId !== '__create_new__'
            ? accounts.find((a) => a.id === payload.targetAccountId) || null
            : null;

        if (!targetAcc) {
          const cleanName = (
            payload.createNewAccountName ||
            request.partyName ||
            'New Account'
          ).trim();
          const suffixedCategory =
            payload.sectionChoice === 'vyapar_kharch'
              ? withSpecialKhataSuffix(
                  payload.vyaparKind === 'vyapar' ? 'Vyapar Khata' : 'Kharcha Khata',
                  payload.vyaparKind === 'vyapar' ? 'vyapar' : 'kharcha'
                )
              : payload.sectionChoice === 'loan'
              ? withBucketSuffix('Loan', 'bucket3')
              : payload.sectionChoice === 'udhari'
              ? withBucketSuffix('Udhari', 'bucket2')
              : withBucketSuffix('Cash', 'bucket1');

          const id = `acc_${Date.now()}_${Math.floor(Math.random() * 100)}`;
          const { data: created, error: createErr } = await supabase
            .from('shop_accounts')
            .insert({
              id,
              shop_id: SHOP_ID,
              name: cleanName,
              category: suffixedCategory,
              opening: 0,
              balance: 0,
            })
            .select()
            .single();

          if (createErr || !created) {
            throw new Error(createErr?.message || 'Failed to create section account');
          }
          targetAcc = created as ShopAccount;
          setAccounts((prev) =>
            prev.some((a) => a.id === targetAcc!.id) ? prev : [...prev, targetAcc!]
          );
        }

        const deltaInfo = computeSectionUpdateDelta({
          sectionChoice: payload.sectionChoice,
          sectionOperation: payload.sectionOperation,
          amount: payload.amount,
          targetAccount: targetAcc,
          vyaparKind: payload.vyaparKind,
          fallbackAccountName: targetAcc.name,
        });

        if (deltaInfo && Math.abs(deltaInfo.rawDelta) >= 0.01) {
          const secChange = await applyAccountDelta(targetAcc.id, deltaInfo.rawDelta);
          allChanges.push(secChange);
          const isDebitTx = deltaInfo.rawDelta < 0;
          const sectionTitle =
            payload.sectionChoice === 'vyapar_kharch'
              ? payload.vyaparKind === 'vyapar'
                ? 'Vyapar Khata (Non-Intrusive)'
                : 'Kharcha Khata (Non-Intrusive)'
              : payload.sectionChoice === 'loan'
              ? 'Loan / Finance'
              : payload.sectionChoice === 'udhari'
              ? 'Udhari'
              : 'Assets';

          const txSource = isDebitTx
            ? `Direct Debit (Section: ${sectionTitle})`
            : `Direct Add (Section: ${sectionTitle})`;
          const txNote = `${isDebitTx ? '[Direct Debit]' : '[Direct Add]'} [${sectionTitle}] ${
            payload.note || request.note
          }`;

          const { data: secTx, error: secTxErr } = await supabase
            .from('shop_transactions')
            .insert({
              shop_id: SHOP_ID,
              from_account_id: targetAcc.id,
              to_account_id: targetAcc.id,
              amount: Math.abs(Math.round(deltaInfo.rawDelta)),
              fee: 0,
              note: txNote,
              staff: request.staff || staff,
              source: txSource,
            })
            .select()
            .single();

          if (secTxErr) throw new Error(secTxErr.message);
          if (secTx) {
            secTxIds.push((secTx as ShopTransaction).id);
            setTransactions((prev) =>
              prev.some((t) => t.id === (secTx as ShopTransaction).id)
                ? prev
                : [secTx as ShopTransaction, ...prev]
            );
          }

          if (isDebitTx && getSpecialKhataKind(targetAcc) === null && getAccountBucket(targetAcc) === 'bucket1') {
            learnGreenDebitAccounts([targetAcc]);
          }
        }
      }

      if (allChanges.length > 0) {
        publishBalanceUpdate(
          payload.sectionChoice === 'skip'
            ? 'Voice Entry Saved'
            : `Section Update (${payload.sectionChoice.replace('_', ' ')})`,
          allChanges,
          secTxIds
        );
      } else {
        showToast('Skipped extra section update — entry kept cleanly.');
      }

      setPostSectionRequest(null);
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Section update failed');
    } finally {
      setPostSectionSubmitting(false);
    }
  };

  const handleExecuteSwipeConvert = async (payload: SwipeConvertExecutionPayload) => {
    setSwipeConvertSaving(true);
    setDbError('');
    try {
      const targetTypeMeta = getUniversalTypeMeta(payload.targetType);

      if (payload.mode === 'convert_type') {
        const changes: BalanceChangeRecord[] = [];
        const txPayloads: Array<{
          shop_id: string;
          from_account_id: string;
          to_account_id: string;
          amount: number;
          fee: number;
          note: string;
          staff: string;
          source: string;
        }> = [];
        const learnedAssets: ShopAccount[] = [];
        const baseSub = payload.targetCategory.split('::')[0] || '';

        for (const acc of payload.sourceAccounts) {
          const nextCategory = buildTargetCategoryString(
            payload.targetType,
            baseSub,
            acc.category
          );
          const outcome = computeFullTypeConversionOutcome(
            acc,
            payload.targetType,
            nextCategory,
            Boolean(payload.alignSignWithTarget)
          );

          const updateFields: { category: string; balance?: number } = {
            category: nextCategory,
          };
          if (Math.abs(outcome.rawDelta) >= 0.01) {
            updateFields.balance = outcome.afterRaw;
          }

          const { data: updatedAcc, error: updErr } = await supabase
            .from('shop_accounts')
            .update(updateFields)
            .eq('id', acc.id)
            .eq('shop_id', SHOP_ID)
            .select()
            .single();

          if (updErr) throw new Error(updErr.message);

          const normalized: ShopAccount = updatedAcc
            ? {
                ...(updatedAcc as ShopAccount),
                balance: Number((updatedAcc as ShopAccount).balance ?? outcome.afterRaw),
              }
            : { ...acc, category: nextCategory, balance: outcome.afterRaw };

          setAccounts((prev) => prev.map((a) => (a.id === acc.id ? normalized : a)));

          if (payload.targetType === 'bucket1' && normalized.balance < -0.01) {
            learnedAssets.push(normalized);
          }

          if (Math.abs(outcome.rawDelta) >= 0.01) {
            const change: BalanceChangeRecord = {
              accountId: acc.id,
              accountName: normalized.name,
              beforeRaw: outcome.beforeRaw,
              afterRaw: outcome.afterRaw,
              beforeLabel: formatRawBalance(outcome.beforeRaw),
              afterLabel: formatRawBalance(outcome.afterRaw),
            };
            changes.push(change);

            txPayloads.push({
              shop_id: SHOP_ID,
              from_account_id: acc.id,
              to_account_id: acc.id,
              amount: Math.abs(Math.round(outcome.rawDelta)),
              fee: 0,
              note: `[Swipe / Convert Type → ${targetTypeMeta.shortLabel}] ${
                payload.note ? `${payload.note} · ` : ''
              }${normalized.name}: ${change.beforeLabel} → ${change.afterLabel}`,
              staff: payload.staff || staff,
              source:
                outcome.rawDelta < 0
                  ? 'Direct Debit (Swipe / Convert Type)'
                  : 'Direct Add (Swipe / Convert Type)',
            });
          }
        }

        let convertTxIds: number[] = [];
        if (txPayloads.length > 0) {
          const { data: insertedTxs, error: txErr } = await supabase
            .from('shop_transactions')
            .insert(txPayloads)
            .select();
          if (txErr) throw new Error(txErr.message);
          if (insertedTxs && insertedTxs.length > 0) {
            convertTxIds = (insertedTxs as ShopTransaction[]).map((t) => t.id);
            setTransactions((prev) => {
              const existingIds = new Set(prev.map((t) => t.id));
              const fresh = (insertedTxs as ShopTransaction[])
                .filter((t) => !existingIds.has(t.id))
                .reverse();
              return [...fresh, ...prev];
            });
          }
        }

        if (learnedAssets.length > 0) {
          learnGreenDebitAccounts(learnedAssets);
        }

        if (changes.length > 0) {
          publishBalanceUpdate(
            `Swipe / Convert → ${targetTypeMeta.shortLabel}`,
            changes,
            convertTxIds
          );
        } else {
          showToast(
            `Converted ${payload.sourceAccounts.length} account(s) to ${targetTypeMeta.label} in Supabase.`
          );
        }
        setSwipeConvertRequest(null);
        return;
      }

      // MODE: swipe_amount
      const sourceAcc = payload.sourceAccounts[0];
      const amt = Number(payload.amount || 0);
      if (!sourceAcc || !amt || amt <= 0) {
        throw new Error('Please enter a valid positive amount (₹).');
      }

      let targetAcc: ShopAccount | undefined = payload.targetAccountId
        ? accounts.find((a) => a.id === payload.targetAccountId)
        : undefined;

      if (!targetAcc && payload.createNewTargetName) {
        const cleanName = payload.createNewTargetName.trim();
        const existingMatch = findMatchingAccount(cleanName, accounts);
        if (existingMatch && existingMatch.name.trim().toLowerCase() === cleanName.toLowerCase()) {
          targetAcc = existingMatch;
        } else {
          const newId = `acc_${Date.now()}`;
          const { data: created, error: createErr } = await supabase
            .from('shop_accounts')
            .insert({
              id: newId,
              shop_id: SHOP_ID,
              name: cleanName,
              category: payload.targetCategory,
              opening: 0,
              balance: 0,
            })
            .select()
            .single();
          if (createErr || !created) {
            throw new Error(createErr?.message || 'Failed to create target account');
          }
          targetAcc = { ...(created as ShopAccount), balance: 0 };
          setAccounts((prev) => [...prev, targetAcc!]);
        }
      }

      if (!targetAcc) {
        throw new Error('Please select or create a target account.');
      }
      if (targetAcc.id === sourceAcc.id) {
        throw new Error('Source and Target accounts must be different.');
      }

      recordBalanceCheckpoint(
        `Before Swipe ${formatINR(amt)} (${sourceAcc.name} → ${targetAcc.name})`,
        'edit',
        accountsRef.current,
        { force: true }
      );

      const outcome = computeSwipeAmountOutcome(
        sourceAcc,
        targetAcc,
        amt,
        payload.swipeBehavior || 'move_balance'
      );

      const sourceChange = await applyAccountDelta(sourceAcc.id, outcome.sourceRawDelta);
      const targetChange = await applyAccountDelta(targetAcc.id, outcome.targetRawDelta);

      const cleanNote = payload.note ? `${payload.note} · ` : '';
      const txPayloads: Array<{
        shop_id: string;
        from_account_id: string;
        to_account_id: string;
        amount: number;
        fee: number;
        note: string;
        staff: string;
        source: string;
      }> = [];

      if (outcome.sourceRawDelta > 0 && outcome.targetRawDelta < 0) {
        txPayloads.push({
          shop_id: SHOP_ID,
          from_account_id: sourceAcc.id,
          to_account_id: targetAcc.id,
          amount: amt,
          fee: 0,
          note: `[Swipe Amount] ${cleanNote}${sourceAcc.name} → ${targetAcc.name} (${targetTypeMeta.shortLabel})`,
          staff: payload.staff || staff,
          source: `Swipe / Convert (${sourceAcc.name} → ${targetAcc.name})`,
        });
      } else if (outcome.sourceRawDelta < 0 && outcome.targetRawDelta > 0) {
        txPayloads.push({
          shop_id: SHOP_ID,
          from_account_id: targetAcc.id,
          to_account_id: sourceAcc.id,
          amount: amt,
          fee: 0,
          note: `[Swipe Amount] ${cleanNote}${sourceAcc.name} → ${targetAcc.name} (${targetTypeMeta.shortLabel})`,
          staff: payload.staff || staff,
          source: `Swipe / Convert (${sourceAcc.name} → ${targetAcc.name})`,
        });
      } else {
        txPayloads.push(
          {
            shop_id: SHOP_ID,
            from_account_id: sourceAcc.id,
            to_account_id: sourceAcc.id,
            amount: amt,
            fee: 0,
            note: `[Swipe Out → ${targetAcc.name}] ${cleanNote}${sourceChange.beforeLabel} → ${sourceChange.afterLabel}`,
            staff: payload.staff || staff,
            source:
              outcome.sourceRawDelta < 0
                ? 'Direct Debit (Swipe Out)'
                : 'Direct Add (Swipe Out)',
          },
          {
            shop_id: SHOP_ID,
            from_account_id: targetAcc.id,
            to_account_id: targetAcc.id,
            amount: amt,
            fee: 0,
            note: `[Swipe In ← ${sourceAcc.name}] ${cleanNote}${targetChange.beforeLabel} → ${targetChange.afterLabel}`,
            staff: payload.staff || staff,
            source:
              outcome.targetRawDelta < 0
                ? 'Direct Debit (Swipe In)'
                : 'Direct Add (Swipe In)',
          }
        );
      }

      const { data: insertedTxs, error: txErr } = await supabase
        .from('shop_transactions')
        .insert(txPayloads)
        .select();
      if (txErr) throw new Error(txErr.message);
      const insertedList = (insertedTxs || []) as ShopTransaction[];
      const swipeTxIds = insertedList.map((t) => t.id);
      if (insertedList.length > 0) {
        setTransactions((prev) => {
          const existingIds = new Set(prev.map((t) => t.id));
          const fresh = insertedList.filter((t) => !existingIds.has(t.id)).reverse();
          const nextTxs = [...fresh, ...prev];
          overwriteLocalTransactionsCache(nextTxs);
          return nextTxs;
        });
      }

      if (payload.targetType === 'bucket1' && outcome.targetRawDelta < 0) {
        learnGreenDebitAccounts([targetAcc]);
      }

      overwriteLocalAccountsCache(accountsRef.current, 'cloud');
      saveAccountsBackupSnapshot(accountsRef.current, 'swipe-amount');
      setSyncSource('cloud_synced');
      setLastSyncedAt(new Date().toISOString());

      const swipeLabel = `Swipe ${formatINR(amt)} (${sourceAcc.name} → ${targetAcc.name})`;
      publishBalanceUpdate(
        swipeLabel,
        [sourceChange, targetChange],
        swipeTxIds
      );
      pushUndoRedoAction({
        label: swipeLabel,
        buckets: deriveBucketsFromChanges([sourceChange, targetChange]),
        accountChanges: [sourceChange, targetChange].map((c) => {
          const acc = accountsRef.current.find((a) => a.id === c.accountId);
          return {
            accountId: c.accountId,
            accountName: c.accountName,
            category: acc?.category || 'Cash',
            opening: acc?.opening ?? 0,
            existedBefore: true,
            existedAfter: true,
            beforeRaw: c.beforeRaw,
            afterRaw: c.afterRaw,
          };
        }),
        txIds: swipeTxIds,
        txSnapshots: insertedList.map((t) => ({
          from_account_id: t.from_account_id,
          to_account_id: t.to_account_id,
          amount: t.amount,
          fee: t.fee,
          note: t.note,
          staff: t.staff,
          source: t.source,
          created_at: t.created_at,
        })),
      });
      setSwipeConvertRequest(null);
    } finally {
      setSwipeConvertSaving(false);
    }
  };

  const sendWhatsAppOverviewReport = () => {
    const msg = `*DHANLAXMI SMART HISAB AI — LIVE REPORT*
Period: ${dateRange.label} | Staff: ${staff}

• 🔵 24×7 Apne Assets: ${formatINR(totals.bucket1Assets)} (Cash Galla: ${formatINR(cashGallaDisplay)} Dr.)
• 🔴 Udhari (Market): ${formatINR(totals.bucket2Udhari)}
• 🟢 Finance & Loans (Dena): ${formatINR(totals.bucket3Liabilities)}
• ⚖️ *Net Shuddh Hisab:* ${formatINR(totals.netShuddhHisab)}
• 📈 Commission / Profit (${dateRange.label}): ${formatINR(periodItrSummary.totalCommissionEarned)} / ${formatINR(
      periodItrSummary.netShopProfit
    )}`;

    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  const periodOptions: { id: DatePeriod; label: string }[] = [
    { id: 'today', label: 'Today' },
    { id: 'yesterday', label: 'Yesterday' },
    { id: '7days', label: '7 Days' },
    { id: '1month', label: '1 Month' },
    { id: '1year', label: '1 Year (FY)' },
    { id: 'custom', label: '📅 Custom' },
  ];

  const shopModuleTiles = [
    {
      title: 'Date-Wise Customer Register',
      badge: `📒 ${customerRegisterEntries.length} Txns`,
      desc: 'Single-line AEPS / UPI / DMT customer register with 1st column photo, Daily/Weekly/Monthly/Yearly filters & PDF/Excel export',
      icon: <Users className="h-5 w-5 text-teal-700" />,
      cardTone: 'border-teal-200 hover:border-teal-400 hover:bg-teal-50/40',
      iconTone: 'bg-teal-100',
      badgeTone: 'border-teal-200 bg-teal-50 text-teal-800',
      onClick: () => navigateToTab('customer_register'),
    },
    {
      title: 'Separate Khatabook Section',
      badge: `📒 ${standaloneKhatabookEntries.length} Entries`,
      desc: 'Standalone Khatabook ledger with ZERO auto impact on main totals — push any entry via popup',
      icon: <BookOpenCheck className="h-5 w-5 text-indigo-700" />,
      cardTone: 'border-indigo-200 hover:border-indigo-400 hover:bg-indigo-50/40',
      iconTone: 'bg-indigo-100',
      badgeTone: 'border-indigo-200 bg-indigo-50 text-indigo-800',
      onClick: () => navigateToTab('khatabook'),
    },
    {
      title: 'Customer Len-Den & KYC',
      badge: `🔍 ${walkInCustomers.length} KYC Vault`,
      desc: 'Instant Hindi/English KYC search (Name, Mobile, Aadhaar, Village), photos & printable A4 KYC slips',
      icon: <Users className="h-5 w-5 text-blue-700" />,
      cardTone: 'border-blue-200 hover:border-blue-400 hover:bg-blue-50/40',
      iconTone: 'bg-blue-100',
      badgeTone: 'border-blue-200 bg-blue-50 text-blue-800',
      onClick: () => navigateToTab('accounts', { accountsSub: 'kyc' }),
    },
    {
      title: 'Accounts & 3-Buckets',
      badge: `${accounts.length} A/c`,
      desc: 'Manage Apne Assets, Udhari, Finance/Loans (Green) & Vyapar/Kharcha/Mal Khatas',
      icon: <Layers className="h-5 w-5 text-blue-700" />,
      cardTone: 'border-sky-200 hover:border-sky-400 hover:bg-sky-50/40',
      iconTone: 'bg-sky-100',
      badgeTone: 'border-sky-200 bg-sky-50 text-sky-800',
      onClick: () => navigateToTab('accounts', { accountsSub: 'buckets' }),
    },
    {
      title: 'Daybook & Rojmel Scanner',
      badge: 'AI Scanner',
      desc: 'Multi-page visual PDF, register photo & Excel AI scanner with math proof',
      icon: <ScanLine className="h-5 w-5 text-violet-700" />,
      cardTone: 'border-violet-200 hover:border-violet-400 hover:bg-violet-50/40',
      iconTone: 'bg-violet-100',
      badgeTone: 'border-violet-200 bg-violet-50 text-violet-800',
      onClick: () => navigateToTab('scanner', { scannerMode: 'universal' }),
    },
    {
      title: 'Live Mobile Auto-Alerts',
      badge: 'Live Sync',
      desc: 'MacroDroid SMS/UPI webhook sync, Duplicate Shield & 1-Click Udhaar Settle',
      icon: <Bell className="h-5 w-5 text-amber-700" />,
      cardTone: 'border-amber-200 hover:border-amber-400 hover:bg-amber-50/40',
      iconTone: 'bg-amber-100',
      badgeTone: 'border-amber-200 bg-amber-50 text-amber-900',
      onClick: () => navigateToTab('alerts'),
    },
    {
      title: 'CA & ITR Accounting Suite',
      badge: 'ITR Ready',
      desc: 'Dukan Kharch, Loan Interest vs Principal & Ghar Kharch P&L statements',
      icon: <FileSpreadsheet className="h-5 w-5 text-emerald-700" />,
      cardTone: 'border-emerald-200 hover:border-emerald-400 hover:bg-emerald-50/40',
      iconTone: 'bg-emerald-100',
      badgeTone: 'border-emerald-200 bg-emerald-50 text-emerald-800',
      onClick: () => navigateToTab('closing', { closingSub: 'ca_itr' }),
    },
    {
      title: 'Khatabook PDF / Photo Importer',
      badge: '1-Click Bulk',
      desc: '1-Click Khatabook PDF / Excel import directly into Bucket 2 Udhari accounts',
      icon: <BookOpenCheck className="h-5 w-5 text-rose-700" />,
      cardTone: 'border-rose-200 hover:border-rose-400 hover:bg-rose-50/40',
      iconTone: 'bg-rose-100',
      badgeTone: 'border-rose-200 bg-rose-50 text-rose-800',
      onClick: () => navigateToTab('scanner', { scannerMode: 'khatabook' }),
    },
    {
      title: 'Universal Reports Center',
      badge: 'PDF + XLSX',
      desc: 'Download CA/ITR Audit Excel & PDF packs or share WhatsApp Hisab summary',
      icon: <BarChart2 className="h-5 w-5 text-cyan-700" />,
      cardTone: 'border-cyan-200 hover:border-cyan-400 hover:bg-cyan-50/40',
      iconTone: 'bg-cyan-100',
      badgeTone: 'border-cyan-200 bg-cyan-50 text-cyan-800',
      onClick: () => setReportsModalOpen(true),
    },
    {
      title: 'Night Closing Hisab',
      badge: 'Note Tally',
      desc: '₹500-₹10 & Coins counter, 0-impact Dr. closing check & WhatsApp closing',
      icon: <Calculator className="h-5 w-5 text-rose-700" />,
      cardTone: 'border-rose-200 hover:border-rose-400 hover:bg-rose-50/40',
      iconTone: 'bg-rose-100',
      badgeTone: 'border-rose-200 bg-rose-50 text-rose-800',
      onClick: () => navigateToTab('closing', { closingSub: 'daily' }),
    },
    {
      title: 'UPI & Scanner App Hub',
      badge: 'QR + UPI Pay',
      desc: 'Upload Digikhata/PhonePe/GPay QR images, auto-credit alerts & UPI Transfer Pay',
      icon: <QrCode className="h-5 w-5 text-emerald-700" />,
      cardTone: 'border-emerald-200 hover:border-emerald-400 hover:bg-emerald-50/40',
      iconTone: 'bg-emerald-100',
      badgeTone: 'border-emerald-200 bg-emerald-50 text-emerald-800',
      onClick: () => navigateToTab('upi_hub', { upiSub: 'scanners' }),
    },
    {
      title: 'Monthly EMIs & Reminders',
      badge: `${monthlyEmis.length} EMIs`,
      desc: 'Separate Monthly EMI tracker with Source pay (Cash/Bank/Portal), auto +1 month roll & WhatsApp alerts',
      icon: <CalendarClock className="h-5 w-5 text-indigo-700" />,
      cardTone: 'border-indigo-200 hover:border-indigo-400 hover:bg-indigo-50/40',
      iconTone: 'bg-indigo-100',
      badgeTone: 'border-indigo-200 bg-indigo-50 text-indigo-800',
      onClick: () => selectLeftOption('monthly_emis'),
    },
    {
      title: 'Expenses (Ghar / Vyapar)',
      badge: 'Member Split',
      desc: 'Ghar Kharch & Vyapar Kharch tagged by Suraj / Jagdish / Sanjay — never mixed into Vyapar Commission',
      icon: <Receipt className="h-5 w-5 text-emerald-700" />,
      cardTone: 'border-emerald-200 hover:border-emerald-400 hover:bg-emerald-50/40',
      iconTone: 'bg-emerald-100',
      badgeTone: 'border-emerald-200 bg-emerald-50 text-emerald-800',
      onClick: () => selectLeftOption('expenses_split'),
    },
    {
      title: 'CDM Cash→Transfer (3-Leg)',
      badge: `${sidebarPreviewMetrics.cdmBatchCount} Batches`,
      desc: 'High-value cash → CDM/Bank deposit → Transfer out under 1 batch ID with atomic Undo/Redo',
      icon: <Layers className="h-5 w-5 text-cyan-700" />,
      cardTone: 'border-cyan-200 hover:border-cyan-400 hover:bg-cyan-50/40',
      iconTone: 'bg-cyan-100',
      badgeTone: 'border-cyan-200 bg-cyan-50 text-cyan-800',
      onClick: () => selectLeftOption('cdm_triple_entry'),
    },
  ];

  const displayedTodayEntries = showAllToday ? todayTransactions : last5TodayEntries;
  const selectedTodayTxs = displayedTodayEntries.filter((tx) => todaySelectedIds[tx.id]);
  const allTodaySelected =
    displayedTodayEntries.length > 0 &&
    selectedTodayTxs.length === displayedTodayEntries.length;

  const toggleAllToday = () => {
    if (allTodaySelected) {
      setTodaySelectedIds({});
    } else {
      const next: Record<number, boolean> = {};
      for (const tx of displayedTodayEntries) next[tx.id] = true;
      setTodaySelectedIds(next);
    }
  };

  const mobileHubProps: MobileHubProps = {
    activeTab,
    staff,
    onChangeStaff: setStaff,
    accountsCount: accounts.length,
    khatabookCount: standaloneKhatabookEntries.length,
    customerRegisterCount: customerRegisterEntries.length,
    walkInKycCount: walkInCustomers.length,
    pendingAlertsCount,
    scannersCount: scanners.length,
    recoverableCount: recoverableAccounts.length,
    undoCount: undoStack.length,
    redoCount: redoStack.length,
    hasBatchUndo: Boolean(latestBatchUndoAction),
    hasApiKey,
    syncSource,
    bgSyncing,
    loading,
    pushingToCloud,
    downloadingZip,
    cloudAccountCount,
    lastSyncedAt,
    dbError,
    onOpenKioskPreset: (preset) => navigateToTab('overview', { kioskPreset: preset }),
    onOpenUpiHub: (sub) => navigateToTab('upi_hub', { upiSub: sub }),
    onOpenAccounts: (opts) =>
      navigateToTab('accounts', {
        accountsSub: opts?.sub || 'buckets',
        accountsBucket: opts?.bucket,
      }),
    onOpenLedger: () => navigateToTab('ledger'),
    onOpenKhatabook: () => navigateToTab('khatabook'),
    onOpenClosing: (sub) => navigateToTab('closing', { closingSub: sub || 'daily' }),
    onOpenCustomerRegister: () => navigateToTab('customer_register'),
    onOpenAlerts: () => navigateToTab('alerts'),
    onOpenScanner: (mode) => navigateToTab('scanner', { scannerMode: mode }),
    onOpenBalanceHistory: () => openBalanceHistoryModal(null),
    onOpenUndo: () => {
      if (!latestUndoAny) return;
      setPendingUndoRedo({
        direction: 'undo',
        action: latestUndoAny,
        scopeLabel: 'Last Action',
      });
    },
    onOpenRedo: () => {
      if (!latestRedoAny) return;
      setPendingUndoRedo({
        direction: 'redo',
        action: latestRedoAny,
        scopeLabel: 'Redo Last Undone',
      });
    },
    onOpenBatchUndo: () => {
      if (!latestBatchUndoAction) return;
      setPendingUndoRedo({
        direction: 'undo',
        action: latestBatchUndoAction,
        scopeLabel: 'Full Import Batch',
      });
    },
    onSyncCloud: handleSyncLatestFromCloud,
    onPushCloud: handlePushCurrentStateToCloud,
    onOpenReports: () => setReportsModalOpen(true),
    onSendWhatsApp: sendWhatsAppOverviewReport,
    onOpenAssistant: () => setAssistantOpen(true),
    onOpenVoice: (mode) => {
      setVoiceModalMode(mode);
      setVoiceModalOpen(true);
    },
    onOpenApiKeyModal: () => setApiKeyModalOpen(true),
    onDownloadZip: async () => {
      if (downloadingZip) return;
      setDownloadingZip(true);
      try {
        await downloadVerifiedZip();
        showToast('Full App Source ZIP downloaded cleanly!');
      } catch (err) {
        setDbError(
          err instanceof Error ? `ZIP download failed: ${err.message}` : 'ZIP download failed.'
        );
      } finally {
        setDownloadingZip(false);
      }
    },
  };

  return (
    <div className="pastel-hisab-canvas min-h-screen overflow-x-hidden pb-6 md:pb-8">
      {/* 1. Exact Visual Header (Mobile Blue Banner + Desktop Crisp Toolbar) */}
      <header className="sticky top-0 z-30 no-print">
        {/* Mobile Header matching Mobile Blueprint + Guaranteed Visible Hide/Show Sidebar Bar */}
        <div className="md:hidden bg-gradient-to-r from-blue-700 via-indigo-700 to-blue-600 text-white px-2.5 py-2 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setLeftMenuMobileOpen((prev) => !prev)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white hover:bg-white/25"
                aria-label={leftMenuMobileOpen ? 'Hide Sidebar Menu' : 'Show Sidebar Menu'}
              >
                <Menu className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => selectLeftOption('dashboard_overview')}
                className="min-w-0 text-left"
              >
                <div className="font-display text-xs font-extrabold tracking-tight leading-tight">
                  Dhanlaxmi Smart Hisab AI 🇮🇳
                </div>
                <div className="text-[9.5px] text-blue-100 leading-tight">
                  CSC &amp; Sewa Kendra | {staff === 'Suraj' ? 'Suraj Kumar' : staff}
                </div>
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleSyncLatestFromCloud}
                disabled={loading || bgSyncing}
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold whitespace-nowrap ${
                  syncSource === 'local_cache' || dbError
                    ? 'bg-amber-400 text-amber-950'
                    : 'bg-emerald-500 text-white'
                }`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-white" />
                {bgSyncing || loading
                  ? 'Syncing'
                  : syncSource === 'local_cache'
                  ? 'Cache'
                  : `Live Sync${
                      lastSyncedAt
                        ? ` · ${new Date(lastSyncedAt).toLocaleTimeString('en-IN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}`
                        : ''
                    }`}
              </button>
              <button
                type="button"
                onClick={() => selectLeftOption('live_sync')}
                className="relative inline-flex h-7 w-7 items-center justify-center rounded-full bg-white/15 text-amber-300"
                aria-label="Live Alerts & Sync"
              >
                <Bell className="h-3.5 w-3.5" />
                {pendingAlertsCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-rose-500 text-[8px] font-extrabold text-white">
                    {pendingAlertsCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  const order: StaffMember[] = ['Suraj', 'Sanjay', 'Bhai'];
                  const next = order[(order.indexOf(staff) + 1) % order.length];
                  setStaff(next);
                  showToast(`Operator switched to ${next === 'Suraj' ? 'Suraj Kumar' : next}`);
                }}
                title="Tap to switch operator"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/60 bg-sky-200 text-blue-950 font-bold text-[10px]"
              >
                <UserCheck className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Dedicated Mobile Top Bar Row with Guaranteed Visible "Show Sidebar" / "Hide Sidebar" Button */}
          <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-white/20 pt-1.5">
            <button
              type="button"
              onClick={() => setLeftMenuMobileOpen((prev) => !prev)}
              aria-expanded={leftMenuMobileOpen}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-extrabold shadow-xs transition-colors whitespace-nowrap ${
                leftMenuMobileOpen
                  ? 'bg-amber-300 text-amber-950 hover:bg-amber-200'
                  : 'bg-white text-blue-800 hover:bg-blue-50'
              }`}
            >
              {leftMenuMobileOpen ? (
                <>
                  <PanelLeftClose className="h-3.5 w-3.5 shrink-0" />
                  <span>Hide Sidebar</span>
                </>
              ) : (
                <>
                  <PanelLeftOpen className="h-3.5 w-3.5 shrink-0" />
                  <span>Show Sidebar</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => selectLeftOption('cash_galla')}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/25 border border-emerald-300/40 px-2 py-1 text-[10.5px] font-bold text-white tabular-nums whitespace-nowrap"
            >
              <Banknote className="h-3 w-3 text-emerald-200 shrink-0" />
              <span>Cash Galla: {loading ? '...' : formatINR(cashGallaDisplay)}</span>
            </button>
          </div>
        </div>

        {/* Desktop Header matching PC Blueprint */}
        <div className="hidden md:block border-b border-slate-200/90 bg-white/95 backdrop-blur-md">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-5 py-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={toggleDesktopSidebarHidden}
                aria-expanded={!desktopSidebarHidden}
                aria-label={desktopSidebarHidden ? 'Show Sidebar' : 'Hide Sidebar'}
                title={
                  desktopSidebarHidden
                    ? 'Show Left Navigation Sidebar'
                    : 'Hide Left Sidebar & Expand Workspace'
                }
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition-all whitespace-nowrap shadow-2xs ${
                  desktopSidebarHidden
                    ? 'border-blue-600 bg-gradient-to-r from-blue-600 to-indigo-600 text-white hover:from-blue-700 hover:to-indigo-700 shadow-sm'
                    : 'border-indigo-200 bg-indigo-50/90 text-indigo-800 hover:bg-indigo-100'
                }`}
              >
                {desktopSidebarHidden ? (
                  <>
                    <PanelLeftOpen className="h-4 w-4 shrink-0" />
                    <span>Show Sidebar</span>
                  </>
                ) : (
                  <>
                    <PanelLeftClose className="h-4 w-4 shrink-0 text-indigo-600" />
                    <span>Hide Sidebar</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => selectLeftOption('dashboard_overview')}
                className="flex items-center gap-2.5 text-left min-w-0"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-lg shadow-2xs">
                  🇮🇳
                </span>
                <span className="min-w-0">
                  <span className="block font-display text-base font-extrabold tracking-tight text-slate-900 truncate">
                    DHANLAXMI SMART HISAB AI
                  </span>
                  <span className="block text-[11px] font-medium text-slate-500 truncate">
                    CSC, AEPS &amp; Sewa Kendra Digital Ledger
                  </span>
                </span>
              </button>

              <div className="flex flex-col items-start gap-0.5 pl-1 shrink-0">
                <button
                  type="button"
                  onClick={handleSyncLatestFromCloud}
                  disabled={loading || bgSyncing}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition-colors whitespace-nowrap ${
                    syncSource === 'local_cache' || dbError
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                  }`}
                >
                  {bgSyncing || loading ? (
                    <RefreshCw className="h-3 w-3 animate-spin" />
                  ) : syncSource === 'local_cache' || dbError ? (
                    <CloudOff className="h-3 w-3 text-amber-700" />
                  ) : (
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  )}
                  <span>
                    {bgSyncing || loading
                      ? 'Syncing...'
                      : syncSource === 'local_cache'
                      ? 'Local Cache'
                      : `Live Sync${
                          lastSyncedAt
                            ? ` • ${new Date(lastSyncedAt).toLocaleTimeString('en-IN', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}`
                            : ''
                        }`}
                  </span>
                </button>
                <div className="flex items-center gap-2.5 text-[11px] font-medium text-slate-500 pl-0.5">
                  <span className="inline-flex items-center gap-1">
                    <span>Operator:</span>
                    <select
                      aria-label="Operator Staff"
                      value={staff}
                      onChange={(e) => setStaff(e.target.value as StaffMember)}
                      className="bg-transparent font-bold text-slate-700 focus:outline-none cursor-pointer"
                    >
                      <option value="Suraj">Suraj Kumar</option>
                      <option value="Sanjay">Sanjay</option>
                      <option value="Bhai">Bhai</option>
                    </select>
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="font-semibold text-slate-600">Shop ID: {SHOP_ID}</span>
                </div>
              </div>
            </div>

            {/* Right Top Live Pills + Undo Last */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => selectLeftOption('cash_galla')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 tabular-nums whitespace-nowrap"
              >
                <Banknote className="h-3.5 w-3.5 text-emerald-600" />
                <span>
                  Cash Galla: {loading ? '...' : `${formatINR(cashGallaDisplay)} Dr.`}
                </span>
              </button>
              <button
                type="button"
                onClick={() => selectLeftOption('assets_24x7')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50/90 px-3 py-1.5 text-xs font-bold text-sky-900 hover:bg-sky-100 tabular-nums whitespace-nowrap"
              >
                <Wallet className="h-3.5 w-3.5 text-sky-600" />
                <span>
                  Portal Pool: {loading ? '...' : `${formatINR(totals.portalTotal)} Dr.`}
                </span>
              </button>
              <button
                type="button"
                onClick={() => selectLeftOption('vyapar_comm')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/95 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 tabular-nums whitespace-nowrap"
              >
                <IndianRupee className="h-3.5 w-3.5 text-amber-600" />
                <span>
                  Today&apos;s Vyapar Comm:{' '}
                  {loading ? '...' : formatINR(todayItrSummary.totalCommissionEarned)}
                </span>
              </button>
              <button
                type="button"
                disabled={!latestUndoAny && !overallLatestReversibleTx}
                onClick={() => {
                  if (latestUndoAny) {
                    setPendingUndoRedo({
                      direction: 'undo',
                      action: latestUndoAny,
                      scopeLabel: latestUndoAny.isBatchImport ? 'Full Import Batch' : 'Last Action',
                    });
                  } else if (overallLatestReversibleTx) {
                    requestTxAction('undo', [overallLatestReversibleTx]);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap shadow-2xs"
              >
                <Undo2 className="h-3.5 w-3.5 text-slate-600" />
                <span>Undo Last</span>
              </button>
              <PWAInstallButton />
            </div>
          </div>
        </div>
      </header>

      {/* Workspace Shell: Left Menu + Full-Width Main Viewport when Sidebar Hidden */}
      <div className={desktopSidebarHidden ? 'flex w-full' : 'mx-auto flex w-full max-w-[1440px]'}>
        <VerticalLeftMenu
          activeOption={activeOption}
          onSelectOption={(opt) => {
            if (opt === 'rozamel_scan') {
              selectLeftOption(opt, { scannerMode: 'universal' });
            } else {
              selectLeftOption(opt);
            }
          }}
          mobileOpen={leftMenuMobileOpen}
          onCloseMobile={() => setLeftMenuMobileOpen(false)}
          desktopSidebarHidden={desktopSidebarHidden}
          onToggleDesktopSidebarHidden={toggleDesktopSidebarHidden}
          staff={staff}
          onChangeStaff={setStaff}
          assetsTotal={totals.bucket1Assets}
          udhariTotal={totals.bucket2Udhari}
          loansTotal={totals.bucket3Liabilities}
          vyaparTotal={totals.vyaparKhataTotal}
          cashGallaRaw={
            accounts.find((a) => a.name.toLowerCase().includes('cash galla'))?.balance ?? 0
          }
          kycCount={walkInCustomers.length}
          registerCount={customerRegisterEntries.length}
          khatabookCount={standaloneKhatabookEntries.length}
          undoCount={undoStack.length}
          redoCount={redoStack.length}
          hasBatchUndo={Boolean(latestBatchUndoAction)}
          checkpointsCount={balanceHistory.length}
          pendingAlertsCount={pendingAlertsCount}
          syncSource={syncSource}
          dbError={dbError}
          previewMetrics={sidebarPreviewMetrics}
        />

        {/* Main Content (Strictly 100% width on Mobile & when Desktop Sidebar is hidden) */}
        <main className="w-full flex-1 min-w-0 px-3 sm:px-6 py-3 sm:py-5 space-y-4 sm:space-y-5">
          {/* Active Tab Viewport Anchor (Smooth Auto-Scroll Target) */}
          <div ref={workspaceAnchorRef} className="scroll-mt-20" />

          {toastMsg && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 sm:px-4 py-2.5 text-xs font-semibold text-emerald-900">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                {toastMsg}
              </span>
              <button
                type="button"
                onClick={() => setToastMsg('')}
                className="text-emerald-700 hover:text-emerald-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {dbError && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 sm:px-4 py-3 text-xs sm:text-sm text-rose-800">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Supabase sync error: {dbError}</span>
            </div>
          )}

          {activeOption !== 'dashboard_overview' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sky-200/85 bg-white/90 backdrop-blur-xs px-3.5 sm:px-4 py-2.5 shadow-xs no-print">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setLeftMenuMobileOpen(true)}
                  className="inline-flex md:hidden min-h-[36px] items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-bold text-blue-800"
                >
                  <Menu className="h-3.5 w-3.5" />
                  Menu
                </button>
                <button
                  type="button"
                  onClick={() => selectLeftOption('dashboard_overview')}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-800 hover:bg-blue-100 shrink-0"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Overview
                </button>
                <h1 className="text-sm sm:text-base font-extrabold text-blue-950 truncate">
                  {LEFT_MENU_OPTION_LABELS[activeOption]}
                </h1>
              </div>
              <div className="text-[11px] font-semibold text-slate-500">
                Staff: <strong className="text-slate-800">{staff}</strong>
              </div>
            </div>
          )}

          {lastBalanceUpdate && (
            <div className="rounded-2xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-blue-900">
                    Live Supabase Sync ({lastBalanceUpdate.actionLabel}):
                  </span>
                  {lastBalanceUpdate.changes.map((c) => {
                    const accObj = accMap[c.accountId];
                    const afterMeta = accObj
                      ? getAccountVisualMeta({ ...accObj, balance: c.afterRaw })
                      : null;
                    return (
                      <span
                        key={c.accountId}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2.5 py-1 font-mono font-semibold text-slate-800"
                      >
                        <span className="font-sans font-bold text-slate-900">{c.accountName}:</span>
                        <span className="text-slate-500">{c.beforeLabel}</span>
                        <ArrowRight className="h-3 w-3 text-slate-400" />
                        <span className={afterMeta ? afterMeta.textClass : 'text-blue-800 font-bold'}>
                          {c.afterLabel}
                        </span>
                      </span>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] font-bold text-slate-700 tabular-nums">
                  <span>Live 24×7 Assets: {formatINR(totals.bucket1Assets)}</span>
                  {parsedTargetRegister !== null && (
                    <span>
                      · Target Diff: {formatINR(parsedTargetRegister - totals.bucket1Assets, true)}
                    </span>
                  )}
                  {(() => {
                    const bannerTxs = lastBalanceUpdate.txIds?.length
                      ? transactions.filter((t) => lastBalanceUpdate.txIds!.includes(t.id))
                      : [];
                    if (bannerTxs.length === 0) return null;
                    return (
                      <button
                        type="button"
                        onClick={() => requestTxAction('undo', bannerTxs)}
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 font-sans text-[11px] font-bold text-white hover:bg-amber-700"
                      >
                        <Undo2 className="h-3 w-3" />
                        Undo This Update
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => setLastBalanceUpdate(null)}
                    className="rounded p-0.5 text-slate-400 hover:bg-white hover:text-slate-800"
                    aria-label="Dismiss live update status"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeOption === 'dashboard_overview' && (
            <>
              {/* Compact Pending Alert Strip when alerts exist */}
              {pendingAlertsCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50/95 px-3.5 py-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <Bell className="h-4 w-4 text-amber-800 shrink-0" />
                    <span className="text-xs font-bold text-amber-950 truncate">
                      {pendingAlertsCount} Pending Bank/UPI Alert(s) —{' '}
                      {formatINR(alerts.find((a) => a.status === 'pending')?.detected_amount || 0)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => selectLeftOption('live_sync')}
                    className="rounded-xl bg-amber-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-amber-800 whitespace-nowrap"
                  >
                    Review Alerts →
                  </button>
                </div>
              )}

              {/* MOBILE DASHBOARD (SBI YONO & HDFC Colorful Banking Style — Full Width, Zero Clipping) */}
              <div className="md:hidden space-y-3">
                {/* Top 3 Vibrant Gradient Balance Pills (2+1 layout so full rupee totals never truncate) */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => selectLeftOption('cash_galla')}
                    className="rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-3 py-2.5 text-left text-white shadow-xs"
                  >
                    <div className="text-[10px] font-semibold text-emerald-50 leading-tight">
                      Cash Galla
                    </div>
                    <div className="mt-1 font-mono text-xs font-extrabold tabular-nums break-words leading-tight">
                      {loading ? '...' : `${formatINR(cashGallaDisplay)} Dr.`}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => selectLeftOption('assets_24x7')}
                    className="rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 px-3 py-2.5 text-left text-white shadow-xs"
                  >
                    <div className="text-[10px] font-semibold text-blue-50 leading-tight">
                      24x7 Assets
                    </div>
                    <div className="mt-1 font-mono text-xs font-extrabold tabular-nums break-words leading-tight">
                      {loading ? '...' : `${formatINR(totals.bucket1Assets)} Dr.`}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => selectLeftOption('vyapar_comm')}
                    className="col-span-2 flex items-center justify-between gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-3 py-2 text-left text-white shadow-xs"
                  >
                    <span className="text-[11px] font-bold text-amber-50">
                      Today&apos;s Vyapar Commission
                    </span>
                    <span className="font-mono text-sm font-extrabold tabular-nums">
                      {loading ? '...' : formatINR(todayItrSummary.totalCommissionEarned)}
                    </span>
                  </button>
                </div>

                {/* Dashboard Overview Greeting */}
                <div className="px-0.5">
                  <h1 className="font-display text-base font-extrabold text-slate-900">
                    Welcome back, {staff === 'Suraj' ? 'Suraj Kumar' : staff}! 👋
                  </h1>
                  <p className="text-[11px] text-slate-600 leading-snug mt-0.5">
                    Dhanlaxmi Digital Kiosk &amp; Bank Seva Kendra
                  </p>
                </div>

                {/* Dhanlaxmi AI Voice & Smart Command Bar (Mobile) */}
                <DhanlaxmiSmartCommandBar
                  compact
                  contextHint="dashboard"
                  accounts={hydratedAccounts}
                  emiSchedules={monthlyEmis}
                  accountMobiles={accountMobiles}
                  onExecuteSmartCommand={handleExecuteSmartCommand}
                />

                {/* Due Reminders Strip (Mobile) */}
                {(sidebarPreviewMetrics.udhariDueCount > 0 || sidebarPreviewMetrics.monthlyEmiDueCount > 0) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 via-orange-50 to-indigo-50 px-3 py-2 text-[11px]">
                    <div className="flex items-center gap-1.5 font-bold text-amber-950">
                      <BellRing className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                      <span>
                        {sidebarPreviewMetrics.udhariDueCount > 0 &&
                          `${sidebarPreviewMetrics.udhariDueCount} Udhari Due`}
                        {sidebarPreviewMetrics.udhariDueCount > 0 &&
                          sidebarPreviewMetrics.monthlyEmiDueCount > 0 &&
                          ' · '}
                        {sidebarPreviewMetrics.monthlyEmiDueCount > 0 &&
                          `${sidebarPreviewMetrics.monthlyEmiDueCount} EMI Due`}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {sidebarPreviewMetrics.udhariDueCount > 0 && (
                        <button
                          type="button"
                          onClick={() => selectLeftOption('udhari_market')}
                          className="rounded-lg bg-amber-600 px-2 py-1 text-[10px] font-bold text-white"
                        >
                          Udhari Remind
                        </button>
                      )}
                      {sidebarPreviewMetrics.monthlyEmiDueCount > 0 && (
                        <button
                          type="button"
                          onClick={() => selectLeftOption('monthly_emis')}
                          className="rounded-lg bg-indigo-600 px-2 py-1 text-[10px] font-bold text-white"
                        >
                          Pay EMI
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* HERO BANKING BUCKETS CARD STACK (All 3 Buckets + Vyapar) */}
                <div className="space-y-2">
                  <div className="text-[10px] font-extrabold tracking-wide text-slate-700 uppercase px-0.5">
                    HERO BANKING BUCKETS CARD STACK
                  </div>

                  {/* 1. 24x7 Apne Assets */}
                  <div className="rounded-2xl bg-gradient-to-br from-emerald-600 via-emerald-500 to-teal-600 p-3.5 text-white shadow-sm space-y-2">
                    <button
                      type="button"
                      onClick={() => selectLeftOption('assets_24x7')}
                      className="w-full text-left"
                    >
                      <div className="text-[11px] font-bold text-emerald-50">
                        24x7 Apne Assets (कुल संपत्ति)
                      </div>
                      <div className="mt-0.5 font-display text-2xl font-extrabold tabular-nums tracking-tight">
                        {loading ? '...' : `${formatINR(totals.bucket1Assets)} Dr.`}
                      </div>
                      <div className="text-[10px] font-medium text-emerald-50/95">
                        {totals.b1Count} Accounts • Galla &amp; Banks • Verified Sync
                      </div>
                    </button>
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          const cashAcc = findCashGallaAccount(accounts);
                          if (cashAcc) setPassbookAccount(cashAcc);
                          else selectLeftOption('assets_24x7');
                        }}
                        className="rounded-lg bg-white/20 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-white/30"
                      >
                        Passbook
                      </button>
                      <button
                        type="button"
                        onClick={() => selectLeftOption('ledger')}
                        className="rounded-lg bg-white/20 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-white/30"
                      >
                        Statement
                      </button>
                      <button
                        type="button"
                        onClick={() => selectLeftOption('closing', { closingSub: 'daily' })}
                        className="rounded-lg bg-white/20 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-white/30"
                      >
                        Cash Tally
                      </button>
                    </div>
                  </div>

                  {/* 2. Udhari (Market) */}
                  <div className="rounded-2xl bg-gradient-to-br from-amber-500 via-amber-500 to-yellow-600 p-3.5 text-white shadow-sm space-y-2">
                    <button
                      type="button"
                      onClick={() => selectLeftOption('udhari_market')}
                      className="w-full text-left"
                    >
                      <div className="text-[11px] font-bold text-amber-50">
                        Udhari (Market) (मार्केट उधारी)
                      </div>
                      <div className="mt-0.5 font-display text-2xl font-extrabold tabular-nums tracking-tight">
                        {loading ? '...' : `${formatINR(totals.bucket2Udhari)} Dr.`}
                      </div>
                      <div className="text-[10px] font-medium text-amber-50/95">
                        {totals.b2Count} Customers • Market Receivable
                      </div>
                    </button>
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => selectLeftOption('udhari_market')}
                        className="rounded-lg bg-white/20 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-white/30"
                      >
                        Khata List
                      </button>
                      <button
                        type="button"
                        onClick={() => selectLeftOption('udhari_market')}
                        className="rounded-lg bg-white/20 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-white/30"
                      >
                        Settle
                      </button>
                      <button
                        type="button"
                        onClick={() => selectLeftOption('udhari_market')}
                        className="rounded-lg bg-white/20 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-white/30"
                      >
                        Remind{sidebarPreviewMetrics.udhariDueCount > 0 ? ` (${sidebarPreviewMetrics.udhariDueCount})` : ''}
                      </button>
                    </div>
                  </div>

                  {/* 3. Loans / Dena */}
                  <div className="rounded-2xl bg-gradient-to-br from-blue-600 via-blue-600 to-indigo-700 p-3.5 text-white shadow-sm space-y-2">
                    <button
                      type="button"
                      onClick={() => selectLeftOption('loans_dena')}
                      className="w-full text-left"
                    >
                      <div className="text-[11px] font-bold text-blue-50">
                        Loans / Dena (ऋण व देनदारी)
                      </div>
                      <div className="mt-0.5 font-display text-2xl font-extrabold tabular-nums tracking-tight">
                        {loading ? '...' : `${formatINR(totals.bucket3Liabilities)} Cr.`}
                      </div>
                      <div className="text-[10px] font-medium text-blue-100">
                        {totals.b3Count} Loan Accounts • {sidebarPreviewMetrics.monthlyEmiCount} Monthly EMIs
                      </div>
                    </button>
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => selectLeftOption('loans_dena')}
                        className="rounded-lg bg-white/20 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-white/30"
                      >
                        Repayments
                      </button>
                      <button
                        type="button"
                        onClick={() => selectLeftOption('closing', { closingSub: 'ca_itr' })}
                        className="rounded-lg bg-white/20 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-white/30"
                      >
                        Interest
                      </button>
                      <button
                        type="button"
                        onClick={() => selectLeftOption('monthly_emis')}
                        className="rounded-lg bg-white/20 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-white/30"
                      >
                        Monthly EMIs{sidebarPreviewMetrics.monthlyEmiDueCount > 0 ? ` (${sidebarPreviewMetrics.monthlyEmiDueCount})` : ''}
                      </button>
                    </div>
                  </div>

                  {/* 4. Today's Vyapar Commission (AEPS/DMT + Photocopy Split) */}
                  <div className="rounded-2xl bg-gradient-to-br from-orange-500 via-orange-600 to-red-500 p-3.5 text-white shadow-sm space-y-2">
                    <button
                      type="button"
                      onClick={() => selectLeftOption('vyapar_comm')}
                      className="w-full text-left"
                    >
                      <div className="text-[11px] font-bold text-orange-50">
                        Today&apos;s Vyapar Commission
                      </div>
                      <div className="mt-0.5 font-display text-2xl font-extrabold tabular-nums tracking-tight">
                        {loading ? '...' : formatINR(todayItrSummary.totalCommissionEarned)}
                      </div>
                      <div className="text-[10px] font-medium text-orange-50/95 tabular-nums">
                        AEPS &amp; DMT: {formatINR(Math.max(0, totals.vyaparAepsTotal))} | Photocopy:{' '}
                        {formatINR(Math.max(0, totals.vyaparPhotocopyTotal))} |{' '}
                        {todayKioskCounters.commTxnCount} Txn
                      </div>
                    </button>
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => selectLeftOption('vyapar_comm')}
                        className="rounded-lg bg-white/20 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-white/30"
                      >
                        Vyapar Ledger
                      </button>
                      <button
                        type="button"
                        onClick={() => selectLeftOption('vyapar_photocopy')}
                        className="rounded-lg bg-white/20 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-white/30"
                      >
                        Post Photocopy
                      </button>
                    </div>
                  </div>
                </div>

                {/* QUICK BANKING ACTIONS */}
                <div className="rounded-2xl border border-slate-200/90 bg-white/95 p-3 shadow-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] font-extrabold text-slate-900">
                      Quick Banking &amp; Kiosk Actions
                    </div>
                    <div className="text-[10px] font-semibold text-slate-500 tabular-nums">
                      Today: {todayTransactions.length} Txn
                    </div>
                  </div>
                  <KioskDeskIllustrations onSelectService={selectLeftOption} variant="mobile" />
                </div>

                {/* EVENING REGISTER CASH TALLY & RECONCILIATION */}
                <DashboardEveningTallyCard
                  compact
                  cashGallaDisplay={cashGallaDisplay}
                  assetsTotal={totals.bucket1Assets}
                  vyaparPhotocopyTotal={totals.vyaparPhotocopyTotal}
                  mainUpiBankLabel={
                    mainUpiBankAccount
                      ? `${mainUpiBankAccount.name} (${formatRawBalance(mainUpiBankAccount.balance)})`
                      : `Assets (${formatINR(totals.bucket1Assets)} Dr.)`
                  }
                  onPostEveningDiffToVyaparPhotocopy={handlePostEveningDiffToVyaparPhotocopy}
                  onOpenFullClosing={() => selectLeftOption('closing', { closingSub: 'daily' })}
                />
              </div>

              {/* DESKTOP DASHBOARD (SBI YONO & HDFC Style Colorful Light-Mode) */}
              <div className="hidden md:block space-y-4">
                {/* 1. Welcome Banner Card */}
                <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white/95 px-6 py-4 shadow-xs">
                  <div>
                    <h1 className="font-display text-xl font-extrabold tracking-tight text-slate-900">
                      Welcome back, {staff === 'Suraj' ? 'Suraj Kumar' : staff}! 👋
                    </h1>
                    <p className="mt-0.5 text-xs font-medium text-slate-600">
                      Dhanlaxmi Digital Kiosk &amp; Bank Seva Kendra — Full 3-Bucket Accounting Desk
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-semibold text-slate-600 tabular-nums">
                    <span>
                      Opening Cash:{' '}
                      <strong className="font-mono text-slate-900">
                        {loading ? '...' : formatINR(cashGallaOpeningDisplay)}
                      </strong>
                    </span>
                    <span className="text-slate-300">·</span>
                    <span>
                      Net Shuddh Hisab:{' '}
                      <strong className="font-mono text-blue-700">
                        {loading ? '...' : formatINR(totals.netShuddhHisab)}
                      </strong>
                    </span>
                  </div>
                </section>

                {/* Dhanlaxmi AI Voice & Smart Command Bar (Desktop) */}
                <DhanlaxmiSmartCommandBar
                  compact
                  contextHint="dashboard"
                  accounts={hydratedAccounts}
                  emiSchedules={monthlyEmis}
                  accountMobiles={accountMobiles}
                  onExecuteSmartCommand={handleExecuteSmartCommand}
                />

                {/* Active Due Reminders Banner (Desktop) */}
                {(sidebarPreviewMetrics.udhariDueCount > 0 || sidebarPreviewMetrics.monthlyEmiDueCount > 0) && (
                  <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 via-orange-50 to-indigo-50 px-4 py-2.5 shadow-xs">
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                      <BellRing className="h-4 w-4 text-amber-600 shrink-0" />
                      <span>
                        Due Alerts:{' '}
                        {sidebarPreviewMetrics.udhariDueCount > 0 &&
                          `${sidebarPreviewMetrics.udhariDueCount} Udhari Customer${
                            sidebarPreviewMetrics.udhariOverdueCount > 0
                              ? ` (${sidebarPreviewMetrics.udhariOverdueCount} Overdue)`
                              : ''
                          }`}
                        {sidebarPreviewMetrics.udhariDueCount > 0 &&
                          sidebarPreviewMetrics.monthlyEmiDueCount > 0 &&
                          ' · '}
                        {sidebarPreviewMetrics.monthlyEmiDueCount > 0 &&
                          `${sidebarPreviewMetrics.monthlyEmiDueCount} Monthly EMI Due`}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {sidebarPreviewMetrics.udhariDueCount > 0 && (
                        <button
                          type="button"
                          onClick={() => selectLeftOption('udhari_market')}
                          className="rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700"
                        >
                          Send Udhari WhatsApp Reminders
                        </button>
                      )}
                      {sidebarPreviewMetrics.monthlyEmiDueCount > 0 && (
                        <button
                          type="button"
                          onClick={() => selectLeftOption('monthly_emis')}
                          className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
                        >
                          Open Monthly EMIs
                        </button>
                      )}
                    </div>
                  </section>
                )}

                {/* 2. TOP ROW — FOUR MAJOR BANKING HERO BUCKET CARDS */}
                <section className="space-y-2">
                  <div className="text-[11px] font-extrabold tracking-wide text-slate-600 uppercase px-0.5">
                    TOP ROW — FOUR MAJOR BANKING HERO BUCKET CARDS (ALL 3 BUCKETS + VYAPAR)
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                    {/* Hero Card 1: Emerald Green — 24x7 Apne Assets */}
                    <div className="rounded-2xl bg-gradient-to-br from-emerald-600 via-emerald-500 to-teal-600 p-4 text-white shadow-sm flex flex-col justify-between gap-3 transition-transform hover:-translate-y-0.5">
                      <button
                        type="button"
                        onClick={() => selectLeftOption('assets_24x7')}
                        className="text-left w-full"
                      >
                        <div className="text-xs font-bold text-emerald-50">
                          24x7 Apne Assets (कुल संपत्ति)
                        </div>
                        <div className="mt-1.5 font-display text-2xl font-extrabold tabular-nums tracking-tight break-words">
                          {loading ? '...' : `${formatINR(totals.bucket1Assets)} Dr.`}
                        </div>
                        <div className="mt-1 text-[11px] font-medium text-emerald-50/95 leading-snug">
                          {totals.b1Count} Accounts • Galla &amp; Banks • Verified Sync
                        </div>
                      </button>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const cashAcc = findCashGallaAccount(accounts);
                            if (cashAcc) setPassbookAccount(cashAcc);
                            else selectLeftOption('assets_24x7');
                          }}
                          className="rounded-lg bg-white/20 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/30"
                        >
                          View Passbook
                        </button>
                        <button
                          type="button"
                          onClick={() => selectLeftOption('ledger')}
                          className="rounded-lg bg-white/20 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/30"
                        >
                          Statement
                        </button>
                        <button
                          type="button"
                          onClick={() => selectLeftOption('closing', { closingSub: 'daily' })}
                          className="rounded-lg bg-white/20 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/30"
                        >
                          Cash Tally
                        </button>
                      </div>
                    </div>

                    {/* Hero Card 2: Warm Amber/Gold — Udhari (Market) */}
                    <div className="rounded-2xl bg-gradient-to-br from-amber-500 via-amber-500 to-yellow-600 p-4 text-white shadow-sm flex flex-col justify-between gap-3 transition-transform hover:-translate-y-0.5">
                      <button
                        type="button"
                        onClick={() => selectLeftOption('udhari_market')}
                        className="text-left w-full"
                      >
                        <div className="text-xs font-bold text-amber-50">
                          Udhari (Market) (मार्केट उधारी)
                        </div>
                        <div className="mt-1.5 font-display text-2xl font-extrabold tabular-nums tracking-tight break-words">
                          {loading ? '...' : `${formatINR(totals.bucket2Udhari)} Dr.`}
                        </div>
                        <div className="mt-1 text-[11px] font-medium text-amber-50/95 leading-snug">
                          {totals.b2Count} Customers •{' '}
                          {sidebarPreviewMetrics.activeUdhariCount} Active Receivable
                        </div>
                      </button>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => selectLeftOption('udhari_market')}
                          className="rounded-lg bg-white/20 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/30"
                        >
                          Khata List
                        </button>
                        <button
                          type="button"
                          onClick={() => selectLeftOption('udhari_market')}
                          className="rounded-lg bg-white/20 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/30"
                        >
                          Settle
                        </button>
                        <button
                          type="button"
                          onClick={() => selectLeftOption('udhari_market')}
                          className="rounded-lg bg-white/20 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/30"
                        >
                          Remind{sidebarPreviewMetrics.udhariDueCount > 0 ? ` (${sidebarPreviewMetrics.udhariDueCount})` : ''}
                        </button>
                      </div>
                    </div>

                    {/* Hero Card 3: Royal Blue — Loans / Dena */}
                    <div className="rounded-2xl bg-gradient-to-br from-blue-600 via-blue-600 to-indigo-700 p-4 text-white shadow-sm flex flex-col justify-between gap-3 transition-transform hover:-translate-y-0.5">
                      <button
                        type="button"
                        onClick={() => selectLeftOption('loans_dena')}
                        className="text-left w-full"
                      >
                        <div className="text-xs font-bold text-blue-50">
                          Loans / Dena (ऋण व देनदारी)
                        </div>
                        <div className="mt-1.5 font-display text-2xl font-extrabold tabular-nums tracking-tight break-words">
                          {loading ? '...' : `${formatINR(totals.bucket3Liabilities)} Cr.`}
                        </div>
                        <div className="mt-1 text-[11px] font-medium text-blue-100 leading-snug">
                          {totals.b3Count} Loan Accounts • {sidebarPreviewMetrics.monthlyEmiCount} Monthly EMIs
                        </div>
                      </button>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => selectLeftOption('loans_dena')}
                          className="rounded-lg bg-white/20 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/30"
                        >
                          Repayments
                        </button>
                        <button
                          type="button"
                          onClick={() => selectLeftOption('closing', { closingSub: 'ca_itr' })}
                          className="rounded-lg bg-white/20 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/30"
                        >
                          Interest
                        </button>
                        <button
                          type="button"
                          onClick={() => selectLeftOption('monthly_emis')}
                          className="rounded-lg bg-white/20 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/30"
                        >
                          Monthly EMIs{sidebarPreviewMetrics.monthlyEmiDueCount > 0 ? ` (${sidebarPreviewMetrics.monthlyEmiDueCount})` : ''}
                        </button>
                      </div>
                    </div>

                    {/* Hero Card 4: Vibrant Orange/Coral — Today's Vyapar Commission */}
                    <div className="rounded-2xl bg-gradient-to-br from-orange-500 via-orange-600 to-red-500 p-4 text-white shadow-sm flex flex-col justify-between gap-3 transition-transform hover:-translate-y-0.5">
                      <button
                        type="button"
                        onClick={() => selectLeftOption('vyapar_comm')}
                        className="text-left w-full"
                      >
                        <div className="text-xs font-bold text-orange-50">
                          Today&apos;s Vyapar Commission
                        </div>
                        <div className="mt-1.5 font-display text-2xl font-extrabold tabular-nums tracking-tight break-words">
                          {loading ? '...' : formatINR(todayItrSummary.totalCommissionEarned)}
                        </div>
                        <div className="mt-1 text-[11px] font-medium text-orange-50/95 tabular-nums leading-snug">
                          AEPS &amp; DMT: {formatINR(Math.max(0, totals.vyaparAepsTotal))} | Photocopy:{' '}
                          {formatINR(Math.max(0, totals.vyaparPhotocopyTotal))} |{' '}
                          {todayKioskCounters.commTxnCount} Txn
                        </div>
                      </button>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => selectLeftOption('vyapar_comm')}
                          className="rounded-lg bg-white/20 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/30"
                        >
                          Vyapar Ledger
                        </button>
                        <button
                          type="button"
                          onClick={() => selectLeftOption('vyapar_photocopy')}
                          className="rounded-lg bg-white/20 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/30"
                        >
                          Post Cash
                        </button>
                      </div>
                    </div>
                  </div>
                </section>

                {/* 3. Quick Banking & Kiosk Actions (SBI YONO & HDFC Corporate Style) */}
                <section className="rounded-2xl border border-slate-200/90 bg-white/95 p-5 shadow-xs space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-base font-extrabold text-slate-900">
                      Quick Banking &amp; Kiosk Actions (SBI YONO &amp; HDFC Style)
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600 tabular-nums">
                      <span>
                        AEPS: {todayKioskCounters.aeps.count} ({formatINR(todayKioskCounters.aeps.amount)})
                      </span>
                      <span className="text-slate-300">·</span>
                      <span>UPI: {todayKioskCounters.upi.count}</span>
                      <span className="text-slate-300">·</span>
                      <span>DMT: {todayKioskCounters.dmt.count}</span>
                      <span className="text-slate-300">·</span>
                      <span>Card: {todayKioskCounters.card.count}</span>
                    </div>
                  </div>
                  <KioskDeskIllustrations onSelectService={selectLeftOption} variant="desktop" />
                </section>

                {/* 4. Evening Register Total Reconciliation & Cash Tally */}
                <DashboardEveningTallyCard
                  cashGallaDisplay={cashGallaDisplay}
                  assetsTotal={totals.bucket1Assets}
                  vyaparPhotocopyTotal={totals.vyaparPhotocopyTotal}
                  mainUpiBankLabel={
                    mainUpiBankAccount
                      ? `${mainUpiBankAccount.name} (${formatRawBalance(mainUpiBankAccount.balance)})`
                      : `Assets (${formatINR(totals.bucket1Assets)} Dr.)`
                  }
                  onPostEveningDiffToVyaparPhotocopy={handlePostEveningDiffToVyaparPhotocopy}
                  onOpenFullClosing={() => selectLeftOption('closing', { closingSub: 'daily' })}
                />
              </div>
            </>
          )}

          {/* Dedicated Section Opened from Bottom Sidebar: Shop Modules & Overview */}
          {activeOption === 'shop_modules' && (
            <section className="space-y-4 rounded-2xl border border-indigo-200 bg-white/95 p-4 sm:p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 pb-3">
                <div>
                  <h2 className="text-base sm:text-lg font-extrabold text-indigo-950">
                    Shop Modules &amp; Dedicated Pages
                  </h2>
                  <p className="text-xs text-slate-600">
                    All 11 Dhanlaxmi Smart Hisab modules, Target ₹ Reconciler, Period Filter &amp; Today&apos;s Entries
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-800">
                    {shopModuleTiles.length} Modules
                  </span>
                  <button
                    type="button"
                    onClick={() => openBalanceHistoryModal(null)}
                    className="inline-flex min-h-[30px] items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-800 hover:bg-blue-100"
                  >
                    <History className="h-3.5 w-3.5" />
                    History{recoverableAccounts.length > 0 ? ` (${recoverableAccounts.length})` : ''}
                  </button>
                </div>
              </div>

              {/* Target Register Check, Period Filter & Net Shuddh Hisab Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50/50 px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-blue-950">
                    Net Shuddh Hisab: {formatINR(totals.netShuddhHisab)}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-700">
                    Profit {formatINR(periodItrSummary.netShopProfit)} · Comm +
                    {formatINR(periodItrSummary.totalCommissionEarned)} ({dateRange.label})
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-700">
                    Inflow {formatINR(periodFlows.assetsIn)} / Outflow {formatINR(periodFlows.assetsOut)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-slate-600 font-semibold whitespace-nowrap">Target Assets ₹</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={targetRegisterTotalInput}
                    onChange={(e) => handleTargetRegisterChange(e.target.value)}
                    placeholder="850974"
                    className="h-7 w-24 rounded-lg border border-blue-200 bg-white px-2 text-right font-mono text-xs font-bold text-slate-800"
                  />
                  {parsedTargetRegister !== null && (
                    <>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          parsedTargetRegister - totals.bucket1Assets === 0
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }`}
                      >
                        Diff: {formatINR(parsedTargetRegister - totals.bucket1Assets, true)}
                      </span>
                      {parsedTargetRegister - totals.bucket1Assets !== 0 && (
                        <button
                          type="button"
                          onClick={() => selectLeftOption('closing', { closingSub: 'daily' })}
                          className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                        >
                          Post Diff → Photocopy &amp; Other
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                  {periodOptions.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPeriod(p.id)}
                      className={`min-h-[30px] rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 ${
                        period === p.id
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-sky-50'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                  {period === 'custom' && (
                    <div className="flex items-center gap-1 pl-1 text-xs">
                      <input
                        type="date"
                        value={customStart}
                        onChange={(e) => setCustomStart(e.target.value)}
                        className="h-8 rounded-lg border border-slate-300 bg-white px-1.5 font-mono text-[11px]"
                      />
                      <span className="text-slate-400">to</span>
                      <input
                        type="date"
                        value={customEnd}
                        onChange={(e) => setCustomEnd(e.target.value)}
                        className="h-8 rounded-lg border border-slate-300 bg-white px-1.5 font-mono text-[11px]"
                      />
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {latestBatchUndoAction && (
                    <button
                      type="button"
                      onClick={() =>
                        setPendingUndoRedo({
                          direction: 'undo',
                          action: latestBatchUndoAction,
                          scopeLabel: 'Full Import Batch',
                        })
                      }
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-xl border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-800 hover:bg-rose-100"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                      Undo Batch
                    </button>
                  )}
                  {(latestUndoBucket1 || latestUndoBucket2 || latestUndoBucket3 || latestUndoAny) && (
                    <button
                      type="button"
                      onClick={() =>
                        setPendingUndoRedo({
                          direction: 'undo',
                          action:
                            latestUndoAny ||
                            latestUndoBucket1 ||
                            latestUndoBucket2 ||
                            latestUndoBucket3!,
                          scopeLabel: 'Last Action',
                        })
                      }
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-900 hover:bg-amber-100"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                      Undo ({undoStack.length})
                    </button>
                  )}
                  {(latestRedoBucket1 || latestRedoBucket2 || latestRedoBucket3 || latestRedoAny) && (
                    <button
                      type="button"
                      onClick={() =>
                        setPendingUndoRedo({
                          direction: 'redo',
                          action:
                            latestRedoAny ||
                            latestRedoBucket1 ||
                            latestRedoBucket2 ||
                            latestRedoBucket3!,
                          scopeLabel: 'Redo Last Undone',
                        })
                      }
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-xl border border-indigo-300 bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-800 hover:bg-indigo-100"
                    >
                      <Redo2 className="h-3.5 w-3.5" />
                      Redo ({redoStack.length})
                    </button>
                  )}
                </div>
              </div>

              {/* Mobile: Grouped Section Cards */}
              <div className="md:hidden space-y-2.5">
                {[
                  {
                    title: 'KIOSK & CARDS',
                    headerTone: 'border-teal-100 bg-teal-50/80 text-teal-900',
                    cardTone: 'border-teal-200',
                    iconBg: 'bg-teal-100',
                    indices: [10],
                  },
                  {
                    title: 'HISAB & BUCKETS',
                    headerTone: 'border-blue-100 bg-blue-50/80 text-blue-900',
                    cardTone: 'border-blue-200',
                    iconBg: 'bg-blue-100',
                    indices: [3, 1, 6, 9],
                  },
                  {
                    title: 'CUSTOMER & KYC',
                    headerTone: 'border-indigo-100 bg-indigo-50/80 text-indigo-900',
                    cardTone: 'border-indigo-200',
                    iconBg: 'bg-indigo-100',
                    indices: [0, 2, 5],
                  },
                  {
                    title: 'IMPORT & SYNC',
                    headerTone: 'border-amber-100 bg-amber-50/80 text-amber-900',
                    cardTone: 'border-amber-200',
                    iconBg: 'bg-amber-100',
                    indices: [4, 7, 8],
                  },
                ].map((group) => (
                  <div
                    key={group.title}
                    className={`rounded-2xl border ${group.cardTone} bg-white overflow-hidden`}
                  >
                    <div className={`border-b px-3.5 py-2 text-xs font-extrabold tracking-wide ${group.headerTone}`}>
                      {group.title}
                    </div>
                    <div className="divide-y divide-slate-100">
                      {group.indices.map((tileIdx) => {
                        const tile = shopModuleTiles[tileIdx];
                        if (!tile) return null;
                        return (
                          <button
                            key={tile.title}
                            type="button"
                            onClick={tile.onClick}
                            className="flex w-full min-h-[56px] items-center gap-3 px-3.5 py-2.5 text-left active:bg-sky-50/60"
                          >
                            <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${group.iconBg}`}>
                              {tile.icon}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-slate-900 truncate">
                                  {tile.title}
                                </span>
                                <span className="font-mono text-[10px] font-semibold text-slate-500 shrink-0">
                                  {tile.badge}
                                </span>
                              </div>
                              <p className="mt-0.5 text-[11px] text-slate-500 truncate">
                                {tile.desc}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop: Colorful 2-Column Overview Grid */}
              <div className="hidden md:grid md:grid-cols-2 gap-3.5">
                {shopModuleTiles.map((tile) => (
                  <button
                    key={tile.title}
                    type="button"
                    onClick={tile.onClick}
                    className={`flex items-start gap-3.5 text-left rounded-2xl border bg-white p-4 transition-colors ${tile.cardTone}`}
                  >
                    <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${tile.iconTone}`}>
                      {tile.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900 truncate">{tile.title}</h3>
                        <span className={`rounded-lg border px-2 py-0.5 font-mono text-[11px] font-bold shrink-0 ${tile.badgeTone}`}>
                          {tile.badge}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600 leading-relaxed">{tile.desc}</p>
                    </div>
                  </button>
                ))}
              </div>

              {/* Shop Tools, AI Assistant, Cloud Sync & Backup */}
              <div className="pt-3 border-t border-indigo-100 space-y-2.5">
                <div className="text-xs font-extrabold tracking-wide text-indigo-950">
                  SHOP TOOLS, AI &amp; CLOUD UTILITIES
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => selectLeftOption('ledger')}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-900 hover:bg-sky-100"
                  >
                    <BookOpen className="h-3.5 w-3.5 text-blue-700" />
                    Full Ledger ({transactions.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAssistantOpen(true)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-900 hover:bg-indigo-100"
                  >
                    <Bot className="h-3.5 w-3.5 text-indigo-700" />
                    AI Hisab Chat
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVoiceModalMode('live');
                      setVoiceModalOpen(true);
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-900 hover:bg-blue-100"
                  >
                    <Mic className="h-3.5 w-3.5 text-blue-700" />
                    Live Hindi Voice
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVoiceModalMode('transcribe');
                      setVoiceModalOpen(true);
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-bold text-violet-900 hover:bg-violet-100"
                  >
                    <AudioLines className="h-3.5 w-3.5 text-violet-700" />
                    Transcribe Audio
                  </button>
                  <button
                    type="button"
                    onClick={() => setApiKeyModalOpen(true)}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold ${
                      hasApiKey
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                    }`}
                  >
                    🔑 {hasApiKey ? 'Gemini Key Ready' : 'Set API Key'}
                  </button>
                  <button
                    type="button"
                    onClick={handleSyncLatestFromCloud}
                    disabled={loading || bgSyncing}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loading || bgSyncing ? 'animate-spin' : ''}`} />
                    Sync Cloud
                  </button>
                  <button
                    type="button"
                    onClick={handlePushCurrentStateToCloud}
                    disabled={pushingToCloud}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                  >
                    <CloudUpload className={`h-3.5 w-3.5 ${pushingToCloud ? 'animate-pulse' : ''}`} />
                    {pushingToCloud ? 'Pushing...' : 'Push to Cloud'}
                  </button>
                  <button
                    type="button"
                    onClick={sendWhatsAppOverviewReport}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                  >
                    📤 WhatsApp Report
                  </button>
                  <button
                    type="button"
                    disabled={downloadingZip}
                    onClick={async () => {
                      if (downloadingZip) return;
                      setDownloadingZip(true);
                      try {
                        await downloadVerifiedZip();
                        showToast('Full App Source ZIP downloaded cleanly!');
                      } catch (err) {
                        setDbError(
                          err instanceof Error
                            ? `ZIP download failed: ${err.message}`
                            : 'ZIP download failed.'
                        );
                      } finally {
                        setDownloadingZip(false);
                      }
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-60"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {downloadingZip ? 'Preparing ZIP...' : 'Download App ZIP'}
                  </button>
                </div>
              </div>

              {/* Last 5 Today's Entries inside Overview */}
              <div className="rounded-2xl border border-sky-200/85 bg-white overflow-hidden shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-100 bg-gradient-to-r from-sky-50/75 via-white to-teal-50/60 px-4 sm:px-5 py-3">
                  <div className="flex items-center gap-3">
                    {displayedTodayEntries.length > 0 && (
                      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allTodaySelected}
                          onChange={toggleAllToday}
                          aria-label="Select all today entries"
                        />
                        <span>All</span>
                      </label>
                    )}
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        {showAllToday ? "All Today's Entries" : "Last 5 Today's Entries"} ({todayTransactions.length})
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Live Supabase feed for today · Select entries for Undo, Edit, or Delete
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {todayTransactions.length > 5 && (
                      <button
                        type="button"
                        onClick={() => setShowAllToday((v) => !v)}
                        className="inline-flex min-h-[32px] items-center rounded-xl border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        {showAllToday ? 'Show Last 5' : `Show All (${todayTransactions.length})`}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => navigateToTab('ledger')}
                      className="text-xs font-semibold text-blue-700 hover:underline"
                    >
                      Open Full Ledger →
                    </button>
                  </div>
                </div>

                {selectedTodayTxs.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50/90 px-4 py-2 text-xs">
                    <span className="font-bold text-amber-950">
                      {selectedTodayTxs.length} entries selected
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          requestTxAction('undo', selectedTodayTxs, () => setTodaySelectedIds({}))
                        }
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-amber-700 px-3 py-1 text-xs font-bold text-white hover:bg-amber-800"
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                        Undo Selected
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          requestTxAction('delete', selectedTodayTxs, () => setTodaySelectedIds({}))
                        }
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-rose-700 px-3 py-1 text-xs font-bold text-white hover:bg-rose-800"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete Selected
                      </button>
                      <button
                        type="button"
                        onClick={() => setTodaySelectedIds({})}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                )}

                {displayedTodayEntries.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500">
                    No entries recorded today yet.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {displayedTodayEntries.map((tx) => {
                      const fromName = accMap[tx.from_account_id]?.name || tx.from_account_id;
                      const toName = accMap[tx.to_account_id]?.name || tx.to_account_id;
                      const txVisual = getTransactionVisualMeta(tx, accMap);
                      const isChecked = Boolean(todaySelectedIds[tx.id]);
                      return (
                        <div
                          key={tx.id}
                          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-2.5 hover:bg-slate-50/70 ${
                            isChecked ? 'bg-amber-50/60' : ''
                          }`}
                        >
                          <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) =>
                                setTodaySelectedIds((prev) => ({
                                  ...prev,
                                  [tx.id]: e.target.checked,
                                }))
                              }
                              aria-label={`Select today entry ${tx.id}`}
                              className="mt-1 sm:mt-0 h-4 w-4 shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                                {tx.from_account_id === tx.to_account_id ? (
                                  <span className={txVisual.toClass}>{fromName}</span>
                                ) : (
                                  <>
                                    <span className={txVisual.fromClass}>{fromName}</span> →{' '}
                                    <span className={txVisual.toClass}>{toName}</span>
                                  </>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {tx.note || tx.source} · {tx.staff} ·{' '}
                                {new Date(tx.created_at).toLocaleTimeString('en-IN', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center justify-between sm:justify-end gap-3 pl-6 sm:pl-0 shrink-0">
                            <div className="sm:text-right font-mono">
                              <div className={`text-sm font-bold tabular-nums ${txVisual.amountClass}`}>
                                {formatINR(tx.amount)}
                              </div>
                              {tx.fee > 0 && (
                                <div className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                                  +{formatINR(tx.fee)} Comm
                                </div>
                              )}
                            </div>
                            <div className="inline-flex items-center gap-1 shrink-0">
                              {accMap[tx.to_account_id || tx.from_account_id] && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const targetAcc =
                                      accMap[tx.to_account_id] || accMap[tx.from_account_id];
                                    if (!targetAcc) return;
                                    setSwipeConvertRequest({
                                      accounts: [targetAcc],
                                      initialMode:
                                        Number(tx.amount || 0) > 0 ? 'swipe_amount' : 'convert_type',
                                      prefillAmount: Number(tx.amount || 0),
                                      prefillNote: `Swipe from Entry #${tx.id} (${tx.note || tx.source})`,
                                    });
                                  }}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-indigo-100 hover:text-indigo-700"
                                  title="Swipe / Convert Type"
                                >
                                  <ArrowLeftRight className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setEditingTx(tx)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-blue-100 hover:text-blue-700"
                                title="Edit Entry"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => requestTxAction('undo', [tx])}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-amber-100 hover:text-amber-800"
                                title="Undo & Revert Balance"
                              >
                                <Undo2 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => requestTxAction('delete', [tx])}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-100 hover:text-rose-700"
                                title="Delete Entry"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          )}

          {(activeOption === 'aeps_withdrawal' ||
            activeOption === 'upi_transfer' ||
            activeOption === 'dmt_transfer' ||
            activeOption === 'credit_debit_card' ||
            activeOption === 'cross_person' ||
            activeOption === 'photo_sign' ||
            activeOption === 'gov_docs') && (
            <QuickEntryPanel
              accounts={accounts}
              transactions={transactions}
              scanners={scanners}
              walkInCustomers={walkInCustomers}
              staff={staff}
              focusedOption={activeOption}
              draftCacheRef={quickEntryDraftRef}
              activePresetRequest={kioskPresetReq}
              prefilledKyc={prefilledKyc}
              onOpenVoiceAi={() => {
                setVoiceModalMode('live');
                setVoiceModalOpen(true);
              }}
              onOpenScannersModal={() => setScannersModalOpen(true)}
              onOpenKycVault={() => selectLeftOption('customer_kyc')}
              onNavigateOption={selectLeftOption}
              onSaveKycDraft={handleSaveKycDraft}
              onTriggerScannerConfirm={enqueueConfirmPopup}
              onRequestPostSectionUpdate={setPostSectionRequest}
              onAttachKycToExistingTx={handleAttachKycToExistingTx}
              onPostEntry={handlePostEntry}
            />
          )}

          {activeOption === 'assets_24x7' && (
            <AccountsDirectory
              accounts={hydratedAccounts}
              transactions={transactions}
              walkInCustomers={walkInCustomers}
              accountMobiles={accountMobiles}
              loadingAccounts={loading || bgSyncing}
              staff={staff}
              lockedBucket="bucket1"
              initialSubTab="buckets"
              categoryFilterReq={accountsCategoryReq}
              bucketFilterReq={accountsBucketReq}
              kycFocusTrigger={kycFocusTrigger}
              prefillNewAccount={prefillNewAccount}
              onForceReload={() => fetchAllData(true, false)}
              onQuickAdjust={handleQuickAdjust}
              onBulkUpdateAccounts={handleBulkUpdateAccounts}
              onRequestTxAction={requestTxAction}
              onSwitchBucket={handleSwitchBucket}
              onCreateAccount={handleCreateAccount}
              onEditAccount={handleEditAccount}
              onUpdateAccountMobile={handleUpdateAccountMobile}
              onDeleteAccount={handleDeleteAccount}
              onOpenPassbook={setPassbookAccount}
              onOpenSwipeConvert={setSwipeConvertRequest}
              onRequestMainPush={setPushModalRequest}
              onSaveKycCustomer={handleSaveKycCustomer}
              onDeleteKycCustomer={handleDeleteKycCustomer}
              onUseKycInCurrentEntry={handleUseKycInEntry}
              onOpenBalanceHistory={(acc) => openBalanceHistoryModal(acc || null)}
            />
          )}

          {activeOption === 'udhari_market' && (
            <div className="space-y-4">
              <DedicatedUdhariSection
                accounts={hydratedAccounts}
                transactions={transactions}
                walkInCustomers={walkInCustomers}
                accountMobiles={accountMobiles}
                udhariReminders={udhariReminders}
                emiSchedules={monthlyEmis}
                staff={staff}
                onSourceToUdhari={handleSourceToUdhari}
                onSaveUdhariReminder={handleSaveUdhariReminder}
                onUpdateAccountMobile={handleUpdateAccountMobile}
                onOpenPassbook={setPassbookAccount}
                onExecuteSmartCommand={handleExecuteSmartCommand}
                onBatchImportUdhari={handleBatchImportUdhari}
                latestBatchUdhariUndo={latestBatchUdhariUndo}
                onUndoBatchUdhariImport={(act) =>
                  setPendingUndoRedo({
                    direction: 'undo',
                    action: act,
                    scopeLabel: 'Batch Udhari List Import',
                  })
                }
              />
              <AccountsDirectory
                accounts={hydratedAccounts}
                transactions={transactions}
                walkInCustomers={walkInCustomers}
                accountMobiles={accountMobiles}
                loadingAccounts={loading || bgSyncing}
                staff={staff}
                lockedBucket="bucket2"
                initialSubTab="buckets"
                categoryFilterReq={accountsCategoryReq}
                bucketFilterReq={accountsBucketReq}
                kycFocusTrigger={kycFocusTrigger}
                prefillNewAccount={prefillNewAccount}
                onForceReload={() => fetchAllData(true, false)}
                onQuickAdjust={handleQuickAdjust}
                onBulkUpdateAccounts={handleBulkUpdateAccounts}
                onRequestTxAction={requestTxAction}
                onSwitchBucket={handleSwitchBucket}
                onCreateAccount={handleCreateAccount}
                onEditAccount={handleEditAccount}
                onUpdateAccountMobile={handleUpdateAccountMobile}
                onDeleteAccount={handleDeleteAccount}
                onOpenPassbook={setPassbookAccount}
                onOpenSwipeConvert={setSwipeConvertRequest}
                onRequestMainPush={setPushModalRequest}
                onSaveKycCustomer={handleSaveKycCustomer}
                onDeleteKycCustomer={handleDeleteKycCustomer}
                onUseKycInCurrentEntry={handleUseKycInEntry}
                onOpenBalanceHistory={(acc) => openBalanceHistoryModal(acc || null)}
              />
            </div>
          )}

          {activeOption === 'monthly_emis' && (
            <MonthlyEmiSection
              accounts={hydratedAccounts}
              emiSchedules={monthlyEmis}
              accountMobiles={accountMobiles}
              staff={staff}
              onSaveEmiSchedule={handleSaveEmiSchedule}
              onDeleteEmiSchedule={handleDeleteEmiSchedule}
              onPayMonthlyEmi={handlePayMonthlyEmi}
              onMarkEmiReminded={handleMarkEmiReminded}
              onOpenPassbook={setPassbookAccount}
              onExecuteSmartCommand={handleExecuteSmartCommand}
              onBatchImportEmis={handleBatchImportEmis}
              latestBatchEmiUndo={latestBatchEmiUndo}
              onUndoBatchEmiImport={(act) =>
                setPendingUndoRedo({
                  direction: 'undo',
                  action: act,
                  scopeLabel: 'Batch EMI Schedule Import',
                })
              }
            />
          )}

          {activeOption === 'loans_dena' && (
            <AccountsDirectory
              accounts={hydratedAccounts}
              transactions={transactions}
              walkInCustomers={walkInCustomers}
              accountMobiles={accountMobiles}
              loadingAccounts={loading || bgSyncing}
              staff={staff}
              lockedBucket="bucket3"
              initialSubTab="buckets"
              categoryFilterReq={accountsCategoryReq}
              bucketFilterReq={accountsBucketReq}
              kycFocusTrigger={kycFocusTrigger}
              prefillNewAccount={prefillNewAccount}
              onForceReload={() => fetchAllData(true, false)}
              onQuickAdjust={handleQuickAdjust}
              onBulkUpdateAccounts={handleBulkUpdateAccounts}
              onRequestTxAction={requestTxAction}
              onSwitchBucket={handleSwitchBucket}
              onCreateAccount={handleCreateAccount}
              onEditAccount={handleEditAccount}
              onUpdateAccountMobile={handleUpdateAccountMobile}
              onDeleteAccount={handleDeleteAccount}
              onOpenPassbook={setPassbookAccount}
              onOpenSwipeConvert={setSwipeConvertRequest}
              onRequestMainPush={setPushModalRequest}
              onSaveKycCustomer={handleSaveKycCustomer}
              onDeleteKycCustomer={handleDeleteKycCustomer}
              onUseKycInCurrentEntry={handleUseKycInEntry}
              onOpenBalanceHistory={(acc) => openBalanceHistoryModal(acc || null)}
            />
          )}

          {(activeOption === 'vyapar_comm' ||
            activeOption === 'vyapar_aeps_dmt' ||
            activeOption === 'vyapar_photocopy') && (
            <FocusedVyaparView
              accounts={hydratedAccounts}
              transactions={transactions}
              initialSection={
                activeOption === 'vyapar_aeps_dmt'
                  ? 'aeps_dmt'
                  : activeOption === 'vyapar_photocopy'
                  ? 'photocopy_other'
                  : 'all'
              }
              onQuickAdjust={handleQuickAdjust}
              onEnsureVyaparAccount={(subKind) =>
                ensureOrFindVyaparAccount(undefined, subKind).then((r) => r.account)
              }
              onOpenPassbook={setPassbookAccount}
              onOpenAccountsVyapar={() =>
                selectLeftOption('assets_24x7', { accountsCategory: 'Vyapar Khata' })
              }
              onOpenEveningClosing={() => selectLeftOption('closing', { closingSub: 'daily' })}
            />
          )}

          {activeOption === 'expenses_split' && (
            <ExpensesSplitSection
              accounts={hydratedAccounts}
              transactions={transactions}
              staff={staff}
              onPostExpense={handlePostExpenseEntry}
              onRequestTxAction={(mode, txs) => requestTxAction(mode, txs)}
              onOpenPassbook={setPassbookAccount}
            />
          )}

          {activeOption === 'cdm_triple_entry' && (
            <CdmTripleEntrySection
              accounts={hydratedAccounts}
              transactions={transactions}
              walkInCustomers={walkInCustomers}
              staff={staff}
              onExecuteCdmBatch={handleExecuteCdmTripleEntry}
              onRequestBatchUndo={(batchTxs) => requestTxAction('undo', batchTxs)}
              onOpenPassbook={setPassbookAccount}
            />
          )}

          {activeOption === 'cash_galla' && (
            <FocusedCashGallaView
              accounts={hydratedAccounts}
              transactions={transactions}
              staff={staff}
              onQuickAdjust={handleQuickAdjust}
              onOpenPassbook={setPassbookAccount}
              onOpenClosing={() => selectLeftOption('closing', { closingSub: 'daily' })}
              onRequestTxAction={(mode, txs) => requestTxAction(mode, txs)}
            />
          )}

          {activeOption === 'customer_kyc' && (
            <AccountsDirectory
              accounts={hydratedAccounts}
              transactions={transactions}
              walkInCustomers={walkInCustomers}
              accountMobiles={accountMobiles}
              loadingAccounts={loading || bgSyncing}
              staff={staff}
              lockedKycOnly
              initialSubTab="kyc"
              categoryFilterReq={accountsCategoryReq}
              bucketFilterReq={accountsBucketReq}
              kycFocusTrigger={kycFocusTrigger}
              prefillNewAccount={prefillNewAccount}
              onForceReload={() => fetchAllData(true, false)}
              onQuickAdjust={handleQuickAdjust}
              onBulkUpdateAccounts={handleBulkUpdateAccounts}
              onRequestTxAction={requestTxAction}
              onSwitchBucket={handleSwitchBucket}
              onCreateAccount={handleCreateAccount}
              onEditAccount={handleEditAccount}
              onUpdateAccountMobile={handleUpdateAccountMobile}
              onDeleteAccount={handleDeleteAccount}
              onOpenPassbook={setPassbookAccount}
              onOpenSwipeConvert={setSwipeConvertRequest}
              onRequestMainPush={setPushModalRequest}
              onSaveKycCustomer={handleSaveKycCustomer}
              onDeleteKycCustomer={handleDeleteKycCustomer}
              onUseKycInCurrentEntry={handleUseKycInEntry}
              onOpenBalanceHistory={(acc) => openBalanceHistoryModal(acc || null)}
            />
          )}

          {activeOption === 'customer_register' && (
            <CustomerRegisterSection
              entries={customerRegisterEntries}
              walkInCustomers={walkInCustomers}
              staff={staff}
              onSaveEntry={handleSaveCustomerRegisterEntry}
              onDeleteEntry={handleDeleteCustomerRegisterEntry}
              onOpenQuickEntry={() => selectLeftOption('aeps_withdrawal')}
            />
          )}

          {activeOption === 'rozamel_scan' && (
            <UniversalScanner
              accounts={accounts}
              transactions={transactions}
              khatabookEntries={standaloneKhatabookEntries}
              staff={staff}
              initialMode={scannerInitialMode}
              scannerCacheRef={scannerCacheRef}
              hasApiKey={hasApiKey}
              onOpenApiKeyModal={() => setApiKeyModalOpen(true)}
              onImportOption1SetBalance={handleImportOption1}
              onImportOption2AppendRows={handleImportOption2}
              onKhatabookMigrate={handleKhatabookMigrate}
              onBatchImportAccounts={handleBatchImportAccounts}
              onMergeExtraShopAccounts={handleMergeExtraShopAccountsToSingleTarget}
              onSaveToKhatabookVault={handleBatchSaveToKhatabookVault}
              onMergeKhatabookVaultAccounts={handleMergeKhatabookVaultPartiesToSingleTarget}
              onOpenPrefilledNewAccount={(draft) => {
                setPrefillNewAccount({ ...draft, nonce: Date.now() });
                selectLeftOption('assets_24x7');
              }}
              onRequestPostSectionUpdate={setPostSectionRequest}
              onRequestBatchPush={setBatchBucketPushRequest}
            />
          )}

          {activeOption === 'khatabook_pdf' && (
            <StandaloneKhatabookSection
              entries={standaloneKhatabookEntries}
              accountModes={khatabookAccountModes}
              onChangeAccountMode={handleChangeKhatabookAccountMode}
              activeStaff={staff}
              onAddEntry={handleAddStandaloneKhatabookEntry}
              onDeleteEntry={handleDeleteStandaloneKhatabookEntry}
              onDeleteEntriesBatch={handleDeleteStandaloneKhatabookEntriesBatch}
              onMergePartiesToSingleTarget={handleMergeKhatabookVaultPartiesToSingleTarget}
              onRequestMainPush={setPushModalRequest}
              onRequestBatchPush={setBatchBucketPushRequest}
              onOpenKhatabookImporter={() =>
                selectLeftOption('rozamel_scan', { scannerMode: 'khatabook' })
              }
            />
          )}

          {activeOption === 'undo_redo' && (
            <FocusedUndoRedoView
              undoStack={undoStack}
              redoStack={redoStack}
              latestBatchUndoAction={latestBatchUndoAction}
              recentReversibleTxs={reversibleTxs.slice(0, 25)}
              accounts={accounts}
              onTriggerUndoRedo={(direction, action, scopeLabel) =>
                setPendingUndoRedo({ direction, action, scopeLabel })
              }
              onRequestTxUndo={(tx) => requestTxAction('undo', [tx])}
              onOpenBalanceHistory={() => selectLeftOption('balance_history')}
            />
          )}

          {activeOption === 'balance_history' && (
            <BalanceHistoryModal
              open
              inline
              checkpoints={balanceHistory}
              accounts={accounts}
              recoverableAccounts={recoverableAccounts}
              canUndoLast={Boolean(latestUndoAny || overallLatestReversibleTx)}
              focusAccount={null}
              restoring={restoringCheckpoint}
              onSaveSnapshotNow={(customLabel) => {
                recordBalanceCheckpoint(
                  customLabel || 'Manual Balance Checkpoint',
                  'manual',
                  accountsRef.current,
                  { force: true }
                );
                showToast('Saved current Date & Time balance snapshot cleanly.');
              }}
              onRestoreCheckpoint={handleRestoreBalanceCheckpoint}
              onRecoverMissingAccounts={handleRecoverMissingAccounts}
              onUndoLast={() => {
                if (latestUndoAny) {
                  setPendingUndoRedo({
                    direction: 'undo',
                    action: latestUndoAny,
                    scopeLabel: latestUndoAny.isBatchImport ? 'Full Batch' : 'Last Action',
                  });
                } else if (overallLatestReversibleTx) {
                  requestTxAction('undo', [overallLatestReversibleTx]);
                }
              }}
              onClose={() => selectLeftOption('dashboard_overview')}
            />
          )}

          {activeOption === 'live_sync' && (
            <FocusedLiveSyncView
              syncSource={syncSource}
              realtimeStatus={realtimeStatus}
              bgSyncing={bgSyncing}
              loading={loading}
              pushingToCloud={pushingToCloud}
              downloadingZip={downloadingZip}
              cloudAccountCount={cloudAccountCount}
              accountsCount={accounts.length}
              lastSyncedAt={lastSyncedAt}
              dbError={dbError}
              hasApiKey={hasApiKey}
              onSyncCloud={handleSyncLatestFromCloud}
              onPushCloud={handlePushCurrentStateToCloud}
              onOpenReports={() => setReportsModalOpen(true)}
              onSendWhatsApp={sendWhatsAppOverviewReport}
              onOpenApiKeyModal={() => setApiKeyModalOpen(true)}
              onDownloadZip={async () => {
                if (downloadingZip) return;
                setDownloadingZip(true);
                try {
                  await downloadVerifiedZip();
                  showToast('Full App Source ZIP downloaded cleanly!');
                } catch (err) {
                  setDbError(
                    err instanceof Error ? `ZIP download failed: ${err.message}` : 'ZIP download failed.'
                  );
                } finally {
                  setDownloadingZip(false);
                }
              }}
              alertsProps={{
                alerts,
                accounts,
                scanners,
                staff,
                autoPostEnabled,
                onToggleAutoPost: toggleAutoPost,
                trustedApps,
                onToggleTrustedApp: toggleTrustedApp,
                soundAlertEnabled,
                onToggleSoundAlert: toggleSoundAlert,
                voiceAlertEnabled,
                onToggleVoiceAlert: toggleVoiceAlert,
                browserNotifEnabled,
                onToggleBrowserNotif: toggleBrowserNotif,
                onOpenScannersModal: () => setScannersModalOpen(true),
                onReviewConfirmAlert: enqueueConfirmPopup,
                onApproveAlert: handleApproveAlert,
                onDismissAlert: handleDismissAlert,
                onSettleUdhaar: handleSettleUdhaar,
              }}
            />
          )}

          {activeOption === 'ledger' && (
            <LedgerFeed
              transactions={periodTransactions}
              accounts={accounts}
              periodLabel={dateRange.label}
              onRequestTxAction={requestTxAction}
              onRequestBatchPush={setBatchBucketPushRequest}
              onEditTx={setEditingTx}
              onOpenPassbook={setPassbookAccount}
              onOpenSwipeConvert={setSwipeConvertRequest}
              onOpenScanner={() =>
                selectLeftOption('rozamel_scan', { scannerMode: 'universal' })
              }
              onOpenExport={() => setReportsModalOpen(true)}
              onQuickKioskChip={(preset) =>
                navigateToTab('overview', { kioskPreset: preset })
              }
            />
          )}

          {activeOption === 'closing' && (
            <NightClosing
              accounts={accounts}
              periodTransactions={periodTransactions}
              allTransactions={transactions}
              periodLabel={dateRange.label}
              staff={staff}
              initialSubTab={closingSubTab}
              targetRegisterTotal={parsedTargetRegister}
              onOpenExport={() => setReportsModalOpen(true)}
              onOpenBalanceHistory={() => selectLeftOption('balance_history')}
              onLogZeroImpactVerify={handleLogZeroImpactVerify}
              onAdjustCashGallaClosing={handleAdjustCashGallaClosing}
              onPostEveningDiffToVyaparPhotocopy={handlePostEveningDiffToVyaparPhotocopy}
            />
          )}
        </main>
      </div>

      <MobileMoreDrawer
        open={mobileMoreOpen}
        onClose={() => setMobileMoreOpen(false)}
        {...mobileHubProps}
      />

      {/* Modals & Drawers */}
      <ApiKeyModal
        open={apiKeyModalOpen}
        onClose={() => setApiKeyModalOpen(false)}
        onKeyChanged={(has) => setHasApiKey(has)}
      />

      <VoiceAiModal
        open={voiceModalOpen}
        initialMode={voiceModalMode}
        onClose={() => setVoiceModalOpen(false)}
        accounts={accounts}
        staff={staff}
        onProceedToSectionConfirm={(req) => setPostSectionRequest(req)}
        onOpenApiKeyModal={() => setApiKeyModalOpen(true)}
      />

      <PostEntrySectionModal
        request={postSectionRequest}
        accounts={accounts}
        isSubmitting={postSectionSubmitting}
        onClose={() => {
          if (!postSectionSubmitting) setPostSectionRequest(null);
        }}
        onConfirm={handleConfirmPostSectionUpdate}
      />

      <HisabAssistantDrawer
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        accounts={accounts}
        transactions={transactions}
        onOpenApiKeyModal={() => setApiKeyModalOpen(true)}
      />

      <ReportsCenterModal
        open={reportsModalOpen}
        onClose={() => setReportsModalOpen(false)}
        accounts={accounts}
        periodTransactions={periodTransactions}
        periodLabel={dateRange.label}
        staff={staff}
        onOpenClosingTab={() => navigateToTab('closing', { closingSub: 'daily' })}
      />

      <PassbookModal
        account={livePassbookAccount}
        transactions={transactions}
        accounts={hydratedAccounts}
        accountMobiles={accountMobiles}
        walkInCustomers={walkInCustomers}
        onClose={() => setPassbookAccount(null)}
        onRequestTxAction={requestTxAction}
        onEditTx={setEditingTx}
        onRequestMainPush={setPushModalRequest}
        onOpenSwipeConvert={setSwipeConvertRequest}
        onUpdateAccountMobile={handleUpdateAccountMobile}
        onOpenBalanceHistory={(acc) => openBalanceHistoryModal(acc)}
        onDeleteAccount={async (acc) => {
          await handleDeleteAccount(acc, { deleteEntries: true });
          showToast(`🗑️ Deleted account "${acc.name}" and its entries cleanly.`);
        }}
      />

      <SwipeConvertModal
        request={swipeConvertRequest}
        allAccounts={accounts}
        staff={staff}
        saving={swipeConvertSaving}
        onClose={() => {
          if (!swipeConvertSaving) setSwipeConvertRequest(null);
        }}
        onExecute={handleExecuteSwipeConvert}
      />

      <MainHisabPushModal
        request={pushModalRequest}
        accounts={accounts}
        isSubmitting={pushModalSubmitting}
        onClose={() => {
          if (!pushModalSubmitting) setPushModalRequest(null);
        }}
        onConfirmPush={handleConfirmMainHisabPush}
      />

      <QrScannersModal
        open={scannersModalOpen}
        scanners={scanners}
        accounts={accounts}
        onClose={() => setScannersModalOpen(false)}
        onSaveScanners={handleSaveScanners}
        onTestScannerPayment={(scanner, amount, note) => {
          setScannersModalOpen(false);
          enqueueConfirmPopup({
            id: `scanner_test_${Date.now()}`,
            flow: 'scanner_credit',
            scannerId: scanner.id,
            scannerName: scanner.label,
            linkedAccountId: scanner.linkedAccountId,
            amount,
            note,
            timestamp: new Date().toISOString(),
          });
        }}
      />

      <UpiPaymentModal
        open={upiPaymentModalOpen}
        accounts={accounts}
        onClose={() => setUpiPaymentModalOpen(false)}
        onTriggerConfirm={enqueueConfirmPopup}
      />

      <EntryConfirmModal
        pending={pendingConfirmQueue[0] || null}
        accounts={accounts}
        scanners={scanners}
        staff={staff}
        onConfirm={handleConfirmScannerOrUpiEntry}
        onCancel={() => setPendingConfirmQueue((prev) => prev.slice(1))}
      />

      <TxActionConfirmModal
        request={pendingTxAction}
        accounts={accounts}
        loading={txActionLoading}
        onConfirm={executePendingTxAction}
        onCancel={() => setPendingTxAction(null)}
      />

      <EditTransactionModal
        transaction={editingTx}
        accounts={accounts}
        loading={editTxLoading}
        onSave={handleEditTransaction}
        onCancel={() => {
          if (!editTxLoading) setEditingTx(null);
        }}
      />

      <BalanceHistoryModal
        open={balanceHistoryModalOpen}
        checkpoints={balanceHistory}
        accounts={accounts}
        recoverableAccounts={recoverableAccounts}
        canUndoLast={Boolean(latestUndoAny || overallLatestReversibleTx)}
        focusAccount={balanceHistoryFocusAccount}
        restoring={restoringCheckpoint}
        onSaveSnapshotNow={(customLabel) => {
          recordBalanceCheckpoint(
            customLabel || 'Manual Balance Checkpoint',
            'manual',
            accountsRef.current,
            { force: true }
          );
          showToast('Saved current Date & Time balance snapshot cleanly.');
        }}
        onRestoreCheckpoint={handleRestoreBalanceCheckpoint}
        onRecoverMissingAccounts={handleRecoverMissingAccounts}
        onUndoLast={() => {
          if (latestUndoAny) {
            setPendingUndoRedo({
              direction: 'undo',
              action: latestUndoAny,
              scopeLabel: latestUndoAny.isBatchImport ? 'Full Batch' : 'Last Action',
            });
          } else if (overallLatestReversibleTx) {
            requestTxAction('undo', [overallLatestReversibleTx]);
          }
        }}
        onClose={() => {
          if (!restoringCheckpoint) setBalanceHistoryModalOpen(false);
        }}
      />

      <UndoRedoConfirmModal
        request={pendingUndoRedo}
        loading={undoRedoLoading}
        onConfirm={executePendingUndoRedo}
        onCancel={() => {
          if (!undoRedoLoading) setPendingUndoRedo(null);
        }}
      />

      <BatchBucketPushModal
        request={batchBucketPushRequest}
        accounts={accounts}
        submitting={batchBucketPushLoading}
        onConfirm={handleConfirmBatchBucketPush}
        onClose={() => {
          if (!batchBucketPushLoading) setBatchBucketPushRequest(null);
        }}
      />

      <OfflineIndicator />
    </div>
  );
}
