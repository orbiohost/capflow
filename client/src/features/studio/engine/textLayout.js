/* engine/textLayout.js: grapheme-safe splitting + per-line backgrounds (pure, no DOM) */
const SEG = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('hi', { granularity: 'grapheme' }) : null;
const JOINER = /[्্੍્୍்్್്]‍?$/; // virama: the next consonant joins this one
const MARK = /^[\p{M}‌‍]/u;
const EMOJI_JOIN = /‍$/; // 👨‍👩‍👧: emoji glued by a zero-width joiner
const SKIN = /^[\u{1F3FB}-\u{1F3FF}]/u;
const cache = new Map();

/** Visible letters of a string. Never splits a conjunct (क्ष) or a matra (कि), never splits an emoji. */
export function clusters(text) {
  const hit = cache.get(text);
  if (hit) return hit;
  const raw = SEG ? Array.from(SEG.segment(text), (s) => s.segment) : Array.from(text);
  const out = [];
  for (const s of raw) {
    // older engines cut after the virama, and the fallback cuts before marks: join those again
    const prev = out[out.length - 1];
    if (out.length && (MARK.test(s) || SKIN.test(s) || EMOJI_JOIN.test(prev) || (JOINER.test(prev) && /^\p{L}/u.test(s)))) out[out.length - 1] += s;
    else out.push(s);
  }
  if (cache.size > 500) cache.clear();
  cache.set(text, out);
  return out;
}

const DEVANAGARI = /[ऀ-ॿ꣠-ꣿ]/;
/** True when the text has Devanagari letters (Hindi, Marathi, Sanskrit...). */
export const hasDevanagari = (text) => DEVANAGARI.test(text || '');

/**
 * Goes up each time a font finishes loading, so layouts measured with a fallback font are
 * measured again with the real one. Part of every text layout cache key.
 */
let epoch = 0;
export const fontEpoch = () => epoch;
export function bumpFontEpoch() {
  epoch++;
}
if (typeof document !== 'undefined' && document.fonts?.addEventListener) {
  document.fonts.addEventListener('loadingdone', bumpFontEpoch);
}

/**
 * One closed outline per run of non-empty lines, hugging every line's own width.
 * lines: [{ x, w, top, bottom }] (text extents); pad: { top, right, bottom, left }; r: corner radius.
 */
export function fusedOutlines(lines, pad, r) {
  const runs = [];
  let run = null;
  for (const l of lines) {
    if (!(l.w > 0)) { run = null; continue; }
    if (!run) runs.push((run = []));
    run.push({ l: l.x - pad.left, r: l.x + l.w + pad.right, t: l.top, b: l.bottom });
  }
  return runs.map((rs) => {
    rs[0].t -= pad.top;
    rs[rs.length - 1].b += pad.bottom;
    // steps too small for two corners look like a glitch: widen the shorter line to match
    for (let pass = 0; pass < rs.length; pass++) for (let i = 1; i < rs.length; i++) {
      const a = rs[i - 1], c = rs[i];
      if (a.r !== c.r && Math.abs(a.r - c.r) < 2 * r) a.r = c.r = Math.max(a.r, c.r);
      if (a.l !== c.l && Math.abs(a.l - c.l) < 2 * r) a.l = c.l = Math.min(a.l, c.l);
    }
    const p = [];
    const add = (x, y) => { // skip points on a straight edge
      const n = p.length;
      if (n > 1 && p[n - 1][0] === x && p[n - 2][0] === x) p[n - 1] = [x, y];
      else p.push([x, y]);
    };
    for (const q of rs) { add(q.r, q.t); add(q.r, q.b); }
    for (const q of [...rs].reverse()) { add(q.l, q.b); add(q.l, q.t); }
    return p;
  });
}

/** Trace an outline with rounded corners: arcTo rounds outer AND inner corners. */
export function traceRounded(ctx, p, r) {
  const n = p.length;
  const len = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
  ctx.moveTo((p[n - 1][0] + p[0][0]) / 2, (p[n - 1][1] + p[0][1]) / 2);
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n];
    ctx.arcTo(b[0], b[1], c[0], c[1], Math.min(r, len(a, b) / 2, len(b, c) / 2));
  }
  ctx.closePath();
}

/** Fonts in the editor that have Devanagari letters. */
export const DEVANAGARI_FONTS = ['Noto Sans Devanagari', 'Hind', 'Mukta', 'Poppins', 'Khand', 'Anek Devanagari', 'Anek Devanagari ExtraBold'];
export const hasDevanagariLetters = (font) => DEVANAGARI_FONTS.includes(font);

// fonts without Hindi letters, by look: tall bold display fonts, heavy display fonts, clean sans
const CONDENSED = ['Anton', 'Bebas Neue', 'Oswald', 'Staatliches', 'Saira Condensed', 'Inter Tight', 'Righteous'];
const HEAVY = ['Archivo Black', 'Alfa Slab One', 'Bangers', 'Luckiest Guy', 'Bungee', 'Ultra', 'Fredoka', 'Abril Fatface'];
const CLEAN = ['Inter', 'Montserrat', 'Nunito', 'Outfit', 'Plus Jakarta Sans', 'Figtree', 'Josefin Sans', 'JetBrains Mono', 'DM Serif Display'];

/**
 * The Devanagari font that goes with a font that has no Hindi letters (null when it has them):
 * bold display → Khand (condensed) or Anek Devanagari (heavy), clean → Mukta, else Noto Sans Devanagari.
 */
export function devanagariMatch(font) {
  if (!font || hasDevanagariLetters(font)) return null;
  if (CONDENSED.includes(font)) return 'Khand';
  if (HEAVY.includes(font)) return 'Anek Devanagari';
  if (CLEAN.includes(font)) return 'Mukta';
  return 'Noto Sans Devanagari';
}
