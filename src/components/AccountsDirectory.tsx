import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Minus,
  BookOpen,
  PlusCircle,
  Users,
  Search,
  Check,
  X,
  Pencil,
  Trash2,
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpRight,
  Sparkles,
  Undo2,
  Phone,
  RefreshCw,
  History,
} from 'lucide-react';
import type {
  BalanceChangeRecord,
  BucketType,
  BulkPortalActionMode,
  BulkPortalUpdateItem,
  BulkPortalUpdateMeta,
  MainHisabPushRequest,
  ShopAccount,
  ShopTransaction,
  SpecialKhataKind,
  StaffMember,
  SwipeConvertModalRequest,
  WalkInCustomer,
} from '../types/hisab';
import {
  computeBucketTotals,
  formatINR,
  formatRawBalance,
  getAccountBucket,
  getAccountVisualMeta,
  getBaseCategory,
  getDisplayBalance,
  getSpecialKhataKind,
  isZeroImpactVerification,
  withBucketSuffix,
  withSpecialKhataSuffix,
} from '../lib/accounting';
import {
  matchesLearnedGreenDebitRule,
  resolveAmbiguousCreditOrDebitSuggestion,
} from '../lib/greenDebitRules';
import { findAccountMatchCandidates } from '../lib/khatabookReconcile';
import {
  matchesAccountMultiFieldQuery,
  resolveAccountEffectiveMobile,
} from '../lib/accountSearch';
import { normalizeMobileNumber } from '../lib/accountMetaVault';
import { AccountMobileModal } from './AccountMobileModal';
import { CustomerKycVault } from './CustomerKycVault';
import { MultiPortalBulkModal } from './MultiPortalBulkModal';

export interface PrefillNewAccountDraft {
  name: string;
  category?: string;
  bucket?: BucketType;
  opening?: number;
  nonce: number;
}

export type CategoryFilter =
  | 'All'
  | 'Cash'
  | 'Portal'
  | 'Bank'
  | 'Udhari'
  | 'Credit Card'
  | 'Vyapar Khata'
  | 'Kharcha Khata'
  | 'Mal Khata';

interface AccountsErrorBoundaryState {
  hasError: boolean;
  errorMsg: string;
}

class AccountsErrorBoundary extends React.Component<
  { children: React.ReactNode; onReset: () => void },
  AccountsErrorBoundaryState
> {
  state: AccountsErrorBoundaryState = { hasError: false, errorMsg: '' };

  static getDerivedStateFromError(error: Error): AccountsErrorBoundaryState {
    return { hasError: true, errorMsg: error?.message || 'Unexpected display error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center space-y-3">
          <p className="text-sm font-bold text-rose-900">
            Accounts view recovered from a record formatting issue.
          </p>
          <p className="text-xs text-rose-700">{this.state.errorMsg}</p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, errorMsg: '' });
              this.props.onReset();
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reset Filters &amp; Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

interface AccountsDirectoryProps {
  accounts: ShopAccount[];
  transactions?: ShopTransaction[];
  walkInCustomers: WalkInCustomer[];
  accountMobiles?: Record<string, string>;
  loadingAccounts?: boolean;
  staff: StaffMember;
  initialSubTab?: 'buckets' | 'kyc';
  lockedBucket?: BucketType;
  lockedKycOnly?: boolean;
  categoryFilterReq?: { category: CategoryFilter; nonce: number } | null;
  bucketFilterReq?: { bucket: 'all' | BucketType; nonce: number } | null;
  kycFocusTrigger?: number;
  prefillNewAccount?: PrefillNewAccountDraft | null;
  onForceReload?: () => Promise<void> | void;
  onQuickAdjust: (
    account: ShopAccount,
    type: 'credit' | 'debit',
    amount: number,
    note: string
  ) => Promise<BalanceChangeRecord | void>;
  onBulkUpdateAccounts?: (
    items: BulkPortalUpdateItem[],
    meta: BulkPortalUpdateMeta
  ) => Promise<BalanceChangeRecord[] | void>;
  onRequestTxAction?: (
    mode: 'undo' | 'delete',
    txs: ShopTransaction[],
    onCompleted?: () => void
  ) => void;
  onSwitchBucket: (account: ShopAccount, targetBucket: BucketType) => Promise<void>;
  onCreateAccount: (
    name: string,
    category: string,
    bucket: BucketType,
    opening: number,
    mobile?: string
  ) => Promise<void>;
  onEditAccount: (
    account: ShopAccount,
    name: string,
    category: string,
    nextRawBalance?: number
  ) => Promise<BalanceChangeRecord | void>;
  onUpdateAccountMobile?: (account: ShopAccount, nextMobile: string) => Promise<void>;
  onDeleteAccount: (account: ShopAccount) => Promise<void>;
  onOpenPassbook: (account: ShopAccount) => void;
  onOpenSwipeConvert?: (req: SwipeConvertModalRequest) => void;
  onRequestMainPush?: (req: MainHisabPushRequest) => void;
  onSaveKycCustomer: (customer: WalkInCustomer, isNew: boolean) => Promise<void>;
  onDeleteKycCustomer: (customer: WalkInCustomer) => Promise<void>;
  onUseKycInCurrentEntry: (customer: WalkInCustomer) => void;
  onOpenBalanceHistory?: (account?: ShopAccount | null) => void;
}

type BucketFilter = 'all' | BucketType | SpecialKhataKind;

export const AccountsDirectory: React.FC<AccountsDirectoryProps> = ({
  accounts,
  transactions = [],
  walkInCustomers,
  accountMobiles = {},
  loadingAccounts = false,
  staff,
  initialSubTab = 'buckets',
  lockedBucket,
  lockedKycOnly = false,
  categoryFilterReq,
  bucketFilterReq,
  kycFocusTrigger = 0,
  prefillNewAccount,
  onForceReload,
  onQuickAdjust,
  onBulkUpdateAccounts,
  onRequestTxAction,
  onSwitchBucket,
  onCreateAccount,
  onEditAccount,
  onUpdateAccountMobile,
  onDeleteAccount,
  onOpenPassbook,
  onOpenSwipeConvert,
  onRequestMainPush,
  onSaveKycCustomer,
  onDeleteKycCustomer,
  onUseKycInCurrentEntry,
  onOpenBalanceHistory,
}) => {
  const [subTab, setSubTab] = useState<'buckets' | 'kyc'>(
    lockedKycOnly ? 'kyc' : lockedBucket ? 'buckets' : initialSubTab
  );

  React.useEffect(() => {
    if (lockedKycOnly) {
      setSubTab('kyc');
    } else if (lockedBucket) {
      setSubTab('buckets');
    } else {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab, lockedBucket, lockedKycOnly]);

  const latestTxByAccountId = useMemo(() => {
    const map: Record<string, ShopTransaction> = {};
    const sorted = [...transactions]
      .filter((t) => !isZeroImpactVerification(t))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    for (const tx of sorted) {
      if (tx.from_account_id && !map[tx.from_account_id]) map[tx.from_account_id] = tx;
      if (tx.to_account_id && !map[tx.to_account_id]) map[tx.to_account_id] = tx;
    }
    return map;
  }, [transactions]);

  const [bucketFilter, setBucketFilter] = useState<BucketFilter>(lockedBucket || 'all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('All');
  const [search, setSearch] = useState('');

  React.useEffect(() => {
    if (lockedBucket) {
      setSubTab('buckets');
      setCategoryFilter('All');
      setBucketFilter(lockedBucket);
    }
  }, [lockedBucket]);

  React.useEffect(() => {
    if (!categoryFilterReq || lockedBucket || lockedKycOnly) return;
    setSubTab('buckets');
    setBucketFilter('all');
    setCategoryFilter(categoryFilterReq.category);
  }, [categoryFilterReq?.nonce, categoryFilterReq?.category, lockedBucket, lockedKycOnly]);

  React.useEffect(() => {
    if (!bucketFilterReq || lockedBucket || lockedKycOnly) return;
    setSubTab('buckets');
    setCategoryFilter('All');
    setBucketFilter(bucketFilterReq.bucket);
  }, [bucketFilterReq?.nonce, bucketFilterReq?.bucket, lockedBucket, lockedKycOnly]);

  // Multi-Portal Selection & Bulk Update State
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [bulkActionMode, setBulkActionMode] = useState<BulkPortalActionMode>('add');
  const [bulkAmountMode, setBulkAmountMode] = useState<'same' | 'per_portal'>('same');
  const [bulkSameAmount, setBulkSameAmount] = useState('');
  const [bulkSameReplaceSide, setBulkSameReplaceSide] = useState<'Dr.' | 'Cr.' | 'Settled'>('Dr.');
  const [bulkPerPortalAmt, setBulkPerPortalAmt] = useState<Record<string, string>>({});
  const [bulkPerPortalSide, setBulkPerPortalSide] = useState<
    Record<string, 'Dr.' | 'Cr.' | 'Settled'>
  >({});
  const [bulkNote, setBulkNote] = useState('');
  const [bulkDate, setBulkDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [bulkStaff, setBulkStaff] = useState<StaffMember>(staff);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [singleFlipRequest, setSingleFlipRequest] = useState<{
    item: BulkPortalUpdateItem;
    meta: BulkPortalUpdateMeta;
  } | null>(null);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [bulkError, setBulkError] = useState('');

  React.useEffect(() => {
    setBulkStaff(staff);
  }, [staff]);

  const [adjustModal, setAdjustModal] = useState<{
    account: ShopAccount;
    type: 'credit' | 'debit';
  } | null>(null);
  const [adjustAmt, setAdjustAmt] = useState('');
  const [adjustNote, setAdjustNote] = useState('');
  const [adjusting, setAdjusting] = useState(false);

  const [editModal, setEditModal] = useState<ShopAccount | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState('Cash');
  const [editBucket, setEditBucket] = useState<BucketType>('bucket1');
  const [editBalAmount, setEditBalAmount] = useState('');
  const [editBalSide, setEditBalSide] = useState<'Dr.' | 'Cr.' | 'Settled'>('Dr.');
  const [editMobile, setEditMobile] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [mobileEditTarget, setMobileEditTarget] = useState<ShopAccount | null>(null);
  const [dirFeedback, setDirFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const [deleteConfirm, setDeleteConfirm] = useState<ShopAccount | null>(null);
  const [deletingAcc, setDeletingAcc] = useState(false);

  const [newAccOpen, setNewAccOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCat, setNewCat] = useState('Portal');
  const [newBucket, setNewBucket] = useState<BucketType>('bucket1');
  const [newOpening, setNewOpening] = useState('0');
  const [newMobile, setNewMobile] = useState('');
  const [confirmDuplicateCreate, setConfirmDuplicateCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const newAccFormRef = useRef<HTMLFormElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!prefillNewAccount?.name) return;
    setSubTab('buckets');
    setNewName(prefillNewAccount.name);
    setNewCat(prefillNewAccount.category || 'Udhari');
    setNewBucket(prefillNewAccount.bucket || 'bucket2');
    setNewOpening(String(Math.abs(Math.round(prefillNewAccount.opening || 0))));
    setConfirmDuplicateCreate(false);
    setNewAccOpen(true);
    requestAnimationFrame(() => {
      newAccFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }, [prefillNewAccount?.nonce, prefillNewAccount?.name, prefillNewAccount?.category, prefillNewAccount?.bucket, prefillNewAccount?.opening]);

  const safeAccounts = useMemo(
    () =>
      (Array.isArray(accounts) ? accounts : [])
        .filter((a): a is ShopAccount => Boolean(a && a.id))
        .map((a) => ({
          ...a,
          name: String(a.name || a.id || 'Unnamed Account'),
          category: String(a.category || 'Cash'),
          opening: Number.isFinite(Number(a.opening)) ? Number(a.opening) : 0,
          balance: Number.isFinite(Number(a.balance)) ? Number(a.balance) : 0,
        })),
    [accounts]
  );

  const duplicateCandidates = useMemo(() => {
    const trimmed = newName.trim();
    if (!trimmed) return [];
    return findAccountMatchCandidates(trimmed, safeAccounts);
  }, [newName, safeAccounts]);

  const totals = useMemo(() => computeBucketTotals(safeAccounts), [safeAccounts]);

  const catCounts = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      All: safeAccounts.length,
      Cash: 0,
      Portal: 0,
      Bank: 0,
      Udhari: 0,
      'Credit Card': 0,
      'Vyapar Khata': 0,
      'Kharcha Khata': 0,
      'Mal Khata': 0,
    };
    for (const acc of safeAccounts) {
      const specialKind = getSpecialKhataKind(acc);
      if (specialKind === 'vyapar') {
        counts['Vyapar Khata']++;
        continue;
      }
      if (specialKind === 'kharcha') {
        counts['Kharcha Khata']++;
        continue;
      }
      if (specialKind === 'mal') {
        counts['Mal Khata']++;
        continue;
      }
      const base = getBaseCategory(acc.category).toLowerCase();
      if (base.includes('credit card')) counts['Credit Card']++;
      else if (base.includes('bank')) counts.Bank++;
      else if (base.includes('portal')) counts.Portal++;
      else if (base.includes('udhari') || base.includes('kharch')) counts.Udhari++;
      else counts.Cash++;
    }
    return counts;
  }, [safeAccounts]);

  const filteredAccounts = useMemo(() => {
    const q = String(search || '').trim();
    return safeAccounts
      .filter((acc) => {
        const specialKind = getSpecialKhataKind(acc);
        if (bucketFilter === 'vyapar' || bucketFilter === 'kharcha' || bucketFilter === 'mal') {
          if (specialKind !== bucketFilter) return false;
        } else if (bucketFilter === 'bucket1') {
          if (specialKind !== null && specialKind !== 'vyapar') return false;
          if (getAccountBucket(acc) !== 'bucket1') return false;
        } else if (bucketFilter !== 'all') {
          if (specialKind !== null) return false;
          if (getAccountBucket(acc) !== bucketFilter) return false;
        }
        if (categoryFilter !== 'All') {
          if (categoryFilter === 'Vyapar Khata' && specialKind !== 'vyapar') return false;
          if (categoryFilter === 'Kharcha Khata' && specialKind !== 'kharcha') return false;
          if (categoryFilter === 'Mal Khata' && specialKind !== 'mal') return false;

          const base = getBaseCategory(acc.category).toLowerCase();
          if (categoryFilter === 'Credit Card' && (specialKind !== null || !base.includes('credit card'))) return false;
          if (categoryFilter === 'Bank' && (specialKind !== null || !base.includes('bank'))) return false;
          if (categoryFilter === 'Portal' && (specialKind !== null || !base.includes('portal'))) return false;
          if (categoryFilter === 'Udhari' && (specialKind !== null || (!base.includes('udhari') && !base.includes('kharch')))) return false;
          if (
            categoryFilter === 'Cash' &&
            (specialKind !== null ||
              base.includes('credit card') ||
              base.includes('bank') ||
              base.includes('portal') ||
              base.includes('udhari'))
          ) {
            return false;
          }
        }
        if (q && !matchesAccountMultiFieldQuery(acc, q, accountMobiles, walkInCustomers)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => Math.abs(Number(b?.balance || 0)) - Math.abs(Number(a?.balance || 0)));
  }, [safeAccounts, bucketFilter, categoryFilter, search, accountMobiles, walkInCustomers]);

  const portalAccounts = useMemo(
    () => safeAccounts.filter((a) => getBaseCategory(a.category).toLowerCase().includes('portal')),
    [safeAccounts]
  );

  const bucket1CrAccounts = useMemo(
    () =>
      safeAccounts.filter(
        (a) => getAccountBucket(a) === 'bucket1' && Number(a.balance || 0) > 0.01
      ),
    [safeAccounts]
  );

  const selectedAccountsList = useMemo(
    () => safeAccounts.filter((a) => selectedIds[a.id]),
    [safeAccounts, selectedIds]
  );

  const seedPerPortalDefaults = (targetAccounts: ShopAccount[]) => {
    setBulkPerPortalAmt((prev) => {
      const next = { ...prev };
      for (const acc of targetAccounts) {
        if (next[acc.id] === undefined) {
          next[acc.id] = bulkActionMode === 'replace' ? String(getDisplayBalance(acc).absAmount) : '';
        }
      }
      return next;
    });
    setBulkPerPortalSide((prev) => {
      const next = { ...prev };
      for (const acc of targetAccounts) {
        if (!next[acc.id]) {
          next[acc.id] = getDisplayBalance(acc).side;
        }
      }
      return next;
    });
  };

  const toggleSelectAccount = (acc: ShopAccount, checked: boolean) => {
    setSelectedIds((prev) => ({ ...prev, [acc.id]: checked }));
    if (checked) {
      seedPerPortalDefaults([acc]);
    }
  };

  const selectAllVisibleOrPortals = (list: ShopAccount[]) => {
    const next: Record<string, boolean> = {};
    for (const acc of list) next[acc.id] = true;
    setSelectedIds(next);
    seedPerPortalDefaults(list);
  };

  const switchBulkActionMode = (nextMode: BulkPortalActionMode) => {
    setBulkActionMode(nextMode);
    setBulkError('');
    if (nextMode === 'replace') {
      setBulkAmountMode('per_portal');
      setBulkPerPortalAmt((prev) => {
        const next = { ...prev };
        for (const acc of selectedAccountsList) {
          if (!next[acc.id]) {
            next[acc.id] = String(getDisplayBalance(acc).absAmount);
          }
        }
        return next;
      });
      setBulkPerPortalSide((prev) => {
        const next = { ...prev };
        for (const acc of selectedAccountsList) {
          if (!next[acc.id]) {
            next[acc.id] = getDisplayBalance(acc).side;
          }
        }
        return next;
      });
    }
  };

  const bulkPreviewItems = useMemo<BulkPortalUpdateItem[]>(() => {
    return selectedAccountsList.map((acc) => {
      const currentRaw = Number(acc.balance || 0);

      if (bulkActionMode === 'make_dr') {
        const targetRaw = Math.abs(currentRaw) < 0.01 ? 0 : -Math.abs(currentRaw);
        const rawDelta = targetRaw - currentRaw;
        return {
          account: acc,
          currentRaw,
          targetRaw,
          rawDelta,
          changeAmount: Math.abs(rawDelta),
          changeDirectionLabel:
            Math.abs(rawDelta) < 0.01
              ? 'Already Green (Dr.)'
              : `Fix Cr. → Green Dr. (${formatINR(Math.abs(targetRaw))} Asset)`,
        };
      }

      if (bulkActionMode === 'flip_sign') {
        const targetRaw = Math.abs(currentRaw) < 0.01 ? 0 : -currentRaw;
        const rawDelta = targetRaw - currentRaw;
        return {
          account: acc,
          currentRaw,
          targetRaw,
          rawDelta,
          changeAmount: Math.abs(rawDelta),
          changeDirectionLabel:
            Math.abs(rawDelta) < 0.01
              ? '₹0 Settled'
              : currentRaw > 0
              ? `Flip Cr. → Green Dr.`
              : `Flip Dr. → Red Cr.`,
        };
      }

      const rawAmtInput =
        bulkAmountMode === 'same' ? bulkSameAmount : bulkPerPortalAmt[acc.id] ?? '';
      const amt = Math.max(0, Number(rawAmtInput || 0));

      if (bulkActionMode === 'add') {
        const rawDelta = -amt;
        return {
          account: acc,
          currentRaw,
          targetRaw: currentRaw + rawDelta,
          rawDelta,
          changeAmount: amt,
          changeDirectionLabel:
            amt > 0 ? `+${formatINR(amt)} Dr. (Asset +)` : '₹0 (No change)',
        };
      }

      if (bulkActionMode === 'minus') {
        const rawDelta = amt;
        return {
          account: acc,
          currentRaw,
          targetRaw: currentRaw + rawDelta,
          rawDelta,
          changeAmount: amt,
          changeDirectionLabel:
            amt > 0 ? `−${formatINR(amt)} Cr. (Asset −)` : '₹0 (No change)',
        };
      }

      const side =
        bulkAmountMode === 'same'
          ? bulkSameReplaceSide
          : bulkPerPortalSide[acc.id] || getDisplayBalance(acc).side;
      const targetRaw =
        side === 'Settled' || amt < 0.01 ? 0 : side === 'Dr.' ? -amt : amt;
      const rawDelta = targetRaw - currentRaw;
      return {
        account: acc,
        currentRaw,
        targetRaw,
        rawDelta,
        changeAmount: Math.abs(rawDelta),
        changeDirectionLabel:
          Math.abs(rawDelta) < 0.01
            ? '₹0 (No change)'
            : `Diff ${rawDelta < 0 ? '+' : '−'}${formatINR(Math.abs(rawDelta))} ${
                rawDelta < 0 ? 'Dr.' : 'Cr.'
              }`,
      };
    });
  }, [
    selectedAccountsList,
    bulkActionMode,
    bulkAmountMode,
    bulkSameAmount,
    bulkSameReplaceSide,
    bulkPerPortalAmt,
    bulkPerPortalSide,
  ]);

  const bulkMeta = useMemo<BulkPortalUpdateMeta>(
    () => ({
      actionMode: bulkActionMode,
      note: bulkNote.trim(),
      date: bulkDate || new Date().toISOString().slice(0, 10),
      staff: bulkStaff,
    }),
    [bulkActionMode, bulkNote, bulkDate, bulkStaff]
  );

  const openSingleFlipModal = (acc: ShopAccount, mode: 'make_dr' | 'flip_sign') => {
    const currentRaw = Number(acc.balance || 0);
    if (Math.abs(currentRaw) < 0.01) return;
    const targetRaw = mode === 'make_dr' ? -Math.abs(currentRaw) : -currentRaw;
    const rawDelta = targetRaw - currentRaw;
    if (Math.abs(rawDelta) < 0.01) return;

    setBulkError('');
    setSingleFlipRequest({
      item: {
        account: acc,
        currentRaw,
        targetRaw,
        rawDelta,
        changeAmount: Math.abs(rawDelta),
        changeDirectionLabel:
          targetRaw < 0 ? 'Flip Cr. → Green Dr. (Asset)' : 'Flip Dr. → Red Cr.',
      },
      meta: {
        actionMode: mode,
        note: mode === 'make_dr' ? 'Make Green Dr. (Fix Cr. → Dr.)' : 'Flip Dr. ↔ Cr. Sign',
        date: new Date().toISOString().slice(0, 10),
        staff,
      },
    });
  };

  const handleSelectBucket1CrAndFix = () => {
    if (bucket1CrAccounts.length === 0) return;
    const next: Record<string, boolean> = {};
    for (const acc of bucket1CrAccounts) next[acc.id] = true;
    setSelectedIds(next);
    setBulkActionMode('make_dr');
    setBulkNote('Fix Cr. → Green Dr. Asset Sign');
    setBulkError('');
    setSingleFlipRequest(null);
    setBulkConfirmOpen(true);
  };

  const handleOpenBulkConfirm = () => {
    const actionableCount = bulkPreviewItems.filter((i) => Math.abs(i.rawDelta) >= 0.01).length;
    if (selectedAccountsList.length === 0) return;
    if (actionableCount === 0) {
      setBulkError(
        bulkActionMode === 'make_dr'
          ? 'Selected accounts already Green (Dr.) ya ₹0 Settled hain.'
          : bulkActionMode === 'flip_sign'
          ? 'Selected accounts ₹0 Settled hain — sign flip ke liye non-zero account chunein.'
          : 'Kam se kam 1 selected portal mein amount (₹) ya naya balance dalein.'
      );
      return;
    }
    setSingleFlipRequest(null);
    setBulkError('');
    setBulkConfirmOpen(true);
  };

  const handleExecuteBulkUpdate = async () => {
    if (!onBulkUpdateAccounts) return;
    setBulkSaving(true);
    setBulkError('');
    try {
      const targetItems = singleFlipRequest
        ? [singleFlipRequest.item]
        : bulkPreviewItems.filter((i) => Math.abs(i.rawDelta) >= 0.01);
      const targetMeta = singleFlipRequest ? singleFlipRequest.meta : bulkMeta;
      const changes = await onBulkUpdateAccounts(targetItems, targetMeta);
      const summaryText =
        changes && changes.length > 0
          ? changes.map((c) => `${c.accountName}: ${c.beforeLabel} → ${c.afterLabel}`).join(' | ')
          : `Updated ${targetItems.length} account(s) in Supabase.`;
      setDirFeedback({
        type: 'ok',
        msg: `Saved to Supabase: ${summaryText}`,
      });
      if (singleFlipRequest) {
        setSingleFlipRequest(null);
      } else {
        setBulkConfirmOpen(false);
        setSelectedIds({});
        setBulkSameAmount('');
        setBulkPerPortalAmt({});
        setBulkNote('');
      }
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : 'Account update failed');
    } finally {
      setBulkSaving(false);
    }
  };

  const handleConfirmAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustModal) return;
    const amt = Number(adjustAmt);
    if (!amt || amt <= 0) return;
    const targetAcc = adjustModal.account;
    const adjustType = adjustModal.type;
    const cleanNote = adjustNote.trim();
    const specialKind = getSpecialKhataKind(targetAcc);

    setAdjusting(true);
    setDirFeedback(null);
    try {
      const change = await onQuickAdjust(targetAcc, adjustType, amt, cleanNote);
      if (change) {
        setDirFeedback({
          type: 'ok',
          msg: specialKind
            ? `${change.accountName} (${specialKind.toUpperCase()} Khata standalone): ${change.beforeLabel} → ${change.afterLabel} (Main Totals Unchanged)`
            : `Updated ${change.accountName}: ${change.beforeLabel} → ${change.afterLabel}`,
        });
      }
      setAdjustModal(null);
      setAdjustAmt('');
      setAdjustNote('');

      if (specialKind && onRequestMainPush) {
        onRequestMainPush({
          sourceKind: specialKind,
          title: `${specialKind === 'vyapar' ? 'Vyapar Khata' : specialKind === 'kharcha' ? 'Kharcha Khata' : 'Mal Khata'} Entry Saved`,
          subtitle: `Sirf "${targetAcc.name}" khata update hua hai — Main Credit, Debit, Udhari, Assets, Loan par 0 asar.`,
          partyName: targetAcc.name,
          amount: amt,
          suggestedDirection: adjustType === 'credit' ? 'mila' : 'diya',
          date: new Date().toISOString().slice(0, 10),
          note: cleanNote || `${targetAcc.name} (${adjustType})`,
          staff,
          sourceAccount: targetAcc,
        });
      }
    } catch (err) {
      setDirFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Balance adjustment failed',
      });
    } finally {
      setAdjusting(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    if (duplicateCandidates.length > 0 && !confirmDuplicateCreate) {
      return;
    }
    setCreating(true);
    try {
      let effectiveCat = newCat;
      let effectiveBucket = newBucket;
      if (newCat === 'Vyapar Khata') {
        effectiveCat = withSpecialKhataSuffix('Vyapar Khata', 'vyapar');
        effectiveBucket = 'bucket1';
      } else if (newCat === 'Kharcha Khata') {
        effectiveCat = withSpecialKhataSuffix('Kharcha Khata', 'kharcha');
        effectiveBucket = 'bucket2';
      } else if (newCat === 'Mal Khata') {
        effectiveCat = withSpecialKhataSuffix('Mal Khata', 'mal');
        effectiveBucket = 'bucket2';
      }

      const cleanedMobile = newMobile.trim() ? normalizeMobileNumber(newMobile) : '';
      await onCreateAccount(
        newName.trim(),
        effectiveCat,
        effectiveBucket,
        Number(newOpening || 0),
        cleanedMobile || undefined
      );
      setDirFeedback({
        type: 'ok',
        msg: `Created account "${newName.trim()}"${cleanedMobile ? ` (📱 ${cleanedMobile})` : ''} successfully.`,
      });
      setNewName('');
      setNewOpening('0');
      setNewMobile('');
      setConfirmDuplicateCreate(false);
      setNewAccOpen(false);
    } catch (err) {
      setDirFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to create account',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModal || !editName.trim()) return;
    setSavingEdit(true);
    setDirFeedback(null);
    try {
      const parsedBal = Math.abs(Number(editBalAmount || 0));
      const nextRaw =
        editBalSide === 'Settled' || parsedBal < 0.01
          ? 0
          : editBalSide === 'Dr.'
          ? -parsedBal
          : parsedBal;

      let nextCategory: string;
      if (editCategory === 'Vyapar Khata') {
        nextCategory = withSpecialKhataSuffix('Vyapar Khata', 'vyapar');
      } else if (editCategory === 'Kharcha Khata') {
        nextCategory = withSpecialKhataSuffix('Kharcha Khata', 'kharcha');
      } else if (editCategory === 'Mal Khata') {
        nextCategory = withSpecialKhataSuffix('Mal Khata', 'mal');
      } else {
        nextCategory = withBucketSuffix(getBaseCategory(editCategory) || 'Cash', editBucket);
      }

      const change = await onEditAccount(editModal, editName.trim(), nextCategory, nextRaw);
      const prevMobile = resolveAccountEffectiveMobile(editModal, accountMobiles, walkInCustomers);
      const nextMobile = editMobile.trim() ? normalizeMobileNumber(editMobile) : '';
      if (onUpdateAccountMobile && nextMobile !== prevMobile) {
        await onUpdateAccountMobile(
          { ...editModal, name: editName.trim(), category: nextCategory },
          nextMobile
        );
      }
      if (change) {
        setDirFeedback({
          type: 'ok',
          msg: `Updated ${change.accountName}: ${change.beforeLabel} → ${change.afterLabel}`,
        });
      } else {
        setDirFeedback({
          type: 'ok',
          msg: `Updated account details for "${editName.trim()}".`,
        });
      }
      setEditModal(null);
    } catch (err) {
      setDirFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to update account',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirm) return;
    setDeletingAcc(true);
    try {
      await onDeleteAccount(deleteConfirm);
      setDeleteConfirm(null);
    } finally {
      setDeletingAcc(false);
    }
  };

  const renderAccountCard = (acc: ShopAccount) => {
    const visual = getAccountVisualMeta(acc);
    const baseCat = getBaseCategory(acc.category);
    const isSelected = Boolean(selectedIds[acc.id]);
    const effectiveMobile = resolveAccountEffectiveMobile(acc, accountMobiles, walkInCustomers);
    const greenRule = matchesLearnedGreenDebitRule({
      id: acc.id,
      name: acc.name,
      category: acc.category,
      bucket: visual.bucket,
    });

    // FINAL RENDER-LEVEL FORCED COLOR RULES:
    // - Vyapar Khata & Finance/Loan/Dena (bucket3) => GREEN
    // - Udhari (bucket2) & Kharcha Khata => RED
    // - Mal Khata => YELLOW
    // - Shop Assets (bucket1 Dr.) => BLUE
    const cardBorderClass = isSelected
      ? 'border-blue-600 ring-1 ring-blue-600 bg-blue-50/15'
      : visual.specialKind === 'vyapar'
      ? 'border-emerald-300 bg-emerald-50/25 hover:border-emerald-400'
      : visual.specialKind === 'kharcha'
      ? 'border-rose-300 bg-rose-50/25 hover:border-rose-400'
      : visual.specialKind === 'mal'
      ? 'border-amber-300 bg-amber-50/40 hover:border-amber-400'
      : visual.bucket === 'bucket3'
      ? 'border-emerald-300 bg-emerald-50/20 hover:border-emerald-400'
      : visual.bucket === 'bucket2'
      ? 'border-rose-300 bg-rose-50/20 hover:border-rose-400'
      : visual.bucket === 'bucket1' && visual.side === 'Cr.'
      ? 'border-rose-200 hover:border-rose-300'
      : 'border-blue-200 hover:border-blue-300';

    return (
      <div
        key={acc.id}
        className={`flex flex-col justify-between rounded-2xl border bg-white p-4 transition-colors ${cardBorderClass}`}
      >
        <div>
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <input
                type="checkbox"
                checked={isSelected}
                onChange={(e) => toggleSelectAccount(acc, e.target.checked)}
                aria-label={`Select ${acc.name} for bulk update`}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-700 cursor-pointer shrink-0"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h4
                    className={`text-sm font-bold leading-snug truncate ${
                      visual.specialKind === 'vyapar' || visual.bucket === 'bucket3'
                        ? 'text-emerald-900'
                        : visual.specialKind === 'kharcha' || visual.bucket === 'bucket2'
                        ? 'text-rose-900'
                        : visual.specialKind === 'mal'
                        ? 'text-amber-950'
                        : 'text-slate-900'
                    }`}
                  >
                    {acc.name}
                  </h4>
                  <span
                    className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${visual.badgeClass}`}
                  >
                    {visual.badgeText}
                  </span>
                  {visual.specialKind === 'vyapar' ? (
                    <span className="rounded-md border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 whitespace-nowrap">
                      Under 24×7 Assets
                    </span>
                  ) : visual.specialKind ? (
                    <span className="rounded-md border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-700 whitespace-nowrap">
                      Non-Intrusive
                    </span>
                  ) : null}
                  {greenRule.matched && visual.bucket === 'bucket1' && !visual.specialKind && (
                    <span
                      title={greenRule.reason || 'Learned Auto Green Debit Rule'}
                      className="inline-flex items-center gap-0.5 rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700"
                    >
                      <Sparkles className="h-2.5 w-2.5" />
                      Auto Dr.
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {baseCat} · ID: {acc.id}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                      effectiveMobile
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 font-mono'
                        : 'border-slate-200 bg-slate-50 text-slate-500'
                    }`}
                  >
                    <Phone className="h-3 w-3" />
                    {effectiveMobile ? `📱 ${effectiveMobile}` : 'No Mobile'}
                  </span>
                  {onUpdateAccountMobile && (
                    <button
                      type="button"
                      onClick={() => setMobileEditTarget(acc)}
                      className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-800 hover:bg-blue-100"
                      title="Edit or update mobile number with confirmation"
                    >
                      <Pencil className="h-2.5 w-2.5" />
                      {effectiveMobile ? 'Edit / Update Mobile' : '+ Add Mobile'}
                    </button>
                  )}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onOpenPassbook(acc)}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50"
              >
                <BookOpen className="h-3.5 w-3.5" />
                Ledger
              </button>
              <button
                type="button"
                onClick={() => {
                  const d = getDisplayBalance(acc);
                  const sk = getSpecialKhataKind(acc);
                  setEditModal(acc);
                  setEditName(acc.name);
                  setEditCategory(
                    sk === 'vyapar'
                      ? 'Vyapar Khata'
                      : sk === 'kharcha'
                      ? 'Kharcha Khata'
                      : sk === 'mal'
                      ? 'Mal Khata'
                      : getBaseCategory(acc.category)
                  );
                  setEditBucket(d.bucket);
                  setEditBalAmount(String(d.absAmount));
                  setEditBalSide(d.side);
                  setEditMobile(effectiveMobile);
                }}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                title="Edit Account & Balance"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </button>
              <button
                type="button"
                onClick={() => setDeleteConfirm(acc)}
                className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200"
                title="Delete Account"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className={`font-mono text-2xl font-bold tabular-nums ${visual.textClass}`}>
              {formatINR(visual.absAmount)}
            </span>
            <div className="flex items-center gap-1.5">
              {Math.abs(visual.raw) >= 0.01 && onBulkUpdateAccounts && !visual.specialKind && (
                <button
                  type="button"
                  onClick={() =>
                    openSingleFlipModal(
                      acc,
                      visual.bucket === 'bucket1' && visual.side === 'Cr.' ? 'make_dr' : 'flip_sign'
                    )
                  }
                  title={
                    visual.bucket === 'bucket1' && visual.side === 'Cr.'
                      ? 'Convert Cr. (Red) to Asset Dr. (Blue) & Learn Rule'
                      : 'Flip balance sign (Dr. ↔ Cr.)'
                  }
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-bold transition-colors ${
                    visual.bucket === 'bucket1' && visual.side === 'Cr.'
                      ? 'border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <ArrowLeftRight className="h-3 w-3" />
                  {visual.bucket === 'bucket1' && visual.side === 'Cr.'
                    ? 'Make Green Debit (Dr.)'
                    : 'Flip Dr.↔Cr.'}
                </button>
              )}
              <span className={`font-mono text-xs font-bold ${visual.textClass}`}>{visual.side}</span>
            </div>
          </div>
        </div>

        <div className="mt-4 space-y-2.5 pt-3 border-t border-slate-100">
          {visual.specialKind && onRequestMainPush && (
            <button
              type="button"
              onClick={() =>
                onRequestMainPush({
                  sourceKind: visual.specialKind!,
                  title: `${acc.name} (${visual.specialKind!.toUpperCase()} Khata)`,
                  subtitle: `Current standalone balance: ${formatRawBalance(visual.raw)} · Main totals par 0 automatic asar.`,
                  partyName: acc.name,
                  amount: visual.absAmount,
                  suggestedDirection: visual.side === 'Cr.' ? 'mila' : 'diya',
                  date: new Date().toISOString().slice(0, 10),
                  note: `${acc.name} Push`,
                  staff,
                  sourceAccount: acc,
                })
              }
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-900 hover:bg-indigo-100 transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                <ArrowUpRight className="h-3.5 w-3.5" />
                Main Hisab Me Add / Push Karein?
              </span>
              <span className="text-[11px] font-semibold">Popup Open</span>
            </button>
          )}

          {!visual.specialKind && visual.bucket === 'bucket1' && visual.side === 'Cr.' && onBulkUpdateAccounts && (
            <button
              type="button"
              onClick={() => openSingleFlipModal(acc, 'make_dr')}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-blue-300 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-900 hover:bg-blue-100 transition-colors"
            >
              <span>🔵 Make Green Debit (Dr.) — Fix Cr. → Asset Dr.</span>
              <span className="font-mono text-[11px] text-blue-800">
                {formatINR(visual.absAmount)} Dr.
              </span>
            </button>
          )}

          {/* 3-Bucket Switcher + Universal Swipe / Convert Type Button */}
          {!visual.specialKind && (
            <div className="flex items-center justify-between gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'bucket1' as const, label: '🔵 Asset' },
                  { id: 'bucket2' as const, label: '🔴 Udhari' },
                  { id: 'bucket3' as const, label: '🟢 Loan/Dena' },
                ] as const
              ).map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => visual.bucket !== b.id && onSwitchBucket(acc, b.id)}
                  className={`flex-1 rounded-md py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    visual.bucket === b.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>
          )}

          {onOpenSwipeConvert && (
            <button
              type="button"
              onClick={() =>
                onOpenSwipeConvert({
                  accounts: [acc],
                  initialMode: 'convert_type',
                })
              }
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-900 transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                <ArrowLeftRight className="h-3.5 w-3.5 text-blue-700" />
                ↔ Swipe Type / Move Amount
              </span>
              <span className="text-[10px] font-semibold text-slate-500">
                Financer ↔ Udhari ↔ Asset
              </span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                const suggestion =
                  !visual.specialKind && visual.bucket === 'bucket1' && visual.side === 'Cr.'
                    ? resolveAmbiguousCreditOrDebitSuggestion(acc, 'credit')
                    : null;
                setAdjustModal({
                  account: acc,
                  type: suggestion?.learnedMatch.matched ? suggestion.defaultChoice : 'credit',
                });
                setAdjustAmt('');
                setAdjustNote('');
              }}
              className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <Plus className="h-3.5 w-3.5" />
              Add (Credit)
            </button>
            <button
              type="button"
              onClick={() => {
                setAdjustModal({ account: acc, type: 'debit' });
                setAdjustAmt('');
                setAdjustNote('');
              }}
              className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-blue-200 bg-blue-50/70 px-2.5 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
            >
              <Minus className="h-3.5 w-3.5" />
              {visual.bucket === 'bucket1' && !visual.specialKind ? 'Plus Dr. (Debit)' : 'Minus (Debit)'}
            </button>
          </div>

          {onRequestTxAction && latestTxByAccountId[acc.id] && (() => {
            const latestTx = latestTxByAccountId[acc.id];
            return (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px]">
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-amber-950 truncate">
                    Last: {formatINR(latestTx.amount)} · {latestTx.note || latestTx.source}
                  </div>
                  <div className="text-[10px] text-amber-800">
                    {new Date(latestTx.created_at).toLocaleString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    · {latestTx.staff}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onRequestTxAction('undo', [latestTx])}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-amber-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-800 whitespace-nowrap shrink-0"
                  title="Undo latest entry for this account with confirmation"
                >
                  <Undo2 className="h-3 w-3" />
                  ↩️ Undo Entry
                </button>
              </div>
            );
          })()}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Focused Single-Bucket Card OR Full 4 Summary Cards + Special Khatas Strip */}
      {!lockedKycOnly && !lockedBucket && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
            <div className="rounded-2xl border border-blue-200 bg-blue-50/25 p-3 sm:p-4">
              <p className="text-[11px] sm:text-xs font-semibold text-blue-800 truncate">🔵 24×7 Apne Assets</p>
              <div className="mt-1 sm:mt-1.5 font-mono text-lg sm:text-xl font-bold text-blue-700 tabular-nums truncate">
                +{formatINR(totals.bucket1Assets)} <span className="text-xs">Dr.</span>
              </div>
              <p className="mt-1 text-[11px] sm:text-xs text-slate-500">
                {totals.b1Count} accounts
                {totals.bucket1CrCount > 0 && (
                  <span className="text-rose-700 font-semibold">
                    {' '}· {totals.bucket1CrCount} Cr. (-{formatINR(totals.bucket1CrTotal)})
                  </span>
                )}
              </p>
            </div>

            <div className="rounded-2xl border border-rose-300 bg-rose-50/35 p-3 sm:p-4">
              <p className="text-[11px] sm:text-xs font-semibold text-rose-800 truncate">🔴 Udhari (Market)</p>
              <div className="mt-1 sm:mt-1.5 font-mono text-lg sm:text-xl font-bold text-rose-700 tabular-nums truncate">
                {formatINR(Math.abs(totals.bucket2Udhari))}{' '}
                <span className="text-xs">
                  {Math.abs(totals.bucket2Udhari) < 0.01
                    ? 'Settled'
                    : totals.bucket2Udhari > 0
                    ? 'Dr.'
                    : 'Cr. (Jama)'}
                </span>
              </div>
              <p className="mt-1 text-[11px] sm:text-xs text-rose-700/80">{totals.b2Count} accounts</p>
            </div>

            <div className="rounded-2xl border border-emerald-300 bg-emerald-50/35 p-3 sm:p-4">
              <p className="text-[11px] sm:text-xs font-semibold text-emerald-800 truncate">🟢 Finance &amp; Loans (Dena)</p>
              <div className="mt-1 sm:mt-1.5 font-mono text-lg sm:text-xl font-bold text-emerald-700 tabular-nums truncate">
                {formatINR(totals.bucket3Liabilities)} <span className="text-xs">Cr.</span>
              </div>
              <p className="mt-1 text-[11px] sm:text-xs text-emerald-700/80">{totals.b3Count} accounts</p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
              <p className="text-[11px] sm:text-xs font-semibold text-blue-800 truncate">⚖️ Net Shuddh Hisab</p>
              <div
                className={`mt-1 sm:mt-1.5 font-mono text-lg sm:text-xl font-bold tabular-nums truncate ${
                  totals.netShuddhHisab >= 0 ? 'text-blue-700' : 'text-rose-700'
                }`}
              >
                {formatINR(totals.netShuddhHisab)}
              </div>
              <p className="mt-1 text-[11px] sm:text-xs text-slate-500">Assets + Udhari − Dena</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => {
                setBucketFilter('vyapar');
                setCategoryFilter('All');
              }}
              className="rounded-xl border border-emerald-300 bg-emerald-50/50 px-4 py-3 text-left transition hover:bg-emerald-50"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-800">🟢 Vyapar Khata (Green)</span>
                <span className="text-[10px] font-bold text-emerald-700">{totals.vyaparCount} khatas</span>
              </div>
              <p className="mt-1 font-mono text-lg font-extrabold text-emerald-700 tabular-nums">
                {formatINR(Math.abs(totals.vyaparKhataTotal))}
              </p>
              <p className="text-[10px] font-semibold text-emerald-800/80">
                Included in 24×7 Apne Assets · Auto-Commission Ready
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setBucketFilter('kharcha');
                setCategoryFilter('All');
              }}
              className="rounded-xl border border-rose-300 bg-rose-50/50 px-4 py-3 text-left transition hover:bg-rose-50"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-rose-800">🔴 Kharcha Khata (Red)</span>
                <span className="text-[10px] font-bold text-rose-700">{totals.kharchaCount} khatas</span>
              </div>
              <p className="mt-1 font-mono text-lg font-extrabold text-rose-700 tabular-nums">
                {formatINR(totals.kharchaKhataTotal)}
              </p>
              <p className="text-[10px] font-semibold text-rose-800/80">
                Non-Intrusive · Main Credit/Debit/Totals par 0 asar
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setBucketFilter('mal');
                setCategoryFilter('All');
              }}
              className="rounded-xl border border-amber-300 bg-amber-50/60 px-4 py-3 text-left transition hover:bg-amber-50"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-900">🟡 Mal Khata (Yellow)</span>
                <span className="text-[10px] font-bold text-amber-800">{totals.malCount} khatas</span>
              </div>
              <p className="mt-1 font-mono text-lg font-extrabold text-amber-800 tabular-nums">
                {formatINR(totals.malKhataTotal)}
              </p>
              <p className="text-[10px] font-semibold text-amber-900/80">
                Non-Intrusive · Main Credit/Debit/Totals par 0 asar
              </p>
            </button>
          </div>
        </>
      )}

      {lockedBucket === 'bucket1' && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50/35 p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-blue-800">🔵 24×7 Apne Assets ({totals.b1Count} Accounts)</p>
            <div className="mt-1 font-mono text-2xl font-extrabold text-blue-700 tabular-nums">
              +{formatINR(totals.bucket1Assets)} <span className="text-sm">Dr.</span>
            </div>
          </div>
          <div className="text-xs text-slate-600 font-mono">
            Cash {formatINR(totals.cashTotal)} · Banks {formatINR(totals.bankTotal)} · Portals {formatINR(totals.portalTotal)}
          </div>
        </div>
      )}

      {lockedBucket === 'bucket2' && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50/35 p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-rose-800">🔴 Udhari (Market — {totals.b2Count} Accounts)</p>
            <div className="mt-1 font-mono text-2xl font-extrabold text-rose-700 tabular-nums">
              {formatINR(Math.abs(totals.bucket2Udhari))}{' '}
              <span className="text-sm">{totals.bucket2Udhari >= 0 ? 'Dr.' : 'Cr. (Jama)'}</span>
            </div>
          </div>
          <div className="text-xs text-rose-800">Customer Len-Den (Red)</div>
        </div>
      )}

      {lockedBucket === 'bucket3' && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50/35 p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-emerald-800">🟢 Finance &amp; Loans / Dena ({totals.b3Count} Accounts)</p>
            <div className="mt-1 font-mono text-2xl font-extrabold text-emerald-700 tabular-nums">
              {formatINR(totals.bucket3Liabilities)} <span className="text-sm">Cr.</span>
            </div>
          </div>
          <div className="text-xs text-emerald-800 font-mono">
            Cards {formatINR(totals.cardsTotal)} · Loans {formatINR(totals.loansTotal)}
          </div>
        </div>
      )}

      {dirFeedback && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold ${
            dirFeedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{dirFeedback.msg}</span>
          <button
            type="button"
            onClick={() => setDirFeedback(null)}
            className="text-slate-500 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Sub-navigation, Bucket Filter Pills, Category Chips & Search */}
      {!lockedKycOnly && (
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center justify-between gap-2.5 sm:gap-3">
          {!lockedBucket ? (
          <div className="grid grid-cols-2 sm:flex items-center gap-1 rounded-xl bg-slate-100 p-1 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setSubTab('buckets')}
              className={`min-h-[38px] rounded-lg px-2.5 sm:px-4 py-1.5 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap truncate ${
                subTab === 'buckets' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Accounts &amp; 3-Buckets ({accounts.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('kyc')}
              className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 sm:px-4 py-1.5 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap truncate ${
                subTab === 'kyc' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Users className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Customer Len-Den &amp; KYC ({walkInCustomers.length})</span>
            </button>
          </div>
          ) : (
            <div className="text-sm font-extrabold text-slate-900">
              {lockedBucket === 'bucket1'
                ? '🔵 24×7 Assets Accounts'
                : lockedBucket === 'bucket2'
                ? '🔴 Udhari (Market) Accounts'
                : '🟢 Finance & Loans / Dena Accounts'}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full lg:w-auto">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                searchInputRef.current?.focus();
              }}
              className="flex flex-wrap items-center gap-2 w-full sm:w-auto"
            >
              <span className="hidden sm:inline text-xs font-extrabold text-slate-800 whitespace-nowrap">
                Search Accounts
              </span>
              <div className="relative flex-1 sm:flex-initial min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Name, mobile (+91), or type..."
                  aria-label="Search Accounts by Name, Mobile Number, or Account Type"
                  className="h-10 w-full sm:w-64 rounded-xl border border-slate-300 pl-9 pr-8 text-sm focus:border-blue-600 focus:outline-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Clear search"
                    title="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Search className="h-3.5 w-3.5" />
                Search
              </button>
              {subTab === 'buckets' && !lockedBucket && (
                <select
                  aria-label="Filter by Account Type"
                  value={
                    categoryFilter !== 'All'
                      ? `cat:${categoryFilter}`
                      : bucketFilter !== 'all'
                      ? `bucket:${bucketFilter}`
                      : 'all'
                  }
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === 'all') {
                      setBucketFilter('all');
                      setCategoryFilter('All');
                    } else if (v.startsWith('bucket:')) {
                      setCategoryFilter('All');
                      setBucketFilter(v.slice(7) as BucketFilter);
                    } else if (v.startsWith('cat:')) {
                      setBucketFilter('all');
                      setCategoryFilter(v.slice(4) as CategoryFilter);
                    }
                  }}
                  className="h-10 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
                >
                  <option value="all">All Types ({accounts.length})</option>
                  <option value="bucket:bucket1">🔵 Assets ({totals.b1Count})</option>
                  <option value="cat:Cash">Cash ({catCounts.Cash})</option>
                  <option value="cat:Bank">Bank ({catCounts.Bank})</option>
                  <option value="cat:Portal">Portal ({catCounts.Portal})</option>
                  <option value="bucket:bucket2">🔴 Udhari / Customer ({totals.b2Count})</option>
                  <option value="bucket:bucket3">🟢 Finance / Loan / Dena ({totals.b3Count})</option>
                  <option value="cat:Credit Card">🟢 Credit Card ({catCounts['Credit Card']})</option>
                  <option value="bucket:vyapar">🟢 Vyapar Khata ({totals.vyaparCount})</option>
                  <option value="bucket:kharcha">🔴 Kharcha Khata ({totals.kharchaCount})</option>
                  <option value="bucket:mal">🟡 Mal Khata ({totals.malCount})</option>
                </select>
              )}
            </form>

            <button
              type="button"
              onClick={() => setNewAccOpen(!newAccOpen)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              <PlusCircle className="h-4 w-4" />
              New Khata / Account
            </button>
          </div>
        </div>

        {subTab === 'buckets' && (
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-600">
                Showing <span className="font-bold text-slate-900">{filteredAccounts.length}</span> of{' '}
                <span className="font-bold text-slate-900">{safeAccounts.length}</span> accounts
                {search.trim() ? ` matching "${search.trim()}"` : ''}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {(search.trim() || (!lockedBucket && bucketFilter !== 'all') || categoryFilter !== 'All') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setBucketFilter(lockedBucket || 'all');
                      setCategoryFilter('All');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <X className="h-3 w-3" />
                    Reset Filters
                  </button>
                )}
                {onOpenBalanceHistory && (
                  <button
                    type="button"
                    onClick={() => onOpenBalanceHistory(null)}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-blue-800 hover:bg-blue-100"
                    title="View date-wise & time-wise balance checkpoints and restore earlier balances"
                  >
                    <History className="h-3 w-3" />
                    Balance History (Date &amp; Time)
                  </button>
                )}
                {onForceReload && (
                  <button
                    type="button"
                    disabled={loadingAccounts}
                    onClick={() => onForceReload()}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingAccounts ? 'animate-spin' : ''}`} />
                    {loadingAccounts ? 'Reloading...' : 'Force Reload'}
                  </button>
                )}
              </div>
            </div>
            {/* Bucket Filter Pills (hidden when locked to a single bucket from Left Menu) */}
            {!lockedBucket && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 sm:flex-wrap">
              {(
                [
                  { id: 'all' as const, label: `All Accounts (${safeAccounts.length} total)` },
                  { id: 'bucket1' as const, label: `🔵 24×7 Assets (${totals.b1Count})` },
                  { id: 'bucket2' as const, label: `🔴 Udhari (${totals.b2Count})` },
                  { id: 'bucket3' as const, label: `🟢 Finance & Dena (${totals.b3Count})` },
                  { id: 'vyapar' as const, label: `🟢 Vyapar Khata (${totals.vyaparCount})` },
                  { id: 'kharcha' as const, label: `🔴 Kharcha Khata (${totals.kharchaCount})` },
                  { id: 'mal' as const, label: `🟡 Mal Khata (${totals.malCount})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setBucketFilter(f.id);
                    setCategoryFilter('All');
                  }}
                  className={`min-h-[34px] rounded-xl border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                    bucketFilter === f.id
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            )}

            {/* Category Chips + Multi-Portal Selection Quick Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {!lockedBucket && (
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'All' as const, label: `All ${catCounts.All}` },
                    { id: 'Cash' as const, label: `Cash ${catCounts.Cash}` },
                    { id: 'Portal' as const, label: `Portal ${catCounts.Portal}` },
                    { id: 'Bank' as const, label: `Bank ${catCounts.Bank}` },
                    { id: 'Udhari' as const, label: `Udhari ${catCounts.Udhari}` },
                    { id: 'Credit Card' as const, label: `Finance/Card ${catCounts['Credit Card']}` },
                    { id: 'Vyapar Khata' as const, label: `🟢 Vyapar ${catCounts['Vyapar Khata']}` },
                    { id: 'Kharcha Khata' as const, label: `🔴 Kharcha ${catCounts['Kharcha Khata']}` },
                    { id: 'Mal Khata' as const, label: `🟡 Mal ${catCounts['Mal Khata']}` },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setCategoryFilter(c.id);
                      setBucketFilter('all');
                    }}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      categoryFilter === c.id
                        ? 'border-blue-600 bg-blue-50 text-blue-800 font-semibold'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              )}

              <div className="flex flex-wrap items-center gap-1.5">
                {bucket1CrAccounts.length > 0 && onBulkUpdateAccounts && (!lockedBucket || lockedBucket === 'bucket1') && (
                  <button
                    type="button"
                    onClick={handleSelectBucket1CrAndFix}
                    className="rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-800 hover:bg-blue-100 whitespace-nowrap"
                  >
                    🔵 Fix {bucket1CrAccounts.length} Cr. Assets → Make Green Debit (Dr.)
                  </button>
                )}
                {portalAccounts.length > 0 && (!lockedBucket || lockedBucket === 'bucket1') && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!lockedBucket) setCategoryFilter('Portal');
                      selectAllVisibleOrPortals(portalAccounts);
                    }}
                    className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 whitespace-nowrap"
                  >
                    ☑ Select All Portals ({portalAccounts.length})
                  </button>
                )}
                {filteredAccounts.length > 0 && categoryFilter !== 'Portal' && (
                  <button
                    type="button"
                    onClick={() => selectAllVisibleOrPortals(filteredAccounts)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    Select Visible ({filteredAccounts.length})
                  </button>
                )}
                {selectedAccountsList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedIds({})}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap"
                  >
                    Clear ({selectedAccountsList.length})
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
      )}

      {/* Actionable Multi-Account & Portal Bulk Update / Swipe Bar */}
      {subTab === 'buckets' && selectedAccountsList.length > 0 && (
        <section className="rounded-2xl border-2 border-blue-600 bg-white p-4 sm:p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Multi-Account &amp; Portal Update Bar ({selectedAccountsList.length} Selected)
              </h3>
              <p className="text-xs text-slate-600">
                Bulk update balances OR swipe/convert types in Supabase (`shop_accounts` + `shop_transactions`) with &quot;क्या यह सही है?&quot; confirmation
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onOpenSwipeConvert && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenSwipeConvert({
                      accounts: selectedAccountsList,
                      initialMode: selectedAccountsList.length > 1 ? 'convert_type' : 'swipe_amount',
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-800 whitespace-nowrap"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  ↔ Swipe / Convert Type ({selectedAccountsList.length})
                </button>
              )}
              {portalAccounts.length > 0 && (
                <button
                  type="button"
                  onClick={() => selectAllVisibleOrPortals(portalAccounts)}
                  className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 whitespace-nowrap"
                >
                  Select All Portals ({portalAccounts.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedIds({})}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                Clear Selection
              </button>
            </div>
          </div>

          {/* Selected Portal Badges */}
          <div className="flex flex-wrap items-center gap-1.5">
            {selectedAccountsList.map((acc) => {
              const v = getAccountVisualMeta(acc);
              return (
                <span
                  key={acc.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800"
                >
                  <span>{acc.name}</span>
                  <span className={`font-mono ${v.textClass}`}>{formatRawBalance(v.raw)}</span>
                  <button
                    type="button"
                    onClick={() => toggleSelectAccount(acc, false)}
                    className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-800"
                    title={`Remove ${acc.name}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              );
            })}
          </div>

          {/* Action Mode + Amount Mode Selectors */}
          <div className="space-y-3 text-xs">
            <div className="space-y-1.5">
              <label className="block font-bold text-slate-700">1. Action Mode:</label>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1.5">
                <button
                  type="button"
                  onClick={() => switchBulkActionMode('add')}
                  className={`min-h-[42px] rounded-xl border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                    bulkActionMode === 'add'
                      ? 'border-blue-700 bg-blue-700 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Debit / Add (+Asset Dr.)
                  <span className="block text-[10px] font-normal opacity-90">Blue Asset Increase</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchBulkActionMode('minus')}
                  className={`min-h-[42px] rounded-xl border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                    bulkActionMode === 'minus'
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Credit / Minus (-Asset)
                  <span className="block text-[10px] font-normal opacity-90">Cr. Balance / Payout</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchBulkActionMode('replace')}
                  className={`min-h-[42px] rounded-xl border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                    bulkActionMode === 'replace'
                      ? 'border-blue-700 bg-blue-700 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Set / Replace Exact
                  <span className="block text-[10px] font-normal opacity-90">Auto Diff per Portal</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchBulkActionMode('make_dr')}
                  className={`min-h-[42px] rounded-xl border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                    bulkActionMode === 'make_dr'
                      ? 'border-blue-700 bg-blue-700 text-white'
                      : 'border-blue-200 bg-blue-50 text-blue-900 hover:bg-blue-100'
                  }`}
                >
                  🔵 Make Green Debit (Dr.)
                  <span className="block text-[10px] font-normal opacity-90">Fix Cr. → Positive Dr.</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchBulkActionMode('flip_sign')}
                  className={`min-h-[42px] rounded-xl border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                    bulkActionMode === 'flip_sign'
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  ⇄ Flip Dr. ↔ Cr.
                  <span className="block text-[10px] font-normal opacity-90">Reverse Sign</span>
                </button>
              </div>
            </div>

            {bulkActionMode !== 'make_dr' && bulkActionMode !== 'flip_sign' && (
              <div className="space-y-1.5">
                <label className="block font-bold text-slate-700">2. Amount Input Mode:</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setBulkAmountMode('same')}
                    className={`min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                      bulkAmountMode === 'same'
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Single Amount for All Portals
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBulkAmountMode('per_portal');
                      seedPerPortalDefaults(selectedAccountsList);
                    }}
                    className={`min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                      bulkAmountMode === 'per_portal'
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Per-Portal Exact Amounts ({selectedAccountsList.length})
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Single Amount vs Per-Portal Amount Rows vs Instant Sign-Fix Preview */}
          {bulkActionMode === 'make_dr' || bulkActionMode === 'flip_sign' ? (
            <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3 space-y-2">
              <div className="text-xs font-bold text-blue-950">
                {bulkActionMode === 'make_dr'
                  ? 'Sign Fix Preview: Convert selected Cr. balances into Blue Dr. Assets (Learned Green Debit Rule)'
                  : 'Sign Flip Preview: Reverse Dr. ↔ Cr. for selected accounts'}
              </div>
              <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white overflow-hidden">
                {bulkPreviewItems.map((item) => {
                  const curV = getAccountVisualMeta(item.account);
                  const nextV = getAccountVisualMeta({ ...item.account, balance: item.targetRaw });
                  return (
                    <div
                      key={item.account.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-xs"
                    >
                      <span className="font-bold text-slate-900">{item.account.name}</span>
                      <div className="flex items-center gap-2 font-mono tabular-nums">
                        <span className={curV.textClass}>{formatRawBalance(item.currentRaw)}</span>
                        <span className="text-slate-400">→</span>
                        <span className={`font-bold ${nextV.textClass}`}>
                          {formatRawBalance(item.targetRaw)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : bulkAmountMode === 'same' ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  {bulkActionMode === 'replace'
                    ? 'Exact New Balance (₹) for Each Selected Portal'
                    : 'Amount (₹) Applied to Each Selected Portal'}
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={bulkActionMode === 'replace' && bulkSameReplaceSide === 'Settled' ? '0' : bulkSameAmount}
                  onChange={(e) => {
                    const v = e.target.value;
                    setBulkSameAmount(v);
                    setBulkError('');
                    if (bulkActionMode === 'replace') {
                      if (Number(v || 0) === 0) setBulkSameReplaceSide('Settled');
                      else if (bulkSameReplaceSide === 'Settled') setBulkSameReplaceSide('Dr.');
                    }
                  }}
                  placeholder="Enter ₹ amount (e.g. 5000)"
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-base font-bold text-slate-900"
                />
              </div>

              {bulkActionMode === 'replace' ? (
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    Target Balance Sign
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['Dr.', 'Cr.', 'Settled'] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => {
                          setBulkSameReplaceSide(s);
                          if (s === 'Settled') setBulkSameAmount('0');
                        }}
                        className={`h-11 rounded-xl border text-xs font-bold transition-colors ${
                          bulkSameReplaceSide === s
                            ? s === 'Dr.'
                              ? 'border-blue-700 bg-blue-700 text-white'
                              : s === 'Cr.'
                              ? 'border-rose-700 bg-rose-700 text-white'
                              : 'border-slate-800 bg-slate-800 text-white'
                            : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        {s === 'Settled' ? '₹0 Settled' : s}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700">
                  Total across {selectedAccountsList.length} portals:{' '}
                  <strong className="font-mono text-sm">
                    {formatINR(Number(bulkSameAmount || 0) * selectedAccountsList.length)}
                  </strong>{' '}
                  ({bulkActionMode === 'add' ? 'Dr. Asset +' : 'Cr. Asset −'})
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
              <div className="text-xs font-bold text-slate-700">
                Enter Exact {bulkActionMode === 'replace' ? 'Target Balance' : 'Amount'} per Portal:
              </div>
              <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white overflow-hidden">
                {bulkPreviewItems.map((item) => {
                  const acc = item.account;
                  const curVisual = getAccountVisualMeta(acc);
                  const nextVisual = getAccountVisualMeta({ ...acc, balance: item.targetRaw });
                  const sideVal = bulkPerPortalSide[acc.id] || getDisplayBalance(acc).side;
                  const amtVal =
                    bulkActionMode === 'replace' && sideVal === 'Settled'
                      ? '0'
                      : bulkPerPortalAmt[acc.id] ?? '';

                  return (
                    <div
                      key={acc.id}
                      className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center px-3.5 py-2.5 text-xs"
                    >
                      <div className="md:col-span-4 min-w-0">
                        <div className="font-bold text-slate-900 truncate">{acc.name}</div>
                        <div className={`font-mono text-[11px] font-semibold ${curVisual.textClass}`}>
                          Current: {formatRawBalance(item.currentRaw)}
                        </div>
                      </div>

                      <div className="md:col-span-4 flex items-center gap-1.5">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={amtVal}
                          onChange={(e) => {
                            const v = e.target.value;
                            setBulkPerPortalAmt((prev) => ({ ...prev, [acc.id]: v }));
                            setBulkError('');
                            if (bulkActionMode === 'replace') {
                              if (Number(v || 0) === 0) {
                                setBulkPerPortalSide((prev) => ({ ...prev, [acc.id]: 'Settled' }));
                              } else if (sideVal === 'Settled') {
                                setBulkPerPortalSide((prev) => ({ ...prev, [acc.id]: 'Dr.' }));
                              }
                            }
                          }}
                          placeholder="₹ Amount"
                          className="h-9 flex-1 min-w-0 rounded-lg border border-slate-300 px-2.5 font-mono text-sm font-bold text-slate-900"
                        />

                        {bulkActionMode === 'replace' && (
                          <div className="flex items-center gap-0.5 shrink-0">
                            {(['Dr.', 'Cr.', 'Settled'] as const).map((s) => (
                              <button
                                key={s}
                                type="button"
                                onClick={() => {
                                  setBulkPerPortalSide((prev) => ({ ...prev, [acc.id]: s }));
                                  if (s === 'Settled') {
                                    setBulkPerPortalAmt((prev) => ({ ...prev, [acc.id]: '0' }));
                                  }
                                }}
                                className={`h-9 rounded-md border px-2 text-[11px] font-bold ${
                                  sideVal === s
                                    ? s === 'Dr.'
                                      ? getAccountBucket(acc) === 'bucket2'
                                        ? 'border-rose-700 bg-rose-700 text-white'
                                        : 'border-blue-700 bg-blue-700 text-white'
                                      : s === 'Cr.'
                                      ? getAccountBucket(acc) === 'bucket2'
                                        ? 'border-emerald-700 bg-emerald-700 text-white'
                                        : 'border-rose-700 bg-rose-700 text-white'
                                      : 'border-slate-800 bg-slate-800 text-white'
                                    : 'border-slate-200 bg-slate-50 text-slate-700'
                                }`}
                              >
                                {s === 'Settled' ? '₹0' : s}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="md:col-span-4 text-right font-mono tabular-nums">
                        <div className="text-[11px] text-slate-500">{item.changeDirectionLabel}</div>
                        <div className={`text-xs font-bold ${nextVisual.textClass}`}>
                          New: {formatRawBalance(item.targetRaw)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Note / Purpose, Date, Staff & Apply CTA */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end text-xs">
            <div className="sm:col-span-5">
              <label className="mb-1 block font-semibold text-slate-700">Note / Purpose</label>
              <input
                type="text"
                value={bulkNote}
                onChange={(e) => setBulkNote(e.target.value)}
                placeholder="e.g. Portal Closing Settlement / Wallet Top-up"
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block font-semibold text-slate-700">Date</label>
              <input
                type="date"
                value={bulkDate}
                onChange={(e) => setBulkDate(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-2.5 font-mono text-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block font-semibold text-slate-700">Staff</label>
              <select
                value={bulkStaff}
                onChange={(e) => setBulkStaff(e.target.value as StaffMember)}
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold"
              >
                <option value="Suraj">Suraj</option>
                <option value="Sanjay">Sanjay</option>
                <option value="Bhai">Bhai</option>
              </select>
            </div>

            <div className="sm:col-span-3">
              <button
                type="button"
                onClick={handleOpenBulkConfirm}
                disabled={!onBulkUpdateAccounts}
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Check className="h-4 w-4" />
                Apply / Update Selected Portals
              </button>
            </div>
          </div>

          {bulkError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800">
              {bulkError}
            </div>
          )}
        </section>
      )}

      {newAccOpen && (
        <form
          ref={newAccFormRef}
          onSubmit={handleCreate}
          className="rounded-2xl border border-blue-200 bg-blue-50/40 p-4 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">Account Name</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                  setConfirmDuplicateCreate(false);
                }}
                placeholder="e.g. Ramesh Udhari / Spice Money"
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Mobile (Optional)</label>
              <input
                type="tel"
                value={newMobile}
                onChange={(e) => setNewMobile(e.target.value)}
                placeholder="e.g. 9876543210"
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Category</label>
              <select
                value={newCat}
                onChange={(e) => {
                  const val = e.target.value;
                  setNewCat(val);
                  if (val === 'Vyapar Khata') setNewBucket('bucket1');
                  else if (val === 'Kharcha Khata' || val === 'Mal Khata' || val === 'Udhari') setNewBucket('bucket2');
                  else if (val === 'Credit Card' || val === 'Loan') setNewBucket('bucket3');
                  else setNewBucket('bucket1');
                }}
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="Cash">Cash (Asset Blue)</option>
                <option value="Bank">Bank (Asset Blue)</option>
                <option value="Portal">Portal (Asset Blue)</option>
                <option value="Udhari">🔴 Udhari (Red)</option>
                <option value="Credit Card">🟢 Credit Card / Finance (Green)</option>
                <option value="Loan">🟢 Loan / Financer (Green)</option>
                <option value="Vyapar Khata">🟢 Vyapar Khata (Under Assets · Green)</option>
                <option value="Kharcha Khata">🔴 Kharcha Khata (Red · Non-Intrusive)</option>
                <option value="Mal Khata">🟡 Mal Khata (Yellow · Non-Intrusive)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Bucket</label>
              <select
                value={newBucket}
                onChange={(e) => setNewBucket(e.target.value as BucketType)}
                disabled={newCat === 'Vyapar Khata' || newCat === 'Kharcha Khata' || newCat === 'Mal Khata'}
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-100"
              >
                <option value="bucket1">🔵 Apne Assets</option>
                <option value="bucket2">🔴 Udhari</option>
                <option value="bucket3">🟢 Finance / Loan / Dena</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                value={newOpening}
                onChange={(e) => setNewOpening(e.target.value)}
                placeholder="Opening"
                className="h-10 w-24 rounded-xl border border-slate-300 bg-white px-2.5 font-mono text-sm"
              />
              <button
                type="submit"
                disabled={creating || (duplicateCandidates.length > 0 && !confirmDuplicateCreate)}
                className="h-10 flex-1 rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {creating ? 'Adding...' : 'Create'}
              </button>
            </div>
          </div>

          {duplicateCandidates.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="flex-1 space-y-1.5">
                  <p className="font-bold">
                    Duplicate Check: Matching Account Already Exists (&quot;{duplicateCandidates[0].account.name}&quot;)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {duplicateCandidates.slice(0, 3).map((cand) => {
                      const d = getDisplayBalance(cand.account);
                      return (
                        <button
                          key={cand.account.id}
                          type="button"
                          onClick={() => {
                            setNewAccOpen(false);
                            onOpenPassbook(cand.account);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-900 hover:bg-amber-100"
                        >
                          Open Existing &quot;{cand.account.name}&quot; ({formatINR(d.absAmount)} {d.side})
                        </button>
                      );
                    })}
                  </div>
                  <label className="flex items-center gap-2 pt-1 cursor-pointer font-semibold">
                    <input
                      type="checkbox"
                      checked={confirmDuplicateCreate}
                      onChange={(e) => setConfirmDuplicateCreate(e.target.checked)}
                    />
                    <span>Alag khata hai — phir bhi &quot;{newName.trim()}&quot; naam se naya account banayein</span>
                  </label>
                </div>
              </div>
            </div>
          )}
        </form>
      )}

      <AccountsErrorBoundary
        onReset={() => {
          setSearch('');
          setBucketFilter('all');
          setCategoryFilter('All');
          onForceReload?.();
        }}
      >
        {subTab === 'buckets' ? (
          filteredAccounts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-12 px-4 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-700">
                {safeAccounts.length === 0
                  ? 'No accounts loaded yet from cache or Supabase.'
                  : `No matching accounts found${search.trim() ? ` for "${search.trim()}"` : ' for selected filters'}.`}
              </p>
              <p className="text-xs text-slate-500">
                {safeAccounts.length === 0
                  ? 'Click Force Reload from Supabase to fetch live shop accounts.'
                  : `Total ${safeAccounts.length} accounts available. Try resetting filters or searching by name, mobile, or account type.`}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setBucketFilter('all');
                    setCategoryFilter('All');
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <X className="h-3.5 w-3.5" />
                  Reset Filters / Clear Search
                </button>
                {onForceReload && (
                  <button
                    type="button"
                    disabled={loadingAccounts}
                    onClick={() => onForceReload()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingAccounts ? 'animate-spin' : ''}`} />
                    {loadingAccounts ? 'Reloading from Supabase...' : 'Force Reload from Supabase'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredAccounts.map(renderAccountCard)}
            </div>
          )
        ) : (
          <CustomerKycVault
            customers={walkInCustomers}
            accounts={safeAccounts}
            transactions={transactions}
            staff={staff}
            externalSearch={search}
            focusTrigger={kycFocusTrigger}
            onSaveCustomer={onSaveKycCustomer}
            onDeleteCustomer={onDeleteKycCustomer}
            onUseInCurrentEntry={onUseKycInCurrentEntry}
            onOpenPassbook={onOpenPassbook}
          />
        )}
      </AccountsErrorBoundary>

      {/* Quick Adjust Modal with Unified CREDIT/DEBIT Confirmation */}
      {adjustModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <form
            onSubmit={handleConfirmAdjust}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  क्या यह सही है? (Kya ye sahi hai?)
                </h3>
                <p className="text-xs font-semibold text-slate-600 mt-0.5">
                  {adjustModal.account.name} ·{' '}
                  {adjustModal.type === 'debit'
                    ? 'DEBIT (Dr. — Asset / Udhari +)'
                    : 'CREDIT (Cr. — Received / −)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustModal(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Explicit DEBIT vs CREDIT toggle */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                <span>Apply DEBIT or CREDIT? (चुनें: Debit या Credit)</span>
                {matchesLearnedGreenDebitRule({
                  id: adjustModal.account.id,
                  name: adjustModal.account.name,
                  category: adjustModal.account.category,
                  bucket: getAccountBucket(adjustModal.account),
                }).matched && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                    <Sparkles className="h-3 w-3" />
                    Green Debit Rule
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(() => {
                  const adjBucket = getAccountBucket(adjustModal.account);
                  const debitText =
                    adjBucket === 'bucket1'
                      ? '🔵 DEBIT (+Asset Dr. · Aaya)'
                      : adjBucket === 'bucket3'
                      ? '🔵 DEBIT (−Loan Dr. · Chuka)'
                      : '🔴 DEBIT (+Udhari Dr. · Diya)';
                  const creditText =
                    adjBucket === 'bucket1'
                      ? '🔴 CREDIT (−Asset Cr. · Gaya)'
                      : adjBucket === 'bucket3'
                      ? '🟢 CREDIT (+Loan Cr. · Liya)'
                      : '🟢 CREDIT (−Udhari Cr. · Jama)';
                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => setAdjustModal({ ...adjustModal, type: 'debit' })}
                        className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                          adjustModal.type === 'debit'
                            ? 'border-blue-700 bg-blue-700 text-white'
                            : 'border-blue-200 bg-white text-blue-800 hover:bg-blue-50'
                        }`}
                      >
                        {debitText}
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdjustModal({ ...adjustModal, type: 'credit' })}
                        className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                          adjustModal.type === 'credit'
                            ? 'border-emerald-700 bg-emerald-700 text-white'
                            : 'border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-50'
                        }`}
                      >
                        {creditText}
                      </button>
                    </>
                  );
                })()}
              </div>
            </div>

            {(() => {
              const curVisual = getAccountVisualMeta(adjustModal.account);
              const amt = Number(adjustAmt || 0);
              const delta = adjustModal.type === 'credit' ? amt : -amt;
              const nextRaw = curVisual.raw + delta;
              const nextVisual = getAccountVisualMeta({
                ...adjustModal.account,
                balance: nextRaw,
              });
              return (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Current Balance:</span>
                    <span className={`font-mono font-semibold ${curVisual.textClass}`}>
                      {formatRawBalance(curVisual.raw)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">New Balance After Entry:</span>
                    <span className={`font-mono font-bold ${nextVisual.textClass}`}>
                      {formatRawBalance(nextRaw)}
                    </span>
                  </div>
                </div>
              );
            })()}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Amount (₹)</label>
              <input
                type="number"
                required
                min="1"
                step="any"
                autoFocus
                value={adjustAmt}
                onChange={(e) => setAdjustAmt(e.target.value)}
                placeholder="Enter amount"
                className="h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-base font-bold"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Note (Staff: {staff})
              </label>
              <input
                type="text"
                value={adjustNote}
                onChange={(e) => setAdjustNote(e.target.value)}
                placeholder={`Quick ${adjustModal.type} note...`}
                className="h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjustModal(null)}
                className="min-h-[40px] rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={adjusting}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-5 py-2 text-sm font-semibold text-white ${
                  adjustModal.type === 'credit'
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-blue-700 hover:bg-blue-800'
                }`}
              >
                <Check className="h-4 w-4" />
                {adjusting ? 'Saving...' : 'Haan, Sahi Hai (Confirm)'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Account Modal */}
      {editModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <form
            onSubmit={handleConfirmEdit}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Edit Account &amp; Balance</h3>
                <p className="text-xs text-slate-500">Updates Supabase immediately &amp; recalculates totals</p>
              </div>
              <button
                type="button"
                onClick={() => setEditModal(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Account Name</label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="h-11 w-full rounded-xl border border-slate-300 px-3 text-sm font-semibold"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Mobile Number (Optional)
              </label>
              <input
                type="tel"
                value={editMobile}
                onChange={(e) => setEditMobile(e.target.value)}
                placeholder="e.g. 9876543210"
                className="h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Category</label>
                <select
                  value={editCategory}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditCategory(val);
                    if (val === 'Vyapar Khata') setEditBucket('bucket1');
                    else if (val === 'Kharcha Khata' || val === 'Mal Khata' || val === 'Udhari') setEditBucket('bucket2');
                    else if (val === 'Credit Card' || val === 'Loan') setEditBucket('bucket3');
                    else setEditBucket('bucket1');
                  }}
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="Cash">Cash</option>
                  <option value="Bank">Bank</option>
                  <option value="Portal">Portal</option>
                  <option value="Udhari">🔴 Udhari</option>
                  <option value="Credit Card">🟢 Credit Card</option>
                  <option value="Loan">🟢 Loan / Financer</option>
                  <option value="Vyapar Khata">🟢 Vyapar Khata (Under Assets · Green)</option>
                  <option value="Kharcha Khata">🔴 Kharcha Khata (Standalone)</option>
                  <option value="Mal Khata">🟡 Mal Khata (Standalone)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">3-Bucket</label>
                <select
                  value={editBucket}
                  onChange={(e) => setEditBucket(e.target.value as BucketType)}
                  disabled={editCategory === 'Vyapar Khata' || editCategory === 'Kharcha Khata' || editCategory === 'Mal Khata'}
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-100"
                >
                  <option value="bucket1">🔵 Apne Assets</option>
                  <option value="bucket2">🔴 Udhari</option>
                  <option value="bucket3">🟢 Finance / Loan / Dena</option>
                </select>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700">Current Balance:</span>
                <span className={`font-mono font-bold ${getAccountVisualMeta(editModal).textClass}`}>
                  {formatRawBalance(Number(editModal.balance || 0))}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    New Balance Amount (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={editBalSide === 'Settled' ? '0' : editBalAmount}
                    onChange={(e) => {
                      const v = e.target.value;
                      setEditBalAmount(v);
                      if (Number(v || 0) === 0) setEditBalSide('Settled');
                      else if (editBalSide === 'Settled') {
                        setEditBalSide(editBucket === 'bucket3' ? 'Cr.' : 'Dr.');
                      }
                    }}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Balance Sign (Dr. / Cr.)
                  </label>
                  <div className="grid grid-cols-3 gap-1">
                    {(['Dr.', 'Cr.', 'Settled'] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => {
                          setEditBalSide(s);
                          if (s === 'Settled') setEditBalAmount('0');
                        }}
                        className={`h-10 rounded-lg border text-xs font-bold transition-colors ${
                          editBalSide === s
                            ? s === 'Dr.'
                              ? editBucket === 'bucket2'
                                ? 'border-rose-700 bg-rose-700 text-white'
                                : editBucket === 'bucket3'
                                ? 'border-emerald-700 bg-emerald-700 text-white'
                                : 'border-blue-700 bg-blue-700 text-white'
                              : s === 'Cr.'
                              ? editBucket === 'bucket3'
                                ? 'border-emerald-700 bg-emerald-700 text-white'
                                : 'border-rose-700 bg-rose-700 text-white'
                              : 'border-slate-800 bg-slate-800 text-white'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {s === 'Settled' ? '₹0' : s}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditModal(null)}
                className="min-h-[40px] rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="min-h-[40px] rounded-xl bg-blue-700 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-rose-800">Delete Account?</h3>
            <p className="text-xs text-slate-600">
              Are you sure you want to delete <strong>{deleteConfirm.name}</strong>? Only delete unused or duplicate accounts.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirm(null)}
                className="min-h-[40px] rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deletingAcc}
                className="min-h-[40px] rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800"
              >
                {deletingAcc ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Multi-Portal & Quick Sign-Fix "Kya ye sahi hai?" Confirmation Modal */}
      <MultiPortalBulkModal
        open={Boolean(singleFlipRequest) || bulkConfirmOpen}
        items={singleFlipRequest ? [singleFlipRequest.item] : bulkPreviewItems}
        meta={singleFlipRequest ? singleFlipRequest.meta : bulkMeta}
        allAccounts={accounts}
        saving={bulkSaving}
        errorMsg={bulkError}
        onSwitchActionMode={(nextMode) => {
          if (singleFlipRequest) {
            const acc = singleFlipRequest.item.account;
            const currentRaw = Number(acc.balance || 0);
            const targetRaw =
              nextMode === 'make_dr' ? -Math.abs(currentRaw) : -currentRaw;
            const rawDelta = targetRaw - currentRaw;
            setSingleFlipRequest({
              item: {
                ...singleFlipRequest.item,
                targetRaw,
                rawDelta,
                changeAmount: Math.abs(rawDelta),
                changeDirectionLabel:
                  targetRaw < 0 ? 'Flip Cr. → Blue Dr. (Asset)' : 'Flip Dr. → Cr.',
              },
              meta: {
                ...singleFlipRequest.meta,
                actionMode: nextMode,
                note:
                  nextMode === 'make_dr'
                    ? 'Make Green Debit (Fix Cr. → Dr.)'
                    : 'Flip Dr. ↔ Cr. Sign',
              },
            });
          } else {
            switchBulkActionMode(nextMode);
          }
        }}
        onConfirm={handleExecuteBulkUpdate}
        onCancel={() => {
          if (bulkSaving) return;
          if (singleFlipRequest) setSingleFlipRequest(null);
          else setBulkConfirmOpen(false);
        }}
      />

      {onUpdateAccountMobile && (
        <AccountMobileModal
          account={mobileEditTarget}
          currentMobile={
            mobileEditTarget
              ? resolveAccountEffectiveMobile(mobileEditTarget, accountMobiles, walkInCustomers)
              : ''
          }
          onClose={() => setMobileEditTarget(null)}
          onSaveMobile={onUpdateAccountMobile}
        />
      )}
    </div>
  );
};
