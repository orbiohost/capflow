/*
 * Shape layer operators, After Effects style: the path operators of shapePath.js, Trim Paths (draw
 * a stroke on / off), dashes, taper and Repeater (copies, each offset from the one before). They need the outline's length, so shapes are first
 * traced into a point list by a stand-in for the canvas path API.
 */
import { isEmptyPaint } from './paint';
import { drawShape, shapePaint, shapeParts } from './draw';
import { drawItems } from './shapeItems';
import { bendPaths, bendsPath, taperedStroke } from './shapePath';

/** Records canvas path calls as polylines (curves flattened). */
class Flattener {
  constructor() {
    this.paths = [];
    this.cur = null;
  }
  beginPath() {
    this.paths = [];
    this.cur = null;
  }
  last() {
    return this.cur?.pts[this.cur.pts.length - 1] || [0, 0];
  }
  moveTo(x, y) {
    this.cur = { pts: [[x, y]], closed: false };
    this.paths.push(this.cur);
  }
  lineTo(x, y) {
    if (!this.cur) this.moveTo(x, y);
    else this.cur.pts.push([x, y]);
  }
  closePath() {
    if (!this.cur) return;
    this.cur.closed = true;
    const [x, y] = this.cur.pts[0];
    this.cur = { pts: [[x, y]], closed: false };
    this.paths.push(this.cur);
  }
  bezierCurveTo(ax, ay, bx, by, x, y) {
    const [x0, y0] = this.last();
    for (let i = 1; i <= 24; i++) {
      const t = i / 24, m = 1 - t;
      this.lineTo(m * m * m * x0 + 3 * m * m * t * ax + 3 * m * t * t * bx + t * t * t * x, m * m * m * y0 + 3 * m * m * t * ay + 3 * m * t * t * by + t * t * t * y);
    }
  }
  quadraticCurveTo(ax, ay, x, y) {
    const [x0, y0] = this.last();
    for (let i = 1; i <= 16; i++) {
      const t = i / 16, m = 1 - t;
      this.lineTo(m * m * x0 + 2 * m * t * ax + t * t * x, m * m * y0 + 2 * m * t * ay + t * t * y);
    }
  }
  arcTo(x1, y1, x2, y2, r) {
    // the rounded corner between the current point, (x1, y1) and (x2, y2)
    const [x0, y0] = this.last();
    const d1 = Math.hypot(x0 - x1, y0 - y1) || 1, d2 = Math.hypot(x2 - x1, y2 - y1) || 1;
    const u1 = [(x0 - x1) / d1, (y0 - y1) / d1], u2 = [(x2 - x1) / d2, (y2 - y1) / d2];
    const angle = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])));
    const dist = Math.min(d1, d2, r / Math.tan(angle / 2 || 1e-6));
    this.lineTo(x1 + u1[0] * dist, y1 + u1[1] * dist);
    this.quadraticCurveTo(x1, y1, x1 + u2[0] * dist, y1 + u2[1] * dist);
  }
  rect(x, y, w, h) {
    this.moveTo(x, y);
    this.lineTo(x + w, y);
    this.lineTo(x + w, y + h);
    this.lineTo(x, y + h);
    this.closePath();
  }
  ellipse(cx, cy, rx, ry, rot, a0, a1) {
    const n = 72;
    const full = Math.abs(a1 - a0) >= Math.PI * 2 - 1e-6;
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      const x = Math.cos(a) * rx, y = Math.sin(a) * ry;
      const px = cx + x * Math.cos(rot) - y * Math.sin(rot), py = cy + x * Math.sin(rot) + y * Math.cos(rot);
      if (i === 0 && !this.cur) this.moveTo(px, py);
      else this.lineTo(px, py);
    }
    if (full) this.closePath();
  }
  arc(cx, cy, r, a0, a1) {
    this.ellipse(cx, cy, r, r, 0, a0, a1);
  }
  // drawShape also sets styles and fills / strokes: ignored while tracing
  fill() {}
  stroke() {}
}

/** The same with true round corners. Shapes with operators keep the older, slightly different ones, so they don't change. */
class ExactFlattener extends Flattener {
  arcTo(x1, y1, x2, y2, r) {
    const [x0, y0] = this.last();
    const d1 = Math.hypot(x0 - x1, y0 - y1), d2 = Math.hypot(x2 - x1, y2 - y1);
    if (!(d1 > 0) || !(d2 > 0) || !(r > 0)) return this.lineTo(x1, y1);
    const u1 = [(x0 - x1) / d1, (y0 - y1) / d1], u2 = [(x2 - x1) / d2, (y2 - y1) / d2];
    const half = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1]))) / 2;
    if (Math.sin(half) < 1e-6 || Math.cos(half) < 1e-6) return this.lineTo(x1, y1);
    const dist = r / Math.tan(half), far = r / Math.sin(half), m = Math.hypot(u1[0] + u2[0], u1[1] + u2[1]);
    const c = [x1 + ((u1[0] + u2[0]) / m) * far, y1 + ((u1[1] + u2[1]) / m) * far];
    const from = Math.atan2(y1 + u1[1] * dist - c[1], x1 + u1[0] * dist - c[0]), to = Math.atan2(y1 + u2[1] * dist - c[1], x1 + u2[0] * dist - c[0]);
    const turn = Math.atan2(Math.sin(to - from), Math.cos(to - from));
    for (let i = 0; i <= 24; i++) this.lineTo(c[0] + Math.cos(from + (turn * i) / 24) * r, c[1] + Math.sin(from + (turn * i) / 24) * r);
    return undefined;
  }
}

/** The outline of a shape as polylines: [{ pts, closed }]. */
export function outline(shape, w, h, exact = false) {
  const f = exact ? new ExactFlattener() : new Flattener();
  drawShape(f, { ...shape, fill: null, strokeWidth: 0 }, w, h);
  return f.paths
    .map((p) => (p.closed ? { pts: [...p.pts, p.pts[0]], closed: true } : p))
    .filter((p) => p.pts.length > 1);
}

/** The parts of the outline between fractions a..b of its whole length (b may pass 1: wraps). */
export function trimmed(paths, a, b) {
  const segs = [];
  let total = 0;
  for (const p of paths) {
    for (let i = 1; i < p.pts.length; i++) {
      const len = Math.hypot(p.pts[i][0] - p.pts[i - 1][0], p.pts[i][1] - p.pts[i - 1][1]);
      segs.push({ p0: p.pts[i - 1], p1: p.pts[i], from: total, len, path: p });
      total += len;
    }
  }
  if (!total) return [];
  const ranges = b > 1 ? [[a, 1], [0, b - 1]] : [[a, b]];
  const out = [];
  for (const [ra, rb] of ranges) {
    const A = ra * total, B = rb * total;
    let cur = null, path = null;
    for (const s of segs) {
      const s0 = Math.max(A, s.from), s1 = Math.min(B, s.from + s.len);
      if (s1 <= s0) {
        cur = null;
        continue;
      }
      const at = (d) => {
        const k = s.len ? (d - s.from) / s.len : 0;
        return [s.p0[0] + (s.p1[0] - s.p0[0]) * k, s.p0[1] + (s.p1[1] - s.p0[1]) * k];
      };
      // a new piece where the range starts or a new sub-path begins
      if (!cur || path !== s.path) {
        cur = [at(s0)];
        path = s.path;
        out.push(cur);
      }
      cur.push(at(s1));
    }
  }
  return out;
}

export function tracePieces(ctx, pieces) {
  ctx.beginPath();
  for (const piece of pieces) {
    ctx.moveTo(piece[0][0], piece[0][1]);
    for (let i = 1; i < piece.length; i++) ctx.lineTo(piece[i][0], piece[i][1]);
  }
}

/**
 * A shape drawing itself on (`fillIn`): the outline first, then the whole fill fades in under it. A
 * shape without an outline gets a thin one in its fill's colour, gone again when the fill is in.
 */
function drawOnFrame(ctx, shape, w, h, pieces, k) {
  const filled = !isEmptyPaint(shape.fill);
  const shown = filled ? Math.max(0, Math.min(1, (k - 0.65) / 0.35)) : 0;
  const alpha = ctx.globalAlpha;
  if (shown) {
    ctx.globalAlpha = alpha * shown;
    drawShape(ctx, { ...shape, strokeWidth: 0 }, w, h);
  }
  const own = shape.strokeWidth > 0;
  ctx.globalAlpha = own ? alpha : alpha * (1 - shown);
  tracePieces(ctx, pieces);
  ctx.strokeStyle = shapePaint(ctx, shape, own ? shape.stroke || '#fff' : shape.fill, w, h);
  ctx.lineWidth = own ? shape.strokeWidth : Math.max(w, h) * 0.014;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (own || filled) ctx.stroke();
  ctx.globalAlpha = alpha;
  return undefined;
}

const trimOn = (s) => s.trim && (s.trimStart > 0.0005 || s.trimEnd < 0.9995);

function drawOne(ctx, shape, w, h, unit, time) {
  const trim = trimOn(shape), bent = bendsPath(shape);
  if (!trim && !bent && !shape.dash && !shape.taper && !shape.wave) return drawShape(ctx, shape, w, h);
  // the parts of a drawing are all drawn on at the same time
  if (shape.type === 'vector') {
    for (const part of shapeParts(shape, w, h)) drawOne(ctx, part, w, h, unit, time);
    return undefined;
  }
  let paths = outline(shape, w, h);
  if (bent) paths = bendPaths(paths, shape, w, h, unit, time);
  if (!trim) return paintPieces(ctx, shape, w, h, paths.map((p) => p.pts), unit, !(shape.type === 'path' && shape.closed === false));
  const start = Math.max(0, Math.min(1, Math.min(shape.trimStart, shape.trimEnd)));
  const end = Math.max(0, Math.min(1, Math.max(shape.trimStart, shape.trimEnd)));
  if (end - start < 1e-4) return undefined;
  const off = (((shape.trimOffset || 0) % 1) + 1) % 1;
  const from = (start + off) % 1;
  const pieces = trimmed(paths, from, from + (end - start));
  if (shape.fillIn) return drawOnFrame(ctx, shape, w, h, pieces, end - start);
  return paintPieces(ctx, shape, w, h, pieces, unit, true);
}

/** Fill and stroke outlines given as points. */
function paintPieces(ctx, shape, w, h, pieces, unit, fills) {
  // outline behind the fill (shapes made from text: half of it shows, as on the text)
  if (fills && shape.strokeBehind && shape.strokeWidth > 0 && !isEmptyPaint(shape.fill)) {
    paintPieces(ctx, shape, w, h, pieces, unit, false);
    tracePieces(ctx, pieces);
    ctx.fillStyle = shapePaint(ctx, shape, shape.fill, w, h);
    ctx.fill(shape.rule === 'evenodd' ? 'evenodd' : 'nonzero');
    return undefined;
  }
  tracePieces(ctx, pieces);
  if (fills && !isEmptyPaint(shape.fill)) {
    ctx.fillStyle = shapePaint(ctx, shape, shape.fill, w, h);
    ctx.fill(shape.rule === 'evenodd' ? 'evenodd' : 'nonzero');
  }
  if (!(shape.strokeWidth > 0)) return undefined;
  const paint = shapePaint(ctx, shape, shape.stroke || '#fff', w, h);
  const tapers = shape.taper && (shape.taStart > 0 || shape.taEnd > 0), waves = shape.wave && shape.waAmount > 0;
  if (tapers || waves) {
    ctx.fillStyle = paint;
    for (const p of pieces) {
      tracePieces(ctx, [taperedStroke(p, shape.strokeWidth, tapers ? shape.taStart : 0, tapers ? shape.taEnd : 0, waves ? { amount: shape.waAmount, length: Math.max(2, shape.waLength * unit), phase: shape.waPhase || 0 } : null)].filter((x) => x.length));
      ctx.fill();
    }
    return undefined;
  }
  ctx.strokeStyle = paint;
  ctx.lineWidth = shape.strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (shape.dash) {
    // round ends add a stroke width to each dash: take it off, so the gaps are as long as they say
    const cap = shape.daLength * unit <= shape.strokeWidth ? 'round' : 'butt';
    ctx.lineCap = cap;
    ctx.setLineDash([cap === 'round' ? 0.01 : Math.max(0, shape.daLength) * unit, Math.max(0.5, shape.daGap * unit + (cap === 'round' ? shape.strokeWidth : 0))]);
    ctx.lineDashOffset = -shape.daOffset * unit;
  }
  ctx.stroke();
  if (shape.dash) ctx.setLineDash([]);
  return undefined;
}

/** Draw a shape layer's content with its operators. `unit`: one shape pixel in canvas pixels; `time`: seconds into the layer. */
export function drawShapeLayer(ctx, shape, w, h, unit = 1, time = 0) {
  if (shape.items) return drawItems(ctx, shape, w, h, unit, time);
  if (!shape.repeat) return drawOne(ctx, shape, w, h, unit, time);
  const copies = Math.max(1, Math.min(100, Math.round(shape.repCopies ?? 3)));
  const alpha = ctx.globalAlpha;
  ctx.save();
  for (let i = 0; i < copies; i++) {
    ctx.globalAlpha = alpha * (copies > 1 ? 1 + ((shape.repOpacity ?? 1) - 1) * (i / (copies - 1)) : 1);
    drawOne(ctx, shape, w, h, unit, time);
    ctx.translate((shape.repX ?? 0) * unit, (shape.repY ?? 0) * unit);
    ctx.rotate(((shape.repRot ?? 0) * Math.PI) / 180);
    const k = shape.repScale ?? 1;
    ctx.scale(k, k);
  }
  ctx.restore();
  return undefined;
}
