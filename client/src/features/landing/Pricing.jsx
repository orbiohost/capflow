'use client';

// Pricing: plan cards, then a full comparison. Desktop compares every plan in one table with
// a sticky header; phones compare two plans side by side, which fits a narrow screen without
// sideways scrolling.
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Building2, Check, Mail, MessageCircle, Minus } from 'lucide-react';
import { CAPTION_CREDITS_PER_MINUTE, DEFAULT_PLANS, formatMb as formatMbSafe, planWorth, VOICE_CHARS_PER_CREDIT, worthInWords } from '@framity/shared';
import { CUTOUT_CREDITS } from '@framity/shared/studio/photoCutout';
import { cn } from '@/lib/cn';
import { compareGroups, CONTACT_PLANS, NO, YES, planCaveat, planPoints, rowDiffers } from './planCompare';
import { useSite } from '@/lib/site';
import { Countdown, offerPriceFor, useOffer } from './offer';

const inr = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const ctaHref = (p) => (p.priceMonthly ? '/billing' : '/register');
const ctaLabel = (p) => (p.priceMonthly ? `Get ${p.name}` : 'Start free');

/** Height of the site's sticky navbar, so sticky headers sit just under it. */
function useNavOffset() {
  const [top, setTop] = useState(64);
  useEffect(() => {
    const nav = document.querySelector('nav.sticky');
    if (!nav) return;
    const update = () => setTop(nav.offsetHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(nav);
    return () => ro.disconnect();
  }, []);
  return top;
}

/** Price as shown: yearly plans read as a monthly figure with the yearly total under it. */
function priceView(p, cycle, offerState) {
  if (!p.priceMonthly) return { main: '₹0', unit: 'forever', note: /card/i.test(p.tagline || '') ? '' : 'No credit card needed', was: null };
  const { active, offer } = offerState;
  const list = cycle === 'yearly' ? p.priceYearly : p.priceMonthly;
  const deal = offerPriceFor(p, cycle, active, offer);
  const pay = deal ?? list;
  if (cycle === 'yearly') {
    return { main: inr(pay / 12), unit: '/ month', note: `${inr(pay)} billed yearly`, was: deal != null ? inr(list / 12) : null, deal: deal != null };
  }
  return { main: inr(pay), unit: '/ month', note: 'Billed monthly', was: deal != null ? inr(list) : null, deal: deal != null };
}

function Mark({ value }) {
  if (value === YES) return <Check className="w-4 h-4 text-white/85" strokeWidth={2.25} aria-label="Included" />;
  if (value === NO) return <Minus className="w-4 h-4 text-white/20" aria-label="Not included" />;
  return <span>{value}</span>;
}

function CycleToggle({ cycle, setCycle }) {
  return (
    <div className="inline-flex p-1 rounded-full border border-white/[0.09] bg-white/[0.03]" role="radiogroup" aria-label="Billing period">
      {[['monthly', 'Monthly'], ['yearly', 'Yearly']].map(([c, l]) => (
        <button
          key={c}
          role="radio"
          aria-checked={cycle === c}
          onClick={() => setCycle(c)}
          className={cn('h-8 px-4 rounded-full text-[13px] font-medium transition-colors', cycle === c ? 'bg-white text-black' : 'text-white/60 hover:text-white')}
        >
          {l}
          {c === 'yearly' && <span className={cn('ml-1.5 text-[11.5px]', cycle === c ? 'text-black/55' : 'text-white/40')}>2 months free</span>}
        </button>
      ))}
    </div>
  );
}

function PlanCard({ plan, cycle, offerState, ai }) {
  const price = priceView(plan, cycle, offerState);
  const featured = plan.isFeatured;
  const badge = featured ? 'Recommended' : price.deal ? 'Offer' : null;
  // only the featured plan (Admin -> Plans) stands out
  const tone = featured ? 'featured' : 'plain';
  return (
    <article
      className={cn(
        'relative flex flex-col rounded-2xl border p-6',
        tone === 'featured' && 'border-brand/70 bg-[linear-gradient(180deg,rgb(var(--brand)/0.10),rgb(var(--brand)/0.02)_45%,transparent)] shadow-[0_0_0_1px_rgb(var(--brand)/0.3),0_20px_50px_-20px_rgb(var(--brand)/0.35)]',
        tone === 'plain' && 'border-white/[0.08] bg-white/[0.02]',
      )}
      aria-label={`${plan.name} plan`}
    >
      {badge && (
        <span
          className={cn(
            'absolute -top-3 left-6 h-6 px-2.5 rounded-full text-[11.5px] font-semibold flex items-center',
            tone === 'featured' ? 'bg-brand text-white' : 'bg-white/10 text-white',
          )}
        >
          {badge}
        </span>
      )}
      <h3 className="text-[18px] font-semibold tracking-[-0.01em] text-white">{plan.name}</h3>
      <p className="mt-1 text-[13px] leading-snug text-white/50 min-h-[36px]">{plan.tagline || plan.category}</p>

      <div className="mt-5 flex items-baseline gap-1.5">
        <span className="text-[36px] leading-none font-semibold tracking-[-0.03em] text-white tabular-nums">{price.main}</span>
        {price.was && <s className="text-[15px] text-white/35 tabular-nums">{price.was}</s>}
        {price.unit && <span className="text-[13px] text-white/45">{price.unit}</span>}
      </div>
      <p className="mt-1.5 text-[12.5px] text-white/40 tabular-nums min-h-[19px]">
        {price.note}
        {plan.priceMonthly ? ' · + GST' : ''}
      </p>
      {price.deal && offerState.left > 0 && (
        <p className="mt-1 text-[12px] text-brand-soft">
          Offer ends in <Countdown ms={offerState.left} compact className="text-white/80" />
        </p>
      )}

      <Link
        href={ctaHref(plan)}
        className={cn(
          'mt-5 h-10 rounded-lg text-[13.5px] font-semibold flex items-center justify-center transition-colors',
          tone === 'featured' ? 'bg-brand text-white hover:bg-brand/90' : 'bg-white/[0.07] text-white hover:bg-white/[0.12] border border-white/[0.08]',
        )}
      >
        {ctaLabel(plan)}
      </Link>

      <ul className="mt-6 pt-5 border-t border-white/[0.07] space-y-2.5 text-[13.5px] text-white/70">
        {planPoints(plan, ai).map(([strong, rest]) => (
          <li key={strong + rest} className="flex gap-2.5">
            <Check className={cn('w-4 h-4 mt-[1px] shrink-0', tone === 'featured' ? 'text-brand-soft' : 'text-white/45')} strokeWidth={2.4} />
            <span>
              {strong && <span className="font-semibold text-white">{strong}</span>}
              {rest}
            </span>
          </li>
        ))}
      </ul>
      {planCaveat(plan) && <p className="mt-4 text-[12px] text-white/40">{planCaveat(plan)}</p>}
    </article>
  );
}

/** Agencies and teams: the business plan as a conversation, not a card. */
function BusinessSection({ plan, cycle }) {
  const site = useSite(), contact = site?.contact;
  const phone = (contact?.phone || '').replace(/[^\d]/g, '');
  const subject = encodeURIComponent('Framity Business plan');
  const mail = contact?.email ? `mailto:${contact.email}?subject=${subject}` : null;
  const whatsapp = phone.length >= 10 ? `https://wa.me/${phone.length === 10 ? `91${phone}` : phone}?text=${subject}` : null;
  const from = cycle === 'yearly' ? Math.round(plan.priceYearly / 12) : plan.priceMonthly;
  const points = [
    `${plan.creditsPerMonth}+ credits a month, or a custom amount`,
    `Enough for ${worthInWords(planWorth(plan, site?.ai))}`,
    `${formatMbSafe(plan.storageMb)} cloud storage`,
    `${plan.maxResolution === 'original' ? 'Up to 4K' : plan.maxResolution} export${plan.transparentExport ? ', transparent & green screen' : ''}`,
    'GST invoice with your company GSTIN',
    'Priority support on WhatsApp and email',
    'Volume pricing for agencies and multiple clients',
  ].filter(Boolean);
  return (
    <section className="mt-8 rounded-2xl border border-white/[0.09] bg-white/[0.02] p-6 sm:p-8 lg:p-10" aria-labelledby="business-heading">
      <div className="grid gap-8 lg:grid-cols-[1.1fr_1.4fr_auto] lg:items-center">
        <div>
          <div className="inline-flex items-center gap-2 text-[12.5px] font-medium text-white/55">
            <Building2 className="w-4 h-4" />
            {plan.name}
          </div>
          <h3 id="business-heading" className="mt-2 text-[24px] sm:text-[28px] font-semibold tracking-[-0.02em] text-white leading-tight">
            For agencies and teams
          </h3>
          <p className="mt-2 text-[14px] leading-relaxed text-white/55">
            Editing for many clients, or need more credits than Pro? Tell us what you make and we&apos;ll set up a plan that fits.
          </p>
        </div>
        <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-2.5 text-[13.5px] text-white/75">
          {points.map((pt) => (
            <li key={pt} className="flex gap-2.5">
              <Check className="w-4 h-4 mt-[1px] shrink-0 text-white/45" strokeWidth={2.4} />
              <span>{pt}</span>
            </li>
          ))}
        </ul>
        <div className="lg:w-[220px] flex flex-col gap-2.5">
          <div className="text-[13px] text-white/45">
            From <span className="text-[20px] font-semibold text-white tabular-nums">{inr(from)}</span> / month
          </div>
          {mail || whatsapp ? (
            <>
              {mail && (
                <a href={mail} className="h-10 rounded-lg bg-white text-black text-[13.5px] font-semibold flex items-center justify-center gap-2 hover:bg-white/90 transition-colors">
                  <Mail className="w-4 h-4" />
                  Contact sales
                </a>
              )}
              {whatsapp && (
                <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="h-10 rounded-lg bg-white/[0.07] border border-white/[0.08] text-white text-[13.5px] font-semibold flex items-center justify-center gap-2 hover:bg-white/[0.12] transition-colors">
                  <MessageCircle className="w-4 h-4" />
                  WhatsApp us
                </a>
              )}
            </>
          ) : (
            <Link href="/billing" className="h-10 rounded-lg bg-white text-black text-[13.5px] font-semibold flex items-center justify-center gap-2 hover:bg-white/90 transition-colors">
              Get {plan.name}
              <ArrowRight className="w-4 h-4" />
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}

function DiffSwitch({ on, setOn }) {
  return (
    <label className="inline-flex items-center gap-2.5 text-[13px] text-white/65 cursor-pointer select-none">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={() => setOn(!on)}
        className={cn('relative w-8 h-[18px] rounded-full transition-colors', on ? 'bg-brand' : 'bg-white/15')}
      >
        <span className={cn('absolute top-[2px] left-[2px] w-[14px] h-[14px] rounded-full bg-white transition-transform', on && 'translate-x-[14px]')} />
      </button>
      Show differences only
    </label>
  );
}

const visibleGroups = (plans, diffOnly, ai) =>
  compareGroups(ai).map((g) => ({ ...g, rows: diffOnly ? g.rows.filter((r) => rowDiffers(r, plans)) : g.rows })).filter((g) => g.rows.length);

/** Desktop: every plan in one table; the plan header sticks under the navbar. */
function CompareTable({ plans, cycle, offerState, diffOnly, top, ai }) {
  const groups = visibleGroups(plans, diffOnly, ai);
  return (
    <table className="w-full text-[13.5px] border-separate border-spacing-0">
      <caption className="sr-only">Plan comparison</caption>
      <thead>
        <tr>
          <th scope="col" className="sticky z-10 bg-ink text-left align-bottom pb-4 pr-4 w-[26%] border-b border-white/[0.1]" style={{ top }}>
            <span className="sr-only">Feature</span>
          </th>
          {plans.map((p) => {
            const price = priceView(p, cycle, offerState);
            return (
              <th key={p.code} scope="col" className={cn('sticky z-10 bg-ink px-3 pt-4 pb-4 text-left align-bottom font-normal border-b border-white/[0.1]', p.isFeatured && 'bg-[#110f0e]')} style={{ top }}>
                <div className="flex items-center gap-2">
                  <span className="text-[14.5px] font-semibold text-white">{p.name}</span>
                  {p.isFeatured && <span className="text-[10.5px] text-brand-soft">Recommended</span>}
                </div>
                <div className="mt-0.5 text-[12.5px] text-white/45 tabular-nums">
                  {price.main}
                  {price.unit && ` ${price.unit}`}
                </div>
                <Link
                  href={ctaHref(p)}
                  className={cn('mt-3 h-8 rounded-md text-[12.5px] font-semibold flex items-center justify-center transition-colors', p.isFeatured ? 'bg-brand text-white hover:bg-brand/90' : 'bg-white/[0.07] text-white hover:bg-white/[0.12]')}
                >
                  {ctaLabel(p)}
                </Link>
              </th>
            );
          })}
        </tr>
      </thead>
      {groups.map((g) => (
        <tbody key={g.name}>
          <tr>
            <th scope="colgroup" colSpan={plans.length + 1} className="text-left pt-8 pb-3 text-[12px] font-semibold uppercase tracking-[0.08em] text-white/40">
              {g.name}
            </th>
          </tr>
          {g.rows.map((r) => (
            <tr key={r.label} className="group">
              <th scope="row" className="text-left font-normal py-3 pr-4 border-t border-white/[0.06] group-hover:bg-white/[0.015]">
                <div className="text-white/85">{r.label}</div>
                {r.hint && <div className="mt-0.5 text-[12px] text-white/40 leading-snug">{r.hint}</div>}
              </th>
              {plans.map((p) => (
                <td key={p.code} className={cn('px-3 py-3 border-t border-white/[0.06] text-white/85 tabular-nums group-hover:bg-white/[0.015]', p.isFeatured && 'bg-white/[0.025]')}>
                  <Mark value={r.value(p)} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}

function PlanSelect({ plans, value, onChange, cycle, offerState, label }) {
  const p = plans.find((x) => x.code === value);
  const price = p && priceView(p, cycle, offerState);
  return (
    <label className="block min-w-0">
      <span className="sr-only">{label}</span>
      <div className="relative">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full appearance-none h-10 pl-3 pr-8 rounded-lg bg-white/[0.06] border border-white/[0.1] text-[14px] font-semibold text-white focus:outline-none focus:border-white/30"
        >
          {plans.map((x) => (
            <option key={x.code} value={x.code} className="bg-ink">
              {x.name}
            </option>
          ))}
        </select>
        <svg className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-white/50" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      {price && (
        <span className="mt-1 block text-[12px] text-white/45 tabular-nums truncate">
          {price.main}
          {price.unit && ` ${price.unit}`}
        </span>
      )}
    </label>
  );
}

/** Phones: pick two plans, see them side by side. */
function CompareTwo({ plans, cycle, offerState, diffOnly, top, ai }) {
  const featured = plans.findIndex((p) => p.isFeatured);
  const bIdx = featured > 0 ? featured : Math.min(1, plans.length - 1);
  const [a, setA] = useState(plans[Math.max(0, bIdx - 1)]?.code);
  const [b, setB] = useState(plans[bIdx]?.code);
  // plans arrive from the API after the defaults: keep the picks valid
  useEffect(() => {
    if (!plans.some((p) => p.code === a)) setA(plans[Math.max(0, bIdx - 1)]?.code);
    if (!plans.some((p) => p.code === b)) setB(plans[bIdx]?.code);
  }, [plans]); // eslint-disable-line react-hooks/exhaustive-deps
  const pair = [plans.find((p) => p.code === a), plans.find((p) => p.code === b)].filter(Boolean);
  if (pair.length < 2) return null;
  const groups = visibleGroups(pair, diffOnly, ai);
  const cols = 'grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3';
  return (
    <div>
      <div className={cn('sticky z-10 bg-ink py-3 border-b border-white/[0.1]', cols)} style={{ top }}>
        <PlanSelect plans={plans} value={a} onChange={setA} cycle={cycle} offerState={offerState} label="First plan" />
        <PlanSelect plans={plans} value={b} onChange={setB} cycle={cycle} offerState={offerState} label="Second plan" />
      </div>
      {groups.map((g) => (
        <section key={g.name} aria-label={g.name}>
          <h4 className="pt-6 pb-2 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-white/40">{g.name}</h4>
          {g.rows.map((r) => (
            <div key={r.label} className="py-3 border-t border-white/[0.06]">
              <div className="text-[13px] text-white/55">{r.label}</div>
              <div className={cn('mt-1.5 text-[14px] text-white font-medium tabular-nums', cols)}>
                {pair.map((p) => (
                  <div key={p.code} className="min-w-0">
                    <Mark value={(r.short || r.value)(p)} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </section>
      ))}
      {diffOnly && !groups.length && <p className="py-6 text-[13px] text-white/45">These two plans include the same features.</p>}
    </div>
  );
}

/** What takes credits, how many, and what takes none. */
function CreditsGuide({ ai }) {
  const rows = [
    ...(ai ? [
      ['An AI video with Lune Lite', `${ai.liteVideo} credits`, 'On every plan. With plan, titles, music and AI voice'],
      ['An AI video with Lune High', `${ai.video} credits`, 'On paid plans. It plans more carefully and checks every scene closely'],
      ['Another version of a video', `${ai.liteVersion} or ${ai.version} credits`, 'Shorter, another shape or another language'],
      ['A change with Lune Lite', '1 to 5 credits', `Everyday changes in the Studio, on every plan. Never more than ${ai.liteMax}`],
      ['A change with Lune High', '15 to 40 credits', `On paid plans. It follows the work, and it asks before it uses more than ${ai.asksAt}`],
    ] : []),
    ['Captions', `${CAPTION_CREDITS_PER_MINUTE} credits`, 'For each minute of video'],
    ['An AI voice', '1 credit', `For every ${VOICE_CHARS_PER_CREDIT} characters of text`],
    ['A photo cutout', `${CUTOUT_CREDITS} credits`, 'The background of a product or any photo removed'],
    ['Editing, effects, music, export', 'None', 'As much as you like, on every plan'],
  ];
  return (
    <section className="mt-16" aria-labelledby="credits-heading">
      <h3 id="credits-heading" className="text-[24px] sm:text-[28px] font-semibold tracking-[-0.02em] text-white">What credits are for</h3>
      <p className="mt-1 text-[14px] text-white/50">One balance for everything. Use it the way you like, and top it up on any paid plan.</p>
      <dl className="mt-6 grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map(([what, takes, note]) => (
          <div key={what} className="py-4 border-t border-white/[0.08]">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-[14px] text-white/85">{what}</dt>
              <dd className="shrink-0 text-[14px] font-semibold text-white tabular-nums">{takes}</dd>
            </div>
            <p className="mt-0.5 text-[12.5px] text-white/45">{note}</p>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function Pricing({ heading = true, compare = false }) {
  // live plans from the server; the shared defaults show until they arrive (or if the API is down)
  const [plans, setPlans] = useState(DEFAULT_PLANS);
  const [cycle, setCycle] = useState('monthly');
  const [showCompare, setShowCompare] = useState(compare);
  const [diffOnly, setDiffOnly] = useState(false);
  const offerState = useOffer();
  const ai = useSite()?.ai;
  const top = useNavOffset();
  const cards = plans.filter((p) => !CONTACT_PLANS.includes(p.code));
  const business = plans.find((p) => CONTACT_PLANS.includes(p.code));
  // the offer bar links to ?cycle=yearly so the discounted price is visible straight away
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('cycle') === 'yearly') setCycle('yearly');
  }, []);
  useEffect(() => {
    fetch('/api/plans')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.plans?.length && setPlans(d.plans))
      .catch(() => {});
  }, []);

  return (
    <section id="pricing" className={cn('max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 scroll-mt-20', heading ? 'py-24' : 'pb-24')}>
      {heading && (
        <div className="text-center max-w-2xl mx-auto mb-10">
          <div className="text-[13px] font-semibold text-brand-soft">Pricing</div>
          <h2 className="mt-2 text-[34px] sm:text-[44px] leading-[1.08] font-bold tracking-[-0.03em] text-white">Plans for every creator</h2>
          <p className="mt-3 text-[16px] text-white/55">Start free, no credit card needed. Prices in rupees, excluding 18% GST.</p>
        </div>
      )}

      <div className="flex justify-center mb-10">
        <CycleToggle cycle={cycle} setCycle={setCycle} />
      </div>

      <div className={cn('grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-7', cards.length >= 6 ? 'lg:grid-cols-3' : cards.length === 5 ? 'xl:grid-cols-5' : cards.length === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
        {cards.map((plan) => (
          <PlanCard key={plan.code} ai={ai} plan={plan} cycle={cycle} offerState={offerState} />
        ))}
      </div>
      {business && <BusinessSection plan={business} cycle={cycle} />}
      <p className="mt-6 text-center text-[12.5px] text-white/40">Pay with UPI, cards or netbanking via Razorpay. Every payment comes with a GST invoice.</p>

      <CreditsGuide ai={ai} />

      <div id="compare" className="mt-20 scroll-mt-24">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-2">
          <div>
            <h3 className="text-[24px] sm:text-[28px] font-semibold tracking-[-0.02em] text-white">Compare plans</h3>
            <p className="mt-1 text-[14px] text-white/50">Every feature, side by side.</p>
          </div>
          {showCompare && <DiffSwitch on={diffOnly} setOn={setDiffOnly} />}
        </div>
        {showCompare ? (
          <>
            <div className="hidden lg:block">
              <CompareTable ai={ai} plans={cards} cycle={cycle} offerState={offerState} diffOnly={diffOnly} top={top} />
            </div>
            <div className="lg:hidden">
              <CompareTwo ai={ai} plans={cards} cycle={cycle} offerState={offerState} diffOnly={diffOnly} top={top} />
            </div>
          </>
        ) : (
          <button
            onClick={() => setShowCompare(true)}
            className="mt-4 w-full h-12 rounded-xl border border-white/[0.09] bg-white/[0.02] text-[14px] font-medium text-white/80 hover:bg-white/[0.04] hover:text-white transition-colors"
          >
            Show full comparison
          </button>
        )}
      </div>
    </section>
  );
}
