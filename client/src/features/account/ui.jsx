// Building blocks shared by the signed-in pages (usage, billing, settings).
// Apple-ish: large titles, inset grouped cards, hairline separators, one accent colour.
'use client';

import Counter from '@/components/reactbits/Counter';
import SpotlightCard from '@/components/reactbits/SpotlightCard';
import { cn } from '@/lib/cn';

export function PageHeader({ title, description, actions }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
      <div>
        <h1 className="text-[30px] sm:text-[34px] leading-tight font-bold tracking-[-0.025em] text-white">{title}</h1>
        {description && <p className="text-white/50 text-[15px] mt-1 max-w-2xl">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function Card({ title, description, children, footer, className = '', tone, padded = true }) {
  return (
    <section className={cn('glass-tile rounded-[20px]', tone === 'danger' && 'border-ios-red/25', className)}>
      {(title || description) && (
        <div className="px-6 pt-5">
          {title && <h2 className={cn('text-[17px] font-semibold tracking-[-0.01em]', tone === 'danger' ? 'text-ios-red' : 'text-white')}>{title}</h2>}
          {description && <p className="text-[13px] text-white/50 mt-0.5">{description}</p>}
        </div>
      )}
      <div className={padded ? 'p-6' : ''}>{children}</div>
      {footer && <div className="px-6 py-3.5 border-t border-white/[0.06] flex items-center justify-end gap-3">{footer}</div>}
    </section>
  );
}

const ACCENTS = {
  blue: 'bg-brand-gradient',
  teal: 'bg-brand-pink',
  purple: 'bg-brand-amber',
  green: 'bg-ios-green',
  orange: 'bg-ios-orange',
  red: 'bg-ios-red',
};

// Spotlight card surface: transparent so the glass-tile material shows through,
// with React Bits only adding the soft light that follows the pointer.
const SPOTLIGHT_GLASS = {
  '--spotlight-card-surface': 'transparent',
  '--spotlight-card-border': 'transparent',
  '--spotlight-card-shadow': 'none',
};

// `plain` skips the glass material, for cards that paint their own surface (the .glass-tile
// background is declared after Tailwind's utilities, so a bg-* class can't override it)
export function GlassSpotlight({ className, children, color = '#ffffff', intensity = 0.09, plain = false, surface, ...rest }) {
  return (
    <SpotlightCard
      className={cn(!plain && 'glass-tile', 'rounded-[20px] p-5', className)}
      // SpotlightCard paints its background from this variable, so a solid surface goes here, not in a bg-* class
      style={surface ? { ...SPOTLIGHT_GLASS, '--spotlight-card-surface': surface } : SPOTLIGHT_GLASS}
      spotlightColor={color}
      intensity={intensity}
      spotlightSize={220}
      borderGlow={0.55}
      proximity={60}
      {...rest}
    >
      {children}
    </SpotlightCard>
  );
}

// `count` (a number) rolls like an odometer when it changes; `value` is shown as is
export function Stat({ label, value, count, decimals, hint, icon: Icon, accent = 'blue', className }) {
  return (
    <GlassSpotlight className={className}>
      <div className="flex items-center gap-2">
        {Icon && (
          <span className={cn('w-6 h-6 rounded-[7px] flex items-center justify-center', ACCENTS[accent] || ACCENTS.blue)}>
            <Icon className="w-3.5 h-3.5 text-white" strokeWidth={2.4} />
          </span>
        )}
        <span className="text-[13px] font-medium text-white/55">{label}</span>
      </div>
      <div className="mt-3 text-[26px] leading-none font-semibold tracking-[-0.02em] text-white tabular-nums truncate">
        {typeof count === 'number' && Number.isFinite(count) ? (
          <Counter value={count} decimals={decimals} locale="en-IN" fontSize="inherit" fontWeight="inherit" />
        ) : (
          value
        )}
      </div>
      {hint && <div className="mt-1.5 text-[12px] text-white/40 truncate">{hint}</div>}
    </GlassSpotlight>
  );
}

export const inputClass =
  'w-full h-10 px-3 rounded-[10px] bg-white/[0.06] border border-white/[0.08] text-[14px] text-white placeholder-white/30 ' +
  'transition-colors focus:outline-none focus:bg-white/[0.08] focus:border-brand/70 focus:ring-4 focus:ring-brand/15 disabled:opacity-50';

export function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="block text-[13px] font-medium text-white/70 mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-[12px] text-white/40 mt-1.5">{hint}</span>}
    </label>
  );
}

const STATUS = {
  paid: 'bg-ios-green/15 text-ios-green',
  refunded: 'bg-white/10 text-white/60',
  unpaid: 'bg-ios-orange/15 text-ios-orange',
};

export function StatusBadge({ status }) {
  return (
    <span className={cn('inline-flex items-center h-[22px] px-2 rounded-full text-[11px] font-semibold capitalize', STATUS[status] || STATUS.unpaid)}>
      {status}
    </span>
  );
}

export function ErrorNote({ children }) {
  if (!children) return null;
  return <div className="px-3.5 py-2.5 rounded-xl bg-ios-red/10 border border-ios-red/25 text-[13px] text-[#FF6961]">{children}</div>;
}

export function Segmented({ options, value, onChange }) {
  return (
    <div className="inline-flex p-0.5 rounded-[10px] bg-white/[0.07] border border-white/[0.05]">
      {options.map((o) => {
        const v = typeof o === 'object' ? o.value : o;
        const label = typeof o === 'object' ? o.label : o;
        return (
          <button
            key={v}
            onClick={() => onChange(v)}
            className={cn(
              'h-7 px-3.5 rounded-lg text-[12.5px] font-medium transition-all duration-200 ease-apple',
              value === v ? 'bg-white/[0.16] text-white shadow-[0_1px_3px_rgba(0,0,0,0.35)]' : 'text-white/55 hover:text-white',
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
