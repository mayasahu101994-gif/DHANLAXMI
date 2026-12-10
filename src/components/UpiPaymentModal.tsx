import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Camera, X } from 'lucide-react';
import type { GovDocType, ItrClass, PendingScannerConfirm, ShopAccount } from '../types/hisab';
import {
  findVyaparAccount,
  formatINR,
  getAccountBucket,
  getDisplayBalance,
  getSpecialKhataKind,
} from '../lib/accounting';
import { compressImageTo150KB } from '../lib/exportUtils';
import { DigitalSignaturePad } from './DigitalSignaturePad';
import { GovDocPicker } from './GovDocPicker';

interface UpiPaymentModalProps {
  open: boolean;
  accounts: ShopAccount[];
  onClose: () => void;
  onTriggerConfirm: (confirmData: PendingScannerConfirm) => void;
}

export const UpiPaymentModal: React.FC<UpiPaymentModalProps> = ({
  open,
  accounts,
  onClose,
  onTriggerConfirm,
}) => {
  const cashGallaAcc = useMemo(
    () =>
      accounts.find((a) => a.name.toLowerCase().includes('cash galla')) ||
      accounts.find((a) => a.name.toLowerCase().includes('galla') && getAccountBucket(a) === 'bucket1') ||
      null,
    [accounts]
  );

  const vyaparAcc = useMemo(() => findVyaparAccount(accounts), [accounts]);

  const defaultFromId = useMemo(
    () =>
      accounts.find((a) => a.name.toLowerCase().includes('upi bank'))?.id ||
      accounts.find((a) => a.name.toLowerCase().includes('sbi bank'))?.id ||
      accounts.find((a) => a.name.toLowerCase().includes('paypoint'))?.id ||
      accounts[0]?.id ||
      '',
    [accounts]
  );

  const [fromAccId, setFromAccId] = useState('');
  const [amount, setAmount] = useState('');
  const [commission, setCommission] = useState('');
  const [includeCommInCashGalla, setIncludeCommInCashGalla] = useState(true);
  const [includeCommInVyapar, setIncludeCommInVyapar] = useState(true);
  const [toKhataId, setToKhataId] = useState('');
  const [manualExternal, setManualExternal] = useState(false);
  const [itrClass, setItrClass] = useState<ItrClass>('party_other');
  const [note, setNote] = useState('');
  const [custOpen, setCustOpen] = useState(false);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custIdRef, setCustIdRef] = useState('');
  const [custPhoto, setCustPhoto] = useState('');
  const [custDocPhoto, setCustDocPhoto] = useState('');
  const [custGovDocType, setCustGovDocType] = useState<GovDocType>('aadhaar');
  const [custGovDocLabel, setCustGovDocLabel] = useState('');
  const [custSignature, setCustSignature] = useState('');
  const [depositorName, setDepositorName] = useState('');
  const [requesterName, setRequesterName] = useState('');
  const [transferReceiverName, setTransferReceiverName] = useState('');
  const [cashReceiverName, setCashReceiverName] = useState('');
  const [cashGiverName, setCashGiverName] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const custPhotoRef = useRef<HTMLInputElement>(null);

  const effectiveFrom = fromAccId || defaultFromId;

  useEffect(() => {
    const amt = Number(amount || 0);
    if (amt > 0 && !toKhataId && !manualExternal && cashGallaAcc && cashGallaAcc.id !== effectiveFrom) {
      setToKhataId(cashGallaAcc.id);
    }
  }, [amount, toKhataId, manualExternal, cashGallaAcc, effectiveFrom]);

  if (!open) return null;

  const parsedFee = Math.max(0, Number(commission || 0));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(amount || 0);
    if (!amt || amt <= 0) {
      setErrMsg('Please enter a valid positive amount (₹).');
      return;
    }
    setErrMsg('');
    const isCashTarget = Boolean(cashGallaAcc && toKhataId === cashGallaAcc.id);
    const cleanDep = depositorName.trim();
    const cleanReq = requesterName.trim();
    const cleanRec = transferReceiverName.trim();
    const cleanCashRec = cashReceiverName.trim();
    const cleanCashGiver = cashGiverName.trim();
    const hasCust = Boolean(
      custName.trim() ||
        custPhone.trim() ||
        custIdRef.trim() ||
        custPhoto ||
        custDocPhoto ||
        custSignature ||
        custGovDocLabel.trim() ||
        cleanDep ||
        cleanReq ||
        cleanRec ||
        cleanCashRec ||
        cleanCashGiver
    );
    const crossParts = [
      note.trim(),
      cleanDep ? `Kisne Dalwaya: ${cleanDep}` : '',
      cleanRec ? `Kisko Dalwaya/Transfer: ${cleanRec}` : '',
      cleanReq ? `Kisse Mangwaya: ${cleanReq}` : '',
      cleanCashRec ? `Cash Kisne Liya: ${cleanCashRec}` : '',
      cleanCashGiver ? `Cash Kisne Diya: ${cleanCashGiver}` : '',
    ].filter(Boolean);
    const combinedNote = crossParts.join(' · ') || 'UPI Payment Outgoing';

    onClose();
    onTriggerConfirm({
      id: `upi_pay_${Date.now()}`,
      flow: 'upi_debit',
      scannerName: isCashTarget ? 'Money Transfer (UPI/Bank → Cash Galla)' : 'UPI Payment (Auto Debit)',
      linkedAccountId: effectiveFrom,
      counterpartyAccountId: toKhataId || undefined,
      purposeType: isCashTarget ? 'money_transfer' : undefined,
      itrClass,
      amount: amt,
      fee: parsedFee,
      includeCommissionInCashGalla: parsedFee > 0 && includeCommInCashGalla,
      includeCommissionInVyapar: parsedFee > 0 && includeCommInVyapar,
      vyaparAccountId: vyaparAcc?.id,
      note: combinedNote,
      timestamp: new Date().toISOString(),
      customerRegisterMeta: hasCust
        ? {
            customerName:
              custName.trim() ||
              cleanDep ||
              cleanReq ||
              cleanCashRec ||
              cleanCashGiver ||
              cleanRec ||
              undefined,
            customerPhone: custPhone.trim() || undefined,
            idOrRef: custIdRef.trim() || undefined,
            customerPhotoDataUrl: custPhoto || undefined,
            docPhotoDataUrl: custDocPhoto || undefined,
            govDocType: custDocPhoto || custGovDocLabel.trim() ? custGovDocType : undefined,
            govDocLabel: custGovDocLabel.trim() || undefined,
            signatureDataUrl: custSignature || undefined,
            serviceType: 'UPI',
            depositorName: cleanDep || undefined,
            requesterName: cleanReq || undefined,
            transferReceiverName: cleanRec || undefined,
            cashReceiverName: cleanCashRec || undefined,
            cashGiverName: cleanCashGiver || undefined,
          }
        : undefined,
      kycCustomer: hasCust
        ? {
            name:
              custName.trim() ||
              cleanDep ||
              cleanReq ||
              cleanCashRec ||
              cleanCashGiver ||
              cleanRec ||
              `Customer (${custPhone.trim() || custIdRef.trim()})`,
            phone: custPhone.trim(),
            aadhaarLast4: '',
            pan: '',
            serviceType: 'UPI Payment',
            amount: amt,
            photoDataUrl: custPhoto || '',
            docPhotoDataUrl: custDocPhoto || undefined,
            govDocType: custDocPhoto || custGovDocLabel.trim() ? custGovDocType : undefined,
            govDocLabel: custGovDocLabel.trim() || undefined,
            signatureDataUrl: custSignature || undefined,
            note: combinedNote,
            staff: 'Suraj',
            accountId: effectiveFrom,
          }
        : undefined,
    });
    setAmount('');
    setCommission('');
    setNote('');
    setCustOpen(false);
    setCustName('');
    setCustPhone('');
    setCustIdRef('');
    setCustPhoto('');
    setCustDocPhoto('');
    setCustGovDocType('aadhaar');
    setCustGovDocLabel('');
    setCustSignature('');
    setDepositorName('');
    setRequesterName('');
    setTransferReceiverName('');
    setCashReceiverName('');
    setCashGiverName('');
    setManualExternal(false);
    setIncludeCommInCashGalla(true);
    setIncludeCommInVyapar(true);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3 sm:p-5">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-rose-200 bg-rose-50 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-700 text-white">
              <ArrowUpRight className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">UPI Payment (Auto Debit)</h3>
              <p className="text-xs text-slate-600">
                Cr. Selected Account −Amount · Dr. Receiver / Cash Galla / Khata
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-white/80"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5 text-xs">
          <div>
            <label className="mb-1 block font-semibold text-slate-700">
              From Account (Bank / Portal / UPI — Cr. −)
            </label>
            <select
              value={effectiveFrom}
              onChange={(e) => setFromAccId(e.target.value)}
              className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-900"
            >
              {accounts.map((a) => {
                const d = getDisplayBalance(a);
                const isVyapar = getSpecialKhataKind(a) === 'vyapar';
                return (
                  <option key={a.id} value={a.id}>
                    {isVyapar ? '🟢 Vyapar (Assets): ' : ''}
                    {a.name} ({formatINR(d.absAmount)} {d.side})
                  </option>
                );
              })}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Amount (₹)</label>
              <input
                type="number"
                min="1"
                step="any"
                required
                autoFocus
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 2000"
                className="h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-base font-bold text-slate-900"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-emerald-800">Commission (₹)</label>
              <input
                type="number"
                min="0"
                step="any"
                value={commission}
                onChange={(e) => setCommission(e.target.value)}
                placeholder="e.g. 20"
                className="h-11 w-full rounded-xl border border-emerald-300 bg-emerald-50/30 px-3 font-mono text-base font-bold text-emerald-900"
              />
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label className="font-semibold text-slate-700">
                To / Receiver / Khata / Category
              </label>
              {cashGallaAcc && cashGallaAcc.id !== effectiveFrom && (
                <button
                  type="button"
                  onClick={() => {
                    setManualExternal(false);
                    setToKhataId(cashGallaAcc.id);
                  }}
                  className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                    toKhataId === cashGallaAcc.id
                      ? 'border-blue-700 bg-blue-600 text-white'
                      : 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                  }`}
                >
                  💵 {cashGallaAcc.name}
                </button>
              )}
            </div>
            <select
              value={toKhataId ? `acc:${toKhataId}` : `itr:${itrClass}`}
              onChange={(e) => {
                const val = e.target.value;
                if (val.startsWith('acc:')) {
                  setManualExternal(false);
                  setToKhataId(val.slice(4));
                } else {
                  setManualExternal(true);
                  setToKhataId('');
                  setItrClass(val.slice(4) as ItrClass);
                }
              }}
              className={`h-11 w-full rounded-xl border px-3 text-xs font-medium text-slate-900 ${
                cashGallaAcc && toKhataId === cashGallaAcc.id
                  ? 'border-blue-500 bg-blue-50/40 font-semibold text-blue-950'
                  : 'border-slate-300 bg-white'
              }`}
            >
              <option value="itr:party_other">➖ Party / Receiver / External UPI</option>
              <option value="itr:dukan_kharch">🏪 Dukan Kharch (ITR Expense)</option>
              <option value="itr:ghar_kharch">🏠 Ghar Kharch (Drawings)</option>
              {accounts
                .filter((a) => a.id !== effectiveFrom)
                .map((a) => {
                  const isVyapar = getSpecialKhataKind(a) === 'vyapar';
                  const isGalla = cashGallaAcc?.id === a.id;
                  return (
                    <option key={a.id} value={`acc:${a.id}`}>
                      {isGalla ? '💵 ' : isVyapar ? '🟢 Vyapar (Assets): ' : 'Khata: '}
                      {a.name}
                    </option>
                  );
                })}
            </select>
          </div>

          {parsedFee > 0 && (
            <div className="space-y-1.5 rounded-xl border border-emerald-200 bg-emerald-50/40 p-2.5">
              <label className="flex items-center gap-2 font-semibold text-blue-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeCommInCashGalla}
                  onChange={(e) => setIncludeCommInCashGalla(e.target.checked)}
                />
                <span>Add Comm (+{formatINR(parsedFee)}) to {cashGallaAcc?.name || 'Cash Galla'}</span>
              </label>
              <label className="flex items-center gap-2 font-semibold text-emerald-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeCommInVyapar}
                  onChange={(e) => setIncludeCommInVyapar(e.target.checked)}
                />
                <span>Add Comm (+{formatINR(parsedFee)}) to {vyaparAcc?.name || 'Vyapar (Assets)'}</span>
              </label>
            </div>
          )}

          <div>
            <label className="mb-1 block font-semibold text-slate-700">
              To / Note / UTR / Purpose
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Receiver name, bill purpose, or UPI Ref..."
              className="h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900"
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-2">
            <button
              type="button"
              onClick={() => setCustOpen((v) => !v)}
              className="flex w-full items-center justify-between text-[11px] font-bold text-slate-700"
            >
              <span>
                📒{' '}
                {custName ||
                custPhone ||
                custPhoto ||
                custDocPhoto ||
                custSignature ||
                depositorName ||
                requesterName ||
                transferReceiverName ||
                cashReceiverName ||
                cashGiverName
                  ? `Customer KYC: ${custName || depositorName || requesterName || cashReceiverName || cashGiverName || transferReceiverName || custPhone || 'Proof ✓'}`
                  : '+ Customer KYC, Cross-Person Roles, Photo, Sign & Gov Doc (Optional)'}
              </span>
              <span className="text-blue-700">{custOpen ? 'Hide' : 'Expand'}</span>
            </button>

            {custOpen && (
              <div className="space-y-2 pt-1">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={custName}
                    onChange={(e) => setCustName(e.target.value)}
                    placeholder="Customer Name"
                    className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                  />
                  <input
                    type="tel"
                    value={custPhone}
                    onChange={(e) => setCustPhone(e.target.value)}
                    placeholder="Mobile Number"
                    className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">
                      Kisne Dalwaya
                    </label>
                    <input
                      type="text"
                      value={depositorName}
                      onChange={(e) => setDepositorName(e.target.value)}
                      placeholder="Depositor / Sender"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] font-semibold text-blue-800">
                      Kisko Dalwaya / Transfer Kiya
                    </label>
                    <input
                      type="text"
                      value={transferReceiverName}
                      onChange={(e) => setTransferReceiverName(e.target.value)}
                      placeholder="Beneficiary / Receiver"
                      className="h-9 w-full rounded-lg border border-blue-200 bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">
                      Kisse Mangwaya
                    </label>
                    <input
                      type="text"
                      value={requesterName}
                      onChange={(e) => setRequesterName(e.target.value)}
                      placeholder="Who requested"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">
                      Cash Kisne Liya
                    </label>
                    <input
                      type="text"
                      value={cashReceiverName}
                      onChange={(e) => setCashReceiverName(e.target.value)}
                      placeholder="Who took cash"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">
                      Cash Kisne Diya
                    </label>
                    <input
                      type="text"
                      value={cashGiverName}
                      onChange={(e) => setCashGiverName(e.target.value)}
                      placeholder="Who gave cash"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={custIdRef}
                    onChange={(e) => setCustIdRef(e.target.value)}
                    placeholder="ID / Aadhaar / UTR Ref"
                    className="h-9 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs"
                  />
                  <input
                    ref={custPhotoRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      try {
                        setCustPhoto(await compressImageTo150KB(file));
                      } catch {
                        // ignore
                      }
                    }}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => custPhotoRef.current?.click()}
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-700"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    {custPhoto ? 'Change' : 'Photo'}
                  </button>
                  {custPhoto && (
                    <img
                      src={custPhoto}
                      alt="Customer"
                      className="h-9 w-9 rounded border border-slate-300 object-cover"
                    />
                  )}
                </div>
                <DigitalSignaturePad
                  value={custSignature}
                  onChange={setCustSignature}
                  compact
                />
                <GovDocPicker
                  docType={custGovDocType}
                  onDocTypeChange={setCustGovDocType}
                  docLabel={custGovDocLabel}
                  onDocLabelChange={setCustGovDocLabel}
                  docPhotoDataUrl={custDocPhoto}
                  onDocPhotoChange={setCustDocPhoto}
                  compact
                />
              </div>
            )}
          </div>

          {errMsg && <p className="text-xs font-semibold text-rose-700">{errMsg}</p>}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-rose-700 px-5 text-xs font-bold text-white hover:bg-rose-800"
            >
              Review &amp; Confirm (&quot;Kya ye sahi hai?&quot;) →
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
