/*
 * Meshes of the warp effects (Bezier Warp, Mesh Warp, Liquify). Each covers the layer's own box (the
 * frame on an adjustment layer) and a margin round it, so glows and soft edges come along, and
 * moves with the layer. How far a handle was moved is kept in project pixels, in the layer's own
 * space; the size of the project doesn't matter, and nothing moved means nothing changed.
 */
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** The layer's box and pose, in canvas px: { cw, ch, toCanvas(x, y) } with x, y from the box's middle. */
export function warpBox({ w, h, entry, k = 1 }) {
  const e = entry || { cx: w / (2 * k), cy: h / (2 * k), rot: 0, sx: 1, sy: 1, x0: -w / (2 * k), x1: w / (2 * k), y0: -h / (2 * k), y1: h / (2 * k) };
  const cw = e.x1 - e.x0 || 1, ch = e.y1 - e.y0 || 1, mx = (e.x0 + e.x1) / 2, my = (e.y0 + e.y1) / 2;
  const co = Math.cos(e.rot || 0), si = Math.sin(e.rot || 0);
  return {
    cw, ch,
    toCanvas(x, y) {
      const X = (mx + x + (e.sh || 0) * (my + y)) * e.sx, Y = (my + y) * e.sy;
      return [(e.cx + X * co - Y * si) * k, (e.cy + X * si + Y * co) * k];
    },
  };
}

/** A mesh of nx x ny cells; move(u, v) gives where the point u, v (0..1 over the box) goes, in box px from its middle. */
function build(info, nx, ny, margin, move) {
  const { w, h } = info, box = warpBox(info);
  const mu = Math.max(1, Math.round(nx * margin)), mv = Math.max(1, Math.round(ny * margin));
  const cols = nx + 2 * mu, rows = ny + 2 * mv;
  const pos = new Float32Array((cols + 1) * (rows + 1) * 3), uv = new Float32Array((cols + 1) * (rows + 1) * 2);
  let n = 0;
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++, n++) {
      const u = (i - mu) / nx, v = (j - mv) / ny;
      const [sx, sy] = box.toCanvas((u - 0.5) * box.cw, (v - 0.5) * box.ch);
      uv[n * 2] = sx / w;
      uv[n * 2 + 1] = 1 - sy / h;
      const [bx, by] = move(u, v, box);
      const [px, py] = box.toCanvas(bx, by);
      pos[n * 3] = px;
      pos[n * 3 + 1] = py;
    }
  }
  const idx = new Uint32Array(cols * rows * 6);
  for (let j = 0, t = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++, t += 6) {
      const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1;
      idx.set([a, b, c, b, c + 1, c], t);
    }
  }
  return { pos, uv, idx };
}

const NAMES = [['tl', 0, 0], ['t1', 1 / 3, 0], ['t2', 2 / 3, 0], ['tr', 1, 0], ['r1', 1, 1 / 3], ['r2', 1, 2 / 3], ['br', 1, 1], ['b1', 2 / 3, 1], ['b2', 1 / 3, 1], ['bl', 0, 1], ['l1', 0, 2 / 3], ['l2', 0, 1 / 3]];

/** A function (u, v) -> [x, y] for Bezier Warp, in box px from its middle (a Coons patch of its four curves). */
export function bezierPatch(values, cw, ch, unit) {
  const p = Object.fromEntries(NAMES.map(([key, u, v]) => [key, [(u - 0.5) * cw + (Number(values[`${key}X`]) || 0) * unit, (v - 0.5) * ch + (Number(values[`${key}Y`]) || 0) * unit]]));
  const curve = (a, b, c, d, t) => {
    const s = 1 - t;
    return [0, 1].map((i) => s * s * s * p[a][i] + 3 * s * s * t * p[b][i] + 3 * s * t * t * p[c][i] + t * t * t * p[d][i]);
  };
  return (u0, v0) => {
    const u = clamp(u0, 0, 1), v = clamp(v0, 0, 1);
    const top = curve('tl', 't1', 't2', 'tr', u), bottom = curve('bl', 'b2', 'b1', 'br', u);
    const left = curve('tl', 'l2', 'l1', 'bl', v), right = curve('tr', 'r1', 'r2', 'br', v);
    const out = [0, 1].map((i) => lerp(top[i], bottom[i], v) + lerp(left[i], right[i], u) - lerp(lerp(p.tl[i], p.tr[i], u), lerp(p.bl[i], p.br[i], u), v));
    // past the edge: carried along with the nearest point of it
    return [out[0] + (u0 - u) * cw, out[1] + (v0 - v) * ch];
  };
}

export function bezierMesh(values, info) {
  const box = warpBox(info), unit = (info.unit || 1) / (info.k || 1);
  return build(info, 48, 48, 0.15, bezierPatch(values, box.cw, box.ch, unit));
}

export const gridSize = (values) => ({ rows: clamp(Math.round(values?.rows ?? 3), 1, 8), columns: clamp(Math.round(values?.columns ?? 4), 1, 8) });
export const gridKey = (r, c) => `g${r}_${c}`;

/** How far a point u, v (0..1) of Mesh Warp's grid is moved, project px: a smooth surface through its points. */
export function gridMove(values) {
  const { rows, columns } = gridSize(values);
  const amount = (values.amount ?? 100) / 100;
  const pts = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) for (const axis of ['X', 'Y']) pts.push((Number(values[`${gridKey(r, c)}${axis}`]) || 0) * amount);
  const at = (r, c, axis) => pts[(clamp(r, 0, rows) * (columns + 1) + clamp(c, 0, columns)) * 2 + axis];
  const cr = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  return (u, v) => {
    const x = clamp(u, 0, 1) * columns, y = clamp(v, 0, 1) * rows;
    const c = Math.min(columns - 1, Math.floor(x)), r = Math.min(rows - 1, Math.floor(y));
    return [0, 1].map((axis) => {
      const line = (row) => cr(at(row, c - 1, axis), at(row, c, axis), at(row, c + 1, axis), at(row, c + 2, axis), x - c);
      return cr(line(r - 1), line(r), line(r + 1), line(r + 2), y - r);
    });
  };
}

export function gridMesh(values, info) {
  const move = gridMove(values), unit = (info.unit || 1) / (info.k || 1);
  return build(info, 64, 64, 0.15, (u, v, { cw, ch }) => {
    const [dx, dy] = move(u, v);
    return [(u - 0.5) * cw + dx * unit, (v - 0.5) * ch + dy * unit];
  });
}

/* ---- Liquify ------------------------------------------------------------------------------- */

export const LIQUIFY_TOOLS = [
  ['push', 'Push'], ['twirl', 'Twirl right'], ['twirlLeft', 'Twirl left'], ['pucker', 'Pucker (pull in)'], ['bloat', 'Bloat (blow up)'], ['shift', 'Shift sideways'], ['ripple', 'Turbulence'], ['restore', 'Reconstruct (undo with the brush)'],
];
const CELLS = 96, EDGE = 0.1;
const fall = (d) => {
  const t = clamp(1 - d, 0, 1);
  return t * t * (3 - 2 * t);
};
// strokes are never changed in place (the project is immutable), so their field is kept with the list
const fields = new WeakMap();
let chain = null; // the strokes before the last one and their field: painting only adds to the end

/** Where each point of the grid ends up after the strokes, as moves in shares of the layer's width. */
export function liquifyField(strokes, aspect) {
  const known = strokes && fields.get(strokes);
  if (known?.aspect === aspect) return known;
  const nx = aspect >= 1 ? CELLS : Math.max(8, Math.round(CELLS * aspect)), ny = aspect >= 1 ? Math.max(8, Math.round(CELLS / aspect)) : CELLS;
  const mu = Math.max(1, Math.round(nx * EDGE)), mv = Math.max(1, Math.round(ny * EDGE)), cols = nx + 2 * mu + 1, rows = ny + 2 * mv + 1;
  const d = new Float32Array(cols * rows * 2);
  const f = { aspect, nx, ny, mu, mv, cols, rows, d };
  let dab = 0, from = 0;
  const before = strokes?.length > 1 ? strokes.slice(0, -1) : null;
  if (before && chain?.aspect === aspect && chain.strokes.length === before.length && chain.strokes.every((s, i) => s === before[i])) {
    d.set(chain.d);
    dab = chain.dab;
    from = before.length;
  }
  for (let q = from; q < (strokes?.length || 0); q++) {
    const s = strokes[q];
    if (before && q === before.length && from !== q) chain = { aspect, strokes: before, d: d.slice(), dab };
    const R = Math.max(0.002, s.size / 2), P = clamp(s.pressure ?? 0.5, 0, 1);
    for (let i = 0; i < s.pts.length; i++, dab++) {
      const [x, y0] = s.pts[i], y = y0 / aspect; // shares of the width both ways
      const [lx, ly0] = s.pts[Math.max(0, i - 1)], mx = x - lx, my = y - ly0 / aspect;
      const bx = s.tool === 'push' || s.tool === 'shift' ? lx : x, by = s.tool === 'push' || s.tool === 'shift' ? ly0 / aspect : y;
      for (let n = 0; n < cols * rows; n++) {
        const gx = ((n % cols) - mu) / nx - 0.5, gy = ((Math.floor(n / cols) - mv) / ny - 0.5) / aspect;
        const px = gx + d[n * 2], py = gy + d[n * 2 + 1], dx = px - bx, dy = py - by;
        if (Math.abs(dx) > R || Math.abs(dy) > R) continue;
        const w = fall(Math.hypot(dx, dy) / R) * P;
        if (w <= 0) continue;
        if (s.tool === 'push') { d[n * 2] += mx * w * 1.6 * (1 - 0.375 * P); d[n * 2 + 1] += my * w * 1.6 * (1 - 0.375 * P); }
        else if (s.tool === 'shift') { d[n * 2] += my * w; d[n * 2 + 1] -= mx * w; }
        else if (s.tool === 'pucker' || s.tool === 'bloat') {
          const g = (s.tool === 'bloat' ? 0.08 : -0.08) * w;
          d[n * 2] += dx * g;
          d[n * 2 + 1] += dy * g;
        } else if (s.tool === 'twirl' || s.tool === 'twirlLeft') {
          const a = (s.tool === 'twirl' ? 0.09 : -0.09) * w, c = Math.cos(a), q = Math.sin(a);
          d[n * 2] += dx * c - dy * q - dx;
          d[n * 2 + 1] += dx * q + dy * c - dy;
        } else if (s.tool === 'ripple') {
          const a = Math.sin(px * 40 + dab * 0.7) + Math.sin(py * 57 + dab * 0.4), b = Math.cos(py * 43 - dab * 0.6) + Math.cos(px * 51 + dab * 0.5);
          d[n * 2] += a * w * R * 0.02;
          d[n * 2 + 1] += b * w * R * 0.02;
        } else if (s.tool === 'restore') {
          d[n * 2] *= 1 - 0.2 * w;
          d[n * 2 + 1] *= 1 - 0.2 * w;
        }
      }
    }
  }
  if (strokes) fields.set(strokes, f);
  return f;
}

export function liquifyMesh(values, info) {
  const box = warpBox(info), strokes = Array.isArray(values.strokes) ? values.strokes : null;
  const f = liquifyField(strokes, box.cw / box.ch), k = (Number(values.amount ?? 100) || 0) / 100;
  let n = 0;
  return build(info, f.nx, f.ny, EDGE, (u, v, { cw, ch }) => {
    const i = n++;
    return [(u - 0.5) * cw + f.d[i * 2] * cw * k, (v - 0.5) * ch + f.d[i * 2 + 1] * cw * k];
  });
}
