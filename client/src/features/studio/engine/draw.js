/* 2D drawing for text, shapes, stickers, generated overlays and transitions. */

import { canvasPaint, isEmptyPaint, isGradient, paintColor } from './paint';
import { morphFrame } from './morph';
import { drawCutoutTransition, isCutoutTransition } from './subjectCutout';
import { evaluateAnimators, otherLetter } from './textAnimator';
import { cutRuns, runsFor, visualOrder } from '@framity/shared/studio/textRuns';
import { clusters, fontEpoch, fusedOutlines, hasDevanagari, traceRounded } from './textLayout';
import { layTextPath, onPath } from './textPath';
import { alignSide } from '../model';
import { familyFor, runFont, variantKey } from './fontVariants';
import { drawListMarker, listKey, listMarkers, listOn, markerWidth } from './textList';
import { TEXT_UNIT_ANIMS } from './catalog';
import { drawItems, itemPaths } from './shapeItems';
import { drawGpuTransition, isGpuTransition } from './gpuTransitions';
import { drawPack2Transition, isPack2Transition } from './transitionsPack2';
import { drawShakeTransition, isShakeTransition } from './transitionsShake';

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const easeOut = (k) => 1 - Math.pow(1 - k, 3);
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const backOut = (k) => {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
};
const bounceOut = (k) => {
  const n1 = 7.5625, d1 = 2.75;
  if (k < 1 / d1) return n1 * k * k;
  if (k < 2 / d1) return n1 * (k -= 1.5 / d1) * k + 0.75;
  if (k < 2.5 / d1) return n1 * (k -= 2.25 / d1) * k + 0.9375;
  return n1 * (k -= 2.625 / d1) * k + 0.984375;
};
export const hash = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/**
 * A rectangle with a radius per corner ([top left, top right, bottom right, bottom left]), added to
 * the current path. Radii that don't fit are scaled down together, as CSS does. Built from arcTo so
 * the shape operators' path reader (shapeOps.js) understands it too.
 */
export function cornerRect(ctx, x, y, w, h, radii) {
  let [tl, tr, br, bl] = radii.map((r) => Math.max(0, r || 0));
  const k = Math.min(1, w / (tl + tr || 1e-9), w / (bl + br || 1e-9), h / (tl + bl || 1e-9), h / (tr + br || 1e-9));
  [tl, tr, br, bl] = [tl * k, tr * k, br * k, bl * k];
  const turn = (cx, cy, nx, ny, r) => (r > 0.01 ? ctx.arcTo(cx, cy, nx, ny, r) : ctx.lineTo(cx, cy));
  ctx.moveTo(x + tl, y);
  turn(x + w, y, x + w, y + h, tr);
  turn(x + w, y + h, x, y + h, br);
  turn(x, y + h, x, y, bl);
  turn(x, y, x + w, y, tl);
  ctx.closePath();
}

export function fontString(s, px) {
  const name = familyFor(s);
  const family = /[^\w-]/.test(name) ? `"${name}"` : name;
  // hiFont: the Devanagari font picked for a font without Hindi letters (older text: Noto only)
  const hi = s.hiFont && s.hiFont !== s.font ? `"${s.hiFont}", ` : '';
  return `${s.italic ? 'italic ' : ''}${s.caps === 'small' ? 'small-caps ' : ''}${s.weight || 700} ${Math.max(1, px)}px ${family}, ${hi}"Noto Sans Devanagari", sans-serif`;
}

/**
 * Animation state of a text / sticker at local time t of a clip lasting `dur`.
 * Returns { alpha, dx, dy, scale, rotation, blur, chars (0..1 visible fraction), perChar }.
 */
export function textAnimState(anim, t, dur, unit) {
  const st = { alpha: 1, dx: 0, dy: 0, scale: 1, rotation: 0, blur: 0, reveal: 1, perChar: null, erase: 1 };
  if (!anim) return st;
  const inD = Math.max(0.05, anim.inDuration ?? 0.5);
  const outD = Math.max(0.05, anim.outDuration ?? 0.5);
  const pin = clamp01(t / inD);
  const pout = clamp01((dur - t) / outD);
  const apply = (type, k, dir) => {
    const e = easeOut(k);
    switch (type) {
      case 'fade': st.alpha *= k; break;
      case 'slideUp': st.dy += (1 - e) * unit * 1.2 * dir; st.alpha *= k; break;
      case 'slideDown': st.dy -= (1 - e) * unit * 1.2 * dir; st.alpha *= k; break;
      case 'slideLeft': st.dx += (1 - e) * unit * 3 * dir; st.alpha *= k; break;
      case 'slideRight': st.dx -= (1 - e) * unit * 3 * dir; st.alpha *= k; break;
      case 'pop': st.scale *= dir > 0 ? Math.max(0, backOut(k)) : e; st.alpha *= clamp01(k * 3); break;
      case 'bounce': st.scale *= dir > 0 ? bounceOut(k) : e; break;
      case 'typewriter': if (dir > 0) st.reveal = k; else st.erase = k; break;
      case 'blur': st.blur += (1 - e) * 24; st.alpha *= k; break;
      case 'rotate': st.rotation += (1 - e) * -35; st.scale *= 0.6 + 0.4 * e; st.alpha *= k; break;
      case 'letters': st.perChar = { kind: 'letters', k }; break;
      default:
        // piece by piece (letter / word / line): drawAnimatedLines gives each piece its own look
        if (UNIT_LOOKS[type] && dir > 0) st.perChar = { kind: type, k };
    }
  };
  if (anim.in && anim.in !== 'none' && t < inD) apply(anim.in, pin, 1);
  // the highlight stays once it has swept in
  else if (anim.in === 'highlight') st.perChar = { kind: 'highlight', k: 1 };
  if (anim.out && anim.out !== 'none' && dur - t < outD) apply(anim.out, pout, -1);
  switch (anim.loop) {
    case 'pulse': st.scale *= 1 + 0.06 * Math.sin(t * Math.PI * 3); break;
    case 'float': st.dy += Math.sin(t * 2.2) * unit * 0.12; break;
    case 'shake': st.dx += (hash(Math.floor(t * 30)) - 0.5) * unit * 0.15; st.dy += (hash(Math.floor(t * 30) + 5) - 0.5) * unit * 0.15; break;
    case 'flicker': st.alpha *= hash(Math.floor(t * 18)) > 0.18 ? 1 : 0.25; break;
    case 'swing': st.rotation += Math.sin(t * 3) * 6; break;
    case 'wave': st.perChar = { ...(st.perChar || {}), wave: true }; break;
    case 'rainbow': st.perChar = { ...(st.perChar || {}), rainbow: true }; break;
    default:
  }
  return st;
}

/**
 * How a piece (letter, word or line) of the piece-by-piece in animations looks at its own
 * progress k (0..1). i = the piece's number. Returns changes to { dy, dx, alpha, scale, blur, wipe, mark }.
 */
const UNIT_LOOKS = {
  wordPop: (k) => ({ scale: Math.max(0, backOut(k)), alpha: clamp01(k * 3) }),
  wordRise: (k, i, size) => ({ dy: (1 - easeOut(k)) * size * 0.6, alpha: k }),
  lineSlide: (k, i, size) => ({ dx: -(1 - easeOut(k)) * size * 1.5, alpha: k }),
  boxReveal: (k) => ({ wipe: easeInOut(k) }),
  highlight: (k) => ({ mark: easeOut(k) }),
  softBlur: (k) => ({ alpha: k, blur: (1 - easeOut(k)) * 10 }),
  wordBounce: (k, i, size) => ({ dy: -(1 - bounceOut(k)) * size * 0.7, alpha: clamp01(k * 4) }),
  splitUpDown: (k, i, size) => ({ dy: (i % 2 ? 1 : -1) * (1 - easeOut(k)) * size * 0.8, alpha: k }),
};
const UNIT_SPREAD = { letter: 4, word: 2, line: 1.2 };

/**
 * The text background's padding on each side, in design units. `bgPad` ({ top, right, bottom,
 * left }) sets the sides one by one; without it `bgPadding` is used: full on the left and right,
 * half above and below.
 */
export function bgPads(s) {
  const p = s.bgPadding ?? 18;
  const c = s.bgPad;
  if (!c) return { top: p / 2, right: p, bottom: p / 2, left: p };
  return { top: c.top ?? p / 2, right: c.right ?? p, bottom: c.bottom ?? p / 2, left: c.left ?? p };
}

const NO_PAD = { top: 0, right: 0, bottom: 0, left: 0 };

// Devanagari: letter spacing breaks the top line (shirorekha), and a background box needs room
// for the marks above and below (ि ी ै ू), so it gets a line height of at least 1.3
const spacingOf = (s, dev) => (dev ? 0 : s.letterSpacing || 0);
// word spacing is fine for Hindi: spaces sit between words, the top line isn't broken
const wordSpacingOf = (s) => s.wordSpacing || 0;
/** Letter and word spacing on ctx (canvas does both natively; older browsers just skip them). */
function setSpacing(ctx, s, dev, px) {
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacingOf(s, dev) * px}px`;
  if ('wordSpacing' in ctx) ctx.wordSpacing = `${wordSpacingOf(s) * px}px`;
  if (s.kerning === false && 'fontKerning' in ctx) ctx.fontKerning = 'none';
}
function resetSpacing(ctx) {
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  if ('wordSpacing' in ctx) ctx.wordSpacing = '0px';
  if ('fontKerning' in ctx && ctx.fontKerning === 'none') ctx.fontKerning = 'auto';
}

// ---- several styles in one text (text.runs, see @framity/shared/studio/textRuns) --------------

/** `s` with `rr`: its style ranges in `content`, the words as they are drawn (upper case, driven by an expression…). */
function withRuns(s, content) {
  let list = runsFor(s.runs, s.content);
  if (!list.length) return s;
  if (content.length !== s.content.length) {
    // upper case can be longer (ß -> SS)
    const at = (i) => s.content.slice(0, i).toUpperCase().length;
    list = list.map((r) => ({ ...r, from: at(r.from), to: at(r.to) }));
  }
  return { ...s, rr: list };
}
const runStyle = runFont;
/** Draw or measure a piece whose run has letters further apart or closer (run.track, thousandths of its size). */
function tracked(ctx, c, size, fn) {
  if (!c.run?.track || !('letterSpacing' in ctx) || hasDevanagari(c.text)) return fn();
  const keep = ctx.letterSpacing;
  ctx.letterSpacing = `${(parseFloat(keep) || 0) + (c.run.track / 1000) * size * (c.run.size || 1)}px`;
  const r = fn();
  ctx.letterSpacing = keep || '0px'; // (unset, it reads as '')
  return r;
}
const runsKey = (s) => (s.rr ? s.rr.map((r) => [r.from, r.to, r.font, r.weight, r.italic, r.size, r.track].join(',')).join(';') : '');

/** Width of `text`, which starts at character `at` of the content. The layout's font is set on ctx. */
function wide(ctx, s, text, at, size) {
  if (!s.rr) return ctx.measureText(text).width;
  const keep = ctx.font;
  let w = 0;
  for (const c of cutRuns(s.rr, text, at)) {
    ctx.font = c.run ? fontString(runStyle(s, c.run), size * (c.run.size || 1)) : keep;
    w += tracked(ctx, c, size, () => ctx.measureText(c.text).width);
  }
  ctx.font = keep;
  return w;
}
/** How much taller than the others a line is because of bigger words in it (1: not at all). */
const tallOf = (s, text, at) => (s.rr ? Math.max(1, ...cutRuns(s.rr, text, at).map((c) => (c.text.trim() ? c.run?.size || 1 : 1))) : 1);

const drops = new Map();
/** How far below the middle line (which text is drawn on) a font's baseline is, px. */
function baselineDrop(ctx, font) {
  const key = `${font}|${fontEpoch()}`;
  let d = drops.get(key);
  if (d === undefined) {
    const keep = [ctx.font, ctx.textBaseline];
    ctx.font = font;
    ctx.textBaseline = 'alphabetic';
    d = ctx.measureText('H').actualBoundingBoxAscent;
    ctx.textBaseline = 'middle';
    d -= ctx.measureText('H').actualBoundingBoxAscent;
    [ctx.font, ctx.textBaseline] = keep;
    if (drops.size > 300) drops.clear();
    drops.set(key, d);
  }
  return d;
}

/**
 * paintGlyphs for text that may have several styles. at: which character of the content `text` starts
 * at; size: the layout's font size; plain: an animation colours the letters, so the runs' colours wait.
 */
function paintText(ctx, s, text, at, size, x, y, px, area, mode = 'all', plain = false) {
  if (!s.rr) return paintGlyphs(ctx, s, text, x, y, px, area, mode);
  const keep = ctx.font, base = baselineDrop(ctx, keep);
  const cuts = visualOrder(cutRuns(s.rr, text, at)).map((c) => {
    const font = c.run ? fontString(runStyle(s, c.run), size * (c.run.size || 1)) : keep;
    ctx.font = font;
    const at0 = x;
    if (ctx.textAlign !== 'center') x += tracked(ctx, c, size, () => ctx.measureText(c.text).width);
    // every piece stands on the same baseline, whatever its font and size
    return { text: c.text, run: c.run, font, x: at0, y: y + base - baselineDrop(ctx, font) - (c.run?.shift || 0) * size, s: c.run?.color !== undefined && !plain ? { ...s, color: c.run.color } : s };
  });
  // all outlines first, so no word's outline covers the word before it
  for (const m of mode === 'all' && s.strokeWidth > 0 ? ['stroke', 'fill'] : [mode]) {
    for (const c of cuts) {
      ctx.font = c.font;
      tracked(ctx, c, size, () => paintGlyphs(ctx, c.s, c.text, c.x, c.y, px, area, m));
    }
  }
  ctx.font = keep;
  return undefined;
}

/** Everything besides the text, font and size that changes a layout, as part of a cache key. */
const spacingKey = (s, dev) => [spacingOf(s, dev), wordSpacingOf(s), s.paraSpacing || 0, s.indent || 0, listKey(s), s.caps || '', s.kerning === false ? 0 : 1, variantKey(s)].join(',');
const lineHeightOf = (s, dev) => {
  const lh = s.lineHeight || 1.15;
  return dev && s.background ? Math.max(lh, 1.3) : lh;
};

/**
 * Per paragraph (each hard line) at font size `size`: its list marker and the room held before
 * its first line and before its wrapped lines (px). Without a list, `indent` pushes the first
 * line of each paragraph in; in a list every item gets the same room, so the texts line up.
 */
function paraInfo(ctx, s, paras, size, px) {
  const list = listOn(s) ? s.list : null;
  if (!list) {
    const indent = Math.max(0, s.indent || 0) * px;
    return paras.map((p) => ({ first: p.trim() ? indent : 0, rest: 0, marker: null }));
  }
  const markers = listMarkers(list, paras);
  const ms = size * Math.max(0.2, list.size ?? 1);
  const keep = ctx.font;
  ctx.font = fontString(s, ms);
  const mw = Math.max(0, ...markers.map((m) => markerWidth(ctx, m, ms)));
  ctx.font = keep;
  const off = Math.max(0, list.indent || 0) * px;
  const room = off + mw + Math.max(0, list.gap ?? 16) * px;
  return markers.map((m) => (m ? { first: room, rest: list.hanging === false ? off : room, marker: { ...m, size: ms, off } } : { first: 0, rest: 0, marker: null }));
}

/**
 * Word-wrap `content` to `maxW` pixels with the font already set on ctx, less each line's room
 * from `info` (paraInfo). Hard line breaks are kept. With `breakWords` a single word wider than
 * the box is split across lines, between whole letters (grapheme clusters), never inside one.
 * Returns rows: [{ text, pi: paragraph, first: whether it starts its paragraph, at: its first
 * character in the content }].
 */
function wrapText(ctx, s, content, size, maxW, breakWords, info) {
  const out = [];
  let pos = 0;
  content.split('\n').forEach((para, pi) => {
    let first = true;
    const room = () => Math.max(1, maxW - (first ? info[pi].first : info[pi].rest));
    const fits = (str, at) => wide(ctx, s, str, at, size) <= room();
    const push = (text, at) => {
      out.push({ text, pi, first, at });
      first = false;
    };
    let line = '', lineAt = pos;
    for (const word of para.split(' ')) {
      const wordAt = pos;
      pos += word.length + 1;
      if (!line) lineAt = wordAt;
      const cand = line ? `${line} ${word}` : word;
      if (fits(cand, lineAt)) {
        line = cand;
        continue;
      }
      if (line) push(line, lineAt);
      line = word;
      lineAt = wordAt;
      if (breakWords && !fits(word, wordAt)) {
        let piece = '';
        for (const ch of clusters(word)) {
          if (piece && !fits(piece + ch, lineAt)) {
            push(piece, lineAt);
            lineAt += piece.length;
            piece = ch;
          } else piece += ch;
        }
        line = piece;
      }
    }
    push(line, lineAt);
  });
  return out;
}

/**
 * Lines from rows: their text, widths, the room before each (leads), list markers, and where
 * each line's top is (ys: paragraph spacing goes between paragraphs).
 */
function placeRows(ctx, s, rows, info, size, px, dev, room = 0) {
  const lineH = size * lineHeightOf(s, dev);
  const gap = Math.max(0, s.paraSpacing || 0) * px;
  const lines = rows.map((r) => r.text);
  const ats = rows.map((r) => r.at);
  const widths = lines.map((l, i) => wide(ctx, s, l, ats[i], size));
  const leads = rows.map((r) => (r.first ? info[r.pi].first : info[r.pi].rest));
  const markers = rows.map((r) => (r.first ? info[r.pi].marker : null));
  const just = justifyRows(ctx, s, rows, widths, leads, room);
  const ys = [];
  // room over a line for bigger words in it
  const above = rows.map((r) => lineH * (tallOf(s, r.text, r.at) - 1));
  let y = 0;
  rows.forEach((r, i) => {
    if (i > 0 && r.first) y += gap;
    y += above[i];
    ys.push(y);
    y += lineH;
  });
  return { lines, ats, widths, leads, markers, just, ys, above, lineH, blockH: y };
}

/**
 * Justified text: how much wider (px) each space of a line gets so the line fills the room, null when
 * none does. The widths are made to match. room 0: the longest line (text without a box).
 */
function justifyRows(ctx, s, rows, widths, leads, room) {
  if (!String(s.align).startsWith('justify') || onPath(s) || !('wordSpacing' in ctx)) return null;
  const full = room || Math.max(...widths.map((w, i) => w + leads[i]));
  return rows.map((r, i) => {
    const last = !rows[i + 1] || rows[i + 1].first;
    const gaps = r.text.trim().split(/[ \u00a0]/).length - 1;
    const free = full - leads[i] - widths[i];
    if ((last && s.align !== 'justifyAll') || !gaps || free <= 0) return 0;
    widths[i] += free;
    return free / gaps;
  });
}
/** Draw or measure on line li with its spaces as wide as justified text makes them. */
function spaced(ctx, L, li, fn) {
  const extra = L.just?.[li];
  if (!extra) return fn();
  const keep = ctx.wordSpacing;
  ctx.wordSpacing = `${(parseFloat(keep) || 0) + extra}px`;
  const r = fn();
  ctx.wordSpacing = keep || '0px';
  return r;
}

// shrink-to-fit runs a small search every frame otherwise; the answer only changes when the text does
const fitCache = new Map();

/** Largest font size (px, at most maxSize) whose wrapped words fit inside innerW x innerH. */
function fitSize(ctx, s, content, maxSize, innerW, innerH, px, dev) {
  const key = [content, runsKey(s), s.font, s.weight, s.italic, spacingKey(s, dev), s.lineHeight, s.background ? 1 : 0, maxSize, innerW, innerH, px, fontEpoch()].join('|');
  const hit = fitCache.get(key);
  if (hit) return hit;
  const paras = content.split('\n');
  const fits = (size) => {
    ctx.font = fontString(s, size);
    const info = paraInfo(ctx, s, paras, size, px);
    const P = placeRows(ctx, s, wrapText(ctx, s, content, size, innerW, false, info), info, size, px, dev);
    if (P.blockH > innerH + 0.5) return false;
    return P.widths.every((w, i) => w + P.leads[i] <= innerW + 0.5);
  };
  let size = maxSize;
  if (!fits(maxSize)) {
    let lo = Math.min(maxSize, 4 * px), hi = maxSize;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
    size = lo;
  }
  if (fitCache.size > 300) fitCache.clear();
  fitCache.set(key, size);
  return size;
}

/** Free text: as wide as its longest line, one line per hard break. */
function freeLayout(ctx, s, content, px, dev) {
  const size = s.size * px;
  ctx.font = fontString(s, size);
  const paras = content.split('\n');
  const info = paraInfo(ctx, s, paras, size, px);
  let at = 0;
  const P = placeRows(ctx, s, paras.map((text, pi) => {
    const row = { text, pi, first: true, at };
    at += text.length + 1;
    return row;
  }), info, size, px, dev);
  const w = Math.max(1, ...P.widths.map((x, i) => x + P.leads[i]));
  const h = P.blockH;
  const pad = s.background ? bgPads(s) : NO_PAD;
  return { size, ...P, areaW: w, areaH: h, pad, box: { w: w + (pad.left + pad.right) * px, h: h + (pad.top + pad.bottom) * px } };
}

/**
 * Text box: a fixed boxW x boxH area (design units, padding inside) the words wrap in.
 * boxFit 'shrink' lowers the font size until everything fits, 'height' lets the box grow
 * to the text, 'none' keeps the size and cuts off what spills out.
 */
function boxLayout(ctx, s, content, px, dev) {
  const pad = s.background ? bgPads(s) : NO_PAD;
  const bw = Math.max(20, s.boxW || 800), bh = Math.max(20, s.boxH || 300);
  const innerW = Math.max(1, (bw - pad.left - pad.right) * px);
  let innerH = Math.max(1, (bh - pad.top - pad.bottom) * px);
  const fit = s.boxFit || 'shrink';
  const size = fit === 'shrink' ? fitSize(ctx, s, content, s.size * px, innerW, innerH, px, dev) : s.size * px;
  ctx.font = fontString(s, size);
  const info = paraInfo(ctx, s, content.split('\n'), size, px);
  const P = placeRows(ctx, s, wrapText(ctx, s, content, size, innerW, true, info), info, size, px, dev, innerW);
  const { blockH } = P;
  let boxH = bh * px;
  if (fit === 'height') {
    innerH = blockH;
    boxH = blockH + (pad.top + pad.bottom) * px;
  }
  return { size, ...P, areaW: innerW, areaH: innerH, pad, box: { w: bw * px, h: boxH }, clip: fit === 'none' };
}

/*
 * Layouts are cached: measuring text is the slow part of drawing it, and the answer only changes
 * with the text, its font and size, or when a font finishes loading (fontEpoch).
 */
const layoutCache = new Map();
function layoutText(ctx, s, content, px, dev) {
  const key = [
    content, runsKey(s), s.font, s.weight, s.italic, s.size, spacingKey(s, dev), s.lineHeight, s.background ? 1 : 0, s.bgPadding,
    s.bgPad ? `${s.bgPad.top},${s.bgPad.right},${s.bgPad.bottom},${s.bgPad.left}` : '', s.box ? 1 : 0, s.boxW, s.boxH, s.boxFit, px, fontEpoch(), String(s.align).startsWith('justify') && !onPath(s) ? s.align : '',
  ].join('|');
  let L = layoutCache.get(key);
  if (!L) {
    L = s.box ? boxLayout(ctx, s, content, px, dev) : freeLayout(ctx, s, content, px, dev);
    L.s = s; // for measuring its letters later
    if (layoutCache.size > 200) layoutCache.clear();
    layoutCache.set(key, L);
  }
  return L;
}

/**
 * The letters of every line, measured once per layout: each grapheme cluster with its x and
 * width inside the whole line (keeps kerning, shaping and letter spacing right), and the
 * number of the word it belongs to (spaces count with the word before them).
 * ctx.font and ctx.letterSpacing must already be the layout's.
 */
function lineUnits(ctx, L) {
  if (L.units) return L.units;
  let word = -1;
  L.units = L.lines.map((line, li) => spaced(ctx, L, li, () => {
    const cl = clusters(line);
    const xs = [], wd = [], off = [];
    let prefix = '', before = 0, inWord = false;
    for (const c of cl) {
      off.push(prefix.length);
      prefix += c;
      const after = wide(ctx, L.s, prefix, L.ats[li], L.size);
      xs.push({ x: before, w: after - before });
      before = after;
      const space = !c.trim();
      if (!space && !inWord) word++;
      inWord = !space;
      wd.push(Math.max(0, word));
    }
    return { cl, xs, wd, off };
  }));
  L.clusterTotal = L.units.reduce((n, u) => n + u.cl.length, 0);
  L.wordTotal = word + 1;
  return L.units;
}

/** The room a text clip takes up, in design units: its box when it has one, else its words. */
export function drawnTextSize(s) {
  const ctx = document.createElement('canvas').getContext('2d');
  const r = drawText(ctx, { ...s, anim: { in: 'none', out: 'none', loop: 'none' } }, 1, 10, 1);
  return { w: r.w, h: r.h };
}

/** Size of a text clip in design units, as it is drawn now (used to start a text box around it). */
export function measureTextClip(s) {
  if (typeof document === 'undefined') return { w: 600, h: 200 };
  const ctx = document.createElement('canvas').getContext('2d');
  const content = s.uppercase ? s.content.toUpperCase() : s.content;
  const dev = hasDevanagari(content);
  setSpacing(ctx, s, dev, 1);
  return freeLayout(ctx, { ...withRuns(s, content), box: false }, content, 1, dev).box;
}

/**
 * A text clip cut into pieces (Explode text): its lines, words or characters, each with the point
 * (design units, from the clip's middle) where the piece, drawn as text of its own, sits exactly
 * on its letters as they are drawn now. Text on a path is cut into characters, each turned with
 * the path (a: degrees).
 * Returns { size, pieces: [{ text, x, y, a, line, gx, gy, pw }] }; size is the font size the pieces
 * use (a shrink-to-fit box may draw smaller than s.size). A piece with styles of its own has `runs`,
 * as text.runs. gx, gy: where the piece's letters are
 * drawn in the whole (the middle of its width, on the middle line), pw: its width as measured.
 */
export function textPieces(s, unit = 'words') {
  if (typeof document === 'undefined') return { size: s.size, pieces: [] };
  const ctx = document.createElement('canvas').getContext('2d');
  const content = s.uppercase ? s.content.toUpperCase() : s.content;
  s = withRuns(s, content);
  const dev = hasDevanagari(content);
  setSpacing(ctx, s, dev, 1);
  const L = layoutText(ctx, s, content, 1, dev);
  const runsOf = (text, at) => {
    const list = cutRuns(s.rr, text, at).filter((c) => c.run).map((c) => ({ ...c.run, from: c.from, to: c.from + c.text.length }));
    return list.length ? { runs: { of: text, list } } : {};
  };
  const { size, lineH } = L;
  ctx.font = fontString(s, size);
  const units = lineUnits(ctx, L);
  const h = L.blockH, w = L.areaW;
  const pieces = [];
  if (onPath(s)) {
    const along = layTextPath(s, { units, widths: L.widths, ys: L.ys.map((y) => y + lineH / 2 - h / 2), lineH, size, px: 1, drop: baselineDrop(ctx, ctx.font) });
    const shiftX = (L.pad.left - L.pad.right) / 2, shiftY = (L.pad.top - L.pad.bottom) / 2;
    for (const l of along.letters) {
      if (!l.text.trim()) continue;
      const x = l.x + shiftX, y = l.y + shiftY;
      pieces.push({ text: l.text, x, y, a: (l.a * 180) / Math.PI, line: l.line, gx: x, gy: y, pw: wide(ctx, s, l.text, L.ats[l.line] + units[l.line].off[l.i], size), ...runsOf(l.text, L.ats[l.line] + units[l.line].off[l.i]) });
    }
    resetSpacing(ctx);
    return { size, pieces };
  }
  // as drawText places the lines (the background padding moves the piece and the whole alike)
  const vAlign = s.box ? s.vAlign || 'middle' : 'middle';
  const top = vAlign === 'top' ? -L.areaH / 2 : vAlign === 'bottom' ? L.areaH / 2 - h : -h / 2;
  const dy = capShift(ctx, s, content);
  const side = alignSide(s.align);
  const lineXOf = (lw, extra) => (side === 'left' ? -w / 2 : side === 'right' ? w / 2 - lw - extra : -(lw + extra) / 2);
  const X = (li) => lineXOf(L.widths[li] + L.leads[li], 0) + L.leads[li];
  const shiftX = (L.pad.left - L.pad.right) / 2, shiftY = (L.pad.top - L.pad.bottom) / 2;
  units.forEach((u, li) => {
    // runs of clusters [from, to]: a character, a word, or the line without its outer spaces
    const runs = [];
    let open = -1;
    u.cl.forEach((c, i) => {
      const space = !c.trim();
      if (unit === 'chars') {
        if (!space) runs.push([i, i]);
      } else if (!space && open < 0) open = i;
      else if (space && open >= 0 && unit === 'words') {
        runs.push([open, i - 1]);
        open = -1;
      }
    });
    if (unit !== 'chars' && open >= 0) {
      let end = u.cl.length - 1;
      while (end > open && !u.cl[end].trim()) end--;
      runs.push([open, end]);
    }
    for (const [a, b] of runs) {
      const text = u.cl.slice(a, b + 1).join('');
      // drawn on its own the piece is centred on its full width (letter spacing included)
      const at = L.ats[li] + u.off[a];
      const pw = spaced(ctx, L, li, () => wide(ctx, s, text, at, size));
      // (bigger words make room above them, in the piece as in the whole)
      const lift = (lineH * (tallOf(s, text, at) - 1)) / 2;
      const x = X(li) + u.xs[a].x + pw / 2, mid = top + L.ys[li] + lineH / 2 + dy;
      pieces.push({ text, x, y: mid - capShift(ctx, s, text) - lift, a: 0, line: li, gx: x + shiftX, gy: mid + shiftY, pw, ...(unit === 'lines' && L.just?.[li] ? { ws: L.just[li] } : {}), ...runsOf(text, at) });
    }
  });
  resetSpacing(ctx);
  return { size, pieces };
}

/**
 * How far down (px) all-caps text moves to sit in the middle of its lines. Fonts leave room below the
 * baseline for letters such as g and y; capitals don't use it, so they looked 8 to 17% of their height
 * too high. Only for text without small letters (they need that room), and only where `capCenter` is
 * set: older projects keep their look. The font must already be set on ctx.
 */
export function capShift(ctx, s, content) {
  if (!s.capCenter || !/[\p{Lu}\p{Nd}]/u.test(content) || /[\p{Ll}\p{Lo}]/u.test(content)) return 0;
  const keep = ctx.textBaseline;
  ctx.textBaseline = 'middle';
  const m = ctx.measureText('H');
  ctx.textBaseline = keep;
  return ((m.actualBoundingBoxAscent || 0) - (m.actualBoundingBoxDescent || 0)) / 2;
}

/**
 * Draw a text clip centred at (0, 0) of the current transform. `px` = pixels per design unit
 * (frame height / 1080). Returns its { w, h } in those pixels.
 * opts.fast: a cheaper look for slow devices in preview (no per-letter blur).
 * opts.letters: a list to put the letters in instead of drawing them, for real 3D (three/letters.js).
 */
export function drawText(ctx, s, t, dur, px, opts = {}) {
  const content = s.uppercase ? s.content.toUpperCase() : s.content;
  s = withRuns(s, content);
  const dev = hasDevanagari(content);
  const st = textAnimState(s.anim, t, dur, s.size * px);
  setSpacing(ctx, s, dev, px);
  const L = layoutText(ctx, s, content, px, dev);
  const { size, lines, lineH, pad } = L;
  ctx.font = fontString(s, size); // the fit search may have left another size set
  const w = L.areaW;
  const h = L.blockH;
  const along = onPath(s) ? layTextPath(s, { units: lineUnits(ctx, L), widths: L.widths, ys: L.ys.map((y) => y + lineH / 2 - h / 2), lineH, size, px, drop: baselineDrop(ctx, ctx.font) }) : null;
  const box = along?.fixed ? { w: along.box.w, h: along.box.h } : along ? { w: along.box.w + (pad.left + pad.right) * px, h: along.box.h + (pad.top + pad.bottom) * px } : L.box;
  if (st.alpha <= 0.001) {
    resetSpacing(ctx);
    return box;
  }

  ctx.save();
  ctx.translate(st.dx, st.dy);
  ctx.rotate((st.rotation * Math.PI) / 180);
  ctx.scale(st.scale, st.scale);
  ctx.globalAlpha *= st.alpha;
  if (st.blur > 0.5) ctx.filter = `blur(${st.blur * px}px)`;

  const bgMode = s.bgMode || 'block';
  const bgAnim = s.bgAnim && s.bgAnim !== 'none' ? s.bgAnim : null;
  if (s.background && bgMode === 'block' && !bgAnim) {
    ctx.fillStyle = canvasPaint(ctx, s.bgColor, -box.w / 2, -box.h / 2, box.w, box.h);
    roundRect(ctx, -box.w / 2, -box.h / 2, box.w, box.h, s.bgRadius * px);
    ctx.fill();
  }
  if (L.clip) {
    ctx.beginPath();
    ctx.rect(-box.w / 2, -box.h / 2, box.w, box.h);
    ctx.clip();
  }
  // the box stays centred on the clip; uneven padding moves the words inside it instead
  const shiftX = ((pad.left - pad.right) / 2) * px, shiftY = ((pad.top - pad.bottom) / 2) * px;
  ctx.translate(shiftX, shiftY);

  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  if (along) {
    // letters on a curve: shown together or one after another (typewriter), in / out move them as one
    const all = along.letters.length;
    const from = st.erase < 1 ? all - Math.round(all * st.erase) : 0, to = Math.round(all * st.reveal);
    ctx.textAlign = 'center';
    const draw = (mode) => along.letters.forEach((l, i) => {
      if (i < from || i >= to || !l.text.trim()) return;
      ctx.save();
      ctx.translate(l.x, l.y);
      ctx.rotate(l.a);
      paintText(ctx, s, l.text, L.ats[l.line] + L.units[l.line].off[l.i], size, 0, 0, px, null, mode);
      ctx.restore();
    });
    // outlines first, so one letter's outline never covers the letter before it
    if (s.strokeWidth > 0) draw('stroke');
    draw('fill');
    ctx.restore();
    resetSpacing(ctx);
    return box;
  }
  // where the block of lines starts inside the box (free text: the block is the box)
  const vAlign = s.box ? s.vAlign || 'middle' : 'middle';
  const top = vAlign === 'top' ? -L.areaH / 2 : vAlign === 'bottom' ? L.areaH / 2 - h : -h / 2;
  // a gradient fill / stroke spans the whole block of lines, not each glyph
  const dy = (L.capDy ??= {})[s.capCenter ? 1 : 0] ??= capShift(ctx, s, content);
  const area = { x: -w / 2, y: top - dy, w, h };
  const side = alignSide(s.align);
  const lineXOf = (lw, extra) => (side === 'left' ? -w / 2 : side === 'right' ? w / 2 - lw - extra : -(lw + extra) / 2);
  // where line li's text starts (after its indent / list marker), and where the line's top is
  const X = (li, extra = 0) => lineXOf(L.widths[li] + L.leads[li], extra) + L.leads[li];
  const Y = (li) => top + L.ys[li];
  if (s.background && (bgMode !== 'block' || bgAnim)) {
    const blockRect = { x: -box.w / 2 - shiftX, y: -box.h / 2 - shiftY, w: box.w, h: box.h };
    drawTextBackground(ctx, s, L, { px, top, X, Y, t, st, blockRect });
  }
  // the letters and list markers, not the background behind them
  if (dy) ctx.translate(0, dy);

  // After Effects style text animators (Animation tab > Advanced): a transform per letter
  const per = s.advanced ? evaluateAnimators(s.animators, lines, t, dur, paintColor(s.color), paintColor(s.strokeColor, '#000000')) : null;
  const revealing = st.reveal < 1 || st.erase < 1;
  if (!st.perChar && !per && !revealing && !opts.letters) {
    ctx.textAlign = 'left';
    drawMarkers(ctx, s, L, { X, Y, px, area, image: opts.markerImage });
    lines.forEach((line, li) => spaced(ctx, L, li, () => paintText(ctx, s, line, L.ats[li], size, X(li), Y(li) + lineH / 2, px, area)));
  } else {
    drawAnimatedLines(ctx, s, L, st, per, { t, px, area, X, Y, fast: !!opts.fast, image: opts.markerImage, letters: opts.letters });
  }
  ctx.restore();
  resetSpacing(ctx);
  return box;
}

/**
 * The list markers (text.list) of the lines that have one. `look(li)`: how line li shows this
 * frame ({ alpha, dx, dy }) or null while it is hidden; without it every marker shows as is.
 */
function drawMarkers(ctx, s, L, { X, Y, px, area, image, look }) {
  if (!L.markers?.some(Boolean)) return;
  const color = s.list?.color || s.color;
  const ms = { ...s, color };
  const paint = area && isGradient(color) ? canvasPaint(ctx, color, area.x, area.y, area.w, area.h) : paintColor(color, '#ffffff');
  L.markers.forEach((m, li) => {
    if (!m) return;
    const lk = look ? look(li) : { alpha: 1, dx: 0, dy: 0 };
    if (!lk || lk.alpha <= 0.001) return;
    const x = X(li) - L.leads[li] + m.off + (lk.dx || 0);
    const y = Y(li) + L.lineH / 2 + (lk.dy || 0);
    ctx.save();
    ctx.globalAlpha *= lk.alpha;
    if (m.kind === 'text') {
      ctx.font = fontString(s, m.size);
      paintGlyphs(ctx, ms, m.text, x, y, px, area);
    } else {
      if (s.shadow) {
        ctx.shadowColor = s.shadowColor;
        ctx.shadowBlur = s.shadowBlur * px;
        ctx.shadowOffsetY = 3 * px;
      }
      drawListMarker(ctx, m, x, y, m.size, paint, m.kind === 'image' ? image : null);
    }
    ctx.restore();
  });
  ctx.font = fontString(s, L.size);
}

// ---- text backgrounds ----------------------------------------------------------------------------

/** A rounded rectangle added to a path (Path2D or a context). */
function addRound(p, x, y, w, h, r) {
  if (!(w > 0) || !(h > 0)) return;
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  p.moveTo(x + rr, y);
  p.arcTo(x + w, y, x + w, y + h, rr);
  p.arcTo(x + w, y + h, x, y + h, rr);
  p.arcTo(x, y + h, x, y, rr);
  p.arcTo(x, y, x + w, y, rr);
  p.closePath();
}

/**
 * The rectangles a background mode is made of, in the text's own coordinates (after the padding
 * shift). `grow(i, n)`: how much of piece i is shown (0..1), or null. `visible`: per line, how many
 * of its letters are shown (Follow text), or null.
 */
function bgPieces(ctx, s, L, { px, X, Y, grow, visible }) {
  const mode = s.bgMode;
  const pad = bgPads(s);
  const P = { top: pad.top * px, right: pad.right * px, bottom: pad.bottom * px, left: pad.left * px };
  const gap = Math.max(0, s.bgGap ?? 8) * px;
  const n = L.lines.length;
  const units = mode === 'words' || visible ? lineUnits(ctx, L) : null;
  // a line's text extent, cut down to its shown letters
  // (a line's extent includes the room for its indent / list marker)
  const lineW = (li) => {
    const lead = L.leads[li];
    if (!visible) return L.widths[li] + lead;
    const u = units[li], k = visible[li];
    if (k <= 0) return 0;
    if (k >= u.cl.length) return L.widths[li] + lead;
    return lead + u.xs[k - 1].x + u.xs[k - 1].w;
  };
  const anchor = (x, w, k) => (alignSide(s.align) === 'left' ? x : alignSide(s.align) === 'right' ? x + w * (1 - k) : x + (w * (1 - k)) / 2);
  const lines = L.lines.map((_, li) => {
    const x = X(li) - L.leads[li];
    // typed text is drawn from the start of its full line, so the shown part starts there too
    let w = lineW(li), lx = x;
    const k = grow ? grow(li, n) : 1;
    if (k < 1) { lx = anchor(lx, w, k); w *= k; }
    return { x: lx, w, top: Y(li) - (L.above?.[li] || 0), bottom: Y(li) + L.lineH };
  });
  // vertical extent of a bar on line li: the padding outside the block, half the gap between lines
  const barTop = (li) => (li === 0 ? lines[li].top - P.top : lines[li].top + gap / 2);
  const barBottom = (li) => (li === n - 1 ? lines[li].bottom + P.bottom : lines[li].bottom - gap / 2);
  const rects = [];
  // fit: the shape runs on through paragraph spacing (each line reaches down to the next)
  if (mode === 'fit') return { outlines: fusedOutlines(lines.map((q, li) => (li < n - 1 && lines[li + 1].w > 0 ? { ...q, bottom: lines[li + 1].top } : q)), P, (s.bgRadius ?? 12) * px), lines };
  if (mode === 'bars') {
    lines.forEach((q, li) => q.w > 0 && rects.push({ x: q.x - P.left, y: barTop(li), w: q.w + P.left + P.right, h: barBottom(li) - barTop(li) }));
  } else if (mode === 'underline') {
    // a marker behind the lower 40% of each line
    lines.forEach((q) => q.w > 0 && rects.push({ x: q.x - P.left / 2, y: q.bottom - L.lineH * 0.4, w: q.w + (P.left + P.right) / 2, h: L.lineH * 0.4 }));
  } else if (mode === 'words') {
    let wordNo = 0;
    const total = L.wordTotal || 1;
    units.forEach((u, li) => {
      const x0 = X(li);
      const limit = visible ? visible[li] : u.cl.length;
      let i = 0;
      while (i < limit) {
        if (!u.cl[i].trim()) { i++; continue; }
        const wd = u.wd[i];
        let j = i;
        while (j + 1 < limit && u.wd[j + 1] === wd && u.cl[j + 1].trim()) j++;
        let x = x0 + u.xs[i].x, w = u.xs[j].x + u.xs[j].w - u.xs[i].x;
        const k = grow ? grow(wordNo, total) : 1;
        if (k < 1) { x = anchor(x, w, k); w *= k; }
        rects.push({ x: x - P.left / 2, y: barTop(li), w: w + (P.left + P.right) / 2, h: barBottom(li) - barTop(li) });
        wordNo++;
        i = j + 1;
        while (i < limit && u.wd[i] === wd) i++;
      }
    });
  } else {
    // block: one box around the shown lines
    const shown = lines.filter((q) => q.w > 0);
    if (shown.length) {
      const x = Math.min(...shown.map((q) => q.x)), r = Math.max(...shown.map((q) => q.x + q.w));
      rects.push({ x: x - P.left, y: lines[0].top - P.top, w: r - x + P.left + P.right, h: lines[n - 1].bottom - lines[0].top + P.top + P.bottom });
    }
  }
  return { rects, lines };
}

/** One path for the whole background (one fill: no darker overlaps) and its bounds. */
function bgShape(ctx, s, L, opts) {
  const { rects, outlines } = bgPieces(ctx, s, L, opts);
  const r = (s.bgRadius ?? 12) * opts.px;
  const path = new Path2D();
  const xs = [], ys = [];
  if (outlines) {
    for (const o of outlines) {
      traceRounded(path, o, r);
      for (const [x, y] of o) xs.push(x), ys.push(y);
    }
  } else {
    for (const q of rects) {
      addRound(path, q.x, q.y, q.w, q.h, r);
      xs.push(q.x, q.x + q.w);
      ys.push(q.y, q.y + q.h);
    }
  }
  if (!xs.length) return null;
  const x = Math.min(...xs), y = Math.min(...ys);
  return { path, bounds: { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y } };
}

/**
 * Draw the text background for every mode but a still Block (drawn the old way). The shape is
 * cached with the layout; while bgAnim plays it is built for each frame.
 */
function drawTextBackground(ctx, s, L, { px, top, X, Y, t, st, blockRect }) {
  const anim = s.bgAnim && s.bgAnim !== 'none' ? s.bgAnim : null;
  const D = Math.max(0.05, s.anim?.inDuration ?? 0.5);
  const STAGGER = 0.06;
  let shape = null, alpha = 1, scale = 1;
  const pieceCount = s.bgMode === 'words' ? L.wordTotal || 1 : L.lines.length;
  const growing = anim === 'grow' || (anim === 'follow' && st.reveal >= 1);
  const playing = anim && t < D + (growing ? STAGGER * pieceCount : 0);
  if (playing && growing) {
    const grow = (i) => easeOut(clamp01((t - i * STAGGER) / D));
    if ((s.bgMode || 'block') === 'block') {
      // block: the one box opens from the aligned side
      const k = grow(0);
      const w = blockRect.w * k, x = alignSide(s.align) === 'left' ? blockRect.x : alignSide(s.align) === 'right' ? blockRect.x + blockRect.w - w : blockRect.x + (blockRect.w - w) / 2;
      shape = { path: new Path2D(), bounds: { ...blockRect, x, w } };
      addRound(shape.path, x, blockRect.y, w, blockRect.h, s.bgRadius * px);
    } else shape = bgShape(ctx, s, L, { px, X, Y, grow });
  } else if (anim === 'follow' && st.reveal < 1) {
    // typewriter: the box grows with the letters shown
    const units = lineUnits(ctx, L);
    const byWord = s.anim?.inUnit === 'word', byLine = s.anim?.inUnit === 'line';
    const total = byLine ? L.lines.length : byWord ? L.wordTotal : L.clusterTotal;
    const shownCount = Math.floor(total * st.reveal + 1e-6);
    let ci = 0;
    const visible = units.map((u, li) => {
      let k = 0;
      while (k < u.cl.length && (byLine ? li : byWord ? u.wd[k] : ci + k) < shownCount) k++;
      ci += u.cl.length;
      return k;
    });
    shape = bgShape(ctx, { ...s, bgMode: s.bgMode || 'block' }, L, { px, X, Y, visible });
  } else {
    if (playing && anim === 'fade') alpha = easeOut(clamp01(t / D));
    if (playing && anim === 'pop') scale = Math.max(0, backOut(clamp01(t / D)));
    if ((s.bgMode || 'block') === 'block') {
      shape = { path: new Path2D(), bounds: blockRect };
      addRound(shape.path, blockRect.x, blockRect.y, blockRect.w, blockRect.h, s.bgRadius * px);
    } else {
      const key = [s.bgMode, s.bgGap, s.bgRadius, s.align, s.box ? s.vAlign : '', top].join('|');
      L.bg ||= new Map();
      shape = L.bg.get(key);
      if (shape === undefined) {
        shape = bgShape(ctx, s, L, { px, X, Y });
        L.bg.set(key, shape);
      }
    }
  }
  if (!shape || alpha <= 0.001 || scale <= 0.001) return;
  const b = shape.bounds;
  ctx.save();
  ctx.globalAlpha *= alpha;
  if (scale !== 1) {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);
  }
  ctx.fillStyle = canvasPaint(ctx, s.bgColor, b.x, b.y, b.w, b.h);
  ctx.fill(shape.path);
  ctx.restore();
}

/**
 * Text that moves or appears letter by letter (or word by word). Every index here counts
 * grapheme clusters, the same units the animators use, so per[i] is always the letter drawn.
 */
function drawAnimatedLines(ctx, s, L, st, per, { t, px, area, X, Y, fast, image, letters }) {
  const units = lineUnits(ctx, L);
  const { lines, lineH, size } = L;
  const anim = s.anim || {};
  const byWordIn = anim.inUnit === 'word';
  const revealUnit = st.reveal < 1 ? anim.inUnit : anim.outUnit;
  const revealByWord = revealUnit === 'word';
  const revealByLine = revealUnit === 'line';
  const revealTotal = revealByLine ? lines.length : revealByWord ? L.wordTotal : L.clusterTotal;
  const visible = Math.floor(revealTotal * Math.min(st.reveal, st.erase) + 1e-6);
  const shown = (ci, wi, li) => (revealByLine ? li : revealByWord ? wi : ci) < visible;
  ctx.textAlign = 'left';

  // typewriter alone: the visible part of each line is ONE string, so the font shapes it
  if (!st.perChar && !per && !letters) {
    let ci = 0;
    const counts = lines.map((line, li) => {
      const u = units[li];
      let n = 0;
      while (n < u.cl.length && shown(ci + n, u.wd[n], li)) n++;
      ci += u.cl.length;
      return n;
    });
    // a line's marker appears with its first letter
    drawMarkers(ctx, s, L, { X, Y, px, area, image, look: (li) => (counts[li] > 0 || !units[li].cl.length ? { alpha: 1 } : null) });
    lines.forEach((line, li) => {
      const n = counts[li];
      if (n > 0) spaced(ctx, L, li, () => paintText(ctx, s, n === units[li].cl.length ? line : units[li].cl.slice(0, n).join(''), L.ats[li], size, X(li), Y(li) + lineH / 2, px, area));
    });
    return;
  }

  const pc = st.perChar || {};
  // whole words move together when the animation goes by word: fewer draws, better shaping
  const groupWords = !per && !pc.wave && !pc.rainbow && pc.kind === 'letters' && byWordIn && (revealByWord || st.reveal >= 1 && st.erase >= 1);
  const lettersTotal = byWordIn ? L.wordTotal : L.clusterTotal;
  const spread = byWordIn ? 2 : 4;
  // the piece-by-piece animations (Word pop, Line slide...): a piece is a letter, a word or a line
  const look = UNIT_LOOKS[pc.kind];
  const unit = look ? anim.inUnit || TEXT_UNIT_ANIMS[pc.kind] || 'word' : null;
  const unitTotal = unit === 'line' ? lines.length : unit === 'word' ? L.wordTotal : L.clusterTotal;
  const unitOf = (p) => (unit === 'line' ? p.li : unit === 'word' ? p.wi : p.ci);
  // whole words / lines move as one string (better shaping) unless a loop or animator needs letters
  const groupBy = groupWords ? 'word' : look && unit !== 'letter' && !per && !pc.wave && !pc.rainbow && st.reveal >= 1 && st.erase >= 1 ? unit : null;
  const gradText = isGradient(s.color) || isGradient(s.strokeColor) || !!s.rr?.some((r) => isGradient(r.color));
  const baseFilter = ctx.filter;
  const pieces = [];
  let ci = 0;
  let lower = 0; // how far the animators' line spacing has pushed this line down
  lines.forEach((line, li) => {
    const u = units[li];
    if (per && li > 0) lower += (per[ci]?.lineSpacing || 0) * px;
    const y = Y(li) + lineH / 2 + lower;
    const linePieces = [];
    let tracked = 0;
    for (let g = 0; g < u.cl.length; g++) {
      const c = ci + g;
      const wi = u.wd[g];
      if (g > 0 && (groupBy === 'line' || (groupBy === 'word' && u.wd[g - 1] === wi))) {
        const last = linePieces[linePieces.length - 1];
        last.text += u.cl[g];
        last.w = u.xs[g].x + u.xs[g].w - last.x0;
        if (u.cl[g].trim()) last.ink = last.w; // width without trailing spaces
        continue;
      }
      // a letter turned into another one (Character Offset / Value) takes that one's width
      const text = per ? otherLetter(u.cl[g], per[c]) : u.cl[g];
      const w = text === u.cl[g] ? u.xs[g].w : wide(ctx, s, text, L.ats[li] + u.off[g], size);
      linePieces.push({ at: L.ats[li] + u.off[g], text, x: u.xs[g].x + tracked, x0: u.xs[g].x, w, ink: u.cl[g].trim() ? u.xs[g].w : 0, ci: c, wi, li, y });
      if (per) tracked += (per[c]?.tracking || 0) * px + w - u.xs[g].w;
    }
    const x0 = X(li, tracked);
    for (const p of linePieces) {
      p.x += x0;
      if (!shown(p.ci, p.wi, p.li)) break;
      pieces.push(p);
    }
    ci += u.cl.length;
  });

  // what each piece looks like this frame
  const looks = pieces.map((p) => {
    let dy = 0, dx = 0, alpha = 1, scale = 1, blur = 0, wipe = 1, mark = 0;
    if (pc.wave) dy = Math.sin(t * 6 - p.ci * 0.55) * size * 0.12;
    if (pc.kind === 'letters') {
      const k = clamp01((pc.k * (lettersTotal + spread)) / spread - (byWordIn ? p.wi : p.ci) / spread);
      alpha = k;
      dy += (1 - easeOut(k)) * size * 0.5;
    } else if (look) {
      const sp = UNIT_SPREAD[unit];
      const i = unitOf(p);
      const o = look(clamp01((pc.k * (unitTotal + sp)) / sp - i / sp), i, size);
      dy += o.dy || 0;
      dx = o.dx || 0;
      alpha = o.alpha ?? 1;
      scale = o.scale ?? 1;
      blur = fast ? 0 : (o.blur || 0) * px;
      if (fast && o.blur) alpha *= 1 / (1 + o.blur * 0.1);
      wipe = o.wipe ?? 1;
      mark = o.mark || 0;
    }
    let fill = pc.rainbow ? `hsl(${(p.ci * 28 + t * 160) % 360} 95% 60%)` : null;
    const a = per?.[p.ci];
    if (a) {
      alpha *= a.alpha;
      if (a.color) fill = a.color;
      scale = a.scale;
      blur = a.blur;
      // letters turned in depth fade out as they pass the camera
      if (a.dz < -CAMERA * 0.6) alpha *= clamp01((a.dz + CAMERA * 0.95) / (CAMERA * 0.35));
      // slow devices: a blur filter per letter is too costly; fade and grow a little instead
      if (fast && blur > 0.3) {
        alpha *= 1 / (1 + blur * 0.06);
        scale *= 1 + Math.min(blur, 40) * 0.004;
        blur = 0;
      }
    }
    const line = a && (a.strokeWidth || a.strokeColor);
    const ss = fill || line ? { ...s, ...(fill ? { color: fill } : {}), ...(line ? { strokeWidth: Math.max(0, (s.strokeWidth || 0) + a.strokeWidth), strokeColor: a.strokeColor || s.strokeColor } : {}) } : s;
    return { p, a, dy, dx, alpha, scale, blur, wipe, mark, plain: !!fill, ss };
  });

  const paintPiece = (L2, mode) => {
    const { p, a, dy, dx, alpha, blur, wipe, mark, ss, plain } = L2;
    let { scale } = L2;
    if (alpha <= 0.001 || scale <= 0.001 || wipe <= 0.001) return;
    ctx.save();
    if (L.just?.[p.li]) ctx.wordSpacing = `${(parseFloat(ctx.wordSpacing) || 0) + L.just[p.li]}px`;
    ctx.globalAlpha *= alpha;
    if (a) {
      // transform around the letter's own centre, like AE's per-character anchor
      let ox = p.x + p.w / 2 + a.dx * px, oy = p.y + dy + a.dy * px;
      // the point the letter turns and grows about, moved off its middle
      const ax = a.ax * px, ay = a.ay * px;
      if (a.rx || a.ry) {
        paintInDepth(ctx, p, a, { ox, oy, scale, blur: blur * px, px, size, area, stroke: ss.strokeWidth || 0, shadow: ss.shadow ? ss.shadowBlur || 0 : 0 }, (c, cx, cy) => {
          const local = gradText ? { x: area.x - cx, y: area.y - cy, w: area.w, h: area.h } : area;
          if (a.sx !== 1 || a.sy !== 1) c.scale(a.sx, a.sy);
          paintText(c, ss, p.text, p.at, size, -p.w / 2 - ax, -ay, px, local, mode, plain);
        });
        ctx.restore();
        return;
      }
      if (a.dz) {
        // straight on, nearer or further: bigger or smaller, towards the middle of the text
        const f = CAMERA / Math.max(CAMERA * 0.05, CAMERA + a.dz);
        const vx = area.x + area.w / 2, vy = area.y + area.h / 2;
        ox = vx + (ox - vx) * f;
        oy = vy + (oy - vy) * f;
        scale *= f;
      }
      ctx.translate(ox, oy);
      if (a.rotation) ctx.rotate((a.rotation * Math.PI) / 180);
      if (a.skew) ctx.transform(1, 0, Math.tan((-a.skew * Math.PI) / 180), 1, 0, 0);
      if (scale !== 1 || a.sx !== 1 || a.sy !== 1) ctx.scale(scale * a.sx, scale * a.sy);
      if (blur > 0.3) ctx.filter = `${baseFilter && baseFilter !== 'none' ? `${baseFilter} ` : ''}blur(${blur * px}px)`;
      // the gradient stays put in the block while the letter moves through it
      const local = gradText ? { x: area.x - ox, y: area.y - oy, w: area.w, h: area.h } : area;
      paintText(ctx, ss, p.text, p.at, size, -p.w / 2 - ax, -ay, px, local, mode, plain);
    } else if (dx || scale !== 1 || blur > 0.3 || wipe < 1 || mark > 0) {
      // a piece-by-piece animation: move / grow it around its own centre
      const ox = p.x + p.w / 2 + dx, oy = p.y + dy;
      ctx.translate(ox, oy);
      if (scale !== 1) ctx.scale(scale, scale);
      const ink = p.ink || p.w;
      if (mark > 0 && mode !== 'fill') {
        // Highlight sweep: a marker behind the lower part of the piece, drawn left to right
        ctx.fillStyle = 'rgba(255, 214, 10, 0.9)';
        ctx.fillRect(-p.w / 2 - size * 0.06, -size * 0.05, (ink + size * 0.12) * mark, size * 0.5);
      }
      if (wipe < 1) {
        // Box reveal: the piece shows from left to right
        ctx.beginPath();
        ctx.rect(-p.w / 2 - size * 0.3, -size * 2, (ink + size * 0.6) * wipe, size * 4);
        ctx.clip();
      }
      if (blur > 0.3) ctx.filter = `${baseFilter && baseFilter !== 'none' ? `${baseFilter} ` : ''}blur(${blur}px)`;
      const local = gradText ? { x: area.x - ox, y: area.y - oy, w: area.w, h: area.h } : area;
      paintText(ctx, ss, p.text, p.at, size, -p.w / 2, 0, px, local, mode, plain);
    } else paintText(ctx, ss, p.text, p.at, size, p.x, p.y + dy, px, area, mode, plain);
    ctx.restore();
  };
  // a line's marker moves and fades with the first piece of its line
  drawMarkers(ctx, s, L, {
    X, Y, px, area, image,
    look: (li) => {
      const l = looks.find((x) => x.p.li === li);
      return l ? { alpha: l.alpha, dx: l.dx, dy: l.dy } : null;
    },
  });
  if (letters) {
    const m = ctx.getTransform(), { font, textBaseline, letterSpacing } = ctx;
    for (const { p, a, dy, dx, alpha, scale, blur, ss, plain } of looks) {
      if (!p.text.trim() || alpha <= 0.001 || scale <= 0.001) continue;
      const pad = size * 0.35 + ((ss.strokeWidth || 0) * 2 + (ss.shadow ? (ss.shadowBlur || 0) * 2 + 3 : 0) + blur * 3 + 4) * px;
      const cx = p.x + p.w / 2, cy = p.y;
      const local = gradText ? { x: area.x - cx, y: area.y - cy, w: area.w, h: area.h } : area;
      const at = m.transformPoint({ x: cx + dx + (a?.dx || 0) * px, y: cy + dy + (a?.dy || 0) * px });
      letters.push({
        x: at.x, y: at.y, w: p.w + pad * 2, h: size * 1.5 + pad * 2, alpha: alpha * ctx.globalAlpha,
        // the point it turns about, from its middle, and how it stands (degrees, px of the canvas)
        ax: (a?.ax || 0) * px, ay: (a?.ay || 0) * px, z: (a?.dz || 0) * px, rx: a?.rx || 0, ry: a?.ry || 0,
        rotation: (a?.rotation || 0) + (Math.atan2(m.b, m.a) * 180) / Math.PI, skew: a?.skew || 0,
        sx: scale * (a?.sx ?? 1) * Math.hypot(m.a, m.b), sy: scale * (a?.sy ?? 1) * Math.hypot(m.c, m.d),
        // letters with the same key look the same
        key: JSON.stringify([p.text, font, letterSpacing, Math.round(p.w * 4), ss.color, ss.strokeWidth, ss.strokeColor, ss.shadow && [ss.shadowColor, ss.shadowBlur], Math.round(blur * 4), px, ss.rr && [p.at, ss.rr], gradText && [Math.round(local.x), Math.round(local.y), area.w, area.h]]),
        paint: (c) => {
          Object.assign(c, { font, textBaseline, textAlign: 'left', lineJoin: 'round' });
          if ('letterSpacing' in c) c.letterSpacing = letterSpacing;
          if (blur > 0.3) c.filter = `blur(${blur * px * Math.abs(c.getTransform().a)}px)`;
          paintText(c, ss, p.text, p.at, size, -p.w / 2, 0, px, local, 'all', plain);
        },
      });
    }
    return;
  }
  // letters at different depths: the far ones first
  if (per && looks.some((l) => l.a?.dz)) looks.sort((x, y) => (y.a?.dz || 0) - (x.a?.dz || 0));
  // with an outline: every outline first, then every fill, so no outline covers its neighbour
  if (looks.some((l) => l.ss.strokeWidth > 0)) {
    for (const l of looks) paintPiece(l, 'stroke');
    for (const l of looks) paintPiece(l, 'fill');
  } else for (const l of looks) paintPiece(l, 'all');
}

// how far the camera is from letters that move in depth, px of a 1080-high frame (a 50 mm lens)
const CAMERA = 1500;

// canvases that only grow: every letter has its own size
const glyphCanvases = {};
function glyphCanvas(key, w, h) {
  const c = (glyphCanvases[key] ||= typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(w, h));
  // (a little more than asked for: scaling reads just past the edge, where an older letter could be)
  if (c.width < w + 4) c.width = w + 4;
  if (c.height < h + 4) c.height = h + 4;
  const x = c.getContext('2d');
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.clearRect(0, 0, w + 4, h + 4);
  return x;
}

/**
 * One letter turned about its own middle in perspective (rx, ry, and dz away from the viewer), the
 * way a 3D layer turns. The canvas can only shear, so the letter is painted flat, then put down in
 * thin strips across the way it recedes.
 * `paint(ctx, cx, cy)` draws it flat with its middle at 0, 0 (cx, cy: where that is in the text).
 */
function paintInDepth(ctx, p, a, { ox, oy, scale, blur, px, size, area, stroke, shadow }, paint) {
  const rad = Math.PI / 180, D = CAMERA * px;
  const [sx, cx, sy, cy, sz, cz] = [Math.sin(a.rx * rad), Math.cos(a.rx * rad), Math.sin(a.ry * rad), Math.cos(a.ry * rad), Math.sin(a.rotation * rad), Math.cos(a.rotation * rad)];
  const skew = Math.tan((-a.skew * Math.PI) / 180);
  const vx = area.x + area.w / 2, vy = area.y + area.h / 2;
  // a point of the flat letter -> where it lands, and how near it is
  const land = (u, v) => {
    const x0 = (u + skew * v) * scale, y0 = v * scale;
    const x = x0 * cz - y0 * sz, y = x0 * sz + y0 * cz;
    const z1 = -x * sy, x1 = x * cy;
    const y2 = y * cx - z1 * sx, z2 = y * sx + z1 * cx;
    const f = D / Math.max(D * 0.05, D + a.dz * px + z2);
    return [vx + (ox + x1 - vx) * f, vy + (oy + y2 - vy) * f, f];
  };
  const pad = size * 0.35 + (stroke * 2 + shadow * 2 + 4) * px;
  // room for a letter stretched on its own, or standing off the point it turns about
  const hw = (p.w / 2 + pad + Math.abs(a.ax) * px) * Math.max(1, a.sx), hh = (size * 0.75 + pad + Math.abs(a.ay) * px) * Math.max(1, a.sy);
  const corners = [land(-hw, -hh), land(hw, -hh), land(-hw, hh), land(hw, hh)];
  const m = ctx.getTransform();
  const zoom = Math.max(0.05, Math.hypot(m.a, m.b));
  // paint it as sharp as its nearest edge is shown
  const res = Math.max(0.1, Math.min(4, zoom * scale * Math.max(...corners.map((c) => c[2])), 2048 / Math.max(hw * 2, hh * 2)));
  const w = Math.max(1, Math.ceil(hw * 2 * res)), h = Math.max(1, Math.ceil(hh * 2 * res));
  const flat = glyphCanvas('flat', w, h);
  flat.save();
  flat.setTransform(res, 0, 0, res, w / 2, h / 2);
  flat.font = ctx.font;
  flat.textAlign = 'left';
  flat.textBaseline = ctx.textBaseline;
  if ('letterSpacing' in ctx) flat.letterSpacing = ctx.letterSpacing;
  paint(flat, ox, oy);
  flat.restore();

  // strips run across the direction that recedes most
  const across = Math.abs(sy * cx) * hw >= Math.abs(sx) * hh;
  const long = across ? w : h;
  const shown = Math.max(Math.hypot(corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]), Math.hypot(corners[2][0] - corners[0][0], corners[2][1] - corners[0][1])) * zoom;
  const n = Math.max(4, Math.min(64, Math.ceil(shown / 4), long));
  const strips = (c) => {
    for (let i = 0; i < n; i++) {
      const s0 = Math.floor((i / n) * long), s1 = Math.min(long, Math.ceil(((i + 1) / n) * long) + (i < n - 1 ? 1 : 0));
      if (s1 <= s0) continue;
      const [u0, u1, v0, v1] = across ? [s0 / res - hw, s1 / res - hw, -hh, hh] : [-hw, hw, s0 / res - hh, s1 / res - hh];
      const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
      const [l, r, t, b] = [land(u0, vm), land(u1, vm), land(um, v0), land(um, v1)];
      const mid = [(l[0] + r[0] + t[0] + b[0]) / 4, (l[1] + r[1] + t[1] + b[1]) / 4];
      const A = [(r[0] - l[0]) / (u1 - u0), (r[1] - l[1]) / (u1 - u0)], B = [(b[0] - t[0]) / (v1 - v0), (b[1] - t[1]) / (v1 - v0)];
      if (Math.abs(A[0] * B[1] - A[1] * B[0]) < 1e-5) continue; // edge on: nothing to see
      c.save();
      c.transform(A[0], A[1], B[0], B[1], mid[0], mid[1]);
      const [sx0, sy0, sw, sh] = across ? [s0, 0, s1 - s0, h] : [0, s0, w, s1 - s0];
      c.drawImage(flat.canvas, sx0, sy0, sw, sh, u0 - um, v0 - vm, u1 - u0, v1 - v0);
      c.restore();
    }
  };
  const filtered = ctx.filter && ctx.filter !== 'none';
  if (ctx.globalAlpha > 0.999 && blur <= 0.3 && !filtered) return strips(ctx);
  // see-through or blurred: put together first, or the strips' overlaps would show
  const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
  const x0 = Math.min(...xs) - 2, y0 = Math.min(...ys) - 2;
  const k = Math.min(zoom, 2048 / Math.max(1, Math.max(...xs) - x0, Math.max(...ys) - y0));
  const W = Math.max(1, Math.ceil((Math.max(...xs) - x0 + 2) * k)), H = Math.max(1, Math.ceil((Math.max(...ys) - y0 + 2) * k));
  const whole = glyphCanvas('whole', W, H);
  whole.save();
  whole.setTransform(k, 0, 0, k, -x0 * k, -y0 * k);
  strips(whole);
  whole.restore();
  if (blur > 0.3) ctx.filter = `${filtered ? `${ctx.filter} ` : ''}blur(${blur}px)`;
  ctx.drawImage(whole.canvas, 0, 0, W, H, x0, y0, W / k, H / k);
}

/** Paint text with the clip's stroke, shadow and fill. mode: 'all', 'stroke' or 'fill'. */
function paintGlyphs(ctx, s, text, x, y, px, area, mode = 'all') {
  const paint = (p) => (area && isGradient(p) ? canvasPaint(ctx, p, area.x, area.y, area.w, area.h) : paintColor(p, '#000000'));
  if (s.strokeWidth > 0 && mode !== 'fill') {
    ctx.strokeStyle = paint(s.strokeColor);
    ctx.lineWidth = s.strokeWidth * 2 * px;
    ctx.strokeText(text, x, y);
  }
  if (mode === 'stroke') return;
  if (s.shadow) {
    ctx.shadowColor = s.shadowColor;
    ctx.shadowBlur = s.shadowBlur * px;
    ctx.shadowOffsetY = 3 * px;
  }
  ctx.fillStyle = paint(s.color);
  ctx.fillText(text, x, y);
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
}

/** Loop animations for stickers / shapes: returns { dx, dy, scale, rotation, alpha }. */
export function stickerAnim(type, t, unit) {
  const a = { dx: 0, dy: 0, scale: 1, rotation: 0, alpha: 1 };
  switch (type) {
    case 'bounce': a.dy = -Math.abs(Math.sin(t * 4)) * unit * 0.25; break;
    case 'spin': a.rotation = (t * 180) % 360; break;
    case 'pulse': a.scale = 1 + 0.12 * Math.sin(t * 6); break;
    case 'float': a.dy = Math.sin(t * 2) * unit * 0.12; a.rotation = Math.sin(t * 1.5) * 4; break;
    case 'shake': a.dx = (hash(Math.floor(t * 30)) - 0.5) * unit * 0.12; a.rotation = (hash(Math.floor(t * 30) + 2) - 0.5) * 10; break;
    case 'wiggle': a.rotation = Math.sin(t * 12) * 12; break;
    case 'pop': a.scale = t < 0.4 ? Math.max(0, backOut(t / 0.4)) : 1; break;
    default:
  }
  return a;
}

/**
 * Trace a pen path. Points are { x, y, ix, iy, ox, oy }: a position and its in / out bezier
 * handles as offsets (0 = a sharp corner). (sx, sy) scale and (tx, ty) shift them into place.
 */
export function tracePath(ctx, points, closed, sx = 1, sy = 1, tx = 0, ty = 0) {
  if (!points?.length) return;
  const X = (v) => v * sx + tx, Y = (v) => v * sy + ty;
  const seg = (a, b) => {
    if (a.ox || a.oy || b.ix || b.iy) ctx.bezierCurveTo(X(a.x + (a.ox || 0)), Y(a.y + (a.oy || 0)), X(b.x + (b.ix || 0)), Y(b.y + (b.iy || 0)), X(b.x), Y(b.y));
    else ctx.lineTo(X(b.x), Y(b.y));
  };
  ctx.moveTo(X(points[0].x), Y(points[0].y));
  for (let i = 1; i < points.length; i++) seg(points[i - 1], points[i]);
  // two points can close too: a heart is only its top and its tip, joined by two curves
  if (closed && points.length > 1) {
    seg(points[points.length - 1], points[0]);
    ctx.closePath();
  }
}

/**
 * What a shape is drawn from: itself, or for a drawing (type 'vector', made from SVG) each of its
 * parts, bottom first. A part without its own fill or outline takes the shape's, so the Fill and
 * Outline controls recolour it. A part's outline width is a fraction of the longer side.
 */
export function shapeParts(shape, w, h) {
  if (shape.type !== 'vector') return [shape];
  return (shape.parts || []).map((p) => ({
    ...shape, type: 'contours', contours: p.contours, rule: p.rule,
    fill: p.fill ?? shape.fill, stroke: p.stroke ?? shape.stroke,
    strokeWidth: p.strokeWidth === undefined ? shape.strokeWidth : p.strokeWidth * Math.max(w, h),
    cap: shape.cap || 'round',
    paintBox: p.box || null,
  }));
}

/** A shape's paint; a gradient spans the shape's box, or for a part of a drawing with its own gradient that part's. */
export function shapePaint(ctx, shape, paint, w, h) {
  const b = shape.paintBox;
  return b ? canvasPaint(ctx, paint, b.x * w, b.y * h, b.w * w, b.h * h) : canvasPaint(ctx, paint, -w / 2, -h / 2, w, h);
}

/** Shape centred on (0, 0) inside w x h. */
export function drawShape(ctx, shape, w, h) {
  if (shape.items) {
    // fill: null asks for the outline only (tracing)
    if (shape.fill !== null) return drawItems(ctx, shape, w, h);
    ctx.beginPath();
    for (const { pts, closed } of itemPaths(shape, w, h)) {
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length - (closed ? 1 : 0); i++) ctx.lineTo(pts[i][0], pts[i][1]);
      if (closed) ctx.closePath();
    }
    return undefined;
  }
  if (shape.type === 'vector') {
    for (const part of shapeParts(shape, w, h)) drawShape(ctx, part, w, h);
    return;
  }
  ctx.beginPath();
  const hw = w / 2, hh = h / 2;
  switch (shape.type) {
    // corners: the layer's own corner radii (canvas px), set by the compositor
    case 'rect':
      if (shape.corners) cornerRect(ctx, -hw, -hh, w, h, shape.corners);
      else ctx.rect(-hw, -hh, w, h);
      break;
    case 'roundRect':
      if (shape.corners) cornerRect(ctx, -hw, -hh, w, h, shape.corners);
      else roundRect(ctx, -hw, -hh, w, h, Math.min(w, h) * 0.2);
      break;
    case 'circle': ctx.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2); break;
    case 'triangle': ctx.moveTo(0, -hh); ctx.lineTo(hw, hh); ctx.lineTo(-hw, hh); ctx.closePath(); break;
    case 'star':
    case 'burst': {
      const n = shape.type === 'star' ? 5 : 12;
      const inner = shape.type === 'star' ? 0.45 : 0.72;
      for (let i = 0; i < n * 2; i++) {
        const r = i % 2 ? inner : 1;
        const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
        ctx.lineTo(Math.cos(a) * hw * r, Math.sin(a) * hh * r);
      }
      ctx.closePath();
      break;
    }
    case 'heart': {
      ctx.moveTo(0, hh * 0.7);
      ctx.bezierCurveTo(-hw * 1.3, -hh * 0.2, -hw * 0.6, -hh * 1.1, 0, -hh * 0.45);
      ctx.bezierCurveTo(hw * 0.6, -hh * 1.1, hw * 1.3, -hh * 0.2, 0, hh * 0.7);
      break;
    }
    case 'arrow': {
      const sw = hh * 0.35;
      ctx.moveTo(-hw, -sw); ctx.lineTo(hw * 0.25, -sw); ctx.lineTo(hw * 0.25, -hh); ctx.lineTo(hw, 0);
      ctx.lineTo(hw * 0.25, hh); ctx.lineTo(hw * 0.25, sw); ctx.lineTo(-hw, sw); ctx.closePath();
      break;
    }
    case 'line': ctx.rect(-hw, -Math.max(2, hh * 0.08), w, Math.max(4, hh * 0.16)); break;
    case 'speech': {
      roundRect(ctx, -hw, -hh, w, h * 0.78, Math.min(w, h) * 0.18);
      ctx.moveTo(-hw * 0.4, hh * 0.56); ctx.lineTo(-hw * 0.55, hh); ctx.lineTo(-hw * 0.1, hh * 0.56);
      break;
    }
    // a custom shape drawn with the pen tool: points in -0.5..0.5 of the shape's box
    case 'path': tracePath(ctx, shape.points, shape.closed !== false, w, h); break;
    // one part of a drawing: any number of outlines, with holes
    case 'contours': for (const c of shape.contours || []) tracePath(ctx, c.points, c.closed, w, h); break;
    default: ctx.rect(-hw, -hh, w, h);
  }
  const fill = () => {
    if (isEmptyPaint(shape.fill) || (shape.type === 'path' && shape.closed === false)) return;
    ctx.fillStyle = shapePaint(ctx, shape, shape.fill, w, h);
    if (shape.rule === 'evenodd') ctx.fill('evenodd');
    else ctx.fill();
  };
  const stroke = () => {
    if (!(shape.strokeWidth > 0)) return;
    if (shape.cap) ctx.lineCap = ctx.lineJoin = shape.cap;
    ctx.strokeStyle = shapePaint(ctx, shape, shape.stroke || '#fff', w, h);
    ctx.lineWidth = shape.strokeWidth;
    ctx.stroke();
  };
  // strokeBehind: the outline under the fill (shapes made from text, which draws it that way)
  if (shape.strokeBehind) {
    stroke();
    fill();
  } else {
    fill();
    stroke();
  }
}

/** Social media elements, animated over their clip (`t` local, `dur` clip length). Returns { w, h }. */
export function drawSocial(ctx, type, t, dur, unit) {
  const clicked = t > Math.min(1.2, dur * 0.45);
  const pop = t < 0.35 ? Math.max(0, backOut(t / 0.35)) : 1;
  ctx.save();
  ctx.scale(pop, pop);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let w = unit * 3.4, h = unit * 0.95;
  if (type === 'subscribe' || type === 'follow') {
    const label = type === 'subscribe' ? (clicked ? 'SUBSCRIBED' : 'SUBSCRIBE') : clicked ? 'Following' : '+ Follow';
    ctx.fillStyle = clicked ? '#3f3f46' : type === 'subscribe' ? '#ff0033' : '#fe2c55';
    roundRect(ctx, -w / 2, -h / 2, w, h, type === 'subscribe' ? h * 0.18 : h / 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `800 ${unit * 0.42}px Inter, sans-serif`;
    ctx.fillText(label, type === 'subscribe' && clicked ? -unit * 0.3 : 0, 0);
    if (type === 'subscribe' && clicked) {
      ctx.font = `${unit * 0.45}px sans-serif`;
      ctx.fillText('🔔', w / 2 - unit * 0.5, 0);
    }
    // cursor that clicks the button
    const k = clamp01((t - Math.min(1.2, dur * 0.45) + 0.6) / 0.6);
    if (t < Math.min(1.2, dur * 0.45) + 0.4) {
      ctx.font = `${unit * 0.8}px sans-serif`;
      ctx.fillText('👆', w * 0.6 * (1 - easeInOut(k)) + w * 0.2, h * 0.6 + unit * 0.2 * (1 - k));
    }
  } else {
    const icons = { like: '👍', comment: '💬', share: '↗️', bell: '🔔' };
    w = h = unit * 1.5;
    ctx.fillStyle = type === 'like' && clicked ? '#0a84ff' : 'rgba(0,0,0,0.55)';
    ctx.beginPath();
    ctx.arc(0, 0, w / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    if (type === 'bell') ctx.rotate(Math.sin(t * 14) * 0.35 * Math.max(0, 1 - ((t * 0.7) % 1.5)));
    if (type === 'like' && clicked) ctx.scale(1 + 0.25 * Math.max(0, 1 - (t - dur * 0.45) * 3), 1 + 0.25 * Math.max(0, 1 - (t - dur * 0.45) * 3));
    ctx.font = `${unit * 0.8}px sans-serif`;
    ctx.fillText(icons[type] || '⭐', 0, unit * 0.04);
    ctx.restore();
    if (type === 'comment') {
      ctx.fillStyle = '#fff';
      ctx.font = `700 ${unit * 0.32}px Inter, sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText('Comment below!', w / 2 + unit * 0.2, 0);
      w = w + unit * 3.2;
    }
  }
  ctx.restore();
  return { w, h };
}

/** Generated overlays across the full frame. */
export function drawOverlay(ctx, id, t, W, H) {
  ctx.save();
  switch (id) {
    case 'lightLeak':
    case 'leakPink': {
      const colors = id === 'lightLeak' ? ['255,140,40', '255,200,80', '255,80,30'] : ['255,60,160', '200,80,255', '255,120,120'];
      for (let i = 0; i < 3; i++) {
        const x = W * (0.5 + 0.45 * Math.sin(t * 0.35 + i * 2.1));
        const y = H * (0.5 + 0.4 * Math.cos(t * 0.27 + i * 1.7));
        const r = Math.max(W, H) * (0.45 + 0.15 * Math.sin(t * 0.5 + i));
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        const a = 0.45 + 0.25 * Math.sin(t * 0.8 + i * 3);
        g.addColorStop(0, `rgba(${colors[i]},${a})`);
        g.addColorStop(1, `rgba(${colors[i]},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }
      break;
    }
    case 'dust': {
      const seed = Math.floor(t * 12);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      for (let i = 0; i < 50; i++) {
        const x = hash(seed * 31 + i) * W, y = hash(seed * 17 + i * 3) * H;
        const r = hash(seed + i * 7) * 2.2 * (H / 1080) + 0.5;
        ctx.globalAlpha = hash(seed + i) * 0.8;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = Math.max(1, H / 1080);
      for (let i = 0; i < 3; i++) {
        if (hash(seed * 5 + i) < 0.5) continue;
        const x = hash(seed * 13 + i) * W;
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + (hash(seed + i * 9) - 0.5) * 20, H);
        ctx.stroke();
      }
      break;
    }
    case 'bokeh': {
      for (let i = 0; i < 26; i++) {
        const speed = 0.02 + hash(i) * 0.05;
        const x = W * (hash(i * 3) + Math.sin(t * 0.4 + i) * 0.03);
        const y = H * (1.1 - ((hash(i * 7) + t * speed) % 1.2));
        const r = (H / 1080) * (25 + hash(i * 11) * 70);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        const hue = 30 + hash(i * 13) * 40;
        g.addColorStop(0, `hsla(${hue},100%,75%,0.55)`);
        g.addColorStop(0.7, `hsla(${hue},100%,70%,0.25)`);
        g.addColorStop(1, `hsla(${hue},100%,70%,0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'snow': {
      ctx.fillStyle = '#fff';
      for (let i = 0; i < 140; i++) {
        const speed = 0.05 + hash(i) * 0.12;
        const x = W * ((hash(i * 3) + Math.sin(t * 0.8 + i) * 0.02 + 1) % 1);
        const y = H * ((hash(i * 7) + t * speed) % 1);
        const r = (H / 1080) * (1.5 + hash(i * 5) * 4);
        ctx.globalAlpha = 0.5 + hash(i * 9) * 0.5;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'film': {
      const b = Math.min(W, H) * 0.07;
      const vertical = H > W;
      ctx.fillStyle = '#0a0a0a';
      if (vertical) { ctx.fillRect(0, 0, W, b); ctx.fillRect(0, H - b, W, b); }
      else { ctx.fillRect(0, 0, b, H); ctx.fillRect(W - b, 0, b, H); }
      ctx.fillStyle = '#e8e4da';
      const hole = b * 0.35;
      const len = vertical ? W : H;
      const offset = (t * 60) % (hole * 2.5);
      for (let p = -hole * 2.5 + offset; p < len; p += hole * 2.5) {
        if (vertical) { roundRect(ctx, p, b * 0.3, hole * 1.3, hole, 3); ctx.fill(); roundRect(ctx, p, H - b * 0.3 - hole, hole * 1.3, hole, 3); ctx.fill(); }
        else { roundRect(ctx, b * 0.3, p, hole, hole * 1.3, 3); ctx.fill(); roundRect(ctx, W - b * 0.3 - hole, p, hole, hole * 1.3, 3); ctx.fill(); }
      }
      break;
    }
    case 'frame': {
      const m = Math.min(W, H) * 0.04;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = m * 0.5;
      roundRect(ctx, m, m, W - m * 2, H - m * 2, m * 1.5);
      ctx.stroke();
      break;
    }
    case 'viewfinder': {
      const m = Math.min(W, H) * 0.06, l = Math.min(W, H) * 0.1;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = Math.max(2, H / 300);
      for (const [x, y, dx, dy] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) {
        ctx.beginPath();
        ctx.moveTo(x, y + dy * l);
        ctx.lineTo(x, y);
        ctx.lineTo(x + dx * l, y);
        ctx.stroke();
      }
      ctx.font = `700 ${H * 0.035}px Inter, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      ctx.fillText('REC', m + l * 0.9, m + l * 0.5);
      if (Math.floor(t * 2) % 2 === 0) {
        ctx.fillStyle = '#ff3b30';
        ctx.beginPath();
        ctx.arc(m + l * 0.55, m + l * 0.5, H * 0.012, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'right';
      const s = Math.floor(t);
      ctx.fillText(`00:${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`, W - m - l * 0.4, m + l * 0.5);
      break;
    }
    case 'letterbox': {
      const target = W / 2.39;
      const bar = Math.max(0, (H - target) / 2);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, bar);
      ctx.fillRect(0, H - bar, W, bar);
      break;
    }
    default:
  }
  ctx.restore();
}

/** Lens flare drawn additively over a layer, centred at (x, y). */
export function drawLensFlare(ctx, x, y, W, H, intensity, t) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const cx = W / 2, cy = H / 2;
  const r0 = Math.max(W, H) * 0.25 * intensity;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r0);
  g.addColorStop(0, `rgba(255,250,230,${0.9 * intensity})`);
  g.addColorStop(0.2, `rgba(255,200,120,${0.4 * intensity})`);
  g.addColorStop(1, 'rgba(255,160,60,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const ghosts = [[0.4, 0.05, '120,200,255'], [0.7, 0.03, '255,140,200'], [1.2, 0.07, '160,255,180'], [1.5, 0.02, '255,220,120']];
  for (const [k, r, col] of ghosts) {
    const gx = x + (cx - x) * k * 2, gy = y + (cy - y) * k * 2;
    const rr = Math.max(W, H) * r * (1 + 0.1 * Math.sin(t * 2 + k));
    const gg = ctx.createRadialGradient(gx, gy, 0, gx, gy, rr);
    gg.addColorStop(0, `rgba(${col},${0.35 * intensity})`);
    gg.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = gg;
    ctx.beginPath();
    ctx.arc(gx, gy, rr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

const TR_EASE = {
  linear: (k) => k,
  easeIn: (k) => k * k * k,
  easeOut: (k) => 1 - Math.pow(1 - k, 3),
  smooth: (k) => k * k * (3 - 2 * k),
  // races through the middle: the change lands on a beat
  snap: (k) => (k < 0.5 ? 16 * k ** 5 : 1 - Math.pow(-2 * k + 2, 5) / 2),
};

/** A copy of `img` mirrored left-right ('normal' | 'reverse') or top-bottom ('flip'). */
function mirrored(img, key, dir, W, H) {
  if (!img) return null;
  const c = scratch(key, W, H);
  const g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.filter = 'none';
  g.clearRect(0, 0, W, H);
  if (dir === 'flip') g.setTransform(1, 0, 0, -1, 0, H);
  else g.setTransform(-1, 0, 0, 1, W, 0);
  g.drawImage(img, 0, 0, W, H);
  g.setTransform(1, 0, 0, 1, 0, 0);
  return c;
}

/**
 * Combine an outgoing layer A and incoming layer B (full-frame canvases) at progress p (0..1).
 * opts (all optional, stored on the transition):
 *   ease       'auto' | 'linear' | 'easeIn' | 'easeOut' | 'smooth' | 'snap'  timing of the progress
 *   intensity  0.2..2  how strong the blur / shake / zoom / light is (1 = as designed)
 *   direction  'normal' | 'reverse' (mirrored left-right) | 'flip' (mirrored top-bottom)
 *   color      fade / flash / glow colour
 */
export function drawTransition(ctx, type, A, B, p, W, H, opts = {}) {
  const ease = TR_EASE[opts.ease];
  const q = ease ? ease(clamp01(p)) : p;
  const o = { I: Math.max(0.05, Math.min(3, opts.intensity ?? 1)), color: opts.color || null, live: !!opts.live, dur: opts.duration };
  const dir = opts.direction;
  if (dir !== 'reverse' && dir !== 'flip') return drawTransitionCore(ctx, type, A, B, q, W, H, o);
  // mirrored: run the transition on mirrored copies, then mirror the result back,
  // so the footage reads the right way round and only the motion is reversed
  const out = scratch('trOut', W, H);
  const g = out.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.filter = 'none';
  g.clearRect(0, 0, W, H);
  drawTransitionCore(g, type, mirrored(A, 'trMA', dir, W, H), mirrored(B, 'trMB', dir, W, H), q, W, H, o);
  ctx.save();
  if (dir === 'flip') ctx.transform(1, 0, 0, -1, 0, H);
  else ctx.transform(-1, 0, 0, 1, W, 0);
  ctx.drawImage(out, 0, 0, W, H);
  ctx.restore();
}

function drawTransitionCore(ctx, type, A, B, p, W, H, o) {
  // drawn on the graphics card (engine/transitions)
  if (isGpuTransition(type)) return drawGpuTransition(ctx, type, A, B, p, W, H, o);
  // AI cutout pack: the incoming shot's subject (person / object) moves in first (engine/subjectCutout.js)
  if (isCutoutTransition(type)) return drawCutoutTransition(ctx, type, A, B, p, W, H, o);
  // pack 2: AI vision, paper, shatter, ink, elements, screens, geometric, social (engine/transitionsPack2.js)
  if (isPack2Transition(type)) return drawPack2Transition(ctx, type, A, B, p, W, H, o);
  // shake pack: camera shakes that hit on the cut (engine/transitionsShake.js)
  if (isShakeTransition(type)) return drawShakeTransition(ctx, type, A, B, p, W, H, o);
  const I = o.I;
  const col = o.color;
  const e = easeInOut(clamp01(p));
  const draw = (img, alpha = 1, x = 0, y = 0, scale = 1, rot = 0) => {
    if (!img || alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(W / 2 + x, H / 2 + y);
    if (rot) ctx.rotate(rot);
    if (scale !== 1) ctx.scale(scale, scale);
    ctx.drawImage(img, -W / 2, -H / 2, W, H);
    ctx.restore();
  };
  /** Like draw, with separate x / y scale (flips, cubes, stretches). */
  const drawXY = (img, alpha, x, y, sx, sy) => {
    if (!img || alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(W / 2 + x, H / 2 + y);
    ctx.scale(sx, sy);
    ctx.drawImage(img, -W / 2, -H / 2, W, H);
    ctx.restore();
  };
  const clipPath = (path, fn) => {
    ctx.save();
    ctx.beginPath();
    path();
    ctx.clip();
    fn();
    ctx.restore();
  };
  const clipRect = (x, y, w, h, fn) => clipPath(() => ctx.rect(x, y, w, h), fn);
  /** Like draw, but gaps left by zooming out / sliding are filled with mirrored copies (seamless edges). */
  const drawFill = (img, alpha = 1, x = 0, y = 0, scale = 1, rot = 0) => {
    if (!img || alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(W / 2 + x, H / 2 + y);
    if (rot) ctx.rotate(rot);
    if (scale !== 1) ctx.scale(scale, scale);
    // one ring of mirrored tiles covers slides and spins; small scales need two
    const n = scale < 0.6 ? 2 : 1;
    for (let i = -n; i <= n; i++) {
      for (let j = -n; j <= n; j++) {
        // unrotated: skip tiles that land entirely off the frame (most of them for small moves)
        if (!rot) {
          const cx = W / 2 + x + i * W * scale, cy = H / 2 + y + j * H * scale;
          const hw = (W * scale) / 2, hh = (H * scale) / 2;
          if (cx + hw <= 0 || cx - hw >= W || cy + hh <= 0 || cy - hh >= H) continue;
        }
        ctx.save();
        ctx.translate(i * W, j * H);
        ctx.scale(i % 2 ? -1 : 1, j % 2 ? -1 : 1);
        ctx.drawImage(img, -W / 2, -H / 2, W, H);
        ctx.restore();
      }
    }
    ctx.restore();
  };
  /** Motion smear: n copies spread along a path, each weighted so they average (a cheap motion blur). */
  const smear = (img, amt, at) => {
    const n = amt > 0.04 ? Math.max(3, Math.min(9, Math.round(4 + 5 * amt))) : 1;
    for (let j = 0; j < n; j++) at(img, 1 / (j + 1), n > 1 ? j / (n - 1) - 0.5 : 0);
  };
  const tint = (color, alpha, op = 'source-over') => {
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalCompositeOperation = op;
    ctx.globalAlpha *= clamp01(alpha);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  };
  const src = p < 0.5 ? A : B;

  /**
   * Morph pack: the optical-flow in-between of A and B (engine/morph.js), or a plain dissolve when
   * this device can't run it (no float GPU targets, a low-end GPU while playing, or one side empty).
   */
  const morphed = () => {
    const m = morphFrame(A, B, e, { live: o.live });
    if (m) return m;
    const c = scratch('morphMix', W, H);
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.filter = 'none';
    g.clearRect(0, 0, W, H);
    if (A) { g.globalAlpha = 1 - e; g.drawImage(A, 0, 0, W, H); }
    if (B) { g.globalAlpha = e; g.drawImage(B, 0, 0, W, H); }
    g.globalAlpha = 1;
    return c;
  };
  if (type.startsWith('morph') && type !== 'morph') {
    const m = morphed();
    const amt = peak(p) * I;
    switch (type) {
      case 'morphZoom':
        // pushes in through the morph and settles, with a light zoom smear at the peak
        smear(m, amt * 0.6, (img, a, d) => draw(img, a, 0, 0, (1 + 0.16 * amt) * (1 + d * 0.1 * amt)));
        break;
      case 'morphSpin':
        // a small twist that unwinds as the shapes land
        drawFill(m, 1, 0, 0, 1 + 0.1 * amt, 0.14 * I * Math.sin(Math.PI * clamp01(p)));
        break;
      case 'morphDream': {
        draw(m);
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha *= 0.5 * Math.min(1, amt);
        ctx.filter = `blur(${12 * (H / 1080)}px) brightness(1.15)`;
        draw(m, 1, 0, 0, 1.02);
        ctx.restore();
        break;
      }
      case 'morphLiquid': {
        // the morph seen through moving water: rows sway while the shapes flow into place
        const n = 40, bh = H / n;
        for (let i = 0; i < n; i++) {
          const off = Math.sin(i * 0.5 + p * 12) * W * 0.022 * amt + Math.sin(i * 0.13 - p * 5) * W * 0.012 * amt;
          clipRect(0, i * bh, W, bh + 1, () => drawFill(m, 1, off, 0));
        }
        break;
      }
      case 'morphFlash':
        draw(m);
        tint(col || '#ffffff', Math.min(0.75, Math.max(0, amt - 0.35) * 1.1), 'screen');
        break;
      case 'morphAI':
      default:
        draw(m);
    }
    return;
  }

  // ---- motion tween pack: one engine, soft (little motion) and high (big motion) presets ----
  const tw = TWEENS[type];
  if (tw) {
    // shot pose at tween time t: A runs 0 -> 1, B runs -1 -> 0, so B arrives along the same path A leaves on
    const ease = tw.elastic ? backOut : tw.hi ? easeInOutQuint : TR_EASE.smooth;
    const k = ease(clamp01(p));
    const amt = peak(p) * I;
    const mv = (tw.move || 0) * I, zm = (tw.zoom || 0) * I, rt = (tw.rot || 0) * I;
    const pose = (t) => ({
      x: (tw.x || 0) * W * mv * t,
      y: (tw.y || 0) * H * mv * t + (tw.arc ? H * mv * 0.35 * (1 - Math.cos(Math.PI * t)) : 0),
      s: Math.max(0.2, 1 + zm * t),
      r: rt * t,
    });
    // soft: a long, gentle blend; high: the change happens fast in the middle of the move
    const mix = tw.hi ? clamp01((p - 0.42) / 0.16) : TR_EASE.smooth(clamp01((p - 0.12) / 0.76));
    const shot = (img, t, alpha) => {
      const o = pose(t);
      if (tw.hi) {
        // motion blur along the move (at most 5 copies: tweens draw two shots with mirrored edges)
        smear(img, Math.min(amt, 0.2), (im, a, d) =>
          drawFill(im, a * alpha, o.x + d * (tw.x || 0) * W * 0.22 * amt, o.y + d * (tw.y || 0) * H * 0.22 * amt, o.s * (1 + d * 0.12 * amt * Math.sign(zm)), o.r + d * 0.25 * amt * Math.sign(rt)));
      } else drawFill(img, alpha, o.x, o.y, o.s, o.r);
    };
    ctx.save();
    if (!tw.hi && amt > 0.05) ctx.filter = `blur(${amt * 3 * (H / 1080)}px)`;
    shot(A, k, 1);
    shot(B, k - 1, mix);
    ctx.restore();
    return;
  }

  switch (type) {
    case 'fade':
      // fade through black by default (whatever is beneath shows through); a chosen colour fills instead
      if (col && col.toLowerCase() !== '#000000') { draw(src); tint(col, peak(p) * 2); }
      else p < 0.5 ? draw(A, 1 - p * 2) : draw(B, p * 2 - 1);
      break;
    case 'flashWhite':
      draw(A, 1 - e); draw(B, e);
      tint(col || '#fff', Math.min(1, peak(p) * I));
      break;
    case 'slideLeft': draw(A); draw(B, 1, W * (1 - e)); break;
    case 'slideRight': draw(A); draw(B, 1, -W * (1 - e)); break;
    case 'slideUp': draw(A); draw(B, 1, 0, H * (1 - e)); break;
    case 'slideDown': draw(A); draw(B, 1, 0, -H * (1 - e)); break;
    case 'push': draw(A, 1, -W * e); draw(B, 1, W * (1 - e)); break;
    case 'wipeLeft': draw(A); clipRect(W * (1 - e), 0, W * e + 1, H, () => draw(B)); break;
    case 'wipeRight': draw(A); clipRect(0, 0, W * e, H, () => draw(B)); break;
    case 'wipeUp': draw(A); clipRect(0, H * (1 - e), W, H * e + 1, () => draw(B)); break;
    case 'wipeDown': draw(A); clipRect(0, 0, W, H * e, () => draw(B)); break;
    case 'circle': {
      draw(A);
      ctx.save();
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, Math.hypot(W, H) * 0.5 * e, 0, Math.PI * 2);
      ctx.clip();
      draw(B);
      ctx.restore();
      break;
    }
    case 'zoomIn': p < 0.5 ? draw(A, 1 - p, 0, 0, 1 + p * 1.6) : draw(B, p, 0, 0, 1.8 - (p - 0.5) * 1.6); break;
    case 'zoomOut': p < 0.5 ? draw(A, 1 - p * 1.5, 0, 0, 1 - p * 0.8) : draw(B, (p - 0.5) * 2, 0, 0, 1.4 - (p - 0.5) * 0.8); break;
    case 'spin':
      if (p < 0.5) draw(A, 1, 0, 0, 1 - p * 0.9, e * Math.PI);
      else draw(B, 1, 0, 0, 0.55 + (p - 0.5) * 0.9, (e - 1) * Math.PI);
      break;
    case 'glitch': {
      const src = p < 0.5 ? A : B;
      const strips = 14;
      const amt = 1 - Math.abs(p * 2 - 1);
      for (let i = 0; i < strips; i++) {
        const y = (H / strips) * i;
        const off = (hash(i * 13 + Math.floor(p * 20)) - 0.5) * W * 0.25 * amt * I;
        clipRect(0, y, W, H / strips + 1, () => draw(src, 1, off));
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.35 * amt;
      draw(p < 0.5 ? B : A, 1, W * 0.02 * amt);
      ctx.restore();
      break;
    }
    case 'blur': {
      const b = (1 - Math.abs(p * 2 - 1)) * 28 * I * (H / 1080);
      ctx.save();
      ctx.filter = `blur(${b}px)`;
      p < 0.5 ? draw(A) : draw(B);
      ctx.restore();
      break;
    }
    case 'lightLeak': {
      draw(A, 1 - e); draw(B, e);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = Math.min(1, (1 - Math.abs(p * 2 - 1)) * I);
      drawOverlay(ctx, 'lightLeak', p * 4, W, H);
      ctx.restore();
      break;
    }
    case 'fadeWhite': {
      const white = p < 0.5 ? p * 2 : 2 - p * 2;
      p < 0.5 ? draw(A) : draw(B);
      tint(col || '#fff', white);
      break;
    }
    case 'pushRight': draw(A, 1, W * e); draw(B, 1, -W * (1 - e)); break;
    case 'pushUp': draw(A, 1, 0, -H * e); draw(B, 1, 0, H * (1 - e)); break;
    case 'pushDown': draw(A, 1, 0, H * e); draw(B, 1, 0, -H * (1 - e)); break;
    case 'whipLeft':
    case 'whipRight': {
      // fast push with a directional smear (n copies, each weighted 1/(j+1) so they average)
      const dir = type === 'whipLeft' ? -1 : 1;
      const k = easeInOutQuint(clamp01(p));
      const amt = peak(p);
      const n = amt > 0.05 ? 6 : 1;
      for (let j = 0; j < n; j++) {
        const o = n > 1 ? (j / (n - 1) - 0.5) * W * 0.18 * amt * I : 0;
        const a = 1 / (j + 1);
        draw(A, a, dir * W * k + o);
        draw(B, a, -dir * W * (1 - k) + o);
      }
      break;
    }
    case 'swipeUp': {
      const k = easeOut(clamp01(p));
      draw(A, 1 - 0.5 * k, 0, -H * 0.25 * k, 1 - 0.08 * k);
      draw(B, 1, 0, H * (1 - k));
      break;
    }
    case 'iris': {
      const R = Math.hypot(W, H) * 0.5;
      const r = p < 0.5 ? R * (1 - easeInOut(p * 2)) : R * easeInOut(p * 2 - 1);
      clipPath(() => ctx.arc(W / 2, H / 2, Math.max(0.01, r), 0, Math.PI * 2), () => (p < 0.5 ? draw(A) : draw(B)));
      break;
    }
    case 'clockWipe': {
      draw(A);
      const R = Math.hypot(W, H);
      clipPath(() => {
        ctx.moveTo(W / 2, H / 2);
        ctx.arc(W / 2, H / 2, R, -Math.PI / 2, -Math.PI / 2 + e * Math.PI * 2);
        ctx.closePath();
      }, () => draw(B));
      break;
    }
    case 'splitOpen': draw(A); clipRect((W / 2) * (1 - e), 0, W * e, H, () => draw(B)); break;
    case 'blinds': {
      draw(A);
      const n = 10;
      clipPath(() => {
        for (let i = 0; i < n; i++) ctx.rect(0, (H / n) * i, W, (H / n) * e + 0.5);
      }, () => draw(B));
      break;
    }
    case 'diamond': {
      draw(A);
      const r = e * (W + H) * 0.5;
      clipPath(() => {
        ctx.moveTo(W / 2, H / 2 - r); ctx.lineTo(W / 2 + r, H / 2); ctx.lineTo(W / 2, H / 2 + r); ctx.lineTo(W / 2 - r, H / 2); ctx.closePath();
      }, () => draw(B));
      break;
    }
    case 'heart': {
      draw(A);
      const s = e * Math.max(W, H) * 2.4;
      clipPath(() => heartPath(ctx, W / 2, H / 2 + s * 0.2, s), () => draw(B));
      break;
    }
    case 'zoomPunch': {
      // punch into A, land on B, with a radial smear at the peak
      const amt = peak(p);
      const n = amt > 0.05 ? 5 : 1;
      const src = p < 0.5 ? A : B;
      const base = p < 0.5 ? 1 + e * 1.2 : 1 + (1 - e) * 1.2;
      for (let j = 0; j < n; j++) draw(src, 1 / (j + 1), 0, 0, base * (1 + j * 0.05 * amt * I));
      break;
    }
    case 'roll':
      draw(A, 1, -W * e, 0, 1 - 0.15 * Math.sin(e * Math.PI), -e * 0.6);
      draw(B, 1, W * (1 - e), 0, 1 - 0.15 * Math.sin(e * Math.PI), (1 - e) * 0.6);
      break;
    case 'flip': {
      const ang = e * Math.PI;
      const sx = Math.abs(Math.cos(ang));
      const sc = 1 - 0.15 * Math.sin(ang);
      if (ang < Math.PI / 2) drawXY(A, 1, 0, 0, Math.max(0.001, sx) * sc, sc);
      else drawXY(B, 1, 0, 0, Math.max(0.001, sx) * sc, sc);
      break;
    }
    case 'cube':
      // A is the face turning away to the left, B the face turning in from the right
      drawXY(A, 1 - 0.45 * e, (-W * e) / 2, 0, Math.max(0.001, 1 - e), 1);
      drawXY(B, 0.55 + 0.45 * e, (W * (1 - e)) / 2, 0, Math.max(0.001, e), 1);
      break;
    case 'stretch': {
      const k = p < 0.5 ? easeInOut(p * 2) : easeInOut((1 - p) * 2);
      ctx.save();
      ctx.filter = `blur(${k * 0.012 * W}px)`;
      drawXY(p < 0.5 ? A : B, 1 - k * 0.2, 0, 0, 1 + k * 2.5, 1 - k * 0.15);
      ctx.restore();
      break;
    }
    case 'bounce': draw(A); draw(B, 1, 0, -H * (1 - bounceOut(clamp01(p)))); break;
    case 'shake': {
      const amt = peak(p);
      const f = Math.floor(p * 30);
      const ox = (hash(f * 3.1) - 0.5) * W * 0.1 * amt * I;
      const oy = (hash(f * 7.7 + 1) - 0.5) * H * 0.1 * amt * I;
      const rot = (hash(f * 5.3 + 2) - 0.5) * 0.08 * amt * I;
      draw(A, 1 - e, ox, oy, 1 + 0.12 * amt, rot);
      draw(B, e, ox, oy, 1 + 0.12 * amt, rot);
      break;
    }
    case 'rgbSplit': {
      const src = p < 0.5 ? A : B;
      const amt = peak(p);
      if (!src) break;
      if (amt < 0.03) { draw(src); break; }
      const out = scratch('rgb', W, H);
      const o = out.getContext('2d');
      o.globalCompositeOperation = 'source-over';
      o.clearRect(0, 0, W, H);
      const off = W * 0.045 * amt * I;
      [['#f00', -off], ['#0f0', 0], ['#00f', off]].forEach(([col, dx], i) => {
        const ch = scratch(`rgb${i}`, W, H);
        const c = ch.getContext('2d');
        c.globalCompositeOperation = 'source-over';
        c.clearRect(0, 0, W, H);
        c.drawImage(src, 0, 0, W, H);
        c.globalCompositeOperation = 'multiply';
        c.fillStyle = col;
        c.fillRect(0, 0, W, H);
        c.globalCompositeOperation = 'destination-in';
        c.drawImage(src, 0, 0, W, H);
        o.globalCompositeOperation = 'lighter';
        o.drawImage(ch, dx, 0);
      });
      draw(out);
      break;
    }
    case 'pixelate': {
      const src = p < 0.5 ? A : B;
      if (!src) break;
      const amt = peak(p);
      const block = Math.max(1, amt * I * Math.max(W, H) / 22);
      const sw = Math.max(1, Math.ceil(W / block)), sh = Math.max(1, Math.ceil(H / block));
      const small = scratch('pix', sw, sh);
      const s = small.getContext('2d');
      s.clearRect(0, 0, sw, sh);
      s.drawImage(src, 0, 0, sw, sh);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, 0, 0, sw, sh, 0, 0, W, H);
      ctx.restore();
      break;
    }
    case 'vhs': {
      const src = p < 0.5 ? A : B;
      const amt = peak(p);
      const strips = 24;
      const f = Math.floor(p * 24);
      for (let i = 0; i < strips; i++) {
        const big = hash(i * 31 + f) > 0.8 ? 1 : 0.15;
        const off = (hash(i * 17 + f * 3) - 0.5) * W * 0.08 * amt * big;
        clipRect(0, (H / strips) * i, W, H / strips + 1, () => draw(src, 1, off));
      }
      ctx.save();
      ctx.fillStyle = `rgba(0,0,0,${0.22 * amt})`;
      const step = Math.max(2, H / 160);
      for (let y = 0; y < H; y += step) ctx.fillRect(0, y, W, step / 2);
      const band = ((p * 2.5) % 1) * H;
      ctx.fillStyle = `rgba(255,255,255,${0.16 * amt})`;
      ctx.fillRect(0, band, W, H * 0.05);
      ctx.restore();
      break;
    }
    case 'tvOff': {
      // CRT switch-off on A (squash to a line, then to a dot) and switch-on into B
      const k = p < 0.5 ? p * 2 : (1 - p) * 2;
      const sy = k < 0.6 ? 1 - (k / 0.6) * 0.985 : 0.015;
      const sx = k < 0.6 ? 1 : Math.max(0.001, 1 - (k - 0.6) / 0.4);
      ctx.save();
      ctx.filter = `brightness(${1 + k * 2.5})`;
      drawXY(p < 0.5 ? A : B, 1, 0, 0, sx, sy);
      ctx.restore();
      if (k > 0.45) {
        ctx.save();
        ctx.globalAlpha *= clamp01((k - 0.45) * 3);
        ctx.fillStyle = '#fff';
        ctx.fillRect(W / 2 - (W * sx) / 2, H / 2 - Math.max(1, H * 0.004), W * sx, Math.max(2, H * 0.008));
        ctx.restore();
      }
      break;
    }
    case 'strobe': {
      const f = Math.floor(p * 12);
      const src = hash(f * 9.1) < p ? B : A;
      draw(src);
      const amt = peak(p);
      if (f % 2 === 0 && amt > 0.15) {
        tint(col || '#fff', 0.85 * amt * I);
      }
      break;
    }
    case 'filmBurn': {
      draw(A, 1 - e); draw(B, e);
      const amt = peak(p);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const R = Math.max(W, H);
      [['255,120,20', 0.2, 0.3], ['255,40,0', 0.8, 0.6], ['255,220,120', 0.5, 0.9]].forEach(([col, hx, hy], i) => {
        const x = W * (hx + (hash(i + 3) - 0.5) * 0.3 + (p - 0.5) * 0.2), y = H * hy;
        const g = ctx.createRadialGradient(x, y, 0, x, y, R * (0.2 + amt * 0.7));
        g.addColorStop(0, `rgba(${col},${amt})`);
        g.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      });
      ctx.globalAlpha = clamp01((amt - 0.6) * 2.5);
      ctx.fillStyle = '#fff4e0';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      break;
    }
    case 'shine': {
      draw(A, 1 - e); draw(B, e);
      const amt = peak(p);
      const pos = -0.2 + 1.4 * clamp01(p);
      const g = ctx.createLinearGradient(0, 0, W, H);
      const [sr, sg, sb] = hexRgb(col || '#ffffff');
      const stopC = (at, a) => g.addColorStop(clamp01(at), `rgba(${sr},${sg},${sb},${a})`);
      stopC(pos - 0.15 * I, 0); stopC(pos, Math.min(1, 0.85 * amt * I)); stopC(pos + 0.15 * I, 0);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      break;
    }
    // ---- seamless -------------------------------------------------------------------------
    case 'seamZoomIn': {
      // push into A, keep pushing into B (which starts small, its edges mirrored), with a zoom smear
      const amt = peak(p) * I;
      const k = easeInOutQuint(clamp01(p));
      if (p < 0.5) smear(A, amt, (img, a, d) => draw(img, a, 0, 0, (1 + k * 2.2) * (1 + d * 0.18 * amt)));
      else smear(B, amt, (img, a, d) => drawFill(img, a, 0, 0, (0.45 + (k - 0.5) * 1.1) * (1 + d * 0.18 * amt)));
      break;
    }
    case 'seamZoomOut': {
      const amt = peak(p) * I;
      const k = easeInOutQuint(clamp01(p));
      if (p < 0.5) smear(A, amt, (img, a, d) => drawFill(img, a, 0, 0, (1 - k * 1.1) * (1 + d * 0.18 * amt)));
      else smear(B, amt, (img, a, d) => draw(img, a, 0, 0, (1 + (1 - k) * 2.2) * (1 + d * 0.18 * amt)));
      break;
    }
    case 'seamSpin': {
      const amt = peak(p) * I;
      const k = easeInOutQuint(clamp01(p));
      const ang = (p < 0.5 ? k : k - 1) * Math.PI;
      const sc = 1 + 0.35 * peak(p);
      smear(src, amt, (img, a, d) => drawFill(img, a, 0, 0, sc, ang + d * 0.35 * amt));
      break;
    }
    case 'seamSlideLeft':
    case 'seamSlideRight':
    case 'seamSlideUp':
    case 'seamSlideDown': {
      const amt = peak(p) * I;
      const k = easeInOutQuint(clamp01(p));
      const h = type === 'seamSlideLeft' || type === 'seamSlideRight';
      const sgn = type === 'seamSlideLeft' || type === 'seamSlideUp' ? -1 : 1;
      const span = h ? W : H;
      const pos = p < 0.5 ? sgn * span * k : -sgn * span * (1 - k);
      smear(src, amt, (img, a, d) => {
        const off = pos + d * span * 0.22 * amt;
        drawFill(img, a, h ? off : 0, h ? 0 : off);
      });
      break;
    }
    case 'swirl': {
      // spin and zoom in through the cut
      const amt = peak(p) * I;
      const k = easeInOutQuint(clamp01(p));
      const ang = (p < 0.5 ? k : k - 1) * Math.PI * 1.5;
      const sc = p < 0.5 ? 1 + k * 1.6 : 0.6 + (k - 0.5) * 0.8;
      smear(src, amt, (img, a, d) => drawFill(img, a, 0, 0, sc * (1 + d * 0.12 * amt), ang + d * 0.5 * amt));
      break;
    }
    // ---- zoom & blur ----------------------------------------------------------------------
    case 'zoomBlur':
    case 'zoomBlurOut': {
      const amt = peak(p) * I;
      const out = type === 'zoomBlurOut';
      const k = clamp01(p);
      const base = out ? (p < 0.5 ? 1 - k * 0.3 : 1 + (1 - k) * 0.3) : p < 0.5 ? 1 + k * 0.6 : 1 + (1 - k) * 0.6;
      const pass = (img, alpha) => smear(img, amt, (im, a, d) => (out ? drawFill : draw)(im, a * alpha, 0, 0, base * (1 + (d + 0.5) * 0.35 * amt)));
      pass(A, 1 - e);
      pass(B, e);
      break;
    }
    case 'spinBlur': {
      const amt = peak(p) * I;
      const ang = (e - 0.5) * 0.6 * I;
      const pass = (img, alpha) => smear(img, amt, (im, a, d) => draw(im, a * alpha, 0, 0, 1.15 + 0.15 * amt, ang + d * 0.7 * amt));
      pass(A, 1 - e);
      pass(B, e);
      break;
    }
    case 'dreamBlur': {
      const amt = peak(p) * I;
      ctx.save();
      ctx.filter = `blur(${amt * 18 * (H / 1080)}px) brightness(${1 + amt * 0.35})`;
      draw(A, 1 - e, 0, 0, 1 + amt * 0.05); draw(B, e, 0, 0, 1 + amt * 0.05);
      ctx.restore();
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha *= 0.35 * amt;
      ctx.filter = `blur(${8 * (H / 1080)}px)`;
      draw(src);
      ctx.restore();
      break;
    }
    case 'focusPull': {
      // rack focus: A goes soft, B comes out of the blur
      const amt = peak(p) * I;
      ctx.save();
      ctx.filter = `blur(${amt * 24 * (H / 1080)}px)`;
      draw(A, 1 - e, 0, 0, 1 + 0.04 * amt); draw(B, e, 0, 0, 1 + 0.04 * amt);
      ctx.restore();
      break;
    }
    // ---- light ----------------------------------------------------------------------------
    case 'rays': {
      draw(A, 1 - e); draw(B, e);
      const amt = Math.min(1.5, peak(p) * I);
      const [r, g, b] = hexRgb(col || '#fff1c4');
      const cx = W * (0.3 + 0.4 * p), cy = H * 0.35;
      const R = Math.hypot(W, H);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const n = 18;
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2 + p * 0.8;
        const wdt = 0.05 + hash(i * 3.3) * 0.08;
        const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * (0.6 + hash(i) * 0.5));
        gr.addColorStop(0, `rgba(${r},${g},${b},${0.55 * amt})`);
        gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, R, a0, a0 + wdt);
        ctx.closePath();
        ctx.fill();
      }
      const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.35 * amt + 1);
      core.addColorStop(0, `rgba(255,255,255,${0.9 * amt})`);
      core.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = core;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      if (amt > 0.75) tint('#fff', (amt - 0.75) * 1.6, 'screen');
      break;
    }
    case 'flare': {
      draw(A, 1 - e); draw(B, e);
      const amt = Math.min(1.4, peak(p) * I);
      drawLensFlare(ctx, W * (-0.1 + 1.2 * p), H * (0.25 + 0.15 * Math.sin(p * Math.PI)), W, H, amt, p * 3);
      if (amt > 0.8) tint('#fff8e8', (amt - 0.8) * 1.5, 'screen');
      break;
    }
    case 'leakPink':
    case 'leakGold': {
      draw(A, 1 - e); draw(B, e);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = Math.min(1, peak(p) * 1.2 * I);
      if (type === 'leakPink') drawOverlay(ctx, 'leakPink', p * 4, W, H);
      else {
        drawOverlay(ctx, 'lightLeak', p * 4 + 2, W, H);
        ctx.globalAlpha *= 0.6;
        const g = ctx.createLinearGradient(W * p, 0, W * (p + 0.6), H);
        g.addColorStop(0, 'rgba(255,190,60,0)'); g.addColorStop(0.5, 'rgba(255,200,80,0.9)'); g.addColorStop(1, 'rgba(255,150,40,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }
      ctx.restore();
      break;
    }
    case 'glow': {
      // bloom up to white-hot, cut, bloom back down
      const amt = peak(p) * I;
      ctx.save();
      ctx.filter = `brightness(${1 + amt * 1.4}) blur(${amt * 6 * (H / 1080)}px)`;
      draw(src);
      ctx.restore();
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha *= Math.min(1, amt * 0.8);
      ctx.filter = `blur(${20 * (H / 1080)}px)`;
      draw(src, 1, 0, 0, 1.04);
      ctx.restore();
      tint(col || '#fff', (amt - 0.7) * 2.5, 'screen');
      break;
    }
    case 'prism': {
      // white flash with a rainbow split
      const amt = peak(p) * I;
      draw(src);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      [['255,0,80', -1], ['0,255,120', 0], ['60,120,255', 1]].forEach(([c, d]) => {
        ctx.globalAlpha = 0.28 * amt;
        draw(src, 1, d * W * 0.03 * amt, 0, 1 + 0.02 * amt);
        ctx.globalAlpha = 0.18 * amt;
        ctx.fillStyle = `rgb(${c})`;
        ctx.fillRect(W * (0.5 + d * 0.25 - 0.12) + (p - 0.5) * W * 0.4, 0, W * 0.24, H);
      });
      ctx.restore();
      tint('#fff', (amt - 0.6) * 2, 'screen');
      break;
    }
    case 'bokehFade': {
      draw(A, 1 - e); draw(B, e);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = Math.min(1, peak(p) * 1.3 * I);
      drawOverlay(ctx, 'bokeh', p * 3, W, H);
      ctx.restore();
      break;
    }
    // ---- camera motion -------------------------------------------------------------------
    case 'camPanLeft':
    case 'camPanRight':
    case 'camTiltUp':
    case 'camTiltDown': {
      // a real camera move: both shots slide together with motion blur, a little roll and lens breathing
      const h = type === 'camPanLeft' || type === 'camPanRight';
      const sgn = type === 'camPanLeft' || type === 'camTiltUp' ? -1 : 1;
      const k = easeInOutQuint(clamp01(p));
      const amt = peak(p) * I;
      const span = h ? W : H;
      const sc = 1 + 0.08 * amt;
      const roll = (h ? 0.05 : 0.02) * amt * sgn * (p < 0.5 ? 1 : -1);
      smear(A, amt, (img, a, d) => draw(img, a, h ? sgn * span * k + d * span * 0.25 * amt : 0, h ? 0 : sgn * span * k + d * span * 0.25 * amt, sc, roll));
      smear(B, amt, (img, a, d) => draw(img, a, h ? -sgn * span * (1 - k) + d * span * 0.25 * amt : 0, h ? 0 : -sgn * span * (1 - k) + d * span * 0.25 * amt, sc, roll));
      break;
    }
    case 'barrelRoll': {
      const k = easeInOutQuint(clamp01(p));
      const amt = peak(p) * I;
      const ang = k * Math.PI * 2;
      smear(src, amt, (img, a, d) => drawFill(img, a, 0, 0, 1 + 0.5 * amt, ang + d * 0.6 * amt));
      break;
    }
    case 'dolly': {
      // push in on A while B pushes in from slightly wider, crossing with a short blur
      const amt = peak(p) * I;
      ctx.save();
      ctx.filter = amt > 0.05 ? `blur(${amt * 6 * (H / 1080)}px)` : 'none';
      draw(A, 1 - e, 0, 0, 1 + 0.35 * e * I);
      draw(B, e, 0, 0, 1 + 0.25 * (1 - e) * I);
      ctx.restore();
      break;
    }
    case 'handheld': {
      // a hard cut in the middle hidden by a quick handheld jolt
      const amt = peak(p) * I;
      const f = Math.floor(p * 40);
      const ox = (hash(f * 2.1) - 0.5) * W * 0.06 * amt + Math.sin(p * 30) * W * 0.01 * amt;
      const oy = (hash(f * 4.7 + 3) - 0.5) * H * 0.06 * amt;
      const rot = (hash(f * 6.1 + 1) - 0.5) * 0.05 * amt;
      smear(src, amt * 0.6, (img, a, d) => draw(img, a, ox + d * W * 0.04 * amt, oy, 1.08 + 0.06 * amt, rot));
      break;
    }
    case 'motionTween': {
      // tweened motion: A drifts and scales into B's framing while B eases in from where A was heading
      const k = easeInOut(clamp01(p));
      const amt = peak(p) * I;
      ctx.save();
      ctx.filter = amt > 0.05 ? `blur(${amt * 3 * (H / 1080)}px)` : 'none';
      draw(A, 1 - k, -W * 0.08 * k * I, -H * 0.04 * k * I, 1 + 0.2 * k * I, -0.03 * k * I);
      draw(B, k, W * 0.08 * (1 - k) * I, H * 0.04 * (1 - k) * I, 1 + 0.2 * (1 - k) * I, 0.03 * (1 - k) * I);
      ctx.restore();
      break;
    }
    case 'morph': {
      // morph cut: a soft, slightly warped blend that hides a jump in the same shot
      const k = TR_EASE.smooth(clamp01(p));
      const amt = peak(p) * I;
      const wob = Math.sin(p * Math.PI) * 0.012 * I;
      ctx.save();
      ctx.filter = amt > 0.05 ? `blur(${amt * 2 * (H / 1080)}px)` : 'none';
      drawXY(A, 1, 0, 0, 1 + wob, 1 - wob * 0.5);
      drawXY(B, k, 0, 0, 1 - wob * 0.5, 1 + wob);
      ctx.restore();
      break;
    }
    // ---- 2026 trends ----------------------------------------------------------------------
    case 'velocityZoom': {
      // speed-ramped punch: crawls, rips through the cut with a radial smear, settles on B
      const k = TR_EASE.snap(clamp01(p));
      const amt = peak(p) * I;
      if (p < 0.5) smear(A, amt, (img, a, d) => draw(img, a, 0, 0, (1 + k * 1.8) * (1 + (d + 0.5) * 0.25 * amt)));
      else smear(B, amt, (img, a, d) => draw(img, a, 0, 0, (1 + (1 - k) * 0.9) * (1 + (d + 0.5) * 0.25 * amt)));
      tint('#fff', (amt - 0.85) * 4, 'screen');
      break;
    }
    case 'chromaticZoom': {
      // zoom punch with the colour channels pulling apart at the peak
      const amt = peak(p) * I;
      const img = src && amt > 0.03 ? channelSplit(src, W, H, W * 0.035 * amt, H * 0.008 * amt) : src;
      draw(img, 1, 0, 0, 1 + 0.45 * amt);
      break;
    }
    case 'liquidWarp': {
      // the frame turns to liquid: rows ripple sideways while the shots melt into each other
      const amt = peak(p) * I;
      const n = 36;
      const bh = H / n;
      for (let i = 0; i < n; i++) {
        const y = i * bh;
        const off = Math.sin(i * 0.55 + p * 14) * W * 0.07 * amt + Math.sin(i * 0.17 - p * 6) * W * 0.03 * amt;
        clipRect(0, y, W, bh + 1, () => { draw(A, 1 - e, off, 0, 1 + 0.05 * amt); draw(B, e, off, 0, 1 + 0.05 * amt); });
      }
      break;
    }
    case 'liquidGlass': {
      // a wobbling glass bubble grows from the centre, refracting B inside it
      const amt = peak(p) * I;
      const R = Math.hypot(W, H) * 0.55 * easeInOut(clamp01(p)) * 1.05;
      const blob = () => {
        const steps = 48;
        for (let i = 0; i <= steps; i++) {
          const th = (i / steps) * Math.PI * 2;
          const r = Math.max(0.01, R * (1 + 0.07 * amt * Math.sin(th * 5 + p * 9) + 0.04 * amt * Math.sin(th * 3 - p * 5)));
          const x = W / 2 + Math.cos(th) * r, y = H / 2 + Math.sin(th) * r;
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.closePath();
      };
      draw(A, 1, 0, 0, 1 + 0.04 * e);
      clipPath(blob, () => draw(B, 1, 0, 0, 1 + 0.12 * (1 - e) * I));
      if (amt > 0.02) {
        ctx.save();
        ctx.beginPath();
        blob();
        ctx.lineWidth = Math.max(2, H * 0.012);
        ctx.strokeStyle = `rgba(255,255,255,${0.55 * Math.min(1, amt)})`;
        ctx.shadowColor = 'rgba(255,255,255,0.8)';
        ctx.shadowBlur = H * 0.03;
        ctx.stroke();
        ctx.restore();
      }
      break;
    }
    case 'sliceShift': {
      // vertical slices push past each other, alternating up and down, one after another
      const n = 6;
      const stag = 0.07;
      const sw = W / n;
      for (let i = 0; i < n; i++) {
        const k = easeInOutQuint(clamp01((p - i * stag) / (1 - stag * (n - 1))));
        const dir = i % 2 ? 1 : -1;
        clipRect(i * sw, 0, sw + 1, H, () => { draw(A, 1, 0, -dir * H * k); draw(B, 1, 0, dir * H * (1 - k)); });
      }
      break;
    }
    case 'gridReveal': {
      // tiles of B pop in diagonally across the frame
      draw(A, 1 - 0.3 * e);
      const cols = 8;
      const rows = Math.max(3, Math.round((cols * H) / W));
      const tw = W / cols, th = H / rows;
      const span = cols + rows - 2 || 1;
      clipPath(() => {
        for (let i = 0; i < cols; i++) {
          for (let j = 0; j < rows; j++) {
            const k = easeOut(clamp01((p - ((i + j) / span) * 0.6) / 0.4));
            if (k <= 0) continue;
            const w = tw * k + 0.5, h = th * k + 0.5;
            ctx.rect(i * tw + (tw - w) / 2, j * th + (th - h) / 2, w, h);
          }
        }
      }, () => draw(B));
      break;
    }
    case 'filmRoll': {
      // both shots shrink onto a film strip that rolls up to the next frame
      const k = easeInOutQuint(clamp01(p));
      const s = 1 - 0.22 * Math.sin(clamp01(p) * Math.PI) * Math.min(1.5, I);
      const gap = H * 0.05 * s;
      const step = H * s + gap;
      const yA = -k * step, yB = (1 - k) * step;
      tint('#0b0b0b', 1);
      draw(A, 1, 0, yA, s);
      draw(B, 1, 0, yB, s);
      if (s < 0.985) {
        // sprocket holes on both edges
        ctx.save();
        ctx.globalAlpha *= clamp01((1 - s) * 8);
        ctx.fillStyle = '#e8e8e8';
        const hw = Math.max(3, W * 0.018), hh = Math.max(3, H * 0.022), pitch = hh * 2.4;
        const edge = (W * s) / 2 + (W / 2 - (W * s) / 2) / 2;
        const shift = ((yA % pitch) + pitch) % pitch;
        for (let y = -pitch + shift; y < H + pitch; y += pitch) {
          for (const x of [W / 2 - edge, W / 2 + edge]) roundRect(ctx, x - hw / 2, y, hw, hh, hw * 0.25), ctx.fill();
        }
        ctx.restore();
      }
      break;
    }
    case 'cardSwipe': {
      // A is swiped away like a card, tilting as it flies; B is the card underneath
      const k = TR_EASE.easeIn(clamp01(p));
      draw(B, 1, 0, 0, 0.9 + 0.1 * e);
      tint('#000', 0.4 * (1 - e));
      if (A) {
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.5)';
        ctx.shadowBlur = H * 0.04;
        draw(A, 1, W * 1.25 * k, -H * 0.06 * k, 1 - 0.05 * k, 0.4 * k * I);
        ctx.restore();
      }
      break;
    }
    case 'brushReveal': {
      // B is painted on with a big zig-zag brush stroke
      if (!B) { draw(A, 1 - e); break; }
      const n = 4;
      const lw = (H / n) * 1.35;
      const pts = [];
      for (let i = 0; i < n; i++) {
        const y = H * ((i + 0.5) / n);
        const l = -W * 0.15, r = W * 1.15;
        pts.push(i % 2 ? [r, y] : [l, y], i % 2 ? [l, y + H * 0.04] : [r, y + H * 0.04]);
      }
      let len = 0;
      for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      const m = scratch('brushM', W, H);
      const g = m.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.filter = 'none';
      g.globalCompositeOperation = 'source-over';
      g.clearRect(0, 0, W, H);
      const k = easeInOut(clamp01(p));
      // a main stroke plus a thinner, slightly offset one for bristle texture
      [[1, 0], [0.55, lw * 0.35]].forEach(([wk, dy]) => {
        g.beginPath();
        pts.forEach(([x, y], i) => (i ? g.lineTo(x, y + dy) : g.moveTo(x, y + dy)));
        g.lineWidth = lw * wk;
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.strokeStyle = '#000';
        g.setLineDash([len * k + 0.01, len + 1]);
        g.stroke();
      });
      g.setLineDash([]);
      g.globalCompositeOperation = 'source-in';
      g.drawImage(B, 0, 0, W, H);
      g.globalCompositeOperation = 'source-over';
      draw(A);
      ctx.drawImage(m, 0, 0, W, H);
      if (p > 0.92) draw(B, (p - 0.92) / 0.08); // close any gaps at the very end
      break;
    }
    case 'datamosh': {
      // compression-glitch blocks: chunks of the other shot smear in, displaced
      const amt = peak(p) * I;
      draw(src);
      const other = p < 0.5 ? B : A;
      const bs = Math.max(8, Math.round(Math.max(W, H) / 14));
      const f = Math.floor(p * 18);
      for (let y = 0; y < H; y += bs) {
        for (let x = 0; x < W; x += bs) {
          const h1 = hash(x * 0.37 + y * 1.91 + f * 7.3);
          if (h1 > amt * 0.65) continue;
          const img = hash(x * 1.3 + y * 0.7 + f) < 0.5 ? other : src;
          if (!img) continue;
          const sx = Math.max(0, Math.min(W - bs, x + (hash(x + y * 3 + f * 11) - 0.5) * bs * 3 * amt));
          const sy = Math.max(0, Math.min(H - bs, y + (hash(x * 5 + y + f * 2) - 0.5) * bs * 1.5 * amt));
          const bw = Math.min(bs, W - x), bh = Math.min(bs, H - y);
          ctx.drawImage(img, sx, sy, bw, bh, x, y, bw, bh);
        }
      }
      if (amt > 0.1) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha *= 0.18 * amt;
        draw(other, 1, W * 0.015 * amt);
        ctx.restore();
      }
      break;
    }
    case 'doubleExposure': {
      // B fades in as a screen-blended double exposure before taking over
      const k = clamp01(p);
      draw(A, 1 - clamp01((k - 0.55) / 0.45), 0, 0, 1 + 0.06 * k);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      draw(B, Math.min(1, k * 1.6 * I), 0, 0, 1.12 - 0.12 * k);
      ctx.restore();
      draw(B, clamp01((k - 0.6) / 0.4), 0, 0, 1.12 - 0.12 * k);
      break;
    }
    case 'starburst': {
      draw(A);
      const R = Math.max(0.01, e * Math.max(W, H) * 1.7);
      clipPath(() => starPath(ctx, W / 2, H / 2, R, R * 0.45, 5, p * Math.PI * 0.8), () => draw(B));
      break;
    }
    case 'ripple': {
      // a water ripple spreads out from the centre, B inside the wave front
      const amt = peak(p) * I;
      const R = Math.hypot(W, H) * 0.55 * easeOut(clamp01(p)) * 1.1;
      draw(A, 1, 0, 0, 1 + 0.03 * Math.sin(p * 20) * amt);
      clipPath(() => ctx.arc(W / 2, H / 2, Math.max(0.01, R), 0, Math.PI * 2), () => draw(B, 1, 0, 0, 1 + 0.06 * (1 - e)));
      ctx.save();
      for (const [f, a] of [[1, 0.6], [0.82, 0.35], [0.64, 0.2]]) {
        ctx.beginPath();
        ctx.arc(W / 2, H / 2, Math.max(0.01, R * f), 0, Math.PI * 2);
        ctx.lineWidth = Math.max(1.5, H * 0.006);
        ctx.strokeStyle = `rgba(255,255,255,${a * Math.min(1, amt)})`;
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case 'parallaxSplit': {
      // A breaks into bands that slide off at different speeds, revealing B
      draw(B, 1, 0, 0, 1.1 - 0.1 * e);
      const n = 3;
      const bh = H / n;
      const k = easeInOutQuint(clamp01(p));
      for (let i = 0; i < n; i++) {
        const kx = clamp01(k * (1 + i * 0.35));
        const dir = i % 2 ? 1 : -1;
        clipRect(0, i * bh, W, bh + 1, () => draw(A, 1, dir * W * 1.05 * kx));
      }
      break;
    }
    case 'beatFlash': {
      // three flash-and-kick hits, like cutting to a beat; the shot changes on the middle hit
      const hit = [0.2, 0.5, 0.8].reduce((s, b) => s + Math.exp(-(((p - b) / 0.045) ** 2)), 0);
      draw(src, 1, 0, 0, 1 + 0.12 * hit * I);
      tint(col || '#ffffff', Math.min(1, hit * 0.85 * I), 'screen');
      break;
    }
    case 'kaleido': {
      // the shot folds into a spinning mirrored kaleidoscope and opens out as B
      const amt = peak(p) * I;
      const k = easeInOutQuint(clamp01(p));
      const sc = Math.max(0.25, 1 - 0.55 * amt);
      const ang = (p < 0.5 ? k : k - 1) * Math.PI * 0.75;
      smear(src, amt * 0.5, (img, a, d) => drawFill(img, a, 0, 0, sc, ang + d * 0.3 * amt));
      break;
    }
    case 'snapshot': {
      // camera shutter: A freezes into a printed photo that drops away, B behind it
      const k = clamp01((p - 0.08) / 0.92);
      const shrink = easeOut(clamp01(k / 0.4));
      const fall = TR_EASE.easeIn(clamp01((k - 0.35) / 0.65));
      draw(B, 1, 0, 0, 1.06 - 0.06 * e);
      tint('#000', 0.45 * (1 - fall));
      if (A && fall < 1) {
        const s = 1 - 0.3 * shrink;
        const bw = Math.min(W, H) * 0.035 * shrink;
        ctx.save();
        ctx.translate(W / 2 + W * 0.12 * fall, H / 2 + H * 1.15 * fall);
        ctx.rotate((0.05 * shrink + 0.45 * fall) * I);
        ctx.scale(s, s);
        ctx.shadowColor = 'rgba(0,0,0,0.5)';
        ctx.shadowBlur = H * 0.04;
        ctx.fillStyle = '#fafafa';
        ctx.fillRect(-W / 2 - bw, -H / 2 - bw, W + bw * 2, H + bw * 5);
        ctx.shadowColor = 'transparent';
        ctx.drawImage(A, -W / 2, -H / 2, W, H);
        ctx.restore();
      }
      tint('#fff', clamp01(1 - Math.abs(p - 0.05) / 0.06));
      break;
    }
    case 'dissolve':
    default:
      draw(A, 1 - e);
      draw(B, e);
  }
}

/**
 * Motion tween presets. x / y: direction of travel (-1..1), move: share of the frame travelled,
 * zoom: scale change, rot: rotation (radians), arc: curved path, elastic: overshoot landing,
 * hi: high motion (fast middle, motion blur) instead of soft (slow blend, light blur).
 */
const TWEENS = {
  tweenSoftLeft: { x: -1, move: 0.1, zoom: 0.04 },
  tweenSoftRight: { x: 1, move: 0.1, zoom: 0.04 },
  tweenSoftUp: { y: -1, move: 0.08, zoom: 0.04 },
  tweenSoftDown: { y: 1, move: 0.08, zoom: 0.04 },
  tweenSoftZoomIn: { zoom: 0.14 },
  tweenSoftZoomOut: { zoom: -0.1 },
  tweenSoftRotate: { rot: 0.05, zoom: 0.06 },
  tweenSoftFloat: { x: 0.35, y: -1, move: 0.05, zoom: 0.05 },
  tweenHighLeft: { x: -1, move: 0.9, zoom: 0.1, hi: true },
  tweenHighRight: { x: 1, move: 0.9, zoom: 0.1, hi: true },
  tweenHighUp: { y: -1, move: 0.9, zoom: 0.1, hi: true },
  tweenHighDown: { y: 1, move: 0.9, zoom: 0.1, hi: true },
  tweenHighZoomIn: { zoom: 1.2, hi: true },
  tweenHighZoomOut: { zoom: -0.6, hi: true },
  tweenHighSpin: { rot: Math.PI * 0.6, zoom: 0.3, hi: true },
  tweenHighOrbit: { x: -1, move: 0.7, arc: true, rot: 0.25, hi: true },
  tweenHighElastic: { x: -1, move: 0.8, elastic: true, hi: true },
};

/** Five-point (or n-point) star outline, rotated by `rot`. */
function starPath(ctx, cx, cy, R, r, n, rot) {
  for (let i = 0; i < n * 2; i++) {
    const a = rot - Math.PI / 2 + (i * Math.PI) / n;
    const rr = i % 2 ? r : R;
    i ? ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr) : ctx.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
}

/** `img` with its red and blue channels pushed `dx`,`dy` apart (green stays put). */
function channelSplit(img, W, H, dx, dy) {
  const out = scratch('chs', W, H);
  const o = out.getContext('2d');
  o.setTransform(1, 0, 0, 1, 0, 0);
  o.globalAlpha = 1;
  o.filter = 'none';
  o.globalCompositeOperation = 'source-over';
  o.clearRect(0, 0, W, H);
  [['#f00', -dx, -dy], ['#0f0', 0, 0], ['#00f', dx, dy]].forEach(([colr, ox, oy], i) => {
    const ch = scratch(`chs${i}`, W, H);
    const c = ch.getContext('2d');
    c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, W, H);
    c.drawImage(img, 0, 0, W, H);
    c.globalCompositeOperation = 'multiply';
    c.fillStyle = colr;
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'destination-in';
    c.drawImage(img, 0, 0, W, H);
    o.globalCompositeOperation = 'lighter';
    o.drawImage(ch, ox, oy);
  });
  return out;
}

const hexRgb = (hex) => {
  const h = String(hex || '#ffffff').replace('#', '');
  const v = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h.slice(0, 6), 16) || 0xffffff;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};

/** 0 at both ends of a transition, 1 in the middle. */
const peak = (p) => 1 - Math.abs(clamp01(p) * 2 - 1);
const easeInOutQuint = (k) => (k < 0.5 ? 16 * k ** 5 : 1 - Math.pow(-2 * k + 2, 5) / 2);

function heartPath(ctx, cx, cy, s) {
  ctx.moveTo(cx, cy + s * 0.35);
  ctx.bezierCurveTo(cx - s * 0.9, cy - s * 0.2, cx - s * 0.45, cy - s * 0.85, cx, cy - s * 0.4);
  ctx.bezierCurveTo(cx + s * 0.45, cy - s * 0.85, cx + s * 0.9, cy - s * 0.2, cx, cy + s * 0.35);
  ctx.closePath();
}

/** Reusable offscreen canvases for transitions that need a pass of their own. */
const scratchCanvases = {};
function scratch(key, w, h) {
  let c = scratchCanvases[key];
  if (!c) c = scratchCanvases[key] = typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(w, h);
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return c;
}
