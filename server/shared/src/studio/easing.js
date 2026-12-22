/*
 * Spring easing, and cutting an easing into pieces.
 *
 * A spring is stored on a keyframe like the other easings, as text: "spring(170,20,1)" = stiffness,
 * damping, mass, the same three numbers as in Figma, Framer Motion and React Spring. It runs in real
 * seconds: a stiff one arrives sooner, whatever the distance to the next keyframe. When the next
 * keyframe comes before the spring is at rest, what is left of the swing is eased out so that it
 * still lands exactly on it. "spring(170,20,1,in)" is one played backwards (Time-Reverse Keyframes).
 */
const { cos, exp, max, min, sin, sqrt } = Math;
const clamp = (v, a, b) => max(a, min(b, v));

export const SPRING_LIMITS = { stiffness: [1, 1000], damping: [1, 200], mass: [0.1, 20] };
export const SPRINGS = [
  ['Gentle', [120, 14, 1]], ['Snappy', [300, 26, 1]], ['Bouncy', [180, 9, 1]], ['Wobbly', [240, 6, 1]], ['Smooth', [170, 26, 1]],
];
const round = (n) => Math.round(n * 100) / 100;

export const springEase = ([k, c, m = 1], reversed = false) => {
  const v = [clamp(k, ...SPRING_LIMITS.stiffness), clamp(c, ...SPRING_LIMITS.damping), clamp(m, ...SPRING_LIMITS.mass)].map(round);
  return `spring(${v.join(',')}${reversed ? ',in' : ''})`;
};

const parsed = new Map();
/** { stiffness, damping, mass, reversed, rest } of a spring easing, or null. */
export function springOf(e) {
  if (typeof e !== 'string' || !e.startsWith('spring(')) return null;
  let s = parsed.get(e);
  if (s === undefined) {
    const m = e.match(/^spring\(\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?(,\s*in\s*)?\)$/);
    const v = m && [Number(m[1]), Number(m[2]), Number(m[3] ?? 1)];
    s = v && v.every(Number.isFinite) ? {
      stiffness: clamp(v[0], ...SPRING_LIMITS.stiffness), damping: clamp(v[1], ...SPRING_LIMITS.damping), mass: clamp(v[2], ...SPRING_LIMITS.mass), reversed: !!m[4],
    } : null;
    if (s) s.rest = restTime(s);
    if (parsed.size > 500) parsed.clear();
    parsed.set(e, s);
  }
  return s;
}

/** Where a spring let go at 0 and pulled to 1 is after t seconds. */
function swing({ stiffness: k, damping: c, mass: m }, t) {
  const w = sqrt(k / m), z = c / (2 * sqrt(k * m));
  if (z < 0.9999) {
    const d = w * sqrt(1 - z * z);
    return 1 - exp(-z * w * t) * (cos(d * t) + ((z * w) / d) * sin(d * t));
  }
  if (z < 1.0001) return 1 - exp(-w * t) * (1 + w * t);
  const q = w * sqrt(z * z - 1), r1 = -z * w + q, r2 = -z * w - q;
  return 1 - (r2 * exp(r1 * t) - r1 * exp(r2 * t)) / (r2 - r1);
}

/** Seconds until the swing stays within half a percent of the end. */
function restTime(s) {
  const w = sqrt(s.stiffness / s.mass), z = s.damping / (2 * sqrt(s.stiffness * s.mass));
  const slowest = z < 1 ? z * w : z * w - w * sqrt(z * z - 1);
  let hi = min(30, 8 / max(1e-3, slowest)), step = hi / 400;
  while (hi > step && Math.abs(swing(s, hi - step) - 1) < 0.005) hi -= step;
  return Math.round(hi * 1000) / 1000;
}

/** A spring's value at k (0..1) of a segment `seconds` long (none given: as long as it needs). */
export function springAt(s, k, seconds) {
  if (k <= 0) return 0;
  if (k >= 1) return 1;
  if (s.reversed) return 1 - springAt({ ...s, reversed: false }, 1 - k, seconds);
  const len = seconds > 0 ? seconds : s.rest;
  return swing(s, k * len) + (1 - swing(s, len)) * k * k * k;
}

/**
 * An easing cut where it reaches each of `marks` (0..1, rising), so a move through several points can
 * keep one easing: [{ ease, end }] with end the share of the time gone (0..1). Only bezier easings can
 * be cut; `curve` is [x1, y1, x2, y2].
 */
export function cutBezier(curve, marks) {
  let P = [[0, 0], [curve[0], curve[1]], [curve[2], curve[3]], [1, 1]];
  const out = [];
  const mix = (a, b, s) => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
  const norm = (Q) => {
    const w = Q[3][0] - Q[0][0] || 1e-9, h = Q[3][1] - Q[0][1] || 1e-9;
    return [clamp((Q[1][0] - Q[0][0]) / w, 0, 1), (Q[1][1] - Q[0][1]) / h, clamp((Q[2][0] - Q[0][0]) / w, 0, 1), (Q[2][1] - Q[0][1]) / h].map((n) => Math.round(n * 1e4) / 1e4);
  };
  for (const y of marks) {
    const Y = (s) => { const m = 1 - s; return m * m * m * P[0][1] + 3 * m * m * s * P[1][1] + 3 * m * s * s * P[2][1] + s * s * s * P[3][1]; };
    // the first time it gets there
    let lo = 0, hi = 1;
    for (let i = 1; i <= 64; i++) if (Y(i / 64) >= y) { lo = (i - 1) / 64; hi = i / 64; break; }
    for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (Y(mid) < y) lo = mid; else hi = mid; }
    const s = (lo + hi) / 2;
    const a = mix(P[0], P[1], s), b = mix(P[1], P[2], s), c = mix(P[2], P[3], s), d = mix(a, b, s), e = mix(b, c, s), m = mix(d, e, s);
    out.push({ ease: norm([P[0], a, d, m]), end: m[0] });
    P = [m, e, c, P[3]];
  }
  out.push({ ease: norm(P), end: 1 });
  return out;
}
