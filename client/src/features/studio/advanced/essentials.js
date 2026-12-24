/*
 * Essential Graphics (After Effects' master properties / Motion Graphics templates).
 *
 * A composition picks some of its layers' properties and exposes them under friendly names:
 *   comp.nested.essentials = [{ id, label, layerId, type, key }]
 *     type 'text'     key: none          the text layer's content
 *     type 'color'    key: none          a text / shape / solid layer's main colour
 *     type 'number'   key: an animatable property ('scale', 'gfx.<id>.blurriness', 'opacity'…)
 *     type 'toggle'   key: none          whether the layer shows
 *     type 'media'    a media hook: what a video / image / solid / pre-comp layer shows, replaceable
 *                     from outside the comp (a solid is a stand-in box: what replaces it fills the box).
 *                     A rectangle shape is a slot too. Entry: fit (MEDIA_FITS: 'keep' fills the
 *                     slot, the default) and timing ('trim' | 'stretch' | 'freeze'), the defaults
 *                     each use can change. Value: { mediaId, type, duration, fit?, timing?, adjust? }
 *                     or a pre-comp of the project's library: { compId, type: 'comp', ... };
 *                     adjust { x, y, zoom } moves and scales the picture inside its slot.
 *                     Drawn with clip.hookSlot (compositor): the slot's size, fit and adjust.
 *     type 'pass'     a control of a pre-comp inside this one, passed up (nested hooks): layerId is
 *                     that pre-comp layer, ref the id of its entry. Value: whatever that entry takes.
 *     type 'control'  a custom control of its own, tied to no layer: expressions inside read it with
 *                     hook("Label"). control: { kind, min, max, step, options, default }; kinds:
 *                     slider, angle (numbers), checkbox (true / false), color ('#rrggbb'),
 *                     point ([x, y] pixels), dropdown (the chosen option, from 1), text (a string).
 * Every use of the comp (a compound clip) keeps its own values in clip.essentialValues, so the same
 * lower third can say a different name each time. Basic mode edits those in the Inspector.
 * The compositor (and the video, audio and asset loaders) see a compound clip's layers with its
 * values applied (withEssentials), always as the same objects for the same values.
 */
import { paintColor } from '../engine/paint';
import { baseValue, frameSize, setBaseValue, uid } from '../model';
import { compBox, compDuration } from '@framity/shared/studio/comps';
import { useStudio } from '../store';
// the data rules (shared with the MCP tools): kinds, lists, following and adding entries
import { CONTROL_DEFAULTS, isReplaceable, splitFit } from '@framity/shared/studio/hooks';

export { CONTROL_DEFAULTS, CONTROL_KINDS, MEDIA_FITS, MEDIA_TIMINGS, addEssential, essentialType, isReplaceable, makeControl, resolveEssential } from '@framity/shared/studio/hooks';

export const essentialsOf = (clip) => clip?.nested?.essentials || [];

/** What a layer's property is set to now, inside the comp (no overrides). */
export function essentialDefault(nested, e) {
  if (e.type === 'control') return e.control?.default ?? CONTROL_DEFAULTS[e.control?.kind] ?? 0;
  const c = nested.clips.find((x) => x.id === e.layerId);
  if (!c) return null;
  if (e.type === 'pass') {
    const inner = c.nested?.essentials?.find((x) => x.id === e.ref);
    if (!inner) return null;
    return c.essentialValues && e.ref in c.essentialValues ? c.essentialValues[e.ref] : essentialDefault(c.nested, inner);
  }
  if (e.type === 'text') return c.text?.content ?? '';
  if (e.type === 'color') return colorOf(c);
  if (e.type === 'toggle') return !c.hidden;
  if (e.type === 'media') return c.kind === 'compound' && c.compId ? { compId: c.compId, type: 'comp' } : c.mediaId ? { mediaId: c.mediaId, type: c.kind } : null;
  return baseValue(c, e.key);
}

function colorOf(c) {
  if (c.kind === 'text') return paintColor(c.text?.color, '#ffffff');
  // a gradient fill shows (and is replaced by) its first colour: the control takes one colour
  if (c.kind === 'shape') return c.shape?.fill && c.shape.fill !== 'transparent' ? paintColor(c.shape.fill) : paintColor(c.shape?.stroke);
  return paintColor(c.fill, '#222222');
}

function setColor(c, v) {
  if (c.kind === 'text') c.text = { ...c.text, color: v };
  else if (c.kind === 'shape') c.shape = c.shape.fill && c.shape.fill !== 'transparent' ? { ...c.shape, fill: v } : { ...c.shape, stroke: v };
  else c.fill = v;
}

/** Which properties of a layer can be exposed, as [{ type, key, label }]. */
export function exposable(c) {
  const out = [];
  if (isReplaceable(c)) out.push({ type: 'media', label: 'Media (replaceable)' });
  if (c.kind === 'text') out.push({ type: 'text', label: 'Source Text' });
  if (['text', 'shape', 'color'].includes(c.kind)) out.push({ type: 'color', label: 'Colour' });
  out.push({ type: 'toggle', label: 'Visible' });
  return out;
}

// ---- custom controls (hook("Label") in expressions) ------------------------------------------

/** The value of a pre-comp use's control named `name` (any kind of entry), or undefined. */
function valueByName(clip, name) {
  const list = clip.nested?.essentials;
  if (!list?.length) return undefined;
  const want = name.toLowerCase();
  const e = list.find((x) => (x.label || '').toLowerCase() === want);
  if (!e) return undefined;
  const values = clip.essentialValues;
  const v = values && e.id in values ? values[e.id] : essentialDefault(clip.nested, e);
  if (v && typeof v === 'object' && !Array.isArray(v)) return v.mediaId ?? v.compId ?? undefined; // a media hook
  return v ?? undefined;
}

/** hook("Name") for a stack of pre-comp uses being drawn (outside in): the nearest that has it. */
export function lookupHook(stack, name) {
  for (let i = stack.length - 1; i >= 0; i--) {
    const v = valueByName(stack[i], name);
    if (v !== undefined) return v;
  }
  return undefined;
}

// a short id per values object, for the expression cache key (see hookKey in the compositor)
const valueIds = new WeakMap();
let nextValueId = 1;
export function hookKeyOf(stack) {
  return stack.map((c) => {
    const v = c.essentialValues;
    if (!v) return c.id;
    let id = valueIds.get(v);
    if (!id) valueIds.set(v, (id = nextValueId++));
    return `${c.id}.${id}`;
  }).join('|');
}

const FIT_KEYS = ['x', 'y', 'scale', 'scaleY', 'rotation'];

/** A pre-comp of the open project's library, by id (what a hook filled with a pre-comp plays). */
export const hookComp = (id) => (id && useStudio.getState().doc?.comps?.find((x) => x.id === id)?.nested) || null;

/**
 * Whether `inner` is, or has inside it at any depth, the composition `nested` (library id `ownId`):
 * a hook filled with it would loop.
 */
function holds(inner, nested, ownId, depth = 0) {
  if (inner === nested) return true;
  if (depth > 12) return true;
  return (inner?.clips || []).some((c) => c.nested && ((ownId && c.compId === ownId) || holds(c.nested, nested, ownId, depth + 1)));
}

/**
 * The slot a layer is: the rectangle it shows, in parts of the frame (w, h), centred where the layer
 * is drawn (before its transform). A solid or a pre-comp: its box; a rectangle shape: its size;
 * footage: where its picture sits in its box.
 */
function slotOf(c) {
  const box = c.box || { x: 0, y: 0, w: 1, h: 1 };
  const doc = useStudio.getState().doc;
  const { width: W, height: H } = frameSize(doc?.settings || {});
  if (c.kind === 'shape') return { w: ((c.shape?.w || 400) * H) / 1080 / W, h: (c.shape?.h || 400) / 1080 };
  if (['image', 'gif', 'video'].includes(c.kind)) {
    const m = doc?.media?.find((x) => x.id === c.mediaId);
    if (m?.width && m?.height) {
      const bw = box.w * W, bh = box.h * H;
      const fit = c.fit || 'contain';
      let fx = bw / m.width, fy = bh / m.height;
      if (fit === 'contain') fx = fy = Math.min(fx, fy);
      else if (fit === 'cover') fx = fy = Math.max(fx, fy);
      else if (fit === 'width') fy = fx;
      else if (fit === 'height') fx = fy;
      return { w: Math.min(bw, m.width * fx) / W, h: Math.min(bh, m.height * fy) / H };
    }
  }
  return { w: box.w, h: box.h };
}

/** Put a media hook's value on (a copy of) its layer. Returns the pre-comp it now plays, if any. */
function applyMedia(c, e, v, nested, ownId) {
  if (!(v?.mediaId || v?.compId) || !isReplaceable(c)) return null;
  const inner = v.compId ? hookComp(v.compId) : null;
  if (v.compId && (!inner || v.compId === ownId || holds(inner, nested, ownId))) return null;
  const { how, area } = splitFit(v.fit || e.fit || 'keep');
  // the slot is measured on the layer as it was (a solid's box, a rectangle's size)
  const slot = area === 'slot' ? slotOf(c) : null;
  // what the layer was (a pre-comp's own values, a solid's colour, a shape) doesn't come along
  delete c.essentialValues;
  delete c.fill;
  if (c.kind === 'shape') {
    delete c.shape;
    for (const k of Object.keys(c.keyframes)) if (k.startsWith('shape.')) delete c.keyframes[k];
    c.gfx = null;
  }
  if (inner) {
    c.kind = 'compound';
    c.compId = v.compId;
    c.nested = inner;
    delete c.mediaId;
    c.in = 0;
  } else {
    delete c.nested;
    delete c.compId;
    c.mediaId = v.mediaId;
    c.kind = v.type === 'image' || v.type === 'gif' ? v.type : 'video';
    c.in = Math.max(0, v.in || 0);
  }
  delete c.keyframes.remap;
  delete c.hookFit;
  c.freeze = false;
  c.crop = { l: 0, t: 0, r: 0, b: 0 };
  c.kenBurns = null;
  c.bgFill = null;
  const adj = v.adjust || {};
  const adjust = { x: Number(adj.x) || 0, y: Number(adj.y) || 0, zoom: Number(adj.zoom) > 0 ? Number(adj.zoom) : 1 };
  if (slot) {
    // in the slot: the layer keeps its place, size and animation; the picture fills its rectangle
    c.hookSlot = { ...slot, fit: how, ...adjust };
  } else {
    // fitted to the composition: its window, upright, centred, no position or scale animation
    const box = compBox(nested);
    c.box = { ...box };
    c.transform = { ...c.transform, x: 0, y: 0, scale: 1, rotation: 0, ax: 0, ay: 0 };
    delete c.transform.scaleY;
    for (const k of FIT_KEYS) delete c.keyframes[k];
    c.hookSlot = { w: box.w, h: box.h, fit: how, ...adjust };
  }
  if (c.kind !== 'video' && !inner) return null;
  const len = inner ? compDuration(inner) : Math.max(0, (Number(v.duration) || 0) - c.in);
  if (!(len > 0)) return inner;
  const timing = v.timing || e.timing || 'trim';
  if (timing === 'stretch') {
    c.speed = len / c.duration;
    c.ramp = null;
    c.reverse = false;
    return inner;
  }
  const speed = c.speed || 1;
  const plays = len / speed; // timeline seconds the new footage lasts
  if (plays >= c.duration - 1e-3) return inner;
  if (timing === 'freeze') {
    // play it, then hold its last frame for the rest of the slot
    const last = c.in + Math.max(0, len - 1 / 60);
    c.ramp = null;
    c.keyframes.remap = [
      { t: 0, v: c.in, ease: 'linear' },
      { t: plays, v: last, ease: 'linear' },
      { t: c.duration, v: last, ease: 'linear' },
    ];
  } else c.duration = Math.max(1 / 30, plays);
  return inner;
}

// nested -> values -> { clips0, clips }: one result per use's values, kept while they don't change,
// so the frames, sounds and handles of a hooked layer stay the same objects from frame to frame
const cache = new WeakMap();

/** The comp's layers with this use's values applied (the originals when nothing is overridden). */
export function withEssentials(clip) {
  const nested = clip.nested;
  const list = nested?.essentials;
  const values = clip.essentialValues;
  if (!list?.length || !values || !Object.keys(values).length) return nested.clips;
  let byValues = cache.get(nested);
  if (!byValues) cache.set(nested, (byValues = new WeakMap()));
  const hit = byValues.get(values);
  // a hook filled with a pre-comp: drawn again when that pre-comp changes
  if (hit && hit.clips0 === nested.clips && hit.deps.every(([id, n]) => hookComp(id) === n)) return hit.clips;
  const deps = [];
  const byId = new Map(nested.clips.map((c) => [c.id, c]));
  const changed = new Map();
  for (const e of list) {
    if (!(e.id in values)) continue;
    const src = byId.get(e.layerId);
    if (!src) continue;
    const c = changed.get(e.layerId) || { ...src, transform: { ...src.transform }, keyframes: { ...(src.keyframes || {}) } };
    const v = values[e.id];
    if (e.type === 'text') {
      c.text = { ...c.text, content: String(v) };
      delete c.keyframes['text.content'];
    }
    else if (e.type === 'color') setColor(c, v);
    else if (e.type === 'toggle') c.hidden = !v;
    else if (e.type === 'media') {
      const inner = applyMedia(c, e, v, nested, clip.compId);
      if (v?.compId) deps.push([v.compId, inner]);
    }
    else if (e.type === 'pass') {
      // a hook of the pre-comp inside: that use gets the value, and applies it itself
      if (!c.nested) continue;
      c.essentialValues = { ...(c.essentialValues || {}), [e.ref]: v };
    } else if (typeof v === 'number') {
      // a master property replaces the layer's animation of it with one value, as in AE
      delete c.keyframes[e.key];
      if (e.key.startsWith('gfx.')) c.gfx = c.gfx?.map((x) => ({ ...x, params: { ...x.params } }));
      if (e.key.startsWith('shape.')) c.shape = { ...c.shape };
      setBaseValue(c, e.key, v);
    }
    changed.set(e.layerId, c);
  }
  const clips = nested.clips.map((c) => changed.get(c.id) || c);
  byValues.set(values, { clips0: nested.clips, clips, deps });
  return clips;
}

// ---- Motion Graphics templates -------------------------------------------------------------

/** New ids for every layer and track inside a comp (and the links between them). */
export function remapIds(nested) {
  const map = new Map();
  const tracks = nested.tracks.map((t) => {
    const id = uid('t_');
    map.set(t.id, id);
    return { ...t, id };
  });
  for (const c of nested.clips) map.set(c.id, uid('c_'));
  const swap = (id) => (id && map.has(id) ? map.get(id) : id);
  const clips = nested.clips.map((c) => {
    const n = { ...c, id: map.get(c.id), trackId: swap(c.trackId), parentId: swap(c.parentId) };
    if (c.matte) n.matte = { ...c.matte, id: swap(c.matte.id) };
    if (c.ik) n.ik = { ...c.ik, target: swap(c.ik.target) };
    if (c.gfx) n.gfx = c.gfx.map((e) => ({ ...e, params: Object.fromEntries(Object.entries(e.params || {}).map(([k, v]) => [k, typeof v === 'string' ? swap(v) : v])) }));
    if (c.controls) n.controls = c.controls.map((x) => (x.type === 'layer' ? { ...x, value: swap(x.value) } : x));
    if (c.nested) {
      n.nested = remapIds(c.nested);
      delete n.compId; // its layers have new ids, so it is a composition of its own
    }
    return n;
  });
  const essentials = (nested.essentials || []).map((e) => ({ ...e, layerId: swap(e.layerId) }));
  return { ...nested, tracks, clips, essentials };
}

/** Media a comp uses (a template that needs them only works in projects that have them). */
export function mediaIn(clips, out = new Set()) {
  for (const c of clips) {
    if (c.mediaId) out.add(c.mediaId);
    // media a hook was set to on this use
    for (const v of Object.values(c.essentialValues || {})) {
      if (v?.mediaId) out.add(v.mediaId);
      else if (v?.compId && hookComp(v.compId)) mediaIn(hookComp(v.compId).clips, out);
    }
    if (c.nested) mediaIn(c.nested.clips, out);
  }
  return out;
}

/** A compound clip as a template (prefs.mogrts entry). */
export function templateFrom(clip, name) {
  const copy = structuredClone(clip);
  return { id: uid('mg_'), name, savedAt: Date.now(), media: [...mediaIn(copy.nested.clips)], clip: { ...copy, essentialValues: {} } };
}

/** A fresh compound clip from a template, ready to place. */
export function clipFromTemplate(tpl) {
  const c = structuredClone(tpl.clip);
  delete c.compId;
  return { ...c, id: uid('c_'), trackId: null, start: 0, nested: remapIds(c.nested), essentialValues: {} };
}

