'use client';
/*
 * Fill control for any "paint" (engine/paint.js): a swatch that opens a popover with
 *   None · Solid · Linear · Radial · Angular · Diamond
 * and, for gradients, a stop bar (click to add a stop, drag to move, drag off / Delete to remove),
 * the selected stop's colour and position, angle, centre and Reverse.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { portalHost } from '../components/portalHost';
import { ArrowLeftRight, Plus, Trash2 } from 'lucide-react';
import { ColorButton } from '@/components/color/ColorPicker';
import { GRADIENT_TYPES, alphaOf, gradientFrom, isGradient, paintColor, sampleRamp, withAlpha } from '../engine/paint';
import { paintToCss } from './swatches';
import { brandGradients, useBrand } from '@/features/brand/store';
import { ScrubbyNumber } from './fields';
import { usePhoneSheet } from '@/components/phoneSheet';

const CHECKER = 'repeating-conic-gradient(#808080 0 25%, #b0b0b0 0 50%) 0 0 / 8px 8px';
const layer = (p) => (isGradient(p) ? paintToCss(p) : `linear-gradient(${p || 'transparent'}, ${p || 'transparent'})`);
const W = 268;

/** The swatch that opens the paint popover. */
export function PaintButton({ value, onChange, label = 'Fill', allowNone = true, width = 36, height = 18, className = '' }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const none = !value || value === 'transparent';
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button ref={ref} type="button" className={`uk-swatch uk-swatch-wide uk-paint-btn ${className}`} title={`${label}: ${none ? 'none' : isGradient(value) ? `${value.type} gradient` : value}`}
        aria-label={label} aria-haspopup="dialog" aria-expanded={open} data-none={none || undefined}
        style={{ width, height, background: none ? undefined : `${layer(value)}, ${CHECKER}` }}
        onClick={() => setOpen((o) => !o)} />
      {open && <PaintPopover anchor={ref.current} value={value} onChange={onChange} allowNone={allowNone} label={label} onClose={close} />}
    </>
  );
}

function PaintPopover({ anchor, value, onChange, onClose, allowNone, label }) {
  const box = useRef(null);
  const [pos, setPos] = useState(null);
  const phone = usePhoneSheet(onClose);
  // remember the last solid colour / gradient so switching modes back and forth loses nothing
  const lastSolid = useRef(isGradient(value) || !value || value === 'transparent' ? null : value);
  const lastGrad = useRef(isGradient(value) ? value : null);
  if (isGradient(value)) lastGrad.current = value;
  else if (value && value !== 'transparent') lastSolid.current = value;
  const mode = !value || value === 'transparent' ? 'none' : isGradient(value) ? value.type || 'linear' : 'solid';

  useLayoutEffect(() => {
    const place = () => {
      const r = anchor?.getBoundingClientRect();
      const h = box.current?.offsetHeight || 260;
      if (!r) return setPos({ left: 16, top: 16 });
      const below = r.bottom + 6 + h <= window.innerHeight - 8;
      setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - W - 8)), top: below ? r.bottom + 6 : Math.max(8, r.top - 6 - h) });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor, mode]);

  useEffect(() => {
    const onDown = (e) => {
      // clicks in the colour picker a stop opened belong to this popover too
      if (box.current?.contains(e.target) || anchor?.contains(e.target) || e.target.closest?.('.cp')) return;
      onClose();
    };
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [anchor, onClose]);

  const pick = (m) => {
    if (m === mode) return;
    if (m === 'none') return onChange('transparent');
    if (m === 'solid') return onChange(lastSolid.current || paintColor(value, '#ff6b35'));
    const base = isGradient(value) ? value : lastGrad.current || gradientFrom(lastSolid.current || '#ff6b35');
    onChange({ ...base, type: m });
  };

  const modes = [...(allowNone ? [['none', 'None']] : []), ['solid', 'Solid colour'], ...GRADIENT_TYPES.map(([t, l]) => [t, `${l} gradient`])];
  const sample = (m) => {
    if (m === 'none') return undefined;
    if (m === 'solid') return lastSolid.current || '#ff6b35';
    return paintToCss({ ...gradientFrom('#ff6b35'), ...(lastGrad.current || {}), type: m, center: [0.5, 0.5] });
  };

  return createPortal(
    <div ref={box} className={`uk-paint${phone ? ' ph-sheet' : ''}`} role="dialog" aria-label={label} style={phone ? undefined : { width: W, left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
      onKeyDown={(e) => e.stopPropagation()}>
      <div className="uk-paint-modes" role="radiogroup" aria-label="Paint type">
        {modes.map(([m, l]) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} title={l} aria-label={l} className="uk-paint-mode" data-none={m === 'none' || undefined}
            onClick={() => pick(m)}>
            <span style={{ background: sample(m) }} />
          </button>
        ))}
      </div>
      {mode === 'none' && <p className="uk-paint-note">No {label.toLowerCase()}.</p>}
      {mode === 'solid' && (
        <div className="uk-paint-row">
          <span className="uk-paint-lbl">Colour</span>
          <ColorButton value={value} alpha onChange={onChange} className="uk-swatch uk-paint-chip" style={{ background: `linear-gradient(${value}, ${value}), ${CHECKER}` }} title="Pick a colour">
            <span className="sr-only">Pick a colour</span>
          </ColorButton>
          <span className="uk-paint-hex">{String(value)}</span>
        </div>
      )}
      {mode === 'solid' && <OpacityRow color={value} onChange={onChange} />}
      {isGradient(value) && <GradientEditor value={value} onChange={onChange} />}
    </div>,
    portalHost(anchor),
  );
}

/** Opacity 0..100% of a colour: a slider and a scrubby number, side by side. */
function OpacityRow({ color, onChange, label = 'Opacity' }) {
  const pct = Math.round(alphaOf(color) * 100);
  const set = (v) => onChange(withAlpha(color, Math.max(0, Math.min(100, v)) / 100));
  return (
    <div className="uk-paint-row">
      <span className="uk-paint-lbl">{label}</span>
      <input type="range" className="uk-paint-range" min={0} max={100} step={1} value={pct} aria-label={label}
        style={{ '--c': withAlpha(color, 1) }} onChange={(e) => set(Number(e.target.value))} />
      <ScrubbyNumber value={pct} min={0} max={100} step={1} suffix="%" ariaLabel={`${label} (percent)`} onChange={set} />
    </div>
  );
}

/** Built-in gradients, then the ones the user saved (kept in this browser). */
const BUILT_IN = [
  ['#ff6b35', '#ffd60a'], ['#ff3b8b', '#5e5ce6'], ['#0a84ff', '#64d2ff'], ['#30d158', '#a3e635'],
  ['#bf5af2', '#ff3b8b', '#ff9f0a'], ['#000000', '#ffffff'], ['#ffffff', '#ffffff00'], ['#000000cc', '#00000000'],
].map((cs) => ({ type: 'linear', angle: 90, center: [0.5, 0.5], stops: cs.map((color, i) => ({ pos: i / (cs.length - 1), color })) }));
const SAVED_KEY = 'capflow:studio:gradientPresets';
const loadLocal = () => {
  try { return JSON.parse(localStorage.getItem(SAVED_KEY) || '[]').filter(isGradient); } catch { return []; }
};
const storeLocal = (list) => {
  try { localStorage.setItem(SAVED_KEY, JSON.stringify(list)); } catch { /* storage full: keep it for this session */ }
};
// a preset without its kit label / name, as the layer stores it
const bare = ({ kit, name, ...g }) => g;

/**
 * Brand kit gradients, the ones you saved, then the built-in ones. Saved gradients go to your
 * account's brand library when you're signed in (so every device has them), else this browser.
 */
function GradientPresets({ value, onChange }) {
  const kits = useBrand((st) => st.kits);
  const signedIn = useBrand((st) => st.status === 'ready');
  const library = useBrand((st) => st.library.savedGradients);
  const [local, setLocal] = useState(loadLocal);
  useEffect(() => {
    useBrand.getState().load();
  }, []);
  const saved = signedIn ? library || [] : local;
  const brand = brandGradients(kits);
  const use = (g) => onChange({ ...bare(g), type: value.type || g.type, angle: value.angle ?? g.angle, center: value.center || g.center });
  const save = () => {
    const g = bare(value);
    if (signedIn) return useBrand.getState().saveGradient(g);
    const next = [g, ...local.filter((x) => JSON.stringify(x) !== JSON.stringify(g))].slice(0, 16);
    setLocal(next);
    storeLocal(next);
  };
  const forget = (i) => {
    if (signedIn) return useBrand.getState().removeSavedGradient(i);
    const next = local.filter((_, j) => j !== i);
    setLocal(next);
    storeLocal(next);
  };
  const chip = (g, i, kind) => (
    <button key={`${kind}${i}`} type="button" className="uk-grad-preset" data-kind={kind}
      title={kind === 'brand' ? `${g.name || 'Brand gradient'} · ${g.kit}` : kind === 'saved' ? 'Saved gradient · right-click to remove' : 'Gradient preset'}
      aria-label={kind === 'brand' ? `Brand gradient ${i + 1}` : kind === 'saved' ? `Saved gradient ${i + 1}` : `Gradient preset ${i + 1}`}
      style={{ background: `${paintToCss({ ...g, type: 'linear', angle: 90 })}, ${CHECKER}` }}
      onClick={() => use(g)} onContextMenu={kind === 'saved' ? (e) => { e.preventDefault(); forget(i); } : undefined} />
  );
  return (
    <div className="uk-grad-presets" role="group" aria-label="Gradient presets">
      {brand.map((g, i) => chip(g, i, 'brand'))}
      {saved.map((g, i) => chip(g, i, 'saved'))}
      {BUILT_IN.map((g, i) => chip(g, i, 'built'))}
      <button type="button" className="uk-grad-preset add" title={signedIn ? 'Save this gradient to your brand library' : 'Save this gradient (this browser)'} aria-label="Save this gradient" onClick={save}>
        <Plus className="w-3 h-3" />
      </button>
    </div>
  );
}

/** The stop bar and settings of a gradient. */
export function GradientEditor({ value, onChange }) {
  const bar = useRef(null);
  const [sel, setSel] = useState(0);
  const stops = value.stops;
  const cur = Math.min(sel, stops.length - 1);
  const set = (patch) => onChange({ ...value, ...patch });
  const setStop = (i, patch) => set({ stops: stops.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const removeStop = (i) => {
    if (stops.length <= 2) return;
    set({ stops: stops.filter((_, j) => j !== i) });
    setSel(Math.max(0, i - 1));
  };
  const sorted = [...stops].sort((a, b) => a.pos - b.pos);
  const posAt = (clientX) => {
    const r = bar.current.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width));
  };
  // click the bar: a new stop there, in the colour the gradient already has at that point
  const addAt = (e) => {
    if (e.target !== bar.current) return;
    const pos = posAt(e.clientX);
    set({ stops: [...stops, { pos, color: sampleRamp(sorted, pos, value.blend) }] });
    setSel(stops.length);
  };
  // drag a stop along the bar; pull it well below the bar to remove it
  const dragStop = (e, i) => {
    e.preventDefault();
    e.stopPropagation();
    setSel(i);
    const r = bar.current.getBoundingClientRect();
    let gone = false;
    const move = (ev) => {
      gone = stops.length > 2 && ev.clientY > r.bottom + 40;
      onChange({ ...value, stops: stops.map((s, j) => (j === i ? { ...s, pos: Math.round(posAt(ev.clientX) * 1000) / 1000 } : s)) });
      bar.current?.parentElement?.toggleAttribute('data-removing', gone);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      bar.current?.parentElement?.removeAttribute('data-removing');
      if (gone) removeStop(i);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const s = stops[cur];
  const hasAngle = value.type === 'linear' || value.type === 'angular' || !value.type;
  const hasCenter = value.type !== 'linear' && !!value.type;
  const [cx, cy] = value.center || [0.5, 0.5];
  return (
    <div className="uk-grad">
      <div className="uk-grad-track">
        <div ref={bar} className="uk-grad-bar" style={{ background: `${paintToCss({ ...value, type: 'linear', angle: 90 })}, ${CHECKER}` }} onPointerDown={addAt}
          title="Click to add a colour stop" />
        {sorted.slice(0, -1).map((a, i) => {
          const b = sorted[i + 1];
          if (b.pos - a.pos < 0.02) return null;
          const m = a.mid ?? 0.5;
          const idx = stops.indexOf(a);
          return (
            <button key={`m${i}`} type="button" className="uk-grad-mid" style={{ left: `${(a.pos + (b.pos - a.pos) * m) * 100}%` }}
              aria-label={`Midpoint ${i + 1} at ${Math.round(m * 100)}%`} title="Midpoint · drag to move · double-click to reset"
              onDoubleClick={() => setStop(idx, { mid: undefined })}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') setStop(idx, { mid: Math.max(0.05, Math.min(0.95, m + (e.key === 'ArrowLeft' ? -0.05 : 0.05))) });
              }}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const move = (ev) => {
                  const u = posAt(ev.clientX);
                  const k = Math.max(0.05, Math.min(0.95, (u - a.pos) / (b.pos - a.pos)));
                  onChange({ ...value, stops: stops.map((st, j) => (j === idx ? { ...st, mid: Math.round(k * 100) / 100 } : st)) });
                };
                const up = () => {
                  window.removeEventListener('pointermove', move);
                  window.removeEventListener('pointerup', up);
                };
                window.addEventListener('pointermove', move);
                window.addEventListener('pointerup', up);
              }} />
          );
        })}
        {stops.map((st, i) => (
          <button key={i} type="button" className="uk-grad-stop" aria-pressed={i === cur} aria-label={`Colour stop ${i + 1} at ${Math.round(st.pos * 100)}%, opacity ${Math.round(alphaOf(st.color) * 100)}%`}
            title="Drag to move · drag down to remove" style={{ left: `${st.pos * 100}%`, '--c': st.color }}
            onPointerDown={(e) => dragStop(e, i)}
            onKeyDown={(e) => {
              if (e.key === 'Delete' || e.key === 'Backspace') removeStop(i);
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') setStop(i, { pos: Math.max(0, Math.min(1, st.pos + (e.key === 'ArrowLeft' ? -0.01 : 0.01) * (e.shiftKey ? 10 : 1))) });
            }} />
        ))}
      </div>
      {s && (
        <div className="uk-paint-row">
          <span className="uk-paint-lbl">Stop</span>
          <ColorButton value={s.color} alpha onChange={(c) => setStop(cur, { color: c })} className="uk-swatch uk-paint-chip" style={{ background: `linear-gradient(${s.color}, ${s.color}), ${CHECKER}` }} title="Stop colour">
            <span className="sr-only">Stop colour</span>
          </ColorButton>
          <ScrubbyNumber value={s.pos * 100} min={0} max={100} step={1} suffix="%" ariaLabel="Stop position" onChange={(v) => setStop(cur, { pos: v / 100 })} />
          <span className="flex-1" />
          <button type="button" className="uk-icon-btn uk-sm" aria-label="Remove stop" title="Remove stop" disabled={stops.length <= 2} onClick={() => removeStop(cur)}>
            <Trash2 className="uk-icon" strokeWidth={1.5} />
          </button>
        </div>
      )}
      {s && <OpacityRow color={s.color} label="Opacity" onChange={(c) => setStop(cur, { color: c })} />}
      <div className="uk-paint-row">
        {hasAngle && (
          <>
            <span className="uk-paint-lbl">Angle</span>
            <ScrubbyNumber value={value.angle ?? 90} min={-360} max={360} step={1} suffix="°" ariaLabel="Gradient angle" onChange={(v) => set({ angle: Math.round(v) })} />
          </>
        )}
        {hasCenter && (
          <>
            <span className="uk-paint-lbl">Centre</span>
            <ScrubbyNumber value={cx * 100} min={-50} max={150} step={1} suffix="%" ariaLabel="Centre X" onChange={(v) => set({ center: [v / 100, cy] })} />
            <ScrubbyNumber value={cy * 100} min={-50} max={150} step={1} suffix="%" ariaLabel="Centre Y" onChange={(v) => set({ center: [cx, v / 100] })} />
          </>
        )}
        <span className="flex-1" />
        <button type="button" className="uk-icon-btn uk-sm" aria-label="Reverse gradient" title="Reverse gradient"
          onClick={() => {
            // flipped, each segment's midpoint moves to the stop that now starts it, mirrored
            const flipped = sorted.map((st) => ({ ...st, pos: Math.round((1 - st.pos) * 1000) / 1000, mid: undefined })).reverse();
            for (let i = 0; i < flipped.length - 1; i++) {
              const m = sorted[sorted.length - 2 - i].mid;
              if (m != null) flipped[i].mid = Math.round((1 - m) * 100) / 100;
            }
            set({ stops: flipped });
          }}>
          <ArrowLeftRight className="uk-icon" strokeWidth={1.5} />
        </button>
      </div>
      <div className="uk-paint-row">
        <span className="uk-paint-lbl">Blend</span>
        <div className="uk-paint-seg" role="group" aria-label="Blend colours in">
          <button type="button" aria-pressed={value.blend !== 'oklab'} title="Mix colours in RGB" onClick={() => set({ blend: undefined })}>RGB</button>
          <button type="button" aria-pressed={value.blend === 'oklab'} title="Mix colours perceptually (smoother, no grey middle)" onClick={() => set({ blend: 'oklab' })}>Smooth</button>
        </div>
      </div>
      <GradientPresets value={value} onChange={onChange} />
    </div>
  );
}
