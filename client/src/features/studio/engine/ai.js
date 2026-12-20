/*
 * On-device AI and video analysis.
 *  - Background removal and face detection use MediaPipe Tasks (WASM served from /mediapipe,
 *    models downloaded from Google's model storage the first time they are used).
 *  - Tracking, stabilisation, scene detection and auto colour are plain JS on sampled frames.
 */
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { openVideoTrack } from '../videoTrack';
import { getBlob } from '../media';

const SEG_MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';
const FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/latest/blaze_face_short_range.tflite';
// 478-point face mesh (~4 MB), for the Face morph in the AI morph transition pack (engine/faceMorph.js)
const FACE_MESH_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

let visionPromise = null;
let segmenter = null;
let segPromise = null;
let faceDetector = null;
let facePromise = null;
let lastTs = 0;
const nextTs = () => (lastTs = Math.max(lastTs + 1, Math.round(performance.now())));

/**
 * MediaPipe's WASM runtime prints TFLite's start-up notice ("INFO: Created TensorFlow Lite XNNPACK
 * delegate for CPU.") through console.error, which the Next.js dev overlay shows as an error. It's
 * informational: drop just those lines, everything else still goes through.
 */
let consoleFiltered = false;
function quietMediaPipeInfo() {
  if (consoleFiltered || typeof console === 'undefined') return;
  consoleFiltered = true;
  const original = console.error.bind(console);
  console.error = (...args) => {
    const first = args[0];
    if (typeof first === 'string' && /^INFO: (Created TensorFlow Lite|Initialized TensorFlow Lite)/.test(first)) return;
    original(...args);
  };
}

async function vision() {
  quietMediaPipeInfo();
  visionPromise ||= (async () => {
    const mod = await import('@mediapipe/tasks-vision');
    const fileset = await mod.FilesetResolver.forVisionTasks('/mediapipe');
    return { mod, fileset };
  })();
  return visionPromise;
}

export function loadSegmenter() {
  segPromise ||= (async () => {
    const { mod, fileset } = await vision();
    const make = (delegate) =>
      mod.ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: SEG_MODEL, delegate },
        runningMode: 'VIDEO',
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });
    segmenter = await make('GPU').catch(() => make('CPU'));
    return segmenter;
  })().catch((e) => {
    segPromise = null;
    throw e;
  });
  return segPromise;
}

export function loadFaceDetector() {
  facePromise ||= (async () => {
    const { mod, fileset } = await vision();
    const make = (delegate) =>
      mod.FaceDetector.createFromOptions(fileset, { baseOptions: { modelAssetPath: FACE_MODEL, delegate }, runningMode: 'VIDEO', minDetectionConfidence: 0.5 });
    faceDetector = await make('GPU').catch(() => make('CPU'));
    return faceDetector;
  })().catch((e) => {
    facePromise = null;
    throw e;
  });
  return facePromise;
}

export const segmenterReady = () => !!segmenter;

let landmarker = null;
let landmarkerPromise = null;
/** The face-mesh model (IMAGE mode: one synchronous call per picture). */
export function loadFaceLandmarker() {
  landmarkerPromise ||= (async () => {
    const { mod, fileset } = await vision();
    const make = (delegate) =>
      mod.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: FACE_MESH_MODEL, delegate },
        runningMode: 'IMAGE',
        numFaces: 1,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
      });
    landmarker = await make('GPU').catch(() => make('CPU'));
    return landmarker;
  })().catch((e) => {
    landmarkerPromise = null;
    throw e;
  });
  return landmarkerPromise;
}

let meshInput = null;
/**
 * The main face's 478 landmarks in a picture, as [x, y] in 0..1 of the picture, or null (no face,
 * or the model is still loading: it starts loading on the first call). Synchronous, so it can run
 * inside a transition's draw. The picture is scaled to 384 px first: landmarks are relative.
 */
export function faceLandmarks(img) {
  if (!landmarker) {
    loadFaceLandmarker().catch((e) => console.warn('[studio] face mesh unavailable:', e));
    return null;
  }
  const w = img.width || img.videoWidth, h = img.height || img.videoHeight;
  if (!w || !h) return null;
  const k = Math.min(1, 384 / Math.max(w, h));
  meshInput ||= document.createElement('canvas');
  meshInput.width = Math.max(1, Math.round(w * k));
  meshInput.height = Math.max(1, Math.round(h * k));
  meshInput.getContext('2d').drawImage(img, 0, 0, meshInput.width, meshInput.height);
  try {
    const res = landmarker.detect(meshInput);
    const face = res.faceLandmarks?.[0];
    return face?.length ? face.map((p) => [p.x, p.y]) : null;
  } catch {
    return null;
  }
}

/* ---- subject finder, for the AI cutout transition pack (engine/subjectCutout.js) -------------- */

// object boxes (80 COCO classes, ~7 MB) and a "magic touch" cutout of whatever sits under a point (~6 MB)
const OBJECT_MODEL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';
const TOUCH_MODEL = 'https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite';

let subjectSeg = null, objectDet = null, touchSeg = null;
let subjectPromise = null;
const aiReadyListeners = new Set();
/** Called when on-device models finish loading (the preview redraws so the AI result shows up). */
export function onAiModelReady(fn) {
  aiReadyListeners.add(fn);
  return () => aiReadyListeners.delete(fn);
}
const aiReady = () => aiReadyListeners.forEach((fn) => fn());

/**
 * The cutout pack's models: a person segmenter (IMAGE mode, separate from the clip cutout one so
 * the two never share state), an object detector and the interactive segmenter. Each one that
 * loads is used; one that fails only takes its own path away.
 */
export function loadSubjectModels() {
  subjectPromise ||= (async () => {
    const { mod, fileset } = await vision();
    const gpuThenCpu = (make) => make('GPU').catch(() => make('CPU'));
    const jobs = [
      gpuThenCpu((delegate) =>
        mod.ImageSegmenter.createFromOptions(fileset, { baseOptions: { modelAssetPath: SEG_MODEL, delegate }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false }),
      ).then((m) => (subjectSeg = m)),
      gpuThenCpu((delegate) =>
        mod.ObjectDetector.createFromOptions(fileset, { baseOptions: { modelAssetPath: OBJECT_MODEL, delegate }, runningMode: 'IMAGE', maxResults: 5, scoreThreshold: 0.35 }),
      ).then((m) => (objectDet = m)),
      gpuThenCpu((delegate) =>
        mod.InteractiveSegmenter.createFromOptions(fileset, { baseOptions: { modelAssetPath: TOUCH_MODEL, delegate }, outputConfidenceMasks: true, outputCategoryMask: false }),
      ).then((m) => (touchSeg = m)),
      loadFaceDetector(),
    ].map((p) => p.then(aiReady, (e) => console.warn('[studio] cutout model unavailable:', e)));
    await Promise.all(jobs);
    if (!subjectSeg && !objectDet) throw new Error('no subject model could load');
  })().catch((e) => {
    subjectPromise = null;
    throw e;
  });
  return subjectPromise;
}

const toMask = (m) => {
  const f = m.getAsFloat32Array();
  const data = new Uint8Array(f.length);
  for (let i = 0; i < f.length; i++) data[i] = f[i] * 255;
  return { width: m.width, height: m.height, data };
};

/** Share of the mask that is subject, plus its box (0..1) and centre of mass. */
function maskStats(mask) {
  const { width: w, height: h, data } = mask;
  let n = 0, sx = 0, sy = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[y * w + x] < 128) continue;
      n++;
      sx += x;
      sy += y;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (!n) return null;
  return { cover: n / (w * h), box: { x0: x0 / w, y0: y0 / h, x1: (x1 + 1) / w, y1: (y1 + 1) / h }, cx: sx / n / w, cy: sy / n / h };
}

let subjectInput = null;
/**
 * The main subject of a picture: { kind: 'person' | 'object', label, mask, box, cx, cy } or null
 * (nothing found, or the models are still loading: they start loading on the first call).
 *  1. People: the selfie segmenter. If it finds a person covering enough of the frame, that's it.
 *  2. Objects: the object detector picks the most prominent box (score x size, nearer the centre
 *     wins ties), then the interactive segmenter cuts out what sits under the box centre, kept
 *     to a margin around the box.
 * Synchronous (a few ms on a GPU), so it can run inside a transition's draw.
 */
export function findSubject(img) {
  if (!subjectSeg && !objectDet) {
    loadSubjectModels().catch((e) => console.warn('[studio] cutout transition unavailable:', e));
    return null;
  }
  const w = img.width || img.videoWidth, h = img.height || img.videoHeight;
  if (!w || !h) return null;
  const k = Math.min(1, 512 / Math.max(w, h));
  subjectInput ||= document.createElement('canvas');
  subjectInput.width = Math.max(1, Math.round(w * k));
  subjectInput.height = Math.max(1, Math.round(h * k));
  const g = subjectInput.getContext('2d', { willReadFrequently: true });
  g.clearRect(0, 0, subjectInput.width, subjectInput.height);
  g.drawImage(img, 0, 0, subjectInput.width, subjectInput.height);

  if (subjectSeg) {
    try {
      const res = subjectSeg.segment(subjectInput);
      const masks = res.confidenceMasks || [];
      const m = masks[masks.length - 1];
      const mask = m ? toMask(m) : null;
      masks.forEach((x) => x.close());
      const st = mask && maskStats(mask);
      if (st && st.cover > 0.02) {
        // the face (when the face detector has loaded) is where the reveal opens from
        let focus = null;
        if (faceDetector) {
          const face = detectFaces(subjectInput).sort((a, b) => b.w * b.h - a.w * a.h)[0];
          if (face && face.x + face.w / 2 >= st.box.x0 && face.x + face.w / 2 <= st.box.x1) focus = { x: face.x + face.w / 2, y: face.y + face.h / 2 };
        }
        return { kind: 'person', label: 'person', mask, ...st, focus };
      }
    } catch (e) {
      console.warn('[studio] subject segmentation failed', e);
    }
  }

  if (objectDet && touchSeg) {
    try {
      const dets = objectDet.detect(subjectInput).detections || [];
      const W = subjectInput.width, H = subjectInput.height;
      let best = null;
      for (const d of dets) {
        const b = d.boundingBox;
        const area = (b.width * b.height) / (W * H);
        if (area < 0.01 || area > 0.9) continue;
        const cx = (b.originX + b.width / 2) / W, cy = (b.originY + b.height / 2) / H;
        const s = (d.categories?.[0]?.score ?? 0.5) * Math.sqrt(area) * (1 - 0.5 * Math.hypot(cx - 0.5, cy - 0.5));
        if (!best || s > best.s) best = { s, b, cx, cy, label: d.categories?.[0]?.categoryName || 'object' };
      }
      if (best) {
        let mask = null;
        touchSeg.segment(subjectInput, { keypoint: { x: best.cx, y: best.cy } }, (res) => {
          const m = res.confidenceMasks?.[0];
          if (m) mask = toMask(m);
          res.confidenceMasks?.forEach((x) => x.close());
        });
        if (mask) {
          // keep it to the detected box (plus a margin): the touch model can spill into the background
          const mx = best.b.width * 0.15, my = best.b.height * 0.15;
          const bx0 = ((best.b.originX - mx) / W) * mask.width, bx1 = ((best.b.originX + best.b.width + mx) / W) * mask.width;
          const by0 = ((best.b.originY - my) / H) * mask.height, by1 = ((best.b.originY + best.b.height + my) / H) * mask.height;
          for (let y = 0; y < mask.height; y++) {
            for (let x = 0; x < mask.width; x++) if (x < bx0 || x > bx1 || y < by0 || y > by1) mask.data[y * mask.width + x] = 0;
          }
          const st = maskStats(mask);
          if (st && st.cover > 0.008) return { kind: 'object', label: best.label, mask, ...st };
        }
      }
    } catch (e) {
      console.warn('[studio] object cutout failed', e);
    }
  }
  return null;
}

const segCache = new WeakMap();
/**
 * Person mask for a frame ({ width, height, data: Uint8Array }), or null while the model loads.
 * Results are cached per source object + time so paused redraws are free.
 */
export function segmentFrame(source, tMs) {
  if (!segmenter) {
    loadSegmenter().catch((e) => console.warn('[studio] background removal unavailable:', e));
    return null;
  }
  const key = Math.round(tMs);
  const cached = segCache.get(source);
  if (cached && cached.key === key && !(source instanceof HTMLVideoElement && cached.vt !== source.currentTime)) return cached.mask;
  try {
    const res = segmenter.segmentForVideo(source, nextTs());
    const masks = res.confidenceMasks || [];
    const m = masks[masks.length - 1];
    if (!m) return null;
    const f = m.getAsFloat32Array();
    const data = new Uint8Array(f.length);
    for (let i = 0; i < f.length; i++) data[i] = f[i] * 255;
    const mask = { width: m.width, height: m.height, data };
    masks.forEach((x) => x.close());
    segCache.set(source, { key, mask, vt: source.currentTime });
    return mask;
  } catch (e) {
    console.warn('[studio] segmentation failed', e);
    return null;
  }
}

/** Faces in a frame as normalised boxes [{ x, y, w, h, score }]. */
export function detectFaces(source) {
  if (!faceDetector) return [];
  if (!(source.videoWidth || source.width)) return [];
  const w = source.videoWidth || source.width;
  const h = source.videoHeight || source.height;
  const res = faceDetector.detectForVideo(source, nextTs());
  return (res.detections || []).map((d) => ({
    x: d.boundingBox.originX / w,
    y: d.boundingBox.originY / h,
    w: d.boundingBox.width / w,
    h: d.boundingBox.height / h,
    score: d.categories?.[0]?.score ?? 1,
  }));
}

/** Decode frames of a media item at the given source times (small, for analysis). */
export async function* sampleFrames(mediaId, times, width = 320) {
  const blob = await getBlob(mediaId);
  if (!blob) return;
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await openVideoTrack(input);
    if (!track) return;
    const height = Math.max(2, Math.round((width * track.displayHeight) / track.displayWidth / 2) * 2);
    const sink = new CanvasSink(track, { width, height, fit: 'fill' });
    let i = 0;
    for await (const wc of sink.canvasesAtTimestamps(times)) {
      yield { t: times[i++], canvas: wc?.canvas || null, width, height };
    }
  } finally {
    input.dispose?.();
  }
}

function gray(canvas, w, h) {
  const { data } = canvas.getContext('2d').getImageData(0, 0, w, h);
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
  return g;
}

const range = (a, b, step) => {
  const out = [];
  for (let t = a; t < b; t += step) out.push(t);
  return out;
};

/**
 * Track a box through a video (template matching). box: { x, y, w, h } normalised at source time t0.
 * Returns [[sourceTime, centreX, centreY]] normalised.
 */
export async function trackObject(mediaId, t0, t1, box, onProgress, fps = 10) {
  const times = range(t0, t1, 1 / fps);
  const W = 320;
  const out = [];
  let tpl = null, tw = 0, th = 0, px = 0, py = 0;
  let i = 0;
  for await (const { t, canvas, width, height } of sampleFrames(mediaId, times, W)) {
    i++;
    if (!canvas) continue;
    const g = gray(canvas, width, height);
    if (!tpl) {
      tw = Math.max(8, Math.round(box.w * width));
      th = Math.max(8, Math.round(box.h * height));
      px = Math.round(box.x * width);
      py = Math.round(box.y * height);
      tpl = new Float32Array(tw * th);
      for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) tpl[y * tw + x] = g[(py + y) * width + px + x] || 0;
    } else {
      const R = Math.round(width * 0.08);
      let best = Infinity, bx = px, by = py;
      const sad = (ox, oy, step) => {
        let s = 0;
        for (let y = 0; y < th; y += step) {
          const row = (oy + y) * width + ox;
          for (let x = 0; x < tw; x += step) s += Math.abs(g[row + x] - tpl[y * tw + x]);
        }
        return s;
      };
      for (let dy = -R; dy <= R; dy += 2) {
        for (let dx = -R; dx <= R; dx += 2) {
          const ox = px + dx, oy = py + dy;
          if (ox < 0 || oy < 0 || ox + tw > width || oy + th > height) continue;
          const s = sad(ox, oy, 2);
          if (s < best) (best = s), (bx = ox), (by = oy);
        }
      }
      // refine
      const cx = bx, cy = by;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const ox = cx + dx, oy = cy + dy;
          if (ox < 0 || oy < 0 || ox + tw > width || oy + th > height) continue;
          const s = sad(ox, oy, 1) * 0.25;
          if (s < best) (best = s), (bx = ox), (by = oy);
        }
      }
      px = bx;
      py = by;
      // let the template adapt slowly
      for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) tpl[y * tw + x] = tpl[y * tw + x] * 0.9 + (g[(py + y) * width + px + x] || 0) * 0.1;
    }
    out.push([t, (px + tw / 2) / width, (py + th / 2) / height]);
    onProgress?.(i / times.length);
  }
  return out;
}

/** Global frame-to-frame shift via block matching on the centre of the frame. */
function shiftBetween(a, b, w, h) {
  const R = 12;
  const x0 = Math.round(w * 0.2), x1 = Math.round(w * 0.8), y0 = Math.round(h * 0.2), y1 = Math.round(h * 0.8);
  let best = Infinity, bx = 0, by = 0;
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      let s = 0;
      for (let y = y0; y < y1; y += 3) for (let x = x0; x < x1; x += 3) s += Math.abs(a[y * w + x] - b[(y + dy) * w + x + dx]);
      if (s < best) (best = s), (bx = dx), (by = dy);
    }
  }
  return [bx, by];
}

/**
 * Stabilisation: camera path -> smoothed path -> correcting offsets.
 * Returns [[sourceTime, dx, dy]] as fractions of the frame size, plus the zoom needed.
 */
export async function analyzeShake(mediaId, t0, t1, onProgress, strength = 1) {
  const fps = 15;
  const times = range(t0, t1, 1 / fps);
  let prev = null;
  let x = 0, y = 0;
  const path = [];
  let w = 0, h = 0, i = 0;
  for await (const f of sampleFrames(mediaId, times, 192)) {
    i++;
    if (!f.canvas) continue;
    w = f.width;
    h = f.height;
    const g = gray(f.canvas, w, h);
    if (prev) {
      const [dx, dy] = shiftBetween(prev, g, w, h);
      x += dx;
      y += dy;
    }
    prev = g;
    path.push([f.t, x, y]);
    onProgress?.(i / times.length);
  }
  const win = Math.round(fps * 0.8 * strength) || 1;
  const out = path.map(([t], k) => {
    let sx = 0, sy = 0, n = 0;
    for (let j = Math.max(0, k - win); j <= Math.min(path.length - 1, k + win); j++) (sx += path[j][1]), (sy += path[j][2]), n++;
    return [t, (sx / n - path[k][1]) / w, (sy / n - path[k][2]) / h];
  });
  const maxShift = Math.max(0.01, ...out.map(([, dx, dy]) => Math.max(Math.abs(dx), Math.abs(dy))));
  return { offsets: out, zoom: Math.min(1.35, 1 + maxShift * 2.2) };
}

/** Scene cuts (source seconds) by colour-histogram change. */
export async function detectScenes(mediaId, t0, t1, onProgress, threshold = 0.42) {
  const fps = 5;
  const times = range(t0, t1, 1 / fps);
  let prev = null;
  const diffs = [];
  let i = 0;
  for await (const f of sampleFrames(mediaId, times, 96)) {
    i++;
    if (!f.canvas) continue;
    const { data } = f.canvas.getContext('2d').getImageData(0, 0, f.width, f.height);
    const hist = new Float32Array(64);
    for (let p = 0; p < data.length; p += 4) hist[((data[p] >> 6) << 4) | ((data[p + 1] >> 6) << 2) | (data[p + 2] >> 6)]++;
    const n = data.length / 4;
    for (let k = 0; k < 64; k++) hist[k] /= n;
    if (prev) {
      let d = 0;
      for (let k = 0; k < 64; k++) d += Math.abs(hist[k] - prev[k]);
      diffs.push([f.t, d / 2]);
    }
    prev = hist;
    onProgress?.(i / times.length);
  }
  const cuts = [];
  for (let k = 0; k < diffs.length; k++) {
    const [t, d] = diffs[k];
    const local = diffs.slice(Math.max(0, k - 5), k + 6).map((x) => x[1]);
    const mean = local.reduce((a, b) => a + b, 0) / local.length;
    if (d > threshold && d >= Math.max(...local) && d > mean * 1.8 && (!cuts.length || t - cuts[cuts.length - 1] > 1)) cuts.push(t);
  }
  return cuts;
}

/** Face centres over time for auto reframe / face blur: [[sourceTime, box | null]]. */
export async function trackFaces(mediaId, t0, t1, onProgress, fps = 4) {
  await loadFaceDetector();
  const times = range(t0, t1, 1 / fps);
  const out = [];
  let i = 0;
  for await (const f of sampleFrames(mediaId, times, 480)) {
    i++;
    if (!f.canvas) continue;
    const faces = detectFaces(f.canvas).sort((a, b) => b.w * b.h - a.w * a.h);
    out.push([f.t, faces]);
    onProgress?.(i / times.length);
  }
  return out;
}

/** Colour statistics of a frame -> suggested corrections (auto colour / auto enhance). */
export function autoColor(source, enhance = false) {
  const w = 160;
  const sw = source.videoWidth || source.width, sh = source.videoHeight || source.height;
  const h = Math.max(1, Math.round((w * sh) / sw));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const lum = new Uint32Array(256);
  let r = 0, g = 0, b = 0, sat = 0;
  const n = w * h;
  for (let i = 0; i < data.length; i += 4) {
    const L = Math.round(data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722);
    lum[L]++;
    r += data[i]; g += data[i + 1]; b += data[i + 2];
    const mx = Math.max(data[i], data[i + 1], data[i + 2]), mn = Math.min(data[i], data[i + 1], data[i + 2]);
    sat += mx ? (mx - mn) / mx : 0;
  }
  const pct = (p) => {
    let acc = 0;
    for (let i = 0; i < 256; i++) if ((acc += lum[i]) >= n * p) return i / 255;
    return 1;
  };
  const lo = pct(0.01), mid = pct(0.5), hi = pct(0.99);
  r /= n; g /= n; b /= n;
  const avg = (r + g + b) / 3 || 1;
  const clamp = (v, a = 60) => Math.round(Math.max(-a, Math.min(a, v)));
  return {
    exposure: clamp((0.46 - mid) * 120, 40),
    contrast: clamp((0.92 - (hi - lo)) * 60, 35),
    shadows: clamp(lo > 0.08 ? -lo * 100 : 0, 25),
    highlights: clamp(hi < 0.9 ? 0 : -(hi - 0.9) * 150, 25),
    temperature: clamp(((b - r) / avg) * 60, 30),
    tint: clamp(((g - (r + b) / 2) / avg) * -80, 25),
    saturation: enhance ? clamp((0.35 - sat / n) * 60 + 8, 30) : 0,
    vibrance: enhance ? 15 : 0,
    sharpness: enhance ? 15 : 0,
  };
}

/** Loudness + visual change per second, for picking highlight moments. */
export async function scoreHighlights(mediaId, duration, audioBuffer, onProgress) {
  const scores = new Float32Array(Math.ceil(duration));
  if (audioBuffer) {
    const sr = audioBuffer.sampleRate;
    const d = audioBuffer.getChannelData(0);
    for (let s = 0; s < scores.length; s++) {
      let sum = 0;
      const a = s * sr, b = Math.min(d.length, (s + 1) * sr);
      for (let i = a; i < b; i += 4) sum += d[i] * d[i];
      scores[s] += Math.sqrt(sum / Math.max(1, (b - a) / 4)) * 4;
    }
  }
  let prev = null;
  let k = 0;
  const times = range(0.5, duration, 1);
  for await (const f of sampleFrames(mediaId, times, 64)) {
    k++;
    if (f.canvas) {
      const g = gray(f.canvas, f.width, f.height);
      if (prev) {
        let diff = 0;
        for (let i = 0; i < g.length; i++) diff += Math.abs(g[i] - prev[i]);
        scores[Math.floor(f.t)] += diff / g.length / 40;
      }
      prev = g;
    }
    onProgress?.(k / times.length);
  }
  return scores;
}
