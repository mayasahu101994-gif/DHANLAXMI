import React, { useState } from 'react';
import {
  AudioLines,
  BarChart2,
  Bell,
  BookOpen,
  BookOpenCheck,
  Bot,
  Calculator,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudOff,
  CloudUpload,
  CreditCard,
  Download,
  FileSpreadsheet,
  FileText,
  History,
  KeyRound,
  Layers,
  Mic,
  QrCode,
  Redo2,
  RefreshCw,
  ScanLine,
  Search,
  Send,
  Smartphone,
  Undo2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { StaffMember } from '../types/hisab';

export type MobileServiceGroupKey = 'kiosk' | 'accounting' | 'customer' | 'tools';

export interface MobileHubProps {
  activeTab: string;
  staff: StaffMember;
  onChangeStaff: (staff: StaffMember) => void;
  // Counts & status
  accountsCount: number;
  khatabookCount: number;
  customerRegisterCount: number;
  walkInKycCount: number;
  pendingAlertsCount: number;
  scannersCount: number;
  recoverableCount: number;
  undoCount: number;
  redoCount: number;
  hasBatchUndo: boolean;
  hasApiKey: boolean;
  syncSource: string;
  bgSyncing: boolean;
  loading: boolean;
  pushingToCloud: boolean;
  downloadingZip: boolean;
  cloudAccountCount: number | null;
  lastSyncedAt: string | null;
  dbError: string;
  // Navigation & action handlers (all existing App handlers preserved)
  onOpenKioskPreset: (
    preset: 'aeps_sbi' | 'aeps_paypoint' | 'aeps_spice' | 'dmt_transfer' | 'credit_card' | 'debit_card' | 'emitra_bill'
  ) => void;
  onOpenUpiHub: (sub: 'scanners' | 'pay') => void;
  onOpenAccounts: (opts?: { sub?: 'buckets' | 'kyc'; bucket?: 'bucket1' | 'bucket2' | 'bucket3' }) => void;
  onOpenLedger: () => void;
  onOpenKhatabook: () => void;
  onOpenClosing: (sub?: 'daily' | 'ca_itr') => void;
  onOpenCustomerRegister: () => void;
  onOpenAlerts: () => void;
  onOpenScanner: (mode: 'universal' | 'khatabook') => void;
  onOpenBalanceHistory: () => void;
  onOpenUndo: () => void;
  onOpenRedo: () => void;
  onOpenBatchUndo: () => void;
  onSyncCloud: () => void;
  onPushCloud: () => void;
  onOpenReports: () => void;
  onSendWhatsApp: () => void;
  onOpenAssistant: () => void;
  onOpenVoice: (mode: 'live' | 'transcribe') => void;
  onOpenApiKeyModal: () => void;
  onDownloadZip: () => void;
}

interface MobileGroupsContentProps extends MobileHubProps {
  defaultOpenAll?: boolean;
  onItemTriggered?: () => void;
}

const MobileGroupedServiceCards: React.FC<MobileGroupsContentProps> = ({
  accountsCount,
  khatabookCount,
  customerRegisterCount,
  walkInKycCount,
  pendingAlertsCount,
  scannersCount,
  recoverableCount,
  undoCount,
  redoCount,
  hasBatchUndo,
  hasApiKey,
  bgSyncing,
  loading,
  pushingToCloud,
  downloadingZip,
  onOpenKioskPreset,
  onOpenUpiHub,
  onOpenAccounts,
  onOpenLedger,
  onOpenKhatabook,
  onOpenClosing,
  onOpenCustomerRegister,
  onOpenAlerts,
  onOpenScanner,
  onOpenBalanceHistory,
  onOpenUndo,
  onOpenRedo,
  onOpenBatchUndo,
  onSyncCloud,
  onPushCloud,
  onOpenReports,
  onSendWhatsApp,
  onOpenAssistant,
  onOpenVoice,
  onOpenApiKeyModal,
  onDownloadZip,
  defaultOpenAll = false,
  onItemTriggered,
}) => {
  const [openGroups, setOpenGroups] = useState<Record<MobileServiceGroupKey, boolean>>({
    kiosk: true,
    accounting: defaultOpenAll,
    customer: defaultOpenAll,
    tools: defaultOpenAll,
  });

  const toggleGroup = (key: MobileServiceGroupKey) => {
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const runAction = (fn: () => void) => {
    fn();
    onItemTriggered?.();
  };

  const groups: Array<{
    key: MobileServiceGroupKey;
    title: string;
    subtitle: string;
    accentClass: string;
    items: Array<{
      id: string;
      label: string;
      sub?: string;
      icon: React.ReactNode;
      tone?: string;
      disabled?: boolean;
      onClick: () => void;
    }>;
  }> = [
    {
      key: 'kiosk',
      title: 'KIOSK & CARDS',
      subtitle: 'AEPS · DMT · UPI · Cards',
      accentClass: 'text-teal-800',
      items: [
        {
          id: 'aeps_sbi',
          label: 'AEPS Withdrawal',
          sub: 'SBI / PayPoint / Spice',
          icon: <Smartphone className="h-4 w-4 text-teal-700 shrink-0" />,
          tone: 'border-teal-200 bg-teal-50/70 text-teal-950',
          onClick: () => runAction(() => onOpenKioskPreset('aeps_sbi')),
        },
        {
          id: 'dmt_transfer',
          label: 'DMT Transfer',
          sub: 'Money Transfer / e-Mitra',
          icon: <Send className="h-4 w-4 text-blue-700 shrink-0" />,
          tone: 'border-blue-200 bg-blue-50/70 text-blue-950',
          onClick: () => runAction(() => onOpenKioskPreset('dmt_transfer')),
        },
        {
          id: 'credit_card',
          label: 'Credit Card',
          sub: 'Cash Diya / Transfer',
          icon: <CreditCard className="h-4 w-4 text-amber-700 shrink-0" />,
          tone: 'border-amber-200 bg-amber-50/70 text-amber-950',
          onClick: () => runAction(() => onOpenKioskPreset('credit_card')),
        },
        {
          id: 'debit_card',
          label: 'Debit Card',
          sub: 'Cash Diya / Transfer',
          icon: <CreditCard className="h-4 w-4 text-cyan-700 shrink-0" />,
          tone: 'border-cyan-200 bg-cyan-50/70 text-cyan-950',
          onClick: () => runAction(() => onOpenKioskPreset('debit_card')),
        },
        {
          id: 'upi_hub',
          label: `UPI & Scanner (${scannersCount})`,
          sub: 'QR Scanners Hub',
          icon: <QrCode className="h-4 w-4 text-emerald-700 shrink-0" />,
          tone: 'border-emerald-200 bg-emerald-50/70 text-emerald-950',
          onClick: () => runAction(() => onOpenUpiHub('scanners')),
        },
        {
          id: 'upi_pay',
          label: 'UPI Transfer / Pay',
          sub: 'Quick Auto Debit',
          icon: <Send className="h-4 w-4 text-rose-700 shrink-0" />,
          tone: 'border-rose-200 bg-rose-50/70 text-rose-950',
          onClick: () => runAction(() => onOpenUpiHub('pay')),
        },
      ],
    },
    {
      key: 'accounting',
      title: 'HISAB & BUCKETS',
      subtitle: `${accountsCount} A/c · Ledger · Khatabook`,
      accentClass: 'text-blue-900',
      items: [
        {
          id: 'b1_assets',
          label: 'Apne Assets',
          sub: 'Blue Dr. Cash/Bank',
          icon: <Wallet className="h-4 w-4 text-blue-700 shrink-0" />,
          tone: 'border-blue-200 bg-blue-50/50 text-blue-950',
          onClick: () => runAction(() => onOpenAccounts({ sub: 'buckets', bucket: 'bucket1' })),
        },
        {
          id: 'b2_udhari',
          label: 'Udhari (Market)',
          sub: 'Red Grahak Len-Den',
          icon: <Users className="h-4 w-4 text-rose-700 shrink-0" />,
          tone: 'border-rose-200 bg-rose-50/50 text-rose-950',
          onClick: () => runAction(() => onOpenAccounts({ sub: 'buckets', bucket: 'bucket2' })),
        },
        {
          id: 'b3_loans',
          label: 'Loans & Finance',
          sub: 'Green Cr. Dena',
          icon: <Layers className="h-4 w-4 text-emerald-700 shrink-0" />,
          tone: 'border-emerald-200 bg-emerald-50/50 text-emerald-950',
          onClick: () => runAction(() => onOpenAccounts({ sub: 'buckets', bucket: 'bucket3' })),
        },
        {
          id: 'full_ledger',
          label: 'Full Ledger',
          sub: 'All Transactions',
          icon: <BookOpen className="h-4 w-4 text-slate-700 shrink-0" />,
          onClick: () => runAction(onOpenLedger),
        },
        {
          id: 'khatabook',
          label: `Khatabook (${khatabookCount})`,
          sub: 'View-Only Vault',
          icon: <BookOpenCheck className="h-4 w-4 text-indigo-700 shrink-0" />,
          tone: 'border-indigo-200 bg-indigo-50/60 text-indigo-950',
          onClick: () => runAction(onOpenKhatabook),
        },
        {
          id: 'closing',
          label: 'Closing & CA/ITR',
          sub: 'Night Tally · P&L',
          icon: <Calculator className="h-4 w-4 text-slate-700 shrink-0" />,
          onClick: () => runAction(() => onOpenClosing('daily')),
        },
      ],
    },
    {
      key: 'customer',
      title: 'CUSTOMER & KYC',
      subtitle: `${customerRegisterCount} Register · ${walkInKycCount} KYC`,
      accentClass: 'text-indigo-900',
      items: [
        {
          id: 'cust_register',
          label: `Cust. Register (${customerRegisterCount})`,
          sub: 'Date-Wise AEPS/UPI/DMT',
          icon: <Users className="h-4 w-4 text-teal-700 shrink-0" />,
          tone: 'border-teal-200 bg-teal-50/70 text-teal-950',
          onClick: () => runAction(onOpenCustomerRegister),
        },
        {
          id: 'cust_kyc',
          label: `KYC Search (${walkInKycCount})`,
          sub: 'Photo, Sign & Gov ID',
          icon: <Search className="h-4 w-4 text-indigo-700 shrink-0" />,
          tone: 'border-indigo-200 bg-indigo-50/70 text-indigo-950',
          onClick: () => runAction(() => onOpenAccounts({ sub: 'kyc' })),
        },
        {
          id: 'alerts',
          label: pendingAlertsCount > 0 ? `Auto-Alerts (${pendingAlertsCount})` : 'Auto-Alerts',
          sub: 'SMS & UPI Webhook',
          icon: <Bell className="h-4 w-4 text-amber-700 shrink-0" />,
          tone:
            pendingAlertsCount > 0
              ? 'border-amber-300 bg-amber-50 text-amber-950'
              : 'border-amber-200 bg-amber-50/40 text-amber-950',
          onClick: () => runAction(onOpenAlerts),
        },
        {
          id: 'ca_itr',
          label: 'CA & ITR Report',
          sub: 'PDF & Excel Pack',
          icon: <FileSpreadsheet className="h-4 w-4 text-emerald-700 shrink-0" />,
          tone: 'border-emerald-200 bg-emerald-50/60 text-emerald-950',
          onClick: () => runAction(onOpenReports),
        },
      ],
    },
    {
      key: 'tools',
      title: 'IMPORT & SYNC',
      subtitle: 'Scanner · Undo/Redo · Cloud · AI',
      accentClass: 'text-amber-900',
      items: [
        {
          id: 'ai_scanner',
          label: 'AI Scanner / Rozamel',
          sub: 'Daybook PDF & Excel',
          icon: <ScanLine className="h-4 w-4 text-blue-700 shrink-0" />,
          onClick: () => runAction(() => onOpenScanner('universal')),
        },
        {
          id: 'kb_import',
          label: 'Import Khatabook',
          sub: 'PDF / Photo Bulk',
          icon: <BookOpenCheck className="h-4 w-4 text-amber-700 shrink-0" />,
          onClick: () => runAction(() => onOpenScanner('khatabook')),
        },
        {
          id: 'bal_history',
          label: recoverableCount > 0 ? `History (${recoverableCount} Rec)` : 'Balance History',
          sub: 'Restore Checkpoint',
          icon: <History className="h-4 w-4 text-blue-700 shrink-0" />,
          onClick: () => runAction(onOpenBalanceHistory),
        },
        {
          id: 'sync_cloud',
          label: bgSyncing || loading ? 'Syncing Cloud...' : 'Sync Cloud',
          sub: 'Pull Mobile ↔ PC',
          icon: <RefreshCw className={`h-4 w-4 text-blue-700 shrink-0 ${loading || bgSyncing ? 'animate-spin' : ''}`} />,
          tone: 'border-blue-200 bg-blue-50/50 text-blue-950',
          disabled: loading || bgSyncing,
          onClick: () => runAction(onSyncCloud),
        },
        {
          id: 'push_cloud',
          label: pushingToCloud ? 'Pushing...' : 'Push to Cloud',
          sub: 'Save Local Snapshot',
          icon: <CloudUpload className="h-4 w-4 text-indigo-700 shrink-0" />,
          disabled: pushingToCloud,
          onClick: () => runAction(onPushCloud),
        },
        ...(undoCount > 0
          ? [
              {
                id: 'undo_last',
                label: `Undo (${undoCount})`,
                sub: 'Revert Last Action',
                icon: <Undo2 className="h-4 w-4 text-amber-800 shrink-0" />,
                tone: 'border-amber-300 bg-amber-50 text-amber-950',
                onClick: () => runAction(onOpenUndo),
              },
            ]
          : []),
        ...(redoCount > 0
          ? [
              {
                id: 'redo_last',
                label: `Redo (${redoCount})`,
                sub: 'Re-apply Undone',
                icon: <Redo2 className="h-4 w-4 text-indigo-800 shrink-0" />,
                tone: 'border-indigo-200 bg-indigo-50 text-indigo-950',
                onClick: () => runAction(onOpenRedo),
              },
            ]
          : []),
        ...(hasBatchUndo
          ? [
              {
                id: 'undo_batch',
                label: 'Undo Entire Batch',
                sub: 'Revert Rozamel Import',
                icon: <Undo2 className="h-4 w-4 text-rose-800 shrink-0" />,
                tone: 'border-rose-300 bg-rose-50 text-rose-950',
                onClick: () => runAction(onOpenBatchUndo),
              },
            ]
          : []),
        {
          id: 'wa_report',
          label: 'WhatsApp Report',
          sub: 'Share Hisab Summary',
          icon: <BarChart2 className="h-4 w-4 text-emerald-700 shrink-0" />,
          tone: 'border-emerald-200 bg-emerald-50/60 text-emerald-950',
          onClick: () => runAction(onSendWhatsApp),
        },
        {
          id: 'ai_chat',
          label: 'AI Chat',
          sub: 'Hisab Assistant',
          icon: <Bot className="h-4 w-4 text-blue-700 shrink-0" />,
          onClick: () => runAction(onOpenAssistant),
        },
        {
          id: 'voice_live',
          label: 'Live Voice',
          sub: 'Hindi Voice Entry',
          icon: <Mic className="h-4 w-4 text-blue-700 shrink-0" />,
          onClick: () => runAction(() => onOpenVoice('live')),
        },
        {
          id: 'transcribe',
          label: 'Transcribe',
          sub: 'Audio to Entry',
          icon: <AudioLines className="h-4 w-4 text-indigo-700 shrink-0" />,
          onClick: () => runAction(() => onOpenVoice('transcribe')),
        },
        {
          id: 'api_key',
          label: 'Set API Key',
          sub: hasApiKey ? 'Gemini Key Ready' : 'Configure Gemini',
          icon: <KeyRound className={`h-4 w-4 shrink-0 ${hasApiKey ? 'text-emerald-700' : 'text-amber-700'}`} />,
          onClick: () => runAction(onOpenApiKeyModal),
        },
        {
          id: 'reports_modal',
          label: 'Export Report',
          sub: 'CA Audit & Ledger PDF',
          icon: <FileText className="h-4 w-4 text-slate-700 shrink-0" />,
          onClick: () => runAction(onOpenReports),
        },
        {
          id: 'download_zip',
          label: downloadingZip ? 'Preparing ZIP...' : 'Download App ZIP',
          sub: 'Full App Backup',
          icon: <Download className="h-4 w-4 text-indigo-700 shrink-0" />,
          disabled: downloadingZip,
          onClick: () => runAction(onDownloadZip),
        },
      ],
    },
  ];

  return (
    <div className="space-y-2.5">
      {groups.map((group) => {
        const isOpen = openGroups[group.key];
        return (
          <section
            key={group.key}
            className="rounded-2xl border border-slate-200 bg-white overflow-hidden"
          >
            <button
              type="button"
              onClick={() => toggleGroup(group.key)}
              className="flex w-full min-h-[48px] items-center justify-between gap-2 px-3.5 py-2.5 text-left active:bg-slate-50 transition-colors"
            >
              <div className="min-w-0 flex-1">
                <div className={`text-sm font-bold truncate ${group.accentClass}`}>
                  {group.title}
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  {group.subtitle} · {group.items.length} tools
                </div>
              </div>
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600 shrink-0">
                {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </span>
            </button>

            {isOpen && (
              <div className="grid grid-cols-2 gap-2 border-t border-slate-100 p-3 bg-slate-50/50">
                {group.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={item.disabled}
                    onClick={item.onClick}
                    className={`flex min-h-[48px] items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors active:scale-[0.99] disabled:opacity-50 ${
                      item.tone || 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    {item.icon}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold leading-tight truncate">{item.label}</div>
                      {item.sub && (
                        <div className="text-[10px] opacity-75 leading-tight truncate mt-0.5">
                          {item.sub}
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
};

export const MobileServiceHub: React.FC<MobileHubProps> = (props) => {
  const [hubExpanded, setHubExpanded] = useState(false);

  return (
    <div className="md:hidden space-y-2.5 no-print">
      {/* Compact Staff & Cloud Sync App Bar */}
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2">
        <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 min-w-0">
          {(['Suraj', 'Sanjay', 'Bhai'] as StaffMember[]).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => props.onChangeStaff(s)}
              className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap ${
                props.staff === s ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {s}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={props.onSyncCloud}
            disabled={props.loading || props.bgSyncing}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-800 disabled:opacity-50"
            title="Sync latest from Cloud"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${props.loading || props.bgSyncing ? 'animate-spin' : ''}`}
            />
            <span>Sync</span>
          </button>
          <button
            type="button"
            onClick={() => setHubExpanded((v) => !v)}
            className={`inline-flex min-h-[36px] items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-bold ${
              hubExpanded
                ? 'border-blue-600 bg-blue-600 text-white'
                : 'border-blue-200 bg-blue-50/70 text-blue-900'
            }`}
          >
            <span>{hubExpanded ? 'Hide Groups' : 'All Services'}</span>
            {hubExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Expandable 4-Group App Launcher on Mobile */}
      {hubExpanded && (
        <MobileGroupedServiceCards
          {...props}
          onItemTriggered={() => setHubExpanded(false)}
        />
      )}
    </div>
  );
};

interface MobileMoreDrawerProps extends MobileHubProps {
  open: boolean;
  onClose: () => void;
}

export const MobileMoreDrawer: React.FC<MobileMoreDrawerProps> = ({
  open,
  onClose,
  ...props
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 md:hidden bg-black/50 backdrop-blur-xs flex items-end"
      onClick={onClose}
    >
      <div
        className="w-full max-h-[86vh] rounded-t-3xl bg-slate-50 border-t border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag Handle & Sheet Header */}
        <div className="bg-white border-b border-slate-200 px-4 pt-2.5 pb-3 shrink-0">
          <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mb-2.5" />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-slate-900 truncate">
                All Shop Services &amp; Tools
              </h2>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mt-0.5">
                {props.syncSource === 'local_cache' || props.dbError ? (
                  <CloudOff className="h-3 w-3 text-amber-700 shrink-0" />
                ) : (
                  <Cloud className="h-3 w-3 text-emerald-700 shrink-0" />
                )}
                <span className="truncate">
                  {props.bgSyncing || props.syncSource === 'syncing'
                    ? 'Syncing Cloud...'
                    : props.syncSource === 'local_cache'
                    ? `Local Cache · ${props.accountsCount} a/c`
                    : `Cloud Synced · ${props.cloudAccountCount ?? props.accountsCount} a/c`}
                  {props.lastSyncedAt
                    ? ` · ${new Date(props.lastSyncedAt).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : ''}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600"
              aria-label="Close services drawer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable 4-Group Grid */}
        <div className="overflow-y-auto p-3.5 pb-8 space-y-3">
          <MobileGroupedServiceCards
            {...props}
            defaultOpenAll={true}
            onItemTriggered={onClose}
          />
        </div>
      </div>
    </div>
  );
};
