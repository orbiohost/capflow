/*
 * Shape morphing: any shape as outlines, and outlines blended into one another.
 *
 * `shape.path` is the keyframe key. Its value is a list of outlines [{ points, closed }], points as
 * the pen tool keeps them (-0.5..0.5 of the shape's box, handles as offsets). While it is animated
 * the shape is drawn from it instead of from its type. Holes run the other way round than what they
 * are in (the canvas's "nonzero" rule), whatever rule the drawing had.
 *
 * Two outlines needn't have the same number of points: both get the other's points added where they
 * fall along the line (which doesn't change how either looks), starting from the spot that makes the
 * points travel least. An outline without a partner grows from, or shrinks to, its own middle.
 */
import { hasItems, itemFill, itemOutlines } from './shapeItems.js';

const { abs, cos, hypot, max, min, PI, sin, tan } = Math;
const P = (x, y, ix = 0, iy = 0, ox = 0, oy = 0) => ({ x, y, ix, iy, ox, oy });
const num = (v) => v || 0;

// ---- shapes as outlines (the same pictures as drawShape in the client's engine/draw.js) ----------

const K = (4 / 3) * tan(PI / 8); // handle length of a quarter circle

/** A rectangle with four radii (px), as [top left, top right, bottom right, bottom left]. */
function rectangle(w, h, radii = [0, 0, 0, 0], extra = null) {
  const hw = w / 2, hh = h / 2;
  let r = radii.map((v) => max(0, v || 0));
  const k = min(1, w / (r[0] + r[1] || 1e-9), w / (r[3] + r[2] || 1e-9), h / (r[0] + r[3] || 1e-9), h / (r[1] + r[2] || 1e-9));
  r = r.map((v) => v * k);
  const out = [];
  // corner, the direction arriving at it and the one leaving it
  const turn = (x, y, [ax, ay], [bx, by], q) => {
    if (q < 0.01) return out.push(P(x, y));
    out.push(P(x - ax * q, y - ay * q, 0, 0, ax * q * K, ay * q * K), P(x + bx * q, y + by * q, -bx * q * K, -by * q * K));
  };
  turn(-hw, -hh, [0, -1], [1, 0], r[0]);
  turn(hw, -hh, [1, 0], [0, 1], r[1]);
  turn(hw, hh, [0, 1], [-1, 0], r[2]);
  if (extra) out.push(...extra);
  turn(-hw, hh, [-1, 0], [0, -1], r[3]);
  return out;
}

/** The outline of a basic shape w x h px in size, points in px. */
function basic(shape, w, h, corners) {
  const hw = w / 2, hh = h / 2;
  switch (shape.type) {
    case 'roundRect': return rectangle(w, h, corners || Array(4).fill(min(w, h) * 0.2));
    case 'circle': return [P(0, -hh, -hw * K, 0, hw * K, 0), P(hw, 0, 0, -hh * K, 0, hh * K), P(0, hh, hw * K, 0, -hw * K, 0), P(-hw, 0, 0, hh * K, 0, -hh * K)];
    case 'triangle': return [P(0, -hh), P(hw, hh), P(-hw, hh)];
    case 'star':
    case 'burst': {
      const n = shape.type === 'star' ? 5 : 12, inner = shape.type === 'star' ? 0.45 : 0.72;
      return Array.from({ length: n * 2 }, (_, i) => {
        const r = i % 2 ? inner : 1, a = (i / (n * 2)) * PI * 2 - PI / 2;
        return P(cos(a) * hw * r, sin(a) * hh * r);
      });
    }
    case 'heart': return [
      P(0, hh * 0.7, hw * 1.3, -hh * 0.9, -hw * 1.3, -hh * 0.9),
      P(0, -hh * 0.45, -hw * 0.6, -hh * 0.65, hw * 0.6, -hh * 0.65),
    ];
    case 'arrow': {
      const s = hh * 0.35;
      return [P(-hw, -s), P(hw * 0.25, -s), P(hw * 0.25, -hh), P(hw, 0), P(hw * 0.25, hh), P(hw * 0.25, s), P(-hw, s)];
    }
    case 'line': {
      const top = -max(2, hh * 0.08), tall = max(4, hh * 0.16);
      return [P(-hw, top), P(hw, top), P(hw, top + tall), P(-hw, top + tall)];
    }
    case 'speech': {
      const r = min(w, h) * 0.18, tall = h * 0.78;
      const list = rectangle(w, tall, Array(4).fill(r), [P(-hw * 0.1, tall / 2), P(-hw * 0.55, tall / 2 + (h - tall)), P(-hw * 0.4, tall / 2)]);
      return list.map((p) => ({ ...p, y: p.y - (h - tall) / 2 }));
    }
    default: return rectangle(w, h, corners || undefined);
  }
}

const areaOf = (pts) => {
  let a = 0;
  // the curves count too: a circle of four points is more than a diamond, and a heart has only two
  const line = pts.flatMap((p, i) => {
    const n = pts[(i + 1) % pts.length];
    return [0, 0.25, 0.5, 0.75].map((s) => bez(p, n, s));
  });
  for (let i = 0, j = line.length - 1; i < line.length; j = i++) a += line[j][0] * line[i][1] - line[i][0] * line[j][1];
  return a / 2;
};
function bez(a, b, s) {
  const m = 1 - s;
  const f = (k) => m * m * m * a[k] + 3 * m * m * s * (a[k] + num(a[`o${k}`])) + 3 * m * s * s * (b[k] + num(b[`i${k}`])) + s * s * s * b[k];
  return [f('x'), f('y')];
}
const flip = (pts) => [...pts].reverse().map((p) => P(p.x, p.y, num(p.ox), num(p.oy), num(p.ix), num(p.iy)));

const inside = ([x, y], pts) => {
  let hit = false;
  const line = pts.flatMap((p, i) => [0, 0.25, 0.5, 0.75].map((s) => bez(p, pts[(i + 1) % pts.length], s)));
  for (let i = 0, j = line.length - 1; i < line.length; j = i++) {
    const [ax, ay] = line[i], [bx, by] = line[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
};

/** Outlines that fill the same with "nonzero", the biggest one clockwise. */
function wound(list, evenodd) {
  let out = list.map((c) => ({ closed: c.closed !== false, points: c.points.map((p) => P(p.x, p.y, num(p.ix), num(p.iy), num(p.ox), num(p.oy))) }));
  const areas = out.map((c) => areaOf(c.points));
  if (evenodd) {
    return out.map((c, i) => {
      if (!c.closed) return c;
      const depth = out.filter((o, j) => j !== i && o.closed && abs(areas[j]) > abs(areas[i]) && inside(bez(c.points[0], c.points[1] || c.points[0], 0.5), o.points)).length;
      return areas[i] > 0 === (depth % 2 === 0) ? c : { ...c, points: flip(c.points) };
    });
  }
  const big = areas.reduce((a, b) => (abs(b) > abs(a) ? b : a), 0);
  if (big < 0) out = out.map((c) => ({ ...c, points: flip(c.points) }));
  return out;
}

/**
 * Any shape as outlines in its own box. corners: the layer's corner radii (shape px) or null.
 * A drawing of several parts becomes all its outlines together, in one colour.
 */
export function outlineOf(shape, corners = null) {
  if (!shape) return [];
  if (hasItems(shape)) return wound(itemOutlines(shape));
  if (shape.type === 'path') return wound([{ points: shape.points || [], closed: shape.closed !== false }]);
  if (shape.type === 'contours') return wound(shape.contours || [], shape.rule === 'evenodd');
  if (shape.type === 'vector') return (shape.parts || []).flatMap((p) => wound(p.contours || [], p.rule === 'evenodd'));
  const w = max(1, shape.w || 300), h = max(1, shape.h || 300);
  const c = corners && ['rect', 'roundRect'].includes(shape.type) ? [corners.tl, corners.tr, corners.br, corners.bl] : null;
  return wound([{ closed: true, points: basic(shape, w, h, c).map((p) => P(p.x / w, p.y / h, p.ix / w, p.iy / h, p.ox / w, p.oy / h)) }]);
}

/** Make a shape BE these outlines (its animation was switched off). */
export function setOutline(shape, list) {
  for (const k of ['points', 'closed', 'contours', 'parts', 'rule', 'items']) delete shape[k];
  if (list.length === 1) Object.assign(shape, { type: 'path', points: structuredClone(list[0].points), closed: list[0].closed });
  else Object.assign(shape, { type: 'contours', contours: structuredClone(list), rule: 'nonzero' });
  shape.cap ||= 'round';
}

// ---- blending ----------------------------------------------------------------------------------

const STEPS = 12;
/** A line's segments with their lengths, and where each point is along it (0..1). */
function measure(c) {
  const p = c.points, n = p.length, segs = c.closed ? n : n - 1;
  const parts = [], frac = [0];
  let total = 0;
  for (let i = 0; i < segs; i++) {
    const a = p[i], b = p[(i + 1) % n];
    const len = [0];
    let last = [a.x, a.y];
    for (let k = 1; k <= STEPS; k++) {
      const q = bez(a, b, k / STEPS);
      len.push(len[k - 1] + hypot(q[0] - last[0], q[1] - last[1]));
      last = q;
    }
    parts.push({ a, b, len });
    total += len[STEPS];
    frac.push(total);
  }
  return { parts, frac: frac.map((f) => (total ? f / total : 0)), total };
}
/** Segment and parameter a fraction f along the line. */
function locate(m, f) {
  const d = max(0, min(1, f)) * m.total;
  let i = 0;
  while (i < m.parts.length - 1 && m.frac[i + 1] * m.total < d - 1e-9) i++;
  const { len } = m.parts[i], rest = d - m.frac[i] * m.total;
  let k = 1;
  while (k < STEPS && len[k] < rest) k++;
  return { i, s: max(0, min(1, (k - 1 + (rest - len[k - 1]) / (len[k] - len[k - 1] || 1)) / STEPS)) };
}
const pointAt = (m, f) => {
  const { i, s } = locate(m, f);
  return bez(m.parts[i].a, m.parts[i].b, s);
};

/** The line with exactly the points at these fractions (its own ones are among them). */
function resample(m, fractions, closed) {
  const at = fractions.map((f) => {
    const { i, s } = locate(m, f);
    // the very end of a segment is the start of the next one
    if (s > 1 - 1e-3 && (closed || i < m.parts.length - 1)) return { i: (i + 1) % m.parts.length, s: 0 };
    return { i, s: s < 1e-3 ? 0 : s };
  });
  const count = closed ? fractions.length : fractions.length - 1;
  const out = fractions.map((f, i) => {
    const { a, b } = m.parts[at[i].i], s = at[i].s;
    const [x, y] = bez(a, b, s), p = P(x, y);
    // a mask's soft edge, point by point
    if (a.f || b.f) p.f = num(a.f) + (num(b.f) - num(a.f)) * s;
    return p;
  });
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % fractions.length;
    const { i: seg, s: s0 } = at[i];
    const s1 = at[j].i === seg && at[j].s > s0 ? at[j].s : 1;
    const { a, b } = m.parts[seg], w = s1 - s0;
    for (const k of ['x', 'y']) {
      const c = [a[k], a[k] + num(a[`o${k}`]), b[k] + num(b[`i${k}`]), b[k]];
      const d = (s) => 3 * ((1 - s) ** 2 * (c[1] - c[0]) + 2 * (1 - s) * s * (c[2] - c[1]) + s * s * (c[3] - c[2]));
      out[i][`o${k}`] = (d(s0) * w) / 3;
      out[j][`i${k}`] = (-d(s1) * w) / 3;
    }
  }
  return out;
}

const NEAR = 0.03; // points closer than this along the line count as the same corner

/** Two outlines with the same points one by one: [points of a, points of b]. */
function match(a, b) {
  const closed = a.closed && b.closed;
  const open = (c) => (c.closed && !closed ? { closed: false, points: [...c.points.map((p) => ({ ...p })), { ...c.points[0], ox: 0, oy: 0 }] } : c);
  const A = open(a);
  let B = open(b);
  const ma = measure(A);
  let mb = measure(B);
  if (!ma.total || !mb.total || !ma.parts.length || !mb.parts.length) return null;
  if (closed && a.points.length === b.points.length) {
    // the same drawing, edited: its points already belong together
    const cost = (r) => a.points.reduce((s, p, i) => { const q = b.points[(i + r) % b.points.length]; return s + (p.x - q.x) ** 2 + (p.y - q.y) ** 2; }, 0);
    if (cost(0) < 1e-9 || a.points.every((p, i) => hypot(p.x - b.points[i].x, p.y - b.points[i].y) < 0.12)) return [a.points, b.points];
  }
  const probe = Array.from({ length: 32 }, (_, i) => pointAt(ma, i / 32));
  const far = (m, off) => probe.reduce((s, p, i) => {
    const q = pointAt(m, closed ? (i / 32 + off) % 1 : i / 32);
    return s + (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
  }, 0);
  let off = 0;
  if (closed) {
    // where b starts, so that some corner of a lands on some corner of b
    const fa = ma.frac.slice(0, -1), fb = mb.frac.slice(0, -1);
    const tries = fa.length * fb.length <= 400 ? fa.flatMap((x) => fb.map((y) => (((y - x) % 1) + 1) % 1)) : Array.from({ length: 96 }, (_, i) => i / 96);
    const nearest = (list) => list.reduce((b, t) => { const d = far(mb, t); return d < b.d - 1e-9 ? { t, d } : b; }, { t: 0, d: Infinity });
    const corner = nearest(tries), any = nearest(Array.from({ length: 96 }, (_, i) => i / 96));
    // corners that don't belong together turn the shape on its way (a square's and a circle's are an
    // eighth of a turn apart): then it goes the shortest way, and each keeps its corners to itself
    off = any.d < corner.d * 0.7 ? any.t : corner.t;
  } else {
    const back = { closed: false, points: flip(B.points) }, m2 = measure(back);
    if (far(m2, 0) < far(mb, 0)) (B = back), (mb = m2);
  }
  // every point of both, in order along a: [fraction on a, fraction on b]
  const list = ma.frac.slice(0, closed ? -1 : undefined).map((f) => ({ f, a: true }));
  const pairs = [];
  const taken = new Set();
  for (const y of mb.frac.slice(0, closed ? -1 : undefined)) {
    const f = closed ? (((y - off) % 1) + 1) % 1 : y;
    let twin = null, gap = NEAR;
    for (const p of list) {
      const g = closed ? min(abs(p.f - f), 1 - abs(p.f - f)) : abs(p.f - f);
      if (!taken.has(p) && g < gap) (gap = g), (twin = p);
    }
    if (twin) {
      taken.add(twin);
      pairs.push([twin.f, y]);
    } else pairs.push([f, y]);
  }
  for (const p of list) if (!taken.has(p)) pairs.push([p.f, closed ? (p.f + off) % 1 : p.f]);
  pairs.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  // a snapped pair may end up out of order on b: then nothing is snapped
  const turned = pairs.map(([, y]) => (((y - pairs[0][1]) % 1) + 1) % 1);
  if (closed && turned.some((y, i) => i && y < turned[i - 1] - 1e-9)) return plain(ma, mb, off);
  return [resample(ma, pairs.map((p) => p[0]), closed), resample(mb, pairs.map((p) => p[1]), closed)];
}
const lines = new WeakMap(); // points -> { to, pair }
/** Two closed point lists with their points matched up: [points of a, points of b], or null. */
export function matchLines(a, b) {
  let hit = lines.get(a);
  if (!hit || hit.to !== b) lines.set(a, (hit = { to: b, pair: match({ closed: true, points: a }, { closed: true, points: b }) }));
  return hit.pair;
}
function plain(ma, mb, off) {
  const f = [...new Set([...ma.frac.slice(0, -1), ...mb.frac.slice(0, -1).map((y) => (((y - off) % 1) + 1) % 1)].map((v) => Math.round(v * 1e6) / 1e6))].sort((x, y) => x - y);
  return [resample(ma, f, true), resample(mb, f.map((v) => (v + off) % 1), true)];
}

const middle = (pts) => {
  const n = pts.length || 1;
  return [pts.reduce((s, p) => s + p.x, 0) / n, pts.reduce((s, p) => s + p.y, 0) / n];
};

/** Which outline becomes which: [{ a, b, closed }] with point lists of equal length. */
function pairUp(A, B) {
  const info = (list) => list.filter((c) => c.points.length > 1).map((c) => ({ c, area: c.closed ? areaOf(c.points) : 0, mid: middle(c.points) })).sort((x, y) => abs(y.area) - abs(x.area));
  const left = info(A), right = info(B), out = [];
  const point = (c) => {
    const [x, y] = middle(c.points);
    return c.points.map(() => P(x, y));
  };
  for (const p of left) {
    // holes go to holes; the nearest one of about the same size
    let best = null, cost = Infinity;
    for (const q of right) {
      if (q.used || (p.area < 0) !== (q.area < 0)) continue;
      const d = hypot(p.mid[0] - q.mid[0], p.mid[1] - q.mid[1]) + abs(Math.sqrt(abs(p.area)) - Math.sqrt(abs(q.area)));
      if (d < cost) (cost = d), (best = q);
    }
    const m = best && match(p.c, best.c);
    if (m) {
      best.used = true;
      out.push({ a: m[0], b: m[1], closed: p.c.closed && best.c.closed });
    } else out.push({ a: p.c.points, b: point(p.c), closed: p.c.closed });
  }
  for (const q of right) if (!q.used) out.push({ a: point(q.c), b: q.c.points, closed: q.c.closed });
  return out;
}

const cache = new WeakMap(); // outlines -> { to, pairs }

export const isOutlines = (v) => Array.isArray(v) && Array.isArray(v[0]?.points);

/** Outlines a at k = 0, b at k = 1 (k may overshoot). */
export function lerpOutlines(a, b, k) {
  if (k === 0) return a;
  if (k === 1) return b;
  let hit = cache.get(a);
  if (!hit || hit.to !== b) cache.set(a, (hit = { to: b, pairs: pairUp(a, b) }));
  return hit.pairs.map(({ a: p, b: q, closed }) => ({
    closed,
    points: p.map((u, i) => {
      const v = q[i], o = {};
      for (const f of ['x', 'y', 'ix', 'iy', 'ox', 'oy']) o[f] = num(u[f]) + (num(v[f]) - num(u[f])) * k;
      return o;
    }),
  }));
}

const ownFill = (parts) => parts?.find((p) => p.fill !== undefined && p.fill !== 'transparent')?.fill;
/** The one colour a shape is filled with (a drawing: its first part's). */
export const fillOf = (shape) => (hasItems(shape) ? itemFill(shape) : shape?.type === 'vector' && !shape.flat ? ownFill(shape.parts) : undefined) ?? shape?.fill;

/** The shape as it is drawn with its path animated: its colours and outline, these lines. */
export function shapeWithOutlines(shape, list) {
  const { points: _p, parts, corners: _c, ...rest } = shape;
  // a drawing whose parts have colours of their own: the first one, until a morph gives it a colour (flat)
  const own = shape.type === 'vector' && !shape.flat ? ownFill(parts) : undefined;
  return { ...rest, type: 'contours', contours: list, rule: 'nonzero', ...(own !== undefined ? { fill: own } : {}), ...(list.every((c) => !c.closed) ? { fill: 'transparent' } : {}) };
}

