/*
 * Essential Graphics (After Effects' master properties / Motion Graphics templates).
 *
 * A composition picks some of its layers' properties and exposes them under friendly names:
 *   comp.nested.essentials = [{ id, label, layerId, type, key }]
 *     type 'text'     key: none          the text layer's content
 *     type 'color'    key: none          a text / shape / solid layer's main colour
 *     type 'number'   key: an animatable property ('scale', 'gfx.<id>.blurriness', 'opacity'…)
 *     type 'toggle'   key: none          whether the layer shows
 * Every use of the comp (a compound clip) keeps its own values in clip.essentialValues, so the same
 * lower third can say a different name each time. Basic mode edits those in the Inspector.
 * The compositor draws a compound clip's layers with its values applied (withEssentials).
 */
import { paintColor } from '../engine/paint';
import { baseValue, setBaseValue, uid } from '../model';

export const essentialsOf = (clip) => clip?.nested?.essentials || [];

/** What a layer's property is set to now, inside the comp (no overrides). */
export function essentialDefault(nested, e) {
  const c = nested.clips.find((x) => x.id === e.layerId);
  if (!c) return null;
  if (e.type === 'text') return c.text?.content ?? '';
  if (e.type === 'color') return colorOf(c);
  if (e.type === 'toggle') return !c.hidden;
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
  if (c.kind === 'text') out.push({ type: 'text', label: 'Source Text' });
  if (['text', 'shape', 'color'].includes(c.kind)) out.push({ type: 'color', label: 'Color' });
  out.push({ type: 'toggle', label: 'Visible' });
  return out;
}

const cache = new WeakMap(); // nested -> { values, clips }

/** The comp's layers with this use's values applied (the originals when nothing is overridden). */
export function withEssentials(clip) {
  const nested = clip.nested;
  const list = nested?.essentials;
  const values = clip.essentialValues;
  if (!list?.length || !values || !Object.keys(values).length) return nested.clips;
  const hit = cache.get(nested);
  if (hit && hit.values === values && hit.clips0 === nested.clips) return hit.clips;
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
    else if (typeof v === 'number') {
      // a master property replaces the layer's animation of it with one value, as in AE
      delete c.keyframes[e.key];
      if (e.key.startsWith('gfx.')) c.gfx = c.gfx?.map((x) => ({ ...x, params: { ...x.params } }));
      if (e.key.startsWith('shape.')) c.shape = { ...c.shape };
      setBaseValue(c, e.key, v);
    }
    changed.set(e.layerId, c);
  }
  const clips = nested.clips.map((c) => changed.get(c.id) || c);
  cache.set(nested, { values, clips0: nested.clips, clips });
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

