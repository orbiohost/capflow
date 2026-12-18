/*
 * Character rigs: limbs of two layers that bend to reach a controller (the maths is limbTurn in
 * layerMath.js), and a ready-made character built from shape layers with such limbs. Document only,
 * shared by the editor and the API (the MCP connector).
 */
import { clipEnd, makeClip, makeTrack, setBaseValue, valueAt } from './model.js';
import { IDENTITY, apply, invert, layerPose, limbTurn, mul, parentMatrix, trs } from './layerMath.js';
import { placeOnTop, setParent } from './layers.js';
import { newComp } from './comps.js';

const byId = (cd, id) => cd.clips.find((c) => c.id === id);
const FLAT = ['audio', 'camera', 'light', 'adjustment'];

/** How a layer is placed at comp time t: its parents' matrix and its own (around its anchor). */
function placed(cd, c, t, W, H) {
  const lt = Math.max(0, Math.min(c.duration, t - c.start));
  const p = layerPose(c, lt, W, H, limbTurn(cd.clips, c, t, W, H));
  return { lt, p, outer: c.parentId ? parentMatrix(cd.clips, c, t, W, H) : IDENTITY, own: trs(p.cx, p.cy, p.rot, p.sx, p.sy) };
}

/** A point of the frame (px) as an offset from a layer's centre, in fractions of the frame: what ax / ay are. */
function inLayer(cd, c, [x, y], t, W, H) {
  const { p, outer, own } = placed(cd, c, t, W, H);
  const [lx, ly] = apply(invert(mul(outer, own)), x, y);
  return [(lx + p.ax) / W, (ly + p.ay) / H];
}

/** Move a layer's anchor to a point of the frame (px) without moving the layer. */
export function anchorAt(cd, id, point, t, W, H) {
  const c = byId(cd, id);
  if (!c) return;
  const { p, outer } = placed(cd, c, t, W, H);
  const [ax, ay] = inLayer(cd, c, point, t, W, H);
  const at = apply(invert(outer), point[0], point[1]);
  const kf = (c.keyframes ||= {});
  for (const [key, d] of [['x', (at[0] - p.cx) / W], ['y', (at[1] - p.cy) / H]]) {
    c.transform[key] += d;
    kf[key]?.forEach((f) => (f.v += d));
  }
  for (const [key, v] of [['ax', ax], ['ay', ay]]) {
    delete kf[key];
    setBaseValue(c, key, v);
  }
}

/**
 * Make a limb of two layers: `upper` and `lower` (and `end`, a hand or foot, optional), with
 * `joints` [shoulder, elbow, wrist] in frame pixels at comp time t. Adds a controller (a null) at the
 * wrist: move it and the limb follows. Returns the controller's id, or an error text as { error }.
 */
export function rigLimb(cd, { upper, lower, end, joints, t, W, H, name }) {
  const up = byId(cd, upper), low = byId(cd, lower), tip = end ? byId(cd, end) : null;
  const layers = [up, low, ...(end ? [tip] : [])];
  if (layers.some((c) => !c || FLAT.includes(c.kind)) || new Set(layers).size !== layers.length) return { error: 'A limb needs two different picture layers: the upper part and the lower part' };
  if (layers.some((c) => c.threeD)) return { error: 'Limbs work on 2D layers: switch 3D off for them first' };
  const [a, b, c] = joints;
  const far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) > 2;
  if (!far(a, b) || !far(b, c)) return { error: 'The three joints are too close together' };
  for (const l of layers) unrigLimb(cd, l.id, t, W, H);
  if (up.parentId === low.id) setParent(cd, up.id, null, t, W, H);
  anchorAt(cd, up.id, a, t, W, H);
  if (!setParent(cd, low.id, up.id, t, W, H)) return { error: 'Those layers are already linked the other way round' };
  anchorAt(cd, low.id, b, t, W, H);
  if (tip && setParent(cd, tip.id, low.id, t, W, H)) anchorAt(cd, tip.id, c, t, W, H);
  const reach = inLayer(cd, low, c, t, W, H);
  const start = Math.min(up.start, low.start);
  const ctrl = makeClip('null', { name: name || `${low.name || 'Limb'} controller`, start, duration: Math.max(clipEnd(up), clipEnd(low)) - start });
  ctrl.transform.x = c[0] / W - 0.5;
  ctrl.transform.y = c[1] / H - 0.5;
  ctrl.rig = true;
  placeOnTop(cd, ctrl);
  // keep bending to the side it already bends to (in the upper layer's parent space)
  const inv = invert(parentMatrix(cd.clips, up, t, W, H));
  const [p, q, r] = [a, b, c].map((v) => apply(inv, v[0], v[1]));
  const cross = (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]);
  low.ik = { target: ctrl.id, tip: reach, bend: cross < 0 ? -1 : 1 };
  return { controller: ctrl.id };
}

/** The lower layer of the limb a layer is part of (either part, or the controller), or null. */
export const limbOf = (cd, id) => cd.clips.find((c) => c.ik && (c.id === id || c.parentId === id || c.ik.target === id)) || null;

/** Bend the joint to the other side. */
export function flipLimb(cd, id) {
  const low = limbOf(cd, id);
  if (low) low.ik = { ...low.ik, bend: low.ik.bend < 0 ? 1 : -1 };
}

/** Take the rig off, keeping the pose at comp time t (its parts stay linked to each other). */
export function unrigLimb(cd, id, t, W, H) {
  const low = limbOf(cd, id);
  if (!low) return;
  const up = byId(cd, low.parentId), ctrl = low.ik.target;
  const turns = [up, low].map((c) => c && limbTurn(cd.clips, c, t, W, H));
  low.ik = null;
  [up, low].forEach((c, i) => {
    if (turns[i] == null) return;
    delete c.keyframes?.rotation;
    if (c.expr) delete c.expr.rotation;
    c.transform.rotation = turns[i];
  });
  const used = cd.clips.some((c) => c.ik?.target === ctrl || c.parentId === ctrl);
  if (!used && byId(cd, ctrl)?.rig) cd.clips = cd.clips.filter((c) => c.id !== ctrl);
}

// ---- a ready-made character --------------------------------------------------------------------

export const CHARACTER_MOVES = [
  ['idle', 'Standing (breathing)'],
  ['wave', 'Waving'],
  ['walk', 'Walking on the spot'],
  ['jump', 'Jumping'],
  ['none', 'No movement (pose it yourself)'],
];
export const CHARACTER_COLORS = { skin: '#f2b48c', hair: '#3b2a24', top: '#2f6fed', bottom: '#2b2f3a', shoes: '#f5f5f5' };

// keyframes of one round of each move, in px of a 1080 px tall frame added to the standing pose.
// They repeat by an expression, so editing one round changes them all.
const S = 'easeInOut';
const wave = (n, ...v) => v.map((x, i) => [(n * i) / (v.length - 1), x]);
const MOVES = {
  idle: {
    body: { y: wave(2.4, 0, 8, 0) },
    head: { rotation: wave(4.8, -1.5, 1.5, -1.5) },
    handL: { x: wave(2.4, 0, -5, 0), y: wave(2.4, 0, 8, 0) },
    handR: { x: wave(2.4, 0, 5, 0), y: wave(2.4, 0, 8, 0) },
  },
  wave: {
    body: { y: wave(2.4, 0, 6, 0) },
    head: { rotation: wave(2.4, 3, 6, 3) },
    handL: { x: wave(2.4, 0, -5, 0) },
    handR: { x: wave(0.6, 95, 25, 95), y: wave(0.6, -360, -380, -360) },
  },
  walk: {
    bend: -1,
    body: { y: wave(0.5, 14, 0, 14) },
    torso: { rotation: wave(1, 3, 5, 3) },
    handL: { x: wave(1, 120, -50, 120), y: wave(1, -30, -10, -30) },
    handR: { x: wave(1, -120, 50, -120), y: wave(1, -10, -30, -10) },
    footL: { x: [[0, -80, 'easeIn'], [0.25, 15, 'easeOut'], [0.5, 95, 'linear'], [1, -80]], y: [[0, -8, S], [0.25, -75, S], [0.5, 0, 'linear'], [0.95, 0, S], [1, -8]], rotation: [[0, 35, S], [0.25, 10, S], [0.45, -14, S], [0.6, 0, 'linear'], [0.85, 0, 'easeIn'], [1, 35]] },
    footR: { half: 'footL' },
  },
  jump: {
    body: { y: [[0, 0, S], [0.35, 85, 'easeOut'], [0.7, -110, 'easeIn'], [1.05, 70, S], [1.4, 0, S], [1.8, 0]] },
    handL: { x: [[0, 0, S], [0.35, -40, S], [0.7, -70, S], [1.05, -20, S], [1.4, 0, S], [1.8, 0]], y: [[0, 0, S], [0.35, 10, 'easeOut'], [0.7, -330, 'easeIn'], [1.05, 0, S], [1.4, 0, S], [1.8, 0]] },
    handR: { mirror: 'handL' },
    footL: { y: [[0, 0, S], [0.38, 0, 'easeOut'], [0.7, -95, 'easeIn'], [1.02, 0, S], [1.8, 0]], rotation: [[0, 0, S], [0.38, 0, S], [0.7, 25, S], [1.02, 0, S], [1.8, 0]] },
    footR: { same: 'footL' },
  },
};

/** A little darker, so the arms stand out from the body. */
const darker = (hex) => (/^#[0-9a-f]{6}$/i.test(hex) ? `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.84).toString(16).padStart(2, '0')).join('')}` : hex);

const LOOP = 'loopOut("cycle")';
/** The same keyframes half a round later (the other leg). */
function halfLater(frames) {
  const n = frames[frames.length - 1][0], out = [];
  const at = (k) => frames.find((f) => Math.abs(f[0] - k) < 1e-6);
  const mid = at(n / 2);
  for (const [t, v, e] of frames.slice(0, -1)) out.push([(t + n / 2) % n, v, e]);
  out.sort((a, b) => a[0] - b[0]);
  if (out[0][0] > 1e-6) {
    // the round starts in the middle of a straight piece: where it is half way round
    let i = frames.findIndex((f) => f[0] > n / 2);
    const a = frames[i - 1], b = frames[i], k = (n / 2 - a[0]) / (b[0] - a[0]);
    out.unshift([0, a[1] + (b[1] - a[1]) * k, a[2]]);
  }
  out.push([n, mid ? mid[1] : out[0][1]]);
  return out;
}
function resolved(move, part) {
  const m = move[part];
  if (!m) return null;
  const from = (id, fn) => Object.fromEntries(Object.entries(move[id]).map(([k, f]) => [k, fn(k, f)]));
  if (m.same) return move[m.same];
  if (m.mirror) return from(m.mirror, (k, f) => (k === 'y' ? f : f.map(([t, v, e]) => [t, -v, e])));
  if (m.half) return from(m.half, (k, f) => halfLater(f));
  return m;
}

/**
 * Add a character to the project's compositions: head, torso, arms and legs as shape layers, the
 * limbs rigged to hand and foot controllers, and a Body controller that moves it all.
 * Returns the composition's id; put it on a timeline like any other.
 */
export function newCharacter(doc, { name = 'Character', move = 'idle', colors = {}, duration = 6, W, H }) {
  const id = newComp(doc, { name, duration });
  const nested = doc.comps.find((e) => e.id === id).nested;
  nested.tracks = [];
  const col = { ...CHARACTER_COLORS, ...colors };
  const unit = H / 1080;
  const at = {};
  const moves = MOVES[move] || {};
  const add = (key, kind, label, x, y, fields = {}) => {
    const track = makeTrack('video', { name: label });
    nested.tracks.unshift(track);
    const clip = makeClip(kind, { name: label, trackId: track.id, start: 0, duration, ...fields });
    clip.transform.x = (x * unit) / W;
    clip.transform.y = (y * unit) / H;
    nested.clips.push(clip);
    at[key] = clip.id;
    return clip;
  };
  const shape = (type, w, h, fill, more = {}) => ({ shape: { type, w, h, fill, stroke: '#ffffff', strokeWidth: 0, anim: 'none', ...more } });
  // a bar with round ends between two joints
  const bone = (key, label, x, y0, y1, w, fill) => add(key, 'shape', label, x, (y0 + y1) / 2, shape('rect', w, y1 - y0 + w, fill, { round: true, roRadius: w / 2 }));
  const px = (x, y) => [W / 2 + x * unit, H / 2 + y * unit];
  const child = (key, parent) => setParent(nested, at[key], at[parent], 0, W, H);
  const pivot = (key, x, y) => anchorAt(nested, at[key], px(x, y), 0, W, H);

  // from the back to the front
  const X = { shoulder: 92, hip: 44 }, Y = { neck: -232, shoulder: -188, elbow: -50, wrist: 84, hip: 48, knee: 232, ankle: 412 };
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? -1 : 1, where = side === 'L' ? 'left' : 'right';
    bone(`thigh${side}`, `Thigh ${where}`, s * X.hip, Y.hip, Y.knee, 72, col.bottom);
    bone(`shin${side}`, `Shin ${where}`, s * X.hip, Y.knee, Y.ankle, 60, col.bottom);
    add(`foot${side}`, 'shape', `Foot ${where}`, s * X.hip + (move === 'walk' ? 20 : s * 14), Y.ankle + 24, shape('rect', 106, 48, col.shoes, { round: true, roRadius: 22 }));
  }
  if (move === 'walk') arm('L');
  add('torso', 'shape', 'Torso', 0, -78, shape('rect', 200, 300, col.top, { round: true, roRadius: 76 }));
  add('neck', 'shape', 'Neck', 0, -238, shape('rect', 50, 80, col.skin, { round: true, roRadius: 24 }));
  add('head', 'shape', 'Head', 0, -342, shape('circle', 178, 194, col.skin));
  add('hair', 'shape', 'Hair', 0, -398, shape('path', 200, 112, col.hair, { closed: true, points: [
    { x: -0.5, y: 0.42, ix: 0.02, iy: 0.1, ox: -0.02, oy: -0.62 }, { x: 0, y: -0.5, ix: -0.3, iy: 0, ox: 0.3, oy: 0 },
    { x: 0.5, y: 0.42, ix: 0.02, iy: -0.62, ox: -0.02, oy: 0.1 }, { x: 0.18, y: 0.02, ix: 0.16, iy: 0.02, ox: -0.2, oy: 0.06 },
  ] }));
  for (const [key, label, x] of [['eyeL', 'Eye left', -34], ['eyeR', 'Eye right', 34]]) {
    const eye = add(key, 'shape', label, x + (move === 'walk' ? 22 : 0), -344, shape('circle', 18, 24, '#1d1d22'));
    // blinks every three seconds
    eye.keyframes['shape.h'] = [[0, 24], [2.7, 24], [2.78, 3], [2.88, 24], [3, 24]].map(([t, v]) => ({ t, v, ease: 'linear' }));
    eye.expr = { 'shape.size': { code: LOOP, on: true } };
  }
  add('mouth', 'shape', 'Mouth', move === 'walk' ? 22 : 0, -296, shape('path', 52, 20, 'transparent', { closed: false, stroke: '#1d1d22', strokeWidth: 7, cap: 'round', points: [{ x: -0.5, y: -0.4, ix: 0, iy: 0, ox: 0.2, oy: 0.9 }, { x: 0.5, y: -0.4, ix: -0.2, iy: 0.9, ox: 0, oy: 0 }] }));
  if (move !== 'walk') arm('L');
  arm('R');
  function arm(side) {
    const s = side === 'L' ? -1 : 1, where = side === 'L' ? 'left' : 'right';
    bone(`fore${side}`, `Forearm ${where}`, s * X.shoulder, Y.elbow, Y.wrist, 46, col.skin);
    add(`hand${side}`, 'shape', `Hand ${where}`, s * X.shoulder, Y.wrist + 20, shape('circle', 62, 66, col.skin));
    bone(`arm${side}`, `Upper arm ${where}`, s * X.shoulder, Y.shoulder, Y.elbow, 58, darker(col.top));
  }

  add('body', 'null', 'Body controller', 0, Y.hip);
  for (const key of ['eyeL', 'eyeR', 'mouth', 'hair']) child(key, 'head');
  pivot('head', 0, Y.neck - 14);
  child('head', 'neck');
  pivot('neck', 0, Y.neck + 20);
  child('neck', 'torso');
  pivot('torso', 0, Y.hip);
  child('torso', 'body');
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? -1 : 1, where = side === 'L' ? 'left' : 'right';
    child(`thigh${side}`, 'body');
    child(`arm${side}`, 'torso');
    const limb = (key, label, upper, lower, x, joints) => {
      const r = rigLimb(nested, { upper: at[upper], lower: at[lower], joints: joints.map((y) => px(x, y)), t: 0, W, H, name: label });
      at[key] = r.controller;
      return byId(nested, at[lower]);
    };
    // knees bend outwards when it stands, forwards when it walks; elbows bend outwards
    limb(`ctrlFoot${side}`, `Foot controller ${where}`, `thigh${side}`, `shin${side}`, s * X.hip, [Y.hip, Y.knee, Y.ankle]).ik.bend = move === 'walk' ? 1 : s;
    const fore = limb(`ctrlHand${side}`, `Hand controller ${where}`, `arm${side}`, `fore${side}`, s * X.shoulder, [Y.shoulder, Y.elbow, Y.wrist]);
    fore.ik.bend = move === 'walk' ? -1 : -s;
    child(`hand${side}`, `fore${side}`);
    // feet stay flat: they hang on their controller, not on the shin
    pivot(`foot${side}`, s * X.hip, Y.ankle);
    child(`foot${side}`, `ctrlFoot${side}`);
    child(`ctrlHand${side}`, 'body');
    // a relaxed pose: the hands a little lower than the arms are long, the body a little down
    const hand = byId(nested, at[`ctrlHand${side}`]);
    hand.transform.x += (s * 26 * unit) / W;
    hand.transform.y -= (10 * unit) / H;
  }
  byId(nested, at.body).transform.y += (4 * unit) / H;

  for (const [part, key] of [['body', 'body'], ['head', 'head'], ['torso', 'torso'], ['handL', 'ctrlHandL'], ['handR', 'ctrlHandR'], ['footL', 'ctrlFootL'], ['footR', 'ctrlFootR']]) {
    const set = resolved(moves, part);
    if (!set) continue;
    const c = byId(nested, at[part === key ? part : key]);
    for (const [prop, frames] of Object.entries(set)) {
      const size = prop === 'x' ? unit / W : prop === 'y' ? unit / H : 1;
      const base = valueAt(c, prop, 0);
      c.keyframes[prop] = frames.map(([t, v, e]) => ({ t, v: base + v * size, ease: e || S }));
      (c.expr ||= {})[prop === 'x' || prop === 'y' ? 'position' : prop] = { code: LOOP, on: true };
    }
  }
  return id;
}
