/*
 * SVG into shape layers. Reads path data ("M0 0 C…") and simple SVG drawings (paths and basic
 * shapes, groups, transforms, colours, gradients) into the pen tool's points, so a drawing made by
 * an assistant or copied from an icon set stays vector: sharp at any size, recolourable, and able
 * to draw itself on.
 *
 * A contour is { points: [{ x, y, ix, iy, ox, oy }], closed }: positions with their in / out bezier
 * handles as offsets, the same points a pen shape has (client engine/draw.js, tracePath).
 */

export const MAX_SVG_CHARS = 200_000;
const MAX_POINTS = 6000;

export class SvgError extends Error {}

// ---- path data -----------------------------------------------------------------------------

const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** Path data as [command, numbers] with repeated arguments split up. */
function commands(d) {
  const out = [];
  let i = 0;
  const skip = () => {
    while (i < d.length && (d.charCodeAt(i) <= 32 || d[i] === ',')) i++;
  };
  const number = () => {
    skip();
    const re = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
    re.lastIndex = i;
    const m = re.exec(d);
    if (!m) throw new SvgError(`The path is not valid near "${d.slice(Math.max(0, i - 10), i + 10)}"`);
    i = re.lastIndex;
    const v = Number(m[0]);
    if (!Number.isFinite(v) || Math.abs(v) > 1e7) throw new SvgError('The path has a number that is too large');
    return v;
  };
  // arc flags may be written without spaces: "a1 1 0 011 1"
  const flag = () => {
    skip();
    if (d[i] !== '0' && d[i] !== '1') throw new SvgError('The path has an arc flag that is not 0 or 1');
    return Number(d[i++]);
  };
  for (skip(); i < d.length; skip()) {
    const c = d[i];
    const n = ARGS[c.toUpperCase()];
    if (n === undefined) throw new SvgError(`The path has "${c}" where a command (M L H V C S Q T A Z) should be`);
    if (!out.length && c.toUpperCase() !== 'M') throw new SvgError('A path starts with M');
    i++;
    if (!n) {
      out.push([c, []]);
      continue;
    }
    let cmd = c;
    do {
      out.push([cmd, c.toUpperCase() === 'A' ? [number(), number(), number(), flag(), flag(), number(), number()] : Array.from({ length: n }, number)]);
      // more pairs after a moveto are lines
      if (cmd === 'M') cmd = 'L';
      else if (cmd === 'm') cmd = 'l';
      if (out.length > MAX_POINTS) throw new SvgError('The drawing has too many points');
      skip();
    } while (i < d.length && /[\d.+-]/.test(d[i]));
  }
  return out;
}

/** An SVG arc as cubic curves: [[x1, y1, x2, y2, x, y], …]. */
function arc(x0, y0, rx, ry, rot, large, sweep, x, y) {
  if (x0 === x && y0 === y) return [];
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (!rx || !ry) return [[x0, y0, x, y, x, y]];
  const phi = (rot * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x0 - x) / 2, dy = (y0 - y) / 2;
  const x1 = cos * dx + sin * dy, y1 = -sin * dx + cos * dy;
  const grow = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (grow > 1) {
    rx *= Math.sqrt(grow);
    ry *= Math.sqrt(grow);
  }
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - den) / den));
  const cxp = (k * rx * y1) / ry, cyp = (-k * ry * x1) / rx;
  const cx = cos * cxp - sin * cyp + (x0 + x) / 2, cy = sin * cxp + cos * cyp + (y0 + y) / 2;
  const a0 = Math.atan2((y1 - cyp) / ry, (x1 - cxp) / rx);
  let da = Math.atan2((-y1 - cyp) / ry, (-x1 - cxp) / rx) - a0;
  if (sweep && da < 0) da += Math.PI * 2;
  if (!sweep && da > 0) da -= Math.PI * 2;
  const n = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI / 2) - 1e-9));
  const step = da / n, h = (4 / 3) * Math.tan(step / 4);
  const at = (px, py) => [cx + cos * px * rx - sin * py * ry, cy + sin * px * rx + cos * py * ry];
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = a0 + i * step, b = a + step;
    const p1 = at(Math.cos(a) - h * Math.sin(a), Math.sin(a) + h * Math.cos(a));
    const p2 = at(Math.cos(b) + h * Math.sin(b), Math.sin(b) - h * Math.cos(b));
    const end = i === n - 1 ? [x, y] : at(Math.cos(b), Math.sin(b));
    out.push([...p1, ...p2, ...end]);
  }
  return out;
}

const corner = (x, y) => ({ x, y, ix: 0, iy: 0, ox: 0, oy: 0 });

/** Path data -> contours, in the path's own units. */
export function parsePath(d) {
  if (typeof d !== 'string' || !d.trim()) throw new SvgError('The path is empty');
  if (d.length > MAX_SVG_CHARS) throw new SvgError('The path is too long');
  const out = [];
  let cur = null, x = 0, y = 0, sx = 0, sy = 0;
  let cubic = null, quad = null; // the last control point, for S and T
  const open = () => {
    if (!cur) out.push((cur = { points: [corner(x, y)], closed: false }));
    return cur.points;
  };
  const line = (nx, ny) => {
    open().push(corner(nx, ny));
    [x, y] = [nx, ny];
  };
  const curve = (x1, y1, x2, y2, nx, ny) => {
    const pts = open();
    const a = pts[pts.length - 1];
    a.ox = x1 - a.x;
    a.oy = y1 - a.y;
    pts.push({ ...corner(nx, ny), ix: x2 - nx, iy: y2 - ny });
    [x, y] = [nx, ny];
  };
  for (const [c, v] of commands(d)) {
    const up = c.toUpperCase(), rel = c !== up;
    const X = (n) => (rel ? x + n : n), Y = (n) => (rel ? y + n : n);
    let nextCubic = null, nextQuad = null;
    if (up === 'M') {
      [x, y] = [X(v[0]), Y(v[1])];
      [sx, sy] = [x, y];
      cur = null;
    } else if (up === 'L') line(X(v[0]), Y(v[1]));
    else if (up === 'H') line(X(v[0]), y);
    else if (up === 'V') line(x, Y(v[0]));
    else if (up === 'C') {
      nextCubic = [X(v[2]), Y(v[3])];
      curve(X(v[0]), Y(v[1]), X(v[2]), Y(v[3]), X(v[4]), Y(v[5]));
    } else if (up === 'S') {
      const [px, py] = cubic ? [2 * x - cubic[0], 2 * y - cubic[1]] : [x, y];
      nextCubic = [X(v[0]), Y(v[1])];
      curve(px, py, X(v[0]), Y(v[1]), X(v[2]), Y(v[3]));
    } else if (up === 'Q' || up === 'T') {
      const [qx, qy] = up === 'Q' ? [X(v[0]), Y(v[1])] : quad ? [2 * x - quad[0], 2 * y - quad[1]] : [x, y];
      const nx = X(v[up === 'Q' ? 2 : 0]), ny = Y(v[up === 'Q' ? 3 : 1]);
      nextQuad = [qx, qy];
      curve(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), nx + (2 / 3) * (qx - nx), ny + (2 / 3) * (qy - ny), nx, ny);
    } else if (up === 'A') {
      for (const s of arc(x, y, v[0], v[1], v[2], v[3], v[4], X(v[5]), Y(v[6]))) curve(...s);
    } else if (cur) {
      // Z: an end drawn on top of the start is the same point
      const pts = cur.points, a = pts[0], b = pts[pts.length - 1];
      if (pts.length > 2 && Math.hypot(a.x - b.x, a.y - b.y) < 1e-6) {
        a.ix = b.ix;
        a.iy = b.iy;
        pts.pop();
      }
      cur.closed = true;
      cur = null;
      [x, y] = [sx, sy];
    }
    cubic = nextCubic;
    quad = nextQuad;
  }
  const good = out.filter((c) => c.points.length > 1);
  if (!good.length) throw new SvgError('The path draws nothing');
  return good;
}

// ---- colours -------------------------------------------------------------------------------

const NAMED = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', purple: '#800080', pink: '#ffc0cb',
  gray: '#808080', grey: '#808080', silver: '#c0c0c0', maroon: '#800000', olive: '#808000', lime: '#00ff00', aqua: '#00ffff', cyan: '#00ffff', teal: '#008080', navy: '#000080',
  fuchsia: '#ff00ff', magenta: '#ff00ff', brown: '#a52a2a', gold: '#ffd700', coral: '#ff7f50', tomato: '#ff6347', crimson: '#dc143c', salmon: '#fa8072', khaki: '#f0e68c',
  indigo: '#4b0082', violet: '#ee82ee', orchid: '#da70d6', plum: '#dda0dd', lavender: '#e6e6fa', beige: '#f5f5dc', ivory: '#fffff0', tan: '#d2b48c', chocolate: '#d2691e',
  turquoise: '#40e0d0', skyblue: '#87ceeb', steelblue: '#4682b4', royalblue: '#4169e1', dodgerblue: '#1e90ff', slateblue: '#6a5acd', slategray: '#708090', darkgray: '#a9a9a9',
  lightgray: '#d3d3d3', lightgrey: '#d3d3d3', darkred: '#8b0000', darkgreen: '#006400', darkblue: '#00008b', darkorange: '#ff8c00', hotpink: '#ff69b4', deeppink: '#ff1493',
  forestgreen: '#228b22', seagreen: '#2e8b57', springgreen: '#00ff7f', lightblue: '#add8e6', lightgreen: '#90ee90', whitesmoke: '#f5f5f5',
};

/** A CSS colour in a form every part of the editor can read (#hex or rgba), 'transparent', or null. */
export function readColor(v, opacity = 1) {
  let s = String(v ?? '').trim().toLowerCase();
  if (s === 'none' || s === 'transparent') return 'transparent';
  if (NAMED[s]) s = NAMED[s];
  if (/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(s)) {
    if (opacity >= 1) return s;
    const h = s.length < 6 ? [...s.slice(1)].map((x) => x + x).join('') : s.slice(1);
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return rgba([n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1], opacity);
  }
  const m = /^(rgb|hsl)a?\(([^()]{1,60})\)$/.exec(s);
  if (!m) return null;
  const parts = m[2].split(/[\s,/]+/).filter(Boolean);
  const nums = parts.map(Number.parseFloat);
  if (nums.length < 3 || nums.some((n) => !Number.isFinite(n))) return null;
  const a = nums[3] === undefined ? 1 : parts[3].endsWith('%') ? nums[3] / 100 : nums[3];
  if (m[1] === 'rgb') return rgba([...nums.slice(0, 3).map((n, i) => (parts[i].endsWith('%') ? n * 2.55 : n)), a], opacity);
  const [hue, sat, li] = [((nums[0] % 360) + 360) % 360, nums[1] / 100, nums[2] / 100];
  const f = (n) => {
    const k = (n + hue / 30) % 12;
    return (li - sat * Math.min(li, 1 - li) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
  };
  return rgba([f(0), f(8), f(4), a], opacity);
}
function rgba([r, g, b, a], opacity = 1) {
  const c = [r, g, b].map((n) => Math.max(0, Math.min(255, Math.round(n))));
  const al = Math.max(0, Math.min(1, a * opacity));
  return al >= 1 ? `#${c.map((n) => n.toString(16).padStart(2, '0')).join('')}` : `rgba(${c.join(',')},${Math.round(al * 1000) / 1000})`;
}

// ---- SVG markup ----------------------------------------------------------------------------

const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

function transformOf(text) {
  let m = [1, 0, 0, 1, 0, 0];
  for (const [, fn, args] of String(text || '').slice(0, 2000).matchAll(/([a-zA-Z]+)\s*\(([^()]*)\)/g)) {
    const v = args.split(/[\s,]+/).filter(Boolean).map(Number);
    if (v.some((n) => !Number.isFinite(n))) continue;
    const r = ((v[0] || 0) * Math.PI) / 180;
    if (fn === 'matrix' && v.length === 6) m = mul(m, v);
    else if (fn === 'translate') m = mul(m, [1, 0, 0, 1, v[0] || 0, v[1] || 0]);
    else if (fn === 'scale') m = mul(m, [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0]);
    else if (fn === 'rotate') {
      const [cx, cy] = [v[1] || 0, v[2] || 0];
      m = mul(mul(mul(m, [1, 0, 0, 1, cx, cy]), [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]), [1, 0, 0, 1, -cx, -cy]);
    } else if (fn === 'skewX') m = mul(m, [1, 0, Math.tan(r), 1, 0, 0]);
    else if (fn === 'skewY') m = mul(m, [1, Math.tan(r), 0, 1, 0, 0]);
  }
  return m;
}

const move = (contours, m) => contours.map((c) => ({
  closed: c.closed,
  points: c.points.map((p) => ({
    x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5],
    ix: m[0] * p.ix + m[2] * p.iy, iy: m[1] * p.ix + m[3] * p.iy,
    ox: m[0] * p.ox + m[2] * p.oy, oy: m[1] * p.ox + m[3] * p.oy,
  })),
}));

/**
 * The rules of the drawing's <style> blocks, as Illustrator and Inkscape write them: Map of
 * '.class', '#id' or 'tag' -> { property: value }. Longer selectors are left out.
 */
function styleRules(src) {
  const rules = new Map();
  let i = 0;
  while ((i = src.indexOf('<style', i)) >= 0) {
    const from = src.indexOf('>', i), to = src.indexOf('</style', i);
    if (from < 0 || to < from) break;
    const css = src.slice(from + 1, to).replace(/\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\//g, '');
    for (const block of css.split('}')) {
      const open = block.lastIndexOf('{');
      if (open < 0) continue;
      const props = declarations(block.slice(open + 1));
      for (const one of block.slice(0, open).split(',')) {
        const sel = one.replace('<![CDATA[', '').trim();
        if (/^[.#]?[\w-]{1,80}$/.test(sel)) rules.set(sel, { ...rules.get(sel), ...props });
      }
    }
    i = to;
  }
  return rules;
}

/** "fill: red; stroke: blue" -> { fill: 'red', stroke: 'blue' } */
function declarations(text) {
  const out = {};
  for (const rule of text.split(';')) {
    const at = rule.indexOf(':');
    if (at > 0) out[rule.slice(0, at).trim()] = rule.slice(at + 1).replace(/!important/i, '').trim();
  }
  return out;
}

/** Tags with their attributes, in order: { name, attrs, open, close }. */
function tags(src) {
  const out = [];
  const rules = styleRules(src);
  let i = 0;
  while ((i = src.indexOf('<', i)) >= 0) {
    if (src.startsWith('<!--', i)) {
      const end = src.indexOf('-->', i + 4);
      if (end < 0) break;
      i = end + 3;
      continue;
    }
    // the end of the tag, skipping quoted values
    let j = i + 1, quote = '';
    for (; j < src.length && (quote || src[j] !== '>'); j++) {
      if (quote) quote = src[j] === quote ? '' : quote;
      else if (src[j] === '"' || src[j] === "'") quote = src[j];
    }
    const body = src.slice(i + 1, j);
    i = j + 1;
    if (body[0] === '!' || body[0] === '?') continue;
    const close = body[0] === '/';
    const name = (/^\/?([\w:-]{1,40})/.exec(body)?.[1] || '').replace(/^svg:/, '');
    if (!name) continue;
    const attrs = {};
    if (!close) for (const [, k, a, b] of body.matchAll(/([\w:-]{1,40})\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[k] = a ?? b;
    // a stylesheet beats the attributes, and the element's own style beats the stylesheet
    if (rules.size) {
      const { id, class: classes } = attrs;
      for (const sel of [name, ...(classes ? classes.trim().split(/\s+/).map((c) => `.${c}`) : []), id && `#${id}`]) if (sel && rules.has(sel)) Object.assign(attrs, rules.get(sel));
    }
    if (attrs.style) Object.assign(attrs, declarations(attrs.style));
    out.push({ name, attrs, close, self: body.endsWith('/') });
    if (out.length > 4000) throw new SvgError('The SVG has too many elements');
  }
  return out;
}

const len = (v, d = 0) => {
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : d;
};

/** A basic shape as path data. */
function shapePath(name, a) {
  if (name === 'path') return a.d;
  if (name === 'line') return `M${len(a.x1)} ${len(a.y1)}L${len(a.x2)} ${len(a.y2)}`;
  if (name === 'polyline' || name === 'polygon') return `M${a.points || ''}${name === 'polygon' ? 'Z' : ''}`;
  if (name === 'circle' || name === 'ellipse') {
    const rx = len(name === 'circle' ? a.r : a.rx), ry = len(name === 'circle' ? a.r : a.ry), cx = len(a.cx), cy = len(a.cy);
    if (!(rx > 0) || !(ry > 0)) return null;
    return `M${cx} ${cy - ry}A${rx} ${ry} 0 0 1 ${cx + rx} ${cy}A${rx} ${ry} 0 0 1 ${cx} ${cy + ry}A${rx} ${ry} 0 0 1 ${cx - rx} ${cy}A${rx} ${ry} 0 0 1 ${cx} ${cy - ry}Z`;
  }
  const x = len(a.x), y = len(a.y), w = len(a.width), h = len(a.height);
  if (!(w > 0) || !(h > 0)) return null;
  const rx = Math.min(w / 2, len(a.rx, len(a.ry))), ry = Math.min(h / 2, len(a.ry, len(a.rx)));
  if (!(rx > 0) || !(ry > 0)) return `M${x} ${y}h${w}v${h}h${-w}Z`;
  const c = (dx, dy) => `a${rx} ${ry} 0 0 1 ${dx} ${dy}`;
  return `M${x + rx} ${y}h${w - 2 * rx}${c(rx, ry)}v${h - 2 * ry}${c(-rx, ry)}h${2 * rx - w}${c(-rx, -ry)}v${2 * ry - h}${c(rx, -ry)}Z`;
}

const DRAWN = new Set(['path', 'line', 'polyline', 'polygon', 'circle', 'ellipse', 'rect']);
const HIDDEN = new Set(['defs', 'clipPath', 'mask', 'symbol', 'pattern', 'marker', 'filter', 'style', 'title', 'desc', 'metadata', 'linearGradient', 'radialGradient', 'script', 'foreignObject']);
const INHERITED = ['fill', 'stroke', 'stroke-width', 'fill-rule', 'fill-opacity', 'stroke-opacity', 'color', 'visibility'];
const pct = (v, d) => (v === undefined ? d : String(v).trim().endsWith('%') ? len(v) / 100 : len(v, d));

/** Gradients by id, as the editor's paints. Their vector is kept as an angle over the whole drawing. */
function gradients(list) {
  const out = {};
  let cur = null;
  for (const t of list) {
    if (t.name === 'linearGradient' || t.name === 'radialGradient') {
      if (t.close) cur = null;
      else if (t.attrs.id) {
        const a = t.attrs;
        const linear = t.name === 'linearGradient';
        const dx = pct(a.x2, 1) - pct(a.x1, 0), dy = pct(a.y2, 0) - pct(a.y1, 0);
        cur = { type: linear ? 'linear' : 'radial', angle: linear ? Math.round((Math.atan2(dy, dx) * 180) / Math.PI + 90) : 90, center: [0.5, 0.5], stops: [] };
        cur.like = (a.href || a['xlink:href'] || '').replace('#', '');
        out[a.id] = cur;
        if (t.self) cur = null;
      }
    } else if (t.name === 'stop' && !t.close && cur && cur.stops.length < 20) {
      const color = readColor(t.attrs['stop-color'] || '#000000', pct(t.attrs['stop-opacity'], 1)) || '#000000';
      cur.stops.push({ pos: Math.max(0, Math.min(1, pct(t.attrs.offset, 0))), color });
    }
  }
  for (const g of Object.values(out)) {
    if (!g.stops.length && out[g.like]) g.stops = out[g.like].stops;
    delete g.like;
  }
  return out;
}

/** An element's id as a layer name: Illustrator writes spaces as _x20_ and repeats as _1_. */
const partName = (id) => id.replace(/_x([0-9a-f]{2})_/gi, (_, h) => String.fromCharCode(Number.parseInt(h, 16))).replace(/_/g, ' ').trim().slice(0, 80);

/** SVG source without what shapes can't show anyway (comments, editor data, embedded pictures): often most of a file. */
export function slimSvg(src) {
  let out = String(src);
  for (const [open, close] of [['<!--', '-->'], ['<metadata', '</metadata>'], ['<sodipodi:namedview', '</sodipodi:namedview>'], ['<i:pgf', '</i:pgf>']]) {
    let i = 0, kept = '';
    for (;;) {
      const from = out.indexOf(open, i), to = from < 0 ? -1 : out.indexOf(close, from);
      if (to < 0) break;
      kept += out.slice(i, from);
      i = to + close.length;
    }
    out = kept + out.slice(i);
  }
  return out.replace(/(["'])data:[^"']*\1/g, '""').replace(/\s{2,}/g, ' ').trim();
}

/**
 * An SVG drawing as parts, bottom first: { contours, rule, fill, stroke, strokeWidth, name }, in the
 * drawing's units. fill / stroke are paints or 'transparent'; 'currentColor' stays as it is.
 * `ignored` names what was left out (text, images, filters…).
 */
export function parseSvg(src) {
  if (typeof src !== 'string' || !src.includes('<')) throw new SvgError('That is not SVG markup');
  if (src.length > MAX_SVG_CHARS) src = slimSvg(src);
  if (src.length > MAX_SVG_CHARS) throw new SvgError(`The SVG is longer than ${MAX_SVG_CHARS / 1000} KB`);
  const list = tags(src);
  const grads = gradients(list);
  const parts = [];
  const ignored = new Set();
  const stack = [{ name: '', style: {}, m: [1, 0, 0, 1, 0, 0], opacity: 1 }];
  let hidden = 0, points = 0;
  const paint = (v, opacity, fallback) => {
    if (v === undefined) return fallback;
    if (/^currentcolor$/i.test(v)) return 'currentColor';
    const ref = /url\(\s*["']?#([^"')]+)/.exec(v)?.[1];
    if (ref) return grads[ref]?.stops.length ? structuredClone(grads[ref]) : fallback;
    const c = readColor(v, opacity);
    if (c === null) ignored.add(`colour "${String(v).slice(0, 30)}"`);
    return c ?? fallback;
  };
  for (const t of list) {
    if (HIDDEN.has(t.name)) {
      if (t.close) hidden = Math.max(0, hidden - 1);
      else if (!t.self) hidden++;
      if (['mask', 'clipPath', 'filter', 'pattern'].includes(t.name)) ignored.add(t.name);
      continue;
    }
    if (hidden) continue;
    if (t.close) {
      if (stack.length > 1 && stack[stack.length - 1].name === t.name) stack.pop();
      continue;
    }
    const up = stack[stack.length - 1];
    const style = { ...up.style };
    for (const k of INHERITED) if (t.attrs[k] !== undefined && t.attrs[k] !== 'inherit') style[k] = t.attrs[k];
    const m = t.attrs.transform ? mul(up.m, transformOf(t.attrs.transform)) : up.m;
    const opacity = up.opacity * (t.attrs.opacity !== undefined ? Math.max(0, Math.min(1, pct(t.attrs.opacity, 1))) : 1);
    if (t.name === 'svg' || t.name === 'g' || t.name === 'a') {
      if (!t.self) stack.push({ name: t.name, style, m, opacity });
      continue;
    }
    if (!DRAWN.has(t.name)) {
      ignored.add(t.name);
      continue;
    }
    if (style.visibility === 'hidden' || t.attrs.display === 'none') continue;
    const d = shapePath(t.name, t.attrs);
    if (!d) continue;
    const contours = move(parsePath(d), m);
    points += contours.reduce((n, c) => n + c.points.length, 0);
    if (points > MAX_POINTS) throw new SvgError(`The drawing has more than ${MAX_POINTS} points: simplify it`);
    const fill = t.name === 'line' ? 'transparent' : paint(style.fill, opacity * pct(style['fill-opacity'], 1), opacity < 1 ? readColor('#000000', opacity) : '#000000');
    const stroke = paint(style.stroke, opacity * pct(style['stroke-opacity'], 1), 'transparent');
    const strokeWidth = stroke === 'transparent' ? 0 : len(style['stroke-width'], 1) * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
    if (fill === 'transparent' && !strokeWidth) continue;
    parts.push({ contours, rule: style['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero', fill, stroke, strokeWidth, ...(t.attrs.id ? { name: partName(t.attrs.id) } : {}) });
  }
  if (!parts.length) throw new SvgError(`The SVG has nothing that can be drawn${ignored.size ? ` (it has ${[...ignored].join(', ')})` : ''}. Use path, rect, circle, ellipse, line, polyline, polygon, g`);
  return { parts, ignored: [...ignored] };
}

// ---- measuring ------------------------------------------------------------------------------

const cubicAt = (a, b, c, d, t) => {
  const m = 1 - t;
  return m * m * m * a + 3 * m * m * t * b + 3 * m * t * t * c + t * t * t * d;
};

/** The segments of a contour: [from, to] points, with the closing one when it is closed. */
const segments = (c) => {
  const out = c.points.slice(1).map((p, i) => [c.points[i], p]);
  if (c.closed && c.points.length > 2) out.push([c.points[c.points.length - 1], c.points[0]]);
  return out;
};

/** A contour as a polyline, `n` steps per curve. */
export function flatten(contour, n = 24) {
  const out = [[contour.points[0].x, contour.points[0].y]];
  for (const [a, b] of segments(contour)) {
    if (!(a.ox || a.oy || b.ix || b.iy)) out.push([b.x, b.y]);
    else for (let i = 1; i <= n; i++) out.push([cubicAt(a.x, a.x + a.ox, b.x + b.ix, b.x, i / n), cubicAt(a.y, a.y + a.oy, b.y + b.iy, b.y, i / n)]);
  }
  return out;
}

/** The box around contours: { x, y, w, h }. */
export function boundsOf(contours) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const c of contours) {
    for (const [x, y] of flatten(c)) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const r5 = (n) => Math.round(n * 1e5) / 1e5;

/** Contours moved into a box's -0.5..0.5 space, as shapes and masks store them. */
export function intoBox(contours, box) {
  const w = box.w || 1, h = box.h || 1, cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  return contours.map((c) => ({
    closed: c.closed,
    points: c.points.map((p) => ({ x: r5((p.x - cx) / w), y: r5((p.y - cy) / h), ix: r5(p.ix / w), iy: r5(p.iy / h), ox: r5(p.ox / w), oy: r5(p.oy / h) })),
  }));
}
