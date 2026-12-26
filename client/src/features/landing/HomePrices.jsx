'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { DEFAULT_PLANS } from '@framity/shared';
import { cn } from '@/lib/cn';
import { offerPriceFor, useOffer } from './offer';
import { CONTACT_PLANS } from './planCompare';

const inr = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/** The plans in short: name, price and credits. Everything else is on /pricing. */
export function HomePrices() {
  const [plans, setPlans] = useState(DEFAULT_PLANS); // the live plans replace these
  const { active, offer } = useOffer();
  useEffect(() => {
    fetch('/api/plans').then((r) => (r.ok ? r.json() : null)).then((d) => d?.plans?.length && setPlans(d.plans)).catch(() => {});
  }, []);
  const cards = plans.filter((p) => !CONTACT_PLANS.includes(p.code));

  return (
    <>
      <ul className={cn('grid grid-cols-2 gap-3 sm:gap-4', cards.length >= 5 ? 'sm:grid-cols-3 lg:grid-cols-5' : cards.length === 4 ? 'lg:grid-cols-4' : 'sm:grid-cols-3')}>
        {cards.map((p, i) => {
          const deal = offerPriceFor(p, 'monthly', active, offer);
          return (
            <li key={p.code} className={cn(cards.length % 2 === 1 && i === 0 && 'max-sm:col-span-2')}>
              <Link
                href={p.priceMonthly ? '/pricing' : '/register'}
                className={cn('group block h-full rounded-[22px] border p-5 transition-colors', p.isFeatured ? 'border-brand/70 bg-brand/[0.09] hover:bg-brand/[0.14]' : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.06]')}
              >
                <h3 className="text-[16px] font-semibold text-white">{p.name}</h3>
                <p className="mt-3 flex items-baseline gap-1.5">
                  <span className="text-[30px] leading-none font-semibold tracking-[-0.03em] text-white tabular-nums">{inr(deal ?? p.priceMonthly)}</span>
                  {deal != null && <s className="text-[14px] text-white/50">{inr(p.priceMonthly)}</s>}
                  {p.priceMonthly > 0 && <span className="text-[13px] text-white/55">/ month</span>}
                </p>
                <p className="mt-3 text-[14px] text-white/65">{p.creditsPerMonth.toLocaleString('en-IN')} credits{p.priceMonthly ? '' : ' to start'}</p>
                <span className="mt-4 inline-flex items-center gap-1 text-[14px] font-semibold text-brand-soft">
                  {p.priceMonthly ? 'See plan' : 'Start free'}
                  <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="mt-6 text-center">
        <Link href="/pricing#compare" className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-brand-soft hover:text-white transition-colors">
          Compare plans <ArrowRight className="w-4 h-4" aria-hidden />
        </Link>
        <p className="text-[12.5px] text-white/50">Prices exclude 18% GST.</p>
      </div>
    </>
  );
}
