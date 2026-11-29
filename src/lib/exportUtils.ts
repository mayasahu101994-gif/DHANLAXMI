import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { toPng } from 'html-to-image';
import type { ShopAccount, ShopTransaction, WalkInCustomer } from '../types/hisab';
import {
  computeBucketTotals,
  formatINR,
  getDisplayBalance,
  getItrTagLabel,
  getSpecialKhataKind,
  isZeroImpactVerification,
} from './accounting';
import { formatAadhaarDisplay } from './kycVault';
import { hasDevanagari, transliterateDevanagariToLatin } from './khatabookReconcile';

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
      doc.addImage(customer.photoDataUrl, 'JPEG', 152, 34, 42, 42);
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
      doc.setFontSize(9);
      doc.setTextColor(71, 85, 105);
      doc.text('Attached ID / Document Proof:', 14, finalY + 8);
      doc.addImage(customer.docPhotoDataUrl, 'JPEG', 14, finalY + 11, 68, 42);
      doc.setDrawColor(203, 213, 225);
      doc.rect(14, finalY + 11, 68, 42);
      finalY += 56;
    } catch {
      // ignore invalid doc image
    }
  }

  if (finalY > 245) {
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
      ? `<div class="doc-box"><p style="font-size:11px;font-weight:600;margin:0 0 6px;">ID / Document Proof:</p><img src="${customer.docPhotoDataUrl}" alt="Document" /></div>`
      : ''
  }
  <p class="decl">Declaration: I confirm that the above KYC &amp; CSC/AEPS/DMT details are verified and used with my consent.</p>
  <div class="signs">
    <div>Customer Signature / Thumb</div>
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
