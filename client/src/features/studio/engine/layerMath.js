/*
 * 2D affine maths for Advanced mode layers: parenting, anchor points and the pick whip.
 * A matrix is [a, b, c, d, e, f], the same order canvas ctx.transform() takes.
 */
import { animatedState } from '../model';

export const IDENTITY = [1, 0, 0, 1, 0, 0];
const FULL = { x: 0, y: 0, w: 1, h: 1 };

export const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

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

/** Back to translate / rotate / scale. Exact here because layers only scale uniformly (flips aside). */
export function decompose(m) {
  const sx = Math.hypot(m[0], m[1]) || 1e-9;
  return { x: m[4], y: m[5], rot: Math.atan2(m[1], m[0]), sx, sy: (m[0] * m[3] - m[1] * m[2]) / sx };
}

/** A layer's pose in comp pixels at clip-local time lt. rx / ry is where its centre sits untouched. */
export function layerPose(clip, lt, W, H) {
  const { transform: tr } = animatedState(clip, lt);
  const box = clip.box || FULL;
  const rx = (box.x + box.w / 2) * W, ry = (box.y + box.h / 2) * H;
  return {
    rx, ry,
    cx: rx + tr.x * W,
    cy: ry + tr.y * H,
    rot: (tr.rotation * Math.PI) / 180,
    sx: tr.scale * (tr.flipH ? -1 : 1),
    sy: tr.scale * (tr.flipV ? -1 : 1),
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
  const q = layerPose(p, Math.max(0, Math.min(p.duration, t - p.start)), W, H);
  const own = mul(trs(q.cx, q.cy, q.rot, q.sx, q.sy), [1, 0, 0, 1, -q.ax - q.rx, -q.ay - q.ry]);
  return mul(parentMatrix(clips, p, t, W, H, depth + 1), own);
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

// ---- luma mattes ---------------------------------------------------------------------------

let lumaReady = null;
/** A CSS filter that turns brightness into alpha (an SVG luminanceToAlpha), or null where canvas can't use it. */
export function lumaFilter() {
  if (lumaReady !== null) return lumaReady;
  lumaReady = false;
  if (typeof document === 'undefined') return lumaReady;
  const probe = document.createElement('canvas').getContext('2d');
  if (!probe || !('filter' in probe)) return lumaReady;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.position = 'absolute';
  svg.innerHTML = '<filter id="capflow-luma" color-interpolation-filters="sRGB"><feColorMatrix type="luminanceToAlpha"/></filter>';
  document.body.appendChild(svg);
  lumaReady = 'url(#capflow-luma)';
  return lumaReady;
}

const CHANNELS = {
  r: '1 0 0 0 0  1 0 0 0 0  1 0 0 0 0  0 0 0 0 1',
  g: '0 1 0 0 0  0 1 0 0 0  0 1 0 0 0  0 0 0 0 1',
  b: '0 0 1 0 0  0 0 1 0 0  0 0 1 0 0  0 0 0 0 1',
  alpha: '0 0 0 1 0  0 0 0 1 0  0 0 0 1 0  0 0 0 0 1',
};
let channelReady = null;
/** A CSS filter showing one channel as greys (viewer channel view), or null where canvas can't use it. */
export function channelFilter(ch) {
  if (!CHANNELS[ch] || typeof document === 'undefined' || lumaFilter() === false) return null;
  if (!channelReady) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.style.position = 'absolute';
    svg.innerHTML = Object.entries(CHANNELS).map(([k, m]) => `<filter id="capflow-ch-${k}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${m}"/></filter>`).join('');
    document.body.appendChild(svg);
    channelReady = true;
  }
  return `url(#capflow-ch-${ch})`;
}

/** Slow path for browsers without canvas filters: rewrite alpha from brightness in place. */
export function lumaToAlpha(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i + 3] = (0.2125 * d[i] + 0.7154 * d[i + 1] + 0.0721 * d[i + 2]) * (d[i + 3] / 255);
    d[i] = d[i + 1] = d[i + 2] = 0;
  }
  ctx.putImageData(img, 0, 0);
}
