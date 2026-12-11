import React from 'react';
import {
  ArrowLeftRight,
  Banknote,
  BookOpenCheck,
  Camera,
  Cloud,
  CreditCard,
  FileCheck2,
  History,
  Landmark,
  LayoutDashboard,
  LayoutGrid,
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
import type { LeftMenuOptionId, StaffMember } from '../types/hisab';
import { formatINR } from '../lib/accounting';

export const LEFT_MENU_OPTION_LABELS: Record<LeftMenuOptionId, string> = {
  dashboard_overview: 'Dashboard Overview',
  aeps_withdrawal: 'AEPS Withdrawal',
  upi_transfer: 'UPI Transfer',
  dmt_transfer: 'DMT Send / Transfer',
  credit_debit_card: 'Credit / Debit Card',
  assets_24x7: '24×7 Assets',
  udhari_market: 'Udhari (Market)',
  loans_dena: 'Loans / Dena',
  vyapar_comm: 'Vyapar (Comm)',
  cash_galla: 'Cash Galla',
  customer_kyc: 'Customer KYC',
  cross_person: 'Cross-Person',
  photo_sign: 'Photo & Sign',
  gov_docs: 'Gov Docs',
  customer_register: 'Customer Register',
  rozamel_scan: 'Rozamel Scan',
  khatabook_pdf: 'Khatabook PDF',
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
  staff: StaffMember;
  onChangeStaff: (staff: StaffMember) => void;
  // Live badges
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
}

type AccentTone = 'blue' | 'rose' | 'emerald' | 'teal' | 'amber' | 'indigo' | 'violet' | 'cyan';

interface MenuItemDef {
  id: LeftMenuOptionId;
  label: string;
  icon: React.ReactNode;
  badge?: string;
  accent: AccentTone;
}

interface MenuGroupDef {
  title: string;
  headerBg: string;
  headerText: string;
  groupSurface: string;
  items: MenuItemDef[];
}

const ICON_BOX_INACTIVE: Record<AccentTone, string> = {
  blue: 'bg-blue-100 text-blue-700',
  rose: 'bg-rose-100 text-rose-700',
  emerald: 'bg-emerald-100 text-emerald-700',
  teal: 'bg-teal-100 text-teal-700',
  amber: 'bg-amber-100 text-amber-700',
  indigo: 'bg-indigo-100 text-indigo-700',
  violet: 'bg-violet-100 text-violet-700',
  cyan: 'bg-cyan-100 text-cyan-700',
};

const ACTIVE_ROW_CLASSES: Record<AccentTone, string> = {
  blue: 'bg-blue-600 text-white border-blue-600 shadow-xs',
  rose: 'bg-rose-600 text-white border-rose-600 shadow-xs',
  emerald: 'bg-emerald-600 text-white border-emerald-600 shadow-xs',
  teal: 'bg-teal-600 text-white border-teal-600 shadow-xs',
  amber: 'bg-amber-600 text-white border-amber-600 shadow-xs',
  indigo: 'bg-indigo-600 text-white border-indigo-600 shadow-xs',
  violet: 'bg-violet-600 text-white border-violet-600 shadow-xs',
  cyan: 'bg-cyan-600 text-white border-cyan-600 shadow-xs',
};

const INACTIVE_ROW_HOVER: Record<AccentTone, string> = {
  blue: 'hover:border-blue-200 hover:bg-blue-50/70',
  rose: 'hover:border-rose-200 hover:bg-rose-50/70',
  emerald: 'hover:border-emerald-200 hover:bg-emerald-50/70',
  teal: 'hover:border-teal-200 hover:bg-teal-50/70',
  amber: 'hover:border-amber-200 hover:bg-amber-50/70',
  indigo: 'hover:border-indigo-200 hover:bg-indigo-50/70',
  violet: 'hover:border-violet-200 hover:bg-violet-50/70',
  cyan: 'hover:border-cyan-200 hover:bg-cyan-50/70',
};

export const VerticalLeftMenu: React.FC<VerticalLeftMenuProps> = ({
  activeOption,
  onSelectOption,
  mobileOpen,
  onCloseMobile,
  staff,
  onChangeStaff,
  assetsTotal,
  udhariTotal,
  loansTotal,
  vyaparTotal,
  cashGallaRaw,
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
}) => {
  const cashGallaDr = -cashGallaRaw;
  const totalUndoBadges = undoCount + redoCount + (hasBatchUndo ? 1 : 0);

  const groups: MenuGroupDef[] = [
    {
      title: 'KIOSK & CARDS',
      headerBg: 'bg-teal-50/90 border-teal-200',
      headerText: 'text-teal-900',
      groupSurface: 'bg-teal-50/25 border-teal-100',
      items: [
        {
          id: 'aeps_withdrawal',
          label: 'AEPS Withdrawal',
          icon: <Banknote className="h-4 w-4 shrink-0" />,
          accent: 'teal',
        },
        {
          id: 'upi_transfer',
          label: 'UPI Transfer',
          icon: <QrCode className="h-4 w-4 shrink-0" />,
          accent: 'emerald',
        },
        {
          id: 'dmt_transfer',
          label: 'DMT Send / Transfer',
          icon: <Send className="h-4 w-4 shrink-0" />,
          accent: 'blue',
        },
        {
          id: 'credit_debit_card',
          label: 'Credit / Debit Card',
          icon: <CreditCard className="h-4 w-4 shrink-0" />,
          accent: 'amber',
        },
      ],
    },
    {
      title: 'HISAB & BUCKETS',
      headerBg: 'bg-blue-50/90 border-blue-200',
      headerText: 'text-blue-900',
      groupSurface: 'bg-blue-50/25 border-blue-100',
      items: [
        {
          id: 'assets_24x7',
          label: '24×7 Assets',
          icon: <Wallet className="h-4 w-4 shrink-0" />,
          badge: formatINR(assetsTotal),
          accent: 'blue',
        },
        {
          id: 'udhari_market',
          label: 'Udhari (Market)',
          icon: <Users className="h-4 w-4 shrink-0" />,
          badge: formatINR(Math.abs(udhariTotal)),
          accent: 'rose',
        },
        {
          id: 'loans_dena',
          label: 'Loans / Dena',
          icon: <Landmark className="h-4 w-4 shrink-0" />,
          badge: formatINR(Math.abs(loansTotal)),
          accent: 'emerald',
        },
        {
          id: 'vyapar_comm',
          label: 'Vyapar (Comm)',
          icon: <TrendingUp className="h-4 w-4 shrink-0" />,
          badge: formatINR(Math.abs(vyaparTotal)),
          accent: 'emerald',
        },
        {
          id: 'cash_galla',
          label: 'Cash Galla',
          icon: <Banknote className="h-4 w-4 shrink-0" />,
          badge: formatINR(Math.abs(cashGallaDr)),
          accent: 'cyan',
        },
      ],
    },
    {
      title: 'CUSTOMER & KYC',
      headerBg: 'bg-indigo-50/90 border-indigo-200',
      headerText: 'text-indigo-900',
      groupSurface: 'bg-indigo-50/25 border-indigo-100',
      items: [
        {
          id: 'customer_kyc',
          label: 'Customer KYC',
          icon: <UserCheck className="h-4 w-4 shrink-0" />,
          badge: String(kycCount),
          accent: 'indigo',
        },
        {
          id: 'cross_person',
          label: 'Cross-Person',
          icon: <ArrowLeftRight className="h-4 w-4 shrink-0" />,
          accent: 'violet',
        },
        {
          id: 'photo_sign',
          label: 'Photo & Sign',
          icon: <Camera className="h-4 w-4 shrink-0" />,
          accent: 'teal',
        },
        {
          id: 'gov_docs',
          label: 'Gov Docs',
          icon: <FileCheck2 className="h-4 w-4 shrink-0" />,
          accent: 'blue',
        },
        {
          id: 'customer_register',
          label: 'Customer Register',
          icon: <Users className="h-4 w-4 shrink-0" />,
          badge: String(registerCount),
          accent: 'cyan',
        },
      ],
    },
    {
      title: 'IMPORT & SYNC',
      headerBg: 'bg-amber-50/90 border-amber-200',
      headerText: 'text-amber-900',
      groupSurface: 'bg-amber-50/25 border-amber-100',
      items: [
        {
          id: 'rozamel_scan',
          label: 'Rozamel Scan',
          icon: <ScanLine className="h-4 w-4 shrink-0" />,
          accent: 'violet',
        },
        {
          id: 'khatabook_pdf',
          label: 'Khatabook PDF',
          icon: <BookOpenCheck className="h-4 w-4 shrink-0" />,
          badge: String(khatabookCount),
          accent: 'rose',
        },
        {
          id: 'undo_redo',
          label: 'Undo / Redo',
          icon:
            undoCount > 0 || redoCount === 0 ? (
              <Undo2 className="h-4 w-4 shrink-0" />
            ) : (
              <Redo2 className="h-4 w-4 shrink-0" />
            ),
          badge: totalUndoBadges > 0 ? String(totalUndoBadges) : undefined,
          accent: 'amber',
        },
        {
          id: 'balance_history',
          label: 'Balance History',
          icon: <History className="h-4 w-4 shrink-0" />,
          badge: checkpointsCount > 0 ? String(checkpointsCount) : undefined,
          accent: 'blue',
        },
        {
          id: 'live_sync',
          label: 'Live Sync',
          icon: <Cloud className="h-4 w-4 shrink-0" />,
          badge:
            pendingAlertsCount > 0
              ? `${pendingAlertsCount} Alert`
              : syncSource === 'cloud_synced'
              ? 'Live'
              : undefined,
          accent: pendingAlertsCount > 0 ? 'amber' : 'emerald',
        },
      ],
    },
  ];

  const handleClick = (id: LeftMenuOptionId) => {
    onSelectOption(id);
    if (mobileOpen) onCloseMobile();
  };

  const renderMenuList = (isMobile: boolean) => (
    <div className="flex flex-col h-full bg-white text-slate-900">
      {isMobile && (
        <div className="flex items-center justify-between border-b border-blue-100 px-4 py-3 bg-gradient-to-r from-blue-50 via-sky-50 to-indigo-50">
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-blue-950 truncate">
              Dhanlaxmi Menu
            </div>
            <div className="text-[11px] font-medium text-blue-700 truncate">
              Tap any option for focused view
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-blue-200 bg-white text-blue-800 hover:bg-blue-50"
            aria-label="Close left menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {isMobile && (
        <div className="border-b border-slate-200 px-3 py-2.5 bg-white">
          <div className="mb-1 text-[10px] font-bold tracking-wider text-slate-500">
            Active Staff
          </div>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-blue-50/70 p-1 border border-blue-100">
            {(['Suraj', 'Sanjay', 'Bhai'] as StaffMember[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onChangeStaff(s)}
                className={`min-h-[34px] rounded-lg text-xs font-bold transition-colors ${
                  staff === s ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-700 hover:bg-white'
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
        className="flex-1 overflow-y-auto px-2.5 py-3 space-y-3 bg-white"
      >
        {/* Top Home Option: Dashboard Overview */}
        <button
          type="button"
          onClick={() => handleClick('dashboard_overview')}
          className={`flex w-full min-h-[44px] items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left text-xs font-bold transition-colors whitespace-nowrap ${
            activeOption === 'dashboard_overview'
              ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
              : 'border-blue-200 bg-blue-50/60 text-blue-950 hover:bg-blue-100/70'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                activeOption === 'dashboard_overview'
                  ? 'bg-white/20 text-white'
                  : 'bg-blue-100 text-blue-700'
              }`}
            >
              <LayoutDashboard className="h-4 w-4 shrink-0" />
            </span>
            <span className="truncate">Dashboard Overview</span>
          </span>
        </button>

        {/* Color-Coded Divided Option Groups */}
        {groups.map((group) => (
          <div
            key={group.title}
            className={`rounded-2xl border overflow-hidden ${group.groupSurface}`}
          >
            <div
              className={`border-b px-3 py-1.5 text-[11px] font-extrabold tracking-wide ${group.headerBg} ${group.headerText}`}
            >
              {group.title}
            </div>
            <div className="p-1.5 space-y-1 bg-white/80">
              {group.items.map((item) => {
                const isActive = activeOption === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleClick(item.id)}
                    className={`flex w-full min-h-[40px] items-center justify-between gap-2 rounded-xl border px-2 py-1.5 text-left text-xs font-bold transition-colors whitespace-nowrap ${
                      isActive
                        ? ACTIVE_ROW_CLASSES[item.accent]
                        : `border-transparent bg-white text-slate-800 ${INACTIVE_ROW_HOVER[item.accent]}`
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                          isActive ? 'bg-white/20 text-white' : ICON_BOX_INACTIVE[item.accent]
                        }`}
                      >
                        {item.icon}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge && (
                      <span
                        className={`rounded-lg px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums shrink-0 ${
                          isActive
                            ? 'bg-white/20 text-white'
                            : 'border border-slate-200 bg-slate-50 text-slate-700'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        {/* Dedicated Bottom Section: Shop Modules & Overview */}
        <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50/40 via-blue-50/30 to-teal-50/40 overflow-hidden">
          <div className="border-b border-indigo-200 bg-gradient-to-r from-indigo-50 via-blue-50 to-teal-50 px-3 py-1.5 text-[11px] font-extrabold tracking-wide text-indigo-950">
            SHOP MODULES &amp; OVERVIEW
          </div>
          <div className="p-1.5 bg-white/85">
            {(() => {
              const isActive = activeOption === 'shop_modules';
              return (
                <button
                  type="button"
                  onClick={() => handleClick('shop_modules')}
                  className={`flex w-full min-h-[42px] items-center justify-between gap-2 rounded-xl border px-2 py-1.5 text-left text-xs font-bold transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'border-transparent bg-white text-slate-800 hover:border-indigo-200 hover:bg-indigo-50/70'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                        isActive ? 'bg-white/20 text-white' : 'bg-indigo-100 text-indigo-700'
                      }`}
                    >
                      <LayoutGrid className="h-4 w-4 shrink-0" />
                    </span>
                    <span className="truncate">Shop Modules &amp; Overview</span>
                  </span>
                  <span
                    className={`rounded-lg px-1.5 py-0.5 font-mono text-[10px] font-bold shrink-0 ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'border border-indigo-200 bg-indigo-50 text-indigo-800'
                    }`}
                  >
                    11
                  </span>
                </button>
              );
            })()}
          </div>
        </div>
      </nav>

      <div className="border-t border-blue-100 bg-gradient-to-r from-sky-50 via-white to-emerald-50 px-3 py-2.5 text-[11px] text-slate-700">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-slate-800 truncate">DHANLAXMI-SHOP</span>
          <span
            className={`font-bold shrink-0 ${
              dbError
                ? 'text-amber-700'
                : syncSource === 'cloud_synced'
                ? 'text-emerald-700'
                : 'text-blue-700'
            }`}
          >
            {dbError ? 'Local Cache' : syncSource === 'cloud_synced' ? 'Cloud Live' : 'Syncing'}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sticky Left Vertical Menu */}
      <aside className="hidden md:flex w-64 shrink-0 flex-col border-r border-blue-100 bg-white sticky top-[57px] h-[calc(100vh-57px)] no-print">
        {renderMenuList(false)}
      </aside>

      {/* Mobile Left Slide-Over Vertical Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden no-print">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col bg-white border-r border-blue-200 shadow-2xl">
            {renderMenuList(true)}
          </aside>
        </div>
      )}
    </>
  );
};
