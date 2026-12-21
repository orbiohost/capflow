/*
 * Pre-comp hooks: what a composition exposes to the clips that use it, shared by the editor
 * (client advanced/essentials.js, advanced/hooks.js) and the MCP tools, so both follow one set of
 * rules. The data, entry by entry, is described in the client's advanced/essentials.js.
 *
 *   comp.nested.essentials = [{ id, label, layerId, type, key, ... }]
 *   a compound clip (one use of the comp) keeps its own values in clip.essentialValues[entry id]
 *
 * Media hooks: the media of a layer deep inside pre-comps, replaceable from the outermost pre-comp
 * layer without opening anything (After Effects' Media Replacement, through nested comps). A hook
 * is a 'media' entry in the comp that holds the layer, and a 'pass' entry in every comp around it,
 * each pointing at the one inside. Values live on the outermost use and flow inward when drawn.
 *
 * Custom controls ('control' entries) belong to no layer: expressions inside read them with
 * hook("Label").
 */
import { uid } from './model.js';

export const MEDIA_FITS = [
  ['keep', 'Keep layer', 'Where and how big the layer was'],
  ['cover', 'Fill', 'Fill the composition, cropping what sticks out'],
  ['contain', 'Fit', 'All of it inside the composition'],
  ['stretch', 'Stretch', 'Exactly the composition, stretched if needed'],
];
export const MEDIA_TIMINGS = [
  ['trim', 'Trim', 'A shorter video ends early'],
  ['freeze', 'Hold', 'A shorter video holds its last frame'],
  ['stretch', 'Fit speed', 'Speed changes so the whole video plays in the slot'],
];
// a solid ('color') is a stand-in box: what replaces it fills that box; a pre-comp layer can be
// swapped for media or another pre-comp
const REPLACEABLE = ['video', 'image', 'gif', 'placeholder', 'color', 'compound'];
export const isReplaceable = (c) => !!c && REPLACEABLE.includes(c.kind);
/** Media types a media hook takes (it also takes a pre-comp: see compHookValue). */
export const HOOK_MEDIA = ['video', 'image', 'gif'];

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

/** Add a property to the comp's Essential Graphics. Returns the new entry id (or the existing one). */
export function addEssential(nested, layer, type, key, label) {
  nested.essentials ||= [];
  const found = nested.essentials.find((e) => e.layerId === layer.id && e.type === type && (e.key || null) === (key || null));
  if (found) return found.id;
  const id = uid('ess_');
  nested.essentials.push({ id, label: label || `${layer.name || layer.kind} ${type === 'number' ? key : type}`, layerId: layer.id, type, key: key || null });
  return id;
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
export const CONTROL_DEFAULTS = { slider: 50, angle: 0, checkbox: true, color: '#ffffff', point: [960, 540], dropdown: 1, text: 'Text' };

/** A new custom control entry (not yet in any comp). */
export function makeControl(kind, label) {
  const control = { kind, default: CONTROL_DEFAULTS[kind] };
  if (kind === 'slider') Object.assign(control, { min: 0, max: 100, step: 1 });
  if (kind === 'dropdown') control.options = ['Option 1', 'Option 2', 'Option 3'];
  return { id: uid('ess_'), label, layerId: null, type: 'control', key: null, control };
}

// ---- media hooks -----------------------------------------------------------------------------

const MAX_DEPTH = 5;

/**
 * Every layer inside a comp that a hook can replace, at any depth:
 * [{ trail: [pre-comp layer ids, outside in], layer, names: ['Inner', 'Clip 3'] }].
 */
export function hookTargets(nested, trail = [], names = [], out = [], depth = 0) {
  if (!nested || depth > MAX_DEPTH) return out;
  for (const c of nested.clips) {
    if (isReplaceable(c)) out.push({ trail, layer: c, names: [...names, c.name || c.kind] });
    if (c.kind === 'compound' && c.nested) hookTargets(c.nested, [...trail, c.id], [...names, c.name || 'Pre-comp'], out, depth + 1);
  }
  return out;
}

/** Whether the comp (nested) already has a hook that ends at this layer, and its id. */
export function hookFor(nested, trail, layerId) {
  for (const e of nested?.essentials || []) {
    const r = resolveEssential(nested, e);
    if (!r || r.entry.type !== 'media' || r.layer.id !== layerId) continue;
    // the same path down: the first pre-comp layer matches (deeper ones are unique below it)
    if (trail.length ? e.layerId === trail[0] : e.type === 'media') return e.id;
  }
  return null;
}

/** Pass a control of the pre-comp layer `comp` (its entry `ref`) up into `nested`. Returns its id. */
export function addPass(nested, comp, ref, label) {
  nested.essentials ||= [];
  const found = nested.essentials.find((e) => e.type === 'pass' && e.layerId === comp.id && e.ref === ref);
  if (found) return found.id;
  const id = uid('ess_');
  nested.essentials.push({ id, label, layerId: comp.id, type: 'pass', ref, key: null });
  return id;
}

/**
 * Make (or find) a media hook for `layerId`, reached from `nested` through the pre-comp layers in
 * `trail`. Edits the comps in place (a draft). Returns the id of the entry in `nested`.
 * opts: { label, fit, timing }.
 */
export function createHook(nested, trail, layerId, opts = {}) {
  const label = opts.label || 'Media';
  if (!trail.length) {
    const layer = nested.clips.find((c) => c.id === layerId);
    if (!isReplaceable(layer)) return null;
    const id = addEssential(nested, layer, 'media', null, label);
    const e = nested.essentials.find((x) => x.id === id);
    e.fit ||= opts.fit || 'keep';
    e.timing ||= opts.timing || 'trim';
    return id;
  }
  const comp = nested.clips.find((c) => c.id === trail[0]);
  if (!comp?.nested) return null;
  // the comp inside is edited where it is; linkComps passes the change to its other uses
  const inner = createHook(comp.nested, trail.slice(1), layerId, opts);
  return inner && addPass(nested, comp, inner, label);
}

/**
 * Remove a hook from the comp (nested). The entries it passed through stay: they belong to the comps
 * inside, which show them wherever else they are used.
 */
export function removeHook(nested, id) {
  const i = nested.essentials?.findIndex((e) => e.id === id) ?? -1;
  if (i >= 0) nested.essentials.splice(i, 1);
}

/**
 * Controls of the pre-comps inside this one that it doesn't pass up yet:
 * [{ comp (the pre-comp layer), entry, label }].
 */
export function innerControls(nested) {
  const out = [];
  for (const c of nested?.clips || []) {
    if (c.kind !== 'compound' || !c.nested?.essentials?.length) continue;
    for (const e of c.nested.essentials) {
      const passed = (nested.essentials || []).some((x) => x.type === 'pass' && x.layerId === c.id && x.ref === e.id);
      if (!passed) out.push({ comp: c, entry: e, label: `${c.name || 'Pre-comp'} › ${e.label}` });
    }
  }
  return out;
}

/** A readable label for a hook target: "Logo" or "Intro › Logo". */
export const targetLabel = (t) => t.names.join(' › ');

/** The media hooks a compound clip's comp has (entries that end at a media layer). */
export const mediaHooksOf = (clip) => (clip?.nested?.essentials || []).filter((e) => resolveEssential(clip.nested, e)?.entry.type === 'media');

/** A media hook filled with a pre-comp of the project's library: { compId, type: 'comp', fit?, timing? }. */
export function compHookValue(compId, prev = null, opts = {}) {
  const fit = opts.fit ?? prev?.fit;
  const timing = opts.timing ?? prev?.timing;
  return { compId, type: 'comp', ...(fit ? { fit } : {}), ...(timing ? { timing } : {}) };
}

/** A media hook's value for one use: { mediaId, type, duration, fit?, timing? }. */
export function mediaHookValue(media, prev = null, opts = {}) {
  const fit = opts.fit ?? prev?.fit;
  const timing = opts.timing ?? prev?.timing;
  return { mediaId: media.id, type: media.type, duration: media.duration || 0, ...(fit ? { fit } : {}), ...(timing ? { timing } : {}) };
}
