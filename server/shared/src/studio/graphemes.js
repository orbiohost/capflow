/* Splitting text into the letters people see, the same in the editor and on the server (pure, no DOM) */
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
