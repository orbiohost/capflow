/*
 * What Effect Controls lists for a clip: sections (Motion, Opacity & blend, Crop, effects...) of
 * property rows. Pure data: no React. A row is either keyframable (keys: the keyframe key
 * names, unit: how its value shows) or static (static: true; the panel draws its own control).
 *
 * Units: `scale` turns the stored value into the shown one (0.25 -> 25 with scale 100).
 */
import { GLASS_DEFAULTS, baseValue, canGlass, canRound, hasAudio, hasGlass, scaleSplit, valueAt } from '../../../model';
import { shownName } from '../../../spelling';
import { CLONER_NUMBERS, clonerNumbers, hasCloner } from '@framity/shared/studio/cloner';
import { EFFECTS, effectDefaults } from '../../../engine/catalog';
import { GFX_BY_TYPE, effectParams, isAnimatable, makeEffect, paramKeys } from '../../../engine/gfx/effects';
import { gpuStatus } from '../../../engine/gpu/device';

const pct = (min, max, step = 0.5) => ({ scale: 100, suffix: '%', min, max, step });
const raw = (min, max, step = 1, suffix = '') => ({ scale: 1, suffix, min, max, step });

const VISUAL = ['video', 'image', 'gif', 'compound', 'placeholder', 'lottie', 'color', 'overlay', 'text', 'shape', 'sticker', 'motion', 'adjustment'];
const CROPPABLE = ['video', 'image', 'gif', 'lottie'];
const SPEEDY = ['video', 'audio', 'gif', 'compound', 'lottie'];
const MASKABLE = ['video', 'image', 'gif', 'compound', 'lottie'];

/** Sections whose fx switch is stored in clip.fxOffSections (the renderer reads it). */
export const SWITCHABLE = ['motion', 'opacity', 'crop'];

const MOTION_ROWS = [
  { id: 'position', label: 'Position', keys: ['x', 'y'], axes: ['X', 'Y'], unit: raw(-100, 100, 0.1), def: [0, 0] },
  { id: 'scale', label: 'Scale', keys: ['scale'], unit: pct(5, 500), def: [1] },
  { id: 'rotation', label: 'Rotation', keys: ['rotation'], unit: raw(-360, 360, 0.5, '°'), def: [0] },
  { id: 'anchor', label: 'Anchor point', keys: ['ax', 'ay'], axes: ['X', 'Y'], unit: raw(-100, 100, 0.1), def: [0, 0] },
];
// position and anchor show as % of the frame, the way the Basic inspector always showed them
for (const r of MOTION_ROWS) if (r.id === 'position' || r.id === 'anchor') r.unit = { ...r.unit, scale: 100 };

// X and Y scaled apart, or the link off: two values
const SCALE_XY = { ...MOTION_ROWS[1], keys: ['scale', 'scaleY'], axes: ['X', 'Y'], def: [1, 1] };
const motionRows = (clip) => (scaleSplit(clip) || clip.scaleLink === false ? MOTION_ROWS.map((r) => (r.id === 'scale' ? SCALE_XY : r)) : MOTION_ROWS);

const CROP_ROWS = [['l', 'Left'], ['r', 'Right'], ['t', 'Top'], ['b', 'Bottom']].map(([e, label]) => ({ id: `crop.${e}`, label, keys: [`crop.${e}`], unit: pct(0, 90), def: [0] }));

const CORNER_ROWS = [['tl', 'Top left'], ['tr', 'Top right'], ['br', 'Bottom right'], ['bl', 'Bottom left']].map(([e, label]) => ({ id: `corner.${e}`, label, keys: [`corner.${e}`], unit: raw(0, 300, 1, ' px'), def: [0] }));
const GLASS_ROWS = [['blur', 'Blur', raw(0, 100, 0.5, ' px')], ['saturation', 'Saturation', raw(-100, 100)], ['brightness', 'Brightness', raw(-100, 100)]]
  .map(([k, label, unit]) => ({ id: `glass.${k}`, label, keys: [`glass.${k}`], unit, def: [GLASS_DEFAULTS[k]] }));

const CLONER_ROWS = Object.fromEntries(Object.entries(CLONER_NUMBERS).map(([k, n]) => [k, { id: `clone.${k}`, label: n.random ? `Random ${n.label.toLowerCase()}` : n.label, keys: [`clone.${k}`], unit: raw(n.min, n.max, n.step, n.suffix ? (n.suffix === 'px' ? ' px' : n.suffix) : ''), def: [n.def] }]));

const paintRow = (key, label) => ({ id: key, label, keys: [key], paint: true });

function textRows(clip) {
  const t = clip.text || {};
  return [
    paintRow('text.color', 'Fill'),
    ...(t.strokeWidth > 0 ? [paintRow('text.strokeColor', 'Stroke')] : []),
    ...(t.background ? [paintRow('text.bgColor', 'Background')] : []),
  ];
}

function shapeRows(clip) {
  const s = clip.shape || {};
  return [
    paintRow('shape.fill', 'Fill'),
    ...(s.strokeWidth > 0 ? [paintRow('shape.stroke', 'Outline')] : []),
    { id: 'shape.size', label: 'Size', keys: ['shape.w', 'shape.h'], axes: ['W', 'H'], unit: raw(1, 4000, 1, ' px'), def: [300, 300] },
    ...(clip.keyframes?.['shape.path']?.length ? [{ id: 'shape.path', label: 'Path (morph)', keys: ['shape.path'], path: true }] : []),
  ];
}

/** A Basic effect (clip.effects): one strength, maybe a mode. */
function fxSection(clip, e) {
  const def = EFFECTS.find((x) => x.type === e.type);
  const defaults = effectDefaults(e.type);
  const rows = [{ id: `fx.${e.id}`, label: 'Intensity', keys: [`fx.${e.id}`], unit: pct(0, 150), def: [defaults.intensity] }];
  if (def?.params?.mode) rows.push({ id: `fx.${e.id}:mode`, label: modeLabel(e.type), static: true, mode: def.params.mode });
  return { id: `fx:${e.id}`, kind: 'fx', title: def?.name || e.type, effect: e, rows, on: e.enabled !== false };
}

export const modeLabel = (type) => (type === 'duotone' ? 'Palette' : type === 'colorPop' ? 'Keep colour' : type === 'kaleidoscope' ? 'Segments' : type === 'motionBlur' ? 'Direction' : 'Mode');

const GFX_UNIT = (p) => {
  const suffix = p.type === 'angle' ? '°' : p.type === 'percent' ? '%' : p.type === 'point' ? ' px' : '';
  return { scale: 1, suffix, min: p.min, max: p.max, step: p.step ?? (p.type === 'point' ? 1 : 0.1) };
};

/** An Advanced effect (clip.gfx): every parameter. */
function gfxSection(clip, e) {
  const def = GFX_BY_TYPE[e.type];
  // (a Custom Shader: the controls its source declares)
  const rows = effectParams(def, e).map((p) => {
    if (isAnimatable(p)) {
      const keys = paramKeys(p);
      return { id: `gfx.${e.id}.${p.key}`, label: shownName(p.label), keys: keys.map((k) => `gfx.${e.id}.${k}`), axes: keys.length > 1 ? ['X', 'Y'] : null, unit: GFX_UNIT(p), def: keys.map((k, j) => Number(Array.isArray(p.def) ? p.def[j] : p.def) || 0) };
    }
    return { id: `gfx.${e.id}.${p.key}`, label: shownName(p.label), static: true, param: p };
  });
  if (def.handles || e.type === 'cornerPin') rows.unshift({ id: `gfx.${e.id}.handles`, label: 'Handles in the viewer', static: true, param: { key: 'handles', type: 'warpHandles' } });
  // compute-only effects (Pixel Sort) pass the layer through without WebGPU: say so
  const title = def.needsWebGPU && def.type !== 'customShader' && !gpuStatus().on ? `${shownName(def.name)} (needs WebGPU)` : shownName(def.name);
  return { id: `gfx:${e.id}`, kind: 'gfx', title, effect: e, rows, on: e.enabled !== false };
}

/**
 * Every section for `clip`, in panel order. `media` is the clip's media entry (for "has sound").
 * Each: { id, kind: 'fixed' | 'fx' | 'gfx' | 'link' | 'custom', title, rows, switch?, on }.
 */
export function sectionsFor(clip, media) {
  const k = clip.kind;
  const off = new Set(clip.fxOffSections || []);
  const out = [];
  const visual = VISUAL.includes(k);
  if (k === 'text') out.push({ id: 'text', kind: 'fixed', title: 'Text', rows: textRows(clip) });
  if (k === 'shape') out.push({ id: 'shape', kind: 'fixed', title: 'Shape', rows: shapeRows(clip) });
  if (visual) {
    out.push({ id: 'motion', kind: 'fixed', title: 'Motion', rows: motionRows(clip), switch: true, on: !off.has('motion') });
    out.push({
      id: 'opacity', kind: 'fixed', title: 'Opacity & blend', switch: true, on: !off.has('opacity'),
      rows: [{ id: 'opacity', label: 'Opacity', keys: ['opacity'], unit: pct(0, 100), def: [1] }, { id: 'blend', label: 'Blend mode', static: true, blend: true }],
    });
  }
  if (CROPPABLE.includes(k)) out.push({ id: 'crop', kind: 'fixed', title: 'Crop', rows: CROP_ROWS, switch: true, on: !off.has('crop') });
  // only once they are on: their switches are in the Inspector
  if (clip.corners && canRound(clip)) out.push({ id: 'corners', kind: 'fixed', title: 'Rounded corners', rows: CORNER_ROWS });
  if (hasGlass(clip) && canGlass(clip)) out.push({ id: 'glass', kind: 'fixed', title: 'Glass', rows: GLASS_ROWS });
  if (hasCloner(clip)) out.push({ id: 'cloner', kind: 'fixed', title: 'Cloner', rows: clonerNumbers(clip.cloner.mode).map((k) => CLONER_ROWS[k]) });
  if (SPEEDY.includes(k)) out.push({ id: 'speed', kind: 'link', title: 'Speed', rows: [] });
  if (hasAudio(clip, media) && !clip.audioDetached) out.push({ id: 'volume', kind: 'fixed', title: 'Volume', rows: [{ id: 'volume', label: 'Level', keys: ['volume'], unit: pct(0, 400), def: [1] }] });
  if (k !== 'audio') {
    for (const e of clip.effects || []) out.push(fxSection(clip, e));
    for (const e of clip.gfx || []) if (GFX_BY_TYPE[e.type]) out.push(gfxSection(clip, e));
  }
  if (MASKABLE.includes(k)) out.push({ id: 'mask', kind: 'custom', title: 'Mask & cutout', rows: [] });
  return out;
}

/** The section and row that show a keyframe key ('x', 'fx.<id>', 'gfx.<id>.<param>'...), or null. */
export function rowOfKey(clip, media, key) {
  for (const sec of sectionsFor(clip, media)) {
    const row = sec.rows.find((r) => r.keys?.includes(key));
    if (row) return { section: sec.id, row: row.id };
  }
  return null;
}

const near = (a, b) => Math.abs(a - b) < 1e-6;

/** Keyframe times of a row (all its keys together), sorted. */
export function rowTimes(clip, row) {
  const out = [];
  for (const k of row.keys || []) for (const f of clip.keyframes?.[k] || []) if (!out.some((t) => Math.abs(t - f.t) < 1e-4)) out.push(f.t);
  return out.sort((a, b) => a - b);
}

export const rowAnimated = (clip, row) => !!row.keys?.some((k) => clip.keyframes?.[k]?.length);

/** Whether a row differs from its default (keyframes count as a change). */
export function rowEdited(clip, row) {
  if (row.static) {
    if (row.blend) return (clip.blend || 'normal') !== 'normal';
    if (row.mode) {
      const e = clip.effects?.find((x) => `fx.${x.id}:mode` === row.id);
      return !!e && (e.params?.mode || row.mode[0]) !== row.mode[0];
    }
    if (row.param) {
      const id = row.id.split('.')[1];
      const e = clip.gfx?.find((x) => x.id === id);
      if (row.param.type === 'code' || row.param.type === 'warpHandles') return false; // a shader's source is never "edited away from" a default
      const fresh = e && makeEffect(e.type)?.params;
      const was = e?.type === 'customShader' ? row.param.def : fresh?.[row.param.key];
      return !!e && JSON.stringify(e.params[row.param.key]) !== JSON.stringify(was);
    }
    return false;
  }
  if (rowAnimated(clip, row)) return true;
  if (row.paint || row.path) return false;
  return row.keys.some((k, i) => !near(baseValue(clip, k), row.def[i]));
}

/** Rows shown under a filter ('all' | 'animated' | 'edited'). */
export function filterRows(clip, rows, filter) {
  if (filter === 'animated') return rows.filter((r) => rowAnimated(clip, r));
  if (filter === 'edited') return rows.filter((r) => rowEdited(clip, r));
  return rows;
}

/** The value of each of a row's keys at clip-local time lt. */
export const rowValues = (clip, row, lt) => row.keys.map((k) => valueAt(clip, k, lt));
