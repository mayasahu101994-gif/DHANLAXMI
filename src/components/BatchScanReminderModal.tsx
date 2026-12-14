import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  ClipboardPaste,
  FileSpreadsheet,
  FileUp,
  Loader2,
  Plus,
  ScanLine,
  StopCircle,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { ShopAccount } from '../types/hisab';
import {
  formatINR,
  formatRawBalance,
  getAccountBucket,
  getBaseCategory,
  getSpecialKhataKind,
} from '../lib/accounting';
import {
  addDaysToLocalDate,
  getLocalDateKey,
} from '../lib/remindersAndEmiVault';
import {
  parseEmiRowsFromRawText,
  parseUdhariRowsFromRawText,
  scanEmiFileToRows,
  scanUdhariFileToRows,
  type BatchScanProgress,
  type ScannedEmiRow,
  type ScannedUdhariRow,
} from '../lib/batchListScanner';

export interface BatchEmiImportConfirmPayload {
  items: ScannedEmiRow[];
  sourceSummary: string;
}

export interface BatchUdhariImportConfirmPayload {
  items: ScannedUdhariRow[];
  postingMode: 'balance_only' | 'from_source';
  sourceAccountId?: string;
  sourceSummary: string;
}

interface BatchScanReminderModalProps {
  mode: 'emi' | 'udhari';
  accounts: ShopAccount[];
  onClose: () => void;
  onConfirmEmiImport?: (payload: BatchEmiImportConfirmPayload) => Promise<void>;
  onConfirmUdhariImport?: (payload: BatchUdhariImportConfirmPayload) => Promise<void>;
}

export const BatchScanReminderModal: React.FC<BatchScanReminderModalProps> = ({
  mode,
  accounts,
  onClose,
  onConfirmEmiImport,
  onConfirmUdhariImport,
}) => {
  const isEmi = mode === 'emi';
  const todayKey = getLocalDateKey();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<BatchScanProgress | null>(null);
  const [scanError, setScanError] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [sourceSummary, setSourceSummary] = useState('');

  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');

  const [emiRows, setEmiRows] = useState<ScannedEmiRow[]>([]);
  const [udhariRows, setUdhariRows] = useState<ScannedUdhariRow[]>([]);

  const assetAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => getAccountBucket(a) === 'bucket1' && getSpecialKhataKind(a) === null
      ),
    [accounts]
  );
  const cashGallaAcc = useMemo(
    () =>
      assetAccounts.find((a) => /cash\s*galla/i.test(a.name)) ||
      assetAccounts.find((a) => getBaseCategory(a.category).toLowerCase().includes('cash')) ||
      assetAccounts[0],
    [assetAccounts]
  );

  const [udhariPostingMode, setUdhariPostingMode] = useState<'balance_only' | 'from_source'>(
    'balance_only'
  );
  const [udhariSourceAccountId, setUdhariSourceAccountId] = useState<string>(
    cashGallaAcc?.id || ''
  );
  const [submitting, setSubmitting] = useState(false);

  const existingMatchNames = useMemo(() => {
    const targetBucket = isEmi ? 'bucket3' : 'bucket2';
    return new Map(
      accounts
        .filter((a) => getAccountBucket(a) === targetBucket && getSpecialKhataKind(a) === null)
        .map((a) => [a.name.trim().toLowerCase(), a])
    );
  }, [accounts, isEmi]);

  const handleFilePicked = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setScanError('');
    setWarnings([]);
    setScanning(true);
    setProgress({
      stage: 'reading',
      currentPage: 1,
      totalPages: 1,
      message: `Reading ${file.name}...`,
    });

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      if (isEmi) {
        const res = await scanEmiFileToRows(file, setProgress, ctrl.signal);
        setEmiRows(res.rows);
        setSourceSummary(res.sourceSummary);
        setWarnings(res.warnings);
        if (res.rows.length === 0) {
          setScanError(
            'File se koi valid EMI row nahi mili. Aap "+ Add Row" ya "Paste Text" se turant entries add kar sakte hain.'
          );
        }
      } else {
        const res = await scanUdhariFileToRows(file, setProgress, ctrl.signal);
        setUdhariRows(res.rows);
        setSourceSummary(res.sourceSummary);
        setWarnings(res.warnings);
        if (res.rows.length === 0) {
          setScanError(
            'File se koi valid Udhari row nahi mili. Aap "+ Add Row" ya "Paste Text" se turant entries add kar sakte hain.'
          );
        }
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Scan failed');
    } finally {
      setScanning(false);
      setProgress(null);
      abortRef.current = null;
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (cameraInputRef.current) cameraInputRef.current.value = '';
    }
  };

  const handleParsePastedText = () => {
    setScanError('');
    if (!pasteText.trim()) {
      setScanError('Kripaya list text paste karein.');
      return;
    }
    if (isEmi) {
      const parsed = parseEmiRowsFromRawText(pasteText);
      if (parsed.length === 0) {
        setScanError('Text me valid EMI amount wali line nahi mili.');
        return;
      }
      setEmiRows((prev) => [...prev, ...parsed]);
      setSourceSummary('Pasted EMI Text');
    } else {
      const parsed = parseUdhariRowsFromRawText(pasteText);
      if (parsed.length === 0) {
        setScanError('Text me valid Udhari customer + amount line nahi mili.');
        return;
      }
      setUdhariRows((prev) => [...prev, ...parsed]);
      setSourceSummary('Pasted Udhari List');
    }
    setPasteText('');
    setPasteOpen(false);
  };

  const handleAddBlankRow = () => {
    if (isEmi) {
      setEmiRows((prev) => [
        ...prev,
        {
          id: `emi_manual_${Date.now()}`,
          selected: true,
          title: '',
          partyName: '',
          mobile: '',
          monthlyAmount: 0,
          dueDate: addDaysToLocalDate(todayKey, 5),
          remainingInstallments: 12,
          totalInstallments: 12,
          autoWhatsAppReminder: true,
        },
      ]);
    } else {
      setUdhariRows((prev) => [
        ...prev,
        {
          id: `udh_manual_${Date.now()}`,
          selected: true,
          customerName: '',
          mobile: '',
          amount: 0,
          dueDate: addDaysToLocalDate(todayKey, 7),
          autoWhatsAppReminder: true,
          note: '',
        },
      ]);
    }
  };

  const selectedEmiRows = useMemo(
    () => emiRows.filter((r) => r.selected && r.title.trim() && r.monthlyAmount > 0),
    [emiRows]
  );
  const selectedUdhariRows = useMemo(
    () => udhariRows.filter((r) => r.selected && r.customerName.trim() && r.amount > 0),
    [udhariRows]
  );

  const allSelected = isEmi
    ? emiRows.length > 0 && emiRows.every((r) => r.selected)
    : udhariRows.length > 0 && udhariRows.every((r) => r.selected);

  const toggleAll = () => {
    const nextVal = !allSelected;
    if (isEmi) setEmiRows((prev) => prev.map((r) => ({ ...r, selected: nextVal })));
    else setUdhariRows((prev) => prev.map((r) => ({ ...r, selected: nextVal })));
  };

  const totalSelectedAmount = isEmi
    ? selectedEmiRows.reduce((s, r) => s + Math.max(0, r.monthlyAmount), 0)
    : selectedUdhariRows.reduce((s, r) => s + Math.max(0, r.amount), 0);

  const handleConfirm = async () => {
    setScanError('');
    setSubmitting(true);
    try {
      if (isEmi && onConfirmEmiImport) {
        if (selectedEmiRows.length === 0) {
          throw new Error('Kam se kam 1 valid EMI row select karein.');
        }
        await onConfirmEmiImport({
          items: selectedEmiRows,
          sourceSummary: sourceSummary || 'PDF / Photo EMI Import',
        });
      } else if (!isEmi && onConfirmUdhariImport) {
        if (selectedUdhariRows.length === 0) {
          throw new Error('Kam se kam 1 valid Udhari row select karein.');
        }
        const effectiveSource =
          udhariSourceAccountId || cashGallaAcc?.id || assetAccounts[0]?.id;
        if (udhariPostingMode === 'from_source' && !effectiveSource) {
          throw new Error('Source account (Cash Galla / Bank / Portal) select karein.');
        }
        await onConfirmUdhariImport({
          items: selectedUdhariRows,
          postingMode: udhariPostingMode,
          sourceAccountId: effectiveSource,
          sourceSummary: sourceSummary || 'PDF / Photo Udhari List Import',
        });
      }
      onClose();
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-2 sm:p-4 backdrop-blur-[2px]">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Header */}
        <div
          className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-white ${
            isEmi
              ? 'bg-gradient-to-r from-indigo-600 via-blue-600 to-violet-600'
              : 'bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/20">
              <ScanLine className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold">
                {isEmi
                  ? 'Scan / Upload EMI Schedule (PDF / Photo)'
                  : 'Scan / Upload Udhari List (PDF / Photo)'}
              </h3>
              <p className="text-[11px] text-white/90">
                {isEmi
                  ? 'Auto-extract EMI names, amounts, due dates & set Monthly Reminders + WhatsApp Alerts in 1 batch'
                  : 'Auto-extract Customer Name, Mobile, Amount & Due Date → create Udhari Accounts & WhatsApp Reminders in 1 batch'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-xl bg-white/20 p-1.5 text-white hover:bg-white/30"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-gradient-to-b from-slate-50/70 to-white">
          {/* Upload Controls */}
          <div className="rounded-2xl border-2 border-dashed border-indigo-200 bg-gradient-to-r from-sky-50/80 via-white to-amber-50/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="text-xs sm:text-sm font-extrabold text-slate-900">
                  {isEmi
                    ? 'Upload EMI Schedule PDF, Photo, Screenshot, or Excel/CSV'
                    : 'Upload Handwritten/Printed Udhari Photo, PDF, or Excel/CSV'}
                </div>
                <div className="text-[11px] text-slate-600">
                  Multi-page PDFs &amp; mobile photos supported · Preview &amp; edit every row before posting · Single-click Undo Entire Import
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,image/*,.xlsx,.xls,.csv"
                  onChange={(e) => handleFilePicked(e.target.files)}
                  className="hidden"
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => handleFilePicked(e.target.files)}
                  className="hidden"
                />

                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => fileInputRef.current?.click()}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold text-white shadow-xs transition ${
                    isEmi
                      ? 'bg-indigo-600 hover:bg-indigo-700'
                      : 'bg-amber-600 hover:bg-amber-700'
                  } disabled:opacity-60`}
                >
                  <FileUp className="h-4 w-4" />
                  Choose PDF / Photo
                </button>

                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => cameraInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
                >
                  <Camera className="h-4 w-4 text-blue-600" />
                  Take Photo
                </button>

                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => setPasteOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
                >
                  <ClipboardPaste className="h-4 w-4 text-emerald-600" />
                  Paste List Text
                </button>
              </div>
            </div>

            {pasteOpen && (
              <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                <div className="text-[11px] font-bold text-slate-700">
                  {isEmi
                    ? 'Paste EMI lines (e.g. "Bajaj Bike EMI 4500 2026-12-20 8/12" — 1 per line):'
                    : 'Paste Udhari list lines (e.g. "Ramesh Kumar 9876543210 500 2026-12-20" — 1 per line):'}
                </div>
                <textarea
                  rows={4}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder={
                    isEmi
                      ? 'Bajaj Finserv Bike EMI 4500 2026-12-20 6/12\nHDFC Home Loan 14200 2026-12-25 18/60'
                      : 'Ramesh Sharma 9876543210 500 2026-12-18\nSuresh Patel 9829012345 1200'
                  }
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPasteOpen(false)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleParsePastedText}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    Extract Rows
                  </button>
                </div>
              </div>
            )}

            {scanning && progress && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
                <div className="flex items-center gap-2 font-bold">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                  <span>{progress.message}</span>
                </div>
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white"
                >
                  <StopCircle className="h-3.5 w-3.5" />
                  Stop
                </button>
              </div>
            )}

            {scanError && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
                <span>{scanError}</span>
              </div>
            )}

            {warnings.length > 0 && (
              <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                {warnings.join(' · ')}
              </div>
            )}
          </div>

          {/* Preview & Editable Selection Table */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={toggleAll}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-800 hover:bg-slate-100"
                >
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  {allSelected ? 'Deselect All' : 'Select All'}
                </button>
                <span className="text-xs font-extrabold text-slate-800">
                  {isEmi ? selectedEmiRows.length : selectedUdhariRows.length} Selected
                </span>
                <span className="rounded-lg bg-emerald-100 px-2 py-0.5 font-mono text-xs font-extrabold text-emerald-800">
                  Total: {formatINR(totalSelectedAmount)}
                </span>
                {sourceSummary && (
                  <span className="text-[11px] font-semibold text-slate-500">
                    ({sourceSummary})
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleAddBlankRow}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Row
              </button>
            </div>

            {isEmi ? (
              emiRows.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  <FileSpreadsheet className="mx-auto mb-2 h-8 w-8 text-indigo-300" />
                  Upload an EMI PDF / Photo or click &quot;Add Row&quot; above to preview and batch-set Monthly EMI reminders.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold text-slate-600">
                      <tr>
                        <th className="px-2.5 py-2 w-8">
                          <input type="checkbox" checked={allSelected} onChange={toggleAll} />
                        </th>
                        <th className="px-2.5 py-2">EMI Name / Title</th>
                        <th className="px-2.5 py-2">Party / Lender</th>
                        <th className="px-2.5 py-2">Mobile</th>
                        <th className="px-2.5 py-2 text-right">Monthly ₹</th>
                        <th className="px-2.5 py-2">Monthly Due Date</th>
                        <th className="px-2.5 py-2 text-center">Rem / Total</th>
                        <th className="px-2.5 py-2 text-center">Auto WA</th>
                        <th className="px-2.5 py-2 w-8"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {emiRows.map((row) => {
                        const matchedLoan =
                          existingMatchNames.get(row.title.trim().toLowerCase()) ||
                          existingMatchNames.get(row.partyName.trim().toLowerCase());
                        return (
                          <tr
                            key={row.id}
                            className={row.selected ? 'bg-white' : 'bg-slate-50/70 opacity-60'}
                          >
                            <td className="px-2.5 py-2">
                              <input
                                type="checkbox"
                                checked={row.selected}
                                onChange={(e) =>
                                  setEmiRows((prev) =>
                                    prev.map((x) =>
                                      x.id === row.id ? { ...x, selected: e.target.checked } : x
                                    )
                                  )
                                }
                              />
                            </td>
                            <td className="px-2 py-1.5 min-w-[165px]">
                              <input
                                type="text"
                                value={row.title}
                                placeholder="EMI Title"
                                onChange={(e) =>
                                  setEmiRows((prev) =>
                                    prev.map((x) =>
                                      x.id === row.id ? { ...x, title: e.target.value } : x
                                    )
                                  )
                                }
                                className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs font-bold text-slate-900"
                              />
                              <div className="mt-0.5 text-[10px]">
                                {matchedLoan ? (
                                  <span className="text-blue-700 font-semibold">
                                    ✓ Links to {matchedLoan.name}
                                  </span>
                                ) : (
                                  <span className="text-indigo-600 font-semibold">
                                    + New Bucket 3 Loan A/c
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-2 py-1.5 min-w-[130px]">
                              <input
                                type="text"
                                value={row.partyName}
                                placeholder="Financer"
                                onChange={(e) =>
                                  setEmiRows((prev) =>
                                    prev.map((x) =>
                                      x.id === row.id ? { ...x, partyName: e.target.value } : x
                                    )
                                  )
                                }
                                className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-800"
                              />
                            </td>
                            <td className="px-2 py-1.5 min-w-[115px]">
                              <input
                                type="text"
                                inputMode="tel"
                                value={row.mobile}
                                placeholder="10-digit"
                                onChange={(e) =>
                                  setEmiRows((prev) =>
                                    prev.map((x) =>
                                      x.id === row.id ? { ...x, mobile: e.target.value } : x
                                    )
                                  )
                                }
                                className="w-full rounded-lg border border-slate-200 px-2 py-1 font-mono text-xs text-slate-800"
                              />
                            </td>
                            <td className="px-2 py-1.5 min-w-[100px]">
                              <input
                                type="number"
                                min="0"
                                value={row.monthlyAmount || ''}
                                onChange={(e) =>
                                  setEmiRows((prev) =>
                                    prev.map((x) =>
                                      x.id === row.id
                                        ? { ...x, monthlyAmount: Number(e.target.value || 0) }
                                        : x
                                    )
                                  )
                                }
                                className="w-full rounded-lg border border-slate-200 px-2 py-1 text-right font-mono text-xs font-extrabold text-slate-900"
                              />
                            </td>
                            <td className="px-2 py-1.5 min-w-[135px]">
                              <input
                                type="date"
                                value={row.dueDate}
                                onChange={(e) =>
                                  setEmiRows((prev) =>
                                    prev.map((x) =>
                                      x.id === row.id ? { ...x, dueDate: e.target.value } : x
                                    )
                                  )
                                }
                                className="w-full rounded-lg border border-slate-200 px-2 py-1 font-mono text-xs text-slate-800"
                              />
                            </td>
                            <td className="px-2 py-1.5 min-w-[105px]">
                              <div className="flex items-center gap-1 justify-center">
                                <input
                                  type="number"
                                  min="1"
                                  value={row.remainingInstallments}
                                  onChange={(e) => {
                                    const rem = Math.max(1, Number(e.target.value || 1));
                                    setEmiRows((prev) =>
                                      prev.map((x) =>
                                        x.id === row.id
                                          ? {
                                              ...x,
                                              remainingInstallments: rem,
                                              totalInstallments: Math.max(rem, x.totalInstallments),
                                            }
                                          : x
                                      )
                                    );
                                  }}
                                  className="w-11 rounded-lg border border-slate-200 px-1 py-1 text-center font-mono text-xs"
                                />
                                <span className="text-slate-400">/</span>
                                <input
                                  type="number"
                                  min="1"
                                  value={row.totalInstallments}
                                  onChange={(e) => {
                                    const tot = Math.max(1, Number(e.target.value || 1));
                                    setEmiRows((prev) =>
                                      prev.map((x) =>
                                        x.id === row.id
                                          ? {
                                              ...x,
                                              totalInstallments: tot,
                                              remainingInstallments: Math.min(
                                                x.remainingInstallments,
                                                tot
                                              ),
                                            }
                                          : x
                                      )
                                    );
                                  }}
                                  className="w-11 rounded-lg border border-slate-200 px-1 py-1 text-center font-mono text-xs"
                                />
                              </div>
                            </td>
                            <td className="px-2 py-1.5 text-center">
                              <input
                                type="checkbox"
                                checked={row.autoWhatsAppReminder}
                                onChange={(e) =>
                                  setEmiRows((prev) =>
                                    prev.map((x) =>
                                      x.id === row.id
                                        ? { ...x, autoWhatsAppReminder: e.target.checked }
                                        : x
                                    )
                                  )
                                }
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setEmiRows((prev) => prev.filter((x) => x.id !== row.id))
                                }
                                className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : udhariRows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <FileSpreadsheet className="mx-auto mb-2 h-8 w-8 text-amber-300" />
                Upload a handwritten or printed Udhari List (Photo / PDF) or click &quot;Add Row&quot; to auto-create Customer Udhari Accounts &amp; WhatsApp Reminders.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold text-slate-600">
                    <tr>
                      <th className="px-2.5 py-2 w-8">
                        <input type="checkbox" checked={allSelected} onChange={toggleAll} />
                      </th>
                      <th className="px-2.5 py-2">Customer Name</th>
                      <th className="px-2.5 py-2">Mobile Number</th>
                      <th className="px-2.5 py-2 text-right">Udhari ₹</th>
                      <th className="px-2.5 py-2">Due Date Reminder</th>
                      <th className="px-2.5 py-2 text-center">Auto WA</th>
                      <th className="px-2.5 py-2">Note</th>
                      <th className="px-2.5 py-2 w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {udhariRows.map((row) => {
                      const matchedAcc = existingMatchNames.get(
                        row.customerName.trim().toLowerCase()
                      );
                      return (
                        <tr
                          key={row.id}
                          className={row.selected ? 'bg-white' : 'bg-slate-50/70 opacity-60'}
                        >
                          <td className="px-2.5 py-2">
                            <input
                              type="checkbox"
                              checked={row.selected}
                              onChange={(e) =>
                                setUdhariRows((prev) =>
                                  prev.map((x) =>
                                    x.id === row.id ? { ...x, selected: e.target.checked } : x
                                  )
                                )
                              }
                            />
                          </td>
                          <td className="px-2 py-1.5 min-w-[165px]">
                            <input
                              type="text"
                              value={row.customerName}
                              placeholder="Customer Name"
                              onChange={(e) =>
                                setUdhariRows((prev) =>
                                  prev.map((x) =>
                                    x.id === row.id ? { ...x, customerName: e.target.value } : x
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs font-bold text-slate-900"
                            />
                            <div className="mt-0.5 text-[10px]">
                              {matchedAcc ? (
                                <span className="text-emerald-700 font-semibold">
                                  ✓ Matches {matchedAcc.name} ({formatRawBalance(matchedAcc.balance)})
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-0.5 text-amber-700 font-semibold">
                                  <UserPlus className="h-2.5 w-2.5" /> New Udhari A/c
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-1.5 min-w-[120px]">
                            <input
                              type="text"
                              inputMode="tel"
                              value={row.mobile}
                              placeholder="98XXXXXXXX"
                              onChange={(e) =>
                                setUdhariRows((prev) =>
                                  prev.map((x) =>
                                    x.id === row.id ? { ...x, mobile: e.target.value } : x
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1 font-mono text-xs text-slate-800"
                            />
                          </td>
                          <td className="px-2 py-1.5 min-w-[100px]">
                            <input
                              type="number"
                              min="0"
                              value={row.amount || ''}
                              onChange={(e) =>
                                setUdhariRows((prev) =>
                                  prev.map((x) =>
                                    x.id === row.id
                                      ? { ...x, amount: Number(e.target.value || 0) }
                                      : x
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1 text-right font-mono text-xs font-extrabold text-amber-900"
                            />
                          </td>
                          <td className="px-2 py-1.5 min-w-[135px]">
                            <input
                              type="date"
                              value={row.dueDate}
                              onChange={(e) =>
                                setUdhariRows((prev) =>
                                  prev.map((x) =>
                                    x.id === row.id ? { ...x, dueDate: e.target.value } : x
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1 font-mono text-xs text-slate-800"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <input
                              type="checkbox"
                              checked={row.autoWhatsAppReminder}
                              onChange={(e) =>
                                setUdhariRows((prev) =>
                                  prev.map((x) =>
                                    x.id === row.id
                                      ? { ...x, autoWhatsAppReminder: e.target.checked }
                                      : x
                                  )
                                )
                              }
                            />
                          </td>
                          <td className="px-2 py-1.5 min-w-[120px]">
                            <input
                              type="text"
                              value={row.note}
                              placeholder="Note"
                              onChange={(e) =>
                                setUdhariRows((prev) =>
                                  prev.map((x) =>
                                    x.id === row.id ? { ...x, note: e.target.value } : x
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-700"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setUdhariRows((prev) => prev.filter((x) => x.id !== row.id))
                              }
                              className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Udhari Accounting Source Mode */}
          {!isEmi && udhariRows.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3 space-y-2">
              <div className="text-xs font-extrabold text-amber-950">
                Udhari List Posting Mode (3-Bucket Safety):
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setUdhariPostingMode('balance_only')}
                  className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                    udhariPostingMode === 'balance_only'
                      ? 'border-amber-500 bg-white font-bold text-amber-950 shadow-xs'
                      : 'border-amber-200 bg-white/60 text-slate-700'
                  }`}
                >
                  <div>1. Pending Udhari List Import (Recommended)</div>
                  <div className="text-[10px] font-normal text-slate-500">
                    Adds to Customer Udhari Receivable without deducting today&apos;s Cash Galla/Bank
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setUdhariPostingMode('from_source')}
                  className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                    udhariPostingMode === 'from_source'
                      ? 'border-emerald-500 bg-white font-bold text-emerald-950 shadow-xs'
                      : 'border-amber-200 bg-white/60 text-slate-700'
                  }`}
                >
                  <div>2. Deduct Total from Chosen Source Account</div>
                  <div className="text-[10px] font-normal text-slate-500">
                    Deducts {formatINR(totalSelectedAmount)} from Cash Galla / Bank / Portal &amp; debits customers
                  </div>
                </button>
              </div>
              {udhariPostingMode === 'from_source' && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-[11px] font-bold text-slate-700">Source Account:</span>
                  <select
                    value={udhariSourceAccountId || cashGallaAcc?.id || ''}
                    onChange={(e) => setUdhariSourceAccountId(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-900"
                  >
                    {assetAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({formatRawBalance(a.balance)})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Confirm */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3">
          <div className="text-xs text-slate-600">
            Supports <strong>Single-Click Undo Entire Import</strong> if anything needs adjustment.
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                submitting ||
                (isEmi ? selectedEmiRows.length === 0 : selectedUdhariRows.length === 0)
              }
              onClick={handleConfirm}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold text-white shadow-sm disabled:opacity-50 ${
                isEmi
                  ? 'bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700'
                  : 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700'
              }`}
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              {isEmi
                ? `क्या यह सही है? Import ${selectedEmiRows.length} EMI${selectedEmiRows.length > 1 ? 's' : ''} & Set Reminders`
                : `क्या यह सही है? Import ${selectedUdhariRows.length} Customer${selectedUdhariRows.length > 1 ? 's' : ''} & Set Reminders`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
