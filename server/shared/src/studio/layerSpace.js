/*
 * Where a point of a layer is in the composition, in 2D and 3D (toComp, toWorld, fromComp… in
 * expressions). The same maths as the compositor (layerMath.js) and the 3D scene (scene3d.js), as
 * plain numbers, so it also works where nothing is drawn (the API).
 *
 * Comp space: project pixels, x right, y DOWN, z INTO the screen. A layer's own space starts at its
 * middle (its anchor point is measured from there too). A matrix is 12 numbers, three rows of four.
 */
import { valueAt } from './model.js';
import { apply, invert, layerPose, mul, parentMatrix, trs, turnOf } from './layerMath.js';
import { liveCamera } from './layers.js';

const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const rad = (d) => (d * Math.PI) / 180;
const localTime = (c, t) => Math.max(0, Math.min(c.duration, t - c.start));

function times(a, b) {
  const out = new Array(12);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) out[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0);
  }
  return out;
}
const at = (m, [x, y, z]) => [0, 4, 8].map((r) => m[r] * x + m[r + 1] * y + m[r + 2] * z + m[r + 3]);
const dir = (m, [x, y, z]) => [0, 4, 8].map((r) => m[r] * x + m[r + 1] * y + m[r + 2] * z);
const shift = (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z];
const columns = (x, y, z) => [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0];
const turnX = (a) => [1, 0, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, 0, Math.sin(a), Math.cos(a), 0];
const turnY = (a) => [Math.cos(a), 0, Math.sin(a), 0, 0, 1, 0, 0, -Math.sin(a), 0, Math.cos(a), 0];
const turnZ = (a) => [Math.cos(a), -Math.sin(a), 0, 0, Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1, 0];
const size = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0];

function inverse(m) {
  const [a, b, c, x, d, e, f, y, g, h, i, z] = m;
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
  const det = a * A + b * B + c * C || 1e-12;
  const n = [A, c * h - b * i, b * f - c * e, 0, B, a * i - c * g, c * d - a * f, 0, C, b * g - a * h, a * e - b * d, 0].map((v) => v / det);
  const p = dir(n, [x, y, z]);
  n[3] = -p[0];
  n[7] = -p[1];
  n[11] = -p[2];
  return n;
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => {
  const l = Math.hypot(...v) || 1e-9;
  return v.map((x) => x / l);
};
/** The rotation that points +z (into the screen) along `d`, upright. */
function facing(d) {
  const z = unit(d);
  let x = cross([0, 1, 0], z);
  if (Math.hypot(...x) < 1e-6) x = [1, 0, 0];
  x = unit(x);
  return columns(x, cross(z, x), z);
}
/** Only the rotation of a matrix (its columns made one long). */
const rotationOf = (m) => columns(unit([m[0], m[4], m[8]]), unit([m[1], m[5], m[9]]), unit([m[2], m[6], m[10]]));

const deep = (c) => !!c.threeD || c.kind === 'model' || c.kind === 'camera' || c.kind === 'light';

/** Is this layer drawn by the 3D scene? */
export const isDeep = deep;

/**
 * A layer's own space -> the world, at comp time t. As in the scene, a point of the layer first
 * moves so the anchor is the origin, then is scaled, turned and put in place, then goes through its
 * parents. eye: where the camera is, for layers that face it.
 */
export function worldMatrix(clips, c, t, W, H, eye = null, depth = 0) {
  const lt = localTime(c, t), v = (k) => valueAt(c, k, lt);
  const box = c.box || { x: 0, y: 0, w: 1, h: 1 };
  const rest = [(box.x + box.w / 2) * W, (box.y + box.h / 2) * H];
  const is3 = deep(c), fixed = c.kind === 'camera' || c.kind === 'light';
  const s = fixed ? 1 : v('scale'), sy = fixed ? 1 : v('scaleY');
  const parent = c.parentId && depth < 16 && clips.find((p) => p.id === c.parentId);
  // children hang in their parent's space at their own place on the comp, not from its middle
  let up = I;
  if (parent) {
    const pb = parent.box || { x: 0, y: 0, w: 1, h: 1 };
    up = times(worldMatrix(clips, parent, t, W, H, eye, depth + 1), shift(-(pb.x + pb.w / 2) * W, -(pb.y + pb.h / 2) * H, 0));
  }
  const place = shift(rest[0] + v('x') * W, rest[1] + v('y') * H, is3 ? v('z') : 0);
  let turn = turnZ(rad(turnOf(clips, c, t, W, H) ?? v('rotation')));
  if (is3) turn = times(turnX(rad(v('rx'))), times(turnY(rad(v('ry'))), turn));
  if (eye && is3 && c.orient === 'camera') {
    const here = at(times(up, place), [0, 0, 0]);
    turn = times(inverse(rotationOf(up)), times(facing(here.map((x, i) => x - eye[i])), turn));
  }
  return [turn, size(s * (c.transform.flipH ? -1 : 1), sy * (c.transform.flipV ? -1 : 1), s), shift(-v('ax') * W, -v('ay') * H, 0)]
    .reduce(times, times(up, place));
}

/** The camera at comp time t: { eye, zoom, toWorld (its space -> the world) }. */
export function cameraAt(clips, t, W, H) {
  const cam = liveCamera(clips, t);
  const zoom0 = W * 1.38889;
  if (!cam) return { layer: null, eye: [W / 2, H / 2, -zoom0], zoom: zoom0, toWorld: shift(W / 2, H / 2, -zoom0) };
  const lt = localTime(cam, t);
  const v = (k, def) => (cam.cam?.[k] == null && !cam.keyframes?.[`cam.${k}`]?.length ? def : valueAt(cam, `cam.${k}`, lt));
  const m = worldMatrix(clips, cam, t, W, H);
  const eye = at(m, [0, 0, 0]);
  const turn = (cam.cam?.twoNode ?? 1) !== 0 ? facing([v('poiX', W / 2), v('poiY', H / 2), v('poiZ', 0)].map((x, i) => x - eye[i])) : rotationOf(m);
  return { layer: cam, eye, zoom: Math.max(1, v('zoom', zoom0)), toWorld: times(shift(...eye), turn) };
}

const pad = (p) => [Number(p?.[0]) || 0, Number(p?.[1]) || 0, Number(p?.[2]) || 0];

/** A 2D layer's own space -> the composition, as a 2D matrix. */
function flatMatrix(clips, c, t, W, H) {
  const p = layerPose(c, localTime(c, t), W, H, turnOf(clips, c, t, W, H) ?? undefined);
  return mul(parentMatrix(clips, c, t, W, H), mul(trs(p.cx, p.cy, p.rot, p.sx, p.sy), [1, 0, 0, 1, -p.ax, -p.ay]));
}

/** A point of the layer -> the world: [x, y, z]. */
export function toWorld(clips, c, p, t, W, H) {
  if (!deep(c)) return [...apply(flatMatrix(clips, c, t, W, H), pad(p)[0], pad(p)[1]), 0];
  return at(worldMatrix(clips, c, t, W, H, cameraAt(clips, t, W, H).eye), pad(p));
}

/** A point of the world -> the layer's own space. */
export function fromWorld(clips, c, p, t, W, H) {
  if (!deep(c)) return [...apply(invert(flatMatrix(clips, c, t, W, H)), pad(p)[0], pad(p)[1]), 0];
  return at(inverse(worldMatrix(clips, c, t, W, H, cameraAt(clips, t, W, H).eye)), pad(p));
}

/** A direction (no place) of the layer in the world, and back. */
export function vectorTo(clips, c, p, t, W, H, back = false) {
  const m = deep(c) ? worldMatrix(clips, c, t, W, H, cameraAt(clips, t, W, H).eye) : (([a, b, d, e]) => [a, d, 0, 0, b, e, 0, 0, 0, 0, 1, 0])(flatMatrix(clips, c, t, W, H));
  return dir(back ? inverse(m) : m, pad(p));
}

/** A point of the layer -> where it shows in the picture: [x, y], or [x, y, distance] for 3D layers. */
export function toComp(clips, c, p, t, W, H) {
  if (!deep(c)) return apply(flatMatrix(clips, c, t, W, H), pad(p)[0], pad(p)[1]);
  const cam = cameraAt(clips, t, W, H);
  const [x, y, z] = at(inverse(cam.toWorld), toWorld(clips, c, p, t, W, H));
  const k = cam.zoom / (Math.abs(z) < 1e-6 ? 1e-6 : z);
  return [W / 2 + x * k, H / 2 + y * k, z];
}

/** A point of the picture -> the place on the layer that shows there: [x, y] (and 0 for 3D layers). */
export function fromComp(clips, c, p, t, W, H) {
  if (!deep(c)) return apply(invert(flatMatrix(clips, c, t, W, H)), pad(p)[0], pad(p)[1]);
  const cam = cameraAt(clips, t, W, H);
  const back = inverse(worldMatrix(clips, c, t, W, H, cam.eye));
  const from = at(back, cam.eye);
  const ray = dir(back, dir(cam.toWorld, [pad(p)[0] - W / 2, pad(p)[1] - H / 2, cam.zoom]));
  const k = -from[2] / (Math.abs(ray[2]) < 1e-9 ? 1e-9 : ray[2]);
  return [from[0] + ray[0] * k, from[1] + ray[1] * k, 0];
}

/** The [X, Y, Z] rotation (degrees) that turns a layer at `from` so it looks at `to`. */
export function lookAt(from, to) {
  const d = unit(pad(to).map((x, i) => x - pad(from)[i]));
  return [(Math.atan2(-d[1], d[2]) * 180) / Math.PI, (Math.asin(Math.max(-1, Math.min(1, d[0]))) * 180) / Math.PI, 0];
}
