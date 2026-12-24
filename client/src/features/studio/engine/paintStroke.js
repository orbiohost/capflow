/*
 * Paint strokes made of dabs, for brushes that are soft (hardness), flat (roundness, angle), light
 * (flow) or follow a pen's pressure. A plain round hard brush is still one line (compositor.js).
 *
 * stroke: { hardness, roundness, flow: 0..1 (missing = 1), angle: degrees, press: 'size' | 'flow' | 'both',
 *           points: [x, y, pressure?] in the layer's -0.5..0.5 box, size: share of the layer's width }
 */
import { paintColor } from './paint';

export const PAINT_BLENDS = [
  ['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['soft-light', 'Soft Light'], ['hard-light', 'Hard Light'],
  ['darken', 'Darken'], ['lighten', 'Lighten'], ['color-dodge', 'Colour Dodge'], ['color-burn', 'Colour Burn'], ['difference', 'Difference'], ['hue', 'Hue'], ['color', 'Colour'], ['luminosity', 'Brightness'],
];
const BLENDS = new Set(PAINT_BLENDS.map(([v]) => v));
export const strokeBlend = (s) => (BLENDS.has(s.blend) ? s.blend : 'source-over');

const one = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1);
export const hasDabs = (s) => one(s.hardness) < 1 || one(s.roundness) < 1 || one(s.flow) < 1 || !!s.press;

const TIP = 128;
const tips = new Map(); // colour + hardness -> canvas
function tip(color, hard) {
  const key = `${color}/${hard.toFixed(2)}`;
  let c = tips.get(key);
  if (c) return c;
  if (tips.size > 60) tips.clear();
  c = document.createElement('canvas');
  c.width = c.height = TIP;
  const x = c.getContext('2d'), r = TIP / 2;
  const g = x.createRadialGradient(r, r, 0, r, r, r - 1);
  g.addColorStop(0, '#000');
  for (let i = 0; i <= 8; i++) {
    const k = i / 8, from = Math.min(0.96, hard);
    g.addColorStop(from + (1 - from) * k, `rgba(0,0,0,${0.5 + 0.5 * Math.cos(Math.PI * k)})`);
  }
  x.fillStyle = g;
  x.fillRect(0, 0, TIP, TIP);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = color;
  x.fillRect(0, 0, TIP, TIP);
  tips.set(key, c);
  return c;
}

/** Where the dabs of a stroke go: [{ x, y, r, a }] in px, for a layer box w x h. */
export function dabsOf(s, w, h, reveal = 1) {
  const pts = s.points.map(([x, y, p]) => [x * w, y * h, p ?? 1]);
  const size = Math.max(0.5, s.size * w), flat = Math.max(0.05, one(s.roundness));
  const byFlow = s.press === 'flow' || s.press === 'both', bySize = s.press === 'size' || s.press === 'both';
  const flow = one(s.flow);
  const dab = (x, y, p) => ({ x, y, r: Math.max(0.25, (size / 2) * (bySize ? Math.max(0.03, p) : 1)), a: flow * (byFlow ? p : 1) });
  let total = 0;
  const len = pts.map((p, i) => (total += i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0));
  const stop = total * reveal, out = [dab(...pts[0])];
  let at = 0, i = 1;
  while (out.length < 20000) {
    at += Math.max(0.4, out[out.length - 1].r * 2 * 0.12 * Math.max(0.12, flat));
    if (at > stop) break;
    while (i < pts.length - 1 && len[i] < at) i++;
    const a = pts[i - 1], b = pts[i], k = (at - len[i - 1]) / (len[i] - len[i - 1] || 1);
    out.push(dab(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k));
  }
  return out;
}

const done = new WeakMap(); // stroke -> { key, canvas, x, y, scale }: a finished stroke is drawn once

/** The stroke as a picture: { canvas, x, y, w, h } in the layer's px, or null when it is empty. */
export function strokePicture(s, w, h, scale, reveal, color = paintColor(s.color, '#ffffff')) {
  const k = Math.max(0.05, Math.min(4, scale));
  const key = reveal >= 1 ? `${Math.round(w)}/${Math.round(h)}/${k.toFixed(3)}/${color}` : null;
  const hit = key && done.get(s);
  if (hit?.key === key) return hit.pic;
  const dabs = dabsOf(s, w, h, reveal);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const d of dabs) {
    x0 = Math.min(x0, d.x - d.r);
    y0 = Math.min(y0, d.y - d.r);
    x1 = Math.max(x1, d.x + d.r);
    y1 = Math.max(y1, d.y + d.r);
  }
  // never further than the layer's own surroundings
  x0 = Math.max(x0, -w * 1.5);
  y0 = Math.max(y0, -h * 1.5);
  x1 = Math.min(x1, w * 1.5);
  y1 = Math.min(y1, h * 1.5);
  if (!(x1 > x0) || !(y1 > y0)) return null;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil((x1 - x0) * k) + 2);
  canvas.height = Math.max(1, Math.ceil((y1 - y0) * k) + 2);
  const c = canvas.getContext('2d');
  const t = tip(color, one(s.hardness)), flat = Math.max(0.05, one(s.roundness)), turn = ((s.angle || 0) * Math.PI) / 180;
  const co = Math.cos(turn) * k, si = Math.sin(turn) * k;
  for (const d of dabs) {
    c.setTransform(co, si, -si * flat, co * flat, (d.x - x0) * k + 1, (d.y - y0) * k + 1);
    c.globalAlpha = d.a;
    c.drawImage(t, -d.r, -d.r, d.r * 2, d.r * 2);
  }
  const pic = { canvas, x: x0 - 1 / k, y: y0 - 1 / k, w: canvas.width / k, h: canvas.height / k };
  if (key) done.set(s, { key, pic });
  return pic;
}
