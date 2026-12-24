/*
 * High dynamic range pictures (.hdr, .exr). The editor keeps such a file as an ordinary picture
 * (what the eye would see, so it plays, exports and syncs like any other) with the real light
 * values behind the end of that file, where picture readers don't look. media.hdr is how many
 * bytes those are. An environment light whose source shows the picture uses the light values.
 */
import { getBlob } from '../media';

const MAX_W = 2048; // light values are kept up to this wide (reflections don't show more)
const MAGIC = 0x44524846; // "FHRD"

/** { w, h, data: Float32Array RGBA, linear light, top row first } of a .hdr / .exr file. */
export async function readHdrFile(file) {
  const [{ FloatType }, { HDRLoader }, { EXRLoader }] = await Promise.all([import('three'), import('three/addons/loaders/HDRLoader.js'), import('three/addons/loaders/EXRLoader.js')]);
  const buf = await file.arrayBuffer();
  const exr = new DataView(buf).getUint32(0, true) === 0x01312f76;
  if (exr) {
    // its picture may be one layer of many; Three.js reads the rarer kinds
    const pic = await import('../layeredImport').then((m) => m.readExr(file, 'picture')).catch(() => null);
    if (pic?.data) return { w: pic.width, h: pic.height, data: pic.data };
  }
  let t;
  try {
    t = (exr ? new EXRLoader() : new HDRLoader()).setDataType(FloatType).parse(buf);
  } catch (e) {
    throw new Error(`${file.name}: this ${exr ? 'EXR' : 'HDR'} file could not be read (${e.message || e})`, { cause: e });
  }
  const { width: w, height: h } = t, n = Math.round(t.data.length / (w * h));
  const data = new Float32Array(w * h * 4);
  // (EXR rows come bottom first, as graphics cards like them)
  for (let y = 0; y < h; y++) for (let x = 0, o = y * w * 4, i = (exr ? h - 1 - y : y) * w * n; x < w; x++, o += 4, i += n) {
    for (let c = 0; c < 3; c++) data[o + c] = Math.max(0, Math.min(65504, t.data[i + (n >= 3 ? c : 0)] || 0));
    data[o + 3] = n === 4 && exr ? Math.max(0, Math.min(1, t.data[i + 3])) : 1;
  }
  return { w, h, data };
}

/** The picture as the eye would see it, on a canvas: exposed for its middle brightness, highlights rolled off. */
export function seenAs({ w, h, data }, like = null) {
  let sum = 0, n = 0, max = 0;
  for (let i = 0; i < data.length; i += 4 * Math.max(1, Math.floor((w * h) / 50000))) {
    const l = data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
    if (data[i + 3] > 0.01) (sum += Math.log(l + 1e-4)), n++;
    max = Math.max(max, l);
  }
  // a picture that stays within 0..1 is shown as it is
  const bright = like ? like.bright : max > 1.05;
  const k = like ? like.k : bright ? Math.min(4, Math.max(0.05, 0.18 / Math.exp(sum / Math.max(1, n)))) : 1;
  const soft = (v) => (!bright || v <= 0.7 ? Math.min(1, v) : 0.7 + 0.3 * (1 - Math.exp(-(v - 0.7) / 0.3)));
  const srgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: w, height: h });
  const img = new ImageData(w, h);
  let clear = false;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 0.999) clear = true;
    // EXR colours are premultiplied
    for (let c = 0; c < 3; c++) img.data[i + c] = srgb(soft((data[i + c] * k) / (a > 0.001 ? a : 1))) * 255 + 0.5;
    img.data[i + 3] = a * 255 + 0.5;
  }
  canvas.getContext('2d').putImageData(img, 0, 0);
  return { canvas, clear, exposure: { k, bright } };
}

/** The light values as bytes: shared-exponent colour (as .hdr files keep it), gzipped. */
export async function packLight({ w, h, data }) {
  const step = Math.max(1, Math.ceil(w / MAX_W)), W = Math.floor(w / step), H = Math.floor(h / step);
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = [0, 0, 0];
    for (let j = 0; j < step; j++) for (let i = 0; i < step; i++) for (let k = 0; k < 3; k++) c[k] += data[((y * step + j) * w + x * step + i) * 4 + k];
    const m = Math.max(...c) / (step * step), o = (y * W + x) * 4;
    if (m < 1e-9) continue;
    const e = Math.ceil(Math.log2(m) + 1e-9), s = 256 / 2 ** e / (step * step);
    for (let k = 0; k < 3; k++) out[o + k] = Math.min(255, c[k] * s);
    out[o + 3] = e + 128;
  }
  const gz = await new Response(new Blob([out]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  const head = new Uint32Array([MAGIC, W, H]);
  return new Blob([head, gz]);
}

/** { w, h, half: Uint16Array RGBA } from packLight's bytes, or null. */
export async function unpackLight(blob) {
  const [magic, w, h] = new Uint32Array(await blob.slice(0, 12).arrayBuffer());
  if (magic !== MAGIC) return null;
  const d = new Uint8Array(await new Response(blob.slice(12).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const { DataUtils } = await import('three');
  const half = new Uint16Array(w * h * 4), one = DataUtils.toHalfFloat(1);
  for (let i = 0; i < d.length; i += 4) {
    const s = d[i + 3] ? 2 ** (d[i + 3] - 128) / 256 : 0;
    for (let c = 0; c < 3; c++) half[i + c] = DataUtils.toHalfFloat(Math.min(65504, (d[i + c] + 0.5) * s));
    half[i + 3] = one;
  }
  return { w, h, half };
}

const lights = new Map(); // mediaId -> Promise | { w, h, half } | null
/** The light values of a picture: ready, or null (being read: `wait` gets the promise). */
export function lightOf(media, wait) {
  if (!media?.hdr) return null;
  const have = lights.get(media.id);
  if (have && !(have instanceof Promise)) return have.w ? have : null;
  if (!have) {
    const p = getBlob(media.id)
      .then((b) => (b && b.size > media.hdr ? unpackLight(b.slice(b.size - media.hdr)) : null))
      .catch((e) => (console.warn('[hdr] light values not readable', e), null))
      .then((v) => lights.set(media.id, v || {}));
    lights.set(media.id, p);
  }
  wait?.(lights.get(media.id));
  return null;
}
