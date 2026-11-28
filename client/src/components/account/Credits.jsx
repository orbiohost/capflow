'use client';

import Link from 'next/link';
import { ArrowUpRight, HardDrive, Sparkles, Zap } from 'lucide-react';
import { formatMb } from '@capflow/shared';
import { creditsOf, useAuth } from '@/components/AuthProvider';
import Counter from '@/components/reactbits/Counter';
import ShinyText from '@/components/reactbits/ShinyText';
import { cn } from '@/lib/cn';
import { useUpgrade } from '@/features/billing/UpgradeDialog';

const fmtMin = (m) => (m >= 100 ? Math.round(m) : Math.round(m * 10) / 10);

const tone = (c) => (c.blocked ? 'red' : c.low ? 'orange' : 'blue');
const BAR = { red: 'bg-ios-red', orange: 'bg-ios-orange', blue: 'bg-brand-gradient' };
const DOT = { red: 'bg-ios-red', orange: 'bg-ios-orange', blue: 'bg-ios-green' };

// Small ring that fills as minutes are used, like Apple's activity rings
export function UsageRing({ pct, color = '#FF6B35', size = 18, stroke = 2.5 }) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} className="-rotate-90 shrink-0" aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={circ}
        strokeDashoffset={circ * (1 - Math.min(pct, 100) / 100)}
        className="transition-[stroke-dashoffset] duration-700 ease-apple"
      />
    </svg>
  );
}

const RING = { red: '#FF453A', orange: '#FF9F0A', blue: '#FF6B35' };

// Minutes as odometer digits that roll when a transcription uses some up
function Rolling({ value, suffix, intro = true }) {
  return <Counter value={Number(fmtMin(value))} suffix={suffix} locale="en-IN" fontSize="inherit" fontWeight="inherit" intro={intro} duration={0.9} />;
}

// "42 min left" chip for the header
export function CreditsPill() {
  const { usage } = useAuth();
  const c = creditsOf(usage);
  if (!c) return null;
  const t = tone(c);

  return (
    <Link
      href="/usage"
      title={`${fmtMin(c.used)} of ${Math.round(c.limit)} minutes used`}
      className="hidden sm:flex items-center gap-2 h-8 pl-2 pr-3 rounded-full bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.07] text-[12.5px] font-medium text-white/85 transition-colors"
    >
      <UsageRing pct={c.pct} color={RING[t]} />
      <span className="tabular-nums">
        {c.trial?.expired ? 'Trial ended' : c.left <= 0 ? 'No minutes left' : <Rolling value={c.left} suffix=" min" intro={false} />}
      </span>
      {c.trial && !c.trial.expired && <span className="text-white/40">· {c.trial.daysLeft}d left</span>}
    </Link>
  );
}

// Just the ring, for the collapsed sidebar
export function CreditsRing() {
  const { usage } = useAuth();
  const c = creditsOf(usage);
  if (!c) return <div className="w-10 h-10 mx-auto rounded-[10px] bg-white/[0.04] animate-pulse" />;

  return (
    <Link
      href="/usage"
      aria-label={`${fmtMin(c.left)} minutes left`}
      className="w-10 h-10 mx-auto flex items-center justify-center rounded-[10px] hover:bg-white/[0.06] transition-colors"
    >
      <UsageRing pct={c.pct} color={RING[tone(c)]} size={22} stroke={3} />
    </Link>
  );
}

export function creditsLabel(usage) {
  const c = creditsOf(usage);
  return c ? `${fmtMin(c.left)} of ${Math.round(c.limit)} min left` : 'Minutes';
}

// Fuller card for the sidebar and the account menu: AI minutes and storage, plus upgrade
function Meter({ icon: Icon, label, value, pct, tone: t, hint }) {
  return (
    <div title={hint}>
      <div className="flex items-center justify-between gap-2 text-[11.5px]">
        <span className="flex items-center gap-1.5 text-white/60">
          <Icon className="w-3.5 h-3.5 text-white/45" strokeWidth={2.2} />
          {label}
        </span>
        <span className={cn('tabular-nums font-medium', t === 'red' ? 'text-ios-red' : t === 'orange' ? 'text-ios-orange' : 'text-white/85')}>{value}</span>
      </div>
      <div className="h-[5px] mt-1.5 rounded-full bg-white/[0.08] overflow-hidden">
        <div
          className={cn('h-full rounded-full transition-all duration-700 ease-apple', BAR[t])}
          style={{ width: `${Math.max(pct, pct > 0 ? 3 : 0)}%` }}
        />
      </div>
    </div>
  );
}

const MB = 1024 * 1024;

export function CreditsMeter({ showCta = true, className = '' }) {
  const { usage } = useAuth();
  const { openUpgrade } = useUpgrade();
  const c = creditsOf(usage);

  if (!c) return <div className={cn('h-[132px] rounded-2xl bg-white/[0.04] animate-pulse', className)} />;

  // minutes: the bar shows what's used, so it fills up like storage does
  const minuteTone = tone(c);
  const minuteHint = c.trial
    ? c.trial.expired
      ? 'Trial ended'
      : `${c.trial.daysLeft} day${c.trial.daysLeft === 1 ? '' : 's'} of trial left`
    : c.oneTime
      ? 'Free minutes are a one-time credit given at sign-up'
      : 'Minutes reset on the 1st of every month';
  const st = c.storage;
  const storageTone = !st ? 'blue' : c.storageFull ? 'red' : st.pct >= 80 ? 'orange' : 'blue';

  const needsMore = c.blocked || c.storageFull;
  const showUpgrade = showCta && (c.free || c.trial || c.blocked || c.low || storageTone !== 'blue');
  const cta = c.blocked ? 'Get more minutes' : c.storageFull ? 'Get more storage' : 'Upgrade plan';

  return (
    <div className={cn('rounded-2xl bg-white/[0.045] border border-white/[0.06] p-3.5', className)}>
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-white/90">
          <span className={cn('w-1.5 h-1.5 rounded-full', needsMore ? 'bg-ios-red' : DOT[minuteTone])} />
          {c.planName || 'Plan'}
          {c.free && <span className="text-white/35 font-medium">plan</span>}
        </span>
        <span className="flex items-center gap-1">
          {c.free ? (
            <button type="button" onClick={openUpgrade} className="text-[11px] font-medium text-white/45 hover:text-white transition-colors">
              See plans
            </button>
          ) : (
            <Link href="/billing" className="text-[11px] font-medium text-white/45 hover:text-white transition-colors">
              Manage
            </Link>
          )}
          <Link
            href="/usage"
            title="View usage"
            aria-label="View usage"
            className="group/usage -mr-1 p-1 rounded-md text-white/45 hover:text-white hover:bg-white/[0.08] transition-colors"
          >
            <ArrowUpRight className="w-3.5 h-3.5 transition-transform group-hover/usage:translate-x-px group-hover/usage:-translate-y-px" />
          </Link>
        </span>
      </div>

      <div className="mt-3 space-y-2.5">
        <Meter
          icon={Sparkles}
          label="AI minutes"
          value={c.trial?.expired ? 'Ended' : `${fmtMin(c.left)} / ${Math.round(c.limit)} min`}
          pct={c.pct}
          tone={minuteTone}
          hint={`${fmtMin(c.used)} of ${Math.round(c.limit)} minutes used. ${minuteHint}`}
        />
        {st && (
          <Meter
            icon={HardDrive}
            label="Storage"
            value={`${formatMb(st.used / MB)} / ${formatMb(st.limit / MB)}`}
            pct={st.pct}
            tone={storageTone}
            hint="Uploaded videos and synced Studio media"
          />
        )}
      </div>

      {showUpgrade && (
        <button
          type="button"
          onClick={openUpgrade}
          className="group mt-3.5 relative overflow-hidden flex items-center justify-center gap-1.5 h-9 w-full rounded-[11px] text-[12.5px] font-semibold text-white bg-brand-gradient shadow-brand hover:brightness-110 active:scale-[0.98] transition-all"
        >
          <Zap className="w-3.5 h-3.5 fill-white" />
          <ShinyText text={cta} color="rgba(255,255,255,0.88)" shineColor="#ffffff" speed={2.4} delay={2.5} />
          <ArrowUpRight className="w-3.5 h-3.5 opacity-80 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </button>
      )}
    </div>
  );
}
