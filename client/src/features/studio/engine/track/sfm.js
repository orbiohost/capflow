/*
 * 3D Camera Tracker maths (structure from motion), no DOM.
 *
 * In: 2D feature tracks across a clip. Out: the camera's rotation and position on every frame, the
 * 3D points the features belong to, and the lens's field of view.
 *   1. two frames with enough parallax: essential matrix (normalized 8-point + RANSAC), the camera
 *      motion between them (cheirality test) and the first 3D points (DLT triangulation)
 *   2. every other frame, outwards: its pose from the known points (Gauss-Newton, robust), and new
 *      points triangulated as more frames see them
 *   3. refinement: cameras and points adjusted in turns, outliers dropped
 *   4. the focal length is unknown: several fields of view are tried, the best fit wins
 * A tripod shot (no parallax) is solved for rotation only.
 *
 * No imports (it runs in a worker that loads it as a plain file): the homography fit used to spot
 * tripod shots comes in as deps.ransac (klt.js).
 *
 * Camera convention (computer vision, the same as After Effects): x right, y down, z forward;
 * a world point X is seen at x_cam = R X + t, projected to (x / z, y / z) * f + centre.
 */

// ---- small linear algebra ------------------------------------------------------------------

/** Eigen decomposition of a symmetric n x n matrix (Jacobi). Columns of `vectors` are the eigenvectors. */
export function eigSym(A) {
  const n = A.length;
  const a = A.map((r) => [...r]);
  const v = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p][q] * a[p][q];
    if (off < 1e-22) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-300) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k][p], akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p][k], aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k][p], vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }
  return { values: a.map((r, i) => r[i]), vectors: v };
}

/** The unit vector x minimising |A x| for rows A (the smallest eigenvector of A^T A). */
function nullVector(rows, n) {
  const M = Array.from({ length: n }, () => new Array(n).fill(0));
  for (const r of rows) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) M[i][j] += r[i] * r[j];
  const { values, vectors } = eigSym(M);
  let k = 0;
  for (let i = 1; i < n; i++) if (values[i] < values[k]) k = i;
  return vectors.map((r) => r[k]);
}

const mm = (A, B) => A.map((r) => B[0].map((_, j) => r.reduce((s, x, k) => s + x * B[k][j], 0)));
const tr = (A) => A[0].map((_, j) => A.map((r) => r[j]));
const mv = (A, v) => A.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.hypot(...a);
const scale = (a, k) => a.map((x) => x * k);
const sub = (a, b) => a.map((x, i) => x - b[i]);
const add = (a, b) => a.map((x, i) => x + b[i]);
const I3 = () => [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/** SVD of a 3 x 3 matrix: { U, S, V } with M = U diag(S) V^T, S descending. */
export function svd3(M) {
  const { values, vectors } = eigSym(mm(tr(M), M));
  const order = [0, 1, 2].sort((i, j) => values[j] - values[i]);
  const V = [0, 1, 2].map((r) => order.map((c) => vectors[r][c]));
  const S = order.map((i) => Math.sqrt(Math.max(0, values[i])));
  const cols = [0, 1].map((c) => {
    const v = [V[0][c], V[1][c], V[2][c]];
    const u = mv(M, v);
    const l = norm(u);
    return l > 1e-12 ? scale(u, 1 / l) : null;
  });
  if (!cols[0]) cols[0] = [1, 0, 0];
  if (!cols[1]) {
    const helper = Math.abs(cols[0][0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const c = cross(cols[0], helper);
    cols[1] = scale(c, 1 / norm(c));
  }
  let u3 = cross(cols[0], cols[1]);
  // keep U V^T consistent with M's orientation on the smallest axis
  const v3 = [V[0][2], V[1][2], V[2][2]];
  const mv3 = mv(M, v3);
  if (norm(mv3) > 1e-12 && mv3[0] * u3[0] + mv3[1] * u3[1] + mv3[2] * u3[2] < 0) u3 = scale(u3, -1);
  const U = [0, 1, 2].map((r) => [cols[0][r], cols[1][r], u3[r]]);
  return { U, S, V };
}

/** Rotation from a rotation vector (Rodrigues). */
export function rodrigues(w) {
  const th = norm(w);
  if (th < 1e-12) return I3();
  const [x, y, z] = scale(w, 1 / th);
  const c = Math.cos(th), s = Math.sin(th), C = 1 - c;
  return [
    [c + x * x * C, x * y * C - z * s, x * z * C + y * s],
    [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
    [z * x * C - y * s, z * y * C + x * s, c + z * z * C],
  ];
}

function solveN(A, b) {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-14) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// ---- geometry --------------------------------------------------------------------------------

/** Essential matrix from normalized correspondences (x2^T E x1 = 0), normalized 8-point. */
function eightPoint(p1, p2) {
  const norm2 = (ps) => {
    const cx = ps.reduce((s, p) => s + p[0], 0) / ps.length, cy = ps.reduce((s, p) => s + p[1], 0) / ps.length;
    const d = ps.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / ps.length || 1;
    const k = Math.SQRT2 / d;
    return { T: [[k, 0, -k * cx], [0, k, -k * cy], [0, 0, 1]], pts: ps.map((p) => [(p[0] - cx) * k, (p[1] - cy) * k]) };
  };
  const a = norm2(p1), b = norm2(p2);
  const rows = a.pts.map(([x1, y1], i) => {
    const [x2, y2] = b.pts[i];
    return [x2 * x1, x2 * y1, x2, y2 * x1, y2 * y1, y2, x1, y1, 1];
  });
  const e = nullVector(rows, 9);
  let E = [[e[0], e[1], e[2]], [e[3], e[4], e[5]], [e[6], e[7], e[8]]];
  E = mm(tr(b.T), mm(E, a.T));
  // an essential matrix has two equal singular values and one zero
  const { U, V } = svd3(E);
  return mm(mm(U, [[1, 0, 0], [0, 1, 0], [0, 0, 0]]), tr(V));
}

function sampson(E, p1, p2) {
  const x1 = [p1[0], p1[1], 1], x2 = [p2[0], p2[1], 1];
  const Ex1 = mv(E, x1), Etx2 = mv(tr(E), x2);
  const num = x2[0] * Ex1[0] + x2[1] * Ex1[1] + x2[2] * Ex1[2];
  return (num * num) / (Ex1[0] ** 2 + Ex1[1] ** 2 + Etx2[0] ** 2 + Etx2[1] ** 2 || 1e-12);
}

/** Point from its views: [{ R, t, x: [nx, ny] }] (DLT). */
export function triangulate(views) {
  const rows = [];
  for (const { R, t, x } of views) {
    const P = R.map((r, i) => [...r, t[i]]);
    rows.push(P[0].map((v, j) => x[0] * P[2][j] - v));
    rows.push(P[1].map((v, j) => x[1] * P[2][j] - v));
  }
  const h = nullVector(rows, 4);
  if (Math.abs(h[3]) < 1e-12) return null;
  return [h[0] / h[3], h[1] / h[3], h[2] / h[3]];
}

const depthIn = (R, t, X) => mv(R, X)[2] + t[2];
function project(R, t, X) {
  const c = add(mv(R, X), t);
  return c[2] > 1e-9 ? [c[0] / c[2], c[1] / c[2]] : null;
}

/** Relative pose (R, t) of camera 2 from correspondences (camera 1 = identity), plus inliers. */
function relativePose(p1, p2, f, seed = 7) {
  const n = p1.length;
  const rand = rng(seed + n);
  const tol = (1.5 / f) ** 2;
  let best = null, bestIn = [];
  for (let it = 0; it < 400; it++) {
    const ids = new Set();
    while (ids.size < 8) ids.add(Math.floor(rand() * n));
    const s = [...ids];
    const E = eightPoint(s.map((i) => p1[i]), s.map((i) => p2[i]));
    const inl = [];
    for (let i = 0; i < n; i++) if (sampson(E, p1[i], p2[i]) < tol) inl.push(i);
    if (inl.length > bestIn.length) (bestIn = inl), (best = E);
  }
  if (!best || bestIn.length < 12) return null;
  const E = eightPoint(bestIn.map((i) => p1[i]), bestIn.map((i) => p2[i]));
  const { U, V } = svd3(E);
  const W = [[0, -1, 0], [1, 0, 0], [0, 0, 1]];
  const fix = (R) => (det3(R) < 0 ? R.map((r) => r.map((x) => -x)) : R);
  const Rs = [fix(mm(mm(U, W), tr(V))), fix(mm(mm(U, tr(W)), tr(V)))];
  const u3 = [U[0][2], U[1][2], U[2][2]];
  const cands = [];
  for (const R of Rs) for (const t of [u3, scale(u3, -1)]) cands.push({ R, t });
  let pick = null, front = -1;
  for (const c of cands) {
    let k = 0;
    for (const i of bestIn) {
      const X = triangulate([{ R: I3(), t: [0, 0, 0], x: p1[i] }, { R: c.R, t: c.t, x: p2[i] }]);
      if (X && X[2] > 0 && depthIn(c.R, c.t, X) > 0) k++;
    }
    if (k > front) (front = k), (pick = c);
  }
  return { ...pick, inliers: bestIn };
}

/** Camera pose from 3D-2D matches by Gauss-Newton / LM with Huber weights. */
export function refinePose(R, t, pts, obs, f, iters = 12) {
  let lambda = 1e-3;
  const huber = 2 / f;
  const cost = (R2, t2) => {
    let c = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = project(R2, t2, pts[i]);
      if (!p) {
        c += 1;
        continue;
      }
      const e = Math.hypot(p[0] - obs[i][0], p[1] - obs[i][1]);
      c += e < huber ? e * e : 2 * huber * e - huber * huber;
    }
    return c;
  };
  let cur = cost(R, t);
  for (let it = 0; it < iters; it++) {
    const JtJ = Array.from({ length: 6 }, () => new Array(6).fill(0));
    const Jtr = new Array(6).fill(0);
    for (let i = 0; i < pts.length; i++) {
      const RX = mv(R, pts[i]);
      const c = add(RX, t);
      if (c[2] <= 1e-9) continue;
      const iz = 1 / c[2];
      const u = c[0] * iz, v = c[1] * iz;
      const r = [u - obs[i][0], v - obs[i][1]];
      const e = Math.hypot(r[0], r[1]);
      const w = e < huber ? 1 : huber / e;
      // d(proj)/d(c) and d(c)/d(params): rotation (left perturbation -[RX]x) then translation
      const dP = [[iz, 0, -u * iz], [0, iz, -v * iz]];
      const sk = [[0, RX[2], -RX[1]], [-RX[2], 0, RX[0]], [RX[1], -RX[0], 0]];
      const J = dP.map((row) => [...[0, 1, 2].map((j) => row[0] * sk[0][j] + row[1] * sk[1][j] + row[2] * sk[2][j]), ...row]);
      for (let a = 0; a < 6; a++) {
        Jtr[a] += w * (J[0][a] * r[0] + J[1][a] * r[1]);
        for (let b = 0; b < 6; b++) JtJ[a][b] += w * (J[0][a] * J[0][b] + J[1][a] * J[1][b]);
      }
    }
    let improved = false;
    for (let tries = 0; tries < 6 && !improved; tries++) {
      const A = JtJ.map((row, i) => row.map((x, j) => (i === j ? x * (1 + lambda) + 1e-12 : x)));
      const d = solveN(A, Jtr.map((x) => -x));
      if (!d) break;
      const R2 = mm(rodrigues(d.slice(0, 3)), R), t2 = add(t, d.slice(3));
      const c2 = cost(R2, t2);
      if (c2 < cur) {
        R = R2;
        t = t2;
        cur = c2;
        lambda = Math.max(1e-7, lambda / 4);
        improved = true;
      } else lambda *= 8;
    }
    if (!improved) break;
  }
  return { R, t };
}

/** A point's position refined from its views (Gauss-Newton). */
function refinePoint(X, views, iters = 5) {
  for (let it = 0; it < iters; it++) {
    const JtJ = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], Jtr = [0, 0, 0];
    for (const { R, t, x } of views) {
      const c = add(mv(R, X), t);
      if (c[2] <= 1e-9) continue;
      const iz = 1 / c[2], u = c[0] * iz, v = c[1] * iz;
      const r = [u - x[0], v - x[1]];
      const dP = [[iz, 0, -u * iz], [0, iz, -v * iz]];
      const J = dP.map((row) => [0, 1, 2].map((j) => row[0] * R[0][j] + row[1] * R[1][j] + row[2] * R[2][j]));
      for (let a = 0; a < 3; a++) {
        Jtr[a] += J[0][a] * r[0] + J[1][a] * r[1];
        for (let b = 0; b < 3; b++) JtJ[a][b] += J[0][a] * J[0][b] + J[1][a] * J[1][b];
      }
    }
    const d = solveN(JtJ.map((r, i) => r.map((x, j) => (i === j ? x * 1.001 + 1e-12 : x))), Jtr.map((x) => -x));
    if (!d) break;
    X = add(X, d);
    if (norm(d) < 1e-9) break;
  }
  return X;
}

// ---- the solve -------------------------------------------------------------------------------

/**
 * tracks: [{ obs: Map(frame -> [px, py]) }] in pixels of a w x h analysis frame; frames: count.
 * f: focal length in pixels. Returns { cams: [{ R, t } | null], points: [X | null], error (px median), tripod }.
 */
export function solveWithFocal(tracks, frames, w, h, f, deps = {}) {
  const cx = w / 2, cy = h / 2;
  const nrm = ([x, y]) => [(x - cx) / f, (y - cy) / f];
  const seen = Array.from({ length: frames }, () => []);
  tracks.forEach((tk, i) => tk.obs.forEach((_, fr) => seen[fr]?.push(i)));
  // first frame: the busiest in the first third; second: the first with real parallax
  let a = 0;
  for (let i = 0; i < Math.max(1, Math.floor(frames / 3)); i++) if (seen[i].length > seen[a].length) a = i;
  let b = -1, bestPar = 0;
  for (let j = a + 1; j < frames; j++) {
    const shared = seen[j].filter((i) => tracks[i].obs.has(a));
    if (shared.length < 20) break;
    const par = shared.map((i) => Math.hypot(...sub(tracks[i].obs.get(j), tracks[i].obs.get(a)))).sort((x, y) => x - y)[shared.length >> 1];
    if (par > bestPar) (bestPar = par), (b = j);
    if (par > w * 0.06) break;
  }
  if (b < 0) return null;
  // a tripod shot (pure rotation): one homography explains the motion even between the two most
  // distant frames that share points; any camera travel leaves parallax it can't explain
  let far = b;
  for (let j = frames - 1; j > b; j--) if (seen[j].filter((i) => tracks[i].obs.has(a)).length >= 20) (far = j), (j = 0);
  const pair = seen[far].filter((i) => tracks[i].obs.has(a));
  const hom = deps.ransac?.(pair.map((i) => tracks[i].obs.get(a)), pair.map((i) => tracks[i].obs.get(far)), 'homography', 1.2);
  const tripod = bestPar < w * 0.004 || (!!hom && hom.inliers.length >= pair.length * 0.92);
  const cams = new Array(frames).fill(null);
  const points = new Array(tracks.length).fill(null);
  cams[a] = { R: I3(), t: [0, 0, 0] };

  const viewsOf = (i) => {
    const out = [];
    tracks[i].obs.forEach((p, fr) => cams[fr] && out.push({ R: cams[fr].R, t: cams[fr].t, x: nrm(p) }));
    return out;
  };

  if (tripod) {
    // a pan from a tripod: only rotation; points sit at depth 1 along their rays
    // outwards from the first frame, each from the one next to it
    const order = [];
    for (let j = a + 1; j < frames; j++) order.push(j);
    for (let j = a - 1; j >= 0; j--) order.push(j);
    for (const j of order) {
      const from = j > a ? j - 1 : j + 1;
      if (!cams[from]) continue;
      const shared = seen[j].filter((i) => tracks[i].obs.has(from));
      if (shared.length < 6) continue;
      const ray = (p) => {
        const q = [...nrm(p), 1];
        return scale(q, 1 / norm(q));
      };
      let M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      for (const i of shared) {
        const r1 = ray(tracks[i].obs.get(from)), r2 = ray(tracks[i].obs.get(j));
        M = M.map((row, x) => row.map((v, y) => v + r2[x] * r1[y]));
      }
      const { U, V } = svd3(M);
      const d = det3(mm(U, tr(V))) < 0 ? -1 : 1;
      const Rrel = mm(mm(U, [[1, 0, 0], [0, 1, 0], [0, 0, d]]), tr(V));
      cams[j] = { R: mm(Rrel, cams[from].R), t: [0, 0, 0] };
    }
    tracks.forEach((tk, i) => {
      const v = viewsOf(i);
      if (!v.length) return;
      const { R, x } = v[0];
      const ray = mv(tr(R), [x[0], x[1], 1]);
      points[i] = scale(ray, 1 / norm(ray));
    });
  } else {
    const shared = seen[b].filter((i) => tracks[i].obs.has(a));
    const rel = relativePose(shared.map((i) => nrm(tracks[i].obs.get(a))), shared.map((i) => nrm(tracks[i].obs.get(b))), f);
    if (!rel) return null;
    cams[b] = { R: rel.R, t: rel.t };
    const triangulateNew = (minAngle = 0.025) => {
      tracks.forEach((tk, i) => {
        if (points[i]) return;
        const v = viewsOf(i);
        if (v.length < 2) return;
        // enough angle between the first and last view of this point
        const c0 = mv(tr(v[0].R), scale(v[0].t, -1)), c1 = mv(tr(v[v.length - 1].R), scale(v[v.length - 1].t, -1));
        const X = triangulate(v);
        if (!X) return;
        const r0 = sub(X, c0), r1 = sub(X, c1);
        const ang = Math.acos(Math.max(-1, Math.min(1, (r0[0] * r1[0] + r0[1] * r1[1] + r0[2] * r1[2]) / (norm(r0) * norm(r1) || 1))));
        if (ang < minAngle || v.some((q) => depthIn(q.R, q.t, X) <= 0)) return;
        points[i] = X;
      });
    };
    triangulateNew(0.01);
    // outwards from the pair: each new camera from the points it sees
    const order = [];
    for (let j = b + 1; j < frames; j++) order.push([j, j - 1]);
    for (let j = b - 1; j > a; j--) order.push([j, j + 1]);
    for (let j = a - 1; j >= 0; j--) order.push([j, j + 1]);
    for (const [j, from] of order) {
      const init = cams[from] || cams[b] || cams[a];
      const ids = seen[j].filter((i) => points[i]);
      if (ids.length < 6) continue;
      cams[j] = refinePose(init.R, init.t, ids.map((i) => points[i]), ids.map((i) => nrm(tracks[i].obs.get(j))), f);
      triangulateNew();
    }
  }

  // refinement: cameras and points in turns, the worst observations dropped
  const reproj = () => {
    const errs = [];
    tracks.forEach((tk, i) => {
      if (!points[i]) return;
      tk.obs.forEach((p, fr) => {
        const c = cams[fr];
        if (!c) return;
        const q = project(c.R, c.t, points[i]);
        if (q) errs.push(Math.hypot(q[0] * f + cx - p[0], q[1] * f + cy - p[1]));
      });
    });
    errs.sort((x, y) => x - y);
    return errs.length ? errs[errs.length >> 1] : Infinity;
  };
  for (let round = 0; round < 10; round++) {
    const med = reproj();
    const cut = Math.max(1.5, med * 4);
    for (let j = 0; j < frames; j++) {
      if (!cams[j] || j === a || tripod) continue;
      const ids = seen[j].filter((i) => points[i]);
      if (ids.length < 6) continue;
      const good = ids.filter((i) => {
        const q = project(cams[j].R, cams[j].t, points[i]);
        return q && Math.hypot(q[0] * f + cx - tracks[i].obs.get(j)[0], q[1] * f + cy - tracks[i].obs.get(j)[1]) < cut;
      });
      if (good.length >= 6) cams[j] = refinePose(cams[j].R, cams[j].t, good.map((i) => points[i]), good.map((i) => nrm(tracks[i].obs.get(j))), f, 6);
    }
    if (!tripod) {
      tracks.forEach((tk, i) => {
        if (!points[i]) return;
        const v = viewsOf(i);
        const X = refinePoint(points[i], v);
        const bad = v.some((q) => {
          const p = project(q.R, q.t, X);
          return !p || Math.hypot(p[0] - q.x[0], p[1] - q.x[1]) * f > cut * 2;
        });
        points[i] = bad ? null : X;
      });
    }
  }
  return { cams, points, error: reproj(), tripod, f, base: a };
}

/**
 * The full solve: tries fields of view from 30° to 100°, keeps the best fit and refines around it.
 * Returns the solveWithFocal result plus `fov` (horizontal, degrees).
 */
export function solveCamera(tracks, frames, w, h, onProgress, deps = {}) {
  const fOf = (fov) => w / 2 / Math.tan((fov * Math.PI) / 360);
  const tried = [];
  const tryFov = (fov) => {
    const r = solveWithFocal(tracks, frames, w, h, fOf(fov), deps);
    if (r) tried.push({ ...r, fov, coverage: r.cams.filter(Boolean).length });
  };
  // the right lens solves the whole clip; a wrong one fits fewer frames, so coverage comes first
  const pick = () => {
    const most = Math.max(0, ...tried.map((r) => r.coverage));
    return tried.filter((r) => r.coverage >= most * 0.95 && r.coverage > frames * 0.5).sort((x, y) => x.error - y.error)[0] || null;
  };
  const coarse = [30, 40, 50, 60, 70, 85, 100];
  coarse.forEach((fov, i) => {
    tryFov(fov);
    onProgress?.((i + 1) / (coarse.length + 8));
  });
  let best = pick();
  if (!best) return null;
  if (!best.tripod) {
    // a wrong lens bends the camera path, so narrow it down: 3° steps, then 1°
    for (const [steps, at] of [[[-6, -3, 3, 6], 0], [[-2, -1, 1, 2], 4]]) {
      const c = best.fov;
      steps.forEach((d, i) => {
        if (c + d > 15 && c + d < 120 && !tried.some((r) => r.fov === c + d)) tryFov(c + d);
        onProgress?.((coarse.length + at + i + 1) / (coarse.length + 8));
      });
      best = pick();
    }
  }
  return best;
}

// ---- After Effects values ----------------------------------------------------------------------

/** Euler angles (degrees) of a rotation, in the order the 3D renderer composes them (three.js XYZ). */
function eulerXYZ(M) {
  const b = Math.asin(Math.max(-1, Math.min(1, M[0][2])));
  let a, c;
  if (Math.abs(M[0][2]) < 0.9999999) {
    a = Math.atan2(-M[1][2], M[2][2]);
    c = Math.atan2(-M[0][1], M[0][0]);
  } else {
    a = Math.atan2(M[2][1], M[1][1]);
    c = 0;
  }
  const d = 180 / Math.PI;
  return [a * d, b * d, c * d];
}

/**
 * A rotation whose columns are a layer's / camera's x, y, z axes in After Effects space, as the
 * layer values rx, ry, rotation (the 3D renderer turns AE space into three.js by D = diag(1,-1,-1)).
 */
export function aeAngles(Rcw) {
  const D = [[1, 0, 0], [0, -1, 0], [0, 0, -1]];
  const [a, b, c] = eulerXYZ(mm(mm(D, Rcw), D));
  return { rx: a, ry: -b, rz: -c };
}

/** Turn a solve into comp values: camera centre / angles per frame and the points, in comp pixels. */
export function toComp(sol, { W, H, zoom }) {
  const depths = [];
  const ca = sol.cams[sol.base] || sol.cams.find(Boolean);
  for (const X of sol.points) if (X) depths.push(depthIn(ca.R, ca.t, X));
  depths.sort((x, y) => x - y);
  const med = depths.length ? depths[depths.length >> 1] : 1;
  // the scene is scaled so its middle sits where the comp's own plane is (z = 0 for the default camera)
  const s = zoom / (med || 1);
  const offset = [W / 2, H / 2, -zoom];
  const place = (X) => add(scale(X, s), offset);
  const cams = sol.cams.map((c) => {
    if (!c) return null;
    const Rcw = tr(c.R);
    const C = mv(Rcw, scale(c.t, -1));
    return { pos: place(C), ...aeAngles(Rcw) };
  });
  // keep angles continuous from frame to frame (no 359° -> 1° jumps)
  let prev = null;
  for (const c of cams) {
    if (!c) continue;
    if (prev) for (const k of ['rx', 'ry', 'rz']) c[k] += 360 * Math.round((prev[k] - c[k]) / 360);
    prev = c;
  }
  return { cams, points: sol.points.map((X) => (X ? place(X) : null)) };
}

/** A plane through points (AE space): centre and the layer angles that lie a 3D layer flat on it. */
export function planeThrough(pts) {
  const c = [0, 1, 2].map((k) => pts.reduce((s, p) => s + p[k], 0) / pts.length);
  if (pts.length < 3) return { centre: c, rx: 0, ry: 0, rz: 0 };
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of pts) {
    const d = sub(p, c);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += d[i] * d[j];
  }
  const { values, vectors } = eigSym(C);
  let k = 0;
  for (let i = 1; i < 3; i++) if (values[i] < values[k]) k = i;
  let n = [vectors[0][k], vectors[1][k], vectors[2][k]];
  if (n[2] < 0) n = scale(n, -1); // facing away from the default camera, like a layer's back
  // the layer's x axis: the world x direction laid onto the plane
  let x = sub([1, 0, 0], scale(n, n[0]));
  if (norm(x) < 1e-6) x = sub([0, 1, 0], scale(n, n[1]));
  x = scale(x, 1 / norm(x));
  const y = cross(n, x);
  const R = [0, 1, 2].map((r) => [x[r], y[r], n[r]]);
  return { centre: c, ...aeAngles(R) };
}
