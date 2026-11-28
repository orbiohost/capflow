import React, { useEffect, useState } from 'react';
import { cn } from '@/lib/cn';
import './fields.css';
import { ColorButton } from '@/components/color/ColorPicker';

/**
 * One-line slider: label, track, and a number box you can type into.
 * With `inputMax` the box accepts values beyond the slider's range (e.g. a 2000px font while
 * the slider stops at 200). `display` overrides the box with read-only text.
 */
export function RangeField({ label, value, display, min, max, step = 1, inputMax, unit = '', onChange }) {
  const fill = ((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100;

  return (
    <div className="flex items-center gap-2.5 min-h-[28px]">
      <span className="w-[76px] shrink-0 text-[12px] text-white/60 truncate" title={label}>
        {label}
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        // a typed value above the slider's range pins the thumb at the end
        value={Math.min(max, value)}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        className="field-range flex-1 min-w-0"
        style={{ '--fill': `${fill}%` }}
      />
      {display !== undefined ? (
        <span className="w-[54px] shrink-0 text-right text-[11px] tabular-nums text-white/70">{display}</span>
      ) : (
        <NumberBox value={value} min={min} max={inputMax ?? max} step={step} unit={unit} label={label} onChange={onChange} />
      )}
    </div>
  );
}

const decimalsOf = (step) => (String(step).split('.')[1] ?? '').length;

/** Number input that applies on Enter / blur, clamped to [min, max]; Escape reverts. */
function NumberBox({ value, min, max, step, unit, label, onChange }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);

  const commit = () => {
    const number = Number(draft);
    if (draft.trim() === '' || !Number.isFinite(number)) return setDraft(String(value));
    const snapped = Number((Math.round(number / step) * step).toFixed(decimalsOf(step)));
    const clamped = Math.min(max, Math.max(min, snapped));
    setDraft(String(clamped));
    if (clamped !== value) onChange(clamped);
  };

  return (
    <label
      className="w-[54px] shrink-0 flex items-center h-6 px-1.5 rounded-md bg-white/[0.06] border border-white/[0.06] focus-within:border-brand/60 transition-colors"
      title={`Type any value from ${min} to ${max}${unit}`}
    >
      <input
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={draft}
        aria-label={`${label} (${min}–${max}${unit})`}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          else if (e.key === 'Escape') {
            setDraft(String(value));
            e.currentTarget.blur();
          }
        }}
        className="field-number w-full min-w-0 bg-transparent text-right text-[11px] tabular-nums text-white focus:outline-none"
      />
      {unit && <span className="ml-0.5 text-[10px] text-white/35">{unit}</span>}
    </label>
  );
}

/** Just the colour chip; opens the colour picker. */
export function ColorSwatch({ value, onChange, label }) {
  return (
    <ColorButton value={value} onChange={onChange} className="field-swatch" style={{ backgroundColor: value }} title={label ? `${label}: ${value}` : value} aria-label={label}>
      <span />
    </ColorButton>
  );
}

/** Colour chip with its label and hex value, laid out as a compact tile. */
export function ColorField({ label, value, onChange }) {
  return (
    <ColorButton
      value={value}
      onChange={onChange}
      title={`${label}: ${value}`}
      className="flex items-center gap-2 h-9 px-2 rounded-lg bg-white/[0.04] border border-white/[0.06] hover:border-white/[0.12] transition-colors min-w-0 text-left"
    >
      <span className="field-swatch" style={{ backgroundColor: value }} />
      <span className="min-w-0 leading-tight">
        <span className="block text-[11px] text-white/55 truncate">{label}</span>
        <span className="block text-[11px] font-mono uppercase text-white/85">{value}</span>
      </span>
    </ColorButton>
  );
}

export function ToggleField({ label, description, checked, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="w-full flex items-center justify-between gap-3 py-1 text-left group"
    >
      {description ? (
        <span>
          <span className="block text-xs font-semibold text-white">{label}</span>
          <span className="block text-[11px] text-zinc-400">{description}</span>
        </span>
      ) : (
        <span className="text-[12px] text-white/75 group-hover:text-white transition-colors">{label}</span>
      )}
      <span className="field-switch" aria-checked={checked} />
    </button>
  );
}

export function FieldLabel({ children }) {
  return <label className="block text-xs font-semibold text-zinc-300 mb-1.5">{children}</label>;
}

/**
 * Segmented control. options: [{ value, label?, icon?, title?, style? }].
 * `columns` lays it out as a grid (wraps); otherwise one row of equal buttons.
 */
export function Segmented({ options, value, onChange, columns, className = '' }) {
  return (
    <div
      role="radiogroup"
      className={cn('gap-0.5 p-0.5 rounded-lg bg-white/[0.05] border border-white/[0.06]', columns ? 'grid' : 'flex', className)}
      style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}
    >
      {options.map(({ value: optionValue, label, icon: Icon, title, style }) => {
        const active = optionValue === value;
        return (
          <button
            key={optionValue}
            type="button"
            role="radio"
            aria-checked={active}
            title={title ?? (typeof label === 'string' ? label : undefined)}
            onClick={() => onChange(optionValue)}
            style={style}
            className={cn(
              'flex-1 h-7 px-1.5 rounded-md flex items-center justify-center text-[11px] transition-colors truncate',
              active ? 'bg-white/[0.14] text-white shadow-sm' : 'text-white/50 hover:text-white/85',
            )}
          >
            {Icon ? <Icon className="w-3.5 h-3.5" /> : label}
          </button>
        );
      })}
    </div>
  );
}

/** A row of mutually exclusive buttons, e.g. resolution choices. */
export function SegmentedChoice({ options, value, onChange }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => onChange(option)}
          className={`py-2 px-3 rounded-xl text-xs font-bold uppercase transition-all border ${
            value === option
              ? 'bg-indigo-600 border-indigo-400 text-white shadow-md'
              : 'glass-card border-zinc-800 text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          {option}
        </button>
      ))}
    </div>
  );
}
