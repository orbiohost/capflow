// Compositions (pre-comps) and character rigs for an AI assistant, and the way every other editing
// tool works inside a composition: give it `comp_id` and it edits that timeline instead of the
// project's. A composition is the same thing wherever it is used, so all its uses change together.
import { badRequest, notFound } from '../errors.js';
import { clipEnd, contentEnd, frameSize, makeClip, projectDuration } from '@framity/shared/studio/model';
import { addToLibrary, compBox, compDraft, compDuration, compFrame, compHolds, compOf, compUses, compView, duplicateComp, fitFrame, freeCompName, linkComps, newComp, renameComp, setCompFrame } from '@framity/shared/studio/comps';
import { layersBounds } from './safeArea.js';
import { CHARACTER_COLORS, CHARACTER_MOVES, flipLimb, limbOf, newCharacter, rigLimb, unrigLimb } from '@framity/shared/studio/rig';
import * as ops from '@framity/shared/studio/ops';
import { BASE, CLIP_CHANGES, P, applyClipChanges, clipOf, color, editableClip, num, obj, oneOf, placeLayer, round, str } from './helpers.js';

export const COMP_ARG = { type: 'string', description: 'Work inside this composition (id from get_project `compositions`) instead of the project\'s timeline. Times and clip ids are then those of the composition' };

const entryOf = (doc, id, what = 'comp_id') => {
  const e = typeof id === 'string' ? compOf(doc, id) : null;
  if (!e) throw notFound(`No composition "${String(id).slice(0, 40)}" (${what}). get_project lists them under compositions`);
  return e;
};

/** Run an edit of the project, then give every use of a composition what that composition is now. */
export function editLinked(doc, fn) {
  linkComps(doc);
  const before = doc.comps?.length ? structuredClone(doc) : null;
  const out = fn(doc);
  linkComps(doc, before);
  return out;
}

/** The document an editing tool works on: the project, or the composition it was asked to edit. */
export const targetDoc = (doc, a) => (a.comp_id === undefined || a.comp_id === null ? doc : compDraft(doc, entryOf(doc, a.comp_id).nested));

/** The same to read. */
export function readDoc(doc, a) {
  linkComps(doc);
  return a.comp_id === undefined || a.comp_id === null ? doc : compView(doc, [entryOf(doc, a.comp_id).id]);
}

export function describeComps(doc) {
  const { width: W, height: H } = frameSize(doc.settings);
  return (doc.comps || []).map((e) => {
    const f = compFrame(e.nested);
    return {
      comp_id: e.id, name: e.name, duration: round(compDuration(e.nested)), clips: e.nested.clips.length, uses: compUses(doc, e.id),
      ...(f ? { size: { width: Math.round(f.w * W), height: Math.round(f.h * H), x: Math.round(f.x * W), y: Math.round(f.y * H) } } : {}),
      ...(e.nested.essentials?.length ? { hooks: e.nested.essentials.map((x) => x.label) } : {}),
    };
  });
}

/** A region { x, y, width, height } in canvas pixels, checked. */
function region(v, W, H) {
  if (!v || typeof v !== 'object') throw badRequest('region must be { x, y, width, height } in canvas pixels');
  return { x: num(v.x ?? 0, 'region.x', { min: 0, max: W }), y: num(v.y ?? 0, 'region.y', { min: 0, max: H }), w: num(v.width, 'region.width', { min: 2, max: W }), h: num(v.height, 'region.height', { min: 2, max: H }) };
}
const REGION = { type: 'object', description: 'Canvas pixels', properties: { x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' } }, required: ['width', 'height'] };

const PLACE = {
  start: { type: 'number', description: 'Timeline seconds, default 0' },
  transform: CLIP_CHANGES.transform,
  track_id: { type: 'string' },
};

function place(doc, id, a) {
  const e = entryOf(doc, id, 'composition_id');
  const clip = makeClip('compound', { name: e.name, compId: e.id, nested: e.nested, box: compBox(e.nested), duration: a.duration !== undefined ? num(a.duration, 'duration', { min: 0.1, max: 3600 }) : compDuration(e.nested) });
  if (a.transform) applyClipChanges(doc, clip, { transform: a.transform });
  return { ...placeLayer(doc, clip, a), comp_id: e.id, name: e.name };
}

/**
 * Composition clip `c` gets a copy of its composition of its own (the editor's "Make independent").
 * Its hook values stay: the copy keeps the layer and hook ids they name.
 */
export function makeIndependent(doc, c) {
  const shared = compUses(doc, c.compId);
  const id = duplicateComp(doc, c.compId, c);
  if (!id) throw notFound(`The composition of ${c.id} is missing from the project`);
  return { comp_id: id, name: c.name, ...(shared < 2 ? { note: 'It was the only use, so nothing else shared it' } : {}) };
}

/** A joint given like a clip's x / y (offset from the centre, fraction of the frame), in frame pixels. */
const joint = (v, what, W, H) => {
  const p = Array.isArray(v) ? v : v && typeof v === 'object' ? [v.x, v.y] : [];
  if (p.length !== 2) throw badRequest(`${what} must be [x, y], as in transform`);
  return [(num(p[0], what, { min: -5, max: 5 }) + 0.5) * W, (num(p[1], what, { min: -5, max: 5 }) + 0.5) * H];
};
const point = { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 };

export const COMP_TOOLS = [
  {
    name: 'make_composition',
    title: 'Make a composition',
    description: 'Put clips together into a composition (pre-comp / compound clip): they become one clip that moves, scales, fades and takes effects as one. Without clip_ids: an empty composition to build in. Fill or change it by giving its comp_id to the other editing tools, and use it more than once with place_composition: every use follows an edit. The user finds it in the Media panel.',
    scope: 'write',
    inputSchema: obj({
      ...P, ...BASE, clip_ids: { type: 'array', items: { type: 'string' }, description: 'Leave out (or empty) for an empty composition' }, name: { type: 'string' }, duration: { type: 'number', description: 'Empty compositions only: seconds, default 10' },
      size: { type: 'string', enum: ['canvas', 'layers', 'region'], description: 'canvas (default): as big as the project canvas. layers: just the area the clips cover while they play (plus padding), like After Effects\' pre-compose to the layer bounds; the composition clip sits where they were. region: the given region' },
      padding: { type: 'number', description: 'size layers: pixels around them, default 0' },
      region: REGION,
      keep_timing: { type: 'boolean', description: 'Keep the clips at the same times inside (the composition starts at 0 of the timeline) instead of starting at its own 0' },
    }, ['project_id']),
    apply: (doc, a) => {
      const name = a.name !== undefined ? str(a.name, 'name', 200).trim() : '';
      if (!Array.isArray(a.clip_ids) || !a.clip_ids.length) {
        const id = newComp(doc, { name: name && freeCompName(doc, name), duration: a.duration !== undefined ? num(a.duration, 'duration', { min: 0.1, max: 3600 }) : 10 });
        return { comp_id: id, name: compOf(doc, id).name, note: 'It is empty and not on the timeline yet: add to it with comp_id, then use place_composition' };
      }
      const ids = [...new Set(a.clip_ids)].map((id) => editableClip(doc, id).id);
      const { width: W, height: H } = frameSize(doc.settings);
      const size = a.size === undefined ? 'canvas' : oneOf(a.size, ['canvas', 'layers', 'region'], 'size');
      let frame = null;
      if (size === 'layers') {
        const b = layersBounds(doc, ids.map((id) => clipOf(doc, id)));
        if (!b) throw badRequest('The size of one of those clips isn\'t known here (a video without its dimensions): use size "region" with the area, or "canvas"');
        const p = a.padding !== undefined ? num(a.padding, 'padding', { min: 0, max: Math.max(W, H) }) : 0;
        frame = { x: b.x - p, y: b.y - p, w: b.w + 2 * p, h: b.h + 2 * p };
      } else if (size === 'region') frame = region(a.region, W, H);
      const ref = { w: W, h: H };
      const clip = clipOf(doc, ops.makeCompound(doc, ids, freeCompName(doc, name || 'Pre-comp'), { frame, ref, keepTiming: !!a.keep_timing }));
      const f = compFrame(clip.nested);
      return {
        comp_id: addToLibrary(doc, clip), clip_id: clip.id, name: clip.name, track_id: clip.trackId, start: round(clip.start), duration: round(clip.duration),
        size: f ? { width: Math.round(f.w * W), height: Math.round(f.h * H), x: Math.round(f.x * W), y: Math.round(f.y * H) } : { width: W, height: H, whole_canvas: true },
        ...(frame && !f ? { note: 'Those clips cover the whole canvas, so it is canvas-sized' } : {}),
      };
    },
  },
  {
    name: 'place_composition',
    title: 'Use a composition',
    description: 'Put a composition on the timeline (or, with comp_id, inside another composition) as one clip, on top of what is there unless you give a track_id. All uses show the same content.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, composition_id: { type: 'string', description: 'The composition to place: its comp_id from get_project' }, ...PLACE, duration: { type: 'number', description: 'Default: its whole length' } }, ['project_id', 'composition_id']),
    apply: (doc, a) => {
      if (a.comp_id && compHolds(doc, a.composition_id, a.comp_id)) throw badRequest('A composition can\'t be placed inside itself');
      return place(doc, a.composition_id, a);
    },
  },
  {
    name: 'set_composition_size',
    title: 'Resize a composition',
    description: 'Make a composition the whole canvas again, or a window of it (pixels): only that part shows wherever it is used, and every use stays where it is on screen. Layers inside keep their canvas positions.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, composition_id: { type: 'string' }, size: { type: 'string', enum: ['canvas', 'region'] }, region: REGION }, ['project_id', 'composition_id', 'size']),
    apply: (doc, a) => {
      const e = entryOf(doc, a.composition_id, 'composition_id');
      const { width: W, height: H } = frameSize(doc.settings);
      const frame = oneOf(a.size, ['canvas', 'region'], 'size') === 'region' ? region(a.region, W, H) : null;
      if (frame && !fitFrame(frame, { w: W, h: H })) throw badRequest('That region is the whole canvas (or too small): use size "canvas"');
      setCompFrame(doc, e.id, frame, { w: W, h: H });
      const f = compFrame(compOf(doc, e.id).nested);
      return { comp_id: e.id, size: f ? { width: Math.round(f.w * W), height: Math.round(f.h * H), x: Math.round(f.x * W), y: Math.round(f.y * H) } : { width: W, height: H, whole_canvas: true } };
    },
  },
  {
    name: 'set_composition_timing',
    title: 'Length and frame rate of a composition',
    description: 'Give a composition (or, without composition_id, the whole project) a fixed length; give a composition a frame rate of its own (12 for a hand-drawn look: it then only moves on those frames); or protect parts of it, such as an intro and an outro: these keep their speed when a clip of the composition is made longer or shorter and only the rest stretches to fit. null takes a setting away.',
    scope: 'write',
    inputSchema: obj({
      ...P, ...BASE, composition_id: { type: 'string' },
      duration: { type: ['number', 'null'], description: 'Seconds. null: as long as its layers' },
      fps: { type: ['number', 'null'], description: '1..120. null: the same as the project. Only for a composition (update_project has the project\'s)' },
      protect: { type: ['array', 'null'], maxItems: 20, items: { type: 'object', properties: { start: { type: 'number' }, end: { type: 'number' } }, required: ['start', 'end'] }, description: 'Parts in the composition\'s own seconds' },
    }, ['project_id']),
    apply: (doc, a) => {
      const e = a.composition_id !== undefined ? entryOf(doc, a.composition_id, 'composition_id') : null;
      const n = e?.nested;
      if (!e && (a.fps !== undefined || a.protect !== undefined)) throw badRequest('fps and protect are for a composition: give composition_id');
      if (a.duration === undefined && a.fps === undefined && a.protect === undefined) throw badRequest('Give duration, fps or protect');
      if (a.duration !== undefined) {
        const len = a.duration === null ? null : num(a.duration, 'duration', { min: 0.1, max: 36000 });
        if (!e) {
          if (len === null) delete doc.settings.length;
          else doc.settings.length = len;
        } else {
          n.duration = len ?? Math.max(0.1, contentEnd(n));
          if (len === null) delete n.fixed;
          else n.fixed = true;
        }
      }
      if (a.fps === null) delete n.fps;
      else if (a.fps !== undefined) n.fps = num(a.fps, 'fps', { min: 1, max: 120 });
      if (a.protect !== undefined) {
        const list = (a.protect || []).slice(0, 20).map((p) => ({ start: num(p?.start, 'start', { min: 0 }), end: num(p?.end, 'end', { min: 0 }) }));
        if (list.some((p) => p.end <= p.start || p.start >= compDuration(n))) throw badRequest('Each protected part needs an end after its start, inside the composition');
        if (list.length) n.protect = list;
        else delete n.protect;
      }
      return e ? { comp_id: e.id, duration: round(compDuration(n)), fixed: !!n.fixed, fps: n.fps || doc.settings.fps, protect: n.protect || [] } : { duration: round(projectDuration(doc)), fixed: doc.settings.length > 0 };
    },
  },
  {
    name: 'rename_composition',
    title: 'Rename a composition',
    description: 'Rename a composition: in the Media panel and on every clip that uses it.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, composition_id: { type: 'string' }, name: { type: 'string' } }, ['project_id', 'composition_id', 'name']),
    apply: (doc, a) => {
      const e = entryOf(doc, a.composition_id, 'composition_id');
      const name = str(a.name, 'name', 200).trim();
      if (!name) throw badRequest('name is empty');
      renameComp(doc, e.id, name);
      return { comp_id: e.id, name };
    },
  },
  {
    name: 'make_composition_independent',
    title: 'Give a composition clip its own copy',
    description: 'Every clip that uses a composition shares it, so an edit inside one changes them all. This gives each of clip_ids (composition clips) a separate copy of its composition ("Intro 2"), to change without touching the other uses; it keeps its timing, transform, effects and hook values. Works inside a composition with comp_id. To copy clips and make the copies independent in one go, use duplicate_clips with independent: true.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_ids: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'Composition clips' } }, ['project_id', 'clip_ids']),
    apply: (doc, a) => {
      const ids = [...new Set(Array.isArray(a.clip_ids) ? a.clip_ids : [])];
      if (!ids.length) throw badRequest('clip_ids must list at least one composition clip');
      const clips = ids.map((id) => {
        const c = editableClip(doc, id);
        if (c.kind !== 'compound' || !c.compId) throw badRequest(`${id} is not a composition clip`);
        return c;
      });
      return { made: clips.map((c) => ({ clip_id: c.id, ...makeIndependent(doc, c) })) };
    },
  },
  {
    name: 'add_character',
    title: 'Add a character',
    description: 'Add a ready-made cartoon person, already rigged and moving, as a composition on the timeline. To pose or animate it yourself use move "none" and keyframe the controllers it returns (set_keyframes x / y with comp_id): the hand and foot controllers pull the arms and legs along, and Body moves everything. Change clothes and colours with update_shape and comp_id. Look at it with get_frame.',
    scope: 'write',
    inputSchema: obj({
      ...P, ...BASE, name: { type: 'string' },
      move: { type: 'string', enum: CHARACTER_MOVES.map(([id]) => id), description: `${CHARACTER_MOVES.map(([id, label]) => `${id}: ${label}`).join('; ')}. Default idle` },
      colors: { type: 'object', description: `Any of ${Object.keys(CHARACTER_COLORS).join(', ')}`, properties: Object.fromEntries(Object.keys(CHARACTER_COLORS).map((k) => [k, { type: 'string' }])) },
      ...PLACE, duration: { type: 'number', description: 'Default 6 seconds' },
    }, ['project_id']),
    apply: (doc, a) => {
      const { width: W, height: H } = frameSize(doc.settings);
      const colors = Object.fromEntries(Object.entries(a.colors || {}).map(([k, v]) => [oneOf(k, Object.keys(CHARACTER_COLORS), 'character colour'), color(v, `colors.${k}`)]));
      const id = newCharacter(doc, {
        name: freeCompName(doc, a.name ? str(a.name, 'name', 200) : 'Character'), move: oneOf(a.move ?? 'idle', CHARACTER_MOVES.map(([m]) => m), 'move'), colors,
        duration: a.duration !== undefined ? num(a.duration, 'duration', { min: 0.5, max: 3600 }) : 6, W, H,
      });
      const clips = compOf(doc, id).nested.clips;
      return { ...place(doc, id, a), controllers: clips.filter((c) => c.kind === 'null').map((c) => ({ clip_id: c.id, name: c.name, x: round(c.transform.x), y: round(c.transform.y) })) };
    },
  },
  {
    name: 'rig_limb',
    title: 'Rig an arm or leg',
    description: 'Make two layers bend like an arm or leg (inverse kinematics): a controller (an invisible null) is added at the hand or foot, and wherever it goes the limb reaches for it. Animate the controller with set_keyframes x / y. Place the layers first in a pose where they meet at the middle joint.',
    scope: 'write',
    inputSchema: obj({
      ...P, ...BASE,
      upper: { type: 'string', description: 'Clip id of the upper arm or thigh' }, lower: { type: 'string', description: 'Clip id of the forearm or shin' }, end: { type: 'string', description: 'Clip id of the hand or foot, if it is a layer of its own' },
      joints: { type: 'array', items: point, minItems: 3, maxItems: 3, description: '[shoulder, elbow, wrist] or [hip, knee, ankle], each [x, y] as in transform (offset from the frame centre, fraction of the frame)' },
      time: { type: 'number', description: 'When the layers are in that pose. Default: the start of the later one' }, name: { type: 'string', description: 'Name of the controller' },
    }, ['project_id', 'upper', 'lower', 'joints']),
    apply: (doc, a) => {
      const { width: W, height: H } = frameSize(doc.settings);
      const parts = [a.upper, a.lower, ...(a.end ? [a.end] : [])].map((id) => editableClip(doc, id));
      if (!Array.isArray(a.joints) || a.joints.length !== 3) throw badRequest('joints must be three points');
      const t = a.time !== undefined ? num(a.time, 'time', { min: 0 }) : Math.max(...parts.map((c) => c.start));
      if (parts.some((c) => t < c.start - 1e-6 || t > clipEnd(c) + 1e-6)) throw badRequest('All parts of the limb must be on screen at that time');
      const r = rigLimb(doc, { upper: a.upper, lower: a.lower, end: a.end, joints: a.joints.map((j, i) => joint(j, `joints ${i + 1}`, W, H)), t, W, H, name: a.name ? str(a.name, 'name', 200) : undefined });
      if (r.error) throw badRequest(r.error);
      const c = clipOf(doc, r.controller);
      return { clip_id: c.id, controller_id: c.id, name: c.name, start: round(c.start), duration: round(c.duration), x: round(c.transform.x), y: round(c.transform.y) };
    },
  },
  {
    name: 'set_limb',
    title: 'Change a rigged limb',
    description: 'flip bends the elbow or knee to the other side; remove takes the rig off and keeps the pose at `time`. clip_id is any part of the limb or its controller.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, flip: { type: 'boolean' }, remove: { type: 'boolean' }, time: { type: 'number' } }, ['project_id', 'clip_id']),
    apply: (doc, a) => {
      const clip = clipOf(doc, a.clip_id);
      const low = limbOf(doc, clip.id);
      if (!low) throw badRequest('That clip is not part of a rigged limb. Make one with rig_limb');
      editableClip(doc, low.id);
      const { width: W, height: H } = frameSize(doc.settings);
      if (a.flip) flipLimb(doc, clip.id);
      if (a.remove) unrigLimb(doc, clip.id, a.time !== undefined ? num(a.time, 'time', { min: 0 }) : low.start, W, H);
      return { clip_id: low.id, start: round(low.start), rigged: !a.remove, ...(a.flip || a.remove ? {} : { unchanged: true }) };
    },
  },
];

// tools that change clips, layers or tracks: they work in a composition as well
const PROJECT_ONLY = new Set(['batch_edit', 'rename_composition', 'set_composition_size', 'add_hook', 'remove_hook', 'update_project', 'update_captions', 'set_social_guide', 'move_into_safe_area', 'cut_ranges', 'remove_words', 'set_data', 'delete_markers']);
/** Give an editing tool its comp_id argument. */
export function worksInComps(tool) {
  if (!tool.apply || PROJECT_ONLY.has(tool.name)) return;
  tool.inputSchema = { ...tool.inputSchema, properties: { ...tool.inputSchema.properties, comp_id: COMP_ARG } };
  const { apply } = tool;
  tool.apply = (doc, a) => apply(targetDoc(doc, a), a);
}
/** comp_id on a tool that only works on the whole project is a mistake worth saying. */
export const refusesComp = (tool, a) => {
  if (a?.comp_id !== undefined && a.comp_id !== null && PROJECT_ONLY.has(tool.name) && tool.name !== 'batch_edit') throw badRequest(`${tool.name} works on the whole project: leave comp_id out`);
};
