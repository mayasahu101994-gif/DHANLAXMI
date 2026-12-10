import React, { useRef, useState } from 'react';
import { FileBadge, Upload, X } from 'lucide-react';
import type { GovDocType } from '../types/hisab';
import { compressImageTo150KB } from '../lib/exportUtils';

interface GovDocPickerProps {
  docType: GovDocType;
  onDocTypeChange: (next: GovDocType) => void;
  docLabel: string;
  onDocLabelChange: (next: string) => void;
  docPhotoDataUrl: string;
  onDocPhotoChange: (next: string) => void;
  compact?: boolean;
}

const DOC_OPTIONS: { id: GovDocType; label: string }[] = [
  { id: 'aadhaar', label: 'Aadhaar' },
  { id: 'pan', label: 'PAN' },
  { id: 'other', label: 'Other Gov Doc' },
];

export const GovDocPicker: React.FC<GovDocPickerProps> = ({
  docType,
  onDocTypeChange,
  docLabel,
  onDocLabelChange,
  docPhotoDataUrl,
  onDocPhotoChange,
  compact = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    try {
      const compressed = await compressImageTo150KB(file);
      onDocPhotoChange(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to compress document image');
    }
  };

  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
          <FileBadge className="h-3.5 w-3.5 text-blue-700" />
          <span>Gov Document / ID (Aadhaar / PAN / Other)</span>
        </span>

        <div className="flex items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-100"
          >
            <Upload className="h-3 w-3" />
            {docPhotoDataUrl ? 'Replace Doc Photo' : 'Upload / Capture Doc'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {DOC_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => onDocTypeChange(opt.id)}
            className={`min-h-[30px] rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
              docType === opt.id
                ? 'border-blue-700 bg-blue-700 text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {opt.label}
          </button>
        ))}

        <input
          type="text"
          value={docLabel}
          onChange={(e) => onDocLabelChange(e.target.value)}
          placeholder={
            docType === 'other'
              ? 'Doc Name (Voter ID / DL / Ration Card...)'
              : docType === 'aadhaar'
              ? 'Optional Aadhaar label / note'
              : 'Optional PAN label / note'
          }
          className={`min-w-[160px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs ${
            compact ? 'h-8' : 'h-9'
          }`}
        />
      </div>

      {docPhotoDataUrl && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={docPhotoDataUrl}
              alt="Gov Document Preview"
              className="h-12 w-16 rounded-md border border-slate-200 object-cover shrink-0"
            />
            <div className="min-w-0 text-[11px]">
              <div className="font-bold text-slate-900 truncate">
                {docType === 'aadhaar'
                  ? 'Aadhaar Document'
                  : docType === 'pan'
                  ? 'PAN Card Document'
                  : docLabel.trim() || 'Other Gov Document'}
              </div>
              <div className="text-emerald-700 font-semibold">
                Attached ({Math.round((docPhotoDataUrl.length * 0.75) / 1024)} KB)
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onDocPhotoChange('')}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 shrink-0"
            title="Remove Gov Document"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {errorMsg && <p className="text-[11px] font-semibold text-rose-700">{errorMsg}</p>}
    </div>
  );
};
