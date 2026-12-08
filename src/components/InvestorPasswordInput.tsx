import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { INVESTOR_PASSWORD_HINT } from '../utils/validation.ts';

interface InvestorPasswordInputProps {
  id?: string;
  label?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  required?: boolean;
  requiredMark?: boolean;
  error?: string | null;
  showHint?: boolean;
  hintText?: string;
  inputClassName?: string;
  labelClassName?: string;
  variant?: 'default' | 'clean';
}

export const InvestorPasswordInput: React.FC<InvestorPasswordInputProps> = ({
  id,
  label,
  value,
  onChange,
  placeholder = '••••••••',
  autoComplete = 'current-password',
  required = true,
  requiredMark = false,
  error = null,
  showHint = true,
  hintText = INVESTOR_PASSWORD_HINT,
  inputClassName = '',
  labelClassName,
  variant = 'default'
}) => {
  const [visible, setVisible] = useState(false);

  const isClean = variant === 'clean';
  const resolvedLabelClass =
    labelClassName ??
    (isClean
      ? 'block text-[13px] font-semibold text-slate-800 mb-1.5'
      : 'text-[11px] font-bold uppercase text-slate-700 block mb-1');

  const resolvedInputBaseClass = isClean
    ? `w-full h-[46px] bg-[#F3F4F6] border rounded-lg px-3.5 pr-11 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white outline-none transition-all ${
        error
          ? 'border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-500/15'
          : 'border-slate-200 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20'
      }`
    : `w-full bg-slate-50 border rounded-xl p-2.5 pr-10 text-xs text-slate-900 focus:bg-white outline-none transition-colors ${
        error
          ? 'border-red-400 focus:border-red-500'
          : 'border-slate-200 focus:border-amber-500'
      }`;

  return (
    <div>
      {label && (
        <label htmlFor={id} className={resolvedLabelClass}>
          <span>{label}</span>
          {requiredMark && (
            <span className="text-rose-600 ml-1" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      <div className="relative">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          required={required}
          maxLength={128}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-invalid={Boolean(error)}
          className={`${resolvedInputBaseClass} ${inputClassName}`}
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
          title={visible ? 'Masquer' : 'Afficher'}
          className={`absolute right-2.5 top-1/2 -translate-y-1/2 active:-translate-y-1/2 active:scale-95 text-slate-400 hover:text-slate-700 cursor-pointer flex items-center justify-center p-1.5 rounded-md ${
            isClean ? 'focus-visible:outline-[#b8860b]' : ''
          }`}
        >
          {isClean ? (
            visible ? (
              <EyeOff className="w-[18px] h-[18px]" strokeWidth={1.65} aria-hidden="true" />
            ) : (
              <Eye className="w-[18px] h-[18px]" strokeWidth={1.65} aria-hidden="true" />
            )
          ) : (
            <span className="material-symbols-outlined text-[19px]">
              {visible ? 'visibility_off' : 'visibility'}
            </span>
          )}
        </button>
      </div>
      {error ? (
        <p role="alert" className="mt-1.5 text-xs font-medium text-red-600 leading-snug">
          {error}
        </p>
      ) : showHint ? (
        <p className={`mt-1.5 leading-snug ${isClean ? 'text-xs text-slate-500' : 'text-[11px] text-slate-500'}`}>
          {hintText}
        </p>
      ) : null}
    </div>
  );
};
