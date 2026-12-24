/*
 * Taking the shake out of a shot by bending the picture (Warp Stabilizer's Perspective and Mesh
 * modes, and rolling shutter repair). Pure: the camera's motion between frames goes in, how far
 * each point of a grid over the picture has to move comes out.
 *   Perspective  every frame goes where the frames around it say it should be, as one flat picture
 *   Mesh         every point of the grid gets a smooth path of its own (MeshFlow), so near and far
 *                things, which shake by different amounts, both come to rest
 */
import { applyH, invertH } from './klt';

const mulH = (a, b) => [0, 3, 6].flatMap((r) => [0, 1, 2].map((c) => a[r] * b[c] + a[r + 1] * b[3 + c] + a[r + 2] * b[6 + c]));
const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const median = (xs) => xs.sort((a, b) => a - b)[xs.length >> 1];

/** Weights of the frames round i for its smoothed place: a line fitted near it, so a pan isn't held back at the ends. */
function weightsAt(i, n, sigma) {
  const R = Math.max(1, Math.ceil(sigma * 2.5)), a = Math.max(0, i - R), b = Math.min(n - 1, i + R);
  let s0 = 0, s1 = 0, s2 = 0;
  const k = [];
  for (let j = a; j <= b; j++) {
    const g = Math.exp(-((j - i) ** 2) / (2 * sigma * sigma)), d = j - i;
    k.push(g);
    s0 += g;
    s1 += g * d;
    s2 += g * d * d;
  }
  const det = s0 * s2 - s1 * s1;
  return { a, w: k.map((g, q) => (det > 1e-9 ? (g * (s2 - s1 * (a + q - i))) / det : g / s0)) };
}

/**
 * motion: per frame { H: the picture's motion from the frame before (3x3, px), moves: [[x, y, dx, dy]]
 * of single points }, the first frame's is ignored. Returns per frame the moves of the grid's points
 * [dx, dy, …] row by row, as shares of the picture's width and height, and the zoom they include.
 *   rolling: how much of a frame's time the sensor takes from the top row to the bottom one, 0..1
 */
export function steadyGrid(motion, { w, h, fps, smoothness = 50, mode = 'mesh', rolling = 0, rows = 2, columns = 3, maxZoom = 1.5 }) {
  const n = motion.length, P = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) P.push([(c / columns) * w, (r / rows) * h]);
  const reach = 0.35 * Math.max(w / columns, h / rows) + 0.12 * w;
  // how each point of the grid moves from frame to frame
  const V = motion.map(({ H, moves }, i) => {
    if (!i) return P.map(() => [0, 0]);
    const own = P.map(([x, y]) => {
      const [X, Y] = applyH(H, [x, y]);
      const near = mode === 'mesh' ? (moves || []).filter((m) => Math.hypot(m[0] - x, m[1] - y) < reach) : [];
      if (near.length < 4) return [X - x, Y - y, 0, 0];
      const left = near.map((m) => {
        const [a, b] = applyH(H, m);
        return [m[2] - (a - m[0]), m[3] - (b - m[1])];
      });
      return [X - x, Y - y, median(left.map((d) => d[0])), median(left.map((d) => d[1]))];
    });
    // a point can't go its own way: what its neighbours agree on counts
    return own.map((v, q) => {
      const r = Math.floor(q / (columns + 1)), c = q % (columns + 1), nb = [];
      for (let y = r - 1; y <= r + 1; y++) for (let x = c - 1; x <= c + 1; x++) if (y >= 0 && x >= 0 && y <= rows && x <= columns) nb.push(own[y * (columns + 1) + x]);
      return [v[0] + median(nb.map((o) => o[2])), v[1] + median(nb.map((o) => o[3]))];
    });
  });
  const sigma = (smoothness / 100) * fps;
  const path = [P.map(() => [0, 0])];
  for (let i = 1; i < n; i++) path.push(path[i - 1].map((p, q) => [p[0] + V[i][q][0], p[1] + V[i][q][1]]));
  const out = [];
  for (let i = 0; i < n; i++) {
    let d = P.map(() => [0, 0]);
    if (sigma > 0.3) {
      const { a, w: k } = weightsAt(i, n, sigma);
      if (mode === 'mesh') {
        for (let j = 0; j < k.length; j++) d = d.map((v, q) => [v[0] + k[j] * path[a + j][q][0], v[1] + k[j] * path[a + j][q][1]]);
        d = d.map((v, q) => [v[0] - path[i][q][0], v[1] - path[i][q][1]]);
      } else {
        // where frame i's points are in each frame round it
        const add = (H, weight) => P.forEach((p, q) => {
          const [x, y] = applyH(H, p);
          d[q][0] += weight * (x - p[0]);
          d[q][1] += weight * (y - p[1]);
        });
        let H = I3;
        for (let j = i + 1; j < a + k.length; j++) add((H = mulH(motion[j].H, H)), k[j - a]);
        H = I3;
        for (let j = i - 1; j >= a; j--) add((H = mulH(invertH(motion[j + 1].H) || I3, H)), k[j - a]);
      }
    }
    if (rolling) {
      const next = V[Math.min(n - 1, i + 1)], now = i ? V[i] : next;
      d = d.map((v, q) => {
        const late = rolling * (P[q][1] / h - 0.5);
        return [v[0] - ((now[q][0] + next[q][0]) / 2) * late, v[1] - ((now[q][1] + next[q][1]) / 2) * late];
      });
    }
    out.push(d.map(([x, y]) => [x / w, y / h]));
  }
  // zoomed in as far as the most moved edge needs, so no empty border shows
  let zoom = 1;
  const inward = (q, v) => {
    const u = [P[q][0] / w, P[q][1] / h];
    return Math.max(0, ...[0, 1].map((k) => (u[k] < 1e-6 ? v[k] : u[k] > 1 - 1e-6 ? -v[k] : 0)));
  };
  for (const d of out) d.forEach((v, q) => (zoom = Math.max(zoom, 0.5 / Math.max(0.05, 0.5 - inward(q, v)))));
  if (zoom > 1) zoom = Math.min(maxZoom, zoom * 1.004);
  const room = 0.5 - 0.5 / zoom;
  const grid = out.map((d) => {
    // more shake than the zoom can hide: held back
    const most = Math.max(...d.map((v, q) => inward(q, v)), 1e-9), k = Math.min(1, room / most);
    return d.flatMap((v, q) => [0, 1].map((s) => {
      const u = P[q][s] / (s ? h : w);
      return 0.5 + (u - 0.5 + v[s] * k) * zoom - u;
    }));
  });
  return { grid, zoom, rows, columns };
}
