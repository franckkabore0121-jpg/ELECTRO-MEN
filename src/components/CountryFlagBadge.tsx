import React from 'react';
import { COUNTRY_OPTIONS, resolveCountryMeta } from '../utils/countries.ts';

interface FlagSvgProps {
  code: string;
  className?: string;
}

/**
 * Crisp inline SVG flag renderer (works reliably on Windows, Linux, Android WebView & iOS Capacitor
 * where emoji flags often render as bare two-letter text).
 */
export const CountryFlagSvg: React.FC<FlagSvgProps> = ({ code, className = 'w-4 h-3' }) => {
  const iso = code.toUpperCase();
  const baseClass = `${className} rounded-[2px] shrink-0 overflow-hidden shadow-[0_0_0_0.5px_rgba(15,23,42,0.16)]`;

  switch (iso) {
    case 'BF':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="1" fill="#EF2B2D" />
          <rect y="1" width="3" height="1" fill="#009E49" />
          <polygon points="1.5,0.65 1.61,0.98 1.96,0.98 1.68,1.18 1.78,1.52 1.5,1.31 1.22,1.52 1.32,1.18 1.04,0.98 1.39,0.98" fill="#FCD116" />
        </svg>
      );
    case 'CI':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="1" height="2" fill="#F77F00" />
          <rect x="1" width="1" height="2" fill="#FFFFFF" />
          <rect x="2" width="1" height="2" fill="#009E60" />
        </svg>
      );
    case 'SN':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="1" height="2" fill="#00853F" />
          <rect x="1" width="1" height="2" fill="#FDEF42" />
          <rect x="2" width="1" height="2" fill="#E31B23" />
          <polygon points="1.5,0.7 1.58,0.94 1.84,0.94 1.63,1.09 1.71,1.33 1.5,1.18 1.29,1.33 1.37,1.09 1.16,0.94 1.42,0.94" fill="#00853F" />
        </svg>
      );
    case 'ML':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="1" height="2" fill="#14B53A" />
          <rect x="1" width="1" height="2" fill="#FCD116" />
          <rect x="2" width="1" height="2" fill="#CE1126" />
        </svg>
      );
    case 'NE':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="0.67" fill="#E05206" />
          <rect y="0.67" width="3" height="0.67" fill="#FFFFFF" />
          <rect y="1.33" width="3" height="0.67" fill="#0DB02B" />
          <circle cx="1.5" cy="1" r="0.24" fill="#E05206" />
        </svg>
      );
    case 'TG':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="2" fill="#006A4E" />
          <rect y="0.4" width="3" height="0.4" fill="#FFCE00" />
          <rect y="1.2" width="3" height="0.4" fill="#FFCE00" />
          <rect width="1.2" height="1.2" fill="#D21034" />
          <polygon points="0.6,0.3 0.69,0.58 0.98,0.58 0.74,0.75 0.83,1.02 0.6,0.85 0.37,1.02 0.46,0.75 0.22,0.58 0.51,0.58" fill="#FFFFFF" />
        </svg>
      );
    case 'BJ':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="1.2" height="2" fill="#008751" />
          <rect x="1.2" width="1.8" height="1" fill="#FCD116" />
          <rect x="1.2" y="1" width="1.8" height="1" fill="#E8112D" />
        </svg>
      );
    case 'GN':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="1" height="2" fill="#CE1126" />
          <rect x="1" width="1" height="2" fill="#FCD116" />
          <rect x="2" width="1" height="2" fill="#009460" />
        </svg>
      );
    case 'GH':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="0.67" fill="#CE1126" />
          <rect y="0.67" width="3" height="0.67" fill="#FCD116" />
          <rect y="1.33" width="3" height="0.67" fill="#006B3F" />
          <polygon points="1.5,0.72 1.58,0.95 1.82,0.95 1.62,1.09 1.7,1.32 1.5,1.18 1.3,1.32 1.38,1.09 1.18,0.95 1.42,0.95" fill="#000000" />
        </svg>
      );
    case 'NG':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="1" height="2" fill="#008751" />
          <rect x="1" width="1" height="2" fill="#FFFFFF" />
          <rect x="2" width="1" height="2" fill="#008751" />
        </svg>
      );
    case 'CM':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="1" height="2" fill="#007A5E" />
          <rect x="1" width="1" height="2" fill="#CE1126" />
          <rect x="2" width="1" height="2" fill="#FCD116" />
          <polygon points="1.5,0.72 1.58,0.95 1.82,0.95 1.62,1.09 1.7,1.32 1.5,1.18 1.3,1.32 1.38,1.09 1.18,0.95 1.42,0.95" fill="#FCD116" />
        </svg>
      );
    case 'FR':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="1" height="2" fill="#002395" />
          <rect x="1" width="1" height="2" fill="#FFFFFF" />
          <rect x="2" width="1" height="2" fill="#ED2939" />
        </svg>
      );
    case 'DE':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="0.67" fill="#000000" />
          <rect y="0.67" width="3" height="0.67" fill="#DD0000" />
          <rect y="1.33" width="3" height="0.67" fill="#FFCE00" />
        </svg>
      );
    case 'IT':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="1" height="2" fill="#009246" />
          <rect x="1" width="1" height="2" fill="#FFFFFF" />
          <rect x="2" width="1" height="2" fill="#CE2B37" />
        </svg>
      );
    case 'BE':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="1" height="2" fill="#000000" />
          <rect x="1" width="1" height="2" fill="#FAE042" />
          <rect x="2" width="1" height="2" fill="#ED2939" />
        </svg>
      );
    case 'NL':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="0.67" fill="#AE1C28" />
          <rect y="0.67" width="3" height="0.67" fill="#FFFFFF" />
          <rect y="1.33" width="3" height="0.67" fill="#21468B" />
        </svg>
      );
    case 'ES':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="2" fill="#AA151B" />
          <rect y="0.5" width="3" height="1" fill="#F1BF00" />
        </svg>
      );
    case 'CH':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="2" fill="#D52B1E" />
          <rect x="1.28" y="0.35" width="0.44" height="1.3" fill="#FFFFFF" />
          <rect x="0.85" y="0.78" width="1.3" height="0.44" fill="#FFFFFF" />
        </svg>
      );
    case 'CN':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="2" fill="#DE2910" />
          <polygon points="0.6,0.28 0.69,0.56 0.98,0.56 0.74,0.73 0.83,1.0 0.6,0.83 0.37,1.0 0.46,0.73 0.22,0.56 0.51,0.56" fill="#FFDE00" />
          <circle cx="1.2" cy="0.32" r="0.08" fill="#FFDE00" />
          <circle cx="1.36" cy="0.52" r="0.08" fill="#FFDE00" />
          <circle cx="1.34" cy="0.78" r="0.08" fill="#FFDE00" />
          <circle cx="1.16" cy="0.96" r="0.08" fill="#FFDE00" />
        </svg>
      );
    case 'TR':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="2" fill="#E30A17" />
          <circle cx="1.15" cy="1" r="0.5" fill="#FFFFFF" />
          <circle cx="1.28" cy="1" r="0.4" fill="#E30A17" />
          <polygon points="1.8,0.78 1.87,0.96 2.06,0.96 1.91,1.07 1.96,1.25 1.8,1.14 1.64,1.25 1.69,1.07 1.54,0.96 1.73,0.96" fill="#FFFFFF" />
        </svg>
      );
    case 'MA':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="2" fill="#C1272D" />
          <polygon points="1.5,0.58 1.63,0.96 2.03,0.96 1.71,1.2 1.83,1.58 1.5,1.35 1.17,1.58 1.29,1.2 0.97,0.96 1.37,0.96" fill="none" stroke="#006233" strokeWidth="0.1" />
        </svg>
      );
    case 'US':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="2" fill="#FFFFFF" />
          <rect width="3" height="0.28" fill="#B22234" />
          <rect y="0.56" width="3" height="0.28" fill="#B22234" />
          <rect y="1.12" width="3" height="0.28" fill="#B22234" />
          <rect y="1.68" width="3" height="0.32" fill="#B22234" />
          <rect width="1.25" height="1.12" fill="#3C3B6E" />
        </svg>
      );
    case 'JP':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="2" fill="#FFFFFF" />
          <circle cx="1.5" cy="1" r="0.55" fill="#BC002D" />
        </svg>
      );
    case 'AE':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="0.67" fill="#00732F" />
          <rect y="0.67" width="3" height="0.67" fill="#FFFFFF" />
          <rect y="1.33" width="3" height="0.67" fill="#000000" />
          <rect width="0.75" height="2" fill="#FF0000" />
        </svg>
      );
    case 'EU':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="2" fill="#003399" />
          <circle cx="1.5" cy="1" r="0.56" fill="none" stroke="#FFCC00" strokeWidth="0.14" strokeDasharray="0.12 0.17" />
        </svg>
      );
    case 'GB':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="2" fill="#012169" />
          <path d="M0,0 L3,2 M3,0 L0,2" stroke="#FFFFFF" strokeWidth="0.4" />
          <path d="M0,0 L3,2 M3,0 L0,2" stroke="#C8102E" strokeWidth="0.18" />
          <path d="M1.5,0 V2 M0,1 H3" stroke="#FFFFFF" strokeWidth="0.55" />
          <path d="M1.5,0 V2 M0,1 H3" stroke="#C8102E" strokeWidth="0.32" />
        </svg>
      );
    case 'CA':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="0.75" height="2" fill="#FF0000" />
          <rect x="0.75" width="1.5" height="2" fill="#FFFFFF" />
          <rect x="2.25" width="0.75" height="2" fill="#FF0000" />
          <polygon points="1.5,0.5 1.62,0.88 1.95,0.84 1.72,1.1 1.82,1.35 1.5,1.22 1.18,1.35 1.28,1.1 1.05,0.84 1.38,0.88" fill="#FF0000" />
        </svg>
      );
    case 'IN':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="0.67" fill="#FF9933" />
          <rect y="0.67" width="3" height="0.67" fill="#FFFFFF" />
          <rect y="1.33" width="3" height="0.67" fill="#138808" />
          <circle cx="1.5" cy="1" r="0.22" fill="none" stroke="#000080" strokeWidth="0.06" />
        </svg>
      );
    case 'KR':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="2" fill="#FFFFFF" />
          <circle cx="1.5" cy="1" r="0.45" fill="#CD2E3A" />
          <path d="M1.05,1 A0.45,0.45 0 0,0 1.95,1 A0.225,0.225 0 0,0 1.5,1 A0.225,0.225 0 0,1 1.05,1 Z" fill="#0047A0" />
        </svg>
      );
    case 'DZ':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="1.5" height="2" fill="#006233" />
          <rect x="1.5" width="1.5" height="2" fill="#FFFFFF" />
          <circle cx="1.5" cy="1" r="0.48" fill="#D21034" />
          <circle cx="1.62" cy="1" r="0.38" fill="#FFFFFF" />
        </svg>
      );
    case 'TN':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="2" fill="#E70013" />
          <circle cx="1.5" cy="1" r="0.52" fill="#FFFFFF" />
          <circle cx="1.5" cy="1" r="0.36" fill="#E70013" />
          <circle cx="1.6" cy="1" r="0.29" fill="#FFFFFF" />
        </svg>
      );
    case 'GA':
      return (
        <svg viewBox="0 0 3 2" className={baseClass} aria-hidden="true">
          <rect width="3" height="0.67" fill="#009E60" />
          <rect y="0.67" width="3" height="0.67" fill="#FCD116" />
          <rect y="1.33" width="3" height="0.67" fill="#3A75C4" />
        </svg>
      );
    default: {
      const meta = resolveCountryMeta({ countryCode: iso });
      return (
        <span className="inline-flex items-center justify-center text-[11px] leading-none" aria-hidden="true">
          {meta?.flag || iso}
        </span>
      );
    }
  }
};

interface CountryFlagBadgeProps {
  countryCode?: string;
  country?: string;
  flag?: string;
  showCode?: boolean;
  showName?: boolean;
  className?: string;
}

export const CountryFlagBadge: React.FC<CountryFlagBadgeProps> = ({
  countryCode,
  country,
  flag,
  showCode = false,
  showName = false,
  className = ''
}) => {
  const meta = resolveCountryMeta({ countryCode, flag, country });
  if (!meta && !flag) return null;

  const displayName = meta?.name || country || meta?.code || 'Origine';

  return (
    <span
      title={displayName}
      aria-label={`Origine : ${displayName}`}
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white/95 backdrop-blur-xs border border-[#E6DEC8] shadow-[0_1px_4px_rgba(44,36,16,0.08)] text-[10px] font-semibold text-slate-700 leading-none select-none ${className}`}
    >
      {meta?.code ? (
        <CountryFlagSvg code={meta.code} className="w-[16px] h-[11px]" />
      ) : (
        <span className="text-xs leading-none">{flag}</span>
      )}
      {showCode && meta?.code && (
        <span className="font-mono text-[9.5px] font-bold tracking-wide text-slate-700">
          {meta.code}
        </span>
      )}
      {showName && (
        <span className="text-[10px] font-medium text-slate-700 truncate max-w-[96px]">
          {displayName}
        </span>
      )}
    </span>
  );
};

interface CountryFlagSelectProps {
  value: string;
  onChange: (code: string, name: string, flag: string) => void;
  label?: string;
  disabled?: boolean;
  className?: string;
}

export const CountryFlagSelect: React.FC<CountryFlagSelectProps> = ({
  value,
  onChange,
  label = 'Drapeau / Pays d’origine',
  disabled = false,
  className = ''
}) => {
  const selected = resolveCountryMeta({ countryCode: value });

  return (
    <div className={className}>
      {label && (
        <label className="text-[11px] text-slate-700 font-semibold block mb-1">
          {label}
        </label>
      )}
      <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 focus-within:border-[#B8860B] transition-colors">
        <div className="w-6 h-4 flex items-center justify-center shrink-0">
          {selected ? (
            <CountryFlagSvg code={selected.code} className="w-5 h-3.5" />
          ) : (
            <span className="material-symbols-outlined text-[16px] text-slate-400">flag</span>
          )}
        </div>
        <select
          value={selected?.code || ''}
          disabled={disabled}
          onChange={(e) => {
            const code = e.target.value;
            if (!code) {
              onChange('', '', '');
              return;
            }
            const found = COUNTRY_OPTIONS.find((c) => c.code === code);
            if (found) onChange(found.code, found.name, found.flag);
          }}
          className="flex-1 min-w-0 bg-transparent text-xs text-slate-900 font-medium outline-none cursor-pointer disabled:opacity-50"
        >
          <option value="">Aucun drapeau</option>
          {COUNTRY_OPTIONS.map((c) => (
            <option key={c.code} value={c.code}>
              {c.flag} {c.name} ({c.code})
            </option>
          ))}
        </select>
      </div>
    </div>
  );
};
