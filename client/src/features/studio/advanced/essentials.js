/*
 * Essential Graphics (After Effects' master properties / Motion Graphics templates).
 *
 * A composition picks some of its layers' properties and exposes them under friendly names:
 *   comp.nested.essentials = [{ id, label, layerId, type, key }]
 *     type 'text'     key: none          the text layer's content
 *     type 'color'    key: none          a text / shape / solid layer's main colour
 *     type 'number'   key: an animatable property ('scale', 'gfx.<id>.blurriness', 'opacity'…)
 *     type 'toggle'   key: none          whether the layer shows
 *     type 'media'    a media hook: the footage or picture a video / image layer plays, replaceable
 *                     from outside the comp. Entry: fit ('keep' | 'cover' | 'contain' | 'stretch')
 *                     and timing ('trim' | 'stretch' | 'freeze'), the defaults each use can change.
 *                     Value: { mediaId, type, duration, fit?, timing? }.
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
import { baseValue, setBaseValue, uid } from '../model';
import { compBox } from '@framity/shared/studio/comps';

export const essentialsOf = (clip) => clip?.nested?.essentials || [];

export const MEDIA_FITS = [
  ['keep', 'Keep layer', "Where and how big the layer was"],
  ['cover', 'Fill', 'Fill the composition, cropping what sticks out'],
  ['contain', 'Fit', 'All of it inside the composition'],
  ['stretch', 'Stretch', 'Exactly the composition, stretched if needed'],
];
export const MEDIA_TIMINGS = [
  ['trim', 'Trim', 'A shorter video ends early'],
  ['freeze', 'Hold', 'A shorter video holds its last frame'],
  ['stretch', 'Fit speed', 'Speed changes so the whole video plays in the slot'],
];
const REPLACEABLE = ['video', 'image', 'gif', 'placeholder'];
export const isReplaceable = (c) => !!c && REPLACEABLE.includes(c.kind);

/**
 * Follow a hook down through 'pass' entries to the one it controls:
 * { entry, nested, layer, path: [pre-comp layer names] }, or null when a link is broken.
 */
export function resolveEssential(nested, e, depth = 0) {
  if (e.type === 'control') return { entry: e, nested, layer: null, path: [] };
  const layer = nested?.clips.find((x) => x.id === e.layerId);
  if (!layer) return null;
  if (e.type !== 'pass') return { entry: e, nested, layer, path: [] };
  if (depth > 6 || !layer.nested) return null;
  const inner = layer.nested.essentials?.find((x) => x.id === e.ref);
  if (!inner) return null;
  const r = resolveEssential(layer.nested, inner, depth + 1);
  return r && { ...r, path: [layer.name || 'Pre-comp', ...r.path] };
}

/** The kind of control a hook shows (a 'pass' entry: the kind of the one it reaches). */
export const essentialType = (nested, e) => (e.type === 'pass' ? resolveEssential(nested, e)?.entry.type || null : e.type);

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
  if (e.type === 'media') return c.mediaId ? { mediaId: c.mediaId, type: c.kind } : null;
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
  if (['text', 'shape', 'color'].includes(c.kind)) out.push({ type: 'color', label: 'Color' });
  out.push({ type: 'toggle', label: 'Visible' });
  return out;
}

// ---- custom controls (hook("Label") in expressions) ------------------------------------------

export const CONTROL_KINDS = [
  ['slider', 'Slider', 'A number in a range, like size or speed'],
  ['angle', 'Angle', 'A rotation in degrees'],
  ['checkbox', 'Checkbox', 'On or off, to show or hide something'],
  ['color', 'Color', 'One colour, like a brand tint'],
  ['point', 'Point', 'A spot on the canvas, x and y in pixels'],
  ['dropdown', 'Dropdown', 'A choice from a list (gives 1, 2, 3…)'],
  ['text', 'Text', 'Words, like a name or a title'],
];
const CONTROL_DEFAULTS = { slider: 50, angle: 0, checkbox: true, color: '#ffffff', point: [960, 540], dropdown: 1, text: 'Text' };

/** A new custom control entry (not yet in any comp). */
export function makeControl(kind, label) {
  const control = { kind, default: CONTROL_DEFAULTS[kind] };
  if (kind === 'slider') Object.assign(control, { min: 0, max: 100, step: 1 });
  if (kind === 'dropdown') control.options = ['Option 1', 'Option 2', 'Option 3'];
  return { id: uid('ess_'), label, layerId: null, type: 'control', key: null, control };
}

/** The value of a pre-comp use's control named `name` (any kind of entry), or undefined. */
function valueByName(clip, name) {
  const list = clip.nested?.essentials;
  if (!list?.length) return undefined;
  const want = name.toLowerCase();
  const e = list.find((x) => (x.label || '').toLowerCase() === want);
  if (!e) return undefined;
  const values = clip.essentialValues;
  const v = values && e.id in values ? values[e.id] : essentialDefault(clip.nested, e);
  if (v && typeof v === 'object' && !Array.isArray(v)) return v.mediaId ?? undefined; // a media hook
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

/** Put a media hook's value on (a copy of) its layer. */
function applyMedia(c, e, v, nested) {
  if (!v?.mediaId || !isReplaceable(c)) return;
  c.mediaId = v.mediaId;
  c.kind = v.type === 'image' || v.type === 'gif' ? v.type : 'video';
  c.in = Math.max(0, v.in || 0);
  delete c.keyframes.remap;
  c.freeze = false;
  const fit = v.fit || e.fit || 'keep';
  if (fit !== 'keep') {
    // fitted to the composition: its window, upright, centred, no position or scale animation
    c.box = { ...compBox(nested) };
    c.fit = fit === 'stretch' ? 'fill' : fit;
    c.transform = { ...c.transform, x: 0, y: 0, scale: 1, rotation: 0, ax: 0, ay: 0 };
    delete c.transform.scaleY;
    for (const k of FIT_KEYS) delete c.keyframes[k];
    c.kenBurns = null;
    c.crop = { l: 0, t: 0, r: 0, b: 0 };
  }
  if (c.kind !== 'video') return;
  const len = Math.max(0, (Number(v.duration) || 0) - c.in);
  if (!(len > 0)) return;
  const timing = v.timing || e.timing || 'trim';
  if (timing === 'stretch') {
    c.speed = len / c.duration;
    c.ramp = null;
    c.reverse = false;
    return;
  }
  const speed = c.speed || 1;
  const plays = len / speed; // timeline seconds the new footage lasts
  if (plays >= c.duration - 1e-3) return;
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
  if (hit && hit.clips0 === nested.clips) return hit.clips;
  const byId = new Map(nested.clips.map((c) => [c.id, c]));
  const changed = new Map();
  for (const e of list) {
    if (!(e.id in values)) continue;
    const src = byId.get(e.layerId);
    if (!src) continue;
    const c = changed.get(e.layerId) || { ...src, transform: { ...src.transform }, keyframes: { ...(src.keyframes || {}) } };
    const v = values[e.id];
    if (e.type === 'text') c.text = { ...c.text, content: String(v) };
    else if (e.type === 'color') setColor(c, v);
    else if (e.type === 'toggle') c.hidden = !v;
    else if (e.type === 'media') applyMedia(c, e, v, nested);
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
  byValues.set(values, { clips0: nested.clips, clips });
  return clips;
}

/** Add a property to the comp's Essential Graphics. Returns the new entry id (or the existing one). */
export function addEssential(nested, layer, type, key, label) {
  nested.essentials ||= [];
  const found = nested.essentials.find((e) => e.layerId === layer.id && e.type === type && (e.key || null) === (key || null));
  if (found) return found.id;
  const id = uid('ess_');
  nested.essentials.push({ id, label: label || `${layer.name || layer.kind} ${type === 'number' ? key : type}`, layerId: layer.id, type, key: key || null });
  return id;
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
    for (const v of Object.values(c.essentialValues || {})) if (v?.mediaId) out.add(v.mediaId);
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

