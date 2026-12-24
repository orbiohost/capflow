/*
 * ProRes 4444 and 422 HQ, written from the published bitstream (SMPTE RDD 36). A frame is cut into rows
 * of 16 px; each worker makes some of them and engine/prores.js puts the frame together.
 *
 * In:  { id, rgba (the rows' pixels), width, rows: [first, count] in rows of 16 px, height, full (4444), alpha }
 * Out: { id, slices: [Uint8Array] } in order
 */
const SCAN = [0, 1, 8, 9, 2, 3, 10, 11, 16, 17, 24, 25, 18, 19, 26, 27, 4, 5, 12, 20, 13, 6, 7, 14, 21, 28, 29, 22, 15, 23, 30, 31, 32, 33, 40, 48, 41, 34, 35, 42, 49, 56, 57, 50, 43, 36, 37, 44, 51, 58, 59, 52, 45, 38, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const DC_CB = [0x04, 0x28, 0x28, 0x4d, 0x4d, 0x70, 0x70];
const RUN_CB = [0x06, 0x06, 0x05, 0x05, 0x04, 0x29, 0x29, 0x29, 0x29, 0x28, 0x28, 0x28, 0x28, 0x28, 0x28, 0x4c];
const LEV_CB = [0x04, 0x0a, 0x05, 0x06, 0x04, 0x28, 0x28, 0x28, 0x28, 0x4c];
const MATRIX = 4; // every coefficient counts the same: the finest the format has

class Bits {
  constructor() {
    this.buf = new Uint8Array(1 << 18);
    this.reset();
  }
  reset() { this.at = 0; this.acc = 0; this.n = 0; }
  put(count, value) {
    // at most 16 at a time, so the 32-bit register never overflows
    if (count > 16) { this.put(count - 16, value >>> 16); count = 16; value &= 0xffff; }
    this.acc = ((this.acc << count) | value) >>> 0;
    this.n += count;
    while (this.n >= 8) {
      this.n -= 8;
      if (this.at >= this.buf.length) { const b = new Uint8Array(this.buf.length * 2); b.set(this.buf); this.buf = b; }
      this.buf[this.at++] = (this.acc >>> this.n) & 255;
    }
    this.acc &= (1 << this.n) - 1;
  }
  end() { if (this.n) this.put(8 - this.n, 0); return this.at; }
}

function word(b, cb, val) {
  const rice = cb >> 5, exp = (cb >> 2) & 7, sw = cb & 3;
  const limit = (sw + 1) << rice;
  if (val >= limit) {
    val -= limit - (1 << exp);
    const e = 31 - Math.clz32(val);
    b.put(e - exp + sw + 1, 0);
    b.put(e + 1, val);
  } else {
    const q = val >> rice;
    if (q) b.put(q, 0);
    b.put(1, 1);
    if (rice) b.put(rice, val & ((1 << rice) - 1));
  }
}

// 8-point DCT, orthonormal, as a table: C[u][x]
const C = new Float32Array(64);
for (let u = 0; u < 8; u++) for (let x = 0; x < 8; x++) C[u * 8 + x] = Math.cos(((2 * x + 1) * u * Math.PI) / 16) * (u ? 0.5 : Math.SQRT1_2 / 2);
const tmp = new Float32Array(64);
function line(s, so, ss, d, o, ds) {
  const a0 = s[so], a1 = s[so + ss], a2 = s[so + 2 * ss], a3 = s[so + 3 * ss], a4 = s[so + 4 * ss], a5 = s[so + 5 * ss], a6 = s[so + 6 * ss], a7 = s[so + 7 * ss];
  const p0 = a0 + a7, p1 = a1 + a6, p2 = a2 + a5, p3 = a3 + a4, m0 = a0 - a7, m1 = a1 - a6, m2 = a2 - a5, m3 = a3 - a4;
  const q0 = p0 + p3, q1 = p1 + p2, r0 = p0 - p3, r1 = p1 - p2;
  d[o] = (q0 + q1) * C[0];
  d[o + 4 * ds] = (q0 - q1) * C[32];
  d[o + 2 * ds] = r0 * C[16] + r1 * C[17];
  d[o + 6 * ds] = r0 * C[48] + r1 * C[49];
  d[o + ds] = m0 * C[8] + m1 * C[9] + m2 * C[10] + m3 * C[11];
  d[o + 3 * ds] = m0 * C[24] + m1 * C[25] + m2 * C[26] + m3 * C[27];
  d[o + 5 * ds] = m0 * C[40] + m1 * C[41] + m2 * C[42] + m3 * C[43];
  d[o + 7 * ds] = m0 * C[56] + m1 * C[57] + m2 * C[58] + m3 * C[59];
}
function dct(src, at, stride, out, to) {
  for (let y = 0; y < 8; y++) line(src, at + y * stride, 1, tmp, y * 8, 1);
  for (let x = 0; x < 8; x++) line(tmp, x, 8, out, to + x, 8);
}

/** The coefficients of `blocks` blocks at quantiser q. */
function plane(b, coef, blocks, q) {
  b.reset();
  const step = 8 / (MATRIX * q);
  let prev = Math.round(coef[0] * step);
  word(b, 0xb8, prev < 0 ? -2 * prev - 1 : 2 * prev);
  let last = 5, sign = 0;
  for (let i = 1; i < blocks; i++) {
    const dc = Math.round(coef[i * 64] * step), d = dc - prev;
    const neg = d < 0 ? 1 : 0;
    const code = d ? 2 * Math.abs(d) - (neg !== sign ? 1 : 0) : 0;
    word(b, DC_CB[Math.min(last, 6)], code);
    last = code;
    sign = d ? neg : 0;
    prev = dc;
  }
  let run = 0, pr = 4, pl = 2;
  const total = blocks * 64;
  for (let i = 1; i < 64; i++) {
    for (let k = SCAN[i]; k < total; k += 64) {
      const v = coef[k] * step;
      const level = v < 0 ? -Math.floor(0.5 - v) : Math.floor(v + 0.5);
      if (!level) { run++; continue; }
      const size = Math.abs(level);
      word(b, RUN_CB[Math.min(pr, 15)], run);
      word(b, LEV_CB[Math.min(pl, 9)], size - 1);
      b.put(1, level < 0 ? 1 : 0);
      pr = run;
      pl = size;
      run = 0;
    }
  }
  return b.end();
}

function alphaPlane(b, a, n) {
  b.reset();
  let prev = 65535, run = 0;
  const diff = (cur) => {
    let d = (cur - prev) & 65535;
    if (d >= 65536 - 64) d -= 65536;
    if (!d || d > 64 || d < -64) { b.put(1, 1); b.put(16, d & 65535); }
    else { b.put(1, 0); b.put(6, Math.abs(d) - 1); b.put(1, d < 0 ? 1 : 0); }
    prev = cur;
  };
  const runs = () => {
    if (!run) return b.put(1, 1);
    b.put(1, 0);
    if (run < 16) b.put(4, run); else b.put(15, run);
    run = 0;
  };
  diff(a[0]);
  for (let i = 1; i < n; i++) {
    if (a[i] === prev) { run++; continue; }
    runs();
    diff(a[i]);
  }
  if (run) runs();
  return b.end();
}

const bits = [new Bits(), new Bits(), new Bits(), new Bits()];
const Y = new Float32Array(128 * 16), U = new Float32Array(128 * 16), V = new Float32Array(128 * 16), A = new Uint16Array(128 * 16);
const cY = new Float32Array(32 * 64), cU = new Float32Array(32 * 64), cV = new Float32Array(32 * 64);
let q = 1; // where the slice before ended up: neighbours are alike

function slice(rgba, width, lines, x0, mbs, full, alpha) {
  const w = mbs * 16, cw = full ? w : w / 2;
  for (let y = 0; y < 16; y++) {
    const row = Math.min(lines - 1, y) * width;
    for (let x = 0; x < w; x++) {
      const s = (row + Math.min(width - 1, x0 + x)) * 4, i = y * w + x;
      const r = rgba[s], g = rgba[s + 1], b = rgba[s + 2];
      // BT.709, video levels, as numbers around 0 with 9 bits to the full range
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      Y[i] = 32 + (l * 438) / 255 - 256;
      const u = ((b - l) / 1.8556) * (448 / 255), v = ((r - l) / 1.5748) * (448 / 255);
      if (full) { U[i] = u; V[i] = v; }
      else if (x & 1) { U[y * cw + (x >> 1)] = (U[y * cw + (x >> 1)] + u) / 2; V[y * cw + (x >> 1)] = (V[y * cw + (x >> 1)] + v) / 2; }
      else { U[y * cw + (x >> 1)] = u; V[y * cw + (x >> 1)] = v; }
      if (alpha) A[i] = rgba[s + 3] * 257;
    }
  }
  let n = 0;
  for (let m = 0; m < mbs; m++) for (let k = 0; k < 4; k++) dct(Y, (k >> 1) * 8 * w + m * 16 + (k & 1) * 8, w, cY, 64 * n++);
  // colour goes down first, then right
  const per = full ? 4 : 2;
  n = 0;
  for (let m = 0; m < mbs; m++) for (let k = 0; k < per; k++, n++) {
    const at = (k & 1) * 8 * cw + m * (full ? 16 : 8) + (k >> 1) * 8;
    dct(U, at, cw, cU, 64 * n);
    dct(V, at, cw, cV, 64 * n);
  }
  // about one and a half times what Apple's own encoder aims for, at most
  const most = mbs * (full ? 250 : 170);
  let size;
  for (q = Math.max(1, q - 1); ; q = Math.min(128, Math.max(q + 1, Math.ceil(q * Math.min(2, (size[0] + size[1] + size[2]) / most))))) {
    size = [plane(bits[0], cY, mbs * 4, q), plane(bits[1], cU, mbs * per, q), plane(bits[2], cV, mbs * per, q)];
    if (size[0] + size[1] + size[2] <= most || q >= 128) break;
  }
  if (alpha) size.push(alphaPlane(bits[3], A, w * 16));
  const head = 2 + 2 * (size.length - 1);
  const out = new Uint8Array(head + size.reduce((a, b) => a + b, 0));
  out[0] = head * 8;
  out[1] = q;
  let at = head;
  size.forEach((s, i) => {
    if (i < size.length - 1) { out[2 + i * 2] = s >> 8; out[3 + i * 2] = s & 255; }
    out.set(bits[i].buf.subarray(0, s), at);
    at += s;
  });
  return out;
}

/** The widths (in 16 px) a row is cut into: eights, then what is left as 4, 2, 1. */
const cuts = (mbs) => {
  const out = Array(mbs >> 3).fill(8);
  for (const n of [4, 2, 1]) if (mbs & n) out.push(n);
  return out;
};

export function encodeRows({ rgba, width, height, rows: [first, count], full, alpha }) {
  const slices = [];
  const mbs = Math.ceil(width / 16);
  for (let r = 0; r < count; r++) {
    const px = rgba.subarray(r * 16 * width * 4), lines = Math.min(16, height - (first + r) * 16);
    let x = 0;
    for (const n of cuts(mbs)) {
      slices.push(slice(px, width, lines, x * 16, n, full, alpha));
      x += n;
    }
  }
  return slices;
}

if (typeof WorkerGlobalScope !== 'undefined') {
  self.onmessage = (e) => {
    try {
      const slices = encodeRows(e.data);
      self.postMessage({ id: e.data.id, slices }, slices.map((s) => s.buffer));
    } catch (err) {
      self.postMessage({ id: e.data.id, error: String(err?.message || err) });
    }
  };
}
