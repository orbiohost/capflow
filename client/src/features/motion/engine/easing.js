/*
 * Easing for the motion engine. A curve is a preset id from EASE_PRESETS (shared) or a
 * cubic-bezier [x1, y1, x2, y2], solved the way browsers solve CSS cubic-bezier().
 */
import { EASE_PRESETS } from '@capflow/shared';

const BEZIERS = Object.fromEntries(EASE_PRESETS.filter((e) => e.curve).map((e) => [e.id, e.curve]));

const PHYSICS = {
  hold: (k) => (k >= 1 ? 1 : 0),
  elasticOut: (k) => (k <= 0 ? 0 : k >= 1 ? 1 : Math.pow(2, -10 * k) * Math.sin((k * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1),
  bounceOut: (k) => {
    const n = 7.5625, d = 2.75;
    if (k < 1 / d) return n * k * k;
    if (k < 2 / d) return n * (k -= 1.5 / d) * k + 0.75;
    if (k < 2.5 / d) return n * (k -= 2.25 / d) * k + 0.9375;
    return n * (k -= 2.625 / d) * k + 0.984375;
  },
  // damped spring, settles by the end of the segment
  spring: (k) => (k >= 1 ? 1 : 1 - Math.exp(-6.5 * k) * Math.cos(k * 4.6 * Math.PI)),
};

const cache = new Map();

/** fn(progress 0..1) -> eased value for a cubic-bezier. */
export function bezier(x1, y1, x2, y2) {
  const key = `${x1},${y1},${x2},${y2}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t) => ((ax * t + bx) * t + cx) * t;
  const sy = (t) => ((ay * t + by) * t + cy) * t;
  const dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
  const solve = (x) => {
    let t = x;
    for (let i = 0; i < 8; i++) {
      const e = sx(t) - x;
      if (Math.abs(e) < 1e-6) return t;
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= e / d;
    }
    let lo = 0, hi = 1;
    t = x;
    while (lo < hi) {
      const v = sx(t);
      if (Math.abs(v - x) < 1e-6) return t;
      if (x > v) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
      if (hi - lo < 1e-7) break;
    }
    return t;
  };
  const fn = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : sy(solve(k)));
  cache.set(key, fn);
  return fn;
}

/** The easing function for a keyframe's `ease`. */
export function easeFn(ease) {
  if (Array.isArray(ease)) return bezier(...ease);
  if (PHYSICS[ease]) return PHYSICS[ease];
  const c = BEZIERS[ease] || BEZIERS.easyEase;
  return bezier(...c);
}

/** The curve as a bezier for the curve editor ([x1,y1,x2,y2]), or null for physics / hold. */
export const curveOf = (ease) => (Array.isArray(ease) ? ease : BEZIERS[ease] || null);
