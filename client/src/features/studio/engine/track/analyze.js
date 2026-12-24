/*
 * Motion tracking and AI analysis of a layer's footage, all on the user's device: frames are
 * decoded with WebCodecs (mediabunny), tracking runs in a Web Worker (see Tracker below), face
 * landmarks and the Roto Brush run on MediaPipe (GPU when it can).
 *
 * Every result is keyed by the layer's own time (lt, seconds from its in point), with positions in
 * the source frame's 0..1 space (u, v), so it can be applied to any layer later (advanced/tracking.js).
 */
import { sampleFrames, faceLandmarks, loadFaceLandmarker } from '../ai';
import { sourceTimeAt } from '../../model';
import * as klt from './klt';
import { fitHomography, goodFeatures, lkTrackChecked, pyramid, ransac, toGray } from './klt';
import { planarTracker, surfacePoint } from './planar';
import { traceOutlines } from '../three/scene3d';

const ANALYSIS_WIDTH = 640;

// ---- the worker (with a same-thread fallback) ----------------------------------------------

// klt.js and planar.js have no imports, so the bundler can ship them as plain files; the worker is a small module
// built here that imports it from there (bundlers copy worker files verbatim, which breaks imports)
const KLT_URL = new URL('./klt.js', import.meta.url).href;
const PLANAR_URL = new URL('./planar.js', import.meta.url).href;
const WORKER_SOURCE = `
import * as klt from ${JSON.stringify(KLT_URL)};
import { planarTracker } from ${JSON.stringify(PLANAR_URL)};
const { goodFeatures, lkTrackChecked, pyramid, ransac } = klt;
let prev = null, cur = null, planar = null;
self.onmessage = (e) => {
  const { id, cmd } = e.data;
  try {
    let result = null;
    if (cmd === 'ping') result = true;
    else if (cmd === 'frame') { prev = cur; cur = pyramid(new Float32Array(e.data.gray), e.data.w, e.data.h); result = true; }
    else if (cmd === 'track') result = prev && cur ? e.data.points.map(([x, y]) => { const r = lkTrackChecked(prev, cur, x, y); return [r.x, r.y, r.ok ? 1 : 0]; }) : [];
    else if (cmd === 'features') result = cur ? goodFeatures(cur[0], e.data.box, e.data.max, e.data.minDist) : [];
    else if (cmd === 'fit') result = ransac(e.data.src, e.data.dst, e.data.kind, e.data.tol);
    else if (cmd === 'surfaceStart') result = (planar ||= planarTracker(klt)).start(e.data.surface, e.data.poly, { mesh: e.data.mesh });
    else if (cmd === 'surfaceNext') result = planar.next(e.data.surface, prev, cur, e.data.holes);
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};`;

export class Tracker {
  /** A tracker on a worker thread when that starts within a few seconds, else on this thread. */
  static async create() {
    const T = new Tracker();
    try {
      const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
      const worker = new Worker(url, { type: 'module' });
      T.worker = worker;
      worker.onmessage = (e) => {
        const p = T.waiting.get(e.data.id);
        if (!p) return;
        T.waiting.delete(e.data.id);
        if (e.data.error) p.reject(new Error(e.data.error));
        else p.resolve(e.data.result);
      };
      const ok = await Promise.race([
        T.call('ping', {}),
        new Promise((resolve) => {
          worker.onerror = () => resolve(false);
          setTimeout(() => resolve(false), 5000);
        }),
      ]);
      URL.revokeObjectURL(url);
      if (ok !== true) throw new Error('worker did not start');
      worker.onerror = (e) => console.error('[track] worker error', e.message);
    } catch (e) {
      console.warn('[track] tracking on the main thread:', e.message);
      T.worker?.terminate();
      T.worker = null;
      T.waiting.clear();
    }
    return T;
  }

  constructor() {
    this.seq = 0;
    this.waiting = new Map();
    this.worker = null;
    this.local = { prev: null, cur: null };
  }

  call(cmd, data, transfer) {
    if (!this.worker) return Promise.resolve(this.runLocal(cmd, data));
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.worker.postMessage({ id, cmd, ...data }, transfer || []);
    });
  }

  runLocal(cmd, d) {
    const L = this.local;
    if (cmd === 'ping') return true;
    if (cmd === 'frame') {
      L.prev = L.cur;
      L.cur = pyramid(new Float32Array(d.gray), d.w, d.h);
      return true;
    }
    if (cmd === 'track') return L.prev ? d.points.map(([x, y]) => { const r = lkTrackChecked(L.prev, L.cur, x, y); return [r.x, r.y, r.ok ? 1 : 0]; }) : [];
    if (cmd === 'features') return L.cur ? goodFeatures(L.cur[0], d.box, d.max, d.minDist) : [];
    if (cmd === 'fit') return ransac(d.src, d.dst, d.kind, d.tol);
    if (cmd === 'surfaceStart') return (L.planar ||= planarTracker(klt)).start(d.surface, d.poly, { mesh: d.mesh });
    if (cmd === 'surfaceNext') return L.planar.next(d.surface, L.prev, L.cur, d.holes);
    return null;
  }

  frame(canvas) {
    const w = canvas.width, h = canvas.height;
    const rgba = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    const gray = toGray(rgba, w, h);
    return this.call('frame', { gray: gray.buffer, w, h }, [gray.buffer]);
  }

  dispose() {
    this.worker?.terminate();
    for (const p of this.waiting.values()) p.reject(new Error('cancelled'));
    this.waiting.clear();
  }
}

/** Layer-local times from..to at the comp frame rate, with the source times they show. */
function frameTimes(clip, from, to, fps) {
  const lts = [];
  for (let lt = Math.max(0, from); lt < Math.min(clip.duration, to) - 1e-6; lt += 1 / fps) lts.push(lt);
  return { lts, src: lts.map((lt) => Math.max(0, sourceTimeAt(clip, lt))) };
}

/** The layer's frames from..to (layer time) at the comp's frame rate, small, for analysis. */
export async function* layerFrames(clip, from, to, fps, width = ANALYSIS_WIDTH) {
  const { lts, src } = frameTimes(clip, from, to, fps);
  let i = 0;
  for await (const f of sampleFrames(clip.mediaId, src, width)) {
    yield { lt: lts[i], canvas: f.canvas, w: f.width, h: f.height, i, n: lts.length };
    i++;
  }
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[s.length >> 1] : 0;
};
const check = (signal) => {
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
};

// ---- point tracking (1, 2 or 4 track points) -------------------------------------------------

/**
 * Track points (u, v) from layer time `from` to `to`. Each track point follows the features
 * around it (median of their motion, re-found every frame), which is steadier than one pixel.
 * Returns [{ data: [[lt, u, v, confidence]] }] per point.
 */
export async function trackPoints(clip, points, { from, to, fps, region = 0.05, onProgress, signal }) {
  const T = await Tracker.create();
  const out = points.map(() => ({ data: [] }));
  let pos = null;
  let feats = [];
  try {
    for await (const f of layerFrames(clip, from, to, fps)) {
      check(signal);
      if (!f.canvas) continue;
      await T.frame(f.canvas);
      const R = region * f.w;
      if (!pos) pos = points.map(([u, v]) => [u * f.w, v * f.h]);
      else {
        const moved = await T.call('track', { points: feats.flat() });
        let k = 0;
        pos = pos.map((p, i) => {
          const list = feats[i];
          const dx = [], dy = [];
          for (let j = 0; j < list.length; j++, k++) {
            const r = moved[k];
            if (r?.[2]) (dx.push(r[0] - list[j][0]), dy.push(r[1] - list[j][1]));
          }
          out[i].conf = dx.length / Math.max(1, list.length);
          return dx.length ? [p[0] + median(dx), p[1] + median(dy)] : p;
        });
      }
      pos.forEach((p, i) => out[i].data.push([f.lt, p[0] / f.w, p[1] / f.h, out[i].conf ?? 1]));
      // features for the next step, around each point where it is now
      feats = await Promise.all(pos.map((p) => T.call('features', { box: { x0: p[0] - R, y0: p[1] - R, x1: p[0] + R, y1: p[1] + R }, max: 40, minDist: 4 })));
      feats = feats.map((list, i) => (list.length ? list : [pos[i]]));
      onProgress?.((f.i + 1) / f.n);
    }
  } finally {
    T.dispose();
  }
  return out;
}

// ---- surfaces (Mocha style): flat or bending, with things passing in front --------------------

const boxOf = (pts) => ({ x0: Math.min(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), x1: Math.max(...pts.map((p) => p[0])), y1: Math.max(...pts.map((p) => p[1])) });
const areaOf = (pts) => Math.abs(pts.reduce((s, p, i) => s + p[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * p[1], 0)) / 2;

/**
 * Follow surfaces, each given by an outline (u, v) at `from` (planar.js says how).
 *   shapes   [{ id, poly: [[u, v]], mesh }]  mesh: cells along each side for a bending surface, 0 = flat
 *   covers   lt => [[[u, v]]]: outlines of what is in front of them at that time
 * Of several shapes that overlap, the smaller is taken to be in front.
 * Returns { times, seen: { id: [bool] }, at(id, i, [u, v]) }: where a point of the first frame is in
 * frame i; seen is false where everything was covered and the last motion was carried on.
 */
export async function trackSurfaces(clip, shapes, { from, to, fps, covers = null, onProgress, signal }) {
  const T = await Tracker.create();
  const order = [...shapes].sort((a, b) => areaOf(a.poly) - areaOf(b.poly));
  const times = [], states = {}, box = {}, polys = {}, seen = {};
  let w = 0, h = 0;
  const px = (poly) => poly.map(([u, v]) => [u * w, v * h]);
  try {
    for await (const f of layerFrames(clip, from, to, fps)) {
      check(signal);
      if (!f.canvas) continue;
      const first = !times.length;
      (w = f.w), (h = f.h);
      await T.frame(f.canvas);
      const front = (covers?.(f.lt) || []).map(px);
      for (const s of order) {
        if (first) {
          polys[s.id] = px(s.poly);
          box[s.id] = boxOf(polys[s.id]);
          states[s.id] = [];
          seen[s.id] = [];
          await T.call('surfaceStart', { surface: s.id, poly: polys[s.id], mesh: s.mesh || 0 });
        }
        const r = await T.call('surfaceNext', { surface: s.id, holes: front });
        states[s.id].push(r);
        seen[s.id].push(r.seen);
        front.push(polys[s.id].map((p) => surfacePoint(r, box[s.id], s.mesh, p)));
      }
      times.push(f.lt);
      onProgress?.((f.i + 1) / f.n);
    }
  } finally {
    T.dispose();
  }
  const mesh = Object.fromEntries(shapes.map((s) => [s.id, s.mesh || 0]));
  return {
    times, seen,
    at: (id, i, [u, v]) => {
      const [x, y] = surfacePoint(states[id][i], box[id], mesh[id], [u * w, v * h]);
      return [x / w, y / h];
    },
  };
}

// ---- Warp Stabilizer -----------------------------------------------------------------------

/**
 * Camera shake out: frame-to-frame motion (move, turn, scale: RANSAC similarity on features over
 * the whole frame) is accumulated into a camera path, smoothed, and the difference becomes a
 * correction per frame. smoothness: 0..100 (% of a second the smoothing window spans, x2).
 * Returns { data: [[lt, dx, dy, dRotDeg, dScale]] (dx / dy as fractions of the frame), zoom }.
 */
export async function analyzeStabilize(clip, { from, to, fps, smoothness = 50, onProgress, signal }) {
  const T = await Tracker.create();
  const path = [];
  let feats = [];
  let C = { a: 1, b: 0, tx: 0, ty: 0 };
  let w = 0, h = 0;
  try {
    for await (const f of layerFrames(clip, from, to, fps, 480)) {
      check(signal);
      if (!f.canvas) continue;
      w = f.w;
      h = f.h;
      await T.frame(f.canvas);
      if (feats.length) {
        const moved = await T.call('track', { points: feats });
        const keep = moved.map((r, i) => (r[2] ? i : -1)).filter((i) => i >= 0);
        const fit = keep.length >= 8 ? await T.call('fit', { src: keep.map((i) => feats[i]), dst: keep.map((i) => [moved[i][0], moved[i][1]]), kind: 'similarity', tol: 1.5 }) : null;
        const m = fit?.model || { a: 1, b: 0, tx: 0, ty: 0 };
        // camera path: this frame's motion after all the earlier ones
        C = { a: m.a * C.a - m.b * C.b, b: m.b * C.a + m.a * C.b, tx: m.a * C.tx - m.b * C.ty + m.tx, ty: m.b * C.tx + m.a * C.ty + m.ty };
      }
      // the path as move / turn / scale of the frame centre
      const cx = w / 2, cy = h / 2;
      path.push({ lt: f.lt, x: C.a * cx - C.b * cy + C.tx - cx, y: C.b * cx + C.a * cy + C.ty - cy, r: Math.atan2(C.b, C.a), s: Math.log(Math.hypot(C.a, C.b)) });
      feats = await T.call('features', { box: { x0: w * 0.05, y0: h * 0.05, x1: w * 0.95, y1: h * 0.95 }, max: 160, minDist: 12 });
      onProgress?.((f.i + 1) / f.n);
    }
  } finally {
    T.dispose();
  }
  const sigma = Math.max(0.5, (smoothness / 100) * fps);
  const R = Math.ceil(sigma * 3);
  const smooth = (key, i) => {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - R); j <= Math.min(path.length - 1, i + R); j++) {
      const k = Math.exp(-((j - i) ** 2) / (2 * sigma * sigma));
      s += path[j][key] * k;
      n += k;
    }
    return s / n;
  };
  let need = 1;
  const data = path.map((p, i) => {
    const dx = (smooth('x', i) - p.x) / w, dy = (smooth('y', i) - p.y) / h;
    const dr = smooth('r', i) - p.r, ds = Math.exp(smooth('s', i) - p.s);
    // how much bigger the frame must be so the moved edges stay outside the picture
    need = Math.max(need, (1 + 2 * Math.max(Math.abs(dx), Math.abs(dy)) + Math.abs(Math.sin(dr)) * (w / h)) / Math.min(1, ds));
    return [p.lt, dx, dy, (dr * 180) / Math.PI, ds];
  });
  return { data, zoom: Math.min(1.5, need) };
}

/**
 * How the picture moves from frame to frame, for steady.js: { w, h, lts, motion: [{ H, moves }] }.
 * H is the camera's motion as a flat picture, moves are single points (their own motion included).
 */
export async function analyzeMotion(clip, { from, to, fps, onProgress, signal }) {
  const T = await Tracker.create();
  const motion = [], lts = [];
  let feats = [], w = 0, h = 0;
  try {
    for await (const f of layerFrames(clip, from, to, fps, 480)) {
      check(signal);
      if (!f.canvas) continue;
      (w = f.w), (h = f.h);
      await T.frame(f.canvas);
      let H = [1, 0, 0, 0, 1, 0, 0, 0, 1], moves = [];
      if (feats.length) {
        const moved = await T.call('track', { points: feats });
        const keep = moved.map((r, i) => (r[2] ? i : -1)).filter((i) => i >= 0);
        const src = keep.map((i) => feats[i]), dst = keep.map((i) => [moved[i][0], moved[i][1]]);
        // (one flat picture fits most scenes; a similarity is steadier when there is little to see)
        const fit = keep.length >= 24 ? await T.call('fit', { src, dst, kind: 'homography', tol: 2 }) : null;
        const like = !fit && keep.length >= 8 ? await T.call('fit', { src, dst, kind: 'similarity', tol: 1.5 }) : null;
        if (fit) H = fitHomography(fit.inliers.map((i) => src[i]), fit.inliers.map((i) => dst[i])) || fit.model;
        else if (like) {
          const m = like.model;
          H = [m.a, -m.b, m.tx, m.b, m.a, m.ty, 0, 0, 1];
        }
        moves = src.map((p, i) => [p[0], p[1], dst[i][0] - p[0], dst[i][1] - p[1]]);
      }
      motion.push({ H, moves });
      lts.push(f.lt);
      feats = await T.call('features', { box: { x0: w * 0.03, y0: h * 0.03, x1: w * 0.97, y1: h * 0.97 }, max: 260, minDist: 11 });
      onProgress?.((f.i + 1) / f.n);
    }
  } finally {
    T.dispose();
  }
  return { w, h, lts, motion };
}

// ---- face tracking (MediaPipe Face Mesh) ---------------------------------------------------

// the face outline (MediaPipe FACE_OVAL, in order) and a few feature points
export const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
export const FACE_FEATURES = [
  ['Left Eye', [33, 133, 159, 145]],
  ['Right Eye', [362, 263, 386, 374]],
  ['Nose Tip', [1]],
  ['Mouth', [13, 14, 78, 308]],
  ['Chin', [152]],
  ['Forehead', [10]],
];

/** The main face in each frame: { data: [[lt, oval [[u, v]], features { name: [u, v] }] | [lt, null]] } */
export async function trackFace(clip, { from, to, fps, onProgress, signal }) {
  await loadFaceLandmarker();
  const data = [];
  for await (const f of layerFrames(clip, from, to, fps, 640)) {
    check(signal);
    const lm = f.canvas ? faceLandmarks(f.canvas) : null;
    if (!lm) data.push([f.lt, null]);
    else {
      const avg = (ids) => [ids.reduce((s, i) => s + lm[i][0], 0) / ids.length, ids.reduce((s, i) => s + lm[i][1], 0) / ids.length];
      data.push([f.lt, FACE_OVAL.map((i) => lm[i]), Object.fromEntries(FACE_FEATURES.map(([n, ids]) => [n, avg(ids)]))]);
    }
    onProgress?.((f.i + 1) / f.n);
  }
  return { data };
}

// ---- Roto Brush: the object under a point, every frame -------------------------------------

const ROTO_MODEL = 'https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite';
let roto = null;
let rotoPromise = null;
export async function loadRoto() {
  rotoPromise ||= (async () => {
    const mod = await import('@mediapipe/tasks-vision');
    const fileset = await mod.FilesetResolver.forVisionTasks('/mediapipe');
    const make = (delegate) => mod.InteractiveSegmenter.createFromOptions(fileset, { baseOptions: { modelAssetPath: ROTO_MODEL, delegate }, outputConfidenceMasks: true, outputCategoryMask: false });
    roto = await make('GPU').catch(() => make('CPU'));
    return roto;
  })().catch((e) => {
    rotoPromise = null;
    throw e;
  });
  return rotoPromise;
}

/** The object under (u, v) in a picture: how sure the model is of each pixel, 0..1 (Float32Array, w * h). */
export function likelyAt(canvas, u, v) {
  let out = null;
  roto?.segment(canvas, { keypoint: { x: u, y: v } }, (res) => {
    const m = res.confidenceMasks?.[res.confidenceMasks.length - 1];
    if (m && m.width === canvas.width && m.height === canvas.height) out = m.getAsFloat32Array().slice();
    res.confidenceMasks?.forEach((x) => x.close());
  });
  return out;
}

/** The object under (u, v) in a picture, as its outline [[u, v]] (or null). */
function segmentAt(canvas, u, v) {
  let mask = null;
  roto.segment(canvas, { keypoint: { x: u, y: v } }, (res) => {
    const m = res.confidenceMasks?.[res.confidenceMasks.length - 1];
    if (m) {
      const f = m.getAsFloat32Array();
      mask = { w: m.width, h: m.height, a: Uint8Array.from(f, (x) => (x > 0.5 ? 255 : 0)) };
    }
    res.confidenceMasks?.forEach((x) => x.close());
  });
  if (!mask) return null;
  const loops = traceOutlines(mask.a, mask.w, mask.h);
  if (!loops.length) return null;
  // the outline around the clicked point (else the biggest)
  const px = [u * mask.w, v * mask.h];
  const inside = (poly) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if (yi > px[1] !== yj > px[1] && px[0] < ((xj - xi) * (px[1] - yi)) / (yj - yi || 1e-9) + xi) c = !c;
    }
    return c;
  };
  const area = (p) => Math.abs(p.reduce((s, q, i) => s + (p[(i + 1) % p.length][0] - q[0]) * (p[(i + 1) % p.length][1] + q[1]), 0));
  const pick = loops.filter(inside).sort((a, b) => area(b) - area(a))[0] || loops.sort((a, b) => area(b) - area(a))[0];
  return pick.map(([x, y]) => [x / mask.w, y / mask.h]);
}

/**
 * Roto Brush: segment the object under the seed point on every frame. The seed follows the
 * object with the point tracker, so the segmenter keeps aiming at it as it moves.
 * Returns { data: [[lt, outline [[u, v]] | null]] }.
 */
export async function rotoBrush(clip, seed, { from, to, fps, onProgress, signal }) {
  await loadRoto();
  const T = await Tracker.create();
  const data = [];
  let p = null, feats = [];
  try {
    for await (const f of layerFrames(clip, from, to, fps)) {
      check(signal);
      if (!f.canvas) continue;
      await T.frame(f.canvas);
      if (!p) p = [seed[0] * f.w, seed[1] * f.h];
      else if (feats.length) {
        const moved = await T.call('track', { points: feats });
        const dx = [], dy = [];
        moved.forEach((r, i) => r[2] && (dx.push(r[0] - feats[i][0]), dy.push(r[1] - feats[i][1])));
        if (dx.length) p = [p[0] + median(dx), p[1] + median(dy)];
      }
      const outline = segmentAt(f.canvas, Math.max(0, Math.min(1, p[0] / f.w)), Math.max(0, Math.min(1, p[1] / f.h)));
      data.push([f.lt, outline]);
      const R = f.w * 0.06;
      feats = await T.call('features', { box: { x0: p[0] - R, y0: p[1] - R, x1: p[0] + R, y1: p[1] + R }, max: 40, minDist: 4 });
      onProgress?.((f.i + 1) / f.n);
    }
  } finally {
    T.dispose();
  }
  return { data };
}

// ---- 3D Camera Tracker: long feature tracks, then the solve (sfm.js) in a worker --------------

/**
 * Features followed through the clip, re-found as they're lost: [{ obs: Map(frame -> [x, y]) }]
 * plus the layer time of each frame. Long clips are sampled (at most ~240 analysed frames).
 */
export async function trackFeatures(clip, { from, to, fps, onProgress, signal, width = 640 }) {
  const step = Math.max(1, Math.ceil(((to - from) * fps) / 240));
  const T = await Tracker.create();
  const tracks = [];
  let active = []; // { id, x, y }
  const lts = [];
  let size = null;
  try {
    let i = 0;
    for await (const f of layerFrames(clip, from, to, fps / step, width)) {
      check(signal);
      if (!f.canvas) continue;
      size = [f.w, f.h];
      await T.frame(f.canvas);
      if (active.length) {
        const moved = await T.call('track', { points: active.map((p) => [p.x, p.y]) });
        active = active.filter((p, k) => {
          if (!moved[k]?.[2]) return false;
          p.x = moved[k][0];
          p.y = moved[k][1];
          tracks[p.id].obs.set(i, [p.x, p.y]);
          return true;
        });
      }
      // keep about 200 points alive, spread over the frame
      if (active.length < 160) {
        const fresh = await T.call('features', { box: { x0: 8, y0: 8, x1: f.w - 9, y1: f.h - 9 }, max: 260, minDist: 12 });
        for (const [x, y] of fresh) {
          if (active.length >= 220) break;
          if (active.some((p) => Math.abs(p.x - x) < 10 && Math.abs(p.y - y) < 10)) continue;
          const id = tracks.length;
          tracks.push({ obs: new Map([[i, [x, y]]]) });
          active.push({ id, x, y });
        }
      }
      lts.push(f.lt);
      i++;
      onProgress?.(f.i / Math.max(1, f.n));
    }
  } finally {
    T.dispose();
  }
  return { tracks: tracks.filter((tk) => tk.obs.size >= 6), lts, w: size?.[0] || width, h: size?.[1] || 0 };
}

const SFM_URL = new URL('./sfm.js', import.meta.url).href;
const SOLVE_WORKER = `
import { solveCamera } from ${JSON.stringify(SFM_URL)};
import { ransac } from ${JSON.stringify(KLT_URL)};
self.onmessage = (e) => {
  try {
    const { tracks, frames, w, h } = e.data;
    const r = solveCamera(tracks, frames, w, h, (p) => self.postMessage({ progress: p }), { ransac });
    self.postMessage({ done: true, result: r });
  } catch (err) {
    self.postMessage({ done: true, error: String((err && err.message) || err) });
  }
};`;

/** The camera solve, off the main thread when a worker starts (else here, with the same code). */
export async function solveCameraOffThread(tracks, frames, w, h, onProgress, signal) {
  const { solveCamera } = await import('./sfm');
  try {
    const url = URL.createObjectURL(new Blob([SOLVE_WORKER], { type: 'text/javascript' }));
    const worker = new Worker(url, { type: 'module' });
    return await new Promise((resolve, reject) => {
      const stop = () => {
        worker.terminate();
        URL.revokeObjectURL(url);
      };
      signal?.addEventListener('abort', () => (stop(), reject(new DOMException('Cancelled', 'AbortError'))));
      worker.onerror = (e) => {
        stop();
        reject(Object.assign(new Error(e.message || 'worker failed'), { workerFailed: true }));
      };
      worker.onmessage = (e) => {
        if (e.data.progress != null) onProgress?.(e.data.progress);
        if (!e.data.done) return;
        stop();
        if (e.data.error) reject(new Error(e.data.error));
        else resolve(e.data.result);
      };
      worker.postMessage({ tracks, frames, w, h });
    });
  } catch (e) {
    if (e?.name === 'AbortError' || !e?.workerFailed) throw e;
    console.warn('[track] camera solve on the main thread:', e.message);
    return solveCamera(tracks, frames, w, h, onProgress, { ransac });
  }
}
