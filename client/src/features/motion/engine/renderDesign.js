/*
 * The motion engine: draws one caption of a caption design on a 2D canvas at time t.
 *
 * Used by the admin designer, the gallery cards, the Studio preview and the Studio export,
 * so there is exactly one definition of how a design looks and moves. It only needs a
 * canvas context, the design (shared/design/captionDesign.js), the user's caption style and
 * a caption { start, end, words: [{ word, start, end, tag? }] } in seconds.
 *
 * Order of work for every frame:
 *   1. look     each word's look: the word styles whose rule matches, merged in list order
 *   2. layout   lines and word slots, measured with the look's font (speech-dependent styles
 *               don't move the layout, so text never jumps while it is being spoken)
 *   3. motion   every enabled track sampled for the block, each line, word and letter
 *   4. paint    plates, then per word: box, shadows / extrusion, strokes, fill
 *
 * Distances in a design are px on a 1080x1920 frame; everything is scaled by H / 1920.
 */
import {
  MOTION_PROPS,
  captionFontStack,
  captionFontWeight,
  containsDevanagari,
  effectiveCaptionFont,
  fontLineHeight,
  getActiveWordIndex,
  resolveColor,
  splitWordsIntoLines,
} from '@framity/shared';
import { easeFn } from './easing';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const DEG = Math.PI / 180;

const hexA = (hex, a) => {
  const h = String(hex || '#ffffff').replace('#', '');
  const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
  const n = parseInt(f, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${clamp(a, 0, 1)})`;
};

// ---- 1. looks ------------------------------------------------------------------------------

const normWord = (w) => String(w || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const NUMBER_RE = /[\d₹$€£%]/;

function targetMatches(m, ctx) {
  const { word, index, words, lineOf, lines, longest } = ctx;
  switch (m.target) {
    case 'all': return true;
    case 'keywords': {
      const w = normWord(word.word);
      return !!w && (m.words || []).some((k) => normWord(k) === w);
    }
    case 'tagged': return word.tag === ctx.styleId || (Array.isArray(word.tags) && word.tags.includes(ctx.styleId));
    case 'emphasis': return index === longest;
    case 'numbers': return NUMBER_RE.test(word.word);
    case 'long': return normWord(word.word).length >= (m.minChars || 7);
    case 'first': return index === 0;
    case 'last': return index === words.length - 1;
    case 'lineFirst': return lines[lineOf[index]]?.[0] === index;
    case 'lineLast': { const l = lines[lineOf[index]]; return l?.[l.length - 1] === index; }
    case 'nth': return (index - (m.offset || 0)) % Math.max(1, m.every || 2) === 0 && index >= (m.offset || 0);
    default: return false;
  }
}

const stateMatches = (state, s) =>
  state === 'any' || !state ? true
    : state === 'active' ? s === 'active'
      : state === 'spoken' ? s === 'spoken'
        : state === 'upcoming' ? s === 'upcoming'
          : state === 'idle' ? s !== 'active' : false;

/** Later sections replace earlier ones; font and transform merge key by key. */
function mergeLook(into, look) {
  if (!look) return into;
  if (look.font) into.font = { ...into.font, ...look.font };
  if (look.transform) into.transform = { ...into.transform, ...look.transform };
  if (look.fill) into.fill = look.fill;
  if (look.strokes) into.strokes = look.strokes;
  if (look.shadows) into.shadows = look.shadows;
  if (look.box !== undefined) into.box = look.box;
  if (look.opacity !== undefined) into.opacity = look.opacity;
  if (look.blur !== undefined) into.blur = look.blur;
  if (look.sweep !== undefined) into.sweep = look.sweep;
  return into;
}

const emptyLook = () => ({ font: {}, transform: {}, fill: { type: 'solid', color: '$text' }, strokes: [], shadows: [], box: null, opacity: 100, blur: 0, sweep: null });

const lerp = (a, b, p) => a + (b - a) * p;
const rgb = (hex) => {
  const h = String(hex).replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mixHex = (a, b, p) => {
  const x = rgb(a), y = rgb(b);
  return `#${x.map((v, i) => Math.round(lerp(v, y[i], p)).toString(16).padStart(2, '0')).join('')}`;
};
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Part of the way (p 0..1) from look a to look b. What can't be mixed (the font, the karaoke fill) is b's. */
function mixLooks(a, b, p, style) {
  const col = (x, y) => mixHex(resolveColor(x, style), resolveColor(y, style), p);
  const out = { ...b, opacity: lerp(a.opacity ?? 100, b.opacity ?? 100, p), blur: lerp(a.blur || 0, b.blur || 0, p) };
  const linear = a.fill.type === 'linear' || b.fill.type === 'linear';
  const second = (f) => (f.type === 'linear' ? f.color2 ?? '$highlight' : f.color);
  out.fill = {
    type: linear ? 'linear' : 'solid', color: col(a.fill.color, b.fill.color), color2: col(second(a.fill), second(b.fill)),
    angle: (b.fill.type === 'linear' ? b.fill : a.fill).angle, opacity: lerp(a.fill.opacity ?? 100, b.fill.opacity ?? 100, p),
  };
  const ta = a.transform, tb = b.transform;
  out.transform = {
    x: lerp(ta.x || 0, tb.x || 0, p), y: lerp(ta.y || 0, tb.y || 0, p), scale: lerp(ta.scale ?? 100, tb.scale ?? 100, p),
    rotation: lerp(ta.rotation || 0, tb.rotation || 0, p), skew: lerp(ta.skew || 0, tb.skew || 0, p),
  };
  if ((a.font.family || '') === (b.font.family || '')) out.font = { ...b.font, sizeScale: lerp(a.font.sizeScale ?? 100, b.font.sizeScale ?? 100, p) };
  const faded = (list, k) => list.map((s) => ({ ...s, opacity: (s.opacity ?? 100) * k }));
  if (!same(a.shadows, b.shadows)) out.shadows = [...faded(a.shadows, 1 - p), ...faded(b.shadows, p)];
  if (!same(a.strokes, b.strokes)) {
    out.strokes = a.strokes.length === b.strokes.length
      ? b.strokes.map((s, i) => ({ color: col(a.strokes[i].color, s.color), width: lerp(a.strokes[i].width, s.width, p), opacity: lerp(a.strokes[i].opacity ?? 100, s.opacity ?? 100, p) }))
      : [...faded(a.strokes, 1 - p), ...faded(b.strokes, p)];
  }
  if (!same(a.box, b.box)) {
    if (a.box && b.box) out.box = { ...b.box, color: col(a.box.color, b.box.color), opacity: lerp(a.box.opacity ?? 100, b.box.opacity ?? 100, p) };
    else out.box = { ...(a.box || b.box), opacity: ((a.box || b.box).opacity ?? 100) * (b.box ? p : 1 - p) };
  }
  return out;
}

// ---- 3. motion sampling --------------------------------------------------------------------

/** Values of one track at `ms` into it: { prop: value } for every prop the track animates. */
export function sampleTrack(track, ms) {
  const p = track.duration > 0 ? ms / track.duration : 1;
  const keys = track.keys;
  const props = new Set();
  for (const k of keys) for (const name in k.v) props.add(name);
  const out = {};
  for (const prop of props) {
    let prev = null, next = null;
    for (const k of keys) {
      if (k.v[prop] === undefined) continue;
      if (k.t <= p) prev = k;
      else if (!next) next = k;
    }
    if (!prev) out[prop] = next.v[prop];
    else if (!next) out[prop] = prev.v[prop];
    else {
      const f = (p - prev.t) / Math.max(1e-6, next.t - prev.t);
      out[prop] = prev.v[prop] + (next.v[prop] - prev.v[prop]) * easeFn(prev.ease)(f);
    }
  }
  return out;
}

const identity = () => ({ x: 0, y: 0, scale: 1, sx: 1, sy: 1, rot: 0, skew: 0, alpha: 1, blur: 0, tracking: 0 });

function accumulate(acc, v) {
  if (v.x !== undefined) acc.x += v.x;
  if (v.y !== undefined) acc.y += v.y;
  if (v.scale !== undefined) acc.scale *= Math.max(0, v.scale) / 100;
  if (v.scaleX !== undefined) acc.sx *= Math.max(0, v.scaleX) / 100;
  if (v.scaleY !== undefined) acc.sy *= Math.max(0, v.scaleY) / 100;
  if (v.rotation !== undefined) acc.rot += v.rotation;
  if (v.skew !== undefined) acc.skew += v.skew;
  if (v.opacity !== undefined) acc.alpha *= clamp(v.opacity / 100, 0, 1);
  if (v.blur !== undefined) acc.blur += Math.max(0, v.blur);
  if (v.tracking !== undefined) acc.tracking += v.tracking;
  return acc;
}

const seeded = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** Stagger rank of unit i out of n for an order. */
function rankOf(order, i, n, seed) {
  switch (order) {
    case 'reverse': return n - 1 - i;
    case 'center': return Math.abs(i - (n - 1) / 2);
    case 'edges': return (n - 1) / 2 - Math.abs(i - (n - 1) / 2);
    case 'random': {
      const ids = Array.from({ length: n }, (_, k) => k).sort((a, b) => seeded(a + seed) - seeded(b + seed));
      return ids.indexOf(i);
    }
    default: return i;
  }
}
const maxRank = (order, n) => (order === 'center' || order === 'edges' ? (n - 1) / 2 : n - 1);

/** ms into the track for one unit. */
function localTime(track, tMs, capStart, capEnd, rank, n, spokenAt) {
  const st = rank * (track.stagger || 0);
  const delay = track.delay || 0;
  switch (track.trigger) {
    case 'captionOut':
      return tMs - (capEnd - delay - track.duration - (maxRank(track.order, n) - rank) * (track.stagger || 0));
    case 'wordActive':
      return tMs - spokenAt - delay - st;
    case 'loop': {
      const period = Math.max(1, track.duration + (track.gap || 0));
      const raw = tMs - capStart - delay - st;
      const m = ((raw % period) + period) % period;
      return Math.min(m, track.duration);
    }
    default:
      return tMs - capStart - delay - st;
  }
}

// ---- 2. layout -----------------------------------------------------------------------------

function fontOf(look, style, text, scale, uppercaseText) {
  const family = look.font.family || style.fontFamily;
  const real = effectiveCaptionFont(family, text);
  const weight = captionFontWeight(real, look.font.weight ?? style.fontWeight);
  const size = style.fontSize * ((look.font.sizeScale ?? 100) / 100) * scale;
  const italic = look.font.italic ?? style.italic;
  const tracking = containsDevanagari(text) ? 0 : (look.font.tracking ?? style.letterSpacing ?? 0) * scale;
  return {
    css: `${italic ? 'italic ' : ''}${weight} ${size}px ${captionFontStack(family)}`,
    family: real,
    weight,
    size,
    tracking,
    lineH: size * fontLineHeight(real, weight),
    text: uppercaseText(text, look),
  };
}

const graphemes = (s) => {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map((g) => g.segment);
  return [...s];
};

// ---- 4. paint ------------------------------------------------------------------------------

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, rr);
  else ctx.rect(x, y, w, h);
}

function fillStyleFor(ctx, look, style, x0, y0, w, h) {
  const { fill, sweep } = look;
  const a0 = (fill?.opacity ?? 100) / 100;
  const paint = (hex) => (a0 >= 1 ? hex : hexA(hex, a0));
  const c1 = paint(resolveColor(fill?.color ?? '$text', style));
  if (sweep && look.sung > 0) {
    const on = resolveColor(sweep.color, style);
    if (look.sung >= 1) return on;
    const soft = (sweep.soft ?? 10) / 100;
    const at = look.sung * (1 + 2 * soft) - soft;
    const g = ctx.createLinearGradient(x0, 0, x0 + w, 0);
    const a = clamp(at - soft, 0, 1);
    g.addColorStop(0, at - soft > 0 ? on : mixHex(on, resolveColor(fill?.color ?? '$text', style), clamp((soft - at) / (2 * soft || 1), 0, 1)));
    g.addColorStop(a, on);
    g.addColorStop(clamp(at + soft, a, 1), c1);
    return g;
  }
  if (fill?.type !== 'linear') return c1;
  const c2 = paint(resolveColor(fill.color2 ?? '$highlight', style));
  const a = ((fill.angle ?? 90) - 90) * DEG; // 90° = top -> bottom, like CSS
  const cx = x0 + w / 2, cy = y0 + h / 2;
  const len = (Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a))) / 2;
  const dx = Math.cos(a) * len, dy = Math.sin(a) * len;
  const g = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
  g.addColorStop(0, c1);
  g.addColorStop(1, c2);
  return g;
}

/** Text with every layer of a look, baseline at (x, y). */
function paintGlyphs(ctx, text, x, y, look, style, scale, box) {
  const strokes = [...(look.strokes || [])].filter((s) => s.width > 0).sort((a, b) => b.width - a.width);
  const maxStroke = strokes[0] ? strokes[0].width * scale * 2 : 0;
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  for (const sh of look.shadows || []) {
    const col = hexA(resolveColor(sh.color, style), (sh.opacity ?? 80) / 100);
    if (sh.depth > 0) {
      // solid extrusion: copies stepped along the shadow direction
      const len = Math.hypot(sh.x, sh.y) || 1;
      const ux = sh.x === 0 && sh.y === 0 ? 0 : sh.x / len, uy = sh.x === 0 && sh.y === 0 ? 1 : sh.y / len;
      const steps = Math.max(1, Math.round(sh.depth * scale));
      ctx.fillStyle = col;
      ctx.strokeStyle = col;
      for (let i = steps; i >= 1; i--) {
        const ox = ux * i, oy = uy * i;
        if (maxStroke) { ctx.lineWidth = maxStroke; ctx.strokeText(text, x + ox, y + oy); }
        ctx.fillText(text, x + ox, y + oy);
      }
      continue;
    }
    // canvas shadows ignore the transform, so scale them to device pixels by hand
    const m = ctx.getTransform();
    const k = Math.hypot(m.a, m.b) || 1;
    ctx.save();
    ctx.shadowColor = col;
    ctx.shadowBlur = sh.blur * scale * k;
    ctx.shadowOffsetX = sh.x * scale * k;
    ctx.shadowOffsetY = sh.y * scale * k;
    ctx.fillStyle = col;
    ctx.strokeStyle = col;
    if (maxStroke) { ctx.lineWidth = maxStroke; ctx.strokeText(text, x, y); }
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  for (const s of strokes) {
    ctx.strokeStyle = hexA(resolveColor(s.color, style), (s.opacity ?? 100) / 100);
    ctx.lineWidth = s.width * scale * 2; // half of a canvas stroke sits under the fill
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = fillStyleFor(ctx, look, style, box.x, box.y, box.w, box.h);
  ctx.fillText(text, x, y);
}

function paintBox(ctx, b, x, y, w, h, size, style, scale) {
  const col = hexA(resolveColor(b.color, style), (b.opacity ?? 100) / 100);
  const px = b.padX * scale, py = b.padY * scale;
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  if (b.rotation) ctx.rotate(b.rotation * DEG);
  ctx.fillStyle = col;
  if (b.shape === 'underline') {
    const bh = Math.max(2, size * 0.12);
    roundRect(ctx, -w / 2 - px, h / 2 - bh + py * 0.5, w + px * 2, bh, b.radius * scale);
  } else if (b.shape === 'marker') {
    const mh = h * 0.42;
    roundRect(ctx, -w / 2 - px, h / 2 - mh - h * 0.12, w + px * 2, mh, b.radius * scale);
  } else {
    roundRect(ctx, -w / 2 - px, -h / 2 - py, w + px * 2, h + py * 2, b.radius * scale);
  }
  ctx.fill();
  ctx.restore();
}

/**
 * Blur what is drawn next (until restore). A canvas filter works on everything inside the clip, so
 * without one a single blurred letter costs a blur of the whole frame: clip to the text and its reach.
 */
function blurWithin(ctx, px, x, y, w, h, size, look, scale) {
  let reach = px * 3 + size * 0.7; // script letters hang out of their box
  if (look.box) reach = Math.max(reach, px * 3 + Math.max(look.box.padX, look.box.padY) * scale + size * 0.7);
  for (const sh of look.shadows || []) reach = Math.max(reach, px * 3 + (Math.max(Math.abs(sh.x), Math.abs(sh.y)) + (sh.blur || 0) * 1.5 + (sh.depth || 0)) * scale);
  ctx.beginPath();
  ctx.rect(x - reach, y - reach, w + reach * 2, h + reach * 2);
  ctx.clip();
  ctx.filter = `blur(${px.toFixed(2)}px)`;
}

function applyPose(ctx, pose, cx, cy, scale) {
  ctx.translate(cx + pose.x * scale, cy + pose.y * scale);
  if (pose.rot) ctx.rotate(pose.rot * DEG);
  if (pose.skew) ctx.transform(1, 0, Math.tan(clamp(pose.skew, -80, 80) * DEG), 1, 0, 0);
  const sx = pose.scale * pose.sx, sy = pose.scale * pose.sy;
  if (sx !== 1 || sy !== 1) ctx.scale(sx || 0.0001, sy || 0.0001);
  ctx.translate(-cx, -cy);
  ctx.globalAlpha *= pose.alpha;
}

const merge = (a, b) => ({
  x: a.x + b.x, y: a.y + b.y, scale: a.scale * b.scale, sx: a.sx * b.sx, sy: a.sy * b.sy,
  rot: a.rot + b.rot, skew: a.skew + b.skew, alpha: a.alpha * b.alpha, blur: a.blur + b.blur, tracking: a.tracking + b.tracking,
});

// ---- entry point ---------------------------------------------------------------------------

/**
 * Draw caption `caption` of `design` at time t (seconds, same clock as the words).
 * `style` is the user's caption style (position, size, colours, grouping).
 * Returns the static layout in canvas px for hit-testing:
 *   { x0, y0, x1, y1, cx, cy, words: [{ index, text, x0, y0, x1, y1, styles: [ids] }] }
 *
 * opts.captions / opts.index: all captions and which one this is, for designs that also show the
 * lines before and after it (design.context).
 */
export function drawDesignCaption(ctx, design, style, caption, t, W, H, opts = {}) {
  if (!caption?.words?.length) return null;
  if (design.context && opts.captions && !opts.ghost) return drawWithContext(ctx, design, style, caption, t, W, H, opts);
  const { ghost } = opts; // a line that isn't being sung: { state, dy, alpha, blur, scale, still }
  const scale = H / 1920;
  const words = caption.words;
  const lines = splitWordsIntoLines(words, style.maxWordsPerLine, style.maxCharsPerLine);
  const lineOf = [];
  lines.forEach((l, li) => l.forEach((wi) => (lineOf[wi] = li)));
  const activeIndex = getActiveWordIndex(caption, t);
  let longest = 0;
  words.forEach((w, i) => { if (normWord(w.word).length > normWord(words[longest].word).length) longest = i; });

  const uppercaseText = (text, look) => {
    const up = look.font.uppercase ?? style.uppercase;
    return up ? text.toLocaleUpperCase() : text;
  };

  // 1. looks: layout look (rules that ignore speech) and the full look right now
  const wordStyles = (design.wordStyles || []).filter((ws) => ws.enabled !== false);
  const info = words.map((word, index) => {
    const state = ghost?.state || (index === activeIndex ? 'active' : t >= word.start ? 'spoken' : 'upcoming');
    const layoutLook = emptyLook();
    let look = emptyLook();
    const wears = [];
    for (const ws of wordStyles) {
      const m = ws.match || { target: 'all', state: 'any' };
      if (!targetMatches(m, { word, index, words, lineOf, lines, longest, styleId: ws.id })) continue;
      if ((m.state || 'any') === 'any') { mergeLook(layoutLook, ws.look); }
      if (stateMatches(m.state, state)) { mergeLook(look, ws.look); wears.push(ws.id); }
    }
    if (design.smooth > 0 && !ghost?.state && state !== 'upcoming') {
      // on its way from the look it had before
      const since = (t - (state === 'active' ? word.start : words[index + 1]?.start ?? t)) * 1000;
      if (since >= 0 && since < design.smooth) {
        const from = emptyLook();
        const was = state === 'active' ? 'upcoming' : 'active';
        for (const ws of wordStyles) {
          const m = ws.match || {};
          if (targetMatches(m, { word, index, words, lineOf, lines, longest, styleId: ws.id }) && stateMatches(m.state, was)) mergeLook(from, ws.look);
        }
        look = mixLooks(from, look, easeFn('easeInOut')(since / design.smooth), style);
      }
    }
    if (look.sweep) {
      const end = Math.max(word.start + 0.06, Math.min(word.end ?? Infinity, words[index + 1]?.start ?? Infinity));
      look.sung = state === 'upcoming' ? 0 : state === 'spoken' ? 1 : clamp((t - word.start) / (end - word.start), 0, 1);
    }
    return { word, index, state, layoutLook, look, wears };
  });

  // 2. layout
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const measure = (font, text) => {
    ctx.font = font.css;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${font.tracking}px`;
    const m = ctx.measureText(text);
    return { w: m.width, asc: m.fontBoundingBoxAscent ?? font.size * 0.8, desc: m.fontBoundingBoxDescent ?? font.size * 0.2 };
  };
  const lineGap = (style.lineSpacing ?? 1.1) / 1.1;
  const layLine = (line, mul) => {
    const items = line.map((wi) => {
      const it = info[wi];
      const font = fontOf(it.layoutLook, mul === 1 ? style : { ...style, fontSize: style.fontSize * mul }, it.word.word, scale, uppercaseText);
      const m = measure(font, font.text);
      return { ...it, font, mul, w: m.w, asc: m.asc, desc: m.desc };
    });
    const space = (items.length ? measure(items[0].font, ' ').w : 0) + (design.wordGap || 0) * scale * mul;
    return { items, space, width: items.reduce((a, b) => a + b.w, 0) + space * Math.max(0, items.length - 1) };
  };
  const laid = lines.map((line) => {
    let one = layLine(line, 1);
    // poster type: every line as wide as the others (within reason, so "a" doesn't fill the screen)
    if (design.justify) one = layLine(line, clamp((W * design.justify) / 100 / Math.max(1, one.width), 0.3, 2.4));
    const { items, space, width } = one;
    const height = Math.max(...items.map((i) => i.font.lineH)) * lineGap;
    const baseAsc = Math.max(...items.map((i) => i.asc));
    const baseDesc = Math.max(...items.map((i) => i.desc));
    return { items, space, width, height, baseAsc, baseDesc };
  });
  const blockW = Math.max(1, ...laid.map((l) => l.width));
  const blockH = laid.reduce((a, l) => a + l.height, 0);
  if (design.fit && blockW > W * 0.92) {
    ctx.restore();
    return drawDesignCaption(ctx, { ...design, fit: false }, { ...style, fontSize: (style.fontSize * W * 0.915) / blockW }, caption, t, W, H, opts);
  }
  const cx = ((style.positionX ?? 50) / 100) * W;
  const cy = ((style.positionY ?? 70) / 100) * H + (ghost?.dy || 0);
  // a list of lines shares one left (or right) edge; a caption on its own is centred on its place
  const column = ghost && style.alignment !== 'center' ? Math.max(blockW, W * 0.8) : blockW;
  const left = style.alignment === 'right' ? cx + column / 2 - blockW : cx - column / 2;
  const top = cy - blockH / 2;

  let y = top;
  for (const l of laid) {
    l.top = y;
    l.baseline = y + (l.height - (l.baseAsc + l.baseDesc)) / 2 + l.baseAsc;
    l.left = style.alignment === 'left' ? left : style.alignment === 'right' ? left + blockW - l.width : left + (blockW - l.width) / 2;
    let x = l.left;
    for (const it of l.items) {
      it.x = x;
      it.boxY = l.baseline - it.asc;
      it.boxH = it.asc + it.desc;
      x += it.w + l.space;
    }
    y += l.height;
  }

  if (ghost?.measure) {
    ctx.restore();
    return { x0: left, y0: top, x1: left + blockW, y1: top + blockH };
  }

  // 3. motion
  const tMs = t * 1000;
  const capStart = (caption.start ?? words[0].start) * 1000;
  const capEnd = (caption.end ?? words[words.length - 1].end) * 1000;
  const seed = Math.round(capStart) % 9973;
  const tracks = (ghost?.still ? [] : design.motion || []).filter((m) => m.enabled !== false && m.keys?.length);
  const blockPose = identity();
  const linePose = laid.map(() => identity());
  const wordPose = words.map(() => identity());
  const charTracks = [];
  const wears = (wi, track) => !track.wordStyles?.length || track.wordStyles.some((id) => info[wi].wears.includes(id));

  for (const tr of tracks) {
    if (tr.scope === 'block') {
      accumulate(blockPose, sampleTrack(tr, localTime(tr, tMs, capStart, capEnd, 0, 1, capStart)));
    } else if (tr.scope === 'line') {
      laid.forEach((l, li) => {
        const r = rankOf(tr.order, li, laid.length, seed);
        accumulate(linePose[li], sampleTrack(tr, localTime(tr, tMs, capStart, capEnd, r, laid.length, l.items[0].word.start * 1000)));
      });
    } else if (tr.scope === 'word') {
      const chosen = words.map((_, i) => i).filter((i) => wears(i, tr));
      chosen.forEach((wi, k) => {
        const r = tr.trigger === 'wordActive' ? 0 : rankOf(tr.order, k, chosen.length, seed);
        accumulate(wordPose[wi], sampleTrack(tr, localTime(tr, tMs, capStart, capEnd, r, chosen.length, words[wi].start * 1000)));
      });
    } else if (tr.scope === 'char') {
      charTracks.push(tr);
    }
  }

  // letters: global index across the chosen words of each char track
  const charPoses = new Map(); // wordIndex -> [pose per grapheme]
  const glyphCount = new Map();
  if (charTracks.length) {
    for (const l of laid) for (const it of l.items) {
      if (containsDevanagari(it.word.word)) continue; // conjuncts can't be split; the word moves as one
      it.glyphs = graphemes(it.font.text);
      glyphCount.set(it.index, it.glyphs.length);
    }
    for (const tr of charTracks) {
      const chosen = words.map((_, i) => i).filter((i) => wears(i, tr));
      const all = [];
      for (const l of laid) for (const it of l.items) if (chosen.includes(it.index)) {
        const n = it.glyphs ? it.glyphs.length : 1;
        for (let g = 0; g < n; g++) all.push([it.index, g]);
      }
      all.forEach(([wi, g], k) => {
        let r, n;
        if (tr.trigger === 'wordActive') {
          const len = glyphCount.get(wi) || 1;
          r = rankOf(tr.order, g, len, seed + wi);
          n = len;
        } else { r = rankOf(tr.order, k, all.length, seed); n = all.length; }
        if (!charPoses.has(wi)) charPoses.set(wi, []);
        const arr = charPoses.get(wi);
        arr[g] = accumulate(arr[g] || identity(), sampleTrack(tr, localTime(tr, tMs, capStart, capEnd, r, n, words[wi].start * 1000)));
      });
    }
  }

  // 4. paint
  const blockCx = left + blockW / 2, blockCy = top + blockH / 2;
  ctx.save();
  if (design.block?.rotation) {
    ctx.translate(blockCx, blockCy);
    ctx.rotate(design.block.rotation * DEG);
    ctx.translate(-blockCx, -blockCy);
  }
  if (ghost) {
    const k = ghost.scale ?? 1;
    const px = style.alignment === 'left' ? left : style.alignment === 'right' ? left + blockW : blockCx;
    ctx.translate(px, blockCy);
    ctx.scale(k, k);
    ctx.translate(-px, -blockCy);
    blockPose.alpha *= ghost.alpha ?? 1;
    blockPose.blur += ghost.blur || 0;
  }
  applyPose(ctx, blockPose, blockCx, blockCy, scale);
  const plates = (design.plates || []).filter((p) => p.enabled !== false);
  const paintPlate = (p, x0, y0, w, h) => {
    ctx.save();
    const pcx = x0 + w / 2 + p.offsetX * scale, pcy = y0 + h / 2 + p.offsetY * scale;
    ctx.translate(pcx, pcy);
    if (p.rotation) ctx.rotate(p.rotation * DEG);
    const pw = w + p.padX * 2 * scale, ph = h + p.padY * 2 * scale;
    roundRect(ctx, -pw / 2, -ph / 2, pw, ph, p.radius * scale);
    ctx.fillStyle = hexA(resolveColor(p.color, style), p.opacity / 100);
    ctx.fill();
    if (p.strokeWidth > 0) {
      ctx.lineWidth = p.strokeWidth * scale;
      ctx.strokeStyle = resolveColor(p.strokeColor, style);
      ctx.stroke();
    }
    ctx.restore();
  };
  for (const p of plates) if (p.scope === 'block') paintPlate(p, left, top, blockW, blockH);

  const hits = [];
  laid.forEach((l, li) => {
    const lp = linePose[li];
    ctx.save();
    applyPose(ctx, lp, l.left + l.width / 2, l.top + l.height / 2, scale);
    for (const p of plates) if (p.scope === 'line') paintPlate(p, l.left, l.top, l.width, l.height);
    const lineChars = l.items.reduce((a, it) => a + (it.glyphs?.length || it.font.text.length), 0);
    let charCursor = 0;

    l.items.forEach((it) => {
      const nChars = it.glyphs?.length || it.font.text.length;
      const look = it.look;
      const tf = look.transform || {};
      const pose = merge(wordPose[it.index], {
        ...identity(), x: tf.x || 0, y: tf.y || 0, scale: (tf.scale ?? 100) / 100, rot: tf.rotation || 0, skew: tf.skew || 0, alpha: (look.opacity ?? 100) / 100, blur: look.blur || 0,
      });
      const total = merge(merge(blockPose, lp), pose);
      // tracking spreads letters out from the line's centre
      const spread = (total.tracking || 0) * scale;
      const wordMid = charCursor + (nChars - 1) / 2;
      const wordShift = spread ? (wordMid - (lineChars - 1) / 2) * spread : 0;
      const wcx = it.x + it.w / 2 + wordShift, wcy = it.boxY + it.boxH / 2;
      hits.push({ index: it.index, text: it.word.word, x0: it.x, y0: it.boxY, x1: it.x + it.w, y1: it.boxY + it.boxH, styles: it.wears, line: li });

      if (pose.alpha > 0.001 && total.alpha > 0.001) {
        ctx.save();
        applyPose(ctx, pose, wcx, wcy, scale);
        if (wordShift) ctx.translate(wordShift, 0);
        const blur = blockPose.blur + lp.blur + pose.blur;

        // a speech-dependent style may change the font: draw it centred in the same slot
        const font = fontOf(look, it.mul === 1 ? style : { ...style, fontSize: style.fontSize * it.mul }, it.word.word, scale, uppercaseText);
        const m = measure(font, font.text);
        const x = wcx - wordShift - m.w / 2;
        const baseline = l.baseline + (font.size !== it.font.size ? (m.asc - m.desc - (it.asc - it.desc)) / 2 : 0);
        const box = { x, y: baseline - m.asc, w: m.w, h: m.asc + m.desc };
        const chars = charPoses.get(it.index);
        const split = (chars || spread) && it.glyphs;
        // letters that blur on their own set their own filter below
        if (blur > 0.05 && !split) blurWithin(ctx, blur * scale, box.x, box.y, box.w, box.h, font.size, look, scale);
        if (look.box) paintBox(ctx, look.box, box.x, box.y, box.w, box.h, font.size, style, scale);

        if (split) {
          // letter by letter: x of each grapheme from the width of the text before it
          let prefix = '';
          it.glyphs.forEach((g, gi) => {
            const gx = x + measure(font, prefix).w;
            const gw = measure(font, g).w;
            prefix += g;
            const cp = chars?.[gi] || identity();
            const shift = spread ? (gi - (nChars - 1) / 2) * spread : 0;
            if (cp.alpha <= 0.001) return;
            ctx.save();
            applyPose(ctx, cp, gx + gw / 2 + shift, box.y + box.h / 2, scale);
            if (blur + cp.blur > 0.05) blurWithin(ctx, (blur + cp.blur) * scale, gx + shift, box.y, gw, box.h, font.size, look, scale);
            ctx.font = font.css;
            if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
            paintGlyphs(ctx, g, gx + shift, baseline, look, style, scale, box);
            ctx.restore();
          });
        } else {
          ctx.font = font.css;
          if ('letterSpacing' in ctx) ctx.letterSpacing = `${font.tracking}px`;
          paintGlyphs(ctx, font.text, x, baseline, look, style, scale, box);
        }
        ctx.restore();
      }
      charCursor += nChars;
    });
    ctx.restore();
  });
  ctx.restore();
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  ctx.restore();

  if (opts.guides) drawGuides(ctx, left, top, blockW, blockH);
  return { x0: left, y0: top, x1: left + blockW, y1: top + blockH, cx, cy, words: hits };
}

/**
 * The caption with its neighbours, like the lyrics of a music player. When the next line starts, the
 * whole list moves up one place: the old line fades back while the new one comes forward.
 */
function drawWithContext(ctx, design, style, caption, t, W, H, opts) {
  const c = design.context;
  const { captions, index } = opts;
  const scale = H / 1920;
  const size = (i) => {
    const b = drawDesignCaption(ctx, design, style, captions[i], t, W, H, { ghost: { measure: true, state: 'upcoming' } });
    return b ? b.y1 - b.y0 : 0;
  };
  const before = captions[index - 1];
  // after a pause nothing was on screen: the list fades in where it is instead of scrolling
  const follows = !!before && caption.start - before.end < 0.05;
  const run = c.scroll > 0 ? clamp(((t - caption.start) * 1000) / c.scroll, 0, 1) : 1;
  const p = easeFn('expoOut')(run);
  const s = follows ? 1 - p : 0;
  const fade = follows ? 1 : p;
  const dim = c.opacity / 100, small = c.scale / 100;
  const gap = c.gap * scale;
  const h = new Map();
  const heightOf = (i) => {
    if (!h.has(i)) h.set(i, size(i));
    return h.get(i);
  };
  const slide = before ? ((heightOf(index - 1) + heightOf(index)) / 2 + gap) * s : 0;
  const put = (i, dy, e, state, alpha = 1) => drawDesignCaption(ctx, design, style, captions[i], t, W, H, {
    ghost: { state, still: i !== index, dy: dy + slide, alpha: lerp(dim, 1, e) * alpha * fade, blur: c.blur * (1 - e), scale: lerp(small, 1, e) },
  });
  // above: one more than asked for while the list moves, on its way out
  let y = 0;
  for (let k = 1; k <= c.prev + (s > 0 ? 1 : 0) && captions[index - k]; k++) {
    y -= (heightOf(index - k) + heightOf(index - k + 1)) / 2 + gap;
    put(index - k, y, k === 1 ? s : 0, 'spoken', k > c.prev ? s : 1);
  }
  y = 0;
  for (let k = 1; k <= c.next && captions[index + k]; k++) {
    y += (heightOf(index + k) + heightOf(index + k - 1)) / 2 + gap;
    put(index + k, y, 0, 'upcoming', k === c.next && follows ? p : 1);
  }
  return put(index, 0, follows ? p : 1, null);
}

function drawGuides(ctx, x, y, w, h) {
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);
  ctx.restore();
}

/** Every font a design can use, as document.fonts.load() specs. */
export function designFontSpecs(design, style) {
  const specs = new Set();
  const add = (family, weight, italic) => {
    const w = captionFontWeight(family, weight ?? style.fontWeight);
    specs.add(`${italic ? 'italic ' : ''}${w} 40px "Framity ${family}"`);
  };
  add(style.fontFamily, style.fontWeight, style.italic);
  for (const ws of design?.wordStyles || []) if (ws.look?.font) add(ws.look.font.family || style.fontFamily, ws.look.font.weight, ws.look.font.italic ?? style.italic);
  return [...specs];
}

/** Load the design's fonts (resolves when they're ready or after 3 s). */
export function loadDesignFonts(design, style) {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  const all = Promise.all(designFontSpecs(design, style).map((s) => document.fonts.load(s).catch(() => null)));
  return Promise.race([all, new Promise((r) => setTimeout(r, 3000))]);
}

export { MOTION_PROPS };
