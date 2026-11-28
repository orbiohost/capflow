'use client';

import { useRef, useState } from 'react';
import { valueAt } from '../../../model';
import { useStudio } from '../../../store';
import { upd } from '../common';
import { KeyframeIcon, useWidth } from './KeyframeIcon';
import { shown, sideKind } from './ease';

const H = 150;
const PAD = { l: 8, r: 8, t: 14, b: 16 };

/**
 * After Effects' value graph for one property: the value over the clip, its keyframes, the playhead.
 *  - drag a keyframe: change its time (snaps to frames and the playhead) and value; Shift locks
 *    the drag to one axis, Alt turns snapping off
 *  - click / drag the background: move the playhead
 *  - the segment leaving the selected keyframe is highlighted: that's the one the curve edits
 */
export function ValueGraph({ clip, k, local, view, selT, onSelect }) {
  const [wrap, w] = useWidth(280);
  const svg = useRef(null);
  const frozen = useRef(null); // y range during a drag
  const [dragging, setDragging] = useState(false);
  const fps = useStudio((s) => s.doc?.settings.fps || 30);
  const frames = clip.keyframes?.[k] || [];
  const dur = Math.max(1e-3, clip.duration);
  // the zoomed window from the dope sheet (whole clip when not zoomed)
  const [v0, v1] = view || [0, dur];
  const vspan = Math.max(1e-6, v1 - v0);
  const pw = w - PAD.l - PAD.r;
  const ph = H - PAD.t - PAD.b;

  // the curve, sampled densely plus exactly at every keyframe (keeps holds and corners crisp)
  const N = Math.max(40, Math.round(pw / 2));
  const ts = [...new Set([...Array.from({ length: N + 1 }, (_, i) => v0 + (i / N) * vspan), ...frames.flatMap((f) => [f.t - 1e-4, f.t])])]
    .filter((t) => t >= v0 && t <= v1)
    .sort((a, b) => a - b);
  const pts = ts.map((t) => [t, valueAt(clip, k, t)]);

  let lo = Math.min(...pts.map((p) => p[1]));
  let hi = Math.max(...pts.map((p) => p[1]));
  if (hi - lo < 1e-6) {
    const m = Math.max(Math.abs(hi) * 0.25, 0.1);
    lo -= m;
    hi += m;
  }
  const span = hi - lo;
  lo -= span * 0.12;
  hi += span * 0.12;
  if (frozen.current) [lo, hi] = frozen.current;

  const X = (t) => PAD.l + ((t - v0) / vspan) * pw;
  const Y = (v) => PAD.t + ((hi - v) / (hi - lo)) * ph;
  const T = (px) => v0 + ((px - PAD.l) / pw) * vspan;
  const V = (py) => hi - ((py - PAD.t) / ph) * (hi - lo);

  const selIndex = selT == null ? -1 : frames.findIndex((f) => Math.abs(f.t - selT) < 1e-4);
  const segFrom = selIndex >= 0 && selIndex < frames.length - 1 ? frames[selIndex].t : null;
  const segTo = segFrom != null ? frames[selIndex + 1].t : null;
  const line = (list) => list.map(([t, v], i) => `${i ? 'L' : 'M'}${X(t).toFixed(1)},${Y(v).toFixed(1)}`).join('');

  const S = useStudio.getState;
  const rect = () => svg.current.getBoundingClientRect();

  const scrub = (e) => {
    if (e.button !== 0) return;
    const r = rect();
    const go = (ev) => S().scrubTo(clip.start + Math.max(0, Math.min(dur, T(ev.clientX - r.left))));
    go(e);
    const up = () => {
      window.removeEventListener('pointermove', go);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', go);
    window.addEventListener('pointerup', up);
  };

  const dragKey = (i) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    onSelect(frames[i].t);
    const r = rect();
    const f0 = frames[i];
    const x0 = e.clientX, y0 = e.clientY;
    const minT = i > 0 ? frames[i - 1].t + 1 / fps : 0;
    const maxT = i < frames.length - 1 ? frames[i + 1].t - 1 / fps : dur;
    frozen.current = [lo, hi];
    let moved = false;
    const move = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!moved && Math.hypot(dx, dy) < 3) return; // a click, not a drag
      moved = true;
      setDragging(true);
      let lockX = false, lockY = false;
      if (ev.shiftKey) (Math.abs(dx) > Math.abs(dy) ? (lockY = true) : (lockX = true));
      let t = lockX ? f0.t : T(ev.clientX - r.left);
      if (!ev.altKey && !lockX) {
        const play = S().time - clip.start;
        t = Math.abs(X(t) - X(play)) < 6 ? play : Math.round(t * fps) / fps;
      }
      t = Math.max(minT, Math.min(maxT, t));
      const v = lockY ? f0.v : V(ev.clientY - r.top);
      upd(clip, (c) => {
        const f = c.keyframes[k]?.[i];
        if (!f) return;
        f.t = t;
        f.v = Math.round(v * 10000) / 10000;
      }, `kfdrag:${k}`);
      onSelect(t);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      frozen.current = null;
      setDragging(false);
      if (!moved) S().scrubTo(clip.start + f0.t);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div ref={wrap} className="st-vgraph">
      <svg ref={svg} width={w} height={H} data-timeview data-pad-l={PAD.l} data-pad-r={PAD.r} className="block select-none" style={{ touchAction: 'none', cursor: dragging ? 'grabbing' : 'crosshair' }} onPointerDown={scrub}>
        <rect x={PAD.l} y={PAD.t} width={pw} height={ph} rx="4" fill="var(--s-bg)" stroke="var(--s-line)" />
        {[0.25, 0.5, 0.75].map((g) => (
          <line key={g} x1={PAD.l} x2={PAD.l + pw} y1={PAD.t + g * ph} y2={PAD.t + g * ph} stroke="var(--s-line)" strokeDasharray="2 3" />
        ))}
        <g fontSize="9.5" fill="var(--s-faint)" style={{ fontVariantNumeric: 'tabular-nums' }}>
          <text x={PAD.l + 4} y={PAD.t + 10}>{shown(k, hi)}</text>
          <text x={PAD.l + 4} y={PAD.t + ph - 4}>{shown(k, lo)}</text>
          <text x={PAD.l} y={H - 4}>{v0.toFixed(2)}s</text>
          <text x={PAD.l + pw} y={H - 4} textAnchor="end">{v1.toFixed(2)}s</text>
        </g>
        <path d={line(pts)} fill="none" stroke="var(--s-dim)" strokeWidth="1.6" strokeLinejoin="round" />
        {segFrom != null && (
          <path d={line(pts.filter(([t]) => t >= segFrom - 1e-6 && t <= segTo + 1e-6))} fill="none" stroke="var(--s-accent)" strokeWidth="2.4" strokeLinejoin="round" />
        )}
        {local >= v0 && local <= v1 && (
          <>
            <line x1={X(local)} x2={X(local)} y1={PAD.t - 6} y2={PAD.t + ph} stroke="var(--s-accent)" strokeWidth="1.2" />
            <path d={`M${X(local) - 4},${PAD.t - 8}h8l-4,5z`} fill="var(--s-accent)" />
          </>
        )}
        {frames.map((f, i) => (f.t < v0 - 1e-6 || f.t > v1 + 1e-6) ? null : (
          <g key={i} transform={`translate(${X(f.t) - 7},${Y(f.v) - 7})`} onPointerDown={dragKey(i)} style={{ cursor: 'grab' }}>
            <rect x="-6" y="-6" width="26" height="26" fill="transparent" />
            <KeyframeIcon size={14} inKind={sideKind(frames, i, 'in')} outKind={sideKind(frames, i, 'out')} selected={i === selIndex} />
            <title>{`${f.t.toFixed(2)}s · ${shown(k, f.v)}`}</title>
          </g>
        ))}
      </svg>
    </div>
  );
}
