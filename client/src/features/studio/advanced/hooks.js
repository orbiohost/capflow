/*
 * Media hooks: the media of a layer deep inside pre-comps, replaceable from the outermost pre-comp
 * layer without opening anything (After Effects' Media Replacement, through nested comps).
 *
 * A hook is an Essential Graphics entry (see essentials.js): a 'media' entry in the comp that holds
 * the layer, and a 'pass' entry in every comp around it, each pointing at the one inside. Values
 * live on the outermost use (clip.essentialValues) and flow inward when it is drawn.
 */
import { addEssential, isReplaceable, resolveEssential } from './essentials';
import { uid } from '../model';

const MAX_DEPTH = 5;

/**
 * Every layer inside a comp that a hook can replace, at any depth:
 * [{ trail: [pre-comp layer ids, outside in], layer, names: ['Inner', 'Clip 3'], hooked }].
 * hooked: this comp already reaches it through a hook.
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
