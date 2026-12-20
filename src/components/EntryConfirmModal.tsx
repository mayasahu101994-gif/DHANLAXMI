import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Pencil,
  X,
  QrCode,
  ArrowUpRight,
  ArrowDownLeft,
  Loader2,
  Clock,
  Sparkles,
  Camera,
} from 'lucide-react';
import type {
  ExpenseMember,
  GovDocType,
  ItrClass,
  PendingScannerConfirm,
  ShopAccount,
  ShopQrScanner,
  StaffMember,
} from '../types/hisab';
import {
  findVyaparAccount,
  formatINR,
  formatRawBalance,
  getAccountBucket,
  getAccountVisualMeta,
  getBaseCategory,
  getDisplayBalance,
  getSpecialKhataKind,
} from '../lib/accounting';
import { EXPENSE_MEMBERS } from '../lib/expenseAndCdm';
import { matchesLearnedGreenDebitRule } from '../lib/greenDebitRules';
import { sortAccountsForScannerReceive } from '../lib/scanners';
import { compressImageTo150KB } from '../lib/exportUtils';
import { formatGovDocTypeLabel } from '../lib/kycVault';
import { DigitalSignaturePad } from './DigitalSignaturePad';
import { GovDocPicker } from './GovDocPicker';

interface EntryConfirmModalProps {
  pending: PendingScannerConfirm | null;
  accounts: ShopAccount[];
  scanners: ShopQrScanner[];
  staff: StaffMember;
  onConfirm: (finalData: PendingScannerConfirm) => Promise<void>;
  onCancel: () => void;
}

export const EntryConfirmModal: React.FC<EntryConfirmModalProps> = ({
  pending,
  accounts,
  scanners,
  staff,
  onConfirm,
  onCancel,
}) => {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  const [flow, setFlow] = useState<'scanner_credit' | 'upi_debit'>('scanner_credit');
  const [scannerName, setScannerName] = useState('');
  const [linkedAccountId, setLinkedAccountId] = useState('');
  const [counterpartyAccountId, setCounterpartyAccountId] = useState('');
  const [deductGalla, setDeductGalla] = useState(false);
  const [itrClass, setItrClass] = useState<ItrClass>('party_other');
  const [expenseMember, setExpenseMember] = useState<ExpenseMember>(
    staff === 'Sanjay' ? 'Sanjay' : 'Suraj'
  );
  const [amount, setAmount] = useState('');
  const [fee, setFee] = useState('0');
  const [includeCommInCashGalla, setIncludeCommInCashGalla] = useState(true);
  const [includeCommInVyapar, setIncludeCommInVyapar] = useState(true);
  const [note, setNote] = useState('');
  const [kycName, setKycName] = useState('');
  const [kycPhone, setKycPhone] = useState('');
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
  const custPhotoInputRef = useRef<HTMLInputElement>(null);
  const submitLockRef = useRef(false);

  const sortedAccounts = useMemo(
    () => sortAccountsForScannerReceive(accounts.filter((a) => getSpecialKhataKind(a) === null)),
    [accounts]
  );

  const cashGallaAcc = useMemo(
    () =>
      accounts.find((a) => a.name.toLowerCase().includes('cash galla')) ||
      accounts.find((a) => a.name.toLowerCase().includes('galla') && getAccountBucket(a) === 'bucket1') ||
      null,
    [accounts]
  );

  const vyaparAcc = useMemo(
    () =>
      (pending?.vyaparAccountId
        ? accounts.find((a) => a.id === pending.vyaparAccountId)
        : null) || findVyaparAccount(accounts),
    [accounts, pending?.vyaparAccountId]
  );

  useEffect(() => {
    if (!pending) return;
    submitLockRef.current = false;
    setEditing(false);
    setSaving(false);
    setErrMsg('');
    setFlow(pending.flow);
    setScannerName(pending.scannerName);
    setLinkedAccountId(pending.linkedAccountId);
    setCounterpartyAccountId(pending.counterpartyAccountId || '');
    setDeductGalla(pending.purposeType === 'scanner_galla_deduct');
    setItrClass(pending.itrClass || 'party_other');
    setExpenseMember(pending.expenseMember || (staff === 'Sanjay' ? 'Sanjay' : 'Suraj'));
    setAmount(String(pending.amount || ''));
    setFee(String(pending.fee ?? 0));
    setIncludeCommInCashGalla(pending.includeCommissionInCashGalla ?? true);
    setIncludeCommInVyapar(pending.includeCommissionInVyapar ?? true);
    setNote(pending.note || '');
    setKycName(pending.customerRegisterMeta?.customerName || pending.kycCustomer?.name || '');
    setKycPhone(pending.customerRegisterMeta?.customerPhone || pending.kycCustomer?.phone || '');
    setCustIdRef(pending.customerRegisterMeta?.idOrRef || '');
    setCustPhoto(pending.customerRegisterMeta?.customerPhotoDataUrl || pending.kycCustomer?.photoDataUrl || '');
    setCustDocPhoto(pending.customerRegisterMeta?.docPhotoDataUrl || pending.kycCustomer?.docPhotoDataUrl || '');
    setCustGovDocType(pending.customerRegisterMeta?.govDocType || pending.kycCustomer?.govDocType || 'aadhaar');
    setCustGovDocLabel(pending.customerRegisterMeta?.govDocLabel || pending.kycCustomer?.govDocLabel || '');
    setCustSignature(pending.customerRegisterMeta?.signatureDataUrl || pending.kycCustomer?.signatureDataUrl || '');
    setDepositorName(pending.customerRegisterMeta?.depositorName || '');
    setRequesterName(pending.customerRegisterMeta?.requesterName || '');
    setTransferReceiverName(pending.customerRegisterMeta?.transferReceiverName || '');
    setCashReceiverName(pending.customerRegisterMeta?.cashReceiverName || '');
    setCashGiverName(pending.customerRegisterMeta?.cashGiverName || '');
  }, [pending]);

  const linkedAcc = accounts.find((a) => a.id === linkedAccountId);
  const counterpartyAcc = accounts.find((a) => a.id === counterpartyAccountId);
  const learnedMatch = useMemo(() => {
    if (!linkedAcc) return { matched: false, confidence: 'none' as const, reason: null };
    return matchesLearnedGreenDebitRule({
      id: linkedAcc.id,
      name: linkedAcc.name,
      category: linkedAcc.category,
      bucket: getAccountBucket(linkedAcc),
    });
  }, [linkedAcc]);

  if (!pending) return null;

  const isIncoming = flow === 'scanner_credit';
  const isMoneyTransfer = pending.purposeType === 'money_transfer';
  const isScannerGallaDeduct = pending.purposeType === 'scanner_galla_deduct';
  const parsedAmount = Number(amount || 0);
  const parsedFee = Math.max(0, Number(fee || 0));
  const effectiveCounterpartyCreditAmt =
    isMoneyTransfer && includeCommInCashGalla ? parsedAmount + parsedFee : parsedAmount;

  const itrLabelMap: Record<ItrClass, string> = {
    dukan_kharch: '🏪 Dukan Kharch (ITR Expense)',
    loan_emi: '🏦 Loan EMI / Repayment',
    ghar_kharch: '🏠 Ghar Kharch (Drawings)',
    party_other: '➖ Party / Receiver / Other',
  };

  const handleSave = async () => {
    if (submitLockRef.current || saving) return;
    if (!parsedAmount || parsedAmount <= 0) {
      setErrMsg('Please enter a valid positive amount (₹).');
      return;
    }
    if (!linkedAccountId) {
      setErrMsg('Please select a valid account.');
      return;
    }

    submitLockRef.current = true;
    setSaving(true);
    setErrMsg('');
    try {
      const effectiveCounterparty =
        isIncoming && deductGalla && cashGallaAcc && cashGallaAcc.id !== linkedAccountId
          ? cashGallaAcc.id
          : counterpartyAccountId || undefined;
      const effectivePurpose =
        isIncoming && deductGalla && effectiveCounterparty === cashGallaAcc?.id
          ? 'scanner_galla_deduct'
          : isMoneyTransfer
          ? 'money_transfer'
          : undefined;
      const cleanDep = depositorName.trim();
      const cleanReq = requesterName.trim();
      const cleanRec = transferReceiverName.trim();
      const cleanCashRec = cashReceiverName.trim();
      const cleanCashGiver = cashGiverName.trim();
      const hasInlineKyc = Boolean(
        kycName.trim() ||
          kycPhone.trim() ||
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

      await onConfirm({
        ...pending,
        flow,
        scannerName: scannerName.trim() || pending.scannerName,
        linkedAccountId,
        counterpartyAccountId: effectiveCounterparty,
        purposeType: effectivePurpose,
        itrClass: isIncoming ? undefined : itrClass,
        expenseMember:
          !isIncoming && (itrClass === 'dukan_kharch' || itrClass === 'ghar_kharch')
            ? expenseMember
            : undefined,
        amount: parsedAmount,
        fee: parsedFee,
        includeCommissionInCashGalla: parsedFee > 0 ? includeCommInCashGalla : false,
        includeCommissionInVyapar: parsedFee > 0 ? includeCommInVyapar : false,
        vyaparAccountId: vyaparAcc?.id,
        note: note.trim(),
        customerRegisterMeta: hasInlineKyc
          ? {
              ...(pending.customerRegisterMeta || {}),
              customerName:
                kycName.trim() ||
                cleanDep ||
                cleanReq ||
                cleanCashRec ||
                cleanCashGiver ||
                cleanRec ||
                undefined,
              customerPhone: kycPhone.trim() || undefined,
              idOrRef: custIdRef.trim() || undefined,
              customerPhotoDataUrl: custPhoto || undefined,
              docPhotoDataUrl: custDocPhoto || undefined,
              govDocType: custDocPhoto || custGovDocLabel.trim() ? custGovDocType : undefined,
              govDocLabel: custGovDocLabel.trim() || undefined,
              signatureDataUrl: custSignature || undefined,
              serviceType: pending.customerRegisterMeta?.serviceType || 'UPI',
              depositorName: cleanDep || undefined,
              requesterName: cleanReq || undefined,
              transferReceiverName: cleanRec || undefined,
              cashReceiverName: cleanCashRec || undefined,
              cashGiverName: cleanCashGiver || undefined,
            }
          : pending.customerRegisterMeta,
        kycCustomer: hasInlineKyc
          ? {
              ...(pending.kycCustomer || {}),
              name:
                kycName.trim() ||
                cleanDep ||
                cleanReq ||
                cleanCashRec ||
                cleanCashGiver ||
                cleanRec ||
                `Customer (${kycPhone.trim() || custIdRef.trim()})`,
              phone: kycPhone.trim(),
              aadhaarLast4: pending.kycCustomer?.aadhaarLast4 || '',
              pan: pending.kycCustomer?.pan || '',
              serviceType: isIncoming ? 'Scanner / UPI Receipt' : 'UPI Transfer / Pay',
              amount: parsedAmount,
              photoDataUrl: custPhoto || pending.kycCustomer?.photoDataUrl || '',
              docPhotoDataUrl: custDocPhoto || pending.kycCustomer?.docPhotoDataUrl || undefined,
              govDocType:
                custDocPhoto || custGovDocLabel.trim()
                  ? custGovDocType
                  : pending.kycCustomer?.govDocType,
              govDocLabel: custGovDocLabel.trim() || pending.kycCustomer?.govDocLabel || undefined,
              signatureDataUrl: custSignature || pending.kycCustomer?.signatureDataUrl || undefined,
              note: note.trim(),
              staff,
              accountId: linkedAccountId,
            }
          : pending.kycCustomer,
      });
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save entry');
      setSaving(false);
      submitLockRef.current = false;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-5">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Top Banner */}
        <div
          className={`flex items-center justify-between px-5 py-4 border-b ${
            isIncoming
              ? 'bg-emerald-50 border-emerald-200'
              : 'bg-rose-50 border-rose-200'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                isIncoming
                  ? 'bg-emerald-700 text-white'
                  : 'bg-rose-700 text-white'
              }`}
            >
              {isIncoming ? <ArrowDownLeft className="h-5 w-5" /> : <ArrowUpRight className="h-5 w-5" />}
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                क्या यह सही है? (Kya ye sahi hai?)
              </h3>
              <p className="text-xs font-semibold text-slate-600">
                {isScannerGallaDeduct
                  ? 'SCANNER RECEIPT — Credit To Portal/Bank (Blue Asset Dr.) · Deduct Cash Galla (−₹)'
                  : isMoneyTransfer
                  ? 'MONEY TRANSFER — Debit UPI/Bank (−₹) · Credit Cash Galla (Blue Asset Dr.)'
                  : isIncoming
                  ? 'CREDIT (Money Received — Green) → Asset Dr. (Blue)'
                  : 'DEBIT / PAY OUT — Outgoing Payment (Cr. −Asset)'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-white/80"
            aria-label="Cancel confirmation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Explicit CREDIT vs DEBIT selector when not a fixed 2-leg Money Transfer / Galla Deduct */}
          {!isMoneyTransfer && !isScannerGallaDeduct && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                <span>Apply CREDIT or DEBIT? (चुनें: Credit या Debit)</span>
                {learnedMatch.matched && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                    <Sparkles className="h-3 w-3" />
                    Auto Green Debit Rule
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setFlow('scanner_credit')}
                  className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                    flow === 'scanner_credit'
                      ? 'border-emerald-700 bg-emerald-700 text-white shadow-xs'
                      : 'border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-50'
                  }`}
                >
                  🟢 CREDIT (Money Received / +Asset Dr.)
                </button>
                <button
                  type="button"
                  onClick={() => setFlow('upi_debit')}
                  className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                    flow === 'upi_debit'
                      ? 'border-rose-700 bg-rose-700 text-white shadow-xs'
                      : 'border-rose-200 bg-white text-rose-800 hover:bg-rose-50'
                  }`}
                >
                  🔴 DEBIT / Pay Out (Cr. −Asset)
                </button>
              </div>
            </div>
          )}

          {/* Amount Hero Strip */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
            <div className="flex items-center gap-3 min-w-0">
              {isIncoming &&
                scanners.find((s) => s.id === pending.scannerId || s.label === scannerName)?.qrImageDataUrl && (
                  <img
                    src={
                      scanners.find((s) => s.id === pending.scannerId || s.label === scannerName)!
                        .qrImageDataUrl
                    }
                    alt={scannerName}
                    className="h-11 w-11 rounded-lg border border-slate-200 bg-white object-contain p-0.5 shrink-0"
                  />
                )}
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  {isScannerGallaDeduct
                    ? 'Scanner Receipt → Credit To Destination'
                    : isMoneyTransfer
                    ? 'Money Transfer → Cash Galla (+)'
                    : isIncoming
                    ? 'Money Received (Green Credit Inflow)'
                    : 'Outgoing Payment (Debit / Pay)'}
                </div>
                <div className="text-xs text-slate-600 mt-0.5 flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">
                    {new Date(pending.timestamp).toLocaleString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    · Staff: {staff}
                  </span>
                </div>
              </div>
            </div>

            <div className="text-right">
              <div
                className={`font-mono text-2xl font-extrabold tabular-nums ${
                  isIncoming ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {isIncoming ? '+' : '-'}
                {formatINR(parsedAmount)}
              </div>
              {parsedFee > 0 && (
                <div className="font-mono text-xs font-bold text-emerald-700 tabular-nums">
                  + Comm {formatINR(parsedFee)}
                </div>
              )}
            </div>
          </div>

          {/* Details / Inline Edit View */}
          {!editing ? (
            <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 text-xs">
              <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="font-medium text-slate-500">
                  {isIncoming ? 'Scanner / Source' : 'Mode / Purpose'}
                </span>
                <span className="font-bold text-slate-900 flex items-center gap-1.5 text-right">
                  <QrCode className="h-3.5 w-3.5 text-blue-700 shrink-0" />
                  {scannerName}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="font-medium text-slate-500">
                  {isScannerGallaDeduct
                    ? 'Credit To (Portal / Bank +)'
                    : isMoneyTransfer
                    ? 'Debit From UPI / Bank (−)'
                    : isIncoming
                    ? 'Linked Asset Account (Blue Dr. +)'
                    : 'From Account (Cr. −)'}
                </span>
                <div className="text-right">
                  <div className="font-bold text-slate-900">
                    {linkedAcc ? linkedAcc.name : linkedAccountId}
                  </div>
                  {linkedAcc && parsedAmount > 0 && (() => {
                    const delta = isIncoming ? -parsedAmount : parsedAmount;
                    const beforeRaw = Number(linkedAcc.balance || 0);
                    const afterRaw = beforeRaw + delta;
                    const afterMeta = getAccountVisualMeta({ ...linkedAcc, balance: afterRaw });
                    return (
                      <div className="font-mono text-[11px] text-slate-500">
                        {formatRawBalance(beforeRaw)} →{' '}
                        <span className={`font-bold ${afterMeta.textClass}`}>
                          {formatRawBalance(afterRaw)}
                        </span>
                      </div>
                    );
                  })()}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="font-medium text-slate-500">
                  {isScannerGallaDeduct
                    ? 'Deducted From (−)'
                    : isMoneyTransfer
                    ? 'Credit To (Cash Galla +)'
                    : isIncoming
                    ? 'Customer / Counterparty (Green Cr.)'
                    : 'Receiver / Purpose (Dr.)'}
                </span>
                <div className="text-right">
                  <div className="font-semibold text-slate-800">
                    {counterpartyAcc
                      ? isScannerGallaDeduct
                        ? `${counterpartyAcc.name} (−${formatINR(parsedAmount)})`
                        : isMoneyTransfer
                        ? `${counterpartyAcc.name} (+${formatINR(effectiveCounterpartyCreditAmt)}${
                            includeCommInCashGalla && parsedFee > 0 ? ` incl. ₹${parsedFee} Comm` : ''
                          })`
                        : `${counterpartyAcc.name} (${isIncoming ? 'Cr.' : 'Dr.'})`
                      : pending.receiverInfo
                      ? pending.receiverInfo
                      : isIncoming
                      ? 'Customer / Sales / Money Received'
                      : itrLabelMap[itrClass]}
                  </div>
                  {counterpartyAcc && counterpartyAcc.id !== linkedAccountId && parsedAmount > 0 && (() => {
                    const delta = isIncoming ? parsedAmount : -effectiveCounterpartyCreditAmt;
                    const beforeRaw = Number(counterpartyAcc.balance || 0);
                    const afterRaw = beforeRaw + delta;
                    const afterMeta = getAccountVisualMeta({ ...counterpartyAcc, balance: afterRaw });
                    return (
                      <div className="font-mono text-[11px] text-slate-500">
                        {formatRawBalance(beforeRaw)} →{' '}
                        <span className={`font-bold ${afterMeta.textClass}`}>
                          {formatRawBalance(afterRaw)}
                        </span>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {(!isIncoming || parsedFee > 0) && (
                <div className="px-4 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium text-slate-500">Commission / Fee (₹)</span>
                    <span className="font-mono font-bold text-emerald-700">
                      {parsedFee > 0
                        ? `+${formatINR(parsedFee)} (Auto-Add → ${[
                            includeCommInCashGalla ? cashGallaAcc?.name || 'Cash Galla' : '',
                            includeCommInVyapar ? vyaparAcc?.name || 'Vyapar' : '',
                          ]
                            .filter(Boolean)
                            .join(' & ') || 'Tracked Only'})`
                        : '₹0'}
                    </span>
                  </div>
                  {parsedFee > 0 && includeCommInCashGalla && cashGallaAcc && cashGallaAcc.id !== counterpartyAccountId && (() => {
                    const beforeRaw = Number(cashGallaAcc.balance || 0);
                    const delta = cashGallaAcc.id === linkedAccountId ? 0 : -parsedFee;
                    if (delta === 0) return null;
                    const afterRaw = beforeRaw + delta;
                    return (
                      <div className="flex items-center justify-between rounded-md bg-blue-50/70 px-2.5 py-1 font-mono text-[11px]">
                        <span className="font-sans font-semibold text-blue-900">
                          💵 {cashGallaAcc.name} (+{formatINR(parsedFee)} Dr.):
                        </span>
                        <span>
                          {formatRawBalance(beforeRaw)} →{' '}
                          <strong className="text-blue-800">{formatRawBalance(afterRaw)}</strong>
                        </span>
                      </div>
                    );
                  })()}
                  {parsedFee > 0 && includeCommInVyapar && (() => {
                    const beforeRaw = Number(vyaparAcc?.balance || 0);
                    const afterRaw = beforeRaw - parsedFee;
                    return (
                      <div className="flex items-center justify-between rounded-md bg-emerald-50/80 px-2.5 py-1 font-mono text-[11px]">
                        <span className="font-sans font-semibold text-emerald-900">
                          🟢 {vyaparAcc?.name || 'Vyapar (New Under Assets)'} (+{formatINR(parsedFee)} Dr.):
                        </span>
                        <span>
                          {vyaparAcc ? formatRawBalance(beforeRaw) : '₹0 Settled'} →{' '}
                          <strong className="text-emerald-800">{formatRawBalance(afterRaw)}</strong>
                        </span>
                      </div>
                    );
                  })()}
                </div>
              )}

              <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="font-medium text-slate-500">Type</span>
                <span
                  className={`font-bold ${
                    isIncoming ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {isScannerGallaDeduct
                    ? 'SCANNER RECEIPT — Cash Galla Deducted (−) & Credit To Selected Destination (+)'
                    : isMoneyTransfer
                    ? 'MONEY TRANSFER — UPI/Bank Debited (−) & Cash Galla Credited (+)'
                    : isIncoming
                    ? 'CREDIT — Money Received / Scanner Jama (Green)'
                    : 'DEBIT — UPI Transfer / Pay Out'}
                </span>
              </div>

              {(kycName.trim() ||
                kycPhone.trim() ||
                custIdRef.trim() ||
                custPhoto ||
                custDocPhoto ||
                custSignature ||
                depositorName.trim() ||
                requesterName.trim() ||
                transferReceiverName.trim() ||
                cashReceiverName.trim() ||
                cashGiverName.trim()) && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-indigo-50/40">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {custPhoto && (
                      <img
                        src={custPhoto}
                        alt="Customer"
                        className="h-9 w-9 rounded-lg border border-slate-200 object-cover shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-indigo-900">
                        📒 Customer Register Entry
                      </div>
                      <div className="text-xs font-semibold text-slate-800 truncate">
                        {[kycName.trim(), kycPhone.trim(), custIdRef.trim()].filter(Boolean).join(' · ') || 'Walk-In Customer'}
                      </div>
                      {(depositorName.trim() ||
                        requesterName.trim() ||
                        transferReceiverName.trim() ||
                        cashReceiverName.trim() ||
                        cashGiverName.trim()) && (
                        <div className="text-[11px] text-indigo-800 break-words mt-0.5">
                          {[
                            depositorName.trim() ? `Kisne Dalwaya: ${depositorName.trim()}` : '',
                            transferReceiverName.trim()
                              ? `Kisko Dalwaya/Transfer: ${transferReceiverName.trim()}`
                              : '',
                            requesterName.trim() ? `Kisse Mangwaya: ${requesterName.trim()}` : '',
                            cashReceiverName.trim() ? `Cash Kisne Liya: ${cashReceiverName.trim()}` : '',
                            cashGiverName.trim() ? `Cash Kisne Diya: ${cashGiverName.trim()}` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                      {(custSignature || custDocPhoto) && (
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          {custSignature && (
                            <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-white px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                              <img
                                src={custSignature}
                                alt="Signature"
                                className="h-4 w-10 object-contain"
                              />
                              Signed ✓
                            </span>
                          )}
                          {custDocPhoto && (
                            <span className="inline-flex items-center gap-1 rounded border border-blue-200 bg-white px-1.5 py-0.5 text-[10px] font-bold text-blue-800">
                              {formatGovDocTypeLabel(custGovDocType, custGovDocLabel)} ✓
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div className="px-4 py-2.5 space-y-1">
                <span className="font-medium text-slate-500 block">Note / Narration / UTR</span>
                <p className="font-mono text-xs text-slate-800 bg-slate-50 rounded-lg p-2 border border-slate-200 break-words">
                  {note || '-'}
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/40 p-3.5 text-xs">
              {isIncoming && scanners.length > 0 && (
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Select Scanner / QR
                  </label>
                  <select
                    value={
                      scanners.find((s) => s.label === scannerName)?.id || ''
                    }
                    onChange={(e) => {
                      const sc = scanners.find((s) => s.id === e.target.value);
                      if (sc) {
                        setScannerName(sc.label);
                        if (sc.linkedAccountId && !isScannerGallaDeduct) {
                          setLinkedAccountId(sc.linkedAccountId);
                        }
                      }
                    }}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold"
                  >
                    <option value="">Custom ({scannerName})</option>
                    {scanners.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label} ({s.upiId})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    Principal Amount (₹)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm font-bold"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-emerald-800">
                    Commission (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={fee}
                    onChange={(e) => setFee(e.target.value)}
                    className="h-10 w-full rounded-lg border border-emerald-300 bg-white px-3 font-mono text-sm font-bold text-emerald-900"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-700">
                    {isScannerGallaDeduct
                      ? 'Credit To Portal / Bank (+)'
                      : isMoneyTransfer
                      ? 'Debit From UPI / Bank (−)'
                      : isIncoming
                      ? 'Linked Asset Account (Dr. +)'
                      : 'From UPI / Bank (Cr. −)'}
                  </label>
                  <select
                    value={linkedAccountId}
                    onChange={(e) => setLinkedAccountId(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                  >
                    {sortedAccounts.map((a) => {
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

              {parsedFee > 0 && (
                <div className="space-y-1.5">
                  <label className="flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={includeCommInCashGalla}
                        onChange={(e) => setIncludeCommInCashGalla(e.target.checked)}
                      />
                      <span>Add Commission (+{formatINR(parsedFee)}) to {cashGallaAcc?.name || 'Cash Galla'}</span>
                    </span>
                    {isMoneyTransfer && (
                      <span className="font-mono text-[11px] text-blue-800">
                        Cash Galla (+): {formatINR(effectiveCounterpartyCreditAmt)}
                      </span>
                    )}
                  </label>
                  <label className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-900 cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={includeCommInVyapar}
                        onChange={(e) => setIncludeCommInVyapar(e.target.checked)}
                      />
                      <span>Add Commission (+{formatINR(parsedFee)}) to {vyaparAcc?.name || 'Vyapar (Assets)'}</span>
                    </span>
                    <span className="font-mono text-[11px] text-emerald-700">
                      Under 24×7 Assets
                    </span>
                  </label>
                </div>
              )}

              {isIncoming && cashGallaAcc && cashGallaAcc.id !== linkedAccountId && (
                <label className="flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 cursor-pointer">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={deductGalla}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setDeductGalla(checked);
                        if (checked) setCounterpartyAccountId(cashGallaAcc.id);
                        else if (counterpartyAccountId === cashGallaAcc.id) setCounterpartyAccountId('');
                      }}
                    />
                    <span>Cash Galla se Cash diya? (−{cashGallaAcc.name})</span>
                  </span>
                  <span className="font-mono text-[11px] text-rose-700">
                    {deductGalla ? `−${formatINR(parsedAmount)} Cash Out` : 'Direct QR Receipt (+Portal Dr. Only)'}
                  </span>
                </label>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {!isIncoming && (
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700">
                      Expense / Reason Category
                    </label>
                    <select
                      value={itrClass}
                      onChange={(e) => setItrClass(e.target.value as ItrClass)}
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                    >
                      <option value="party_other">➖ Party / Receiver / Money Transfer</option>
                      <option value="dukan_kharch">🏪 Dukan Kharch (ITR)</option>
                      <option value="ghar_kharch">🏠 Ghar Kharch (Drawings)</option>
                      <option value="loan_emi">🏦 Loan / Card Payment</option>
                    </select>
                    {(itrClass === 'dukan_kharch' || itrClass === 'ghar_kharch') && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                          Member:
                        </span>
                        {EXPENSE_MEMBERS.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setExpenseMember(m)}
                            className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold transition-colors ${
                              expenseMember === m
                                ? 'border-blue-600 bg-blue-600 text-white'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className={isIncoming ? 'sm:col-span-2' : ''}>
                  <label className="mb-1 block font-semibold text-slate-700">
                    {isScannerGallaDeduct
                      ? 'Deduct From Account (Cash Galla −)'
                      : isMoneyTransfer
                      ? 'Credit To Account (Cash Galla +)'
                      : isIncoming
                      ? 'Customer / Party Khata (Optional — Default: Sales/Counterparty)'
                      : 'Receiver / Party Khata (Optional — Default: Direct Expense)'}
                  </label>
                  <select
                    value={counterpartyAccountId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCounterpartyAccountId(val);
                      if (cashGallaAcc && val !== cashGallaAcc.id) setDeductGalla(false);
                    }}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                  >
                    <option value="">
                      {isIncoming
                        ? 'General Customer / Sales (Single Account Dr. +)'
                        : 'External Receiver / Direct Expense (Single Account Cr. −)'}
                    </option>
                    {sortedAccounts
                      .filter((a) => a.id !== linkedAccountId)
                      .map((a) => {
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
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={kycName}
                  onChange={(e) => setKycName(e.target.value)}
                  placeholder="Optional Customer Name (Register)"
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs"
                />
                <input
                  type="tel"
                  value={kycPhone}
                  onChange={(e) => setKycPhone(e.target.value)}
                  placeholder="Optional Customer Mobile"
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs"
                />
                <input
                  type="text"
                  value={custIdRef}
                  onChange={(e) => setCustIdRef(e.target.value)}
                  placeholder="Optional ID / Aadhaar / UTR Ref"
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs"
                />
                <div className="flex items-center gap-2">
                  <input
                    ref={custPhotoInputRef}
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
                    onClick={() => custPhotoInputRef.current?.click()}
                    className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    {custPhoto ? 'Change Customer Photo' : 'Customer Photo'}
                  </button>
                  {custPhoto && (
                    <img
                      src={custPhoto}
                      alt="Customer"
                      className="h-9 w-9 rounded border border-slate-300 object-cover shrink-0"
                    />
                  )}
                </div>
                <input
                  type="text"
                  value={depositorName}
                  onChange={(e) => setDepositorName(e.target.value)}
                  placeholder="Kisne Dalwaya (Depositor)"
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs"
                />
                <input
                  type="text"
                  value={transferReceiverName}
                  onChange={(e) => setTransferReceiverName(e.target.value)}
                  placeholder="Kisko Dalwaya / Transfer Kiya"
                  className="h-9 rounded-lg border border-blue-200 bg-white px-3 text-xs"
                />
                <input
                  type="text"
                  value={requesterName}
                  onChange={(e) => setRequesterName(e.target.value)}
                  placeholder="Kisse Mangwaya (Requester)"
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs"
                />
                <input
                  type="text"
                  value={cashReceiverName}
                  onChange={(e) => setCashReceiverName(e.target.value)}
                  placeholder="Cash Kisne Liya"
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs"
                />
                <input
                  type="text"
                  value={cashGiverName}
                  onChange={(e) => setCashGiverName(e.target.value)}
                  placeholder="Cash Kisne Diya"
                  className="h-9 sm:col-span-2 rounded-lg border border-slate-300 bg-white px-3 text-xs"
                />
              </div>

              <div className="space-y-2.5">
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

              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Note / Narration / UTR
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
                />
              </div>
            </div>
          )}

          {errMsg && (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {errMsg}
            </p>
          )}

          {/* Action Buttons */}
          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onCancel}
                disabled={saving}
                className="inline-flex min-h-[42px] flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                ✕ Cancel
              </button>
              <button
                type="button"
                onClick={() => setEditing(!editing)}
                disabled={saving}
                className={`inline-flex min-h-[42px] flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-semibold transition-colors ${
                  editing
                    ? 'border-blue-600 bg-blue-50 text-blue-800'
                    : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                }`}
              >
                <Pencil className="h-3.5 w-3.5" />
                {editing ? 'Done Editing' : '✎ Edit'}
              </button>
            </div>

            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-5 py-2 text-xs font-bold text-white disabled:opacity-60 ${
                isIncoming
                  ? 'bg-emerald-700 hover:bg-emerald-800'
                  : 'bg-blue-700 hover:bg-blue-800'
              }`}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              {saving ? 'Saving...' : '✓ Haan, Sahi Hai (Save Entry)'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
