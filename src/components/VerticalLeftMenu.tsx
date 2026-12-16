import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Banknote,
  BookOpenCheck,
  CalendarClock,
  Cloud,
  CreditCard,
  Eye,
  Fingerprint,
  History,
  Landmark,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Printer,
  QrCode,
  Redo2,
  ScanLine,
  Send,
  TrendingUp,
  Undo2,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { LeftMenuOptionId, SidebarPreviewMetrics, StaffMember } from '../types/hisab';
import { formatINR } from '../lib/accounting';

export const LEFT_MENU_OPTION_LABELS: Record<LeftMenuOptionId, string> = {
  dashboard_overview: 'Dashboard Overview',
  aeps_withdrawal: 'AEPS Withdrawal',
  upi_transfer: 'UPI Transfer',
  dmt_transfer: 'DMT Send',
  credit_debit_card: 'Credit / Debit Card',
  assets_24x7: '24x7 Assets',
  udhari_market: 'Udhari (Market)',
  loans_dena: 'Loans / Dena',
  monthly_emis: 'Monthly EMIs',
  vyapar_comm: 'Vyapar (Comm & Shop)',
  vyapar_aeps_dmt: 'Vyapar: AEPS & DMT',
  vyapar_photocopy: 'Vyapar: Photocopy & Other',
  cash_galla: 'Cash Galla',
  customer_kyc: 'Customer KYC',
  cross_person: 'Cross-Person',
  photo_sign: 'Photo & Sign',
  gov_docs: 'Gov Docs',
  customer_register: 'Customer Register',
  rozamel_scan: 'Rozamel Scan',
  khatabook_pdf: 'Khatabook Import',
  undo_redo: 'Undo / Redo',
  balance_history: 'Balance History',
  live_sync: 'Live Sync',
  ledger: 'Full Ledger',
  closing: 'Night Closing Hisab',
  shop_modules: 'Shop Modules & Overview',
};

export interface VerticalLeftMenuProps {
  activeOption: LeftMenuOptionId;
  onSelectOption: (option: LeftMenuOptionId) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  mobileRailHidden?: boolean;
  onToggleMobileRailHidden?: () => void;
  staff: StaffMember;
  onChangeStaff: (staff: StaffMember) => void;
  assetsTotal: number;
  udhariTotal: number;
  loansTotal: number;
  vyaparTotal: number;
  cashGallaRaw: number;
  kycCount: number;
  registerCount: number;
  khatabookCount: number;
  undoCount: number;
  redoCount: number;
  hasBatchUndo: boolean;
  checkpointsCount: number;
  pendingAlertsCount: number;
  syncSource: string;
  dbError?: string;
  previewMetrics: SidebarPreviewMetrics;
}

type AccentTone = 'teal' | 'blue' | 'amber' | 'rose' | 'emerald' | 'indigo' | 'violet' | 'cyan';

interface MenuItemDef {
  id: LeftMenuOptionId;
  label: string;
  hindiLabel: string;
  shortLabel: string;
  subNote?: string;
  icon: React.ReactNode;
  accent: AccentTone;
}

interface MenuGroupDef {
  title: string;
  shortTitle: string;
  headerGradient: string;
  mobileGroupBorder: string;
  items: MenuItemDef[];
}

interface PreviewCardData {
  id: LeftMenuOptionId;
  title: string;
  hindiTitle: string;
  accent: AccentTone;
  icon: React.ReactNode;
  primaryLabel: string;
  primaryValue: string;
  primarySub?: string;
  rows: { label: string; value: string; valueClass?: string }[];
}

const ICON_TILE_SOLID: Record<AccentTone, string> = {
  teal: 'bg-teal-600 text-white',
  blue: 'bg-blue-600 text-white',
  amber: 'bg-amber-500 text-white',
  rose: 'bg-rose-500 text-white',
  emerald: 'bg-emerald-600 text-white',
  indigo: 'bg-indigo-600 text-white',
  violet: 'bg-violet-600 text-white',
  cyan: 'bg-cyan-600 text-white',
};

const DESKTOP_ACTIVE_ITEM: Record<AccentTone, string> = {
  teal: 'border-teal-500 bg-teal-50/90 text-teal-950 ring-1 ring-teal-500/40 shadow-xs',
  blue: 'border-blue-500 bg-blue-50/90 text-blue-950 ring-1 ring-blue-500/40 shadow-xs',
  amber: 'border-amber-500 bg-amber-50/90 text-amber-950 ring-1 ring-amber-500/40 shadow-xs',
  rose: 'border-rose-500 bg-rose-50/90 text-rose-950 ring-1 ring-rose-500/40 shadow-xs',
  emerald: 'border-emerald-500 bg-emerald-50/90 text-emerald-950 ring-1 ring-emerald-500/40 shadow-xs',
  indigo: 'border-indigo-500 bg-indigo-50/90 text-indigo-950 ring-1 ring-indigo-500/40 shadow-xs',
  violet: 'border-violet-500 bg-violet-50/90 text-violet-950 ring-1 ring-violet-500/40 shadow-xs',
  cyan: 'border-cyan-500 bg-cyan-50/90 text-cyan-950 ring-1 ring-cyan-500/40 shadow-xs',
};

const MOBILE_ACTIVE_ROW: Record<AccentTone, string> = {
  teal: 'bg-gradient-to-r from-teal-600 to-cyan-600 text-white shadow-xs',
  blue: 'bg-gradient-to-r from-blue-600 to-sky-500 text-white shadow-xs',
  amber: 'bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-xs',
  rose: 'bg-gradient-to-r from-rose-500 to-pink-500 text-white shadow-xs',
  emerald: 'bg-gradient-to-r from-emerald-600 to-teal-500 text-white shadow-xs',
  indigo: 'bg-gradient-to-r from-indigo-600 to-blue-600 text-white shadow-xs',
  violet: 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-xs',
  cyan: 'bg-gradient-to-r from-cyan-600 to-teal-600 text-white shadow-xs',
};

const PREVIEW_HEADER_GRADIENT: Record<AccentTone, string> = {
  teal: 'from-teal-600 via-teal-500 to-emerald-500',
  blue: 'from-blue-600 via-blue-500 to-sky-500',
  amber: 'from-amber-500 via-orange-500 to-amber-600',
  rose: 'from-rose-600 via-rose-500 to-pink-500',
  emerald: 'from-emerald-600 via-emerald-500 to-teal-600',
  indigo: 'from-indigo-600 via-indigo-500 to-violet-600',
  violet: 'from-violet-600 via-purple-600 to-indigo-600',
  cyan: 'from-cyan-600 via-teal-600 to-blue-600',
};

const PREVIEW_VALUE_TONE: Record<AccentTone, string> = {
  teal: 'text-teal-700',
  blue: 'text-blue-700',
  amber: 'text-amber-700',
  rose: 'text-rose-700',
  emerald: 'text-emerald-700',
  indigo: 'text-indigo-700',
  violet: 'text-violet-700',
  cyan: 'text-cyan-700',
};

const PREVIEW_SURFACE_TINT: Record<AccentTone, string> = {
  teal: 'border-teal-200 bg-gradient-to-br from-teal-50/90 via-white to-emerald-50/70',
  blue: 'border-blue-200 bg-gradient-to-br from-sky-50/90 via-white to-blue-50/70',
  amber: 'border-amber-200 bg-gradient-to-br from-amber-50/90 via-white to-orange-50/70',
  rose: 'border-rose-200 bg-gradient-to-br from-rose-50/90 via-white to-pink-50/70',
  emerald: 'border-emerald-200 bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/70',
  indigo: 'border-indigo-200 bg-gradient-to-br from-indigo-50/90 via-white to-violet-50/70',
  violet: 'border-violet-200 bg-gradient-to-br from-violet-50/90 via-white to-indigo-50/70',
  cyan: 'border-cyan-200 bg-gradient-to-br from-cyan-50/90 via-white to-sky-50/70',
};

export const VerticalLeftMenu: React.FC<VerticalLeftMenuProps> = ({
  activeOption,
  onSelectOption,
  mobileOpen,
  onCloseMobile,
  mobileRailHidden = false,
  onToggleMobileRailHidden,
  staff,
  onChangeStaff,
  assetsTotal,
  udhariTotal,
  loansTotal,
  vyaparTotal,
  kycCount,
  registerCount,
  khatabookCount,
  undoCount,
  redoCount,
  hasBatchUndo,
  checkpointsCount,
  pendingAlertsCount,
  syncSource,
  dbError,
  previewMetrics,
}) => {
  const [previewState, setPreviewState] = useState<{
    id: LeftMenuOptionId;
    top: number;
    left: number;
    fromTouch: boolean;
  } | null>(null);
  const [mobilePeekMode, setMobilePeekMode] = useState(false);

  const closeTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);

  const cancelCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClosePreview = () => {
    cancelCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setPreviewState(null);
    }, 220);
  };

  useEffect(() => {
    return () => {
      cancelCloseTimer();
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  // Dismiss preview cleanly when clicking outside or scrolling significantly
  useEffect(() => {
    if (!previewState?.fromTouch) return;
    const handleDismiss = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-sidebar-preview-card="true"]')) return;
      if (target?.closest('[data-sidebar-option-btn="true"]')) return;
      setPreviewState(null);
    };
    window.addEventListener('pointerdown', handleDismiss);
    return () => window.removeEventListener('pointerdown', handleDismiss);
  }, [previewState]);

  const groups: MenuGroupDef[] = [
    {
      title: 'KIOSK & CARDS',
      shortTitle: 'KIOSK & CARDS',
      headerGradient: 'bg-sky-50 text-sky-900 border border-sky-200/80',
      mobileGroupBorder: 'border-cyan-400/80 bg-white/95',
      items: [
        {
          id: 'aeps_withdrawal',
          label: 'AEPS Withdrawal',
          hindiLabel: 'AEPS निकासी',
          shortLabel: 'AEPS',
          icon: <Fingerprint className="h-3.5 w-3.5 shrink-0" />,
          accent: 'teal',
        },
        {
          id: 'upi_transfer',
          label: 'UPI Transfer',
          hindiLabel: 'UPI ट्रांसफर',
          shortLabel: 'UPI',
          icon: <QrCode className="h-3.5 w-3.5 shrink-0" />,
          accent: 'blue',
        },
        {
          id: 'dmt_transfer',
          label: 'DMT Send',
          hindiLabel: 'मनी ट्रांसफर',
          shortLabel: 'DMT',
          icon: <Send className="h-3.5 w-3.5 shrink-0" />,
          accent: 'amber',
        },
        {
          id: 'credit_debit_card',
          label: 'Credit / Debit Card',
          hindiLabel: 'कार्ड स्वाइप',
          shortLabel: 'Card',
          icon: <CreditCard className="h-3.5 w-3.5 shrink-0" />,
          accent: 'rose',
        },
      ],
    },
    {
      title: 'HISAB & BUCKETS',
      shortTitle: 'HISAB & BUCKETS',
      headerGradient: 'bg-emerald-50 text-emerald-900 border border-emerald-200/80',
      mobileGroupBorder: 'border-emerald-400/80 bg-white/95',
      items: [
        {
          id: 'assets_24x7',
          label: '24x7 Assets',
          hindiLabel: 'कुल संपत्ति',
          shortLabel: 'Assets',
          subNote: '+ Vyapar Auto-add',
          icon: <Wallet className="h-3.5 w-3.5 shrink-0" />,
          accent: 'emerald',
        },
        {
          id: 'udhari_market',
          label: 'Udhari (Market)',
          hindiLabel: 'उधारी',
          shortLabel: 'Udhari',
          subNote:
            previewMetrics.udhariDueCount > 0
              ? `${previewMetrics.udhariDueCount} Due`
              : undefined,
          icon: <Users className="h-3.5 w-3.5 shrink-0" />,
          accent: 'amber',
        },
        {
          id: 'loans_dena',
          label: 'Loans / Dena',
          hindiLabel: 'ऋण / लोन',
          shortLabel: 'Loan',
          icon: <Landmark className="h-3.5 w-3.5 shrink-0" />,
          accent: 'indigo',
        },
        {
          id: 'monthly_emis',
          label: 'Monthly EMIs',
          hindiLabel: 'मासिक किस्त',
          shortLabel: 'EMIs',
          subNote:
            previewMetrics.monthlyEmiDueCount > 0
              ? `${previewMetrics.monthlyEmiDueCount} Due`
              : previewMetrics.monthlyEmiCount > 0
              ? `${previewMetrics.monthlyEmiCount} Active`
              : 'Schedule + Alert',
          icon: <CalendarClock className="h-3.5 w-3.5 shrink-0" />,
          accent: 'violet',
        },
        {
          id: 'vyapar_aeps_dmt',
          label: 'Vyapar: AEPS & DMT',
          hindiLabel: 'कमीशन खाता',
          shortLabel: 'AEPS & DMT',
          subNote: 'Auto-add to Assets',
          icon: <TrendingUp className="h-3.5 w-3.5 shrink-0" />,
          accent: 'amber',
        },
        {
          id: 'vyapar_photocopy',
          label: 'Vyapar: Photocopy & Other',
          hindiLabel: 'फोटोकॉपी व अन्य',
          shortLabel: 'Photocopy',
          subNote: 'Auto-add to Assets',
          icon: <Printer className="h-3.5 w-3.5 shrink-0" />,
          accent: 'violet',
        },
        {
          id: 'cash_galla',
          label: 'Cash Galla',
          hindiLabel: 'नकद गल्ला',
          shortLabel: 'Cash Galla',
          icon: <Banknote className="h-3.5 w-3.5 shrink-0" />,
          accent: 'teal',
        },
      ],
    },
    {
      title: 'CUSTOMER & KYC',
      shortTitle: 'CUSTOMER & KYC',
      headerGradient: 'bg-indigo-50 text-indigo-900 border border-indigo-200/80',
      mobileGroupBorder: 'border-purple-400/80 bg-white/95',
      items: [
        {
          id: 'customer_kyc',
          label: 'Customer KYC',
          hindiLabel: 'ग्राहक KYC',
          shortLabel: 'KYC',
          icon: <UserCheck className="h-3.5 w-3.5 shrink-0" />,
          accent: 'blue',
        },
        {
          id: 'customer_register',
          label: 'Customer Register',
          hindiLabel: 'ग्राहक रजिस्टर',
          shortLabel: 'Register',
          icon: <Users className="h-3.5 w-3.5 shrink-0" />,
          accent: 'emerald',
        },
      ],
    },
    {
      title: 'IMPORT & SYNC',
      shortTitle: 'IMPORT & SYNC',
      headerGradient: 'bg-teal-50 text-teal-900 border border-teal-200/80',
      mobileGroupBorder: 'border-teal-400/80 bg-white/95',
      items: [
        {
          id: 'rozamel_scan',
          label: 'Rozamel Scan',
          hindiLabel: 'रोजनामचा स्कैन',
          shortLabel: 'Rozamel',
          icon: <ScanLine className="h-3.5 w-3.5 shrink-0" />,
          accent: 'cyan',
        },
        {
          id: 'khatabook_pdf',
          label: 'Khatabook Import',
          hindiLabel: 'खाताबुक PDF',
          shortLabel: 'Khatabook',
          icon: <BookOpenCheck className="h-3.5 w-3.5 shrink-0" />,
          accent: 'rose',
        },
        {
          id: 'undo_redo',
          label: 'Undo / Redo',
          hindiLabel: 'अनडू / रीडू',
          shortLabel: 'Undo/Redo',
          icon:
            undoCount > 0 || redoCount === 0 ? (
              <Undo2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <Redo2 className="h-3.5 w-3.5 shrink-0" />
            ),
          accent: 'blue',
        },
        {
          id: 'balance_history',
          label: 'Balance History',
          hindiLabel: 'बैलेंस इतिहास',
          shortLabel: 'History',
          icon: <History className="h-3.5 w-3.5 shrink-0" />,
          accent: 'indigo',
        },
        {
          id: 'live_sync',
          label: 'Live Sync',
          hindiLabel: 'लाइव सिंक',
          shortLabel: 'Sync',
          icon: <Cloud className="h-3.5 w-3.5 shrink-0" />,
          accent: pendingAlertsCount > 0 ? 'amber' : 'teal',
        },
      ],
    },
  ];

  const getPreviewData = (id: LeftMenuOptionId): PreviewCardData => {
    const netCashDeltaToday =
      previewMetrics.cashGallaDisplay - previewMetrics.cashGallaOpeningDisplay;
    const syncLabel = dbError
      ? 'Sync Alert'
      : syncSource === 'cloud_synced'
      ? 'Cloud Live'
      : 'Local Cache';

    switch (id) {
      case 'assets_24x7':
        return {
          id,
          title: '24x7 Apne Assets',
          hindiTitle: 'कुल संपत्ति (Bucket 1 Dr.)',
          accent: 'emerald',
          icon: <Wallet className="h-4 w-4" />,
          primaryLabel: 'Total Live Assets (Dr.)',
          primaryValue: `${formatINR(assetsTotal)} Dr.`,
          primarySub: `${previewMetrics.b1Count} active accounts`,
          rows: [
            {
              label: 'Cash Galla',
              value: `${formatINR(previewMetrics.cashTotal)} Dr.`,
              valueClass: 'text-teal-700',
            },
            {
              label: 'Banks Pool',
              value: `${formatINR(previewMetrics.bankTotal)} Dr.`,
              valueClass: 'text-blue-700',
            },
            {
              label: 'Portals Pool',
              value: `${formatINR(previewMetrics.portalTotal)} Dr.`,
              valueClass: 'text-sky-700',
            },
            ...(previewMetrics.bucket1CrCount > 0
              ? [
                  {
                    label: `${previewMetrics.bucket1CrCount} Cr. A/c`,
                    value: `Net ${formatINR(previewMetrics.netBucket1Assets)}`,
                    valueClass: 'text-rose-700',
                  },
                ]
              : []),
          ],
        };

      case 'udhari_market':
        return {
          id,
          title: 'Udhari (Market)',
          hindiTitle: 'ग्राहक उधारी, Due Date व WhatsApp रिमाइंडर',
          accent: 'amber',
          icon: <Users className="h-4 w-4" />,
          primaryLabel: 'Total Market Udhari',
          primaryValue: `${formatINR(udhariTotal)} ${udhariTotal >= 0 ? 'Dr.' : 'Cr.'}`,
          primarySub: `${previewMetrics.activeUdhariCount} active of ${previewMetrics.b2Count} accounts`,
          rows: [
            {
              label: 'Due Today / Overdue',
              value: `${previewMetrics.udhariDueCount} (${previewMetrics.udhariOverdueCount} overdue)`,
              valueClass: previewMetrics.udhariDueCount > 0 ? 'text-rose-700' : 'text-emerald-700',
            },
            {
              label: 'Pending Balance A/c',
              value: `${previewMetrics.activeUdhariCount} parties`,
              valueClass: 'text-amber-700',
            },
            {
              label: 'Customer Register',
              value: `${registerCount} records`,
            },
          ],
        };

      case 'loans_dena':
        return {
          id,
          title: 'Loans / Dena',
          hindiTitle: 'फाइनेंस, ऋण व कार्ड देनदारी (Bucket 3)',
          accent: 'indigo',
          icon: <Landmark className="h-4 w-4" />,
          primaryLabel: 'Total Finance & Loans (Cr.)',
          primaryValue: `${formatINR(loansTotal)} Cr.`,
          primarySub: `${previewMetrics.b3Count} active liability accounts`,
          rows: [
            {
              label: 'Financer & Loans',
              value: `${formatINR(previewMetrics.loansOnlyTotal)} Cr.`,
              valueClass: 'text-indigo-700',
            },
            {
              label: 'Credit Cards Dena',
              value: `${formatINR(previewMetrics.cardsTotal)} Cr.`,
              valueClass: 'text-emerald-700',
            },
            {
              label: 'Active Accounts',
              value: `${previewMetrics.b3Count} a/c`,
            },
          ],
        };

      case 'monthly_emis':
        return {
          id,
          title: 'Monthly EMIs',
          hindiTitle: 'मासिक किस्त, देय तिथि व रिमाइंडर',
          accent: 'violet',
          icon: <CalendarClock className="h-4 w-4" />,
          primaryLabel: 'Total Monthly EMI Burden',
          primaryValue: formatINR(previewMetrics.monthlyEmiTotalOutgo),
          primarySub: `${previewMetrics.monthlyEmiCount} scheduled EMI(s) · Auto-roll next month`,
          rows: [
            {
              label: 'Due / Overdue EMIs',
              value: `${previewMetrics.monthlyEmiDueCount} due`,
              valueClass:
                previewMetrics.monthlyEmiDueCount > 0 ? 'text-rose-700' : 'text-emerald-700',
            },
            {
              label: 'Next Due Date',
              value: previewMetrics.monthlyEmiNextDueDate || 'None set',
              valueClass: 'text-indigo-700',
            },
            {
              label: 'Total Loans / Dena',
              value: `${formatINR(loansTotal)} Cr.`,
            },
          ],
        };

      case 'vyapar_aeps_dmt':
        return {
          id,
          title: 'Vyapar: AEPS & DMT',
          hindiTitle: 'AEPS / UPI / DMT / कार्ड कमीशन',
          accent: 'amber',
          icon: <TrendingUp className="h-4 w-4" />,
          primaryLabel: 'Section 1 (Auto-Adds to Assets)',
          primaryValue: `${formatINR(Math.max(0, previewMetrics.vyaparAepsTotal))} Dr.`,
          primarySub: `Today's Kiosk Comm: +${formatINR(previewMetrics.todayCommTotal)} (${previewMetrics.todayCommTxnCount} txns)`,
          rows: [
            {
              label: 'Photocopy & Other',
              value: `${formatINR(Math.max(0, previewMetrics.vyaparPhotocopyTotal))} Dr.`,
              valueClass: 'text-violet-700',
            },
            {
              label: 'Included in 24x7 Assets',
              value: `${formatINR(assetsTotal)} Dr.`,
              valueClass: 'text-emerald-700',
            },
            {
              label: 'Posting Rule',
              value: 'Commission Only',
            },
          ],
        };

      case 'vyapar_photocopy':
        return {
          id,
          title: 'Vyapar: Photocopy & Other',
          hindiTitle: 'फोटोकॉपी, स्टेशनरी व शाम का मिलान',
          accent: 'violet',
          icon: <Printer className="h-4 w-4" />,
          primaryLabel: 'Section 2 (Auto-Adds to Assets)',
          primaryValue: `${formatINR(Math.max(0, previewMetrics.vyaparPhotocopyTotal))} Dr.`,
          primarySub: 'Photocopy, Print & Evening Register Diff',
          rows: [
            {
              label: 'AEPS & DMT Comm',
              value: `${formatINR(Math.max(0, previewMetrics.vyaparAepsTotal))} Dr.`,
              valueClass: 'text-amber-700',
            },
            {
              label: 'Included in 24x7 Assets',
              value: `${formatINR(assetsTotal)} Dr.`,
              valueClass: 'text-emerald-700',
            },
            {
              label: 'Customer Register',
              value: 'Excluded (Clean)',
            },
          ],
        };

      case 'vyapar_comm':
        return {
          id,
          title: 'Vyapar (Comm & Shop)',
          hindiTitle: 'कमीशन व व्यापार लाभ (2 भाग)',
          accent: 'amber',
          icon: <TrendingUp className="h-4 w-4" />,
          primaryLabel: 'Total Vyapar (Auto in Assets)',
          primaryValue: `${formatINR(Math.abs(vyaparTotal))} Dr.`,
          primarySub: `Today's Kiosk Comm: +${formatINR(previewMetrics.todayCommTotal)} (${previewMetrics.todayCommTxnCount} txns)`,
          rows: [
            {
              label: '1. AEPS & Money Transfer',
              value: `${formatINR(Math.max(0, previewMetrics.vyaparAepsTotal))} Dr.`,
              valueClass: 'text-emerald-700',
            },
            {
              label: '2. Photocopy & Other',
              value: `${formatINR(Math.max(0, previewMetrics.vyaparPhotocopyTotal))} Dr.`,
              valueClass: 'text-amber-700',
            },
            {
              label: `${previewMetrics.periodLabel} Comm`,
              value: `+${formatINR(previewMetrics.periodCommTotal)}`,
              valueClass: 'text-blue-700',
            },
          ],
        };

      case 'cash_galla':
        return {
          id,
          title: 'Cash Galla',
          hindiTitle: 'दुकान का नकद गल्ला',
          accent: 'teal',
          icon: <Banknote className="h-4 w-4" />,
          primaryLabel: 'Current Cash Galla (Dr.)',
          primaryValue: `${formatINR(previewMetrics.cashGallaDisplay)} Dr.`,
          primarySub: 'Physical shop cash drawer',
          rows: [
            {
              label: "Today's Opening Cash",
              value: formatINR(previewMetrics.cashGallaOpeningDisplay),
            },
            {
              label: "Today's Net Cash Flow",
              value: `${netCashDeltaToday >= 0 ? '+' : ''}${formatINR(netCashDeltaToday)}`,
              valueClass: netCashDeltaToday >= 0 ? 'text-emerald-700' : 'text-rose-700',
            },
            {
              label: 'Today Total Txns',
              value: `${previewMetrics.todayTxCount} Txns`,
            },
          ],
        };

      case 'aeps_withdrawal':
        return {
          id,
          title: 'AEPS Withdrawal',
          hindiTitle: 'आधार निकासी (AEPS)',
          accent: 'teal',
          icon: <Fingerprint className="h-4 w-4" />,
          primaryLabel: "Today's AEPS Volume",
          primaryValue: `${previewMetrics.todayKiosk.aeps.count} Txn • ${formatINR(
            previewMetrics.todayKiosk.aeps.amount
          )}`,
          primarySub: 'Portal + Cash Galla + Comm auto-split',
          rows: [
            {
              label: 'Linked Cash Galla',
              value: `${formatINR(previewMetrics.cashGallaDisplay)} Dr.`,
              valueClass: 'text-teal-700',
            },
            {
              label: 'Portal Pool Ready',
              value: `${formatINR(previewMetrics.portalTotal)} Dr.`,
              valueClass: 'text-blue-700',
            },
            {
              label: "Today's Vyapar Comm",
              value: `+${formatINR(previewMetrics.todayCommTotal)}`,
              valueClass: 'text-emerald-700',
            },
          ],
        };

      case 'upi_transfer':
        return {
          id,
          title: 'UPI Transfer',
          hindiTitle: 'UPI स्कैनर व भुगतान',
          accent: 'blue',
          icon: <QrCode className="h-4 w-4" />,
          primaryLabel: "Today's UPI Volume",
          primaryValue: `${previewMetrics.todayKiosk.upi.count} Txn • ${formatINR(
            previewMetrics.todayKiosk.upi.amount
          )}`,
          primarySub: 'Instant UPI / QR Bank settlement',
          rows: [
            {
              label: 'Main Bank / UPI',
              value: previewMetrics.mainUpiBankLabel,
              valueClass: 'text-blue-700',
            },
            {
              label: 'Banks Pool',
              value: `${formatINR(previewMetrics.bankTotal)} Dr.`,
            },
            {
              label: 'Cash Galla Live',
              value: `${formatINR(previewMetrics.cashGallaDisplay)} Dr.`,
            },
          ],
        };

      case 'dmt_transfer':
        return {
          id,
          title: 'DMT Send',
          hindiTitle: 'मनी ट्रांसफर (DMT)',
          accent: 'amber',
          icon: <Send className="h-4 w-4" />,
          primaryLabel: "Today's DMT Volume",
          primaryValue: `${previewMetrics.todayKiosk.dmt.count} Txn • ${formatINR(
            previewMetrics.todayKiosk.dmt.amount
          )}`,
          primarySub: 'Cash received → Portal/Bank transfer',
          rows: [
            {
              label: 'Portal Pool Ready',
              value: `${formatINR(previewMetrics.portalTotal)} Dr.`,
              valueClass: 'text-blue-700',
            },
            {
              label: 'Cash Galla Live',
              value: `${formatINR(previewMetrics.cashGallaDisplay)} Dr.`,
              valueClass: 'text-teal-700',
            },
            {
              label: "Today's Vyapar Comm",
              value: `+${formatINR(previewMetrics.todayCommTotal)}`,
              valueClass: 'text-emerald-700',
            },
          ],
        };

      case 'credit_debit_card':
        return {
          id,
          title: 'Credit / Debit Card',
          hindiTitle: 'कार्ड स्वाइप व बिल भुगतान',
          accent: 'rose',
          icon: <CreditCard className="h-4 w-4" />,
          primaryLabel: "Today's Card Volume",
          primaryValue: `${previewMetrics.todayKiosk.card.count} Txn • ${formatINR(
            previewMetrics.todayKiosk.card.amount
          )}`,
          primarySub: 'Credit Card Cr. + Cash / Portal tracking',
          rows: [
            {
              label: 'Total Cards Dena',
              value: `${formatINR(previewMetrics.cardsTotal)} Cr.`,
              valueClass: 'text-emerald-700',
            },
            {
              label: 'Cash Galla Live',
              value: `${formatINR(previewMetrics.cashGallaDisplay)} Dr.`,
            },
            {
              label: 'Portal Pool',
              value: `${formatINR(previewMetrics.portalTotal)} Dr.`,
            },
          ],
        };

      case 'customer_kyc':
        return {
          id,
          title: 'Customer KYC',
          hindiTitle: 'ग्राहक KYC, फोटो, हस्ताक्षर व दस्तावेज',
          accent: 'blue',
          icon: <UserCheck className="h-4 w-4" />,
          primaryLabel: 'Saved KYC Profiles',
          primaryValue: `${kycCount} Profiles`,
          primarySub: 'Photo, Digital Signature, Gov ID & Cross-Person',
          rows: [
            {
              label: 'Customer Register',
              value: `${registerCount} entries`,
            },
            {
              label: 'Cloud Vault Status',
              value: syncLabel,
              valueClass: syncSource === 'cloud_synced' ? 'text-emerald-700' : 'text-amber-700',
            },
          ],
        };

      case 'customer_register':
        return {
          id,
          title: 'Customer Register',
          hindiTitle: 'दैनिक ग्राहक लेन-देन रजिस्टर',
          accent: 'emerald',
          icon: <Users className="h-4 w-4" />,
          primaryLabel: 'Customer Register Entries',
          primaryValue: `${registerCount} Entries`,
          primarySub: 'Customer-only single-line ledger + PDF export',
          rows: [
            {
              label: "Today's Entries",
              value: `${previewMetrics.todayRegisterCount} today`,
              valueClass: 'text-emerald-700',
            },
            {
              label: 'KYC Vault Profiles',
              value: `${kycCount} saved`,
            },
            {
              label: 'Sync Status',
              value: syncLabel,
            },
          ],
        };

      case 'rozamel_scan':
        return {
          id,
          title: 'Rozamel Scan',
          hindiTitle: 'AI रोजनामचा / बैंक स्टेटमेंट स्कैनर',
          accent: 'cyan',
          icon: <ScanLine className="h-4 w-4" />,
          primaryLabel: 'AI Daybook & Register Importer',
          primaryValue: `${previewMetrics.todayTxCount} Today • ${previewMetrics.totalTxCount} Total`,
          primarySub: 'Photo / PDF / Excel import with batch Undo',
          rows: [
            {
              label: 'Total Accounts',
              value: `${previewMetrics.totalAccountsCount} a/c`,
            },
            {
              label: 'Batch Import Undo',
              value: hasBatchUndo ? 'Ready to Undo' : 'Active Shield',
              valueClass: hasBatchUndo ? 'text-amber-700' : 'text-emerald-700',
            },
          ],
        };

      case 'khatabook_pdf':
        return {
          id,
          title: 'Khatabook Import',
          hindiTitle: 'खाताबुक PDF / फोटो इम्पोर्ट',
          accent: 'rose',
          icon: <BookOpenCheck className="h-4 w-4" />,
          primaryLabel: 'Standalone Khatabook Records',
          primaryValue: `${khatabookCount} Entries`,
          primarySub: 'View-only mode · Zero auto impact on main totals',
          rows: [
            {
              label: 'Udhari Bucket A/c',
              value: `${previewMetrics.b2Count} a/c (${formatINR(udhariTotal)})`,
            },
            {
              label: 'Sync Status',
              value: syncLabel,
            },
          ],
        };

      case 'undo_redo':
        return {
          id,
          title: 'Undo / Redo',
          hindiTitle: 'एंट्री व बैच अनडू / रीडू कंट्रोल',
          accent: 'blue',
          icon: <Undo2 className="h-4 w-4" />,
          primaryLabel: 'Reversible Actions Queue',
          primaryValue: `${undoCount} Undo • ${redoCount} Redo`,
          primarySub: 'Exact snapshot & balance rollback',
          rows: [
            {
              label: 'Undo Stack',
              value: `${undoCount} action(s)`,
            },
            {
              label: 'Redo Stack',
              value: `${redoCount} action(s)`,
            },
            {
              label: 'Batch Import Undo',
              value: hasBatchUndo ? 'Available' : 'None',
              valueClass: hasBatchUndo ? 'text-rose-700' : 'text-slate-600',
            },
          ],
        };

      case 'balance_history':
        return {
          id,
          title: 'Balance History',
          hindiTitle: 'तारीख-समय अनुसार बैलेंस स्नैपशॉट',
          accent: 'indigo',
          icon: <History className="h-4 w-4" />,
          primaryLabel: 'Saved Balance Checkpoints',
          primaryValue: `${checkpointsCount} Snapshots`,
          primarySub: 'Restore any past checkpoint safely',
          rows: [
            {
              label: 'Live 24x7 Assets',
              value: `${formatINR(assetsTotal)} Dr.`,
              valueClass: 'text-emerald-700',
            },
            {
              label: 'Total Accounts',
              value: `${previewMetrics.totalAccountsCount} a/c`,
            },
          ],
        };

      case 'live_sync':
        return {
          id,
          title: 'Live Sync',
          hindiTitle: 'Supabase क्लाउड सिंक व UPI अलर्ट्स',
          accent: pendingAlertsCount > 0 ? 'amber' : 'teal',
          icon: <Cloud className="h-4 w-4" />,
          primaryLabel: 'Supabase Real-Time Sync',
          primaryValue:
            pendingAlertsCount > 0 ? `${pendingAlertsCount} Pending Alerts` : syncLabel,
          primarySub: 'Shop ID: DHANLAXMI-SHOP',
          rows: [
            {
              label: 'Connection',
              value: syncLabel,
              valueClass: dbError
                ? 'text-rose-700'
                : syncSource === 'cloud_synced'
                ? 'text-emerald-700'
                : 'text-amber-700',
            },
            {
              label: 'Pending Bank/UPI Alerts',
              value: `${pendingAlertsCount} alert(s)`,
            },
            {
              label: 'Synced Accounts',
              value: `${previewMetrics.totalAccountsCount} a/c`,
            },
          ],
        };

      case 'shop_modules':
      default:
        return {
          id: 'shop_modules',
          title: 'Shop Modules & Overview',
          hindiTitle: 'सभी 11 शॉप मॉड्यूल, AI और रिपोर्ट्स',
          accent: 'indigo',
          icon: <LayoutDashboard className="h-4 w-4" />,
          primaryLabel: 'Net Shuddh Hisab',
          primaryValue: formatINR(previewMetrics.netShuddhHisab),
          primarySub: `11 Modules • ${previewMetrics.totalAccountsCount} A/c • ${previewMetrics.totalTxCount} Txns`,
          rows: [
            {
              label: '24x7 Assets',
              value: `${formatINR(assetsTotal)} Dr.`,
              valueClass: 'text-emerald-700',
            },
            {
              label: 'Udhari (Market)',
              value: formatINR(udhariTotal),
              valueClass: 'text-amber-700',
            },
            {
              label: 'Loans / Dena',
              value: `${formatINR(loansTotal)} Cr.`,
              valueClass: 'text-indigo-700',
            },
          ],
        };
    }
  };

  const openPreviewForElement = (
    id: LeftMenuOptionId,
    el: HTMLElement,
    fromTouch = false
  ) => {
    cancelCloseTimer();
    const rect = el.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const cardHeight = 250;
    const cardWidth = 288;

    const top = Math.max(64, Math.min(rect.top - 12, viewportH - cardHeight - 16));
    const left =
      viewportW < 768
        ? Math.min(rect.right + 6, Math.max(10, viewportW - cardWidth - 10))
        : Math.min(rect.right + 10, viewportW - cardWidth - 16);

    setPreviewState({ id, top, left, fromTouch });
  };

  const handleOpenOption = (id: LeftMenuOptionId) => {
    cancelCloseTimer();
    setPreviewState(null);
    onSelectOption(id);
    if (mobileOpen) onCloseMobile();
  };

  const handleItemTouchStart = (id: LeftMenuOptionId, el: HTMLElement) => {
    longPressTriggeredRef.current = false;
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
    }
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      openPreviewForElement(id, el, true);
    }, 260);
  };

  const clearItemTouchTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleItemClick = (
    id: LeftMenuOptionId,
    el: HTMLElement,
    isMobileRail: boolean
  ) => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    // On mobile peek mode: 1st tap shows preview card, 2nd tap on same option opens it!
    if (isMobileRail && mobilePeekMode) {
      if (previewState?.id === id) {
        handleOpenOption(id);
      } else {
        openPreviewForElement(id, el, true);
      }
      return;
    }
    handleOpenOption(id);
  };

  const activePreview = previewState ? getPreviewData(previewState.id) : null;

  const renderDesktopMenu = (isDrawer: boolean) => (
    <div className="flex flex-col h-full bg-white text-slate-900">
      {isDrawer && (
        <div className="flex items-center justify-between gap-2 border-b border-blue-200 px-3.5 py-3 bg-gradient-to-r from-blue-700 via-indigo-700 to-blue-600 text-white">
          <div className="min-w-0">
            <div className="text-sm font-extrabold leading-tight">Dhanlaxmi Smart Hisab</div>
            <div className="text-[11px] text-blue-100 leading-tight mt-0.5">
              Hold any option to peek • Tap to open
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onToggleMobileRailHidden && (
              <button
                type="button"
                onClick={onToggleMobileRailHidden}
                className="inline-flex items-center gap-1 rounded-lg border border-white/25 bg-white/15 px-2 py-1 text-[10px] font-bold text-white hover:bg-white/25 whitespace-nowrap"
              >
                {mobileRailHidden ? (
                  <>
                    <PanelLeftOpen className="h-3.5 w-3.5" />
                    <span>Show Sidebar</span>
                  </>
                ) : (
                  <>
                    <PanelLeftClose className="h-3.5 w-3.5" />
                    <span>Hide Sidebar</span>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onCloseMobile}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 text-white hover:bg-white/25"
              aria-label="Close left menu"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {isDrawer && (
        <div className="border-b border-slate-100 px-3 py-2 bg-slate-50/70">
          <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Operator
          </div>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-white p-1 border border-slate-200">
            {(['Suraj', 'Sanjay', 'Bhai'] as StaffMember[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onChangeStaff(s)}
                className={`min-h-[32px] rounded-lg text-xs font-bold transition-colors ${
                  staff === s ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      )}

      <nav
        aria-label="Workspace Options"
        className="flex-1 overflow-y-auto px-3 py-3 space-y-3"
      >
        {isDrawer && (
          <button
            type="button"
            onClick={() => handleOpenOption('dashboard_overview')}
            className={`flex w-full min-h-[40px] items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
              activeOption === 'dashboard_overview'
                ? 'border-blue-600 bg-blue-600 text-white'
                : 'border-blue-200 bg-blue-50/70 text-blue-950'
            }`}
          >
            <LayoutDashboard className="h-4 w-4 shrink-0" />
            <span>Dashboard Overview</span>
          </button>
        )}

        {groups.map((group) => (
          <div key={group.title} className="space-y-1.5">
            {/* Soft Light-Mode Pastel Group Header Strip */}
            <div
              className={`rounded-lg px-2.5 py-1 text-[10px] font-extrabold tracking-wide uppercase ${group.headerGradient}`}
            >
              {group.title}
            </div>

            {/* Clean Single-Column Vertical Items (Effortless Hover-to-Open / Select) */}
            <div className="space-y-1">
              {group.items.map((item) => {
                const isActive = activeOption === item.id;
                const isPreviewed = previewState?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-sidebar-option-btn="true"
                    onMouseEnter={(e) => openPreviewForElement(item.id, e.currentTarget)}
                    onMouseLeave={scheduleClosePreview}
                    onFocus={(e) => openPreviewForElement(item.id, e.currentTarget)}
                    onBlur={scheduleClosePreview}
                    onTouchStart={(e) => handleItemTouchStart(item.id, e.currentTarget)}
                    onTouchEnd={clearItemTouchTimer}
                    onTouchCancel={clearItemTouchTimer}
                    onClick={(e) => handleItemClick(item.id, e.currentTarget, isDrawer)}
                    className={`flex w-full items-center gap-2 rounded-xl border px-2 py-1.5 text-left transition-all ${
                      isActive
                        ? DESKTOP_ACTIVE_ITEM[item.accent]
                        : isPreviewed
                        ? 'border-blue-300 bg-sky-50/80 text-slate-900 shadow-2xs'
                        : 'border-transparent bg-white text-slate-800 hover:border-blue-200 hover:bg-sky-50/50'
                    }`}
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg shadow-2xs ${
                        ICON_TILE_SOLID[item.accent]
                      }`}
                    >
                      {item.icon}
                    </span>
                    <span className="min-w-0 flex-1 flex items-center justify-between gap-1.5">
                      <span
                        className={`text-[11px] font-bold leading-snug text-slate-900 ${
                          isDrawer ? 'whitespace-normal break-words' : 'truncate'
                        }`}
                      >
                        {item.label}{' '}
                        <span className="font-medium text-slate-500">({item.hindiLabel})</span>
                      </span>
                      {isActive ? (
                        <span className="shrink-0 text-[9px] font-extrabold text-blue-700">
                          Active
                        </span>
                      ) : item.subNote ? (
                        <span className="shrink-0 text-[9px] font-semibold text-emerald-700 whitespace-nowrap">
                          {item.subNote}
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        {/* Bottom Separated OVERVIEW Section with Rainbow Divider + Rainbow Border Card */}
        <div className="pt-2 space-y-2">
          <div className="h-[2px] w-full rounded-full bg-gradient-to-r from-blue-500 via-emerald-400 via-amber-400 to-rose-500" />
          <div className="text-[10px] font-extrabold tracking-wider text-slate-500 px-0.5">
            OVERVIEW
          </div>
          <div className="rounded-xl p-[1.5px] bg-gradient-to-r from-blue-500 via-teal-400 via-amber-400 to-fuchsia-500 shadow-xs">
            <button
              type="button"
              data-sidebar-option-btn="true"
              onMouseEnter={(e) => openPreviewForElement('shop_modules', e.currentTarget)}
              onMouseLeave={scheduleClosePreview}
              onFocus={(e) => openPreviewForElement('shop_modules', e.currentTarget)}
              onBlur={scheduleClosePreview}
              onTouchStart={(e) => handleItemTouchStart('shop_modules', e.currentTarget)}
              onTouchEnd={clearItemTouchTimer}
              onTouchCancel={clearItemTouchTimer}
              onClick={(e) => handleItemClick('shop_modules', e.currentTarget, isDrawer)}
              className={`flex w-full items-center gap-2.5 rounded-[10.5px] px-3 py-2 text-left text-xs font-bold transition-colors ${
                activeOption === 'shop_modules'
                  ? 'bg-gradient-to-r from-indigo-50 via-sky-50 to-emerald-50 text-indigo-950'
                  : 'bg-white text-slate-900 hover:bg-slate-50'
              }`}
            >
              <span className="grid grid-cols-2 gap-0.5 shrink-0">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-blue-500" />
                <span className="h-2.5 w-2.5 rounded-[3px] bg-amber-400" />
                <span className="h-2.5 w-2.5 rounded-[3px] bg-emerald-500" />
                <span className="h-2.5 w-2.5 rounded-[3px] bg-rose-500" />
              </span>
              <span className={isDrawer ? 'whitespace-normal break-words leading-snug' : 'truncate'}>
                Shop Modules &amp; Overview
              </span>
            </button>
          </div>
        </div>
      </nav>

      {/* Bottom Staff & Shop ID Footer */}
      <div className="border-t border-slate-200/80 bg-white px-3 py-2.5 text-[10px] font-medium text-slate-500">
        {staff === 'Suraj' ? 'Suraj Kumar' : staff} (Staff) • Shop ID: DHANLAXMI-SHOP
      </div>
    </div>
  );

  const isMobileDashboard = activeOption === 'dashboard_overview';

  return (
    <>
      {/* Desktop Sticky Left Sidebar */}
      <aside className="hidden md:flex w-[272px] shrink-0 flex-col border-r border-slate-200/90 bg-white sticky top-[61px] h-[calc(100vh-61px)] no-print">
        {renderDesktopMenu(false)}
      </aside>

      {/* Mobile Divided Left Rail (Hidden on tap for wide mobile screen) */}
      {!mobileRailHidden && (
        <aside
          aria-label="Mobile Left Rail"
          className={`md:hidden flex shrink-0 flex-col border-r border-slate-200/80 bg-white/95 backdrop-blur-md sticky top-[76px] h-[calc(100vh-76px)] overflow-y-auto px-1.5 py-2 gap-2 no-print transition-all ${
            isMobileDashboard ? 'w-[144px]' : 'w-[84px]'
          }`}
        >
          {/* Dedicated Hide Sidebar Control on Rail */}
          {onToggleMobileRailHidden && (
            <button
              type="button"
              onClick={onToggleMobileRailHidden}
              className="flex items-center justify-center gap-1 rounded-xl border border-slate-300 bg-slate-100 py-1.5 px-1.5 text-[10px] font-extrabold text-slate-800 hover:bg-slate-200 shrink-0 leading-tight text-center whitespace-normal"
            >
              <PanelLeftClose className="h-3.5 w-3.5 shrink-0 text-blue-700" />
              <span>{isMobileDashboard ? 'Hide Sidebar' : 'Hide'}</span>
            </button>
          )}

          {/* Compact Tap-to-Peek Toggle on Mobile Rail */}
          <button
            type="button"
            onClick={() => {
              setMobilePeekMode((v) => !v);
              setPreviewState(null);
            }}
            title="When Peek is ON, tapping any option shows its live balance card first without leaving the screen"
            className={`flex items-center justify-center gap-1 rounded-xl border py-1 px-1.5 text-[10px] font-extrabold transition-colors shrink-0 leading-tight text-center ${
              mobilePeekMode
                ? 'border-blue-600 bg-blue-600 text-white shadow-2xs'
                : 'border-sky-200 bg-sky-50/80 text-blue-900'
            }`}
          >
            <Eye className="h-3 w-3 shrink-0" />
            <span className="whitespace-normal">
              {isMobileDashboard
                ? mobilePeekMode
                  ? 'Peek: ON'
                  : 'Tap Peek'
                : 'Peek'}
            </span>
          </button>

          {!isMobileDashboard && (
            <button
              type="button"
              onClick={() => handleOpenOption('dashboard_overview')}
              className="flex flex-col items-center justify-center gap-0.5 rounded-xl border border-blue-200 bg-blue-50 py-1.5 px-1 text-[10px] font-extrabold text-blue-900 shrink-0"
            >
              <LayoutDashboard className="h-3.5 w-3.5 shrink-0" />
              <span className="w-full text-center leading-tight whitespace-normal">Home</span>
            </button>
          )}

          {groups.map((group) => (
            <div
              key={`rail_${group.title}`}
              className={`rounded-xl border p-1.5 space-y-1 shrink-0 shadow-2xs ${group.mobileGroupBorder}`}
            >
              <div className="px-0.5 text-[9.5px] font-extrabold tracking-tight text-slate-800 leading-tight whitespace-normal break-words">
                {isMobileDashboard ? group.title : group.title.split(' ')[0]}
              </div>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const isActive = activeOption === item.id;
                  const isPreviewed = previewState?.id === item.id;
                  return (
                    <button
                      key={`rail_item_${item.id}`}
                      type="button"
                      data-sidebar-option-btn="true"
                      onMouseEnter={(e) => openPreviewForElement(item.id, e.currentTarget)}
                      onMouseLeave={scheduleClosePreview}
                      onFocus={(e) => openPreviewForElement(item.id, e.currentTarget)}
                      onBlur={scheduleClosePreview}
                      onTouchStart={(e) => handleItemTouchStart(item.id, e.currentTarget)}
                      onTouchEnd={clearItemTouchTimer}
                      onTouchCancel={clearItemTouchTimer}
                      onClick={(e) => handleItemClick(item.id, e.currentTarget, true)}
                      className={`flex w-full items-center rounded-lg px-1.5 py-1.5 text-left transition-colors ${
                        isMobileDashboard ? 'gap-1.5' : 'flex-col justify-center gap-1 py-1.5 px-1'
                      } ${
                        isActive
                          ? MOBILE_ACTIVE_ROW[item.accent]
                          : isPreviewed
                          ? 'bg-sky-100 text-blue-950 ring-1 ring-blue-400'
                          : 'bg-transparent text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`flex shrink-0 items-center justify-center rounded-md ${
                          isMobileDashboard ? 'h-5 w-5' : 'h-6 w-6'
                        } ${isActive ? 'bg-white/20 text-white' : ICON_TILE_SOLID[item.accent]}`}
                      >
                        {item.icon}
                      </span>
                      {isMobileDashboard ? (
                        <span className="min-w-0 flex-1">
                          <span className="block text-[10.5px] font-bold leading-tight whitespace-normal break-words">
                            {item.shortLabel}
                          </span>
                          <span
                            className={`block text-[8.5px] leading-tight whitespace-normal break-words mt-0.5 ${
                              isActive ? 'text-white/90' : 'text-slate-500'
                            }`}
                          >
                            {item.hindiLabel}
                          </span>
                        </span>
                      ) : (
                        <span className="w-full text-center text-[9px] font-bold leading-tight whitespace-normal break-words">
                          {item.shortLabel}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Bottom Rainbow OVERVIEW Card on Mobile Rail */}
          <div className="mt-auto pt-1 space-y-1 shrink-0">
            <div className="h-[2px] w-full rounded-full bg-gradient-to-r from-blue-500 via-emerald-400 via-amber-400 to-rose-500" />
            {isMobileDashboard && (
              <div className="px-0.5 text-[9px] font-extrabold tracking-wide text-slate-700">
                OVERVIEW
              </div>
            )}
            <div className="rounded-xl p-[1.5px] bg-gradient-to-r from-blue-500 via-teal-400 via-amber-400 to-fuchsia-500">
              <button
                type="button"
                data-sidebar-option-btn="true"
                onMouseEnter={(e) => openPreviewForElement('shop_modules', e.currentTarget)}
                onMouseLeave={scheduleClosePreview}
                onFocus={(e) => openPreviewForElement('shop_modules', e.currentTarget)}
                onBlur={scheduleClosePreview}
                onTouchStart={(e) => handleItemTouchStart('shop_modules', e.currentTarget)}
                onTouchEnd={clearItemTouchTimer}
                onTouchCancel={clearItemTouchTimer}
                onClick={(e) => handleItemClick('shop_modules', e.currentTarget, true)}
                className={`flex w-full items-center rounded-[10px] bg-white px-1.5 py-1.5 text-left transition-colors ${
                  isMobileDashboard ? 'gap-1.5' : 'flex-col justify-center gap-0.5'
                } ${activeOption === 'shop_modules' ? 'bg-indigo-50' : ''}`}
              >
                <span className="grid grid-cols-2 gap-0.5 shrink-0">
                  <span className="h-2 w-2 rounded-[2px] bg-blue-500" />
                  <span className="h-2 w-2 rounded-[2px] bg-amber-400" />
                  <span className="h-2 w-2 rounded-[2px] bg-emerald-500" />
                  <span className="h-2 w-2 rounded-[2px] bg-rose-500" />
                </span>
                {isMobileDashboard ? (
                  <span className="min-w-0 flex-1">
                    <span className="block text-[9.5px] font-bold leading-tight text-slate-900 whitespace-normal break-words">
                      Shop Modules
                    </span>
                    <span className="block text-[8.5px] leading-tight text-slate-500 whitespace-normal break-words">
                      &amp; Overview
                    </span>
                  </span>
                ) : (
                  <span className="text-[9px] font-bold text-slate-800 leading-tight whitespace-normal w-full text-center">
                    Overview
                  </span>
                )}
              </button>
            </div>
          </div>
        </aside>
      )}

      {/* Mobile Slide-Over Drawer (Full Bilingual Menu) */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden no-print">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex h-full w-[310px] max-w-[90vw] flex-col bg-white border-r border-blue-200 shadow-2xl">
            {renderDesktopMenu(true)}
          </aside>
        </div>
      )}

      {/* Floating Live Balance & Summary Preview Popover Card */}
      {previewState && activePreview && (
        <div
          data-sidebar-preview-card="true"
          role="dialog"
          aria-label={`${activePreview.title} live preview`}
          onMouseEnter={cancelCloseTimer}
          onMouseLeave={scheduleClosePreview}
          style={{
            top: `${previewState.top}px`,
            left: `${previewState.left}px`,
          }}
          className={`fixed z-50 w-[280px] sm:w-[292px] max-w-[calc(100vw-20px)] rounded-2xl border shadow-2xl overflow-hidden no-print ${PREVIEW_SURFACE_TINT[activePreview.accent]}`}
        >
          {/* Colored Gradient Header */}
          <div
            className={`flex items-center justify-between gap-2 px-3.5 py-2.5 text-white bg-gradient-to-r ${PREVIEW_HEADER_GRADIENT[activePreview.accent]}`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/20">
                {activePreview.icon}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-extrabold leading-tight">
                  {activePreview.title}
                </div>
                <div className="text-[10px] text-white/90 leading-tight mt-0.5">
                  {activePreview.hindiTitle}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPreviewState(null)}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/15 text-white hover:bg-white/25"
              aria-label="Close live preview"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Primary Live Balance / Count Metric */}
          <div className="p-3.5 space-y-3">
            <div className="rounded-xl border border-slate-200/80 bg-white/90 px-3 py-2 shadow-2xs">
              <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                {activePreview.primaryLabel}
              </div>
              <div
                className={`mt-0.5 font-mono text-base font-extrabold tabular-nums break-words ${PREVIEW_VALUE_TONE[activePreview.accent]}`}
              >
                {activePreview.primaryValue}
              </div>
              {activePreview.primarySub && (
                <div className="mt-0.5 text-[11px] font-medium text-slate-600 leading-snug">
                  {activePreview.primarySub}
                </div>
              )}
            </div>

            {/* Live Breakdown Rows */}
            <div className="space-y-1.5 text-xs">
              {activePreview.rows.map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between gap-2 rounded-lg bg-white/75 px-2.5 py-1.5 border border-slate-200/60"
                >
                  <span className="text-[11px] font-semibold text-slate-600 leading-snug">
                    {row.label}
                  </span>
                  <span
                    className={`font-mono text-[11px] font-bold tabular-nums shrink-0 ${
                      row.valueClass || 'text-slate-900'
                    }`}
                  >
                    {row.value}
                  </span>
                </div>
              ))}
            </div>

            {/* Action CTA to Open Focused View */}
            <button
              type="button"
              onClick={() => handleOpenOption(activePreview.id)}
              className={`flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r py-2 px-3 text-xs font-extrabold text-white shadow-xs transition-opacity hover:opacity-95 ${PREVIEW_HEADER_GRADIENT[activePreview.accent]}`}
            >
              <span>Open {activePreview.title}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </>
  );
};
