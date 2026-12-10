import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { toPng } from 'html-to-image';
import type {
  CustomerRegisterEntry,
  ShopAccount,
  ShopTransaction,
  WalkInCustomer,
} from '../types/hisab';
import {
  computeBucketTotals,
  formatINR,
  getDisplayBalance,
  getItrTagLabel,
  getSpecialKhataKind,
  isZeroImpactVerification,
} from './accounting';
import { formatAadhaarDisplay, formatGovDocTypeLabel } from './kycVault';
import { hasDevanagari, transliterateDevanagariToLatin } from './khatabookReconcile';
import { summarizeCustomerRegisterEntries } from './customerRegisterVault';

function pdfSafeText(val: string | undefined): string {
  const s = (val || '').trim();
  if (!s) return '-';
  if (hasDevanagari(s)) {
    const latin = transliterateDevanagariToLatin(s).replace(/\s+/g, ' ').trim();
    return latin ? `${latin}` : s;
  }
  return s;
}

export async function compressImageTo150KB(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxDim = 960;
        let width = img.width;
        let height = img.height;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        let quality = 0.82;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        // Iteratively shrink until under ~150KB (~200,000 base64 chars)
        while (dataUrl.length > 200_000 && quality > 0.25) {
          quality -= 0.1;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        if (dataUrl.length > 200_000) {
          canvas.width = Math.round(width * 0.65);
          canvas.height = Math.round(height * 0.65);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          dataUrl = canvas.toDataURL('image/jpeg', 0.6);
        }
        resolve(dataUrl);
      };
      img.onerror = () => reject(new Error('Failed to load image for compression'));
      img.src = reader.result as string;
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export async function compressSignatureImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 520;
        const maxH = 200;
        let width = img.width || maxW;
        let height = img.height || maxH;
        const scale = Math.min(1, maxW / width, maxH / height);
        width = Math.max(120, Math.round(width * scale));
        height = Math.max(60, Math.round(height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        let quality = 0.86;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > 80_000 && quality > 0.35) {
          quality -= 0.1;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        resolve(dataUrl);
      };
      img.onerror = () => reject(new Error('Failed to load signature image'));
      img.src = reader.result as string;
    };
    reader.onerror = () => reject(new Error('Failed to read signature file'));
    reader.readAsDataURL(file);
  });
}

export function buildKycProofSlipPdf(
  customer: WalkInCustomer,
  linkedAccount?: ShopAccount | null
): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text('DHANLAXMI CSC / E-MITRA & SBI SEWA KENDRA', 14, 13);
  doc.setFontSize(10);
  doc.text('Customer KYC Vault & Verification Proof Slip (A4 Official Copy)', 14, 21);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.text(`KYC Profile ID: ${customer.id}`, 14, 38);
  doc.text(
    `Date & Time: ${new Date(customer.updatedAt || customer.createdAt).toLocaleString('en-IN')}`,
    14,
    45
  );
  doc.text(`Handled By Staff: ${customer.staff}`, 14, 52);
  if (linkedAccount) {
    const disp = getDisplayBalance(linkedAccount);
    doc.text(
      `Linked Khata: ${pdfSafeText(linkedAccount.name)} (${formatINR(disp.absAmount)} ${disp.side})`,
      14,
      59
    );
  }

  if (customer.photoDataUrl && customer.photoDataUrl.startsWith('data:image')) {
    try {
      doc.addImage(
        customer.photoDataUrl,
        detectJsPdfImageFormat(customer.photoDataUrl),
        152,
        34,
        42,
        42
      );
      doc.setDrawColor(203, 213, 225);
      doc.rect(152, 34, 42, 42);
    } catch {
      // ignore invalid image
    }
  }

  const rows: string[][] = [
    ['Customer Full Name', pdfSafeText(customer.name)],
    ['Father / Husband Name', pdfSafeText(customer.fatherOrHusbandName)],
    ['Mobile Number', customer.phone || '-'],
    ['Aadhaar Number', formatAadhaarDisplay(customer, false)],
    ['Village / Address', pdfSafeText(customer.villageOrAddress)],
    ['PAN Number', customer.pan ? customer.pan.toUpperCase() : '-'],
    ['Jan Aadhaar / Bank A/c No.', pdfSafeText(customer.janAadhaarOrAccount)],
    ['Service / Profile Category', pdfSafeText(customer.serviceType)],
    ['Last / Linked Amount', customer.amount ? formatINR(customer.amount) : '-'],
    ['Staff Remarks / Note', pdfSafeText(customer.note)],
  ];

  autoTable(doc, {
    startY: 84,
    head: [['Field', 'Customer Verified Details']],
    body: rows,
    theme: 'grid',
    headStyles: { fillColor: [30, 64, 175] },
    styles: { fontSize: 10, cellPadding: 3.5 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 62 } },
  });

  let finalY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 185;

  if (customer.docPhotoDataUrl && customer.docPhotoDataUrl.startsWith('data:image')) {
    if (finalY > 215) {
      doc.addPage();
      finalY = 20;
    }
    try {
      const govLabel = pdfSafeText(
        formatGovDocTypeLabel(customer.govDocType, customer.govDocLabel)
      );
      doc.setFontSize(9);
      doc.setTextColor(71, 85, 105);
      doc.text(`Attached ID / Gov Document (${govLabel}):`, 14, finalY + 8);
      doc.addImage(
        customer.docPhotoDataUrl,
        detectJsPdfImageFormat(customer.docPhotoDataUrl),
        14,
        finalY + 11,
        68,
        42
      );
      doc.setDrawColor(203, 213, 225);
      doc.rect(14, finalY + 11, 68, 42);
      finalY += 56;
    } catch {
      // ignore invalid doc image
    }
  }

  if (finalY > 240) {
    doc.addPage();
    finalY = 25;
  }

  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Declaration: I confirm that the above KYC & CSC/AEPS/DMT details are verified and used with my consent.',
    14,
    finalY + 10
  );

  if (customer.signatureDataUrl && customer.signatureDataUrl.startsWith('data:image')) {
    try {
      doc.addImage(
        customer.signatureDataUrl,
        detectJsPdfImageFormat(customer.signatureDataUrl),
        14,
        finalY + 14,
        48,
        16
      );
    } catch {
      // ignore invalid signature image
    }
  }

  doc.setDrawColor(148, 163, 184);
  doc.line(14, finalY + 32, 74, finalY + 32);
  doc.line(136, finalY + 32, 196, finalY + 32);
  doc.text('Customer Signature / Thumb', 14, finalY + 38);
  doc.text(`Authorised Sign (${customer.staff})`, 136, finalY + 38);

  return doc;
}

export function downloadKycProofSlipPdf(
  customer: WalkInCustomer,
  linkedAccount?: ShopAccount | null
) {
  const doc = buildKycProofSlipPdf(customer, linkedAccount);
  doc.save(`KYC_Slip_${(customer.name || 'Customer').replace(/\s+/g, '_')}.pdf`);
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function printKycProofSlip(
  customer: WalkInCustomer,
  linkedAccount?: ShopAccount | null
) {
  const disp = linkedAccount ? getDisplayBalance(linkedAccount) : null;
  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>KYC Slip - ${escapeHtml(customer.name || 'Customer')}</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 0; }
  .header { background: #0f172a; color: #fff; padding: 14px 18px; border-radius: 6px; margin-bottom: 14px; }
  .header h1 { margin: 0; font-size: 16px; }
  .header p { margin: 4px 0 0; font-size: 11px; color: #cbd5e1; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 14px; }
  .meta { font-size: 12px; line-height: 1.6; }
  .photo { width: 110px; height: 110px; object-fit: cover; border: 1px solid #cbd5e1; border-radius: 6px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 14px; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
  th { background: #1e40af; color: #fff; }
  td.label { width: 34%; font-weight: 600; background: #f8fafc; }
  .doc-box { margin-top: 10px; }
  .doc-box img { max-width: 260px; max-height: 160px; object-fit: contain; border: 1px solid #cbd5e1; border-radius: 6px; }
  .decl { font-size: 11px; color: #475569; margin: 16px 0 36px; }
  .signs { display: flex; justify-content: space-between; font-size: 11px; color: #334155; }
  .signs div { width: 200px; border-top: 1px solid #94a3b8; padding-top: 6px; text-align: center; }
</style>
</head>
<body>
  <div class="header">
    <h1>DHANLAXMI CSC / E-MITRA &amp; SBI SEWA KENDRA</h1>
    <p>Customer KYC Vault &amp; Verification Proof Slip (A4 Official Copy)</p>
  </div>
  <div class="top">
    <div class="meta">
      <div><strong>KYC ID:</strong> ${escapeHtml(customer.id)}</div>
      <div><strong>Date:</strong> ${escapeHtml(new Date(customer.updatedAt || customer.createdAt).toLocaleString('en-IN'))}</div>
      <div><strong>Staff:</strong> ${escapeHtml(customer.staff)}</div>
      ${
        linkedAccount && disp
          ? `<div><strong>Linked Khata:</strong> ${escapeHtml(linkedAccount.name)} (${escapeHtml(formatINR(disp.absAmount))} ${disp.side})</div>`
          : ''
      }
    </div>
    ${
      customer.photoDataUrl
        ? `<img class="photo" src="${customer.photoDataUrl}" alt="Customer Photo" />`
        : ''
    }
  </div>
  <table>
    <thead><tr><th colspan="2">Customer Verified Details</th></tr></thead>
    <tbody>
      <tr><td class="label">Customer Full Name</td><td>${escapeHtml(customer.name || '-')}</td></tr>
      <tr><td class="label">Father / Husband Name</td><td>${escapeHtml(customer.fatherOrHusbandName || '-')}</td></tr>
      <tr><td class="label">Mobile Number</td><td>${escapeHtml(customer.phone || '-')}</td></tr>
      <tr><td class="label">Aadhaar Number</td><td>${escapeHtml(formatAadhaarDisplay(customer, false))}</td></tr>
      <tr><td class="label">Village / Address</td><td>${escapeHtml(customer.villageOrAddress || '-')}</td></tr>
      <tr><td class="label">PAN Number</td><td>${escapeHtml(customer.pan ? customer.pan.toUpperCase() : '-')}</td></tr>
      <tr><td class="label">Jan Aadhaar / Account No.</td><td>${escapeHtml(customer.janAadhaarOrAccount || '-')}</td></tr>
      <tr><td class="label">Service Category</td><td>${escapeHtml(customer.serviceType || '-')}</td></tr>
      <tr><td class="label">Remarks / Note</td><td>${escapeHtml(customer.note || '-')}</td></tr>
    </tbody>
  </table>
  ${
    customer.docPhotoDataUrl
      ? `<div class="doc-box"><p style="font-size:11px;font-weight:600;margin:0 0 6px;">ID / Gov Document Proof (${escapeHtml(
          formatGovDocTypeLabel(customer.govDocType, customer.govDocLabel)
        )}):</p><img src="${customer.docPhotoDataUrl}" alt="Document" /></div>`
      : ''
  }
  <p class="decl">Declaration: I confirm that the above KYC &amp; CSC/AEPS/DMT details are verified and used with my consent.</p>
  <div class="signs" style="align-items:flex-end;">
    <div style="border-top:none;padding-top:0;">
      ${
        customer.signatureDataUrl && customer.signatureDataUrl.startsWith('data:image')
          ? `<img src="${customer.signatureDataUrl}" alt="Customer Signature" style="max-height:48px;max-width:165px;object-fit:contain;display:block;margin:0 auto 4px;background:#fff;" />`
          : '<div style="height:36px;border-top:none;"></div>'
      }
      <div style="border-top:1px solid #94a3b8;padding-top:6px;">Customer Signature / Thumb</div>
    </div>
    <div>Authorised Sign (${escapeHtml(customer.staff)})</div>
  </div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    downloadKycProofSlipPdf(customer, linkedAccount);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }
  }, 250);
}

export interface PassbookEntryRow {
  id: number;
  date: string;
  particulars: string;
  source: string;
  staff: string;
  debit: number;
  credit: number;
  runningRaw: number;
  runningDisplay: string;
  zeroImpact: boolean;
}

export function exportPassbookExcel(account: ShopAccount, rows: PassbookEntryRow[]) {
  const disp = getDisplayBalance(account);
  const sheetData = rows.map((r) => ({
    'Txn ID': r.id,
    'Date & Time': new Date(r.date).toLocaleString('en-IN'),
    Particulars: r.particulars,
    Source: r.source,
    Staff: r.staff,
    'Debit (Dr.) ₹': r.debit || 0,
    'Credit (Cr.) ₹': r.credit || 0,
    'Running Balance': r.runningDisplay,
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sheetData);
  XLSX.utils.book_append_sheet(wb, ws, 'Passbook');
  XLSX.writeFile(
    wb,
    `${account.name.replace(/[^a-zA-Z0-9]/g, '_')}_Passbook_${disp.absAmount}.xlsx`
  );
}

export function exportPassbookPdf(account: ShopAccount, rows: PassbookEntryRow[]) {
  const disp = getDisplayBalance(account);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 210, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.text(`Account Passbook: ${account.name}`, 14, 11);
  doc.setFontSize(9);
  doc.text(
    `Category: ${account.category} | Current Balance: ${formatINR(disp.absAmount)} ${disp.side}`,
    14,
    18
  );

  autoTable(doc, {
    startY: 30,
    head: [['Date', 'Particulars', 'Staff', 'Dr. (₹)', 'Cr. (₹)', 'Balance']],
    body: rows.map((r) => [
      new Date(r.date).toLocaleDateString('en-IN'),
      r.particulars.slice(0, 60),
      r.staff,
      r.debit ? r.debit.toLocaleString('en-IN') : '-',
      r.credit ? r.credit.toLocaleString('en-IN') : '-',
      r.runningDisplay,
    ]),
    styles: { fontSize: 8 },
    headStyles: { fillColor: [30, 64, 175] },
  });

  doc.save(`${account.name.replace(/[^a-zA-Z0-9]/g, '_')}_Passbook.pdf`);
}

export async function exportElementToPng(element: HTMLElement, filename: string) {
  const dataUrl = await toPng(element, { backgroundColor: '#ffffff', pixelRatio: 2 });
  const link = document.createElement('a');
  link.download = filename;
  link.href = dataUrl;
  link.click();
}

export interface CaItrSummary {
  periodLabel: string;
  totalCommissionEarned: number;
  dukanKharchTotal: number;
  loanInterestPaid: number;
  loanPrincipalPaid: number;
  gharKharchDrawings: number;
  netShopProfit: number;
  bucket1Assets: number;
  bucket2Udhari: number;
  bucket3Liabilities: number;
  netShuddhHisab: number;
}

export function computeCaItrSummary(
  accounts: ShopAccount[],
  periodTxs: ShopTransaction[],
  periodLabel: string
): CaItrSummary {
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  let totalCommissionEarned = 0;
  let dukanKharchTotal = 0;
  let loanInterestPaid = 0;
  let loanPrincipalPaid = 0;
  let gharKharchDrawings = 0;

  for (const tx of periodTxs) {
    if (isZeroImpactVerification(tx)) continue;
    const fromAcc = accountById.get(tx.from_account_id);
    const toAcc = accountById.get(tx.to_account_id);
    if (
      tx.from_account_id === tx.to_account_id &&
      ((fromAcc && getSpecialKhataKind(fromAcc)) || (toAcc && getSpecialKhataKind(toAcc)))
    ) {
      continue;
    }
    totalCommissionEarned += Number(tx.fee || 0);

    const note = (tx.note || '').toLowerCase();
    const src = (tx.source || '').toLowerCase();
    const amt = Number(tx.amount || 0);

    if (note.includes('[itr: dukan kharch]') || note.includes('dukan kharch') || src.includes('dukan')) {
      dukanKharchTotal += amt;
    } else if (note.includes('[itr: ghar kharch]') || note.includes('ghar kharch') || note.includes('drawings')) {
      gharKharchDrawings += amt;
    } else if (note.includes('[itr: loan emi') || note.includes('loan emi')) {
      const interestMatch = note.match(/interest[:\s₹]*([0-9,]+(?:\.[0-9]+)?)/i);
      const principalMatch = note.match(/principal[:\s₹]*([0-9,]+(?:\.[0-9]+)?)/i);
      if (interestMatch || principalMatch) {
        loanInterestPaid += interestMatch ? Number(interestMatch[1].replace(/,/g, '')) : 0;
        loanPrincipalPaid += principalMatch ? Number(principalMatch[1].replace(/,/g, '')) : 0;
      } else {
        loanPrincipalPaid += amt;
      }
    }
  }

  const {
    bucket1Assets,
    bucket2Udhari,
    bucket3Liabilities,
    netShuddhHisab,
  } = computeBucketTotals(accounts);

  const netShopProfit = totalCommissionEarned - dukanKharchTotal - loanInterestPaid;

  return {
    periodLabel,
    totalCommissionEarned,
    dukanKharchTotal,
    loanInterestPaid,
    loanPrincipalPaid,
    gharKharchDrawings,
    netShopProfit,
    bucket1Assets,
    bucket2Udhari,
    bucket3Liabilities,
    netShuddhHisab,
  };
}

export function exportCaItrAuditExcel(
  accounts: ShopAccount[],
  periodTxs: ShopTransaction[],
  summary: CaItrSummary
) {
  const wb = XLSX.utils.book_new();

  const pnlSheet = XLSX.utils.json_to_sheet([
    { 'Particulars (CA / ITR P&L)': 'Period', 'Amount (₹)': summary.periodLabel },
    { 'Particulars (CA / ITR P&L)': 'AEPS / DMT / CSC Commission Income', 'Amount (₹)': summary.totalCommissionEarned },
    { 'Particulars (CA / ITR P&L)': 'Less: Dukan Kharch (Allowable Business Expense)', 'Amount (₹)': summary.dukanKharchTotal },
    { 'Particulars (CA / ITR P&L)': 'Less: Loan Interest / Byaj (Allowable Deduction)', 'Amount (₹)': summary.loanInterestPaid },
    { 'Particulars (CA / ITR P&L)': 'Net Taxable Shop Profit (Est.)', 'Amount (₹)': summary.netShopProfit },
    { 'Particulars (CA / ITR P&L)': 'Memo: Loan Principal Repaid (Balance Sheet)', 'Amount (₹)': summary.loanPrincipalPaid },
    { 'Particulars (CA / ITR P&L)': 'Memo: Ghar Kharch / Personal Drawings (Capital A/c)', 'Amount (₹)': summary.gharKharchDrawings },
  ]);
  XLSX.utils.book_append_sheet(wb, pnlSheet, 'ITR P&L Summary');

  const bsSheet = XLSX.utils.json_to_sheet(
    accounts.map((a) => {
      const disp = getDisplayBalance(a);
      const special = getSpecialKhataKind(a);
      return {
        'Account ID': a.id,
        'Account Name': a.name,
        Bucket: special
          ? special === 'vyapar'
            ? 'Standalone: Vyapar Khata (Green)'
            : special === 'kharcha'
            ? 'Standalone: Kharcha Khata (Red)'
            : 'Standalone: Mal Khata (Yellow)'
          : disp.bucket === 'bucket1'
          ? 'Bucket 1: Apne Assets (Blue)'
          : disp.bucket === 'bucket2'
          ? 'Bucket 2: Udhari (Red)'
          : 'Bucket 3: Financer, Loans & Cards (Green)',
        Category: a.category,
        'Balance (₹)': disp.absAmount,
        'Dr/Cr': disp.side,
      };
    })
  );
  XLSX.utils.book_append_sheet(wb, bsSheet, 'Balance Sheet');

  const trialRows = accounts
    .filter((a) => !getSpecialKhataKind(a))
    .map((a) => {
      const disp = getDisplayBalance(a);
      return {
        'Account Name': a.name,
        Category: a.category,
        'Debit (Dr.) ₹': disp.side === 'Dr.' ? disp.absAmount : 0,
        'Credit (Cr.) ₹': disp.side === 'Cr.' ? disp.absAmount : 0,
      };
    });
  const totalDr = trialRows.reduce((s, r) => s + r['Debit (Dr.) ₹'], 0);
  const totalCr = trialRows.reduce((s, r) => s + r['Credit (Cr.) ₹'], 0);
  trialRows.push({
    'Account Name': 'TOTAL TRIAL BALANCE',
    Category: '-',
    'Debit (Dr.) ₹': totalDr,
    'Credit (Cr.) ₹': totalCr,
  });
  const trialSheet = XLSX.utils.json_to_sheet(trialRows);
  XLSX.utils.book_append_sheet(wb, trialSheet, 'Trial Balance');

  const ledgerSheet = XLSX.utils.json_to_sheet(
    periodTxs.map((tx) => ({
      ID: tx.id,
      Date: new Date(tx.created_at).toLocaleString('en-IN'),
      'Voucher Type':
        tx.from_account_id === tx.to_account_id
          ? tx.source.toLowerCase().includes('debit')
            ? 'Payment / Debit'
            : 'Receipt / Credit'
          : 'Contra / Journal',
      From: tx.from_account_id,
      To: tx.to_account_id,
      'Amount (₹)': tx.amount,
      'Fee/Comm (₹)': tx.fee,
      'ITR Tag': getItrTagLabel(tx.note)?.tag || '-',
      Staff: tx.staff,
      Source: tx.source,
      Note: tx.note,
    }))
  );
  XLSX.utils.book_append_sheet(wb, ledgerSheet, 'Tally Vouchers & Ledger');

  XLSX.writeFile(wb, `Dhanlaxmi_CA_ITR_Audit_Pack_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportCaItrAuditPdf(accounts: ShopAccount[], summary: CaItrSummary) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 210, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.text('DHANLAXMI SMART HISAB AI — CA & ITR AUDIT PACK', 14, 12);
  doc.setFontSize(9);
  doc.text(`Period: ${summary.periodLabel} | Generated: ${new Date().toLocaleString('en-IN')}`, 14, 19);

  autoTable(doc, {
    startY: 34,
    head: [['Profit & Loss / ITR Schedule', 'Amount (₹)']],
    body: [
      ['AEPS / DMT / CSC Fee & Commission Income', formatINR(summary.totalCommissionEarned)],
      ['Dukan Kharch (Allowable Business Expenses)', formatINR(summary.dukanKharchTotal)],
      ['Loan Byaj / Interest Paid (Sec 36 Deduction)', formatINR(summary.loanInterestPaid)],
      ['Net Estimated Shop Profit', formatINR(summary.netShopProfit)],
      ['Loan Principal Repaid (Liability Reduction)', formatINR(summary.loanPrincipalPaid)],
      ['Ghar Kharch / Personal Drawings', formatINR(summary.gharKharchDrawings)],
    ],
    headStyles: { fillColor: [30, 64, 175] },
  });

  const y1 = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 95;

  autoTable(doc, {
    startY: y1 + 8,
    head: [['3-Bucket Tally Balance Sheet', 'Amount (₹)']],
    body: [
      ['Bucket 1: 24x7 Apne Assets (Cash + Banks + Portals)', formatINR(summary.bucket1Assets)],
      ['Bucket 2: Grahak Udhari (Receivables)', formatINR(summary.bucket2Udhari)],
      ['Bucket 3: Financer, Loans & Credit Cards (Dena)', formatINR(summary.bucket3Liabilities)],
      ['Net Shuddh Hisab (Assets + Udhari - Liabilities)', formatINR(summary.netShuddhHisab)],
    ],
    headStyles: { fillColor: [5, 150, 105] },
  });

  const y2 = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 145;

  autoTable(doc, {
    startY: y2 + 8,
    head: [['Account Name', 'Bucket', 'Balance', 'Dr/Cr']],
    body: accounts.map((a) => {
      const d = getDisplayBalance(a);
      const special = getSpecialKhataKind(a);
      return [
        a.name,
        special
          ? special === 'vyapar'
            ? 'Vyapar (Standalone)'
            : special === 'kharcha'
            ? 'Kharcha (Standalone)'
            : 'Mal (Standalone)'
          : d.bucket === 'bucket1'
          ? 'Apne Assets'
          : d.bucket === 'bucket2'
          ? 'Udhari'
          : 'Finance/Loan',
        formatINR(d.absAmount),
        d.side,
      ];
    }),
    styles: { fontSize: 8 },
    headStyles: { fillColor: [51, 65, 85] },
  });

  doc.save(`Dhanlaxmi_CA_ITR_Audit_${new Date().toISOString().slice(0, 10)}.pdf`);
}

function formatRegisterDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso || '-';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function detectJsPdfImageFormat(dataUrl: string): 'JPEG' | 'PNG' | 'WEBP' {
  const lower = dataUrl.slice(0, 40).toLowerCase();
  if (lower.includes('image/png')) return 'PNG';
  if (lower.includes('image/webp')) return 'WEBP';
  return 'JPEG';
}

function formatRegisterRolesText(e: CustomerRegisterEntry): string {
  return (
    [
      e.depositorName ? `Karwaya: ${e.depositorName}` : '',
      e.requesterName ? `Mangwaya: ${e.requesterName}` : '',
      e.transferReceiverName ? `Transfer To: ${e.transferReceiverName}` : '',
    ]
      .filter(Boolean)
      .join(' | ') || '-'
  );
}

function formatRegisterPayoutAndCardText(e: CustomerRegisterEntry): string {
  const parts: string[] = [];
  if (e.payoutType === 'cash_diya') parts.push('Cash Diya');
  else if (e.payoutType === 'account_transfer') {
    parts.push(
      e.transferRecipientScope === 'other_person' ? 'A/c Transfer (Other Person)' : 'A/c Transfer'
    );
  }
  if (e.cardInfo && !(e.portalOrMode || '').toLowerCase().includes(e.cardInfo.toLowerCase())) {
    parts.push(e.cardInfo);
  }
  return parts.join(' · ');
}

function formatRegisterServiceLabel(svc: CustomerRegisterEntry['serviceType']): string {
  if (svc === 'CREDIT_CARD') return 'Credit Card';
  if (svc === 'DEBIT_CARD') return 'Debit Card';
  return svc;
}

export function buildCustomerRegisterExcelRows(entries: CustomerRegisterEntry[]) {
  const summary = summarizeCustomerRegisterEntries(entries);
  const rows: Array<Record<string, string | number>> = entries.map((e, idx) => {
    const payoutCard = formatRegisterPayoutAndCardText(e);
    const govDocDisplay =
      e.docPhotoDataUrl || e.govDocType
        ? formatGovDocTypeLabel(e.govDocType, e.govDocLabel)
        : '-';
    return {
      'S.No.': idx + 1,
      Photo: e.customerPhotoDataUrl ? 'Attached' : 'No Photo',
      Signature: e.signatureDataUrl ? 'Signed' : 'No Signature',
      'Gov Doc Type': govDocDisplay,
      'Gov Doc Status': e.docPhotoDataUrl ? 'Attached' : 'Not Attached',
      'Date & Time': formatRegisterDateTime(e.createdAt),
      Service: formatRegisterServiceLabel(e.serviceType),
      'Customer Name': e.customerName || '-',
      'Karwaya (Depositor)': e.depositorName || '-',
      'Mangwaya (Requester)': e.requesterName || '-',
      'Transfer To (Beneficiary)': e.transferReceiverName || '-',
      'Mobile Number': e.customerPhone || '-',
      'ID / Ref / UTR': e.idOrRef || '-',
      'Amount (₹)': Number(e.amount || 0),
      'Commission (₹)': Number(e.commission || 0),
      'Portal / Mode': [e.portalOrMode || formatRegisterServiceLabel(e.serviceType), payoutCard]
        .filter(Boolean)
        .join(' · '),
      'Card Info': e.cardInfo || '-',
      Staff: e.staff || 'Suraj',
      Note: e.note || '',
    };
  });

  rows.push({
    'S.No.': 'TOTAL',
    Photo: `${summary.photoCount} Photos`,
    Signature: `${summary.signatureCount} Signed`,
    'Gov Doc Type': `${summary.docCount} Docs`,
    'Gov Doc Status': '-',
    'Date & Time': `${summary.count} Txns`,
    Service: `AEPS:${summary.aepsCount} UPI:${summary.upiCount} DMT:${summary.dmtCount} CC:${summary.creditCardCount} DC:${summary.debitCardCount}`,
    'Customer Name': 'TOTAL SUMMARY',
    'Karwaya (Depositor)': '-',
    'Mangwaya (Requester)': '-',
    'Transfer To (Beneficiary)': '-',
    'Mobile Number': '-',
    'ID / Ref / UTR': '-',
    'Amount (₹)': summary.totalAmount,
    'Commission (₹)': summary.totalCommission,
    'Portal / Mode': '-',
    'Card Info': '-',
    Staff: '-',
    Note: '',
  });

  return rows;
}

export function downloadCustomerRegisterExcel(
  entries: CustomerRegisterEntry[],
  periodLabel: string,
  format: 'xlsx' | 'csv' = 'xlsx'
) {
  const sheetRows = buildCustomerRegisterExcelRows(entries);
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sheetRows);
  XLSX.utils.book_append_sheet(wb, ws, 'Customer Register');
  const safePeriod = (periodLabel || 'Register').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48);
  if (format === 'csv') {
    XLSX.writeFile(wb, `Dhanlaxmi_Customer_Register_${safePeriod}.csv`, { bookType: 'csv' });
  } else {
    XLSX.writeFile(wb, `Dhanlaxmi_Customer_Register_${safePeriod}.xlsx`);
  }
}

export function buildCustomerRegisterPdf(
  entries: CustomerRegisterEntry[],
  periodLabel: string
): jsPDF {
  const summary = summarizeCustomerRegisterEntries(entries);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 297, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.text('DHANLAXMI SMART HISAB AI — CUSTOMER TRANSACTION REGISTER', 12, 10.5);
  doc.setFontSize(8.2);
  doc.text(
    `${pdfSafeText(periodLabel)}  |  Entries: ${summary.count} (AEPS: ${summary.aepsCount}, UPI: ${summary.upiCount}, DMT: ${summary.dmtCount}, CC: ${summary.creditCardCount}, DC: ${summary.debitCardCount})  |  Total: ${formatINR(summary.totalAmount)}  |  Comm: ${formatINR(summary.totalCommission)}`,
    12,
    18
  );

  const bodyRows: string[][] = entries.map((e) => {
    const payoutCard = formatRegisterPayoutAndCardText(e);
    return [
      e.customerPhotoDataUrl ? '' : 'No Photo',
      e.signatureDataUrl ? '' : '-',
      e.docPhotoDataUrl ? '' : '-',
      formatRegisterDateTime(e.createdAt),
      formatRegisterServiceLabel(e.serviceType),
      pdfSafeText(e.customerName),
      pdfSafeText(formatRegisterRolesText(e)),
      e.customerPhone || '-',
      pdfSafeText(e.idOrRef),
      formatINR(Number(e.amount || 0)),
      e.commission > 0 ? formatINR(Number(e.commission || 0)) : '-',
      pdfSafeText(
        [e.portalOrMode || formatRegisterServiceLabel(e.serviceType), payoutCard]
          .filter(Boolean)
          .join(' · ')
      ),
    ];
  });

  bodyRows.push([
    `${summary.photoCount}`,
    `${summary.signatureCount}`,
    `${summary.docCount}`,
    'TOTAL',
    `${summary.count} Txns`,
    `AEPS:${summary.aepsCount} UPI:${summary.upiCount} DMT:${summary.dmtCount}`,
    `Photos:${summary.photoCount} Signs:${summary.signatureCount} Docs:${summary.docCount}`,
    '-',
    '-',
    formatINR(summary.totalAmount),
    formatINR(summary.totalCommission),
    '-',
  ]);

  autoTable(doc, {
    startY: 28,
    margin: { left: 10, right: 10, top: 28, bottom: 12 },
    head: [
      [
        'Photo',
        'Signature',
        'Gov Doc',
        'Date & Time',
        'Service',
        'Customer Name',
        'Roles (Karwaya / Mangwaya / Transfer To)',
        'Mobile',
        'ID / Ref / UTR',
        'Amount (₹)',
        'Comm (₹)',
        'Portal / Mode',
      ],
    ],
    body: bodyRows,
    theme: 'grid',
    headStyles: {
      fillColor: [30, 64, 175],
      textColor: [255, 255, 255],
      fontSize: 7.2,
      cellPadding: 1.8,
    },
    styles: {
      fontSize: 7.2,
      cellPadding: 1.6,
      valign: 'middle',
      overflow: 'ellipsize',
    },
    columnStyles: {
      0: { cellWidth: 13, halign: 'center' },
      1: { cellWidth: 20, halign: 'center' },
      2: { cellWidth: 22, halign: 'center' },
      3: { cellWidth: 25 },
      4: { cellWidth: 15, halign: 'center', fontStyle: 'bold' },
      5: { cellWidth: 28, fontStyle: 'bold' },
      6: { cellWidth: 40, overflow: 'linebreak' },
      7: { cellWidth: 21 },
      8: { cellWidth: 24 },
      9: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
      10: { cellWidth: 16, halign: 'right' },
      11: { cellWidth: 31 },
    },
    didParseCell: (hookData) => {
      if (hookData.section === 'body') {
        if (hookData.row.index < entries.length) {
          hookData.cell.styles.minCellHeight = 14;
        } else {
          hookData.cell.styles.fillColor = [241, 245, 249];
          hookData.cell.styles.fontStyle = 'bold';
          hookData.cell.styles.textColor = [15, 23, 42];
        }
      }
    },
    didDrawCell: (hookData) => {
      if (hookData.section !== 'body' || hookData.row.index >= entries.length) return;
      const item = entries[hookData.row.index];
      if (!item) return;

      if (
        hookData.column.index === 0 &&
        item.customerPhotoDataUrl &&
        item.customerPhotoDataUrl.startsWith('data:image')
      ) {
        try {
          const boxSize = Math.min(hookData.cell.width - 2.5, hookData.cell.height - 2, 10.5);
          const x = hookData.cell.x + (hookData.cell.width - boxSize) / 2;
          const y = hookData.cell.y + (hookData.cell.height - boxSize) / 2;
          doc.addImage(
            item.customerPhotoDataUrl,
            detectJsPdfImageFormat(item.customerPhotoDataUrl),
            x,
            y,
            boxSize,
            boxSize
          );
        } catch {
          // ignore corrupt image
        }
      } else if (
        hookData.column.index === 1 &&
        item.signatureDataUrl &&
        item.signatureDataUrl.startsWith('data:image')
      ) {
        try {
          const w = Math.min(hookData.cell.width - 2.5, 17);
          const h = Math.min(hookData.cell.height - 3, 8.5);
          const x = hookData.cell.x + (hookData.cell.width - w) / 2;
          const y = hookData.cell.y + (hookData.cell.height - h) / 2;
          doc.addImage(
            item.signatureDataUrl,
            detectJsPdfImageFormat(item.signatureDataUrl),
            x,
            y,
            w,
            h
          );
        } catch {
          // ignore corrupt signature image
        }
      } else if (
        hookData.column.index === 2 &&
        item.docPhotoDataUrl &&
        item.docPhotoDataUrl.startsWith('data:image')
      ) {
        try {
          const thumbW = 9;
          const thumbH = Math.min(hookData.cell.height - 3, 8);
          const x = hookData.cell.x + 1.5;
          const y = hookData.cell.y + (hookData.cell.height - thumbH) / 2;
          doc.addImage(
            item.docPhotoDataUrl,
            detectJsPdfImageFormat(item.docPhotoDataUrl),
            x,
            y,
            thumbW,
            thumbH
          );
          const labelText = pdfSafeText(
            formatGovDocTypeLabel(item.govDocType, item.govDocLabel)
          ).slice(0, 9);
          doc.setFontSize(6.2);
          doc.setTextColor(30, 64, 175);
          doc.text(labelText, x + thumbW + 1, hookData.cell.y + hookData.cell.height / 2 + 1);
        } catch {
          // ignore corrupt doc image
        }
      }
    },
  });

  return doc;
}

export function downloadCustomerRegisterPdf(
  entries: CustomerRegisterEntry[],
  periodLabel: string
) {
  const doc = buildCustomerRegisterPdf(entries, periodLabel);
  const safePeriod = (periodLabel || 'Register').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48);
  doc.save(`Dhanlaxmi_Customer_Register_${safePeriod}.pdf`);
}

export function printCustomerRegister(
  entries: CustomerRegisterEntry[],
  periodLabel: string
) {
  const summary = summarizeCustomerRegisterEntries(entries);
  const rowsHtml = entries
    .map((e) => {
      const photoHtml =
        e.customerPhotoDataUrl && e.customerPhotoDataUrl.startsWith('data:image')
          ? `<img class="thumb" src="${e.customerPhotoDataUrl}" alt="Customer" />`
          : `<div class="thumb-empty">No Photo</div>`;
      const signHtml =
        e.signatureDataUrl && e.signatureDataUrl.startsWith('data:image')
          ? `<img class="sign-thumb" src="${e.signatureDataUrl}" alt="Signature" />`
          : `<span class="muted">-</span>`;
      const docLabel = escapeHtml(formatGovDocTypeLabel(e.govDocType, e.govDocLabel));
      const docHtml =
        e.docPhotoDataUrl && e.docPhotoDataUrl.startsWith('data:image')
          ? `<div class="doc-cell"><img class="doc-thumb" src="${e.docPhotoDataUrl}" alt="${docLabel}" /><span>${docLabel}</span></div>`
          : `<span class="muted">-</span>`;
      const payoutCard = formatRegisterPayoutAndCardText(e);
      const portalDisplay = [
        e.portalOrMode || formatRegisterServiceLabel(e.serviceType),
        payoutCard,
      ]
        .filter(Boolean)
        .join(' · ');
      return `<tr>
        <td class="col-photo">${photoHtml}</td>
        <td class="col-sign">${signHtml}</td>
        <td class="col-doc">${docHtml}</td>
        <td>${escapeHtml(formatRegisterDateTime(e.createdAt))}</td>
        <td class="svc svc-${e.serviceType.toLowerCase()}">${escapeHtml(formatRegisterServiceLabel(e.serviceType))}</td>
        <td class="name">${escapeHtml(e.customerName || '-')}</td>
        <td class="roles">${escapeHtml(formatRegisterRolesText(e))}</td>
        <td class="mono">${escapeHtml(e.customerPhone || '-')}</td>
        <td class="mono">${escapeHtml(e.idOrRef || '-')}</td>
        <td class="num">${escapeHtml(formatINR(Number(e.amount || 0)))}</td>
        <td class="num comm">${e.commission > 0 ? escapeHtml(formatINR(Number(e.commission || 0))) : '-'}</td>
        <td>${escapeHtml(portalDisplay)}</td>
      </tr>`;
    })
    .join('');

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>Customer Register - ${escapeHtml(periodLabel)}</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 0; }
  .header { background: #0f172a; color: #fff; padding: 12px 16px; border-radius: 6px; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  .header h1 { margin: 0; font-size: 15px; }
  .header p { margin: 3px 0 0; font-size: 11px; color: #cbd5e1; }
  .stats { font-size: 11px; text-align: right; line-height: 1.5; }
  table { width: 100%; border-collapse: collapse; font-size: 10px; }
  th, td { border: 1px solid #cbd5e1; padding: 4px 5px; text-align: left; white-space: nowrap; vertical-align: middle; }
  th { background: #1e40af; color: #fff; font-size: 9.5px; }
  td.col-photo { width: 42px; text-align: center; padding: 3px; }
  td.col-sign { width: 72px; text-align: center; padding: 3px; background: #fff; }
  td.col-doc { width: 76px; text-align: center; padding: 3px; }
  td.roles { white-space: normal; max-width: 185px; font-size: 9.5px; color: #1e293b; }
  .thumb { width: 34px; height: 34px; object-fit: cover; border-radius: 4px; border: 1px solid #cbd5e1; display: block; margin: 0 auto; }
  .thumb-empty { width: 34px; height: 34px; border-radius: 4px; border: 1px dashed #cbd5e1; font-size: 7.5px; color: #94a3b8; display: flex; align-items: center; justify-content: center; margin: 0 auto; }
  .sign-thumb { max-width: 68px; max-height: 30px; object-fit: contain; display: block; margin: 0 auto; background: #fff; }
  .doc-cell { display: inline-flex; align-items: center; gap: 4px; font-size: 9px; font-weight: 700; color: #1e40af; }
  .doc-thumb { width: 28px; height: 24px; object-fit: cover; border-radius: 3px; border: 1px solid #cbd5e1; }
  .muted { color: #94a3b8; font-size: 9px; }
  .name { font-weight: 700; }
  .mono { font-family: ui-monospace, monospace; font-size: 9.5px; }
  .num { text-align: right; font-family: ui-monospace, monospace; font-weight: 700; }
  .comm { color: #047857; }
  .svc { font-weight: 700; text-align: center; }
  tfoot td { background: #f1f5f9; font-weight: 700; }
</style>
</head>
<body>
  <div class="header">
    <div>
      <h1>DHANLAXMI SMART HISAB AI — DATE-WISE CUSTOMER TRANSACTION REGISTER</h1>
      <p>${escapeHtml(periodLabel)} · Customer Transactions Only (AEPS / UPI / DMT / Card)</p>
    </div>
    <div class="stats">
      <div><strong>Entries:</strong> ${summary.count} (AEPS: ${summary.aepsCount} · UPI: ${summary.upiCount} · DMT: ${summary.dmtCount} · CC: ${summary.creditCardCount} · DC: ${summary.debitCardCount})</div>
      <div><strong>Total Amount:</strong> ${escapeHtml(formatINR(summary.totalAmount))} · <strong>Total Comm:</strong> ${escapeHtml(formatINR(summary.totalCommission))}</div>
    </div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Photo</th>
        <th>Signature</th>
        <th>Gov Doc</th>
        <th>Date &amp; Time</th>
        <th>Service</th>
        <th>Customer Name</th>
        <th>Roles (Karwaya / Mangwaya / Transfer To)</th>
        <th>Mobile</th>
        <th>ID / Ref / UTR</th>
        <th style="text-align:right">Amount (₹)</th>
        <th style="text-align:right">Comm (₹)</th>
        <th>Portal / Mode</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
    <tfoot>
      <tr>
        <td style="text-align:center">${summary.photoCount}</td>
        <td style="text-align:center">${summary.signatureCount}</td>
        <td style="text-align:center">${summary.docCount}</td>
        <td>TOTAL</td>
        <td>${summary.count} Txns</td>
        <td colspan="4">Photos: ${summary.photoCount} · Signs: ${summary.signatureCount} · Gov Docs: ${summary.docCount}</td>
        <td class="num">${escapeHtml(formatINR(summary.totalAmount))}</td>
        <td class="num comm">${escapeHtml(formatINR(summary.totalCommission))}</td>
        <td>-</td>
      </tr>
    </tfoot>
  </table>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    downloadCustomerRegisterPdf(entries, periodLabel);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }
  }, 250);
}

