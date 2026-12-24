/*
 * Mask outlines beyond the plain ones: a soft edge that differs from point to point (`f` on a point,
 * px at 1080p, outwards; below 0 inwards) and mask paths that turn and grow like one object between
 * two keyframes instead of each point going straight (mask.smart).
 */
import { matchLines } from './morph.js';

const { atan2, cos, hypot, max, min, sin, sqrt } = Math;
const n0 = (v) => v || 0;
const lerp = (a, b, k) => a + (b - a) * k;

export const hasSoftPoints = (pts) => Array.isArray(pts) && pts.some((p) => p.f);

/** The outline as a polygon in px (box w x h around mx, my): [{ x, y, nx, ny, f }], n pointing out. */
export function flatOutline(pts, w, h, mx = 0, my = 0, steps = 16) {
  const out = [];
  let area = 0;
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length];
    const X = [a.x, a.x + n0(a.ox), b.x + n0(b.ix), b.x].map((v) => v * w + mx);
    const Y = [a.y, a.y + n0(a.oy), b.y + n0(b.iy), b.y].map((v) => v * h + my);
    for (let k = 0; k < steps; k++) {
      const s = k / steps, m = 1 - s, c = [m * m * m, 3 * m * m * s, 3 * m * s * s, s * s * s];
      out.push({ x: X.reduce((t, v, j) => t + v * c[j], 0), y: Y.reduce((t, v, j) => t + v * c[j], 0), f: lerp(n0(a.f), n0(b.f), s * s * (3 - 2 * s)) });
    }
  });
  const n = out.length;
  for (let i = 0; i < n; i++) area += out[i].x * out[(i + 1) % n].y - out[(i + 1) % n].x * out[i].y;
  const side = area >= 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    // the normal between the edges before and after, so corners go out along their middle
    const p = out[(i - 1 + n) % n], c = out[i], q = out[(i + 1) % n];
    const la = hypot(c.x - p.x, c.y - p.y) || 1, lb = hypot(q.x - c.x, q.y - c.y) || 1;
    const dx = (c.x - p.x) / la + (q.x - c.x) / lb, dy = (c.y - p.y) / la + (q.y - c.y) / lb, l = hypot(dx, dy) || 1;
    // a corner reaches further, so that its edges are the wanted distance away
    const long = min(2, 2 / l);
    c.nx = (dy / l) * side * long;
    c.ny = (-dx / l) * side * long;
  }
  return out;
}

/** Which way is out at point i, in px: [nx, ny] of length 1. */
export function outwards(pts, i, w, h) {
  const p = flatOutline(pts, w, h, 0, 0, 8)[i * 8], l = hypot(p.nx, p.ny) || 1;
  return [p.nx / l, p.ny / l];
}

/** Path a at 0, b at 1: turned, scaled and moved as a whole; only what is left over bends. */
export function smartPath(a, b, k) {
  if (k <= 0) return a;
  if (k >= 1) return b;
  // the same number of points: they belong together one by one, as they were drawn
  const pair = a.length === b.length ? [a, b] : matchLines(a, b);
  if (!pair) return k < 1 ? a : b;
  const [A, B] = pair, n = A.length;
  const mid = (l) => [l.reduce((s, p) => s + p.x, 0) / n, l.reduce((s, p) => s + p.y, 0) / n];
  const ca = mid(A), cb = mid(B);
  let re = 0, im = 0, sa = 0, sb = 0;
  for (let i = 0; i < n; i++) {
    const ax = A[i].x - ca[0], ay = A[i].y - ca[1], bx = B[i].x - cb[0], by = B[i].y - cb[1];
    re += ax * bx + ay * by;
    im += ax * by - ay * bx;
    sa += ax * ax + ay * ay;
    sb += bx * bx + by * by;
  }
  const turn = atan2(im, re), size = sa > 1e-12 && sb > 1e-12 ? sqrt(sb / sa) : 1;
  // a moved to b as a rigid thing, and b as seen from a
  const r = turn * k, z = size ** k, zb = z / size, rb = r - turn;
  const go = (x, y, ang, s) => [(x * cos(ang) - y * sin(ang)) * s, (x * sin(ang) + y * cos(ang)) * s];
  const cx = lerp(ca[0], cb[0], k), cy = lerp(ca[1], cb[1], k);
  return A.map((p, i) => {
    const q = B[i], o = {};
    const mix = (px, py, qx, qy) => {
      const u = go(px, py, r, z), v = go(qx, qy, rb, zb);
      return [lerp(u[0], v[0], k), lerp(u[1], v[1], k)];
    };
    const [x, y] = mix(p.x - ca[0], p.y - ca[1], q.x - cb[0], q.y - cb[1]);
    o.x = cx + x;
    o.y = cy + y;
    [o.ix, o.iy] = mix(n0(p.ix), n0(p.iy), n0(q.ix), n0(q.iy));
    [o.ox, o.oy] = mix(n0(p.ox), n0(p.oy), n0(q.ox), n0(q.oy));
    if (p.f || q.f) o.f = max(-1000, min(1000, lerp(n0(p.f), n0(q.f), k)));
    return o;
  });
}
