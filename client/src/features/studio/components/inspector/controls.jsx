'use client';

/* Inspector building blocks shared by the text and video inspectors (CapCut-style cards). */
import { useEffect, useState } from 'react';
import { ChevronDown, Link2, Link2Off, Minus, Plus, RotateCcw } from 'lucide-react';
import { ColorButton } from '@/components/color/ColorPicker';
import { brandColors, useBrand } from '@/features/brand/store';
import { scaleSplit, valueAt } from '../../model';
import { useT } from '../../i18n';
import { edit } from '../../actions';
import { InfoTip, KeyframeNav, NumberBox } from '../ui';
import { keyframeNav } from './common';
import { PaintButton } from '../../ui-kit/paint';
import { gradientFrom, isGradient, paintColor } from '../../engine/paint';

const SWATCHES = ['#ffffff', '#000000', '#ffd60a', '#ff9f0a', '#ff453a', '#ff3b8b', '#bf5af2', '#5e5ce6', '#0a84ff', '#64d2ff', '#30d158', '#a3e635'];

const isLight = (c) => /^#f|^#e|^#d|^#fff|^#a3|^#64|^#ff[d9]/i.test(c);

/**
 * Colour swatches. With `gradient`, a last swatch opens the paint editor, so the value can also
 * be a gradient (engine/paint.js).
 */
export function Swatches({ value, onChange, compact, gradient }) {
  const kits = useBrand((st) => st.kits);
  useEffect(() => {
    useBrand.getState().load();
  }, []);
  const grad = isGradient(value);
  const current = typeof value === 'string' ? value.toLowerCase() : '';
  // brand colours first (up to a row), then the built-in ones
  const brand = brandColors(kits).map((c) => c.hex).filter((c) => !SWATCHES.includes(c)).slice(0, 6);
  const custom = !!current && !SWATCHES.includes(current) && !brand.includes(current);
  // finger-sized on touch screens
  const size = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches ? 30 : compact ? 20 : 24;
  const dot = (c, label) => {
    const on = current === c;
    return (
      <button
        key={c}
        type="button"
        title={label || c}
        onClick={() => onChange(c)}
        className="rounded-full transition-transform hover:scale-110"
        style={{
          width: size, height: size, background: c,
          boxShadow: on ? `0 0 0 2px var(--s-panel), 0 0 0 4px var(--s-accent)` : 'inset 0 0 0 1px rgba(255,255,255,0.18)',
        }}
      />
    );
  };
  return (
    <div className={`flex flex-wrap items-center ${compact ? 'gap-1' : 'gap-1.5'}`}>
      {brand.map((c) => dot(c, `Brand colour ${c}`))}
      {brand.length > 0 && <span className="w-px self-stretch mx-0.5" style={{ background: 'var(--s-line)' }} />}
      {SWATCHES.map((c) => dot(c))}
      <ColorButton
        value={grad ? paintColor(value) : value}
        onChange={onChange}
        alpha
        title="Custom colour"
        aria-label="Custom colour"
        className="relative rounded-full flex items-center justify-center overflow-hidden"
        style={{
          width: size, height: size,
          background: custom ? value : 'conic-gradient(#ff453a, #ffd60a, #30d158, #64d2ff, #5e5ce6, #ff3b8b, #ff453a)',
          boxShadow: custom ? '0 0 0 2px var(--s-panel), 0 0 0 4px var(--s-accent)' : 'none',
        }}
      >
        <Plus className="w-3 h-3" style={{ color: custom && isLight(value) ? '#000' : '#fff' }} />
      </ColorButton>
      {gradient && (
        <span className="rounded-full inline-flex" title="Gradient"
          // the first click turns the colour into a gradient, then the editor opens on it
          onClickCapture={() => { if (!grad) onChange(gradientFrom(value && value !== 'transparent' ? value : '#ff6b35')); }}
          style={{ boxShadow: grad ? '0 0 0 2px var(--s-panel), 0 0 0 4px var(--s-accent)' : 'none', borderRadius: 999 }}>
          <PaintButton value={grad ? value : gradientFrom(value && value !== 'transparent' ? value : '#ff6b35')}
            onChange={onChange} label="Gradient" allowNone={false} width={size} height={size} className="uk-paint-round" />
        </span>
      )}
    </div>
  );
}

/** Slider row: label, track, value box. */
export function Row({ label, value, min, max, step = 1, onChange, suffix }) {
  // touch screens: − / + nudge by one step (a slider is hard to land exactly with a finger)
  const nudge = (d) => onChange(Math.max(min, Math.min(max, Math.round(Math.round((value + d * step) / step) * step * 1e6) / 1e6)));
  return (
    <div className="flex items-center gap-2.5 min-h-[28px]">
      <span className="text-[12px] w-[70px] shrink-0" style={{ color: 'var(--s-dim)' }}>{label}</span>
      <button type="button" className="st-step" aria-label={`${label}: less`} onClick={() => nudge(-1)}><Minus className="w-3.5 h-3.5" /></button>
      <input type="range" className="st-range flex-1 min-w-0" min={min} max={max} step={step} value={Math.max(min, Math.min(max, value))} onChange={(e) => onChange(Number(e.target.value))} />
      <button type="button" className="st-step" aria-label={`${label}: more`} onClick={() => nudge(1)}><Plus className="w-3.5 h-3.5" /></button>
      <NumberBox value={Math.round(value * 100) / 100} onChange={onChange} suffix={suffix} width={50} />
    </div>
  );
}

export function Switch({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className="relative shrink-0 rounded-full transition-colors"
      style={{ width: 30, height: 17, background: checked ? 'var(--s-accent)' : 'var(--s-line-strong)' }}
    >
      <span className="absolute top-[2px] rounded-full bg-white transition-all" style={{ width: 13, height: 13, left: checked ? 15 : 2, boxShadow: '0 1px 2px rgba(0,0,0,.3)' }} />
    </button>
  );
}

// cards with an id remember whether they are open, across clips and sessions
const CARDS_KEY = 'capflow:studio:openCards';
const readCards = () => {
  try { return JSON.parse(localStorage.getItem(CARDS_KEY)) || {}; } catch { return {}; }
};

/**
 * Collapsible card, with an on/off switch in its header when it has `onToggle` (Stroke, Shadow...).
 * `id`: remember whether it is open; only the user opens it then (a style that turns Stroke, Shadow
 * and Background on would push everything else down). `summary`: the current value, shown while closed.
 */
export function Card({ id, title, info, enabled, onToggle, children, defaultOpen, actions, summary }) {
  const [open, setOpenState] = useState(() => (id ? readCards()[id] ?? !!defaultOpen : defaultOpen ?? !!enabled));
  const setOpen = (v) => {
    setOpenState(v);
    if (id) try { localStorage.setItem(CARDS_KEY, JSON.stringify({ ...readCards(), [id]: v })); } catch {}
  };
  // a preset (or undo) that switches the card on also opens it
  useEffect(() => {
    if (enabled && !id) setOpenState(true);
  }, [enabled, id]);
  // switched off: there is nothing to unfold, the switch is the way in
  const off = !!onToggle && !enabled;
  const showBody = open && !off && (enabled ?? true);
  return (
    <div className="rounded-xl mb-2" style={{ background: 'var(--s-raised)', border: '1px solid var(--s-line)' }}>
      <div className={`st-card-head flex items-center gap-2 px-3 h-10 select-none ${off ? '' : 'cursor-pointer'}`} onClick={off ? undefined : () => setOpen(!open)}>
        <button type="button" className="flex items-center gap-2 min-w-0 text-[12px] font-semibold text-left" aria-expanded={showBody} disabled={off}>
          <ChevronDown className="w-3.5 h-3.5 shrink-0 transition-transform" style={{ color: 'var(--s-faint)', opacity: off ? 0.35 : 1, transform: showBody ? 'none' : 'rotate(-90deg)' }} />
          <span className="truncate">{title}</span>
        </button>
        {info && <InfoTip>{info}</InfoTip>}
        <span className="flex-1 min-w-0 flex justify-end">
          {!showBody && !off && summary && <span className="st-card-sum">{summary}</span>}
        </span>
        {/* menus opened from here are portals: their clicks bubble through React to this wrapper */}
        {actions && <span className="flex items-center" onClick={(e) => e.stopPropagation()}>{typeof actions === 'function' ? actions(showBody) : actions}</span>}
        {onToggle && (
          <Switch
            label={title}
            checked={!!enabled}
            onChange={(v) => {
              onToggle(v);
              if (v) setOpen(true);
            }}
          />
        )}
      </div>
      {showBody && <div className="px-3 pb-3 pt-0.5 flex flex-col gap-2">{children}</div>}
    </div>
  );
}

export function IconToggle({ on, onClick, title, children }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={!!on}
      onClick={onClick}
      className="h-8 flex-1 rounded-lg flex items-center justify-center transition-colors"
      style={{ background: on ? 'var(--s-hover)' : 'transparent', color: on ? 'var(--s-text)' : 'var(--s-dim)', boxShadow: on ? 'inset 0 0 0 1px var(--s-line-strong)' : 'none' }}
    >
      {children}
    </button>
  );
}


/** Card header button (e.g. reset). */
export function CardAction({ title, onClick, children }) {
  return (
    <button type="button" title={title} onClick={(e) => { e.stopPropagation(); onClick(); }} className="w-6 h-6 rounded-md flex items-center justify-center hover:bg-[var(--s-hover)]" style={{ color: 'var(--s-faint)' }}>
      {children}
    </button>
  );
}

export const ResetIcon = RotateCcw;

/**
 * An animatable property as a slider row with the keyframe diamond on the right.
 * `scale` converts between stored and shown values (e.g. 100 for percent).
 */
export function KRow({ clip, k, label, min, max, step = 1, scale = 1, suffix, local }) {
  const value = valueAt(clip, k, local) * scale;
  const set = (v) => edit.setProp(clip, k, v / scale);
  return (
    <div className="flex items-center gap-2.5 min-h-[28px]">
      <span className="text-[12px] w-[70px] shrink-0" style={{ color: 'var(--s-dim)' }}>{label}</span>
      <input type="range" className="st-range flex-1" min={min} max={max} step={step} value={Math.max(min, Math.min(max, value))} onChange={(e) => set(Number(e.target.value))} onDoubleClick={() => set(min < 0 && max > 0 ? 0 : scale)} />
      <NumberBox value={Math.round(value * 100) / 100} onChange={set} suffix={suffix} width={54} />
      <KeyframeNav kf={keyframeNav(clip, k, local)} />
    </div>
  );
}

/** The chain between Scale X and Y: linked, they change together and keep their proportions. */
export function ScaleLink({ clip }) {
  const t = useT();
  const on = clip.scaleLink !== false;
  const title = on ? t('Scale X and Y are linked. Click to set them apart') : t('Scale X and Y are set apart. Click to link them');
  return (
    <button type="button" className="st-scale-link" aria-pressed={on} onClick={(e) => (e.altKey ? edit.evenScale(clip) : edit.linkScale(clip, !on))} title={`${title}. ${t('Alt+click: make them equal')}`} aria-label={t('Link Scale X and Y')}>
      {on ? <Link2 className="w-3.5 h-3.5" /> : <Link2Off className="w-3.5 h-3.5" />}
    </button>
  );
}

/** Scale in the inspector: one slider while X and Y are the same, one each once they are set apart. */
export function ScaleRows({ clip, local }) {
  const t = useT();
  const apart = clip.scaleLink === false || scaleSplit(clip);
  const row = (k, axis, label) => {
    const value = valueAt(clip, k, local) * 100;
    const set = (v) => (axis ? edit.setScale(clip, axis, v / 100) : edit.setProp(clip, 'scale', v / 100));
    return (
      <div key={label} className="flex items-center gap-2.5 min-h-[28px]">
        <span className="text-[12px] w-[70px] shrink-0 flex items-center justify-between" style={{ color: 'var(--s-dim)' }}>{t(label)}{axis !== 'y' && <ScaleLink clip={clip} />}</span>
        <input type="range" className="st-range flex-1" min={5} max={500} step={1} value={Math.max(5, Math.min(500, value))} onChange={(e) => set(Number(e.target.value))} onDoubleClick={() => set(100)} aria-label={t(label)} />
        <NumberBox value={Math.round(value * 100) / 100} onChange={set} suffix="%" width={54} />
        {axis === 'y' ? <span className="invisible" aria-hidden="true"><KeyframeNav kf={keyframeNav(clip, 'scale', local)} /></span> : <KeyframeNav kf={keyframeNav(clip, 'scale', local)} />}
      </div>
    );
  };
  return apart ? <>{row('scale', 'x', 'Scale X')}{row('scaleY', 'y', 'Scale Y')}</> : row('scale', null, 'Scale');
}

/**
 * Row of mutually exclusive choices.
 * iconOnly: just the icons, each option's name shows on hover (and is read out by screen readers).
 */
export function Segmented({ value, onChange, options, iconOnly = false }) {
  return (
    <div className="flex gap-0.5 p-0.5 rounded-lg" style={{ background: 'var(--s-bg)', border: '1px solid var(--s-line)' }}>
      {options.map(([v, label, Icon]) => {
        const on = value === v;
        const bare = iconOnly && Icon;
        return (
          <button key={v} type="button" aria-pressed={on} onClick={() => onChange(v)} title={bare ? label : undefined} aria-label={bare ? label : undefined}
            className="flex-1 h-7 rounded-md text-[12px] font-medium flex items-center justify-center gap-1.5 transition-colors"
            style={{ background: on ? 'var(--s-raised)' : 'transparent', color: on ? 'var(--s-text)' : 'var(--s-dim)', boxShadow: on ? '0 1px 2px rgba(0,0,0,.3), inset 0 0 0 1px var(--s-line-strong)' : 'none' }}>
            {Icon && <Icon className="w-3.5 h-3.5" />}
            {!bare && label}
          </button>
        );
      })}
    </div>
  );
}

/** Square choice tiles with an icon and label. */
export function TileGrid({ items, value, onChange, cols = 4 }) {
  return (
    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {items.map(({ id, label, icon: Icon, art }) => {
        const on = value === id;
        return (
          <button key={id} type="button" onClick={() => onChange(id)}
            className="rounded-xl flex flex-col items-center justify-center gap-1.5 py-2 transition-all hover:scale-[1.03]"
            style={{ background: on ? 'var(--s-accent-soft)' : 'var(--s-bg)', boxShadow: on ? '0 0 0 2px var(--s-accent)' : 'inset 0 0 0 1px var(--s-line)', color: on ? 'var(--s-text)' : 'var(--s-dim)' }}>
            {art || (Icon && <span className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: on ? 'var(--s-accent)' : 'var(--s-raised)', color: on ? '#fff' : 'var(--s-dim)' }}><Icon className="w-4 h-4" /></span>)}
            <span className="text-[11px] font-medium leading-none text-center px-0.5">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function SubLabel({ children, info }) {
  return <div className="text-[11px] font-semibold flex items-center gap-1" style={{ color: 'var(--s-dim)' }}>{children}{info && <InfoTip>{info}</InfoTip>}</div>;
}
