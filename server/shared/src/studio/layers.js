/*
 * Layer operations of Advanced mode that only touch the document: parenting, track mattes, shape
 * operators, expressions, masks, new cameras and lights. Used by the editor (advanced/comp.js) and
 * by the API (the MCP connector), so both edit projects the same way.
 */
import { SHAPE_OPERATORS, clipEnd, scaleSplit, shapeOperatorOf, splitScale, valueAt } from './model.js';
import { IDENTITY, apply, decompose, invert, makesCycle, mul, parentMatrix } from './layerMath.js';
import * as ops from './ops.js';

const byId = (cd, id) => cd.clips.find((c) => c.id === id);

/**
 * Link a layer to a parent (or unlink with null). Like After Effects the layer doesn't jump: its
 * position, rotation and scale are rewritten in the new parent's space, at comp time t.
 */
export function setParent(cd, id, parentId, t, W, H) {
  const c = byId(cd, id);
  if (!c || c.parentId === parentId) return true;
  if (parentId && (parentId === id || makesCycle(cd.clips, id, parentId))) return false;
  const before = parentMatrix(cd.clips, c, t, W, H);
  const after = parentId ? parentMatrix(cd.clips, { parentId }, t, W, H) : IDENTITY;
  const M = mul(invert(after), before);
  const k = decompose(M);
  const box = c.box || { x: 0, y: 0, w: 1, h: 1 };
  const rx = (box.x + box.w / 2) * W, ry = (box.y + box.h / 2) * H;
  const map = (x, y) => {
    const [px, py] = apply(M, rx + x * W, ry + y * H);
    return [(px - rx) / W, (py - ry) / H];
  };
  const kf = (c.keyframes ||= {});
  if (kf.x?.length || kf.y?.length) {
    // a turned parent mixes X and Y, so both get keyframes at the same moments
    const times = [...new Set([...(kf.x || []), ...(kf.y || [])].map((f) => f.t))].sort((a, b) => a - b);
    const easeAt = (list, t) => list?.find((f) => Math.abs(f.t - t) < 1e-6)?.ease;
    const pts = times.map((t) => ({ t, p: map(valueAt(c, 'x', t), valueAt(c, 'y', t)), ease: easeAt(kf.x, t) ?? easeAt(kf.y, t) ?? 'linear' }));
    kf.x = pts.map(({ t, p, ease }) => ({ t, v: p[0], ease: easeAt(kf.x, t) ?? ease }));
    kf.y = pts.map(({ t, p, ease }) => ({ t, v: p[1], ease: easeAt(kf.y, t) ?? ease }));
  }
  const [bx, by] = map(c.transform.x, c.transform.y);
  c.transform.x = bx;
  c.transform.y = by;
  const dRot = (k.rot * 180) / Math.PI;
  const dScale = Math.abs(k.sx), dScaleY = Math.abs(k.sy);
  // an unevenly scaled parent: the layer needs its own Y scale to look the same
  if (Math.abs(dScale - dScaleY) > 1e-6) splitScale(c);
  if (scaleSplit(c)) {
    c.transform.scaleY = (c.transform.scaleY ?? c.transform.scale) * dScaleY;
    kf.scaleY?.forEach((f) => (f.v *= dScaleY));
  }
  c.transform.rotation += dRot;
  c.transform.scale *= dScale;
  kf.rotation?.forEach((f) => (f.v += dRot));
  kf.scale?.forEach((f) => (f.v *= dScale));
  c.parentId = parentId || null;
  return true;
}

export const MATTE_MODES = [
  ['alpha', 'Alpha matte'],
  ['alphaInv', 'Alpha inverted matte'],
  ['luma', 'Luma matte'],
  ['lumaInv', 'Luma inverted matte'],
];

/** Use another layer as this one's track matte. The matte layer's own picture is switched off, as in AE. */
export function setMatte(cd, id, matteId, mode) {
  const c = byId(cd, id);
  if (!c) return;
  if (!matteId || matteId === id) {
    c.matte = null;
    return;
  }
  c.matte = { id: matteId, mode: mode || c.matte?.mode || 'alpha' };
  const src = byId(cd, matteId);
  if (src) src.hidden = true;
}

export const LIGHT_TYPES = [['point', 'Point'], ['spot', 'Spot'], ['parallel', 'Parallel'], ['ambient', 'Ambient'], ['environment', 'Environment']];

/**
 * After Effects' defaults for a new camera (50 mm, looking at the comp centre from where the
 * comp is exactly 100%) and a new light (up and to the left, in front, aimed at the centre).
 */
export function threeDefaults(kind, cd, W, H, lightType) {
  const zoom = W * 1.38889;
  if (kind === 'camera') {
    return {
      name: `Camera ${cd.clips.filter((c) => c.kind === 'camera').length + 1}`,
      transform: { ...DEFAULT_T, z: -zoom },
      cam: { zoom, poiX: W / 2, poiY: H / 2, poiZ: 0, twoNode: 1, dof: 0, focus: zoom, aperture: 25, blur: 100 },
    };
  }
  return {
    name: `${(LIGHT_TYPES.find(([t]) => t === lightType) || LIGHT_TYPES[0])[1]} Light ${cd.clips.filter((c) => c.kind === 'light').length + 1}`,
    transform: { ...DEFAULT_T, x: -0.15, y: -0.2, z: -666 },
    cam: { poiX: W / 2, poiY: H / 2, poiZ: 0 },
    light: { type: lightType || 'point', color: '#ffffff', intensity: 100, cone: 90, feather: 50, shadows: 0, darkness: 100, diffusion: 0 },
  };
}
const DEFAULT_T = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false, ax: 0, ay: 0, z: 0, rx: 0, ry: 0 };

/** Put a clip on top of the layer stack: a free top track, or a new one above it. Returns its id. */
export function placeOnTop(cd, clip) {
  const videos = cd.tracks.filter((t) => t.type === 'video');
  const topTrack = videos[0];
  // a track lists its layers by time, earliest on top: sharing it only puts this one on top when it comes first
  const first = topTrack && cd.clips.every((c) => c.trackId !== topTrack.id || c.start >= clipEnd(clip) - 1e-4);
  const free = topTrack && !topTrack.main && !topTrack.locked && !topTrack.hidden && first;
  const track = free ? topTrack : ops.addTrack(cd, 'video', Math.max(0, cd.tracks.indexOf(topTrack)));
  clip.trackId = track.id;
  cd.clips.push(clip);
  return clip.id;
}

export const CONTROL_TYPES = [
  ['slider', 'Slider Control', 0],
  ['angle', 'Angle Control', 0],
  ['checkbox', 'Checkbox Control', 0],
  ['point', 'Point Control', [960, 540]],
];

export function addControl(cd, id, type) {
  const c = byId(cd, id);
  const def = CONTROL_TYPES.find(([t]) => t === type);
  if (!c || !def) return;
  c.controls ||= [];
  const base = def[1].replace(' Control', '');
  let name = base, n = 1;
  while (c.controls.some((x) => x.name === name)) name = `${base} ${++n}`;
  c.controls.push({ id: Math.random().toString(36).slice(2, 8), type, name, value: structuredClone(def[2]) });
}

/** Turn one of a shape layer's operators (SHAPE_OPERATORS: 'trim', 'repeat', 'zigzag'…) on or off. */
export function setShapeOp(cd, id, op, on) {
  const c = byId(cd, id);
  if (!c?.shape) return;
  c.shape[op] = on;
  if (!on) {
    for (const k of Object.keys(c.keyframes || {})) if (k.startsWith('shape.') && shapeOperatorOf(k)?.id === op) delete c.keyframes[k];
  }
  // these show on an outline: give a fill-only shape one
  if (on && SHAPE_OPERATORS.find((o) => o.id === op)?.stroke && !(c.shape.strokeWidth > 0)) {
    c.shape.strokeWidth = 12;
    c.shape.stroke = c.shape.fill && c.shape.fill !== 'transparent' ? c.shape.fill : '#ffffff';
    c.shape.fill = 'transparent';
  }
}

/** Set, switch off (on: false) or remove (code: null) a property's expression. */
export function setExpression(cd, id, prop, changes) {
  const c = byId(cd, id);
  if (!c) return;
  if (changes === null) {
    if (c.expr) delete c.expr[prop];
    if (c.expr && !Object.keys(c.expr).length) c.expr = null;
    return;
  }
  c.expr ||= {};
  c.expr[prop] = { code: 'value', on: true, ...(c.expr[prop] || {}), ...changes };
}

// ---- masks ---------------------------------------------------------------------------------

const K = 0.5523; // bezier handle length that makes four points a circle
/** Points of a new mask in the layer's -0.5..0.5 box. */
export function maskShape(kind, s = 0.4) {
  if (kind === 'ellipse') {
    const h = s * K;
    return [
      { x: 0, y: -s, ix: -h, iy: 0, ox: h, oy: 0 },
      { x: s, y: 0, ix: 0, iy: -h, ox: 0, oy: h },
      { x: 0, y: s, ix: h, iy: 0, ox: -h, oy: 0 },
      { x: -s, y: 0, ix: 0, iy: h, ox: 0, oy: -h },
    ];
  }
  return [[-s, -s], [s, -s], [s, s], [-s, s]].map(([x, y]) => ({ x, y, ix: 0, iy: 0, ox: 0, oy: 0 }));
}

export function addMask(cd, id, points, name) {
  const c = byId(cd, id);
  if (!c) return null;
  c.masks ||= [];
  const mask = { id: Math.random().toString(36).slice(2, 8), name: name || `Mask ${c.masks.length + 1}`, mode: 'add', inverted: false, points, feather: 0, opacity: 1, expansion: 0 };
  c.masks.push(mask);
  return mask.id;
}

export function removeMask(cd, id, maskId) {
  const c = byId(cd, id);
  if (!c?.masks) return;
  c.masks = c.masks.filter((m) => m.id !== maskId);
  if (!c.masks.length) c.masks = null;
  for (const k of Object.keys(c.keyframes || {})) if (k.startsWith(`mask.${maskId}.`)) delete c.keyframes[k];
}

export function setMaskField(cd, id, maskId, changes) {
  const m = byId(cd, id)?.masks?.find((x) => x.id === maskId);
  if (m) Object.assign(m, changes);
}
