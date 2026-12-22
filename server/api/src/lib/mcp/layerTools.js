// Advanced mode for an AI assistant: layers (solids, nulls, adjustment layers, cameras, lights),
// parenting, track mattes, 3D, masks, expressions, After Effects style effects, and keyframes on any of it.
// The rules are the editor's own (@framity/shared/studio/layers), so a layer made here behaves
// like one made by hand.
import vm from 'node:vm';
import { badRequest, notFound } from '../errors.js';
import { ANIMATABLE, CORNERS, GLASS_DEFAULTS, SHAPE_OPS, canGlass, canRound, frameSize, makeClip, hasGlass, projectDuration, setBaseValue, shapeOperatorOf, SHAPE_OPERATORS, TEXT_NUMBERS, TEXT_PATH, valueAt } from '@framity/shared/studio/model';
import { BLEND_MODES, SHAPES } from '@framity/shared/studio/catalog';
import { LAYER_EFFECTS } from '@framity/shared/studio/layerCatalog';
import { MATTE_MODES, addMask, maskShape, removeMask, setExpression, setMatte, setParent, setShapeOp, oneColour, threeDefaults } from '@framity/shared/studio/layers';
import { straightPath } from '@framity/shared/studio/motionPath';
import { EXPRESSION_PRESETS, checkExpression, exprError, exprProp, restoreExprScope, setExprScope } from '@framity/shared/studio/expressions';
import { setSwitch, switchOn } from '@framity/shared/studio/visibility';
import { makesCycle } from '@framity/shared/studio/layerMath';
import { intoBox, parsePath } from '@framity/shared/studio/svg';
import { BASE, CLIP_CHANGES, EASE_HELP, P, PAINT, applyClipChanges, brief, clipOf, color, easeArg, easeOf, editableClip, num, obj, oneOf, paint, paintArg, placeLayer, round, soloNote, str } from './helpers.js';
import { keyTools } from './keyTools.js';
import { anyOf } from './schema.js';
import { LOOK_ARGS, applyLook } from './look.js';
import { describeCloner } from './cloneTools.js';
import { contentSize } from './safeArea.js';
import { CLONER_NUMBERS, hasCloner } from '@framity/shared/studio/cloner';
import { animatorField } from '@framity/shared/studio/textAnimator';
import { MOTION_TOOLS, mapCatalog, motionCatalog, motionInfo } from './motionTools.js';
import { SHAPE_TOOLS, readSvg } from './shapeTools.js';
import { MOVE_TOOLS, wordStyles } from './moveTools.js';
import { outlineOf } from '@framity/shared/studio/morph';

// ---- effects --------------------------------------------------------------------------------

const FX = new Map(LAYER_EFFECTS.map((d) => [d.type, d]));
const MAX_EFFECTS = 40;
const NEEDS_GPU = 'Drawn only where the browser has WebGPU (desktop Chrome, Edge, Safari). Elsewhere, and in pictures and previews made while the editor is closed, the layer may show without it';
const animatable = (p) => ['number', 'angle', 'percent', 'point'].includes(p.type);

/** Where a point setting starts: its place on a 1920 x 1080 frame, moved to this project's. */
const pointDefault = (p, size) => [Math.round((p.def[0] * size.width) / 1920), Math.round((p.def[1] * size.height) / 1080)];

function effectInfo(type) {
  const d = FX.get(type);
  if (!d) throw badRequest(`Unknown layer effect "${String(type).slice(0, 40)}". list_catalog kind "layer_effects" has them`);
  const types = { point: '[x, y] in project pixels', checkbox: 'true / false', select: 'one of options', layer: 'a clip id', angle: 'degrees', percent: '0..100' };
  return {
    type: d.type, name: d.name, group: d.group, ...(d.needsWebGPU ? { needs_webgpu: NEEDS_GPU } : {}),
    settings: Object.fromEntries(d.params.map((p) => [p.key, {
      about: p.label, type: types[p.type] || p.type,
      ...(p.min !== undefined ? { min: p.min, max: p.max } : {}), ...(p.options ? { options: p.options.map(([, name]) => name) } : {}), default: p.def,
      ...(animatable(p) ? { animate_as: p.type === 'point' ? [`gfx.<effect_id>.${p.key}X`, `gfx.<effect_id>.${p.key}Y`] : `gfx.<effect_id>.${p.key}` } : {}),
    }])),
  };
}

function curveSetting(v, p, what) {
  const points = (list) => {
    if (!Array.isArray(list) || list.length < 2 || list.length > 32) throw badRequest(`${what}: each curve needs 2 to 32 [x, y] points from 0 to 1`);
    return list.map((q) => [num(q?.[0], what, { min: 0, max: 1 }), num(q?.[1], what, { min: 0, max: 1 })]).sort((a, b) => a[0] - b[0]);
  };
  const given = Array.isArray(v) ? { m: v } : v || {};
  return { ...structuredClone(p.def), ...Object.fromEntries(Object.entries(given).map(([ch, list]) => [oneOf(ch, ['m', 'r', 'g', 'b'], `${what} channel`), points(list)])) };
}

function effectSettings(doc, clip, d, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw badRequest('settings must be an object');
  const out = {};
  for (const [key, v] of Object.entries(input)) {
    const p = d.params.find((x) => x.key === key);
    if (!p) throw badRequest(`${d.name} has no setting "${key.slice(0, 40)}". It has: ${d.params.map((x) => x.key).join(', ')}`);
    const what = `${d.type}.${key}`;
    switch (p.type) {
      case 'point':
        if (!Array.isArray(v) || v.length !== 2) throw badRequest(`${what} must be [x, y] in project pixels`);
        out[`${key}X`] = num(v[0], what);
        out[`${key}Y`] = num(v[1], what);
        break;
      case 'color': out[key] = color(v, what); break;
      case 'checkbox': out[key] = v === true || v === 1 || v === 'true' ? 1 : 0; break;
      case 'select': {
        const hit = p.options.find(([val, name]) => val === v || name.toLowerCase() === String(v).toLowerCase());
        if (!hit) throw badRequest(`${what} must be one of: ${p.options.map(([, name]) => name).join(', ')}`);
        out[key] = hit[0];
        break;
      }
      case 'gradient':
        out[key] = paint(v, what);
        if (typeof out[key] === 'string') throw badRequest(`${what} must be a gradient: { type, angle, stops: [{ pos, color }] }`);
        break;
      case 'layer':
        if (v !== null && clipOf(doc, v).id === clip.id) throw badRequest(`${what} must be another clip`);
        out[key] = v;
        break;
      case 'curve': out[key] = curveSetting(v, p, what); break;
      default: out[key] = num(v, what, { min: p.min, max: p.max });
    }
  }
  return out;
}

const effectOf = (clip, id) => clip.gfx?.find((e) => e.id === id);

/** Drop everything animated on a thing that is going away (`gfx.<id>.`, `mask.<id>.`). */
function dropKeys(clip, prefix) {
  for (const k of Object.keys(clip.keyframes || {})) if (k.startsWith(prefix)) delete clip.keyframes[k];
  for (const k of Object.keys(clip.expr || {})) if (k.startsWith(prefix)) setExpression({ clips: [clip] }, clip.id, k, null);
}

/** Remove an effect added with add_layer_effect. False when the clip has no such effect. */
export function dropLayerEffect(clip, id) {
  if (!effectOf(clip, id)) return false;
  clip.gfx = clip.gfx.filter((e) => e.id !== id);
  dropKeys(clip, `gfx.${id}.`);
  return true;
}

// ---- properties that can be animated ----------------------------------------------------------

const BASIC = ANIMATABLE.map((p) => p.key);
const CAMERA_KEYS = ['cam.zoom', 'cam.poiX', 'cam.poiY', 'cam.poiZ', 'cam.focus', 'cam.aperture', 'cam.blur'];
const LIGHT_KEYS = ['light.intensity', 'light.cone', 'light.feather', 'cam.poiX', 'cam.poiY', 'cam.poiZ'];
const MASK_KEYS = ['path', 'feather', 'opacity', 'expansion'];
const TEXT_PAINTS = ['text.color', 'text.strokeColor', 'text.bgColor'];
const TEXT_PATH_KEYS = Object.keys(TEXT_PATH).map((k) => `text.${k}`);
const ANIMATION_HELP = {
  any_clip: BASIC,
  shapes: ['shape.path (the outline, as SVG path data; morph_shape is easier)', 'shape.w', 'shape.h', 'shape.fill', 'shape.stroke', ...Object.keys(SHAPE_OPS).map((k) => `shape.${k}`)],
  text: [...TEXT_PAINTS, ...TEXT_NUMBERS.map(([k]) => `text.${k}`), ...TEXT_PATH_KEYS],
  text_animators: ['ta.<selector_id>.start, end, offset, amount (%)', 'ta.<animator_id>.<prop> (a prop the animator has; not color). Ids: text_animators in get_project'],
  cloner: Object.keys(CLONER_NUMBERS).map((k) => `clone.${k} (needs set_cloner)`),
  solids: ['fill'],
  effects: ['fx.<effect_id> (intensity, from add_effect)', 'gfx.<effect_id>.<setting> (from add_layer_effect)'],
  masks: MASK_KEYS.map((k) => `mask.<mask_id>.${k}`),
  cameras: CAMERA_KEYS,
  lights: LIGHT_KEYS,
  corners: CORNERS.map((k) => `corner.${k} (px; pictures, solids and rectangles)`),
  glass: Object.keys(GLASS_DEFAULTS).map((k) => `glass.${k} (needs glass on: set_layer glass)`),
  layers_3d: ['z', 'rx', 'ry', 'ex.depth'],
  time: ['remap (time remapping of video, audio, GIF and composition clips: value = the second of the source shown at that moment)'],
  controls: ['ctrl.<control_id> (sliders on a layer, see `controls` in get_project)'],
};

/** What kind of value a property takes on this clip: 'number', 'paint', 'path' (a mask) or 'outline' (a shape). Refuses what it does not have. */
function propertyType(clip, key) {
  const no = (why) => badRequest(`${why}. list_catalog kind "animation" lists what can be animated`);
  if (typeof key !== 'string' || key.length > 80) throw no('property must be a name like "opacity"');
  if (BASIC.includes(key)) return 'number';
  const [group, id, field] = key.split('.');
  if (group === 'shape') {
    if (clip.kind !== 'shape') throw no(`${key} is for shapes and this is a ${clip.kind} clip`);
    if (['shape.fill', 'shape.stroke'].includes(key)) return 'paint';
    if (key === 'shape.path') return 'outline';
    if (['shape.w', 'shape.h'].includes(key) || (field === undefined && Object.hasOwn(SHAPE_OPS, id))) return 'number';
  } else if (TEXT_PAINTS.includes(key)) {
    if (clip.kind !== 'text') throw no(`${key} is for text and this is a ${clip.kind} clip`);
    return 'paint';
  } else if (TEXT_PATH_KEYS.includes(key)) {
    if (clip.kind !== 'text') throw no(`${key} is for text and this is a ${clip.kind} clip`);
    if (!clip.text?.path || clip.text.path === 'none') throw no('This text is straight: set text.path with update_clip first');
    return 'number';
  } else if (group === 'text' && field === undefined && TEXT_NUMBERS.some(([k]) => k === id)) {
    if (clip.kind !== 'text') throw no(`${key} is for text and this is a ${clip.kind} clip`);
    return 'number';
  } else if (group === 'ta') {
    if (clip.kind !== 'text' || !clip.text?.advanced) throw no('This clip has no text animators: set_text_animator first');
    const at = animatorField(clip, key);
    if (at && at.field in at.of) return 'number';
    throw no('Text animator keys are ta.<selector_id>.start, end, offset or amount, and ta.<animator_id>.<a prop it has>');
  } else if (group === 'clone') {
    if (!hasCloner(clip)) throw no('This clip has no cloner: set_cloner first');
    if (Object.hasOwn(CLONER_NUMBERS, id) && field === undefined) return 'number';
  } else if (key === 'fill') {
    if (clip.kind !== 'color') throw no('fill is for solids');
    return 'paint';
  } else if (group === 'fx') {
    if (clip.effects?.some((e) => e.id === id) && field === undefined) return 'number';
    throw no(`This clip has no effect "${id}"`);
  } else if (group === 'gfx') {
    const e = effectOf(clip, id);
    if (!e) throw no(`This clip has no layer effect "${id}"`);
    const keys = FX.get(e.type)?.params.filter(animatable).flatMap((p) => (p.type === 'point' ? [`${p.key}X`, `${p.key}Y`] : [p.key])) || [];
    if (!keys.includes(field)) throw no(`${e.type} can animate: ${keys.join(', ') || 'nothing'}`);
    return 'number';
  } else if (key === 'remap') {
    if (!['video', 'audio', 'gif', 'compound'].includes(clip.kind)) throw no('remap is for video, audio, GIF and composition clips');
    return 'number';
  } else if (group === 'ctrl') {
    const ctl = clip.controls?.find((c) => c.id === id);
    if (!ctl) throw no(`This clip has no control "${id}"`);
    if (ctl.type === 'point' ? ['x', 'y'].includes(field) : field === undefined) return 'number';
  } else if (group === 'corner') {
    if (!canRound(clip)) throw no(`This ${clip.kind} clip has no corners to round`);
    if (CORNERS.includes(id) && field === undefined) {
      // a rounded rectangle has its own look until its corners are set: keep the other three
      if (!clip.corners) throw no('This clip has no rounded corners: set corner_radius first (0 for square)');
      return 'number';
    }
  } else if (group === 'glass') {
    if (!canGlass(clip) || !hasGlass(clip)) throw no('This clip has no glass: set_layer glass first');
    if (Object.hasOwn(GLASS_DEFAULTS, id) && field === undefined) return 'number';
  } else if (group === 'mask') {
    if (!clip.masks?.some((m) => m.id === id)) throw no(`This clip has no mask "${id}"`);
    if (MASK_KEYS.includes(field)) return field === 'path' ? 'path' : 'number';
  } else if (clip.kind === 'camera' && CAMERA_KEYS.includes(key)) return 'number';
  else if (clip.kind === 'light' && LIGHT_KEYS.includes(key)) return 'number';
  else if (key === 'ex.depth') {
    if (!clip.threeD) throw no('ex.depth needs a 3D layer: set_layer three_d true first');
    return 'number';
  }
  throw no(`"${key.slice(0, 60)}" can't be animated on this ${clip.kind} clip`);
}

/** Path data in the layer's own box (0,0 top left .. 1,1 bottom right unless view is given). */
function pathInBox(contours, view) {
  let box = { x: 0, y: 0, w: 1, h: 1 };
  if (view !== undefined) {
    const v = String(view).trim().split(/[\s,]+/).map(Number);
    if (v.length !== 4 || v.some((x) => !Number.isFinite(x)) || !(v[2] > 0) || !(v[3] > 0)) throw badRequest('view_box must be "x y width height"');
    box = { x: v[0], y: v[1], w: v[2], h: v[3] };
  }
  return intoBox(contours, box);
}
/** One outline for a mask. */
function maskPath(d, view) {
  const contours = readSvg(() => parsePath(str(d, 'mask path', 50_000)));
  if (contours.length > 1) throw badRequest('One mask is one outline: add a second mask (mode "subtract" for a hole)');
  if (contours[0].points.length < 3) throw badRequest('A mask outline needs at least 3 points');
  return pathInBox(contours, view)[0].points;
}
/** What shape.path is at a keyframe: one or more outlines (an inner one is a hole). */
const shapeOutline = (d, view) => outlineOf({ type: 'contours', rule: 'evenodd', contours: pathInBox(readSvg(() => parsePath(str(d, 'shape path', 50_000))), view) });

// ---- expressions ------------------------------------------------------------------------------

const EXPR_ALIASES = { 'transform.position': 'position', 'transform.scale': 'scale', 'transform.rotation': 'rotation', 'transform.opacity': 'opacity', 'transform.anchorPoint': 'anchor', anchorPoint: 'anchor', 'text.content': 'text' };

function expressionProperty(clip, v) {
  const prop = exprProp(Object.hasOwn(EXPR_ALIASES, v) ? EXPR_ALIASES[v] : v);
  if (prop === 'position' || prop === 'anchor') return prop;
  if (prop === 'text' && clip.kind !== 'text') throw badRequest('Only text clips have a text expression');
  if (prop === 'shape.size' && clip.kind !== 'shape') throw badRequest('Only shapes have a size expression');
  if (prop === 'text' || prop === 'shape.size') return prop;
  if (propertyType(clip, prop) !== 'number') throw badRequest(`${prop} can't have an expression`);
  return prop;
}

/**
 * Run `fn` for at most 200 ms (or `timeout`). Expressions have no loops, but one written to blow up (doubling a
 * list again and again) must not hold up the server.
 */
function quickly(fn, timeout = 200) {
  try {
    return vm.runInNewContext('fn()', { fn }, { timeout });
  } catch (err) {
    if (err?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw badRequest('That expression takes too long to work out');
    throw err;
  }
}

/** The controls (hooks) expressions can read inside the composition an edit works in, at their defaults. */
function exprScope(doc, a) {
  const { width: W, height: H } = frameSize(doc.settings);
  // inside a composition, hook("Name") reads a use's value: try it with the composition's own
  // controls at their defaults (a use may set others, or a composition around this one has them)
  const holder = a.comp_id ? doc.comps?.find((e) => e.id === a.comp_id)?.nested : null;
  const controls = new Map((holder?.essentials || []).filter((e) => e.type === 'control').map((e) => [e.label.toLowerCase(), e.control?.default]));
  const hook = holder ? (name) => controls.get(String(name).toLowerCase()) : null;
  return { holder, controls, enter: () => setExprScope({ clips: doc.clips, tracks: doc.tracks, W, H, fps: doc.settings.fps, data: doc.dataSources, markers: a.comp_id ? [] : doc.markers || [], measure: (c, lt) => contentSize(doc, c, W, H, lt), hook, hookKey: holder ? `try:${a.comp_id}` : null }) };
}

/** Run `fn` with the expressions of this timeline working, and refuse when the one on `prop` has a mistake. */
function withExpressions(doc, clip, a, prop, fn) {
  const was = exprScope(doc, a).enter();
  try {
    quickly(() => {
      valueAt(clip, { position: 'x', anchor: 'ax', 'shape.size': 'shape.w' }[prop] || prop, clip.duration / 2);
      const bad = exprError(clip.id, prop);
      if (bad) throw badRequest(`The expression has a mistake on line ${bad.line}: ${bad.message}`);
      fn();
    }, 3000);
  } finally {
    restoreExprScope(was);
  }
}

/** The property's value along the clip with its new expression, or the mistake in it. */
function tryExpression(doc, clip, prop, a = {}) {
  const { holder, controls, enter } = exprScope(doc, a);
  const was = enter();
  let unknownHook = null;
  try {
    const keys = { position: ['x', 'y'], anchor: ['ax', 'ay'], 'shape.size': ['shape.w', 'shape.h'] }[prop] || [prop];
    const values = quickly(() => [0, clip.duration / 2, clip.duration * 0.98].map((t) => {
      const values = keys.map((k) => valueAt(clip, k, t));
      const bad = exprError(clip.id, prop);
      // a hook this composition doesn't have may come from a use or an outer composition: not a mistake here
      if (bad && holder && /^No hook named/.test(bad.message)) unknownHook = bad.message;
      else if (bad) throw badRequest(`The expression has a mistake on line ${bad.line}: ${bad.message}`);
      return { time: round(t), value: values.length > 1 ? values.map(round) : round(values[0]) };
    }));
    return unknownHook
      ? { note: `${unknownHook} inside this composition: it works where a composition around it has that control (add_hook type control). Until then the property keeps its own value.` }
      : { values, ...(controls.size ? { hooks_tried_with: 'the controls\' default values' } : {}) };
  } finally {
    restoreExprScope(was);
  }
}

// ---- layer settings ----------------------------------------------------------------------------

/** Settings of one group (camera, light, material…), checked and merged into the clip. */
function setGroup(clip, field, input, spec) {
  if (!input || typeof input !== 'object') throw badRequest(`${field} must be an object`);
  const out = { ...(clip[field] || {}) };
  for (const [k, v] of Object.entries(input)) {
    if (!Object.hasOwn(spec, k)) throw badRequest(`Unknown setting "${k.slice(0, 40)}". Use: ${Object.keys(spec).join(', ')}`);
    Object.assign(out, spec[k](v));
  }
  clip[field] = out;
}
const n = (key, min, max) => (v) => ({ [key]: num(v, key, { min, max }) });
const yes = (key) => (v) => ({ [key]: v ? 1 : 0 });
const lookAt = (v) => {
  if (!Array.isArray(v) || v.length < 2) throw badRequest('look_at must be [x, y, z] in project pixels');
  return { poiX: num(v[0], 'look_at x'), poiY: num(v[1], 'look_at y'), poiZ: num(v[2] ?? 0, 'look_at z') };
};
const LIGHT_KINDS = ['point', 'spot', 'parallel', 'ambient', 'environment'];
const CAMERA = { zoom: n('zoom', 1, 100000), look_at: lookAt, two_node: yes('twoNode'), dof: yes('dof'), dof_mode: (v) => ({ dofMode: oneOf(v, ['layers', 'lens'], 'dof_mode') }), focus: n('focus', 0, 100000), aperture: n('aperture', 0, 1000), blur: n('blur', 0, 1000) };
const LIGHT = {
  type: (v) => ({ type: oneOf(v, LIGHT_KINDS, 'light type') }), color: (v) => ({ color: color(v, 'light color') }), intensity: n('intensity', 0, 1000),
  cone: n('cone', 1, 180), feather: n('feather', 0, 100), shadows: yes('shadows'), darkness: n('darkness', 0, 100), diffusion: n('diffusion', 0, 200),
  source: (v) => {
    if (v !== null && typeof v !== 'string') throw badRequest('source must be the clip id of the panorama layer, or null');
    return { source: v };
  },
  env_rotation: n('envRotation', -360, 360), env_background: yes('envBackground'), ao: n('ao', 0, 100),
};
const MATERIAL = {
  casts_shadows: yes('castsShadows'), accepts_shadows: yes('acceptsShadows'), accepts_lights: yes('acceptsLights'), ambient: n('ambient', 0, 100),
  diffuse: n('diffuse', 0, 100), specular: n('specular', 0, 100), shininess: n('shininess', 0, 100), metal: n('metal', 0, 100),
  reflection: n('reflection', 0, 100), sharpness: n('sharpness', 0, 100),
};
const EXTRUDE = {
  depth: n('depth', 0, 2000), bevel: n('bevel', 0, 100), bevel_segments: n('bevelSegments', 1, 12), side_color: (v) => ({ sideColor: color(v, 'side_color') }),
  bevel_color: (v) => ({ bevelColor: v == null ? '' : color(v, 'bevel_color') }),
  back_color: (v) => (v == null ? { backFace: 'picture' } : { backFace: 'color', backColor: color(v, 'back_color') }),
};

const NEEDS_3D = 'This only shows on a 3D layer: also give three_d true';

function applyLayer(doc, clip, a) {
  if (clip.kind === 'audio') throw badRequest('Audio clips have no layer settings');
  if (a.name !== undefined || a.transform) applyClipChanges(doc, clip, { name: a.name, transform: a.transform });
  if (a.three_d !== undefined) {
    if (a.three_d && ['adjustment', 'camera', 'light'].includes(clip.kind)) throw badRequest(`A ${clip.kind} can't be a 3D layer`);
    clip.threeD = !!a.three_d;
  }
  if (a.position_3d) {
    if (!clip.threeD && !['camera', 'light'].includes(clip.kind)) throw badRequest(NEEDS_3D);
    for (const [k, v] of Object.entries(a.position_3d)) clip.transform[oneOf(k, ['z', 'rx', 'ry'], '3D setting')] = num(v, k, { min: -100000, max: 100000 });
  }
  if (a.anchor) {
    for (const [k, v] of Object.entries(a.anchor)) clip.transform[oneOf(k, ['x', 'y'], 'anchor setting') === 'x' ? 'ax' : 'ay'] = num(v, 'anchor', { min: -5, max: 5 });
  }
  if (a.extrude) {
    if (!clip.threeD) throw badRequest(NEEDS_3D);
    setGroup(clip, 'extrude', a.extrude, EXTRUDE);
  }
  if (a.material) setGroup(clip, 'material', a.material, MATERIAL);
  if (a.camera) {
    if (clip.kind !== 'camera') throw badRequest('camera settings are for camera layers');
    setGroup(clip, 'cam', a.camera, CAMERA);
  }
  if (a.light) {
    if (clip.kind !== 'light') throw badRequest('light settings are for light layers');
    const { look_at: target, ...rest } = a.light;
    setGroup(clip, 'light', rest, LIGHT);
    if (target !== undefined) setGroup(clip, 'cam', { look_at: target }, { look_at: lookAt });
  }
  if (a.fill !== undefined) {
    if (clip.kind !== 'color') throw badRequest('fill is for solids. Use update_shape for shapes and update_clip for text');
    clip.fill = paint(a.fill, 'fill');
  }
  applyLook(clip, a);
  if (a.blend !== undefined) clip.blend = oneOf(a.blend, BLEND_MODES.map(([id]) => id), 'blend mode');
  // a switch that comes from the track is turned off there, and handed to the others on it
  if (a.hidden !== undefined) setSwitch(doc, [clip.id], 'hidden', !!a.hidden);
  if (a.solo !== undefined) setSwitch(doc, [clip.id], 'solo', !!a.solo);
  if (a.preserve_transparency !== undefined) clip.preserve = !!a.preserve_transparency;
  if (a.auto_orient !== undefined) clip.orient = !!a.auto_orient;
  if (a.motion_blur !== undefined) {
    clip.motionBlur = !!a.motion_blur;
    // the project's switch has to be on too
    if (clip.motionBlur) doc.settings.motionBlur = true;
  }
  if (a.parent !== undefined) {
    if (a.parent !== null) {
      const p = clipOf(doc, a.parent);
      if (p.kind === 'audio') throw badRequest('An audio clip can\'t be a parent');
      if (p.id === clip.id || makesCycle(doc.clips, clip.id, p.id)) throw badRequest('That parent would make a loop');
    }
    const { width, height } = frameSize(doc.settings);
    setParent(doc, clip.id, a.parent, clip.start, width, height);
  }
  if (a.matte === null) setMatte(doc, clip.id, null);
  else if (a.matte !== undefined) {
    const src = clipOf(doc, a.matte.clip_id);
    if (src.id === clip.id) throw badRequest('A layer can\'t be its own matte');
    if (['adjustment', 'camera', 'light', 'null', 'audio'].includes(src.kind)) throw badRequest(`A ${src.kind} clip has no picture to use as a matte`);
    setMatte(doc, clip.id, src.id, oneOf(a.matte.mode || 'alpha', MATTE_MODES.map(([id]) => id), 'matte mode'));
  }
}

const LAYER_ARGS = {
  name: { type: 'string' },
  transform: CLIP_CHANGES.transform,
  parent: { type: ['string', 'null'], description: 'Clip id this layer follows (position, scale, rotation), or null. It does not jump when linked' },
  matte: { type: ['object', 'null'], description: 'Track matte: show this layer only where another one is. { clip_id, mode: alpha | alphaInv | luma | lumaInv }. The other layer is hidden. E.g. video inside text: the video with a text clip as its matte', properties: { clip_id: { type: 'string' }, mode: { type: 'string', enum: MATTE_MODES.map(([id]) => id) } } },
  blend: { type: 'string', enum: BLEND_MODES.map(([id]) => id) },
  ...LOOK_ARGS,
  three_d: { type: 'boolean', description: '3D layer: can turn in space, and cameras and lights see it' },
  position_3d: { type: 'object', description: 'z in project pixels (positive = further away), rx / ry rotation in degrees', properties: { z: { type: 'number' }, rx: { type: 'number' }, ry: { type: 'number' } } },
  anchor: { type: 'object', description: 'Point the layer turns and scales around, as an offset from its centre in fractions of the frame', properties: { x: { type: 'number' }, y: { type: 'number' } } },
  extrude: { type: 'object', description: 'Thickness of a 3D layer (3D text): depth, bevel (px), bevel_segments, side_color, bevel_color (null = side color), back_color (null = the layer\'s picture on the back too)' },
  material: { type: 'object', description: `How light falls on a 3D layer: ${Object.keys(MATERIAL).join(', ')}. reflection / sharpness: how it mirrors an environment light` },
  camera: { type: 'object', description: 'Cameras: zoom (px, larger = closer), look_at [x, y, z] in project pixels, two_node, dof, dof_mode (layers: blur each layer by its distance | lens: blur the rendered scene by depth, models and extrusions included; WebGPU only, layers elsewhere), focus, aperture, blur. Move it with transform x / y and position_3d.z' },
  light: { type: 'object', description: `Lights: ${Object.keys(LIGHT).join(', ')}, look_at (spot, parallel). type: ${LIGHT_KINDS.join(' | ')}. environment: lights the scene from a panorama layer (source = its clip id; hide that layer), env_rotation (degrees), env_background. ao: ambient occlusion amount 0-100 on ambient / environment lights (WebGPU only)` },
  fill: paintArg(`Solids. ${PAINT}`),
  hidden: { type: 'boolean' },
  solo: { type: 'boolean', description: 'Show only soloed layers (in the export too): to look at one alone, then turn it off again' },
  preserve_transparency: { type: 'boolean', description: 'Draw only where the layers below already have a picture' },
  auto_orient: { type: 'boolean', description: 'Turn to face the direction it moves in; its own rotation is added' },
  motion_blur: { type: 'boolean', description: 'Blur fast moves (keyframed or expression-driven)' },
};
const LAYER_KINDS = { solid: 'color', null: 'null', adjustment: 'adjustment', camera: 'camera', light: 'light' };
const MASK_MODE_IDS = ['add', 'subtract', 'intersect', 'lighten', 'darken', 'difference', 'none'];

/** The points of a rectangle or ellipse mask over `box` (fractions of the layer). */
function maskFromBox(shape, box) {
  const b = { x: 0.1, y: 0.1, width: 0.8, height: 0.8, ...(box || {}) };
  for (const k of ['x', 'y', 'width', 'height']) b[k] = num(b[k], `box.${k}`, { min: -10, max: 10 });
  const cx = b.x + b.width / 2 - 0.5, cy = b.y + b.height / 2 - 0.5;
  return maskShape(oneOf(shape || 'rect', ['rect', 'ellipse'], 'mask shape'), 0.5)
    .map((p) => ({ x: p.x * b.width + cx, y: p.y * b.height + cy, ix: p.ix * b.width, iy: p.iy * b.height, ox: p.ox * b.width, oy: p.oy * b.height }));
}

export const LAYER_TOOLS = [
  ...SHAPE_TOOLS,
  ...MOVE_TOOLS,
  ...MOTION_TOOLS,
  {
    name: 'add_layer',
    title: 'Add a layer',
    description: 'Add an Advanced mode layer on top: solid (a colour or gradient over the frame), null (an invisible handle: parent several layers to it and animate it to move them together), adjustment (its effects apply to everything below it; with set_mask or a matte, only to that part: blur or darken a region), camera (moves through 3D layers) or light (lights 3D layers). Text, shapes, graphics and maps have their own tools.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, kind: { type: 'string', enum: Object.keys(LAYER_KINDS) }, ...brief(LAYER_ARGS, 'set_layer'), start: { type: 'number', description: 'Timeline seconds, default 0' }, duration: { type: 'number', description: 'Default: to the end of the video' }, track_id: { type: 'string' } }, ['project_id', 'kind']),
    apply: (doc, a) => {
      const kind = LAYER_KINDS[oneOf(a.kind, Object.keys(LAYER_KINDS), 'layer kind')];
      const { width, height } = frameSize(doc.settings);
      const start = a.start !== undefined ? num(a.start, 'start', { min: 0 }) : 0;
      const count = doc.clips.filter((c) => c.kind === kind).length + 1;
      const fields = {
        color: { name: `Solid ${count}`, fill: '#2f6fed' }, null: { name: `Null ${count}` }, adjustment: { name: 'Adjustment layer' },
      }[kind] || threeDefaults(kind, doc, width, height, a.light?.type && oneOf(a.light.type, LIGHT_KINDS, 'light type'));
      const duration = a.duration !== undefined ? num(a.duration, 'duration', { min: 0.1, max: 3600 }) : Math.max(0.5, Math.max(5, projectDuration(doc)) - start);
      const clip = makeClip(kind, { ...fields, duration });
      const out = placeLayer(doc, clip, a);
      applyLayer(doc, clip, a);
      return out;
    },
  },
  {
    name: 'set_layer',
    title: 'Change layer settings',
    description: 'Advanced settings of any clip with a picture: parent, track matte, blend mode, rounded corners, glass (background blur), 3D (position, rotation, thickness, material), anchor point, motion blur, hidden, solo; and the settings of cameras, lights and solids. Only what you give changes. Animate them with set_keyframes (z, rx, ry, cam.zoom, light.intensity…).',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, ...LAYER_ARGS }, ['project_id', 'clip_id']),
    apply: (doc, a) => {
      const clip = editableClip(doc, a.clip_id);
      applyLayer(doc, clip, a);
      const track = doc.tracks.find((t) => t.id === clip.trackId);
      return { clip_id: clip.id, start: round(clip.start), ...describeLayer(clip), ...(!clip.hidden && switchOn(clip, track, 'hidden') ? { note: 'Its track is hidden, so it is not shown' } : soloNote(doc, clip)) };
    },
  },
  {
    name: 'set_mask',
    title: 'Mask a layer',
    description: 'Cut a layer with an outline: show only what is inside it (or, with mode "subtract" or inverted, outside). On an adjustment layer it limits where its effects apply, in fractions of the frame. Give a shape + box, or your own path. With mask_id, change that mask; delete: true removes it. Animate with set_keyframes: mask.<mask_id>.path (value = path data with the same number of points), .feather, .expansion, .opacity.',
    scope: 'write',
    inputSchema: obj({
      ...P, ...BASE, clip_id: { type: 'string' }, mask_id: { type: 'string' },
      shape: { type: 'string', enum: ['rect', 'ellipse'] },
      box: { type: 'object', description: 'For shape: fractions of the layer, 0,0 = its top left. Default: the middle 80%', properties: { x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' } } },
      path: { type: 'string', description: 'One closed outline as SVG path data, in fractions of the layer (0,0 top left .. 1,1 bottom right) unless view_box is given' },
      view_box: { type: 'string', description: '"x y width height": the units path is drawn in, e.g. "0 0 1920 1080"' },
      mode: { type: 'string', enum: MASK_MODE_IDS }, inverted: { type: 'boolean' },
      feather: { type: 'number', description: 'Soft edge, px at 1080p' }, expansion: { type: 'number', description: 'Grow (+) or shrink (-) the edge, px at 1080p' }, opacity: { type: 'number', description: '0..1' },
      name: { type: 'string' }, delete: { type: 'boolean' },
    }, ['project_id', 'clip_id']),
    apply: (doc, a) => {
      const clip = editableClip(doc, a.clip_id);
      if (['audio', 'null', 'camera', 'light'].includes(clip.kind)) throw badRequest(`A ${clip.kind} clip has no picture to mask`);
      let mask = a.mask_id ? clip.masks?.find((m) => m.id === a.mask_id) : null;
      if (a.mask_id && !mask) throw notFound(`This clip has no mask ${String(a.mask_id).slice(0, 40)}`);
      if (a.delete) {
        if (!mask) throw badRequest('mask_id says which mask to delete');
        removeMask(doc, clip.id, mask.id);
        dropKeys(clip, `mask.${mask.id}.`);
        return { clip_id: clip.id, start: round(clip.start), deleted_mask: mask.id };
      }
      if (a.shape && a.path !== undefined) throw badRequest('Give shape or path, not both');
      const points = a.path !== undefined ? maskPath(a.path, a.view_box) : a.shape || a.box || !mask ? maskFromBox(a.shape, a.box) : null;
      if (!mask) {
        if ((clip.masks?.length || 0) >= 30) throw badRequest('That clip already has 30 masks');
        const id = addMask(doc, clip.id, points);
        mask = clip.masks.find((m) => m.id === id);
      } else if (points) {
        if (clip.keyframes[`mask.${mask.id}.path`]?.length) throw badRequest('The path of this mask is animated: change it with set_keyframes');
        mask.points = points;
      }
      if (a.name !== undefined) mask.name = str(a.name, 'name', 60);
      if (a.mode !== undefined) mask.mode = oneOf(a.mode, MASK_MODE_IDS, 'mask mode');
      if (a.inverted !== undefined) mask.inverted = !!a.inverted;
      if (a.feather !== undefined) mask.feather = num(a.feather, 'feather', { min: 0, max: 1000 });
      if (a.expansion !== undefined) mask.expansion = num(a.expansion, 'expansion', { min: -2000, max: 2000 });
      if (a.opacity !== undefined) mask.opacity = num(a.opacity, 'opacity', { min: 0, max: 1 });
      return { clip_id: clip.id, start: round(clip.start), mask_id: mask.id, masks: clip.masks.map((m) => ({ id: m.id, name: m.name, mode: m.mode, inverted: m.inverted, points: m.points.length })) };
    },
  },
  {
    name: 'add_layer_effect',
    title: 'Add a layer effect',
    description: 'Add an After Effects style effect to a clip: glow, dropShadow, stroke, curves, lumetri, keylight (green screen), turbulentDisplace, waveWarp, cornerPin, particles, echo, linearWipe, audio effects (reverb, parametricEq…) and many more. list_catalog kind "layer_effects" lists them, and with id gives the settings. Effects run in order, first to last. add_effect has the simpler one-slider effects.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, type: { type: 'string' }, settings: { type: 'object' } }, ['project_id', 'clip_id', 'type']),
    apply: (doc, a) => {
      const clip = editableClip(doc, a.clip_id);
      const d = FX.get(a.type);
      if (!d) throw badRequest(`Unknown layer effect "${String(a.type).slice(0, 40)}". list_catalog kind "layer_effects" has them`);
      if (d.puppet) throw badRequest('Puppet pins are placed by the user in the editor');
      if (d.type === 'customShader') throw badRequest('Use set_custom_shader: it compiles the shader and sets its controls');
      if (d.audio ? !['audio', 'video'].includes(clip.kind) : ['audio', 'null', 'camera', 'light'].includes(clip.kind)) throw badRequest(`${d.name} can't go on a ${clip.kind} clip`);
      if ((clip.gfx?.length || 0) >= MAX_EFFECTS) throw badRequest(`That clip already has ${MAX_EFFECTS} effects`);
      const size = frameSize(doc.settings);
      const params = {};
      for (const p of d.params) {
        if (p.type === 'point') [params[`${p.key}X`], params[`${p.key}Y`]] = pointDefault(p, size);
        else params[p.key] = structuredClone(p.def);
      }
      if (a.settings !== undefined) Object.assign(params, effectSettings(doc, clip, d, a.settings));
      const e = { id: Math.random().toString(36).slice(2, 8).padEnd(6, '0'), type: d.type, enabled: true, params };
      (clip.gfx ||= []).push(e);
      return { clip_id: clip.id, effect_id: e.id, start: round(clip.start), settings: params, ...(d.needsWebGPU ? { note: NEEDS_GPU } : {}) };
    },
  },
  {
    name: 'update_layer_effect',
    title: 'Change a layer effect',
    description: 'Change the settings of an effect from add_layer_effect, switch it on / off, or move it in the stack. remove_effect deletes it.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, effect_id: { type: 'string' }, settings: { type: 'object' }, enabled: { type: 'boolean' }, position: { type: 'integer', description: '1 = first in the stack' } }, ['project_id', 'clip_id', 'effect_id']),
    apply: (doc, a) => {
      const clip = editableClip(doc, a.clip_id);
      const e = effectOf(clip, a.effect_id);
      if (!e) throw notFound(`This clip has no layer effect ${String(a.effect_id).slice(0, 40)}`);
      if (a.settings !== undefined) {
        const d = FX.get(e.type);
        if (!d || d.puppet) throw badRequest('This effect can only be changed in the editor');
        if (d.type === 'customShader') throw badRequest('Use set_custom_shader with effect_id: it compiles the shader and sets its controls by name');
        Object.assign(e.params, effectSettings(doc, clip, d, a.settings));
      }
      if (a.enabled !== undefined) e.enabled = !!a.enabled;
      if (a.position !== undefined) {
        const at = Math.round(num(a.position, 'position', { min: 1 })) - 1;
        clip.gfx = clip.gfx.filter((x) => x !== e);
        clip.gfx.splice(at, 0, e);
      }
      return { clip_id: clip.id, effect_id: e.id, start: round(clip.start), enabled: e.enabled, settings: e.params, order: clip.gfx.map((x) => x.id) };
    },
  },
  {
    name: 'set_expression',
    title: 'Drive a property with an expression',
    description: 'Give a property a small After Effects style expression instead of keyframes, or null to remove it. Properties: position, scale, rotation, opacity, anchor, text (text clips), shape.size, and anything set_keyframes can animate with a number. Inside, values are in After Effects units: position in pixels [x, y], scale [x%, y%], opacity 0..100. Available: time, value, wiggle(freq, amount), loopOut("cycle" | "pingpong"), linear / ease(t, tMin, tMax, a, b), thisComp.layer("name").position, inPoint, hook("Name") (inside a composition: the value of its control named Name for the use being drawn, see add_hook), Math, if / else, variables. No loops and no functions of your own. E.g. rotation: "time * 90"; position: "wiggle(2, 30)"; text: "Math.round(linear(time, 0, 2, 0, 100)) + \\"%\\"". The answer shows the value at three times.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, property: { type: 'string' }, code: { type: ['string', 'null'] } }, ['project_id', 'clip_id', 'property', 'code']),
    apply: (doc, a) => {
      const clip = editableClip(doc, a.clip_id);
      const prop = expressionProperty(clip, str(a.property, 'property', 80));
      const done = { clip_id: clip.id, start: round(clip.start), property: prop };
      if (a.code === null) {
        setExpression(doc, clip.id, prop, null);
        return { ...done, expression: null };
      }
      const code = str(a.code, 'code', 6000);
      if (code.length > 5000) throw badRequest('That expression is too long');
      const bad = quickly(() => checkExpression(code));
      if (bad) throw badRequest(`The expression has a mistake on line ${bad.line}: ${bad.message}`);
      setExpression(doc, clip.id, prop, { code, on: true });
      return prop === 'text' ? done : { ...done, ...tryExpression(doc, clip, prop, a) };
    },
  },
  {
    name: 'set_keyframes',
    title: 'Animate a property',
    description: `Animate a clip property with keyframes (replaces that property's keyframes; an empty list removes the animation and keeps the value). Any clip: ${BASIC.join(', ')}. Also shape.w, shape.h, shape.fill, shape.trimEnd, text.color, fill, fx.<effect_id>, gfx.<effect_id>.<setting>, mask.<mask_id>.path, cam.zoom, light.intensity… (list_catalog kind "animation"). time is seconds from the clip start; x / y are frame fractions, scale 1 = fitted, rotation degrees, opacity / volume 0..1, colour -100..100; fills take a colour or gradient, mask paths and shape.path take path data. Setting x or y takes curves off the motion path (set_motion_path makes them). ease goes from this keyframe to the next: ${EASE_HELP}.`,
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, property: { type: 'string' }, keyframes: { type: 'array', maxItems: 2000, items: { type: 'object', properties: { time: { type: 'number' }, value: anyOf('A number; a colour or gradient for fills; SVG path data for mask paths and shape.path', { type: 'number' }, ...paintArg().anyOf), ease: easeArg('Default easeInOut') }, required: ['time', 'value'] } }, view_box: { type: 'string', description: 'For mask paths and shape.path: the units they are drawn in, "x y width height". Default 0 0 1 1 = the box of the layer' } }, ['project_id', 'clip_id', 'property', 'keyframes']),
    apply: (doc, a) => {
      const clip = editableClip(doc, a.clip_id);
      const key = a.property;
      const type = propertyType(clip, key);
      const list = Array.isArray(a.keyframes) ? a.keyframes : [];
      if (list.length > 2000) throw badRequest('At most 2000 keyframes');
      const value = (v) => (type === 'number' ? num(v, 'keyframe value') : type === 'paint' ? paint(v, 'keyframe value') : type === 'outline' ? shapeOutline(v, a.view_box) : maskPath(v, a.view_box));
      if (!list.length) {
        const last = clip.keyframes[key]?.at(-1);
        delete clip.keyframes[key];
        if (key === 'x' || key === 'y') straightPath(clip);
        if (last) setBaseValue(clip, key, last.v);
        return { clip_id: clip.id, start: round(clip.start), property: key, keyframes: 0 };
      }
      // an operator's settings only count when it is switched on
      const op = key.startsWith('shape.') && shapeOperatorOf(key);
      if (op && !clip.shape[op.id]) setShapeOp(doc, clip.id, op.id, true);
      const frames = list
        .map((k) => ({ t: Math.max(0, Math.min(clip.duration, num(k?.time, 'keyframe time'))), v: value(k?.value), ease: easeOf(k?.ease) }))
        .sort((x, y) => x.t - y.t)
        .filter((k, i, all) => i === 0 || Math.abs(k.t - all[i - 1].t) > 1e-4);
      if (type === 'outline') oneColour(clip.shape);
      clip.keyframes[key] = frames;
      if (key === 'x' || key === 'y') straightPath(clip);
      const uneven = type === 'path' && frames.some((k) => k.v.length !== frames[0].v.length);
      return { clip_id: clip.id, start: round(clip.start), property: key, keyframes: frames.length, ...(uneven ? { note: 'These paths have different numbers of points, so the mask jumps between them instead of morphing.' } : {}) };
    },
  },
  ...keyTools({ propertyType, withExpressions }),
];

// ---- reading -----------------------------------------------------------------------------------

/** The layer settings worth knowing about a clip, for get_project. Nothing for a plain clip. */
export function describeLayer(c) {
  const out = {};
  if (c.kind === 'shape') out.shape = c.shape?.type;
  const on = c.kind === 'shape' ? SHAPE_OPERATORS.filter((o) => c.shape?.[o.id]).map((o) => o.id) : [];
  if (on.length) out.shape_operators = on;
  if (c.kind === 'text' && c.text?.path && c.text.path !== 'none') out.text_path = c.text.path;
  if (c.kind === 'compound' && c.compId) out.comp_id = c.compId;
  if (c.kind === 'compound' && c.nested?.essentials?.length) {
    out.hooks = c.nested.essentials.map((e) => e.label);
    const set = Object.keys(c.essentialValues || {}).length;
    if (set) out.hooks_set = set;
  }
  if (c.ik) out.limb = { controller_id: c.ik.target, upper: c.parentId };
  if (c.kind === 'motion') out.motion = c.motion?.type;
  if (c.blend && c.blend !== 'normal') out.blend = c.blend;
  if (c.parentId) out.parent = c.parentId;
  if (c.matte?.id) out.matte = { clip_id: c.matte.id, mode: c.matte.mode };
  if (c.hidden) out.hidden = true;
  if (c.solo) out.solo = true;
  if (c.controls?.length) out.controls = c.controls.map((x) => ({ id: x.id, name: x.name, type: x.type }));
  if (c.threeD) out.three_d = true;
  if (c.orient) out.auto_orient = true;
  const words = c.kind === 'text' && wordStyles(c);
  if (words) out.word_styles = words;
  if (c.corners) out.corner_radius = CORNERS.map((k) => c.corners[k] ?? 0);
  if (hasGlass(c)) out.glass = Object.fromEntries(Object.keys(GLASS_DEFAULTS).map((k) => [k, c.glass[k] ?? GLASS_DEFAULTS[k]]));
  if (hasCloner(c)) out.cloner = describeCloner(c);
  if (c.masks?.length) out.masks = c.masks.map((m) => ({ id: m.id, name: m.name, mode: m.mode }));
  if (c.gfx?.length) out.layer_effects = c.gfx.map((e) => ({ id: e.id, type: e.type, ...(e.enabled === false ? { enabled: false } : {}) }));
  if (c.expr && Object.keys(c.expr).length) out.expressions = Object.fromEntries(Object.entries(c.expr).map(([k, e]) => [k, String(e?.code || '').slice(0, 200)]));
  return out;
}

export const LAYER_CATALOG_KINDS = ['motion', 'maps', 'layer_effects', 'shapes', 'blend_modes', 'animation', 'expressions'];

/** The part of list_catalog about layers. */
export function layerCatalog(a) {
  switch (a.kind) {
    case 'motion': return a.id ? motionInfo(a.id) : { motion: motionCatalog() };
    case 'maps': return mapCatalog();
    case 'layer_effects': return a.id ? effectInfo(a.id) : { layer_effects: LAYER_EFFECTS.filter((d) => !d.puppet).map((d) => ({ type: d.type, name: d.name, group: d.group, ...(d.needsWebGPU ? { needs_webgpu: true } : {}) })) };
    case 'shapes': return { shapes: SHAPES.map(([id, name]) => ({ id, name })), custom: 'add_shape also takes your own path (SVG path data) or a whole svg', operators: SHAPE_OPERATORS.map((o) => o.label || o.name || o.id), operators_about: 'See `operators` of add_shape' };
    case 'blend_modes': return { blend_modes: BLEND_MODES.map(([id, name]) => ({ id, name })) };
    case 'animation': return { properties: ANIMATION_HELP, eases: EASE_HELP };
    case 'expressions': return { examples: EXPRESSION_PRESETS.map(([name, code]) => ({ name, code })) };
    default: throw badRequest(`Unknown kind "${String(a.kind).slice(0, 40)}"`);
  }
}
