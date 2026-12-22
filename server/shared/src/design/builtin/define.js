import { CAPTION_FONTS } from '../../fonts.js';
import { parseDesign } from '../captionDesign.js';

/**
 * Built-in caption designs: the same documents the admin Design Studio makes, but written in code,
 * so they are there without the API. `defineDesign` returns the shape GET /api/designs lists.
 *
 * Ids start with "fx-" and never change once shipped: projects store them as style.designId.
 * Names never change either.
 */
export function defineDesign({ id, name, category, tags = [], description, mood, ...design }) {
  const where = `caption design "${id ?? name}"`;
  if (!/^fx-[a-z0-9-]+$/.test(id ?? '')) throw new Error(`${where}: id must be fx-lowercase-with-dashes`);
  let parsed;
  try {
    parsed = parseDesign(design);
  } catch (err) {
    throw new Error(`${where}: ${err.message}`, { cause: err });
  }
  for (const family of [parsed.base.fontFamily, ...parsed.wordStyles.map((w) => w.look.font?.family)]) {
    if (family && !CAPTION_FONTS[family]) throw new Error(`${where}: font "${family}" is not in assets/fonts (see fonts.js)`);
  }
  return { id, name, category, tags, description, mood, version: 1, builtin: true, design: parsed };
}

/**
 * A word style. `when` is "target" or "target:state", e.g. "all", "all:upcoming", "emphasis";
 * `over` adds rule options ({ every, offset, minChars }).
 */
export const look = (id, when, value, over = {}) => {
  const [target, state = 'any'] = when.split(':');
  return { id, name: id[0].toUpperCase() + id.slice(1).replace(/-/g, ' '), match: { target, state, ...over }, look: value };
};

/** A keyframe: key(0, { y: 40 }, 'expoOut'). The curve belongs to the part after this keyframe. */
export const key = (t, v, ease = 'easyEase') => ({ t, v, ease });

/** A motion track: motion('word', 'captionIn', 400, [keys], { stagger: 60 }). */
export const motion = (scope, trigger, duration, keys, over = {}) => ({
  id: `${scope}-${trigger}-${duration}`.toLowerCase(),
  name: `${scope} ${trigger}`,
  scope,
  trigger,
  duration,
  keys,
  ...over,
});

export const layout = ({ words, lines = 1, chars = 20, y = 70, spacing = 1.1, align = 'center', linger = 0.3 }) => ({
  maxWordsPerLine: words,
  maxLines: lines,
  maxCharsPerLine: chars,
  positionX: 50,
  positionY: y,
  position: 'custom',
  lineSpacing: spacing,
  alignment: align,
  linger,
  uppercase: false,
  letterSpacing: 0,
  avoidOrphans: lines > 1, // one-line styles never wrap a leftover word onto a second line
});

/** Keeps light text readable on bright footage without looking like a shadow. */
export const soft = { color: '$shadow', opacity: 45, x: 0, y: 4, blur: 26 };
export const fadeOut = motion('block', 'captionOut', 160, [key(0, { opacity: 100 }, 'easeIn'), key(1, { opacity: 0 })]);
