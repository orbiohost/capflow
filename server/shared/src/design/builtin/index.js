/**
 * Caption designs that ship with Framity (see define.js). They show up as templates through
 * templates/index.js, and the renderer finds them by id through features/motion/registry.js.
 */
import { designStyle } from '../captionDesign.js';
import creator from './creator.js';
import hindi from './hindi.js';
import lyrics from './lyrics.js';

export const BUILTIN_DESIGNS = [...lyrics, ...creator, ...hindi];

/** A design as a caption template: what the galleries, findTemplate() and uploads work with. */
export const designTemplate = (d) => ({
  id: `design:${d.id}`,
  name: d.name,
  category: d.category,
  tags: d.tags,
  description: d.description,
  sample: d.design.sample,
  mood: d.mood,
  style: designStyle(d.design, d.id),
  design: d.design,
});
