/*
 * Motion graphics for product and SaaS videos: device frames, a mouse cursor, a field that types,
 * charts, tables and number cards. Same contract as the graphics in motion.js, which lists them.
 */
import { DEVICES, mockupLayout } from '@framity/shared/studio/mockups';
import { roundRect } from './draw';
import { backOut, clamp01, eio, eo3, font, label, noShadow, partialLine, pill, shadow, win } from './motionKit';

const split = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
const rows = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
const numbers = (s) => split(s).map(Number).filter(Number.isFinite);
const path = (ctx, x, y, w, h, r) => {
  ctx.beginPath();
  if (Array.isArray(r) && ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else roundRect(ctx, x, y, w, h, Math.min(Array.isArray(r) ? r[0] : r, w / 2, h / 2));
};
const alpha = (hex, a) => {
  const m = /^#([0-9a-f]{6})/i.exec(hex || '');
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};
/** 12500 -> "12,500"; as many decimals as the value it counts to. */
const show = (v, like) => {
  const d = Math.min(3, (String(like).split('.')[1] || '').length);
  return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
};
const PALETTE = '#6366f1, #22c55e, #f59e0b, #ec4899, #06b6d4, #a855f7';

// ---- device frames -----------------------------------------------------------------------------

const THEMES = {
  light: { bar: '#f1f3f5', line: 'rgba(0,0,0,0.08)', field: '#ffffff', ink: '#6b7280', body: '#d9dce1', edge: '#f5f6f8', dark: '#111318' },
  dark: { bar: '#1f2229', line: 'rgba(255,255,255,0.08)', field: '#2b2f38', ink: '#9aa3b2', body: '#2a2d34', edge: '#4a4e57', dark: '#08090c' },
};

function drawDevice(ctx, p, T, D, u) {
  const l = mockupLayout(p.device, (p.size || 1) * u), c = THEMES[p.theme] || THEMES.light;
  const { body: b, screen: s } = l, k = (p.size || 1) * u;
  const box = { w: l.w, h: l.h };
  const bx = b.x - b.w / 2, by = b.y - b.h / 2, sx = s.x - s.w / 2, sy = s.y - s.h / 2;
  if (p.part === 'front') {
    if (p.glare) {
      ctx.save();
      path(ctx, sx, sy, s.w, s.h, s.r);
      ctx.clip();
      const g = ctx.createLinearGradient(sx, sy, sx + s.w * 0.75, sy + s.h);
      g.addColorStop(0, 'rgba(255,255,255,0.22)');
      g.addColorStop(0.42, 'rgba(255,255,255,0.06)');
      g.addColorStop(0.425, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(sx, sy, s.w, s.h);
      ctx.restore();
    }
    if (p.device === 'phone') {
      pill(ctx, -58 * k, sy + 16 * k, 116 * k, 33 * k, 17 * k, '#000');
      pill(ctx, -66 * k, sy + s.h - 14 * k, 132 * k, 5 * k, 3 * k, 'rgba(127,127,127,0.75)');
    }
    return box;
  }
  shadow(ctx, k, 46, 'rgba(0,0,0,0.38)', 20);
  const flat = p.device === 'browser' || p.device === 'window';
  path(ctx, bx, by, b.w, b.h, b.r);
  ctx.fillStyle = flat ? c.bar : p.device === 'laptop' || p.device === 'desktop' ? '#0d0e11' : c.dark;
  ctx.fill();
  if (l.base) {
    const y = by + b.h, w = l.w;
    path(ctx, -w / 2, y, w, l.base, [4 * k, 4 * k, 26 * k, 26 * k]);
    ctx.fillStyle = c.body;
    ctx.fill();
    noShadow(ctx);
    path(ctx, -w / 2, y, w, 5 * k, 2 * k);
    ctx.fillStyle = c.edge;
    ctx.fill();
    path(ctx, -95 * k, y, 190 * k, 12 * k, [0, 0, 10 * k, 10 * k]);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fill();
  }
  if (l.stand) {
    noShadow(ctx);
    const y = by + b.h;
    ctx.fillStyle = c.body;
    ctx.beginPath();
    ctx.moveTo(-95 * k, y);
    ctx.lineTo(95 * k, y);
    ctx.lineTo(115 * k, y + l.stand - 14 * k);
    ctx.lineTo(-115 * k, y + l.stand - 14 * k);
    ctx.fill();
    pill(ctx, -190 * k, y + l.stand - 16 * k, 380 * k, 16 * k, 8 * k, c.edge);
  }
  noShadow(ctx);
  if (!flat) {
    // the rim of the body
    path(ctx, bx + 1.5 * k, by + 1.5 * k, b.w - 3 * k, b.h - 3 * k, b.r);
    ctx.lineWidth = 3 * k;
    ctx.strokeStyle = p.theme === 'dark' ? '#4a4e57' : '#aeb3bc';
    ctx.stroke();
  }
  path(ctx, sx, sy, s.w, s.h, s.r);
  ctx.fillStyle = p.theme === 'dark' ? '#0f1115' : '#ffffff';
  ctx.fill();
  if (p.device === 'browser') {
    const cy = by + l.top / 2;
    ['#ff5f57', '#febc2e', '#28c840'].forEach((col, i) => {
      ctx.beginPath();
      ctx.arc(bx + (30 + i * 26) * k, cy, 8 * k, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
    });
    const fw = Math.min(b.w * 0.5, 620 * k);
    pill(ctx, -fw / 2, cy - 17 * k, fw, 34 * k, 10 * k, c.field);
    // the padlock
    const tw = label(ctx, p.url || '', 10 * k, cy + 1 * k, font(p, 500, 18 * k, 'Inter'), c.ink);
    const lx = 10 * k - tw / 2 - 18 * k;
    ctx.fillStyle = ctx.strokeStyle = c.ink;
    ctx.fillRect(lx - 5 * k, cy - 1 * k, 10 * k, 8 * k);
    ctx.lineWidth = 2 * k;
    ctx.beginPath();
    ctx.arc(lx, cy - 2 * k, 3.4 * k, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = c.line;
    ctx.fillRect(bx, by + l.top - 1.5 * k, b.w, 1.5 * k);
  }
  return box;
}

// ---- cursor ------------------------------------------------------------------------------------

const ARROW = [[0, 0], [0, 40], [9.6, 31.5], [16.2, 46.4], [23, 43.4], [16.6, 28.8], [29, 28.2]];
/** Drawn with its tip on (0, 0), so the layer's position is where it points. */
function drawCursor(ctx, p, T, D, u) {
  const k = (p.size / 48) * u;
  const clicks = numbers(p.clicks);
  let press = 0;
  for (const c of clicks) {
    press = Math.max(press, 1 - Math.abs(clamp01((T - c + 0.12) / 0.3) * 2 - 1));
    const r = win(T, c, c + 0.55);
    if (!p.ripple || r <= 0 || r >= 1) continue;
    ctx.beginPath();
    ctx.arc(0, 0, (14 + 62 * eo3(r)) * k, 0, Math.PI * 2);
    ctx.fillStyle = alpha(p.rippleColor, 0.28 * (1 - r));
    ctx.fill();
    ctx.lineWidth = 4 * k * (1 - r);
    ctx.strokeStyle = alpha(p.rippleColor, 0.9 * (1 - r));
    ctx.stroke();
  }
  ctx.save();
  const z = 1 - 0.18 * press;
  ctx.scale(z * k, z * k);
  ctx.lineJoin = 'round';
  shadow(ctx, k, 7, 'rgba(0,0,0,0.4)', 3);
  if (p.style === 'touch') {
    ctx.beginPath();
    ctx.arc(0, 0, 25, 0, Math.PI * 2);
    ctx.fillStyle = alpha(p.color, 0.35 + 0.35 * press);
    ctx.fill();
    noShadow(ctx);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.stroke();
  } else if (p.style === 'hand') {
    // a pointing hand, the fingertip on (0, 0)
    ctx.beginPath();
    ctx.moveTo(-5, 3);
    ctx.quadraticCurveTo(-5, -3, 0, -3);
    ctx.quadraticCurveTo(5, -3, 5, 3);
    ctx.lineTo(5, 19);
    ctx.quadraticCurveTo(14, 15, 15, 22);
    ctx.quadraticCurveTo(23, 18, 24, 25);
    ctx.quadraticCurveTo(31, 22, 31, 30);
    ctx.lineTo(31, 40);
    ctx.quadraticCurveTo(31, 52, 20, 54);
    ctx.lineTo(8, 54);
    ctx.quadraticCurveTo(2, 53, -2, 46);
    ctx.lineTo(-13, 31);
    ctx.quadraticCurveTo(-13, 23, -5, 29);
    ctx.closePath();
    ctx.fillStyle = p.color;
    ctx.fill();
    noShadow(ctx);
    ctx.lineWidth = 3;
    ctx.strokeStyle = p.outline;
    ctx.stroke();
  } else {
    ctx.beginPath();
    ARROW.forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.closePath();
    ctx.fillStyle = p.color;
    ctx.fill();
    noShadow(ctx);
    ctx.lineWidth = 3;
    ctx.strokeStyle = p.outline;
    ctx.stroke();
  }
  ctx.restore();
  if (p.tag) {
    // a teammate's name, as in design and document apps
    ctx.font = font(p, 700, 22 * k, 'Inter');
    const w = ctx.measureText(p.tag).width + 26 * k;
    pill(ctx, 24 * k, 44 * k, w, 38 * k, 12 * k, p.color);
    label(ctx, p.tag, 24 * k + w / 2, 64 * k, font(p, 700, 22 * k, 'Inter'), p.outline);
  }
  return { w: 110 * k, h: 110 * k };
}

// ---- a field that types ------------------------------------------------------------------------

function drawTyping(ctx, p, T, D, u) {
  const w = p.width * u, h = 104 * u, k = backOut(win(T, 0, 0.45), 1.1);
  ctx.save();
  ctx.scale(k || 1e-4, k || 1e-4);
  shadow(ctx, u, 34, 'rgba(0,0,0,0.28)', 14);
  pill(ctx, -w / 2, -h / 2, w, h, p.radius * u, p.background);
  noShadow(ctx);
  const all = [...String(p.text || '')], from = 0.6, n = Math.floor(Math.max(0, T - from) * p.speed);
  const done = n >= all.length, typed = all.slice(0, n).join('');
  let x = -w / 2 + 36 * u;
  if (p.icon === 'search') {
    ctx.lineWidth = 4 * u;
    ctx.strokeStyle = alpha(p.color, 0.5);
    ctx.beginPath();
    ctx.arc(x + 12 * u, -3 * u, 12 * u, 0, Math.PI * 2);
    ctx.moveTo(x + 21 * u, 6 * u);
    ctx.lineTo(x + 31 * u, 16 * u);
    ctx.stroke();
    x += 50 * u;
  } else if (p.icon === 'spark') {
    ctx.fillStyle = p.accent;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = (i % 2 ? 6 : 19) * u, a = (i * Math.PI) / 4 - Math.PI / 2;
      ctx.lineTo(x + 16 * u + Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.fill();
    x += 52 * u;
  }
  const f = font(p, 500, 36 * u, 'Inter');
  ctx.font = f;
  let bw = 0;
  if (p.button) {
    ctx.font = font(p, 700, 30 * u, 'Inter');
    bw = ctx.measureText(p.button).width + 60 * u;
    // pressed once everything is typed
    const at = from + all.length / p.speed + 0.35, press = 1 - 0.08 * Math.sin(Math.PI * win(T, at, at + 0.25));
    ctx.save();
    ctx.translate(w / 2 - 16 * u - bw / 2, 0);
    ctx.scale(press, press);
    pill(ctx, -bw / 2, -h / 2 + 16 * u, bw, h - 32 * u, Math.max(8, p.radius - 14) * u, p.accent);
    label(ctx, p.button, 0, 2 * u, font(p, 700, 30 * u, 'Inter'), '#ffffff');
    ctx.restore();
  }
  // the end of long text stays in sight
  const room = w / 2 - 36 * u - (bw ? bw + 10 * u : 0) - x;
  ctx.font = f;
  const tw = ctx.measureText(typed).width, off = Math.max(0, tw - room);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - 2 * u, -h / 2, room + 8 * u, h);
  ctx.clip();
  if (typed) label(ctx, typed, x - off, 2 * u, f, p.color, 'left');
  else label(ctx, p.placeholder || '', x, 2 * u, f, alpha(p.color, 0.4), 'left');
  if (!done || T % 1 < 0.5) {
    ctx.fillStyle = p.accent;
    ctx.fillRect(x + tw - off + 3 * u, -22 * u, 3.5 * u, 44 * u);
  }
  ctx.restore();
  ctx.restore();
  return { w, h };
}

// ---- charts ------------------------------------------------------------------------------------

const heading = (ctx, p, T, u, x, y) => {
  if (!p.title) return;
  ctx.save();
  ctx.globalAlpha *= eo3(win(T, 0, 0.4));
  label(ctx, p.title, x, y, font(p, 800, 46 * u), p.textColor, 'left');
  ctx.restore();
};
/** A round top for an axis: 87 -> 100. */
const roundUp = (v) => {
  const e = 10 ** Math.floor(Math.log10(v || 1)), m = v / e;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * e;
};
/** A smooth line through the points that never swings past them, as [x0, y0, x1, y1, …]. */
function curve(pts, smooth) {
  if (!smooth || pts.length < 3) return pts.flat();
  const n = pts.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0] || 1));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  const out = [];
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], h = x1 - x0;
    for (let s = 0; s < 16; s++) {
      const t = s / 16, t2 = t * t, t3 = t2 * t;
      out.push(x0 + h * t, (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * y1 + (t3 - t2) * h * m[i + 1]);
    }
  }
  out.push(...pts[n - 1]);
  return out;
}

function drawLineChart(ctx, p, T, D, u) {
  const W = (p.width || 860) * u, H = 400 * u, left = -W / 2, top = -190 * u, base = top + H;
  const series = rows(p.values).map(numbers).filter((s) => s.length);
  const cols = split(p.colors), names = split(p.legend), labs = split(p.labels);
  const max = roundUp(Math.max(1e-6, ...series.flat())), low = Math.min(0, ...series.flat()), min = low < 0 ? -roundUp(-low) : 0;
  const y = (v) => base - ((v - min) / (max - min)) * H;
  heading(ctx, p, T, u, left, top - 74 * u);
  if (p.grid) {
    for (let i = 0; i <= 4; i++) {
      const v = min + ((max - min) * i) / 4, yy = y(v);
      ctx.fillStyle = alpha(p.textColor, 0.14);
      ctx.fillRect(left, yy, W * eo3(win(T, i * 0.05, 0.5 + i * 0.05)), 2 * u);
      ctx.save();
      ctx.globalAlpha *= win(T, 0.2, 0.5);
      label(ctx, `${v < 0 ? '-' : ''}${p.prefix || ''}${show(Math.abs(v), max < 5 ? '0.0' : '0')}${p.suffix || ''}`, left - 16 * u, yy, font(p, 500, 22 * u), alpha(p.textColor, 0.65), 'right');
      ctx.restore();
    }
  }
  const n = Math.max(2, ...series.map((s) => s.length)), x = (i) => left + (W * i) / (n - 1);
  labs.slice(0, n).forEach((t, i) => {
    ctx.save();
    ctx.globalAlpha *= win(T, 0.2 + i * 0.06, 0.6 + i * 0.06);
    label(ctx, t, x(i), base + 34 * u, font(p, 500, 24 * u), alpha(p.textColor, 0.75));
    ctx.restore();
  });
  const k = eio(win(T, 0.35, 0.35 + p.speed));
  series.forEach((s, si) => {
    const col = cols[si % Math.max(1, cols.length)] || '#6366f1';
    const line = curve(s.map((v, i) => [x(i), y(v)]), p.smooth);
    if (p.fill) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top - 40 * u, (x(s.length - 1) - left) * k, H + 40 * u);
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(line[0], base);
      for (let i = 0; i < line.length; i += 2) ctx.lineTo(line[i], line[i + 1]);
      ctx.lineTo(line[line.length - 2], base);
      const g = ctx.createLinearGradient(0, top, 0, base);
      g.addColorStop(0, alpha(col, 0.45));
      g.addColorStop(1, alpha(col, 0));
      ctx.fillStyle = g;
      ctx.fill();
      ctx.restore();
    }
    ctx.lineWidth = p.thickness * u;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = col;
    const head = partialLine(ctx, line, k);
    if (head) ctx.stroke();
    if (p.points) s.forEach((v, i) => {
      const pop = backOut(clamp01((k * (n - 1) - i) * 3));
      if (k <= 0 || pop <= 0) return;
      ctx.beginPath();
      ctx.arc(x(i), y(v), Math.max(0, p.thickness * 1.5 * u * pop), 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = p.thickness * 0.7 * u;
      ctx.stroke();
    });
    if (p.showLast && head) {
      // the value travels with the end of the line
      const at = clamp01((head.x - left) / W) * (n - 1), i = Math.min(s.length - 2, Math.floor(at)), v = s.length < 2 ? s[0] : s[i] + (s[i + 1] - s[i]) * (at - i);
      const t = `${p.prefix || ''}${show(v, s[s.length - 1])}${p.suffix || ''}`;
      ctx.font = font(p, 800, 30 * u);
      const w = ctx.measureText(t).width + 30 * u;
      pill(ctx, head.x - w / 2, head.y - 74 * u, w, 48 * u, 14 * u, col);
      label(ctx, t, head.x, head.y - 49 * u, font(p, 800, 30 * u), '#ffffff');
    }
  });
  let lx = left;
  names.slice(0, series.length).forEach((t, i) => {
    pill(ctx, lx, base + 72 * u, 20 * u, 20 * u, 6 * u, cols[i % Math.max(1, cols.length)] || '#6366f1');
    lx += 30 * u + label(ctx, t, lx + 30 * u, base + 83 * u, font(p, 600, 24 * u), p.textColor, 'left') + 34 * u;
  });
  return { w: W + 180 * u, h: 640 * u };
}

function drawPie(ctx, p, T, D, u) {
  const vals = numbers(p.values).map((v) => Math.max(0, v)), names = split(p.labels), cols = split(p.colors);
  const total = vals.reduce((a, b) => a + b, 0) || 1;
  const R = 210 * u, cx = p.legend ? -210 * u : 0, k = eio(win(T, 0.15, 0.15 + p.speed));
  const w = (p.legend ? 900 : 480) * u;
  if (p.title) heading(ctx, p, T, u, -w / 2 + 30 * u, -280 * u);
  let a = -Math.PI / 2;
  const inner = R * clamp01(p.hole);
  vals.forEach((v, i) => {
    const full = (v / total) * Math.PI * 2, end = -Math.PI / 2 + Math.PI * 2 * k;
    const b = Math.min(a + full, end);
    if (b > a) {
      const gap = vals.length > 1 ? Math.min(full / 4, (p.gap * u) / R / 2) : 0;
      ctx.beginPath();
      ctx.arc(cx, 0, R, a + gap, Math.max(a + gap, b - gap));
      if (inner > 1) ctx.arc(cx, 0, inner, Math.max(a + gap, b - gap), a + gap, true);
      else ctx.lineTo(cx, 0);
      ctx.closePath();
      ctx.fillStyle = cols[i % Math.max(1, cols.length)] || '#6366f1';
      ctx.fill();
    }
    a += full;
  });
  if (p.center && inner > 30 * u) {
    // "68%" counts up, words just fade in
    const m = /^([^\d-]*)(-?[\d.,]+)(.*)$/.exec(p.center), num = m && Number(m[2].replace(/,/g, ''));
    const t = m && Number.isFinite(num) ? `${m[1]}${show(num * k, m[2].replace(/,/g, ''))}${m[3]}` : p.center;
    ctx.save();
    ctx.globalAlpha *= win(T, 0.1, 0.5);
    ctx.font = font(p, 800, 100);
    const px = Math.min(76 * u, (inner * 1.5 * 100) / Math.max(1, ctx.measureText(p.center).width));
    label(ctx, t, cx, (p.centerLabel ? -12 : 4) * u, font(p, 800, px), p.textColor);
    if (p.centerLabel) label(ctx, p.centerLabel, cx, 38 * u, font(p, 500, 26 * u), alpha(p.textColor, 0.7));
    ctx.restore();
  }
  if (p.legend) {
    const step = Math.min(72 * u, (400 * u) / Math.max(1, vals.length)), y0 = (-step * (vals.length - 1)) / 2;
    vals.forEach((v, i) => {
      const e = eo3(win(T, 0.4 + i * 0.12, 0.9 + i * 0.12));
      ctx.save();
      ctx.globalAlpha *= e;
      const x = 70 * u + (1 - e) * 30 * u, y = y0 + i * step;
      pill(ctx, x, y - 12 * u, 24 * u, 24 * u, 7 * u, cols[i % Math.max(1, cols.length)] || '#6366f1');
      label(ctx, names[i] || `Part ${i + 1}`, x + 40 * u, y, font(p, 600, 30 * u), p.textColor, 'left');
      label(ctx, `${Math.round((v / total) * 100)}%`, w / 2 - 10 * u, y, font(p, 800, 30 * u), p.textColor, 'right');
      ctx.restore();
    });
  }
  return { w, h: (p.title ? 640 : 480) * u };
}

function drawTable(ctx, p, T, D, u) {
  const data = rows(p.rows).map((r) => r.split('|').map((x) => x.trim()));
  const n = Math.max(1, ...data.map((r) => r.length)), rh = 74 * u, w = p.width * u, h = rh * data.length;
  const k = eo3(win(T, 0, 0.5)), first = w * (n > 1 ? Math.max(0.3, 1 / n) : 1), rest = n > 1 ? (w - first) / (n - 1) : 0;
  ctx.globalAlpha *= k;
  ctx.translate(0, (1 - k) * 40 * u);
  shadow(ctx, u, 36, 'rgba(0,0,0,0.25)', 14);
  pill(ctx, -w / 2, -h / 2, w, h, 22 * u, p.background);
  noShadow(ctx);
  ctx.save();
  path(ctx, -w / 2, -h / 2, w, h, Math.min(22 * u, h / 2));
  ctx.clip();
  data.forEach((r, i) => {
    const y = -h / 2 + i * rh, e = eo3(win(T, 0.25 + i * 0.12, 0.7 + i * 0.12)), head = p.header && i === 0;
    if (head) {
      ctx.fillStyle = alpha(p.accent, 0.14);
      ctx.fillRect(-w / 2, y, w, rh);
    }
    if (i) {
      ctx.fillStyle = alpha(p.color, 0.1);
      ctx.fillRect(-w / 2, y, w, 2 * u);
    }
    ctx.save();
    ctx.globalAlpha *= e;
    r.forEach((t, c) => {
      const x = c ? -w / 2 + first + rest * (c - 0.5) : -w / 2 + 34 * u;
      const f = font(p, head ? 700 : c ? 500 : 600, (head ? 25 : 28) * u, 'Inter');
      if (/^(yes|✓|✔|true)$/i.test(t) || /^(no|✕|✗|x|false|-|–)$/i.test(t)) {
        const yes = /^(yes|✓|✔|true)$/i.test(t), s = 13 * u;
        ctx.lineWidth = 5 * u;
        ctx.lineCap = ctx.lineJoin = 'round';
        ctx.strokeStyle = yes ? p.accent : alpha(p.color, 0.3);
        ctx.beginPath();
        if (yes) { ctx.moveTo(x - s, y + rh / 2); ctx.lineTo(x - s * 0.25, y + rh / 2 + s * 0.7); ctx.lineTo(x + s, y + rh / 2 - s * 0.7); }
        else { ctx.moveTo(x - s * 0.7, y + rh / 2); ctx.lineTo(x + s * 0.7, y + rh / 2); }
        ctx.stroke();
      } else label(ctx, t, x, y + rh / 2 + u, f, head ? p.accent : p.color, c ? 'center' : 'left');
    });
    ctx.restore();
  });
  ctx.restore();
  return { w, h };
}

function drawStat(ctx, p, T, D, u) {
  const w = 460 * u, h = (p.trend ? 340 : 230) * u, k = backOut(win(T, 0, 0.5), 1.2), c = eo3(win(T, 0.25, 0.25 + p.speed));
  ctx.save();
  ctx.scale(k || 1e-4, k || 1e-4);
  shadow(ctx, u, 40, 'rgba(0,0,0,0.25)', 16);
  pill(ctx, -w / 2, -h / 2, w, h, 30 * u, p.background);
  noShadow(ctx);
  const x = -w / 2 + 38 * u, y = -h / 2;
  label(ctx, p.label, x, y + 54 * u, font(p, 600, 27 * u, 'Inter'), alpha(p.color, 0.6), 'left');
  label(ctx, `${p.prefix || ''}${show(p.value * c, p.value)}${p.suffix || ''}`, x, y + 122 * u, font(p, 800, 70 * u, 'Inter'), p.color, 'left');
  if (p.change) {
    const down = /^\s*[-−]/.test(p.change), col = down ? '#ef4444' : '#22c55e';
    ctx.font = font(p, 700, 24 * u, 'Inter');
    const cw = ctx.measureText(p.change).width + 50 * u;
    pill(ctx, x, y + 168 * u, cw, 40 * u, 20 * u, alpha(col, 0.16));
    ctx.fillStyle = col;
    ctx.beginPath();
    const ty = y + 188 * u, d = down ? -1 : 1;
    ctx.moveTo(x + 14 * u, ty + 6 * u * d);
    ctx.lineTo(x + 30 * u, ty + 6 * u * d);
    ctx.lineTo(x + 22 * u, ty - 7 * u * d);
    ctx.fill();
    label(ctx, p.change, x + 38 * u, ty + u, font(p, 700, 24 * u, 'Inter'), col, 'left');
  }
  const t = numbers(p.trend);
  if (t.length > 1) {
    const lo = Math.min(...t), hi = Math.max(...t), tw = w - 76 * u, th = 70 * u, by = h / 2 - 38 * u;
    const line = curve(t.map((v, i) => [x + (tw * i) / (t.length - 1), by - ((v - lo) / (hi - lo || 1)) * th]), true);
    ctx.lineWidth = 6 * u;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = p.accent;
    if (partialLine(ctx, line, eio(win(T, 0.35, 0.35 + p.speed)))) ctx.stroke();
  }
  ctx.restore();
  return { w, h };
}

// ---- the list ----------------------------------------------------------------------------------

const COLORS = ['colors', 'text', 'Colours', { hint: 'Comma-separated, e.g. #6366f1, #22c55e' }];
const DRAW = ['speed', 'range', 'Draw time (s)', { min: 0.2, max: 5, step: 0.1 }];

export const SAAS_GRAPHICS = [
  {
    id: 'cursor', name: 'Mouse cursor', group: 'Product', hot: true, dur: 5, box: [150, 150],
    defaults: { style: 'arrow', clicks: '1, 2.5', size: 56, color: '#111111', outline: '#ffffff', ripple: true, rippleColor: '#6366f1', tag: '', font: 'Inter' },
    params: [
      ['style', 'select', 'Style', { options: [['arrow', 'Arrow'], ['hand', 'Hand'], ['touch', 'Finger touch']] }], ['clicks', 'text', 'Clicks at (s)', { hint: 'Seconds from the start of the clip, comma-separated. Move the cursor with Position keyframes: its tip is the middle of the layer' }],
      ['size', 'range', 'Size', { min: 20, max: 200, step: 1 }], ['color', 'color', 'Colour'], ['outline', 'color', 'Outline'], ['ripple', 'toggle', 'Click ripple'], ['rippleColor', 'color', 'Ripple'], ['tag', 'text', 'Name tag', { hint: 'Shows a name under the cursor, like a teammate in a design app' }], ['font', 'font', 'Font'],
    ],
    draw: drawCursor,
  },
  {
    id: 'typing', name: 'Typing field', group: 'Product', hot: true, dur: 5, box: [1000, 130],
    defaults: { text: 'Create a launch video for my app', placeholder: 'Ask anything…', button: 'Send', icon: 'spark', speed: 16, width: 960, radius: 52, background: '#ffffff', color: '#111827', accent: '#6366f1', font: 'Inter' },
    params: [
      ['text', 'text', 'Typed text'], ['placeholder', 'text', 'Before typing'], ['button', 'text', 'Button', { hint: 'Empty for none' }], ['icon', 'select', 'Icon', { options: [['none', 'None'], ['search', 'Search'], ['spark', 'Spark']] }],
      ['speed', 'range', 'Letters per second', { min: 2, max: 60, step: 1 }], ['width', 'range', 'Width', { min: 300, max: 1800, step: 10 }], ['radius', 'range', 'Corners', { min: 0, max: 52, step: 1 }], ['background', 'color', 'Field'], ['color', 'color', 'Text colour'], ['accent', 'color', 'Accent'], ['font', 'font', 'Font'],
    ],
    draw: drawTyping,
  },
  {
    id: 'device', name: 'Device frame', group: 'Product', dur: 6, box: [1400, 900], ownExit: true,
    defaults: { device: 'browser', theme: 'light', url: 'yourapp.com', size: 0.7, part: 'back', glare: false, font: 'Inter' },
    params: [
      ['device', 'select', 'Device', { options: DEVICES }], ['theme', 'select', 'Theme', { options: [['light', 'Light'], ['dark', 'Dark']] }], ['url', 'text', 'Address', { hint: 'Browser window only' }], ['size', 'range', 'Size', { min: 0.1, max: 2, step: 0.01 }],
      ['part', 'select', 'Part', { options: [['back', 'The device'], ['front', 'What lies over the screen']], hint: 'For a mockup with a screen to fill use Mockups (editor) or add_device_mockup (MCP)' }], ['glare', 'toggle', 'Reflection', { hint: 'On the front part' }],
    ],
    draw: drawDevice,
  },
  {
    id: 'stat', name: 'Number card', group: 'Product', hot: true, dur: 5, box: [500, 380],
    defaults: { label: 'Monthly revenue', value: 48250, prefix: '$', suffix: '', change: '+24%', trend: '12, 18, 15, 24, 28, 36, 48', speed: 1.4, background: '#ffffff', color: '#111827', accent: '#6366f1', font: 'Inter' },
    params: [['label', 'text', 'Label'], ['value', 'number', 'Number'], ['prefix', 'text', 'Before it'], ['suffix', 'text', 'After it'], ['change', 'text', 'Change', { hint: 'Green, or red when it starts with a minus. Empty for none' }], ['trend', 'text', 'Small chart', { hint: 'Comma-separated numbers, or empty' }], ['speed', 'range', 'Count time (s)', { min: 0.2, max: 5, step: 0.1 }], ['background', 'color', 'Card'], ['color', 'color', 'Text colour'], ['accent', 'color', 'Line'], ['font', 'font', 'Font']],
    draw: drawStat,
  },
  {
    id: 'lineChart', name: 'Line & area chart', group: 'Data', hot: true, dur: 6, box: [1040, 660],
    defaults: { title: 'Active users', values: '12, 19, 24, 38, 52, 87', labels: 'Jan, Feb, Mar, Apr, May, Jun', legend: '', colors: PALETTE, fill: true, smooth: true, points: false, showLast: true, grid: true, prefix: '', suffix: 'k', width: 860, thickness: 7, speed: 1.8, textColor: '#ffffff', font: 'Inter' },
    params: [['title', 'text', 'Title'], ['values', 'area', 'Values', { hint: 'Comma-separated numbers. One line of text per line in the chart' }], ['labels', 'text', 'Labels', { hint: 'Comma-separated' }], ['legend', 'text', 'Legend', { hint: 'A name per line, comma-separated' }], COLORS, ['fill', 'toggle', 'Fill below the line'], ['smooth', 'toggle', 'Smooth line'], ['points', 'toggle', 'Points'], ['showLast', 'toggle', 'Value at the end'], ['grid', 'toggle', 'Grid'], ['prefix', 'text', 'Value prefix'], ['suffix', 'text', 'Value suffix'], ['width', 'range', 'Width', { min: 400, max: 2400, step: 10 }], ['thickness', 'range', 'Thickness', { min: 2, max: 24, step: 1 }], DRAW, ['textColor', 'color', 'Text colour'], ['font', 'font', 'Font']],
    draw: drawLineChart,
  },
  {
    id: 'pie', name: 'Pie & donut chart', group: 'Data', dur: 5, box: [920, 660],
    defaults: { title: '', values: '48, 27, 15, 10', labels: 'Organic, Ads, Social, Referral', colors: PALETTE, hole: 0.64, gap: 6, center: '68%', centerLabel: 'retention', legend: true, speed: 1.3, textColor: '#ffffff', font: 'Inter' },
    params: [['title', 'text', 'Title'], ['values', 'text', 'Values', { hint: 'Comma-separated numbers' }], ['labels', 'text', 'Labels', { hint: 'Comma-separated' }], COLORS, ['hole', 'range', 'Hole', { min: 0, max: 0.92, step: 0.01, hint: '0 = a pie' }], ['gap', 'range', 'Gap', { min: 0, max: 40, step: 1 }], ['center', 'text', 'In the middle', { hint: 'A number counts up' }], ['centerLabel', 'text', 'Below it'], ['legend', 'toggle', 'Legend'], DRAW, ['textColor', 'color', 'Text colour'], ['font', 'font', 'Font']],
    draw: drawPie,
  },
  {
    id: 'table', name: 'Table', group: 'Data', dur: 6, box: [1040, 420],
    defaults: { rows: 'Plan | Free | Pro | Team\nProjects | 3 | Unlimited | Unlimited\n4K export | no | yes | yes\nAPI access | no | yes | yes\nShared brand kit | no | no | yes', header: true, width: 1000, background: '#ffffff', color: '#111827', accent: '#6366f1', font: 'Inter' },
    params: [['rows', 'area', 'Rows', { hint: 'One row per line, cells between |. yes / no become a tick or a dash' }], ['header', 'toggle', 'First row is a heading'], ['width', 'range', 'Width', { min: 300, max: 1800, step: 10 }], ['background', 'color', 'Table'], ['color', 'color', 'Text colour'], ['accent', 'color', 'Accent'], ['font', 'font', 'Font']],
    draw: drawTable,
  },
];
