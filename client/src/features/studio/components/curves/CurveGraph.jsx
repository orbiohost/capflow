'use client';

/*
 * The graph inside the Curve window: the clip's animated properties over time, Resolve / After
 * Effects style.
 *   Value graph  each property's value. Drag a keyframe: time (snaps to frames and the playhead)
 *                and value; Shift locks the drag to one axis, Alt turns snapping off. Selected
 *                keyframes show their bezier handles: drag them to shape the motion. A smooth
 *                keyframe keeps its two handles in line; Alt splits them.
 *   Speed graph  how fast each property changes. Drag a handle up / down for the speed at the
 *                keyframe, sideways for its influence (Shift: influence only).
 * Properties with the same unit share a scale; others get their own, so all of them fill the height.
 * Empty space: drag to box-select (Shift adds), click to move the playhead. Wheel zooms time around
 * the pointer, Shift+wheel pans; on touch, pinch zooms and two fingers pan.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { valueAt } from '../../model';
import { useOpenStudio as useStudio } from '../../store';
import { mutateComp } from '../../advanced/comp';
import { influenceOf, isContinuous, realSlope, setRealSlope, sideKind } from '../inspector/keyframes/ease';
import { KeyframeIcon } from '../inspector/keyframes/KeyframeIcon';
import { fitRange, handleFraction, influenceAt, niceTicks, setHandle, valueHandles } from './graphMath';

const S = useStudio.getState;
const PAD = { l: 48, r: 12, t: 12, b: 22 };
const H_DIFF = 1e-4; // seconds either side for the speed's finite difference
export const sameT = (a, b) => Math.abs(a - b) < 1 / 240;
export const selHas = (sel, k, t) => sel.some((s) => s.k === k && sameT(s.t, t));

function useSize() {
  const ref = useRef(null);
  const [size, setSize] = useState({ w: 600, h: 260 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.max(200, Math.round(e.contentRect.width)), h: Math.max(120, Math.round(e.contentRect.height)) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

const fmtNum = (v) => (Math.abs(v) >= 100 ? Math.round(v) : Math.abs(v) >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100);

/**
 * items: [{ k, label, color, unit: { scale, suffix }, group, siblings: keys moved in time with it }]
 * view: [from, to] in clip seconds. sel: [{ k, t }].
 */
export function CurveGraph({ clip, path, items, mode, view, setView, sel, setSel, fps, local, coarse }) {
  const [wrap, { w, h }] = useSize();
  const svg = useRef(null);
  const frozen = useRef(null); // the y ranges, held still during a drag
  const [marquee, setMarquee] = useState(null);
  const [drag, setDrag] = useState(false);
  const dur = Math.max(1e-3, clip.duration);
  const [v0, v1] = view;
  const vspan = Math.max(1e-6, v1 - v0);
  const pw = Math.max(10, w - PAD.l - PAD.r);
  const ph = Math.max(10, h - PAD.t - PAD.b);
  const X = (t) => PAD.l + ((t - v0) / vspan) * pw;
  const T = (px) => v0 + ((px - PAD.l) / pw) * vspan;
  const speed = mode === 'speed';
  const live = useRef({});

  // ---- the curves -------------------------------------------------------------------------
  const N = Math.max(60, Math.round(pw / 2));
  const keyTimes = items.flatMap((it) => (clip.keyframes[it.k] || []).map((f) => f.t));
  const ts = [];
  for (let i = 0; i <= N; i++) {
    const t = v0 + (i / N) * vspan;
    // right on a keyframe the speed's finite difference would straddle a jump (hold): skip
    if (!speed || !keyTimes.some((k) => Math.abs(k - t) < 2.5e-4)) ts.push(t);
  }
  for (const t of keyTimes) ts.push(t - 3e-4, t + 3e-4, ...(speed ? [] : [t]));
  const times = [...new Set(ts)].filter((t) => t >= Math.max(0, v0) && t <= Math.min(dur, v1)).sort((a, b) => a - b);
  const valOf = (it, t) => valueAt(clip, it.k, t) * it.unit.scale;
  const speedOf = (it, t) => {
    const a = Math.max(0, t - H_DIFF), b = Math.min(dur, t + H_DIFF);
    return b > a ? ((valueAt(clip, it.k, b) - valueAt(clip, it.k, a)) / (b - a)) * it.unit.scale : 0;
  };
  const series = items.map((it) => ({ it, pts: times.map((t) => [t, speed ? speedOf(it, t) : valOf(it, t)]) }));

  // handles of the selected keyframes, in shown units
  const handles = [];
  for (const it of items) {
    const frames = clip.keyframes[it.k] || [];
    frames.forEach((f, i) => {
      if (!selHas(sel, it.k, f.t)) return;
      if (!speed) {
        for (const hv of valueHandles(frames, i)) handles.push({ it, i, side: hv.side, kt: f.t, ky: f.v * it.unit.scale, hx: hv.t, hy: hv.v * it.unit.scale });
        return;
      }
      for (const side of ['in', 'out']) {
        const inf = influenceOf(frames, i, side);
        const sp = realSlope(frames, i, side);
        if (inf == null || sp == null) continue;
        const seg = side === 'out' ? i : i - 1;
        const segT = frames[seg + 1].t - frames[seg].t;
        const y = sp * it.unit.scale;
        handles.push({ it, i, side, kt: f.t, ky: y, hx: f.t + (side === 'out' ? 1 : -1) * inf * segT, hy: y });
      }
    });
  }

  // one y range per unit group
  let ranges = frozen.current;
  if (!ranges) {
    const vals = new Map();
    for (const s of series) {
      const list = vals.get(s.it.group) || [];
      for (const p of s.pts) list.push(p[1]);
      vals.set(s.it.group, list);
    }
    for (const hd of handles) vals.get(hd.it.group)?.push(hd.hy);
    ranges = new Map([...vals].map(([g, list]) => [g, fitRange(list, 0.1, speed ? 2 : 1)]));
  }
  const Y = (g, v) => {
    const [lo, hi] = ranges.get(g) || [0, 1];
    return PAD.t + ((hi - v) / (hi - lo)) * ph;
  };
  const V = (g, py) => {
    const [lo, hi] = ranges.get(g) || [0, 1];
    return hi - ((py - PAD.t) / ph) * (hi - lo);
  };
  // the axis shows the first selected keyframe's property, else the first one
  const axisItem = items.find((it) => sel.some((s) => s.k === it.k)) || items[0];
  const keyY = (it, frames, i) => {
    if (!speed) return Y(it.group, frames[i].v * it.unit.scale);
    const side = i < frames.length - 1 ? 'out' : 'in';
    const sp = realSlope(frames, i, side);
    return Y(it.group, sp != null ? sp * it.unit.scale : speedOf(it, frames[i].t + (side === 'out' ? 3e-4 : -3e-4)));
  };

  live.current = { clip, items, sel, view, ranges, speed };

  // ---- editing --------------------------------------------------------------------------------
  const rect = () => svg.current.getBoundingClientRect();
  /** A drag: onMove(px, py, ev) with the first move making an undo step; onEnd(moved). */
  const startDrag = (e, onMove, onEnd) => {
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX, y0 = e.clientY;
    let moved = false;
    frozen.current = live.current.ranges;
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
      if (!moved) {
        S().checkpoint();
        setDrag(true);
      }
      moved = true;
      const r = rect();
      onMove(ev.clientX - r.left, ev.clientY - r.top, ev, ev.clientX - x0, ev.clientY - y0);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      frozen.current = null;
      setDrag(false);
      onEnd?.(moved);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const editClip = (fn) => mutateComp(path, (cd) => {
    const c = cd.clips.find((x) => x.id === clip.id);
    if (c) fn(c);
  });

  const onKey = (e, it, i) => {
    if (e.button !== 0) return;
    const frames = clip.keyframes[it.k];
    const t0 = frames[i].t;
    const isSel = selHas(sel, it.k, t0);
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      e.stopPropagation();
      setSel(isSel ? sel.filter((s) => !(s.k === it.k && sameT(s.t, t0))) : [...sel, { k: it.k, t: t0 }]);
      return;
    }
    const chosen = isSel ? sel : [{ k: it.k, t: t0 }];
    if (!isSel) setSel(chosen);
    if (clip.locked) return e.stopPropagation();

    // what moves: the chosen keyframes (time and value) and their row's other keys at that time (time)
    const byK = new Map(items.map((x) => [x.k, x]));
    const moving = [];
    const add = (k, t, withValue) => {
      const fr = clip.keyframes[k];
      const j = fr ? fr.findIndex((f) => sameT(f.t, t)) : -1;
      if (j < 0) return;
      const m = moving.find((x) => x.k === k && x.i === j);
      if (m) m.withValue ||= withValue;
      else moving.push({ k, i: j, t0: fr[j].t, v0: fr[j].v, withValue });
    };
    for (const s of chosen) {
      add(s.k, s.t, true);
      for (const k of byK.get(s.k)?.siblings || []) add(k, s.t, false);
    }
    // keyframes can't pass the ones that stay
    let lo = -Infinity, hi = Infinity;
    for (const m of moving) {
      const fr = clip.keyframes[m.k];
      const still = (j) => j >= 0 && j < fr.length && !moving.some((x) => x.k === m.k && x.i === j);
      lo = Math.max(lo, -m.t0, still(m.i - 1) ? fr[m.i - 1].t + 1 / fps - m.t0 : -Infinity);
      hi = Math.min(hi, dur - m.t0, still(m.i + 1) ? fr[m.i + 1].t - 1 / fps - m.t0 : Infinity);
    }
    let applied = 0;
    startDrag(e, (px, py, ev, dx, dy) => {
      const lockT = ev.shiftKey && Math.abs(dy) > Math.abs(dx);
      const lockV = ev.shiftKey && !lockT;
      let nt = T(px);
      if (!ev.altKey) {
        const play = S().time - clip.start;
        nt = Math.abs(X(nt) - X(play)) < 6 ? play : Math.round(nt * fps) / fps;
      }
      const dt = lockT ? 0 : Math.max(lo, Math.min(hi, nt - t0));
      const dpx = speed || lockV ? 0 : dy;
      editClip((c) => {
        for (const m of moving) {
          const f = c.keyframes?.[m.k]?.[m.i];
          if (!f) continue;
          f.t = m.t0 + dt;
          const x = byK.get(m.k);
          if (m.withValue && x && typeof m.v0 === 'number' && dpx) {
            const shown = V(x.group, Y(x.group, m.v0 * x.unit.scale) + dpx);
            f.v = Math.round((shown / x.unit.scale) * 1e5) / 1e5;
          }
        }
      });
      if (!sameT(dt, applied)) setSel(chosen.map((s) => ({ ...s, t: s.t + dt })));
      applied = dt;
    }, (moved) => {
      if (!moved) S().scrubTo(clip.start + t0);
    });
  };

  const onHandle = (e, hd) => {
    if (e.button !== 0) return;
    const frames = clip.keyframes[hd.it.k];
    const smooth = isContinuous(frames, hd.i);
    const other = hd.side === 'out' ? 'in' : 'out';
    const sc = hd.it.unit.scale;
    startDrag(e, (px, py, ev) => {
      const t = T(px);
      const linked = smooth && !ev.altKey;
      if (!speed) {
        const { x, y } = handleFraction(frames, hd.i, hd.side, t, V(hd.it.group, py) / sc);
        editClip((c) => setHandle(c.keyframes[hd.it.k], hd.i, hd.side, x, y, linked));
        return;
      }
      const inf = influenceAt(frames, hd.i, hd.side, t);
      editClip((c) => {
        const fr = c.keyframes[hd.it.k];
        const sp = ev.shiftKey ? realSlope(fr, hd.i, hd.side) : V(hd.it.group, py) / sc;
        setRealSlope(fr, hd.i, hd.side, sp, inf);
        if (linked) setRealSlope(fr, hd.i, other, sp);
      });
    });
  };

  // ---- empty space: box select, click to seek, pinch -----------------------------------------
  const touches = useRef(new Map());
  const pinch = useRef(null);
  const onBackground = (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (e.pointerType === 'touch') {
      touches.current.set(e.pointerId, e.clientX);
      if (touches.current.size === 2) {
        const [a, b] = [...touches.current.values()];
        const r = rect();
        pinch.current = { d: Math.max(20, Math.abs(a - b)), mid: T((a + b) / 2 - r.left), view: live.current.view };
        setMarquee(null);
        return;
      }
    }
    const r = rect();
    const x0 = e.clientX - r.left, y0 = e.clientY - r.top;
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    const base = additive ? sel : [];
    const pts = [];
    for (const it of items) {
      const frames = clip.keyframes[it.k] || [];
      frames.forEach((f, i) => pts.push({ k: it.k, t: f.t, x: X(f.t), y: keyY(it, frames, i) }));
    }
    let moved = false;
    e.preventDefault();
    const move = (ev) => {
      if (pinch.current) {
        if (ev.pointerType !== 'touch' || !touches.current.has(ev.pointerId)) return;
        touches.current.set(ev.pointerId, ev.clientX);
        const [a, b] = [...touches.current.values()];
        const p = pinch.current;
        const span = (p.view[1] - p.view[0]) * (p.d / Math.max(20, Math.abs(a - b)));
        const rr = rect();
        const midNow = (a + b) / 2 - rr.left;
        const from = p.mid - ((midNow - PAD.l) / pw) * span;
        setView(clampView(from, from + span, dur, fps));
        return;
      }
      const rr = rect();
      const x1 = ev.clientX - rr.left, y1 = ev.clientY - rr.top;
      if (!moved && Math.hypot(x1 - x0, y1 - y0) < 4) return;
      moved = true;
      const bx = Math.min(x0, x1), by = Math.min(y0, y1), bw = Math.abs(x1 - x0), bh = Math.abs(y1 - y0);
      setMarquee({ x: bx, y: by, w: bw, h: bh });
      const hit = pts.filter((p) => p.x >= bx - 5 && p.x <= bx + bw + 5 && p.y >= by - 5 && p.y <= by + bh + 5).map(({ k, t }) => ({ k, t }));
      setSel([...base, ...hit.filter((h0) => !selHas(base, h0.k, h0.t))]);
    };
    const up = (ev) => {
      touches.current.delete(ev.pointerId);
      if (pinch.current) {
        if (touches.current.size === 0) {
          pinch.current = null;
          done();
        }
        return;
      }
      done();
      setMarquee(null);
      if (!moved) {
        if (!additive) setSel([]);
        S().scrubTo(clip.start + Math.max(0, Math.min(dur, Math.round(T(x0) * fps) / fps)));
      }
    };
    const done = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  // wheel: zoom time around the pointer; Shift or a sideways wheel pans
  useEffect(() => {
    const el = svg.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const [a, b] = live.current.view;
      const span = b - a;
      const r = el.getBoundingClientRect();
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        const d = ((e.shiftKey ? e.deltaY : e.deltaX) / Math.max(1, r.width - PAD.l - PAD.r)) * span;
        setView(clampView(a + d, b + d, dur, fps));
        return;
      }
      const at = a + ((e.clientX - r.left - PAD.l) / Math.max(1, r.width - PAD.l - PAD.r)) * span;
      const k = Math.exp(e.deltaY * 0.0015);
      setView(clampView(at - (at - a) * k, at + (b - at) * k, dur, fps));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [dur, fps, setView]);

  // ---- drawing --------------------------------------------------------------------------------
  const ar = ranges.get(axisItem?.group) || [0, 1];
  const yTicks = niceTicks(ar[0], ar[1], Math.max(2, Math.round(ph / 50)));
  const tTicks = niceTicks(v0, v1, Math.max(2, Math.round(pw / 90)));
  const suffix = axisItem ? (speed ? `${axisItem.unit.suffix.trim() || ''}/s` : axisItem.unit.suffix.trim()) : '';
  const line = (pts, g) => pts.map(([t, v], i) => `${i ? 'L' : 'M'}${X(t).toFixed(1)},${Y(g, v).toFixed(1)}`).join('');
  const hr = coarse ? 7 : 4.5;
  const ks = coarse ? 16 : 12;

  return (
    <div ref={wrap} className="cw-graph" data-dragging={drag || undefined}>
      <svg ref={svg} width={w} height={h} onPointerDown={onBackground} style={{ touchAction: 'none' }}>
        <rect x={PAD.l} y={PAD.t} width={pw} height={ph} className="cw-plot" />
        {yTicks.map((v) => (
          <g key={`y${v}`}>
            <line x1={PAD.l} x2={PAD.l + pw} y1={Y(axisItem?.group, v)} y2={Y(axisItem?.group, v)} className="cw-grid" />
            <text x={PAD.l - 5} y={Y(axisItem?.group, v) + 3} textAnchor="end" className="cw-label">{fmtNum(v)}{suffix}</text>
          </g>
        ))}
        {tTicks.map((t) => (
          <g key={`t${t}`}>
            <line x1={X(t)} x2={X(t)} y1={PAD.t} y2={PAD.t + ph} className="cw-grid" />
            <text x={X(t)} y={h - 6} textAnchor="middle" className="cw-label">{fmtNum(t)}s</text>
          </g>
        ))}
        {speed && axisItem && Y(axisItem.group, 0) > PAD.t && Y(axisItem.group, 0) < PAD.t + ph && (
          <line x1={PAD.l} x2={PAD.l + pw} y1={Y(axisItem.group, 0)} y2={Y(axisItem.group, 0)} className="cw-zero" />
        )}
        <defs><clipPath id="cw-clip"><rect x={PAD.l - 8} y={0} width={pw + 16} height={h} /></clipPath></defs>
        <g clipPath="url(#cw-clip)">
          {series.map(({ it, pts }) => (
            <path key={it.k} d={line(pts, it.group)} fill="none" stroke={it.color} strokeWidth={sel.some((s) => s.k === it.k) ? 2.2 : 1.6} strokeLinejoin="round" />
          ))}
          {local >= v0 && local <= v1 && <line x1={X(local)} x2={X(local)} y1={PAD.t - 6} y2={PAD.t + ph} className="cw-cti" />}
          {handles.map((hd, n) => (
            <g key={`h${n}`}>
              <line x1={X(hd.kt)} y1={Y(hd.it.group, hd.ky)} x2={X(hd.hx)} y2={Y(hd.it.group, hd.hy)} stroke={hd.it.color} strokeOpacity="0.8" />
              <circle cx={X(hd.hx)} cy={Y(hd.it.group, hd.hy)} r={hr} className="cw-handle" stroke={hd.it.color} />
              <circle cx={X(hd.hx)} cy={Y(hd.it.group, hd.hy)} r={hr + (coarse ? 10 : 4)} fill="transparent" style={{ cursor: 'grab' }} onPointerDown={(e) => onHandle(e, hd)}>
                <title>{speed ? 'Drag up / down: speed · sideways: influence (Shift: influence only)' : 'Drag to shape the curve (Alt: move this side alone)'}</title>
              </circle>
            </g>
          ))}
          {items.map((it) => (clip.keyframes[it.k] || []).map((f, i, frames) => {
            if (f.t < v0 - 1e-6 || f.t > v1 + 1e-6) return null;
            const x = X(f.t), y = keyY(it, frames, i);
            const on = selHas(sel, it.k, f.t);
            return (
              <g key={`${it.k}:${i}`} transform={`translate(${x - ks / 2},${y - ks / 2})`} onPointerDown={(e) => onKey(e, it, i)} style={{ cursor: 'grab' }}>
                <rect x={-8} y={-8} width={ks + 16} height={ks + 16} fill="transparent" />
                <KeyframeIcon size={ks} inKind={sideKind(frames, i, 'in')} outKind={sideKind(frames, i, 'out')} selected={on} />
                <title>{`${it.label} · ${f.t.toFixed(2)}s · ${fmtNum(f.v * it.unit.scale)}${it.unit.suffix}`}</title>
              </g>
            );
          }))}
        </g>
      </svg>
      {marquee && <div className="cw-marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
    </div>
  );
}

/** A time window kept inside the clip and at least 4 frames wide. */
export function clampView(a, b, dur, fps) {
  // at least 4 frames wide, but never wider than the clip (a very short clip shows whole)
  let span = Math.min(dur, Math.max(4 / fps, b - a));
  if (!(span > 0)) span = dur;
  let from = Math.max(0, Math.min(dur - span, a));
  if (!Number.isFinite(from)) from = 0;
  return [from, from + span];
}
