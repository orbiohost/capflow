/*
 * ProRes in the browser: frames of ProRes 4444 (with alpha) and 422 HQ, made by a few workers
 * (prores.worker.js) and written into a MOV by the export.
 */
export const PRORES = { ap4h: { full: true, label: 'ProRes 4444' }, apch: { full: false, label: 'ProRes 422 HQ' } };

/** Put the slices of a whole frame behind its headers. */
export function proresFrame({ width, height, slices, full, alpha }) {
  const HEAD = 20, PICTURE = 8;
  const data = slices.reduce((n, s) => n + s.length, 0);
  const picture = PICTURE + slices.length * 2 + data;
  const out = new Uint8Array(8 + HEAD + picture), dv = new DataView(out.buffer);
  dv.setUint32(0, out.length);
  out.set([0x69, 0x63, 0x70, 0x66], 4); // icpf
  dv.setUint16(8, HEAD);
  dv.setUint16(10, full || alpha ? 1 : 0); // bitstream version
  out.set([0x66, 0x72, 0x6d, 0x74], 12); // made by
  dv.setUint16(16, width);
  dv.setUint16(18, height);
  out[20] = (full ? 3 : 2) << 6; // colour detail; progressive
  out[22] = out[23] = out[24] = 1; // BT.709
  out[25] = alpha ? 2 : 0; // 16-bit alpha
  // (no quantiser tables: the standard flat one)
  let at = 8 + HEAD;
  out[at] = PICTURE * 8;
  dv.setUint32(at + 1, picture);
  dv.setUint16(at + 5, slices.length);
  out[at + 7] = 3 << 4; // eight blocks of 16 px to a slice
  at += PICTURE;
  for (const s of slices) { dv.setUint16(at, s.length); at += 2; }
  for (const s of slices) { out.set(s, at); at += s.length; }
  return out;
}

export class ProResEncoder {
  constructor(width, height, { codec = 'ap4h', alpha = false } = {}) {
    Object.assign(this, { width, height, codec, full: PRORES[codec].full, alpha: alpha && PRORES[codec].full });
    const n = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1, Math.ceil(height / 16)));
    this.workers = Array.from({ length: n }, () => new Worker(new URL('./prores.worker.js', import.meta.url), { type: 'module' }));
  }

  /** One frame from its pixels (ImageData, straight alpha). */
  async encode({ data }) {
    const { width, height, full, alpha } = this;
    const all = Math.ceil(height / 16);
    const parts = await Promise.all(this.workers.map((w, i) => {
      const first = Math.floor((all * i) / this.workers.length), count = Math.floor((all * (i + 1)) / this.workers.length) - first;
      const rgba = data.slice(first * 16 * width * 4, Math.min(height, (first + count) * 16) * width * 4);
      return new Promise((resolve, reject) => {
        w.onmessage = (e) => (e.data.error ? reject(new Error(e.data.error)) : resolve(e.data.slices));
        w.onerror = (e) => reject(new Error(e.message || 'The ProRes encoder stopped'));
        w.postMessage({ rgba, width, height, rows: [first, count], full, alpha }, [rgba.buffer]);
      });
    }));
    return proresFrame({ width, height, slices: parts.flat(), full, alpha });
  }

  close() { for (const w of this.workers) w.terminate(); }
}
