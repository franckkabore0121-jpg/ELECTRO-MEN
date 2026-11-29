import React, { useState } from 'react';
import { INVESTOR_PASSWORD_HINT } from '../utils/validation.ts';

interface InvestorPasswordInputProps {
  id?: string;
  label?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  required?: boolean;
  error?: string | null;
  showHint?: boolean;
  hintText?: string;
  inputClassName?: string;
  labelClassName?: string;
}

export const InvestorPasswordInput: React.FC<InvestorPasswordInputProps> = ({
  id,
  label,
  value,
  onChange,
  placeholder = '••••••••',
  autoComplete = 'current-password',
  required = true,
  error = null,
  showHint = true,
  hintText = INVESTOR_PASSWORD_HINT,
  inputClassName = '',
  labelClassName = 'text-[11px] font-bold uppercase text-slate-700 block mb-1'
}) => {
  const [visible, setVisible] = useState(false);

  return (
    <div>
      {label && (
        <label htmlFor={id} className={labelClassName}>
          {label}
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
          className={`w-full bg-slate-50 border rounded-xl p-2.5 pr-10 text-xs text-slate-900 focus:bg-white outline-none transition-colors ${
            error
              ? 'border-red-400 focus:border-red-500'
              : 'border-slate-200 focus:border-amber-500'
          } ${inputClassName}`}
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
          title={visible ? 'Masquer' : 'Afficher'}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer flex items-center justify-center p-0.5 rounded"
        >
          <span className="material-symbols-outlined text-[18px]">
            {visible ? 'visibility_off' : 'visibility'}
          </span>
        </button>
      </div>
      {error ? (
        <p role="alert" className="mt-1 text-[11px] font-medium text-red-600 leading-snug">
          {error}
        </p>
      ) : showHint ? (
        <p className="mt-1 text-[11px] text-slate-500 leading-snug">
          {hintText}
        </p>
      ) : null}
    </div>
  );
};
