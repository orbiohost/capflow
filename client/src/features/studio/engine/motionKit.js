/* Small drawing helpers shared by the motion graphics (motion.js) and the map (mapMotion.js). */
import { roundRect } from './draw';

// ---- maths ---------------------------------------------------------------------------------

export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a, b, k) => a + (b - a) * k;
/** Progress 0..1 of `t` through the window [a, b]. */
export const win = (t, a, b) => clamp01((t - a) / Math.max(1e-6, b - a));
export const eo3 = (k) => 1 - Math.pow(1 - k, 3);
export const eio = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
export const backOut = (k, s = 1.70158) => 1 + (s + 1) * Math.pow(k - 1, 3) + s * Math.pow(k - 1, 2);
export const elasticOut = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : Math.pow(2, -10 * k) * Math.sin((k * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1);

export const font = (p, weight, px, fallback = 'Montserrat') => `${p.italic ? 'italic ' : ''}${weight} ${Math.max(1, px)}px "${p.font || fallback}", "Segoe UI Emoji", sans-serif`;

export function pill(ctx, x, y, w, h, r, fill) {
  ctx.beginPath();
  roundRect(ctx, x, y, w, h, Math.min(r, h / 2, w / 2));
  ctx.fillStyle = fill;
  ctx.fill();
}

export function shadow(ctx, u, blur = 24, color = 'rgba(0,0,0,0.35)', dy = 8) {
  ctx.shadowColor = color;
  ctx.shadowBlur = blur * u;
  ctx.shadowOffsetY = dy * u;
}
export function noShadow(ctx) {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
}

/** Text centred at (x, y); returns its width. */
export function label(ctx, text, x, y, f, color, align = 'center') {
  ctx.font = f;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  return ctx.measureText(text).width;
}

/** A polyline drawn up to `k` (0..1) of its length. pts = [x0, y0, x1, y1, …]. */
export function partialLine(ctx, pts, k) {
  const n = pts.length / 2;
  if (n < 2 || k <= 0) return null;
  let total = 0;
  const segs = new Float32Array(n - 1);
  for (let i = 0; i < n - 1; i++) total += segs[i] = Math.hypot(pts[i * 2 + 2] - pts[i * 2], pts[i * 2 + 3] - pts[i * 2 + 1]);
  let left = total * clamp01(k);
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  let hx = pts[0], hy = pts[1], ang = 0;
  for (let i = 0; i < n - 1; i++) {
    const x0 = pts[i * 2], y0 = pts[i * 2 + 1], x1 = pts[i * 2 + 2], y1 = pts[i * 2 + 3];
    ang = Math.atan2(y1 - y0, x1 - x0);
    if (left >= segs[i]) {
      ctx.lineTo(x1, y1);
      left -= segs[i];
      hx = x1;
      hy = y1;
      continue;
    }
    const f = segs[i] ? left / segs[i] : 0;
    hx = x0 + (x1 - x0) * f;
    hy = y0 + (y1 - y0) * f;
    ctx.lineTo(hx, hy);
    break;
  }
  return { x: hx, y: hy, ang };
}

/** Map pin (teardrop) with its tip at (0, 0), `s` tall. */
export function drawPin(ctx, s, color, dot = '#ffffff') {
  const r = s * 0.36;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-r * 0.35, -s * 0.3, -r, -s * 0.48, -r, -s + r);
  ctx.arc(0, -s + r, r, Math.PI, 0);
  ctx.bezierCurveTo(r, -s * 0.48, r * 0.35, -s * 0.3, 0, 0);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, -s + r, r * 0.42, 0, Math.PI * 2);
  ctx.fillStyle = dot;
  ctx.fill();
}

