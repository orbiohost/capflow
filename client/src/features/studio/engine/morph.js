/*
 * AI morph for the Morph transition pack, on the viewer's own device.
 *
 * Two stages, like a match-cut morph in a desktop editor:
 *  1. Align: where does shot A's content sit in shot B? A brute-force search over small
 *     (48 x 27) luma thumbnails finds the shift that best lines the two shots up. Through the
 *     transition both shots glide towards each other by that shift (A by t of it, B from 1 - t
 *     of it), so the subject travels from its place in A to its place in B. When no shift lines
 *     them up clearly better than standing still (unrelated shots), nothing moves.
 *  2. Morph: on the aligned pair, the GPU optical-flow interpolator (retime.js) pairs up every
 *     pixel with its counterpart and warps both towards each other, so shapes melt into their
 *     counterparts instead of fading. Where nothing matches it blends, so it degrades to a
 *     dissolve rather than tearing.
 *
 * When both shots show a face, the face-mesh morph (engine/faceMorph.js) is used instead: it
 * lines up eyes, mouth and jaw exactly, which no general motion search can guarantee.
 *
 * It has its own interpolators (one per output size, at most two), separate from the preview's
 * clip retimer, so a morph never disturbs the frames that one has cached.
 */
import { createRetimer } from './retime';
import { perfProfile } from './perf';
import { faceMorphFrame } from './faceMorph';

const pool = new Map(); // "WxH" -> Retimer | null
let seq = 0;

function retimerFor(w, h) {
  const key = `${w}x${h}`;
  if (pool.has(key) && !pool.get(key)?.lost) return pool.get(key);
  if (pool.size >= 2) {
    // drop the least recently made one (e.g. the transition-thumbnail size)
    const [oldKey, old] = pool.entries().next().value;
    old?.gl?.getExtension('WEBGL_lose_context')?.loseContext();
    pool.delete(oldKey);
  }
  const r = createRetimer();
  if (r) {
    // after alignment the leftover motion is moderate, but still larger than between two video
    // frames: search from a smaller top level with the widest window
    r.coarsest = 16;
    r.maxLevels = 7;
    r.coarseRadius = 6;
  }
  pool.set(key, r);
  return r;
}

/* ---- stage 1: global alignment ------------------------------------------------------------ */

const SW = 48, SH = 27;
const MAX_SHIFT = 0.6; // of the frame, each way
let thumb = null;

function lumaOf(img) {
  thumb ||= document.createElement('canvas');
  thumb.width = SW;
  thumb.height = SH;
  const g = thumb.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, SW, SH);
  const d = g.getImageData(0, 0, SW, SH).data;
  const out = new Float32Array(SW * SH);
  for (let i = 0; i < out.length; i++) out[i] = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
  return out;
}

/**
 * How well A lines up with B looked up at +shift: zero-mean normalised cross-correlation over the
 * overlap (1 = same structure, 0 = unrelated or flat), times sqrt(overlap share) so a match has to
 * cover enough of the frame. Flat overlaps (only background) score 0, so they can't win by default.
 */
function score(la, lb, dx, dy) {
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  const x0 = Math.max(0, -dx), x1 = Math.min(SW, SW - dx);
  const y0 = Math.max(0, -dy), y1 = Math.min(SH, SH - dy);
  for (let y = y0; y < y1; y++) {
    const ra = y * SW, rb = (y + dy) * SW + dx;
    for (let x = x0; x < x1; x++) {
      const a = la[ra + x], b = lb[rb + x];
      sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
      n++;
    }
  }
  if (n < 8) return 0;
  const va = saa - (sa * sa) / n, vb = sbb - (sb * sb) / n;
  if (va < n * 4 || vb < n * 4) return 0; // (nearly) flat: nothing to line up
  return ((sab - (sa * sb) / n) / Math.sqrt(va * vb)) * Math.sqrt(n / (SW * SH));
}

/**
 * Where A's content is in B, as a fraction of the frame ({ dx, dy }); { 0, 0 } when no shift
 * clearly lines them up better than standing still. Bigger moves have to be clearly better, so a
 * talking head that barely moved stays put while a subject that crossed the frame is followed.
 */
export function alignShots(A, B) {
  const la = lumaOf(A), lb = lumaOf(B);
  const still = score(la, lb, 0, 0);
  let best = { dx: 0, dy: 0, s: still };
  const mx = Math.round(SW * MAX_SHIFT), my = Math.round(SH * MAX_SHIFT);
  for (let dy = -my; dy <= my; dy++) {
    for (let dx = -mx; dx <= mx; dx++) {
      if (!dx && !dy) continue;
      const s = score(la, lb, dx, dy) * (1 - 0.12 * Math.hypot(dx / SW, dy / SH)); // prefer small moves
      if (s > best.s) best = { dx, dy, s };
    }
  }
  if (best.s < 0.3 || best.s < still + 0.08) return { dx: 0, dy: 0 };
  return { dx: best.dx / SW, dy: best.dy / SH };
}

/* ---- stage 2: optical-flow morph on the aligned pair ----------------------------------------- */

const work = {};
function canvasFor(key, w, h) {
  const c = (work[key] ||= document.createElement('canvas'));
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return c;
}

/**
 * img shifted by (ox, oy) pixels. The strip uncovered at the edge repeats the picture's edge
 * pixels outwards (like texture clamping): no mirrored copies of the subject appear there.
 */
function shifted(key, img, ox, oy, w, h) {
  ox = Math.round(ox);
  oy = Math.round(oy);
  if (!ox && !oy) return img;
  const c = canvasFor(key, w, h);
  const g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.imageSmoothingEnabled = true;
  g.clearRect(0, 0, w, h);
  g.drawImage(img, ox, oy, w, h);
  // sideways gaps: stretch the first / last column of the picture
  if (ox > 0) g.drawImage(img, 0, 0, 1, h, 0, oy, ox, h);
  if (ox < 0) g.drawImage(img, w - 1, 0, 1, h, w + ox, oy, -ox, h);
  // then top / bottom gaps (corners included): stretch the edge row of what's drawn so far
  if (oy > 0) g.drawImage(c, 0, oy, w, 1, 0, 0, w, oy);
  if (oy < 0) g.drawImage(c, 0, h + oy - 1, w, 1, 0, h + oy, w, -oy);
  return c;
}

/**
 * The morphed in-between of A and B at t (0..1), or null when this device can't (no WebGL2 /
 * float render targets, or a low-end GPU while playing): the caller then dissolves instead.
 * `live`: drawn during playback, where weaker GPUs estimate motion at a smaller size.
 * The returned canvas is reused by the next call: draw it right away.
 */
export function morphFrame(A, B, t, { live = false } = {}) {
  if (!A || !B) return null;
  const w = A.width, h = A.height;
  if (!w || !h) return null;
  let scale = 1;
  if (live) {
    const q = perfProfile().flowPlaying;
    if (q === 'blend') return null;
    if (q === 'half') scale = 0.6;
  }
  const k = Math.min(1, Math.max(0, t));
  // a face in both shots: morph the face mesh (cheap on the GPU, so also while playing)
  const face = faceMorphFrame(A, B, k);
  if (face) return face;
  const r = retimerFor(w, h);
  if (!r?.flowOk) return null;
  const { dx, dy } = alignShots(A, B);
  // A's content travels towards its place in B; B's arrives from where it was in A
  const a = shifted('mA', A, dx * w * k, dy * h * k, w, h);
  const b = shifted('mB', B, -dx * w * (1 - k), -dy * h * (1 - k), w, h);
  // fresh keys every call: both layers are redrawn each frame, so nothing may be reused from cache
  const id = ++seq;
  return r.render(a, b, k, 'flow', `mA${id}`, `mB${id}`, scale);
}
