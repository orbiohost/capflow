'use client';

/*
 * Inspector controls for the designers. Compact, keyboard friendly, and modelled on motion
 * tools: drag a field's label left / right to scrub its value (Shift = x10, Alt = x0.1),
 * arrows nudge, Enter commits.
 */
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Link2 } from 'lucide-react';
import { COLOR_TOKENS } from '@framity/shared';
import { ColorButton } from '@/components/color/ColorPicker';
import { cn } from '@/lib/cn';

export function Section({ title, children, defaultOpen = true, actions, toggle, className }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={cn('border-b border-white/[0.06]', className)}>
      <div className="flex items-center h-9 pl-2 pr-2 gap-1">
        <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 flex-1 min-w-0 h-full text-left">
          {open ? <ChevronDown className="w-3.5 h-3.5 text-white/35" /> : <ChevronRight className="w-3.5 h-3.5 text-white/35" />}
          <span className="text-[11.5px] font-semibold text-white/80 truncate">{title}</span>
        </button>
        {actions}
        {toggle}
      </div>
      {open && <div className="px-3 pb-3 space-y-2">{children}</div>}
    </section>
  );
}

export function Row({ label, children, hint, className }) {
  return (
    <div className={cn('flex items-center gap-2 min-h-[28px]', className)} title={hint}>
      <span className="w-[84px] shrink-0 text-[11px] text-white/45 truncate">{label}</span>
      <div className="flex-1 min-w-0 flex items-center gap-1.5">{children}</div>
    </div>
  );
}

const fieldBase =
  'h-7 rounded-[6px] bg-white/[0.045] border border-transparent hover:border-white/[0.08] focus-within:border-brand/60 focus:border-brand/60 text-[11.5px] text-white/90 outline-none transition-colors';

const round = (v, step) => {
  const d = step >= 1 ? 0 : String(step).split('.')[1]?.length || 2;
  return Number(v.toFixed(d));
};

/** Number with a scrubbable label. onChange(value, { merge }) */
export function NumberField({ value, onChange, min = -Infinity, max = Infinity, step = 1, unit, label, className, width }) {
  const [text, setText] = useState(String(value ?? ''));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(String(value ?? ''));
  }, [value, focused]);
  const clampV = (v) => Math.max(min, Math.min(max, v));
  const commit = () => {
    const n = parseFloat(text);
    if (Number.isFinite(n)) onChange(clampV(round(n, step)));
    else setText(String(value ?? ''));
  };
  const scrub = (e) => {
    e.preventDefault();
    const x0 = e.clientX;
    const v0 = Number(value) || 0;
    const key = `scrub-${Math.random()}`;
    document.body.style.cursor = 'ew-resize';
    const move = (ev) => {
      const k = ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1;
      onChange(clampV(round(v0 + Math.round((ev.clientX - x0) / 2) * step * k, step)), { merge: key });
    };
    const up = () => {
      document.body.style.cursor = '';
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <label className={cn(fieldBase, 'flex items-center px-1.5 gap-1 min-w-0', className)} style={width ? { width } : undefined}>
      {label && (
        <span onPointerDown={scrub} className="text-[10.5px] text-white/40 cursor-ew-resize touch-none select-none shrink-0 hover:text-white/70">
          {label}
        </span>
      )}
      <input
        value={text}
        inputMode="decimal"
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => { setFocused(true); e.target.select(); }}
        onBlur={() => { setFocused(false); commit(); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { commit(); e.currentTarget.blur(); }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const k = (e.shiftKey ? 10 : e.altKey ? 0.1 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
            const n = clampV(round((Number(value) || 0) + step * k, step));
            onChange(n, { merge: 'nudge' });
            setText(String(n));
          }
        }}
        className="flex-1 min-w-0 bg-transparent outline-none tabular-nums"
      />
      {unit && <span className="text-[10.5px] text-white/30 shrink-0">{unit}</span>}
    </label>
  );
}

/** Slider + number, for ranges people tweak by feel. */
export function SliderField({ value, onChange, min, max, step = 1, unit }) {
  const key = useRef(`slide-${Math.random()}`).current;
  return (
    <>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value ?? 0}
        onChange={(e) => onChange(Number(e.target.value), { merge: key })}
        className="ds-range flex-1 min-w-0"
      />
      <NumberField value={value} onChange={onChange} min={min} max={max} step={step} unit={unit} width={64} />
    </>
  );
}

export function SelectField({ value, onChange, options, className }) {
  return (
    <div className={cn('relative flex-1 min-w-0', className)}>
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} className={cn(fieldBase, 'w-full appearance-none pl-2 pr-6 cursor-pointer')}>
        {options.map((o) =>
          o.group ? (
            <optgroup key={o.group} label={o.group}>
              {o.options.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </optgroup>
          ) : (
            <option key={o.value} value={o.value}>{o.label}</option>
          ),
        )}
      </select>
      <ChevronDown className="w-3 h-3 text-white/35 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
    </div>
  );
}

export function Segmented({ value, onChange, options, className }) {
  return (
    <div className={cn('flex flex-1 p-0.5 rounded-[7px] bg-white/[0.045] gap-0.5', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          title={o.title || o.label}
          onClick={() => onChange(o.value)}
          className={cn(
            'flex-1 h-6 rounded-[5px] text-[11px] flex items-center justify-center gap-1 transition-colors',
            value === o.value ? 'bg-white/[0.13] text-white shadow-[0_1px_2px_rgba(0,0,0,0.4)]' : 'text-white/50 hover:text-white/80',
          )}
        >
          {o.icon ? <o.icon className="w-3.5 h-3.5" /> : o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, title }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!!checked}
      title={title}
      onClick={(e) => { e.stopPropagation(); onChange(!checked); }}
      className={cn('relative w-7 h-4 rounded-full transition-colors shrink-0', checked ? 'bg-brand' : 'bg-white/[0.14]')}
    >
      <span className={cn('absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all', checked ? 'left-[14px]' : 'left-0.5')} />
    </button>
  );
}

export function TextField({ value, onChange, placeholder, className, mono }) {
  const [text, setText] = useState(value ?? '');
  useEffect(() => setText(value ?? ''), [value]);
  return (
    <input
      value={text}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== value && onChange(text)}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      className={cn(fieldBase, 'flex-1 min-w-0 px-2', mono && 'font-mono text-[11px]', className)}
    />
  );
}

/** A colour that can be a hex or a token like $highlight (follows the user's caption colours). */
export function ColorField({ value, onChange, style, tokens = true }) {
  const isToken = typeof value === 'string' && value.startsWith('$');
  const token = COLOR_TOKENS.find((t) => t.id === value);
  const shown = isToken ? style?.[token?.key] || '#ffffff' : value;
  return (
    <div className="flex items-center gap-1.5 flex-1 min-w-0">
      <ColorButton value={shown} onChange={(c) => onChange(c.startsWith('#') ? c.slice(0, 7).toUpperCase() : c)}>
        <span className="block w-7 h-7 rounded-[6px] border border-white/15 shrink-0" style={{ background: shown }} />
      </ColorButton>
      {isToken ? (
        <span className={cn(fieldBase, 'flex-1 min-w-0 px-2 flex items-center gap-1.5 text-brand-soft')}>
          <Link2 className="w-3 h-3 shrink-0" />
          <span className="truncate">{token?.label}</span>
        </span>
      ) : (
        <TextField value={value} onChange={(v) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v) && onChange(v.toUpperCase())} mono />
      )}
      {tokens && (
        <div className="relative shrink-0" title="Link to the user's caption colour">
          <select
            value={isToken ? value : ''}
            onChange={(e) => onChange(e.target.value || (shown?.startsWith('#') ? shown.toUpperCase() : '#FFFFFF'))}
            className="w-7 h-7 opacity-0 absolute inset-0 cursor-pointer"
          >
            <option value="">Fixed colour</option>
            {COLOR_TOKENS.map((t) => <option key={t.id} value={t.id}>Follow: {t.label}</option>)}
          </select>
          <span className={cn('w-7 h-7 rounded-[6px] flex items-center justify-center pointer-events-none', isToken ? 'bg-brand/20 text-brand-soft' : 'bg-white/[0.045] text-white/40')}>
            <Link2 className="w-3.5 h-3.5" />
          </span>
        </div>
      )}
    </div>
  );
}

export function IconButton({ icon: Icon, title, onClick, active, disabled, className, size = 'sm' }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex items-center justify-center rounded-[6px] transition-colors disabled:opacity-30 disabled:pointer-events-none',
        size === 'sm' ? 'w-6 h-6 max-lg:w-9 max-lg:h-9' : 'w-8 h-8 max-lg:w-10 max-lg:h-10',
        active ? 'bg-white/[0.12] text-white' : 'text-white/50 hover:text-white hover:bg-white/[0.07]',
        className,
      )}
    >
      <Icon className={size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
    </button>
  );
}
