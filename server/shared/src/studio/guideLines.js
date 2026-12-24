/*
 * Guides: lines pulled out of the rulers to line things up with. Each composition has its own
 * (doc.guideLines or the composition's guideLines): [{ id, axis: 'x' | 'y', at }], `at` as a part of the
 * whole canvas, so they stay put when the project's size changes. Never in the export.
 */
import { uid } from './model.js';

export const MAX_GUIDES = 100;
const r6 = (n) => Math.round(n * 1e6) / 1e6;
export const linesAt = (doc, axis) => (doc?.guideLines || []).filter((g) => g.axis === axis).map((g) => g.at);

/** Add a line, or move one (id). Outside the canvas: it goes. Returns its id, or null. */
export function putGuide(doc, { id, axis, at }) {
  const list = doc.guideLines || [];
  const keep = Number.isFinite(at) && at >= 0 && at <= 1;
  if (id) doc.guideLines = keep ? list.map((g) => (g.id === id ? { ...g, at: r6(at) } : g)) : list.filter((g) => g.id !== id);
  else if (keep && list.length < MAX_GUIDES) doc.guideLines = [...list, { id: (id = uid('gl_')), axis: axis === 'y' ? 'y' : 'x', at: r6(at) }];
  return keep ? id || null : null;
}

/** All of them at once, from positions in px of a W x H canvas: { x: [..], y: [..] }. */
export function setGuides(doc, { x = [], y = [] } = {}, W, H) {
  doc.guideLines = [];
  for (const v of x) putGuide(doc, { axis: 'x', at: Number(v) / W });
  for (const v of y) putGuide(doc, { axis: 'y', at: Number(v) / H });
  return doc.guideLines;
}

/** How far to nudge something with edges and middle at `points` so one lands on a line, or null. */
export function snapToLines(points, lines, reach) {
  let best = null;
  for (const p of points) for (const l of lines) if (Math.abs(l - p) < reach && (best === null || Math.abs(l - p) < Math.abs(best))) best = l - p;
  return best;
}
