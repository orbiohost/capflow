'use client';

/*
 * The properties a layer shows (Advanced mode timeline, Effect Controls, Essential Graphics),
 * how their values show (units) and the draggable number used to edit them. Kept apart from
 * CompTimeline.jsx so the Basic editor can use them without loading the Advanced timeline.
 */
import { useState } from 'react';
import { shownName } from '../spelling';
import { CAMERA_DEFAULTS, LIGHT_DEFAULTS, MATERIAL_DEFAULTS, EXTRUDE_DEFAULTS } from '../engine/three/scene3d';
import { EFFECTS } from '../engine/catalog';
import { GFX_BY_TYPE, effectParams, isAnimatable, paramKeys, puppetPins } from '../engine/gfx/effects';
import { PIN_TYPES } from '../engine/gfx/puppet';
import { CLONER_NUMBERS, clonerNumbers, hasCloner } from '@framity/shared/studio/cloner';
import { PROPS, SELECTOR_NUMBERS } from '../engine/textAnimator';
import { MERGE_MODES, STROKE_CAPS, STROKE_JOINS, hasItems, itemLabel, itemNumbers, walkItems } from '@framity/shared/studio/shapeItems';
import { SHAPE_OPERATORS, TEXT_NUMBERS, TEXT_PATH_KEYS, canGlass, canRound, hasGlass, scaleSplit } from '../model';
import { LIGHT_TYPES, MESHES, STEREO_MODES, meshNumbers } from './comp';

// the Transform group, with the After Effects shortcut that reveals each property
export const TRANSFORM = [
  { id: 'anchor', label: 'Anchor Point', keys: ['ax', 'ay'], short: 'KeyA' },
  { id: 'position', label: 'Position', keys: ['x', 'y'], short: 'KeyP' },
  { id: 'scale', label: 'Scale', keys: ['scale'], short: 'KeyS' },
  { id: 'rotation', label: 'Rotation', keys: ['rotation'], short: 'KeyR' },
  { id: 'opacity', label: 'Opacity', keys: ['opacity'], short: 'KeyT' },
];
// Scale with X and Y set apart (or the link off): one property, two values
const SCALE_XY = { ...TRANSFORM[2], keys: ['scale', 'scaleY'] };
export const VOLUME = { id: 'volume', label: 'Audio Levels', keys: ['volume'] };
// what "modified" compares with: the defaults of the Transform and audio properties
export const DEFAULTS = { x: 0, y: 0, z: 0, ax: 0, ay: 0, scale: 1, scaleY: 1, rotation: 0, rx: 0, ry: 0, opacity: 1, volume: 1 };

// 3D layers (the 3D switch): Position gets Z, and X / Y rotations join Z
export const POS3 = { id: 'position', label: 'Position', keys: ['x', 'y', 'z'], short: 'KeyP' };
export const ROT3 = [
  { id: 'rx', label: 'X Rotation', keys: ['rx'] },
  { id: 'ry', label: 'Y Rotation', keys: ['ry'] },
  { id: 'rotation', label: 'Z Rotation', keys: ['rotation'], short: 'KeyR' },
];
export const TRANSFORM3 = [TRANSFORM[0], POS3, TRANSFORM[2], ...ROT3, TRANSFORM[4]];
/** A setting kept on the clip (clip[obj][key]) that isn't keyframed: shown as a checkbox / menu / value. */
export const field = (obj, key, label, type, defaults, extra = {}) => ({ id: `${obj}.${key}:f`, label, keys: [], static: true, field: { obj, key, type, defaults, label, ...extra }, group: '3D' });
export const POI = { id: 'poi', label: 'Point of Interest', keys: ['cam.poiX', 'cam.poiY', 'cam.poiZ'] };

export function cameraProps(clip) {
  const o = { ...CAMERA_DEFAULTS, ...(clip.cam || {}) };
  return [
    field('cam', 'twoNode', 'Two-Node (aims at its point of interest)', 'checkbox', CAMERA_DEFAULTS),
    ...(o.twoNode ? [POI] : []),
    POS3,
    ...ROT3,
    { id: 'cam.zoom', label: 'Zoom', keys: ['cam.zoom'] },
    field('cam', 'stereo', 'Stereo (3D glasses)', 'select', CAMERA_DEFAULTS, { options: STEREO_MODES }),
    ...(o.stereo !== 'off' ? [{ id: 'cam.stereoDepth', label: 'Eye Distance', keys: ['cam.stereoDepth'] }] : []),
    field('cam', 'dof', 'Depth of Field', 'checkbox', CAMERA_DEFAULTS),
    ...(o.dof ? [
      field('cam', 'dofMode', 'Blur Mode', 'select', CAMERA_DEFAULTS, { options: [['layers', 'Per layer'], ['lens', 'Lens (by depth, WebGPU)']] }),
      { id: 'cam.focus', label: 'Focus Distance', keys: ['cam.focus'] },
      { id: 'cam.aperture', label: 'Aperture', keys: ['cam.aperture'] },
      { id: 'cam.blur', label: 'Blur Level', keys: ['cam.blur'] },
    ] : []),
  ];
}

export function lightProps(clip) {
  const o = { ...LIGHT_DEFAULTS, ...(clip.light || {}) };
  const aimed = o.type === 'spot' || o.type === 'parallel';
  const env = o.type === 'environment';
  const placed = o.type !== 'ambient' && !env;
  const ao = field('light', 'ao', 'Ambient Occlusion (%, WebGPU)', 'value', LIGHT_DEFAULTS, { min: 0, max: 100, step: 0.5 });
  return [
    field('light', 'type', 'Light Type', 'select', LIGHT_DEFAULTS, { options: LIGHT_TYPES }),
    ...(aimed ? [POI] : []),
    ...(placed ? [POS3] : []),
    { id: 'light.intensity', label: 'Intensity', keys: ['light.intensity'] },
    ...(env ? [
      field('light', 'source', 'Source (a panorama layer)', 'layer', LIGHT_DEFAULTS),
      field('light', 'envRotation', 'Rotation (°)', 'value', LIGHT_DEFAULTS, { min: -360, max: 360, step: 0.5 }),
      field('light', 'envBackground', 'Show as Background', 'checkbox', LIGHT_DEFAULTS),
      ao,
    ] : [field('light', 'color', 'Colour', 'color', LIGHT_DEFAULTS)]),
    ...(o.type === 'ambient' ? [ao] : []),
    ...(o.type === 'spot' ? [{ id: 'light.cone', label: 'Cone Angle', keys: ['light.cone'] }, { id: 'light.feather', label: 'Cone Feather', keys: ['light.feather'] }] : []),
    ...(placed ? [
      field('light', 'shadows', 'Casts Shadows', 'checkbox', LIGHT_DEFAULTS),
      field('light', 'darkness', 'Shadow Darkness (%)', 'value', LIGHT_DEFAULTS, { min: 0, max: 100, step: 0.5 }),
      field('light', 'diffusion', 'Shadow Diffusion (px)', 'value', LIGHT_DEFAULTS, { min: 0, max: 200, step: 0.5 }),
    ] : []),
  ];
}

const MESH_LABELS = { w: 'Width', h: 'Height', d: 'Depth', tube: 'Ring Thickness' };
/** A built-in 3D shape: what it is, its size and its surface. */
const meshProps = (clip) => [
  field('model', 'primitive', '3D Shape', 'select', { primitive: 'cube' }, { options: MESHES }),
  field('model', 'color', 'Colour', 'color', { color: '#4f8cff' }),
  ...meshNumbers(clip.model.primitive).map((k) => ({ id: `mesh.${k}`, label: MESH_LABELS[k], keys: [`mesh.${k}`], group: '3D' })),
  field('model', 'shadowCatcher', 'Shadow Catcher (ground plane)', 'checkbox', { shadowCatcher: 0 }),
  field('material', 'castsShadows', 'Casts Shadows', 'checkbox', MATERIAL_DEFAULTS),
  field('material', 'acceptsShadows', 'Accepts Shadows', 'checkbox', MATERIAL_DEFAULTS),
  field('material', 'acceptsLights', 'Accepts Lights', 'checkbox', MATERIAL_DEFAULTS),
  field('material', 'reflection', 'Metal (%)', 'value', MATERIAL_DEFAULTS, { min: 0, max: 100, step: 0.5 }),
  field('material', 'sharpness', 'Smoothness (%)', 'value', MATERIAL_DEFAULTS, { min: 0, max: 100, step: 0.5 }),
];

export const materialProps = (clip) => clip.model?.primitive ? meshProps(clip) : [
  ...(clip.kind !== 'model' ? [
    ...(clip.kind === 'text' ? [field('extrude', 'letters', 'Letters On Their Own (real 3D)', 'checkbox', EXTRUDE_DEFAULTS)] : []),
    { id: 'ex.depth', label: 'Extrusion Depth', keys: ['ex.depth'], group: '3D' },
    field('extrude', 'bevel', 'Bevel Depth (px)', 'value', EXTRUDE_DEFAULTS, { min: 0, max: 100, step: 0.25 }),
    field('extrude', 'bevelSegments', 'Bevel Segments', 'value', EXTRUDE_DEFAULTS, { min: 1, max: 12, step: 0.05 }),
    field('extrude', 'sideColor', 'Side Colour', 'color', EXTRUDE_DEFAULTS),
    field('extrude', 'bevelColor', 'Bevel Colour', 'color', { bevelColor: clip.extrude?.sideColor || EXTRUDE_DEFAULTS.sideColor }),
    field('extrude', 'backFace', 'Back', 'select', EXTRUDE_DEFAULTS, { options: [['picture', 'The layer'], ['color', 'A colour']] }),
    ...(clip.extrude?.backFace === 'color' ? [field('extrude', 'backColor', 'Back Colour', 'color', EXTRUDE_DEFAULTS)] : []),
  ] : [field('model', 'shadowCatcher', 'Shadow Catcher (ground plane)', 'checkbox', { shadowCatcher: 0 })]),
  field('material', 'castsShadows', 'Casts Shadows', 'checkbox', MATERIAL_DEFAULTS),
  field('material', 'acceptsShadows', 'Accepts Shadows', 'checkbox', MATERIAL_DEFAULTS),
  field('material', 'acceptsLights', 'Accepts Lights', 'checkbox', MATERIAL_DEFAULTS),
  field('material', 'diffuse', 'Diffuse (%)', 'value', MATERIAL_DEFAULTS, { min: 0, max: 100, step: 0.5 }),
  field('material', 'specular', 'Specular Intensity (%)', 'value', MATERIAL_DEFAULTS, { min: 0, max: 100, step: 0.5 }),
  field('material', 'shininess', 'Specular Shininess (%)', 'value', MATERIAL_DEFAULTS, { min: 0, max: 100, step: 0.5 }),
  // with an Environment light
  field('material', 'reflection', 'Reflection Intensity (%)', 'value', MATERIAL_DEFAULTS, { min: 0, max: 100, step: 0.5 }),
  field('material', 'sharpness', 'Reflection Sharpness (%)', 'value', MATERIAL_DEFAULTS, { min: 0, max: 100, step: 0.5 }),
];
export const CORNER_PROPS = [
  { id: 'corner.top', label: 'Corners · Top left, right', keys: ['corner.tl', 'corner.tr'], group: 'Corners' },
  { id: 'corner.bottom', label: 'Corners · Bottom right, left', keys: ['corner.br', 'corner.bl'], group: 'Corners' },
];
export const GLASS_PROPS = [['blur', 'Blur'], ['saturation', 'Saturation'], ['brightness', 'Brightness']].map(([k, label]) => ({ id: `glass.${k}`, label: `Glass · ${label}`, keys: [`glass.${k}`], group: 'Glass' }));
const clonerProps = (clip) => clonerNumbers(clip.cloner.mode).map((k) => {
  const n = CLONER_NUMBERS[k];
  return { id: `clone.${k}`, label: `Cloner · ${n.random ? `Random ${n.label.toLowerCase()}` : n.label}`, keys: [`clone.${k}`], group: 'Cloner', units: { to: (v) => v, from: (d) => Math.max(n.min, Math.min(n.max, d)), step: n.step, suffix: n.suffix === 'px' ? ' px' : n.suffix } };
});
/** A title's text animators: what each selector picks, and the numbers its properties go to. */
const animatorProps = (clip) => (clip.text.animators || []).flatMap((a, i) => {
  const name = a.name || `Animator ${i + 1}`;
  const row = (id, field, label, n) => ({ id: `ta.${id}.${field}`, label: `${name} · ${label}`, keys: [`ta.${id}.${field}`], group: 'Text Animators', units: { to: (v) => v, from: (d) => Math.max(n.min, Math.min(n.max, d)), step: n.step || 0.5, suffix: n.suffix || '' } });
  return [
    ...(a.selectors || []).flatMap((s, j) => Object.entries(SELECTOR_NUMBERS).filter(([, n]) => !n.only || n.only === s.type)
      // a selector's range can start before the text and end after it
      .map(([k, n]) => row(s.id, k, `${a.selectors.length > 1 ? `${j + 1} ` : ''}${n.label}`, { min: -300, max: 300, suffix: '%' }))),
    ...Object.keys(a.props || {}).filter((k) => PROPS[k] && !PROPS[k].color).map((k) => row(a.id, k, PROPS[k].label, PROPS[k])),
  ];
});
const TEXT_ROWS = TEXT_NUMBERS.map(([k, label, min, max, suffix]) => ({ id: `text.${k}`, label, keys: [`text.${k}`], group: 'Text', units: { to: (v) => v, from: (d) => Math.max(min, Math.min(max, d)), step: k === 'lineHeight' ? 0.01 : k === 'weight' ? 5 : 0.5, suffix } }));
export const REMAP = { id: 'remap', label: 'Time Remap', keys: ['remap'] };
// colours and gradients: keyframed like any property, edited with the paint picker
export const paintProp = (key, label) => ({ id: key, label, keys: [key], paint: true });
export const PAINTS = {
  shape: (c) => [paintProp('shape.fill', 'Fill'), ...(c.shape?.strokeWidth > 0 ? [paintProp('shape.stroke', 'Stroke')] : [])],
  text: (c) => [paintProp('text.color', 'Fill Colour'), ...(c.text?.strokeWidth > 0 ? [paintProp('text.strokeColor', 'Stroke Colour')] : []), ...(c.text?.background ? [paintProp('text.bgColor', 'Background')] : [])],
  color: () => [paintProp('fill', 'Colour')],
};
export const SHAPE_SIZE = { id: 'shape.size', label: 'Size', keys: ['shape.w', 'shape.h'] };
// the text itself: keyframes hold their words until the next one, and it can take an expression (data, counters)
export const SOURCE_TEXT = { id: 'text', label: 'Source Text', keys: ['text.content'], sourceText: true, hold: true };
export const TRIM = [
  { id: 'shape.trimStart', label: 'Trim · Start', keys: ['shape.trimStart'], group: 'Trim Paths' },
  { id: 'shape.trimEnd', label: 'Trim · End', keys: ['shape.trimEnd'], group: 'Trim Paths' },
  { id: 'shape.trimOffset', label: 'Trim · Offset', keys: ['shape.trimOffset'], group: 'Trim Paths' },
];
export const SHAPE_GROUPS = new Map(SHAPE_OPERATORS.map((o) => [o.label, o.id]));
export const REPEATER = [
  { id: 'shape.repCopies', label: 'Repeat · Copies', keys: ['shape.repCopies'], group: 'Repeater' },
  { id: 'shape.repOffset', label: 'Repeat · Offset', keys: ['shape.repX', 'shape.repY'], group: 'Repeater' },
  { id: 'shape.repRot', label: 'Repeat · Rotation', keys: ['shape.repRot'], group: 'Repeater' },
  { id: 'shape.repScale', label: 'Repeat · Scale', keys: ['shape.repScale'], group: 'Repeater' },
  { id: 'shape.repOpacity', label: 'Repeat · End opacity', keys: ['shape.repOpacity'], group: 'Repeater' },
];
const op = (group, rows) => rows.map(([key, label, unit]) => ({ id: `shape.${key}`, label: `${group} · ${label}`, keys: [`shape.${key}`], group, unit }));
/** Settings of each shape operator, by its id. */
export const SHAPE_OP_PROPS = {
  trim: TRIM,
  repeat: REPEATER,
  round: op('Round Corners', [['roRadius', 'Radius', 'px']]),
  zigzag: op('Zig Zag', [['zzSize', 'Size', 'px'], ['zzRidges', 'Ridges per side', 'count'], ['zzSmooth', 'Smooth (0 or 1)', 'switch']]),
  pucker: op('Pucker & Bloat', [['puAmount', 'Amount (− pucker, + bloat)', 'pct']]),
  twist: op('Twist', [['twAngle', 'Angle', 'deg']]),
  wiggle: op('Wiggle Paths', [['wiSize', 'Size', 'px'], ['wiDetail', 'Detail', 'num'], ['wiSpeed', 'Wiggles per second', 'num']]),
  offset: op('Offset Paths', [['ofAmount', 'Amount', 'px']]),
  dash: op('Dashes', [['daLength', 'Dash', 'px0'], ['daGap', 'Gap', 'px0'], ['daOffset', 'Offset', 'px']]),
  wave: op('Wave', [['waAmount', 'Amount', 'unit'], ['waLength', 'Wavelength', 'px0'], ['waPhase', 'Phase', 'deg']]),
  taper: op('Taper', [['taStart', 'Start length', 'unit'], ['taEnd', 'End length', 'unit']]),
};
/** A shape's contents: a title row per item, its settings under it. `within`: the groups it is in. */
const itemProps = (clip) => {
  const list = [], within = [];
  walkItems(clip.shape.items, (item, depth) => {
    within.length = depth;
    const at = { item, depth, within: [...within], group: 'Contents' };
    list.push({ ...at, id: `item.${item.id}`, label: itemLabel(item), keys: [], itemHeader: true });
    const row = (k, label, extra) => list.push({ ...at, id: `item.${item.id}.${k}`, label, keys: [`item.${item.id}.${k}`], indent: true, ...extra });
    const pick = (key, label, options) => list.push({ ...at, id: `item.${item.id}.${key}`, label, keys: [], static: true, indent: true, param: { type: 'select', key, label, options } });
    if (item.type === 'path') row('path', 'Path', { path: true });
    if (item.color !== undefined) row('color', 'Colour', { paint: true });
    if (item.type === 'merge') pick('mode', 'Mode', MERGE_MODES);
    if (item.type === 'stroke') {
      pick('cap', 'Ends', STROKE_CAPS);
      pick('join', 'Corners', STROKE_JOINS);
    }
    for (const [k, d] of Object.entries(itemNumbers(item))) {
      const s = d.scale || 1;
      row(k, d.label, { units: { to: (v) => v * s, from: (v) => Math.max(d.min, Math.min(d.max, v / s)), step: d.max - d.min <= 1 && !d.scale ? 0.05 : 0.5, suffix: d.suffix || '' } });
    }
    within[depth] = item.id;
  });
  return list;
};
const OP_UNITS = new Map(Object.values(SHAPE_OP_PROPS).flat().filter((p) => p.unit).map((p) => [p.id, p.unit]));
// text on a path: the settings of the curve it runs along
const pathProp = (key, label, unit) => (path) => {
  const u = typeof unit === 'function' ? unit(path) : unit;
  return { id: `text.${key}`, label: `Path · ${label}`, keys: [`text.${key}`], group: 'Path', units: { to: (v) => v, from: (d) => d, step: 0.5, suffix: u } };
};
export const TEXT_PATH_PROPS = {
  pathBend: pathProp('pathBend', 'Bend', '°'),
  pathRadius: pathProp('pathRadius', 'Radius', ' px'),
  pathOffset: pathProp('pathOffset', 'Offset', (path) => (['wave', 'mask'].includes(path) ? ' px' : '°')),
  pathHeight: pathProp('pathHeight', 'Height', ' px'),
  pathLength: pathProp('pathLength', 'Length', ' px'),
  pathStart: pathProp('pathStart', 'Start Gap', ' px'),
  pathEnd: pathProp('pathEnd', 'End Gap', ' px'),
};
// properties that can be referenced from another expression with the pick whip
export const EXPR_PATHS = { position: 'transform.position', anchor: 'transform.anchorPoint', scale: 'transform.scale', rotation: 'transform.rotation', opacity: 'transform.opacity' };

export function propsFor(clip, media) {
  if (clip.kind === 'camera') return cameraProps(clip);
  if (clip.kind === 'light') return lightProps(clip);
  const list = [];
  if (clip.keyframes?.remap?.length) list.push(REMAP);
  const audio = clip.kind === 'audio';
  // masks come first, as in After Effects
  for (const m of audio ? [] : clip.masks || []) {
    list.push(
      { id: `mask.${m.id}.path`, label: `${m.name} · Path`, keys: [`mask.${m.id}.path`], mask: m, path: true, group: 'Masks' },
      { id: `mask.${m.id}.feather`, label: `${m.name} · Feather`, keys: [`mask.${m.id}.feather`], mask: m, group: 'Masks' },
      { id: `mask.${m.id}.opacity`, label: `${m.name} · Opacity`, keys: [`mask.${m.id}.opacity`], mask: m, group: 'Masks' },
      { id: `mask.${m.id}.expansion`, label: `${m.name} · Expansion`, keys: [`mask.${m.id}.expansion`], mask: m, group: 'Masks' },
    );
  }
  // then effects (Effect Controls), top of the stack first, under one "Effects" group row
  const gfx = (clip.gfx || []).filter((e) => GFX_BY_TYPE[e.type]);
  const basic = audio ? [] : clip.effects || [];
  if (gfx.length + basic.length) list.push({ id: 'fx.group', label: 'Effects', keys: [], groupHeader: true, count: gfx.length + basic.length, group: 'Effects' });
  gfx.forEach((e, n) => {
    const def = GFX_BY_TYPE[e.type];
    list.push({ id: `gfx.${e.id}`, label: shownName(def.name), index: n + 1, keys: [], header: true, effect: e, def, group: 'Effects' });
    for (const p of effectParams(def, e)) {
      const keys = isAnimatable(p) ? paramKeys(p).map((k) => `gfx.${e.id}.${k}`) : [];
      list.push({ id: `gfx.${e.id}.${p.key}`, label: shownName(p.label), keys, param: p, effect: e, def, static: !keys.length, group: 'Effects', indent: true });
    }
    // Puppet pins, each a keyframed point
    if (def.puppet) {
      for (const i of puppetPins(e)) {
        const type = e.params[`type${i}`] || 'position';
        const name = `Pin ${i + 1} (${PIN_TYPES.find(([t]) => t === type)?.[1].split(' (')[0] || type})`;
        const row = (key, label, u, keys) => list.push({ id: `gfx.${e.id}.${key}${i}`, label: `${name} · ${label}`, keys: keys || [`gfx.${e.id}.${key}${i}`], param: { type: 'number', key: `${key}${i}` }, units: u, effect: e, def, group: 'Effects', indent: true, pin: i });
        if (type === 'position' || type === 'advanced') row('p', 'Position', PIN_UNITS.pos, [`gfx.${e.id}.p${i}X`, `gfx.${e.id}.p${i}Y`]);
        if (type === 'advanced' || type === 'bend') {
          row('rot', 'Rotation', PIN_UNITS.rot);
          row('scl', 'Scale', PIN_UNITS.pct);
        }
        if (type === 'starch') row('amt', 'Amount', PIN_UNITS.amt);
        if (type === 'overlap') row('amt', 'In Front', PIN_UNITS.front);
        if (type !== 'position') row('ext', 'Extent', PIN_UNITS.pos);
      }
    }
  });
  // the Basic mode effects (one amount each), after the stack
  for (const e of basic) {
    list.push({ id: `fx.${e.id}`, label: EFFECTS.find((x) => x.type === e.type)?.name || e.type, keys: [`fx.${e.id}`], basicFx: true, group: 'Effects', indent: true });
  }
  if (audio) return [...list, VOLUME];
  if (clip.kind === 'text') list.push(SOURCE_TEXT);
  const three = clip.threeD || clip.kind === 'model';
  list.push(...(three ? TRANSFORM3 : TRANSFORM).map((p) => (p.id === 'scale' && scaleSplit(clip) ? SCALE_XY : p)));
  if (three) list.push(...materialProps(clip));
  // the outline itself: keyframes on it morph the shape
  if (clip.kind === 'shape' && hasItems(clip.shape)) list.push(SHAPE_SIZE, ...itemProps(clip));
  else if (clip.kind === 'shape') list.push(SHAPE_SIZE, { id: 'shape.path', label: 'Path', keys: ['shape.path'], path: true });
  if (clip.corners && canRound(clip)) list.push(...CORNER_PROPS);
  if (hasGlass(clip) && canGlass(clip)) list.push(...GLASS_PROPS);
  if (hasCloner(clip)) list.push(...clonerProps(clip));
  if (clip.kind === 'text') list.push(...TEXT_ROWS, ...(clip.text?.advanced ? animatorProps(clip) : []));
  if (clip.kind === 'text') for (const k of TEXT_PATH_KEYS[clip.text?.path] || []) list.push(TEXT_PATH_PROPS[k](clip.text.path));
  if (PAINTS[clip.kind] && !hasItems(clip.shape)) list.push(...PAINTS[clip.kind](clip));
  if (clip.kind === 'shape') for (const o of SHAPE_OPERATORS) if (clip.shape?.[o.id]) list.push(...SHAPE_OP_PROPS[o.id]);
  for (const c of clip.controls || []) {
    const base = { id: `ctrl.${c.id}`, label: c.name, control: c };
    if (c.type === 'layer') list.push({ ...base, keys: [], static: true, param: { type: 'layer', label: c.name } });
    else if (c.type === 'color') list.push({ ...base, keys: [base.id], paint: true });
    else if (c.type === 'dropdown') list.push({ ...base, keys: [base.id], hold: true });
    else list.push({ id: `ctrl.${c.id}`, label: c.name, keys: c.type === 'point' ? [`ctrl.${c.id}.x`, `ctrl.${c.id}.y`] : [`ctrl.${c.id}`], control: c });
  }
  if (clip.kind === 'video' && media?.hasAudio !== false) list.push(VOLUME);
  return list;
}

const THREE_PATHS = { z: 'transform.zPosition', rx: 'transform.xRotation', ry: 'transform.yRotation' };
const MASK_FIELDS = { path: 'maskPath', feather: 'maskFeather', opacity: 'maskOpacity', expansion: 'maskExpansion' };
const maskRef = (prop) => `mask("${prop.mask.name}").${MASK_FIELDS[prop.id.split('.')[2]]}`;
/** effect("Glow 2")("Radius"): the second of a kind on the layer has its number. */
function effectRef(clip, prop) {
  const same = clip.gfx.filter((e) => e.type === prop.effect.type);
  const n = same.findIndex((e) => e.id === prop.effect.id) + 1;
  return `effect("${prop.def.name}${n > 1 ? ` ${n}` : ''}")("${prop.param.label}")`;
}

/** How another expression refers to this property (pick whip), or null. */
export function exprRef(clip, prop, sameLayer) {
  const path = EXPR_PATHS[prop.id] || THREE_PATHS[prop.id] || (prop.control ? `effect("${prop.control.name}")()` : prop.mask ? maskRef(prop) : prop.effect && prop.param && !prop.pin ? effectRef(clip, prop) : prop.id === 'shape.path' ? 'path' : null);
  if (!path) return null;
  return sameLayer ? path : `thisComp.layer("${clip.name || clip.kind}").${path}`;
}

/** How a stored value shows in the timeline (After Effects units: pixels, %, degrees) and back. */
// Puppet pin values: positions and extents as a share of the layer, the rest as AE shows them
export const PIN_UNITS = {
  pos: { to: (v) => v * 100, from: (d) => d / 100, step: 0.1, suffix: '%' },
  rot: { to: (v) => v, from: (d) => d, step: 0.5, suffix: '°' },
  pct: { to: (v) => v * 100, from: (d) => Math.max(0.01, d / 100), step: 0.5, suffix: '%' },
  amt: { to: (v) => v, from: (d) => Math.max(0, Math.min(100, d)), step: 0.5, suffix: '%' },
  front: { to: (v) => v, from: (d) => Math.max(-100, Math.min(100, d)), step: 0.5, suffix: '%' },
};

export function units(key, frame, prop) {
  if (prop?.units) return prop.units;
  const { W, H, rx, ry, fps = 30 } = frame;
  const raw = (step, suffix, lo = -Infinity, hi = Infinity) => ({ to: (v) => v, from: (d) => Math.max(lo, Math.min(hi, d)), step, suffix });
  if (key === 'remap') return raw(1 / fps, 's', 0);
  if (key.startsWith('corner.')) return raw(0.5, ' px', 0);
  if (key.startsWith('glass.')) return key === 'glass.blur' ? raw(0.5, ' px', 0) : raw(0.5, '', -100, 100);
  if (key === 'shape.w' || key === 'shape.h') return raw(1, ' px', 0);
  if (key === 'cam.stereoDepth') return raw(0.05, '%', -20, 20);
  if (key === 'mesh.tube') return raw(0.5, '%', 1, 100);
  if (key.startsWith('mesh.')) return raw(1, ' px', 0);
  if (key === 'z' || key === 'ex.depth' || key.startsWith('cam.poi') || key === 'cam.zoom' || key === 'cam.focus' || key === 'cam.aperture') return raw(1, '', key === 'cam.zoom' || key === 'cam.focus' || key === 'ex.depth' || key === 'cam.aperture' ? 0 : -Infinity);
  if (key === 'rx' || key === 'ry' || key === 'light.cone') return raw(0.5, '°', key === 'light.cone' ? 1 : -Infinity, key === 'light.cone' ? 179 : Infinity);
  if (key === 'cam.blur' || key === 'light.intensity' || key === 'light.feather') return raw(0.5, '%', 0, key === 'light.feather' ? 100 : Infinity);
  if (key.startsWith('gfx.') && prop?.param) {
    const p = prop.param;
    const suffix = p.type === 'angle' ? '°' : p.type === 'percent' ? '%' : p.type === 'point' ? ' px' : '';
    return raw(p.step ?? (p.type === 'point' ? 1 : 0.1), suffix, p.min ?? -Infinity, p.max ?? Infinity);
  }
  if (key.startsWith('mask.')) {
    if (key.endsWith('.opacity')) return { to: (v) => v * 100, from: (d) => Math.max(0, Math.min(1, d / 100)), step: 0.5, suffix: '%' };
    return raw(0.5, ' px', key.endsWith('.feather') ? 0 : -Infinity);
  }
  if (key.startsWith('ctrl.')) {
    const type = prop?.control?.type;
    if (type === 'angle') return raw(0.5, '°');
    if (type === 'checkbox') return raw(0.05, '', 0, 1);
    return raw(type === 'point' ? 1 : 0.1);
  }
  switch (OP_UNITS.get(key)) {
    case 'px': return raw(0.5, ' px');
    case 'px0': return raw(0.5, ' px', 0);
    case 'deg': return raw(0.5, '°');
    case 'num': return raw(0.05, '', 0, 50);
    case 'count': return { to: (v) => Math.round(v), from: (d) => Math.max(1, Math.min(60, d)), step: 0.05 };
    case 'switch': return raw(0.05, '', 0, 1);
    case 'pct': return { to: (v) => v * 100, from: (d) => Math.max(-2, Math.min(2, d / 100)), step: 0.5, suffix: '%' };
    case 'unit': return { to: (v) => v * 100, from: (d) => Math.max(0, Math.min(1, d / 100)), step: 0.5, suffix: '%' };
    default:
  }
  if (key === 'shape.repCopies') return { to: (v) => Math.round(v), from: (d) => Math.max(1, Math.min(100, d)), step: 0.05 };
  if (key === 'shape.repX' || key === 'shape.repY') return raw(1, ' px');
  if (key === 'shape.repRot') return raw(0.5, '°');
  if (key === 'shape.trimStart' || key === 'shape.trimEnd') return { to: (v) => v * 100, from: (d) => Math.max(0, Math.min(1, d / 100)), step: 0.25, suffix: '%' };
  if (key === 'shape.trimOffset' || key === 'shape.repScale') return { to: (v) => v * 100, from: (d) => d / 100, step: 0.25, suffix: '%' };
  if (key === 'shape.repOpacity') return { to: (v) => v * 100, from: (d) => Math.max(0, Math.min(1, d / 100)), step: 0.5, suffix: '%' };
  if (key === 'x') return { to: (v) => rx + v * W, from: (d) => (d - rx) / W, step: 1 };
  if (key === 'y') return { to: (v) => ry + v * H, from: (d) => (d - ry) / H, step: 1 };
  if (key === 'ax') return { to: (v) => v * W, from: (d) => d / W, step: 1 };
  if (key === 'ay') return { to: (v) => v * H, from: (d) => d / H, step: 1 };
  if (key === 'rotation') return { to: (v) => v, from: (d) => d, step: 0.5, suffix: '°' };
  const clamp = key === 'opacity' ? [0, 1] : key === 'volume' ? [0, 2] : key.startsWith('fx.') ? [0, 1.5] : [-100, 100];
  return { to: (v) => v * 100, from: (d) => Math.max(clamp[0], Math.min(clamp[1], d / 100)), step: 0.5, suffix: '%' };
}

/** A value you drag left / right to change (Shift: faster, Ctrl: finer), or click to type. */
export function Scrub({ value, units: u, onChange, disabled, expr, label }) {
  const [editing, setEditing] = useState(false);
  const shown = u.to(value);
  const text = `${Math.round(shown * 10) / 10}${u.suffix || ''}`;
  if (editing) {
    const done = (el, ok) => {
      setEditing(false);
      const n = parseFloat(el.value);
      if (ok && Number.isFinite(n)) onChange(u.from(n), 'commit');
    };
    return (
      <input
        autoFocus
        className="ae-num-input"
        defaultValue={Math.round(shown * 100) / 100}
        onFocus={(e) => e.target.select()}
        onBlur={(e) => done(e.target, true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') done(e.currentTarget, false);
        }}
      />
    );
  }
  return (
    <span
      className={`ae-num ${expr ? 'expr' : disabled ? 'disabled' : ''}`}
      title={expr ? 'Set by an expression' : label}
      onPointerDown={(e) => {
        if (e.button !== 0 || disabled) return;
        e.preventDefault();
        const x0 = e.clientX;
        let moved = false;
        const move = (ev) => {
          const dx = ev.clientX - x0;
          if (!moved && Math.abs(dx) < 3) return;
          const k = ev.shiftKey ? 10 : ev.ctrlKey || ev.metaKey ? 0.1 : 1;
          onChange(u.from(shown + dx * u.step * k), moved ? 'live' : 'start');
          moved = true;
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          if (!moved) setEditing(true);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }}
    >
      {text}
    </span>
  );
}
