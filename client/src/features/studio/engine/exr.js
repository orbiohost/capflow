/*
 * OpenEXR files with everything in them: every channel of every part, not only the picture. Render
 * programs keep the picture's light, depth, normals and object names (Cryptomatte) side by side in one
 * file; this reads and writes such files. Works in a worker (exr.worker.js) and in Node.
 *
 *   const exr = openExr(arrayBuffer);        // { width, height, layers: [{ name, channels }], crypto: [...] }
 *   const planes = await exr.read(channels); // a Float32Array per channel, top row first
 *
 * Read here: files without compression and with RLE, ZIPS and ZIP, in lines or tiles, one or many
 * parts. PIZ, PXR24 and B44 go through Three.js, four channels at a time.
 */
import { unzlibSync, zlibSync } from 'three/addons/libs/fflate.module.js';

const MAGIC = 0x01312f76;
const COMPRESSIONS = ['none', 'RLE', 'ZIPS', 'ZIP', 'PIZ', 'PXR24', 'B44', 'B44A', 'DWAA', 'DWAB'];
const LINES = { none: 1, RLE: 1, ZIPS: 1, ZIP: 16 };
const text = new TextDecoder();
const UINT = 0, HALF = 1;
const bytesOf = (type) => (type === HALF ? 2 : 4);

let halves = null;
/** Every 16-bit float as a normal one. */
function halfTable() {
  if (halves) return halves;
  halves = new Float32Array(65536);
  for (let i = 0; i < 65536; i++) {
    const s = i & 0x8000 ? -1 : 1, e = (i >> 10) & 31, m = i & 1023;
    halves[i] = e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15);
  }
  return halves;
}

class Reader {
  constructor(buffer, at = 0) {
    this.v = new DataView(buffer);
    this.b = new Uint8Array(buffer);
    this.at = at;
  }

  int() { this.at += 4; return this.v.getInt32(this.at - 4, true); }

  name() {
    const end = this.b.indexOf(0, this.at);
    if (end < 0) throw new Error('the file is cut short');
    const s = text.decode(this.b.subarray(this.at, end));
    this.at = end + 1;
    return s;
  }
}

/** One part's header, or null at the end of the list. */
function readHeader(r) {
  const h = { attrs: {}, from: r.at };
  for (;;) {
    const start = r.at, name = r.name();
    if (!name) {
      h.to = r.at;
      return start === h.from ? null : h;
    }
    const type = r.name(), size = r.int(), at = r.at, end = at + size;
    if (size < 0 || end > r.b.length) throw new Error('the file is cut short');
    if (type === 'chlist') {
      h.channels = [];
      h.chlist = { from: at - 4, to: end };
      while (r.at < end - 1) {
        const c = { name: r.name(), type: r.int() };
        c.tail = r.b.slice(r.at, r.at + 12);
        r.at += 4;
        c.sx = r.int();
        c.sy = r.int();
        h.channels.push(c);
      }
    } else if (type === 'compression') h.compression = COMPRESSIONS[r.b[at]] || `type ${r.b[at]}`;
    else if (name === 'dataWindow' || name === 'displayWindow') h[name] = [r.int(), r.int(), r.int(), r.int()];
    else if (type === 'tiledesc') h.tiles = { w: r.int(), h: r.int(), mode: r.b[at + 8] };
    else if (type === 'string') h.attrs[name] = text.decode(r.b.subarray(at, end));
    else if (name === 'chunkCount') h.chunks = r.int();
    r.at = end;
  }
}

/** Undo what every byte-wise compression does last: differences, and low / high bytes kept apart. */
function unmix(src) {
  const n = src.length, out = new Uint8Array(n), half = (n + 1) >> 1;
  for (let i = 1; i < n; i++) src[i] = src[i - 1] + src[i] - 128;
  for (let i = 0, a = 0, b = half; i < n;) {
    out[i++] = src[a++];
    if (i < n) out[i++] = src[b++];
  }
  return out;
}
function mix(src) {
  const n = src.length, out = new Uint8Array(n), half = (n + 1) >> 1;
  for (let i = 0; i < n; i++) out[i % 2 ? half + (i >> 1) : i >> 1] = src[i];
  for (let i = n - 1; i > 0; i--) out[i] = out[i] - out[i - 1] + 128;
  return out;
}
function unRle(src, size) {
  const out = new Uint8Array(size);
  let o = 0;
  for (let i = 0; i < src.length && o < size;) {
    const n = (src[i++] << 24) >> 24;
    if (n < 0) {
      out.set(src.subarray(i, i - n), o);
      i -= n;
      o -= n;
    } else {
      out.fill(src[i++], o, o + n + 1);
      o += n + 1;
    }
  }
  return out;
}

/** Channel names in the order people read them: R G B A, X Y Z, U V. */
const ORDER = 'RGBAXYZUVW';
const rank = (s) => (s.length === 1 && ORDER.includes(s.toUpperCase()) ? ORDER.indexOf(s.toUpperCase()) : s.startsWith('r') || s.startsWith('R') ? 0 : /^g/i.test(s) ? 1 : /^b/i.test(s) ? 2 : /^a/i.test(s) ? 3 : 20);

export function openExr(buffer) {
  const r = new Reader(buffer);
  if (r.v.getUint32(0, true) !== MAGIC) throw new Error('it is not an OpenEXR file');
  const flags = r.v.getUint32(4, true) >> 8;
  if (flags & 8) throw new Error('it holds deep data (many depths per pixel), which can’t be shown');
  const multi = !!(flags & 16);
  r.at = 8;
  const parts = [];
  if (multi) for (let h = readHeader(r); h; h = readHeader(r)) parts.push(h);
  else parts.push(readHeader(r));
  const first = parts[0];
  if (!first?.channels || !first.dataWindow) throw new Error('its header could not be read');
  const [X0, Y0, X1, Y1] = first.displayWindow || first.dataWindow;
  const width = X1 - X0 + 1, height = Y1 - Y0 + 1;
  if (!(width > 0 && height > 0 && width * height < 2 ** 28)) throw new Error('its size makes no sense');
  const named = [];
  for (const [index, p] of parts.entries()) {
    const [x0, y0, x1, y1] = p.dataWindow;
    p.w = x1 - x0 + 1;
    p.h = y1 - y0 + 1;
    p.dx = x0 - X0;
    p.dy = y0 - Y0;
    p.index = index;
    if (p.tiles && !(flags & 2) && !/tile/.test(p.attrs.type || '')) delete p.tiles;
    p.lines = p.tiles ? p.tiles.h : LINES[p.compression];
    // tiles: the full-size level comes first
    const across = p.tiles ? Math.ceil(p.w / p.tiles.w) : 1;
    p.count = across * Math.ceil(p.h / (p.lines || 1));
    p.table = r.at;
    if (multi) r.at += 8 * p.chunks;
    let at = 0;
    for (const c of p.channels) {
      c.part = index;
      c.at = at;
      at += bytesOf(c.type);
      // (a part's name stands in front, unless its channels already carry it)
      const pre = multi && p.attrs.name && !c.name.startsWith(`${p.attrs.name}.`) && !/^(rgba?|beauty)$/i.test(p.attrs.name) ? `${p.attrs.name}.` : '';
      c.full = pre + c.name;
      named.push(c);
    }
    p.stride = at;
  }

  // "ViewLayer.Combined.R" is channel R of the layer "ViewLayer.Combined"
  const groups = new Map();
  for (const c of named) {
    if (c.sx !== 1 || c.sy !== 1) continue; // half-size colour (luminance / chroma files)
    const dot = c.full.lastIndexOf('.');
    const layer = dot < 0 ? '' : c.full.slice(0, dot);
    c.short = c.full.slice(dot + 1);
    // plain Z beside R G B A is a layer of its own
    const key = !layer && /^(z|depth.*|zback)$/i.test(c.short) ? c.short : layer;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  // Cryptomatte: ranks "name00", "name01"… of (which, how much) pairs, and a list of the names
  const crypto = [];
  for (const p of parts) for (const [k, v] of Object.entries(p.attrs)) {
    const id = /^cryptomatte\/([^/]+)\/name$/.exec(k)?.[1];
    if (!id || crypto.some((c) => c.name === v)) continue;
    let manifest = {};
    try { manifest = JSON.parse(p.attrs[`cryptomatte/${id}/manifest`] || '{}'); } catch { /* names unknown: numbers instead */ }
    const ranks = [...groups.keys()].filter((g) => g.startsWith(v) && /^\d\d$/.test(g.slice(v.length))).sort();
    if (ranks.length) crypto.push({ name: v, manifest, ranks: ranks.map((g) => groups.get(g).sort((a, b) => rank(a.short) - rank(b.short))) });
    // its preview picture is noise to look at
    for (const g of [...groups.keys()]) if (g === v || ranks.includes(g)) groups.delete(g);
  }
  const layers = [...groups].map(([name, channels]) => ({ name, channels: channels.sort((a, b) => rank(a.short) - rank(b.short)) }));

  const read = async (channels) => {
    const out = channels.map(() => new Float32Array(width * height));
    for (const p of parts) {
      const want = channels.map((c, i) => [c, out[i]]).filter(([c]) => c.part === p.index);
      if (!want.length) continue;
      if (p.lines) readPart(p, want);
      else await viaThree(p, want);
    }
    return out;
  };

  function readPart(p, want) {
    const { v, b } = r, half = halfTable();
    for (let i = 0; i < p.count; i++) {
      let at = Number(v.getBigUint64(p.table + i * 8, true));
      if (!at || at + 8 > b.length) continue; // a render that was stopped: that piece stays black
      if (multi) at += 4;
      let x = 0, y, w = p.w;
      if (p.tiles) {
        const tx = v.getInt32(at, true), ty = v.getInt32(at + 4, true);
        if (v.getInt32(at + 8, true) || v.getInt32(at + 12, true)) continue; // a smaller copy
        x = tx * p.tiles.w;
        y = ty * p.tiles.h;
        w = Math.min(p.tiles.w, p.w - x);
        at += 16;
      } else {
        y = v.getInt32(at, true) - p.dataWindow[1];
        at += 4;
      }
      const h = Math.min(p.lines, p.h - y), size = v.getInt32(at, true), full = w * h * p.stride;
      if (h <= 0 || w <= 0) continue;
      let data = b.subarray(at + 4, at + 4 + size);
      if (size < full) data = p.compression === 'RLE' ? unmix(unRle(data, full)) : p.compression === 'none' ? data : unmix(unzlibSync(data, { out: new Uint8Array(full) }));
      if (data.length < full) continue;
      const d = new DataView(data.buffer, data.byteOffset, full);
      for (const [c, plane] of want) for (let row = 0; row < h; row++) {
        const Y = y + row + p.dy;
        if (Y < 0 || Y >= height) continue;
        let q = row * w * p.stride + c.at * w, o = Y * width + x + p.dx;
        const step = bytesOf(c.type), from = Math.max(0, -(x + p.dx)), to = Math.min(w, width - x - p.dx);
        q += from * step;
        o += from;
        for (let k = from; k < to; k++, q += step, o++) plane[o] = c.type === HALF ? half[d.getUint16(q, true)] : c.type === UINT ? d.getUint32(q, true) : d.getFloat32(q, true);
      }
    }
  }

  /** The compressions Three.js can undo: the same file with the wanted channels called R, G, B and A. */
  async function viaThree(p, want) {
    if (p.tiles) throw new Error(`it is saved in tiles with ${p.compression} compression. Save it with ZIP compression`);
    const dwa = p.compression.startsWith('DWA'), short = (c) => c.name.split('.').pop();
    // DWA goes by the channels' names, and three knows one set of colours a part
    if (dwa && (p.channels.filter((c) => short(c) === 'R').length > 1 || want.some(([c], i) => !'RGBA'.includes(short(c)) || want.findIndex(([x]) => short(x) === short(c)) !== i))) throw new Error(`it has layers with ${p.compression} compression. Save it with ZIP compression`);
    if (p.channels.some((c) => c.type === UINT || c.sx !== 1)) throw new Error(`it has whole-number channels with ${p.compression} compression. Save it with ZIP compression`);
    const [{ FloatType }, { EXRLoader }] = await Promise.all([import('three'), import('three/addons/loaders/EXRLoader.js')]);
    for (const type of [1, 2]) {
      const list = want.filter(([c]) => c.type === type);
      for (let i = 0; i < list.length; i += 4) {
        const four = list.slice(i, i + 4);
        // three needs R, G and B: spare names go to channels of the same kind
        const spare = p.channels.filter((c) => c.type === type && !four.some(([x]) => x === c));
        const names = dwa ? new Map(p.channels.map((c) => [c, short(c)])) : new Map(four.map(([c], k) => [c, 'RGBA'[k]]));
        if (!dwa) for (let k = four.length; k < 3; k++) if (spare[k - four.length]) names.set(spare[k - four.length], 'RGB'[k]);
        const single = names.size < 3; // fewer than three such channels: as brightness, one at a time
        for (const batch of single ? four.map((x) => [x]) : [four]) {
          const as = single ? new Map([[batch[0][0], 'Y']]) : names;
          const t = new EXRLoader().setDataType(FloatType).parse(renamed(p, as));
          for (const [c, plane] of batch) {
            const k = single ? 0 : 'RGBA'.indexOf(as.get(c));
            for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
              const X = x + p.dx, Y = y + p.dy;
              if (X >= 0 && X < width && Y >= 0 && Y < height) plane[Y * width + X] = t.data[((p.h - 1 - y) * p.w + x) * 4 + k];
            }
          }
        }
      }
    }
  }

  /** One part as a file of its own, with other names for its channels. */
  function renamed(p, names) {
    const enc = new TextEncoder(), chans = [];
    p.channels.forEach((c, i) => {
      const n = names.get(c) || `x${i}`, e = new Uint8Array(n.length + 17);
      e.set(enc.encode(n));
      new DataView(e.buffer).setInt32(n.length + 1, c.type, true);
      e.set(c.tail, n.length + 5);
      chans.push(e);
    });
    const size = chans.reduce((n, e) => n + e.length, 1), lead = new DataView(new ArrayBuffer(8)), len = new DataView(new ArrayBuffer(4));
    lead.setUint32(0, MAGIC, true);
    lead.setUint32(4, 2 | (flags & 4 ? 0x400 : 0), true);
    len.setInt32(0, size, true);
    const head = [new Uint8Array(lead.buffer), r.b.subarray(p.from, p.chlist.from), new Uint8Array(len.buffer), ...chans, new Uint8Array(1), r.b.subarray(p.chlist.to, p.to)];
    const chunks = [];
    for (let i = 0; i < Math.ceil(p.h / { PIZ: 32, B44: 32, B44A: 32, PXR24: 16, DWAA: 32, DWAB: 256 }[p.compression]); i++) {
      const at = Number(r.v.getBigUint64(p.table + i * 8, true)) + (multi ? 4 : 0);
      chunks.push(r.b.subarray(at, at + 8 + r.v.getInt32(at + 4, true)));
    }
    const table = new DataView(new ArrayBuffer(chunks.length * 8));
    let at = head.reduce((n, e) => n + e.length, 0) + table.byteLength;
    chunks.forEach((c, i) => { table.setBigUint64(i * 8, BigInt(at), true); at += c.length; });
    const out = new Uint8Array(at);
    at = 0;
    for (const e of [...head, new Uint8Array(table.buffer), ...chunks]) {
      out.set(e, at);
      at += e.length;
    }
    return out.buffer;
  }

  return { width, height, parts, layers, crypto, compression: first.compression, read };
}

// ---- writing --------------------------------------------------------------------------------------

const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
/** A number as a 16-bit float. */
export function toHalf(x) {
  f32[0] = x;
  const b = u32[0], s = (b >>> 16) & 0x8000, e = ((b >>> 23) & 255) - 112, m = b & 0x7fffff;
  if (e >= 31) return s | (e === 143 && m ? 0x7e00 : e === 143 ? 0x7c00 : 0x7bff); // too bright: the brightest there is
  if (e <= 0) return e < -10 ? s : s | Math.round((m | 0x800000) / 2 ** (14 - e));
  return s | ((e << 10) + ((m + 0x1000) >> 13));
}

/**
 * An EXR file (ZIP compression, 16-bit floats) from channels [{ name, data }], each a Float32Array of
 * linear light, top row first; premultiplied by alpha, as the format wants.
 */
export function writeExr({ width: w, height: h, channels, attrs = {} }) {
  const enc = new TextEncoder(), head = [];
  const push = (...b) => head.push(...b);
  const int = (n) => push(n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255);
  const float = (n) => { f32[0] = n; int(u32[0]); };
  const str = (s) => push(...enc.encode(s), 0);
  const attr = (name, type, size, fn) => { str(name); str(type); int(size); fn(); };
  // names have to stand in alphabetical order, byte by byte
  const list = [...channels].sort((a, b) => (a.name < b.name ? -1 : 1));
  const long = list.some((c) => c.name.length > 31);
  int(MAGIC);
  int(2 | (long ? 0x400 : 0));
  attr('channels', 'chlist', list.reduce((n, c) => n + enc.encode(c.name).length + 17, 1), () => {
    for (const c of list) {
      str(c.name);
      int(HALF);
      int(0);
      int(1);
      int(1);
    }
    push(0);
  });
  attr('compression', 'compression', 1, () => push(3));
  for (const n of ['dataWindow', 'displayWindow']) attr(n, 'box2i', 16, () => { int(0); int(0); int(w - 1); int(h - 1); });
  attr('lineOrder', 'lineOrder', 1, () => push(0));
  attr('pixelAspectRatio', 'float', 4, () => float(1));
  attr('screenWindowCenter', 'v2f', 8, () => { float(0); float(0); });
  attr('screenWindowWidth', 'float', 4, () => float(1));
  for (const [k, v] of Object.entries(attrs)) attr(k, 'string', enc.encode(v).length, () => push(...enc.encode(v)));
  push(0);
  const blocks = Math.ceil(h / 16), table = new DataView(new ArrayBuffer(blocks * 8)), out = [new Uint8Array(head), table];
  let at = head.length + blocks * 8;
  for (let i = 0; i < blocks; i++) {
    const y = i * 16, rows = Math.min(16, h - y), raw = new DataView(new ArrayBuffer(rows * w * list.length * 2));
    let q = 0;
    for (let row = 0; row < rows; row++) for (const c of list) for (let x = 0, o = (y + row) * w; x < w; x++, q += 2) raw.setUint16(q, toHalf(c.data[o + x]), true);
    const bytes = new Uint8Array(raw.buffer), small = zlibSync(mix(bytes), { level: 4 });
    const data = small.length < bytes.length ? small : bytes, lead = new DataView(new ArrayBuffer(8));
    lead.setInt32(0, y, true);
    lead.setInt32(4, data.length, true);
    table.setBigUint64(i * 8, BigInt(at), true);
    out.push(lead, data);
    at += 8 + data.length;
  }
  return new Blob(out, { type: 'image/x-exr' });
}

// ---- Cryptomatte ---------------------------------------------------------------------------------

/**
 * The objects of a Cryptomatte, biggest first: [{ id, name, size, mask: Uint8Array }] (`size`: pixels
 * covered; `mask`: how much of each pixel is the object). planes: the ranks' channels as read, in pairs.
 */
export function cryptoObjects({ manifest }, planes, { most = 40 } = {}) {
  const n = planes[0].length, sizes = new Map(), bits = [];
  for (let k = 0; k < planes.length; k += 2) {
    const id = new Uint32Array(planes[k].buffer, planes[k].byteOffset, n), much = planes[k + 1];
    bits.push([id, much]);
    if (much) for (let i = 0; i < n; i++) if (much[i] > 0 && id[i]) sizes.set(id[i], (sizes.get(id[i]) || 0) + much[i]);
  }
  const names = new Map(Object.entries(manifest).map(([name, hex]) => [parseInt(hex, 16) >>> 0, name]));
  const top = [...sizes].filter(([, s]) => s >= 1).sort((a, b) => b[1] - a[1]).slice(0, most);
  const list = top.map(([id, size]) => ({ id, name: names.get(id) || `Object ${id.toString(16)}`, size: Math.round(size), sum: new Float32Array(n) }));
  const by = new Map(list.map((o) => [o.id, o.sum]));
  for (const [id, much] of bits) if (much) for (let i = 0; i < n; i++) if (much[i] > 0) {
    const s = by.get(id[i]);
    if (s) s[i] += much[i];
  }
  return { count: sizes.size, objects: list.map(({ sum, ...o }) => ({ ...o, mask: Uint8Array.from(sum, (v) => Math.min(255, Math.round(v * 255))) })) };
}
