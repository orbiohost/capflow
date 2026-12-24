/*
 * Shape layer path operators, After Effects style: Round Corners, Zig Zag, Pucker & Bloat, Twist,
 * Wiggle Paths, Offset Paths, and the tapered stroke. They work on outlines traced into points
 * ([{ pts: [[x, y]…], closed }], closed ones repeat their first point), centred on (0, 0).
 * Plain maths, no canvas: the order is the one below, each works on what the one before made.
 */
const { abs, atan2, cos, hypot, max, min, PI, sin } = Math;
const CORNER = 0.3; // a turn of more than this (radians) between two straight pieces is a corner

const isClosed = (p) => p.closed && p.pts.length > 3;
const lerp = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
const dist = (a, b) => hypot(b[0] - a[0], b[1] - a[1]);

/** Without points on top of each other (they have no direction). */
function clean(p) {
  const pts = p.pts.filter((q, i) => i === 0 || dist(q, p.pts[i - 1]) > 1e-3);
  return { ...p, pts: pts.length > 1 ? pts : p.pts.slice(0, 2) };
}

const turnAt = (a, b, c) => {
  const d = atan2(c[1] - b[1], c[0] - b[0]) - atan2(b[1] - a[1], b[0] - a[0]);
  return atan2(sin(d), cos(d));
};

/** Indexes of the corner points. A round outline has none. */
function corners({ pts, closed }) {
  const n = pts.length, out = [];
  for (let i = closed ? 0 : 1; i < n - 1; i++) {
    const before = i === 0 ? pts[n - 2] : pts[i - 1];
    if (abs(turnAt(before, pts[i], pts[i + 1])) > CORNER) out.push(i);
  }
  return out;
}

/** The outline cut at its corners: lists of points. Round outlines are cut into quarters. */
function edges(p) {
  const { pts, closed } = p, n = pts.length;
  let at = corners(p);
  if (closed) {
    if (at.length < 2) at = [0, 1, 2, 3].map((q) => Math.floor((q * (n - 1)) / 4));
    return at.map((a, i) => {
      const b = at[(i + 1) % at.length];
      return b > a ? pts.slice(a, b + 1) : [...pts.slice(a, n - 1), ...pts.slice(0, b + 1)];
    });
  }
  at = [0, ...at, n - 1];
  return at.slice(1).map((b, i) => pts.slice(at[i], b + 1));
}

/** `count` + 1 points evenly spread along a list of points. */
function spread(pts, count) {
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + dist(pts[i - 1], pts[i]));
  const total = at[at.length - 1] || 1, out = [];
  for (let i = 0, j = 1; i <= count; i++) {
    const d = (total * i) / count;
    while (j < at.length - 1 && at[j] < d) j++;
    out.push(lerp(pts[j - 1], pts[j], (d - at[j - 1]) / (at[j] - at[j - 1] || 1)));
  }
  return out;
}
const lengthOf = (pts) => pts.reduce((n, q, i) => n + (i ? dist(pts[i - 1], q) : 0), 0);
const join = (lists, closed) => ({ closed, pts: lists.flatMap((l, i) => (i ? l.slice(1) : l)) });

/** Enough points that bending the outline keeps it smooth; corners stay where they are. */
const dense = (p, step) => join(edges(p).map((e) => spread(e, max(2, min(80, Math.ceil(lengthOf(e) / step))))), p.closed);

function roundCorners(p, radius) {
  const at = new Set(corners(p));
  if (!at.size) return p;
  const { pts, closed } = p, n = pts.length, out = [];
  for (let i = 0; i < (closed ? n - 1 : n); i++) {
    if (!at.has(i)) {
      out.push(pts[i]);
      continue;
    }
    const b = pts[i], a = i === 0 ? pts[n - 2] : pts[i - 1], c = pts[i + 1];
    const da = dist(a, b), dc = dist(b, c);
    const half = (PI - abs(turnAt(a, b, c))) / 2;
    const d = min(radius / (Math.tan(half) || 1e-6), da / 2, dc / 2);
    const p0 = lerp(b, a, d / da), p1 = lerp(b, c, d / dc);
    for (let k = 0; k <= 8; k++) out.push(lerp(lerp(p0, b, k / 8), lerp(b, p1, k / 8), k / 8));
  }
  if (closed) out.push(out[0]);
  return { pts: out, closed };
}

function zigZag(p, size, ridges, smooth) {
  const steps = max(1, Math.round(ridges)) * 2;
  const lists = edges(p).map((e) => {
    const pts = spread(e, steps * (smooth ? 6 : 1));
    return pts.map((q, i) => {
      if (i === 0 || i === pts.length - 1) return q;
      const a = pts[i - 1], b = pts[i + 1], l = dist(a, b) || 1;
      const k = smooth ? sin((i / 6) * PI) : i % 2 ? 1 : -1;
      return [q[0] + ((b[1] - a[1]) / l) * size * k, q[1] - ((b[0] - a[0]) / l) * size * k];
    });
  });
  return join(lists, p.closed);
}

/** Negative puckers (corners out, sides in), positive bloats. amount -1..1 */
function puckerBloat(p, amount) {
  const lists = edges(p).map((e) => {
    const pts = spread(e, 24);
    return pts.map(([x, y], i) => {
      const k = 1 + amount * (1.6 * sin((PI * i) / 24) - 0.8);
      return [x * k, y * k];
    });
  });
  return join(lists, p.closed);
}

function twist(p, degrees, reach) {
  const a = (degrees * PI) / 180;
  return { ...p, pts: p.pts.map(([x, y]) => {
    const r = a * (1 - min(1, hypot(x, y) / reach));
    return [x * cos(r) - y * sin(r), x * sin(r) + y * cos(r)];
  }) };
}

// smooth noise over the picture and time: neighbours move together, closed outlines stay closed
const hash = (x, y, z) => {
  const s = sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
};
const fade = (t) => t * t * (3 - 2 * t);
function noise(x, y, z) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), u = fade(x - X), v = fade(y - Y), w = fade(z - Z);
  const mix = (a, b, k) => a + (b - a) * k;
  const face = (k) => mix(mix(hash(X, Y, k), hash(X + 1, Y, k), u), mix(hash(X, Y + 1, k), hash(X + 1, Y + 1, k), u), v);
  return mix(face(Z), face(Z + 1), w);
}
function wiggle(p, size, detail, time, scale) {
  const f = max(0.1, detail) / scale;
  return { ...p, pts: p.pts.map(([x, y]) => [x + noise(x * f, y * f, time) * size, y + noise(x * f + 50, y * f + 50, time + 100) * size]) };
}

const area = (pts) => pts.reduce((n, q, i) => (i ? n + pts[i - 1][0] * q[1] - q[0] * pts[i - 1][1] : n), 0) / 2;
/** Grow (or shrink) along the outline's own direction. `sign` is the winding that counts as outside. */
function offset(p, amount, sign) {
  const { pts, closed } = p, n = pts.length;
  const out = [];
  for (let i = 0; i < (closed ? n - 1 : n); i++) {
    const a = i ? pts[i - 1] : closed ? pts[n - 2] : pts[0];
    const c = i < n - 1 ? pts[i + 1] : pts[n - 1];
    const b = pts[i];
    let x1 = b[1] - a[1], y1 = a[0] - b[0], x2 = c[1] - b[1], y2 = b[0] - c[0];
    const l1 = hypot(x1, y1), l2 = hypot(x2, y2);
    if (l1) (x1 /= l1), (y1 /= l1);
    if (l2) (x2 /= l2), (y2 /= l2);
    if (!l1) (x1 = x2), (y1 = y2);
    if (!l2) (x2 = x1), (y2 = y1);
    let nx = x1 + x2, ny = y1 + y2;
    const l = hypot(nx, ny) || 1;
    nx /= l;
    ny /= l;
    const miter = min(2.5, 1 / max(0.4, nx * x1 + ny * y1)); // sharp corners stop growing, as a miter limit does
    out.push([b[0] + nx * amount * miter * sign, b[1] + ny * amount * miter * sign]);
  }
  if (closed) out.push(out[0]);
  return { pts: out, closed };
}

/** Which operators change the outline itself. */
export const bendsPath = (s) => !!(s.round || s.zigzag || s.pucker || s.twist || s.wiggle || s.offset);

/** The outline with every operator that is on applied. `unit`: one shape pixel in canvas pixels. */
export function bendPaths(paths, s, w, h, unit, time = 0) {
  const scale = max(w, h) || 1;
  let out = paths.map(clean).map((p) => ({ ...p, closed: isClosed(p) }));
  if (s.round && s.roRadius > 0) out = out.map((p) => roundCorners(p, s.roRadius * unit));
  if (s.zigzag && s.zzSize) out = out.map((p) => zigZag(p, s.zzSize * unit, s.zzRidges, s.zzSmooth >= 0.5));
  if (s.pucker && s.puAmount) out = out.map((p) => puckerBloat(p, s.puAmount));
  if ((s.twist && s.twAngle) || (s.wiggle && s.wiSize)) out = out.map((p) => dense(p, scale / 60));
  if (s.twist && s.twAngle) {
    const reach = max(1, ...out.flatMap((p) => p.pts.map(([x, y]) => hypot(x, y))));
    out = out.map((p) => twist(p, s.twAngle, reach));
  }
  if (s.wiggle && s.wiSize) out = out.map((p) => wiggle(p, s.wiSize * unit, s.wiDetail, time * s.wiSpeed, scale));
  if (s.offset && s.ofAmount) {
    // the biggest outline says which way is out: holes shrink while it grows
    const big = out.reduce((a, p) => (p.closed && abs(area(p.pts)) > abs(a) ? area(p.pts) : a), 0);
    out = out.map((p) => offset(p, s.ofAmount * unit, big >= 0 ? 1 : -1));
  }
  return out;
}

/**
 * A stroke that thins towards its ends, as outlines to fill. start / end: how much of it tapers (0..1).
 * wave: { amount 0..1, length px, phase ° } makes it thicker and thinner along the way.
 */
export function taperedStroke(pts, width, start, end, wave = null) {
  const line = clean({ pts }).pts;
  const total = lengthOf(line);
  if (line.length < 2 || !total) return [];
  const n = max(8, min(wave ? 1200 : 240, Math.ceil(total / max(2, min(width / 3, wave ? wave.length / 16 : Infinity)))));
  const p = spread(line, n), left = [], right = [];
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    const a = p[max(0, i - 1)], b = p[min(n, i + 1)], l = dist(a, b) || 1;
    const thin = min(start > 0 ? min(1, k / start) : 1, end > 0 ? min(1, (1 - k) / end) : 1);
    const swell = wave ? 1 - wave.amount * (0.5 - 0.5 * cos((2 * PI * k * total) / wave.length + (wave.phase * PI) / 180)) : 1;
    const r = (width / 2) * sin((thin * PI) / 2) * swell;
    const nx = ((b[1] - a[1]) / l) * r, ny = ((a[0] - b[0]) / l) * r;
    left.push([p[i][0] + nx, p[i][1] + ny]);
    right.push([p[i][0] - nx, p[i][1] - ny]);
  }
  return [...left, ...right.reverse()];
}
