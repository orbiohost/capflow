/*
 * A small zip writer and reader for project files. Entries are stored, not compressed: video,
 * audio and images are compressed already, and storing keeps saving fast. ZIP64 records are
 * written when a file or the archive passes 4 GB.
 *
 * Writing builds a Blob out of the headers and the original Blobs (nothing is copied into
 * memory), so the browser can save a multi-gigabyte project straight to disk. Reading slices
 * entries straight out of the File, also without copying.
 */

const MAX32 = 0xffffffff;
const MAX16 = 0xffff;

// ---- CRC-32 ------------------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crcUpdate(crc, bytes) {
  let c = crc;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return c;
}

/** CRC-32 of a Blob, read in chunks. onBytes(n) reports progress. */
async function crcOfBlob(blob, onBytes, signal) {
  let crc = 0xffffffff;
  const reader = blob.stream().getReader();
  for (;;) {
    if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' });
    const { done, value } = await reader.read();
    if (done) break;
    crc = crcUpdate(crc, value);
    onBytes?.(value.length);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// ---- writing -----------------------------------------------------------------------------------

const enc = new TextEncoder();

function dosDateTime(d = new Date()) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const date = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

const set64 = (view, at, n) => {
  view.setUint32(at, n % 2 ** 32, true);
  view.setUint32(at + 4, Math.floor(n / 2 ** 32), true);
};

/**
 * Build a zip. entries: [{ path, blob }] (a path ending in '/' is a folder).
 * onProgress(fraction) while checksums are worked out. Resolves to a Blob.
 */
export async function writeZip(entries, { onProgress, signal, type = 'application/zip' } = {}) {
  const total = entries.reduce((n, e) => n + (e.blob?.size || 0), 0) || 1;
  let done = 0;
  const { time, date } = dosDateTime();
  const parts = [];
  const central = [];
  let offset = 0;

  for (const entry of entries) {
    const name = enc.encode(entry.path);
    const isDir = entry.path.endsWith('/');
    const blob = isDir ? null : entry.blob;
    const size = blob?.size || 0;
    const crc = blob ? await crcOfBlob(blob, (n) => onProgress?.((done += n) / total), signal) : 0;
    const big = size >= MAX32 || offset >= MAX32;

    // local header (+ ZIP64 sizes when needed)
    const localExtra = size >= MAX32 ? 20 : 0;
    const lh = new DataView(new ArrayBuffer(30 + name.length + localExtra));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint16(4, big ? 45 : 20, true);
    lh.setUint16(6, 0x0800, true); // names are UTF-8
    lh.setUint16(8, 0, true); // stored
    lh.setUint16(10, time, true);
    lh.setUint16(12, date, true);
    lh.setUint32(14, crc, true);
    lh.setUint32(18, size >= MAX32 ? MAX32 : size, true);
    lh.setUint32(22, size >= MAX32 ? MAX32 : size, true);
    lh.setUint16(26, name.length, true);
    lh.setUint16(28, localExtra, true);
    new Uint8Array(lh.buffer).set(name, 30);
    if (localExtra) {
      lh.setUint16(30 + name.length, 0x0001, true);
      lh.setUint16(32 + name.length, 16, true);
      set64(lh, 34 + name.length, size);
      set64(lh, 42 + name.length, size);
    }
    parts.push(lh.buffer);
    if (blob) parts.push(blob);

    // its central directory record, for later
    const zip64 = [];
    if (size >= MAX32) zip64.push(size, size);
    if (offset >= MAX32) zip64.push(offset);
    const cdExtra = zip64.length ? 4 + zip64.length * 8 : 0;
    const cd = new DataView(new ArrayBuffer(46 + name.length + cdExtra));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 45, true);
    cd.setUint16(6, big ? 45 : 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, time, true);
    cd.setUint16(14, date, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, size >= MAX32 ? MAX32 : size, true);
    cd.setUint32(24, size >= MAX32 ? MAX32 : size, true);
    cd.setUint16(28, name.length, true);
    cd.setUint16(30, cdExtra, true);
    cd.setUint32(38, isDir ? 0x10 : 0, true); // folder attribute
    cd.setUint32(42, offset >= MAX32 ? MAX32 : offset, true);
    new Uint8Array(cd.buffer).set(name, 46);
    if (cdExtra) {
      cd.setUint16(46 + name.length, 0x0001, true);
      cd.setUint16(48 + name.length, zip64.length * 8, true);
      zip64.forEach((v, i) => set64(cd, 50 + name.length + i * 8, v));
    }
    central.push(cd.buffer);
    offset += lh.byteLength + size;
  }

  const cdOffset = offset;
  const cdSize = central.reduce((n, b) => n + b.byteLength, 0);
  parts.push(...central);
  const needs64 = entries.length >= MAX16 || cdOffset >= MAX32 || cdSize >= MAX32;
  if (needs64) {
    const z = new DataView(new ArrayBuffer(56 + 20));
    z.setUint32(0, 0x06064b50, true);
    set64(z, 4, 44);
    z.setUint16(12, 45, true);
    z.setUint16(14, 45, true);
    set64(z, 24, entries.length);
    set64(z, 32, entries.length);
    set64(z, 40, cdSize);
    set64(z, 48, cdOffset);
    // locator
    z.setUint32(56, 0x07064b50, true);
    set64(z, 64, cdOffset + cdSize);
    z.setUint32(72, 1, true);
    parts.push(z.buffer);
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, Math.min(entries.length, MAX16), true);
  end.setUint16(10, Math.min(entries.length, MAX16), true);
  end.setUint32(12, Math.min(cdSize, MAX32), true);
  end.setUint32(16, Math.min(cdOffset, MAX32), true);
  parts.push(end.buffer);
  onProgress?.(1);
  return new Blob(parts, { type });
}

// ---- reading -----------------------------------------------------------------------------------

const read64 = (view, at) => view.getUint32(at, true) + view.getUint32(at + 4, true) * 2 ** 32;
const bad = (msg = 'This is not a CapFlow project file, or it is damaged.') => new Error(msg);

/**
 * List a zip's entries without reading their contents.
 * Resolves to [{ path, size, blob() }]; blob() is a slice of the file (stored entries only).
 */
export async function readZip(file) {
  const tailSize = Math.min(file.size, 22 + MAX16 + 20);
  const tail = new DataView(await file.slice(file.size - tailSize).arrayBuffer());
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw bad();
  let count = tail.getUint16(eocd + 10, true);
  let cdSize = tail.getUint32(eocd + 12, true);
  let cdOffset = tail.getUint32(eocd + 16, true);
  if (count === MAX16 || cdSize === MAX32 || cdOffset === MAX32) {
    const loc = eocd - 20;
    if (loc < 0 || tail.getUint32(loc, true) !== 0x07064b50) throw bad();
    const at = read64(tail, loc + 8);
    const z = new DataView(await file.slice(at, at + 56).arrayBuffer());
    if (z.getUint32(0, true) !== 0x06064b50) throw bad();
    count = read64(z, 32);
    cdSize = read64(z, 40);
    cdOffset = read64(z, 48);
  }

  const cd = new DataView(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const dec = new TextDecoder();
  const out = [];
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (cd.getUint32(p, true) !== 0x02014b50) throw bad();
    const method = cd.getUint16(p + 10, true);
    let size = cd.getUint32(p + 24, true);
    let compressed = cd.getUint32(p + 20, true);
    const nameLen = cd.getUint16(p + 28, true);
    const extraLen = cd.getUint16(p + 30, true);
    const commentLen = cd.getUint16(p + 32, true);
    let local = cd.getUint32(p + 42, true);
    const path = dec.decode(new Uint8Array(cd.buffer, p + 46, nameLen));
    // ZIP64 extra field: the values that didn't fit, in this order
    let e = p + 46 + nameLen;
    const extraEnd = e + extraLen;
    while (e + 4 <= extraEnd) {
      const id = cd.getUint16(e, true);
      const len = cd.getUint16(e + 2, true);
      if (id === 0x0001) {
        let q = e + 4;
        if (size === MAX32) {
          size = read64(cd, q);
          q += 8;
        }
        if (compressed === MAX32) {
          compressed = read64(cd, q);
          q += 8;
        }
        if (local === MAX32) local = read64(cd, q);
      }
      e += 4 + len;
    }
    p = extraEnd + commentLen;
    if (path.endsWith('/')) continue;
    out.push({
      path,
      size,
      async blob(type = '') {
        if (method !== 0) throw bad(`"${path}" is compressed. Save the project from CapFlow again rather than re-zipping it.`);
        const lh = new DataView(await file.slice(local, local + 30).arrayBuffer());
        if (lh.getUint32(0, true) !== 0x04034b50) throw bad();
        const start = local + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
        return file.slice(start, start + compressed, type);
      },
    });
  }
  return out;
}
