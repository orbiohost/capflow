/*
 * A file of mattes: one 8-bit grey picture per source frame, kept exactly (mattes are mostly flat, so
 * runs of one value are stored once). It is a media file of the project (type 'matte'), so it is
 * saved, synced and exported like the others, and any frame can be read at once, in any order.
 *
 * 'FMAT' | u32 length of the header | header JSON { w, h, times, sizes } | the frames
 */

const MAGIC = 0x54414d46;

/** One picture packed: [count * 2 + 1, value] for a run, [count * 2, ...values] for others. */
export function packMatte(a) {
  const out = [];
  const num = (v) => {
    while (v > 127) (out.push((v & 127) | 128), (v >>>= 7));
    out.push(v);
  };
  let i = 0, from = 0;
  const flush = (to) => {
    if (to > from) {
      num((to - from) * 2);
      for (let k = from; k < to; k++) out.push(a[k]);
    }
  };
  while (i < a.length) {
    let j = i + 1;
    while (j < a.length && a[j] === a[i]) j++;
    if (j - i >= 4) {
      flush(i);
      num((j - i) * 2 + 1);
      out.push(a[i]);
      from = j;
    }
    i = j;
  }
  flush(a.length);
  return Uint8Array.from(out);
}

export function unpackMatte(p, n) {
  const a = new Uint8Array(n);
  let i = 0, o = 0;
  while (i < p.length && o < n) {
    let v = 0, s = 0, b;
    do {
      b = p[i++];
      v |= (b & 127) << s;
      s += 7;
    } while (b & 128);
    const c = v >>> 1;
    if (v & 1) a.fill(p[i++], o, o + c);
    else {
      a.set(p.subarray(i, i + c), o);
      i += c;
    }
    o += c;
  }
  return a;
}

/** Mattes in time order while they are made: { w, h, times: [source seconds each frame starts at], frames: [packed] }. */
export const newMattes = (w, h) => ({ w, h, times: [], frames: [] });

export function putMatte(m, t, picture) {
  let i = m.times.findIndex((x) => x > t - 1e-4);
  if (i < 0) i = m.times.length;
  const same = i < m.times.length && Math.abs(m.times[i] - t) < 1e-4;
  m.times.splice(i, same ? 1 : 0, t);
  m.frames.splice(i, same ? 1 : 0, packMatte(picture));
}

/** The frame shown at source time t: the last one that has started (-1: there are none). */
export function matteIndex(m, t) {
  const T = m.times;
  if (!T.length) return -1;
  let lo = 0, hi = T.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (T[mid] <= t + 1e-3) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function writeMattes(m) {
  const head = new TextEncoder().encode(JSON.stringify({ w: m.w, h: m.h, times: m.times.map((t) => Math.round(t * 1e5) / 1e5), sizes: m.frames.map((f) => f.length) }));
  const top = new DataView(new ArrayBuffer(8));
  top.setUint32(0, MAGIC, true);
  top.setUint32(4, head.length, true);
  return new Blob([top.buffer, head, ...m.frames], { type: 'application/octet-stream' });
}

export function readMattes(buffer) {
  const v = new DataView(buffer);
  if (buffer.byteLength < 8 || v.getUint32(0, true) !== MAGIC) throw new Error('Not a matte file');
  const len = v.getUint32(4, true);
  const { w, h, times, sizes } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, len)));
  let at = 8 + len;
  const frames = sizes.map((s) => new Uint8Array(buffer, (at += s) - s, s));
  return { w, h, times, frames };
}
