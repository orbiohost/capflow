/*
 * Layer operations of Advanced mode that only touch the document: parenting, track mattes, shape
 * operators, expressions, masks, new cameras and lights. Used by the editor (advanced/comp.js) and
 * by the API (the MCP connector), so both edit projects the same way.
 */
import { MARKER_COLORS, SHAPE_OPERATORS, clipEnd, makeClip, scaleSplit, uid, shapeOperatorOf, splitScale, valueAt } from './model.js';
import { IDENTITY, apply, decompose, invert, makesCycle, mul, parentMatrix } from './layerMath.js';
import { fillOf, outlineOf, setOutline } from './morph.js';
import { ITEM_OPS, addItem, hasItems, newItem, removeItem } from './shapeItems.js';
import { hasHandle } from './motionPath.js';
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
    const pts = times.map((t) => {
      const x = valueAt(c, 'x', t), y = valueAt(c, 'y', t), p = map(x, y);
      // the handles of a curved path turn and scale with it
      const [fx, fy] = [kf.x, kf.y].map((list) => list?.find((f) => Math.abs(f.t - t) < 1e-6));
      const hx = {}, hy = {};
      if (hasHandle(fx) && fy) {
        for (const h of ['so', 'si']) {
          const q = map(x + (fx[h] || 0), y + (fy[h] || 0));
          hx[h] = q[0] - p[0];
          hy[h] = q[1] - p[1];
        }
        hx.asp = hy.asp = W / H;
      }
      return { t, p, hx, hy, ease: easeAt(kf.x, t) ?? easeAt(kf.y, t) ?? 'linear' };
    });
    kf.x = pts.map(({ t, p, hx, ease }) => ({ t, v: p[0], ease: easeAt(kf.x, t) ?? ease, ...hx }));
    kf.y = pts.map(({ t, p, hy, ease }) => ({ t, v: p[1], ease: easeAt(kf.y, t) ?? ease, ...hy }));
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

// ---- shape morphing ---------------------------------------------------------------------------

const clear = (p) => !p || p === 'transparent';

/** What a shape layer can be morphed into: { outlines, w, h, fill }. */
export const morphTarget = (clip) => ({
  outlines: clip.keyframes?.['shape.path']?.length ? valueAt(clip, 'shape.path', 0) : outlineOf(clip.shape, clip.corners),
  w: valueAt(clip, 'shape.w', 0), h: valueAt(clip, 'shape.h', 0), fill: fillOf(clip.shape),
});

/** A drawing in several colours gets one, so its outline and its colour can be animated as a whole. */
export function oneColour(shape) {
  if (hasItems(shape)) {
    const fill = fillOf(shape);
    setOutline(shape, outlineOf(shape));
    shape.fill = fill ?? 'transparent';
    return;
  }
  if (shape.type !== 'vector' || shape.flat) return;
  const fill = fillOf(shape);
  if (fill !== undefined) shape.fill = fill;
  shape.flat = true;
}

/**
 * Shape layer `id` turns into `target` from local time `at` over `duration` seconds: keyframes on its
 * path, and on its size and fill where those differ. target: { outlines, w?, h?, fill? }.
 */
export function morphShape(cd, id, target, { at = 0, duration = 0.8, ease = 'easeInOut' } = {}) {
  const c = byId(cd, id);
  if (c?.kind !== 'shape' || !target.outlines?.length) return false;
  const t0 = Math.max(0, Math.min(c.duration - 0.05, at)), t1 = Math.min(c.duration, t0 + Math.max(0.05, duration));
  c.keyframes ||= {};
  oneColour(c.shape);
  const put = (key, v) => {
    const now = structuredClone(valueAt(c, key, t0));
    const keep = (c.keyframes[key] || []).filter((f) => f.t < t0 - 1e-4 || f.t > t1 + 1e-4);
    c.keyframes[key] = [...keep, { t: t0, v: now, ease }, { t: t1, v: structuredClone(v), ease: 'linear' }].sort((a, b) => a.t - b.t);
  };
  for (const [key, v] of [['shape.w', target.w], ['shape.h', target.h]]) {
    if (v > 0 && (c.keyframes[key]?.length || Math.abs(valueAt(c, key, t0) - v) > 0.5)) put(key, v);
  }
  put('shape.path', target.outlines);
  if (!clear(target.fill) && !clear(valueAt(c, 'shape.fill', t0)) && JSON.stringify(target.fill) !== JSON.stringify(valueAt(c, 'shape.fill', t0))) put('shape.fill', target.fill);
  return { from: t0, to: t1 };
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

/** The 3D shapes a layer can be without a model file (`clip.model.primitive`). */
export const MESHES = [['cube', 'Cube'], ['sphere', 'Sphere'], ['cylinder', 'Cylinder'], ['cone', 'Cone'], ['torus', 'Torus'], ['plane', 'Plane']];
/** Its size numbers (`mesh.<key>`), in project pixels; tube: the ring's thickness, % of its radius. */
export const meshNumbers = (shape) => (shape === 'torus' ? ['w', 'h', 'tube'] : shape === 'plane' ? ['w', 'h'] : ['w', 'h', 'd']);

/** A new 3D shape layer: turned a little, so its depth shows. */
export function meshDefaults(shape, cd, W, H) {
  const size = Math.round(Math.min(W, H) * 0.4);
  const [id, name] = MESHES.find(([k]) => k === shape) || MESHES[0];
  const turned = id !== 'sphere' && id !== 'plane';
  return {
    name: `${name} ${cd.clips.filter((c) => c.model?.primitive === id).length + 1}`,
    transform: { ...DEFAULT_T, ...(turned && { rx: 20, ry: 30 }) },
    model: { primitive: id, color: '#4f8cff', w: size, h: size, d: size, tube: 35 },
  };
}

/** Ways a camera can draw for 3D glasses and stereo screens (`cam.stereo`). */
export const STEREO_MODES = [
  ['off', 'Off'], ['anaglyph', 'Red / cyan glasses'], ['sideBySide', 'Side by side'], ['overUnder', 'Over / under'], ['left', 'Left eye only'], ['right', 'Right eye only'],
];

/** The camera a composition is seen through at time t, or undefined for the default view. */
export const liveCamera = (clips, t) => clips.find((c) => c.kind === 'camera' && t >= c.start && t < clipEnd(c) && !c.hidden);

/**
 * An Orbit Null: a 3D null where the camera looks, with the camera linked to it. Turning the null
 * (Y Rotation) swings the camera around that point. The view doesn't change when it is added.
 * Returns { id } or { error }.
 */
export function orbitNull(cd, camId, t, W, H) {
  const cam = byId(cd, camId);
  if (cam?.kind !== 'camera') return { error: 'An orbit null needs a camera layer' };
  if (cam.parentId) return { error: 'This camera already follows another layer. Unlink it first' };
  const lt = Math.max(0, Math.min(cam.duration, t - cam.start));
  const poi = (k, def) => (cam.cam?.[k] == null && !cam.keyframes?.[`cam.${k}`]?.length ? def : valueAt(cam, `cam.${k}`, lt));
  const at = { x: poi('poiX', W / 2) / W - 0.5, y: poi('poiY', H / 2) / H - 0.5, z: poi('poiZ', 0) };
  const clip = makeClip('null', { name: `${cam.name || 'Camera'} orbit`, threeD: true, start: cam.start, duration: cam.duration, transform: { ...DEFAULT_T, ...at } });
  // the camera's position is now measured from the null
  for (const k of ['x', 'y', 'z']) {
    cam.transform[k] = (cam.transform[k] || 0) - at[k];
    for (const f of cam.keyframes?.[k] || []) f.v -= at[k];
  }
  placeOnTop(cd, clip);
  cam.parentId = clip.id;
  return { id: clip.id };
}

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
  ['color', 'Color Control', '#ff3b30'],
  // the number of the chosen item, counted from 1 (as After Effects does)
  ['dropdown', 'Dropdown Menu Control', 1],
  // the id of another layer of the composition
  ['layer', 'Layer Control', null],
];
const DROPDOWN_ITEMS = ['Item 1', 'Item 2', 'Item 3'];

/** The items of a dropdown control. The choice (and its keyframes) stays inside the list. */
export function setDropdownItems(cd, id, ctlId, items) {
  const c = byId(cd, id);
  const ctl = c?.controls?.find((x) => x.id === ctlId);
  const list = items.map((x) => String(x).trim()).filter(Boolean).slice(0, 100);
  if (!ctl || !list.length) return false;
  ctl.items = list;
  ctl.value = Math.max(1, Math.min(ctl.value || 1, list.length));
  for (const f of c.keyframes?.[`ctrl.${ctlId}`] || []) f.v = Math.min(f.v, list.length);
  return true;
}

export function addControl(cd, id, type) {
  const c = byId(cd, id);
  const def = CONTROL_TYPES.find(([t]) => t === type);
  if (!c || !def) return;
  c.controls ||= [];
  const base = def[1].replace(' Control', '');
  let name = base, n = 1;
  while (c.controls.some((x) => x.name === name)) name = `${base} ${++n}`;
  c.controls.push({ id: Math.random().toString(36).slice(2, 8), type, name, value: structuredClone(def[2]), ...(type === 'dropdown' ? { items: [...DROPDOWN_ITEMS] } : {}) });
}

// ---- layer markers ------------------------------------------------------------------------------
// clip.markers = [{ id, t (seconds from the layer's start), label, color }]: they move with the layer

/** Put a marker on a layer at local time t (one already there is returned instead). Returns its id. */
export function addLayerMarker(cd, id, t, { label, color } = {}) {
  const c = byId(cd, id);
  if (!c) return null;
  const at = Math.max(0, Math.min(c.duration, t));
  const there = c.markers?.find((m) => Math.abs(m.t - at) < 1e-3);
  if (there) return there.id;
  const n = c.markers?.length || 0;
  const m = { id: uid('mk_'), t: at, label: label || `Marker ${n + 1}`, color: color || MARKER_COLORS[n % MARKER_COLORS.length] };
  c.markers = [...(c.markers || []), m].sort((a, b) => a.t - b.t);
  return m.id;
}

/** Change a layer marker ({ t, label, color }), or remove it (changes: null). */
export function setLayerMarker(cd, id, markerId, changes) {
  const c = byId(cd, id);
  if (!c?.markers?.some((m) => m.id === markerId)) return false;
  if (!changes) c.markers = c.markers.filter((m) => m.id !== markerId);
  else {
    if (changes.t != null) changes = { ...changes, t: Math.max(0, Math.min(c.duration, changes.t)) };
    c.markers = c.markers.map((m) => (m.id === markerId ? { ...m, ...changes } : m)).sort((a, b) => a.t - b.t);
  }
  if (!c.markers.length) delete c.markers;
  return true;
}

/** Turn one of a shape layer's operators (SHAPE_OPERATORS: 'trim', 'repeat', 'zigzag'…) on or off. */
export function setShapeOp(cd, id, op, on) {
  const c = byId(cd, id);
  if (!c?.shape) return;
  if (hasItems(c.shape)) {
    const same = c.shape.items.filter((i) => i.op === op);
    if (!on) same.forEach((i) => removeItem(c, i.id));
    else if (!same.length && ITEM_OPS.includes(op)) addItem(c, newItem(op));
    return;
  }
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
