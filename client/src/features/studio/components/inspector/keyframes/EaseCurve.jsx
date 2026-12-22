'use client';

import { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { ease as easeAt } from '../../../model';
import { SPRINGS, SPRING_LIMITS, springEase, springOf } from '@framity/shared/studio/easing';
import { Slider } from '../../ui';
import { useOpenStudio as useStudio } from '../../../store';
import { BASICS, FAMILIES, curveOf, fmtCurve, isPhysics, normalizeCurve, parseCurve, sameEase, samplePoints, speedProfile } from './ease';
import { useWidth } from './KeyframeIcon';

const pathOf = (pts, X, Y) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join('');

/**
 * The curve of one segment (this keyframe -> the next), on the classic 0..1 easing square.
 * Drag the two handles; near flat they snap to "eased" (speed 0), Shift keeps them flat so only
 * the influence changes, Alt turns snapping off. Room above and below for overshoot.
 */
export function EaseCurve({ value, onChange }) {
  const [wrap, w] = useWidth(260);
  const svg = useRef(null);
  const range = useRef(null); // the y range, frozen while dragging so the graph doesn't jump
  const [drag, setDrag] = useState(null);
  const c = curveOf(value);
  const bez = Array.isArray(c) ? c : null;

  const padX = 14;
  const pw = w - padX * 2;
  const uh = Math.round(Math.min(pw * 0.62, 190)); // height of the 0..1 box
  let [lo, hi] = [-0.32, 1.32];
  if (bez) {
    lo = Math.min(lo, bez[1] - 0.12, bez[3] - 0.12);
    hi = Math.max(hi, bez[1] + 0.12, bez[3] + 0.12);
  }
  if (drag && range.current) [lo, hi] = range.current;
  const H = Math.round((hi - lo) * uh);
  const X = (x) => padX + x * pw;
  const Y = (y) => (hi - y) * uh;

  const start = (i) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    range.current = [Math.min(lo, -0.6), Math.max(hi, 1.6)];
    setDrag(i);
    const r = svg.current.getBoundingClientRect();
    const [flo, fhi] = range.current;
    const move = (ev) => {
      let x = Math.max(0, Math.min(1, (ev.clientX - r.left - padX) / pw));
      let y = fhi - (ev.clientY - r.top) / uh;
      y = Math.max(flo, Math.min(fhi, y));
      const flat = i === 0 ? 0 : 1;
      if (ev.shiftKey) y = flat; // influence only
      else if (!ev.altKey && Math.abs(y - flat) < 0.04) y = flat; // snap to eased
      const next = [...bez];
      next[i * 2] = x;
      next[i * 2 + 1] = y;
      // raw while dragging: normalising a momentarily straight curve to 'linear' would snap the handles to the corners
      onChange(next.map((v) => Math.round(v * 1000) / 1000), 'curve');
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrag(null);
      range.current = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const pts = samplePoints(value, 64);
  const speed = speedProfile(value, 60);
  const sh = uh * 0.28; // speed shadow height

  return (
    <div ref={wrap} className="st-ease">
      <svg ref={svg} width={w} height={H} className="block select-none" style={{ touchAction: 'none' }}>
        {/* the 0..1 box with quarter lines */}
        <rect x={X(0)} y={Y(1)} width={pw} height={uh} fill="var(--s-bg)" stroke="var(--s-line)" />
        {[0.25, 0.5, 0.75].map((g) => (
          <g key={g} stroke="var(--s-line)" strokeDasharray="2 3">
            <line x1={X(g)} x2={X(g)} y1={Y(1)} y2={Y(0)} />
            <line x1={X(0)} x2={X(1)} y1={Y(g)} y2={Y(g)} />
          </g>
        ))}
        {/* speed: where the motion is fast (tall) or slow (flat) */}
        <path d={`M${X(0)},${Y(0)}${speed.map(([x, v]) => `L${X(x).toFixed(1)},${(Y(0) - v * sh).toFixed(1)}`).join('')}L${X(1)},${Y(0)}Z`} fill="var(--s-accent)" opacity="0.1" />
        {/* linear, for reference */}
        <line x1={X(0)} y1={Y(0)} x2={X(1)} y2={Y(1)} stroke="var(--s-faint)" strokeDasharray="3 4" opacity="0.6" />
        {bez && (
          <g stroke="var(--s-dim)" strokeWidth="1.2">
            <line x1={X(0)} y1={Y(0)} x2={X(bez[0])} y2={Y(bez[1])} />
            <line x1={X(1)} y1={Y(1)} x2={X(bez[2])} y2={Y(bez[3])} />
          </g>
        )}
        <path d={pathOf(pts, X, Y)} fill="none" stroke="var(--s-accent)" strokeWidth="2.2" strokeLinejoin="round" />
        <circle cx={X(0)} cy={Y(0)} r="3" fill="var(--s-text)" />
        <circle cx={X(1)} cy={Y(1)} r="3" fill="var(--s-text)" />
        {bez && [0, 1].map((i) => (
          <g key={i} onPointerDown={start(i)} style={{ cursor: drag === i ? 'grabbing' : 'grab' }}>
            {/* big invisible hit area for fingers */}
            <circle cx={X(bez[i * 2])} cy={Y(bez[i * 2 + 1])} r="16" fill="transparent" />
            <circle cx={X(bez[i * 2])} cy={Y(bez[i * 2 + 1])} r={drag === i ? 7 : 6} fill="var(--s-panel)" stroke="var(--s-accent)" strokeWidth="2" />
          </g>
        ))}
        {bez && (
          <g fontSize="10" fill="var(--s-faint)" style={{ fontVariantNumeric: 'tabular-nums' }}>
            <text x={X(0) + 4} y={Y(0) - 5}>out {Math.round(bez[0] * 100)}%</text>
            <text x={X(1) - 4} y={Y(1) + 13} textAnchor="end">in {Math.round((1 - bez[2]) * 100)}%</text>
          </g>
        )}
      </svg>
      <MotionPreview value={value} />
      {bez ? (
        <CurveInput value={bez} onChange={(v) => onChange(normalizeCurve(v))} />
      ) : (
        <p className="st-label mt-1.5">
          {c === null ? 'Hold: the value stays put, then jumps at the next keyframe.' : 'A physics curve (it bounces more than one bezier can draw).'}
          {' '}
          <button type="button" className="underline underline-offset-2" style={{ color: 'var(--s-accent-text)' }} onClick={() => onChange([0.333, 0, 0.667, 1])}>Edit as a curve</button>
        </p>
      )}
    </div>
  );
}

/** A dot travelling with the curve, and a faint one at constant speed to compare against. */
function MotionPreview({ value }) {
  const dot = useRef(null);
  const ghost = useRef(null);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    let raf = 0;
    const t0 = performance.now();
    const MOVE = 1100, REST = 450;
    const tick = (now) => {
      const cycle = (now - t0) % ((MOVE + REST) * 2);
      const leg = cycle < MOVE + REST ? 0 : 1; // there and back
      const p = Math.min(1, (cycle % (MOVE + REST)) / MOVE);
      const k = easeAt(value, p);
      const pos = leg ? 1 - k : k;
      const lin = leg ? 1 - p : p;
      if (dot.current) dot.current.style.left = `calc(${(pos * 100).toFixed(2)}% - 6px)`;
      if (ghost.current) ghost.current.style.left = `calc(${(lin * 100).toFixed(2)}% - 4px)`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return (
    <div className="st-ease-track" title="Preview: the bright dot moves with this curve, the faint one at constant speed">
      <span ref={ghost} className="st-ease-ghost" />
      <span ref={dot} className="st-ease-dot" />
    </div>
  );
}

/** The curve as cubic-bezier(…): type or paste one (from cubic-bezier.com, CSS, Figma…). */
function CurveInput({ value, onChange }) {
  const [draft, setDraft] = useState(null);
  const [bad, setBad] = useState(false);
  const commit = () => {
    if (draft == null) return;
    const c = parseCurve(draft);
    if (c) onChange(c);
    setBad(!c);
    setDraft(null);
  };
  return (
    <input
      className="st-input st-ease-code"
      spellCheck={false}
      aria-label="Curve as cubic-bezier"
      title="Type or paste a cubic-bezier(x1, y1, x2, y2)"
      style={bad ? { borderColor: 'var(--s-danger)' } : undefined}
      value={draft ?? fmtCurve(value)}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        setDraft(e.target.value);
        setBad(false);
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setDraft(null);
          e.currentTarget.blur();
        }
      }}
    />
  );
}

/* ---- presets ------------------------------------------------------------------------------ */

function Thumb({ value }) {
  const W = 38, H = 26, p = 3;
  const c = curveOf(value);
  let lo = -0.15, hi = 1.15;
  for (const [, y] of samplePoints(value, 24)) {
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  const X = (x) => p + x * (W - p * 2);
  const Y = (y) => p + ((hi - y) / (hi - lo)) * (H - p * 2);
  return (
    <svg width={W} height={H} aria-hidden="true">
      <line x1={X(0)} y1={Y(0)} x2={X(1)} y2={Y(0)} stroke="var(--s-line)" />
      <line x1={X(0)} y1={Y(1)} x2={X(1)} y2={Y(1)} stroke="var(--s-line)" />
      <path d={c === null ? `M${X(0)},${Y(0)}L${X(1)},${Y(0)}L${X(1)},${Y(1)}` : pathOf(samplePoints(value, 24), X, Y)} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

function Preset({ name, value, current, onPick }) {
  return (
    <button type="button" className="st-ease-preset" aria-pressed={sameEase(value, current)} title={name} aria-label={name} onClick={() => onPick(value)}>
      <Thumb value={value} />
    </button>
  );
}

/**
 * A preset library like Flow's: the basics, then Penner's families as In / Out / In-Out,
 * then the user's own saved curves (kept on this device).
 */
export function EasePresets({ value, onPick, onTune = onPick, onFit }) {
  const saved = useStudio((s) => s.prefs.easePresets) || [];
  const setPref = useStudio((s) => s.setPref);
  const canSave = Array.isArray(curveOf(value)) && !saved.some((p) => sameEase(p.curve, value)) && ![...BASICS, ...FAMILIES].some((row) => row.slice(1).some((v) => sameEase(v, value)));
  const save = () => setPref('easePresets', [...saved, { id: `e${Date.now().toString(36)}`, curve: curveOf(value) }].slice(-12));
  const remove = (id) => setPref('easePresets', saved.filter((p) => p.id !== id));

  return (
    <div className="st-ease-lib">
      <div className="st-ease-row">
        {BASICS.map(([name, v]) => (
          <button key={name} type="button" className="st-ease-basic" aria-pressed={sameEase(v, value)} onClick={() => onPick(v)}>
            <Thumb value={v} />
            <span>{name}</span>
          </button>
        ))}
      </div>
      <div className="st-ease-grid" role="group" aria-label="Easing presets">
        <span />
        <span className="st-ease-col">In</span>
        <span className="st-ease-col">Out</span>
        <span className="st-ease-col">In-out</span>
        {FAMILIES.map(([fam, a, b, c]) => (
          <FamilyRow key={fam} fam={fam} list={[[`${fam} in`, a], [`${fam} out`, b], [`${fam} in-out`, c]]} value={value} onPick={onPick} />
        ))}
      </div>
      <Springs value={value} onTune={onTune} onFit={onFit} />
      <div className="st-ease-saved">
        <span className="st-ease-col !text-left">Saved</span>
        <div className="flex flex-wrap gap-1">
          {saved.map((p, i) => (
            <span key={p.id} className="st-ease-saved-item">
              <Preset name={`Saved curve ${i + 1}: ${fmtCurve(p.curve)}`} value={p.curve} current={value} onPick={onPick} />
              <button type="button" className="st-ease-x" title="Remove this saved curve" aria-label="Remove saved curve" onClick={() => remove(p.id)}><X className="w-2.5 h-2.5" /></button>
            </span>
          ))}
          <button type="button" className="st-ease-preset st-ease-add" disabled={!canSave} title={canSave ? 'Save this curve to your presets' : isPhysics(value) ? 'Physics curves are already presets' : 'Shape a custom curve to save it'} aria-label="Save curve" onClick={save}>
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

const SPRING_ROWS = [
  ['Stiffness', 'How hard it is pulled to the next keyframe: higher is faster'],
  ['Damping', 'How soon the swing dies out: lower bounces more'],
  ['Mass', 'How heavy it is: higher is slower and swings wider'],
];
/** Spring easing: presets, and its three numbers once one is on (they apply while you drag). */
function Springs({ value, onTune, onFit }) {
  const [now, setNow] = useState(value);
  const s = springOf(now);
  const v = s && [s.stiffness, s.damping, s.mass];
  const use = (e) => {
    setNow(e);
    onTune(e);
  };
  return (
    <div className="st-ease-saved">
      <span className="st-ease-col !text-left" title="Moves like something on a spring, in real time: the same numbers as Figma and Framer Motion">Spring</span>
      <div className="flex flex-col gap-1 min-w-0 flex-1">
        <div className="flex flex-wrap gap-1">
          {SPRINGS.map(([name, n]) => <Preset key={name} name={`${name} spring (${n.join(', ')})`} value={springEase(n)} current={now} onPick={use} />)}
        </div>
        {v && SPRING_ROWS.map(([label, tip], i) => {
          const [min, max] = Object.values(SPRING_LIMITS)[i];
          return (
            <div key={label} title={tip}>
              <Slider label={label} value={v[i]} min={min} max={i === 1 ? 60 : max} step={i === 2 ? 0.1 : 1} onChange={(x) => use(springEase(v.map((n, j) => (j === i ? x : n)), s.reversed))} />
            </div>
          );
        })}
        {v && onFit && (
          <button type="button" className="st-btn sm" onClick={() => onFit(s.rest)} title="Moves the next keyframe to where the spring comes to rest, so none of its swing is cut short">
            Give it the time it needs ({s.rest.toFixed(2)} s)
          </button>
        )}
      </div>
    </div>
  );
}

function FamilyRow({ fam, list, value, onPick }) {
  return (
    <>
      <span className="st-ease-fam">{fam}</span>
      {list.map(([name, v]) => <Preset key={name} name={name} value={v} current={value} onPick={onPick} />)}
    </>
  );
}
