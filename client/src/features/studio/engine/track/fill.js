/*
 * Content-Aware Fill maths, no DOM (so it can be tested): fill a hole in a video frame with what the
 * camera saw there in nearby frames (aligned by the background's motion), colour matched, and
 * spread the edges inward where no frame ever saw behind the object.
 *
 * A frame is { rgba: Uint8ClampedArray, w, h, hole: Uint8Array (1 = to fill) }.
 * Homographies map pixel positions between frames (see klt.js).
 */
import { applyH } from './klt';

/** Rasterize a closed polygon ([[x, y]] in pixels) into a w x h mask (even-odd), grown by `grow` px. */
export function rasterize(poly, w, h, grow = 0) {
  const m = new Uint8Array(w * h);
  if (poly.length < 3) return m;
  const ys = poly.map((p) => p[1]);
  const y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(h - 1, Math.ceil(Math.max(...ys)));
  for (let y = y0; y <= y1; y++) {
    const cy = y + 0.5;
    const xs = [];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if (yi > cy !== yj > cy) xs.push(xi + ((cy - yi) * (xj - xi)) / (yj - yi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.ceil(xs[k] - 0.5)), b = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5));
      for (let x = a; x <= b; x++) m[y * w + x] = 1;
    }
  }
  return grow > 0 ? dilate(m, w, h, Math.round(grow)) : m;
}

/** Grow a mask by r pixels (square then diamond passes: close to round, fast). */
export function dilate(m, w, h, r) {
  let cur = m;
  for (let k = 0; k < r; k++) {
    const next = cur.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (cur[y * w + x]) continue;
        const diag = k % 2 === 1;
        if ((x > 0 && cur[y * w + x - 1]) || (x < w - 1 && cur[y * w + x + 1]) || (y > 0 && cur[(y - 1) * w + x]) || (y < h - 1 && cur[(y + 1) * w + x]) ||
          (diag && ((x > 0 && y > 0 && cur[(y - 1) * w + x - 1]) || (x < w - 1 && y < h - 1 && cur[(y + 1) * w + x + 1]) || (x > 0 && y < h - 1 && cur[(y + 1) * w + x - 1]) || (x < w - 1 && y > 0 && cur[(y - 1) * w + x + 1])))) next[y * w + x] = 1;
      }
    }
    cur = next;
  }
  return cur;
}

function bilinear(f, x, y, out) {
  const { rgba, w, h } = f;
  if (x < 0 || y < 0 || x > w - 1.001 || y > h - 1.001) return false;
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
  const i = (y0 * w + x0) * 4, j = i + w * 4;
  for (let c = 0; c < 3; c++) out[c] = (rgba[i + c] * (1 - fx) + rgba[i + 4 + c] * fx) * (1 - fy) + (rgba[j + c] * (1 - fx) + rgba[j + 4 + c] * fx) * fy;
  return true;
}

/** Average colour difference (frame s minus frame t) in a band around t's hole: lighting match. */
function colourShift(t, s, H, band) {
  const sum = [0, 0, 0];
  let n = 0;
  const px = [0, 0, 0];
  const step = Math.max(1, Math.round(Math.sqrt(band.length / 400)));
  for (let k = 0; k < band.length; k += step) {
    const p = band[k];
    const x = p % t.w, y = (p / t.w) | 0;
    const [qx, qy] = applyH(H, [x, y]);
    const qi = Math.round(qy) * s.w + Math.round(qx);
    if (qi < 0 || qi >= s.hole.length || s.hole[qi]) continue;
    if (!bilinear(s, qx, qy, px)) continue;
    for (let c = 0; c < 3; c++) sum[c] += px[c] - t.rgba[p * 4 + c];
    n++;
  }
  return n > 20 ? sum.map((v) => v / n) : [0, 0, 0];
}

/**
 * Fill frame t's hole. neighbours: [{ frame, H }] ordered by preference (nearest first), where H
 * maps t's pixels into that frame. Returns { rgba, fromTime (share filled from other frames) }.
 */
export function fillFrame(t, neighbours) {
  const { w, h, hole } = t;
  const out = new Uint8ClampedArray(t.rgba);
  const todo = [];
  for (let i = 0; i < hole.length; i++) if (hole[i]) todo.push(i);
  if (!todo.length) return { rgba: out, fromTime: 1 };
  // the band just outside the hole, for colour matching
  const ring = dilate(hole, w, h, 6);
  const band = [];
  for (let i = 0; i < ring.length; i++) if (ring[i] && !hole[i]) band.push(i);
  const done = new Uint8Array(w * h);
  const px = [0, 0, 0];
  let left = todo;
  for (const { frame: s, H } of neighbours) {
    if (!left.length) break;
    const shift = colourShift(t, s, H, band);
    const still = [];
    for (const p of left) {
      const x = p % w, y = (p / w) | 0;
      const [qx, qy] = applyH(H, [x, y]);
      const qi = Math.round(qy) * s.w + Math.round(qx);
      if (qi < 0 || qi >= s.hole.length || s.hole[qi] || !bilinear(s, qx, qy, px)) {
        still.push(p);
        continue;
      }
      for (let c = 0; c < 3; c++) out[p * 4 + c] = px[c] - shift[c];
      done[p] = 1;
    }
    left = still;
  }
  const fromTime = 1 - left.length / todo.length;
  if (left.length) spread(out, w, h, left, done, hole);
  return { rgba: out, fromTime };
}

/** Fill what no frame saw by spreading the known edge inward (onion peel), then smooth it. */
function spread(rgba, w, h, left, done, hole) {
  const known = (i) => !hole[i] || done[i];
  let front = left;
  const filled = new Uint8Array(w * h);
  for (let guard = 0; front.length && guard < 4000; guard++) {
    const next = [];
    const write = [];
    for (const p of front) {
      const x = p % w, y = (p / w) | 0;
      let r = 0, g = 0, b = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if ((!dx && !dy) || xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const q = yy * w + xx;
          if (!known(q) && !filled[q]) continue;
          r += rgba[q * 4];
          g += rgba[q * 4 + 1];
          b += rgba[q * 4 + 2];
          n++;
        }
      }
      if (n) write.push([p, r / n, g / n, b / n]);
      else next.push(p);
    }
    if (!write.length) break;
    for (const [p, r, g, b] of write) {
      rgba[p * 4] = r;
      rgba[p * 4 + 1] = g;
      rgba[p * 4 + 2] = b;
      filled[p] = 1;
    }
    front = next;
  }
  // a few smoothing passes over the spread area take the streaks out
  for (let it = 0; it < 6; it++) {
    for (const p of left) {
      const x = p % w, y = (p / w) | 0;
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
      for (let c = 0; c < 3; c++) rgba[p * 4 + c] = (rgba[(p - 1) * 4 + c] + rgba[(p + 1) * 4 + c] + rgba[(p - w) * 4 + c] + rgba[(p + w) * 4 + c]) / 4;
    }
  }
}

/** 3x3 matrix product a ∘ b (apply b first). */
export const mulH = (a, b) => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
];
