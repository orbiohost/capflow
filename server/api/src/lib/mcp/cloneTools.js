// The cloner (any layer repeated in a line, grid or circle) and bringing in a Figma frame, for an AI
// assistant. Figma is read by the editor in the user's own browser, with the token kept there.
import { badRequest } from '../errors.js';
import { CLONER_DEFAULTS, CLONER_MODES, CLONER_NUMBERS, CLONER_ORDERS, MAX_CLONES, canClone, clonerNumbers, hasCloner, newCloner } from '@framity/shared/studio/cloner';
import { figmaLink } from '@framity/shared/studio/figma';
import { BASE, P, editableClip, num, obj, oneOf, round } from './helpers.js';

const idsOf = (list) => list.map(([id]) => id);
/** For get_project: the settings of a clip's cloner that its kind uses. */
export const describeCloner = (c) => ({ mode: c.cloner.mode, order: c.cloner.order, ...(c.cloner.mode === 'circle' ? { align: !!c.cloner.align } : {}), ...Object.fromEntries(clonerNumbers(c.cloner.mode).filter((k) => (c.cloner[k] ?? CLONER_DEFAULTS[k]) !== CLONER_DEFAULTS[k] || !CLONER_NUMBERS[k].random).map((k) => [k, c.cloner[k] ?? CLONER_DEFAULTS[k]])) });

export const clonerTool = {
  name: 'set_cloner',
  title: 'Repeat a layer',
  description: `Shows a layer many times, in a line (count, gapX, gapY from one copy to the next, starting at the layer), a grid (cols, rows, gapX, gapY, around the layer) or a circle (count, radius, angle, sweep, around the layer; align: true turns the copies outwards). At most ${MAX_CLONES} copies. They are one layer: move, animate or change it and all follow. With \`delay\` each copy does what the layer does that many seconds after the one before, in \`order\`: one pop or slide becomes a wave across all of them. turn: degrees more for each copy; scale and opacity: % of the last copy (100 = no change). random* scatter them (seed: another pattern). Every number can be animated with set_keyframes on clone.<name>, e.g. clone.radius, or clone.count to add copies one by one. Settings you leave out keep their value; off: true takes the cloner away.`,
  scope: 'write',
  inputSchema: obj({
    ...P, ...BASE, clip_id: { type: 'string' }, mode: { type: 'string', enum: idsOf(CLONER_MODES) }, order: { type: 'string', enum: idsOf(CLONER_ORDERS), description: 'Who goes first, with delay' }, align: { type: 'boolean' }, seed: { type: 'number' },
    ...Object.fromEntries(Object.entries(CLONER_NUMBERS).map(([k, n]) => [k, { type: 'number', minimum: n.min, maximum: n.max, ...(n.suffix === 'px' ? { description: 'px of a 1080 px tall frame' } : {}) }])),
    off: { type: 'boolean' },
  }, ['project_id', 'clip_id']),
  apply: (doc, a) => {
    const clip = editableClip(doc, a.clip_id);
    if (!canClone(clip)) throw badRequest(`A ${clip.kind} clip can't be repeated`);
    const dropKeys = (only) => { for (const k of Object.keys(clip.keyframes || {})) if (only ? k === `clone.${only}` : k.startsWith('clone.')) delete clip.keyframes[k]; };
    if (a.off) {
      const had = hasCloner(clip);
      clip.cloner = null;
      dropKeys();
      return { clip_id: clip.id, start: round(clip.start), cloner: null, ...(had ? {} : { unchanged: true }) };
    }
    const mode = a.mode !== undefined ? oneOf(a.mode, idsOf(CLONER_MODES), 'mode') : clip.cloner?.mode || 'grid';
    const next = clip.cloner ? { ...clip.cloner, on: true, mode } : newCloner(mode);
    // a line made into a grid would have all its rows on top of each other
    if (mode === 'grid' && a.gapY === undefined && !next.gapY) next.gapY = next.gapX || 220;
    if (a.order !== undefined) next.order = oneOf(a.order, idsOf(CLONER_ORDERS), 'order');
    if (a.align !== undefined) next.align = !!a.align;
    if (a.seed !== undefined) next.seed = num(a.seed, 'seed', { min: 0, max: 99999 });
    for (const [k, n] of Object.entries(CLONER_NUMBERS)) {
      if (a[k] === undefined) continue;
      if (n.modes && !n.modes.includes(mode)) throw badRequest(`${k} is not for a ${mode}: that takes ${clonerNumbers(mode).join(', ')}`);
      next[k] = num(a[k], k, { min: n.min, max: n.max });
      dropKeys(k);
    }
    if (mode === 'grid' && Math.round(next.cols) * Math.round(next.rows) > MAX_CLONES) throw badRequest(`${next.cols} x ${next.rows} is more than ${MAX_CLONES} copies`);
    clip.cloner = next;
    return { clip_id: clip.id, start: round(clip.start), cloner: describeCloner(clip) };
  },
};

/** import_figma; workOn starts work in the user's open editor (studioTools.js). */
export const figmaTool = (workOn) => ({
  name: 'import_figma',
  title: 'Bring in a Figma frame',
  description: 'A frame, component or group of the user\'s Figma file as layers, each ready to animate: text stays text, boxes and icons become shapes, pictures become image clips, with their corners, gradients, shadows and blurs. Give the link to the frame (in Figma: select it, Copy link to selection). The user\'s own open editor reads it with their Figma token, which stays in their browser: if it says there is none, ask them to use File > Import from Figma once. The frame is scaled to fit the project, so a project of the same shape looks the same. Then animate the new clips, or put them in one composition with make_composition.',
  scope: 'write',
  inputSchema: obj({ ...P, ...BASE, link: { type: 'string', description: 'https://www.figma.com/design/<file>/<name>?node-id=<frame>' }, start: { type: 'number', description: 'Timeline seconds, default 0' }, duration: { type: 'number', description: 'Seconds, default 5' } }, ['project_id', 'link']),
  run: (user, a) => {
    const link = figmaLink(a.link);
    if (!link) throw badRequest('link must be a figma.com/design/… link');
    if (!link.node) throw badRequest('That link is to the whole file. Ask for the link to one frame: select it in Figma, then Copy link to selection');
    return workOn(user, a, 'figma', { link: a.link, start: a.start !== undefined ? num(a.start, 'start', { min: 0, max: 36000 }) : 0, duration: a.duration !== undefined ? num(a.duration, 'duration', { min: 0.1, max: 3600 }) : 5 }, null, { ownEditor: true });
  },
});
