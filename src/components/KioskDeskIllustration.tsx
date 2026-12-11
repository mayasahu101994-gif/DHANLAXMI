import React from 'react';
import type { LeftMenuOptionId } from '../types/hisab';

interface KioskDeskIllustrationsProps {
  onSelectService: (option: LeftMenuOptionId) => void;
}

export const KioskDeskIllustrations: React.FC<KioskDeskIllustrationsProps> = ({
  onSelectService,
}) => {
  return (
    <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-7 py-1">
      {/* 1. AEPS Bank + Flag + Rupee Coin */}
      <button
        type="button"
        onClick={() => onSelectService('aeps_withdrawal')}
        title="Open AEPS Withdrawal"
        className="group flex flex-col items-center rounded-2xl p-2 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        <svg viewBox="0 0 96 96" className="h-16 w-16 sm:h-20 sm:w-20 drop-shadow-xs" aria-hidden="true">
          {/* Pole & Indian Flag */}
          <rect x="46" y="8" width="2.5" height="22" rx="1" fill="#334155" />
          <rect x="48.5" y="9" width="24" height="5" fill="#f97316" />
          <rect x="48.5" y="14" width="24" height="5" fill="#ffffff" />
          <rect x="48.5" y="19" width="24" height="5" fill="#16a34a" />
          <circle cx="60.5" cy="16.5" r="1.8" fill="#1d4ed8" />
          {/* Roof */}
          <polygon points="14,42 48,25 82,42" fill="#94a3b8" stroke="#334155" strokeWidth="2.2" strokeLinejoin="round" />
          <rect x="16" y="42" width="64" height="5" rx="1.5" fill="#cbd5e1" stroke="#334155" strokeWidth="2" />
          {/* Pillars */}
          <rect x="22" y="47" width="8" height="28" fill="#e2e8f0" stroke="#334155" strokeWidth="2" />
          <rect x="38" y="47" width="8" height="28" fill="#e2e8f0" stroke="#334155" strokeWidth="2" />
          <rect x="54" y="47" width="8" height="28" fill="#e2e8f0" stroke="#334155" strokeWidth="2" />
          {/* Base */}
          <rect x="14" y="75" width="60" height="6" rx="2" fill="#cbd5e1" stroke="#334155" strokeWidth="2" />
          {/* Gold Rupee Coin */}
          <circle cx="71" cy="71" r="14" fill="#fbbf24" stroke="#92400e" strokeWidth="2.2" />
          <circle cx="71" cy="71" r="10.5" fill="#fde68a" />
          <text x="71" y="76" textAnchor="middle" fontSize="14" fontWeight="800" fill="#92400e">
            ₹
          </text>
        </svg>
      </button>

      {/* 2. UPI Smartphone + QR + Card */}
      <button
        type="button"
        onClick={() => onSelectService('upi_transfer')}
        title="Open UPI Transfer"
        className="group flex flex-col items-center rounded-2xl p-2 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        <svg viewBox="0 0 96 96" className="h-16 w-16 sm:h-20 sm:w-20 drop-shadow-xs" aria-hidden="true">
          {/* Phone Frame */}
          <rect x="22" y="10" width="44" height="76" rx="7" fill="#334155" stroke="#1e293b" strokeWidth="2.2" />
          <rect x="26" y="17" width="36" height="58" rx="3" fill="#eff6ff" />
          <rect x="39" y="12.5" width="10" height="2.2" rx="1" fill="#94a3b8" />
          {/* QR Box */}
          <rect x="31" y="23" width="26" height="26" rx="2.5" fill="#ffffff" stroke="#1d4ed8" strokeWidth="1.5" />
          <rect x="34" y="26" width="7" height="7" fill="#1e3a8a" />
          <rect x="47" y="26" width="7" height="7" fill="#1e3a8a" />
          <rect x="34" y="39" width="7" height="7" fill="#1e3a8a" />
          <rect x="43" y="35" width="4" height="4" fill="#0d9488" />
          <rect x="48" y="40" width="6" height="6" fill="#1e3a8a" />
          <rect x="32" y="54" width="24" height="4" rx="2" fill="#93c5fd" />
          <rect x="35" y="61" width="18" height="4" rx="2" fill="#bfdbfe" />
          {/* Card overlapping */}
          <rect x="47" y="54" width="38" height="25" rx="4" fill="#f59e0b" stroke="#92400e" strokeWidth="2" />
          <rect x="47" y="60" width="38" height="5" fill="#78350f" />
          <rect x="52" y="69" width="12" height="5" rx="1.5" fill="#fef3c7" />
        </svg>
      </button>

      {/* 3. DMT / AEPS Biometric Fingerprint */}
      <button
        type="button"
        onClick={() => onSelectService('dmt_transfer')}
        title="Open DMT Send"
        className="group flex flex-col items-center rounded-2xl p-2 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        <svg viewBox="0 0 96 96" className="h-16 w-16 sm:h-20 sm:w-20 drop-shadow-xs" aria-hidden="true">
          <circle cx="48" cy="44" r="30" fill="#dbeafe" stroke="#2563eb" strokeWidth="2" strokeDasharray="5 3" />
          {/* Fingerprint Ridges */}
          <path d="M35 46c0-8 6-14 13-14s13 6 13 14" fill="none" stroke="#1d4ed8" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M39 48c0-6 4-10 9-10s9 4 9 10" fill="none" stroke="#0d9488" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M43 50c0-3 2-6 5-6s5 3 5 6" fill="none" stroke="#2563eb" strokeWidth="2.2" strokeLinecap="round" />
          {/* Scanner Line */}
          <line x1="22" y1="45" x2="74" y2="45" stroke="#ef4444" strokeWidth="2.4" strokeLinecap="round" />
          {/* Finger / Hand */}
          <path
            d="M44 52c0-3.5 3-6 6-6s6 2.5 6 6v14l9 4c3 1.4 4.5 4.8 3.5 8l-3 9H39l-5-12c-1.4-3.2 0-6.8 3-8l7-2V52z"
            fill="#fed7aa"
            stroke="#9a3412"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {/* 4. Kiosk Shop + Calculator (Card / Shop) */}
      <button
        type="button"
        onClick={() => onSelectService('credit_debit_card')}
        title="Open Credit / Debit Card"
        className="group flex flex-col items-center rounded-2xl p-2 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        <svg viewBox="0 0 96 96" className="h-16 w-16 sm:h-20 sm:w-20 drop-shadow-xs" aria-hidden="true">
          {/* Shop Body */}
          <rect x="14" y="34" width="56" height="48" rx="4" fill="#fef3c7" stroke="#334155" strokeWidth="2" />
          {/* Striped Awning */}
          <path d="M10 34l6-16h52l6 16H10z" fill="#fb923c" stroke="#334155" strokeWidth="2" strokeLinejoin="round" />
          <rect x="20" y="18" width="9" height="16" fill="#ffffff" opacity="0.85" />
          <rect x="38" y="18" width="9" height="16" fill="#ffffff" opacity="0.85" />
          <rect x="56" y="18" width="9" height="16" fill="#ffffff" opacity="0.85" />
          {/* Shop Window & Door */}
          <rect x="20" y="45" width="22" height="20" rx="2.5" fill="#bae6fd" stroke="#334155" strokeWidth="1.8" />
          <rect x="47" y="45" width="16" height="37" rx="2" fill="#60a5fa" stroke="#334155" strokeWidth="1.8" />
          {/* Calculator badge */}
          <rect x="61" y="49" width="25" height="34" rx="4" fill="#64748b" stroke="#1e293b" strokeWidth="2" />
          <rect x="65" y="54" width="17" height="7" rx="1.5" fill="#ccfbf1" />
          <circle cx="68" cy="67" r="2" fill="#f8fafc" />
          <circle cx="74" cy="67" r="2" fill="#f8fafc" />
          <circle cx="80" cy="67" r="2" fill="#fbbf24" />
          <circle cx="68" cy="74" r="2" fill="#f8fafc" />
          <circle cx="74" cy="74" r="2" fill="#f8fafc" />
          <circle cx="80" cy="74" r="2" fill="#34d399" />
        </svg>
      </button>
    </div>
  );
};
