/*
 * QR codes (byte mode, error correction M, versions 1 to 10: up to 213 characters). qrOf(text) gives
 * { size, dark(x, y) }, or null when the text is too long.
 */
const ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26], BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const ALIGN = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const mul = (a, b) => { let r = 0; for (let i = 7; i >= 0; i--) { r = (r << 1) ^ ((r >>> 7) * 0x11d); r ^= ((b >>> i) & 1) * a; } return r; };
function divisor(n) {
  const out = new Array(n).fill(0);
  out[n - 1] = 1;
  let root = 1;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) out[j] = mul(out[j], root) ^ (out[j + 1] || 0);
    root = mul(root, 2);
  }
  return out;
}
function remainder(data, div) {
  const out = div.map(() => 0);
  for (const b of data) {
    const f = b ^ out.shift();
    out.push(0);
    div.forEach((d, i) => { out[i] ^= mul(d, f); });
  }
  return out;
}
/** All modules that hold data at version v, in bits. */
const rawBits = (v) => { let n = (16 * v + 128) * v + 64; if (v > 1) { const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; if (v > 6) n -= 36; } return n; };
const dataBytes = (v) => Math.floor(rawBits(v) / 8) - ECC[v] * BLOCKS[v];

const kept = new Map();
export function qrOf(text) {
  const key = String(text);
  if (!kept.has(key)) {
    if (kept.size > 40) kept.clear();
    kept.set(key, build(key));
  }
  return kept.get(key);
}

function build(text) {
  const bytes = [...new TextEncoder().encode(text)];
  let v = 1;
  while (v <= 10 && bytes.length * 8 + 4 + (v < 10 ? 8 : 16) > dataBytes(v) * 8) v++;
  if (v > 10) return null;
  const bits = [], push = (n, len) => { for (let i = len - 1; i >= 0; i--) bits.push((n >>> i) & 1); };
  push(4, 4);
  push(bytes.length, v < 10 ? 8 : 16);
  bytes.forEach((b) => push(b, 8));
  const room = dataBytes(v) * 8;
  push(0, Math.min(4, room - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < room; pad ^= 0xec ^ 0x11) push(pad, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));

  // error correction, block by block, then woven together
  const n = BLOCKS[v], raw = Math.floor(rawBits(v) / 8), short = n - (raw % n), len = Math.floor(raw / n), div = divisor(ECC[v]), blocks = [];
  for (let i = 0, k = 0; i < n; i++) {
    const part = data.slice(k, k + len - ECC[v] + (i < short ? 0 : 1));
    k += part.length;
    const ecc = remainder(part, div);
    if (i < short) part.push(null);
    blocks.push([...part, ...ecc]);
  }
  const all = [];
  for (let i = 0; i < blocks[0].length; i++) for (const b of blocks) if (b[i] !== null) all.push(b[i]);

  const size = v * 4 + 17, m = Array.from({ length: size }, () => new Uint8Array(size)), fixed = Array.from({ length: size }, () => new Uint8Array(size));
  const set = (x, y, d) => { m[y][x] = d ? 1 : 0; fixed[y][x] = 1; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, r = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && y >= 0 && x < size && y < size) set(x, y, r !== 2 && r !== 4);
    }
  }
  const al = ALIGN[v], last = al.length - 1;
  al.forEach((cx, i) => al.forEach((cy, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const format = (mask) => {
    let rem = mask; // level M is 00
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const f = ((mask << 10) | rem) ^ 0x5412, bit = (i) => (f >>> i) & 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, 1);
  };
  format(0);
  if (v >= 7) {
    let rem = v;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const f = (v << 12) | rem;
    for (let i = 0; i < 18; i++) { const a = size - 11 + (i % 3), b = Math.floor(i / 3); set(a, b, (f >>> i) & 1); set(b, a, (f >>> i) & 1); }
  }
  for (let right = size - 1, i = 0; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let k = 0; k < size; k++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - k : k;
      if (!fixed[y][x] && i < all.length * 8) { m[y][x] = (all[i >>> 3] >>> (7 - (i & 7))) & 1; i++; }
    }
  }
  // the mask that leaves the calmest picture
  const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];
  const flip = (k) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[k](x, y) === 0) m[y][x] ^= 1; };
  const cost = () => {
    let c = 0, dark = 0;
    for (let a = 0; a < size; a++) for (const at of [(i) => m[a][i], (i) => m[i][a]]) {
      let run = 1;
      for (let i = 1; i <= size; i++) { if (i < size && at(i) === at(i - 1)) run++; else { if (run >= 5) c += run - 2; run = 1; } }
    }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { dark += m[y][x]; if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) c += 3; }
    return c + Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
  };
  let best = 0, least = Infinity;
  for (let k = 0; k < 8; k++) { flip(k); format(k); const c = cost(); if (c < least) { least = c; best = k; } flip(k); }
  flip(best);
  format(best);
  return { size, dark: (x, y) => m[y][x] === 1 };
}
