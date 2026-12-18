/**
 * The built-in caption template library. Each template is its own file under a folder per
 * category in captions/ (lyrics/, creator/, hindi/); that folder's index.js decides the gallery order.
 * See README.md here for how to add one.
 *
 * Templates are plain CaptionStyle, so the editor preview, the gallery, the landing page and
 * the burned-in export all draw them the same way. Ids are stable: projects remember the id
 * of the template they last applied, so never rename one that has shipped.
 */
import { TEMPLATE_CATEGORIES } from './categories.js';
import lyrics from './captions/lyrics/index.js';
import creator from './captions/creator/index.js';
import hindi from './captions/hindi/index.js';
import { BUILTIN_DESIGNS, designTemplate } from '../design/builtin/index.js';

export { TEMPLATE_CATEGORIES, findCategory } from './categories.js';
export { defineTemplate } from './define.js';
export * as templateStyles from './styles.js';

/** Plain styles written in this folder. The database seed and the default style come from this list. */
export const PRESETS = [...lyrics, ...creator, ...hindi];

// The animated designs come first in their tabs. The plain lyric and creator styles are older and
// moved to the Classic tab; their files, ids and names stay as they were.
const classic = [...lyrics, ...creator].map((t) => ({ ...t, category: 'classic' }));
export const TEMPLATES = [...BUILTIN_DESIGNS.map(designTemplate), ...hindi, ...classic];

const byId = new Map();
for (const t of TEMPLATES) {
  if (byId.has(t.id)) throw new Error(`caption template id "${t.id}" is used twice`);
  byId.set(t.id, t);
}

// the seed script matches database presets by name, so names have to be unique too
const names = new Set();
for (const t of TEMPLATES) {
  if (names.has(t.name)) throw new Error(`caption template name "${t.name}" is used twice`);
  names.add(t.name);
}

for (const t of TEMPLATES) {
  if (!TEMPLATE_CATEGORIES.some((c) => c.id === t.category)) {
    throw new Error(`caption template "${t.id}" is in category "${t.category}", which has no tab`);
  }
}

export const ALL_PRESETS = TEMPLATES;

export const findTemplate = (id) => byId.get(id) ?? null;

export const templatesInCategory = (categoryId) =>
  categoryId === 'all' ? TEMPLATES : TEMPLATES.filter((t) => t.category === categoryId);
