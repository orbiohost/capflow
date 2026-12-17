/*
 * Paint: what fills a shape (later also text, solids and backgrounds).
 *   '#rrggbb' / 'rgba(...)' / 'transparent'                 a solid colour (every old value)
 *   { type: 'linear' | 'radial' | 'angular' | 'diamond',
 *     stops: [{ pos: 0..1, color, mid?: 0..1 }], angle?: deg (linear / angular), center?: [x, y] (0..1 of the box),
 *     blend?: 'rgb' | 'oklab' }
 *   A stop's `mid` is where, between it and the next stop, the blend is half way (0.5 = even).
 *   blend 'oklab' mixes in a perceptual space (no grey dip between complementary colours).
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
  const stops = renderStops(p);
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

/** Where the blend is at k (0..1) of a segment whose half-way point is at `mid`. */
function midCurve(k, mid) {
  if (mid == null || Math.abs(mid - 0.5) < 1e-3) return k;
  const m = Math.max(0.01, Math.min(0.99, mid));
  return Math.pow(k, Math.log(0.5) / Math.log(m));
}

/** The colour at u (0..1) along the stops (sorted by pos), as rgba(). Honours midpoints and blend. */
export function sampleRamp(stops, u, blend = 'rgb') {
  if (u <= stops[0].pos) return stops[0].color;
  const last = stops[stops.length - 1];
  if (u >= last.pos) return last.color;
  for (let i = 1; i < stops.length; i++) {
    if (u <= stops[i].pos) {
      const a = stops[i - 1], b = stops[i];
      const k = midCurve((u - a.pos) / (b.pos - a.pos || 1), a.mid);
      return mix(a.color, b.color, k, blend);
    }
  }
  return last.color;
}

/** a -> b at k, in sRGB or OkLab (alpha always linear), as rgba(). */
export function mix(a, b, k, blend = 'rgb') {
  const ca = rgba(a), cb = rgba(b);
  const al = (ca[3] + (cb[3] - ca[3]) * k).toFixed(3);
  if (blend === 'oklab') {
    const la = toOklab(ca), lb = toOklab(cb);
    const [r, g, bl] = fromOklab(la.map((v, j) => v + (lb[j] - v) * k));
    return `rgba(${r},${g},${bl},${al})`;
  }
  return `rgba(${[0, 1, 2].map((j) => Math.round(ca[j] + (cb[j] - ca[j]) * k)).join(',')},${al})`;
}

/**
 * The stops a renderer should hand to a gradient: sorted, and where a segment has a midpoint
 * or blends in OkLab, filled in with extra stops (canvas and CSS only blend evenly in sRGB).
 */
export function renderStops(p) {
  const stops = sortedStops(p);
  const oklab = p.blend === 'oklab';
  if (stops.length < 2 || (!oklab && !stops.some((s) => s.mid != null && Math.abs(s.mid - 0.5) >= 1e-3))) return stops;
  const out = [];
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i], b = stops[i + 1];
    out.push({ pos: a.pos, color: a.color });
    const curved = a.mid != null && Math.abs(a.mid - 0.5) >= 1e-3;
    if (!curved && !oklab) continue;
    const n = 12;
    for (let j = 1; j < n; j++) {
      const k = j / n;
      out.push({ pos: a.pos + (b.pos - a.pos) * k, color: mix(a.color, b.color, midCurve(k, a.mid), oklab ? 'oklab' : 'rgb') });
    }
  }
  out.push({ pos: stops[stops.length - 1].pos, color: stops[stops.length - 1].color });
  return out;
}

// ---- OkLab (Björn Ottosson) -------------------------------------------------------------------
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const gam = (v) => Math.round(255 * Math.max(0, Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)));
function toOklab([r, g, b]) {
  const R = lin(r), G = lin(g), B = lin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromOklab([L, A, Bv]) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * Bv) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * Bv) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * Bv) ** 3;
  return [gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), gam(-0.0041960761 * l - 0.7034186168 * m + 1.707614701 * s)];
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
