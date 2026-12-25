'use client';

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, ArrowRight, CreditCard, Landmark, Loader2, Lock, RefreshCw, ShieldCheck, Smartphone, Wallet, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { PAY_METHODS } from './api';

const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const ICONS = { upi: Smartphone, card: CreditCard, netbanking: Landmark, wallet: Wallet };

function Row({ label, value, muted, strong }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-4 tabular-nums', strong ? 'text-[15px]' : 'text-[13px]')}>
      <span className={muted ? 'text-white/45' : 'text-white/70'}>{label}</span>
      <span className={strong ? 'font-semibold text-white' : muted ? 'text-white/55' : 'text-white/85'}>{value}</span>
    </div>
  );
}

function Summary({ quote, plan, cycle }) {
  const half = quote.gstRate / 2;
  return (
    <div className="rounded-[16px] border border-white/[0.08] bg-white/[0.025] overflow-hidden">
      <div className="px-4 pt-4 pb-3.5 flex items-start justify-between gap-3 border-b border-white/[0.06]">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-semibold text-white">{plan.name}</span>
            <span className="px-1.5 py-px rounded-[5px] text-[10.5px] font-semibold uppercase tracking-wide text-brand-soft bg-brand/[0.12]">
              {cycle === 'once' ? 'One-time' : cycle}
            </span>
          </div>
          {plan.kind === 'credits' && <div className="mt-0.5 text-[12px] text-white/45">Added to your balance right away · never expire</div>}
          {quote.periodStart && (
            <div className="mt-0.5 text-[12px] text-white/45 tabular-nums">
              {day(quote.periodStart)} → {day(quote.periodEnd)}
            </div>
          )}
        </div>
        <span className="text-[14px] font-medium text-white/85 tabular-nums">{inr(quote.amount)}</span>
      </div>
      <div className="px-4 py-3.5 space-y-1.5">
        {quote.discount > 0 && <Row label="Discount" value={`− ${inr(quote.discount)}`} muted />}
        <Row label="Taxable value" value={inr(quote.taxableValue)} muted />
        {quote.gstRate > 0 &&
          (quote.interState ? (
            <Row label={`IGST ${quote.gstRate}%`} value={inr(quote.igst)} muted />
          ) : (
            <>
              <Row label={`CGST ${half}%`} value={inr(quote.cgst)} muted />
              <Row label={`SGST ${half}%`} value={inr(quote.sgst)} muted />
            </>
          ))}
      </div>
      <div className="px-4 py-3.5 border-t border-dashed border-white/[0.1] bg-black/20">
        <Row label="Total payable" value={inr(quote.total)} strong />
      </div>
    </div>
  );
}

function Methods({ value, onChange, disabled }) {
  return (
    <div role="radiogroup" aria-label="Payment method" className="grid grid-cols-2 gap-2">
      {Object.entries(PAY_METHODS).map(([key, m]) => {
        const Icon = ICONS[key];
        const on = value === key;
        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(key)}
            className={cn(
              'flex items-start gap-2.5 p-3 rounded-[12px] border text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/60 disabled:opacity-50',
              on ? 'border-brand/55 bg-brand/[0.08]' : 'border-white/[0.07] hover:bg-white/[0.04]',
            )}
          >
            <span className={cn('mt-px w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0', on ? 'bg-brand-gradient text-white' : 'bg-white/[0.06] text-white/60')}>
              <Icon className="w-[15px] h-[15px]" />
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-white">{m.label}</span>
              <span className="block text-[11px] leading-snug text-white/40">{m.hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Status({ icon, title, body, children }) {
  return (
    <div className="px-6 py-12 text-center">
      {icon}
      <h3 className="mt-4 text-[17px] font-semibold text-white">{title}</h3>
      <p className="mt-1.5 text-[13px] text-white/50 max-w-[340px] mx-auto">{body}</p>
      {children}
    </div>
  );
}

/** Our own checkout screen, shown before (and after) Razorpay's payment window. */
export function CheckoutSheet({ session, onMethod, onPay, onRecheck, onClose }) {
  const { stage, plan, cycle, quote, method, error } = session;
  const locked = stage === 'paying' || stage === 'verifying'; // money is in flight: no closing

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !locked && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [locked, onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center sm:p-4 bg-black/70 backdrop-blur-md animate-in fade-in-0 font-apple text-white"
      onMouseDown={(e) => e.target === e.currentTarget && !locked && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="checkout-title"
        className="relative w-full sm:max-w-[440px] max-h-[94dvh] overflow-y-auto overscroll-contain rounded-t-[22px] sm:rounded-[22px] bg-[#14100e] border border-white/[0.09] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)] animate-in fade-in-0 zoom-in-[0.98] duration-200"
      >
        {/* brand glow */}
        <div aria-hidden className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[340px] h-[180px] rounded-full bg-brand/20 blur-[80px]" />

        <div className="relative flex items-center gap-3 px-5 pt-5 pb-4 border-b border-white/[0.07]">
          <span className="w-8 h-8 rounded-[10px] bg-ios-green/[0.12] text-ios-green flex items-center justify-center">
            <Lock className="w-4 h-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="checkout-title" className="text-[16px] font-semibold tracking-[-0.01em]">
              Secure checkout
            </h2>
            <p className="text-[11.5px] text-white/40">Encrypted end to end · processed by Razorpay</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={locked}
            aria-label="Close checkout"
            className="p-1.5 -mr-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/[0.08] disabled:opacity-30"
          >
            <X className="w-[18px] h-[18px]" />
          </button>
        </div>

        {stage === 'creating' ? (
          <Status
            icon={<Loader2 className="w-8 h-8 mx-auto text-white/50 animate-spin" />}
            title="Preparing your order"
            body={cycle === 'once' ? `Locking in the price for ${plan.name}.` : `Locking in the price for ${plan.name} (${cycle}).`}
          />
        ) : stage === 'verifying' ? (
          <Status
            icon={<Loader2 className="w-8 h-8 mx-auto text-brand animate-spin" />}
            title="Confirming your payment"
            body="We're checking with Razorpay and your bank. This takes a few seconds. Please don't close this window."
          />
        ) : stage === 'unconfirmed' ? (
          <Status
            icon={<AlertCircle className="w-9 h-9 mx-auto text-ios-orange" />}
            title="We couldn't confirm it yet"
            body={error || 'Your payment is still being processed.'}
          >
            <p className="mt-2 text-[12px] text-white/40 max-w-[340px] mx-auto">
              Don&apos;t pay again. If money left your account, your {plan.kind === 'credits' ? 'credits are added' : 'plan switches on'} automatically once
              Razorpay confirms it.
            </p>
            <div className="mt-6 flex justify-center gap-2">
              <button
                type="button"
                onClick={onRecheck}
                className="h-9 px-4 inline-flex items-center gap-1.5 rounded-[10px] text-[13px] font-semibold bg-white text-black hover:bg-white/90"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Check again
              </button>
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-4 rounded-[10px] text-[13px] font-semibold bg-white/[0.07] border border-white/[0.1] hover:bg-white/[0.12]"
              >
                Close
              </button>
            </div>
          </Status>
        ) : (
          <div className="relative p-5 space-y-5">
            <Summary quote={quote} plan={plan} cycle={cycle} />

            <div>
              <div className="mb-2 text-[12px] font-medium text-white/50">Pay with</div>
              <Methods value={method} onChange={onMethod} disabled={locked} />
            </div>

            {error && (
              <div className="flex gap-2 px-3 py-2.5 rounded-[10px] bg-ios-red/10 border border-ios-red/25 text-[12.5px] text-ios-red">
                <AlertCircle className="w-4 h-4 shrink-0 mt-px" />
                <span>{error} You can try again.</span>
              </div>
            )}

            <button
              type="button"
              onClick={onPay}
              disabled={locked}
              className="w-full h-12 rounded-[13px] text-[15px] font-semibold inline-flex items-center justify-center gap-2 bg-brand-gradient text-white shadow-brand hover:brightness-110 active:scale-[0.99] transition-all disabled:opacity-70 disabled:cursor-wait"
            >
              {stage === 'paying' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Complete payment in the Razorpay window
                </>
              ) : (
                <>
                  Pay {inr(quote.total)} <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <div className="flex items-start gap-2 text-[11.5px] leading-relaxed text-white/35">
              <ShieldCheck className="w-4 h-4 shrink-0 text-white/40" />
              <span>
                Your card, UPI PIN and bank login go straight to Razorpay (PCI-DSS certified). We never see or store them. A GST invoice
                is issued the moment payment is confirmed.
              </span>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
