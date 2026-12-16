import React from 'react';
import type { LeftMenuOptionId } from '../types/hisab';

interface KioskDeskIllustrationsProps {
  onSelectService: (option: LeftMenuOptionId) => void;
  variant?: 'desktop' | 'mobile';
}

export const KioskDeskIllustrations: React.FC<KioskDeskIllustrationsProps> = ({
  onSelectService,
  variant = 'desktop',
}) => {
  const tiles: Array<{
    id: LeftMenuOptionId;
    title: string;
    hindi: string;
    cardClass: string;
    iconBgClass: string;
    svg: React.ReactNode;
  }> = [
    {
      id: 'aeps_withdrawal',
      title: 'AEPS Withdrawal',
      hindi: 'AEPS निकासी',
      cardClass:
        'border-cyan-200/90 bg-gradient-to-br from-cyan-100/85 via-sky-50 to-teal-100/80 text-slate-900 hover:border-cyan-400',
      iconBgClass: 'bg-white/75 border border-cyan-200/80',
      svg: (
        <svg viewBox="0 0 64 64" className="h-10 w-10 sm:h-12 sm:w-12" aria-hidden="true">
          <circle cx="32" cy="32" r="22" fill="#e0f2fe" stroke="#0284c7" strokeWidth="2" />
          <path
            d="M21 34c0-6.5 5-11.5 11-11.5s11 5 11 11.5"
            fill="none"
            stroke="#0369a1"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path
            d="M25 36c0-4.2 3.1-7.5 7-7.5s7 3.3 7 7.5"
            fill="none"
            stroke="#0d9488"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path
            d="M29 38c0-2 1.3-3.5 3-3.5s3 1.5 3 3.5v7"
            fill="none"
            stroke="#0369a1"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <line x1="16" y1="33" x2="48" y2="33" stroke="#f97316" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      id: 'upi_transfer',
      title: 'UPI Transfer',
      hindi: 'UPI ट्रांसफर',
      cardClass:
        'border-blue-200/90 bg-gradient-to-br from-sky-100/85 via-blue-50 to-indigo-100/80 text-slate-900 hover:border-blue-400',
      iconBgClass: 'bg-white/75 border border-blue-200/80',
      svg: (
        <svg viewBox="0 0 64 64" className="h-10 w-10 sm:h-12 sm:w-12" aria-hidden="true">
          <text
            x="24"
            y="24"
            textAnchor="middle"
            fontSize="14"
            fontWeight="900"
            fill="#1d4ed8"
            fontFamily="sans-serif"
          >
            UPI
          </text>
          <polygon points="40,12 50,19 40,26" fill="#0d9488" />
          <polygon points="44,12 54,19 44,26" fill="#f97316" opacity="0.9" />
          <rect x="20" y="30" width="24" height="24" rx="4" fill="#ffffff" stroke="#1e40af" strokeWidth="2" />
          <rect x="24" y="34" width="6" height="6" fill="#1e3a8a" />
          <rect x="34" y="34" width="6" height="6" fill="#1e3a8a" />
          <rect x="24" y="44" width="6" height="6" fill="#1e3a8a" />
          <rect x="34" y="44" width="6" height="6" fill="#0d9488" />
        </svg>
      ),
    },
    {
      id: 'dmt_transfer',
      title: 'DMT Send',
      hindi: 'मनी ट्रांसफर',
      cardClass:
        'border-amber-200/90 bg-gradient-to-br from-amber-100/85 via-yellow-50 to-orange-100/80 text-slate-900 hover:border-amber-400',
      iconBgClass: 'bg-white/75 border border-amber-200/80',
      svg: (
        <svg viewBox="0 0 64 64" className="h-10 w-10 sm:h-12 sm:w-12" aria-hidden="true">
          <rect x="10" y="18" width="36" height="22" rx="4" fill="#86efac" stroke="#15803d" strokeWidth="2" />
          <circle cx="28" cy="29" r="6" fill="#fef08a" stroke="#15803d" strokeWidth="1.6" />
          <text x="28" y="33" textAnchor="middle" fontSize="10" fontWeight="800" fill="#166534">
            ₹
          </text>
          <circle cx="44" cy="41" r="10" fill="#fbbf24" stroke="#92400e" strokeWidth="2" />
          <text x="44" y="45" textAnchor="middle" fontSize="12" fontWeight="900" fill="#78350f">
            ₹
          </text>
        </svg>
      ),
    },
    {
      id: 'credit_debit_card',
      title: 'Credit / Debit Card',
      hindi: 'कार्ड स्वाइप',
      cardClass:
        'border-rose-200/90 bg-gradient-to-br from-rose-100/85 via-orange-50 to-red-100/80 text-slate-900 hover:border-rose-400',
      iconBgClass: 'bg-white/75 border border-rose-200/80',
      svg: (
        <svg viewBox="0 0 64 64" className="h-10 w-10 sm:h-12 sm:w-12" aria-hidden="true">
          <rect x="18" y="14" width="24" height="38" rx="4" fill="#475569" stroke="#1e293b" strokeWidth="2" />
          <rect x="22" y="19" width="16" height="10" rx="2" fill="#e0f2fe" />
          <circle cx="25" cy="35" r="1.8" fill="#cbd5e1" />
          <circle cx="30" cy="35" r="1.8" fill="#cbd5e1" />
          <circle cx="35" cy="35" r="1.8" fill="#cbd5e1" />
          <circle cx="25" cy="41" r="1.8" fill="#cbd5e1" />
          <circle cx="30" cy="41" r="1.8" fill="#cbd5e1" />
          <circle cx="35" cy="41" r="1.8" fill="#34d399" />
          <rect x="33" y="24" width="19" height="13" rx="2.5" fill="#fb7185" stroke="#9f1239" strokeWidth="1.8" />
          <line x1="33" y1="29" x2="52" y2="29" stroke="#881337" strokeWidth="2.5" />
        </svg>
      ),
    },
  ];

  if (variant === 'mobile') {
    return (
      <div className="grid grid-cols-2 gap-2">
        {tiles.map((tile) => (
          <button
            key={tile.id}
            type="button"
            onClick={() => onSelectService(tile.id)}
            className={`flex flex-col items-start justify-between gap-1.5 rounded-2xl border p-2.5 text-left shadow-2xs transition-transform active:scale-[0.98] ${tile.cardClass}`}
          >
            <div className="flex w-full items-center gap-2">
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tile.iconBgClass}`}
              >
                {tile.svg}
              </span>
              <span className="min-w-0 flex-1 text-[10px] font-semibold leading-tight text-slate-600 whitespace-normal break-words">
                {tile.hindi}
              </span>
            </div>
            <span className="w-full text-[11.5px] font-extrabold leading-snug text-slate-900 whitespace-normal break-words">
              {tile.title}
            </span>
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
      {tiles.map((tile) => (
        <button
          key={tile.id}
          type="button"
          onClick={() => onSelectService(tile.id)}
          className={`group flex flex-col items-center justify-center gap-2.5 rounded-2xl border px-4 py-5 text-center shadow-xs transition-all hover:-translate-y-0.5 hover:shadow-md ${tile.cardClass}`}
        >
          <span
            className={`flex h-16 w-16 items-center justify-center rounded-2xl shadow-2xs transition-transform group-hover:scale-105 ${tile.iconBgClass}`}
          >
            {tile.svg}
          </span>
          <div>
            <div className="text-sm font-extrabold tracking-tight text-slate-900">
              {tile.title}
            </div>
            <div className="text-[11px] font-semibold text-slate-600 mt-0.5">
              ({tile.hindi})
            </div>
          </div>
        </button>
      ))}
    </div>
  );
};
