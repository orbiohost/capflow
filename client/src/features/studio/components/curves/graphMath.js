/*
 * The maths behind every keyframe graph (the Basic editor's Curve window and the Advanced
 * Graph Editor), so a handle dragged in one place does exactly what it does in the other.
 *
 * Storage (see keyframes/ease.js): keyframe i's `ease` is the cubic-bezier of the segment
 * i -> i+1, normalised to that segment: x along its time, y along its change of value.
 *   out handle of keyframe i = (x1, y1) of segment i
 *   in  handle of keyframe i = (x2, y2) of segment i - 1
 * Everything here works in stored units; callers convert to what they show (×100, °…).
 */
import { curveOf, normalizeCurve, realSlope, setRealSlope } from '../inspector/keyframes/ease';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const segOf = (side, i) => (side === 'out' ? i : i - 1);

/**
 * The bezier handles of keyframe i on the value graph: [{ side, seg, t, v }] where (t, v) is the
 * end of the handle in clip time and stored value. Sides without a bezier (hold, bounce…, the
 * first keyframe's in side, the last one's out side) have no handle.
 */
export function valueHandles(frames, i) {
  const out = [];
  for (const side of ['in', 'out']) {
    const seg = segOf(side, i);
    if (seg < 0 || seg >= frames.length - 1) continue;
    const a = frames[seg], b = frames[seg + 1];
    if (typeof a.v !== 'number' || typeof b.v !== 'number') continue;
    const c = curveOf(a.ease);
    if (!Array.isArray(c)) continue;
    const dt = b.t - a.t, dv = b.v - a.v;
    // a plain linear curve is stored as [0, 0, 1, 1] (no length): show it at a third, on the line
    const [x, y] = side === 'out'
      ? (c[0] > 1e-4 ? [c[0], c[1]] : [1 / 3, 1 / 3])
      : (1 - c[2] > 1e-4 ? [c[2], c[3]] : [2 / 3, 2 / 3]);
    out.push({ side, seg, t: a.t + x * dt, v: a.v + y * dv });
  }
  return out;
}

/**
 * Where a handle of keyframe i lands if it is dragged to (t, v): { x, y } as fractions of its
 * segment (y is null between two equal values, where only the influence can change).
 */
export function handleFraction(frames, i, side, t, v) {
  const seg = segOf(side, i);
  const a = frames[seg], b = frames[seg + 1];
  const dt = b.t - a.t, dv = b.v - a.v;
  let x = clamp((t - a.t) / Math.max(1e-9, dt), 0, 1);
  // a handle can't cross its own keyframe (it would have no length, and no direction)
  x = side === 'out' ? Math.max(0.01, x) : Math.min(0.99, x);
  return { x, y: Math.abs(dv) > 1e-9 ? (v - a.v) / dv : null };
}

/**
 * Set a handle of keyframe i from fractions of its segment. With `linked`, the other side of the
 * keyframe turns to the same speed, so the curve stays smooth through it (its influence stays).
 */
export function setHandle(frames, i, side, x, y, linked = false) {
  const seg = segOf(side, i);
  if (seg < 0 || seg >= frames.length - 1 || frames[seg].ease === 'hold') return;
  const c0 = curveOf(frames[seg].ease);
  const c = Array.isArray(c0) ? [...c0] : [1 / 3, 1 / 3, 2 / 3, 2 / 3];
  if (side === 'out') {
    c[0] = clamp(x, 0, 1);
    if (y != null) c[1] = y;
  } else {
    c[2] = clamp(x, 0, 1);
    if (y != null) c[3] = y;
  }
  frames[seg].ease = normalizeCurve(c);
  if (!linked) return;
  const speed = realSlope(frames, i, side);
  if (speed != null) setRealSlope(frames, i, side === 'out' ? 'in' : 'out', speed);
}

/** Influence of a side from how far its handle reaches in time (the speed graph's sideways drag). */
export function influenceAt(frames, i, side, t) {
  const seg = segOf(side, i);
  const dt = frames[seg + 1].t - frames[seg].t;
  return clamp(Math.abs(t - frames[i].t) / Math.max(1e-9, dt), 0.01, 1);
}

/**
 * The y range to show for some values: padded by `pad` of the span, and at least `minSpan` tall
 * so a flat curve still has room.
 */
export function fitRange(values, pad = 0.12, minSpan = 1) {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (!Number.isFinite(lo)) [lo, hi] = [0, 1];
  if (hi - lo < 1e-6) {
    const m = Math.max(Math.abs(hi) * 0.2, minSpan / 2);
    lo -= m;
    hi += m;
  }
  const p = (hi - lo) * pad;
  return [lo - p, hi + p];
}

/** Round grid steps (1, 2, 5 × 10^n) between lo and hi, about `n` of them. */
export function niceTicks(lo, hi, n = 4) {
  const span = hi - lo;
  if (!(span > 0)) return [lo];
  const raw = span / Math.max(1, n);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v);
  return out;
}

