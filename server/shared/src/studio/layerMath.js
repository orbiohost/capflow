/*
 * 2D affine maths for Advanced mode layers: parenting, anchor points and the pick whip.
 * A matrix is [a, b, c, d, e, f], the same order canvas ctx.transform() takes.
 */
import { animatedState, ease, sectionOff, valueAt } from './model.js';
import { curveBetween, curveDirection, degrees, pathKeys } from './motionPath.js';

export const IDENTITY = [1, 0, 0, 1, 0, 0];
const FULL = { x: 0, y: 0, w: 1, h: 1 };

export const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

/** A direction (no shift) through a matrix. */
export const applyDir = (m, x, y) => [m[0] * x + m[2] * y, m[1] * x + m[3] * y];

export function invert(m) {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-9;
  const a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

export const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** translate(x, y) · rotate(rot) · scale(sx, sy) */
export function trs(x, y, rot, sx, sy) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [c * sx, s * sx, -s * sy, c * sy, x, y];
}

/**
 * Back to translate · rotate · scale · skew. sh is the skew a turned layer gets from a parent that is
 * scaled unevenly: the matrix [1, 0, sh, 1, 0, 0] after the scale. 0 everywhere else.
 */
export function decompose(m) {
  const sx = Math.hypot(m[0], m[1]) || 1e-9;
  const sh = (m[0] * m[2] + m[1] * m[3]) / (sx * sx);
  return { x: m[4], y: m[5], rot: Math.atan2(m[1], m[0]), sx, sy: (m[0] * m[3] - m[1] * m[2]) / sx, sh: Math.abs(sh) < 1e-9 ? 0 : sh };
}

/** A layer's pose in comp pixels at clip-local time lt. rx / ry is where its centre sits untouched. */
export function layerPose(clip, lt, W, H, turn) {
  const { transform: tr } = animatedState(clip, lt, W, H);
  turn ??= orientTurn(clip, lt, W, H);
  if (turn != null) tr.rotation = turn;
  const box = clip.box || FULL;
  const rx = (box.x + box.w / 2) * W, ry = (box.y + box.h / 2) * H;
  return {
    rx, ry,
    cx: rx + tr.x * W,
    cy: ry + tr.y * H,
    rot: (tr.rotation * Math.PI) / 180,
    sx: tr.scale * (tr.flipH ? -1 : 1),
    sy: tr.scaleY * (tr.flipV ? -1 : 1),
    ax: (tr.ax || 0) * W,
    ay: (tr.ay || 0) * H,
  };
}

/**
 * What a layer's parent chain does to it, at comp time t. An untouched parent is the identity, so
 * linking a layer to a parent that hasn't moved changes nothing.
 */
export function parentMatrix(clips, clip, t, W, H, depth = 0) {
  if (!clip?.parentId || depth > 16) return IDENTITY;
  const p = clips.find((c) => c.id === clip.parentId);
  if (!p) return IDENTITY;
  const q = layerPose(p, Math.max(0, Math.min(p.duration, t - p.start)), W, H, limbTurn(clips, p, t, W, H, depth + 1));
  const own = mul(trs(q.cx, q.cy, q.rot, q.sx, q.sy), [1, 0, 0, 1, -q.ax - q.rx, -q.ay - q.ry]);
  return mul(parentMatrix(clips, p, t, W, H, depth + 1), own);
}

// ---- facing the way it moves (auto-orient) -----------------------------------------------------

/** Which way the layer is going at local time lt, in degrees (0 = right), or null when it never moves. */
export function travelAngle(clip, lt, W, H) {
  const exprOn = clip.expr?.position?.code && clip.expr.position.on !== false;
  const keys = exprOn ? [] : pathKeys(clip);
  const paired = keys.length > 1 && keys.length === clip.keyframes.x.length && keys.length === clip.keyframes.y.length;
  if (paired) {
    // straight from the line itself, so it also has a direction where the layer stands still for a moment
    const dir = (i, u) => {
      const a = keys[i], b = keys[i + 1];
      const curve = curveBetween(clip, 'x', a.x, b.x);
      const d = curve ? curveDirection(curve, u) : [b.x.v - a.x.v, b.y.v - a.y.v];
      return Math.hypot(d[0], d[1]) > 1e-7 && (curve ? curve.total > 1e-6 : true) ? degrees(d[0], d[1], W, H) : null;
    };
    let i = keys.findIndex((k, n) => n > 0 && lt <= k.t) - 1;
    if (i < 0) i = lt <= keys[0].t ? 0 : keys.length - 2;
    const a = keys[i], b = keys[i + 1], span = b.t - a.t;
    const u = lt <= a.t ? 0 : lt >= b.t ? 1 : ease(a.x.ease, (lt - a.t) / span, span);
    const here = dir(i, u);
    if (here != null) return here;
    // waiting between two moves: it keeps facing the way it arrived
    for (let n = i - 1; n >= 0; n--) if (dir(n, 1) != null) return dir(n, 1);
    for (let n = i + 1; n < keys.length - 1; n++) if (dir(n, 0) != null) return dir(n, 0);
    return null;
  }
  if (!exprOn && !(clip.keyframes?.x?.length > 1) && !(clip.keyframes?.y?.length > 1)) return null;
  for (const h of [1e-3, 0.01, 0.05, 0.25, 1, 4, 20]) {
    const p = Math.max(0, lt - h), q = Math.min(clip.duration, lt + h);
    const dx = valueAt(clip, 'x', q) - valueAt(clip, 'x', p), dy = valueAt(clip, 'y', q) - valueAt(clip, 'y', p);
    if (Math.hypot(dx, dy) > 1e-6) return degrees(dx, dy, W, H);
  }
  return null;
}

/** The rotation of a layer that faces along its path (clip.orient === true; 'camera' is the 3D scene's), its own rotation added; null for other layers. */
export function orientTurn(clip, lt, W, H) {
  if (clip?.orient !== true || sectionOff(clip, 'motion')) return null;
  const a = travelAngle(clip, lt, W, H);
  return a == null ? null : a + valueAt(clip, 'rotation', lt);
}

/** The rotation a layer has instead of its own at comp time t: part of a limb, or along its path. Or null. */
export const turnOf = (clips, clip, t, W, H) =>
  limbTurn(clips, clip, t, W, H) ?? orientTurn(clip, Math.max(0, Math.min(clip.duration, t - clip.start)), W, H);

// ---- limbs that follow a controller (two-bone IK) ----------------------------------------------

const { acos, atan2, hypot } = Math;
const angleOf = (v) => atan2(v[1], v[0]);
const turned = ([x, y], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

/**
 * A rigged limb is an upper layer and a lower one parented to it. The lower layer holds
 * `ik: { target, tip: [x, y], bend }`: the layer its tip (the wrist, as fractions of the frame from
 * its centre) reaches for, and the side the joint bends to (1 or -1). The joints are the two
 * layers' anchor points. Both rotations are worked out here at any time t (law of cosines), never
 * stored, so moving the controller or the body bends the limb, and expressions on either count.
 *
 * Returns the rotation in degrees `clip` has as part of a limb at comp time t, or null.
 */
export function limbTurn(clips, clip, t, W, H, depth = 0) {
  if (!clip || depth > 12) return null;
  const low = clip.ik ? clip : clips.find((c) => c.ik && c.parentId === clip.id);
  if (!low || low.ik.off) return null;
  const up = low === clip ? clips.find((c) => c.id === low.parentId) : clip;
  const goal = clips.find((c) => c.id === low.ik.target);
  // a controller that hangs on the limb itself would chase its own tail
  if (!up || !goal || goal === up || goal === low || makesCycle(clips, up.id, goal.id)) return null;
  const poseAt = (c) => layerPose(c, Math.max(0, Math.min(c.duration, t - c.start)), W, H);
  const u = poseAt(up), l = poseAt(low), g = poseAt(goal);
  const world = apply(parentMatrix(clips, goal, t, W, H, depth + 1), g.cx, g.cy);
  const aim = apply(invert(parentMatrix(clips, up, t, W, H, depth + 1)), world[0], world[1]);
  const d = [aim[0] - u.cx, aim[1] - u.cy];
  // the two bones as they are drawn before either layer turns, in the upper layer's parent space
  const v1 = [(l.cx - u.rx - u.ax) * u.sx, (l.cy - u.ry - u.ay) * u.sy];
  const v2 = [(low.ik.tip[0] * W - l.ax) * l.sx * u.sx, (low.ik.tip[1] * H - l.ay) * l.sy * u.sy];
  const a = hypot(v1[0], v1[1]), b = hypot(v2[0], v2[1]);
  if (a < 1e-6 || b < 1e-6) return null;
  // out of reach: the limb stretches straight towards the controller
  const reach = Math.max(Math.abs(a - b), Math.min(a + b, hypot(d[0], d[1])));
  const bend = acos(Math.max(-1, Math.min(1, (reach * reach - a * a - b * b) / (2 * a * b)))) * (low.ik.bend < 0 ? -1 : 1);
  const lower = bend + angleOf(v1) - angleOf(v2); // in parent space
  let turn;
  if (clip === low) turn = u.sx * u.sy < 0 ? -lower : lower; // a mirrored upper layer turns its children the other way
  else {
    const v = turned(v2, lower);
    turn = angleOf(d) - angleOf([v1[0] + v[0], v1[1] + v[1]]);
  }
  return (atan2(Math.sin(turn), Math.cos(turn)) * 180) / Math.PI;
}

/** Would linking `id` to `parentId` make a loop? */
export function makesCycle(clips, id, parentId) {
  let p = parentId;
  for (let i = 0; p && i < 64; i++) {
    if (p === id) return true;
    p = clips.find((c) => c.id === p)?.parentId;
  }
  return false;
}

/** How big the layer's media is drawn before its transform (comp pixels), as the compositor does. */
export function drawnSize(clip, media, W, H) {
  const box = clip.box || { x: 0, y: 0, w: 1, h: 1 };
  const bw = box.w * W, bh = box.h * H;
  const sw = media?.width || W, sh = media?.height || H;
  let fx = bw / sw, fy = bh / sh;
  const fit = clip.fit || 'contain';
  if (fit === 'contain') fx = fy = Math.min(fx, fy);
  else if (fit === 'cover') fx = fy = Math.max(fx, fy);
  else if (fit === 'width') fy = fx;
  else if (fit === 'height') fx = fy;
  return { dw: sw * fx, dh: sh * fy };
}
