/*
 * Surface tracking: a drawn outline follows the flat (or gently bending) surface under it.
 *
 * Every feature on the surface is checked in every frame against how it looked when it was first
 * picked, seen through the surface's own perspective. That keeps the track from drifting, tells what
 * is covered (a hand in front no longer looks like the surface) and finds features again when they
 * come back. Bending is a grid of small moves on top of the perspective.
 *
 * No imports: it runs in the tracker's worker, built from this file's address (analyze.js), so the
 * maths of klt.js is handed in.
 */
export function planarTracker({ applyH, fitHomography, goodFeatures, invertH, lkTrackChecked, ransac }) {
  const HALF = 8, SIDE = HALF * 2 + 1, NN = SIDE * SIDE;
  const mulH = (A, B) => {
    const o = new Array(9);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
    return o.map((v) => v / o[8]);
  };
  const inside = (poly, x, y) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) c = !c;
    }
    return c;
  };
  const boxOf = (pts) => {
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  };
  const at = (img, x, y) => {
    const { g, w, h } = img;
    x = x < 0 ? 0 : x > w - 1.001 ? w - 1.001 : x;
    y = y < 0 ? 0 : y > h - 1.001 ? h - 1.001 : y;
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0;
    return (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + w] * (1 - fx) + g[i + w + 1] * fx) * fy;
  };
  const near = (img, x, y, m = HALF) => x >= m && y >= m && x < img.w - m && y < img.h - m;

  /** The patch round (x, y) seen through the 2 x 2 matrix J, evened out in brightness and contrast. */
  const patch = (img, x, y, J, out) => {
    let sum = 0, sq = 0, k = 0;
    for (let dy = -HALF; dy <= HALF; dy++) for (let dx = -HALF; dx <= HALF; dx++, k++) {
      const v = at(img, x + J[0] * dx + J[1] * dy, y + J[2] * dx + J[3] * dy);
      out[k] = v;
      sum += v;
      sq += v * v;
    }
    const mean = sum / NN, sd = Math.sqrt(Math.max(0, sq / NN - mean * mean));
    for (k = 0; k < NN; k++) out[k] = (out[k] - mean) / (sd || 1);
    return sd;
  };
  const ONE = [1, 0, 0, 1], T = new Float32Array(NN), P = new Float32Array(NN);

  /** Where the look of `ref` at (rx, ry), seen through J, sits near (x, y) of `cur`: { x, y, like } (like: 1 = the same). */
  const match = (ref, rx, ry, J, cur, x, y, reach) => {
    if (patch(ref, rx, ry, J, T) < 2) return null;
    let a = 0, b = 0, c = 0;
    const gx = new Float32Array(NN), gy = new Float32Array(NN);
    for (let r = 1; r < SIDE - 1; r++) for (let q = 1; q < SIDE - 1; q++) {
      const k = r * SIDE + q;
      gx[k] = (T[k + 1] - T[k - 1]) / 2;
      gy[k] = (T[k + SIDE] - T[k - SIDE]) / 2;
      a += gx[k] * gx[k];
      b += gx[k] * gy[k];
      c += gy[k] * gy[k];
    }
    const det = a * c - b * b;
    if (det < 1e-3) return null;
    let px = x, py = y;
    for (let it = 0; it < 14; it++) {
      if (patch(cur, px, py, ONE, P) < 1.5) return null;
      let u = 0, v = 0;
      for (let k = 0; k < NN; k++) {
        const d = T[k] - P[k];
        u += d * gx[k];
        v += d * gy[k];
      }
      const mx = (c * u - b * v) / det, my = (a * v - b * u) / det;
      px += mx;
      py += my;
      if (!(Math.hypot(px - x, py - y) < reach)) return null;
      if (mx * mx + my * my < 1e-5) break;
    }
    if (!near(cur, px, py, 2)) return null;
    patch(cur, px, py, ONE, P);
    let like = 0;
    for (let k = 0; k < NN; k++) like += T[k] * P[k];
    return { x: px, y: py, like: like / NN };
  };

  class Surface {
    /** poly: the outline in the first frame, px. mesh: cells along each side (0: flat). */
    constructor(poly, { mesh = 0 } = {}) {
      this.poly = poly;
      this.box = boxOf(poly);
      this.size = Math.max(8, Math.hypot(this.box.x1 - this.box.x0, this.box.y1 - this.box.y0));
      this.n = mesh;
      this.D = mesh ? new Float64Array((mesh + 1) ** 2 * 2) : null;
      this.H = [1, 0, 0, 0, 1, 0, 0, 0, 1];
      this.step = null; // the last move, for when everything is covered
      this.refs = [];
      this.feats = [];
      this.age = 0;
    }

    /** The bend at a point of the first frame, px. */
    bend([x, y]) {
      if (!this.D) return [0, 0];
      const n = this.n, { x0, y0, x1, y1 } = this.box;
      const u = Math.max(0, Math.min(n - 1e-6, ((x - x0) / (x1 - x0 || 1)) * n)), v = Math.max(0, Math.min(n - 1e-6, ((y - y0) / (y1 - y0 || 1)) * n));
      const c = u | 0, r = v | 0, fu = u - c, fv = v - r, i = (r * (n + 1) + c) * 2, j = i + (n + 1) * 2;
      return [0, 1].map((k) => (this.D[i + k] * (1 - fu) + this.D[i + 2 + k] * fu) * (1 - fv) + (this.D[j + k] * (1 - fu) + this.D[j + 2 + k] * fu) * fv);
    }

    map(p) {
      const [x, y] = applyH(this.H, p), [dx, dy] = this.bend(p);
      return [x + dx, y + dy];
    }

    /** From this frame's pixels at p (first-frame point s) to those of reference r: the point there and the 2 x 2 matrix. */
    toRef(r, s) {
      const M = this.back[r.id] ||= mulH(r.H, this.inv), p = applyH(this.H, s), o = applyH(r.H, s);
      const a = applyH(M, [p[0] + 4, p[1]]), b = applyH(M, [p[0], p[1] + 4]), c = applyH(M, p);
      return { x: o[0], y: o[1], J: [(a[0] - c[0]) / 4, (b[0] - c[0]) / 4, (a[1] - c[1]) / 4, (b[1] - c[1]) / 4] };
    }

    setH(H) {
      this.H = H;
      this.inv = invertH(H) || [1, 0, 0, 0, 1, 0, 0, 0, 1];
      this.back = {};
    }

    /** New features where the surface shows; what no longer looks like it (something in front) is left alone. */
    pick(cur, holes, want) {
      const outline = this.poly.map((p) => this.map(p)), b = boxOf(outline), ref = { id: this.refs.length ? this.refs.at(-1).id + 1 : 0, H: this.H, img: cur };
      const taken = this.feats.filter((f) => f.x !== null);
      const spots = goodFeatures(cur, b, want * 3, Math.max(4, Math.min(12, this.size / 28)));
      let added = 0;
      for (const [x, y] of spots) {
        if (added >= want) break;
        if (!near(cur, x, y) || !inside(outline, x, y) || holes.some((h) => inside(h, x, y)) || taken.some((f) => Math.abs(f.x - x) < 5 && Math.abs(f.y - y) < 5)) continue;
        const [bx, by] = this.D ? this.bend(applyH(this.inv, [x, y])) : [0, 0], s = applyH(this.inv, [x - bx, y - by]);
        let covered = false;
        for (const r of this.refs) {
          const o = this.toRef(r, s);
          if (!near(r.img, o.x, o.y)) continue;
          const m = match(r.img, o.x, o.y, o.J, cur, x, y, 5);
          covered = !m || m.like < 0.6;
          if (!covered) break;
        }
        if (covered) continue;
        this.feats.push({ s, r: ref, x, y });
        added++;
      }
      if (added) this.refs.push(ref);
      // the first look is kept for good, of the later ones the newest
      while (this.refs.length > 6) {
        const [gone] = this.refs.splice(1, 1);
        this.feats = this.feats.filter((f) => f.r !== gone);
      }
      this.age = 0;
    }

    /** One frame on. holes: outlines (px) of what is in front. Returns true when the surface was seen, false when guessed. */
    next(prev, cur, holes = []) {
      if (!this.back) {
        this.setH(this.H);
        this.pick(cur, holes, 160);
        return this.feats.length >= 6;
      }
      const before = this.H, hidden = (x, y) => holes.some((h) => inside(h, x, y));
      // 1. roughly: from the frame before
      const live = [];
      for (const f of this.feats) {
        if (f.x === null) continue;
        const r = lkTrackChecked(prev[0] ? prev : [prev], cur, f.x, f.y);
        if (r.ok && !hidden(r.x, r.y)) live.push([f, r.x, r.y]);
      }
      const from = live.map(([f]) => applyH(before, f.s)), to = live.map(([f, x, y]) => { const d = this.bend(f.s); return [x - d[0], y - d[1]]; });
      const rough = live.length >= 5 ? this.fit(from, to, this.D ? 5 : 2.5) : null;
      const moved = rough || this.step || [1, 0, 0, 0, 1, 0, 0, 0, 1];
      this.setH(mulH(moved, before));
      // 2. exactly: against how each feature looked when it was picked
      const good = [], reach = rough ? 6 : 12;
      const look = (f, reach) => {
        const [px, py] = this.map(f.s);
        let m = null;
        if (near(cur[0], px, py, 4) && !hidden(px, py)) {
          const o = this.toRef(f.r, f.s);
          m = match(f.r.img, o.x, o.y, o.J, cur[0], px, py, reach);
        }
        const ok = m && m.like > 0.8;
        f.x = ok ? m.x : null;
        f.y = ok ? m.y : null;
        f.like = ok ? m.like : 0;
        if (ok) good.push(f);
      };
      for (const f of this.feats) look(f, reach);
      // (a changed look, such as blur: the way from the frame before is all there is)
      if (good.length < 5 && rough) for (const [f, x, y] of live) if (f.x === null) {
        const p = this.map(f.s);
        if (Math.hypot(p[0] - x, p[1] - y) < 2) (f.x = x), (f.y = y), (f.weak = (f.weak || 0) + 1);
      }
      if (good.length >= 5) {
        const src = good.map((f) => applyH(this.H, f.s)), dst = good.map((f) => { const d = this.bend(f.s); return [f.x - d[0], f.y - d[1]]; });
        const fine = this.fit(src, dst, this.D ? 4 : 1.5);
        if (fine) this.setH(mulH(fine, this.H));
      }
      const seen = good.length >= 5 || !!rough;
      this.step = seen ? mulH(this.H, invertH(before) || [1, 0, 0, 0, 1, 0, 0, 0, 1]) : this.step;
      // bends spread from where they show: what comes back from behind something is found from its neighbours
      for (let k = 0; this.D && good.length >= 5 && k < 3; k++) {
        this.relax(good);
        const had = good.length;
        if (k < 2) for (const f of this.feats) if (f.x === null) look(f, 10);
        if (good.length < had + 3) break;
      }
      // features that ran off the surface's fit are on something else
      for (const f of good) {
        const p = this.map(f.s);
        if (Math.hypot(p[0] - f.x, p[1] - f.y) > (this.D ? 5 : 3)) f.x = f.y = null;
      }
      this.age++;
      const now = this.feats.filter((f) => f.x !== null).length;
      if (now < 90 && this.age >= 8 && seen) this.pick(cur[0], holes, 120 - now);
      return seen;
    }

    /** The move that takes src to dst: perspective when enough points lie well apart, else move, turn and size. */
    fit(src, dst, tol) {
      const wide = (ids) => {
        const b = boxOf(ids.map((i) => dst[i])), o = boxOf(this.poly.map((p) => applyH(this.H, p)));
        return b.x1 - b.x0 > (o.x1 - o.x0) * 0.35 && b.y1 - b.y0 > (o.y1 - o.y0) * 0.35;
      };
      if (src.length >= 12) {
        const f = ransac(src, dst, 'homography', tol);
        if (f && f.inliers.length >= 10 && f.inliers.length > src.length * 0.35 && wide(f.inliers)) return fitHomography(f.inliers.map((i) => src[i]), f.inliers.map((i) => dst[i])) || f.model;
      }
      const s = ransac(src, dst, 'similarity', tol);
      if (!s || s.inliers.length < Math.max(4, src.length * 0.35)) return null;
      const m = s.model;
      return [m.a, -m.b, m.tx, m.b, m.a, m.ty, 0, 0, 1];
    }

    /** The grid of bends, moved towards what the features say, coarse to fine; where none shows it keeps its shape. */
    relax(good) {
      const n = this.n, { x0, y0, x1, y1 } = this.box, cw = (x1 - x0) / n || 1, ch = (y1 - y0) / n || 1, most = this.size * 0.2;
      // a feature half behind something moves unlike the ones round it
      const mid = (list) => list.sort((a, b) => a - b)[list.length >> 1];
      const off = good.map((f) => { const p = this.map(f.s); return [f.x - p[0], f.y - p[1]]; });
      good = good.filter((f, i) => {
        if (f.like < 0.86) return false;
        const round = good.map((g, j) => [(g.s[0] - f.s[0]) ** 2 + (g.s[1] - f.s[1]) ** 2, j]).sort((a, b) => a[0] - b[0]).slice(1, 8);
        return round.length < 4 || Math.hypot(off[i][0] - mid(round.map(([, j]) => off[j][0])), off[i][1] - mid(round.map(([, j]) => off[j][1]))) < 2;
      });
      for (const spread of [1.3, 0.8, 0.5]) {
        const left = good.map((f) => { const p = this.map(f.s); return [(f.s[0] - x0) / cw, (f.s[1] - y0) / ch, f.x - p[0], f.y - p[1]]; }).filter((e) => Math.hypot(e[2], e[3]) < Math.max(6, most / 3));
        const add = new Float64Array(this.D.length);
        for (let r = 0, q = 0; r <= n; r++) for (let c = 0; c <= n; c++, q += 2) {
          let w = 0.25, ex = 0, ey = 0;
          for (const [u, v, dx, dy] of left) {
            const k = Math.exp(-((u - c) ** 2 + (v - r) ** 2) / (2 * spread * spread));
            w += k;
            ex += dx * k;
            ey += dy * k;
          }
          add[q] = ex / w;
          add[q + 1] = ey / w;
        }
        for (let i = 0; i < add.length; i++) this.D[i] = Math.max(-most, Math.min(most, this.D[i] + add[i]));
      }
    }

    state(seen) {
      return { H: this.H, D: this.D ? [...this.D] : null, seen };
    }
  }

  const all = new Map();
  return {
    Surface,
    start: (id, poly, opts) => all.set(id, new Surface(poly, opts)) && true,
    next: (id, prev, cur, holes) => {
      const s = all.get(id);
      return s.state(s.next(prev, s.back ? cur : cur[0], holes));
    },
  };
}

/** Where a point of the first frame (px) went, from a frame's { H, D } and the tracked outline's box. */
export function surfacePoint({ H, D }, box, n, [x, y]) {
  const w = H[6] * x + H[7] * y + H[8];
  let px = (H[0] * x + H[1] * y + H[2]) / w, py = (H[3] * x + H[4] * y + H[5]) / w;
  if (D) {
    const u = Math.max(0, Math.min(n - 1e-6, ((x - box.x0) / (box.x1 - box.x0 || 1)) * n)), v = Math.max(0, Math.min(n - 1e-6, ((y - box.y0) / (box.y1 - box.y0 || 1)) * n));
    const c = u | 0, r = v | 0, fu = u - c, fv = v - r, i = (r * (n + 1) + c) * 2, j = i + (n + 1) * 2;
    px += (D[i] * (1 - fu) + D[i + 2] * fu) * (1 - fv) + (D[j] * (1 - fu) + D[j + 2] * fu) * fv;
    py += (D[i + 1] * (1 - fu) + D[i + 3] * fu) * (1 - fv) + (D[j + 1] * (1 - fu) + D[j + 3] * fu) * fv;
  }
  return [px, py];
}
