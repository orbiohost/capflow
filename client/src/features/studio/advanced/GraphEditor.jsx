'use client';

/*
 * The Graph Editor (After Effects): one property's curve over time, drawn over the layer lanes so
 * it lines up with the ruler.
 *   Value graph: the value itself. Drag a keyframe to change its value (and time); drag a bezier
 *     handle to shape the ease. Handles map 1:1 onto the stored cubic-bezier of each segment.
 *   Speed graph: how fast the value changes. Drag a handle sideways to change its influence.
 * Several keys of one property (Position X / Y) are drawn in their own colours and eased together.
 */
import { useEffect, useRef, useState } from 'react';
import { useShownTime, useStudio } from '../store';
import { valueAt } from '../model';
import { curveOf, isContinuous, setInfluence } from '../components/inspector/keyframes/ease';
import { fitRange, handleFraction, influenceAt, setHandle, valueHandles } from '../components/curves/graphMath';
import { mutateComp, toCompTime } from './comp';

const S = useStudio.getState;
const COLORS = ['#ff6b6b', '#4cd964', '#5ab0ff'];
const PAD = { t: 16, b: 18 };
const near = (a, b) => Math.abs(a - b) < 1e-4;

export function GraphEditor({ clip, prop, unitsOf, path, comp, xOf, tOf, laneW, fps, mode, keySel, setKeySel, seekComp }) {
  const ref = useRef(null);
  const [h, setH] = useState(200);
  const [marquee, setMarquee] = useState(null); // box selection: { x, y, w, h } in graph pixels
  const ct = useShownTime((v) => toCompTime(comp, v));
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setH(Math.max(80, e.contentRect.height)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (!clip || !prop) {
    return (
      <div ref={ref} className="ae-graph empty">
        <span>Click a property's name to show its curve here. Keyframe it first with the stopwatch.</span>
      </div>
    );
  }

  const keys = prop.keys.filter((k) => clip.keyframes?.[k]?.length);
  const us = Object.fromEntries(prop.keys.map((k) => [k, unitsOf(k)]));
  const shown = (k, lt) => us[k].to(valueAt(clip, k, lt));
  const t0 = Math.max(clip.start, tOf(0)), t1 = Math.min(clip.start + clip.duration, tOf(laneW));
  const step = Math.max(1 / (fps * 4), (t1 - t0) / Math.max(20, laneW / 3));
  const ts = [];
  for (let t = t0; t <= t1 + 1e-9; t += step) ts.push(t);
  for (const k of keys) for (const f of clip.keyframes[k]) if (clip.start + f.t >= t0 && clip.start + f.t <= t1) ts.push(clip.start + f.t, clip.start + f.t - 1e-4);
  ts.sort((a, b) => a - b);

  const dt = 1 / (fps * 2);
  const speedAt = (lt) => {
    if (keys.length > 1) return Math.hypot(...keys.map((k) => (shown(k, lt + dt) - shown(k, lt - dt)) / (2 * dt)));
    return keys.length ? (shown(keys[0], lt + dt) - shown(keys[0], lt - dt)) / (2 * dt) : 0;
  };
  const series = mode === 'speed'
    ? [{ key: 'speed', color: '#ffd60a', pts: ts.map((t) => [t, speedAt(t - clip.start)]) }]
    : keys.map((k, i) => ({ key: k, color: keys.length > 1 ? COLORS[i] : '#ffd60a', pts: ts.map((t) => [t, shown(k, t - clip.start)]) }));

  const [lo, hi] = fitRange(series.flatMap((s) => s.pts.map((p) => p[1])), 0.12, 2);
  const Y = (v) => PAD.t + ((hi - v) / (hi - lo)) * (h - PAD.t - PAD.b);
  const V = (py) => hi - ((py - PAD.t) / (h - PAD.t - PAD.b)) * (hi - lo);

  const box = () => ref.current.getBoundingClientRect();
  const drag = (e, onMove) => {
    e.preventDefault();
    e.stopPropagation();
    let first = true;
    const move = (ev) => {
      if (first) S().checkpoint();
      first = false;
      const r = box();
      onMove(ev.clientX - r.left, ev.clientY - r.top, ev);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const selected = keySel.filter((s) => s.id === clip.id && s.prop === prop.id);
  const handles = [];
  for (const [ki, k] of keys.entries()) {
    const frames = clip.keyframes[k];
    for (let i = 0; i < frames.length; i++) {
      if (!selected.some((s) => near(s.t, frames[i].t))) continue;
      if (mode !== 'speed') {
        const color = keys.length > 1 ? COLORS[ki] : '#ffd60a';
        for (const hv of valueHandles(frames, i)) {
          handles.push({ key: k, side: hv.side, i, kt: frames[i].t, kx: clip.start + frames[i].t, ky: us[k].to(frames[i].v), hx: clip.start + hv.t, hy: us[k].to(hv.v), color });
        }
        continue;
      }
      if (ki > 0) continue;
      // speed graph: out handle of the segment leaving i, in handle of the one arriving
      for (const [seg, side] of [[i, 'out'], [i - 1, 'in']]) {
        if (seg < 0 || seg >= frames.length - 1) continue;
        const c = curveOf(frames[seg].ease);
        if (!Array.isArray(c)) continue;
        const segT = frames[seg + 1].t - frames[seg].t;
        const inf = side === 'out' ? c[0] : 1 - c[2];
        const sp = speedAt(side === 'out' ? frames[i].t + 1e-3 : frames[i].t - 1e-3);
        const hx = side === 'out' ? frames[i].t + inf * segT : frames[i].t - inf * segT;
        handles.push({ key: k, side, i, kt: frames[i].t, kx: clip.start + frames[i].t, ky: sp, hx: clip.start + hx, hy: sp, color: '#ffd60a' });
      }
    }
  }

  /** Edit keyframe(s) of this property at local time `kt`: fn(frames, i, key). */
  const editKey = (kt, fn) =>
    mutateComp(path, (cd) => {
      const c = cd.clips.find((x) => x.id === clip.id);
      for (const k of prop.keys) {
        const frames = c?.keyframes?.[k];
        const i = frames ? frames.findIndex((f) => near(f.t, kt)) : -1;
        if (i >= 0) fn(frames, i, k);
      }
    });

  const onHandle = (e, hd) => {
    // a smooth keyframe stays smooth: its other handle turns with this one. Alt breaks it.
    const smooth = isContinuous(clip.keyframes[hd.key], hd.i);
    drag(e, (px, py, ev) => {
      const T = tOf(px) - clip.start;
      if (mode === 'speed') {
        editKey(hd.kt, (frames, i) => setInfluence(frames, i, hd.side, influenceAt(frames, i, hd.side, T)));
        return;
      }
      const own = clip.keyframes[hd.key];
      const { x, y } = handleFraction(own, hd.i, hd.side, T, us[hd.key].from(V(py)));
      editKey(hd.kt, (frames, i) => setHandle(frames, i, hd.side, x, y, smooth && !ev.altKey));
    });
  };

  /** Where each keyframe is drawn (graph pixels), for box selection. */
  const keyPoints = () => {
    const out = [];
    for (const [ki, k] of keys.entries()) {
      if (mode === 'speed' && ki > 0) continue;
      for (const f of clip.keyframes[k]) out.push({ t: f.t, x: xOf(clip.start + f.t), y: mode === 'speed' ? Y(speedAt(f.t)) : Y(us[k].to(f.v)) });
    }
    return out;
  };

  /** Empty graph: drag a box to select keyframes (Shift adds, Ctrl/Cmd toggles); a click moves the playhead. */
  const onBackground = (e) => {
    if (e.button !== 0) return;
    const r = box();
    const x0 = e.clientX - r.left, y0 = e.clientY - r.top;
    const pts = keyPoints();
    const additive = e.shiftKey, toggle = e.ctrlKey || e.metaKey;
    const base = additive || toggle ? keySel : keySel.filter((s) => !(s.id === clip.id && s.prop === prop.id));
    let moved = false;
    e.preventDefault();
    const move = (ev) => {
      const rr = box();
      const x1 = ev.clientX - rr.left, y1 = ev.clientY - rr.top;
      if (!moved && Math.hypot(x1 - x0, y1 - y0) < 4) return;
      moved = true;
      const bx = Math.min(x0, x1), by = Math.min(y0, y1), bw = Math.abs(x1 - x0), bh = Math.abs(y1 - y0);
      setMarquee({ x: bx, y: by, w: bw, h: bh });
      const hit = [];
      for (const p of pts) if (p.x >= bx - 4 && p.x <= bx + bw + 4 && p.y >= by - 4 && p.y <= by + bh + 4 && !hit.some((t) => near(t, p.t))) hit.push(p.t);
      let next = [...base];
      for (const t of hit) {
        const i = next.findIndex((s) => s.id === clip.id && s.prop === prop.id && near(s.t, t));
        if (i >= 0) { if (toggle && keySel.some((s) => s.id === clip.id && s.prop === prop.id && near(s.t, t))) next.splice(i, 1); }
        else next.push({ id: clip.id, prop: prop.id, t });
      }
      setKeySel(next);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setMarquee(null);
      if (!moved) {
        if (!additive && !toggle) setKeySel(base);
        seekComp(Math.round(tOf(x0) * fps) / fps);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** Drag several selected keyframes together: all move in time; in the value graph the dragged curve's values move too. */
  const dragGroup = (e, k, f) => {
    const times = selected.map((s) => s.t);
    const sel0 = keySel;
    const r0 = box();
    const px0 = e.clientX - r0.left, py0 = e.clientY - r0.top;
    const minT = Math.min(...times), maxT = Math.max(...times);
    const orig = [];
    for (const kk of prop.keys) for (const fr of clip.keyframes?.[kk] || []) if (times.some((t) => near(t, fr.t))) orig.push({ kk, t: fr.t, v: fr.v });
    let applied = 0;
    drag(e, (px, py, ev) => {
      let d = ev.shiftKey ? 0 : Math.round((tOf(px) - tOf(px0)) * fps) / fps;
      d = Math.max(-minT, Math.min(clip.duration - maxT, d));
      const dv = mode === 'speed' || ev.altKey ? 0 : V(py) - V(py0);
      mutateComp(path, (cd) => {
        const c = cd.clips.find((x) => x.id === clip.id);
        if (!c) return;
        for (const o of orig) {
          const fr = c.keyframes?.[o.kk]?.find((x) => near(x.t, o.t + applied));
          if (!fr) continue;
          fr.t = o.t + d;
          if (o.kk === k && typeof o.v === 'number') fr.v = us[k].from(us[k].to(o.v) + dv);
        }
        for (const kk of prop.keys) c.keyframes?.[kk]?.sort((a, b) => a.t - b.t);
      });
      if (!near(d, applied)) setKeySel(sel0.map((s) => (s.id === clip.id && s.prop === prop.id && times.some((t) => near(t, s.t)) ? { ...s, t: s.t + d } : s)));
      applied = d;
    });
  };

  const onKey = (e, k, f) => {
    if (e.button !== 0) return;
    const me = { id: clip.id, prop: prop.id, t: f.t };
    const isSel = keySel.some((s) => s.id === me.id && s.prop === me.prop && near(s.t, me.t));
    const toggle = e.shiftKey || e.ctrlKey || e.metaKey;
    // a selected key in a multi-selection: drag them all
    if (!toggle && isSel && selected.length > 1) {
      if (!clip.locked) dragGroup(e, k, f);
      else e.stopPropagation();
      return;
    }
    setKeySel(toggle ? (isSel ? keySel.filter((s) => !(s.id === me.id && s.prop === me.prop && near(s.t, me.t))) : [...keySel, me]) : [me]);
    if (toggle) return e.stopPropagation();
    if (clip.locked) return e.stopPropagation();
    if (mode === 'speed') {
      // the speed graph shows when keys happen: drag sideways to retime
      const cur0 = f.t;
      let cur = f.t;
      drag(e, (px, py, ev) => {
        const nt = ev.shiftKey ? cur0 : Math.max(0, Math.min(clip.duration, Math.round(tOf(px) * fps) / fps - clip.start));
        if (near(nt, cur)) return;
        mutateComp(path, (cd) => {
          const c = cd.clips.find((x) => x.id === clip.id);
          for (const kk of prop.keys) {
            const fr = c?.keyframes?.[kk]?.find((x) => near(x.t, cur));
            if (fr) fr.t = nt;
            c?.keyframes?.[kk]?.sort((a, b) => a.t - b.t);
          }
        });
        setKeySel([{ id: clip.id, prop: prop.id, t: nt }]);
        cur = nt;
      });
      return;
    }
    const t0k = f.t;
    let cur = f.t;
    const separate = !!clip.sepDims?.[prop.id];
    // what a dragged key snaps to (the Snapping toggle; Ctrl inverts it): in time the playhead and
    // the clip's other keyframes, in value the other curves and the other keys' values
    const otherTimes = [ct - clip.start, ...Object.values(clip.keyframes || {}).flatMap((l) => (Array.isArray(l) ? l.map((x) => x.t) : []))].filter((t) => !near(t, t0k));
    const SNAP = 6;
    drag(e, (px, py, ev) => {
      const snapOn = !!S().prefs?.snapping !== !!(ev.ctrlKey || ev.metaKey);
      let nt = ev.shiftKey ? t0k : Math.max(0, Math.min(clip.duration, Math.round((tOf(px)) * fps) / fps - clip.start));
      let shownV = V(py);
      if (snapOn && !ev.shiftKey) {
        const tt = otherTimes.reduce((best, t) => (Math.abs(xOf(clip.start + t) - px) < Math.abs(xOf(clip.start + best) - px) ? t : best), Infinity);
        if (Number.isFinite(tt) && Math.abs(xOf(clip.start + tt) - px) < SNAP) nt = Math.max(0, Math.min(clip.duration, tt));
        const vs = [
          ...keys.filter((kk) => kk !== k).map((kk) => shown(kk, nt)),
          ...keys.flatMap((kk) => clip.keyframes[kk].filter((x) => !(kk === k && near(x.t, cur))).map((x) => us[kk].to(x.v))),
        ].filter((v) => typeof v === 'number');
        const vv = vs.reduce((best, v) => (Math.abs(Y(v) - py) < Math.abs(Y(best) - py) ? v : best), Infinity);
        if (Number.isFinite(vv) && Math.abs(Y(vv) - py) < SNAP) shownV = vv;
      }
      const nv = us[k].from(shownV);
      mutateComp(path, (cd) => {
        const c = cd.clips.find((x) => x.id === clip.id);
        const frames = c?.keyframes?.[k];
        const fr = frames?.find((x) => near(x.t, cur));
        if (!fr) return;
        fr.v = nv;
        // keep the other keys of the property at the same moment (unless its dimensions are separate)
        for (const other of separate ? [] : prop.keys) {
          const of = other !== k && c.keyframes?.[other]?.find((x) => near(x.t, cur));
          if (of) of.t = nt;
        }
        fr.t = nt;
        for (const kk of prop.keys) c.keyframes?.[kk]?.sort((a, b) => a.t - b.t);
      });
      if (!near(nt, cur)) setKeySel([{ id: clip.id, prop: prop.id, t: nt }]);
      cur = nt;
    });
  };

  const grid = [];
  const n = 4;
  for (let i = 0; i <= n; i++) grid.push(lo + ((hi - lo) * i) / n);
  const fmt = (v) => (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10);
  const suffix = mode === 'speed' ? `${us[prop.keys[0]]?.suffix || ' px'}/s` : us[prop.keys[0]]?.suffix || '';

  return (
    <div ref={ref} className="ae-graph" onPointerDown={onBackground}>
      <svg width={laneW} height={h}>
        {grid.map((v) => (
          <g key={v}>
            <line x1={0} x2={laneW} y1={Y(v)} y2={Y(v)} className="ae-graph-grid" />
            <text x={4} y={Y(v) - 3} className="ae-graph-label">{fmt(v)}{suffix}</text>
          </g>
        ))}
        <line x1={xOf(ct)} x2={xOf(ct)} y1={0} y2={h} className="ae-graph-cti" />
        {series.map((s) => (
          <polyline key={s.key} fill="none" stroke={s.color} strokeWidth="1.6" points={s.pts.map(([t, v]) => `${xOf(t).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')} />
        ))}
        {handles.map((hd, i) => (
          <g key={i}>
            <line x1={xOf(hd.kx)} y1={Y(hd.ky)} x2={xOf(hd.hx)} y2={Y(hd.hy)} stroke={hd.color} strokeOpacity="0.7" />
            <circle cx={xOf(hd.hx)} cy={Y(hd.hy)} r="4.5" fill="var(--s-panel)" stroke={hd.color} strokeWidth="1.5" className="ae-graph-handle" onPointerDown={(e) => onHandle(e, hd)} />
          </g>
        ))}
        {keys.map((k, ki) => clip.keyframes[k].map((f) => {
          const sel = keySel.some((s) => s.id === clip.id && s.prop === prop.id && near(s.t, f.t));
          const y = mode === 'speed' ? Y(speedAt(f.t)) : Y(us[k].to(f.v));
          if (mode === 'speed' && ki > 0) return null;
          return (
            <rect key={`${k}${f.t}`} x={xOf(clip.start + f.t) - 4} y={y - 4} width="8" height="8" className="ae-graph-key" data-sel={sel || undefined} style={{ stroke: keys.length > 1 && mode !== 'speed' ? COLORS[ki] : undefined }} onPointerDown={(e) => onKey(e, k, f)} />
          );
        }))}
      </svg>
      {marquee && <div className="ae-marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
      <span className="ae-graph-title">{prop.label} · {mode === 'speed' ? 'Speed graph' : 'Value graph'}</span>
    </div>
  );
}
