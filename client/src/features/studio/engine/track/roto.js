/*
 * Roto Brush: a soft matte of the subject for one frame, from brush strokes (add / subtract) and
 * the matte of the frame next to it. No imports, so it also runs in a worker or in Node.
 *
 * Each pixel goes to the side it is nearer to, where "near" is a walk over the picture that costs
 * much across an edge or a change of colour (geodesic matting, Bai & Sapiro). The walks start from
 * what is certain: the strokes, and the inside and outside of the last matte away from its edge.
 */

const CELL = 5; // bits a colour channel keeps in the colour models
const BINS = 1 << (3 * CELL);

const binOf = (d, i) => ((d[i] >> (8 - CELL)) << (2 * CELL)) | ((d[i + 1] >> (8 - CELL)) << CELL) | (d[i + 2] >> (8 - CELL));

/** City-block distance of every pixel to the nearest one with test(i), up to `max`. */
export function distanceTo(test, w, h, max = 255) {
  const d = new Uint16Array(w * h).fill(max);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    if (test(i)) d[i] = 0;
    else {
      if (x && d[i - 1] + 1 < d[i]) d[i] = d[i - 1] + 1;
      if (y && d[i - w] + 1 < d[i]) d[i] = d[i - w] + 1;
    }
  }
  for (let y = h - 1, i = w * h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--, i--) {
    if (x < w - 1 && d[i + 1] + 1 < d[i]) d[i] = d[i + 1] + 1;
    if (y < h - 1 && d[i + w] + 1 < d[i]) d[i] = d[i + w] + 1;
  }
  return d;
}

/** Which pixels a stroke { pts: [[u, v]], size (diameter, share of the width) } covers. */
export function strokePixels(stroke, w, h, grow = 0) {
  const on = new Uint8Array(w * h);
  const r = Math.max(1, (stroke.size * w) / 2) + grow;
  const dot = (cx, cy) => {
    for (let y = Math.max(0, Math.ceil(cy - r)); y <= Math.min(h - 1, cy + r); y++) {
      const half = Math.sqrt(Math.max(0, r * r - (y - cy) ** 2));
      const a = Math.max(0, Math.ceil(cx - half)), b = Math.min(w - 1, Math.floor(cx + half));
      if (b >= a) on.fill(1, y * w + a, y * w + b + 1);
    }
  };
  let last = null;
  for (const [u, v] of stroke.pts) {
    const p = [u * w, v * h];
    if (last) {
      const n = Math.ceil(Math.hypot(p[0] - last[0], p[1] - last[1]) / Math.max(1, r / 2));
      for (let k = 1; k < n; k++) dot(last[0] + ((p[0] - last[0]) * k) / n, last[1] + ((p[1] - last[1]) * k) / n);
    }
    dot(...p);
    last = p;
  }
  return on;
}

/** How likely each pixel is subject by its colour, 0..1, from pixels known to be one or the other. */
function likelihood(rgba, seeds, w, h) {
  const F = new Float32Array(BINS), B = new Float32Array(BINS);
  let nf = 0, nb = 0;
  for (let i = 0; i < w * h; i++) {
    if (seeds[i] > 0) (F[binOf(rgba, i * 4)]++, nf++);
    else if (seeds[i] < 0) (B[binOf(rgba, i * 4)]++, nb++);
  }
  // each colour also counts a little for the ones beside it
  const spread = (H) => {
    for (const step of [1, 1 << CELL, 1 << (2 * CELL)]) {
      const src = H.slice();
      const lim = (1 << CELL) - 1;
      for (let i = 0; i < BINS; i++) {
        const c = Math.floor(i / step) & lim;
        H[i] = 0.5 * src[i] + 0.25 * (c > 0 ? src[i - step] : src[i]) + 0.25 * (c < lim ? src[i + step] : src[i]);
      }
    }
  };
  spread(F);
  spread(B);
  const P = new Float32Array(w * h);
  const ef = 0.02, kf = 1 / Math.max(1, nf), kb = 1 / Math.max(1, nb);
  for (let i = 0; i < w * h; i++) {
    const b = binOf(rgba, i * 4), f = F[b] * kf * 1000 + ef, g = B[b] * kb * 1000 + ef;
    P[i] = f / (f + g);
  }
  return P;
}

/** Cost of the cheapest walk from any pixel with seeds[i] === side, over the picture. */
function geodesic(rgba, P, seeds, side, w, h, active) {
  const D = new Float32Array(w * h).fill(1e6);
  for (let i = 0; i < w * h; i++) if (seeds[i] === side) D[i] = 0;
  const step = (i, j, len) => {
    const a = i * 4, b = j * 4;
    const c = Math.abs(rgba[a] - rgba[b]) + Math.abs(rgba[a + 1] - rgba[b + 1]) + Math.abs(rgba[a + 2] - rgba[b + 2]);
    // through colours of the other side it is a long way
    const off = side > 0 ? 1 - P[i] : P[i];
    const d = D[j] + len * (0.02 + off * 0.6) + c / 90 + Math.abs(P[i] - P[j]) * 2;
    if (d < D[i]) D[i] = d;
  };
  for (let round = 0; round < 3; round++) {
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      if (!active[i]) continue;
      if (x) step(i, i - 1, 1);
      if (y) {
        step(i, i - w, 1);
        if (x) step(i, i - w - 1, 1.41);
        if (x < w - 1) step(i, i - w + 1, 1.41);
      }
    }
    for (let y = h - 1, i = w * h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--, i--) {
      if (!active[i]) continue;
      if (x < w - 1) step(i, i + 1, 1);
      if (y < h - 1) {
        step(i, i + w, 1);
        if (x < w - 1) step(i, i + w + 1, 1.41);
        if (x) step(i, i + w - 1, 1.41);
      }
    }
  }
  return D;
}

/**
 * The matte of one frame (Uint8, 0..255).
 *   prior    the matte of the frame beside it, already moved along (or this frame's own, when corrected)
 *   band     how far from the prior's edge the new edge may be, px
 *   strokes  [{ pts, size, sub }] made on this frame
 *   seg      an AI model's guess for this frame (0..1), used as one more opinion
 */
export function matteOf(rgba, w, h, { prior = null, band = 6, strokes = [], seg = null } = {}) {
  const n = w * h;
  const seeds = new Int8Array(n);
  if (prior) {
    const inside = distanceTo((i) => prior[i] < 128, w, h), outside = distanceTo((i) => prior[i] >= 128, w, h);
    for (let i = 0; i < n; i++) seeds[i] = inside[i] > band ? 1 : outside[i] > band ? -1 : 0;
  } else if (seg) {
    const sure = distanceTo((i) => seg[i] < 0.8, w, h);
    for (let i = 0; i < n; i++) seeds[i] = sure[i] > 2 ? 1 : seg[i] < 0.05 ? -1 : 0;
  }
  if (strokes.length) {
    // round a stroke nothing is certain any more: the correction may reach past the brush
    for (const s of strokes) {
      const free = strokePixels(s, w, h, s.size * w * 1.5 + band);
      for (let i = 0; i < n; i++) if (free[i] && seeds[i] === (s.sub ? 1 : -1)) seeds[i] = 0;
    }
    for (const s of strokes) {
      const on = strokePixels(s, w, h);
      for (let i = 0; i < n; i++) if (on[i]) seeds[i] = s.sub ? -1 : 1;
    }
  }
  let nf = 0, nb = 0;
  for (let i = 0; i < n; i++) (seeds[i] > 0 ? nf++ : seeds[i] < 0 && nb++);
  if (!nf) return new Uint8Array(n); // no subject (gone from the picture)
  if (!nb) {
    // nothing known of the background: the frame's border that no stroke touches
    for (let x = 0; x < w; x++) for (const i of [x, (h - 1) * w + x]) if (!seeds[i]) seeds[i] = -1;
    for (let y = 0; y < h; y++) for (const i of [y * w, y * w + w - 1]) if (!seeds[i]) seeds[i] = -1;
  }
  const P = likelihood(rgba, seeds, w, h);
  if (seg) for (let i = 0; i < n; i++) P[i] = 0.5 * P[i] + 0.5 * seg[i];
  const active = new Uint8Array(n);
  for (let i = 0; i < n; i++) active[i] = seeds[i] === 0 ? 1 : 0;
  const Df = geodesic(rgba, P, seeds, 1, w, h, active), Db = geodesic(rgba, P, seeds, -1, w, h, active);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (seeds[i]) out[i] = seeds[i] > 0 ? 255 : 0;
    else {
      const f = 1 / (Df[i] * Df[i] + 1e-3), b = 1 / (Db[i] * Db[i] + 1e-3);
      const a = f / (f + b);
      out[i] = a < 0.06 ? 0 : a > 0.94 ? 255 : Math.round(a * 255);
    }
  }
  return clean(out, w, h, seeds);
}

/**
 * Islands of subject that hold nothing certain go (something of the same colour, away from the
 * subject), and so do pinholes. seeds: 1 surely subject, -1 surely not.
 */
function clean(a, w, h, seeds) {
  const n = w * h, seen = new Uint8Array(n), stack = new Int32Array(n);
  const least = Math.max(12, Math.round(n * 0.0002));
  for (let s = 0; s < n; s++) {
    if (seen[s]) continue;
    const on = a[s] >= 128;
    let top = 0, count = 0, sure = false;
    // (the stack is never emptied of what it held: positions 0..count are this island)
    stack[top++] = s;
    seen[s] = 1;
    while (count < top) {
      const i = stack[count++], x = i % w;
      if (seeds[i] === (on ? 1 : -1)) sure = true;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j >= 0 && j < n && !seen[j] && a[j] >= 128 === on) {
          seen[j] = 1;
          stack[top++] = j;
        }
      }
    }
    if (!sure && (on || count < least)) for (let k = 0; k < count; k++) a[stack[k]] = on ? 0 : 255;
  }
  return a;
}

/**
 * Move a matte along with the picture. `moves`: [[x, y, dx, dy]] of points tracked on the subject
 * (from the matte's frame to the new one). Every pixel takes the motion of the points near it.
 */
export function moveMatte(prior, w, h, moves) {
  if (!moves.length) return prior;
  const G = 12, gw = Math.ceil(w / G) + 1, gh = Math.ceil(h / G) + 1;
  const gx = new Float32Array(gw * gh), gy = new Float32Array(gw * gh);
  const s2 = 2 * (Math.max(w, h) * 0.05) ** 2;
  const med = (k) => [...moves].sort((a, b) => a[k] - b[k])[moves.length >> 1][k];
  const mx = med(2), my = med(3);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    let sw = 1e-3, sx = mx * 1e-3, sy = my * 1e-3;
    for (const [x, y, dx, dy] of moves) {
      const k = Math.exp(-((x + dx - i * G) ** 2 + (y + dy - j * G) ** 2) / s2);
      sw += k;
      sx += dx * k;
      sy += dy * k;
    }
    gx[j * gw + i] = sx / sw;
    gy[j * gw + i] = sy / sw;
  }
  const out = new Uint8Array(w * h);
  for (let y = 0, o = 0; y < h; y++) {
    const j = Math.floor(y / G), fy = y / G - j;
    for (let x = 0; x < w; x++, o++) {
      const i = Math.floor(x / G), fx = x / G - i, g = j * gw + i;
      const lerp = (F) => (F[g] * (1 - fx) + F[g + 1] * fx) * (1 - fy) + (F[g + gw] * (1 - fx) + F[g + gw + 1] * fx) * fy;
      const X = Math.round(x - lerp(gx)), Y = Math.round(y - lerp(gy));
      out[o] = X >= 0 && Y >= 0 && X < w && Y < h ? prior[Y * w + X] : prior[Math.max(0, Math.min(h - 1, Y)) * w + Math.max(0, Math.min(w - 1, X))];
    }
  }
  return out;
}

/** How much two mattes agree: shared area / joined area. seg: 0..1 numbers, matte: 0..255. */
export function overlap(seg, matte) {
  let both = 0, any = 0;
  for (let i = 0; i < matte.length; i++) {
    const a = seg[i] > 0.5, b = matte[i] > 127;
    if (a || b) any++;
    if (a && b) both++;
  }
  return any ? both / any : 1;
}

/** The pixel deepest inside the matte, as [u, v]; null when it is empty. */
export function middleOf(matte, w, h) {
  const d = distanceTo((i) => matte[i] < 128, w, h, 60000);
  let best = 0, at = -1;
  for (let i = 0; i < d.length; i++) if (d[i] > best) (best = d[i]), (at = i);
  return at < 0 ? null : [((at % w) + 0.5) / w, (Math.floor(at / w) + 0.5) / h];
}
