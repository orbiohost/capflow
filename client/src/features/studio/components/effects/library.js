/*
 * The effects library's data and actions (no React): every item the library lists, its groups,
 * favourites / recent, and what a click on an item does.
 *
 * An item: { key, kind, id, name, cat, hot }
 *   kind 'effect'  a Basic effect (clip.effects, one strength)          key 'effect:<type>'
 *        'gfx'     an Advanced effect (clip.gfx, every parameter)       key 'gfx:<type>'
 *        'filter'  a colour look (clip.color.filter)                    key 'filter:<id>'
 *        'overlay' a clip on an overlay track                           key 'overlay:<id>'
 *        'preset'  an Advanced effect preset (several gfx effects)      key 'preset:<name>'
 */
import { soloTest } from '../../engine/visibility';
import { shownName } from '../../spelling';
import { useOpenStudio as useStudio } from '../../store';
import { makeClip, uid } from '../../model';
import * as ops from '../../ops';
import { EFFECTS, EFFECT_CATEGORIES, FILTERS, OVERLAYS, effectDefaults } from '../../engine/catalog';
import { GFX, GFX_BY_TYPE, isPictureFx } from '../../engine/gfx/effects';
import { addEffect, commitComp, compAt, effectFits } from '../../advanced/comp';
import { BEHAVIOURS, BUILT_IN_PRESETS, applyPreset } from '../../advanced/presets';

const S = () => useStudio.getState();

/** Advanced effects that Basic lists too (the friendly few). */
export const BASIC_GFX = [
  'gaussianBlur', 'dropShadow', 'sharpen', 'mosaic', 'linearWipe', 'gradientMap',
  // creator effects (engine/gfx/effects.js)
  'stroke', 'longShadow', 'letterbox', 'lightLeak', 'scanlines', 'lensDistortion', 'multiScreen', 'autoZoom', 'handheld',
  // from Advanced: colour, distortion and wipes people reach for
  'brightnessContrast', 'exposure', 'hueSaturation', 'vibrance', 'tint', 'blackWhite', 'threshold',
  'turbulentDisplace', 'echo', 'offset', 'cornerPin', 'radialWipe', 'venetianBlinds', 'fill', 'gradientRamp',
  'innerShadow', 'innerGlow', 'bevel', 'motionTile', 'roughenEdges', 'progressiveBlur', 'lightBeam',
];

/** Friendlier names for a few Advanced effects in the Basic list. */
const BASIC_NAMES = { turbulentDisplace: 'Heat Wave', echo: 'Trails (Echo)', fill: 'Colour Overlay', offset: 'Scroll / Offset', threshold: 'Black & White Cut' };

/**
 * Effects that exist in both systems under the same name: Basic shows the simple one
 * (clip.effects), Advanced the full one (clip.gfx). [basic type, gfx type]
 */
export const DOUBLES = [['glow', 'glow'], ['vignette', 'vignette'], ['invert', 'invert'], ['mirror', 'mirror'], ['posterize', 'posterize'], ['emboss', 'emboss'], ['ripple', 'ripple']];

// an Advanced effect group -> the library's category
const GFX_CAT = {
  'Blur & Sharpen': 'Blur', Distort: 'Distort', Stylize: 'Stylize', Perspective: 'Stylize', Simulation: 'Stylize', Generate: 'Stylize', Light: 'Light',
  'Color Correction': 'Color', Channel: 'Color', 'Noise & Grain': 'Retro', Transition: 'Motion', Time: 'Motion', Keying: 'Matte', Matte: 'Matte', Audio: 'Audio',
};

/** Every item, for Basic or Advanced. `withOverlays`: the panel (a popover for one clip has none). */
export function libraryItems(advanced, { withOverlays = true, presets = [] } = {}) {
  const hiddenBasic = new Set(advanced ? DOUBLES.map(([b]) => b) : []);
  const out = EFFECTS.filter((e) => !hiddenBasic.has(e.type)).map((e) => ({ key: `effect:${e.type}`, kind: 'effect', id: e.type, name: e.name, cat: e.group, hot: !!e.hot }));
  const gfx = advanced ? GFX : BASIC_GFX.map((t) => GFX_BY_TYPE[t]).filter(Boolean);
  for (const d of gfx) out.push({ key: `gfx:${d.type}`, kind: 'gfx', id: d.type, name: (!advanced && BASIC_NAMES[d.type]) || shownName(d.name), cat: d.cat || GFX_CAT[d.group] || 'Stylize', hot: !!d.hot, audio: !!d.audio, pro: !advanced });
  for (const f of FILTERS) out.push({ key: `filter:${f.id}`, kind: 'filter', id: f.id, name: f.name, cat: 'Filters' });
  if (withOverlays) for (const o of OVERLAYS) out.push({ key: `overlay:${o.id}`, kind: 'overlay', id: o.id, name: o.name, cat: 'Overlays', blend: o.blend });
  if (advanced) for (const p of [...presets.map((x) => ({ ...x, mine: true })), ...BUILT_IN_PRESETS, ...BEHAVIOURS]) out.push({ key: `preset:${p.name}`, kind: 'preset', id: p.name, name: p.name, cat: p.group === 'Behaviours' ? 'Behaviours' : 'Presets', preset: p, mine: !!p.mine });
  return out;
}

/** The categories, in the order they are listed: [id, label]. */
export const LIBRARY_CATEGORIES = [
  ...EFFECT_CATEGORIES,
  ['Matte', 'Keying & matte'], ['Audio', 'Audio'], ['Presets', 'Presets'], ['Behaviours', 'Behaviours'], ['Filters', 'Filters'], ['Overlays', 'Overlays'],
];

/**
 * The library's groups: [{ id, label, items }]. Favourites, Recent and Trending come first; a
 * search looks in every category (their items are in one already, so it leaves those three out).
 */
export function libraryGroups(items, query, { favs = [], recent = [] } = {}) {
  const q = query.trim().toLowerCase();
  // "color" finds "Colour" too
  const one = (s) => s.toLowerCase().replace(/colour/g, 'color');
  const picked = (keys) => keys.map((k) => items.find((i) => i.key === k)).filter(Boolean);
  const cats = LIBRARY_CATEGORIES.map(([id, label]) => {
    const all = items.filter((i) => i.cat === id);
    return { id, label, items: q && !one(label).includes(one(q)) ? all.filter((i) => one(i.name).includes(one(q))) : all };
  });
  const own = q ? [] : [
    { id: 'fav', label: 'Favourites', items: picked(favs) },
    { id: 'recent', label: 'Recent', items: picked(recent) },
    { id: 'Trending', label: 'Trending', items: items.filter((i) => i.hot) },
  ];
  return [...own, ...cats].filter((g) => g.items.length);
}

export const MAX_RECENT = 12;

export function toggleFavourite(key) {
  const favs = S().prefs.fxFavs || [];
  S().setPref('fxFavs', favs.includes(key) ? favs.filter((k) => k !== key) : [...favs, key]);
}

function remember(key) {
  const recent = S().prefs.fxRecent || [];
  S().setPref('fxRecent', [key, ...recent.filter((k) => k !== key)].slice(0, MAX_RECENT));
}

/* ---- targets ------------------------------------------------------------------------------- */

const fitsClip = (item, c) => {
  if (!c) return false;
  if (item.kind === 'gfx') return effectFits(c, item.id);
  if (item.kind === 'preset') return c.kind !== 'audio';
  return c.kind !== 'audio';
};

/** The top visible clip under the playhead that `item` fits, or null. */
export function topClipAt(doc, time, item) {
  const soloed = soloTest(doc.tracks, doc.clips);
  for (const track of doc.tracks) {
    if (track.hidden || track.type === 'audio') continue;
    const c = doc.clips.find((x) => x.trackId === track.id && !x.hidden && (!soloed || soloed(x)) && time >= x.start && time < x.start + x.duration && fitsClip(item, x));
    if (c) return c;
  }
  // audio effects: the clip under the playhead on any track
  if (item.audio) return doc.clips.find((x) => time >= x.start && time < x.start + x.duration && fitsClip(item, x)) || null;
  return null;
}

/**
 * What a click applies to: { ids, picked } — the given clips, else the selected ones that fit,
 * else the top clip under the playhead (picked: true, so the message names it). ids empty: none.
 */
export function targetsFor(item, given, path = S().compPath) {
  const s = S();
  const comp = compAt(s.doc, path);
  if (given?.length) return { ids: given.filter((id) => fitsClip(item, comp.clips.find((c) => c.id === id))), picked: false };
  const sel = s.selection.filter((id) => fitsClip(item, comp.clips.find((c) => c.id === id)));
  if (sel.length) return { ids: sel, picked: false };
  const top = topClipAt({ ...s.doc, tracks: comp.tracks, clips: comp.clips }, s.time, item);
  return { ids: top ? [top.id] : [], picked: !!top };
}

/* ---- applying ------------------------------------------------------------------------------- */

/**
 * Put `item` on draft clip `c` (any draft: the real doc or a preview copy). Returns the id of the
 * new effect, `existing:<id>` when a Basic effect of that type is already there (the renderer merges
 * two of a kind, so a second one would do nothing), or null when nothing changed.
 */
export function putOn(c, item, cd) {
  if (item.kind === 'effect') {
    const had = c.effects?.find((e) => e.type === item.id);
    if (had) return `existing:${had.id}`;
    const e = { id: uid('fx_'), ...effectDefaults(item.id) };
    (c.effects ||= []).push(e);
    return e.id;
  }
  if (item.kind === 'gfx') return addEffect(cd, [c.id], item.id)[0] || null;
  if (item.kind === 'filter') {
    c.color = { ...c.color, filter: item.id, filterIntensity: 1 };
    return 'filter';
  }
  if (item.kind === 'preset') return applyPreset(cd, [c.id], item.preset) ? 'preset' : null;
  return null;
}

/** A copy of `doc` with `item` on clip `clipId` (for trying it on the preview). */
export function withItem(doc, item, clipId) {
  const i = doc.clips.findIndex((c) => c.id === clipId);
  if (i < 0) return doc;
  const clip = structuredClone(doc.clips[i]);
  const clips = doc.clips.slice();
  clips[i] = clip;
  const draft = { ...doc, clips };
  putOn(clip, item, draft);
  return draft;
}

function addOverlay(item) {
  const clip = makeClip('overlay', { overlay: item.id, blend: item.blend, duration: 5, name: item.name });
  const id = S().commit((d) => {
    clip.trackId = ops.trackWithRoom(d, 'video', S().time, S().time + 5).id;
    clip.start = S().time;
    d.clips.push(clip);
    return clip.id;
  });
  S().select([id]);
  S().notify(`${item.name} added on an overlay track`);
  return { ids: [id], added: [] };
}

/**
 * A click on an item. opts: { ids (fixed targets), path (Advanced: the open composition) }.
 * Returns { ids, added: [[clipId, section id]], existing, none } for the caller to show.
 */
export function applyItem(item, { ids: given, path = S().compPath } = {}) {
  if (item.kind === 'overlay') {
    remember(item.key);
    return addOverlay(item);
  }
  const { ids, picked } = targetsFor(item, given, path);
  if (!ids.length) return { none: true, ids: [], added: [] };
  const added = [];
  let existing = null;
  commitComp(path, (cd) => {
    for (const id of ids) {
      const c = cd.clips.find((x) => x.id === id);
      const r = c && putOn(c, item, cd);
      if (!r) continue;
      if (r.startsWith?.('existing:')) existing = [id, `fx:${r.slice(9)}`];
      else if (item.kind === 'effect') added.push([id, `fx:${r}`]);
      else if (item.kind === 'gfx') added.push([id, `gfx:${r}`]);
      else added.push([id, null]);
    }
  });
  remember(item.key);
  const clipName = (id) => {
    const c = compAt(S().doc, path).clips.find((x) => x.id === id);
    return c?.name || (c?.kind === 'text' ? c.text?.content?.split('\n')[0] : c?.kind) || 'the clip';
  };
  if (existing && !added.length) S().notify(`${item.name} is already on ${clipName(existing[0])}`);
  else if (!added.length) S().notify(`${item.name} does not fit ${ids.length > 1 ? 'these clips' : 'this clip'}`);
  else if (picked) S().notify(`Added ${item.name} to ${clipName(ids[0])}`);
  else S().notify(`Added ${item.name}${ids.length > 1 ? ` to ${ids.length} clips` : ''}`);
  return { ids, added, existing };
}

/** "Use an adjustment layer": a new one under the playhead, with the item on it. */
export function applyToAdjustment(item) {
  const clip = makeClip('adjustment', { duration: 5, name: item.name });
  const id = S().commit((d) => {
    const placed = ops.placeClip(d, clip, { start: S().time });
    putOn(d.clips.find((c) => c.id === placed.id), item, d);
    return placed.id;
  });
  remember(item.key);
  S().select([id]);
  S().notify(`${item.name} added on an adjustment layer (affects everything below it)`);
  return { ids: [id], added: [[id, null]] };
}

export const isPicture = (type) => isPictureFx(GFX_BY_TYPE[type]);

/** The item a dragged key names ('effect:glow', 'gfx:sharpen', 'filter:cinematic'; a bare type is a Basic effect). */
export function itemByKey(key) {
  const [kind, id] = key.includes(':') ? [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)] : ['effect', key];
  if (kind === 'effect') {
    const e = EFFECTS.find((x) => x.type === id);
    return e && { key: `effect:${id}`, kind, id, name: e.name, cat: e.group };
  }
  if (kind === 'gfx') {
    const d = GFX_BY_TYPE[id];
    return d && { key: `gfx:${id}`, kind, id, name: d.name, cat: GFX_CAT[d.group] || 'Stylize', audio: !!d.audio };
  }
  if (kind === 'filter') {
    const f = FILTERS.find((x) => x.id === id);
    return f && { key: `filter:${id}`, kind, id, name: f.name, cat: 'Filters' };
  }
  return null;
}

/* ---- a clip's effects as a whole (the timeline's fx badge) ---------------------------------- */

let effectsClipboard = null;
export const hasEffectsClipboard = () => !!effectsClipboard;

const effectKeys = (c, list) => Object.fromEntries(Object.entries(c.keyframes || {}).filter(([k]) => list.some((e) => k === `fx.${e.id}` || k.startsWith(`gfx.${e.id}.`))).map(([k, v]) => [k, structuredClone(v)]));

export function copyEffects(clip) {
  effectsClipboard = { effects: structuredClone(clip.effects || []), gfx: structuredClone(clip.gfx || []), keyframes: effectKeys(clip, [...(clip.effects || []), ...(clip.gfx || [])]) };
  S().notify(`Copied ${effectsClipboard.effects.length + effectsClipboard.gfx.length} effects`);
}

/** Add the copied effects to clip `id` (new ids; Basic effects already there are skipped). */
export function pasteEffects(id) {
  const cb = effectsClipboard;
  if (!cb) return;
  S().commit((d) => {
    const c = d.clips.find((x) => x.id === id);
    if (!c) return;
    c.keyframes ||= {};
    for (const e of cb.effects) {
      if (c.kind === 'audio' || c.effects.some((x) => x.type === e.type)) continue;
      const n = { ...structuredClone(e), id: uid('fx_') };
      c.effects.push(n);
      if (cb.keyframes[`fx.${e.id}`]) c.keyframes[`fx.${n.id}`] = structuredClone(cb.keyframes[`fx.${e.id}`]);
    }
    for (const e of cb.gfx) {
      if (!effectFits(c, e.type)) continue;
      const n = { ...structuredClone(e), id: Math.random().toString(36).slice(2, 8) };
      (c.gfx ||= []).push(n);
      for (const [k, v] of Object.entries(cb.keyframes)) if (k.startsWith(`gfx.${e.id}.`)) c.keyframes[`gfx.${n.id}.${k.split('.')[2]}`] = structuredClone(v);
    }
  }, undefined, { clips: [id] });
}

export function removeAllEffects(id) {
  S().commit((d) => {
    const c = d.clips.find((x) => x.id === id);
    if (!c) return;
    for (const k of Object.keys(c.keyframes || {})) if (k.startsWith('fx.') || k.startsWith('gfx.')) delete c.keyframes[k];
    for (const k of Object.keys(c.expr || {})) if (k.startsWith('gfx.')) delete c.expr[k];
    c.effects = [];
    c.gfx = null;
  }, undefined, { clips: [id] });
}

export function setEffectOn(id, kind, effectId, on) {
  S().commit((d) => {
    const c = d.clips.find((x) => x.id === id);
    const e = (kind === 'gfx' ? c?.gfx : c?.effects)?.find((x) => x.id === effectId);
    if (e) e.enabled = on;
  }, undefined, { clips: [id] });
}
