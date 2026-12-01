/*
 * Motion tracking maths, no DOM: runs in the tracker worker (and in tests).
 *   - grey image pyramids
 *   - pyramidal Lucas-Kanade (KLT) point tracking with a forward-backward check
 *   - Shi-Tomasi corners ("good features to track")
 *   - robust fits: similarity (move / turn / scale) and homography (planar / corner pin), RANSAC
 * Images are { g: Float32Array, w, h } in 0..255.
 */

export function toGray(rgba, w, h) {
  const g = new Float32Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = rgba[j] * 0.299 + rgba[j + 1] * 0.587 + rgba[j + 2] * 0.114;
  return g;
}

/** Level 0 is the image itself; each level above is half the size (2x2 box filter). */
export function pyramid(g, w, h, levels = 5) {
  const out = [{ g, w, h }];
  for (let l = 1; l < levels; l++) {
    const p = out[l - 1];
    const nw = Math.max(1, p.w >> 1), nh = Math.max(1, p.h >> 1);
    if (nw < 16 || nh < 16) break;
    const n = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        const i = y * 2 * p.w + x * 2;
        n[y * nw + x] = (p.g[i] + p.g[i + 1] + p.g[i + p.w] + p.g[i + p.w + 1]) * 0.25;
      }
    }
    out.push({ g: n, w: nw, h: nh });
  }
  return out;
}

function sample(img, x, y) {
  const { g, w, h } = img;
  x = Math.max(0, Math.min(w - 1.001, x));
  y = Math.max(0, Math.min(h - 1.001, y));
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
  const i = y0 * w + x0;
  return (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + w] * (1 - fx) + g[i + w + 1] * fx) * fy;
}

/**
 * Where point (x, y) of frame A went in frame B (level-0 pixels). Returns { x, y, ok, err }.
 * win: half window size per level.
 */
export function lkTrack(A, B, x, y, win = 8, iters = 20) {
  const top = Math.min(A.length, B.length) - 1;
  let gx = 0, gy = 0;
  for (let L = top; L >= 0; L--) {
    const I = A[L], J = B[L];
    const s = 2 ** L;
    const px = x / s, py = y / s;
    // coarse levels look wider, so big jumps between frames are caught there
    const w0 = win;
    win = L >= 2 ? w0 + 4 : w0;
    let gxx = 0, gxy = 0, gyy = 0;
    const n = (2 * win + 1) ** 2;
    const ix = new Float32Array(n), iy = new Float32Array(n), iv = new Float32Array(n);
    let k = 0;
    for (let dy = -win; dy <= win; dy++) {
      for (let dx = -win; dx <= win; dx++, k++) {
        const X = px + dx, Y = py + dy;
        const a = (sample(I, X + 1, Y) - sample(I, X - 1, Y)) * 0.5;
        const b = (sample(I, X, Y + 1) - sample(I, X, Y - 1)) * 0.5;
        ix[k] = a;
        iy[k] = b;
        iv[k] = sample(I, X, Y);
        gxx += a * a;
        gxy += a * b;
        gyy += b * b;
      }
    }
    const det = gxx * gyy - gxy * gxy;
    if (det < 1e-3) return { x, y, ok: false, err: Infinity };
    let vx = 0, vy = 0;
    for (let it = 0; it < iters; it++) {
      let bx = 0, by = 0;
      k = 0;
      for (let dy = -win; dy <= win; dy++) {
        for (let dx = -win; dx <= win; dx++, k++) {
          const d = iv[k] - sample(J, px + dx + gx + vx, py + dy + gy + vy);
          bx += d * ix[k];
          by += d * iy[k];
        }
      }
      const ex = (gyy * bx - gxy * by) / det, ey = (gxx * by - gxy * bx) / det;
      vx += ex;
      vy += ey;
      if (ex * ex + ey * ey < 1e-4) break;
    }
    win = w0;
    if (L > 0) {
      gx = 2 * (gx + vx);
      gy = 2 * (gy + vy);
    } else {
      gx += vx;
      gy += vy;
    }
  }
  const nx = x + gx, ny = y + gy;
  const I = A[0], J = B[0];
  let err = 0, n = 0;
  for (let dy = -win; dy <= win; dy += 2) for (let dx = -win; dx <= win; dx += 2, n++) err += Math.abs(sample(I, x + dx, y + dy) - sample(J, nx + dx, ny + dy));
  err /= n;
  const inside = nx >= 0 && ny >= 0 && nx < I.w && ny < I.h;
  return { x: nx, y: ny, ok: inside && Number.isFinite(nx) && Number.isFinite(ny), err };
}

/** Track and track back: a point that doesn't come home was lost. */
export function lkTrackChecked(A, B, x, y, win = 8, maxFb = 1.5) {
  const f = lkTrack(A, B, x, y, win);
  if (!f.ok) return f;
  const b = lkTrack(B, A, f.x, f.y, win);
  const fb = Math.hypot(b.x - x, b.y - y);
  return { ...f, ok: b.ok && fb < maxFb, fb };
}

/** Shi-Tomasi corners inside a box (level-0 pixels), strongest first, at least minDist apart. */
export function goodFeatures(img, box, max = 150, minDist = 8) {
  const { g, w, h } = img;
  const x0 = Math.max(2, Math.floor(box.x0)), y0 = Math.max(2, Math.floor(box.y0));
  const x1 = Math.min(w - 3, Math.ceil(box.x1)), y1 = Math.min(h - 3, Math.ceil(box.y1));
  const cands = [];
  const step = 2;
  for (let y = y0; y <= y1; y += step) {
    for (let x = x0; x <= x1; x += step) {
      let a = 0, b = 0, c = 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const i = (y + dy) * w + x + dx;
          const ix = (g[i + 1] - g[i - 1]) * 0.5, iy = (g[i + w] - g[i - w]) * 0.5;
          a += ix * ix;
          b += ix * iy;
          c += iy * iy;
        }
      }
      const tr = a + c, det = a * c - b * b;
      const minEig = tr / 2 - Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
      if (minEig > 50) cands.push([x, y, minEig]);
    }
  }
  cands.sort((p, q) => q[2] - p[2]);
  const out = [];
  const cell = Math.max(1, minDist);
  const taken = new Set();
  for (const [x, y] of cands) {
    const k = `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
    if (taken.has(k)) continue;
    let near = false;
    for (const [px, py] of out) if (Math.abs(px - x) < minDist && Math.abs(py - y) < minDist) (near = true);
    if (near) continue;
    taken.add(k);
    out.push([x, y]);
    if (out.length >= max) break;
  }
  return out;
}

// ---- fits ----------------------------------------------------------------------------------

/** Least-squares similarity dst = s R src + t, as { a, b, tx, ty } (a = s cos, b = s sin). */
export function fitSimilarity(src, dst) {
  const n = src.length;
  if (n < 2) return null;
  let mx = 0, my = 0, nx = 0, ny = 0;
  for (let i = 0; i < n; i++) (mx += src[i][0]), (my += src[i][1]), (nx += dst[i][0]), (ny += dst[i][1]);
  mx /= n;
  my /= n;
  nx /= n;
  ny /= n;
  let sxx = 0, sxy = 0, den = 0;
  for (let i = 0; i < n; i++) {
    const ax = src[i][0] - mx, ay = src[i][1] - my, bx = dst[i][0] - nx, by = dst[i][1] - ny;
    sxx += ax * bx + ay * by;
    sxy += ax * by - ay * bx;
    den += ax * ax + ay * ay;
  }
  if (den < 1e-9) return null;
  const a = sxx / den, b = sxy / den;
  return { a, b, tx: nx - (a * mx - b * my), ty: ny - (b * mx + a * my) };
}
const applySim = (m, [x, y]) => [m.a * x - m.b * y + m.tx, m.b * x + m.a * y + m.ty];

/** Solve A x = b (n x n) by Gaussian elimination with partial pivoting. */
function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** Homography (3x3, h33 = 1, row major) from 4+ point pairs, least squares. */
export function fitHomography(src, dst) {
  if (src.length < 4) return null;
  // normal equations of the 8-unknown DLT
  const AtA = Array.from({ length: 8 }, () => new Array(8).fill(0));
  const Atb = new Array(8).fill(0);
  for (let i = 0; i < src.length; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    const rows = [[x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]];
    for (const r of rows) {
      for (let a = 0; a < 8; a++) {
        Atb[a] += r[a] * r[8];
        for (let b = 0; b < 8; b++) AtA[a][b] += r[a] * r[b];
      }
    }
  }
  const h = solve(AtA, Atb);
  return h ? [...h, 1] : null;
}

export function applyH(H, [x, y]) {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}

export function invertH(H) {
  const [a, b, c, d, e, f, g, h, i] = H;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  const inv = [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((x) => x / det);
  return inv.map((x) => x / inv[8]);
}

/** A deterministic pseudo-random sequence (RANSAC needs to give the same answer every run). */
function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** RANSAC around a fit: { model, inliers } using the points within `tol` pixels. */
export function ransac(src, dst, kind, tol = 2, iters = 300) {
  const need = kind === 'homography' ? 4 : 2;
  const fit = kind === 'homography' ? fitHomography : fitSimilarity;
  const map = kind === 'homography' ? applyH : applySim;
  if (src.length < need) return null;
  const rand = rng(src.length * 7919 + 13);
  let best = null, bestIn = [];
  for (let it = 0; it < iters; it++) {
    const idx = new Set();
    while (idx.size < need) idx.add(Math.floor(rand() * src.length));
    const ids = [...idx];
    const m = fit(ids.map((i) => src[i]), ids.map((i) => dst[i]));
    if (!m) continue;
    const inl = [];
    for (let i = 0; i < src.length; i++) {
      const [x, y] = map(m, src[i]);
      if (Math.hypot(x - dst[i][0], y - dst[i][1]) < tol) inl.push(i);
    }
    if (inl.length > bestIn.length) (bestIn = inl), (best = m);
    if (bestIn.length > src.length * 0.9) break;
  }
  if (!best || bestIn.length < need) return null;
  const refined = fit(bestIn.map((i) => src[i]), bestIn.map((i) => dst[i])) || best;
  return { model: refined, inliers: bestIn };
}

export { applySim };
