/*
 * The layer in pieces that fly or turn in perspective: Shatter, Pixel Polly, Card Dance. Where a
 * piece is comes from the time alone, so any frame can be drawn on its own, in any order.
 * A mesh here has `more`: per corner, how far away it is (keeps the picture straight on tilted
 * pieces) and how much light it gets.
 */
import { rnd } from './rnd';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const RAD = Math.PI / 180;

/** The part of a polygon nearer to a than to b. */
function nearer(poly, a, b) {
  const nx = b[0] - a[0], ny = b[1] - a[1], c = (nx * (a[0] + b[0]) + ny * (a[1] + b[1])) / 2, out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], dp = p[0] * nx + p[1] * ny - c, dq = q[0] * nx + q[1] * ny - c;
    if (dp <= 0) out.push(p);
    if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) {
      const t = dp / (dp - dq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

const cache = new Map();
/** The pieces a W x H frame breaks into: convex polygons, project pixels. */
export function piecesOf({ pattern, count, seed, x, y }, W, H) {
  const key = [pattern, count, seed, pattern ? 0 : Math.round(x), pattern ? 0 : Math.round(y), Math.round(W), Math.round(H)].join();
  if (cache.has(key)) return cache.get(key);
  const out = [], box = [[0, 0], [W, 0], [W, H], [0, H]];
  if (!pattern) {
    // glass: small splinters at the break point, bigger ones further out
    const pts = [], far = Math.hypot(W, H);
    for (let i = 0; pts.length < count && i < count * 30; i++) {
      const r = rnd(i, seed, 1) ** 1.7 * far, a = rnd(i, seed, 2) * Math.PI * 2, p = [x + Math.cos(a) * r, y + Math.sin(a) * r];
      if (p[0] > 0 && p[1] > 0 && p[0] < W && p[1] < H) pts.push(p);
    }
    for (const a of pts) {
      const near = pts.filter((b) => b !== a).map((b) => [Math.hypot(b[0] - a[0], b[1] - a[1]), b]).sort((p, q) => p[0] - q[0]);
      let poly = box;
      for (const [d, b] of near) {
        if (d > 2 * Math.max(...poly.map((p) => Math.hypot(p[0] - a[0], p[1] - a[1])))) break;
        poly = nearer(poly, a, b);
      }
      if (poly.length > 2) out.push(poly);
    }
  } else if (pattern === 4) {
    const n = Math.max(1, Math.round(Math.sqrt(count) * 1.5));
    for (let i = 0; i < n; i++) out.push([[(i / n) * W, 0], [((i + 1) / n) * W, 0], [((i + 1) / n) * W, H], [(i / n) * W, H]]);
  } else {
    const wide = pattern === 1 ? 2 : 1, each = Math.sqrt((W * H * (pattern === 3 ? 2 : 1)) / count / wide);
    const rows = Math.max(1, Math.round(H / each)), cols = Math.max(1, Math.round(W / (each * wide))), w = W / cols, h = H / rows;
    for (let r = 0; r < rows; r++) {
      const odd = pattern === 1 && r % 2 ? 0.5 : 0;
      for (let c = 0; c < cols + (odd ? 1 : 0); c++) {
        const x0 = Math.max(0, (c - odd) * w), x1 = Math.min(W, (c + 1 - odd) * w), y0 = r * h, y1 = (r + 1) * h;
        if (pattern !== 3) out.push([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
        else if ((r + c) % 2) out.push([[x0, y0], [x1, y0], [x1, y1]], [[x0, y0], [x1, y1], [x0, y1]]);
        else out.push([[x0, y0], [x1, y0], [x0, y1]], [[x1, y0], [x1, y1], [x0, y1]]);
      }
    }
  }
  if (cache.size > 12) cache.clear();
  cache.set(key, out);
  return out;
}

/** Collects corners: project pixels in 3D (z away from the viewer) into canvas pixels. */
function builder(W, H, unit, D) {
  const pos = [], uv = [], more = [], idx = [];
  return {
    add(p, u, v, light) {
      const w = Math.max(0.02, (D + p[2]) / D);
      pos.push((W / 2 + (p[0] - W / 2) / w) * unit, (H / 2 + (p[1] - H / 2) / w) * unit, p[2] / (Math.abs(p[2]) + D) * 0.98);
      uv.push(u / W, 1 - v / H);
      more.push(w, light);
      return pos.length / 3 - 1;
    },
    face(list) {
      for (let i = 2; i < list.length; i++) idx.push(list[0], list[i - 1], list[i]);
    },
    done: () => ({ pos: new Float32Array(pos), uv: new Float32Array(uv), more: new Float32Array(more), idx: new Uint32Array(idx) }),
  };
}

/** Turn v about the unit axis a by the angle whose cosine and sine these are (Rodrigues). */
const spun = (v, a, c, s) => {
  const d = (a[0] * v[0] + a[1] * v[1] + a[2] * v[2]) * (1 - c);
  return [v[0] * c + (a[1] * v[2] - a[2] * v[1]) * s + a[0] * d, v[1] * c + (a[2] * v[0] - a[0] * v[2]) * s + a[1] * d, v[2] * c + (a[0] * v[1] - a[1] * v[0]) * s + a[2] * d];
};
const LAMP = [-0.42, -0.57, -0.7];
const lit = (n, k) => 1 + k * ((Math.max(0, n[0] * LAMP[0] + n[1] * LAMP[1] + n[2] * LAMP[2]) - 0.7) * 1.1);

export function shatterMesh(v, { w, h, unit, time = 0 }) {
  const W = w / unit, H = h / unit, seed = Math.round(v.seed) || 0, D = Math.max(200, v.camera);
  const list = piecesOf({ pattern: Math.round(v.pattern), count: clamp(Math.round(v.pieces), 1, 4000), seed, x: v.forceX, y: v.forceY }, W, H);
  const b = builder(W, H, unit, D), k = v.light / 100, ga = (v.gravityAngle - 90) * RAD, mess = v.random / 100, thick = Math.max(0, v.depth);
  list.forEach((poly, i) => {
    let cx = 0, cy = 0;
    for (const p of poly) {
      cx += p[0] / poly.length;
      cy += p[1] / poly.length;
    }
    const dx = cx - v.forceX, dy = cy - v.forceY, dist = Math.hypot(dx, dy), R = (n) => rnd(i, seed, n);
    // the crack runs outwards; past the reach the layer holds
    const age = dist > v.radius ? 0 : Math.max(0, time - v.start - dist / Math.max(1, v.spread));
    let at = [cx, cy, 0], axis = [1, 0, 0], c = 1, s = 0;
    if (age > 0) {
      const push = v.strength * (1 - 0.6 * Math.min(1, dist / Math.max(1, Math.min(v.radius, W)))) * (1 + mess * (R(10) * 2 - 1));
      const l = Math.hypot(dx, dy) || 1, wild = mess * 0.7;
      const dir = [dx / l + wild * (R(11) * 2 - 1), dy / l + wild * (R(12) * 2 - 1), (-v.toward / 100) * 2 * (1 + mess * (R(13) * 2 - 1))];
      const run = v.drag > 0.001 ? (1 - Math.exp(-v.drag * age)) / v.drag : age, fall = 0.5 * v.gravity * age * age;
      at = [cx + dir[0] * push * run + Math.cos(ga) * fall, cy + dir[1] * push * run + Math.sin(ga) * fall, dir[2] * push * run];
      if (at[2] < -D * 0.95) return; // past the camera
      const a = [R(14) * 2 - 1, R(15) * 2 - 1, (R(16) * 2 - 1) * 0.6], n = Math.hypot(...a) || 1;
      axis = a.map((x) => x / n);
      const turn = v.spin * (0.4 + 0.6 * R(17)) * run * RAD;
      c = Math.cos(turn);
      s = Math.sin(turn);
    }
    const place = (p, z) => {
      const q = spun([p[0] - cx, p[1] - cy, z], axis, c, s);
      return [at[0] + q[0], at[1] + q[1], at[2] + q[2]];
    };
    const n = spun([0, 0, -1], axis, c, s), front = age > 0 ? lit(n, k) : 1, back = lit(n.map((x) => -x), k) * 0.8;
    b.face(poly.map((p) => b.add(place(p, 0), p[0], p[1], front)));
    if (age <= 0) return;
    b.face([...poly].reverse().map((p) => b.add(place(p, thick || 0.5), p[0], p[1], back)));
    if (thick < 0.5) return;
    poly.forEach((p, j) => {
      const q = poly[(j + 1) % poly.length], e = [q[1] - p[1], p[0] - q[0]], m = Math.hypot(...e) || 1;
      const side = lit(spun([e[0] / m, e[1] / m, 0], axis, c, s), Math.max(k, 0.5)) * 0.75;
      b.face([b.add(place(p, 0), p[0], p[1], side), b.add(place(p, thick), p[0], p[1], side), b.add(place(q, thick), q[0], q[1], side), b.add(place(q, 0), q[0], q[1], side)]);
    });
  });
  return b.done();
}

let small = null;
/** The brightness (0..1) of each cell of a picture. */
function cellTones(map, cols, rows) {
  small ||= document.createElement('canvas');
  Object.assign(small, { width: cols, height: rows });
  const x = small.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.drawImage(map, 0, 0, cols, rows);
  const d = x.getImageData(0, 0, cols, rows).data;
  return (c, r) => {
    const i = (r * cols + c) * 4;
    return ((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255) * (d[i + 3] / 255);
  };
}

export function cardDanceMesh(v, { w, h, unit, time = 0, map }) {
  const W = w / unit, H = h / unit, rows = clamp(Math.round(v.rows), 1, 100), cols = clamp(Math.round(v.columns), 1, 100);
  const b = builder(W, H, unit, Math.max(200, v.camera)), cw = W / cols, ch = H / rows, tone = map ? cellTones(map, cols, rows) : null;
  // how much each card moves: -1..1 for waves and noise, 0..1 otherwise
  const much = (c, r) => {
    if (tone) return tone(c, r);
    const x = (c + 0.5) / cols, y = (r + 0.5) / rows, kind = Math.round(v.source), t = time * v.speed;
    if (kind === 1) return x;
    if (kind === 2) return y;
    if (kind === 3) return Math.min(1, Math.hypot((x - 0.5) * 2, (y - 0.5) * 2) / 1.414);
    if (kind === 4) return rnd(c, r, 3);
    if (kind === 5) return Math.sin(t * (0.6 + rnd(c, r, 1)) * 2 + rnd(c, r, 2) * 6.283);
    return Math.sin((x + y * 0.35) * v.cycles * Math.PI * 2 - t * 2);
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = much(c, r), cx = (c + 0.5) * cw, cy = (r + 0.5) * ch, size = Math.max(0, 1 + (v.scale / 100) * k);
      const [sx, x1, sy, y1, sz, z1] = [v.rx, v.ry, v.rz].flatMap((a) => [Math.sin(a * k * RAD), Math.cos(a * k * RAD)]);
      const turn = ([x, y, z]) => {
        const a = [x * z1 - y * sz, x * sz + y * z1, z], e = [a[0] * y1 + a[2] * sy, a[1], a[2] * y1 - a[0] * sy];
        return [e[0], e[1] * x1 - e[2] * sx, e[1] * sx + e[2] * x1];
      };
      const n = turn([0, 0, -1]), light = lit(n[2] > 0 ? n.map((q) => -q) : n, v.light / 100);
      b.face([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, e]) => {
        const p = turn([(a * cw * size) / 2, (e * ch * size) / 2, 0]);
        return b.add([cx + v.x * k + p[0], cy + v.y * k + p[1], v.z * k + p[2]], cx + (a * cw) / 2, cy + (e * ch) / 2, light);
      }));
    }
  }
  return b.done();
}
