'use client';

import { forwardRef, useState } from 'react';
import { AlertCircle, ArrowRight, Check, Eye, EyeOff } from 'lucide-react';
import { cn } from '@/lib/cn';

const inputBase =
  'peer w-full h-12 rounded-xl bg-white/[0.04] border border-white/[0.1] text-[15px] text-white placeholder-white/30 ' +
  'transition-all duration-200 focus:outline-none focus:bg-white/[0.06] focus:border-brand/70 focus:ring-4 focus:ring-brand/15 ' +
  'disabled:opacity-60 [&:-webkit-autofill]:[-webkit-text-fill-color:#fff] [&:-webkit-autofill]:[transition:background-color_9999s]';

export const AuthField = forwardRef(function AuthField({ label, icon: Icon, hint, right, className, ...props }, ref) {
  return (
    <label className="block">
      <span className="flex items-center justify-between mb-2">
        <span className="text-[13px] font-medium text-white/75">{label}</span>
        {hint}
      </span>
      <span className="relative block">
        <input ref={ref} className={cn(inputBase, Icon ? 'pl-11' : 'pl-4', right ? 'pr-12' : 'pr-4', className)} {...props} />
        {/* after the input so peer-focus can tint it */}
        {Icon && (
          <Icon className="w-[18px] h-[18px] absolute left-3.5 top-1/2 -translate-y-1/2 text-white/30 peer-focus:text-brand-soft pointer-events-none" />
        )}
        {right && <span className="absolute right-2 top-1/2 -translate-y-1/2">{right}</span>}
      </span>
    </label>
  );
});

export function PasswordField(props) {
  const [visible, setVisible] = useState(false);
  return (
    <AuthField
      {...props}
      type={visible ? 'text' : 'password'}
      right={
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          className="w-9 h-9 rounded-lg flex items-center justify-center text-white/40 hover:text-white hover:bg-white/[0.06] transition-colors"
        >
          {visible ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
        </button>
      }
    />
  );
}

// Same rules the API enforces, so the user sees them before submitting
export const PASSWORD_RULES = [
  { label: 'At least 8 characters', test: (p) => p.length >= 8 },
  { label: 'Contains a letter', test: (p) => /[a-zA-Z]/.test(p) },
  { label: 'Contains a number', test: (p) => /\d/.test(p) },
];

export function PasswordChecklist({ password }) {
  const passed = PASSWORD_RULES.filter((r) => r.test(password)).length;
  const strength = !password ? 0 : passed + (password.length >= 12 ? 1 : 0);
  const colors = ['bg-white/10', 'bg-ios-red', 'bg-ios-orange', 'bg-brand-amber', 'bg-ios-green'];

  return (
    <div className="mt-3 space-y-2.5" aria-live="polite">
      <div className="grid grid-cols-4 gap-1.5">
        {[1, 2, 3, 4].map((n) => (
          <span key={n} className={cn('h-1 rounded-full transition-colors duration-300', strength >= n ? colors[strength] : 'bg-white/10')} />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {PASSWORD_RULES.map((r) => {
          const ok = r.test(password);
          return (
            <li key={r.label} className={cn('flex items-center gap-1.5 text-[12px] transition-colors', ok ? 'text-ios-green' : 'text-white/40')}>
              <Check className={cn('w-3.5 h-3.5 transition-opacity', ok ? 'opacity-100' : 'opacity-30')} strokeWidth={3} />
              {r.label}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function AuthError({ children }) {
  if (!children) return null;
  return (
    <div role="alert" className="flex items-start gap-2.5 px-3.5 py-3 rounded-xl bg-ios-red/10 border border-ios-red/25 text-[13.5px] text-[#FF8A82] animate-in fade-in-0 slide-in-from-top-1">
      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
      {children}
    </div>
  );
}

export function AuthSubmit({ loading, children, disabled }) {
  return (
    <button
      type="submit"
      disabled={loading || disabled}
      className="group w-full h-12 rounded-xl bg-brand-gradient shadow-brand text-white font-semibold text-[15px] flex items-center justify-center gap-2 hover:brightness-110 active:scale-[0.99] transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100"
    >
      {loading ? (
        <span className="w-5 h-5 border-2 border-white/90 border-t-transparent rounded-full animate-spin" />
      ) : (
        <>
          {children}
          <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
        </>
      )}
    </button>
  );
}
