'use client';

import React from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { cn } from '@/lib/cn';

// Small building blocks shared by the admin pages. Same look as the creator app (AppShell):
// warm near-black, white at low opacity for structure, the brand coral only where it means something.

/** bar: on phones and tablets the actions stay at the bottom of the screen, for long pages with a Save button. */
export function PageHeader({ title, subtitle, actions, bar = false }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-5 sm:mb-7">
      <div className="min-w-0">
        <h1 className="text-[24px] sm:text-[26px] leading-tight font-bold tracking-[-0.025em] text-white">{title}</h1>
        {subtitle && <p className="text-white/50 text-[13.5px] mt-1.5 max-w-2xl">{subtitle}</p>}
      </div>
      {actions && (
        <div
          className={cn(
            'flex flex-wrap items-center gap-2 shrink-0',
            bar &&
              'max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-30 max-lg:px-4 max-lg:pt-3 max-lg:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-lg:bg-[rgba(18,15,14,0.92)] max-lg:backdrop-blur-xl max-lg:border-t max-lg:border-white/[0.09] max-lg:[&>button]:flex-1',
          )}
        >
          {actions}
        </div>
      )}
    </div>
  );
}

export function Card({ title, description, actions, className = '', children }) {
  return (
    <section className={cn('rounded-[18px] bg-white/[0.03] border border-white/[0.07]', className)}>
      {(title || actions) && (
        <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3.5 border-b border-white/[0.06]">
          <div className="min-w-0">
            <h2 className="text-[14px] font-semibold text-white">{title}</h2>
            {description && <p className="text-[12.5px] text-white/45 mt-0.5">{description}</p>}
          </div>
          {actions && <div className="shrink-0 flex items-center gap-2 max-lg:[&>a]:py-2.5 max-lg:[&>a]:-my-2.5">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

const TONES = {
  brand: 'bg-brand/[0.14] text-brand-soft',
  indigo: 'bg-brand/[0.14] text-brand-soft', // older pages pass tone="indigo"
  cyan: 'bg-[rgba(90,180,255,0.13)] text-[#8cc8ff]', // literal blue: the theme maps sky / cyan to brand colours
  emerald: 'bg-emerald-400/[0.12] text-emerald-300',
  amber: 'bg-amber-400/[0.13] text-amber-300',
  rose: 'bg-rose-400/[0.13] text-rose-300',
  slate: 'bg-white/[0.07] text-white/70',
};

export function Stat({ label, value, hint, icon: Icon, tone = 'brand' }) {
  return (
    <div className="rounded-[18px] bg-white/[0.03] border border-white/[0.07] p-3.5 sm:p-4">
      <div className="flex items-center gap-2 text-[12.5px] max-sm:leading-tight font-medium text-white/55">
        {Icon && (
          <span className={cn('w-6 h-6 rounded-[7px] flex items-center justify-center shrink-0', TONES[tone] || TONES.brand)}>
            <Icon className="w-3.5 h-3.5" strokeWidth={2.2} />
          </span>
        )}
        <span className="min-w-0 sm:truncate">{label}</span>
      </div>
      <div className="text-[19px] sm:text-[22px] font-bold tracking-[-0.02em] text-white mt-2 truncate tabular-nums">{value}</div>
      {hint && <div className="text-[12px] text-white/40 mt-0.5 sm:truncate max-sm:leading-snug">{hint}</div>}
    </div>
  );
}

export function Badge({ tone = 'slate', children }) {
  return (
    <span className={cn('inline-flex items-center gap-1 h-5 px-2 rounded-full text-[11.5px] font-medium whitespace-nowrap', TONES[tone] || TONES.slate)}>
      {children}
    </span>
  );
}

const STATUS_TONES = {
  paid: 'emerald',
  unpaid: 'amber',
  void: 'slate',
  refunded: 'rose',
  active: 'emerald',
  suspended: 'rose',
  completed: 'emerald',
  failed: 'rose',
  processing: 'cyan',
  queued: 'amber',
};

export const StatusBadge = ({ status }) => (
  <Badge tone={STATUS_TONES[status] || 'slate'}>
    <span className="w-1.5 h-1.5 rounded-full bg-current opacity-80" />
    <span className="capitalize">{status}</span>
  </Badge>
);

export function Button({ variant = 'secondary', size = 'md', className = '', ...props }) {
  const variants = {
    primary: 'bg-white text-black hover:bg-white/90',
    brand: 'bg-brand-gradient text-white shadow-brand hover:brightness-110',
    secondary: 'bg-white/[0.06] hover:bg-white/[0.1] text-white/85 border border-white/[0.08]',
    danger: 'bg-rose-500/[0.12] hover:bg-rose-500/[0.2] text-rose-300 border border-rose-400/20',
    ghost: 'text-white/60 hover:text-white hover:bg-white/[0.06]',
  };
  const sizes = { sm: 'h-7 max-lg:h-9 px-2.5 text-[12px] rounded-[9px]', md: 'h-9 max-lg:h-10 px-3.5 text-[13px] rounded-[11px]' };
  return (
    <button
      type="button"
      className={cn(
        'inline-flex items-center justify-center gap-1.5 font-semibold whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/60 disabled:opacity-45 disabled:cursor-not-allowed',
        variants[variant] || variants.secondary,
        sizes[size],
        className,
      )}
      {...props}
    />
  );
}

const inputClass =
  'w-full h-9 px-3 rounded-[10px] bg-white/[0.04] border border-white/[0.08] text-white placeholder-white/30 text-[13.5px] transition-colors hover:border-white/[0.14] focus:outline-none focus:border-brand/60 focus:ring-2 focus:ring-brand/20';

export function Field({ label, hint, children, className = '' }) {
  return (
    <label className={cn('block', className)}>
      <span className="block text-[12.5px] font-medium text-white/70 mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-[12px] text-white/40 mt-1.5 leading-snug">{hint}</span>}
    </label>
  );
}

export const Input = ({ className, ...props }) => <input className={cn(inputClass, className)} {...props} />;
export const Textarea = ({ className, ...props }) => <textarea className={cn(inputClass, 'h-auto min-h-[76px] py-2 leading-snug', className)} {...props} />;
export const Select = ({ children, className, ...props }) => (
  <select className={cn(inputClass, 'pr-8', className)} {...props}>
    {children}
  </select>
);

// Number input that hands back a number (or '' while the box is empty)
export function NumberInput({ value, onChange, className, ...props }) {
  return (
    <input
      type="number"
      className={cn(inputClass, 'tabular-nums', className)}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
      {...props}
    />
  );
}

export function Toggle({ checked, onChange, label, hint }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer select-none">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative mt-px w-[34px] h-5 shrink-0 rounded-full transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/60',
          checked ? 'bg-brand' : 'bg-white/[0.14]',
        )}
      >
        <span className={cn('absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all', checked ? 'left-4' : 'left-0.5')} />
      </button>
      <span className="min-w-0">
        <span className="block text-[13.5px] text-white/85">{label}</span>
        {hint && <span className="block text-[12px] text-white/40 mt-0.5 leading-snug">{hint}</span>}
      </span>
    </label>
  );
}

/** A row of mutually exclusive options (tone, audience, cycle…). options: [[value, label]] */
export function Segmented({ value, onChange, options }) {
  return (
    <div className="inline-flex max-w-full overflow-x-auto scrollbar-none p-0.5 rounded-[11px] bg-white/[0.04] border border-white/[0.08]">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cn(
            'h-8 max-lg:h-9 shrink-0 px-3 rounded-[9px] text-[12.5px] font-medium whitespace-nowrap transition-colors',
            value === v ? 'bg-white/[0.12] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)]' : 'text-white/55 hover:text-white',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** The page behind stays where it is while something lies over it (phones and tablets: no jump from a scrollbar there). */
export function useStillPage(on = true) {
  React.useEffect(() => {
    if (!on || window.innerWidth >= 1024) return undefined;
    const { style } = document.documentElement, before = style.overflow;
    style.overflow = 'hidden';
    return () => { style.overflow = before; };
  }, [on]);
}

/**
 * Popup in the middle of the page. The title and the footer stay in place while the middle scrolls.
 * wide: more room. tall: keeps its height, for popups with tabs, so that it doesn't jump.
 */
export function Popup({ title, onClose, children, footer, wide = false, tall = false }) {
  const box = React.useRef(null);
  useStillPage();
  React.useEffect(() => {
    const before = document.activeElement;
    if (!box.current?.contains(before)) box.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);
  React.useEffect(() => {
    // (a question on top of it takes Escape for itself)
    const onKey = (e) => e.key === 'Escape' && ![...document.querySelectorAll('[aria-modal="true"]')].some((d) => d !== box.current) && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    // pressed, not clicked: selecting text and letting go outside must not close it
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-sm animate-in fade-in-0" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        tabIndex={-1}
        className={cn(
          'w-full flex flex-col overflow-hidden rounded-[20px] bg-[#171311] border border-white/[0.09] shadow-2xl outline-none animate-in fade-in-0 zoom-in-[0.97] duration-200',
          'max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)]',
          wide ? 'max-w-3xl' : 'max-w-xl',
          tall && 'h-[860px]',
        )}
      >
        <div className="shrink-0 flex items-center justify-between gap-3 pl-4 sm:pl-5 pr-3 sm:pr-5 h-14 border-b border-white/[0.07]">
          <h2 className="min-w-0 text-[15px] font-semibold text-white truncate">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="shrink-0 p-2.5 lg:p-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/[0.07]">
            <X className="w-[18px] h-[18px]" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-5">{children}</div>
        {footer && <div className="shrink-0 px-4 sm:px-5 py-3 sm:py-3.5 border-t border-white/[0.07] flex flex-wrap justify-end gap-2 max-sm:[&>button]:flex-1">{footer}</div>}
      </div>
    </div>
  );
}

export function Spinner() {
  return (
    <div className="flex items-center justify-center py-20">
      <div className="w-6 h-6 border-[2.5px] border-white/15 border-t-brand rounded-full animate-spin" />
    </div>
  );
}

export function Empty({ children }) {
  return <div className="px-5 py-14 text-center text-[13px] text-white/40">{children}</div>;
}

export function ErrorNote({ children }) {
  const box = React.useRef(null);
  // Save can be far from the top, where the message is
  React.useEffect(() => { if (children) box.current?.scrollIntoView({ block: 'nearest' }); }, [children]);
  if (!children) return null;
  return <div ref={box} role="alert" className="scroll-mt-20 p-3 rounded-xl bg-rose-500/[0.1] border border-rose-400/20 text-rose-300 text-[13px]">{children}</div>;
}

/** "42 users   < Page 1 of 3 >" under a list. */
export function Pager({ page, pages, onPage, children }) {
  return (
    <div className="flex items-center justify-between px-4 py-3 border-t border-white/[0.07] text-xs text-white/55">
      <span>{children}</span>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="ghost" aria-label="Page before" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft className="w-4 h-4" /></Button>
        <span className="tabular-nums">Page {page} of {pages}</span>
        <Button size="sm" variant="ghost" aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)}><ChevronRight className="w-4 h-4" /></Button>
      </div>
    </div>
  );
}

const shown = (c, row) => (c.render ? c.render(row) : row[c.key]);

/** The same rows on a phone: the first column is the title, the status sits next to it, buttons below. */
function PhoneRows({ columns, rows, rowKey, onRowClick }) {
  const [title, ...rest] = columns, side = rest.find((c) => c.side || c.key === 'status');
  const fields = rest.filter((c) => c !== side && c.label), buttons = rest.filter((c) => c !== side && !c.label);
  return (
    <ul className="md:hidden divide-y divide-white/[0.06] text-[13.5px]">
      {rows.map((row) => {
        const open = onRowClick && { role: 'button', tabIndex: 0, onClick: () => onRowClick(row), onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRowClick(row); } } };
        const below = buttons.map((c) => [c.key, shown(c, row)]).filter(([, v]) => v);
        return (
          <li key={row[rowKey]}>
            <div {...open} className={cn('px-4 py-3.5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/60', open && 'cursor-pointer active:bg-white/[0.04]')}>
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0 break-words text-white/75">{shown(title, row)}</div>
                {side && <div className="shrink-0">{shown(side, row)}</div>}
                {open && <ChevronRight className="w-4 h-4 mt-0.5 -mr-1 shrink-0 text-white/30" />}
              </div>
              {fields.length > 0 && (
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5">
                  {fields.map((c) => (
                    <div key={c.key} className={cn('min-w-0', c.wide && 'col-span-2')}>
                      <dt className="text-[11.5px] text-white/40">{c.label}</dt>
                      <dd className="mt-0.5 break-words tabular-nums text-white/75">{shown(c, row) ?? '—'}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
            {below.length > 0 && <div className="flex gap-2 px-4 pb-3.5 [&>button]:flex-1">{below.map(([k, v]) => <React.Fragment key={k}>{v}</React.Fragment>)}</div>}
          </li>
        );
      })}
    </ul>
  );
}

// Table with the admin look, cards on a phone. columns: [{ key, label, align, render, side, wide }]
// (side: next to the title on a phone; wide: takes the whole width there)
export function Table({ columns, rows, rowKey = 'id', onRowClick, empty = 'Nothing here yet.' }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <>
    <PhoneRows columns={columns} rows={rows} rowKey={rowKey} onRowClick={onRowClick} />
    <div className="hidden md:block overflow-x-auto">
      <table className="w-full text-[13.5px]">
        <thead>
          <tr className="text-left text-[12px] text-white/40 border-b border-white/[0.06]">
            {columns.map((c) => (
              <th key={c.key} className={cn('px-4 py-2.5 font-medium whitespace-nowrap', c.align === 'right' && 'text-right')}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row[rowKey]}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={cn('border-b border-white/[0.05] last:border-0 transition-colors', onRowClick && 'cursor-pointer hover:bg-white/[0.03]')}
            >
              {columns.map((c) => (
                <td key={c.key} className={cn('px-4 py-3 text-white/75', c.align === 'right' && 'text-right tabular-nums')}>
                  {c.render ? c.render(row) : row[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}
