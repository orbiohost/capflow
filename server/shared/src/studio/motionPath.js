/*
 * Motion paths: position keyframes joined by curves instead of straight lines, as in After Effects.
 *
 * Storage: `so` / `si` on the x AND y keyframes, the handle leaving / arriving at that keyframe as an
 * offset in the same units as its value (fractions of the frame); `asp` is the frame's width / height
 * when the curve was made, so speed along it is measured on screen and not in fractions. A segment is
 * curved when x and y have keyframes at both of its ends and one of its handles is set. Each axis
 * keeps its own easing: how far ALONG the curve it is, so both with the same easing stay on the line.
 */
const { abs, atan2, hypot, max, min, PI } = Math;
const N = 48;
const SAME = 1e-4;

export const hasHandle = (f) => f?.so !== undefined || f?.si !== undefined;
const at = (list, t) => list?.find((f) => abs(f.t - t) < SAME);
const cubic = (p0, p1, p2, p3, s) => {
  const m = 1 - s;
  return m * m * m * p0 + 3 * m * m * s * p1 + 3 * m * s * s * p2 + s * s * s * p3;
};
const slope = (p0, p1, p2, p3, s) => {
  const m = 1 - s;
  return 3 * (m * m * (p1 - p0) + 2 * m * s * (p2 - p1) + s * s * (p3 - p2));
};

const tables = new WeakMap(); // keyframe -> { nums, seg }

/** The curve between keyframes ax, ay and bx, by: control points and how long it is up to each step. */
function segment(ax, ay, bx, by) {
  const nums = [ax.v, ax.v + (ax.so || 0), bx.v + (bx.si || 0), bx.v, ay.v, ay.v + (ay.so || 0), by.v + (by.si || 0), by.v, ax.asp || bx.asp || 16 / 9];
  const hit = tables.get(ax);
  if (hit && nums.every((n, i) => n === hit.nums[i])) return hit.seg;
  const X = nums.slice(0, 4), Y = nums.slice(4, 8), asp = nums[8];
  const len = [0];
  let px = X[0], py = Y[0];
  for (let i = 1; i <= N; i++) {
    const x = cubic(...X, i / N), y = cubic(...Y, i / N);
    len.push(len[i - 1] + hypot((x - px) * asp, y - py));
    px = x;
    py = y;
  }
  const seg = { X, Y, asp, len, total: len[N] };
  tables.set(ax, { nums, seg });
  return seg;
}

/** Fraction of the length -> the curve's own parameter. */
function paramAt({ len, total }, u) {
  if (!(total > 0) || u <= 0) return 0;
  if (u >= 1) return 1;
  const d = u * total;
  let lo = 0, hi = N;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (len[mid] <= d) lo = mid;
    else hi = mid;
  }
  return (lo + (d - len[lo]) / (len[hi] - len[lo] || 1)) / N;
}

/** The curved segment from keyframe a to b of `key`, or null when it is a straight one. */
export function curveBetween(clip, key, a, b) {
  if (a.so === undefined && b.si === undefined) return null;
  const other = clip.keyframes?.[key === 'x' ? 'y' : 'x'];
  const oa = at(other, a.t), ob = at(other, b.t);
  if (!oa || !ob) return null;
  if (!(a.so || oa.so || b.si || ob.si)) return null;
  return key === 'x' ? segment(a, oa, b, ob) : segment(oa, a, ob, b);
}

/** The value of `key` a fraction u along the curve. Past the ends (overshoot) it goes straight on. */
export function valueOnCurve(seg, key, u) {
  const P = key === 'x' ? seg.X : seg.Y;
  if (u >= 0 && u <= 1) return cubic(...P, paramAt(seg, u));
  const end = u > 1 ? 1 : 0, over = u - end;
  const [dx, dy] = tangent(seg, end);
  const d = key === 'x' ? dx : dy;
  return P[end * 3] + d * over * seg.total;
}

/** Which way the curve runs at parameter s, [dx, dy] in frame fractions for one unit of its length. */
function tangent(seg, s) {
  const asp = seg.asp ?? 1;
  let dx = slope(...seg.X, s), dy = slope(...seg.Y, s);
  if (hypot(dx, dy) < 1e-9) {
    // no handle at this end: towards the next control point that is somewhere else
    const e = s < 0.5 ? 1e-3 : 1 - 1e-3;
    dx = slope(...seg.X, e);
    dy = slope(...seg.Y, e);
  }
  const l = hypot(dx * asp, dy) || 1;
  return [dx / l, dy / l];
}

/** Direction of travel [dx, dy] (frame fractions) a fraction u along the curve. */
export const curveDirection = (seg, u) => tangent(seg, paramAt(seg, max(0, min(1, u))));

const split = (P, s) => {
  const mix = (a, b) => a + (b - a) * s;
  const a = mix(P[0], P[1]), b = mix(P[1], P[2]), c = mix(P[2], P[3]);
  const d = mix(a, b), e = mix(b, c), m = mix(d, e);
  return { so: a - P[0], si: d - m, v: m, so2: e - m, si2: c - P[3] };
};

/**
 * Put a keyframe on a curve at time t without changing the line: x and y both get one, and the
 * handles around it are shortened to match. u(a, b, t): how far along the segment the motion is.
 * Returns false when t isn't inside a curved segment.
 */
export function keyOnCurve(clip, t, u, easing = 'linear') {
  const xs = clip.keyframes?.x, ys = clip.keyframes?.y;
  if (!xs || !ys) return false;
  const i = xs.findIndex((f, n) => n > 0 && xs[n - 1].t < t - SAME && f.t > t + SAME);
  if (i < 1) return false;
  const a = xs[i - 1], b = xs[i];
  const seg = curveBetween(clip, 'x', a, b);
  if (!seg) return false;
  const oa = at(ys, a.t), ob = at(ys, b.t);
  const s = paramAt(seg, max(0, min(1, u(a, b, t))));
  for (const [list, from, to, P] of [[xs, a, b, seg.X], [ys, oa, ob, seg.Y]]) {
    const r = split(P, s);
    from.so = r.so;
    to.si = r.si2;
    list.push({ t, v: r.v, ease: easing, si: r.si, so: r.so2, ...(a.asp ? { asp: a.asp } : {}) });
    list.sort((p, q) => p.t - q.t);
  }
  return true;
}

/** Position keyframes at the same moments: [{ t, x, y }] with x, y the keyframes. */
export function pathKeys(clip) {
  const ys = clip.keyframes?.y;
  return (clip.keyframes?.x || []).flatMap((x) => {
    const y = at(ys, x.t);
    return y && typeof x.v === 'number' ? [{ t: x.t, x, y }] : [];
  });
}

/** x and y get keyframes at the same moments, so every one of them can have handles. valueOf(key, t). */
export function pairKeys(clip, valueOf) {
  const kf = (clip.keyframes ||= {});
  if (!kf.x?.length && !kf.y?.length) return [];
  const times = [...(kf.x || []), ...(kf.y || [])].map((f) => f.t);
  const missing = [];
  for (const key of ['x', 'y']) {
    for (const t of times) if (!at(kf[key], t) && !missing.some((m) => m.key === key && abs(m.t - t) < SAME)) missing.push({ key, t, v: valueOf(key, t) });
  }
  for (const { key, t, v } of missing) {
    const twin = at(kf[key === 'x' ? 'y' : 'x'], t);
    (kf[key] ||= []).push({ t, v, ease: twin?.ease ?? 'linear' });
  }
  for (const key of ['x', 'y']) kf[key].sort((p, q) => p.t - q.t);
  return pathKeys(clip);
}

/** Set a keyframe's handles: out / in are [dx, dy] in frame fractions, or null for none (a corner). */
export function setHandles(key, { out, in: into }, asp) {
  for (const [axis, i] of [['x', 0], ['y', 1]]) {
    if (out !== undefined) key[axis].so = out ? out[i] : 0;
    if (into !== undefined) key[axis].si = into ? into[i] : 0;
    if (asp) key[axis].asp = asp;
  }
}

/** Handles that make the whole path (or the keyframes at `times`) one smooth line. */
export function smoothPath(clip, asp, times = null) {
  const keys = pathKeys(clip);
  const dist = (p, q) => hypot((q.x.v - p.x.v) * asp, q.y.v - p.y.v);
  const inner = (i) => {
    const p = keys[i - 1], k = keys[i], n = keys[i + 1];
    const d = hypot((n.x.v - p.x.v) * asp, n.y.v - p.y.v) || 1;
    const dir = [(n.x.v - p.x.v) / d, (n.y.v - p.y.v) / d];
    const a = dist(p, k) / 3, b = dist(k, n) / 3;
    return { in: [-dir[0] * a, -dir[1] * a], out: [dir[0] * b, dir[1] * b] };
  };
  keys.forEach((k, i) => {
    if (times && !times.some((t) => abs(t - k.t) < SAME)) return;
    if (keys.length < 3) return setHandles(k, { in: null, out: null }, asp);
    if (i > 0 && i < keys.length - 1) return setHandles(k, inner(i), asp);
    // the ends lean towards their neighbour's handle
    const n = i ? keys[i - 1] : keys[1], h = inner(i ? i - 1 : 1)[i ? 'out' : 'in'];
    const lean = [(n.x.v + h[0] - k.x.v) / 2, (n.y.v + h[1] - k.y.v) / 2];
    return setHandles(k, i ? { in: lean, out: null } : { in: null, out: lean }, asp);
  });
  return keys.length;
}

/** Straight lines again. */
export function straightPath(clip, times = null) {
  for (const key of ['x', 'y']) {
    for (const f of clip.keyframes?.[key] || []) {
      if (times && !times.some((t) => abs(t - f.t) < SAME)) continue;
      if (times) {
        f.so = 0;
        f.si = 0;
      } else for (const p of ['so', 'si', 'asp']) delete f[p];
    }
  }
}

/** Angle in degrees of a direction in frame fractions, on a W x H frame. */
export const degrees = (dx, dy, W, H) => (atan2(dy * H, dx * W) * 180) / PI;

/**
 * The outline of an SVG line as position keyframes. contour: { points, closed } (svg.js) in the
 * clip's own position units; ease: an easing of the whole move, cut up between the points so the
 * speed runs through them. splitEase(y) -> parts, see easing.js.
 */
export function framesFromContour(contour, { from, duration, asp, easing, cut }) {
  const pts = contour.points.map((p) => ({ ...p }));
  if (contour.closed) pts.push({ ...pts[0], ox: 0, oy: 0 });
  const mk = (p, axis, last, first) => ({ t: 0, v: p[axis], ease: 'linear', si: first ? 0 : p[`i${axis}`] || 0, so: last ? 0 : p[`o${axis}`] || 0, asp });
  const x = pts.map((p, i) => mk(p, 'x', i === pts.length - 1, i === 0)), y = pts.map((p, i) => mk(p, 'y', i === pts.length - 1, i === 0));
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + segment(x[i - 1], y[i - 1], x[i], y[i]).total);
  const total = len[len.length - 1];
  if (!(total > 0)) return null;
  const parts = cut(easing, len.slice(1, -1).map((d) => d / total));
  let t = 0;
  for (let i = 0; i < pts.length; i++) {
    x[i].t = y[i].t = from + duration * t;
    if (i < parts.length) {
      x[i].ease = parts[i].ease;
      y[i].ease = parts[i].ease;
      t = parts[i].end;
    }
  }
  return { x, y, length: total };
}
