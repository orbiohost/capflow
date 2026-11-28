'use client';

// Limited-time marketing offer: the countdown strip above the header and the discounted
// price on one plan card. Set in Admin -> Website (the `offer` section of the site settings);
// everything hides itself once `endsAt` has passed.
// Display only: checkout charges the plan's own price.
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Timer, X } from 'lucide-react';
import { DEFAULT_PLANS } from '@capflow/shared';
import { cn } from '@/lib/cn';
import { useSite } from '@/lib/site';

// Milliseconds left until the offer ends. null until mounted, so the server
// render and the first client render match.
function useTimeLeft(endsAt) {
  const end = endsAt ? new Date(endsAt).getTime() : 0;
  const [left, setLeft] = useState(null);
  useEffect(() => {
    if (!end) return undefined;
    const tick = () => setLeft(Math.max(0, end - Date.now()));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [end]);
  return left;
}

/** { active, left, offer }: the offer from the site settings (null until they load). */
export function useOffer() {
  const offer = useSite()?.offer || null;
  const left = useTimeLeft(offer?.enabled ? offer.endsAt : null);
  return { active: !!offer?.enabled && left !== null && left > 0, left, offer };
}

// The offer price for this plan and cycle, or null when the offer does not apply.
export function offerPriceFor(plan, cycle, active, offer) {
  return active && offer && plan.code === offer.planCode && cycle === offer.cycle ? offer.price : null;
}

const pad = (n) => String(n).padStart(2, '0');

function parts(ms) {
  const s = Math.floor(ms / 1000);
  return [
    { v: Math.floor(s / 86400), u: 'd' },
    { v: Math.floor((s % 86400) / 3600), u: 'h' },
    { v: Math.floor((s % 3600) / 60), u: 'm' },
    { v: s % 60, u: 's' },
  ];
}

export function Countdown({ ms, className, compact = false }) {
  return (
    <span className={cn('inline-flex items-center gap-1 tabular-nums', className)} aria-label="Time left on the offer">
      {parts(ms).map(({ v, u }) => (
        <span
          key={u}
          className={cn(
            'inline-flex items-baseline rounded-md font-semibold',
            compact ? 'text-[12px]' : 'px-1.5 py-0.5 bg-black/25 text-[12.5px]',
          )}
        >
          {pad(v)}
          <span className="ml-px text-[10px] font-medium opacity-70">{u}</span>
        </span>
      ))}
    </span>
  );
}

// Thin strip shown above the marketing header while the offer runs.
export function OfferBar() {
  const { active, left, offer } = useOffer();
  const plan = DEFAULT_PLANS.find((p) => p.code === offer?.planCode);
  const yearly = offer?.cycle !== 'monthly';
  const regular = (yearly ? plan?.priceYearly : plan?.priceMonthly) || 0;
  const planName = plan?.name || 'Pro';
  // dismissing hides this offer for the session; a new offer (new end date) shows again
  const dismissKey = `offer-dismissed:${offer?.endsAt}`;
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => setDismissed(sessionStorage.getItem(dismissKey) === '1'), [dismissKey]);

  if (!active || dismissed || !regular) return null;
  const pct = Math.round((1 - offer.price / regular) * 100);

  return (
    <div className="relative bg-brand-gradient text-white text-[13px]">
      <div className="max-w-7xl mx-auto px-10 py-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <Timer className="w-4 h-4" />
          {offer.label}:
        </span>
        <span>
          {planName} {yearly ? 'yearly' : 'monthly'} for <b>₹{offer.price.toLocaleString('en-IN')}</b>{' '}
          <s className="opacity-70">₹{regular.toLocaleString('en-IN')}</s>
          <span className="hidden sm:inline"> · save {pct}%</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="hidden sm:inline opacity-80">Ends in</span>
          <Countdown ms={left} />
        </span>
        <Link
          href={`/pricing?cycle=${yearly ? 'yearly' : 'monthly'}#pricing`}
          className="inline-flex items-center gap-1 h-7 px-3 rounded-full bg-white text-black font-semibold text-[12.5px] hover:bg-white/90 transition-colors"
        >
          Get offer
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
      <button
        onClick={() => {
          sessionStorage.setItem(dismissKey, '1');
          setDismissed(true);
        }}
        aria-label="Hide offer"
        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full hover:bg-black/15"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
