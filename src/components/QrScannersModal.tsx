import React, { useRef, useState } from 'react';
import { QrCode, Plus, Pencil, Trash2, X, Play, Check, Upload, Image as ImageIcon } from 'lucide-react';
import type { ShopAccount, ShopQrScanner } from '../types/hisab';
import { formatINR, formatRawBalance, getAccountVisualMeta, getBaseCategory, getDisplayBalance } from '../lib/accounting';
import { compressImageTo150KB } from '../lib/exportUtils';
import { sortAccountsForScannerReceive } from '../lib/scanners';

interface QrScannersModalProps {
  open: boolean;
  scanners: ShopQrScanner[];
  accounts: ShopAccount[];
  onClose: () => void;
  onSaveScanners: (next: ShopQrScanner[]) => void;
  onTestScannerPayment: (scanner: ShopQrScanner, amount: number, note: string) => void;
}

const PRESET_TEMPLATES = [
  {
    label: 'Digikhata Scanner',
    upiId: 'digikhata.dhanlaxmi@okaxis',
    merchantName: 'Dhanlaxmi CSC — Digikhata',
    keywords: 'digikhata, dighikhata, paypoint, soundbox',
    accKeywords: ['paypoint', 'digikhata', 'dighikhata'],
  },
  {
    label: 'SBI QR',
    upiId: 'dhanlaxmicsc@sbi',
    merchantName: 'Dhanlaxmi SBI Sewa Kendra',
    keywords: 'sbi, yono, bhim sbi',
    accKeywords: ['sbi bank', 'sbi'],
  },
  {
    label: 'PhonePe/Paytm QR',
    upiId: 'dhanlaxmi@ybl',
    merchantName: 'Dhanlaxmi Shop QR',
    keywords: 'phonepe, paytm, soundbox, qr',
    accKeywords: ['upi bank', 'paypoint'],
  },
  {
    label: 'E-Mitra / CSC QR',
    upiId: 'emitra.dhanlaxmi@okicici',
    merchantName: 'Dhanlaxmi E-Mitra CSC',
    keywords: 'emitra, e-mitra, csc',
    accKeywords: ['e-mitra', 'emitra'],
  },
  {
    label: 'Custom Scanner',
    upiId: '',
    merchantName: '',
    keywords: '',
    accKeywords: ['cash galla', 'upi'],
  },
];

export const QrScannersModal: React.FC<QrScannersModalProps> = ({
  open,
  scanners,
  accounts,
  onClose,
  onSaveScanners,
  onTestScannerPayment,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  const [label, setLabel] = useState('');
  const [upiId, setUpiId] = useState('');
  const [merchantName, setMerchantName] = useState('');
  const [keywordsText, setKeywordsText] = useState('');
  const [linkedAccountId, setLinkedAccountId] = useState('');
  const [qrImageDataUrl, setQrImageDataUrl] = useState('');
  const [uploadError, setUploadError] = useState('');

  const [testAmtById, setTestAmtById] = useState<Record<string, string>>({});
  const [previewQrScanner, setPreviewQrScanner] = useState<ShopQrScanner | null>(null);
  const qrFileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const findAccountByKw = (kws: string[]) => {
    const match = accounts.find((a) =>
      kws.some((k) => a.name.toLowerCase().includes(k.toLowerCase()))
    );
    return match?.id || accounts[0]?.id || '';
  };

  const startNewFromTemplate = (tpl: (typeof PRESET_TEMPLATES)[number]) => {
    setEditingId(null);
    setLabel(tpl.label === 'Custom Scanner' ? '' : tpl.label);
    setUpiId(tpl.upiId);
    setMerchantName(tpl.merchantName);
    setKeywordsText(tpl.keywords);
    setLinkedAccountId(findAccountByKw(tpl.accKeywords));
    setQrImageDataUrl('');
    setUploadError('');
    setFormOpen(true);
  };

  const startEdit = (scanner: ShopQrScanner) => {
    setEditingId(scanner.id);
    setLabel(scanner.label);
    setUpiId(scanner.upiId);
    setMerchantName(scanner.merchantName);
    setKeywordsText((scanner.keywords || []).join(', '));
    setLinkedAccountId(scanner.linkedAccountId);
    setQrImageDataUrl(scanner.qrImageDataUrl || '');
    setUploadError('');
    setFormOpen(true);
  };

  const handleQrImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    try {
      const compressed = await compressImageTo150KB(file);
      setQrImageDataUrl(compressed);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to load QR image');
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || !linkedAccountId) return;

    const keywords = keywordsText
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);

    if (editingId) {
      const next = scanners.map((s) =>
        s.id === editingId
          ? {
              ...s,
              label: label.trim(),
              upiId: upiId.trim(),
              merchantName: merchantName.trim(),
              keywords,
              linkedAccountId,
              qrImageDataUrl: qrImageDataUrl || undefined,
            }
          : s
      );
      onSaveScanners(next);
    } else {
      const created: ShopQrScanner = {
        id: `scanner_${Date.now()}`,
        label: label.trim(),
        upiId: upiId.trim(),
        merchantName: merchantName.trim(),
        keywords: keywords.length > 0 ? keywords : [label.trim().toLowerCase()],
        linkedAccountId,
        qrImageDataUrl: qrImageDataUrl || undefined,
        createdAt: new Date().toISOString(),
      };
      onSaveScanners([...scanners, created]);
    }

    setFormOpen(false);
    setEditingId(null);
    setQrImageDataUrl('');
  };

  const handleDelete = (id: string) => {
    onSaveScanners(scanners.filter((s) => s.id !== id));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3 sm:p-6">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                QR Scanners &amp; UPI IDs ({scanners.length})
              </h3>
              <p className="text-xs text-slate-500">
                Upload Digikhata QR or any shop QR image, link to an account, and trigger Auto Credit confirmation
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => startNewFromTemplate(PRESET_TEMPLATES[4])}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload New QR Scanner
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Quick-Add Templates */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <span className="text-xs font-bold text-slate-700">
              + Quick Add / Upload QR:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  onClick={() => startNewFromTemplate(tpl)}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-800 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          {/* Add / Edit Form with QR Image Upload */}
          {formOpen && (
            <form
              onSubmit={handleSaveForm}
              className="rounded-2xl border border-blue-200 bg-blue-50/40 p-4 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-900">
                  {editingId ? 'Edit QR Scanner' : 'Upload & Register New QR Scanner'}
                </h4>
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                >
                  Close
                </button>
              </div>

              {/* QR Image Upload Row */}
              <div className="flex flex-wrap items-center gap-4 rounded-xl border border-dashed border-blue-300 bg-white p-3.5">
                {qrImageDataUrl ? (
                  <img
                    src={qrImageDataUrl}
                    alt="Uploaded QR Preview"
                    className="h-20 w-20 rounded-xl border border-slate-200 object-contain bg-white p-1"
                  />
                ) : (
                  <div className="flex h-20 w-20 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400">
                    <ImageIcon className="h-7 w-7" />
                  </div>
                )}

                <div className="flex-1 min-w-[200px] space-y-1.5">
                  <div className="text-xs font-bold text-slate-800">
                    Upload QR Code Image (Digikhata / SBI / PhonePe / Paytm QR)
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Optional — auto-compressed for instant display on scanner cards &amp; confirmation popups
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <input
                      ref={qrFileRef}
                      type="file"
                      accept="image/*"
                      onChange={handleQrImageUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => qrFileRef.current?.click()}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {qrImageDataUrl ? 'Change QR Image' : 'Choose QR Image File'}
                    </button>
                    {qrImageDataUrl && (
                      <button
                        type="button"
                        onClick={() => setQrImageDataUrl('')}
                        className="text-xs font-semibold text-rose-700 hover:underline"
                      >
                        Remove Image
                      </button>
                    )}
                  </div>
                  {uploadError && <p className="text-xs text-rose-700 font-medium">{uploadError}</p>}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Scanner Name *</label>
                  <input
                    type="text"
                    required
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="e.g. Digikhata Scanner"
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">UPI ID / VPA</label>
                  <input
                    type="text"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="e.g. dhanlaxmi@okaxis"
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Merchant Name</label>
                  <input
                    type="text"
                    value={merchantName}
                    onChange={(e) => setMerchantName(e.target.value)}
                    placeholder="e.g. Dhanlaxmi CSC"
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold text-slate-700">
                    Sound-Alert / SMS Keywords (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={keywordsText}
                    onChange={(e) => setKeywordsText(e.target.value)}
                    placeholder="digikhata, dighikhata, paypoint, soundbox"
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Linked Account *</label>
                  <select
                    value={linkedAccountId}
                    onChange={(e) => setLinkedAccountId(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                  >
                    {sortAccountsForScannerReceive(accounts).map((a) => {
                      const d = getDisplayBalance(a);
                      return (
                        <option key={a.id} value={a.id}>
                          {getBaseCategory(a.category)}: {a.name} ({formatINR(d.absAmount)} {d.side})
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white hover:bg-blue-800"
                >
                  <Check className="h-4 w-4" />
                  Save QR Scanner
                </button>
              </div>
            </form>
          )}

          {/* Scanners List */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {scanners.map((sc) => {
              const linked = accounts.find((a) => a.id === sc.linkedAccountId);
              const linkedVisual = linked ? getAccountVisualMeta(linked) : null;
              const testAmt = testAmtById[sc.id] || '500';

              return (
                <div
                  key={sc.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col justify-between space-y-3"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        {sc.qrImageDataUrl ? (
                          <button
                            type="button"
                            onClick={() => setPreviewQrScanner(sc)}
                            className="shrink-0 rounded-xl border border-slate-200 bg-white p-1 hover:border-blue-400"
                            title="View Full QR"
                          >
                            <img
                              src={sc.qrImageDataUrl}
                              alt={`${sc.label} QR`}
                              className="h-14 w-14 object-contain rounded-lg"
                            />
                          </button>
                        ) : (
                          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-blue-700">
                            <QrCode className="h-7 w-7" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <h4 className="text-sm font-bold text-slate-900 truncate">{sc.label}</h4>
                          <p className="font-mono text-xs text-slate-500 mt-0.5 truncate">
                            {sc.upiId || 'No UPI ID'}
                          </p>
                          {sc.merchantName && (
                            <p className="text-[11px] text-slate-500 truncate">{sc.merchantName}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEdit(sc)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                          title="Edit / Upload QR Image"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(sc.id)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                          title="Delete Scanner"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div
                      className={`rounded-xl border px-3 py-2 text-xs ${
                        linkedVisual ? linkedVisual.cardAccentClass : 'border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      <div className="text-[11px] font-semibold">
                        Linked Account {linkedVisual ? `(${linkedVisual.badgeText})` : ''}:
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2 font-bold text-slate-900">
                        <span className="truncate">{linked?.name || sc.linkedAccountId}</span>
                        {linkedVisual && (
                          <span className={`font-mono shrink-0 ${linkedVisual.textClass}`}>
                            {formatRawBalance(linkedVisual.raw)}
                          </span>
                        )}
                      </div>
                    </div>

                    {sc.keywords?.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {sc.keywords.map((kw) => (
                          <span
                            key={kw}
                            className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600"
                          >
                            {kw}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 1-Tap Scanner Payment Received */}
                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    <input
                      type="number"
                      min="1"
                      value={testAmt}
                      onChange={(e) =>
                        setTestAmtById((prev) => ({ ...prev, [sc.id]: e.target.value }))
                      }
                      className="h-9 w-24 rounded-lg border border-slate-300 px-2.5 font-mono text-xs font-bold"
                      aria-label={`Payment amount for ${sc.label}`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const amt = Number(testAmt || 0);
                        if (amt > 0) {
                          onTestScannerPayment(
                            sc,
                            amt,
                            `QR payment received on ${sc.label}${sc.upiId ? ` (${sc.upiId})` : ''}`
                          );
                        }
                      }}
                      className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Payment Received ₹{testAmt || 0}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Full QR Preview Overlay */}
      {previewQrScanner?.qrImageDataUrl && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/75 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 text-center space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">{previewQrScanner.label}</h4>
              <button
                type="button"
                onClick={() => setPreviewQrScanner(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={previewQrScanner.qrImageDataUrl}
              alt={previewQrScanner.label}
              className="mx-auto max-h-72 w-full rounded-xl border border-slate-200 object-contain bg-white p-2"
            />
            {previewQrScanner.upiId && (
              <p className="font-mono text-xs font-semibold text-slate-700">{previewQrScanner.upiId}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
