import React, { useState, useEffect } from 'react';
import { Key, X, CheckCircle2, Trash2, ShieldCheck, AlertCircle, Info, Cpu } from 'lucide-react';
import {
  DEFAULT_GEMINI_MODELS,
  GEMINI_MODEL_STORAGE_KEY,
  PRIMARY_DEFAULT_GEMINI_MODEL,
  getBrowserLocalGeminiApiKey,
  getStoredGeminiApiKey,
  getStoredGeminiModel,
  hasEnvGeminiApiKey,
  normalizeGeminiModelId,
  sanitizeGeminiApiKey,
  setStoredGeminiApiKey,
  setStoredGeminiModel,
  verifyGeminiApiKey,
} from '../lib/geminiClient';

interface ApiKeyModalProps {
  open: boolean;
  onClose: () => void;
  onKeyChanged: (hasKey: boolean) => void;
}

const PRESET_MODELS: string[] = [...DEFAULT_GEMINI_MODELS];

export const ApiKeyModal: React.FC<ApiKeyModalProps> = ({ open, onClose, onKeyChanged }) => {
  const [inputKey, setInputKey] = useState('');
  const [modelPreset, setModelPreset] = useState<string>(PRIMARY_DEFAULT_GEMINI_MODEL);
  const [customModel, setCustomModel] = useState<string>('');
  const [status, setStatus] = useState<{ type: 'idle' | 'ok' | 'warn' | 'err'; msg: string }>({
    type: 'idle',
    msg: '',
  });
  const [testing, setTesting] = useState(false);

  const envConfigured = hasEnvGeminiApiKey();

  useEffect(() => {
    if (open) {
      setInputKey(getBrowserLocalGeminiApiKey());
      const savedModel = getStoredGeminiModel() || PRIMARY_DEFAULT_GEMINI_MODEL;
      if (PRESET_MODELS.includes(savedModel)) {
        setModelPreset(savedModel);
        setCustomModel('');
      } else {
        setModelPreset('custom');
        setCustomModel(savedModel);
      }
      setStatus({ type: 'idle', msg: '' });
    }
  }, [open]);

  if (!open) return null;

  const getResolvedModel = (): string => {
    if (modelPreset === 'custom') {
      return normalizeGeminiModelId(customModel) || PRIMARY_DEFAULT_GEMINI_MODEL;
    }
    return normalizeGeminiModelId(modelPreset) || PRIMARY_DEFAULT_GEMINI_MODEL;
  };

  const persistModelSelection = (): string => {
    const clean = getResolvedModel();
    setStoredGeminiModel(clean === PRIMARY_DEFAULT_GEMINI_MODEL ? '' : clean);
    return clean;
  };

  const handleSave = () => {
    const cleaned = sanitizeGeminiApiKey(inputKey);
    const activeModel = persistModelSelection();
    setInputKey(cleaned);
    if (!cleaned) {
      setStatus({
        type: 'warn',
        msg: `Primary AI model set to ${activeModel}. No key entered — manual accounting, Supabase sync, Khatabook, and Digital PDF/Excel remain active.`,
      });
      return;
    }
    setStoredGeminiApiKey(cleaned);
    onKeyChanged(true);
    setStatus({
      type: 'ok',
      msg: `API Key saved cleanly in browser localStorage. Primary model: ${activeModel} (fallback: ${DEFAULT_GEMINI_MODELS.join(' → ')}).`,
    });
  };

  const handleClear = () => {
    setStoredGeminiApiKey('');
    setStoredGeminiModel('');
    setInputKey('');
    setModelPreset(PRIMARY_DEFAULT_GEMINI_MODEL);
    setCustomModel('');
    onKeyChanged(Boolean(getStoredGeminiApiKey()));
    setStatus({
      type: 'idle',
      msg: `Saved browser API key cleared & model reset to ${PRIMARY_DEFAULT_GEMINI_MODEL}. Manual accounting & Supabase sync remain active.`,
    });
  };

  const handleTest = async () => {
    const cleanedInput = sanitizeGeminiApiKey(inputKey);
    if (cleanedInput) setInputKey(cleanedInput);
    const preferredModel = persistModelSelection();
    const keyToTest = cleanedInput || getStoredGeminiApiKey();
    setTesting(true);
    setStatus({ type: 'idle', msg: '' });
    try {
      const result = await verifyGeminiApiKey(keyToTest, preferredModel);
      if (result.ok) {
        if (keyToTest) {
          onKeyChanged(true);
        }
        const verTag = result.apiVersion || 'v1beta';
        const modelTag = result.activeModel || preferredModel;
        setStatus({
          type: 'ok',
          msg: result.usingServerEnv
            ? `Server Gemini Key active via ${verTag}! Primary model: ${modelTag} (${result.modelsCount || 0} models available).`
            : `Verified via ${verTag}! Primary model: ${modelTag} (${result.modelsCount || 0} models available) & saved.`,
        });
      } else {
        if (result.savedLocally) {
          onKeyChanged(true);
        }
        setStatus({
          type: result.endpointMissing || result.missingKey || result.savedLocally ? 'warn' : 'err',
          msg:
            result.error ||
            'API key check unavailable — manual accounting, Supabase sync, and local/saved features remain active.',
        });
      }
    } catch (err) {
      setStatus({
        type: 'warn',
        msg: `${
          err instanceof Error ? err.message : 'Unable to check key'
        } — manual accounting and Supabase sync remain active.`,
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
              <Key className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Permanent Gemini API Key &amp; Model Settings
              </h3>
              <p className="text-xs text-slate-500">
                Optional for AI features · Core Supabase &amp; 3-Bucket accounting always stay active
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          {envConfigured && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
              Environment Gemini key (<code className="font-mono">VITE_GEMINI_API_KEY</code> /{' '}
              <code className="font-mono">VITE_API_KEY</code>) is configured. You can also override it below.
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">
              Google Gemini API Key (AIzaSy...)
            </label>
            <input
              type="password"
              value={inputKey}
              onChange={(e) => setInputKey(e.target.value)}
              placeholder="AIzaSy..."
              className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
            <p className="mt-1.5 text-xs text-slate-500">
              Stored in <code className="font-mono text-slate-700">dhanlaxmi_gemini_api_key</code>. AI calls only run when you open AI Scanner, AI Chat, Live Voice, or Transcribe.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <Cpu className="h-3.5 w-3.5 text-blue-700" />
              Primary AI Model (Fallback order: 3.5-flash-lite → 3.5-flash → 2.5-flash-lite → 2.5-flash)
            </label>
            <select
              value={modelPreset}
              onChange={(e) => setModelPreset(e.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Primary Default — Fastest)</option>
              <option value="gemini-3.5-flash">gemini-3.5-flash (High Accuracy)</option>
              <option value="gemini-2.5-flash-lite">gemini-2.5-flash-lite (Legacy Fallback)</option>
              <option value="gemini-2.5-flash">gemini-2.5-flash (Legacy Fallback)</option>
              <option value="custom">Custom Model ID Override...</option>
            </select>
            {modelPreset === 'custom' && (
              <input
                type="text"
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder="e.g. gemini-3.5-flash-lite"
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            )}
            <p className="text-[11px] text-slate-500">
              Saved in <code className="font-mono text-slate-700">{GEMINI_MODEL_STORAGE_KEY}</code> (automatically normalizes <code className="font-mono">models/...</code> cleanly).
            </p>
          </div>

          {status.msg && (
            <div
              className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${
                status.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : status.type === 'warn'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : status.type === 'err'
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              {status.type === 'ok' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : status.type === 'warn' ? (
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span>{status.msg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-4 w-4" />
              Clear Key
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTest}
                disabled={testing}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="h-4 w-4" />
                {testing ? 'Verifying...' : 'Verify & Save'}
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-blue-700 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
              >
                Save Key
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
