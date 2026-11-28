import { DEFAULT_STYLE } from '../presets.js';
import { CaptionStyleSchema } from '../schema.js';
import { CAPTION_FONTS } from '../fonts.js';
import { findCategory } from './categories.js';

/**
 * Turns one template file into the object the app uses. The style only lists what differs
 * from DEFAULT_STYLE. Mistakes (unknown font, bad colour, typo in an animation name) throw
 * straight away with the template's id, rather than showing up later as a broken export.
 */
export function defineTemplate({ id, name, category, tags = [], description, sample, mood, isDefault = false, style }) {
  const where = `caption template "${id ?? name}"`;

  if (!/^[a-z0-9-]+$/.test(id ?? '')) throw new Error(`${where}: id must be lowercase-with-dashes`);
  if (!name) throw new Error(`${where}: missing name`);

  const cat = findCategory(category);
  if (!cat) throw new Error(`${where}: unknown category "${category}"`);

  if (!Array.isArray(mood) || mood.length !== 2) throw new Error(`${where}: mood should be two colours, [from, to]`);

  // only bundled fonts, otherwise the burned-in video silently falls back to another font
  if (!CAPTION_FONTS[style.fontFamily]) {
    throw new Error(`${where}: font "${style.fontFamily}" is not in assets/fonts (see fonts.js)`);
  }

  const full = { ...DEFAULT_STYLE, autoEmoji: false, ...style };
  const checked = CaptionStyleSchema.safeParse(full);
  if (!checked.success) {
    const problems = checked.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`${where}: ${problems}`);
  }

  return {
    id,
    name,
    category,
    tags,
    description,
    sample: sample ?? cat.sample,
    mood,
    ...(isDefault ? { isDefault: true } : {}),
    style: full,
  };
}
