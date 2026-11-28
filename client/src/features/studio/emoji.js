/*
 * Emoji stickers: the full Unicode emoji list from emojibase-data, drawn with Twemoji artwork so a
 * sticker looks the same on every device and in the export (system emoji fonts differ a lot,
 * and Windows is missing many of them).
 */

const TWEMOJI = 'https://cdn.jsdelivr.net/gh/jdecked/twemoji@17.0.3/assets/svg/';
const ZWJ = String.fromCodePoint(0x200d);
const VS16 = String.fromCodePoint(0xfe0f);

/** Twemoji file name rule: code points in hex, with U+FE0F dropped unless it's a ZWJ sequence. */
export function twemojiUrl(unicode, strict = true) {
  const s = strict && unicode.includes(ZWJ) ? unicode : unicode.replaceAll(VS16, '');
  return `${TWEMOJI}${[...s].map((c) => c.codePointAt(0).toString(16)).join('-')}.svg`;
}

/** A few ZWJ sequences are filed without U+FE0F: the second name to try. */
export const twemojiFallbackUrl = (unicode) => (unicode.includes(VS16) && unicode.includes(ZWJ) ? twemojiUrl(unicode, false) : null);

/** The Twemoji image for an emoji, ready to draw on a canvas (CORS-clean, so exports work). */
export function loadEmojiImage(unicode) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => {
      const alt = twemojiFallbackUrl(unicode);
      if (alt && img.src !== alt) img.src = alt;
      else reject(new Error(`no artwork for ${unicode}`));
    };
    img.src = twemojiUrl(unicode);
  });
}

export const EMOJI_GROUPS = [
  [0, 'Smileys'],
  [1, 'People'],
  [3, 'Animals & nature'],
  [4, 'Food & drink'],
  [5, 'Travel & places'],
  [6, 'Activities'],
  [7, 'Objects'],
  [8, 'Symbols'],
  [9, 'Flags'],
];

export const SKIN_TONES = [
  [null, '#ffcc4d'],
  ['1F3FB', '#f7dece'],
  ['1F3FC', '#f3d2a2'],
  ['1F3FD', '#d5ab88'],
  ['1F3FE', '#af7e57'],
  ['1F3FF', '#7c533e'],
];
const TONES = new Set(SKIN_TONES.map((x) => x[0]).filter(Boolean));

/** The emoji in the chosen skin tone (couples etc. only when every person has that tone). */
export function withSkin(e, tone) {
  if (!tone || !e.skins) return e.unicode;
  const match = e.skins.find((s) => {
    const parts = s.hexcode.split('-').filter((p) => TONES.has(p));
    return parts.length && parts.every((p) => p === tone);
  });
  return match?.unicode || e.unicode;
}

let data = null;
/** The emoji list (about 1,900), loaded on first use so it isn't in the main bundle. */
export async function loadEmojiData() {
  if (data) return data;
  const list = (await import('emojibase-data/en/compact.json')).default;
  data = list
    .filter((e) => e.group !== undefined && e.group !== 2) // 2 = skin tone / hair components
    .map((e) => ({ ...e, search: `${e.label} ${(e.tags || []).join(' ')}`.toLowerCase() }));
  return data;
}

const RECENT_KEY = 'capflow.studio.recentEmoji';
export function recentEmoji() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
  } catch {
    return [];
  }
}
export function rememberEmoji(unicode) {
  try {
    const next = [unicode, ...recentEmoji().filter((x) => x !== unicode)].slice(0, 24);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [];
  }
}
