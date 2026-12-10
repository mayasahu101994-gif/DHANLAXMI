import React, { useMemo } from 'react';
import { X, FileSpreadsheet, FileText, MessageCircle, Download } from 'lucide-react';
import type { ShopAccount, ShopTransaction, StaffMember } from '../types/hisab';
import {
  computeCaItrSummary,
  exportCaItrAuditExcel,
  exportCaItrAuditPdf,
} from '../lib/exportUtils';
import { formatINR } from '../lib/accounting';
import { downloadVerifiedText, downloadVerifiedZip } from '../lib/downloadBackup';

interface ReportsCenterModalProps {
  open: boolean;
  onClose: () => void;
  accounts: ShopAccount[];
  periodTransactions: ShopTransaction[];
  periodLabel: string;
  staff: StaffMember;
  onOpenClosingTab: () => void;
}

export const ReportsCenterModal: React.FC<ReportsCenterModalProps> = ({
  open,
  onClose,
  accounts,
  periodTransactions,
  periodLabel,
  staff,
  onOpenClosingTab,
}) => {
  const summary = useMemo(
    () => computeCaItrSummary(accounts, periodTransactions, periodLabel),
    [accounts, periodTransactions, periodLabel]
  );

  const [backupBusy, setBackupBusy] = React.useState<'prompt' | 'bundle' | 'zip' | null>(null);
  const [backupError, setBackupError] = React.useState('');

  if (!open) return null;

  const sendWhatsAppSummary = () => {
    const msg = `*DHANLAXMI SMART HISAB AI — REPORT*
Period: ${periodLabel} | Staff: ${staff}

• 🔵 24×7 Apne Assets: ${formatINR(summary.bucket1Assets)}
• 🔴 Udhari: ${formatINR(summary.bucket2Udhari)}
• 🟢 Financer & Loans (Dena): ${formatINR(summary.bucket3Liabilities)}
• ⚖️ *Net Shuddh Hisab:* ${formatINR(summary.netShuddhHisab)}

*P&L (${periodLabel}):*
• Commission Earned: ${formatINR(summary.totalCommissionEarned)}
• Dukan Kharch: ${formatINR(summary.dukanKharchTotal)}
• Loan Byaj (Interest): ${formatINR(summary.loanInterestPaid)}
• Net Est. Profit: ${formatINR(summary.netShopProfit)}`;

    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Universal Reports Center &amp; CA / ITR Suite
            </h3>
            <p className="text-xs text-slate-500">
              Period: {periodLabel} · {periodTransactions.length} transactions · {accounts.length} accounts
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-xs text-slate-500">Commission</div>
              <div className="font-mono text-base font-bold text-emerald-700 tabular-nums mt-0.5">
                {formatINR(summary.totalCommissionEarned)}
              </div>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3">
              <div className="text-xs text-rose-700 font-medium">Dukan Kharch</div>
              <div className="font-mono text-base font-bold text-rose-700 tabular-nums mt-0.5">
                {formatINR(summary.dukanKharchTotal)}
              </div>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
              <div className="text-xs text-emerald-700 font-medium">Loan Byaj</div>
              <div className="font-mono text-base font-bold text-emerald-700 tabular-nums mt-0.5">
                {formatINR(summary.loanInterestPaid)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-xs text-slate-500">Net Profit</div>
              <div className="font-mono text-base font-bold text-slate-900 tabular-nums mt-0.5">
                {formatINR(summary.netShopProfit)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => exportCaItrAuditExcel(accounts, periodTransactions, summary)}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Download CA &amp; ITR Audit Excel (.xlsx)
            </button>

            <button
              type="button"
              onClick={() => exportCaItrAuditPdf(accounts, summary)}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-indigo-700 px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-800"
            >
              <FileText className="h-4 w-4" />
              Download CA &amp; ITR Audit PDF (.pdf)
            </button>

            <button
              type="button"
              onClick={sendWhatsAppSummary}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              <MessageCircle className="h-4 w-4" />
              📤 Send WhatsApp Hisab Report
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenClosingTab();
              }}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Download className="h-4 w-4" />
              Open Night Closing &amp; P&amp;L View
            </button>
          </div>

          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wide text-indigo-900">
                  📦 App Backup — Master Prompt &amp; Full Source Code
                </h4>
                <p className="text-[11px] text-indigo-700">
                  Download your complete prompt specification or full project code as .txt or .zip
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                disabled={backupBusy !== null}
                onClick={async () => {
                  setBackupError('');
                  setBackupBusy('prompt');
                  try {
                    await downloadVerifiedText(
                      '/api/export/master-prompt',
                      '/dhanlaxmi-master-prompt.txt',
                      'dhanlaxmi-master-prompt.txt'
                    );
                  } catch (e) {
                    setBackupError(e instanceof Error ? e.message : 'Download failed');
                  } finally {
                    setBackupBusy(null);
                  }
                }}
                className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-2 text-xs font-semibold text-indigo-900 hover:bg-indigo-100 disabled:opacity-60"
              >
                <FileText className="h-3.5 w-3.5 text-indigo-700" />
                {backupBusy === 'prompt' ? 'Downloading...' : 'Master Prompt (.txt)'}
              </button>
              <button
                type="button"
                disabled={backupBusy !== null}
                onClick={async () => {
                  setBackupError('');
                  setBackupBusy('bundle');
                  try {
                    await downloadVerifiedText(
                      '/api/export/full-code-txt',
                      '/dhanlaxmi-full-code-bundle.txt',
                      'dhanlaxmi-full-code-bundle.txt'
                    );
                  } catch (e) {
                    setBackupError(e instanceof Error ? e.message : 'Download failed');
                  } finally {
                    setBackupBusy(null);
                  }
                }}
                className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-2 text-xs font-semibold text-indigo-900 hover:bg-indigo-100 disabled:opacity-60"
              >
                <FileText className="h-3.5 w-3.5 text-blue-700" />
                {backupBusy === 'bundle' ? 'Downloading...' : 'Prompt + Full Code (.txt)'}
              </button>
              <button
                type="button"
                disabled={backupBusy !== null}
                onClick={async () => {
                  setBackupError('');
                  setBackupBusy('zip');
                  try {
                    await downloadVerifiedZip();
                  } catch (e) {
                    setBackupError(e instanceof Error ? e.message : 'Download failed');
                  } finally {
                    setBackupBusy(null);
                  }
                }}
                className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5" />
                {backupBusy === 'zip' ? 'Preparing ZIP...' : 'Full Source (.zip)'}
              </button>
            </div>
            {backupError && (
              <p className="text-[11px] font-medium text-rose-700">{backupError}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
