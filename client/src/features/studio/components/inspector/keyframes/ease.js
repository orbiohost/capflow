/*
 * Keyframe easing, the After Effects way, on top of the Studio's storage.
 *
 * Storage (unchanged): each keyframe has `ease`, the curve of the segment that LEAVES it, as a
 * preset name ('linear', 'easeInOut', 'hold', 'bounceOut'…) or a cubic-bezier [x1, y1, x2, y2].
 *
 * Editing model (After Effects): easing belongs to the two SIDES of a keyframe.
 *   out-side of keyframe i  = first handle  (x1, y1) of segment i
 *   in-side  of keyframe i  = second handle (x2, y2) of segment i - 1
 * A side is "eased" when its handle is flat (speed 0 at the keyframe); how far the handle
 * reaches along the segment is the side's INFLUENCE (Easy Ease = 33.3%, as in AE).
 */
import { EASINGS, EASE_FUNCS, ease } from '../../../model';

export const DEFAULT_INFLUENCE = 1 / 3;
export const LINEAR = [0, 0, 1, 1];
const r3 = (n) => Math.round(n * 1000) / 1000;
const near = (a, b, eps = 0.02) => Math.abs(a - b) < eps;

/** [x1, y1, x2, y2] for a bezier ease; null for hold; the name for a physics ease (bounce…). */
export function curveOf(e) {
  if (e === 'hold') return null;
  if (Array.isArray(e)) return e;
  if (typeof e === 'string' && EASE_FUNCS[e]) return e;
  return EASINGS[e || 'linear'] || LINEAR;
}

export const isPhysics = (e) => typeof e === 'string' && !!EASE_FUNCS[e];

/** What one side of a keyframe does: 'linear' | 'ease' | 'curve' | 'hold' | null (no segment there). */
export function sideKind(frames, i, side) {
  const seg = side === 'out' ? i : i - 1;
  if (seg < 0 || seg >= frames.length - 1) return null;
  const e = frames[seg].ease;
  if (e === 'hold') return 'hold';
  const c = curveOf(e);
  if (typeof c === 'string') return 'curve';
  const [x1, y1, x2, y2] = c;
  if (side === 'out') return near(x1, y1) ? 'linear' : near(y1, 0) ? 'ease' : 'curve';
  return near(x2, y2) ? 'linear' : near(y2, 1) ? 'ease' : 'curve';
}

/** A side's influence (0..1), or null when it has no handle (no segment, hold, physics). */
export function influenceOf(frames, i, side) {
  const seg = side === 'out' ? i : i - 1;
  if (seg < 0 || seg >= frames.length - 1) return null;
  const c = curveOf(frames[seg].ease);
  if (!Array.isArray(c)) return null;
  return side === 'out' ? c[0] : 1 - c[2];
}

/** Store a curve compactly: a plain linear one goes back to 'linear'. */
export function normalizeCurve(c) {
  const out = c.map(r3);
  return near(out[0], out[1], 0.005) && near(out[2], out[3], 0.005) ? 'linear' : out;
}

const editable = (e) => {
  const c = curveOf(e);
  return Array.isArray(c) ? [...c] : [1 / 3, 1 / 3, 2 / 3, 2 / 3]; // hold / physics: start from linear
};

/** Set one side of keyframe i: mode 'ease' | 'linear', with an influence for 'ease'. */
export function setSide(frames, i, side, mode, influence = DEFAULT_INFLUENCE) {
  const seg = side === 'out' ? i : i - 1;
  if (seg < 0 || seg >= frames.length - 1) return;
  const f = frames[seg];
  const c = editable(f.ease);
  const inf = Math.max(0.01, Math.min(1, influence));
  if (side === 'out') {
    c[0] = mode === 'ease' ? inf : 1 / 3;
    c[1] = mode === 'ease' ? 0 : c[0];
  } else {
    c[2] = mode === 'ease' ? 1 - inf : 2 / 3;
    c[3] = mode === 'ease' ? 1 : c[2];
  }
  f.ease = normalizeCurve(c);
}

/** Change a side's influence, keeping its speed (the handle slides along its own line). */
export function setInfluence(frames, i, side, influence) {
  const seg = side === 'out' ? i : i - 1;
  if (seg < 0 || seg >= frames.length - 1) return;
  const c = editable(frames[seg].ease);
  const inf = Math.max(0.01, Math.min(1, influence));
  if (side === 'out') {
    const slope = c[0] > 1e-3 ? c[1] / c[0] : 0;
    c[0] = inf;
    c[1] = slope * inf;
  } else {
    const dx = 1 - c[2];
    const slope = dx > 1e-3 ? (1 - c[3]) / dx : 0;
    c[2] = 1 - inf;
    c[3] = 1 - slope * inf;
  }
  frames[seg].ease = normalizeCurve(c);
}

/**
 * A side's handle as After Effects' Keyframe Velocity shows it: { slope, influence, dt, dv } where
 * slope is the speed at the keyframe relative to the segment's average (0 = eased, 1 = linear),
 * so the real speed is slope * dv / dt. null when the side has no bezier handle.
 */
export function sideSlope(frames, i, side) {
  const seg = side === 'out' ? i : i - 1;
  if (seg < 0 || seg >= frames.length - 1) return null;
  const c = curveOf(frames[seg].ease);
  if (!Array.isArray(c)) return null;
  const dt = frames[seg + 1].t - frames[seg].t;
  const dv = frames[seg + 1].v - frames[seg].v;
  // a handle with no length (plain linear, [0, 0, 1, 1]) reads as linear: average speed, 33.3%
  if (side === 'out') return c[0] > 1e-4 ? { slope: c[1] / c[0], influence: c[0], dt, dv } : { slope: 1, influence: DEFAULT_INFLUENCE, dt, dv };
  const dx = 1 - c[2];
  return dx > 1e-4 ? { slope: (1 - c[3]) / dx, influence: dx, dt, dv } : { slope: 1, influence: DEFAULT_INFLUENCE, dt, dv };
}

/** Set a side's handle from a relative slope and an influence (Keyframe Velocity's OK). */
export function setSideSlope(frames, i, side, slope, influence) {
  const seg = side === 'out' ? i : i - 1;
  if (seg < 0 || seg >= frames.length - 1) return;
  if (frames[seg].ease === 'hold') return;
  const c = editable(frames[seg].ease);
  const inf = Math.max(0.01, Math.min(1, influence));
  if (side === 'out') {
    c[0] = inf;
    c[1] = slope * inf;
  } else {
    c[2] = 1 - inf;
    c[3] = 1 - slope * inf;
  }
  frames[seg].ease = normalizeCurve(c);
}

/**
 * A side's real speed at the keyframe, in the property's own units per second (stored units, not
 * the ×100 shown ones). null when the side has no bezier handle or the values aren't numbers.
 */
export function realSlope(frames, i, side) {
  const s = sideSlope(frames, i, side);
  const seg = side === 'out' ? i : i - 1;
  if (!s || typeof frames[seg].v !== 'number' || typeof frames[seg + 1].v !== 'number') return null;
  return Math.abs(s.dt) > 1e-9 ? (s.slope * s.dv) / s.dt : 0;
}

/**
 * Give a side a real speed (units per second), keeping its influence unless one is given.
 * Between two equal values the stored (normalised) curve can only hold a flat handle, so the side
 * is eased there whatever the speed.
 */
export function setRealSlope(frames, i, side, speed, influence) {
  const seg = side === 'out' ? i : i - 1;
  if (seg < 0 || seg >= frames.length - 1) return;
  const a = frames[seg], b = frames[seg + 1];
  if (typeof a.v !== 'number' || typeof b.v !== 'number' || a.ease === 'hold') return;
  const dt = b.t - a.t, dv = b.v - a.v;
  const rel = Math.abs(dv) > 1e-9 ? (speed * dt) / dv : 0;
  const inf = influence ?? influenceOf(frames, i, side) ?? DEFAULT_INFLUENCE;
  setSideSlope(frames, i, side, Math.max(-20, Math.min(20, rel)), inf);
}

/**
 * The speed Smooth gives keyframe i (Resolve's Smooth, After Effects' auto-bezier): the slope from
 * its neighbours, flat at a peak, a dip or the first / last keyframe, and never steeper than three
 * times either side's average speed, so the motion doesn't overshoot (Fritsch–Carlson).
 */
export function smoothSpeed(frames, i) {
  const p = frames[i - 1], f = frames[i], n = frames[i + 1];
  if (!p || !n || typeof p.v !== 'number' || typeof f.v !== 'number' || typeof n.v !== 'number') return 0;
  const m0 = (f.v - p.v) / Math.max(1e-9, f.t - p.t);
  const m1 = (n.v - f.v) / Math.max(1e-9, n.t - f.t);
  if (m0 * m1 <= 0) return 0;
  const s = (n.v - p.v) / Math.max(1e-9, n.t - p.t);
  return Math.sign(s) * Math.min(Math.abs(s), 3 * Math.abs(m0), 3 * Math.abs(m1));
}

/** Both sides of keyframe i move at the same speed (a "continuous" keyframe), within `tol`. */
export function isContinuous(frames, i, tol = 0.02) {
  const a = realSlope(frames, i, 'in'), b = realSlope(frames, i, 'out');
  if (a == null || b == null) return false;
  return Math.abs(a - b) <= tol * Math.max(1e-6, Math.abs(a), Math.abs(b));
}

/**
 * The Keyframe Assistant: what F9 & co. do to keyframe i.
 *  'easy'     Easy Ease (F9): slow into and out of the keyframe
 *  'easeIn'   Easy Ease In (Shift+F9): slow into it (its incoming side)
 *  'easeOut'  Easy Ease Out (Ctrl+Shift+F9): slow out of it (its outgoing side)
 *  'smooth'   Smooth: one speed through it, taken from the keyframes around it
 *  'linear'   constant speed through it
 *  'hold'     the value stays put until the next keyframe
 */
export function applyAssist(frames, i, mode, influence = DEFAULT_INFLUENCE) {
  if (mode === 'hold') {
    if (i < frames.length - 1) frames[i].ease = 'hold';
    return;
  }
  if (mode === 'smooth') {
    // colours, paths…: no speed to share, so the nearest thing is an easy ease
    if (typeof frames[i]?.v !== 'number') return applyAssist(frames, i, 'easy', influence);
    if (frames[i].ease === 'hold' && i < frames.length - 1) frames[i].ease = 'linear';
    const s = smoothSpeed(frames, i);
    setRealSlope(frames, i, 'in', s, influence);
    setRealSlope(frames, i, 'out', s, influence);
    return;
  }
  // un-hold first, so the sides below have a curve to shape
  if (frames[i]?.ease === 'hold' && (mode === 'linear' || mode === 'easy' || mode === 'easeOut')) frames[i].ease = 'linear';
  if (mode === 'easy' || mode === 'easeIn') setSide(frames, i, 'in', 'ease', influence);
  if (mode === 'easy' || mode === 'easeOut') setSide(frames, i, 'out', 'ease', influence);
  if (mode === 'linear') {
    setSide(frames, i, 'in', 'linear');
    setSide(frames, i, 'out', 'linear');
  }
}

/** Which assist button is "on" for a keyframe (both sides agree), else null. */
export function assistOf(frames, i) {
  const a = sideKind(frames, i, 'in');
  const b = sideKind(frames, i, 'out');
  if (b === 'hold') return 'hold';
  const ins = a ?? b, outs = b ?? a; // first / last keyframe: one side decides
  if (ins === 'ease' && outs === 'ease') return 'easy';
  if (ins === 'linear' && outs === 'linear') return 'linear';
  if (ins === 'ease' && outs === 'linear') return 'easeIn';
  if (ins === 'linear' && outs === 'ease') return 'easeOut';
  // anything else may still be exactly what Smooth makes
  if (typeof frames[i]?.v === 'number') {
    const copy = frames.map((f) => ({ ...f, ease: Array.isArray(f.ease) ? [...f.ease] : f.ease }));
    applyAssist(copy, i, 'smooth');
    const segs = [i - 1, i].filter((s) => s >= 0 && s < frames.length - 1);
    if (segs.length && segs.every((s) => sameEase(copy[s].ease, frames[s].ease))) return 'smooth';
  }
  return null;
}

/**
 * Keyframes "linked" to frames[key][i]: the ones on other properties at the same moment
 * (Position X with Position Y, scale with rotation…), so one easing change moves them together,
 * like a column of keyframes selected in After Effects.
 */
export function linkedKeys(keyframes, key, t) {
  const out = [];
  for (const [k, frames] of Object.entries(keyframes || {})) {
    const i = frames.findIndex((f) => Math.abs(f.t - t) < 1 / 120);
    if (i >= 0) out.push([k, i]);
  }
  // the clicked one first
  out.sort((a, b) => (a[0] === key ? -1 : b[0] === key ? 1 : 0));
  return out;
}

/* ---- presets ------------------------------------------------------------------------------ */

/** Robert Penner's families as cubic-beziers (easings.net), plus the physics ones by name. */
export const FAMILIES = [
  ['Sine', [0.12, 0, 0.39, 0], [0.61, 1, 0.88, 1], [0.37, 0, 0.63, 1]],
  ['Quad', [0.11, 0, 0.5, 0], [0.5, 1, 0.89, 1], [0.45, 0, 0.55, 1]],
  ['Cubic', [0.32, 0, 0.67, 0], [0.33, 1, 0.68, 1], [0.65, 0, 0.35, 1]],
  ['Quart', [0.5, 0, 0.75, 0], [0.25, 1, 0.5, 1], [0.76, 0, 0.24, 1]],
  ['Quint', [0.64, 0, 0.78, 0], [0.22, 1, 0.36, 1], [0.83, 0, 0.17, 1]],
  ['Expo', [0.7, 0, 0.84, 0], [0.16, 1, 0.3, 1], [0.87, 0, 0.13, 1]],
  ['Circ', [0.55, 0, 1, 0.45], [0, 0.55, 0.45, 1], [0.85, 0, 0.15, 1]],
  ['Back', [0.36, 0, 0.66, -0.56], [0.34, 1.56, 0.64, 1], [0.68, -0.6, 0.32, 1.6]],
  ['Elastic', 'elasticIn', 'elasticOut', 'elasticInOut'],
  ['Bounce', 'bounceIn', 'bounceOut', 'bounceInOut'],
];

/** The first row: the three every editor reaches for. */
export const BASICS = [
  ['Linear', 'linear'],
  ['Easy ease', [0.333, 0, 0.667, 1]],
  ['Hold', 'hold'],
];

export function sameEase(a, b) {
  if (a === b) return true;
  const ca = curveOf(a), cb = curveOf(b);
  if (!Array.isArray(ca) || !Array.isArray(cb)) return ca === cb;
  return ca.every((v, i) => near(v, cb[i], 0.006));
}

/** Points along an ease (for thumbnails and the graph), x and y in 0..1 (y may overshoot). */
export function samplePoints(e, n = 48) {
  const c = curveOf(e);
  if (c === null) return [[0, 0], [1, 0], [1, 1]];
  if (Array.isArray(c)) {
    // walk the bezier's own parameter so steep parts stay smooth
    const [x1, y1, x2, y2] = c;
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const s = i / n, m = 1 - s;
      pts.push([3 * m * m * s * x1 + 3 * m * s * s * x2 + s ** 3, 3 * m * m * s * y1 + 3 * m * s * s * y2 + s ** 3]);
    }
    return pts;
  }
  const pts = [];
  for (let i = 0; i <= n * 2; i++) pts.push([i / (n * 2), ease(c, i / (n * 2))]);
  return pts;
}

/** Relative speed along the ease (0..1 after normalising), for the speed shadow under the curve. */
export function speedProfile(e, n = 60) {
  const pts = samplePoints(e, n);
  const out = [];
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0];
    const dy = pts[i][1] - pts[i - 1][1];
    out.push([(pts[i][0] + pts[i - 1][0]) / 2, dx > 1e-6 ? Math.abs(dy / dx) : 0]);
  }
  const max = Math.max(1e-6, ...out.map((p) => Math.min(p[1], 8)));
  return out.map(([x, v]) => [x, Math.min(v, 8) / max]);
}

export const fmtCurve = (c) => (Array.isArray(c) ? `cubic-bezier(${c.map((v) => r3(v)).join(', ')})` : '');

/** "cubic-bezier(.17,.67,.83,.67)" or "0.17, 0.67, 0.83, 0.67" -> [x1, y1, x2, y2], or null. */
export function parseCurve(text) {
  const nums = String(text).match(/-?\d*\.?\d+(?:e-?\d+)?/gi);
  if (!nums || nums.length !== 4) return null;
  const c = nums.map(Number);
  if (c.some((v) => !Number.isFinite(v)) || c[0] < 0 || c[0] > 1 || c[2] < 0 || c[2] > 1) return null;
  return c;
}

/* ---- display units ------------------------------------------------------------------------ */

/**
 * How a property is shown in the inspector's sliders (keep in sync with VideoInspector / AudioTab):
 * stored as fractions, shown ×100. Rotation and colour are shown as stored.
 */
const PERCENT = new Set(['scale', 'opacity', 'crop.l', 'crop.t', 'crop.r', 'crop.b', 'volume']);
export function unitOf(key) {
  if (key === 'x' || key === 'y') return { scale: 100, suffix: '' };
  if (PERCENT.has(key)) return { scale: 100, suffix: '%' };
  if (key === 'rotation') return { scale: 1, suffix: '°' };
  return { scale: 1, suffix: '' };
}
/** A stored value as the user sees it ("42%", "-12.5", "90°"). */
export function shown(key, v) {
  // colours and gradients
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object') return Array.isArray(v.stops) ? `${v.type || 'linear'} gradient` : '…';
  const { scale, suffix } = unitOf(key);
  const n = v * scale;
  return `${Math.abs(n) >= 100 ? Math.round(n * 10) / 10 : Math.round(n * 100) / 100}${suffix}`;
}
