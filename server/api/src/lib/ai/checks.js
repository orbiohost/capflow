// What went wrong in a change, measured without AI: only what was not wrong before it. The Assistant
// gets the list once and corrects it.
import { clipEnd, projectDuration } from '@framity/shared/studio/model';
import { outsideSides } from '@framity/shared/studio/guides';
import { overlays } from '../mcp/safeArea.js';
import { problemsOf } from '../mcp/workTools.js';

const FRAME = { l: -0.005, r: 1.005, t: -0.005, b: 1.005 };
const round = (n) => Math.round(n * 100) / 100;
const ADVICE = {
  empty_picture: (p) => `nothing is on screen from ${p.start} to ${p.end} s`,
  tiny_clip: (p) => `"${p.name}" (${p.clip_id}) is on screen for less than 0.15 s, like a flicker`,
  text_too_short: (p) => `the text "${p.name}" (${p.clip_id}) is too short to read: ${p.detail}`,
  outside_safe_area: (p) => `"${p.name}" (${p.clip_id}) lies under the buttons of the app: ${p.detail}`,
};

/** How much of its size now still fits where it stands (two decimals, a little less than the edge). */
const fits = ({ l, r, t, b }) => { const x = (l + r) / 2, y = (t + b) / 2; return Math.max(0.1, Math.floor(Math.min(1, x / (x - l), (1 - x) / (r - x), y / (y - t), (1 - y) / (b - y)) * 97) / 100); };

/** Map key -> what is wrong with the document, in words. */
export function wrongIn(doc, had = null) {
  const out = new Map(), end = projectDuration(doc);
  if (!doc.clips?.length || !(end > 0)) return out;
  const { list, overlapping } = problemsOf(doc, 0, end);
  // (a place under the app's buttons: only for what is new, or when the user shows that guide. "Bigger" is no mistake)
  for (const p of list) if (p.problem === 'outside_safe_area' && had && had.has(p.clip_id) && !doc.socialGuide) continue; else if (ADVICE[p.problem]) out.set(`${p.problem}:${p.clip_id || round(p.start)}`, ADVICE[p.problem](p));
  const nameOf = (id) => { const c = doc.clips.find((x) => x.id === id); return c ? `"${String(c.text?.content || c.name || c.kind).slice(0, 40)}" (${id})` : id; };
  for (const pair of overlapping || []) out.set(`over:${[...pair].sort().join('+')}`, `on top of each other at the same time: ${pair.map(nameOf).join(' and ')}`);
  for (const i of overlays(doc).items) {
    // where it stands, not where it flies in from
    if (i.captions || !i.text) continue;
    const c = doc.clips.find((x) => x.id === i.id);
    if (['x', 'y', 'scale'].some((k) => c?.keyframes?.[k]?.length)) continue;
    const sides = outsideSides(i.box, FRAME);
    if (sides.length) out.set(`cut:${i.id}`, `the text "${String(i.name).slice(0, 50)}" (${i.id}) is cut off by the edge of the picture: ${sides.join(', ')}. Make it ${fits(i.box)} times as large as it is now, not smaller, or break it into lines`);
  }
  return out;
}

/** What is wrong now and was not before, in words; at most 8. */
export const newlyWrong = (was, doc) => { const before = wrongIn(was); return [...wrongIn(doc, new Set(was.clips.map((c) => c.id)))].filter(([k]) => !before.has(k)).map(([, v]) => v).slice(0, 8); };

const looks = (c) => JSON.stringify([c.start, c.duration, c.in, c.trackId, c.kind, c.text, c.transform, c.keyframes, c.moves, c.shape, c.motion, c.effects, c.gfx, c.masks, c.color, c.transitionIn, c.transitionOut, c.expr, c.blend, c.fit, c.crop, c.glass, c.compId, c.sticker, c.hidden]);
/** Up to `most` moments that show what is different in the picture; none when only the sound changed. */
export function momentsOf(was, now, most = 6) {
  const before = new Map(was.clips.map((c) => [c.id, looks(c)])), end = projectDuration(now), out = [];
  const add = (t) => { const v = round(Math.min(Math.max(0, t), Math.max(0, end - 0.05))); if (!out.some((x) => Math.abs(x - v) < 0.12)) out.push(v); };
  const changed = now.clips.filter((c) => c.kind !== 'audio' && before.get(c.id) !== looks(c)), gone = was.clips.filter((c) => c.kind !== 'audio' && !now.clips.some((x) => x.id === c.id));
  if (JSON.stringify(was.comps) !== JSON.stringify(now.comps)) changed.push(...now.clips.filter((c) => c.kind === 'compound'));
  if (JSON.stringify(was.settings) !== JSON.stringify(now.settings) || JSON.stringify(was.captions?.style) !== JSON.stringify(now.captions?.style)) changed.push(...now.clips.filter((c) => c.kind !== 'audio').slice(0, most));
  for (const c of [...new Set(changed)].slice(0, most)) add(c.start + c.duration / 2);
  // how it comes in, when there is room for it
  for (const c of changed) if (out.length < most && c.duration > 0.8 && (c.text?.anim?.in !== 'none' || c.moves?.in || Object.keys(c.keyframes || {}).length)) add(c.start + 0.3);
  for (const c of gone) if (out.length < most) add(Math.min(c.start + 0.1, clipEnd(c)));
  return out.slice(0, most).sort((a, b) => a - b);
}
