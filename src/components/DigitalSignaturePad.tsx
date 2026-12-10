import React, { useEffect, useRef, useState } from 'react';
import { Check, Eraser, PenTool, Upload } from 'lucide-react';
import { compressSignatureImage } from '../lib/exportUtils';

interface DigitalSignaturePadProps {
  value: string;
  onChange: (dataUrl: string) => void;
  compact?: boolean;
  label?: string;
}

const LOGICAL_WIDTH = 480;
const LOGICAL_HEIGHT = 160;

export const DigitalSignaturePad: React.FC<DigitalSignaturePadProps> = ({
  value,
  onChange,
  compact = false,
  label = 'Customer Digital Signature (Finger / Touch / Mouse)',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const drawingRef = useRef(false);
  const hasStrokeRef = useRef(false);
  const lastExportedRef = useRef<string>('');
  const [uploadError, setUploadError] = useState('');

  const initWhiteCanvas = (ctx: CanvasRenderingContext2D) => {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    ctx.restore();
  };

  // Sync external value (e.g. KYC load, Upload Signature, Edit modal open, Clear) into canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!value) {
      initWhiteCanvas(ctx);
      hasStrokeRef.current = false;
      lastExportedRef.current = '';
      return;
    }

    // Skip redraw if value matches what we just exported from user drawing
    if (value === lastExportedRef.current) return;

    const img = new Image();
    img.onload = () => {
      initWhiteCanvas(ctx);
      const scale = Math.min(
        (LOGICAL_WIDTH - 16) / (img.width || LOGICAL_WIDTH),
        (LOGICAL_HEIGHT - 16) / (img.height || LOGICAL_HEIGHT)
      );
      const drawW = Math.round((img.width || LOGICAL_WIDTH) * scale);
      const drawH = Math.round((img.height || LOGICAL_HEIGHT) * scale);
      const x = Math.round((LOGICAL_WIDTH - drawW) / 2);
      const y = Math.round((LOGICAL_HEIGHT - drawH) / 2);
      ctx.drawImage(img, x, y, drawW, drawH);
      hasStrokeRef.current = true;
      lastExportedRef.current = value;
    };
    img.src = value;
  }, [value]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = LOGICAL_WIDTH / Math.max(rect.width, 1);
    const scaleY = LOGICAL_HEIGHT / Math.max(rect.height, 1);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const exportCanvasDataUrl = () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasStrokeRef.current) return;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    lastExportedRef.current = dataUrl;
    onChange(dataUrl);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!hasStrokeRef.current && !value) {
      initWhiteCanvas(ctx);
    }

    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    hasStrokeRef.current = true;

    const pt = getCanvasPoint(e);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = e.pointerType === 'touch' ? 3 : 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    // Draw dot on quick tap
    ctx.lineTo(pt.x + 0.1, pt.y + 0.1);
    ctx.stroke();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pt = getCanvasPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    e.preventDefault();
    drawingRef.current = false;
    try {
      canvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if pointer already released
    }
    exportCanvasDataUrl();
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (ctx) {
      initWhiteCanvas(ctx);
    }
    hasStrokeRef.current = false;
    lastExportedRef.current = '';
    setUploadError('');
    onChange('');
  };

  const handleUploadSignature = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');
    try {
      const compressed = await compressSignatureImage(file);
      hasStrokeRef.current = true;
      lastExportedRef.current = '';
      onChange(compressed);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to load signature image');
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
          <PenTool className="h-3.5 w-3.5 text-indigo-700" />
          <span>{label}</span>
          {value && (
            <span className="inline-flex items-center gap-0.5 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
              <Check className="h-3 w-3" />
              Saved
            </span>
          )}
        </span>

        <div className="flex items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleUploadSignature}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            <Upload className="h-3 w-3" />
            Upload Signature
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
          >
            <Eraser className="h-3 w-3" />
            Clear
          </button>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-xl border border-slate-300 bg-white">
        <canvas
          ref={canvasRef}
          width={LOGICAL_WIDTH}
          height={LOGICAL_HEIGHT}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`block w-full cursor-crosshair touch-none select-none bg-white ${
            compact ? 'h-28' : 'h-36 sm:h-40'
          }`}
        />
        {!value && (
          <div className="pointer-events-none absolute inset-x-4 bottom-3 flex items-center justify-between border-t border-dashed border-slate-300 pt-1 text-[10px] font-medium text-slate-400">
            <span>Sign here with finger / stylus / mouse</span>
            <span>X Customer Sign</span>
          </div>
        )}
      </div>

      {uploadError && (
        <p className="text-[11px] font-semibold text-rose-700">{uploadError}</p>
      )}
    </div>
  );
};
