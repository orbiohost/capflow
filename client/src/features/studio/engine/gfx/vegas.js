/*
 * Vegas: segments of light running along the layer's outline, or along its masks (2D canvas).
 * The outline is traced on a small copy of fixed size, so the preview and the export agree.
 */
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const TRACE = 480;
let small = null, scratch = null;
const canvas = (c, w, h) => {
  c ||= document.createElement('canvas');
  if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h });
  else c.getContext('2d').clearRect(0, 0, w, h);
  return c;
};

/** Closed outlines round where `a` (w x h, 0..255) is above half: marching squares, joined up. */
export function traceAlpha(a, w, h) {
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : a[y * w + x]);
  const next = new Map(); // where each piece of outline starts -> its end and place
  const cut = (p, q) => clamp((127.5 - p) / (q - p || 1));
  for (let y = -1; y < h; y++) {
    for (let x = -1; x < w; x++) {
      const tl = at(x, y), tr = at(x + 1, y), br = at(x + 1, y + 1), bl = at(x, y + 1);
      const code = (tl > 127 ? 8 : 0) | (tr > 127 ? 4 : 0) | (br > 127 ? 2 : 0) | (bl > 127 ? 1 : 0);
      if (!code || code === 15) continue;
      // each edge of the square has a name of its own, shared with its neighbour
      const T = [`h${x},${y}`, x + 0.5 + cut(tl, tr), y + 0.5], B = [`h${x},${y + 1}`, x + 0.5 + cut(bl, br), y + 1.5];
      const L = [`v${x},${y}`, x + 0.5, y + 0.5 + cut(tl, bl)], R = [`v${x + 1},${y}`, x + 1.5, y + 0.5 + cut(tr, br)];
      const go = (p, q) => next.set(p[0], { x: p[1], y: p[2], to: q[0] });
      // the inside stays on the right-hand side
      const ways = { 1: [[B, L]], 2: [[R, B]], 3: [[R, L]], 4: [[T, R]], 5: [[T, L], [B, R]], 6: [[T, B]], 7: [[T, L]], 8: [[L, T]], 9: [[B, T]], 10: [[L, B], [R, T]], 11: [[R, T]], 12: [[L, R]], 13: [[B, R]], 14: [[L, B]] };
      for (const [p, q] of ways[code]) go(p, q);
    }
  }
  const out = [];
  for (const start of next.keys()) {
    if (!next.has(start)) continue;
    const pts = [];
    for (let k = start; next.has(k);) {
      const n = next.get(k);
      next.delete(k);
      pts.push([n.x, n.y]);
      k = n.to;
    }
    if (pts.length > 8) out.push(pts);
  }
  return out;
}

/** A closed line, smoothed a little (the squares' corners) and measured. */
function measured(points, closed, smooth) {
  let pts = points;
  if (smooth) {
    for (let r = 0; r < 2; r++) pts = pts.map((p, i) => {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length];
      return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4];
    });
  }
  if (closed) pts = [...pts, pts[0]];
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, at, total: at[at.length - 1] };
}

function piece(ctx, line, from, to) {
  const { pts, at } = line;
  const point = (s) => {
    let lo = 0, hi = at.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (at[m] <= s) lo = m;
      else hi = m;
    }
    const k = (s - at[lo]) / (at[hi] - at[lo] || 1);
    return [lo, pts[lo][0] + (pts[hi][0] - pts[lo][0]) * k, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * k];
  };
  const [i0, x0, y0] = point(from), [i1, x1, y1] = point(to);
  ctx.moveTo(x0, y0);
  for (let i = i0 + 1; i <= i1; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.lineTo(x1, y1);
}

export function drawVegas(ctx, v, info) {
  const { width: W, height: H } = ctx.canvas, unit = info.unit || 1;
  let lines;
  if (Number(v.source) === 1) {
    const list = info.masks || [], n = Math.round(Number(v.mask) || 0);
    lines = (n ? [list[n - 1]] : list).filter(Boolean).map((m) => measured(m.points, m.closed, false));
  } else {
    const k = TRACE / Math.max(W, H), w = Math.max(2, Math.round(W * k)), h = Math.max(2, Math.round(H * k));
    small = canvas(small, w, h);
    const x = small.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high';
    x.drawImage(ctx.canvas, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data, a = new Uint8Array(w * h);
    for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
    lines = traceAlpha(a, w, h).map((pts) => measured(pts.map(([px, py]) => [(px * W) / w, (py * H) / h]), true, true));
  }
  const out = canvas(scratch, W, H);
  scratch = out;
  const c = out.getContext('2d');
  c.strokeStyle = v.color || '#fff';
  c.lineJoin = 'round';
  c.lineCap = 'butt';
  const width = Math.max(0.1, Number(v.width) || 0) * unit, soft = 1 - clamp((v.hardness ?? 50) / 100);
  c.lineWidth = Math.max(0.3, width * (1 - soft * 0.4));
  const n = clamp(Math.round(v.segments || 1), 1, 100), len = clamp((v.length ?? 50) / 100);
  const turn = (Number(v.rotation) || 0) / 360 + (Number(v.speed) || 0) * info.time;
  const opacity = [v.startOpacity ?? 0, v.midOpacity ?? 0.7, v.endOpacity ?? 1].map((x) => clamp(Number(x) || 0));
  lines.forEach((line, li) => {
    if (!(line.total > 4 * unit)) return;
    const phase = turn + (v.random ? ((Math.sin((li + 1) * 91.7) * 4375.85) % 1 + 1) % 1 : 0);
    for (let s = 0; s < n; s++) {
      const a = (((s / n + phase) % 1) + 1) % 1, run = len / n;
      const parts = Math.max(3, Math.min(24, Math.ceil((run * line.total) / (6 * unit))));
      for (let i = 0; i < parts; i++) {
        const k = (i + 0.5) / parts, op = k < 0.5 ? opacity[0] + (opacity[1] - opacity[0]) * k * 2 : opacity[1] + (opacity[2] - opacity[1]) * (k * 2 - 1);
        if (op <= 0.003) continue;
        const from = (a + (run * i) / parts) * line.total, to = from + (run * line.total) / parts + (i < parts - 1 ? 0.35 : 0);
        c.globalAlpha = op;
        c.beginPath();
        // round the end of the line and on from its start
        if (from < line.total) piece(c, line, from, Math.min(line.total, to));
        if (to > line.total) piece(c, line, Math.max(0, from - line.total), Math.min(line.total, to - line.total));
        c.stroke();
      }
    }
  });
  c.globalAlpha = 1;
  const mode = Number(v.blend) || 0;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (mode === 1 && !info.adjustment) ctx.clearRect(0, 0, W, H);
  ctx.globalCompositeOperation = mode === 2 ? 'destination-over' : mode === 3 ? 'destination-in' : 'source-over';
  if (soft > 0.02 && mode !== 3) {
    // the soft edge: the line's own shadow, drawn off to the side
    ctx.shadowColor = v.color || '#fff';
    ctx.shadowBlur = width * soft * 1.6;
    ctx.shadowOffsetX = W * 2;
    ctx.drawImage(out, -W * 2, 0);
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = ctx.shadowOffsetX = 0;
    ctx.globalAlpha = 1 - soft * 0.5;
  }
  ctx.drawImage(out, 0, 0);
  ctx.restore();
}
