/*
 * Small animated-GIF encoder: fixed 6x7x6 colour cube with ordered dithering and LZW.
 * Good for short clips (GIF export is meant for a few seconds at a small size).
 */

const PALETTE = (() => {
  const p = [];
  for (let r = 0; r < 6; r++) for (let g = 0; g < 7; g++) for (let b = 0; b < 6; b++) p.push([Math.round((r * 255) / 5), Math.round((g * 255) / 6), Math.round((b * 255) / 5)]);
  while (p.length < 256) p.push([0, 0, 0]);
  return p;
})();

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v / 16 - 0.5) * 40);

class ByteWriter {
  constructor() {
    this.chunks = [];
    this.buf = new Uint8Array(1 << 16);
    this.pos = 0;
  }
  byte(b) {
    if (this.pos >= this.buf.length) this.flush();
    this.buf[this.pos++] = b;
  }
  bytes(arr) {
    for (const b of arr) this.byte(b);
  }
  u16(v) {
    this.byte(v & 255);
    this.byte((v >> 8) & 255);
  }
  str(s) {
    for (const c of s) this.byte(c.charCodeAt(0));
  }
  flush() {
    this.chunks.push(this.buf.slice(0, this.pos));
    this.pos = 0;
  }
  blob() {
    this.flush();
    return new Blob(this.chunks, { type: 'image/gif' });
  }
}

// the colour cube uses 252 entries; the last slot marks see-through pixels
const CLEAR = 255;

function quantize(rgba, w, h, transparent) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (transparent && rgba[i * 4 + 3] < 128) {
        out[i] = CLEAR;
        continue;
      }
      const d = BAYER[(y & 3) * 4 + (x & 3)];
      const r = Math.max(0, Math.min(255, rgba[i * 4] + d));
      const g = Math.max(0, Math.min(255, rgba[i * 4 + 1] + d));
      const b = Math.max(0, Math.min(255, rgba[i * 4 + 2] + d));
      out[i] = Math.round((r * 5) / 255) * 42 + Math.round((g * 6) / 255) * 6 + Math.round((b * 5) / 255);
    }
  }
  return out;
}

function lzw(indices, w) {
  const minCode = 8;
  const clear = 1 << minCode;
  const eoi = clear + 1;
  const out = [];
  let cur = 0, bits = 0;
  let size = minCode + 1;
  const emit = (code) => {
    cur |= code << bits;
    bits += size;
    while (bits >= 8) {
      out.push(cur & 255);
      cur >>= 8;
      bits -= 8;
    }
  };
  let dict = new Map();
  let next = eoi + 1;
  emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = prefix * 4096 + k;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
      continue;
    }
    emit(prefix);
    if (next < 4096) {
      dict.set(key, next++);
      if (next > 1 << size && size < 12) size++;
    } else {
      emit(clear);
      dict = new Map();
      next = eoi + 1;
      size = minCode + 1;
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (bits > 0) out.push(cur & 255);
  return out;
}

export class GifEncoder {
  constructor(width, height, fps, transparent = false) {
    this.transparent = transparent;
    this.w = width;
    this.h = height;
    this.delay = Math.max(2, Math.round(100 / fps));
    const o = (this.out = new ByteWriter());
    o.str('GIF89a');
    o.u16(width);
    o.u16(height);
    o.byte(0xf7); // global colour table, 256 entries
    o.byte(0);
    o.byte(0);
    for (const [r, g, b] of PALETTE) o.bytes([r, g, b]);
    // loop forever
    o.bytes([0x21, 0xff, 0x0b]);
    o.str('NETSCAPE2.0');
    o.bytes([3, 1, 0, 0, 0]);
  }

  addFrame(ctx) {
    const { data } = ctx.getImageData(0, 0, this.w, this.h);
    const idx = quantize(data, this.w, this.h, this.transparent);
    const o = this.out;
    // transparent: clear each frame before the next one (disposal 2) and key out index CLEAR
    const flags = this.transparent ? 0x09 : 0;
    o.bytes([0x21, 0xf9, 4, flags, this.delay & 255, (this.delay >> 8) & 255, this.transparent ? CLEAR : 0, 0]);
    o.byte(0x2c);
    o.u16(0);
    o.u16(0);
    o.u16(this.w);
    o.u16(this.h);
    o.byte(0);
    o.byte(8);
    const data8 = lzw(idx, this.w);
    for (let i = 0; i < data8.length; i += 255) {
      const n = Math.min(255, data8.length - i);
      o.byte(n);
      for (let j = 0; j < n; j++) o.byte(data8[i + j]);
    }
    o.byte(0);
  }

  finish() {
    this.out.byte(0x3b);
    return this.out.blob();
  }
}
