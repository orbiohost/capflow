/*
 * Footage settings where pictures are read: image sequences decoded a few at a time from the one file
 * that holds them, and see-through edges read the way media.alphaMode says
 * (@framity/shared/studio/footage).
 *
 * Sequence file: "FRSEQ1", the length of a JSON header (4 bytes), the header { frames: [[size, type]
 * or null] }, then the picture files themselves, untouched.
 */
import { decodeAnyImage } from '../heic';
import { isLowEnd, maxImageSide } from './device';

const MAGIC = 'FRSEQ1';
export const SEQ_MIME = 'application/x-framity-sequence';

export function packSequence(files) {
  const head = new TextEncoder().encode(JSON.stringify({ frames: files.map((f) => (f ? [f.size, f.type || ''] : null)) }));
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, head.length);
  return new Blob([MAGIC, size, head, ...files.filter(Boolean)], { type: SEQ_MIME });
}

/** The sequence in a blob, or null when it is something else. */
export async function openSequence(blob, onFrame) {
  const start = new Uint8Array(await blob.slice(0, 10).arrayBuffer());
  if (start.length < 10 || String.fromCharCode(...start.subarray(0, 6)) !== MAGIC) return null;
  const len = new DataView(start.buffer).getUint32(6);
  const { frames } = JSON.parse(await blob.slice(10, 10 + len).text());
  return new Sequence(blob, frames, 10 + len, onFrame);
}

const KEEP_BYTES = () => (isLowEnd() ? 120 : 480) * 1048576;

class Sequence {
  constructor(blob, frames, at, onFrame) {
    this.blob = blob;
    this.onFrame = onFrame;
    this.count = frames.length;
    this.parts = []; // number -> [from, to, type] (a missing picture: the one before)
    for (const f of frames) {
      this.parts.push(f ? [at, at + f[0], f[1]] : this.parts.at(-1));
      if (f) at += f[0];
    }
    this.cache = new Map(); // where it starts in the file -> { bitmap } or { wait }, oldest first
    this.bytes = 0;
  }

  /** Picture n: { bitmap } or { wait, bitmap: the nearest one there is }. */
  get(n) {
    const i = Math.max(0, Math.min(this.count - 1, n));
    const e = this.load(i);
    // the next ones, so playing keeps up
    for (let d = 1; d <= 3 && i + d < this.count; d++) this.load(i + d);
    if (e.bitmap || e.failed) return { bitmap: e.bitmap || null };
    let near = null;
    for (let d = 1; d < 12 && !near; d++) near = this.cache.get(this.parts[i - d]?.[0])?.bitmap;
    return { bitmap: near, wait: e.wait };
  }

  load(i) {
    const [from, to, type] = this.parts[i];
    let e = this.cache.get(from);
    if (e) {
      this.cache.delete(from);
      this.cache.set(from, e);
      return e;
    }
    e = {};
    this.cache.set(from, e);
    e.wait = decodeAnyImage(this.blob.slice(from, to, type))
      .then(async (bmp) => {
        const k = maxImageSide() / Math.max(bmp.width, bmp.height);
        if (k < 1) {
          const small = await createImageBitmap(bmp, { resizeWidth: Math.round(bmp.width * k), resizeHeight: Math.round(bmp.height * k), resizeQuality: 'high' });
          bmp.close?.();
          bmp = small;
        }
        e.bitmap = bmp;
        this.bytes += bmp.width * bmp.height * 4;
        this.trim();
      })
      .catch(() => { e.failed = true; })
      .then(() => { e.wait = null; this.onFrame?.(); });
    return e;
  }

  trim() {
    // (the newest few stay whatever their size: they are the ones about to be drawn)
    for (const [key, e] of this.cache) {
      if (this.bytes <= KEEP_BYTES() || this.cache.size <= 6) return;
      if (!e.bitmap) continue;
      this.bytes -= e.bitmap.width * e.bitmap.height * 4;
      this.cache.delete(key); // not closed: a frame being drawn may still hold it
    }
  }
}

// ---- the settings of the project on screen ----------------------------------------------------

const settings = new Map(); // media id -> { seq, alphaMode }
export function noteFootage(media) {
  settings.clear();
  for (const m of media || []) if (m.seq || m.alphaMode || m.profile) settings.set(m.id, m);
}
export const footageOf = (mediaId) => settings.get(mediaId);

const read = new WeakMap(); // picture -> { key, canvas }
/** The picture with its see-through pixels read as `mode` says. */
export function withAlpha(bitmap, mode) {
  if (!bitmap || !mode) return bitmap;
  const key = typeof mode === 'string' ? mode : mode.matte;
  const had = read.get(bitmap);
  if (had?.key === key) return had.canvas;
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(bitmap, 0, 0);
  const img = g.getImageData(0, 0, canvas.width, canvas.height), d = img.data;
  const m = mode === 'ignore' ? null : [1, 3, 5].map((i) => parseInt(mode.matte.slice(i, i + 2), 16));
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (!m) d[i + 3] = 255;
    // the colour was mixed with the matte colour: c = own * a + matte * (1 - a)
    else if (a > 0 && a < 255) for (let c = 0; c < 3; c++) d[i + c] = m[c] + ((d[i + c] - m[c]) * 255) / a;
  }
  g.putImageData(img, 0, 0);
  read.set(bitmap, { key, canvas });
  return canvas;
}
