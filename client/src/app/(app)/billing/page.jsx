'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, CheckCircle2, ChevronRight, Download, Loader2, Minus, Pencil, ShieldCheck, Zap } from 'lucide-react';
import { creditsWorth, formatMb, hasLuneHigh, GST_STATES, isValidGstin, planWorth, stateName, worthInWords } from '@framity/shared';
import { billingApi, invoicePdfUrl } from '@/features/billing/api';
import { PaymentsOffNote } from '@/features/billing/PaymentsOffNote';
import { useCheckout } from '@/features/billing/useCheckout';
import { cn } from '@/lib/cn';
import { useSite } from '@/lib/site';

const inr = (n, d = 0) => `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: 2 })}`;
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const MB = 1024 * 1024;
const RES = { '720p': '720p HD', '1080p': '1080p Full HD', original: 'Up to 4K' };

const inputClass =
  'w-full h-10 px-3 rounded-[10px] bg-white/[0.05] border border-white/[0.08] text-white placeholder-white/30 text-[13.5px] focus:outline-none focus:border-white/25 focus:bg-white/[0.07] transition-colors';

// --- current plan --------------------------------------------------------------------

function MiniMeter({ label, used, total, pct }) {
  const tone = pct >= 100 ? 'bg-ios-red' : pct >= 80 ? 'bg-ios-orange' : 'bg-white/70';
  return (
    <div className="min-w-[150px] flex-1 sm:flex-none sm:w-44">
      <div className="flex items-baseline justify-between gap-2 text-[12px]">
        <span className="text-white/45">{label}</span>
        <span className="text-white/85 tabular-nums">
          {used} <span className="text-white/35">/ {total}</span>
        </span>
      </div>
      <div className="h-1 mt-1.5 rounded-full bg-white/[0.08] overflow-hidden">
        <div className={cn('h-full rounded-full', tone)} style={{ width: `${Math.max(Math.min(pct, 100), pct > 0 ? 2 : 0)}%` }} />
      </div>
    </div>
  );
}

function CurrentPlan({ data }) {
  const { plan, usage, storage, trial } = data;
  const creditsPct = usage.limit ? (usage.used / usage.limit) * 100 : 100;
  const left = Math.max(usage.limit - usage.used, 0);
  const note = trial
    ? trial.expired
      ? 'Trial ended'
      : `Trial · ${trial.daysLeft} day${trial.daysLeft === 1 ? '' : 's'} left`
    : usage.oneTime
      ? 'Free credits from sign-up'
      : plan.expiresAt
        ? !plan.onSale
          ? `Not sold any more · yours until ${fmtDate(plan.expiresAt)}`
          : `${plan.cycle === 'yearly' ? 'Yearly' : 'Monthly'} · renews ${fmtDate(plan.expiresAt)}`
        : 'Credits reset on the 1st';

  return (
    <section className="flex flex-wrap items-center gap-x-10 gap-y-4 py-5 border-y border-white/[0.07]">
      <div className="mr-auto">
        <div className="text-[12px] text-white/45">Current plan</div>
        <div className="flex items-baseline gap-2.5 mt-0.5">
          <span className="text-[20px] font-semibold tracking-[-0.02em] text-white">{plan.name}</span>
          <span className="text-[12.5px] text-white/45">{note}</span>
        </div>
      </div>
      <div>
        <MiniMeter
          label="Credits left"
          used={fmtCredits(left)}
          total={fmtCredits(usage.limit)}
          pct={creditsPct}
        />
        {usage.topup > 0 && <div className="mt-1 text-[11px] text-white/40 tabular-nums">incl. {fmtCredits(usage.topup)} bought · never expire</div>}
      </div>
      {storage && <MiniMeter label="Storage used" used={formatMb(storage.used / MB)} total={formatMb(storage.limit / MB)} pct={storage.limit ? (storage.used / storage.limit) * 100 : 100} />}
    </section>
  );
}

const fmtCredits = (n) => Math.floor(n + 1e-6).toLocaleString('en-IN');

// --- extra credits --------------------------------------------------------------------

/** One-time credit packs on top of a paid plan. Shown to everyone, buyable by subscribers. */
function CreditPacks({ packs, canBuy, gst, payments, busy, onBuy }) {
  const ai = useSite()?.ai;
  if (!packs?.length) return null;
  const perCredit = (p) => p.price / p.credits;
  return (
    <section id="credits" className="mt-9 scroll-mt-6">
      <div className="mb-3">
        <h2 className="text-[17px] font-semibold text-white flex items-center gap-2">
          <Zap className="w-4 h-4 text-brand-soft" /> Need more credits?
        </h2>
        <p className="text-[12.5px] text-white/45 mt-0.5">
          {canBuy
            ? 'Top up your plan with extra credits. They never expire and are used only after your monthly credits run out.'
            : 'Extra credits are available with any paid plan. Choose a plan below first.'}
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {packs.map((p) => {
          const disabled = !canBuy || !payments.enabled || !!busy;
          return (
            <div
              key={p.code}
              className={cn(
                'rounded-[16px] border p-4 flex flex-col',
                p.isFeatured ? 'border-brand/40 bg-brand/[0.06]' : 'border-white/[0.08] bg-white/[0.025]',
                !canBuy && 'opacity-60',
              )}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[20px] font-semibold tracking-[-0.02em] text-white tabular-nums">
                  {p.credits} <span className="text-[13px] font-normal text-white/50">credits</span>
                </span>
                {p.isFeatured && <span className="text-[10.5px] font-semibold text-brand-soft">Popular</span>}
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="text-[15px] font-semibold text-white tabular-nums">{inr(p.price)}</span>
                <span className="text-[11.5px] text-white/40 tabular-nums">{inr(perCredit(p) * 100)} per 100</span>
              </div>
              <div className="mt-1 text-[12px] leading-snug text-white/55">{worthInWords(creditsWorth(p.credits, ai))}</div>
              <div className="text-[11px] text-white/35 tabular-nums">{gst ? `${inr(p.price * (1 + gst / 100), 2)} incl. GST · one-time` : 'One-time'}</div>
              <button
                type="button"
                onClick={() => onBuy(p)}
                disabled={disabled}
                title={!canBuy ? 'Available with any paid plan' : !payments.enabled ? 'Online payments are temporarily unavailable' : undefined}
                className={cn(buyBtn(p.isFeatured, disabled), 'mt-3')}
              >
                {busy === p.code && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Buy {p.credits} credits
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// --- plan comparison ------------------------------------------------------------------

const yes = <Check className="w-4 h-4 text-white/85" strokeWidth={2.4} aria-label="Included" />;
const no = <Minus className="w-4 h-4 text-white/20" aria-label="Not included" />;

// [table label, short label for the phone cards, value]
const rowsOf = (ai) => [
  ['Credits', 'Credits', (p) => `${p.creditsPerMonth.toLocaleString('en-IN')} / month`],
  // the same credits, spent on one thing or the other
  ['for captions', 'for captions', (p) => `up to ${planWorth(p, ai).captionMinutes} min`],
  ...(ai ? [['or small AI changes', 'or AI changes', (p) => `up to ${planWorth(p, ai).liteChanges}`], ['or AI videos', 'or AI videos', (p) => `up to ${planWorth(p, ai).videos}`]] : []),
  ['AI models', 'AI models', (p) => (hasLuneHigh(p) ? 'Lune Lite and High' : 'Lune Lite')],
  ['Storage', 'Storage', (p) => formatMb(p.storageMb)],
  ['Export quality', 'Export', (p) => RES[p.maxResolution] || p.maxResolution],
  ['No watermark', 'No watermark', (p) => (p.watermark ? no : yes)],
  ['Transparent & green screen', 'Transparent', (p) => (p.transparentExport ? yes : no)],
  ['Videos kept', 'Videos kept', (p) => (p.retentionDays ? `${p.retentionDays} days` : 'Until deleted')],
];

// what a plan's button says and whether it can be pressed
function buyState(p, { cycle, current, payments, activePaid, busy }) {
  const price = cycle === 'yearly' ? p.priceYearly : p.priceMonthly;
  const isCurrent = p.code === current.code;
  const locked = activePaid && !isCurrent; // switching mid-cycle goes through support
  return {
    price,
    isCurrent,
    disabled: !payments.enabled || !!busy || locked || !price,
    label: isCurrent ? 'Renew' : locked ? 'After current plan' : `Choose ${p.name}`,
    title: !payments.enabled ? 'Online payments are temporarily unavailable' : locked ? 'Available when your current plan ends' : undefined,
  };
}

const buyBtn = (featured, disabled) =>
  cn(
    'w-full h-9 rounded-[10px] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.98]',
    'disabled:cursor-not-allowed disabled:active:scale-100',
    featured && !disabled
      ? 'bg-brand-gradient text-white shadow-brand hover:brightness-110'
      : 'bg-white/[0.06] border border-white/[0.1] text-white/90 hover:bg-white/[0.11] disabled:bg-transparent disabled:text-white/35 disabled:border-white/[0.07]',
  );

/** Phones: one compact card per plan instead of a table that would need sideways scrolling. */
function PlanCards({ plans, cycle, gst, onBuy, ...ctx }) {
  const ROWS = rowsOf(useSite()?.ai);
  return (
    <div className="space-y-3">
      {plans.map((p) => {
        const b = buyState(p, { cycle, ...ctx });
        return (
          <div
            key={p.code}
            className={cn(
              'rounded-[16px] border p-4',
              p.isFeatured ? 'border-brand/40 bg-brand/[0.06]' : 'border-white/[0.08] bg-white/[0.025]',
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[15px] font-semibold text-white">{p.name}</span>
                  {b.isCurrent && <span className="text-[10.5px] font-semibold text-ios-green">Current</span>}
                  {!b.isCurrent && p.isFeatured && <span className="text-[10.5px] font-semibold text-brand-soft">Popular</span>}
                </div>
                <div className="text-[12px] text-white/40 truncate">{p.category}</div>
              </div>
              <div className="text-right shrink-0">
                <span className="text-[20px] font-semibold tracking-[-0.02em] text-white tabular-nums">{inr(b.price)}</span>
                <span className="text-[12px] text-white/40">/{cycle === 'yearly' ? 'yr' : 'mo'}</span>
                {gst ? <div className="text-[11px] text-white/35 tabular-nums">{inr(b.price * (1 + gst / 100), 2)} incl. GST</div> : null}
              </div>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12.5px]">
              {ROWS.map(([label, short, value]) => (
                <div key={label} className="flex items-center justify-between gap-2 min-w-0">
                  <dt className="text-white/45 truncate">{short}</dt>
                  <dd className="text-white/85 shrink-0">{value(p)}</dd>
                </div>
              ))}
            </dl>
            <button type="button" onClick={() => onBuy(p)} disabled={b.disabled} title={b.title} className={cn(buyBtn(p.isFeatured, b.disabled), 'mt-4')}>
              {ctx.busy === p.code && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {b.label}
            </button>
          </div>
        );
      })}
    </div>
  );
}

function PlanTable({ plans, cycle, gst, current, payments, activePaid, busy, onBuy }) {
  const ROWS = rowsOf(useSite()?.ai);
  const col = (p) => cn('px-4 align-top', p.isFeatured && 'bg-brand/[0.06]');

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[700px] table-fixed border-separate border-spacing-0 text-[13.5px]">
        <thead>
          <tr>
            <th className="w-[170px] lg:w-[190px]" />
            {plans.map((p) => {
              const { price, isCurrent, disabled, label, title } = buyState(p, { cycle, current, payments, activePaid, busy });
              return (
                <th
                  key={p.code}
                  scope="col"
                  className={cn(col(p), 'pt-5 pb-5 text-left font-normal rounded-t-[18px]', p.isFeatured && 'shadow-[inset_0_1.5px_0_rgb(var(--brand)/0.7)]')}
                >
                  <div className="flex items-center gap-2 h-5">
                    <span className="text-[15px] font-semibold text-white">{p.name}</span>
                    {isCurrent && <span className="text-[10.5px] font-semibold text-ios-green">Current</span>}
                    {!isCurrent && p.isFeatured && <span className="text-[10.5px] font-semibold text-brand-soft">Popular</span>}
                  </div>
                  <div className="text-[12px] text-white/40 mt-0.5 truncate">{p.category || ' '}</div>
                  <div className="mt-4 flex items-baseline gap-1">
                    <span className="text-[28px] font-semibold tracking-[-0.03em] text-white tabular-nums">{inr(price)}</span>
                    <span className="text-[12.5px] text-white/40">/{cycle === 'yearly' ? 'yr' : 'mo'}</span>
                  </div>
                  <div className="text-[11.5px] text-white/35 tabular-nums">{gst ? `${inr(price * (1 + gst / 100), 2)} incl. ${gst}% GST` : 'No GST'}</div>
                  <button
                    type="button"
                    onClick={() => onBuy(p)}
                    disabled={disabled}
                    title={title}
                    className={cn(buyBtn(p.isFeatured, disabled), 'mt-4')}
                  >
                    {busy === p.code && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {label}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([label, , value], i) => (
            <tr key={label} className="group/row">
              <th
                scope="row"
                className="py-3 pr-4 text-left font-normal text-white/55 border-t border-white/[0.06]"
              >
                {label}
              </th>
              {plans.map((p) => (
                <td
                  key={p.code}
                  className={cn(col(p), 'py-3 text-white/85 tabular-nums border-t border-white/[0.06]', i === ROWS.length - 1 && 'rounded-b-[18px]')}
                >
                  {value(p)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// --- billing details -----------------------------------------------------------------

function Details({ details, editing, setEditing, onSaved }) {
  const [form, setForm] = useState({
    billingName: details.billingName || '',
    billingGstin: details.billingGstin || '',
    billingState: details.billingState || '',
    billingAddress: details.billingAddress || '',
    phone: details.phone || '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const res = await billingApi.saveDetails(form);
      onSaved(res.details);
      setEditing(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const filled = details.billingName || details.billingState || details.billingGstin;

  return (
    <section id="billing-details" className="scroll-mt-6">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-[15px] font-semibold text-white">Billing details</h2>
        {!editing && (
          <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-white/55 hover:text-white">
            <Pencil className="w-3.5 h-3.5" /> {filled ? 'Edit' : 'Add'}
          </button>
        )}
      </div>

      {!editing ? (
        filled ? (
          <dl className="grid grid-cols-[110px_1fr] gap-y-2 text-[13px]">
            <dt className="text-white/45">Name</dt>
            <dd className="text-white/85 truncate">{details.billingName || '—'}</dd>
            <dt className="text-white/45">State</dt>
            <dd className="text-white/85">{stateName(details.billingState) || '—'}</dd>
            <dt className="text-white/45">GSTIN</dt>
            <dd className="text-white/85 font-mono text-[12.5px]">{details.billingGstin || '—'}</dd>
            {details.phone && (
              <>
                <dt className="text-white/45">Phone</dt>
                <dd className="text-white/85">{details.phone}</dd>
              </>
            )}
          </dl>
        ) : (
          <p className="text-[13px] text-white/45 leading-relaxed">
            Add your state before paying: it decides the GST on your invoice. A GSTIN lets your business claim input tax credit.
          </p>
        )
      ) : (
        <form onSubmit={save} className="space-y-3">
          {error && <div className="p-2.5 rounded-[10px] bg-ios-red/10 border border-ios-red/25 text-ios-red text-[12.5px]">{error}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input className={inputClass} placeholder="Name or company" value={form.billingName} onChange={set('billingName')} aria-label="Name or company" />
            <select className={inputClass} value={form.billingState} onChange={set('billingState')} required aria-label="State">
              <option value="">State *</option>
              {GST_STATES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.name}
                </option>
              ))}
            </select>
            <div>
              <input
                className={cn(inputClass, form.billingGstin && 'font-mono')}
                placeholder="GSTIN (optional)"
                aria-label="GSTIN"
                value={form.billingGstin}
                maxLength={15}
                onChange={(e) => setForm((f) => ({ ...f, billingGstin: e.target.value.toUpperCase() }))}
              />
              {form.billingGstin && !isValidGstin(form.billingGstin) && <span className="text-[11px] text-ios-orange">Not a valid GSTIN</span>}
            </div>
            <input className={inputClass} placeholder="Phone" value={form.phone} onChange={set('phone')} aria-label="Phone" />
            <textarea
              className={cn(inputClass, 'sm:col-span-2 h-auto min-h-[64px] py-2')}
              placeholder="Address"
              aria-label="Address"
              value={form.billingAddress}
              onChange={set('billingAddress')}
            />
          </div>
          <div className="flex items-center gap-2 pt-1">
            <button type="submit" disabled={saving} className="h-9 px-4 rounded-[10px] text-[13px] font-semibold bg-white text-black hover:bg-white/90 disabled:opacity-50">
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button type="button" onClick={() => setEditing(false)} className="h-9 px-3 rounded-[10px] text-[13px] font-medium text-white/60 hover:text-white">
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

// --- invoices --------------------------------------------------------------------------

function Invoices({ invoices }) {
  return (
    <section>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-[15px] font-semibold text-white">Invoices</h2>
        {invoices.length > 0 && (
          <Link href="/billing/invoices" className="inline-flex items-center gap-0.5 text-[12.5px] font-medium text-white/55 hover:text-white">
            All invoices <ChevronRight className="w-3.5 h-3.5" />
          </Link>
        )}
      </div>
      {invoices.length ? (
        <ul className="divide-y divide-white/[0.06] -my-1">
          {invoices.slice(0, 5).map((inv) => (
            <li key={inv.id} className="flex items-center gap-3 py-2.5 text-[13px]">
              <Link href={`/billing/invoices/${inv.id}`} className="min-w-0 flex-1 group">
                <span className="block text-white/85 group-hover:text-white truncate">
                  {inv.planName || 'Service'} <span className="text-white/35">· {fmtDate(inv.issuedAt)}</span>
                </span>
                <span className="block font-mono text-[11px] text-white/35">{inv.number}</span>
              </Link>
              <span className={cn('text-[11.5px] capitalize', inv.status === 'paid' ? 'text-ios-green' : 'text-ios-orange')}>{inv.status}</span>
              <span className="w-20 text-right tabular-nums text-white/85">{inr(inv.total, 2)}</span>
              <a href={invoicePdfUrl(inv.id)} download title="Download PDF" aria-label={`Download ${inv.number}`} className="p-1.5 -mr-1.5 rounded-md text-white/40 hover:text-white hover:bg-white/[0.07]">
                <Download className="w-4 h-4" />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-white/45">No invoices yet. Every payment comes with a GST invoice you can download here.</p>
      )}
    </section>
  );
}

// --- page --------------------------------------------------------------------------------

export default function BillingPage() {
  const [data, setData] = useState(null);
  const [plans, setPlans] = useState([]);
  const [cycle, setCycle] = useState('monthly');
  const { buy: checkout, buyCredits: checkoutCredits, busy, sheet } = useCheckout(); // same checkout as the upgrade dialog
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(null);
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    const [summary, list] = await Promise.all([billingApi.summary(), billingApi.plans()]);
    setData(summary);
    setPlans(list.plans.filter((p) => p.priceMonthly > 0));
  }, []);

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  // /billing#credits (from the Usage page) lands on the credit packs once the page has loaded
  const loaded = !!data;
  useEffect(() => {
    if (loaded && window.location.hash === '#credits') document.getElementById('credits')?.scrollIntoView({ behavior: 'smooth' });
  }, [loaded]);

  // runs a checkout once the customer's state (which decides the GST) is filled in
  const pay = async (start) => {
    setError('');
    setSuccess(null);
    if (!data.details.billingState) {
      setError('Add your state in Billing details first. It decides the GST on your invoice.');
      setEditing(true);
      document.getElementById('billing-details')?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    try {
      const result = await start();
      if (result) {
        setSuccess(result);
        await load();
      }
    } catch (e) {
      setError(e.message);
    }
  };
  const buy = (plan) => pay(() => checkout(plan, cycle));
  const buyPack = (pack) => pay(() => checkoutCredits(pack));

  if (!data) {
    return (
      <div className="flex justify-center py-24">
        {error ? <p className="text-ios-red text-sm">{error}</p> : <Loader2 className="w-7 h-7 text-brand-soft animate-spin" />}
      </div>
    );
  }

  const current = data.plan;
  const activePaid = current.code !== 'free' && current.expiresAt && new Date(current.expiresAt) > new Date();
  const gst = data.payments.gstRate;

  return (
    <div className="max-w-[1120px]">
      <h1 className="text-[26px] font-bold tracking-[-0.025em] text-white">Plan & billing</h1>

      <div className="mt-5">
        <CurrentPlan data={data} />
      </div>

      {success && (
        <div className="mt-5 px-4 py-3 rounded-[12px] bg-ios-green/10 border border-ios-green/25 text-ios-green text-[13px] flex flex-wrap items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          {success.kind === 'credits'
            ? `Payment received. ${success.credits} credits were added to your balance.`
            : `Payment received. You're on ${success.plan} now.`}
          <Link href={`/billing/invoices/${success.invoice.id}`} className="underline font-semibold">
            View invoice {success.invoice.number}
          </Link>
        </div>
      )}
      {error && <div className="mt-5 px-4 py-3 rounded-[12px] bg-ios-red/10 border border-ios-red/25 text-ios-red text-[13px]">{error}</div>}

      {data.creditPacks && (
        <CreditPacks
          packs={data.creditPacks.packs}
          canBuy={data.creditPacks.canBuy}
          gst={gst}
          payments={data.payments}
          busy={busy}
          onBuy={buyPack}
        />
      )}

      <section className="mt-9">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-2">
          <div>
            <h2 className="text-[17px] font-semibold text-white">{activePaid ? 'Renew or compare plans' : 'Compare plans'}</h2>
            <p className="text-[12.5px] text-white/45 mt-0.5">Prices exclude GST. Cancel anytime: a plan simply doesn&apos;t renew.</p>
          </div>
          <div role="radiogroup" aria-label="Billing cycle" className="inline-flex p-[3px] rounded-[11px] bg-white/[0.05] border border-white/[0.07] text-[12.5px] font-medium">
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
                className={cn(
                  'h-7 px-3 rounded-[8px] transition-all',
                  cycle === c ? 'bg-white/[0.14] text-white shadow-[0_1px_3px_rgba(0,0,0,0.35)]' : 'text-white/55 hover:text-white',
                )}
              >
                {label}
                {c === 'yearly' && <span className="ml-1.5 text-[11px] text-ios-green">2 months free</span>}
              </button>
            ))}
          </div>
        </div>

        <PaymentsOffNote payments={data.payments} className="mb-1 mt-3" />

        <div className="mt-4 hidden md:block">
          <PlanTable plans={plans} cycle={cycle} gst={gst} current={current} payments={data.payments} activePaid={activePaid} busy={busy} onBuy={buy} />
        </div>
        <div className="mt-4 md:hidden">
          <PlanCards plans={plans} cycle={cycle} gst={gst} current={current} payments={data.payments} activePaid={activePaid} busy={busy} onBuy={buy} />
        </div>

        <p className="mt-4 flex items-center gap-1.5 text-[12px] text-white/35">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" /> Secure payments by Razorpay: UPI, cards, netbanking and wallets. Renewing adds time to your
          current period.
        </p>
      </section>

      <div className="mt-10 pt-8 border-t border-white/[0.07] grid grid-cols-1 lg:grid-cols-2 gap-x-14 gap-y-10">
        <Details
          details={data.details}
          editing={editing}
          setEditing={setEditing}
          onSaved={(details) => setData((d) => ({ ...d, details }))}
        />
        <Invoices invoices={data.invoices} />
      </div>
      {sheet}
    </div>
  );
}
