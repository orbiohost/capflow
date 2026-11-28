'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Check, CheckCircle2, Loader2, Lock, Sparkles, X } from 'lucide-react';
import ShinyText from '@/components/reactbits/ShinyText';
import { formatMb, formatUploadLimit, GST_STATES } from '@capflow/shared';
import { cn } from '@/lib/cn';
import { billingApi } from './api';
import { PaymentsOffNote } from './PaymentsOffNote';
import { useCheckout } from './useCheckout';

const inr = (n, d = 0) => `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: 2 })}`;

const UpgradeContext = createContext(null);

/** openUpgrade() shows the plan picker from anywhere (sidebar, usage page, upload limits...). */
export function useUpgrade() {
  return useContext(UpgradeContext) || { openUpgrade: () => window.location.assign('/billing') };
}

export function UpgradeProvider({ children }) {
  const [open, setOpen] = useState(false);
  const openUpgrade = useCallback(() => setOpen(true), []);
  const value = useMemo(() => ({ openUpgrade }), [openUpgrade]);
  return (
    <UpgradeContext.Provider value={value}>
      {children}
      {open && <UpgradeDialog onClose={() => setOpen(false)} />}
    </UpgradeContext.Provider>
  );
}

// the admin-edited feature list wins; older plans without one get it built from the limits
function featuresOf(p) {
  if (p.features?.length) return p.features;
  return [
    `${p.minutesPerMonth} minutes / month`,
    `${formatMb(p.storageMb)} storage`,
    p.maxUploadMb ? `${formatUploadLimit(p.maxUploadMb)} uploads` : 'Unlimited upload size',
    p.maxResolution === 'original' ? 'Original resolution (up to 4K)' : `${p.maxResolution} export`,
    ...(p.watermark ? [] : ['No watermark']),
    ...(p.transparentExport ? ['Transparent & green-screen export'] : []),
  ];
}

function PlanCard({ plan, cycle, current, locked, disabled, busy, onBuy }) {
  const yearly = cycle === 'yearly';
  const perMonth = yearly ? plan.priceYearly / 12 : plan.priceMonthly;
  const featured = plan.isFeatured;

  let label = `Get ${plan.name}`;
  if (current) label = 'Renew plan';
  else if (locked) label = 'After current plan ends';

  const body = (
    <>
      <div className="flex items-center justify-between gap-2 h-5">
        <h3 className="text-[14px] font-semibold">{plan.name}</h3>
        {current && (
          <span className="text-[11px] font-medium text-white/60 px-2 py-0.5 rounded-full border border-white/[0.12]">Current</span>
        )}
      </div>
      <p className="mt-1 text-[12px] leading-snug text-white/45 min-h-[32px]">{plan.tagline || plan.category}</p>

      <div className="mt-4 flex items-baseline gap-1">
        <span className="text-[28px] leading-none font-semibold tracking-[-0.03em] tabular-nums">{inr(Math.round(perMonth))}</span>
        <span className="text-[12.5px] text-white/45">/month</span>
      </div>
      <p className="mt-1.5 text-[11.5px] text-white/40 tabular-nums">
        {yearly ? `${inr(plan.priceYearly)} billed yearly` : 'Billed monthly'} · plus GST
      </p>

      <button
        type="button"
        onClick={onBuy}
        disabled={disabled}
        className={cn(
          'mt-5 h-9 rounded-[9px] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors',
          featured
            ? 'bg-brand-gradient shadow-brand text-white hover:brightness-110'
            : 'bg-white/[0.07] text-white border border-white/[0.1] hover:bg-white/[0.12]',
          'disabled:opacity-40 disabled:cursor-not-allowed',
        )}
      >
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
        {locked && !busy && <Lock className="w-3.5 h-3.5" />}
        {label}
      </button>

      <ul className="mt-5 pt-5 border-t border-white/[0.07] space-y-2.5 text-[12.5px] text-white/70">
        {featuresOf(plan).map((line) => (
          <li key={line} className="flex gap-2">
            <Check className={cn('w-3.5 h-3.5 mt-[2px] shrink-0', featured ? 'text-brand-soft' : 'text-white/40')} strokeWidth={2.5} />
            <span>{line}</span>
          </li>
        ))}
      </ul>
    </>
  );

  if (!featured) {
    return <div className="flex flex-col rounded-[16px] border border-white/[0.08] bg-white/[0.015] p-5">{body}</div>;
  }

  // same treatment as the featured card on the landing page
  return (
    <div className="relative isolate">
      <div className="absolute -inset-2 -z-10 rounded-[24px] bg-brand-gradient opacity-[0.14] blur-2xl" />
      <div className="absolute -top-3 left-1/2 -translate-x-1/2 z-20 h-6 px-3 rounded-full bg-brand-gradient shadow-brand flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap">
        <Sparkles className="w-3 h-3 text-white" />
        <ShinyText text="Most popular" color="rgba(255,255,255,0.9)" shineColor="#ffffff" speed={2.6} delay={2} />
      </div>
      <div className="h-full rounded-[16px] p-[1.5px] bg-[linear-gradient(165deg,rgb(var(--brand))_0%,rgb(var(--brand-pink))_40%,rgba(255,255,255,0.07)_85%)]">
        <div className="relative isolate h-full flex flex-col rounded-[14.5px] bg-[#15100e] p-5 overflow-hidden">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-36 -z-10 bg-[radial-gradient(90%_100%_at_50%_0%,rgb(var(--brand)/0.2),transparent_70%)]" />
          {body}
        </div>
      </div>
    </div>
  );
}

function UpgradeDialog({ onClose }) {
  const [summary, setSummary] = useState(null);
  const [plans, setPlans] = useState(null);
  const [error, setError] = useState('');
  const [cycle, setCycle] = useState('monthly');
  const [state, setState] = useState(''); // GST state, asked for here if billing details lack it
  const [done, setDone] = useState(null);
  const { buy, busy, sheet } = useCheckout();

  useEffect(() => {
    Promise.all([billingApi.summary(), billingApi.plans()])
      .then(([s, list]) => {
        setSummary(s);
        setPlans(list.plans.filter((p) => p.priceMonthly > 0));
        setState(s.details.billingState || '');
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [busy, onClose]);

  // what paying yearly saves, worked out from the real prices (yearly is 10x monthly by default)
  const saving = plans?.length
    ? Math.max(...plans.map((p) => (p.priceMonthly ? Math.round((1 - p.priceYearly / (p.priceMonthly * 12)) * 100) : 0)))
    : 0;
  const current = summary?.plan;
  const activePaid = current && current.code !== 'free' && current.expiresAt && new Date(current.expiresAt) > new Date();
  const needsState = summary && !summary.details.billingState;
  const paymentsOn = !!summary?.payments.enabled;
  const gst = summary?.payments.gstRate || 0;

  const pay = async (plan) => {
    setError('');
    try {
      if (needsState) {
        // the state decides the GST split on the invoice; save it with the rest of the details
        const { details } = await billingApi.saveDetails({ ...summary.details, billingState: state });
        setSummary((s) => ({ ...s, details }));
      }
      const result = await buy(plan, cycle);
      if (result) setDone(result);
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center sm:p-6 bg-black/70 backdrop-blur-sm animate-in fade-in-0 font-apple text-white"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="upgrade-title"
        className="relative w-full sm:max-w-[1080px] max-h-[94dvh] flex flex-col rounded-t-[20px] sm:rounded-[20px] bg-[#111012] border border-white/[0.08] shadow-[0_40px_100px_-20px_rgba(0,0,0,0.9)] overflow-hidden animate-in fade-in-0 zoom-in-[0.98] duration-200"
      >
        <button
          type="button"
          onClick={onClose}
          disabled={!!busy}
          aria-label="Close"
          className="absolute top-4 right-4 z-10 p-1.5 rounded-lg text-white/45 hover:text-white hover:bg-white/[0.08] disabled:opacity-40"
        >
          <X className="w-[18px] h-[18px]" />
        </button>

        {done ? (
          <div className="px-6 py-16 text-center">
            <CheckCircle2 className="w-10 h-10 text-ios-green mx-auto" />
            <h3 className="mt-4 text-[18px] font-semibold">You&apos;re on {done.plan} now</h3>
            <p className="mt-1 text-[13px] text-white/50">Your new minutes and storage are ready to use.</p>
            <div className="mt-6 flex justify-center gap-2">
              <Link
                href={`/billing/invoices/${done.invoice.id}`}
                onClick={onClose}
                className="h-9 px-4 inline-flex items-center rounded-[10px] text-[13px] font-semibold bg-white/[0.07] border border-white/[0.1] hover:bg-white/[0.12]"
              >
                View invoice
              </Link>
              <button type="button" onClick={onClose} className="h-9 px-4 rounded-[10px] text-[13px] font-semibold bg-white text-black hover:bg-white/90">
                Done
              </button>
            </div>
          </div>
        ) : !plans || !summary ? (
          <div className="py-28 flex justify-center">
            {error ? <p className="text-[13px] text-ios-red px-6 text-center">{error}</p> : <Loader2 className="w-6 h-6 text-white/40 animate-spin" />}
          </div>
        ) : (
          <div className="min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-8 pt-8 pb-6">
            {/* heading */}
            <div className="text-center max-w-[520px] mx-auto">
              <h2 id="upgrade-title" className="text-[22px] sm:text-[24px] font-semibold tracking-[-0.025em]">
                Choose a plan
              </h2>
              <p className="mt-1.5 text-[13px] text-white/50">
                {current ? `You're on the ${current.name} plan. ` : ''}Upgrade for more caption minutes, more storage and watermark-free exports.
              </p>
              <div role="radiogroup" aria-label="Billing cycle" className="mt-5 inline-flex p-[3px] rounded-full bg-white/[0.05] border border-white/[0.08] text-[12.5px] font-medium">
                {[
                  ['monthly', 'Monthly'],
                  ['yearly', 'Yearly'],
                ].map(([c, label]) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={cycle === c}
                    onClick={() => setCycle(c)}
                    className={cn('h-8 px-4 rounded-full transition-colors', cycle === c ? 'bg-white text-black' : 'text-white/60 hover:text-white')}
                  >
                    {label}
                    {c === 'yearly' && saving > 0 && (
                      <span className={cn('ml-1.5 text-[11px]', cycle === c ? 'text-black/55' : 'text-ios-green')}>Save {saving}%</span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* plans */}
            <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {plans.map((p) => {
                const isCurrent = current && p.code === current.code;
                const locked = activePaid && !isCurrent;
                return (
                  <PlanCard
                    key={p.code}
                    plan={p}
                    cycle={cycle}
                    current={isCurrent}
                    locked={locked}
                    busy={busy === p.code}
                    disabled={!paymentsOn || locked || !!busy || (needsState && !state)}
                    onBuy={() => pay(p)}
                  />
                );
              })}
            </div>

            {/* footer */}
            <div className="mt-6 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6 justify-between text-[12px] text-white/45">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                {needsState && paymentsOn && (
                  <label className="inline-flex items-center gap-2">
                    <span>State for GST invoice</span>
                    <select
                      value={state}
                      onChange={(e) => setState(e.target.value)}
                      className="h-8 px-2.5 rounded-[8px] bg-white/[0.05] border border-white/[0.1] text-[12.5px] text-white focus:outline-none focus:border-white/30"
                    >
                      <option value="">Select</option>
                      {GST_STATES.map((s) => (
                        <option key={s.code} value={s.code}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {paymentsOn ? (
                  <span>
                    {gst ? `Prices exclude ${gst}% GST. ` : ''}Secure payment by Razorpay, GST invoice included.
                  </span>
                ) : (
                  <PaymentsOffNote payments={summary.payments} />
                )}
              </div>
              <Link href="/billing" onClick={onClose} className="inline-flex items-center gap-1 shrink-0 text-white/55 hover:text-white">
                Compare all features <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            {error && <p className="mt-3 text-[12.5px] text-ios-red">{error}</p>}
          </div>
        )}
      </div>
      {sheet}
    </div>
  );
}
