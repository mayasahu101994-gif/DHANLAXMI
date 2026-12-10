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

interface MenuItemDef {
  id: LeftMenuOptionId;
  label: string;
  icon: React.ReactNode;
  badge?: string;
  accent?: 'blue' | 'rose' | 'emerald' | 'teal' | 'amber' | 'indigo';
}

interface MenuGroupDef {
  title: string;
  items: MenuItemDef[];
}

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
      title: 'Home',
      items: [
        {
          id: 'dashboard_overview',
          label: 'Dashboard Overview',
          icon: <LayoutDashboard className="h-4 w-4 shrink-0" />,
          accent: 'blue',
        },
      ],
    },
    {
      title: 'Kiosk & Payments',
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
      title: 'Accounting & Buckets',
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
          accent: 'blue',
        },
      ],
    },
    {
      title: 'Customer & KYC',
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
          accent: 'indigo',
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
          accent: 'teal',
        },
      ],
    },
    {
      title: 'Import, History & Sync',
      items: [
        {
          id: 'rozamel_scan',
          label: 'Rozamel Scan',
          icon: <ScanLine className="h-4 w-4 shrink-0" />,
          accent: 'indigo',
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
          icon: undoCount > 0 || redoCount === 0 ? <Undo2 className="h-4 w-4 shrink-0" /> : <Redo2 className="h-4 w-4 shrink-0" />,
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
          badge: pendingAlertsCount > 0 ? `${pendingAlertsCount} Alert` : syncSource === 'cloud_synced' ? 'Live' : undefined,
          accent: pendingAlertsCount > 0 ? 'amber' : 'emerald',
        },
      ],
    },
  ];

  const getActiveClasses = (accent?: MenuItemDef['accent']) => {
    if (accent === 'rose') return 'bg-rose-700 text-white border-rose-700';
    if (accent === 'emerald') return 'bg-emerald-700 text-white border-emerald-700';
    if (accent === 'teal') return 'bg-teal-700 text-white border-teal-700';
    if (accent === 'amber') return 'bg-amber-700 text-white border-amber-700';
    if (accent === 'indigo') return 'bg-indigo-700 text-white border-indigo-700';
    return 'bg-blue-700 text-white border-blue-700';
  };

  const handleClick = (id: LeftMenuOptionId) => {
    onSelectOption(id);
    if (mobileOpen) onCloseMobile();
  };

  const renderMenuList = (isMobile: boolean) => (
    <div className="flex flex-col h-full">
      {isMobile && (
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 bg-slate-50">
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-slate-900 truncate">
              Dhanlaxmi Menu
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              Select any single option
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600"
            aria-label="Close left menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {isMobile && (
        <div className="border-b border-slate-200 px-3 py-2.5 bg-white">
          <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Active Staff
          </div>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
            {(['Suraj', 'Sanjay', 'Bhai'] as StaffMember[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onChangeStaff(s)}
                className={`min-h-[34px] rounded-lg text-xs font-bold transition-colors ${
                  staff === s ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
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
        className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4"
      >
        {groups.map((group) => (
          <div key={group.title} className="space-y-1">
            <div className="px-2.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
              {group.title}
            </div>
            <div className="space-y-1">
              {group.items.map((item) => {
                const isActive = activeOption === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleClick(item.id)}
                    className={`flex w-full min-h-[42px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-bold transition-colors whitespace-nowrap ${
                      isActive
                        ? getActiveClasses(item.accent)
                        : 'border-transparent text-slate-700 hover:border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      {item.icon}
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge && (
                      <span
                        className={`rounded-lg px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums shrink-0 ${
                          isActive
                            ? 'bg-white/20 text-white'
                            : 'border border-slate-200 bg-slate-100 text-slate-700'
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
      </nav>

      <div className="border-t border-slate-200 bg-slate-50/70 px-3 py-2.5 text-[11px] text-slate-600">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold truncate">DHANLAXMI-SHOP</span>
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
      <aside className="hidden md:flex w-64 shrink-0 flex-col border-r border-slate-200 bg-white sticky top-[57px] h-[calc(100vh-57px)] no-print">
        {renderMenuList(false)}
      </aside>

      {/* Mobile Left Slide-Over Vertical Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden no-print">
          <div
            className="fixed inset-0 bg-slate-900/55 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col bg-white border-r border-slate-200 shadow-2xl">
            {renderMenuList(true)}
          </aside>
        </div>
      )}
    </>
  );
};
