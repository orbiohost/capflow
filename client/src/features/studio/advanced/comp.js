/*
 * Advanced mode works on the same project as Basic mode. A composition is the project itself or a
 * compound clip's nested timeline, and every clip in it is a layer: the layer order is the track
 * order (top track = top layer), so both views always read and write one document.
 *
 * Edits get a small "comp doc" ({ tracks, clips, settings, markers }) so the timeline ops in ops.js
 * work unchanged inside nested compositions too.
 */
import { useStudio, mediaResolver } from '../store';
import * as ops from '../ops';
import { clipEnd, frameSize, makeClip, makeTrack, projectDuration, setBaseValue, sourceLength, valueAt } from '../model';
import { placeOnTop, threeDefaults } from '@framity/shared/studio/layers';
import { GFX_BY_TYPE, makeEffect } from '../engine/gfx/effects';

// parenting, mattes, masks, expressions, shape operators: shared with the API
export * from '@framity/shared/studio/layers';

const S = useStudio.getState;
const EPS = 1e-4;

/**
 * The composition at `path` (compound clip ids from the project down). Times inside it relate to
 * the project's like this: projectTime = offset + compTime / rate.
 */
export function compAt(doc, path = []) {
  let holder = doc;
  let offset = 0, rate = 1;
  const chain = [{ id: null, name: doc.name }];
  const valid = [];
  for (const id of path) {
    const c = holder.clips.find((x) => x.id === id && x.kind === 'compound' && x.nested);
    if (!c) break;
    offset += c.start / rate;
    rate *= c.speed || 1;
    holder = c.nested;
    chain.push({ id, name: c.name || 'Composition', clip: c });
    valid.push(id);
  }
  const nested = holder !== doc;
  const owner = chain[chain.length - 1].clip;
  return {
    root: !nested,
    path: valid,
    chain,
    holder,
    tracks: holder.tracks,
    clips: holder.clips,
    offset,
    rate,
    // a nested comp shows the stretch its compound clip plays; the project shows all of itself
    duration: nested ? owner.duration * (owner.speed || 1) : Math.max(projectDuration(doc), 5),
    magnetic: !nested && !!doc.settings.magnetic,
  };
}

export const toCompTime = (comp, t) => (t - comp.offset) * comp.rate;
export const toProjectTime = (comp, t) => comp.offset + t / comp.rate;

/** Every layer of a composition, top first, numbered like After Effects (1 = top). */
export function layersOf(comp) {
  const out = [];
  for (const track of comp.tracks) {
    const onTrack = comp.clips.filter((c) => c.trackId === track.id).sort((a, b) => a.start - b.start);
    for (const clip of onTrack) out.push({ clip, track, index: out.length + 1 });
  }
  return out;
}

/** A pinned layer can't be moved in time freely: it sits on the magnetic main track. */
export const isPinned = (comp, layer) => comp.magnetic && !!layer.track.main;

// ---- editing -------------------------------------------------------------------------------

/** A doc-shaped view of the composition for the timeline ops. */
function compDoc(doc, comp) {
  return {
    tracks: comp.holder.tracks,
    clips: comp.holder.clips,
    markers: comp.root ? doc.markers : [],
    media: doc.media,
    settings: comp.root ? doc.settings : { ...doc.settings, magnetic: false },
  };
}

/** Change the composition at `path` of a document you own (a draft). */
export function run(draft, path, fn) {
  const comp = compAt(draft, path);
  const cd = compDoc(draft, comp);
  const result = fn(cd, comp, draft);
  // some ops replace the arrays instead of changing them
  comp.holder.tracks = cd.tracks;
  comp.holder.clips = cd.clips;
  return result;
}

/** One undo step on the composition at `path`. */
export const commitComp = (path, fn, coalesce) => S().commit((d) => run(d, path, fn), coalesce);
/** A live change during a drag (call S().checkpoint() when it starts). */
export const mutateComp = (path, fn) => S().mutate((d) => run(d, path, fn));

const byId = (cd, id) => cd.clips.find((c) => c.id === id);

/**
 * Put the video layers back on tracks in the order given (top first). Layers that overlap in time
 * keep that order; the rest share tracks, so Basic mode doesn't fill up with one track per layer.
 * Layers on the magnetic main track stay where they are, at the bottom; the others go above it.
 */
export function restack(cd, orderIds, magnetic) {
  const videos = cd.tracks.filter((t) => t.type === 'video');
  const main = magnetic ? videos.find((t) => t.main) : null;
  const above = (main ? videos.slice(0, videos.indexOf(main)) : videos).slice().reverse(); // bottom up
  const placed = [];
  let top = -1;
  for (const id of [...orderIds].reverse()) {
    const c = byId(cd, id);
    if (!c || c.kind === 'audio' || (main && c.trackId === main.id)) continue;
    let level = 0;
    for (const p of placed) if (p.c.start < clipEnd(c) - EPS && clipEnd(p.c) > c.start + EPS) level = Math.max(level, p.level + 1);
    placed.push({ c, level });
    top = Math.max(top, level);
  }
  while (above.length < top + 1) {
    const highest = above[above.length - 1];
    const at = highest ? cd.tracks.indexOf(highest) : main ? cd.tracks.indexOf(main) : 0;
    const track = makeTrack('video', { name: `Video ${videos.length + above.length}` });
    cd.tracks.splice(Math.max(0, at), 0, track);
    above.push(track);
  }
  for (const p of placed) p.c.trackId = above[p.level].id;
}

/** Order of the video layers now (top first). */
export const layerOrder = (cd) => layersOf({ tracks: cd.tracks, clips: cd.clips }).filter((l) => l.clip.kind !== 'audio').map((l) => l.clip.id);

/** Re-pack only if a move left two layers on one track overlapping. */
function settle(cd, magnetic) {
  const clash = cd.clips.some((a) => cd.clips.some((b) => a !== b && a.trackId === b.trackId && a.start < clipEnd(b) - EPS && clipEnd(a) > b.start + EPS));
  if (clash) restack(cd, layerOrder(cd), magnetic);
}

/** Move layers in time by `dt` (from their positions in `orig`). */
export function moveLayers(cd, comp, orig, dt) {
  for (const [id, start] of Object.entries(orig)) {
    const c = byId(cd, id);
    if (c) c.start = Math.max(0, start + dt);
  }
  settle(cd, comp.magnetic);
}

/** Trim a layer's in or out point to comp time `time`, without stopping at its neighbours. */
export function trimLayer(cd, comp, id, edge, time) {
  const c = byId(cd, id);
  if (!c) return;
  const track = cd.tracks.find((t) => t.id === c.trackId);
  if (comp.magnetic && track?.main) return ops.trimClip(cd, id, edge, time, mediaResolver(), false);
  const media = mediaResolver()(c.mediaId);
  const min = 1 / 30;
  const end = clipEnd(c);
  if (edge === 'start') {
    let start = Math.max(0, Math.min(time, end - min));
    const sourced = ['video', 'audio'].includes(c.kind) && !c.freeze;
    if (sourced && start < c.start) {
      const room = c.reverse ? (media ? media.duration - c.in - sourceLength(c) : Infinity) : c.in;
      start = Math.max(start, c.start - Math.max(0, room) / c.speed);
    }
    if (sourced && !c.reverse) c.in = Math.max(0, c.in + (start - c.start) * c.speed);
    // keyframes are stored from the layer's in point: shift them back so the animation stays
    // where it was in the comp, as trimming does in After Effects
    const shift = start - c.start;
    if (shift) for (const frames of Object.values(c.keyframes || {})) for (const f of frames) f.t -= shift;
    c.duration = end - start;
    c.start = start;
  } else {
    c.duration = Math.max(min, Math.min(ops.maxDurationFor(c, media), time - c.start));
  }
  settle(cd, comp.magnetic);
}

/** New solid / null / text / shape / adjustment layer at the top, spanning the work area or the comp. */
export const NEW_LAYERS = [
  ['text', 'Text'],
  ['color', 'Solid'],
  ['shape', 'Shape'],
  ['null', 'Null object'],
  ['adjustment', 'Adjustment layer'],
  ['camera', 'Camera'],
  ['light', 'Light'],
];

export function newLayer(cd, comp, kind, workArea, opts = {}) {
  const span = comp.root && workArea?.end > workArea?.start ? workArea : { start: 0, end: comp.duration };
  const count = (k) => cd.clips.filter((c) => c.kind === k).length + 1;
  const fields = {
    text: { name: 'Text' },
    color: { name: `Solid ${count('color')}`, fill: SOLID_COLORS[count('color') % SOLID_COLORS.length] },
    shape: { name: `Shape ${count('shape')}`, shape: { type: 'rect', fill: '#ff6b35', w: 400, h: 400 } },
    null: { name: `Null ${count('null')}` },
    adjustment: { name: 'Adjustment layer' },
    camera: kind === 'camera' ? threeDefaults('camera', cd, opts.W || 1920, opts.H || 1080) : null,
    light: kind === 'light' ? threeDefaults('light', cd, opts.W || 1920, opts.H || 1080, opts.lightType) : null,
  }[kind];
  const clip = makeClip(kind, { ...fields, start: span.start, duration: Math.max(0.1, span.end - span.start) });
  return placeOnTop(cd, clip);
}

const SOLID_COLORS = ['#2f6fed', '#e5484d', '#30a46c', '#f5d90a', '#8e4ec6', '#12a594', '#f76b15'];

/**
 * Precompose: the layers go into a new composition that takes their place as one layer. Layers
 * left outside lose links to the ones moving in: children are unparented without jumping, mattes
 * are dropped (and the matte layer shown again).
 */
export function precompose(cd, ids, t = 0, W = 1920, H = 1080) {
  const inside = new Set(ids);
  for (const c of cd.clips) {
    if (inside.has(c.id)) continue;
    if (c.parentId && inside.has(c.parentId)) setParent(cd, c.id, null, t, W, H);
    if (c.matte && inside.has(c.matte.id)) c.matte = null;
  }
  const n = cd.clips.filter((c) => c.kind === 'compound').length + 1;
  return ops.makeCompound(cd, ids, `Pre-comp ${n}`);
}

/** Split layers at comp time t (Ctrl+Shift+D). */
export const splitLayers = (cd, t, ids) => ops.splitAt(cd, t, ids);

/** Set (or clear) the work area. */
export function setWorkArea(doc, start, end) {
  if (start == null) {
    doc.workArea = null;
    return;
  }
  const s = Math.max(0, Math.min(start, end - 1 / 30));
  doc.workArea = { start: s, end: Math.max(s + 1 / 30, end) };
}

/** The frame size, for converting layer values to pixels. */
export const compSize = (doc) => frameSize(doc.settings);

// mask paths are point lists: a keyframe gets its own copy
const copyV = (v) => (typeof v === 'number' ? v : structuredClone(v));

/** Stopwatch: start animating a property (a keyframe at t), or stop (keeps the value at t). */
export function toggleStopwatch(cd, id, keys, lt) {
  const c = byId(cd, id);
  if (!c) return;
  const animated = keys.some((k) => c.keyframes?.[k]?.length);
  for (const k of keys) {
    if (animated) {
      const v = valueAt(c, k, lt);
      delete c.keyframes[k];
      setBaseValue(c, k, v);
    } else {
      c.keyframes ||= {};
      c.keyframes[k] = [{ t: Math.max(0, Math.min(c.duration, lt)), v: copyV(valueAt(c, k, lt)), ease: 'linear' }];
    }
  }
}

/** Add or remove keyframes at local time lt on every key of a property. */
export function toggleKeyAt(cd, id, keys, lt) {
  const c = byId(cd, id);
  if (!c) return;
  const has = keys.some((k) => c.keyframes?.[k]?.some((f) => Math.abs(f.t - lt) < 1 / 120));
  for (const k of keys) {
    const frames = c.keyframes?.[k];
    if (has) {
      if (!frames) continue;
      const i = frames.findIndex((f) => Math.abs(f.t - lt) < 1 / 120);
      if (i >= 0) frames.splice(i, 1);
      if (!frames.length) delete c.keyframes[k];
    } else {
      c.keyframes ||= {};
      const list = (c.keyframes[k] ||= []);
      list.push({ t: Math.max(0, Math.min(c.duration, lt)), v: copyV(valueAt(c, k, lt)), ease: 'linear' });
      list.sort((a, b) => a.t - b.t);
    }
  }
}

// ---- phase 2: time remapping, expression controls, shape operators, expressions -----------

/** Time remapping on / off. On: keyframes at the in and out point that play the clip as it was. */
export function setTimeRemap(cd, id, on) {
  const c = byId(cd, id);
  if (!c) return;
  c.keyframes ||= {};
  if (!on) {
    delete c.keyframes.remap;
    return;
  }
  if (c.keyframes.remap?.length) return;
  const len = c.kind === 'compound' ? c.duration * (c.speed || 1) : sourceLength(c);
  c.keyframes.remap = [
    { t: 0, v: c.reverse ? c.in + len : c.in, ease: 'linear' },
    { t: c.duration, v: c.reverse ? c.in : c.in + len, ease: 'linear' },
  ];
  // the remap curve now decides the timing
  c.ramp = null;
}

export function removeControl(cd, id, ctlId) {
  const c = byId(cd, id);
  if (!c?.controls) return;
  c.controls = c.controls.filter((x) => x.id !== ctlId);
  for (const k of Object.keys(c.keyframes || {})) if (k.startsWith(`ctrl.${ctlId}`)) delete c.keyframes[k];
}

// ---- GPU effects (engine/gfx) --------------------------------------------------------------

/** Audio effects go on layers with sound; picture effects on layers with a picture. */
export function effectFits(clip, type) {
  const def = GFX_BY_TYPE[type];
  if (!def) return false;
  if (def.audio) return clip.kind === 'audio' || clip.kind === 'video';
  return clip.kind !== 'audio';
}

/** Add an effect to the bottom of each layer's stack. Returns the new effect ids. */
export function addEffect(cd, ids, type) {
  const out = [];
  for (const id of ids) {
    const c = byId(cd, id);
    if (!c || !effectFits(c, type)) continue;
    const e = makeEffect(type);
    if (!e) continue;
    c.gfx ||= [];
    c.gfx.push(e);
    out.push(e.id);
  }
  return out;
}

const dropKeys = (c, effectId) => {
  for (const k of Object.keys(c.keyframes || {})) if (k.startsWith(`gfx.${effectId}.`)) delete c.keyframes[k];
  if (c.expr) for (const k of Object.keys(c.expr)) if (k.startsWith(`gfx.${effectId}.`)) delete c.expr[k];
};

export function removeEffect(cd, id, effectId) {
  const c = byId(cd, id);
  if (!c?.gfx) return;
  c.gfx = c.gfx.filter((e) => e.id !== effectId);
  dropKeys(c, effectId);
  if (!c.gfx.length) c.gfx = null;
}

export function moveEffect(cd, id, effectId, dir) {
  const list = byId(cd, id)?.gfx;
  const i = list ? list.findIndex((e) => e.id === effectId) : -1;
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
}

export function duplicateEffect(cd, id, effectId) {
  const c = byId(cd, id);
  const e = c?.gfx?.find((x) => x.id === effectId);
  if (!e) return;
  const copy = { ...structuredClone(e), id: Math.random().toString(36).slice(2, 8) };
  for (const [k, frames] of Object.entries(c.keyframes || {})) {
    if (k.startsWith(`gfx.${effectId}.`)) c.keyframes[`gfx.${copy.id}.${k.split('.')[2]}`] = structuredClone(frames);
  }
  c.gfx.splice(c.gfx.indexOf(e) + 1, 0, copy);
}

/** Back to the defaults (keyframes and expressions on it go too). */
export function resetEffect(cd, id, effectId) {
  const c = byId(cd, id);
  const e = c?.gfx?.find((x) => x.id === effectId);
  const fresh = e && makeEffect(e.type);
  if (!fresh) return;
  e.params = fresh.params;
  dropKeys(c, effectId);
}

export function setEffect(cd, id, effectId, changes) {
  const e = byId(cd, id)?.gfx?.find((x) => x.id === effectId);
  if (!e) return;
  const { params, ...rest } = changes;
  Object.assign(e, rest);
  if (params) Object.assign(e.params, params);
}

// ---- Puppet pins and paint strokes ---------------------------------------------------------

/** The layer's Puppet effect (made when it has none). Returns its id. */
export function ensurePuppet(cd, id) {
  const c = byId(cd, id);
  if (!c) return null;
  const found = c.gfx?.find((e) => e.type === 'puppet');
  if (found) return found.id;
  const e = makeEffect('puppet');
  c.gfx = [...(c.gfx || []), e];
  return e.id;
}

/**
 * A pin at (x, y) in the layer's space (-0.5..0.5 of its content), so it moves with the layer.
 * Position and Advanced pins get position keyframes from the start, as in After Effects.
 */
export function addPin(cd, id, effectId, x, y, lt, type = 'position') {
  const c = byId(cd, id);
  const e = c?.gfx?.find((g) => g.id === effectId);
  if (!e) return -1;
  let i = 0;
  while (i < 16 && typeof e.params[`rest${i}X`] === 'number') i++;
  if (i >= 16) return -1;
  Object.assign(e.params, { [`type${i}`]: type, [`rest${i}X`]: x, [`rest${i}Y`]: y, [`p${i}X`]: x, [`p${i}Y`]: y, [`rot${i}`]: 0, [`scl${i}`]: 1, [`amt${i}`]: 50, [`ext${i}`]: 0.2 });
  if (type === 'position' || type === 'advanced') {
    c.keyframes ||= {};
    for (const [axis, v] of [['X', x], ['Y', y]]) c.keyframes[`gfx.${effectId}.p${i}${axis}`] = [{ t: Math.max(0, Math.min(c.duration, lt)), v, ease: 'linear' }];
  }
  return i;
}

export function removePin(cd, id, effectId, i) {
  const c = byId(cd, id);
  const e = c?.gfx?.find((g) => g.id === effectId);
  if (!e) return;
  for (const k of ['type', 'rest', 'p', 'rot', 'scl', 'amt', 'ext']) {
    for (const suffix of ['', 'X', 'Y']) {
      delete e.params[`${k}${i}${suffix}`];
      delete c.keyframes?.[`gfx.${effectId}.${k}${i}${suffix}`];
    }
  }
}

/** Add a paint stroke (points in the layer's -0.5..0.5 space) to a layer. */
export function addStroke(cd, id, stroke) {
  const c = byId(cd, id);
  if (!c || stroke.points.length < 1) return;
  c.paint = { strokes: [...(c.paint?.strokes || []), { id: Math.random().toString(36).slice(2, 8), ...stroke }] };
}

export function clearPaint(cd, id) {
  const c = byId(cd, id);
  if (c) c.paint = null;
}
