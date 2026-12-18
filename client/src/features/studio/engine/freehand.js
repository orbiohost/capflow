/*
 * The pencil tool's maths: a hand-drawn line (points from the pointer) into a few smooth bezier
 * points, the same points the pen tool makes, so a drawing stays sharp and editable.
 * After Schneider, "An Algorithm for Automatically Fitting Digitized Curves" (Graphics Gems).
 */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const times = (a, k) => [a[0] * k, a[1] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const len = (a) => Math.hypot(a[0], a[1]);
const unit = (a) => times(a, 1 / (len(a) || 1));
const at = (b, t) => {
  const m = 1 - t;
  return [0, 1].map((i) => m * m * m * b[0][i] + 3 * m * m * t * b[1][i] + 3 * m * t * t * b[2][i] + t * t * t * b[3][i]);
};

/** The curve through pts[0] and the last point, leaving along t1 and arriving along t2, closest to the rest. */
function bezierFor(pts, u, t1, t2) {
  const a = pts[0], z = pts[pts.length - 1];
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  pts.forEach((p, i) => {
    const t = u[i], m = 1 - t;
    const b1 = 3 * t * m * m, b2 = 3 * t * t * m;
    const A1 = times(t1, b1), A2 = times(t2, b2);
    c00 += dot(A1, A1);
    c01 += dot(A1, A2);
    c11 += dot(A2, A2);
    const rest = sub(p, add(times(a, m * m * m + b1), times(z, t * t * t + b2)));
    x0 += dot(A1, rest);
    x1 += dot(A2, rest);
  });
  const det = c00 * c11 - c01 * c01;
  const span = len(sub(z, a));
  let k1 = det ? (x0 * c11 - x1 * c01) / det : 0, k2 = det ? (c00 * x1 - c01 * x0) / det : 0;
  if (!(k1 > span * 1e-3) || !(k2 > span * 1e-3)) k1 = k2 = span / 3;
  return [a, add(a, times(t1, k1)), add(z, times(t2, k2)), z];
}

/** One step of Newton's method towards the curve's closest point to p. */
function nearer(b, p, t) {
  const d1 = [0, 1, 2].map((i) => times(sub(b[i + 1], b[i]), 3));
  const d2 = [0, 1].map((i) => times(sub(d1[i + 1], d1[i]), 2));
  const m = 1 - t, q = sub(at(b, t), p);
  const v = [0, 1].map((i) => m * m * d1[0][i] + 2 * m * t * d1[1][i] + t * t * d1[2][i]);
  const w = [0, 1].map((i) => m * d2[0][i] + t * d2[1][i]);
  const den = dot(v, v) + dot(q, w);
  return den ? Math.max(0, Math.min(1, t - dot(q, v) / den)) : t;
}

function fit(pts, t1, t2, error, out, depth) {
  if (pts.length === 2) {
    const k = len(sub(pts[1], pts[0])) / 3;
    out.push([pts[0], add(pts[0], times(t1, k)), add(pts[1], times(t2, k)), pts[1]]);
    return;
  }
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + len(sub(pts[i], pts[i - 1])));
  let u = d.map((x) => x / (d[d.length - 1] || 1));
  let split = pts.length >> 1;
  for (let round = 0; round < 5; round++) {
    const b = bezierFor(pts, u, t1, t2);
    let worst = 0;
    split = pts.length >> 1;
    pts.forEach((p, i) => {
      const e = len(sub(at(b, u[i]), p));
      if (e > worst && i > 0 && i < pts.length - 1) (worst = e), (split = i);
    });
    if (worst < error || depth > 24) return void out.push(b);
    if (worst > error * 4) break;
    u = u.map((t, i) => nearer(b, pts[i], t));
  }
  const way = unit(sub(pts[split - 1], pts[split + 1]));
  fit(pts.slice(0, split + 1), t1, way, error, out, depth + 1);
  fit(pts.slice(split), times(way, -1), t2, error, out, depth + 1);
}

const CORNER = 1.2; // radians: a turn sharper than this stays a corner

/**
 * Pointer points [[x, y]…] into pen points { x, y, ix, iy, ox, oy }. `smooth`: how far (px) the
 * result may be from what was drawn. A line that ends where it began comes back closed.
 */
export function fitStroke(raw, smooth = 2.5) {
  const pts = raw.filter((p, i) => i === 0 || len(sub(p, raw[i - 1])) > 0.75);
  if (pts.length < 2) return null;
  // take the jitter of the hand out, keeping both ends
  const passes = smooth > 1 ? Math.min(4, Math.round(smooth / 1.5)) : 0;
  let line = pts;
  for (let k = 0; k < passes; k++) line = line.map((p, i) => (i === 0 || i === line.length - 1 ? p : times(add(add(line[i - 1], times(p, 2)), line[i + 1]), 0.25)));
  const total = line.reduce((n, p, i) => n + (i ? len(sub(p, line[i - 1])) : 0), 0);
  const closed = line.length > 8 && total > 40 && len(sub(line[0], line[line.length - 1])) < Math.min(total * 0.06, 24);
  if (closed) line = [...line.slice(0, -1), line[0]];
  // corners: compare the direction a few px before and after each point
  const reach = Math.max(4, smooth * 1.2);
  const look = (i, dir) => {
    let j = i;
    while (line[j + dir] && len(sub(line[j], line[i])) < reach) j += dir;
    return sub(line[j], line[i]);
  };
  const cuts = [0];
  for (let i = 1; i < line.length - 1; i++) {
    const a = times(look(i, -1), -1), b = look(i, 1);
    const turn = Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], dot(a, b)));
    const last = cuts[cuts.length - 1];
    if (turn < CORNER) continue;
    if (last && len(sub(line[i], line[last.i ?? last])) < reach) {
      if (turn > last.turn) cuts[cuts.length - 1] = { i, turn };
    } else cuts.push({ i, turn });
  }
  // a loop without corners: three pieces, joined smoothly
  const loop = closed && cuts.length === 1;
  const third = Math.floor(line.length / 3);
  const idx = loop ? [0, third, third * 2, line.length - 1] : [...cuts.map((c) => c.i ?? c), line.length - 1];
  const along = (i) => unit(sub(line[i + 1] || line[1], line[i - 1] || line[line.length - 2]));
  const curves = [];
  for (let k = 1; k < idx.length; k++) {
    const part = line.slice(idx[k - 1], idx[k] + 1);
    if (part.length < 2) continue;
    const n = part.length, near = Math.min(3, n - 1);
    let t1 = unit(sub(part[near], part[0])), t2 = unit(sub(part[n - 1 - near], part[n - 1]));
    if (loop) {
      t1 = along(idx[k - 1]);
      t2 = times(along(idx[k]), -1);
    }
    fit(part, t1, t2, Math.max(0.5, smooth), curves, 0);
  }
  const point = (p) => ({ x: p[0], y: p[1], ix: 0, iy: 0, ox: 0, oy: 0 });
  const out = [point(curves[0][0])];
  for (const [a, b, c, d] of curves) {
    const from = out[out.length - 1], to = point(d);
    [from.ox, from.oy] = sub(b, a);
    [to.ix, to.iy] = sub(c, d);
    out.push(to);
  }
  if (closed && out.length > 2) {
    const end = out.pop();
    out[0].ix = end.ix;
    out[0].iy = end.iy;
  }
  return { points: out, closed: closed && out.length > 1 };
}
