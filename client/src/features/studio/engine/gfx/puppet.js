/*
 * Puppet tool maths (After Effects' Puppet Position, Advanced, Bend, Starch and Overlap pins).
 *
 * Pins live in the layer's own space (-0.5..0.5 of its drawn content, like masks and paint), so
 * they move with the layer. Each frame a triangle mesh over the layer is bent:
 *   Position / Advanced pins pull the mesh (rigid moving least squares, Schaefer et al. 2006)
 *   Advanced / Bend pins add rotation and scale around themselves, fading out over their extent
 *   Starch pins blend towards one rigid motion of the whole layer, so that area doesn't bend
 *   Overlap pins push their area towards the viewer (or away): the GPU's depth test then decides
 *     which part is in front where the layer folds over itself
 * Effect params, per pin i: type{i}, rest{i}X/Y (where it was put down), p{i}X/Y (where it is),
 * rot{i} (degrees), scl{i} (1 = 100%), amt{i} (starch / overlap amount, %), ext{i} (extent, share
 * of the layer's width). Every number can be keyframed.
 */

export const MAX_PINS = 16;
export const PIN_TYPES = [
  ['position', 'Position'],
  ['advanced', 'Advanced (position, rotation, scale)'],
  ['bend', 'Bend (rotation and scale)'],
  ['starch', 'Starch (keeps an area stiff)'],
  ['overlap', 'Overlap (in front / behind)'],
];
export const PIN_DEFAULTS = { rot: 0, scl: 1, amt: 50, ext: 0.2 };

/** Pin indexes in use on a Puppet effect (its params). */
export const pinIndexes = (params) => Array.from({ length: MAX_PINS }, (_, i) => i).filter((i) => typeof params?.[`rest${i}X`] === 'number');

/** The pins with their values now (values: the effect's params with keyframes applied). */
export function pinsOf(values) {
  return pinIndexes(values).map((i) => ({
    i,
    type: values[`type${i}`] || 'position',
    rest: [values[`rest${i}X`], values[`rest${i}Y`]],
    cur: [values[`p${i}X`] ?? values[`rest${i}X`], values[`p${i}Y`] ?? values[`rest${i}Y`]],
    rot: values[`rot${i}`] ?? PIN_DEFAULTS.rot,
    scl: values[`scl${i}`] ?? PIN_DEFAULTS.scl,
    amt: values[`amt${i}`] ?? PIN_DEFAULTS.amt,
    ext: values[`ext${i}`] ?? PIN_DEFAULTS.ext,
  }));
}

const fall = (d, e) => {
  if (!(e > 0)) return 0;
  const t = Math.max(0, Math.min(1, 1 - d / e));
  return t * t * (3 - 2 * t);
};

/** Rigid MLS from control points r (rest) to d (deformed), alpha = rigidity. */
function mls(v, r, d, alpha) {
  const n = r.length;
  if (!n) return [v[0], v[1]];
  if (n === 1) return [v[0] + d[0][0] - r[0][0], v[1] + d[0][1] - r[0][1]];
  let W = 0, px = 0, py = 0, qx = 0, qy = 0;
  const w = new Array(n);
  for (let i = 0; i < n; i++) {
    const dx = r[i][0] - v[0], dy = r[i][1] - v[1];
    const dd = dx * dx + dy * dy;
    if (dd < 1e-9) return [d[i][0], d[i][1]];
    w[i] = alpha > 0 ? 1 / Math.pow(dd, alpha) : 1;
    W += w[i];
    px += w[i] * r[i][0];
    py += w[i] * r[i][1];
    qx += w[i] * d[i][0];
    qy += w[i] * d[i][1];
  }
  px /= W; py /= W; qx /= W; qy /= W;
  // complex form: c = sum w * (d - d*) * conj(r - r*)
  let cr = 0, ci = 0;
  for (let i = 0; i < n; i++) {
    const ax = r[i][0] - px, ay = r[i][1] - py, bx = d[i][0] - qx, by = d[i][1] - qy;
    cr += w[i] * (bx * ax + by * ay);
    ci += w[i] * (by * ax - bx * ay);
  }
  const vx = v[0] - px, vy = v[1] - py;
  const rx = cr * vx - ci * vy, ry = cr * vy + ci * vx;
  const rl = Math.hypot(rx, ry), vl = Math.hypot(vx, vy);
  if (rl < 1e-12) return [qx + vx, qy + vy];
  return [qx + (rx / rl) * vl, qy + (ry / rl) * vl];
}

/**
 * A function bending points of the layer: (x, y) in content units (pixels around the content's
 * centre, before the layer's own scale) -> [x', y', depth]. cw / ch: the content's size.
 */
export function deformer(pins, cw, ch, rigidity = 1) {
  const S = (p) => [p[0] * cw, p[1] * ch];
  const movers = pins.filter((p) => p.type === 'position' || p.type === 'advanced');
  const r = movers.map((p) => S(p.rest));
  const d = movers.map((p) => S(p.cur));
  const starch = pins.filter((p) => p.type === 'starch' && p.amt > 0).map((p) => ({ c: S(p.rest), a: p.amt / 100, e: p.ext * cw }));
  const overlap = pins.filter((p) => p.type === 'overlap').map((p) => ({ c: S(p.rest), a: p.amt / 100, e: p.ext * cw }));
  const base = (v) => mls(v, r, d, rigidity);
  // the bend centres follow the bent layer (advanced pins sit exactly on their own position)
  const turners = pins
    .filter((p) => (p.type === 'advanced' || p.type === 'bend') && (Math.abs(p.rot) > 1e-6 || Math.abs(p.scl - 1) > 1e-6))
    .map((p) => ({ rest: S(p.rest), c: p.type === 'advanced' ? S(p.cur) : base(S(p.rest)), rot: (p.rot * Math.PI) / 180, scl: p.scl, e: p.ext * cw }));
  return (x, y) => {
    const v = [x, y];
    let f = base(v);
    if (starch.length && movers.length >= 2) {
      let s = 0;
      for (const p of starch) s += p.a * fall(Math.hypot(x - p.c[0], y - p.c[1]), p.e);
      s = Math.min(1, s);
      if (s > 0) {
        const g = mls(v, r, d, 0);
        f = [f[0] + (g[0] - f[0]) * s, f[1] + (g[1] - f[1]) * s];
      }
    }
    for (const t of turners) {
      const k = fall(Math.hypot(x - t.rest[0], y - t.rest[1]), t.e);
      if (k <= 0) continue;
      const a = t.rot * k, sc = Math.pow(Math.max(1e-3, t.scl), k);
      const dx = (f[0] - t.c[0]) * sc, dy = (f[1] - t.c[1]) * sc;
      f = [t.c[0] + dx * Math.cos(a) - dy * Math.sin(a), t.c[1] + dx * Math.sin(a) + dy * Math.cos(a)];
    }
    let z = 0;
    for (const p of overlap) z += p.a * fall(Math.hypot(x - p.c[0], y - p.c[1]), p.e);
    return [f[0], f[1], z];
  };
}

/**
 * The bent mesh for the GPU, in canvas pixels. entry: the layer's layout entry (its pose and
 * content box) or null for the whole frame (adjustment layers). k: canvas scale (0.5 in draft).
 * Returns { pos: [x, y, z] per vertex (z in clip space, nearer = smaller), uv, idx }.
 */
export function puppetMesh(values, { w, h, entry, k = 1 }) {
  const e = entry || { cx: w / (2 * k), cy: h / (2 * k), rot: 0, sx: 1, sy: 1, x0: -w / (2 * k), x1: w / (2 * k), y0: -h / (2 * k), y1: h / (2 * k) };
  const cw = e.x1 - e.x0 || 1, ch = e.y1 - e.y0 || 1, mx = (e.x0 + e.x1) / 2, my = (e.y0 + e.y1) / 2;
  const co = Math.cos(e.rot), si = Math.sin(e.rot);
  const toCanvas = (x, y) => {
    const X = (mx + x) * e.sx, Y = (my + y) * e.sy;
    return [(e.cx + X * co - Y * si) * k, (e.cy + X * si + Y * co) * k];
  };
  const bend = deformer(pinsOf(values), cw, ch, values.rigidity ?? 1);
  const cells = Math.max(4, Math.min(120, Math.round(values.density ?? 40)));
  const grow = Math.max(0, values.expansion ?? 0.04) * Math.max(cw, ch);
  const gw = cw + 2 * grow, gh = ch + 2 * grow;
  const nx = cw >= ch ? cells : Math.max(2, Math.round((cells * gw) / gh));
  const ny = cw >= ch ? Math.max(2, Math.round((cells * gh) / gw)) : cells;
  const pos = new Float32Array((nx + 1) * (ny + 1) * 3);
  const uv = new Float32Array((nx + 1) * (ny + 1) * 2);
  let maxZ = 0;
  const zs = new Float32Array((nx + 1) * (ny + 1));
  for (let j = 0, n = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++, n++) {
      const x = -gw / 2 + (gw * i) / nx, y = -gh / 2 + (gh * j) / ny;
      const [rx, ry] = toCanvas(x, y);
      uv[n * 2] = rx / w;
      uv[n * 2 + 1] = 1 - ry / h;
      const [bx, by, z] = bend(x, y);
      const [px, py] = toCanvas(bx, by);
      pos[n * 3] = px;
      pos[n * 3 + 1] = py;
      zs[n] = z;
      maxZ = Math.max(maxZ, Math.abs(z));
    }
  }
  // depth: further in front = smaller z (the depth test keeps the nearest)
  const zk = maxZ > 1e-6 ? 0.9 / maxZ : 0;
  for (let n = 0; n < zs.length; n++) pos[n * 3 + 2] = -zs[n] * zk;
  const idx = new Uint32Array(nx * ny * 6);
  for (let j = 0, t = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx.set([a, b, c, b, d, c], t);
      t += 6;
    }
  }
  return { pos, uv, idx };
}

/** Where a pin shows in the viewer, in the layer's space (bend / starch / overlap pins ride the bend). */
export function pinShownAt(values, pin, cw, ch) {
  if (pin.type === 'position' || pin.type === 'advanced') return pin.cur;
  const [x, y] = deformer(pinsOf(values), cw, ch, values.rigidity ?? 1)(pin.rest[0] * cw, pin.rest[1] * ch);
  return [x / cw, y / ch];
}
