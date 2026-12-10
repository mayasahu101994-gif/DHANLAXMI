import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  FileUp,
  ScanLine,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  BookOpenCheck,
  FileSpreadsheet,
  Camera,
  Trash2,
  Image as ImageIcon,
  StopCircle,
  ChevronLeft,
  ChevronRight,
  X,
  Check,
  Sparkles,
  Plus,
  Minus,
  RefreshCw,
  UserCheck,
  UserPlus,
  KeyRound,
  PenLine,
  ArrowUpRight,
} from 'lucide-react';
import type {
  AccountImportBatch,
  BalanceActionMode,
  BucketType,
  ParsedScannerRow,
  PostEntrySectionRequest,
  ScanPartyMode,
  ScannerAccountPreview,
  ShopAccount,
  ShopTransaction,
  StaffMember,
  StandaloneKhatabookEntry,
  StatementPerspective,
} from '../types/hisab';
import type { BatchBucketPushModalRequest } from './BatchBucketPushModal';
import {
  PRIMARY_DEFAULT_GEMINI_MODEL,
  callGeminiExtract,
  getStoredGeminiApiKey,
  getStoredGeminiModel,
} from '../lib/geminiClient';
import { formatINR, getAccountBucket, getBaseCategory, getDisplayBalance } from '../lib/accounting';
import { learnGreenDebitAccounts } from '../lib/greenDebitRules';
import { computeStandaloneKhatabookParties } from '../lib/khatabookVault';
import {
  buildScannerAccountGroups,
  cleanPartyName,
  computeBalanceActionOutcome,
  extractDigitalKhatabookPageFromTextContent,
  extractDistinctPdfPartyNames,
  extractPartyFromParticulars,
  extractPartyHintFromFileName,
  findAccountMatchCandidates,
  formatMergedEntryNote,
  formatSignedDr,
  formatSplitFailureMessage,
  inferBucketFromName,
  isNoiseSummaryRow,
  isPlaceholderPartyLabel,
  mergeBandPayloads,
  normalizeBahiKhataRows,
  normalizeDateStr,
  normalizePartyKey,
  parseBalanceSide,
  parseNumericAmount,
  summarizeScanError,
  toSignedDr,
  verifyMathRunningBalances,
  type GroupManualOverride,
  type PageExtractPayload,
  type PartySummaryEntry,
  type PdfTextItemLike,
} from '../lib/khatabookReconcile';

try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
} catch {
  // Fallback handled dynamically when opening PDFs
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out (${Math.round(ms / 1000)}s)`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function compressImageDataUrl(
  dataUrl: string,
  maxDim = 1536,
  quality = 0.82
): Promise<{ dataUrl: string; base64: string; mimeType: string; width: number; height: number }> {
  if (typeof window === 'undefined' || !dataUrl.startsWith('data:image/')) {
    return {
      dataUrl,
      base64: dataUrl.split(',')[1] || '',
      mimeType: 'image/jpeg',
      width: 0,
      height: 0,
    };
  }
  const fallback = {
    dataUrl,
    base64: dataUrl.split(',')[1] || '',
    mimeType: 'image/jpeg',
    width: 0,
    height: 0,
  };
  return withTimeout(
    new Promise<{ dataUrl: string; base64: string; mimeType: string; width: number; height: number }>((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width || 1024;
          const h = img.naturalHeight || img.height || 768;
          const scale = Math.min(1, maxDim / Math.max(1, w, h));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(w * scale));
          canvas.height = Math.max(1, Math.round(h * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(fallback);
            return;
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const outW = canvas.width;
          const outH = canvas.height;
          const compressedUrl = canvas.toDataURL('image/jpeg', quality);
          canvas.width = 0;
          canvas.height = 0;
          resolve({
            dataUrl: compressedUrl,
            base64: compressedUrl.split(',')[1] || '',
            mimeType: 'image/jpeg',
            width: outW,
            height: outH,
          });
        } catch {
          resolve(fallback);
        }
      };
      img.onerror = () => resolve(fallback);
      img.src = dataUrl;
    }),
    10000,
    'Image compression'
  ).catch(() => fallback);
}

interface HorizontalImageBand {
  bandIndex: number;
  totalBands: number;
  label: string;
  base64: string;
  mimeType: string;
}

async function cropImageIntoHorizontalBands(
  dataUrl: string,
  bandCount: 2 | 3 = 2,
  maxDim = 1536,
  quality = 0.82
): Promise<HorizontalImageBand[]> {
  if (typeof window === 'undefined' || !dataUrl.startsWith('data:image/')) {
    return [];
  }
  return withTimeout(
    new Promise<HorizontalImageBand[]>((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const natW = img.naturalWidth || img.width || 1200;
          const natH = img.naturalHeight || img.height || 1600;
          const sliceSpecs: Array<{ label: string; y0: number; y1: number }> =
            bandCount === 3
              ? [
                  { label: 'Top Section', y0: 0, y1: 0.39 },
                  { label: 'Middle Section', y0: 0.31, y1: 0.7 },
                  { label: 'Bottom Section', y0: 0.62, y1: 1.0 },
                ]
              : [
                  { label: 'Top Half', y0: 0, y1: 0.56 },
                  { label: 'Bottom Half', y0: 0.44, y1: 1.0 },
                ];

          const bands: HorizontalImageBand[] = sliceSpecs.map((spec, idx) => {
            const sy = Math.max(0, Math.floor(natH * spec.y0));
            const sh = Math.max(1, Math.min(natH - sy, Math.ceil(natH * (spec.y1 - spec.y0))));
            const scale = Math.min(1, maxDim / Math.max(1, natW, sh));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(natW * scale));
            canvas.height = Math.max(1, Math.round(sh * scale));
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.drawImage(img, 0, sy, natW, sh, 0, 0, canvas.width, canvas.height);
            }
            const bandUrl = canvas.toDataURL('image/jpeg', quality);
            canvas.width = 0;
            canvas.height = 0;
            return {
              bandIndex: idx + 1,
              totalBands: sliceSpecs.length,
              label: spec.label,
              base64: bandUrl.split(',')[1] || '',
              mimeType: 'image/jpeg',
            };
          });
          resolve(bands.filter((b) => Boolean(b.base64)));
        } catch {
          resolve([]);
        }
      };
      img.onerror = () => resolve([]);
      img.src = dataUrl;
    }),
    10000,
    'Image band split'
  ).catch(() => []);
}

async function openPdfSafely(arrayBuffer: ArrayBuffer) {
  try {
    const task = pdfjsLib.getDocument({ data: arrayBuffer.slice(0) });
    return await withTimeout(task.promise, 12000, 'PDF load');
  } catch {
    // Fallback without web worker if iframe / WebView restricts worker spawning
    const fallbackTask = pdfjsLib.getDocument({
      data: arrayBuffer.slice(0),
      disableWorker: true,
    } as Parameters<typeof pdfjsLib.getDocument>[0]);
    return await withTimeout(fallbackTask.promise, 15000, 'PDF fallback load');
  }
}

class ScannerErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; errorMsg: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorMsg: error?.message || 'Unexpected scanner error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 space-y-3 text-rose-900">
          <div className="flex items-center gap-2 font-bold text-sm">
            <AlertTriangle className="h-5 w-5 text-rose-700" />
            Khatabook &amp; Rojmel Scanner Error (Recovery Mode)
          </div>
          <p className="text-xs text-rose-800">{this.state.errorMsg}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, errorMsg: '' })}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reload Scanner
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export interface UniversalScannerCache {
  scannerMode: 'universal' | 'khatabook';
  scanPartyMode: ScanPartyMode;
  importedSourceKind: 'pdf' | 'photo' | 'excel' | 'manual' | null;
  importedFileName: string;
  thumbnails: ThumbnailPreview[];
  rows: ParsedScannerRow[];
  pageAccountHints: string[];
  pageReportTypes: string[];
  firstPageOpeningSignedDr: number | null;
  lastReportedClosingSignedDr: number | null;
  firstPageOpeningRawSide: 'Dr' | 'Cr' | null;
  lastReportedClosingRawSide: 'Dr' | 'Cr' | null;
  partySummaryMap: Record<string, PartySummaryEntry>;
  groupOverrides: GroupOverrideMap;
  multiAccountDraftAmounts: Record<string, Record<string, string>>;
  detectedClosingInput: string;
}

interface UniversalScannerProps {
  accounts: ShopAccount[];
  transactions?: ShopTransaction[];
  khatabookEntries?: StandaloneKhatabookEntry[];
  staff: StaffMember;
  initialMode?: 'universal' | 'khatabook';
  scannerCacheRef?: React.MutableRefObject<UniversalScannerCache | null>;
  hasApiKey?: boolean;
  onOpenApiKeyModal?: () => void;
  onImportOption1SetBalance: (
    account: ShopAccount,
    targetClosingBalanceRaw: number,
    note: string
  ) => Promise<void>;
  onImportOption2AppendRows: (
    account: ShopAccount,
    rows: ParsedScannerRow[],
    sourceLabel: string,
    perspective?: StatementPerspective
  ) => Promise<void>;
  onKhatabookMigrate: (
    entries: Array<{ name: string; netBalance: number; note: string }>
  ) => Promise<number>;
  onBatchImportAccounts: (
    batches: AccountImportBatch[]
  ) => Promise<{
    accountsCreated: number;
    accountsUpdated: number;
    transactionsSaved: number;
    targetAccountIds?: string[];
  }>;
  onMergeExtraShopAccounts?: (params: {
    targetAccountId: string;
    extraAccountIds: string[];
    combineBalances?: boolean;
  }) => Promise<{ movedTransactions: number; deletedAccounts: number }>;
  onSaveToKhatabookVault?: (
    entries: Array<Omit<StandaloneKhatabookEntry, 'id' | 'createdAt'>>
  ) => Promise<number>;
  onMergeKhatabookVaultAccounts?: (params: {
    targetPartyName: string;
    extraPartyKeys: string[];
    newEntries?: Array<Omit<StandaloneKhatabookEntry, 'id' | 'createdAt'>>;
  }) => Promise<{ movedEntries: number; addedEntries: number; deletedParties: number }>;
  onOpenPrefilledNewAccount?: (draft: {
    name: string;
    category: string;
    bucket: BucketType;
    opening: number;
  }) => void;
  onRequestPostSectionUpdate?: (req: PostEntrySectionRequest) => void;
  onRequestBatchPush?: (req: BatchBucketPushModalRequest) => void;
}

interface ThumbnailPreview {
  pageNumber: number;
  dataUrl: string;
}

interface CapturedCameraImage {
  id: string;
  dataUrl: string;
  base64: string;
  width?: number;
  height?: number;
}

type GroupOverrideMap = Record<string, GroupManualOverride>;

const PDF_BATCH_SIZE = 2;
const MAX_THUMBNAILS_IN_MEMORY = 24;
const TABLE_PAGE_SIZE = 50;

const UniversalScannerInner: React.FC<UniversalScannerProps> = ({
  accounts,
  transactions = [],
  khatabookEntries = [],
  staff,
  initialMode = 'universal',
  scannerCacheRef,
  hasApiKey = false,
  onOpenApiKeyModal,
  onImportOption1SetBalance,
  onBatchImportAccounts,
  onMergeExtraShopAccounts,
  onSaveToKhatabookVault,
  onMergeKhatabookVaultAccounts,
  onOpenPrefilledNewAccount,
  onRequestPostSectionUpdate,
  onRequestBatchPush,
}) => {
  const cachedInit = scannerCacheRef?.current || null;
  const [scannerMode, setScannerMode] = useState<'universal' | 'khatabook'>(
    initialMode || cachedInit?.scannerMode || 'universal'
  );
  const [scanPartyMode, setScanPartyMode] = useState<ScanPartyMode>(
    cachedInit?.scanPartyMode || 'auto'
  );
  const [importedSourceKind, setImportedSourceKind] = useState<'pdf' | 'photo' | 'excel' | 'manual' | null>(
    cachedInit?.importedSourceKind || null
  );
  const [importedFileName, setImportedFileName] = useState<string>(
    cachedInit?.importedFileName || ''
  );
  const [extraShopIdsToDelete, setExtraShopIdsToDelete] = useState<Record<string, boolean>>({});
  const [extraKbKeysToDelete, setExtraKbKeysToDelete] = useState<Record<string, boolean>>({});
  const [combineMergedShopBalances, setCombineMergedShopBalances] = useState(false);
  const [showAllExtraAccountsPicker, setShowAllExtraAccountsPicker] = useState(false);
  const [vaultMergeConfirmOpen, setVaultMergeConfirmOpen] = useState(false);

  useEffect(() => {
    setScannerMode(initialMode);
    setFeedback(null);
  }, [initialMode]);

  const [targetAccountId, setTargetAccountId] = useState(
    accounts.find((a) => a.name.toLowerCase().includes('sbi'))?.id || accounts[0]?.id || ''
  );

  useEffect(() => {
    if (!targetAccountId && accounts.length > 0) {
      setTargetAccountId(
        accounts.find((a) => a.name.toLowerCase().includes('sbi'))?.id || accounts[0].id
      );
    }
  }, [accounts, targetAccountId]);

  // Extracted state & metadata
  const [thumbnails, setThumbnails] = useState<ThumbnailPreview[]>(cachedInit?.thumbnails || []);
  const [rows, setRows] = useState<ParsedScannerRow[]>(cachedInit?.rows || []);
  const [pageAccountHints, setPageAccountHints] = useState<string[]>(cachedInit?.pageAccountHints || []);
  const [pageReportTypes, setPageReportTypes] = useState<string[]>(cachedInit?.pageReportTypes || []);
  const [firstPageOpeningSignedDr, setFirstPageOpeningSignedDr] = useState<number | null>(
    cachedInit?.firstPageOpeningSignedDr ?? null
  );
  const [lastReportedClosingSignedDr, setLastReportedClosingSignedDr] = useState<number | null>(
    cachedInit?.lastReportedClosingSignedDr ?? null
  );
  const [firstPageOpeningRawSide, setFirstPageOpeningRawSide] = useState<'Dr' | 'Cr' | null>(
    cachedInit?.firstPageOpeningRawSide ?? null
  );
  const [lastReportedClosingRawSide, setLastReportedClosingRawSide] = useState<'Dr' | 'Cr' | null>(
    cachedInit?.lastReportedClosingRawSide ?? null
  );
  const [partySummaryMap, setPartySummaryMap] = useState<Record<string, PartySummaryEntry>>(
    cachedInit?.partySummaryMap || {}
  );
  const [groupOverrides, setGroupOverrides] = useState<GroupOverrideMap>(
    cachedInit?.groupOverrides || {}
  );
  const [choosingAccountForGroup, setChoosingAccountForGroup] = useState<Record<string, boolean>>({});
  const [multiAccountDraftAmounts, setMultiAccountDraftAmounts] = useState<
    Record<string, Record<string, string>>
  >(cachedInit?.multiAccountDraftAmounts || {});
  const [multiAccountUpdateFlash, setMultiAccountUpdateFlash] = useState<Record<string, string>>({});
  const [reviewRowDrafts, setReviewRowDrafts] = useState<
    Record<
      string,
      {
        partyName: string;
        customMode?: boolean;
        particulars: string;
        amount: string;
        side: 'debit' | 'credit';
      }
    >
  >({});
  const [rowUpdateFlash, setRowUpdateFlash] = useState<Record<string, boolean>>({});
  const [inlineCustomSplitDrafts, setInlineCustomSplitDrafts] = useState<Record<string, string>>({});
  const [collapsedCardRows, setCollapsedCardRows] = useState<Record<string, boolean>>({});

  // Progress & controls
  const [detectedClosingInput, setDetectedClosingInput] = useState<string>(
    cachedInit?.detectedClosingInput || ''
  );

  useEffect(() => {
    if (!scannerCacheRef) return;
    scannerCacheRef.current = {
      scannerMode,
      scanPartyMode,
      importedSourceKind,
      importedFileName,
      thumbnails,
      rows,
      pageAccountHints,
      pageReportTypes,
      firstPageOpeningSignedDr,
      lastReportedClosingSignedDr,
      firstPageOpeningRawSide,
      lastReportedClosingRawSide,
      partySummaryMap,
      groupOverrides,
      multiAccountDraftAmounts,
      detectedClosingInput,
    };
  }, [
    scannerCacheRef,
    scannerMode,
    scanPartyMode,
    importedSourceKind,
    importedFileName,
    thumbnails,
    rows,
    pageAccountHints,
    pageReportTypes,
    firstPageOpeningSignedDr,
    lastReportedClosingSignedDr,
    firstPageOpeningRawSide,
    lastReportedClosingRawSide,
    partySummaryMap,
    groupOverrides,
    multiAccountDraftAmounts,
    detectedClosingInput,
  ]);
  const [scanProgress, setScanProgress] = useState('');
  const [progressStats, setProgressStats] = useState<{
    done: number;
    total: number;
    rowsFound: number;
    startedAt?: number;
  } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [applyingGroupKey, setApplyingGroupKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Page range & cancel control for huge 50-100+ page PDFs (default 1–20 pages + 1-click All Pages toggle)
  const [pdfStartPage, setPdfStartPage] = useState<string>('1');
  const [pdfEndPage, setPdfEndPage] = useState<string>('20');
  const [pdfAllPages, setPdfAllPages] = useState<boolean>(false);
  const cancelScanRef = useRef(false);
  const rateLimitDetectedRef = useRef(false);
  const scanAbortControllerRef = useRef<AbortController | null>(null);
  const retryScanFnRef = useRef<(() => void) | null>(null);
  const [canRetryScan, setCanRetryScan] = useState(false);

  // Live Camera Capture modal
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [cameraPhotos, setCameraPhotos] = useState<CapturedCameraImage[]>([]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Table filtering & pagination
  const [tablePage, setTablePage] = useState(1);
  const [tableSearch, setTableSearch] = useState('');
  const [partyFilter, setPartyFilter] = useState<string>('all');

  // Inline Check & Update Entries collapsible panel (replaces redundant final verify popup)
  const [showCheckUpdatePanel, setShowCheckUpdatePanel] = useState(false);

  const pdfInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);

  const targetAccount =
    accounts.find((a) => a.id === targetAccountId) || accounts[0] || null;

  const recentAccountIds = useMemo(() => {
    const set = new Set<string>();
    const slice = transactions.slice(0, 120);
    for (const tx of slice) {
      if (tx.from_account_id) set.add(tx.from_account_id);
      if (tx.to_account_id) set.add(tx.to_account_id);
    }
    return set;
  }, [transactions]);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopCameraStream();
  }, []);

  const openLiveCamera = async () => {
    setCameraError('');
    setCameraOpen(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Live webcam API not supported in this browser. Use "Device Camera / Photo" button below.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 }, height: { ideal: 1200 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? `${err.message}. You can use "Device Camera / Photo" button below instead.`
          : 'Camera permission denied. Use "Device Camera / Photo" button below.'
      );
    }
  };

  const closeLiveCamera = () => {
    stopCameraStream();
    setCameraOpen(false);
  };

  const captureCameraFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    const maxDim = 1536;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const outW = canvas.width;
    const outH = canvas.height;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    canvas.width = 0;
    canvas.height = 0;
    setCameraPhotos((prev) => [
      ...prev,
      {
        id: `cam_${Date.now()}_${prev.length}`,
        dataUrl,
        base64: dataUrl.split(',')[1] || '',
        width: outW,
        height: outH,
      },
    ]);
  };

  const resetExtractionState = (preserveThumbnails = false) => {
    if (!preserveThumbnails) {
      setThumbnails([]);
      setImportedSourceKind(null);
      setImportedFileName('');
    }
    setRows([]);
    setPageAccountHints([]);
    setPageReportTypes([]);
    setFirstPageOpeningSignedDr(null);
    setLastReportedClosingSignedDr(null);
    setFirstPageOpeningRawSide(null);
    setLastReportedClosingRawSide(null);
    setPartySummaryMap({});
    setGroupOverrides({});
    setChoosingAccountForGroup({});
    setMultiAccountDraftAmounts({});
    setMultiAccountUpdateFlash({});
    setReviewRowDrafts({});
    setRowUpdateFlash({});
    setInlineCustomSplitDrafts({});
    setCollapsedCardRows({});
    setExtraShopIdsToDelete({});
    setExtraKbKeysToDelete({});
    setCombineMergedShopBalances(false);
    setShowAllExtraAccountsPicker(false);
    setVaultMergeConfirmOpen(false);
    setTablePage(1);
    setPartyFilter('all');
    setTableSearch('');
  };

  const extractPageWithRetry = async (params: {
    pageNumber: number;
    base64: string;
    mimeType: string;
    dataUrl?: string;
    width?: number;
    height?: number;
    contextHint: string;
    signal?: AbortSignal;
    onStatus?: (msg: string) => void;
  }): Promise<{ payload: PageExtractPayload; partialNote?: string }> => {
    const sleepMs = (ms: number) =>
      new Promise<void>((resolve) => {
        if (cancelScanRef.current || params.signal?.aborted) {
          resolve();
          return;
        }
        const t = setTimeout(resolve, ms);
        params.signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(t);
            resolve();
          },
          { once: true }
        );
      });

    const isNonRetryableError = (err: unknown): boolean => {
      if (cancelScanRef.current || params.signal?.aborted) return true;
      if (err instanceof Error && err.name === 'AbortError') return true;
      const info = summarizeScanError(err);
      if (info.isAuthOrMissingKey || info.isRateLimit) return true;
      const msg = err instanceof Error ? err.message : String(err || '');
      return (
        msg.includes('(400)') ||
        msg.includes('(404)') ||
        msg.includes('HTTP 400') ||
        msg.includes('HTTP 404')
      );
    };

    const isTimeoutOrTruncated = (err: unknown): boolean => {
      const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
      return (
        msg.includes('timed out') ||
        msg.includes('timeout') ||
        msg.includes('504') ||
        msg.includes('json') ||
        msg.includes('empty response') ||
        msg.includes('unexpected end')
      );
    };

    const callOnce = async (
      base64: string,
      mimeType: string,
      promptText: string,
      timeoutMs: number
    ): Promise<PageExtractPayload> => {
      if (cancelScanRef.current || params.signal?.aborted) {
        const stopErr = new Error('Scan stopped by user');
        stopErr.name = 'AbortError';
        throw stopErr;
      }
      const res = await callGeminiExtract<PageExtractPayload>({
        task: scannerMode === 'khatabook' ? 'khatabook' : 'scanner_page',
        imageBase64: base64,
        mimeType,
        accountsContext: accounts.map((a) => ({ id: a.id, name: a.name, category: a.category })),
        text: promptText,
        signal: params.signal,
        timeoutMs,
      });
      return res.data || {};
    };

    const basePrompt = `Precision Line-by-Line OCR Page ${params.pageNumber} (mixed Hindi Devanagari, Marathi, Gujarati, English handwriting & digits ०-९ / ૦-૯). ${params.contextHint} Read strictly top-to-bottom (lineNumber 1,2,3...) and left-to-right on each exact horizontal line: keep EACH distinct line as its OWN separate row (NEVER sum/merge two lines, NEVER swap adjacent lines, NEVER misread shop terms like केश गल्ला / PNB FD as a person's name), NEVER invent placeholders like "Account 1" or "Party 1" (leave partyName "" if unreadable), keep names in exact original script, transcribe handwritten digits carefully from the ink without rounding, and put extra break-up numbers inside "breakdown".`;

    const runLightweightSplitFallback = async (
      priorFullPageErr: unknown
    ): Promise<{ payload: PageExtractPayload; partialNote?: string }> => {
      if (!params.dataUrl) {
        throw priorFullPageErr instanceof Error
          ? priorFullPageErr
          : new Error(summarizeScanError(priorFullPageErr).summary);
      }
      params.onStatus?.(
        `Page ${params.pageNumber}: Single fast pass timed out — trying lightweight Top/Bottom split...`
      );
      const bands = await cropImageIntoHorizontalBands(params.dataUrl, 2, 1536, 0.82);
      if (bands.length === 0) {
        throw priorFullPageErr instanceof Error
          ? priorFullPageErr
          : new Error(summarizeScanError(priorFullPageErr).summary);
      }

      const okPayloads: PageExtractPayload[] = [];
      let carriedParty = '';
      let carriedHint = '';
      const bandErrors: Array<{ label: string; summary: string }> = [];

      for (const band of bands) {
        if (cancelScanRef.current || params.signal?.aborted) {
          if (okPayloads.length > 0) {
            const merged = mergeBandPayloads(okPayloads);
            return {
              payload: merged,
              partialNote: `Page ${params.pageNumber}: kept ${merged.rows?.length || 0} entries from ${okPayloads.length}/${bands.length} section(s) before pause`,
            };
          }
          const stopErr = new Error('Scan stopped by user');
          stopErr.name = 'AbortError';
          throw stopErr;
        }

        if (band.bandIndex > 1) {
          await sleepMs(350);
        }

        params.onStatus?.(
          `Page ${params.pageNumber}: Scanning ${band.label} (${band.bandIndex}/${band.totalBands})...`
        );

        const carryContext = carriedParty
          ? ` Previous band context had "${carriedParty}"${carriedHint && carriedHint !== carriedParty ? ` (header "${carriedHint}")` : ''}; only reuse if top rows clearly continue that single Khata heading — if a row has its own name, keep its own exact name and NEVER guess.`
          : '';

        const bandPrompt = `Precision Line-by-Line OCR Page ${params.pageNumber} (${band.label} ${band.bandIndex}/${band.totalBands}, mixed Hindi/Marathi/Gujarati/English handwriting & digits ०-९/૦-૯). ${params.contextHint}${carryContext} Read top-to-bottom, left-to-right per line without swapping adjacent lines, NEVER output "Account 1"/"Party N", preserve original script & exact unrounded digits, and put calculation breakups in "breakdown".`;

        try {
          const bandPayload = await callOnce(band.base64, band.mimeType, bandPrompt, 24000);
          okPayloads.push(bandPayload);
          const hint = cleanPartyName(bandPayload.accountHint);
          if (hint && !carriedHint) carriedHint = hint;
          if (Array.isArray(bandPayload.rows) && bandPayload.rows.length > 0) {
            for (let i = bandPayload.rows.length - 1; i >= 0; i--) {
              const p = cleanPartyName(bandPayload.rows[i]?.partyName);
              if (p) {
                carriedParty = p;
                break;
              }
            }
          }
          if (!carriedParty && hint) carriedParty = hint;
        } catch (bandErr) {
          if (
            cancelScanRef.current ||
            params.signal?.aborted ||
            (bandErr instanceof Error && bandErr.name === 'AbortError')
          ) {
            if (okPayloads.length > 0) {
              const merged = mergeBandPayloads(okPayloads);
              return {
                payload: merged,
                partialNote: `Page ${params.pageNumber}: kept ${merged.rows?.length || 0} entries from ${okPayloads.length}/${bands.length} section(s) before pause`,
              };
            }
            throw bandErr;
          }

          const info = summarizeScanError(bandErr);
          if (info.isRateLimit) {
            rateLimitDetectedRef.current = true;
            if (okPayloads.length === 0) {
              throw new Error(info.summary);
            }
            bandErrors.push({ label: band.label, summary: info.summary });
            break;
          }
          if (info.isAuthOrMissingKey) {
            if (okPayloads.length === 0) throw bandErr;
            bandErrors.push({ label: band.label, summary: info.summary });
            break;
          }
          bandErrors.push({ label: band.label, summary: info.summary });
        }
      }

      if (okPayloads.length > 0) {
        const merged = mergeBandPayloads(okPayloads);
        const partialNote =
          bandErrors.length > 0
            ? `Page ${params.pageNumber}: kept ${merged.rows?.length || 0} entries from ${okPayloads.length}/${bands.length} sections (${bandErrors
                .map((b) => `${b.label}: ${b.summary}`)
                .join('; ')})`
            : `Page ${params.pageNumber}: scanned in ${bands.length} halves (${merged.rows?.length || 0} entries merged)`;
        return { payload: merged, partialNote };
      }

      throw new Error(formatSplitFailureMessage(params.pageNumber, bandErrors, priorFullPageErr));
    };

    const activeModelLabel = getStoredGeminiModel() || PRIMARY_DEFAULT_GEMINI_MODEL;
    // Always try a single fast pass first (24s) with crisp 1536px image before any split
    params.onStatus?.(
      `Page ${params.pageNumber}: Fast single-pass AI scan (${activeModelLabel}, max 24s)...`
    );
    try {
      const payload = await callOnce(params.base64, params.mimeType, basePrompt, 24000);
      return { payload };
    } catch (err) {
      const info = summarizeScanError(err);
      if (info.isRateLimit) {
        rateLimitDetectedRef.current = true;
        throw new Error(info.summary);
      }
      if (isNonRetryableError(err)) {
        throw err;
      }
      // Only fall back to lightweight Top/Bottom split if single fast pass timed out (504) or truncated JSON
      if (params.dataUrl && isTimeoutOrTruncated(err)) {
        return runLightweightSplitFallback(err);
      }
      throw new Error(`Page ${params.pageNumber}: ${info.summary}`);
    }
  };

  const ingestExtractedPage = (
    pageNumber: number,
    payload: PageExtractPayload,
    accHints: string[],
    repTypes: string[],
    collectedRows: ParsedScannerRow[],
    summaryAcc: Record<string, PartySummaryEntry>,
    stateMeta: {
      openingSigned: number | null;
      closingSigned: number | null;
      openingRawSide?: 'Dr' | 'Cr' | null;
      closingRawSide?: 'Dr' | 'Cr' | null;
    },
    fileFallbackHint?: string | null
  ) => {
    let cleanHint = cleanPartyName(payload.accountHint);
    if (!cleanHint && Array.isArray(payload.partySummaries) && payload.partySummaries.length === 1) {
      cleanHint = cleanPartyName(payload.partySummaries[0]?.partyName);
    }
    if (cleanHint && !accHints.includes(cleanHint)) {
      accHints.push(cleanHint);
    }
    if (payload.reportType) repTypes.push(String(payload.reportType));

    if (
      stateMeta.openingSigned === null &&
      payload.openingBalance !== null &&
      payload.openingBalance !== undefined
    ) {
      const opAmt = parseNumericAmount(payload.openingBalance);
      stateMeta.openingSigned = toSignedDr(opAmt, payload.openingBalanceSide, 'Dr');
      stateMeta.openingRawSide = parseBalanceSide(payload.openingBalanceSide);
    }

    if (payload.closingBalance !== null && payload.closingBalance !== undefined) {
      const clAmt = parseNumericAmount(payload.closingBalance);
      stateMeta.closingSigned = toSignedDr(clAmt, payload.closingBalanceSide, 'Dr');
      stateMeta.closingRawSide = parseBalanceSide(payload.closingBalanceSide);
    }

    if (Array.isArray(payload.partySummaries)) {
      for (const ps of payload.partySummaries) {
        const pName = cleanPartyName(ps.partyName);
        const key = normalizePartyKey(pName);
        if (!key) continue;
        const prev = summaryAcc[key] || {
          openingSignedDr: null,
          closingSignedDr: null,
          openingRawSide: null,
          closingRawSide: null,
        };
        if (ps.openingBalance !== null && ps.openingBalance !== undefined && prev.openingSignedDr === null) {
          prev.openingSignedDr = toSignedDr(parseNumericAmount(ps.openingBalance), ps.openingSide, 'Dr');
          prev.openingRawSide = parseBalanceSide(ps.openingSide);
        }
        if (ps.closingBalance !== null && ps.closingBalance !== undefined) {
          prev.closingSignedDr = toSignedDr(parseNumericAmount(ps.closingBalance), ps.closingSide, 'Dr');
          prev.closingRawSide = parseBalanceSide(ps.closingSide);
        }
        summaryAcc[key] = prev;
      }
    }

    const fallbackParty = cleanHint || accHints[0] || cleanPartyName(fileFallbackHint || '') || '';
    const normalizedRows = normalizeBahiKhataRows(payload.rows, {
      accountHint: fallbackParty,
      reportType: payload.reportType,
      fileFallbackHint,
      pageNumber,
    });
    collectedRows.push(...normalizedRows);
  };

  const backfillMissingPartyNames = (
    collectedRows: ParsedScannerRow[],
    docHints: string[],
    fallbackFileHint?: string | null,
    repTypes: string[] = []
  ) => {
    const distinctParties = new Set(
      collectedRows.map((r) => cleanPartyName(r.partyName)).filter(Boolean)
    );
    const isMultiPartyDoc =
      distinctParties.size > 1 ||
      repTypes.some((t) => t === 'multi_customer' || t === 'rojmel');
    const firstValidRowParty = isMultiPartyDoc ? '' : Array.from(distinctParties)[0] || '';
    const bestFallback = isMultiPartyDoc
      ? ''
      : cleanPartyName(docHints[0]) ||
        firstValidRowParty ||
        cleanPartyName(fallbackFileHint || '') ||
        '';
    for (let i = 0; i < collectedRows.length; i++) {
      const existingClean = cleanPartyName(collectedRows[i].partyName);
      if (!existingClean) {
        const inferred =
          extractPartyFromParticulars(collectedRows[i].rawText) ||
          extractPartyFromParticulars(collectedRows[i].particulars) ||
          bestFallback;
        collectedRows[i] = { ...collectedRows[i], partyName: inferred || '' };
      } else if (existingClean !== collectedRows[i].partyName) {
        collectedRows[i] = { ...collectedRows[i], partyName: existingClean };
      }
    }
  };

  const runPdfFileScan = async (file: File, isRetry = false) => {
    retryScanFnRef.current = () => {
      void runPdfFileScan(file, true);
    };
    setCanRetryScan(true);
    setScanning(true);
    setFeedback(null);
    cancelScanRef.current = false;
    rateLimitDetectedRef.current = false;
    scanAbortControllerRef.current?.abort();
    const abortCtrl = new AbortController();
    scanAbortControllerRef.current = abortCtrl;
    resetExtractionState(isRetry);
    setImportedSourceKind('pdf');
    setImportedFileName(file.name);
    setScanProgress(`Opening "${file.name}"...`);

    try {
      const arrayBuffer = await file.arrayBuffer();
      const pdf = await openPdfSafely(arrayBuffer);
      const totalPdfPages = pdf.numPages;

      const requestedStart = Math.max(1, Math.min(totalPdfPages, Number(pdfStartPage || 1) || 1));
      const requestedEnd =
        pdfAllPages || !pdfEndPage.trim()
          ? totalPdfPages
          : Math.max(requestedStart, Math.min(totalPdfPages, Number(pdfEndPage) || 20));
      const pagesToScanCount = requestedEnd - requestedStart + 1;

      const scanStartedAt = Date.now();
      setProgressStats({ done: 0, total: pagesToScanCount, rowsFound: 0, startedAt: scanStartedAt });

      const fileNamePartyHint = extractPartyHintFromFileName(file.name);
      const allExtracted: ParsedScannerRow[] = [];
      const hints: string[] = [];
      const repTypes: string[] = [];
      const summaryAcc: Record<string, PartySummaryEntry> = {};
      const stateMeta: {
        openingSigned: number | null;
        closingSigned: number | null;
        openingRawSide?: 'Dr' | 'Cr' | null;
        closingRawSide?: 'Dr' | 'Cr' | null;
      } = {
        openingSigned: null,
        closingSigned: null,
        openingRawSide: null,
        closingRawSide: null,
      };
      const thumbAcc: ThumbnailPreview[] = [];
      const failedPages: number[] = [];
      const partialNotes: string[] = [];
      let localFallbackPages = 0;
      let firstErrorMessage = '';
      let doneCount = 0;

      for (let batchStart = requestedStart; batchStart <= requestedEnd; batchStart += PDF_BATCH_SIZE) {
        if (cancelScanRef.current) break;

        const batchEnd = Math.min(requestedEnd, batchStart + PDF_BATCH_SIZE - 1);
        setScanProgress(
          `Rendering page ${batchStart}–${batchEnd} of ${requestedEnd} (Total ${totalPdfPages}p)...`
        );

        const batchPages: Array<{
          pageNumber: number;
          dataUrl: string;
          base64: string;
          width: number;
          height: number;
          thumbUrl: string;
          localPayload: PageExtractPayload;
          renderErr?: string;
        }> = [];

        for (let p = batchStart; p <= batchEnd; p++) {
          if (cancelScanRef.current) break;
          let localPayload: PageExtractPayload = { rows: [] };
          let dataUrl = '';
          let base64 = '';
          let width = 0;
          let height = 0;
          let thumbUrl = '';
          let renderErr = '';
          try {
            const page = await withTimeout(pdf.getPage(p), 10000, `PDF page ${p}`);
            try {
              const textContent = await withTimeout(
                page.getTextContent(),
                6000,
                `Page ${p} text`
              );
              localPayload = extractDigitalKhatabookPageFromTextContent(
                textContent.items as PdfTextItemLike[],
                p
              );
            } catch {
              localPayload = { rows: [] };
            }

            const baseVp = page.getViewport({ scale: 1 });
            const renderScale = Math.min(
              2.0,
              Math.max(1.15, 1536 / Math.max(1, baseVp.width, baseVp.height))
            );
            const viewport = page.getViewport({ scale: renderScale });
            const canvas = document.createElement('canvas');
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              await withTimeout(
                page.render({ canvasContext: ctx, viewport, canvas }).promise,
                15000,
                `Page ${p} render`
              );
              width = canvas.width;
              height = canvas.height;
              dataUrl = canvas.toDataURL('image/jpeg', 0.82);
              base64 = dataUrl.split(',')[1] || '';

              if (thumbAcc.length < MAX_THUMBNAILS_IN_MEMORY) {
                const thumbCanvas = document.createElement('canvas');
                const thumbScale = 120 / Math.max(1, canvas.width);
                thumbCanvas.width = 120;
                thumbCanvas.height = Math.round(canvas.height * thumbScale);
                const tCtx = thumbCanvas.getContext('2d');
                if (tCtx) {
                  tCtx.drawImage(canvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
                  thumbUrl = thumbCanvas.toDataURL('image/jpeg', 0.6);
                }
              }
            }
            canvas.width = 0;
            canvas.height = 0;
          } catch (pgErr) {
            renderErr = pgErr instanceof Error ? pgErr.message : `Failed to render page ${p}`;
          }

          batchPages.push({
            pageNumber: p,
            dataUrl,
            base64,
            width,
            height,
            thumbUrl,
            localPayload,
            renderErr,
          });
          if (thumbUrl && thumbAcc.length < MAX_THUMBNAILS_IN_MEMORY && !thumbAcc.some((t) => t.pageNumber === p)) {
            thumbAcc.push({ pageNumber: p, dataUrl: thumbUrl });
            setThumbnails([...thumbAcc]);
          }
        }

        if (cancelScanRef.current) break;

        setScanProgress(
          `AI scanning page ${batchStart}–${batchEnd} of ${requestedEnd}...`
        );

        const activeHint = hints[0] || '';
        const activeRepType = repTypes[0] || '';
        const contextHint =
          activeHint && (activeRepType === 'single_customer' || activeRepType === 'bank_statement')
            ? `Previous pages context: reportType="${activeRepType}", primaryParty="${activeHint}". ONLY reuse this if this page continues that single ledger without naming other parties; if multiple lines have different names, read EACH line's own exact name separately and NEVER merge them.`
            : '';

        const hasLocalKey = Boolean(getStoredGeminiApiKey() || hasApiKey);
        const runPdfPage = async (pg: (typeof batchPages)[number]) => {
          try {
            let payload: PageExtractPayload | null = null;
            let usedLocalFallback = false;

            if (!hasLocalKey && (pg.localPayload.rows?.length || 0) > 0) {
              payload = pg.localPayload;
              usedLocalFallback = true;
            } else {
              try {
                if (!pg.base64) {
                  throw new Error(pg.renderErr || `Could not render PDF page ${pg.pageNumber}`);
                }
                const extracted = await extractPageWithRetry({
                  pageNumber: pg.pageNumber,
                  base64: pg.base64,
                  mimeType: 'image/jpeg',
                  dataUrl: pg.dataUrl,
                  width: pg.width,
                  height: pg.height,
                  contextHint,
                  signal: abortCtrl.signal,
                  onStatus: (msg) => setScanProgress(msg),
                });
                payload = extracted.payload;
                if (extracted.partialNote) {
                  partialNotes.push(extracted.partialNote);
                }
                if ((!payload.rows || payload.rows.length === 0) && (pg.localPayload.rows?.length || 0) > 0) {
                  payload = pg.localPayload;
                  usedLocalFallback = true;
                }
              } catch (visionErr) {
                if ((pg.localPayload.rows?.length || 0) > 0) {
                  payload = pg.localPayload;
                  usedLocalFallback = true;
                } else {
                  throw visionErr;
                }
              }
            }

            if (usedLocalFallback) localFallbackPages++;
            if (payload) {
              ingestExtractedPage(
                pg.pageNumber,
                payload,
                hints,
                repTypes,
                allExtracted,
                summaryAcc,
                stateMeta,
                fileNamePartyHint
              );
            }
          } catch (pageErr) {
            failedPages.push(pg.pageNumber);
            const errInfo = summarizeScanError(pageErr);
            if (errInfo.isRateLimit || errInfo.isAuthOrMissingKey) {
              rateLimitDetectedRef.current = true;
            }
            if (!firstErrorMessage) {
              firstErrorMessage =
                pageErr instanceof Error ? pageErr.message : String(pageErr || 'Scan failed');
            }
          } finally {
            doneCount++;
            backfillMissingPartyNames(allExtracted, hints, fileNamePartyHint, repTypes);
            const finalHints =
              hints.length > 0 ? [...hints] : fileNamePartyHint ? [fileNamePartyHint] : [];
            setThumbnails([...thumbAcc]);
            setRows(verifyMathRunningBalances([...allExtracted]));
            setPageAccountHints(finalHints);
            setPageReportTypes([...repTypes]);
            setPartySummaryMap({ ...summaryAcc });
            setFirstPageOpeningSignedDr(stateMeta.openingSigned);
            setLastReportedClosingSignedDr(stateMeta.closingSigned);
            setFirstPageOpeningRawSide(stateMeta.openingRawSide || null);
            setLastReportedClosingRawSide(stateMeta.closingRawSide || null);
            setProgressStats({
              done: doneCount,
              total: pagesToScanCount,
              rowsFound: allExtracted.length,
              startedAt: scanStartedAt,
            });
            const elapsedSec = Math.max(1, Math.round((Date.now() - scanStartedAt) / 1000));
            setScanProgress(
              `Page ${doneCount} / ${pagesToScanCount} (${elapsedSec}s) — ${allExtracted.length} entries extracted`
            );
          }
        };

        for (let b = 0; b < batchPages.length; b++) {
          if (cancelScanRef.current || rateLimitDetectedRef.current) break;
          await runPdfPage(batchPages[b]);
        }

        if (rateLimitDetectedRef.current) break;
        await new Promise((r) => setTimeout(r, 80));
      }

      if (hints.length === 0 && fileNamePartyHint) {
        hints.push(fileNamePartyHint);
        setPageAccountHints([...hints]);
      }

      const calcPdfNet = Math.abs(
        allExtracted.reduce((s, r) => s + Number(r.debit || 0) - Number(r.credit || 0), 0)
      );
      if (stateMeta.closingSigned !== null && (Math.abs(stateMeta.closingSigned) > 0 || calcPdfNet === 0)) {
        setDetectedClosingInput(String(Math.abs(stateMeta.closingSigned)));
      } else if (
        allExtracted.length > 0 &&
        allExtracted[allExtracted.length - 1].balance !== null &&
        (Math.abs(Number(allExtracted[allExtracted.length - 1].balance)) > 0 || calcPdfNet === 0)
      ) {
        setDetectedClosingInput(String(Math.abs(Number(allExtracted[allExtracted.length - 1].balance))));
      } else if (calcPdfNet > 0) {
        setDetectedClosingInput(String(Math.round(calcPdfNet)));
      }

      const stoppedMsg = cancelScanRef.current ? ' (Stopped / Paused early by user)' : '';
      const rangeNote =
        requestedEnd < totalPdfPages && !cancelScanRef.current
          ? ` (Range ${requestedStart}–${requestedEnd} of ${totalPdfPages}p — click "All Pages" or adjust range for remaining pages)`
          : '';
      const localNote =
        localFallbackPages > 0 ? ` · ${localFallbackPages}p parsed via Digital PDF Text Extractor` : '';
      const splitNote = partialNotes.length > 0 ? ` · ${partialNotes.join('; ')}` : '';
      const failMsg = failedPages.length > 0 ? ` · Skipped pages: ${failedPages.join(', ')}` : '';

      if (failedPages.length > 0 && allExtracted.length === 0) {
        setFeedback({
          type: 'err',
          msg:
            firstErrorMessage ||
            `PDF के ${failedPages.length} पेज स्कैन नहीं हो पाए। यदि यह फोटो/स्कैन PDF है तो ऊपर '🔑 Set API Key' दबाकर Gemini Key सेव करें या Retry करें।`,
        });
      } else {
        setFeedback({
          type: 'ok',
          msg: `Scanned ${doneCount}/${pagesToScanCount} PDF pages -> ${allExtracted.length} transactions extracted${rangeNote}${stoppedMsg}${localNote}${splitNote}${failMsg}. Confirm account match & Add/Minus/Replace below.`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        msg:
          err instanceof Error
            ? `PDF Error: ${err.message}`
            : 'PDF पढ़ने में समस्या आई। कृपया Retry करें या Excel/CSV/Manual Entry आज़माएँ।',
      });
    } finally {
      scanAbortControllerRef.current = null;
      setScanning(false);
      setScanProgress('');
    }
  };

  const handleMultiPagePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await runPdfFileScan(file);
  };

  const scanImagePayloads = async (
    items: Array<{
      label: string;
      dataUrl: string;
      base64: string;
      mimeType: string;
      width?: number;
      height?: number;
    }>,
    appendToExisting: boolean,
    isRetry = false
  ) => {
    if (items.length === 0) return;
    retryScanFnRef.current = () => {
      void scanImagePayloads(items, appendToExisting, true);
    };
    setCanRetryScan(true);
    setScanning(true);
    setFeedback(null);
    cancelScanRef.current = false;
    rateLimitDetectedRef.current = false;
    scanAbortControllerRef.current?.abort();
    const abortCtrl = new AbortController();
    scanAbortControllerRef.current = abortCtrl;

    const existingRows = appendToExisting ? [...rows] : [];
    const hints = appendToExisting ? [...pageAccountHints] : [];
    const repTypes = appendToExisting ? [...pageReportTypes] : [];
    const summaryAcc: Record<string, PartySummaryEntry> = appendToExisting ? { ...partySummaryMap } : {};
    const stateMeta: {
      openingSigned: number | null;
      closingSigned: number | null;
      openingRawSide?: 'Dr' | 'Cr' | null;
      closingRawSide?: 'Dr' | 'Cr' | null;
    } = {
      openingSigned: appendToExisting ? firstPageOpeningSignedDr : null,
      closingSigned: appendToExisting ? lastReportedClosingSignedDr : null,
      openingRawSide: appendToExisting ? firstPageOpeningRawSide : null,
      closingRawSide: appendToExisting ? lastReportedClosingRawSide : null,
    };
    const initialThumbs = appendToExisting ? [...thumbnails] : [];
    if (!appendToExisting) {
      resetExtractionState(isRetry);
    }
    setImportedSourceKind((prev) => prev || 'photo');

    // Immediately show uploaded image thumbnails before AI calls start so they never vanish on 404/failure
    const thumbAcc = [...initialThumbs];
    if (!isRetry) {
      for (let tIdx = 0; tIdx < items.length; tIdx++) {
        if (thumbAcc.length < MAX_THUMBNAILS_IN_MEMORY) {
          thumbAcc.push({ pageNumber: thumbAcc.length + 1, dataUrl: items[tIdx].dataUrl });
        }
      }
      setThumbnails([...thumbAcc]);
    }

    const scanStartedAt = Date.now();
    setProgressStats({ done: 0, total: items.length, rowsFound: existingRows.length, startedAt: scanStartedAt });

    let failedCount = 0;
    let firstErrMsg = '';
    const partialNotes: string[] = [];
    let doneCount = 0;

    try {
      const PHOTO_BATCH_SIZE = 2;
      for (let batchStart = 0; batchStart < items.length; batchStart += PHOTO_BATCH_SIZE) {
        if (cancelScanRef.current) break;
        const batchSlice = items.slice(batchStart, batchStart + PHOTO_BATCH_SIZE);
        const batchEnd = batchStart + batchSlice.length;
        setScanProgress(
          batchSlice.length > 1
            ? `Fast scanning Page ${batchStart + 1}–${batchEnd} of ${items.length}...`
            : `Fast scanning Page ${batchStart + 1} of ${items.length}: ${batchSlice[0].label}...`
        );

        const activeHint = hints[0] || '';
        const activeRepType = repTypes[0] || '';
        const contextHint =
          activeHint && (activeRepType === 'single_customer' || activeRepType === 'bank_statement')
            ? `Previous page context: primaryParty="${activeHint}". ONLY reuse if the page has no distinct names per line; if lines list multiple parties or shop accounts, read EACH line's own exact name separately.`
            : '';

        const runPhotoItem = async (img: (typeof batchSlice)[number], offset: number) => {
          const idx = batchStart + offset;
          try {
            const extracted = await extractPageWithRetry({
              pageNumber: idx + 1,
              base64: img.base64,
              mimeType: img.mimeType,
              dataUrl: img.dataUrl,
              width: img.width,
              height: img.height,
              contextHint,
              signal: abortCtrl.signal,
              onStatus: (msg) => setScanProgress(msg),
            });
            return {
              idx,
              img,
              payload: extracted.payload,
              partialNote: extracted.partialNote,
              err: null as unknown,
            };
          } catch (err) {
            const info = summarizeScanError(err);
            if (info.isRateLimit || info.isAuthOrMissingKey) {
              rateLimitDetectedRef.current = true;
            }
            return {
              idx,
              img,
              payload: null as PageExtractPayload | null,
              partialNote: undefined,
              err,
            };
          } finally {
            doneCount++;
            const elapsedSec = Math.max(1, Math.round((Date.now() - scanStartedAt) / 1000));
            setProgressStats({
              done: doneCount,
              total: items.length,
              rowsFound: existingRows.length,
              startedAt: scanStartedAt,
            });
            setScanProgress(
              `Page ${doneCount} / ${items.length} (${elapsedSec}s) — scanning...`
            );
          }
        };

        type PhotoBatchRes = Awaited<ReturnType<typeof runPhotoItem>>;
        const batchResults: PhotoBatchRes[] = [];
        for (let offset = 0; offset < batchSlice.length; offset++) {
          if (cancelScanRef.current || rateLimitDetectedRef.current) break;
          batchResults.push(await runPhotoItem(batchSlice[offset], offset));
        }

        for (const res of batchResults) {
          if (res.partialNote) {
            partialNotes.push(res.partialNote);
          }
          if (res.payload) {
            ingestExtractedPage(
              initialThumbs.length + res.idx + 1,
              res.payload,
              hints,
              repTypes,
              existingRows,
              summaryAcc,
              stateMeta,
              extractPartyHintFromFileName(res.img.label)
            );
          } else if (res.err) {
            if (cancelScanRef.current || (res.err instanceof Error && res.err.name === 'AbortError')) {
              continue;
            }
            failedCount++;
            if (!firstErrMsg) {
              firstErrMsg =
                res.err instanceof Error ? res.err.message : String(res.err || 'Photo scan failed');
            }
          }
        }

        if (rateLimitDetectedRef.current) break;

        const lastFileHint = extractPartyHintFromFileName(batchSlice[batchSlice.length - 1]?.label || '');
        backfillMissingPartyNames(existingRows, hints, lastFileHint, repTypes);
        if (thumbAcc.length > 0) {
          setThumbnails([...thumbAcc]);
        }
        setRows(verifyMathRunningBalances([...existingRows]));
        setPageAccountHints([...hints]);
        setPageReportTypes([...repTypes]);
        setPartySummaryMap({ ...summaryAcc });
        setFirstPageOpeningSignedDr(stateMeta.openingSigned);
        setLastReportedClosingSignedDr(stateMeta.closingSigned);
        setFirstPageOpeningRawSide(stateMeta.openingRawSide || null);
        setLastReportedClosingRawSide(stateMeta.closingRawSide || null);
        setProgressStats({
          done: doneCount,
          total: items.length,
          rowsFound: existingRows.length,
          startedAt: scanStartedAt,
        });
      }

      const calcPhotoNet = Math.abs(
        existingRows.reduce((s, r) => s + Number(r.debit || 0) - Number(r.credit || 0), 0)
      );
      if (stateMeta.closingSigned !== null && (Math.abs(stateMeta.closingSigned) > 0 || calcPhotoNet === 0)) {
        setDetectedClosingInput(String(Math.abs(stateMeta.closingSigned)));
      } else if (calcPhotoNet > 0) {
        setDetectedClosingInput(String(Math.round(calcPhotoNet)));
      }

      const totalElapsedSec = Math.max(1, Math.round((Date.now() - scanStartedAt) / 1000));
      const stoppedMsg = cancelScanRef.current ? ' (Stopped / Paused — extracted rows kept)' : '';
      const splitNote = partialNotes.length > 0 ? ` · ${partialNotes.join('; ')}` : '';
      if (failedCount > 0 && existingRows.length === 0) {
        setFeedback({
          type: 'err',
          msg:
            firstErrMsg ||
            'Photo scan failed. कृपया Gemini API Key चेक करें या Retry / Manual Row उपयोग करें।',
        });
      } else if (failedCount > 0) {
        setFeedback({
          type: 'ok',
          msg: `Scanned ${doneCount}/${items.length} photo(s) in ${totalElapsedSec}s -> ${existingRows.length} transactions extracted (${failedCount} failed: ${firstErrMsg})${splitNote}${stoppedMsg}.`,
        });
      } else {
        setFeedback({
          type: 'ok',
          msg: `Fast scan complete: ${doneCount}/${items.length} photo(s) in ${totalElapsedSec}s -> ${existingRows.length} entries ready${splitNote}${stoppedMsg}. Confirm account match & Add/Minus/Replace below before saving.`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        msg:
          err instanceof Error
            ? err.message
            : 'Photo scan failed. कृपया Gemini API Key चेक करें या Retry / Manual Entry उपयोग करें।',
      });
    } finally {
      scanAbortControllerRef.current = null;
      setScanning(false);
      setScanProgress('');
    }
  };

  const handleBatchPhotosUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setScanning(true);
    setScanProgress(`Resizing & compressing ${files.length} photo(s) for fast AI scan...`);
    try {
      const prepared = await Promise.all(
        files.map(async (f, i) => {
          const rawDataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error(`Photo "${f.name}" पढ़ी नहीं जा सकी`));
            reader.readAsDataURL(f);
          });
          const compressed = await compressImageDataUrl(rawDataUrl, 1536, 0.82);
          return {
            label: f.name || `Photo ${i + 1}`,
            dataUrl: compressed.dataUrl,
            base64: compressed.base64,
            mimeType: compressed.mimeType,
            width: compressed.width,
            height: compressed.height,
          };
        })
      );
      await scanImagePayloads(prepared, rows.length > 0);
    } catch (err) {
      setScanning(false);
      setScanProgress('');
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Photo upload failed',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleScanCameraPhotos = async () => {
    if (cameraPhotos.length === 0) return;
    try {
      const prepared = cameraPhotos.map((p, idx) => ({
        label: `Camera Page ${idx + 1}`,
        dataUrl: p.dataUrl,
        base64: p.base64,
        mimeType: 'image/jpeg',
        width: p.width,
        height: p.height,
      }));
      closeLiveCamera();
      setCameraPhotos([]);
      await scanImagePayloads(prepared, rows.length > 0);
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Camera photo scan failed',
      });
    }
  };

  const resolveDraftPartyAndAmount = (
    baseRow: ParsedScannerRow,
    draft?: {
      partyName: string;
      customMode?: boolean;
      particulars: string;
      amount: string;
      side: 'debit' | 'credit';
    }
  ): ParsedScannerRow | null => {
    if (!draft) return baseRow;
    const rawParty = draft.partyName.trim();
    if (rawParty && isPlaceholderPartyLabel(rawParty)) {
      return null;
    }
    const cleanParty = rawParty ? cleanPartyName(rawParty) || rawParty : '';
    const parsedAmt = Math.max(0, Number(draft.amount || 0));
    const safeAmt = Number.isFinite(parsedAmt) ? parsedAmt : 0;
    return {
      ...baseRow,
      partyName: cleanParty,
      particulars: draft.particulars.trim() || baseRow.particulars || 'Entry',
      debit: draft.side === 'debit' ? safeAmt : 0,
      credit: draft.side === 'credit' ? safeAmt : 0,
    };
  };

  const handleCommitSingleRowEdit = (
    rowId: string,
    directOverride?: {
      partyName: string;
      customMode?: boolean;
      particulars: string;
      amount: string;
      side: 'debit' | 'credit';
    }
  ): boolean => {
    const existingRow = rows.find((x) => x.id === rowId);
    if (!existingRow) return false;
    const draft = directOverride || reviewRowDrafts[rowId];
    if (!draft) {
      setRowUpdateFlash((prev) => ({ ...prev, [rowId]: true }));
      setTimeout(() => {
        setRowUpdateFlash((prev) => {
          const copy = { ...prev };
          delete copy[rowId];
          return copy;
        });
      }, 1800);
      return true;
    }

    const updated = resolveDraftPartyAndAmount(existingRow, draft);
    if (!updated) {
      setFeedback({
        type: 'err',
        msg: 'Placeholder names like "Account 1" or "Party 1" allowed nahi hain — sahi account ya customer naam dalein.',
      });
      return false;
    }

    const oldKey = normalizePartyKey(existingRow.partyName);
    const newKey = normalizePartyKey(updated.partyName);
    const partyChanged =
      oldKey !== newKey ||
      (existingRow.partyName || '').trim().toLowerCase() !==
        (updated.partyName || '').trim().toLowerCase();
    const amtChanged =
      Number(existingRow.debit || 0) !== Number(updated.debit || 0) ||
      Number(existingRow.credit || 0) !== Number(updated.credit || 0);
    const sanitizedUpdated =
      partyChanged || amtChanged ? { ...updated, balance: null } : updated;
    const affectedKeysSet = new Set([oldKey, newKey].filter(Boolean));
    const nextRows = verifyMathRunningBalances(
      rows.map((x) => {
        if (x.id === rowId) return sanitizedUpdated;
        const xKey = normalizePartyKey(x.partyName);
        if ((partyChanged || amtChanged) && xKey && affectedKeysSet.has(xKey)) {
          return { ...x, balance: null };
        }
        return x;
      })
    );

    if (oldKey !== newKey && newKey) {
      const matchedTarget = accounts.find(
        (a) =>
          normalizePartyKey(a.name) === newKey ||
          a.name.trim().toLowerCase() === (sanitizedUpdated.partyName || '').trim().toLowerCase()
      );
      const oldStillHasRows = Boolean(
        oldKey && nextRows.some((x) => normalizePartyKey(x.partyName) === oldKey)
      );
      const allActiveMatchSameTarget =
        Boolean(matchedTarget) &&
        nextRows
          .filter((x) => x.selected)
          .every((x) => normalizePartyKey(x.partyName) === newKey);

      setGroupOverrides((prev) => {
        const next = { ...prev };
        if (oldKey && !oldStillHasRows && oldKey !== '__shop_target__' && oldKey !== '__single_party__') {
          delete next[oldKey];
        }
        const matchedBucket = matchedTarget ? getAccountBucket(matchedTarget) : undefined;
        const matchedCat = matchedTarget ? getBaseCategory(matchedTarget.category) || 'Udhari' : undefined;
        const targetPersp: StatementPerspective | undefined = matchedTarget
          ? matchedBucket === 'bucket2' || matchedBucket === 'bucket3'
            ? 'our_books'
            : undefined
          : undefined;
        if (matchedTarget) {
          next[newKey] = {
            ...next[newKey],
            partyName: matchedTarget.name,
            matchedAccountId: matchedTarget.id,
            selectedAccountIds: [matchedTarget.id],
            multiAccountSplitMode: 'each',
            perAccountAmounts: undefined,
            matchConfirmed: true,
            bucket: matchedBucket,
            category: matchedCat,
            bucketVerified: true,
            perspective: targetPersp,
            statementSignedDr: undefined,
            openingSignedDr: undefined,
            balanceAction: next[newKey]?.balanceAction ?? null,
          };
          if (allActiveMatchSameTarget && (detectedMode === 'single_party' || detectedMode === 'shop_account')) {
            const singleKey = detectedMode === 'shop_account' ? '__shop_target__' : '__single_party__';
            next[singleKey] = {
              partyName: matchedTarget.name,
              matchedAccountId: matchedTarget.id,
              selectedAccountIds: [matchedTarget.id],
              multiAccountSplitMode: 'each',
              perAccountAmounts: undefined,
              matchConfirmed: true,
              bucket: matchedBucket,
              category: matchedCat,
              bucketVerified: true,
              perspective: targetPersp,
              openingSignedDr: 0,
              statementSignedDr: null,
              reconcileMode: 'append_only',
              balanceAction: next[newKey]?.balanceAction ?? null,
            };
          }
        }
        return next;
      });

      if (matchedTarget && allActiveMatchSameTarget && (detectedMode === 'single_party' || detectedMode === 'shop_account')) {
        setTargetAccountId(matchedTarget.id);
        setPageAccountHints([matchedTarget.name]);
        setFirstPageOpeningSignedDr(null);
        setLastReportedClosingSignedDr(null);
        setFirstPageOpeningRawSide(null);
        setLastReportedClosingRawSide(null);
      }
    }

    setRows(nextRows);
    clearStaleGroupClosingOnRowMutation(oldKey, [
      existingRow.partyName || '',
      sanitizedUpdated.partyName || '',
      newKey,
    ]);
    setReviewRowDrafts((prev) => {
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
    setRowUpdateFlash((prev) => ({ ...prev, [rowId]: true }));
    setTimeout(() => {
      setRowUpdateFlash((prev) => {
        const copy = { ...prev };
        delete copy[rowId];
        return copy;
      });
    }, 1800);
    return true;
  };

  const handleCommitAllRowEdits = (): boolean => {
    const affectedKeys = new Set<string>();
    const droppedKeys = new Set<string>();
    const nextRows: ParsedScannerRow[] = [];

    for (const existingRow of rows) {
      const draft = reviewRowDrafts[existingRow.id];
      if (!draft) {
        nextRows.push(existingRow);
        continue;
      }
      const resolved = resolveDraftPartyAndAmount(existingRow, draft);
      if (!resolved) {
        setFeedback({
          type: 'err',
          msg: 'Placeholder names like "Account 1" or "Party 1" allowed nahi hain — sahi account ya customer naam dalein.',
        });
        return false;
      }
      const oldKey = normalizePartyKey(existingRow.partyName);
      const newKey = normalizePartyKey(resolved.partyName);
      const partyChanged =
        oldKey !== newKey ||
        (existingRow.partyName || '').trim().toLowerCase() !==
          (resolved.partyName || '').trim().toLowerCase();
      const amtChanged =
        Number(existingRow.debit || 0) !== Number(resolved.debit || 0) ||
        Number(existingRow.credit || 0) !== Number(resolved.credit || 0);
      if (oldKey) affectedKeys.add(oldKey);
      if (newKey) affectedKeys.add(newKey);
      if (oldKey && oldKey !== newKey) droppedKeys.add(oldKey);
      nextRows.push(partyChanged || amtChanged ? { ...resolved, balance: null } : resolved);
    }

    const matchedUpdates: Record<
      string,
      { acc: ShopAccount; partyName: string; matchedAccountId: string; bucket: BucketType; category: string }
    > = {};
    for (const r of nextRows) {
      const newKey = normalizePartyKey(r.partyName);
      if (!newKey) continue;
      const matchedTarget = accounts.find(
        (a) =>
          normalizePartyKey(a.name) === newKey ||
          a.name.trim().toLowerCase() === (r.partyName || '').trim().toLowerCase()
      );
      if (matchedTarget) {
        matchedUpdates[newKey] = {
          acc: matchedTarget,
          partyName: matchedTarget.name,
          matchedAccountId: matchedTarget.id,
          bucket: getAccountBucket(matchedTarget),
          category: getBaseCategory(matchedTarget.category) || 'Udhari',
        };
      }
    }

    const activeRowKeys = new Set(
      nextRows.filter((r) => r.selected).map((r) => normalizePartyKey(r.partyName)).filter(Boolean)
    );
    const singleMatchedKey = activeRowKeys.size === 1 ? Array.from(activeRowKeys)[0] : '';
    const singleMatchedInfo = singleMatchedKey ? matchedUpdates[singleMatchedKey] : undefined;

    setGroupOverrides((prev) => {
      const next = { ...prev };
      for (const dk of droppedKeys) {
        const stillExists = nextRows.some((r) => normalizePartyKey(r.partyName) === dk);
        if (!stillExists && dk !== '__shop_target__' && dk !== '__single_party__') {
          delete next[dk];
        }
      }
      for (const [k, info] of Object.entries(matchedUpdates)) {
        const isSingleSwitched = droppedKeys.has(k) || !next[k] || next[k].matchedAccountId !== info.matchedAccountId;
        const targetPersp: StatementPerspective | undefined =
          info.bucket === 'bucket2' || info.bucket === 'bucket3' ? 'our_books' : undefined;
        next[k] = {
          ...(isSingleSwitched ? {} : next[k]),
          partyName: info.partyName,
          matchedAccountId: info.matchedAccountId,
          selectedAccountIds:
            !isSingleSwitched && next[k]?.selectedAccountIds && next[k].selectedAccountIds!.length > 1
              ? next[k].selectedAccountIds
              : [info.matchedAccountId],
          matchConfirmed: true,
          bucket: info.bucket,
          category: info.category,
          bucketVerified: true,
          ...(targetPersp ? { perspective: targetPersp } : {}),
        };
      }
      if (singleMatchedInfo && (detectedMode === 'single_party' || detectedMode === 'shop_account')) {
        const singleKey = detectedMode === 'shop_account' ? '__shop_target__' : '__single_party__';
        const prevTargetId = next[singleKey]?.matchedAccountId;
        const switchedSingle = prevTargetId && prevTargetId !== singleMatchedInfo.matchedAccountId;
        const targetPersp: StatementPerspective | undefined =
          singleMatchedInfo.bucket === 'bucket2' || singleMatchedInfo.bucket === 'bucket3'
            ? 'our_books'
            : undefined;
        next[singleKey] = {
          ...(switchedSingle ? {} : next[singleKey]),
          partyName: singleMatchedInfo.partyName,
          matchedAccountId: singleMatchedInfo.matchedAccountId,
          selectedAccountIds: [singleMatchedInfo.matchedAccountId],
          multiAccountSplitMode: 'each',
          perAccountAmounts: undefined,
          matchConfirmed: true,
          bucket: singleMatchedInfo.bucket,
          category: singleMatchedInfo.category,
          bucketVerified: true,
          ...(targetPersp ? { perspective: targetPersp } : {}),
          ...(switchedSingle ? { openingSignedDr: 0, statementSignedDr: null, reconcileMode: 'append_only' } : {}),
        };
      }
      return next;
    });

    if (singleMatchedInfo && (detectedMode === 'single_party' || detectedMode === 'shop_account')) {
      setTargetAccountId(singleMatchedInfo.matchedAccountId);
      setPageAccountHints([singleMatchedInfo.partyName]);
    }

    const finalRows = nextRows.map((r) => {
      const k = normalizePartyKey(r.partyName);
      return k && affectedKeys.has(k) ? { ...r, balance: null } : r;
    });
    setRows(verifyMathRunningBalances(finalRows));
    clearStaleGroupClosingOnRowMutation('', Array.from(affectedKeys));
    const pendingCount = Object.keys(reviewRowDrafts).length;
    setReviewRowDrafts({});

    const flashed: Record<string, boolean> = {};
    for (const r of nextRows) {
      flashed[r.id] = true;
    }
    setRowUpdateFlash(flashed);
    setTimeout(() => {
      setRowUpdateFlash({});
    }, 1800);

    setFeedback({
      type: 'ok',
      msg:
        pendingCount > 0
          ? `Updated ${pendingCount} edited row(s) & synced all ${nextRows.length} entries with detail cards.`
          : `All ${nextRows.length} rows verified & synced with detail cards.`,
    });
    return true;
  };

  const handleDeleteExtractedRow = (rowId: string) => {
    const targetRow = rows.find((x) => x.id === rowId);
    const oldKey = targetRow ? normalizePartyKey(targetRow.partyName) : '';
    setRows((prev) =>
      verifyMathRunningBalances(
        prev
          .filter((x) => x.id !== rowId)
          .map((x) =>
            oldKey && normalizePartyKey(x.partyName) === oldKey
              ? { ...x, balance: null }
              : x
          )
      )
    );
    clearStaleGroupClosingOnRowMutation(oldKey, targetRow?.partyName ? [targetRow.partyName] : []);
    setReviewRowDrafts((prev) => {
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
    setInlineCustomSplitDrafts((prev) => {
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
  };

  const clearStaleGroupClosingOnRowMutation = (
    oldGroupKey: string,
    extraNamesOrKeys: string[] = []
  ) => {
    setLastReportedClosingSignedDr(null);
    setLastReportedClosingRawSide(null);

    const keysToClear = new Set<string>();
    const addCandidateKey = (raw?: string) => {
      if (!raw) return;
      keysToClear.add(raw);
      const norm = normalizePartyKey(raw);
      if (norm) keysToClear.add(norm);
    };
    addCandidateKey(oldGroupKey);
    for (const item of extraNamesOrKeys) {
      addCandidateKey(item);
    }
    keysToClear.add('__shop_target__');
    keysToClear.add('__single_party__');

    setPartySummaryMap((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const k of keysToClear) {
        if (next[k] && (next[k].closingSignedDr !== null || next[k].closingRawSide !== null)) {
          next[k] = {
            ...next[k],
            closingSignedDr: null,
            closingRawSide: null,
          };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    setGroupOverrides((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const k of keysToClear) {
        const existing = next[k];
        if (existing && existing.statementSignedDr !== undefined) {
          const copy = { ...existing };
          delete copy.statementSignedDr;
          next[k] = copy;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  };

  const handleCardRowReassignParty = (
    rowId: string,
    newPartyName: string,
    oldGroupKey: string
  ) => {
    const trimmed = newPartyName.trim();
    if (!trimmed || isPlaceholderPartyLabel(trimmed)) {
      setFeedback({
        type: 'err',
        msg: 'Placeholder names like "Account 1" allowed nahi hain — sahi account ya customer naam dalein.',
      });
      return;
    }
    const cleanTarget = cleanPartyName(trimmed) || trimmed;
    const newKey = normalizePartyKey(cleanTarget);
    const matchedAcc = accounts.find(
      (a) =>
        a.name.trim().toLowerCase() === cleanTarget.toLowerCase() ||
        (newKey && normalizePartyKey(a.name) === newKey)
    );

    const sourceRow = rows.find((x) => x.id === rowId);
    const sourceKey = sourceRow ? normalizePartyKey(sourceRow.partyName) : '';
    const updatedRows = rows.map((x) => {
      if (x.id === rowId) {
        return {
          ...x,
          partyName: matchedAcc ? matchedAcc.name : cleanTarget,
          balance: null,
        };
      }
      const xKey = normalizePartyKey(x.partyName);
      if (xKey && (xKey === oldGroupKey || xKey === sourceKey || xKey === newKey)) {
        return { ...x, balance: null };
      }
      return x;
    });
    setRows(verifyMathRunningBalances(updatedRows));
    setInlineCustomSplitDrafts((prev) => {
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
    clearStaleGroupClosingOnRowMutation(oldGroupKey, [
      sourceRow?.partyName || '',
      cleanTarget,
      matchedAcc?.name || '',
      newKey,
    ]);

    if (newKey) {
      const allActiveBelongToNew = updatedRows
        .filter((r) => r.selected)
        .every((r) => normalizePartyKey(r.partyName) === newKey);
      const oldStillHasRows = Boolean(
        oldGroupKey &&
          oldGroupKey !== '__shop_target__' &&
          oldGroupKey !== '__single_party__' &&
          updatedRows.some((r) => normalizePartyKey(r.partyName) === oldGroupKey)
      );

      setGroupOverrides((prev) => {
        const next = { ...prev };
        if (
          oldGroupKey &&
          oldGroupKey !== newKey &&
          oldGroupKey !== '__shop_target__' &&
          oldGroupKey !== '__single_party__' &&
          !oldStillHasRows
        ) {
          delete next[oldGroupKey];
        }
        if (matchedAcc) {
          const accBucket = getAccountBucket(matchedAcc);
          const accCat = getBaseCategory(matchedAcc.category) || 'Udhari';
          const targetPersp: StatementPerspective | undefined =
            accBucket === 'bucket2' || accBucket === 'bucket3' ? 'our_books' : undefined;
          const switched = next[newKey]?.matchedAccountId !== matchedAcc.id;
          next[newKey] = {
            ...(switched ? {} : next[newKey]),
            partyName: matchedAcc.name,
            matchedAccountId: matchedAcc.id,
            selectedAccountIds: [matchedAcc.id],
            multiAccountSplitMode: 'each',
            perAccountAmounts: undefined,
            matchConfirmed: true,
            bucket: accBucket,
            category: accCat,
            bucketVerified: true,
            ...(targetPersp ? { perspective: targetPersp } : {}),
            balanceAction: next[newKey]?.balanceAction ?? null,
          };
          if (allActiveBelongToNew && (detectedMode === 'single_party' || detectedMode === 'shop_account')) {
            const singleKey = detectedMode === 'shop_account' ? '__shop_target__' : '__single_party__';
            next[singleKey] = {
              partyName: matchedAcc.name,
              matchedAccountId: matchedAcc.id,
              selectedAccountIds: [matchedAcc.id],
              multiAccountSplitMode: 'each',
              perAccountAmounts: undefined,
              matchConfirmed: true,
              bucket: accBucket,
              category: accCat,
              bucketVerified: true,
              ...(targetPersp ? { perspective: targetPersp } : {}),
              openingSignedDr: 0,
              statementSignedDr: null,
              reconcileMode: 'append_only',
              balanceAction: next[singleKey]?.balanceAction ?? null,
            };
          }
        } else if (!next[newKey]) {
          next[newKey] = {
            partyName: cleanTarget,
            matchConfirmed: true,
          };
        }
        return next;
      });

      if (matchedAcc && allActiveBelongToNew && (detectedMode === 'single_party' || detectedMode === 'shop_account')) {
        setTargetAccountId(matchedAcc.id);
        setPageAccountHints([matchedAcc.name]);
        setFirstPageOpeningSignedDr(null);
        setFirstPageOpeningRawSide(null);
      }
    }

    if (importedSourceKind !== 'pdf' && scanPartyMode !== 'multi_party') {
      const distinctKeys = new Set(
        updatedRows
          .filter((r) => r.selected)
          .map((r) => normalizePartyKey(r.partyName) || (r.partyName || '').trim().toLowerCase())
          .filter(Boolean)
      );
      if (distinctKeys.size > 1) {
        setScanPartyMode('multi_party');
      }
    }
  };

  const handleCardRowAmountChange = (
    rowId: string,
    newAmount: number,
    oldGroupKey: string
  ) => {
    const safeAmt = Number.isFinite(newAmount) && newAmount >= 0 ? newAmount : 0;
    const targetRow = rows.find((x) => x.id === rowId);
    const targetRowKey = targetRow ? normalizePartyKey(targetRow.partyName) : '';
    setRows((prev) =>
      verifyMathRunningBalances(
        prev.map((x) => {
          const xKey = normalizePartyKey(x.partyName);
          if (x.id === rowId) {
            const isCreditSide = x.credit > 0 && x.debit <= 0;
            return {
              ...x,
              debit: isCreditSide ? 0 : safeAmt,
              credit: isCreditSide ? safeAmt : 0,
              balance: null,
            };
          }
          if (
            oldGroupKey === '__shop_target__' ||
            oldGroupKey === '__single_party__' ||
            (xKey && (xKey === oldGroupKey || xKey === targetRowKey))
          ) {
            return { ...x, balance: null };
          }
          return x;
        })
      )
    );
    clearStaleGroupClosingOnRowMutation(
      oldGroupKey,
      targetRow?.partyName ? [targetRow.partyName] : []
    );
  };

  const handleCardRowToggleSide = (rowId: string, oldGroupKey: string) => {
    const targetRow = rows.find((x) => x.id === rowId);
    const targetRowKey = targetRow ? normalizePartyKey(targetRow.partyName) : '';
    setRows((prev) =>
      verifyMathRunningBalances(
        prev.map((x) => {
          const xKey = normalizePartyKey(x.partyName);
          if (x.id === rowId) {
            const amt = x.debit > 0 ? x.debit : x.credit;
            const wasCredit = x.credit > 0 && x.debit <= 0;
            return {
              ...x,
              debit: wasCredit ? amt : 0,
              credit: wasCredit ? 0 : amt,
              balance: null,
            };
          }
          if (
            oldGroupKey === '__shop_target__' ||
            oldGroupKey === '__single_party__' ||
            (xKey && (xKey === oldGroupKey || xKey === targetRowKey))
          ) {
            return { ...x, balance: null };
          }
          return x;
        })
      )
    );
    clearStaleGroupClosingOnRowMutation(
      oldGroupKey,
      targetRow?.partyName ? [targetRow.partyName] : []
    );
  };

  const handleCardRowDelete = (rowId: string, oldGroupKey: string) => {
    const targetRow = rows.find((x) => x.id === rowId);
    handleDeleteExtractedRow(rowId);
    clearStaleGroupClosingOnRowMutation(
      oldGroupKey,
      targetRow?.partyName ? [targetRow.partyName] : []
    );
  };

  const handleAddManualRow = (prefill?: {
    partyName?: string;
    particulars?: string;
    amount?: number;
    side?: 'debit' | 'credit';
  }) => {
    const today = new Date().toISOString().slice(0, 10);
    const defaultParty =
      prefill?.partyName !== undefined
        ? prefill.partyName
        : detectedMode === 'multi_party'
        ? ''
        : pageAccountHints[0] || '';
    const amt = Math.max(0, Number(prefill?.amount || 0));
    const side = prefill?.side || 'debit';
    const newId = `manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newRow: ParsedScannerRow = {
      id: newId,
      date: today,
      partyName: defaultParty,
      particulars: prefill?.particulars || 'Manual Entry',
      debit: side === 'debit' ? amt : 0,
      credit: side === 'credit' ? amt : 0,
      balance: null,
      balanceSide: side === 'debit' ? 'Dr' : 'Cr',
      utr: '',
      selected: true,
    };
    setRows((prev) => verifyMathRunningBalances([...prev, newRow]));
    setFeedback({
      type: 'ok',
      msg: 'New entry row added. Select or type Account Name, enter exact Amount, and click Update before saving.',
    });
  };

  const handleExcelCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    resetExtractionState();
    setImportedSourceKind('excel');
    setImportedFileName(file.name);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

      const filePartyHint = extractPartyHintFromFileName(file.name);
      const hints: string[] = [];
      const mapped: ParsedScannerRow[] = [];

      jsonRows.forEach((r, idx) => {
        const keys = Object.keys(r);
        const findVal = (patterns: string[]) => {
          const k = keys.find((key) => patterns.some((p) => key.toLowerCase().includes(p)));
          return k ? r[k] : '';
        };

        const dateVal = normalizeDateStr(String(findVal(['date', 'txn date', 'value date', 'time']) || ''));
        const partVal = String(
          findVal(['particular', 'narration', 'description', 'remark', 'note', 'detail']) ||
            'Imported Row'
        );
        const partyRaw =
          cleanPartyName(String(findVal(['party', 'customer', 'client', 'account name', 'name']) || '')) ||
          extractPartyFromParticulars(partVal) ||
          filePartyHint ||
          '';
        const debitRaw = Math.abs(
          parseNumericAmount(findVal(['debit', 'withdrawal', 'dr', 'you gave', 'diya']))
        );
        const creditRaw = Math.abs(
          parseNumericAmount(findVal(['credit', 'deposit', 'cr', 'you got', 'aaya', 'mila']))
        );
        const balRawStr = String(findVal(['balance', 'closing', 'net']) || '').trim();
        const balSide = parseBalanceSide(balRawStr);
        const parsedBalVal = balRawStr ? parseNumericAmount(balRawStr) : null;
        const singleSidedRow = (debitRaw > 0 && creditRaw === 0) || (creditRaw > 0 && debitRaw === 0);
        const balVal =
          parsedBalVal !== null && Math.abs(parsedBalVal) < 0.01 && singleSidedRow
            ? null
            : parsedBalVal;

        if (partyRaw && !hints.includes(partyRaw)) hints.push(partyRaw);
        if (isNoiseSummaryRow(partVal, debitRaw, creditRaw)) return;

        mapped.push({
          id: `xls_${idx}_${Date.now()}`,
          date: dateVal,
          partyName: partyRaw,
          particulars: partVal === 'Imported Row' && partyRaw ? partyRaw : partVal,
          debit: debitRaw,
          credit: creditRaw,
          balance: balVal,
          balanceSide: balSide,
          utr: String(findVal(['utr', 'ref', 'rrn']) || ''),
          selected: true,
        });
      });

      if (hints.length === 0 && filePartyHint) {
        hints.push(filePartyHint);
      }
      backfillMissingPartyNames(mapped, hints, filePartyHint, hints.length > 1 ? ['multi_customer'] : []);

      const verified = verifyMathRunningBalances(mapped);
      setRows(verified);
      setPageAccountHints(hints);
      setPageReportTypes(hints.length > 1 ? ['multi_customer'] : ['single_customer']);
      const lastBal = verified[verified.length - 1]?.balance;
      const calcExcelNet = Math.abs(
        verified.reduce((s, r) => s + Number(r.debit || 0) - Number(r.credit || 0), 0)
      );
      if (lastBal !== null && lastBal !== undefined && (Math.abs(lastBal) > 0 || calcExcelNet === 0)) {
        setLastReportedClosingSignedDr(
          toSignedDr(lastBal, verified[verified.length - 1]?.balanceSide, 'Dr')
        );
        setDetectedClosingInput(String(Math.abs(lastBal)));
      } else if (calcExcelNet > 0) {
        setDetectedClosingInput(String(Math.round(calcExcelNet)));
      }
      setFeedback({
        type: 'ok',
        msg: `Parsed ${verified.length} rows from ${file.name} with zero column shift.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Excel/CSV parse failed',
      });
    } finally {
      e.target.value = '';
    }
  };

  const isPdfSingleAccountMode =
    importedSourceKind === 'pdf' &&
    scanPartyMode !== 'multi_party' &&
    scanPartyMode !== 'shop_account';

  // Compute grouped account previews dynamically from rows + overrides + Hindi/English smart matching
  const { detectedMode, groups } = useMemo(
    () =>
      buildScannerAccountGroups({
        rows,
        accounts,
        recentAccountIds,
        scanPartyMode,
        targetShopAccount: targetAccount,
        pageAccountHints,
        pageReportTypes,
        firstPageOpeningSignedDr,
        lastReportedClosingSignedDr,
        firstPageOpeningRawSide,
        lastReportedClosingRawSide,
        partySummaryMap,
        manualOverrides: groupOverrides,
        defaultToPartyMode: scannerMode === 'khatabook' || isPdfSingleAccountMode,
        forceSingleTargetAccount: isPdfSingleAccountMode,
      }),
    [
      rows,
      accounts,
      recentAccountIds,
      scanPartyMode,
      targetAccount,
      pageAccountHints,
      pageReportTypes,
      firstPageOpeningSignedDr,
      lastReportedClosingSignedDr,
      firstPageOpeningRawSide,
      lastReportedClosingRawSide,
      partySummaryMap,
      groupOverrides,
      scannerMode,
      isPdfSingleAccountMode,
    ]
  );

  const primaryGroup = groups[0] || null;
  const singleTargetDisplayName = useMemo(() => {
    if (!primaryGroup) {
      return cleanPartyName(extractPartyHintFromFileName(importedFileName) || '') || 'Khatabook Account';
    }
    const matched = primaryGroup.matchedAccountId
      ? accounts.find((a) => a.id === primaryGroup.matchedAccountId)
      : null;
    return matched?.name || primaryGroup.partyName.trim() || 'Khatabook Account';
  }, [primaryGroup, accounts, importedFileName]);

  const distinctOtherPdfParties = useMemo(
    () => extractDistinctPdfPartyNames(rows, pageAccountHints, singleTargetDisplayName),
    [rows, pageAccountHints, singleTargetDisplayName]
  );

  const khatabookPartiesSummary = useMemo(
    () => computeStandaloneKhatabookParties(khatabookEntries),
    [khatabookEntries]
  );

  const distinctKhatabookOnlyParties = useMemo(() => {
    const shopNameKeys = new Set(
      accounts.map((a) => normalizePartyKey(a.name) || a.name.trim().toLowerCase())
    );
    return khatabookPartiesSummary.parties.filter((p) => {
      const k = normalizePartyKey(p.partyName) || p.partyName.trim().toLowerCase();
      return Boolean(p.partyName.trim()) && !shopNameKeys.has(k);
    });
  }, [accounts, khatabookPartiesSummary.parties]);

  // Detect non-core extra shop_accounts matching other PDF party names for optional manual review ONLY (never auto-checked for deletion)
  const autoMatchedExtraShopAccounts = useMemo(() => {
    const targetId = primaryGroup?.matchedAccountId;
    const selectedSet = new Set(primaryGroup?.selectedAccountIds || []);
    const matched: ShopAccount[] = [];
    const seenIds = new Set<string>();
    for (const pName of distinctOtherPdfParties) {
      const cands = findAccountMatchCandidates(pName, accounts, recentAccountIds);
      for (const c of cands) {
        if (c.score < 75) continue;
        if (c.account.id === targetId || selectedSet.has(c.account.id)) continue;
        if (seenIds.has(c.account.id)) continue;
        // Protect core Cash / Bank / Portal / Loan / Credit Card accounts from auto-suggestion
        const catLow = String(c.account.category || '').toLowerCase();
        const nameLow = String(c.account.name || '').toLowerCase();
        const isProtectedCore =
          catLow.includes('cash') ||
          catLow.includes('bank') ||
          catLow.includes('portal') ||
          catLow.includes('loan') ||
          catLow.includes('credit card') ||
          nameLow.includes('cash galla') ||
          nameLow.includes('upi');
        if (isProtectedCore) continue;
        seenIds.add(c.account.id);
        matched.push(c.account);
      }
    }
    return matched;
  }, [distinctOtherPdfParties, accounts, recentAccountIds, primaryGroup]);

  const extraShopCandidateAccounts = useMemo(() => {
    const targetId = primaryGroup?.matchedAccountId;
    const selectedSet = new Set(primaryGroup?.selectedAccountIds || []);
    return accounts.filter((a) => a.id !== targetId && !selectedSet.has(a.id));
  }, [accounts, primaryGroup]);

  const autoMatchedExtraKbParties = useMemo(() => {
    const targetKey = singleTargetDisplayName.trim().toLowerCase();
    const otherKeySet = new Set(
      distinctOtherPdfParties.map((p) => normalizePartyKey(p)).filter(Boolean)
    );
    return khatabookPartiesSummary.parties.filter((p) => {
      if (p.partyKey === targetKey) return false;
      return otherKeySet.has(normalizePartyKey(p.partyName));
    });
  }, [khatabookPartiesSummary.parties, distinctOtherPdfParties, singleTargetDisplayName]);

  // Safety: never auto-select existing shop_accounts for deletion; require explicit manual user opt-in.
  useEffect(() => {
    setExtraShopIdsToDelete({});
  }, [primaryGroup?.matchedAccountId, importedFileName]);

  useEffect(() => {
    if (autoMatchedExtraKbParties.length > 0) {
      setExtraKbKeysToDelete((prev) => {
        const next = { ...prev };
        let changed = false;
        for (const p of autoMatchedExtraKbParties) {
          if (next[p.partyKey] === undefined) {
            next[p.partyKey] = true;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
  }, [autoMatchedExtraKbParties]);

  const checkedExtraShopAccounts = useMemo(
    () => extraShopCandidateAccounts.filter((a) => Boolean(extraShopIdsToDelete[a.id])),
    [extraShopCandidateAccounts, extraShopIdsToDelete]
  );

  const checkedExtraKbParties = useMemo(
    () =>
      khatabookPartiesSummary.parties.filter(
        (p) =>
          p.partyKey !== singleTargetDisplayName.trim().toLowerCase() &&
          Boolean(extraKbKeysToDelete[p.partyKey])
      ),
    [khatabookPartiesSummary.parties, singleTargetDisplayName, extraKbKeysToDelete]
  );

  // Check if all groups have confirmed account match AND explicit balance action
  const unresolvedGroups = useMemo(
    () =>
      groups.filter(
        (g) => !g.matchConfirmed || (Boolean(g.matchedAccountId) && g.balanceAction === null)
      ),
    [groups]
  );

  const filteredRows = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    return rows.filter((r) => {
      if (partyFilter !== 'all') {
        const key = normalizePartyKey(r.partyName) || 'general_party';
        if (key !== partyFilter) return false;
      }
      if (q) {
        const match =
          r.particulars.toLowerCase().includes(q) ||
          (r.rawText || '').toLowerCase().includes(q) ||
          (r.partyName || '').toLowerCase().includes(q) ||
          r.date.includes(q) ||
          String(r.debit).includes(q) ||
          String(r.credit).includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [rows, partyFilter, tableSearch]);

  const totalTablePages = Math.max(1, Math.ceil(filteredRows.length / TABLE_PAGE_SIZE));
  const safeTablePage = Math.min(tablePage, totalTablePages);
  const paginatedRows = useMemo(() => {
    const start = (safeTablePage - 1) * TABLE_PAGE_SIZE;
    return filteredRows.slice(start, start + TABLE_PAGE_SIZE);
  }, [filteredRows, safeTablePage]);

  const handleOption1Apply = async () => {
    if (!targetAccount) return;
    const val = Number(detectedClosingInput);
    if (isNaN(val) || val < 0) {
      setFeedback({ type: 'err', msg: 'Enter a valid Closing Balance amount (₹).' });
      return;
    }
    setImporting(true);
    setFeedback(null);
    try {
      const disp = getDisplayBalance(targetAccount);
      const targetRaw = disp.isAssetNormal ? -Math.abs(val) : Math.abs(val);
      await onImportOption1SetBalance(
        targetAccount,
        targetRaw,
        `Universal Scanner Exact Closing Set (${staff})`
      );
      setFeedback({
        type: 'ok',
        msg: `Exact Closing Applied: ${targetAccount.name} balance set to ${formatINR(val)} ${disp.isAssetNormal ? 'Dr.' : 'Cr.'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Exact Closing update failed',
      });
    } finally {
      setImporting(false);
    }
  };

  const resolveMultiAccountOverridesForGroup = (g: ScannerAccountPreview) => {
    if (g.selectedAccountIds.length <= 1) {
      return {
        multiAccountSplitMode: g.multiAccountSplitMode,
        perAccountAmounts: g.perAccountAmounts,
        effectivePartyName: g.partyName.trim() || 'Customer Ledger',
      };
    }
    const selectedNames = g.selectedAccountIds
      .map((id) => accounts.find((a) => a.id === id)?.name)
      .filter((n): n is string => Boolean(n));
    const joinedPartyName =
      selectedNames.length === 0
        ? g.partyName.trim() || 'Multi-Account Allocation'
        : selectedNames.length <= 3
        ? selectedNames.join(', ')
        : `${selectedNames.slice(0, 3).join(', ')} (+${selectedNames.length - 3} more)`;

    const drafts = multiAccountDraftAmounts[g.groupKey];
    const hasDrafts = Boolean(drafts && Object.keys(drafts).length > 0);
    if (g.multiAccountSplitMode === 'custom' || hasDrafts) {
      const mergedAmounts: Record<string, number> = { ...(g.perAccountAmounts || {}) };
      for (const accId of g.selectedAccountIds) {
        const rawDraft = drafts?.[accId];
        if (rawDraft !== undefined && rawDraft.trim() !== '') {
          const parsed = Math.max(0, Number(rawDraft));
          mergedAmounts[accId] = Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
        } else if (mergedAmounts[accId] === undefined) {
          mergedAmounts[accId] = 0;
        }
      }
      return {
        multiAccountSplitMode: 'custom' as const,
        perAccountAmounts: mergedAmounts,
        effectivePartyName: joinedPartyName,
      };
    }
    return {
      multiAccountSplitMode: g.multiAccountSplitMode,
      perAccountAmounts: g.perAccountAmounts,
      effectivePartyName: joinedPartyName,
    };
  };

  const handleConfirmSaveBatches = async () => {
    if (groups.length === 0 || unresolvedGroups.length > 0) return;

    // Auto-commit any pending row drafts from the Check & Update list so no edits are lost
    const pendingIds = Object.keys(reviewRowDrafts);
    let effectiveGroups = groups;
    if (pendingIds.length > 0) {
      const patchedRows: ParsedScannerRow[] = [];
      for (const r of rows) {
        const draft = reviewRowDrafts[r.id];
        if (!draft) {
          patchedRows.push(r);
          continue;
        }
        const resolved = resolveDraftPartyAndAmount(r, draft);
        if (!resolved) {
          setFeedback({
            type: 'err',
            msg: 'Placeholder names like "Account 1" or "Party 1" allowed nahi hain — sahi naam dalein.',
          });
          return;
        }
        patchedRows.push(resolved);
      }
      const verifiedPatched = verifyMathRunningBalances(patchedRows);
      setRows(verifiedPatched);
      setReviewRowDrafts({});
      effectiveGroups = buildScannerAccountGroups({
        rows: verifiedPatched,
        accounts,
        recentAccountIds,
        scanPartyMode,
        targetShopAccount: targetAccount,
        pageAccountHints,
        pageReportTypes,
        firstPageOpeningSignedDr,
        lastReportedClosingSignedDr,
        firstPageOpeningRawSide,
        lastReportedClosingRawSide,
        partySummaryMap,
        manualOverrides: groupOverrides,
        defaultToPartyMode: scannerMode === 'khatabook' || isPdfSingleAccountMode,
        forceSingleTargetAccount: isPdfSingleAccountMode,
      }).groups;
    }

    setImporting(true);
    setFeedback(null);
    try {
      const batches: AccountImportBatch[] = effectiveGroups.map((g) => {
        const resolvedMulti = resolveMultiAccountOverridesForGroup(g);
        return {
          partyName: resolvedMulti.effectivePartyName,
          matchedAccountId: g.matchedAccountId,
          selectedAccountIds: g.selectedAccountIds,
          multiAccountSplitMode: resolvedMulti.multiAccountSplitMode,
          perAccountAmounts: resolvedMulti.perAccountAmounts,
          bucket: g.bucket,
          category: g.category,
          reconcileMode: g.reconcileMode,
          balanceAction: (g.selectedAccountIds.length > 0 ? g.balanceAction : 'new_account') as BalanceActionMode,
          perspective: g.perspective,
          openingSignedDr: g.openingSignedDr,
          calculatedSignedDr: g.calculatedSignedDr,
          statementSignedDr:
            g.statementSignedDr !== null &&
            (Math.abs(g.statementSignedDr) > 0 || Math.abs(g.calculatedSignedDr) === 0)
              ? g.statementSignedDr
              : null,
          rows: g.rows,
          sourceLabel:
            detectedMode === 'shop_account'
              ? 'AI Rojmel / Statement Scanner'
              : detectedMode === 'single_party'
              ? 'Khatabook Single-Party Import'
              : 'Khatabook Multi-Party Import',
          forceCreateNew: g.selectedAccountIds.length === 0 && g.matchConfirmed,
        };
      });

      const res = await onBatchImportAccounts(batches);
      const greenDebitTargets: Array<Pick<ShopAccount, 'id' | 'name' | 'category'>> = [];
      for (const b of batches) {
        if (b.bucket === 'bucket1') {
          const finalSigned =
            b.statementSignedDr !== null ? b.statementSignedDr : b.calculatedSignedDr;
          if (finalSigned >= 0 || b.balanceAction === 'add') {
            const ids = b.selectedAccountIds && b.selectedAccountIds.length > 0
              ? b.selectedAccountIds
              : b.matchedAccountId
              ? [b.matchedAccountId]
              : [];
            for (const id of ids) {
              const acc = accounts.find((a) => a.id === id);
              if (acc) greenDebitTargets.push(acc);
            }
            if (ids.length === 0) {
              greenDebitTargets.push({ id: '', name: b.partyName, category: b.category });
            }
          }
        }
      }
      if (greenDebitTargets.length > 0) {
        learnGreenDebitAccounts(greenDebitTargets);
      }

      const primaryGroup = effectiveGroups[0];
      const primarySigned =
        primaryGroup.statementSignedDr !== null
          ? primaryGroup.statementSignedDr
          : primaryGroup.calculatedSignedDr;
      const primaryAbs = Math.abs(Math.round(primarySigned));
      const primaryParty =
        effectiveGroups.length > 1
          ? `${primaryGroup.partyName} (+${effectiveGroups.length - 1} more)`
          : primaryGroup.partyName;

      // Cleanly merge & delete any selected extra shop accounts into the single target account
      let extraMergeSummary = '';
      const resolvedTargetId =
        res.targetAccountIds?.[0] ||
        primaryGroup.matchedAccountId ||
        primaryGroup.selectedAccountIds?.[0] ||
        '';
      if (resolvedTargetId && checkedExtraShopAccounts.length > 0 && onMergeExtraShopAccounts) {
        const extraIds = checkedExtraShopAccounts
          .map((a) => a.id)
          .filter((id) => id !== resolvedTargetId);
        if (extraIds.length > 0) {
          const mergeRes = await onMergeExtraShopAccounts({
            targetAccountId: resolvedTargetId,
            extraAccountIds: extraIds,
            combineBalances: combineMergedShopBalances,
          });
          extraMergeSummary = ` · ${mergeRes.deletedAccounts} extra account(s) merged & deleted (${mergeRes.movedTransactions} tx moved)`;
        }
      }

      resetExtractionState();
      setShowCheckUpdatePanel(false);
      setFeedback({
        type: 'ok',
        msg: `Verified & Saved to Supabase: ${res.accountsCreated} new account(s) created, ${res.accountsUpdated} existing account(s) updated, ${res.transactionsSaved} transaction(s) applied cleanly to balances${extraMergeSummary}!`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Supabase import failed',
      });
    } finally {
      setImporting(false);
    }
  };

  // Confirm matched account ("हाँ"): auto-verify bucket, switch full balance/amount context to confirmed account, and sync name across all 3 places
  const confirmMatchedAccountForGroup = (
    g: ScannerAccountPreview,
    acc: ShopAccount,
    opts?: { keepExistingAction?: boolean }
  ) => {
    const inferred = inferBucketFromName(acc.name, acc);
    const accBucket: BucketType = getAccountBucket(acc) || inferred.bucket;
    const accCategory = getBaseCategory(acc.category) || inferred.category || 'Udhari';
    const oldKey = g.groupKey;
    const newKey = normalizePartyKey(acc.name) || oldKey;
    const isScopedKey =
      Boolean(oldKey) && oldKey !== '__shop_target__' && oldKey !== '__single_party__';

    const oldPartyNameNorm = normalizePartyKey(g.partyName);
    const newPartyNameNorm = normalizePartyKey(acc.name);
    const oldMatchedAccount = g.matchedAccountId
      ? accounts.find((a) => a.id === g.matchedAccountId) || null
      : null;
    const oldHintNorm = pageAccountHints[0] ? normalizePartyKey(pageAccountHints[0]) : '';
    const oldHintMatchesOtherAccount = Boolean(
      oldHintNorm &&
        oldHintNorm !== newPartyNameNorm &&
        accounts.some(
          (a) =>
            a.id !== acc.id &&
            (normalizePartyKey(a.name) === oldHintNorm ||
              a.name.trim().toLowerCase() === (pageAccountHints[0] || '').trim().toLowerCase())
        )
    );
    const oldNameMatchesOtherAccount = Boolean(
      oldPartyNameNorm &&
        oldPartyNameNorm !== newPartyNameNorm &&
        accounts.some(
          (a) =>
            a.id !== acc.id &&
            (normalizePartyKey(a.name) === oldPartyNameNorm ||
              a.name.trim().toLowerCase() === g.partyName.trim().toLowerCase())
        )
    );
    const isSwitchingAccount = Boolean(
      (oldMatchedAccount && oldMatchedAccount.id !== acc.id) ||
        (g.selectedAccountIds.length > 0 && !g.selectedAccountIds.includes(acc.id)) ||
        (detectedMode === 'shop_account' && targetAccount && targetAccount.id !== acc.id) ||
        oldNameMatchesOtherAccount ||
        (groups.length <= 1 && oldHintMatchesOtherAccount)
    );

    const hasBankReport = pageReportTypes.some((t) => t === 'bank_statement');
    const accCatLower = accCategory.toLowerCase();
    const isPortalOrBank =
      accBucket === 'bucket1' &&
      (accCatLower.includes('bank') || accCatLower.includes('portal') || accCatLower.includes('wallet'));
    const targetPerspective: StatementPerspective =
      accBucket === 'bucket2' || accBucket === 'bucket3'
        ? 'our_books'
        : hasBankReport || isPortalOrBank
        ? 'bank_statement'
        : 'our_books';

    const rowsTotalDebit = g.rows.reduce((s, r) => s + Number(r.debit || 0), 0);
    const rowsTotalCredit = g.rows.reduce((s, r) => s + Number(r.credit || 0), 0);
    const recalculatedSigned =
      targetPerspective === 'bank_statement'
        ? rowsTotalCredit - rowsTotalDebit
        : rowsTotalDebit - rowsTotalCredit;

    const newPartySummary = newKey ? partySummaryMap[newKey] : undefined;
    const hasNewPartyClosing =
      newPartySummary?.closingSignedDr !== null && newPartySummary?.closingSignedDr !== undefined;
    const alignedNewPartyClosing = hasNewPartyClosing
      ? targetPerspective === 'bank_statement' &&
        accBucket === 'bucket1' &&
        newPartySummary!.closingRawSide
        ? newPartySummary!.closingRawSide === 'Cr'
          ? Math.abs(Number(newPartySummary!.closingSignedDr))
          : -Math.abs(Number(newPartySummary!.closingSignedDr))
        : Number(newPartySummary!.closingSignedDr)
      : null;

    const effectiveScannedSigned = isSwitchingAccount
      ? alignedNewPartyClosing !== null &&
        (Math.abs(alignedNewPartyClosing) > 0 || Math.abs(recalculatedSigned) === 0)
        ? alignedNewPartyClosing
        : recalculatedSigned
      : g.statementSignedDr !== null &&
        (Math.abs(g.statementSignedDr) > 0 || Math.abs(g.calculatedSignedDr) === 0)
      ? g.perspective !== targetPerspective && g.statementSignedDr === g.calculatedSignedDr
        ? recalculatedSigned
        : g.statementSignedDr
      : Math.abs(g.calculatedSignedDr) > 0 && g.perspective === targetPerspective
      ? g.calculatedSignedDr
      : recalculatedSigned;

    const existingAction = opts?.keepExistingAction && !isSwitchingAccount ? g.balanceAction : null;
    const hasNonZeroScanned = Math.abs(Math.round(effectiveScannedSigned)) > 0;
    const autoBalanceAction: BalanceActionMode =
      existingAction && existingAction !== 'new_account'
        ? existingAction
        : hasNonZeroScanned
        ? 'replace'
        : accBucket === 'bucket3'
        ? effectiveScannedSigned < 0
          ? 'add'
          : 'minus'
        : effectiveScannedSigned >= 0
        ? 'add'
        : 'minus';

    // Place 2: Update all matching rows in Extracted Transactions & Check & Update table (keeping exact amounts locked)
    const groupRowIds = new Set(g.rows.map((r) => r.id));
    const rowBelongsToGroup = (r: ParsedScannerRow) =>
      groupRowIds.has(r.id) || (isScopedKey && normalizePartyKey(r.partyName) === oldKey);

    const nextRowsSnapshot = verifyMathRunningBalances(
      rows.map((r) =>
        rowBelongsToGroup(r)
          ? {
              ...r,
              partyName: acc.name,
              ...(isSwitchingAccount ? { balance: null } : {}),
            }
          : r
      )
    );
    setRows(nextRowsSnapshot);

    setReviewRowDrafts((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [rowId, draft] of Object.entries(next)) {
        const targetRow = rows.find((x) => x.id === rowId);
        if (groupRowIds.has(rowId) || (targetRow && rowBelongsToGroup(targetRow))) {
          next[rowId] = { ...draft, partyName: acc.name, customMode: false };
          changed = true;
        }
      }
      return changed ? next : prev;
    });

    if (!isSwitchingAccount && isScopedKey && oldKey && newKey && oldKey !== newKey) {
      setPartySummaryMap((prev) => {
        if (!prev[oldKey] || prev[newKey]) return prev;
        return { ...prev, [newKey]: prev[oldKey] };
      });
    }
    if (partyFilter === oldKey && newKey) {
      setPartyFilter(newKey);
    }

    if (detectedMode === 'shop_account' || detectedMode === 'single_party' || groups.length <= 1) {
      setTargetAccountId(acc.id);
      setPageAccountHints([acc.name]);
    } else if (oldKey) {
      setPageAccountHints((prev) => {
        if (!prev.some((h) => normalizePartyKey(h) === oldKey)) return prev;
        return prev.map((h) => (normalizePartyKey(h) === oldKey ? acc.name : h));
      });
    }

    if (
      isSwitchingAccount &&
      (detectedMode === 'shop_account' || detectedMode === 'single_party' || groups.length <= 1) &&
      !hasNewPartyClosing
    ) {
      setFirstPageOpeningSignedDr(null);
      setLastReportedClosingSignedDr(null);
      setFirstPageOpeningRawSide(null);
      setLastReportedClosingRawSide(null);
    }

    if (groups.length <= 1 || isSwitchingAccount) {
      setDetectedClosingInput(String(Math.abs(Math.round(effectiveScannedSigned))));
    }

    // Place 1 & 3: Update Upper Detail Card + Auto-Verify Bucket + Lock Target Account ID & Balance Context
    const hasNewPartyOpening =
      newPartySummary?.openingSignedDr !== null && newPartySummary?.openingSignedDr !== undefined;

    const overridePatch: GroupManualOverride = {
      partyName: acc.name,
      matchedAccountId: acc.id,
      selectedAccountIds: [acc.id],
      multiAccountSplitMode: 'each',
      perAccountAmounts: undefined,
      matchConfirmed: true,
      bucket: accBucket,
      category: accCategory,
      bucketVerified: true,
      balanceAction: autoBalanceAction,
      perspective: targetPerspective,
      ...(isSwitchingAccount
        ? {
            openingSignedDr: hasNewPartyOpening ? undefined : 0,
            statementSignedDr: hasNewPartyClosing ? undefined : null,
            reconcileMode: hasNewPartyClosing ? 'exact_statement' : 'append_only',
          }
        : {}),
    };

    const oldStillHasOtherRows = Boolean(
      isScopedKey &&
        oldKey &&
        oldKey !== newKey &&
        nextRowsSnapshot.some((r) => !rowBelongsToGroup(r) && normalizePartyKey(r.partyName) === oldKey)
    );

    setGroupOverrides((prev) => {
      const next = { ...prev };
      if (isScopedKey && oldKey && newKey && oldKey !== newKey) {
        if (!oldStillHasOtherRows) {
          delete next[oldKey];
        }
        next[newKey] = {
          ...(isSwitchingAccount ? {} : prev[oldKey]),
          ...(isSwitchingAccount ? {} : prev[newKey]),
          ...overridePatch,
        };
      } else {
        next[oldKey] = {
          ...(isSwitchingAccount ? {} : prev[oldKey]),
          ...overridePatch,
        };
        if (newKey && newKey !== oldKey && next[newKey]) {
          delete next[newKey];
        }
      }
      return next;
    });

    setChoosingAccountForGroup((prev) => ({
      ...prev,
      [oldKey]: false,
      ...(newKey ? { [newKey]: false } : {}),
    }));

    const bucketLabel =
      accBucket === 'bucket1'
        ? '🔵 Assets'
        : accBucket === 'bucket3'
        ? '🟢 Loan / Dena'
        : '🔴 Udhari';
    const currDisp = getDisplayBalance(acc);
    setFeedback({
      type: 'ok',
      msg: `✓ "${acc.name}" (${formatINR(currDisp.absAmount)} ${currDisp.side}) confirmed across Detail Card, Table Rows & Accounts List · Scanned ${formatINR(Math.abs(Math.round(effectiveScannedSigned)))} locked · Bucket Auto-Verified: ${bucketLabel}.`,
    });
  };

  // Immediately verify & apply a single card's Rozamel/scanned entries to Accounts + 3-Bucket totals + Supabase
  const handleApplySingleGroupToSupabase = async (g: ScannerAccountPreview) => {
    const groupRowIds = new Set(g.rows.map((r) => r.id));
    let effectiveRowsForGroup = g.rows;
    let effectiveCalculatedSignedDr = g.calculatedSignedDr;
    let effectiveStatementSignedDr = g.statementSignedDr;
    const pendingForGroup = g.rows.some((r) => Boolean(reviewRowDrafts[r.id]));
    if (pendingForGroup) {
      const patched: ParsedScannerRow[] = [];
      let rowsAmtChanged = false;
      for (const r of g.rows) {
        const draft = reviewRowDrafts[r.id];
        if (!draft) {
          patched.push(r);
          continue;
        }
        const resolved = resolveDraftPartyAndAmount(r, draft);
        if (!resolved) {
          setFeedback({
            type: 'err',
            msg: 'Placeholder names like "Account 1" or "Party 1" allowed nahi hain — sahi naam dalein.',
          });
          return;
        }
        if (
          Number(r.debit || 0) !== Number(resolved.debit || 0) ||
          Number(r.credit || 0) !== Number(resolved.credit || 0)
        ) {
          rowsAmtChanged = true;
        }
        patched.push(resolved);
      }
      effectiveRowsForGroup = patched;
      const totD = patched.reduce((s, r) => s + Number(r.debit || 0), 0);
      const totC = patched.reduce((s, r) => s + Number(r.credit || 0), 0);
      const netDelta = g.perspective === 'bank_statement' ? totC - totD : totD - totC;
      effectiveCalculatedSignedDr = g.openingSignedDr + netDelta;
      if (rowsAmtChanged) {
        effectiveStatementSignedDr = null;
      }
    }

    setImporting(true);
    setApplyingGroupKey(g.groupKey);
    setFeedback(null);
    try {
      const resolvedMulti = resolveMultiAccountOverridesForGroup(g);
      const safeStatementSigned =
        effectiveStatementSignedDr !== null &&
        (Math.abs(effectiveStatementSignedDr) > 0 || Math.abs(effectiveCalculatedSignedDr) === 0)
          ? effectiveStatementSignedDr
          : null;
      const effectiveTargetSigned = safeStatementSigned ?? effectiveCalculatedSignedDr;
      const batch: AccountImportBatch = {
        partyName: resolvedMulti.effectivePartyName,
        matchedAccountId: g.matchedAccountId,
        selectedAccountIds: g.selectedAccountIds,
        multiAccountSplitMode: resolvedMulti.multiAccountSplitMode,
        perAccountAmounts: resolvedMulti.perAccountAmounts,
        bucket: g.bucket,
        category: g.category,
        reconcileMode: g.reconcileMode,
        balanceAction: (g.selectedAccountIds.length > 0
          ? g.balanceAction || (Math.abs(effectiveTargetSigned) > 0 ? 'replace' : 'add')
          : 'new_account') as BalanceActionMode,
        perspective: g.perspective,
        openingSignedDr: g.openingSignedDr,
        calculatedSignedDr: effectiveCalculatedSignedDr,
        statementSignedDr: safeStatementSigned,
        rows: effectiveRowsForGroup,
        sourceLabel:
          detectedMode === 'shop_account'
            ? 'AI Rojmel / Statement Scanner'
            : detectedMode === 'single_party'
            ? 'Khatabook Single-Party Import'
            : 'Khatabook Multi-Party Import',
        forceCreateNew: g.selectedAccountIds.length === 0,
      };

      const res = await onBatchImportAccounts([batch]);

      const remainingRows = rows.filter((r) => !groupRowIds.has(r.id));
      if (remainingRows.length === 0) {
        resetExtractionState();
        setShowCheckUpdatePanel(false);
      } else {
        setRows(verifyMathRunningBalances(remainingRows));
        setReviewRowDrafts((prev) => {
          const next = { ...prev };
          for (const id of groupRowIds) delete next[id];
          return next;
        });
        setGroupOverrides((prev) => {
          const next = { ...prev };
          delete next[g.groupKey];
          return next;
        });
      }

      const bucketTag =
        g.bucket === 'bucket1'
          ? '🔵 Assets'
          : g.bucket === 'bucket3'
          ? '🟢 Loan / Dena'
          : '🔴 Udhari';
      setFeedback({
        type: 'ok',
        msg: `✓ "${batch.partyName}" verified & balance updated immediately in ${bucketTag} & Supabase (${res.transactionsSaved} entry recorded)!`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to apply verified balance to Supabase',
      });
    } finally {
      setApplyingGroupKey(null);
      setImporting(false);
    }
  };

  const flushPendingReviewRowDrafts = (): {
    ok: boolean;
    updatedRows: ParsedScannerRow[];
    updatedGroups: ReturnType<typeof buildScannerAccountGroups>['groups'];
  } => {
    const pendingIds = Object.keys(reviewRowDrafts);
    if (pendingIds.length === 0) {
      return { ok: true, updatedRows: rows, updatedGroups: groups };
    }
    const patchedRows: ParsedScannerRow[] = [];
    for (const r of rows) {
      const draft = reviewRowDrafts[r.id];
      if (!draft) {
        patchedRows.push(r);
        continue;
      }
      const resolved = resolveDraftPartyAndAmount(r, draft);
      if (!resolved) {
        setFeedback({
          type: 'err',
          msg: 'Placeholder names like "Account 1" or "Party 1" allowed nahi hain — sahi naam dalein.',
        });
        return { ok: false, updatedRows: rows, updatedGroups: groups };
      }
      patchedRows.push(resolved);
    }
    const verifiedPatched = verifyMathRunningBalances(patchedRows);
    setRows(verifiedPatched);
    setReviewRowDrafts({});
    const rebuilt = buildScannerAccountGroups({
      rows: verifiedPatched,
      accounts,
      recentAccountIds,
      scanPartyMode,
      targetShopAccount: targetAccount,
      pageAccountHints,
      pageReportTypes,
      firstPageOpeningSignedDr,
      lastReportedClosingSignedDr,
      firstPageOpeningRawSide,
      lastReportedClosingRawSide,
      partySummaryMap,
      manualOverrides: groupOverrides,
      defaultToPartyMode: scannerMode === 'khatabook' || isPdfSingleAccountMode,
      forceSingleTargetAccount: isPdfSingleAccountMode,
    }).groups;
    return { ok: true, updatedRows: verifiedPatched, updatedGroups: rebuilt };
  };

  const buildSingleTargetKhatabookDrafts = (
    groupsOverride?: typeof groups
  ): Array<Omit<StandaloneKhatabookEntry, 'id' | 'createdAt'>> => {
    const entriesToSave: Array<Omit<StandaloneKhatabookEntry, 'id' | 'createdAt'>> = [];
    const targetParty = cleanPartyName(singleTargetDisplayName) || 'Customer Ledger';
    const targetKey = normalizePartyKey(targetParty);

    for (const g of groupsOverride || groups) {
      const resolvedGroupParty = isPdfSingleAccountMode
        ? targetParty
        : cleanPartyName(g.partyName) || cleanPartyName(pageAccountHints[0]) || 'Customer Ledger';
      if (g.rows.length > 0) {
        for (const r of g.rows) {
          if (!r.selected) continue;
          const amt = r.debit > 0 ? r.debit : r.credit;
          if (!amt || amt <= 0) continue;
          const origRowParty =
            cleanPartyName(r.partyName) || extractPartyFromParticulars(r.particulars) || '';
          const finalParty = isPdfSingleAccountMode
            ? resolvedGroupParty
            : origRowParty || resolvedGroupParty;
          const origDiffers =
            origRowParty && normalizePartyKey(origRowParty) !== (isPdfSingleAccountMode ? targetKey : normalizePartyKey(finalParty));
          const basePart = String(r.particulars || '').trim();
          const preservedNote =
            origDiffers && !basePart.toLowerCase().includes(origRowParty.toLowerCase())
              ? `[Party: ${origRowParty}] ${basePart || `[Scanned Khatabook] ${origRowParty}`}`.trim()
              : basePart || `[Scanned Khatabook] ${finalParty}`;
          entriesToSave.push({
            partyName: finalParty,
            amount: Math.abs(Math.round(amt)),
            direction: r.debit > 0 ? 'diya' : 'mila',
            date: r.date || new Date().toISOString().slice(0, 10),
            note: preservedNote,
            staff,
            pushedToMain: null,
          });
        }
      } else {
        const signed = g.statementSignedDr !== null ? g.statementSignedDr : g.calculatedSignedDr;
        const absAmt = Math.abs(Math.round(signed));
        if (absAmt > 0) {
          entriesToSave.push({
            partyName: resolvedGroupParty,
            amount: absAmt,
            direction: signed >= 0 ? 'diya' : 'mila',
            date: new Date().toISOString().slice(0, 10),
            note: '[Scanned Khatabook Summary]',
            staff,
            pushedToMain: null,
          });
        }
      }
    }
    return entriesToSave;
  };

  const executeSaveGroupsToKhatabookVault = async () => {
    if ((!onSaveToKhatabookVault && !onMergeKhatabookVaultAccounts) || groups.length === 0) return;
    const flushed = flushPendingReviewRowDrafts();
    if (!flushed.ok) return;
    setImporting(true);
    setFeedback(null);
    try {
      const entriesToSave = buildSingleTargetKhatabookDrafts(flushed.updatedGroups);
      if (entriesToSave.length === 0) {
        setFeedback({ type: 'err', msg: 'Khatabook Vault में सेव करने के लिए कोई valid राशि नहीं मिली।' });
        return;
      }

      const targetParty = cleanPartyName(singleTargetDisplayName) || entriesToSave[0]?.partyName || 'Khatabook Party';
      const extraKeys = checkedExtraKbParties.map((p) => p.partyKey);

      let savedCount = entriesToSave.length;
      let extraDeletedCount = 0;

      if (onMergeKhatabookVaultAccounts && (isPdfSingleAccountMode || extraKeys.length > 0)) {
        const res = await onMergeKhatabookVaultAccounts({
          targetPartyName: targetParty,
          extraPartyKeys: extraKeys,
          newEntries: entriesToSave,
        });
        savedCount = res.addedEntries + res.movedEntries;
        extraDeletedCount = res.deletedParties;
      } else if (onSaveToKhatabookVault) {
        savedCount = await onSaveToKhatabookVault(entriesToSave);
      }

      const totalVaultAmt = entriesToSave.reduce((s, e) => s + Number(e.amount || 0), 0);
      const firstParty = targetParty;
      const firstDir = entriesToSave[0]?.direction || 'diya';

      setVaultMergeConfirmOpen(false);
      resetExtractionState(false);
      const savedPartyCount = new Set(
        entriesToSave.map((e) => normalizePartyKey(e.partyName) || e.partyName.toLowerCase())
      ).size;
      setFeedback({
        type: 'ok',
        msg:
          !isPdfSingleAccountMode && savedPartyCount > 1 && extraDeletedCount === 0
            ? `📒 ${savedCount} Khatabook entry(s) saved across ${savedPartyCount} separate accounts (0 automatic impact on main balances).`
            : `📒 ${savedCount} Khatabook entry(s) merged cleanly into 1 account ("${firstParty}")${
                extraDeletedCount > 0 ? ` & ${extraDeletedCount} extra account(s) deleted` : ''
              } (0 automatic impact on main balances).`,
      });

      if (onRequestPostSectionUpdate && totalVaultAmt > 0) {
        onRequestPostSectionUpdate({
          id: `kb_scan_sec_${Date.now()}`,
          origin: 'scanner',
          title: `Khatabook Saved (View-Only): ${
            !isPdfSingleAccountMode && savedPartyCount > 1 ? `${savedPartyCount} Accounts` : firstParty
          } · ${formatINR(totalVaultAmt)}`,
          subtitle: `${savedCount} entry(s) saved${
            !isPdfSingleAccountMode && savedPartyCount > 1
              ? ` across ${savedPartyCount} Khatabook accounts`
              : ` in 1 Khatabook account "${firstParty}"`
          } — optional section update check`,
          direction: firstDir === 'mila' ? 'incoming' : 'outgoing',
          directionLabel: firstDir === 'mila' ? 'Khatabook Mila (Incoming)' : 'Khatabook Diya (Outgoing)',
          partyName: firstParty,
          amount: Math.abs(Math.round(totalVaultAmt)),
          date: entriesToSave[0]?.date || new Date().toISOString().slice(0, 10),
          note: `[Khatabook Scan] ${firstParty}`,
          staff,
          suggestedSection: 'skip',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to save to Khatabook View-Only Vault',
      });
    } finally {
      setImporting(false);
    }
  };

  const handleSaveGroupsToKhatabookVault = () => {
    if (groups.length === 0) return;
    const flushed = flushPendingReviewRowDrafts();
    if (!flushed.ok) return;
    setVaultMergeConfirmOpen(true);
  };

  const mathValidCount = rows.filter((r) => r.mathValid === true).length;
  const mathWarnCount = rows.filter((r) => r.mathValid === false).length;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Universal AI Rojmel, Bank &amp; Khatabook Scanner
            </h2>
            <p className="text-xs text-slate-500">
              Hindi + English smart matching · Duplicate prevention · Add / Minus / Replace choice · 1–100+ page batched PDFs
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setScannerMode('universal')}
              className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                scannerMode === 'universal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Rojmel &amp; Bank Scanner
            </button>
            <button
              type="button"
              onClick={() => setScannerMode('khatabook')}
              className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                scannerMode === 'khatabook' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Khatabook Smart Importer
            </button>
          </div>
        </div>

        {/* Mode + Target Account + PDF Range Bar */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Party &amp; Account Grouping Mode
            </label>
            <select
              value={scanPartyMode}
              onChange={(e) => setScanPartyMode(e.target.value as ScanPartyMode)}
              className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800"
            >
              <option value="auto">Auto Detect (Single Party / Multi-Party / Bank)</option>
              <option value="single_party">Single Party Khatabook (All Pages → 1 Account)</option>
              <option value="multi_party">Multi-Party Khatabook / Rojmel (Per Party)</option>
              <option value="shop_account">Existing Shop Account / Bank Statement</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              {scannerMode === 'khatabook'
                ? 'Default Shop Account (Only if Bank / Rojmel Mode)'
                : 'Default Shop Account (for Bank / Cash Galla Rojmel)'}
            </label>
            <select
              value={targetAccountId}
              onChange={(e) => setTargetAccountId(e.target.value)}
              className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs"
            >
              {accounts.map((a) => {
                const d = getDisplayBalance(a);
                return (
                  <option key={a.id} value={a.id}>
                    {a.name} ({formatINR(d.absAmount)} {d.side})
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              PDF Page Range (Default 1–20p · Click All Pages for full PDF)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min="1"
                value={pdfStartPage}
                onChange={(e) => setPdfStartPage(e.target.value)}
                placeholder="1"
                className="h-11 w-20 rounded-xl border border-slate-300 bg-white px-2.5 font-mono text-xs"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="number"
                min="1"
                disabled={pdfAllPages}
                value={pdfAllPages ? '' : pdfEndPage}
                onChange={(e) => {
                  setPdfAllPages(false);
                  setPdfEndPage(e.target.value);
                }}
                placeholder={pdfAllPages ? 'All Pages' : '20'}
                className="h-11 w-24 rounded-xl border border-slate-300 bg-white px-2.5 font-mono text-xs disabled:bg-slate-100 disabled:text-slate-500"
              />
              <button
                type="button"
                onClick={() => setPdfAllPages((v) => !v)}
                className={`h-11 rounded-xl border px-3 text-xs font-bold whitespace-nowrap transition-colors ${
                  pdfAllPages
                    ? 'border-blue-700 bg-blue-700 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {pdfAllPages ? '✓ All Pages' : 'All Pages'}
              </button>
            </div>
          </div>
        </div>

        {/* API Key Guidance Strip when Gemini key not saved in localStorage */}
        {!hasApiKey && !getStoredGeminiApiKey() && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <KeyRound className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">
                  Photo / Handwritten PDF स्कैन के लिए Gemini API Key सेट करें (1-Time Save)
                </p>
                <p className="text-[11px] text-amber-900 mt-0.5">
                  Digital Khatabook PDF, Excel/CSV Import और Manual Khatabook Entry बिना API Key के भी सीधे काम करेंगे।
                </p>
              </div>
            </div>
            {onOpenApiKeyModal && (
              <button
                type="button"
                onClick={onOpenApiKeyModal}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-amber-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-amber-800 shrink-0"
              >
                <KeyRound className="h-3.5 w-3.5" />
                🔑 Set API Key
              </button>
            )}
          </div>
        )}

        {/* 5 Capture / Upload / Manual Triggers */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <button
              type="button"
              onClick={openLiveCamera}
              disabled={scanning}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-60"
            >
              <Camera className="h-4 w-4" />
              Live Camera Capture
            </button>
          </div>

          <div>
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleBatchPhotosUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              disabled={scanning}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
            >
              <ImageIcon className="h-4 w-4" />
              Upload Photos / Gallery
            </button>
          </div>

          <div>
            <input
              ref={pdfInputRef}
              type="file"
              accept="application/pdf,.pdf"
              onChange={handleMultiPagePdfUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => pdfInputRef.current?.click()}
              disabled={scanning}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 text-xs font-bold text-blue-800 hover:bg-blue-100 disabled:opacity-60"
            >
              <ScanLine className="h-4 w-4" />
              Multi-Page PDF (1–100+p)
            </button>
          </div>

          <div>
            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleExcelCsvUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => excelInputRef.current?.click()}
              disabled={scanning}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Excel / CSV Import
            </button>
          </div>

          <div>
              <button
              type="button"
              onClick={() => handleAddManualRow()}
              disabled={scanning}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
            >
              <PenLine className="h-4 w-4" />
              Manual Khatabook Entry
            </button>
          </div>
        </div>

        {/* Live Batched Progress Banner */}
        {scanning && (
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-blue-900">
              <div className="flex items-center gap-2.5">
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                <span className="font-semibold">
                  {scanProgress || 'Scanning document with Gemini Vision...'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  cancelScanRef.current = true;
                  scanAbortControllerRef.current?.abort();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
              >
                <StopCircle className="h-3.5 w-3.5" />
                Stop / Pause (Keep Extracted)
              </button>
            </div>
            {progressStats && progressStats.total > 0 && (
              <div className="space-y-1">
                <div className="h-2 w-full overflow-hidden rounded-full bg-blue-200">
                  <div
                    className="h-full bg-blue-700 transition-all duration-300"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((progressStats.done / progressStats.total) * 100)
                      )}%`,
                    }}
                  />
                </div>
                <div className="flex justify-between font-mono text-[11px] text-blue-800">
                  <span>
                    Page {progressStats.done} / {progressStats.total} (
                    {Math.round((progressStats.done / progressStats.total) * 100)}%)
                  </span>
                  <span>{progressStats.rowsFound} transactions extracted</span>
                </div>
              </div>
            )}
          </div>
        )}

        {feedback && (
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
              feedback.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {feedback.type === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <span>{feedback.msg}</span>
            </div>
            {feedback.type === 'err' && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {canRetryScan && retryScanFnRef.current && !scanning && (
                  <button
                    type="button"
                    onClick={() => retryScanFnRef.current?.()}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry Scan
                  </button>
                )}
                {onOpenApiKeyModal && (
                  <button
                    type="button"
                    onClick={onOpenApiKeyModal}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-800"
                  >
                    🔑 Set API Key
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => excelInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-50"
                >
                  📊 Excel / CSV Import
                </button>
                <button
                  type="button"
                  onClick={() => handleAddManualRow()}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-bold text-rose-800 hover:bg-rose-100"
                >
                  ✍️ Manual Khatabook Entry
                </button>
              </div>
            )}
          </div>
        )}

        {thumbnails.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-600">
              Visual Preview Thumbnails ({thumbnails.length} shown)
            </p>
            <div className="flex gap-2.5 overflow-x-auto pb-2">
              {thumbnails.map((pg) => (
                <div
                  key={pg.pageNumber}
                  className="shrink-0 rounded-xl border border-slate-200 bg-slate-50 p-1.5 text-center"
                >
                  <img
                    src={pg.dataUrl}
                    alt={`Page ${pg.pageNumber}`}
                    className="h-24 w-16 rounded-lg object-cover border border-slate-200"
                  />
                  <span className="mt-1 block font-mono text-[10px] text-slate-600">
                    Pg {pg.pageNumber}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Account Matching, Duplicate Prevention & Add/Minus/Replace Review Cards */}
      {rows.length > 0 && groups.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-blue-700" />
                <h3 className="text-sm font-bold text-slate-900">
                  {detectedMode === 'single_party'
                    ? 'Single-Party Ledger Detected (Consolidated into 1 Account)'
                    : detectedMode === 'multi_party'
                    ? `Multi-Party Rojmel / Khatabook (${groups.length} Accounts)`
                    : 'Shop Account / Bank Statement Summary'}
                </h3>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Confirm each Hindi/English account match (&quot;क्या यह ... खाता है?&quot;) and choose Add (+), Minus (−), or Update / Replace before saving.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onRequestPostSectionUpdate && groups[0] && (
                <button
                  type="button"
                  onClick={() => {
                    const g = groups[0];
                    const resolvedMulti = resolveMultiAccountOverridesForGroup(g);
                    const signed =
                      g.statementSignedDr !== null ? g.statementSignedDr : g.calculatedSignedDr;
                    const absAmt = Math.abs(Math.round(signed));
                    if (absAmt <= 0) return;
                    onRequestPostSectionUpdate({
                      id: `scan_preview_sec_${Date.now()}`,
                      origin: 'scanner',
                      title: `Scanned Item: ${resolvedMulti.effectivePartyName} · ${formatINR(absAmt)}`,
                      subtitle: `${g.rows.length} row(s) extracted`,
                      direction: signed >= 0 ? 'outgoing' : 'incoming',
                      directionLabel:
                        signed >= 0 ? 'Scanned Dr. (Outgoing / Udhari)' : 'Scanned Cr. (Incoming)',
                      partyName: resolvedMulti.effectivePartyName,
                      amount: absAmt,
                      date: g.rows[0]?.date || new Date().toISOString().slice(0, 10),
                      note: `[Scanned] ${resolvedMulti.effectivePartyName}`,
                      staff,
                      suggestedSection: g.bucket === 'bucket3' ? 'loan' : g.bucket === 'bucket1' ? 'assets' : 'udhari',
                    });
                  }}
                  disabled={importing || groups.every((g) => g.rows.length === 0)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-800 hover:bg-blue-100 disabled:opacity-60"
                >
                  ⚡ Update Section (Assets / Udhari / Kharch / Loan)
                </button>
              )}

              {onSaveToKhatabookVault && (
                <button
                  type="button"
                  onClick={handleSaveGroupsToKhatabookVault}
                  disabled={importing || groups.every((g) => g.rows.length === 0)}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-indigo-300 bg-indigo-50 px-4 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-60"
                >
                  📒 Save to Khatabook (View-Only)
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (unresolvedGroups.length > 0) {
                    setFeedback({
                      type: 'err',
                      msg: `Pehle upar/niche ke ${unresolvedGroups.length} pending account card par "${unresolvedGroups
                        .slice(0, 2)
                        .map((ug) => resolveMultiAccountOverridesForGroup(ug).effectivePartyName)
                        .join(', ')}" confirm karke Add (+) / Minus (−) / Replace choose karein.`,
                    });
                    return;
                  }
                  handleConfirmSaveBatches();
                }}
                disabled={importing || groups.every((g) => g.rows.length === 0)}
                className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-5 py-2 text-xs font-bold text-white disabled:opacity-60 ${
                  unresolvedGroups.length > 0
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {importing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Saving to Supabase...
                  </>
                ) : unresolvedGroups.length > 0 ? (
                  <>
                    <AlertTriangle className="h-4 w-4" />
                    Confirm {unresolvedGroups.length} Pending Choice(s) Below
                  </>
                ) : (
                  <>
                    <BookOpenCheck className="h-4 w-4" />
                    ✓ Verify &amp; Apply Balances to Supabase ({groups.length} Account{groups.length > 1 ? 's' : ''})
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Single-Account PDF Merge & Extra Account Cleanup Panel */}
          {isPdfSingleAccountMode && primaryGroup && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-extrabold text-indigo-950">
                    🎯 Single-Account PDF Merge Mode (All {primaryGroup.rows.length} entries → 1 Target Account: &quot;{singleTargetDisplayName}&quot;)
                  </div>
                  <p className="text-[11px] text-indigo-900 mt-0.5">
                    100% entries exact amount, date aur Dr./Cr. ke saath sirf isi 1 account me merge hongi — koi extra new account split nahi hoga.
                    {distinctOtherPdfParties.length > 0 && (
                      <>
                        {' '}
                        Original names preserved inside notes:{' '}
                        <strong>
                          {distinctOtherPdfParties.slice(0, 6).join(', ')}
                          {distinctOtherPdfParties.length > 6 ? ` (+${distinctOtherPdfParties.length - 6} more)` : ''}
                        </strong>
                      </>
                    )}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAllExtraAccountsPicker((v) => !v)}
                  className="rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100"
                >
                  {showAllExtraAccountsPicker
                    ? 'Hide Extra Account Cleanup Picker'
                    : `Clean Up Extra Accounts (${checkedExtraShopAccounts.length + checkedExtraKbParties.length} selected)`}
                </button>
              </div>

              {(autoMatchedExtraShopAccounts.length > 0 ||
                autoMatchedExtraKbParties.length > 0 ||
                showAllExtraAccountsPicker) && (
                <div className="rounded-lg border border-rose-200 bg-white p-3 space-y-2.5 text-xs">
                  <div className="font-bold text-rose-900">
                    🗑️ Extra / Duplicate Accounts to Merge into &quot;{singleTargetDisplayName}&quot; &amp; Delete Cleanly:
                  </div>

                  {khatabookPartiesSummary.parties.filter(
                    (p) => p.partyKey !== singleTargetDisplayName.trim().toLowerCase()
                  ).length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-600">
                        Khatabook Vault Extra Accounts (Entries moved to &quot;{singleTargetDisplayName}&quot;, extra account removed):
                      </div>
                      <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                        {khatabookPartiesSummary.parties
                          .filter((p) => p.partyKey !== singleTargetDisplayName.trim().toLowerCase())
                          .map((p) => {
                            const checked = Boolean(extraKbKeysToDelete[p.partyKey]);
                            return (
                              <label
                                key={p.partyKey}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] cursor-pointer ${
                                  checked
                                    ? 'border-rose-500 bg-rose-50 font-bold text-rose-900'
                                    : 'border-slate-200 bg-slate-50 text-slate-700'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    setExtraKbKeysToDelete((prev) => ({
                                      ...prev,
                                      [p.partyKey]: e.target.checked,
                                    }))
                                  }
                                />
                                <span>
                                  {p.partyName} ({p.entryCount} entries)
                                </span>
                              </label>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  {extraShopCandidateAccounts.length > 0 && showAllExtraAccountsPicker && (
                    <div className="space-y-1 border-t border-slate-100 pt-2">
                      <div className="text-[11px] font-semibold text-rose-800">
                        ⚠️ Manual Opt-In Only — Main Supabase Extra Accounts (never auto-selected; check ONLY true duplicate accounts you want to delete after moving entries):
                      </div>
                      <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                        {extraShopCandidateAccounts.map((acc) => {
                          const checked = Boolean(extraShopIdsToDelete[acc.id]);
                          const d = getDisplayBalance(acc);
                          return (
                            <label
                              key={acc.id}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] cursor-pointer ${
                                checked
                                  ? 'border-rose-500 bg-rose-50 font-bold text-rose-900'
                                  : 'border-slate-200 bg-slate-50 text-slate-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setExtraShopIdsToDelete((prev) => ({
                                    ...prev,
                                    [acc.id]: e.target.checked,
                                  }))
                                }
                              />
                              <span>
                                {acc.name} ({formatINR(d.absAmount)} {d.side})
                              </span>
                            </label>
                          );
                        })}
                      </div>
                      <label className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={combineMergedShopBalances}
                          onChange={(e) => setCombineMergedShopBalances(e.target.checked)}
                        />
                        <span>
                          Also add deleted extra accounts&apos; existing ₹ balance to target (keep unchecked when PDF already contains all entries so amounts stay exact)
                        </span>
                      </label>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4">
            {groups.map((g) => {
              const selectedAccountsForGroup = g.selectedAccountIds
                .map((id) => accounts.find((a) => a.id === id))
                .filter((a): a is ShopAccount => Boolean(a));
              const isMultiAccountSelected =
                !isPdfSingleAccountMode && selectedAccountsForGroup.length > 1;
              const multiDisplaySummary =
                selectedAccountsForGroup.length <= 3
                  ? selectedAccountsForGroup.map((a) => a.name).join(', ')
                  : `${selectedAccountsForGroup
                      .slice(0, 3)
                      .map((a) => a.name)
                      .join(', ')} (+${selectedAccountsForGroup.length - 3} more)`;

              const matchedAcc = g.matchedAccountId
                ? accounts.find((a) => a.id === g.matchedAccountId) || null
                : null;
              const isUnclearParty =
                !isMultiAccountSelected &&
                (!g.partyName.trim() ||
                  /^(general party|customer ledger|shop account|unnamed|party|customer)$/i.test(
                    g.partyName.trim()
                  ));
              const scannedSigned =
                g.statementSignedDr !== null &&
                (Math.abs(g.statementSignedDr) > 0 || Math.abs(g.calculatedSignedDr) === 0)
                  ? g.statementSignedDr
                  : g.calculatedSignedDr;
              const scannedAmountAbs = Math.abs(Math.round(scannedSigned));

              const addOutcome = matchedAcc
                ? computeBalanceActionOutcome({
                    account: matchedAcc,
                    scannedAmountAbs,
                    scannedSignedDr: scannedSigned,
                    action: 'add',
                  })
                : null;
              const minusOutcome = matchedAcc
                ? computeBalanceActionOutcome({
                    account: matchedAcc,
                    scannedAmountAbs,
                    scannedSignedDr: scannedSigned,
                    action: 'minus',
                  })
                : null;
              const replaceOutcome = matchedAcc
                ? computeBalanceActionOutcome({
                    account: matchedAcc,
                    scannedAmountAbs,
                    scannedSignedDr: scannedSigned,
                    action: 'replace',
                  })
                : null;

              const showPicker = Boolean(choosingAccountForGroup[g.groupKey]);

              return (
                <div
                  key={g.groupKey}
                  className={`rounded-2xl border p-4 space-y-3.5 ${
                    !g.matchConfirmed || (matchedAcc && !g.balanceAction)
                      ? 'border-amber-300 bg-amber-50/40'
                      : g.bucket === 'bucket1'
                      ? 'border-blue-200 bg-blue-50/15'
                      : 'border-rose-200 bg-rose-50/15'
                  }`}
                >
                  {/* Card Header: Single-Account Name/Pick OR Multi-Account Allocation Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {isMultiAccountSelected ? (
                      <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-extrabold text-indigo-950">
                          🔀 Multi-Account Allocation ({selectedAccountsForGroup.length} Accounts)
                        </span>
                        <span className="text-xs font-bold text-slate-800 truncate">
                          {multiDisplaySummary}
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                        <span className="text-[11px] font-semibold text-slate-500">
                          Party / Customer Name:
                        </span>
                        <input
                          type="text"
                          value={g.partyName}
                          placeholder="Type customer / party name..."
                          onChange={(e) => {
                            const typed = e.target.value;
                            const typedNorm = normalizePartyKey(typed);
                            setGroupOverrides((prev) => {
                              const curOv = prev[g.groupKey] || {};
                              const linkedAcc = curOv.matchedAccountId
                                ? accounts.find((a) => a.id === curOv.matchedAccountId) || null
                                : null;
                              const stillMatchesLinked = Boolean(
                                linkedAcc &&
                                  (linkedAcc.name.trim().toLowerCase() === typed.trim().toLowerCase() ||
                                    (typedNorm && normalizePartyKey(linkedAcc.name) === typedNorm))
                              );
                              if (curOv.matchedAccountId && !stillMatchesLinked) {
                                return {
                                  ...prev,
                                  [g.groupKey]: {
                                    ...curOv,
                                    partyName: typed,
                                    matchedAccountId: undefined,
                                    selectedAccountIds: undefined,
                                    matchConfirmed: false,
                                    balanceAction: null,
                                    bucket: undefined,
                                    category: undefined,
                                    perspective: undefined,
                                    bucketVerified: false,
                                  },
                                };
                              }
                              return {
                                ...prev,
                                [g.groupKey]: { ...curOv, partyName: typed },
                              };
                            });
                          }}
                          className={`h-9 min-w-[180px] rounded-lg border px-2.5 text-sm font-bold text-slate-900 ${
                            isUnclearParty
                              ? 'border-amber-400 bg-amber-50 ring-2 ring-amber-200'
                              : 'border-slate-300 bg-white'
                          }`}
                        />
                        <select
                          value=""
                          aria-label="Pick Existing Account"
                          onChange={(e) => {
                            const acc = accounts.find((a) => a.id === e.target.value);
                            if (!acc) return;
                            confirmMatchedAccountForGroup(g, acc);
                          }}
                          className="h-9 max-w-[190px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium text-slate-700"
                        >
                          <option value="">Pick Existing Account...</option>
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name} ({a.category})
                            </option>
                          ))}
                        </select>
                        {isUnclearParty && (
                          <span className="rounded-md border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                            ⚠️ नाम स्पष्ट करें या Account चुनें
                          </span>
                        )}
                        {g.englishNameHint && g.englishNameHint.toLowerCase() !== g.partyName.toLowerCase() && (
                          <span className="rounded-md bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[11px] font-medium text-indigo-800">
                            Roman: {g.englishNameHint}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-2 flex-wrap">
                      {g.learnedGreenDebitReason && (
                        <span
                          title={g.learnedGreenDebitReason}
                          className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-800"
                        >
                          <Sparkles className="h-3 w-3" />
                          Auto Green Debit Rule
                        </span>
                      )}
                      {g.matchConfirmed ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-blue-100 px-2.5 py-1 text-[11px] font-bold text-blue-900">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {isMultiAccountSelected
                            ? `Linked: ${selectedAccountsForGroup.length} Accounts Selected`
                            : matchedAcc
                            ? `Linked: ${matchedAcc.name}`
                            : `New Account: ${g.partyName}`}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-amber-200 px-2.5 py-1 text-[11px] font-bold text-amber-950">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Confirm Account Match
                        </span>
                      )}

                      <select
                        value={g.bucket}
                        aria-label="Verified Bucket"
                        onChange={(e) => {
                          const nextBucket = e.target.value as BucketType;
                          const nextCat =
                            nextBucket === 'bucket1'
                              ? g.category && /cash|bank|portal/i.test(g.category)
                                ? g.category
                                : 'Cash'
                              : nextBucket === 'bucket3'
                              ? g.category && /loan|card/i.test(g.category)
                                ? g.category
                                : 'Loan'
                              : 'Udhari';
                          setGroupOverrides((prev) => ({
                            ...prev,
                            [g.groupKey]: {
                              ...prev[g.groupKey],
                              bucket: nextBucket,
                              category: nextCat,
                              bucketVerified: true,
                            },
                          }));
                        }}
                        className={`h-7 rounded-lg border px-2 text-[11px] font-bold ${
                          g.bucket === 'bucket1'
                            ? 'border-blue-300 bg-blue-50 text-blue-800'
                            : g.bucket === 'bucket3'
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-rose-300 bg-rose-50 text-rose-800'
                        }`}
                      >
                        <option value="bucket1">
                          {g.bucketVerified ? '✓ Verified: ' : ''}🔵 Assets
                        </option>
                        <option value="bucket2">
                          {g.bucketVerified ? '✓ Verified: ' : ''}🔴 Udhari
                        </option>
                        <option value="bucket3">
                          {g.bucketVerified ? '✓ Verified: ' : ''}🟢 Loan / Dena
                        </option>
                      </select>

                      <button
                        type="button"
                        onClick={() =>
                          setChoosingAccountForGroup((prev) => ({
                            ...prev,
                            [g.groupKey]: !prev[g.groupKey],
                          }))
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        {showPicker ? 'Hide List' : 'Switch / Multi-Select A/c'}
                      </button>
                    </div>
                  </div>

                  {/* STEP 1: "क्या यह [Existing Account Name] खाता है?" Match & Duplicate Prevention Prompt (hidden in multi-account mode) */}
                  {!isMultiAccountSelected && g.candidates.length > 0 && (!g.matchConfirmed || showPicker) && (
                    <div className="rounded-xl border border-amber-300 bg-white p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold text-slate-900">
                          🔍 Similar Existing Account Found: &quot;क्या यह{' '}
                          <span className="text-blue-800 underline">{g.candidates[0].account.name}</span> खाता है?&quot;{' '}
                          <span className="font-normal text-slate-500">
                            (Kya ye {g.candidates[0].account.name} account hai?)
                          </span>
                        </p>
                      </div>

                      {/* Candidate quick-buttons showing Active vs Settled (₹0) */}
                      <div className="flex flex-wrap gap-2">
                        {g.candidates.map((cand) => {
                          const cDisp = getDisplayBalance(cand.account);
                          const isSelected = g.matchedAccountId === cand.account.id && g.matchConfirmed;
                          return (
                            <button
                              key={cand.account.id}
                              type="button"
                              onClick={() => confirmMatchedAccountForGroup(g, cand.account)}
                              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                                isSelected
                                  ? 'border-blue-700 bg-blue-50 text-blue-900 font-bold'
                                  : cand.isActive
                                  ? 'border-emerald-300 bg-emerald-50/60 text-slate-900 hover:bg-emerald-100'
                                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              <UserCheck className="h-3.5 w-3.5 shrink-0 text-blue-700" />
                              <div>
                                <div className="font-bold">
                                  हाँ, &quot;{cand.account.name}&quot; है{' '}
                                  <span className="font-mono">
                                    ({formatINR(cDisp.absAmount)} {cDisp.side})
                                  </span>
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {cand.reason} · {cand.isActive ? '🟢 Active Account' : '⚪ Settled (₹0)'}
                                </div>
                              </div>
                            </button>
                          );
                        })}

                        <button
                          type="button"
                          onClick={() => {
                            const inf = inferBucketFromName(g.partyName, null);
                            setGroupOverrides((prev) => ({
                              ...prev,
                              [g.groupKey]: {
                                ...prev[g.groupKey],
                                matchedAccountId: null,
                                selectedAccountIds: [],
                                matchConfirmed: true,
                                bucket: prev[g.groupKey]?.bucket || inf.bucket,
                                category: prev[g.groupKey]?.category || inf.category,
                                bucketVerified: true,
                                balanceAction: 'new_account',
                              },
                            }));
                            setChoosingAccountForGroup((prev) => ({ ...prev, [g.groupKey]: false }));
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                            !g.matchedAccountId && g.matchConfirmed
                              ? 'border-amber-700 bg-amber-100 text-amber-950'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          नहीं, Brand-New Account &quot;{g.partyName}&quot; बनाएँ
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Auto-Filled New Account Creation Form + Live Duplicate Check */}
                  {!matchedAcc && g.selectedAccountIds.length === 0 && (() => {
                    const liveDupes = findAccountMatchCandidates(
                      g.partyName,
                      accounts,
                      recentAccountIds
                    );
                    return (
                      <div className="rounded-xl border border-indigo-200 bg-white p-3.5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold text-slate-900">
                              New Account Creation Form (नया खाता बनाएँ)
                            </div>
                            <p className="text-[11px] text-slate-500">
                              Auto-filled with exact Khatabook customer name &quot;{g.partyName}&quot; · Duplicate check active
                            </p>
                          </div>
                          {onOpenPrefilledNewAccount && (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenPrefilledNewAccount({
                                  name: g.partyName,
                                  category: g.category || 'Udhari',
                                  bucket: g.bucket,
                                  opening: Math.abs(Math.round(scannedSigned)),
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100"
                            >
                              <UserPlus className="h-3.5 w-3.5" />
                              Open in Accounts New-Khata Form
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                              New Account Name *
                            </label>
                            <input
                              type="text"
                              value={g.partyName}
                              onChange={(e) =>
                                setGroupOverrides((prev) => ({
                                  ...prev,
                                  [g.groupKey]: {
                                    ...prev[g.groupKey],
                                    partyName: e.target.value,
                                  },
                                }))
                              }
                              placeholder="Exact Khatabook customer name"
                              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-900"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                              Category
                            </label>
                            <select
                              value={g.category}
                              onChange={(e) =>
                                setGroupOverrides((prev) => ({
                                  ...prev,
                                  [g.groupKey]: {
                                    ...prev[g.groupKey],
                                    category: e.target.value,
                                  },
                                }))
                              }
                              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                            >
                              <option value="Udhari">🔴 Udhari / Customer</option>
                              <option value="Cash">Cash</option>
                              <option value="Bank">Bank</option>
                              <option value="Portal">Portal</option>
                              <option value="Credit Card">🟢 Credit Card</option>
                              <option value="Loan">🟢 Loan / Financer</option>
                              <option value="Vyapar Khata">🟢 Vyapar Khata (Standalone)</option>
                              <option value="Kharcha Khata">🔴 Kharcha Khata (Standalone)</option>
                              <option value="Mal Khata">🟡 Mal Khata (Standalone)</option>
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                              3-Bucket Type
                            </label>
                            <select
                              value={g.bucket}
                              onChange={(e) =>
                                setGroupOverrides((prev) => ({
                                  ...prev,
                                  [g.groupKey]: {
                                    ...prev[g.groupKey],
                                    bucket: e.target.value as BucketType,
                                  },
                                }))
                              }
                              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                            >
                              <option value="bucket2">🔴 Udhari (Dr.)</option>
                              <option value="bucket1">🔵 Apne Assets (Dr.)</option>
                              <option value="bucket3">🟢 Finance / Loan / Dena (Cr.)</option>
                            </select>
                          </div>
                        </div>

                        {liveDupes.length > 0 && (
                          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-950 space-y-1.5">
                            <div className="font-bold">
                              ⚠️ Duplicate Check Alert: Existing matching account found for &quot;{g.partyName}&quot;:
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {liveDupes.slice(0, 3).map((cand) => {
                                const cDisp = getDisplayBalance(cand.account);
                                return (
                                  <button
                                    key={cand.account.id}
                                    type="button"
                                    onClick={() => confirmMatchedAccountForGroup(g, cand.account)}
                                    className="inline-flex items-center gap-1 rounded-md border border-amber-400 bg-white px-2.5 py-1 font-bold text-slate-900 hover:bg-amber-100"
                                  >
                                    <UserCheck className="h-3 w-3 text-blue-700" />
                                    Link Existing &quot;{cand.account.name}&quot; (
                                    {formatINR(cDisp.absAmount)} {cDisp.side})
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Full Existing Accounts Picker (Single Dropdown + Multi-Account Checkboxes) */}
                  {showPicker && (
                    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3">
                      <div className={`grid grid-cols-1 gap-2 ${isMultiAccountSelected ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
                        {!isMultiAccountSelected && (
                          <div>
                            <label className="mb-0.5 block text-[10px] font-semibold text-slate-500">
                              Quick Single Account / Create New
                            </label>
                            <select
                              value={g.matchedAccountId || '__create_new__'}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === '__create_new__') {
                                  setGroupOverrides((prev) => ({
                                    ...prev,
                                    [g.groupKey]: {
                                      ...prev[g.groupKey],
                                      matchedAccountId: null,
                                      selectedAccountIds: [],
                                      matchConfirmed: true,
                                      bucketVerified: true,
                                      balanceAction: 'new_account',
                                    },
                                  }));
                                  return;
                                }
                                const acc = accounts.find((a) => a.id === val);
                                if (acc) confirmMatchedAccountForGroup(g, acc);
                              }}
                              className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
                            >
                              <option value="__create_new__">+ Create Brand-New &quot;{g.partyName}&quot;</option>
                              {accounts.map((a) => {
                                const d = getDisplayBalance(a);
                                const active = Math.abs(a.balance) > 0 || recentAccountIds.has(a.id);
                                return (
                                  <option key={a.id} value={a.id}>
                                    {a.name} ({d.isSettled ? '₹0 Settled' : `${formatINR(d.absAmount)} ${d.side} · ${active ? 'Active' : 'Inactive'}`})
                                  </option>
                                );
                              })}
                            </select>
                          </div>
                        )}

                        <div>
                          <label className="mb-0.5 block text-[10px] font-semibold text-slate-500">
                            3-Bucket Category
                          </label>
                          <select
                            value={g.bucket}
                            onChange={(e) =>
                              setGroupOverrides((prev) => ({
                                ...prev,
                                [g.groupKey]: {
                                  ...prev[g.groupKey],
                                  bucket: e.target.value as BucketType,
                                },
                              }))
                            }
                            className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
                          >
                            <option value="bucket1">🔵 Apne Assets (Dr.)</option>
                            <option value="bucket2">🔴 Udhari (Dr.)</option>
                            <option value="bucket3">🟢 Finance / Loan / Dena (Cr.)</option>
                          </select>
                        </div>

                        <div>
                          <label className="mb-0.5 block text-[10px] font-semibold text-slate-500">
                            Statement Formula
                          </label>
                          <select
                            value={g.perspective}
                            onChange={(e) =>
                              setGroupOverrides((prev) => ({
                                ...prev,
                                [g.groupKey]: {
                                  ...prev[g.groupKey],
                                  perspective: e.target.value as StatementPerspective,
                                },
                              }))
                            }
                            className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
                          >
                            <option value="our_books">Khatabook / Rojmel (Dr=Diya, Cr=Mila)</option>
                            <option value="bank_statement">Bank Passbook (Cr=Deposit, Dr=Withdraw)</option>
                          </select>
                        </div>
                      </div>

                      {/* Multi-Account Checkbox Picker with Individual Amounts (disabled in Single-Account PDF Merge Mode) */}
                      {!isPdfSingleAccountMode && (
                      <div className="border-t border-slate-100 pt-2.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-slate-700">
                            Or Tick 1 or Multiple Accounts ({g.selectedAccountIds.length} selected):
                          </span>
                          {g.selectedAccountIds.length > 1 && (
                            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-[11px]">
                              <button
                                type="button"
                                onClick={() => {
                                  const nextAmounts: Record<string, number> = {};
                                  const nextDrafts: Record<string, string> = {};
                                  for (const id of g.selectedAccountIds) {
                                    const existing =
                                      multiAccountDraftAmounts[g.groupKey]?.[id] ??
                                      (g.perAccountAmounts?.[id] !== undefined
                                        ? String(g.perAccountAmounts[id])
                                        : '');
                                    nextDrafts[id] = existing;
                                    nextAmounts[id] = Math.max(0, Number(existing || 0));
                                  }
                                  setMultiAccountDraftAmounts((prev) => ({
                                    ...prev,
                                    [g.groupKey]: nextDrafts,
                                  }));
                                  setGroupOverrides((prev) => ({
                                    ...prev,
                                    [g.groupKey]: {
                                      ...prev[g.groupKey],
                                      multiAccountSplitMode: 'custom',
                                      perAccountAmounts: nextAmounts,
                                    },
                                  }));
                                }}
                                className={`rounded-md px-2 py-1 font-semibold ${
                                  g.multiAccountSplitMode === 'custom'
                                    ? 'bg-white text-blue-800 shadow-xs'
                                    : 'text-slate-600'
                                }`}
                              >
                                Individual Amounts
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setGroupOverrides((prev) => ({
                                    ...prev,
                                    [g.groupKey]: {
                                      ...prev[g.groupKey],
                                      multiAccountSplitMode: 'split',
                                    },
                                  }))
                                }
                                className={`rounded-md px-2 py-1 font-semibold ${
                                  g.multiAccountSplitMode === 'split'
                                    ? 'bg-white text-blue-800 shadow-xs'
                                    : 'text-slate-600'
                                }`}
                              >
                                Split Equally ({formatINR(Math.round(scannedAmountAbs / g.selectedAccountIds.length))} each)
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setGroupOverrides((prev) => ({
                                    ...prev,
                                    [g.groupKey]: {
                                      ...prev[g.groupKey],
                                      multiAccountSplitMode: 'each',
                                    },
                                  }))
                                }
                                className={`rounded-md px-2 py-1 font-semibold ${
                                  g.multiAccountSplitMode === 'each'
                                    ? 'bg-white text-blue-800 shadow-xs'
                                    : 'text-slate-600'
                                }`}
                              >
                                Apply Full Amt to Each
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto pr-1">
                          {accounts.map((a) => {
                            const checked = g.selectedAccountIds.includes(a.id);
                            const d = getDisplayBalance(a);
                            return (
                              <label
                                key={a.id}
                                className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] cursor-pointer ${
                                  checked
                                    ? 'border-blue-600 bg-blue-50 text-blue-900 font-semibold'
                                    : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => {
                                    const nextIds = e.target.checked
                                      ? [...g.selectedAccountIds, a.id]
                                      : g.selectedAccountIds.filter((id) => id !== a.id);
                                    if (nextIds.length === 1) {
                                      const singleAcc = accounts.find((x) => x.id === nextIds[0]);
                                      if (singleAcc) {
                                        confirmMatchedAccountForGroup(g, singleAcc);
                                        return;
                                      }
                                    }
                                    const nextMode: 'split' | 'each' | 'custom' =
                                      nextIds.length > 1
                                        ? g.multiAccountSplitMode === 'split'
                                          ? 'split'
                                          : 'custom'
                                        : 'each';
                                    if (e.target.checked && nextIds.length > 1) {
                                      setMultiAccountDraftAmounts((prev) => ({
                                        ...prev,
                                        [g.groupKey]: {
                                          ...(prev[g.groupKey] || {}),
                                          [a.id]:
                                            prev[g.groupKey]?.[a.id] ??
                                            (g.perAccountAmounts?.[a.id] !== undefined
                                              ? String(g.perAccountAmounts[a.id])
                                              : ''),
                                        },
                                      }));
                                    }
                                    setGroupOverrides((prev) => ({
                                      ...prev,
                                      [g.groupKey]: {
                                        ...prev[g.groupKey],
                                        selectedAccountIds: nextIds,
                                        matchedAccountId: nextIds[0] || null,
                                        multiAccountSplitMode: nextMode,
                                        matchConfirmed: true,
                                        balanceAction:
                                          nextIds.length === 0
                                            ? 'new_account'
                                            : prev[g.groupKey]?.balanceAction === 'new_account'
                                            ? null
                                            : prev[g.groupKey]?.balanceAction ?? null,
                                      },
                                    }));
                                  }}
                                />
                                <span className="truncate flex-1">{a.name}</span>
                                <span className="font-mono text-[10px] text-slate-500 shrink-0">
                                  {formatINR(d.absAmount)} {d.side}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                      )}
                    </div>
                  )}

                  {/* Individual Per-Account Amounts Panel + Per-Row & Batch Update (stays visible whenever 2+ accounts selected) */}
                  {isMultiAccountSelected && (() => {
                    const draftsForGroup = multiAccountDraftAmounts[g.groupKey] || {};
                    const committedForGroup = g.perAccountAmounts || {};
                    const getResolvedInputStr = (accId: string) =>
                      draftsForGroup[accId] !== undefined
                        ? draftsForGroup[accId]
                        : committedForGroup[accId] !== undefined
                        ? String(committedForGroup[accId])
                        : g.multiAccountSplitMode === 'split'
                        ? String(Math.round(scannedAmountAbs / selectedAccountsForGroup.length))
                        : g.multiAccountSplitMode === 'each'
                        ? String(scannedAmountAbs)
                        : '';
                    const assignedTotal = selectedAccountsForGroup.reduce((sum, acc) => {
                      const val = Math.max(0, Number(getResolvedInputStr(acc.id) || 0));
                      return sum + (Number.isFinite(val) ? val : 0);
                    }, 0);
                    const remainingDiff = Math.round((scannedAmountAbs - assignedTotal) * 100) / 100;
                    const flashMsg = multiAccountUpdateFlash[g.groupKey];

                    const commitPerAccountAmounts = (onlyAccId?: string) => {
                      const nextAmounts: Record<string, number> = {
                        ...(g.perAccountAmounts || {}),
                      };
                      const targetList = onlyAccId
                        ? selectedAccountsForGroup.filter((x) => x.id === onlyAccId)
                        : selectedAccountsForGroup;

                      if (onlyAccId && g.multiAccountSplitMode !== 'custom') {
                        for (const item of selectedAccountsForGroup) {
                          if (item.id === onlyAccId) continue;
                          if (nextAmounts[item.id] === undefined) {
                            const fallbackNum = Math.max(0, Number(getResolvedInputStr(item.id) || 0));
                            nextAmounts[item.id] = Number.isFinite(fallbackNum)
                              ? Math.round(fallbackNum * 100) / 100
                              : 0;
                          }
                        }
                      }

                      for (const item of targetList) {
                        const rawStr = getResolvedInputStr(item.id);
                        const num = Math.max(0, Number(rawStr || 0));
                        nextAmounts[item.id] = Number.isFinite(num) ? Math.round(num * 100) / 100 : 0;
                      }

                      setGroupOverrides((prev) => ({
                        ...prev,
                        [g.groupKey]: {
                          ...prev[g.groupKey],
                          multiAccountSplitMode: 'custom',
                          perAccountAmounts: nextAmounts,
                          matchConfirmed: true,
                        },
                      }));
                      const labelAcc = onlyAccId
                        ? selectedAccountsForGroup.find((x) => x.id === onlyAccId)?.name
                        : null;
                      setMultiAccountUpdateFlash((prev) => ({
                        ...prev,
                        [g.groupKey]: labelAcc
                          ? `✓ Updated ${labelAcc} (${formatINR(nextAmounts[onlyAccId!] || 0)})!`
                          : `✓ Updated ${selectedAccountsForGroup.length} account amounts!`,
                      }));
                      setTimeout(() => {
                        setMultiAccountUpdateFlash((prev) => {
                          const copy = { ...prev };
                          delete copy[g.groupKey];
                          return copy;
                        });
                      }, 2500);
                    };

                    return (
                      <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold text-indigo-950">
                              Individual Account Amounts ({selectedAccountsForGroup.length} accounts selected)
                            </div>
                            <p className="text-[11px] text-slate-600">
                              Enter exact ₹ beside each selected portal/account and click <strong>Update</strong>. Other accounts stay untouched.
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-white border border-indigo-200 p-0.5 text-[11px]">
                              <button
                                type="button"
                                onClick={() => {
                                  const nextAmounts: Record<string, number> = {};
                                  const nextDrafts: Record<string, string> = {};
                                  for (const acc of selectedAccountsForGroup) {
                                    const existing = getResolvedInputStr(acc.id);
                                    nextDrafts[acc.id] = existing;
                                    nextAmounts[acc.id] = Math.max(0, Number(existing || 0));
                                  }
                                  setMultiAccountDraftAmounts((prev) => ({
                                    ...prev,
                                    [g.groupKey]: nextDrafts,
                                  }));
                                  setGroupOverrides((prev) => ({
                                    ...prev,
                                    [g.groupKey]: {
                                      ...prev[g.groupKey],
                                      multiAccountSplitMode: 'custom',
                                      perAccountAmounts: nextAmounts,
                                    },
                                  }));
                                }}
                                className={`rounded-md px-2 py-1 font-semibold ${
                                  g.multiAccountSplitMode === 'custom'
                                    ? 'bg-indigo-700 text-white shadow-xs'
                                    : 'text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                Individual Amounts
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setGroupOverrides((prev) => ({
                                    ...prev,
                                    [g.groupKey]: {
                                      ...prev[g.groupKey],
                                      multiAccountSplitMode: 'split',
                                    },
                                  }))
                                }
                                className={`rounded-md px-2 py-1 font-semibold ${
                                  g.multiAccountSplitMode === 'split'
                                    ? 'bg-indigo-700 text-white shadow-xs'
                                    : 'text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                Split Equally ({formatINR(Math.round(scannedAmountAbs / selectedAccountsForGroup.length))})
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setGroupOverrides((prev) => ({
                                    ...prev,
                                    [g.groupKey]: {
                                      ...prev[g.groupKey],
                                      multiAccountSplitMode: 'each',
                                    },
                                  }))
                                }
                                className={`rounded-md px-2 py-1 font-semibold ${
                                  g.multiAccountSplitMode === 'each'
                                    ? 'bg-indigo-700 text-white shadow-xs'
                                    : 'text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                Full Amt Each
                              </button>
                            </div>

                            <div className="flex items-center gap-1.5 text-[11px] font-mono">
                              <span className="rounded-md border border-slate-200 bg-white px-2 py-1 font-bold text-slate-800">
                                Assigned: {formatINR(assignedTotal)} / {formatINR(scannedAmountAbs)}
                              </span>
                              {remainingDiff !== 0 ? (
                                <span
                                  className={`rounded-md px-2 py-1 font-bold ${
                                    remainingDiff > 0
                                      ? 'bg-amber-100 text-amber-900'
                                      : 'bg-rose-100 text-rose-800'
                                  }`}
                                >
                                  {remainingDiff > 0
                                    ? `Left: ${formatINR(remainingDiff)}`
                                    : `Over: ${formatINR(Math.abs(remainingDiff))}`}
                                </span>
                              ) : (
                                <span className="rounded-md bg-emerald-100 px-2 py-1 font-bold text-emerald-800">
                                  ✓ Exact Match
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          {selectedAccountsForGroup.map((acc) => {
                            const d = getDisplayBalance(acc);
                            const inputVal = getResolvedInputStr(acc.id);
                            const isCommitted =
                              g.multiAccountSplitMode === 'custom' &&
                              committedForGroup[acc.id] !== undefined &&
                              Number(committedForGroup[acc.id]) === Math.max(0, Number(inputVal || 0));
                            return (
                              <div
                                key={acc.id}
                                className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-white px-2.5 py-2"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-xs font-bold text-slate-900">
                                    {acc.name}
                                  </div>
                                  <div className="text-[10px] font-mono text-slate-500">
                                    Curr: {formatINR(d.absAmount)} {d.side}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className="text-xs font-bold text-slate-500">₹</span>
                                  <input
                                    type="number"
                                    step="any"
                                    min="0"
                                    value={inputVal}
                                    placeholder="0"
                                    aria-label={`Amount for ${acc.name}`}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setMultiAccountDraftAmounts((prev) => ({
                                        ...prev,
                                        [g.groupKey]: {
                                          ...(prev[g.groupKey] || {}),
                                          [acc.id]: val,
                                        },
                                      }));
                                    }}
                                    className="h-8 w-24 rounded-md border border-slate-300 bg-white px-2 text-right font-mono text-xs font-bold text-blue-900"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => commitPerAccountAmounts(acc.id)}
                                    className={`inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-[11px] font-bold transition-colors ${
                                      isCommitted
                                        ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                        : 'bg-indigo-700 text-white hover:bg-indigo-800'
                                    }`}
                                  >
                                    <Check className="h-3 w-3" />
                                    Update
                                  </button>
                                  <button
                                    type="button"
                                    title={`Remove ${acc.name}`}
                                    onClick={() => {
                                      const nextIds = g.selectedAccountIds.filter((x) => x !== acc.id);
                                      if (nextIds.length === 1) {
                                        const singleAcc = accounts.find((x) => x.id === nextIds[0]);
                                        if (singleAcc) {
                                          confirmMatchedAccountForGroup(g, singleAcc);
                                          return;
                                        }
                                      }
                                      setGroupOverrides((prev) => ({
                                        ...prev,
                                        [g.groupKey]: {
                                          ...prev[g.groupKey],
                                          selectedAccountIds: nextIds,
                                          matchedAccountId: nextIds[0] || null,
                                          multiAccountSplitMode:
                                            nextIds.length > 1 ? g.multiAccountSplitMode : 'each',
                                        },
                                      }));
                                    }}
                                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] font-semibold text-emerald-700">
                            {flashMsg || ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => commitPerAccountAmounts()}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-700 px-3.5 text-xs font-bold text-white hover:bg-indigo-800 shadow-xs"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Update All ({selectedAccountsForGroup.length})
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Extracted Numbers Breakdown */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                    <div>
                      <div className="text-[10px] text-slate-500">Opening Balance</div>
                      <div className="mt-0.5 flex items-center gap-1">
                        <input
                          type="number"
                          value={Math.abs(Math.round(g.openingSignedDr))}
                          onChange={(e) => {
                            const mag = Math.abs(Number(e.target.value || 0));
                            const sign = g.openingSignedDr < 0 ? -1 : 1;
                            setGroupOverrides((prev) => ({
                              ...prev,
                              [g.groupKey]: {
                                ...prev[g.groupKey],
                                openingSignedDr: mag * sign,
                              },
                            }));
                          }}
                          className="h-7 w-20 rounded border border-slate-200 px-1.5 font-mono text-xs font-bold"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setGroupOverrides((prev) => ({
                              ...prev,
                              [g.groupKey]: {
                                ...prev[g.groupKey],
                                openingSignedDr: -g.openingSignedDr,
                              },
                            }))
                          }
                          className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold"
                        >
                          {g.openingSignedDr >= 0 ? 'Dr' : 'Cr'}
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] text-slate-500">Debit / Credit Rows</div>
                      <div className="mt-1 font-mono text-[11px] font-bold">
                        <span className={g.bucket === 'bucket1' ? 'text-blue-700' : 'text-rose-700'}>
                          {g.debitCount} Dr ({formatINR(g.totalDebit)})
                        </span>
                        <br />
                        <span className="text-emerald-700">
                          {g.creditCount} Cr ({formatINR(g.totalCredit)})
                        </span>
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] text-slate-500">Calculated Balance</div>
                      <div className="mt-1 font-mono text-xs font-bold text-slate-900">
                        {formatSignedDr(g.calculatedSignedDr)}
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] text-slate-500">New / Scanned Balance</div>
                      <div className="mt-0.5 flex items-center gap-1">
                        <input
                          type="number"
                          value={Math.abs(Math.round(scannedSigned))}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (raw === '') {
                              setGroupOverrides((prev) => ({
                                ...prev,
                                [g.groupKey]: { ...prev[g.groupKey], statementSignedDr: null },
                              }));
                              return;
                            }
                            const mag = Math.abs(Number(raw));
                            const sign = scannedSigned < 0 ? -1 : 1;
                            setGroupOverrides((prev) => ({
                              ...prev,
                              [g.groupKey]: {
                                ...prev[g.groupKey],
                                statementSignedDr: mag * sign,
                              },
                            }));
                          }}
                          className="h-7 w-24 rounded border border-slate-200 px-1.5 font-mono text-xs font-bold text-blue-800"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setGroupOverrides((prev) => ({
                              ...prev,
                              [g.groupKey]: {
                                ...prev[g.groupKey],
                                statementSignedDr: -scannedSigned,
                              },
                            }));
                          }}
                          title="Click to toggle Dr / Cr sign"
                          className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold ${
                            scannedSigned >= 0
                              ? g.bucket === 'bucket1'
                                ? 'border-blue-300 bg-blue-50 text-blue-800'
                                : 'border-rose-300 bg-rose-50 text-rose-800'
                              : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          }`}
                        >
                          {scannedSigned >= 0 ? 'Dr' : 'Cr'}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Inline Individual Rows List Inside Account Card (Split / Reassign Account / Edit Amount / Delete) */}
                  {g.rows.length > 0 && (() => {
                    const isExpanded =
                      collapsedCardRows[g.groupKey] !== undefined
                        ? !collapsedCardRows[g.groupKey]
                        : g.rows.length <= 15;
                    return (
                      <div className="rounded-xl border border-slate-200 bg-white/90 p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold text-slate-900">
                              Individual Rows in This Account ({g.rows.length}) — Split / Reassign / Edit Amount
                            </div>
                            <p className="text-[11px] text-slate-500">
                              Reassign any line (e.g. move ₹1,83,900 to Cash Galla / केश गल्ला) or edit its exact ₹ amount — Calculated Balance updates live.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedCardRows((prev) => ({
                                ...prev,
                                [g.groupKey]: isExpanded,
                              }))
                            }
                            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            {isExpanded ? 'Hide Rows' : `Show All ${g.rows.length} Rows`}
                          </button>
                        </div>

                        {isExpanded && (
                          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50/40 max-h-72 overflow-y-auto">
                            {g.rows.map((r, rIdx) => {
                              const rowAmt = r.debit > 0 ? r.debit : r.credit;
                              const isCreditSide = r.credit > 0 && r.debit <= 0;
                              const customDraft = inlineCustomSplitDrafts[r.id];
                              const matchedRowShopAcc = accounts.find(
                                (a) =>
                                  a.name.trim().toLowerCase() === (r.partyName || '').trim().toLowerCase()
                              );
                              const matchedRowKb = distinctKhatabookOnlyParties.find(
                                (p) =>
                                  p.partyName.trim().toLowerCase() === (r.partyName || '').trim().toLowerCase()
                              );
                              const rowSelectVal =
                                customDraft !== undefined
                                  ? '__custom__'
                                  : matchedRowShopAcc
                                  ? matchedRowShopAcc.id
                                  : matchedRowKb
                                  ? `kb:${matchedRowKb.partyName}`
                                  : '__keep__';

                              return (
                                <div
                                  key={r.id}
                                  className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 text-xs hover:bg-white"
                                >
                                  <div className="min-w-[160px] flex-1 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-mono text-[10px] font-bold text-slate-400">
                                        #{rIdx + 1}
                                      </span>
                                      <span className="font-mono text-[10px] text-slate-500">
                                        {r.date}
                                      </span>
                                      <span className="font-semibold text-slate-900 truncate max-w-[240px]">
                                        {r.particulars || r.partyName || 'Entry'}
                                      </span>
                                    </div>
                                    {(r.rawText || r.breakdown) && (
                                      <div className="text-[10px] text-slate-500 flex flex-wrap gap-2">
                                        {r.rawText && r.rawText !== r.particulars && (
                                          <span title={r.rawText}>Raw: {r.rawText}</span>
                                        )}
                                        {r.breakdown && (
                                          <span className="font-medium text-indigo-700">
                                            Breakup: {r.breakdown}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <select
                                      value={rowSelectVal}
                                      aria-label={`Reassign account for row ${rIdx + 1}`}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        if (val === '__keep__') {
                                          setInlineCustomSplitDrafts((prev) => {
                                            const copy = { ...prev };
                                            delete copy[r.id];
                                            return copy;
                                          });
                                          return;
                                        }
                                        if (val === '__custom__') {
                                          setInlineCustomSplitDrafts((prev) => ({
                                            ...prev,
                                            [r.id]: r.partyName || '',
                                          }));
                                          return;
                                        }
                                        if (val.startsWith('kb:')) {
                                          handleCardRowReassignParty(r.id, val.slice(3), g.groupKey);
                                          return;
                                        }
                                        const acc = accounts.find((a) => a.id === val);
                                        if (acc) {
                                          handleCardRowReassignParty(r.id, acc.name, g.groupKey);
                                        }
                                      }}
                                      className="h-8 max-w-[185px] rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-800"
                                    >
                                      <option value="__keep__">
                                        Current: {r.partyName || g.partyName}
                                      </option>
                                      <optgroup label="Shop / Bank / Cash Accounts">
                                        {accounts.map((a) => (
                                          <option key={a.id} value={a.id}>
                                            Move to → {a.name} ({a.category})
                                          </option>
                                        ))}
                                      </optgroup>
                                      {distinctKhatabookOnlyParties.length > 0 && (
                                        <optgroup label="Khatabook Accounts">
                                          {distinctKhatabookOnlyParties.map((p) => (
                                            <option key={`card_kb_${p.partyKey}`} value={`kb:${p.partyName}`}>
                                              Move to → {p.partyName} (Khatabook)
                                            </option>
                                          ))}
                                        </optgroup>
                                      )}
                                      <option value="__custom__">✏️ Split to Custom Party Name...</option>
                                    </select>

                                    {customDraft !== undefined && (
                                      <div className="inline-flex items-center gap-1">
                                        <input
                                          type="text"
                                          value={customDraft}
                                          placeholder="Type name (e.g. केश गल्ला)..."
                                          onChange={(e) =>
                                            setInlineCustomSplitDrafts((prev) => ({
                                              ...prev,
                                              [r.id]: e.target.value,
                                            }))
                                          }
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault();
                                              handleCardRowReassignParty(r.id, customDraft, g.groupKey);
                                            }
                                          }}
                                          className="h-8 w-36 rounded-md border border-indigo-300 bg-white px-2 text-[11px] font-semibold"
                                        />
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleCardRowReassignParty(r.id, customDraft, g.groupKey)
                                          }
                                          className="h-8 rounded-md bg-indigo-700 px-2.5 text-[11px] font-bold text-white hover:bg-indigo-800"
                                        >
                                          Split
                                        </button>
                                      </div>
                                    )}

                                    <div className="inline-flex items-center gap-1">
                                      <span className="text-[11px] font-bold text-slate-500">₹</span>
                                      <input
                                        type="number"
                                        step="any"
                                        min="0"
                                        value={rowAmt}
                                        aria-label={`Amount for row ${rIdx + 1}`}
                                        onChange={(e) =>
                                          handleCardRowAmountChange(
                                            r.id,
                                            Number(e.target.value || 0),
                                            g.groupKey
                                          )
                                        }
                                        className={`h-8 w-24 rounded-md border border-slate-300 bg-white px-2 text-right font-mono text-xs font-bold ${
                                          isCreditSide ? 'text-emerald-700' : 'text-blue-900'
                                        }`}
                                      />
                                      <button
                                        type="button"
                                        onClick={() => handleCardRowToggleSide(r.id, g.groupKey)}
                                        title="Switch between Dr and Cr"
                                        className={`h-8 rounded-md border px-2 text-[10px] font-bold ${
                                          isCreditSide
                                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                            : 'border-rose-300 bg-rose-50 text-rose-800'
                                        }`}
                                      >
                                        {isCreditSide ? 'Cr' : 'Dr'}
                                      </button>
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => handleCardRowDelete(r.id, g.groupKey)}
                                      title="Delete this row"
                                      className="inline-flex h-8 items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                      Delete
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* STEP 2: Explicit Balance Action Prompt (Add vs Minus vs Update/Replace) */}
                  {matchedAcc && addOutcome && minusOutcome && replaceOutcome && (() => {
                    const draftsForStep2 = multiAccountDraftAmounts[g.groupKey] || {};
                    const committedForStep2 = g.perAccountAmounts || {};
                    const multiAccountStep2Previews = isMultiAccountSelected
                      ? selectedAccountsForGroup.map((acc) => {
                          const rawAmtStr =
                            draftsForStep2[acc.id] !== undefined
                              ? draftsForStep2[acc.id]
                              : committedForStep2[acc.id] !== undefined
                              ? String(committedForStep2[acc.id])
                              : g.multiAccountSplitMode === 'split'
                              ? String(Math.round(scannedAmountAbs / selectedAccountsForGroup.length))
                              : g.multiAccountSplitMode === 'each'
                              ? String(scannedAmountAbs)
                              : '0';
                          const accAbs =
                            g.multiAccountSplitMode === 'custom' || Object.keys(draftsForStep2).length > 0
                              ? Math.max(0, Math.round(Number(rawAmtStr || 0) * 100) / 100)
                              : g.multiAccountSplitMode === 'split'
                              ? Math.round(scannedAmountAbs / selectedAccountsForGroup.length)
                              : scannedAmountAbs;
                          const accSigned = scannedSigned < 0 ? -accAbs : accAbs;
                          const previewAction: BalanceActionMode =
                            g.balanceAction || (scannedAmountAbs > 0 ? 'replace' : 'add');
                          const outcome =
                            accAbs > 0
                              ? computeBalanceActionOutcome({
                                  account: acc,
                                  scannedAmountAbs: accAbs,
                                  scannedSignedDr: accSigned,
                                  action: previewAction,
                                })
                              : null;
                          const curDisp = getDisplayBalance(acc);
                          return {
                            acc,
                            accAbs,
                            curDisplay: `${formatINR(curDisp.absAmount)} ${curDisp.side}`,
                            resultDisplay: outcome
                              ? outcome.resultingDisplay
                              : `${formatINR(curDisp.absAmount)} ${curDisp.side} (Untouched)`,
                          };
                        })
                      : [];
                    const multiAssignedSum = multiAccountStep2Previews.reduce(
                      (s, p) => s + p.accAbs,
                      0
                    );

                    return (
                      <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          {isMultiAccountSelected ? (
                            <div className="flex flex-wrap items-center gap-3">
                              <span>
                                Selected Accounts ({selectedAccountsForGroup.length}):{' '}
                                <strong className="text-slate-900">{multiDisplaySummary}</strong>
                              </span>
                              <span className="text-slate-300">|</span>
                              <span>
                                Total Assigned Amount:{' '}
                                <strong className="font-mono text-blue-800">
                                  {formatINR(multiAssignedSum)}
                                </strong>
                                {multiAssignedSum !== scannedAmountAbs && (
                                  <span className="ml-1 text-[11px] text-slate-500">
                                    (Scanned: {formatINR(scannedAmountAbs)})
                                  </span>
                                )}
                              </span>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-3">
                              <span>
                                Current Balance in App (<strong>{matchedAcc.name}</strong>):{' '}
                                <strong className="font-mono text-slate-900">
                                  {addOutcome.currentDisplay}
                                </strong>
                              </span>
                              <span className="text-slate-300">|</span>
                              <span>
                                New / Scanned Amount:{' '}
                                <strong className="font-mono text-blue-800">
                                  {formatINR(scannedAmountAbs)}
                                </strong>
                              </span>
                            </div>
                          )}
                          {g.balanceAction === null && (
                            <span className="rounded-md bg-amber-200 px-2 py-0.5 text-[11px] font-bold text-amber-950">
                              Action Required
                            </span>
                          )}
                        </div>

                        {g.bucket === 'bucket1' && replaceOutcome.resultingRaw > 0 && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-[11px] text-rose-900">
                            <span>
                              ⚠️ <strong>Asset Sign Guard:</strong> &quot;
                              {isMultiAccountSelected ? multiDisplaySummary : matchedAcc.name}
                              &quot; Portal/Wallet/Cash Asset hai, par Replace se ye{' '}
                              <strong>Cr. (Red)</strong> ho sakta hai. Agar ye dukan ka jama balance hai to Blue Asset Dr. (Make Green Debit) rakhein:
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                learnGreenDebitAccounts(
                                  isMultiAccountSelected ? selectedAccountsForGroup : [matchedAcc]
                                );
                                setGroupOverrides((prev) => ({
                                  ...prev,
                                  [g.groupKey]: {
                                    ...prev[g.groupKey],
                                    statementSignedDr: Math.abs(scannedSigned),
                                  },
                                }));
                              }}
                              className="rounded-lg bg-blue-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-800 shrink-0"
                            >
                              🔵 Make Green Debit (Dr. +{formatINR(scannedAmountAbs)})
                            </button>
                          </div>
                        )}

                        <p className="text-xs font-bold text-slate-900">
                          {isMultiAccountSelected
                            ? `क्या सभी ${selectedAccountsForGroup.length} selected accounts में assigned amounts को Update / Set, Add (+), या Minus (−) करना है?`
                            : `क्या ${addOutcome.currentDisplay} को आज की entry ${formatINR(scannedAmountAbs)} से Update / Set करना है, या Add (+) / Minus (−) करना है?`}
                        </p>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setGroupOverrides((prev) => ({
                                ...prev,
                                [g.groupKey]: {
                                  ...prev[g.groupKey],
                                  matchConfirmed: true,
                                  balanceAction: 'replace',
                                },
                              }))
                            }
                            className={`flex flex-col items-start rounded-xl border px-3 py-2.5 text-left transition-colors ${
                              g.balanceAction === 'replace'
                                ? 'border-blue-700 bg-blue-700 text-white shadow-xs'
                                : 'border-blue-300 bg-white text-slate-900 hover:bg-blue-50'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 text-xs font-bold">
                              <RefreshCw className="h-3.5 w-3.5" />
                              {isMultiAccountSelected
                                ? `Update / Set (${selectedAccountsForGroup.length} Accounts)`
                                : `Update Balance to ${formatINR(scannedAmountAbs)}`}
                            </div>
                            <div
                              className={`mt-1 font-mono text-[11px] ${
                                g.balanceAction === 'replace' ? 'text-blue-100' : 'text-slate-500'
                              }`}
                            >
                              {isMultiAccountSelected
                                ? `Set each selected account to its assigned ₹`
                                : `${addOutcome.currentDisplay} → ${replaceOutcome.resultingDisplay}`}
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setGroupOverrides((prev) => ({
                                ...prev,
                                [g.groupKey]: {
                                  ...prev[g.groupKey],
                                  matchConfirmed: true,
                                  balanceAction: 'add',
                                },
                              }))
                            }
                            className={`flex flex-col items-start rounded-xl border px-3 py-2.5 text-left transition-colors ${
                              g.balanceAction === 'add'
                                ? 'border-indigo-700 bg-indigo-700 text-white shadow-xs'
                                : 'border-indigo-200 bg-white text-slate-900 hover:bg-indigo-50'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 text-xs font-bold">
                              <Plus className="h-3.5 w-3.5" />
                              DEBIT / Add (+{formatINR(isMultiAccountSelected ? multiAssignedSum : scannedAmountAbs)})
                            </div>
                            <div
                              className={`mt-1 font-mono text-[11px] ${
                                g.balanceAction === 'add' ? 'text-indigo-100' : 'text-slate-500'
                              }`}
                            >
                              {isMultiAccountSelected
                                ? `Add per-account (+) to ${selectedAccountsForGroup.length} accounts`
                                : `Result: ${addOutcome.resultingDisplay}`}
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setGroupOverrides((prev) => ({
                                ...prev,
                                [g.groupKey]: {
                                  ...prev[g.groupKey],
                                  matchConfirmed: true,
                                  balanceAction: 'minus',
                                },
                              }))
                            }
                            className={`flex flex-col items-start rounded-xl border px-3 py-2.5 text-left transition-colors ${
                              g.balanceAction === 'minus'
                                ? 'border-rose-700 bg-rose-700 text-white shadow-xs'
                                : 'border-rose-300 bg-white text-slate-900 hover:bg-rose-50'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 text-xs font-bold">
                              <Minus className="h-3.5 w-3.5" />
                              Minus (−{formatINR(isMultiAccountSelected ? multiAssignedSum : scannedAmountAbs)})
                            </div>
                            <div
                              className={`mt-1 font-mono text-[11px] ${
                                g.balanceAction === 'minus' ? 'text-rose-100' : 'text-slate-500'
                              }`}
                            >
                              {isMultiAccountSelected
                                ? `Minus per-account (−) from ${selectedAccountsForGroup.length} accounts`
                                : `Result: ${minusOutcome.resultingDisplay}`}
                            </div>
                          </button>
                        </div>

                        {isMultiAccountSelected && multiAccountStep2Previews.length > 0 && (
                          <div className="rounded-lg border border-blue-200 bg-white p-2.5 space-y-1">
                            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                              Selected Accounts Balance Preview ({g.balanceAction ? g.balanceAction.toUpperCase() : 'UPDATE PREVIEW'}):
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                              {multiAccountStep2Previews.map((p) => (
                                <div
                                  key={p.acc.id}
                                  className="flex items-center justify-between gap-2 rounded border border-slate-100 bg-slate-50 px-2 py-1"
                                >
                                  <span className="font-bold text-slate-900 truncate">
                                    {p.acc.name} ({formatINR(p.accAbs)})
                                  </span>
                                  <span className="font-mono text-slate-600 shrink-0">
                                    {p.curDisplay} → <strong className="text-blue-800">{p.resultDisplay}</strong>
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {g.matchConfirmed && g.balanceAction && (
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-blue-200 pt-2.5">
                            <span className="text-[11px] font-semibold text-slate-700">
                              Bucket Verified:{' '}
                              <strong
                                className={
                                  g.bucket === 'bucket1'
                                    ? 'text-blue-700'
                                    : g.bucket === 'bucket3'
                                    ? 'text-emerald-700'
                                    : 'text-rose-700'
                                }
                              >
                                {g.bucket === 'bucket1'
                                  ? '🔵 Apne Assets'
                                  : g.bucket === 'bucket3'
                                  ? '🟢 Loan / Dena'
                                  : '🔴 Udhari'}
                              </strong>{' '}
                              ·{' '}
                              {isMultiAccountSelected ? (
                                <>
                                  Accounts:{' '}
                                  <strong className="text-slate-900">
                                    {selectedAccountsForGroup.length} selected ({formatINR(multiAssignedSum)})
                                  </strong>
                                </>
                              ) : (
                                <>
                                  New Balance:{' '}
                                  <strong className="font-mono text-slate-900">
                                    {g.balanceAction === 'add'
                                      ? addOutcome.resultingDisplay
                                      : g.balanceAction === 'minus'
                                      ? minusOutcome.resultingDisplay
                                      : replaceOutcome.resultingDisplay}
                                  </strong>
                                </>
                              )}
                            </span>
                            <button
                              type="button"
                              disabled={importing}
                              onClick={() => handleApplySingleGroupToSupabase(g)}
                              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                            >
                              {applyingGroupKey === g.groupKey ? (
                                <>
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  Applying...
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  ✓ Verify &amp; Apply Balance Now
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {!matchedAcc && g.matchConfirmed && g.selectedAccountIds.length === 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5">
                      <span className="text-[11px] font-semibold text-emerald-950">
                        Ready to create &quot;{g.partyName}&quot; in{' '}
                        <strong>
                          {g.bucket === 'bucket1'
                            ? '🔵 Assets'
                            : g.bucket === 'bucket3'
                            ? '🟢 Loan / Dena'
                            : '🔴 Udhari'}
                        </strong>{' '}
                        ({formatINR(scannedAmountAbs)})
                      </span>
                      <button
                        type="button"
                        disabled={importing}
                        onClick={() => handleApplySingleGroupToSupabase(g)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                      >
                        {applyingGroupKey === g.groupKey ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Creating &amp; Applying...
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            ✓ Verify &amp; Create Account Now
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Paginated Editable Extracted Rows Table */}
      {rows.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 bg-slate-50/70">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Extracted Transactions ({rows.filter((r) => r.selected).length} selected of {rows.length}) · Math Proof: {mathValidCount} Verified
                {mathWarnCount > 0 ? `, ${mathWarnCount} Check Needed` : ''}
              </h3>
              <p className="text-xs text-slate-500">
                Noise rows (Opening/Closing/Page Total/B/F/C/F) automatically filtered. Same-date real entries preserved.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {groups.length > 1 && (
                <select
                  value={partyFilter}
                  onChange={(e) => {
                    setPartyFilter(e.target.value);
                    setTablePage(1);
                  }}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium"
                >
                  <option value="all">All Parties ({groups.length})</option>
                  {groups.map((g) => (
                    <option key={g.groupKey} value={g.groupKey}>
                      {g.partyName} ({g.rows.length})
                    </option>
                  ))}
                </select>
              )}

              <input
                type="text"
                value={tableSearch}
                onChange={(e) => {
                  setTableSearch(e.target.value);
                  setTablePage(1);
                }}
                placeholder="Search rows..."
                className="h-9 w-40 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
              />

              <button
                type="button"
                onClick={() => handleAddManualRow()}
                className="inline-flex h-9 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-800 hover:bg-blue-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Row / Account
              </button>

              <button
                type="button"
                onClick={handleCommitAllRowEdits}
                className="inline-flex h-9 items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
              >
                <Check className="h-3.5 w-3.5" />
                Update All
              </button>

              <button
                type="button"
                disabled={importing || groups.every((g) => g.rows.length === 0)}
                onClick={() => {
                  if (unresolvedGroups.length > 0) {
                    setFeedback({
                      type: 'err',
                      msg: `Pehle upar ke ${unresolvedGroups.length} pending account card par "हाँ" ya account match confirm karein.`,
                    });
                    return;
                  }
                  handleConfirmSaveBatches();
                }}
                className={`inline-flex h-9 items-center gap-1 rounded-lg px-3 text-xs font-bold text-white disabled:opacity-60 ${
                  unresolvedGroups.length > 0
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {unresolvedGroups.length > 0
                  ? `Confirm ${unresolvedGroups.length} Match(es) Above`
                  : 'Verify & Apply All Balances'}
              </button>

              <button
                type="button"
                onClick={() => setShowCheckUpdatePanel((v) => !v)}
                className={`inline-flex h-9 items-center gap-1 rounded-lg border px-3 text-xs font-bold ${
                  showCheckUpdatePanel
                    ? 'border-indigo-700 bg-indigo-700 text-white'
                    : 'border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
                }`}
              >
                <PenLine className="h-3.5 w-3.5" />
                {showCheckUpdatePanel ? 'Hide Check & Update' : 'Check & Update Entries'}
              </button>

              <button
                type="button"
                onClick={() => {
                  const allFilteredIds = new Set(filteredRows.map((x) => x.id));
                  const allFilteredSelected =
                    filteredRows.length > 0 && filteredRows.every((x) => x.selected);
                  setRows((prev) =>
                    prev.map((r) =>
                      allFilteredIds.has(r.id) ? { ...r, selected: !allFilteredSelected } : r
                    )
                  );
                }}
                className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-100"
              >
                <Check className="h-3.5 w-3.5" />
                {filteredRows.length > 0 && filteredRows.every((x) => x.selected)
                  ? 'Deselect All'
                  : `Select All (${filteredRows.length})`}
              </button>

              <button
                type="button"
                onClick={() => resetExtractionState(false)}
                className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
            </div>
          </div>

          {onRequestBatchPush && rows.some((r) => r.selected) && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-200 bg-indigo-50/80 px-5 py-2.5 text-xs">
              <span className="font-bold text-indigo-950">
                {rows.filter((r) => r.selected).length} entries selected — Push directly into Bucket:
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    {
                      bucket: 'bucket1' as BucketType,
                      label: `🔵 Push → Assets`,
                      cls: 'bg-blue-600 hover:bg-blue-700',
                    },
                    {
                      bucket: 'bucket3' as BucketType,
                      label: `🟢 Push → Loan / Dena`,
                      cls: 'bg-emerald-600 hover:bg-emerald-700',
                    },
                    {
                      bucket: 'bucket2' as BucketType,
                      label: `🔴 Push → Udhari`,
                      cls: 'bg-rose-600 hover:bg-rose-700',
                    },
                  ] as const
                ).map((btn) => (
                  <button
                    key={btn.bucket}
                    type="button"
                    onClick={() => {
                      const chosen = rows.filter((r) => r.selected && (r.debit > 0 || r.credit > 0));
                      if (chosen.length === 0) return;
                      onRequestBatchPush({
                        targetBucket: btn.bucket,
                        sourceOrigin: 'scanner',
                        title: `Scanned (${chosen.length} selected rows)`,
                        items: chosen.map((r) => ({
                          id: r.id,
                          partyName: cleanPartyName(r.partyName) || 'Scanned Entry',
                          amount: Math.abs(Math.round(r.debit > 0 ? r.debit : r.credit)),
                          direction: r.debit > 0 ? 'diya' : 'mila',
                          date: r.date || new Date().toISOString().slice(0, 10),
                          note:
                            [cleanPartyName(r.partyName), r.particulars].filter(Boolean).join(' — ') ||
                            'Scanned Entry',
                        })),
                      });
                    }}
                    className={`inline-flex h-8 items-center gap-1 rounded-lg px-3 text-[11px] font-bold text-white ${btn.cls}`}
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" />
                    {btn.label} ({rows.filter((r) => r.selected).length})
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="overflow-x-auto max-h-[440px]">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-slate-200 bg-slate-100 font-semibold text-slate-700 z-10">
                <tr>
                  <th className="px-3 py-2.5 w-10">
                    <input
                      type="checkbox"
                      checked={filteredRows.length > 0 && filteredRows.every((x) => x.selected)}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        const allFilteredIds = new Set(filteredRows.map((x) => x.id));
                        setRows((prev) =>
                          prev.map((r) => (allFilteredIds.has(r.id) ? { ...r, selected: checked } : r))
                        );
                      }}
                      aria-label="Select all extracted rows"
                    />
                  </th>
                  <th className="px-3 py-2.5">Pg</th>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Party / Account (Select or Type)</th>
                  <th className="px-3 py-2.5">Particulars</th>
                  <th className="px-3 py-2.5 text-right">Debit (Diya)</th>
                  <th className="px-3 py-2.5 text-right">Credit (Mila)</th>
                  <th className="px-3 py-2.5 text-right">Stmt Bal</th>
                  <th className="px-3 py-2.5">Math Proof</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedRows.map((r) => {
                  const realIdx = rows.findIndex((x) => x.id === r.id);
                  const matchedExisting = accounts.find(
                    (a) => a.name.trim().toLowerCase() === (r.partyName || '').trim().toLowerCase()
                  );
                  return (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          checked={r.selected}
                          onChange={(e) => {
                            if (realIdx < 0) return;
                            const next = [...rows];
                            next[realIdx] = { ...r, selected: e.target.checked };
                            setRows(next);
                          }}
                        />
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-400">
                        {r.pageNumber || '-'}
                      </td>
                      <td className="px-3 py-2 font-mono whitespace-nowrap">
                        <input
                          type="text"
                          value={r.date}
                          onChange={(e) => {
                            if (realIdx < 0) return;
                            const next = [...rows];
                            next[realIdx] = { ...r, date: e.target.value };
                            setRows(next);
                          }}
                          className="w-24 rounded border border-slate-200 px-1.5 py-1"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <div className="space-y-1 min-w-[165px]">
                          <select
                            value={
                              matchedExisting
                                ? matchedExisting.id
                                : distinctKhatabookOnlyParties.some(
                                    (p) =>
                                      p.partyName.trim().toLowerCase() ===
                                      (r.partyName || '').trim().toLowerCase()
                                  )
                                ? `kb:${r.partyName?.trim()}`
                                : '__custom__'
                            }
                            aria-label="Select or replace row account"
                            onChange={(e) => {
                              if (realIdx < 0) return;
                              const v = e.target.value;
                              if (v === '__custom__') return;
                              if (v.startsWith('kb:')) {
                                const kbName = v.slice(3);
                                handleCardRowReassignParty(
                                  r.id,
                                  kbName,
                                  normalizePartyKey(r.partyName)
                                );
                                return;
                              }
                              const acc = accounts.find((a) => a.id === v);
                              if (!acc) return;
                              handleCardRowReassignParty(
                                r.id,
                                acc.name,
                                normalizePartyKey(r.partyName)
                              );
                            }}
                            className="w-full rounded border border-slate-200 bg-slate-50 px-1.5 py-1 text-[11px] font-medium text-slate-700"
                          >
                            <option value="__custom__">✏️ Custom / Typed Name</option>
                            <optgroup label="Shop / Bank Accounts">
                              {accounts.map((a) => (
                                <option key={a.id} value={a.id}>
                                  {a.name} ({a.category})
                                </option>
                              ))}
                            </optgroup>
                            {distinctKhatabookOnlyParties.length > 0 && (
                              <optgroup label="Khatabook Accounts">
                                {distinctKhatabookOnlyParties.map((p) => (
                                  <option key={`kb_${p.partyKey}`} value={`kb:${p.partyName}`}>
                                    {p.partyName} (Khatabook)
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                          <input
                            type="text"
                            value={r.partyName || ''}
                            placeholder="Type account / party..."
                            onChange={(e) => {
                              if (realIdx < 0) return;
                              const oldKey = normalizePartyKey(r.partyName);
                              const newVal = e.target.value;
                              const newKey = normalizePartyKey(newVal);
                              const next = rows.map((rowItem, idx2) => {
                                if (idx2 === realIdx) {
                                  return { ...rowItem, partyName: newVal, balance: null };
                                }
                                const rk = normalizePartyKey(rowItem.partyName);
                                if (rk && (rk === oldKey || rk === newKey)) {
                                  return { ...rowItem, balance: null };
                                }
                                return rowItem;
                              });
                              setRows(next);
                              clearStaleGroupClosingOnRowMutation(oldKey, [
                                r.partyName || '',
                                newVal,
                                newKey,
                              ]);
                            }}
                            className={`w-full rounded border px-1.5 py-1 font-medium ${
                              !r.partyName?.trim() || isPlaceholderPartyLabel(r.partyName)
                                ? 'border-amber-400 bg-amber-50'
                                : 'border-slate-200 bg-white'
                            }`}
                          />
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          value={r.particulars}
                          onChange={(e) => {
                            if (realIdx < 0) return;
                            const next = [...rows];
                            next[realIdx] = { ...r, particulars: e.target.value };
                            setRows(next);
                          }}
                          className="w-full min-w-[180px] rounded border border-slate-200 px-2 py-1"
                        />
                        {r.breakdown && (
                          <div className="mt-0.5 text-[10px] font-medium text-indigo-700 truncate max-w-[260px]" title={r.breakdown}>
                            Breakup: {r.breakdown}
                          </div>
                        )}
                        {r.rawText && r.rawText !== r.particulars && (
                          <div className="mt-0.5 text-[10px] text-slate-500 truncate max-w-[260px]" title={r.rawText}>
                            Raw: {r.rawText}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        <input
                          type="number"
                          step="any"
                          value={r.debit}
                          onChange={(e) => {
                            if (realIdx < 0) return;
                            const oldKey = normalizePartyKey(r.partyName);
                            const next = rows.map((rowItem, idx2) => {
                              if (idx2 === realIdx) {
                                return { ...rowItem, debit: Number(e.target.value || 0), balance: null };
                              }
                              if (oldKey && normalizePartyKey(rowItem.partyName) === oldKey) {
                                return { ...rowItem, balance: null };
                              }
                              return rowItem;
                            });
                            setRows(verifyMathRunningBalances(next));
                            clearStaleGroupClosingOnRowMutation(oldKey, r.partyName ? [r.partyName] : []);
                          }}
                          className="w-24 rounded border border-slate-200 px-1.5 py-1 text-right text-rose-700 font-semibold"
                        />
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        <input
                          type="number"
                          step="any"
                          value={r.credit}
                          onChange={(e) => {
                            if (realIdx < 0) return;
                            const oldKey = normalizePartyKey(r.partyName);
                            const next = rows.map((rowItem, idx2) => {
                              if (idx2 === realIdx) {
                                return { ...rowItem, credit: Number(e.target.value || 0), balance: null };
                              }
                              if (oldKey && normalizePartyKey(rowItem.partyName) === oldKey) {
                                return { ...rowItem, balance: null };
                              }
                              return rowItem;
                            });
                            setRows(verifyMathRunningBalances(next));
                            clearStaleGroupClosingOnRowMutation(oldKey, r.partyName ? [r.partyName] : []);
                          }}
                          className="w-24 rounded border border-slate-200 px-1.5 py-1 text-right text-emerald-700 font-semibold"
                        />
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {r.balance !== null
                          ? `${formatINR(Math.abs(r.balance))} ${r.balanceSide || ''}`
                          : '-'}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {r.mathValid === true ? (
                          <span className="text-emerald-700 font-medium">✓ Verified</span>
                        ) : r.mathValid === false ? (
                          <span className="text-amber-700 font-medium">{r.mathNote}</span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleCommitSingleRowEdit(r.id)}
                            title="Confirm row update"
                            className={`inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] font-semibold ${
                              rowUpdateFlash[r.id]
                                ? 'bg-emerald-600 text-white'
                                : 'border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                            }`}
                          >
                            <Check className="h-3 w-3" />
                            {rowUpdateFlash[r.id] ? 'Updated' : 'Update'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteExtractedRow(r.id)}
                            title="Delete row"
                            className="inline-flex h-7 items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination + Bottom Action Bar */}
          <div className="border-t border-slate-200 bg-slate-50 p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                disabled={safeTablePage <= 1}
                onClick={() => setTablePage((p) => Math.max(1, p - 1))}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 font-medium text-slate-700 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev
              </button>
              <span className="font-mono text-slate-600">
                Page {safeTablePage} / {totalTablePages} ({filteredRows.length} rows)
              </span>
              <button
                type="button"
                disabled={safeTablePage >= totalTablePages}
                onClick={() => setTablePage((p) => Math.min(totalTablePages, p + 1))}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 font-medium text-slate-700 disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-slate-600">Quick Closing ₹:</span>
                <input
                  type="number"
                  value={detectedClosingInput}
                  onChange={(e) => setDetectedClosingInput(e.target.value)}
                  placeholder="Closing ₹"
                  className="h-9 w-28 rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs font-bold"
                />
                <button
                  type="button"
                  onClick={handleOption1Apply}
                  disabled={importing}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                >
                  Set Closing Only
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (unresolvedGroups.length > 0) {
                    setFeedback({
                      type: 'err',
                      msg: `Pehle upar ke ${unresolvedGroups.length} pending account card confirm karein.`,
                    });
                    return;
                  }
                  handleConfirmSaveBatches();
                }}
                disabled={importing || groups.every((g) => g.rows.length === 0)}
                className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-5 py-2 text-xs font-bold text-white disabled:opacity-60 ${
                  unresolvedGroups.length > 0
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {importing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Saving to Supabase...
                  </>
                ) : (
                  <>
                    <FileUp className="h-4 w-4" />
                    ✓ Verify &amp; Apply All Balances ({rows.filter((r) => r.selected).length} Rows)
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Camera Capture Modal */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 backdrop-blur-xs p-3 sm:p-6">
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Live Register &amp; Khatabook Camera Capture
                </h3>
                <p className="text-xs text-slate-500">
                  Capture 1 or multiple Hindi/English register pages, then scan with Gemini AI
                </p>
              </div>
              <button
                type="button"
                onClick={closeLiveCamera}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-4 space-y-4">
              {cameraError ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 space-y-3">
                  <p className="font-semibold">{cameraError}</p>
                  <input
                    ref={nativeCameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    multiple
                    onChange={async (e) => {
                      closeLiveCamera();
                      await handleBatchPhotosUpload(e);
                    }}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => nativeCameraInputRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-semibold text-white"
                  >
                    <Camera className="h-4 w-4" />
                    Open Device Camera / Photo Picker
                  </button>
                </div>
              ) : (
                <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-black">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full max-h-[340px] object-contain"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {!cameraError && (
                    <button
                      type="button"
                      onClick={captureCameraFrame}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-700 px-5 py-2 text-xs font-bold text-white hover:bg-blue-800"
                    >
                      <Camera className="h-4 w-4" />
                      Capture Page ({cameraPhotos.length})
                    </button>
                  )}

                  <input
                    ref={nativeCameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    multiple
                    onChange={async (e) => {
                      closeLiveCamera();
                      await handleBatchPhotosUpload(e);
                    }}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => nativeCameraInputRef.current?.click()}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Phone Camera File
                  </button>
                </div>

                {cameraPhotos.length > 0 && (
                  <button
                    type="button"
                    onClick={handleScanCameraPhotos}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-800"
                  >
                    <ScanLine className="h-4 w-4" />
                    Scan {cameraPhotos.length} Captured Page(s)
                  </button>
                )}
              </div>

              {cameraPhotos.length > 0 && (
                <div className="flex gap-2.5 overflow-x-auto pt-1">
                  {cameraPhotos.map((p, idx) => (
                    <div key={p.id} className="relative shrink-0">
                      <img
                        src={p.dataUrl}
                        alt={`Capture ${idx + 1}`}
                        className="h-24 w-20 rounded-lg border border-slate-200 object-cover"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setCameraPhotos((prev) => prev.filter((x) => x.id !== p.id))
                        }
                        className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-rose-600 text-white"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Inline Collapsible Check & Update Individual Rows Panel (No extra final verify modal) */}
      {rows.length > 0 && showCheckUpdatePanel && (
        <div className="rounded-2xl border border-indigo-200 bg-white p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-extrabold text-slate-900">
                Check &amp; Update Entries ({rows.filter((r) => r.selected).length} active / {rows.length} total)
              </h4>
              <p className="text-[11px] text-slate-600">
                Fix swapped pairs or amounts cleanly: Select/Replace Account (or type custom name), edit ₹ amount, click <strong>Update</strong>, <strong>Add Row / Account</strong>, <strong>Delete</strong>, or <strong>Update All</strong>.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleAddManualRow()}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-blue-300 bg-blue-50 px-3 text-xs font-bold text-blue-800 hover:bg-blue-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Row / Account
              </button>
              <button
                type="button"
                onClick={handleCommitAllRowEdits}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-700 px-3.5 text-xs font-bold text-white hover:bg-emerald-800"
              >
                <Check className="h-3.5 w-3.5" />
                Update All ({Object.keys(reviewRowDrafts).length > 0 ? `${Object.keys(reviewRowDrafts).length} edited` : rows.length})
              </button>
              <button
                type="button"
                onClick={() => setShowCheckUpdatePanel(false)}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                <X className="h-3.5 w-3.5" />
                Close
              </button>
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-100 text-[11px] font-semibold text-slate-700">
                <tr>
                  <th className="px-2.5 py-2 w-7">Use</th>
                  <th className="px-2.5 py-2">Account Select / Replace / Custom</th>
                  <th className="px-2.5 py-2">Particulars</th>
                  <th className="px-2.5 py-2 text-right">Amount (₹) &amp; Side</th>
                  <th className="px-2.5 py-2 text-right">Update / Delete</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => {
                  const baseSide: 'debit' | 'credit' = r.credit > 0 && r.debit <= 0 ? 'credit' : 'debit';
                  const baseAmtStr = String(r.debit > 0 ? r.debit : r.credit);
                  const draft = reviewRowDrafts[r.id];
                  const curParty = draft ? draft.partyName : r.partyName || '';
                  const curParticulars = draft ? draft.particulars : r.particulars || '';
                  const curAmt = draft ? draft.amount : baseAmtStr;
                  const curSide = draft ? draft.side : baseSide;

                  const matchedAcc = accounts.find(
                    (a) => a.name.trim().toLowerCase() === curParty.trim().toLowerCase()
                  );
                  const matchedKbParty = distinctKhatabookOnlyParties.find(
                    (p) => p.partyName.trim().toLowerCase() === curParty.trim().toLowerCase()
                  );
                  const dropdownVal =
                    draft?.customMode
                      ? '__custom__'
                      : matchedAcc
                      ? matchedAcc.id
                      : matchedKbParty
                      ? `kb:${matchedKbParty.partyName}`
                      : '__custom__';
                  const hasPendingChanges = Boolean(draft);
                  const isFlashed = Boolean(rowUpdateFlash[r.id]);

                  const setRowDraft = (
                    patch: Partial<{
                      partyName: string;
                      customMode?: boolean;
                      particulars: string;
                      amount: string;
                      side: 'debit' | 'credit';
                    }>
                  ) => {
                    setReviewRowDrafts((prev) => {
                      const base = prev[r.id] || {
                        partyName: r.partyName || '',
                        customMode:
                          !accounts.some(
                            (a) =>
                              a.name.trim().toLowerCase() === (r.partyName || '').trim().toLowerCase()
                          ) &&
                          !distinctKhatabookOnlyParties.some(
                            (p) =>
                              p.partyName.trim().toLowerCase() ===
                              (r.partyName || '').trim().toLowerCase()
                          ),
                        particulars: r.particulars || '',
                        amount: String(r.debit > 0 ? r.debit : r.credit),
                        side: (r.credit > 0 && r.debit <= 0 ? 'credit' : 'debit') as 'debit' | 'credit',
                      };
                      return {
                        ...prev,
                        [r.id]: { ...base, ...patch },
                      };
                    });
                  };

                  return (
                    <tr key={r.id} className={hasPendingChanges ? 'bg-amber-50/40' : 'hover:bg-slate-50'}>
                      <td className="px-2.5 py-2 align-top">
                        <input
                          type="checkbox"
                          checked={r.selected}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((x) =>
                                x.id === r.id ? { ...x, selected: e.target.checked } : x
                              )
                            )
                          }
                        />
                      </td>
                      <td className="px-2.5 py-2 align-top min-w-[185px]">
                        <div className="space-y-1">
                          <select
                            value={dropdownVal}
                            aria-label="Account Select or Replace"
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '__custom__') {
                                setRowDraft({ customMode: true });
                                return;
                              }
                              if (val.startsWith('kb:')) {
                                setRowDraft({ partyName: val.slice(3), customMode: false });
                                return;
                              }
                              const picked = accounts.find((a) => a.id === val);
                              if (picked) {
                                setRowDraft({ partyName: picked.name, customMode: false });
                              }
                            }}
                            className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-800"
                          >
                            <option value="__custom__">✏️ Custom / New Account Name...</option>
                            <optgroup label="Shop / Bank Accounts">
                              {accounts.map((a) => {
                                const d = getDisplayBalance(a);
                                return (
                                  <option key={a.id} value={a.id}>
                                    {a.name} ({formatINR(d.absAmount)} {d.side})
                                  </option>
                                );
                              })}
                            </optgroup>
                            {distinctKhatabookOnlyParties.length > 0 && (
                              <optgroup label="Khatabook Accounts">
                                {distinctKhatabookOnlyParties.map((p) => (
                                  <option key={`kb_${p.partyKey}`} value={`kb:${p.partyName}`}>
                                    {p.partyName} (Khatabook)
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                          {(dropdownVal === '__custom__' || (!matchedAcc && !matchedKbParty)) && (
                            <input
                              type="text"
                              value={curParty}
                              placeholder="Type custom account / party..."
                              onChange={(e) =>
                                setRowDraft({ partyName: e.target.value, customMode: true })
                              }
                              className={`h-7 w-full rounded border px-2 text-xs font-medium ${
                                !curParty.trim() || isPlaceholderPartyLabel(curParty)
                                  ? 'border-amber-400 bg-amber-50'
                                  : 'border-slate-300 bg-white'
                              }`}
                            />
                          )}
                        </div>
                      </td>
                      <td className="px-2.5 py-2 align-top min-w-[140px]">
                        <input
                          type="text"
                          value={curParticulars}
                          onChange={(e) => setRowDraft({ particulars: e.target.value })}
                          className="h-8 w-full rounded border border-slate-200 px-2 text-xs"
                        />
                        {r.breakdown && (
                          <div className="mt-0.5 text-[10px] text-indigo-700 truncate max-w-[200px]">
                            Breakup: {r.breakdown}
                          </div>
                        )}
                      </td>
                      <td className="px-2.5 py-2 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={curAmt}
                            aria-label="Exact Row Amount"
                            onChange={(e) => setRowDraft({ amount: e.target.value })}
                            className={`h-8 w-24 rounded border border-slate-300 px-2 text-right font-mono text-xs font-bold ${
                              curSide === 'debit' ? 'text-rose-700' : 'text-emerald-700'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setRowDraft({ side: curSide === 'debit' ? 'credit' : 'debit' })
                            }
                            className={`h-8 rounded border px-2 text-[10px] font-bold ${
                              curSide === 'debit'
                                ? 'border-rose-200 bg-rose-50 text-rose-800'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            }`}
                          >
                            {curSide === 'debit' ? 'Dr' : 'Cr'}
                          </button>
                        </div>
                      </td>
                      <td className="px-2.5 py-2 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleCommitSingleRowEdit(r.id)}
                            className={`inline-flex h-8 items-center gap-1 rounded px-2.5 text-[11px] font-bold ${
                              isFlashed
                                ? 'bg-emerald-600 text-white'
                                : hasPendingChanges
                                ? 'bg-blue-700 text-white hover:bg-blue-800'
                                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <Check className="h-3 w-3" />
                            {isFlashed ? 'Updated' : 'Update'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteExtractedRow(r.id)}
                            title="Delete entry row"
                            className="inline-flex h-8 items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {/* "क्या यह सही है?" Confirmation Modal for Single-Account Khatabook Vault PDF Merge & Extra Account Deletion */}
      {vaultMergeConfirmOpen && (() => {
        const drafts = buildSingleTargetKhatabookDrafts();
        const targetName = cleanPartyName(singleTargetDisplayName) || drafts[0]?.partyName || 'Khatabook Account';
        const totalDiya = drafts.filter((d) => d.direction === 'diya').reduce((s, d) => s + d.amount, 0);
        const totalMila = drafts.filter((d) => d.direction === 'mila').reduce((s, d) => s + d.amount, 0);
        const movedEntryCount = checkedExtraKbParties.reduce((s, p) => s + p.entryCount, 0);

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
            <div className="w-full max-w-lg rounded-2xl border border-indigo-200 bg-white p-5 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    क्या यह सही है? (Kya ye sahi hai?) — Single Khatabook Account Merge
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Confirm 1 target Khatabook account receiving 100% of entries and any extra accounts to delete cleanly.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => setVaultMergeConfirmOpen(false)}
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-1">
                  <div className="font-bold text-emerald-950">
                    🎯 1 Account Receiving All Entries:
                  </div>
                  <div className="text-sm font-extrabold text-slate-900">{targetName}</div>
                  <div className="text-[11px] text-emerald-900">
                    {drafts.length} PDF entries (+{movedEntryCount} moved from extra accounts) · Diya{' '}
                    <strong>{formatINR(totalDiya)}</strong> · Mila{' '}
                    <strong>{formatINR(totalMila)}</strong> · Original party/notes preserved inside entries
                  </div>
                </div>

                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 space-y-1">
                  <div className="font-bold text-rose-900">
                    🗑️ Extra Accounts That Will Be Deleted Cleanly ({checkedExtraKbParties.length}):
                  </div>
                  {checkedExtraKbParties.length > 0 ? (
                    <div className="font-semibold text-rose-800">
                      {checkedExtraKbParties.map((p) => `${p.partyName} (${p.entryCount})`).join(', ')}
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-600">
                      None — 0 extra accounts will be created or deleted (all entries merged into 1 account).
                    </div>
                  )}
                </div>

                <p className="text-[11px] text-slate-600">
                  Syncs cleanly to local storage &amp; Supabase (DHANLAXMI-SHOP) with 0 auto impact on Main Hisab totals.
                </p>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => setVaultMergeConfirmOpen(false)}
                  className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel / Edit
                </button>
                <button
                  type="button"
                  disabled={importing || drafts.length === 0}
                  onClick={executeSaveGroupsToKhatabookVault}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-50"
                >
                  {importing ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Merging &amp; Syncing...
                    </>
                  ) : (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      ✓ Haan, Merge into 1 Account
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export const UniversalScanner: React.FC<UniversalScannerProps> = (props) => (
  <ScannerErrorBoundary>
    <UniversalScannerInner {...props} />
  </ScannerErrorBoundary>
);
