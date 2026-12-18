'use client';
/*
 * Effect Controls' mini timeline: the zoomable time window, its ruler and scroll bar, and one
 * keyframe lane per property row (lined up with the row on the left).
 *
 * A lane shows every keyframe time of its row (Position X and Y together). Drag a diamond to retime
 * it (snaps to frames, the playhead and other keyframes; Alt: no snapping), click it for its
 * popover, Shift / Ctrl-click to pick several, drag empty space to box-select.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { useOpenStudio as useStudio } from '../../../store';
import { upd } from '../common';
import { KeyframeIcon, useWidth } from '../keyframes/KeyframeIcon';
import { sideKind } from '../keyframes/ease';
import { rowTimes } from './sections';
import { localTime, projectTimeOf } from '../../../scope';

const S = useStudio.getState;
export const same = (a, b) => Math.abs(a - b) < 1 / 240;

/**
 * Keyframes moved, eased or deleted together with row `keys` at time t: [[key, index]].
 * With linking on (prefs.kfLinked), every property keyed at that moment joins in.
 */
export function targetsAt(keyframes, keys, t, linked) {
  const out = [];
  const pool = linked ? Object.keys(keyframes || {}) : keys;
  for (const k of pool) {
    const i = keyframes?.[k]?.findIndex((f) => Math.abs(f.t - t) < 1 / 120) ?? -1;
    if (i >= 0) out.push([k, i]);
  }
  return out;
}

/** The keyframe a row's diamond at time t stands for (its first key keyed there). */
export function frameOf(clip, row, t) {
  for (const k of row.keys) {
    const frames = clip.keyframes?.[k];
    const i = frames ? frames.findIndex((f) => Math.abs(f.t - t) < 1 / 120) : -1;
    if (i >= 0) return { k, i, frames, f: frames[i] };
  }
  return null;
}

/* ---- the time window ------------------------------------------------------------------------ */

/**
 * The visible part of the clip, [from, to] in clip seconds. Ctrl / ⌘ + wheel zooms around the
 * pointer, a sideways wheel or Shift + wheel pans; at most 4 frames fill the width.
 * Elements that show this window carry data-timeview.
 */
export function useTimeView(clip, fps) {
  const dur = Math.max(1e-3, clip.duration);
  const minSpan = Math.min(dur, Math.max(4 / fps, 0.04));
  const [view, setView] = useState(null); // null = whole clip
  const clamp = ([a, b]) => {
    const span = Math.min(dur, Math.max(minSpan, b - a));
    const from = Math.max(0, Math.min(dur - span, a));
    return [from, from + span];
  };
  const range = clamp(view ?? [0, dur]);
  const whole = range[1] - range[0] >= dur - 1e-6;
  const live = useRef({});
  live.current = { range, dur, clamp };

  const zoomAround = (factor, anchor) =>
    setView((v) => {
      const { clamp: c, dur: d } = live.current;
      const [a, b] = c(v ?? [0, d]);
      const at = anchor ?? (a + b) / 2;
      const f = (at - a) / (b - a);
      const span = (b - a) * factor;
      const next = c([at - f * span, at - f * span + span]);
      return next[1] - next[0] >= d - 1e-6 ? null : next;
    });
  const panTo = (from) => setView((v) => {
    const { clamp: c, dur: d } = live.current;
    const [a, b] = c(v ?? [0, d]);
    return c([from, from + (b - a)]);
  });

  const node = useRef(null);
  const wheelRef = useCallback((el) => {
    if (node.current === el) return;
    node.current?.removeEventListener('wheel', node.current.__tv);
    node.current = el;
    if (!el) return;
    el.__tv = (e) => {
      const host = e.target.closest?.('[data-timeview]');
      if (!host) return;
      const { range: [a, b] } = live.current;
      const r = host.getBoundingClientRect();
      const w = Math.max(1, r.width);
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoomAround(Math.exp(e.deltaY * 0.0025), a + ((e.clientX - r.left) / w) * (b - a));
      } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        const d = (e.shiftKey ? e.deltaY : e.deltaX) || e.deltaY;
        panTo(a + (d / w) * (b - a));
      }
    };
    el.addEventListener('wheel', el.__tv, { passive: false });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return { range, whole, zoomBy: (f) => zoomAround(f), panTo, reset: () => setView(null), wheelRef };
}

const STEPS = [1, 2, 5, 10, 15]; // frames
const SEC_STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];

/** Time ticks over the visible window; click or drag to move the playhead. */
export function Ruler({ clip, local, range, fps }) {
  const [ref, width] = useWidth(200);
  const [a, b] = range;
  const span = b - a;
  const most = Math.max(2, Math.floor(width / 46));
  const frameStep = STEPS.find((n) => span / (n / fps) <= most);
  const inFrames = frameStep && frameStep / fps < 0.1;
  const step = inFrames ? frameStep / fps : SEC_STEPS.find((s) => span / s <= most) || 600;
  const ticks = [];
  for (let t = Math.ceil(a / step - 1e-6) * step; t <= b + 1e-6; t += step) ticks.push(t);
  const label = (t) => (inFrames ? `${Math.round(t * fps)}f` : step < 1 ? `${t.toFixed(step < 0.5 ? 2 : 1)}s` : `${Math.round(t)}s`);
  const scrub = (e) => {
    const r = ref.current.getBoundingClientRect();
    const go = (ev) => S().scrubTo(projectTimeOf(clip, Math.max(0, Math.min(clip.duration, a + ((ev.clientX - r.left) / r.width) * span))));
    go(e);
    const up = () => {
      window.removeEventListener('pointermove', go);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', go);
    window.addEventListener('pointerup', up);
  };
  return (
    <div ref={ref} className="ec-ruler" data-timeview onPointerDown={scrub} title="Click or drag to move the playhead · Ctrl / ⌘ + wheel to zoom">
      {ticks.map((t) => (
        <span key={t.toFixed(5)} className="ec-ruler-tick" style={{ left: `${((t - a) / span) * 100}%` }}>{label(t)}</span>
      ))}
      {local >= a && local <= b && <span className="ec-play" style={{ left: `${((local - a) / span) * 100}%` }} />}
    </div>
  );
}

/** Which part of the clip is in view; drag the thumb to pan. Only shown while zoomed in. */
export function ScrollBar({ dur, range, onPan }) {
  const ref = useRef(null);
  const [a, b] = range;
  const drag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const r = ref.current.getBoundingClientRect();
    const x0 = e.clientX, a0 = a;
    const move = (ev) => onPan(a0 + ((ev.clientX - x0) / r.width) * dur);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div
      ref={ref}
      className="ec-scroll"
      onPointerDown={(e) => {
        if (e.target !== ref.current) return;
        const r = ref.current.getBoundingClientRect();
        onPan(((e.clientX - r.left) / r.width) * dur - (b - a) / 2);
      }}
    >
      <span className="ec-scroll-thumb" style={{ left: `${(a / dur) * 100}%`, width: `${((b - a) / dur) * 100}%` }} onPointerDown={drag} />
    </div>
  );
}

/* ---- one row's lane -------------------------------------------------------------------------- */

/**
 * picked: times picked on this row; onPick(t): Shift / Ctrl-click toggles one; onOpen(t, el): a
 * plain click (the popover); onGroupDrag(phase, dt): when several are picked and this is one.
 */
export function Lane({ clip, row, range, fps, local, linked, picked, onPick, onOpen, onGroupDrag }) {
  const ref = useRef(null);
  const [v0, v1] = range;
  const span = Math.max(1e-6, v1 - v0);
  const pct = (t) => `${((t - v0) / span) * 100}%`;
  const times = rowTimes(clip, row);
  const snaps = useMemo(() => [...new Set(Object.values(clip.keyframes || {}).flat().map((f) => f.t))], [clip.keyframes]);

  const drag = (t0) => (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.shiftKey || e.ctrlKey || e.metaKey) return onPick(t0);
    const el = e.currentTarget;
    const r = ref.current.getBoundingClientRect();
    const x0 = e.clientX;
    let moved = false;
    // one of several picked keyframes: they all move together
    if (onGroupDrag && picked.some((t) => same(t, t0))) {
      const move = (ev) => {
        if (!moved && Math.abs(ev.clientX - x0) < 3) return;
        if (!moved) onGroupDrag('start', 0);
        moved = true;
        onGroupDrag('move', ((ev.clientX - x0) / r.width) * span);
      };
      const up = (ev) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        if (moved) onGroupDrag('end', ((ev.clientX - x0) / r.width) * span);
        else onOpen(t0, el);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      return;
    }
    let cur = t0;
    const move = (ev) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      if (!moved) S().beginGesture();
      moved = true;
      let t = v0 + ((ev.clientX - r.left) / r.width) * span;
      if (!ev.altKey) {
        const px = (tt) => ((tt - v0) / span) * r.width;
        const targets = [localTime(clip), ...snaps.filter((s) => !same(s, t0))];
        const hit = targets.find((s) => Math.abs(px(s) - px(t)) < 6);
        t = hit ?? Math.round(t * fps) / fps;
      }
      t = Math.max(0, Math.min(clip.duration, t));
      const from = cur;
      cur = t;
      upd(clip, (c) => {
        for (const [k, j] of targetsAt(c.keyframes, row.keys, from, linked)) {
          const list = c.keyframes[k];
          // a keyframe can't jump over its own neighbours
          const lo = j > 0 ? list[j - 1].t + 1 / fps : 0;
          const hi = j < list.length - 1 ? list[j + 1].t - 1 / fps : c.duration;
          list[j].t = Math.max(lo, Math.min(hi, t));
        }
      }, `lane:${row.id}`);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!moved) return onOpen(t0, el);
      S().endGesture();
      S().scrubTo(projectTimeOf(clip, cur));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const main = clip.keyframes?.[row.keys.find((k) => clip.keyframes?.[k]?.length)] || [];
  return (
    <div ref={ref} className="ec-lane" data-timeview data-range={`${v0},${v1}`}>
      {local >= v0 && local <= v1 && <span className="ec-play" style={{ left: pct(local) }} />}
      {times.map((t, n) => {
        if (t < v0 - span * 0.03 || t > v1 + span * 0.03) return null;
        const i = main.findIndex((f) => same(f.t, t));
        const list = i >= 0 ? main : frameOf(clip, row, t)?.frames || main;
        const j = i >= 0 ? i : list.findIndex((f) => same(f.t, t));
        const on = picked.some((p) => same(p, t));
        return (
          <button
            type="button"
            key={n}
            className="ec-kf"
            data-row={row.id}
            data-t={t}
            style={{ left: pct(t) }}
            onPointerDown={drag(t)}
            aria-label={`${row.label} keyframe at ${t.toFixed(2)}s`}
            aria-pressed={on}
          >
            <KeyframeIcon size={11} inKind={sideKind(list, j, 'in')} outKind={sideKind(list, j, 'out')} selected={on} />
          </button>
        );
      })}
    </div>
  );
}
