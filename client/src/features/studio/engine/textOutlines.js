/*
 * Text as outlines (Create Shapes / Masks from Text): the glyphs' own curves, read from the font
 * file with fontkit and laid exactly on the letters as the text is drawn now (textPieces gives
 * where each letter sits, so kerning, letter spacing, alignment, boxes and text on a path match).
 *
 * The font file: an uploaded font from the project (doc.fonts), else the Google font's files for
 * the right weight and style (Google splits a family into files by script; each letter takes the
 * first file that has it). Letters the text's font doesn't have come from its Hindi font and Noto
 * Sans Devanagari, as the browser does. fontkit (about 650 KB) loads only when this is used.
 *
 *   const r = await textOutlines(s, doc);   // { glyphs: [{ text, contours }], missing: [chars] }
 *
 * Contours: [{ points: [{ x, y, ix, iy, ox, oy }], closed: true }] in design units (1080 = frame
 * height) from the text clip's middle; handles relative to their point, as shapes and masks keep them.
 */
import { googleFontCatalog } from '@/features/brand/fonts';
import { getBlob } from '../media';
import { googleSheet, runFont, variantKey } from './fontVariants';
import { fontString, textPieces } from './draw';

let fontkit = null;
const loadFontkit = () => (fontkit ||= import('fontkit').then((m) => m.default || m));

const opened = new Map(); // key -> Promise<font | null>
const sheets = new Map(); // css url -> Promise<faces>

function openFont(key, bytes) {
  if (!opened.has(key)) {
    opened.set(key, (async () => {
      const fk = await loadFontkit();
      const buf = new Uint8Array(await bytes());
      const f = fk.create(buf);
      return f?.fonts ? f.fonts[0] : f; // a collection: its first font
    })().catch((e) => {
      console.warn('[outlines] font failed', key, e);
      return null;
    }));
  }
  return opened.get(key);
}

// ---- Google Fonts -------------------------------------------------------------------------------

/** "U+0000-00FF, U+0131, U+4??" -> [[from, to]] */
function parseRanges(text) {
  if (!text) return [[0, 0x10ffff]];
  return text.split(',').map((r) => {
    const t = r.trim().replace(/^U\+/i, '');
    if (t.includes('?')) return [parseInt(t.replace(/\?/g, '0'), 16), parseInt(t.replace(/\?/g, 'F'), 16)];
    const [a, b] = t.split('-');
    return [parseInt(a, 16), parseInt(b || a, 16)];
  });
}

/** The @font-face rules of a css2 stylesheet: [{ url, ranges }] */
function parseFaces(css, italic) {
  const out = [];
  for (const m of css.matchAll(/@font-face\s*{([^}]*)}/g)) {
    const body = m[1];
    if (italic !== undefined && /font-style:\s*italic/.test(body) !== italic) continue;
    const url = body.match(/src:\s*url\(([^)]+)\)/)?.[1]?.replace(/["']/g, '');
    if (url) out.push({ url, ranges: parseRanges(body.match(/unicode-range:\s*([^;]+);/)?.[1]) });
  }
  return out;
}

/** The style of `family` nearest to weight / italic that Google has: { weight, italic } or null. */
async function nearestStyle(family, weight, italic) {
  const cat = await googleFontCatalog().catch(() => null);
  const known = cat?.byFamily.get(family.toLowerCase());
  if (!known) return null;
  const styles = (known.variants.length ? known.variants : ['400']).map((v) => ({ weight: parseInt(v, 10) || 400, italic: v.endsWith('i') }));
  const same = styles.filter((v) => v.italic === !!italic);
  const list = same.length ? same : styles;
  list.sort((a, b) => Math.abs(a.weight - weight) - Math.abs(b.weight - weight));
  return { family: known.family, ...list[0] };
}

async function googleFaces(family, weight, italic, axes) {
  const st = await nearestStyle(family, weight, italic);
  if (!st) return [];
  const name = encodeURIComponent(st.family).replace(/%20/g, '+');
  const url = axes ? await googleSheet(st.family, Object.entries(axes)) : `https://fonts.googleapis.com/css2?family=${name}:${st.italic ? `ital,wght@1,${st.weight}` : `wght@${st.weight}`}&display=swap`;
  if (!sheets.has(url)) {
    sheets.set(url, fetch(url).then((r) => (r.ok ? r.text() : '')).then((css) => parseFaces(css, axes && /ital/.test(url) ? !!st.italic : undefined)).catch(() => []));
  }
  return (await sheets.get(url)).map((f) => ({
    key: f.url,
    ranges: f.ranges,
    bytes: () => fetch(f.url).then((r) => {
      if (!r.ok) throw new Error(`font file ${r.status}`);
      return r.arrayBuffer();
    }),
  }));
}

// ---- which font draws a letter -----------------------------------------------------------------

const IGNORABLE = (cp) => cp === 0x200c || cp === 0x200d || (cp >= 0xfe00 && cp <= 0xfe0f);

/** The fonts the text's letters can come from, in order: [{ ranges, font: () => Promise }] */
async function fontChain(s, doc) {
  const families = [...new Set([s.font, s.hiFont, 'Noto Sans Devanagari'].filter(Boolean))];
  const weight = s.weight || 700;
  const vary = variantKey(s) ? s.axes || {} : null;
  const chain = [];
  for (const family of families) {
    const custom = (doc?.fonts || []).find((f) => f.kind === 'custom' && f.mediaId && f.family === family);
    if (custom) {
      chain.push({ ranges: [[0, 0x10ffff]], weight, axes: vary, load: () => openFont(`custom:${custom.mediaId}`, async () => (await getBlob(custom.mediaId)).arrayBuffer()) });
      continue;
    }
    for (const f of await googleFaces(family, weight, s.italic, family === s.font ? vary : null)) chain.push({ ranges: f.ranges, weight, axes: family === s.font ? vary : null, load: () => openFont(f.key, f.bytes) });
  }
  return chain;
}

const covers = (ranges, cp) => ranges.some(([a, b]) => cp >= a && cp <= b);

/** The OpenType features (tags) in a font's own file, or null when the file can't be read. */
export async function fontFeatures(family, doc) {
  const file = (await fontChain({ font: family, weight: 400 }, doc)).find((f) => covers(f.ranges, 65));
  const font = await file?.load();
  if (!font) return null;
  const tags = new Set(font.availableFeatures);
  if (font.directory?.tables?.kern) tags.add('kern');
  return tags;
}

/**
 * font.getVariation() reads a compressed file (WOFF2, what Google serves) as if it were a plain one
 * and finds no tables in it, and fontkit never bends such a file's glyphs. Here the new font shares
 * the tables already read, and each glyph's points are moved as the file says for these settings.
 */
function variation(font, settings) {
  if (font.type !== 'WOFF2') return font.getVariation(settings);
  // read once the way it is, so its glyphs are unpacked before anything varies
  void font.getGlyph(1)?.path;
  const proto = Object.getPrototypeOf(font);
  // (what the font worked out for its own shapes is kept on it under the names of the class's getters)
  const out = Object.create(proto, Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(font)).filter(([k]) => !(k in proto))));
  out.variationCoords = font.fvar.axis.map((a) => settings[a.axisTag.trim()] ?? a.defaultValue);
  out._glyphs = {};
  const point = (x, y, onCurve = true, endContour = true) => ({ x, y, onCurve, endContour, copy() { return point(this.x, this.y, this.onCurve, this.endContour); } });
  // (four more points stand for a glyph's margins: they only have to be there)
  const move = (id, pts) => {
    const all = [...pts, ...Array.from({ length: 4 }, () => point(0, 0))];
    out._variationProcessor.transformPoints(id, all);
    return all.slice(0, -4);
  };
  out._getBaseGlyph = function base(id, characters = []) {
    if (this._glyphs[id]) return this._glyphs[id];
    const g = proto._getBaseGlyph.call(this, id, characters);
    const raw = font._transformedGlyphs?.[id];
    if (g && raw) {
      let done = null;
      g._decode = () => (done ||= raw.numberOfContours > 0
        ? { ...raw, points: move(id, raw.points.map((p) => point(p.x, p.y, p.onCurve, p.endContour))) }
        : raw.components
          ? { ...raw, components: move(id, raw.components.map((c) => point(c.dx, c.dy))).map((p, i) => ({ ...raw.components[i], dx: p.x, dy: p.y })) }
          : raw);
    }
    return g;
  };
  return out;
}

/** A variable font set to the text's weight and axes (Google serves some families as variable fonts). */
function atWeight(font, weight, axes) {
  const has = font?.variationAxes || {};
  const want = Object.entries({ ...axes, wght: weight }).filter(([k]) => has[k]).map(([k, v]) => [k, Math.max(has[k].min, Math.min(has[k].max, Number(v)))]);
  if (!want.length) return font;
  const key = JSON.stringify(want);
  font._atWeight ||= new Map();
  if (!font._atWeight.has(key)) font._atWeight.set(key, variation(font, Object.fromEntries(want)));
  return font._atWeight.get(key);
}

async function fontFor(chain, text) {
  const cps = [...text].map((c) => c.codePointAt(0)).filter((cp) => !IGNORABLE(cp));
  for (const link of chain) {
    if (!cps.every((cp) => covers(link.ranges, cp))) continue;
    const font = await link.load();
    if (font && cps.every((cp) => font.hasGlyphForCodePoint(cp))) return atWeight(font, link.weight, link.axes);
  }
  return null;
}

// ---- outlines ----------------------------------------------------------------------------------

/** fontkit path commands -> contours, each point put through map(x, y). */
function toContours(commands, map) {
  const out = [];
  let pts = null;
  const close = () => {
    if (!pts || pts.length < 2) return (pts = null);
    const a = pts[0], z = pts[pts.length - 1];
    if (Math.hypot(a.x - z.x, a.y - z.y) < 1e-6) {
      a.ix = z.ix;
      a.iy = z.iy;
      pts.pop();
    }
    if (pts.length >= 2) out.push({ points: pts, closed: true });
    pts = null;
  };
  const P = (x, y) => {
    const [X, Y] = map(x, y);
    return { x: X, y: Y, ix: 0, iy: 0, ox: 0, oy: 0 };
  };
  for (const { command, args } of commands) {
    if (command === 'moveTo') {
      close();
      pts = [P(args[0], args[1])];
    } else if (!pts) continue;
    else if (command === 'lineTo') pts.push(P(args[0], args[1]));
    else if (command === 'quadraticCurveTo') {
      const p0 = pts[pts.length - 1], c = P(args[0], args[1]), p = P(args[2], args[3]);
      // a quadratic curve is a cubic with its handles 2/3 of the way to the control point
      p0.ox = ((c.x - p0.x) * 2) / 3;
      p0.oy = ((c.y - p0.y) * 2) / 3;
      p.ix = ((c.x - p.x) * 2) / 3;
      p.iy = ((c.y - p.y) * 2) / 3;
      pts.push(p);
    } else if (command === 'bezierCurveTo') {
      const p0 = pts[pts.length - 1], c1 = P(args[0], args[1]), c2 = P(args[2], args[3]), p = P(args[4], args[5]);
      p0.ox = c1.x - p0.x;
      p0.oy = c1.y - p0.y;
      p.ix = c2.x - p.x;
      p.iy = c2.y - p.y;
      pts.push(p);
    } else if (command === 'closePath') close();
  }
  close();
  return out;
}

/** Signed area of a contour's points (the curves left out: enough to tell its direction and size). */
export function contourArea(c) {
  let a = 0;
  const p = c.points;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j].x - p[i].x) * (p[j].y + p[i].y);
  return a / 2;
}

/**
 * The outlines of text style `s` (a text clip's `text`), as drawn now. doc: the project (its
 * uploaded fonts). Returns { glyphs: [{ text, contours }], missing: [letters no font had] }.
 */
export async function textOutlines(s, doc) {
  const { size, pieces } = textPieces(s, 'chars');
  if (!pieces.length) return { glyphs: [], missing: [] };
  // where the canvas puts the alphabetic baseline below the middle line it draws on
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = fontString(s, size);
  ctx.textBaseline = 'alphabetic';
  const up = ctx.measureText('H').actualBoundingBoxAscent;
  ctx.textBaseline = 'middle';
  const drop = up - ctx.measureText('H').actualBoundingBoxAscent;

  const chains = new Map();
  const glyphs = [], missing = [];
  for (const p of pieces) {
    // a word with a style of its own: its font and size, on the same baseline
    const run = p.runs?.list[0];
    const { font: family = s.font, weight = s.weight, italic = s.italic, size: times = 1, shift = 0 } = run || {};
    const key = [family, weight, italic].join('|');
    if (!chains.has(key)) chains.set(key, await fontChain(runFont(s, run), doc));
    const font = await fontFor(chains.get(key), p.text);
    if (!font) {
      missing.push(p.text);
      continue;
    }
    // small capitals: the font's own, or its capitals at 70% as the browser makes them
    const own = s.caps === 'small' && font.availableFeatures?.includes('smcp');
    const made = s.caps === 'small' && !own && p.text !== p.text.toUpperCase();
    const k = ((size * times) / font.unitsPerEm) * (made ? 0.7 : 1);
    // shaped as the browser shapes it (Devanagari conjuncts and matras join up)
    const shaped = font.layout(made ? p.text.toUpperCase() : p.text, { ...Object.fromEntries(Object.entries(s.features || {}).map(([t, v]) => [t, !!v])), ...(own ? { smcp: true } : {}) });
    const rad = (p.a * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    // in the letter's own frame: x from its left edge, y down from the middle line
    const place = (lx, ly) => {
      const x = lx - p.pw / 2, y = ly;
      return [p.gx + x * cos - y * sin, p.gy + x * sin + y * cos];
    };
    let pen = 0;
    const contours = [];
    shaped.glyphs.forEach((g, i) => {
      const pos = shaped.positions[i];
      const gx = pen + pos.xOffset * k, gy = drop - shift * size - pos.yOffset * k;
      contours.push(...toContours(g.path.commands, (x, y) => place(gx + x * k, gy - y * k)));
      pen += pos.xAdvance * k;
    });
    if (contours.length) glyphs.push({ text: p.text, contours, ...(run?.color !== undefined ? { color: run.color } : {}) });
  }
  return { glyphs, missing };
}

/** Bounds of contours (points and their handles): { x0, y0, x1, y1 } */
export function contourBounds(contours) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of contours) for (const p of c.points) {
    for (const [x, y] of [[p.x, p.y], [p.x + p.ix, p.y + p.iy], [p.x + p.ox, p.y + p.oy]]) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return { x0, y0, x1, y1 };
}
