'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatMb } from '@framity/shared';
import { Loader2 } from 'lucide-react';
import { accountApi, fmtDate, fmtDateTime } from '@/features/account/api';
import { useUpgrade } from '@/features/billing/UpgradeDialog';
import { cn } from '@/lib/cn';

const RANGES = [7, 30, 90];
const MB = 1024 * 1024;
const fmtCredits = (m) => {
  const n = Number(m) || 0;
  return n >= 100 ? Math.round(n).toLocaleString('en-IN') : (Math.round(n * 10) / 10).toString();
};
const inCredits = (m) => `${fmtCredits(m)} ${fmtCredits(m) === '1' ? 'credit' : 'credits'}`;

// "2026-11-26" is a local calendar day; new Date(str) would read it as UTC midnight
const localDay = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const dayLabel = (key, opts = { day: 'numeric', month: 'short' }) => localDay(key).toLocaleDateString('en-IN', opts);

// round the axis top up to 1, 2, 2.5 or 5 x a power of ten, so the gridlines land on readable numbers
function niceMax(v) {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * pow >= v);
  return step * pow;
}

function Meter({ label, used, limit, value, detail, warnAt = 80 }) {
  const pct = limit ? Math.min((used / limit) * 100, 100) : 100;
  const tone = pct >= 100 ? 'bg-ios-red' : pct >= warnAt ? 'bg-ios-orange' : 'bg-brand';
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-medium text-white/60">{label}</span>
        <span className="text-[12px] text-white/40 tabular-nums">{Math.round(pct)}%</span>
      </div>
      <div className="mt-2 text-[26px] leading-none font-semibold tracking-[-0.025em] text-white tabular-nums">{value}</div>
      <div className="mt-4 h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
        <div className={cn('h-full rounded-full transition-[width] duration-500', tone)} style={{ width: `${Math.max(pct, used > 0 ? 1 : 0)}%` }} />
      </div>
      <p className="mt-2.5 text-[12px] text-white/45">{detail}</p>
    </div>
  );
}

function DailyChart({ daily }) {
  const [hover, setHover] = useState(null);
  const peak = Math.max(...daily.map((d) => d.credits), 0);
  const top = niceMax(peak);
  const ticks = [top, top / 2, 0];
  const empty = peak === 0;
  const gap = daily.length > 45 ? 1 : 2; // 2px between bars, tighter when 90 have to fit
  const last = daily.length - 1;
  // a few date labels along the bottom: first, middle, today
  const labelAt = new Set([0, Math.floor(last / 2), last]);

  return (
    <div className="relative">
      <div className="flex">
        {/* y axis */}
        <div className="relative w-9 shrink-0 h-48 text-[11px] text-white/35 tabular-nums">
          {!empty &&
            ticks.map((t) => (
              <span key={t} className="absolute right-2 -translate-y-1/2" style={{ top: `${(1 - t / top) * 100}%` }}>
                {fmtCredits(t)}
              </span>
            ))}
        </div>

        <div className="relative flex-1 h-48">
          {/* gridlines */}
          {ticks.map((t) => (
            <div
              key={t}
              className={cn('absolute inset-x-0 border-t', t === 0 ? 'border-white/[0.14]' : 'border-dashed border-white/[0.06]')}
              style={{ top: `${(1 - t / top) * 100}%` }}
            />
          ))}

          <div className="absolute inset-0 flex items-end" style={{ gap }} onMouseLeave={() => setHover(null)}>
            {daily.map((d, i) => {
              const h = (d.credits / top) * 100;
              const on = hover === i;
              return (
                // the whole column is the hover target, not just the bar
                <div key={d.date} className="relative flex-1 h-full flex items-end cursor-default" onMouseEnter={() => setHover(i)}>
                  {on && <div className="absolute inset-0 bg-white/[0.04] rounded-sm" />}
                  {d.credits > 0 && (
                    <div
                      className={cn('relative w-full rounded-t-[4px] transition-colors', on ? 'bg-brand-soft' : 'bg-brand')}
                      style={{ height: `max(${h}%, 3px)` }}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {hover !== null && (
            <div
              className="pointer-events-none absolute -top-2 z-10 px-3 py-2 rounded-[10px] bg-[#1c1a1d] border border-white/[0.1] shadow-[0_8px_24px_rgba(0,0,0,0.5)] whitespace-nowrap"
              style={{
                left: `${((hover + 0.5) / daily.length) * 100}%`,
                transform: `translate(${hover < daily.length * 0.15 ? '-10%' : hover > daily.length * 0.85 ? '-90%' : '-50%'}, -100%)`,
              }}
            >
              <div className="text-[11.5px] text-white/50">{dayLabel(daily[hover].date, { weekday: 'short', day: 'numeric', month: 'short' })}</div>
              <div className="text-[13px] font-semibold text-white tabular-nums">{inCredits(daily[hover].credits)}</div>
            </div>
          )}

          {empty && (
            <div className="absolute inset-0 flex items-center justify-center text-[13px] text-white/40">No credits used in this period</div>
          )}
        </div>
      </div>

      {/* x axis */}
      <div className="ml-9 mt-2 relative h-4 text-[11px] text-white/35">
        {daily.map((d, i) =>
          labelAt.has(i) ? (
            <span
              key={d.date}
              className="absolute"
              style={{
                left: `${((i + 0.5) / daily.length) * 100}%`,
                transform: i === 0 ? 'translateX(-20%)' : i === last ? 'translateX(-80%)' : 'translateX(-50%)',
              }}
            >
              {i === last ? 'Today' : dayLabel(d.date)}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

// charges that are not captions (their kinds: server/api/src/lib/speech.js charge)
const USED_FOR = { voice: 'Text to voice', cutout: 'Photo cutout', 'ai-video': 'AI video', 'ai-plan': 'Another plan', 'ai-scene': 'A scene again', 'ai-change': 'Assistant' };

export default function UsagePage() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { openUpgrade } = useUpgrade();
  const router = useRouter();

  useEffect(() => {
    let live = true;
    setLoading(true);
    accountApi
      .usage(days)
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [days]);

  const totals = useMemo(() => {
    if (!data) return null;
    const total = data.daily.reduce((s, d) => s + d.credits, 0);
    const busiest = data.daily.reduce((b, d) => (d.credits > (b?.credits || 0) ? d : b), null);
    return { total, average: total / data.daily.length, busiest, count: data.eventCount ?? data.events.length };
  }, [data]);

  if (!data) {
    return (
      <div className="flex justify-center py-24">
        {error ? <p className="text-ios-red text-sm">{error}</p> : <Loader2 className="w-6 h-6 text-white/40 animate-spin" />}
      </div>
    );
  }

  const { usage, trial, plan, resetsAt, daily, events, oneTime, storage } = data;
  const period = trial ? 'trial' : oneTime ? 'free credit' : 'month';
  let allowance = `Resets on ${fmtDate(resetsAt)}. Unused credits don't carry over.`;
  if (trial) allowance = trial.expired ? 'Your trial has ended.' : `Trial ends ${fmtDate(trial.endsAt)} (${trial.daysLeft} day${trial.daysLeft === 1 ? '' : 's'} left).`;
  else if (oneTime) allowance = 'Free credits from sign-up. They don’t reset.';
  if (usage.topup > 0) allowance += ` Includes ${fmtCredits(usage.topup)} bought credits that never expire.`;
  // subscribers can top up without changing plan; everyone else needs a plan first
  const subscribed = plan.code !== 'free' && !trial;

  return (
    <div className="max-w-[1080px]">
      {/* header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.025em] text-white">Usage</h1>
          <p className="mt-1 text-[13.5px] text-white/45 max-w-xl">
            Captions, AI voices, AI videos and the Assistant use credits. Editing by hand, restyling and exporting don&apos;t use any.
          </p>
        </div>
        <button
          type="button"
          onClick={subscribed ? () => router.push('/billing#credits') : openUpgrade}
          className="shrink-0 h-9 px-4 rounded-[10px] text-[13px] font-semibold bg-white text-black hover:bg-white/90"
        >
          Get more credits
        </button>
      </div>

      {/* allowance */}
      <section className="rounded-[16px] border border-white/[0.08] bg-white/[0.02]">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-white/[0.06] text-[13px]">
          <span className="text-white/55">
            <span className="font-semibold text-white">{plan.name}</span>
            {' · '}
            {oneTime ? `${plan.creditsPerMonth} credits at sign-up` : `${plan.creditsPerMonth} credits per ${trial ? 'trial' : 'month'}`}
          </span>
          <Link href="/billing" className="text-white/55 hover:text-white">
            Manage plan
          </Link>
        </div>
        <div className="grid gap-8 sm:grid-cols-2 p-5 sm:p-6">
          <Meter
            label={`Credits this ${period}`}
            used={usage.used}
            limit={usage.limit}
            value={
              <>
                {fmtCredits(usage.remaining)} <span className="text-[14px] font-normal text-white/45">credits left</span>
              </>
            }
            detail={`${fmtCredits(usage.used)} of ${fmtCredits(usage.limit)} credits used. ${allowance}`}
          />
          {storage && (
            <Meter
              label="Storage"
              used={storage.used}
              limit={storage.limit}
              value={
                <>
                  {formatMb(storage.used / MB)} <span className="text-[14px] font-normal text-white/45">of {formatMb(storage.limit / MB)}</span>
                </>
              }
              detail={
                storage.used >= storage.limit
                  ? 'Storage is full. Delete old projects to upload new videos.'
                  : plan.retentionDays > 0
                    ? `Uploads and Studio media. Videos are kept for ${plan.retentionDays} days on ${plan.name}.`
                    : 'Your uploaded videos and Studio media count towards this.'
              }
            />
          )}
        </div>
      </section>

      {/* daily chart */}
      <section className="mt-6 rounded-[16px] border border-white/[0.08] bg-white/[0.02] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-[15px] font-semibold text-white">Credits used per day</h2>
            <p className="mt-0.5 text-[12.5px] text-white/45">Last {days} days, in your local time</p>
          </div>
          <div className="flex items-center gap-3">
            {loading && <Loader2 className="w-4 h-4 text-white/40 animate-spin" />}
            <div role="radiogroup" aria-label="Range" className="inline-flex p-[3px] rounded-[9px] bg-white/[0.05] border border-white/[0.07] text-[12px] font-medium">
              {RANGES.map((r) => (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={days === r}
                  onClick={() => setDays(r)}
                  className={cn('h-7 px-3 rounded-[6px] transition-colors', days === r ? 'bg-white/[0.13] text-white' : 'text-white/50 hover:text-white')}
                >
                  {r} days
                </button>
              ))}
            </div>
          </div>
        </div>

        <dl className="mt-5 mb-7 grid grid-cols-2 sm:grid-cols-4 gap-y-4 text-[12.5px]">
          {[
            ['Total', inCredits(totals.total)],
            ['Daily average', inCredits(totals.average)],
            ['Busiest day', totals.busiest ? `${dayLabel(totals.busiest.date)} · ${inCredits(totals.busiest.credits)}` : '—'],
            ['Times used', totals.count.toLocaleString('en-IN')],
          ].map(([k, v]) => (
            <div key={k} className="sm:border-l sm:border-white/[0.07] sm:pl-4 sm:first:border-l-0 sm:first:pl-0">
              <dt className="text-white/40">{k}</dt>
              <dd className="mt-1 text-[15px] font-semibold text-white tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>

        <div className={cn('transition-opacity', loading && 'opacity-50')}>
          <DailyChart daily={daily} />
        </div>
      </section>

      {/* activity */}
      <section className="mt-6 rounded-[16px] border border-white/[0.08] bg-white/[0.02] overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-white/[0.06]">
          <h2 className="text-[15px] font-semibold text-white">What used them</h2>
          <p className="mt-0.5 text-[12.5px] text-white/45">
            Every charge in the last {days} days{events.length >= 100 ? ', latest 100 shown' : ''}.
          </p>
        </div>
        {events.length ? (
          <div className="max-h-[420px] overflow-y-auto">
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-[#121113] text-[11.5px] text-white/40">
                <tr>
                  <th className="text-left font-medium px-5 sm:px-6 py-2.5">What</th>
                  <th className="text-left font-medium px-3 py-2.5 hidden sm:table-cell">Date</th>
                  <th className="text-right font-medium px-5 sm:px-6 py-2.5">Credits</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {events.map((e) => (
                  <tr key={e.id} className="hover:bg-white/[0.02]">
                    <td className="px-5 sm:px-6 py-3 max-w-0 w-full">
                      {e.projectId ? (
                        <Link href={`/studio/open/${e.projectId}`} className="block truncate text-white/85 hover:text-white">
                          {e.projectTitle || 'Untitled project'}
                        </Link>
                      ) : (
                        <span className="block truncate text-white/50">{USED_FOR[e.kind] ? `${USED_FOR[e.kind]}${e.model ? ` (${e.model === 'high' ? 'Lune High' : 'Lune Lite'})` : ''}${e.projectTitle ? `: ${e.projectTitle}` : ''}` : e.projectTitle || 'Deleted project'}</span>
                      )}
                      <span className="sm:hidden text-[11.5px] text-white/40">{fmtDateTime(e.createdAt)}</span>
                    </td>
                    <td className="px-3 py-3 text-white/50 whitespace-nowrap hidden sm:table-cell">{fmtDateTime(e.createdAt)}</td>
                    <td className="px-5 sm:px-6 py-3 text-right font-medium text-white tabular-nums whitespace-nowrap">{fmtCredits(e.credits)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-6 py-10 text-center text-[13px] text-white/40">No credits used in the last {days} days.</p>
        )}
      </section>
    </div>
  );
}
