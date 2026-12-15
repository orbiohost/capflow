/*
 * Paint: what fills a shape (later also text, solids and backgrounds).
 *   '#rrggbb' / 'rgba(...)' / 'transparent'                 a solid colour (every old value)
 *   { type: 'linear' | 'radial' | 'angular' | 'diamond',
 *     stops: [{ pos: 0..1, color }], angle?: deg (linear / angular), center?: [x, y] (0..1 of the box) }
 *
 * canvasPaint() turns a paint into a canvas fillStyle for a box, so the preview and the export
 * (both draw shapes with canvas 2D) look the same.
 */

export const isGradient = (p) => !!p && typeof p === 'object' && Array.isArray(p.stops);

/** A paint that draws nothing. */
export const isEmptyPaint = (p) => !p || p === 'transparent' || (isGradient(p) && !p.stops.length);

const sortedStops = (p) => [...p.stops].sort((a, b) => a.pos - b.pos);

/** One colour standing in for a paint (UIs that only take a colour, strokes made from a fill). */
export function paintColor(p, fallback = '#ffffff') {
  if (!p || p === 'transparent') return fallback;
  if (typeof p === 'string') return p;
  return isGradient(p) && p.stops.length ? sortedStops(p)[0].color : fallback;
}

export const GRADIENT_TYPES = [
  ['linear', 'Linear'],
  ['radial', 'Radial'],
  ['angular', 'Angular'],
  ['diamond', 'Diamond'],
];

/** A two-stop gradient from a colour (what "Gradient" starts from). */
export function gradientFrom(color = '#ff6b35', type = 'linear') {
  return { type, angle: 90, center: [0.5, 0.5], stops: [{ pos: 0, color: paintColor(color, '#ff6b35') }, { pos: 1, color: '#ffd60a' }] };
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/**
 * A fillStyle for the box (x, y, w, h) in the current transform. Angles follow CSS: 90° runs
 * left → right, 180° top → bottom.
 */
export function canvasPaint(ctx, p, x, y, w, h) {
  if (!isGradient(p)) return p;
  const stops = sortedStops(p);
  if (!stops.length) return 'transparent';
  if (stops.length === 1) return stops[0].color;
  const [cxu, cyu] = p.center || [0.5, 0.5];
  const cx = x + cxu * w, cy = y + cyu * h;
  let g;
  if (p.type === 'radial' || p.type === 'diamond') {
    // reach the farthest corner, as CSS 'farthest-corner' does
    const r = Math.max(1, Math.hypot(Math.max(cx - x, x + w - cx), Math.max(cy - y, y + h - cy)));
    if (p.type === 'diamond') return diamond(ctx, stops, cx, cy, x, y, w, h);
    g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  } else if (p.type === 'angular' && ctx.createConicGradient) {
    // conic starts at 3 o'clock; CSS 'from 0deg' at 12 o'clock
    g = ctx.createConicGradient((((p.angle || 0) - 90) * Math.PI) / 180, cx, cy);
  } else {
    // linear: the line through the box centre at the angle, long enough to cover the box
    const a = (((p.angle ?? 90) - 90) * Math.PI) / 180;
    const dx = Math.cos(a), dy = Math.sin(a);
    const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
    const mx = x + w / 2, my = y + h / 2;
    g = ctx.createLinearGradient(mx - dx * half, my - dy * half, mx + dx * half, my + dy * half);
  }
  for (const s of stops) {
    try {
      g.addColorStop(clamp01(s.pos), s.color);
    } catch {
      // an unreadable colour: skip the stop rather than fail the frame
    }
  }
  return g;
}

/**
 * Diamond gradient: canvas has none, so draw it once into a small pattern (distance = |dx| + |dy|).
 * Cached by its stops and size.
 */
const diamondCache = new Map();
function diamond(ctx, stops, cx, cy, x, y, w, h) {
  const size = 128;
  const key = JSON.stringify(stops) + size;
  let tile = diamondCache.get(key);
  if (!tile) {
    tile = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(size, size) : Object.assign(document.createElement('canvas'), { width: size, height: size });
    const t = tile.getContext('2d');
    // draw nested diamonds from the outside in, each coloured by its distance
    for (let i = size; i > 0; i--) {
      const u = i / size;
      t.fillStyle = sampleRamp(stops, u);
      t.beginPath();
      const r = (u * size) / 2;
      t.moveTo(size / 2, size / 2 - r); t.lineTo(size / 2 + r, size / 2); t.lineTo(size / 2, size / 2 + r); t.lineTo(size / 2 - r, size / 2);
      t.closePath();
      t.fill();
    }
    if (diamondCache.size > 32) diamondCache.clear();
    diamondCache.set(key, tile);
  }
  const pat = ctx.createPattern(tile, 'no-repeat');
  if (pat?.setTransform && typeof DOMMatrix !== 'undefined') {
    // the tile's centre on (cx, cy), its half-size reaching the box edge
    const rx = Math.max(cx - x, x + w - cx) * 2, ry = Math.max(cy - y, y + h - cy) * 2;
    pat.setTransform(new DOMMatrix().translate(cx - rx, cy - ry).scale((rx * 2) / size, (ry * 2) / size));
  }
  return pat || stops[stops.length - 1].color;
}

/** The colour at u (0..1) along the stops (sorted by pos), as rgba(). */
export function sampleRamp(stops, u) {
  if (u <= stops[0].pos) return stops[0].color;
  const last = stops[stops.length - 1];
  if (u >= last.pos) return last.color;
  for (let i = 1; i < stops.length; i++) {
    if (u <= stops[i].pos) {
      const a = stops[i - 1], b = stops[i];
      const k = (u - a.pos) / (b.pos - a.pos || 1);
      const ca = rgba(a.color), cb = rgba(b.color);
      return `rgba(${ca.map((v, j) => (j < 3 ? Math.round(v + (cb[j] - v) * k) : (v + (cb[j] - v) * k).toFixed(3))).join(',')})`;
    }
  }
  return last.color;
}

/** The opacity (0..1) of a colour. */
export const alphaOf = (c) => rgba(c)[3];

/** The colour with its opacity set to a (0..1), as '#rrggbb' (opaque) or '#rrggbbaa'. */
export function withAlpha(c, a) {
  const [r, g, b] = rgba(c);
  const hex = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  const k = Math.max(0, Math.min(1, a));
  return `#${hex(r)}${hex(g)}${hex(b)}${k >= 0.999 ? '' : hex(k * 255)}`;
}

/** '#rgb' | '#rrggbb' | '#rrggbbaa' | 'rgb(a)(...)' -> [r, g, b, a]. */
export function rgba(c) {
  if (typeof c !== 'string') return [0, 0, 0, 1];
  if (c[0] === '#') {
    let h = c.slice(1);
    if (h.length <= 4) h = [...h].map((x) => x + x).join('');
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length >= 8 ? n(6) / 255 : 1];
  }
  const m = c.match(/[\d.]+/g);
  return m ? [Number(m[0]), Number(m[1]), Number(m[2]), m[3] != null ? Number(m[3]) : 1] : [0, 0, 0, 1];
}
