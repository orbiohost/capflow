'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Check, CheckCircle2, HardDrive, Loader2, Lock, Sparkles, X } from 'lucide-react';
import ShinyText from '@/components/reactbits/ShinyText';
import { formatMb, GST_STATES } from '@framity/shared';
import { cn } from '@/lib/cn';
import { billingApi } from './api';
import { PaymentsOffNote } from './PaymentsOffNote';
import { useCheckout } from './useCheckout';

const inr = (n, d = 0) => `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: 2 })}`;

const UpgradeContext = createContext(null);
const MB = 1024 * 1024;

// Only these are reasons; anything else passed to openUpgrade (a click event from onClick) is ignored
const REASONS = new Set(['storage']);
const cleanReason = (opts) =>
  opts && typeof opts === 'object' && REASONS.has(opts.reason)
    ? {
        reason: opts.reason,
        neededBytes: Math.max(Number(opts.neededBytes) || 0, 0),
        usedBytes: Number.isFinite(Number(opts.usedBytes)) ? Number(opts.usedBytes) : null,
        limitBytes: Number.isFinite(Number(opts.limitBytes)) ? Number(opts.limitBytes) : null,
      }
    : null;

// the provider's opener, so code outside React (Studio sync) can open the window too
let opener = null;

/**
 * Open the plan window from outside a component. Resolves true once the user has paid for a
 * plan, false when they close it without paying. Without the provider: goes to /billing.
 */
export function openUpgradeWindow(opts) {
  if (opener) return opener(opts);
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- outside React, so there is no router
  if (typeof window !== 'undefined') window.location.assign('/billing');
  return Promise.resolve(false);
}

/**
 * The storage-full window for an error from the API (err.code STORAGE_FULL, see isStorageFull in
 * lib/api). Resolves true after payment, so the caller can carry on with the same upload.
 */
export const askForStorage = (err) => openUpgradeWindow({ reason: 'storage', ...(err?.details || {}) });

/**
 * openUpgrade() shows the plan picker from anywhere (sidebar, usage page, upload limits...).
 * openUpgrade({ reason: 'storage', neededBytes, usedBytes, limitBytes }) says why and picks the
 * smallest plan that fits. Either way it returns a promise: true once the user has paid.
 */
export function useUpgrade() {
  return useContext(UpgradeContext) || { openUpgrade: openUpgradeWindow };
}

export function UpgradeProvider({ children }) {
  const [open, setOpen] = useState(null); // null = closed, else { reason? }
  // everyone waiting on this window: resolved with true after payment, false on close
  const waiting = useRef([]);
  const settle = useCallback((paid) => {
    const list = waiting.current;
    waiting.current = [];
    for (const resolve of list) resolve(paid);
    // background work (Studio sync) listens for this to carry on with files that waited for room
    if (paid && typeof window !== 'undefined') window.dispatchEvent(new Event('capflow:upgraded'));
  }, []);

  const openUpgrade = useCallback((opts) => {
    const reason = cleanReason(opts);
    setOpen((cur) => (cur && cur.reason && !reason ? cur : { ...(reason || {}) }));
    return new Promise((resolve) => waiting.current.push(resolve));
  }, []);

  useEffect(() => {
    opener = openUpgrade;
    return () => {
      if (opener === openUpgrade) opener = null;
    };
  }, [openUpgrade]);

  const value = useMemo(() => ({ openUpgrade }), [openUpgrade]);
  return (
    <UpgradeContext.Provider value={value}>
      {children}
      {open && (
        <UpgradeDialog
          reason={open.reason ? open : null}
          onPaid={() => settle(true)}
          onClose={() => {
            setOpen(null);
            settle(false);
          }}
        />
      )}
    </UpgradeContext.Provider>
  );
}

const bytesText = (bytes) => formatMb(Math.max(bytes, 0) / MB);

/** The smallest plan whose storage holds what is used now plus the new file. */
function planThatFits(plans, reason) {
  if (!reason || reason.usedBytes === null) return null;
  const need = reason.usedBytes + reason.neededBytes;
  return [...plans].sort((a, b) => a.storageMb - b.storageMb).find((p) => p.storageMb * MB >= need) || null;
}

function StorageReason({ reason, fits, onClose }) {
  const free = reason.limitBytes !== null && reason.usedBytes !== null ? reason.limitBytes - reason.usedBytes : null;
  return (
    <div className="mt-5 mx-auto max-w-[560px] rounded-[14px] border border-ios-orange/30 bg-ios-orange/[0.07] px-4 py-3.5 text-left flex gap-3">
      <HardDrive className="w-5 h-5 text-ios-orange shrink-0 mt-0.5" />
      <div className="min-w-0 text-[13px]">
        <p className="font-semibold text-white">
          {reason.neededBytes ? `This file needs ${bytesText(reason.neededBytes)}.` : 'Your storage is full.'}
          {free !== null && ` You have ${bytesText(free)} free.`}
        </p>
        <p className="mt-0.5 text-white/55">
          {fits
            ? `${fits.name} has room for it. After you pay, the upload carries on by itself.`
            : 'No plan has room for this file. Free up space, or contact us for more storage.'}
        </p>
        <Link
          href="/storage"
          onClick={onClose}
          className="mt-2 inline-flex items-center gap-1 text-[12.5px] font-semibold text-white/80 hover:text-white"
        >
          Free up space <ArrowUpRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    </div>
  );
}

// the admin-edited feature list wins; older plans without one get it built from the limits
function featuresOf(p) {
  if (p.features?.length) return p.features;
  return [
    `${p.minutesPerMonth} minutes / month`,
    `${formatMb(p.storageMb)} storage`,
    p.maxResolution === 'original' ? 'Original resolution (up to 4K)' : `${p.maxResolution} export`,
    ...(p.watermark ? [] : ['No watermark']),
    ...(p.transparentExport ? ['Transparent & green-screen export'] : []),
  ];
}

function PlanCard({ plan, cycle, current, locked, disabled, busy, onBuy, recommended = false }) {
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
        {recommended && !current && (
          <span className="text-[11px] font-semibold text-ios-orange px-2 py-0.5 rounded-full border border-ios-orange/40">Fits this file</span>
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
    return (
      <div
        className={cn(
          'flex flex-col rounded-[16px] border p-5',
          recommended ? 'border-ios-orange/60 bg-ios-orange/[0.04] ring-1 ring-ios-orange/40' : 'border-white/[0.08] bg-white/[0.015]',
        )}
      >
        {body}
      </div>
    );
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

function UpgradeDialog({ onClose, onPaid, reason = null }) {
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
  const fits = plans && reason ? planThatFits(plans, reason) : null;

  const pay = async (plan) => {
    setError('');
    try {
      if (needsState) {
        // the state decides the GST split on the invoice; save it with the rest of the details
        const { details } = await billingApi.saveDetails({ ...summary.details, billingState: state });
        setSummary((s) => ({ ...s, details }));
      }
      const result = await buy(plan, cycle);
      if (result) {
        setDone(result);
        onPaid?.(); // a waiting upload carries on now, while this says thank you
      }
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
                {reason?.reason === 'storage' ? 'More storage needed' : 'Choose a plan'}
              </h2>
              <p className="mt-1.5 text-[13px] text-white/50">
                {current ? `You're on the ${current.name} plan. ` : ''}
                {reason?.reason === 'storage'
                  ? 'Upgrade for more room, or free up space.'
                  : 'Upgrade for more caption minutes, more storage and watermark-free exports.'}
              </p>
              {reason?.reason === 'storage' && <StorageReason reason={reason} fits={fits} onClose={onClose} />}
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
            <div className={cn('mt-8 grid gap-3 sm:grid-cols-2', plans.length > 4 ? 'lg:grid-cols-3' : 'lg:grid-cols-4')}>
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
                    recommended={fits?.code === p.code}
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
