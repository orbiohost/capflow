/*
 * Advanced Lightning: a bolt with branches between two points, drawn with the 2D canvas. Every
 * bend comes from the seed and the state, never from the frame before, so any frame can be drawn
 * on its own and looks the same in the export.
 */
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const hash = (a, b) => {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** -1..1 for bend `i`, changing smoothly with the state. */
const bend = (i, state) => {
  const s = Math.floor(state), f = state - s, k = f * f * (3 - 2 * f);
  return (hash(i, s) * (1 - k) + hash(i, s + 1) * k) * 2 - 1;
};

/** The bolts of these settings: [{ pts: [[x, y]], width, alpha }], in project px. */
export function lightningBolts(v, time) {
  const state = (Number(v.evolution) || 0) + Math.floor(time * Math.max(0, Number(v.speed) || 0) + 1e-6) * 7;
  const seed = Math.round(Number(v.seed) || 0) * 7919, turb = Math.max(0, Number(v.turbulence) || 0), detail = clamp(Math.round(v.detail || 7), 2, 10);
  const kind = Number(v.kind) || 0, fork = clamp((Number(v.forking) || 0) / 100 * (kind === 3 ? 2.5 : 1)), decay = Math.max(0, Number(v.decay) || 0);
  const out = [];
  const bolt = (a, b, id, width, alpha, level) => {
    const steps = Math.max(1, detail - level);
    let pts = [a, b];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 2 || out.length > 160) return;
    let amp = len * 0.17 * turb, n = 0;
    for (let s = 0; s < steps && len / 2 ** s > 3; s++, amp *= 0.52) {
      const next = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i - 1], q = pts[i], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1;
        const o = bend(id * 4099 + n++, state) * amp;
        next.push([(p[0] + q[0]) / 2 - (dy / l) * o, (p[1] + q[1]) / 2 + (dx / l) * o], q);
      }
      pts = next;
    }
    out.push({ pts, width, alpha, fade: decay });
    if (level >= 3 || fork <= 0) return;
    const spots = Math.min(12, pts.length - 2), base = Math.atan2(b[1] - a[1], b[0] - a[0]);
    for (let i = 0; i < spots; i++) {
      const key = id * 131 + i * 17 + 5;
      if (hash(key, 11 + Math.floor(state)) > fork * 0.75) continue;
      const at = Math.round(((i + 0.6) / (spots + 0.4)) * (pts.length - 1)), left = 1 - at / (pts.length - 1);
      const side = hash(key, 23) < 0.5 ? -1 : 1, ang = base + side * (0.3 + hash(key, 31) * 0.7), l = len * (0.15 + 0.45 * hash(key, 41)) * (0.35 + left * 0.65);
      const p = pts[at];
      bolt(p, [p[0] + Math.cos(ang) * l, p[1] + Math.sin(ang) * l], (id * 13 + i + 1) % 1000003, width * 0.6, alpha * 0.75, level + 1);
    }
  };
  const O = [Number(v.originX) || 0, Number(v.originY) || 0], T = [Number(v.targetX) || 0, Number(v.targetY) || 0];
  const L = Math.hypot(T[0] - O[0], T[1] - O[1]);
  if (kind === 0) {
    const k = 0.45 + 0.5 * (bend(seed + 1, state) * 0.5 + 0.5);
    bolt(O, [O[0] + (T[0] - O[0]) * k, O[1] + (T[1] - O[1]) * k], seed + 2, 1, 1, 0);
  } else if (kind === 2) {
    bolt(O, T, seed + 2, 1, 1, 0);
    bolt(T, O, seed + 3, 0.8, 0.85, 0);
  } else if (kind === 4) {
    for (let i = 0; i < 9; i++) {
      const a = ((i + hash(seed + i, 3) * 0.8) / 9) * Math.PI * 2, l = L * (0.45 + 0.55 * (bend(seed + i, state) * 0.5 + 0.5));
      bolt(O, [O[0] + Math.cos(a) * l, O[1] + Math.sin(a) * l], seed + 10 + i, 0.8, 1, 1);
    }
  } else if (kind === 5) {
    for (let i = 0; i < 3; i++) bolt(O, [O[0] + bend(seed + i, state) * L * 0.25, O[1] + (T[1] >= O[1] ? 1 : -1) * L * (0.6 + 0.4 * hash(seed + i, 5))], seed + 20 + i, 1 - i * 0.2, 1, 0);
  } else bolt(O, T, seed + 2, 1, 1, 0);
  return out;
}

export function drawLightning(ctx, v, info) {
  const { width: W, height: H } = ctx.canvas, unit = info.unit || 1;
  if (!v.over && !info.adjustment) ctx.clearRect(0, 0, W, H);
  const bolts = lightningBolts(v, info.time);
  const core = Math.max(0, Number(v.coreWidth) || 0), glow = Math.max(0, Number(v.glowRadius) || 0) * unit;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.lineCap = ctx.lineJoin = 'round';
  // a bolt thins and fades towards its end: a few pieces, each one line
  const stroke = (c, wide, alpha, dx = 0) => {
    for (const b of bolts) {
      const pieces = b.fade > 0 ? 6 : 1, per = (b.pts.length - 1) / pieces;
      for (let k = 0; k < pieces; k++) {
        const from = Math.floor(k * per), to = Math.min(b.pts.length - 1, Math.floor((k + 1) * per));
        if (to <= from) continue;
        const left = 1 - ((k + 0.5) / pieces) * Math.min(1, b.fade);
        c.globalAlpha = clamp(alpha * b.alpha * left);
        c.lineWidth = Math.max(0.3, (wide * b.width * (0.4 + 0.6 * left)) * unit);
        c.beginPath();
        for (let i = from; i <= to; i++) c[i === from ? 'moveTo' : 'lineTo'](b.pts[i][0] * unit + dx, b.pts[i][1] * unit);
        c.stroke();
      }
    }
  };
  const glowAlpha = clamp((Number(v.glowOpacity) || 0) / 100);
  if (glow > 0.5 && glowAlpha > 0) {
    // only the shadow of the bolts lands on the picture: the bolts themselves are drawn off to the side
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = '#000';
    ctx.shadowColor = v.glowColor || '#5b7cff';
    ctx.shadowOffsetX = W * 2;
    for (const [blur, wide, a] of [[glow, core * 2 + (glow / unit) * 0.18, glowAlpha], [glow * 0.3, core * 2 + (glow / unit) * 0.05, glowAlpha * 0.8]]) {
      ctx.shadowBlur = blur;
      stroke(ctx, wide, a, -W * 2);
    }
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = ctx.shadowOffsetX = 0;
  }
  if (core > 0) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = v.coreColor || '#fff';
    stroke(ctx, core * 2, clamp((Number(v.coreOpacity) || 0) / 100));
  }
  ctx.restore();
}
