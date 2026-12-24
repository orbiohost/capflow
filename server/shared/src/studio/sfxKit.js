/*
 * The sound maker behind the built-in sound effects (sfxSounds.js): plain JavaScript on Float32Arrays,
 * so it gives the same sound in every browser and can be checked in Node.
 *
 * A value that moves is a number, [from, to] (or more points, spread evenly), or a function of 0..1.
 * Everything is calculated at 48 kHz, the same each time.
 */
export const RATE = 48000;
const STEP = 16; // samples between two looks at a moving value

const curve = (v) => {
  if (typeof v === 'function') return v;
  if (!Array.isArray(v)) return () => v;
  const n = v.length - 1;
  const glide = v.every((x) => x > 0); // pitch and loudness are heard as ratios
  return (p) => {
    const i = Math.min(n - 1, Math.floor(p * n)), q = p * n - i;
    return glide ? v[i] * (v[i + 1] / v[i]) ** q : v[i] + (v[i + 1] - v[i]) * q;
  };
};
const samples = (d) => Math.max(2, Math.round(d * RATE));
// takes the corners off square and saw waves, which would whistle at high notes
const corner = (p, dp) => (p < dp ? ((p /= dp), p + p - p * p - 1) : p > 1 - dp ? ((p = (p - 1) / dp), p * p + p + p + 1) : 0);

export function makeSfxKit(seconds, seed = 1) {
  const N = samples(seconds);
  let s = seed >>> 0 || 1;
  const random = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (a, b) => a + (b - a) * random();
  const L = new Float32Array(N), R = new Float32Array(N);

  /** A wave of d seconds at f hertz. fm: { ratio, index } bends it with a second wave (bells, metal). */
  const osc = (d, f, wave = 'sine', { fm, vib } = {}) => {
    const out = new Float32Array(samples(d)), hz = curve(f), ratio = fm?.ratio || 1, index = curve(fm?.index || 0);
    let p = 0, m = 0, dp = 0, ix = 0;
    for (let i = 0; i < out.length; i++) {
      if (i % STEP === 0) {
        const q = i / out.length;
        dp = Math.min(0.45, (hz(q) * (vib ? 1 + vib.depth * Math.sin((2 * Math.PI * vib.rate * i) / RATE) : 1)) / RATE);
        if (fm) ix = index(q);
      }
      const w = fm ? (((p + (ix * Math.sin(2 * Math.PI * m)) / (2 * Math.PI)) % 1) + 1) % 1 : p;
      out[i] = wave === 'sine' ? Math.sin(2 * Math.PI * w)
        : wave === 'triangle' ? 1 - 4 * Math.abs(w - 0.5)
        : wave === 'saw' ? 2 * w - 1 - corner(w, dp)
        : (w < 0.5 ? 1 : -1) + corner(w, dp) - corner((w + 0.5) % 1, dp);
      p = (p + dp) % 1;
      m = (m + dp * ratio) % 1;
    }
    return out;
  };

  const noise = (d, colour = 'white') => {
    const out = new Float32Array(samples(d));
    let a = 0, b = 0, c = 0;
    for (let i = 0; i < out.length; i++) {
      const w = random() * 2 - 1;
      if (colour === 'white') out[i] = w;
      else if (colour === 'pink') {
        a = 0.99765 * a + w * 0.099046;
        b = 0.963 * b + w * 0.2965164;
        c = 0.57 * c + w * 1.0526913;
        out[i] = (a + b + c + w * 0.1848) * 0.25;
      } else out[i] = (a = (a + 0.02 * w) / 1.02) * 3.5;
    }
    return out;
  };

  /** type: low | high | band, at f hertz (may move). */
  const filt = (x, type, f, q = 0.7) => {
    const out = new Float32Array(x.length), hz = curve(f), qs = curve(q);
    let b = 0, c = 0, g = 0, k = 1;
    for (let i = 0; i < x.length; i++) {
      if (i % STEP === 0) {
        const p = i / x.length;
        g = Math.tan((Math.PI * Math.min(Math.max(hz(p), 10), RATE * 0.45)) / RATE);
        k = 1 / qs(p);
      }
      const v1 = (b + g * (x[i] - c)) / (1 + g * (g + k)), v2 = c + g * v1;
      b = 2 * v1 - b;
      c = 2 * v2 - c;
      out[i] = type === 'low' ? v2 : type === 'band' ? v1 * k : x[i] - k * v1 - v2;
    }
    return out;
  };

  /** Struck: up in a seconds, then falls away; all but gone at its end. */
  const hit = (x, a = 0.001, bend = 1) => {
    const up = Math.max(8, Math.round(a * RATE)), n = Math.max(1, x.length - up);
    for (let i = 0; i < x.length; i++) x[i] *= i < up ? i / up : 0.001 ** (((i - up) / n) ** bend) * (1 - ((i - up) / n) ** 8);
    return x;
  };
  /** Grows to its loudest at `top` (0..1 of its length), then falls to nothing. */
  const swell = (x, top = 0.5, up = 2, down = 2) => {
    const n = x.length;
    for (let i = 0; i < n; i++) {
      const p = i / n;
      x[i] *= p < top ? (p / top) ** up : Math.max(0, (1 - p) / (1 - top)) ** down;
    }
    return x;
  };
  /** Multiply by a moving value. */
  const vol = (x, v) => {
    const g = curve(v);
    for (let i = 0, a = g(0), da = 0; i < x.length; i++, a += da) {
      if (i % STEP === 0) da = (g(Math.min(1, (i + STEP) / x.length)) - a) / STEP;
      x[i] *= a;
    }
    return x;
  };
  /** Warm overdrive. */
  const drive = (x, k) => {
    const top = Math.tanh(k);
    for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * k) / top;
    return x;
  };
  /** Fewer steps, like an old computer: `hold` samples stay the same, `bits` of depth. */
  const crush = (x, hold, bits = 6) => {
    const q = 2 ** bits, h = curve(hold);
    for (let i = 0, last = 0, next = 0; i < x.length; i++) {
      if (i >= next) (last = Math.round(x[i] * q) / q), (next = i + h(i / x.length));
      x[i] = last;
    }
    return x;
  };
  const reverse = (x) => x.reverse();
  /** Notes that ring together when something is struck: [hertz, loudness, seconds] each. */
  const ring = (list, a = 0.001) => {
    const out = new Float32Array(samples(Math.max(...list.map((m) => m[2]))));
    for (const [f, g, d] of list) {
      const x = hit(osc(d, f), a);
      for (let i = 0; i < x.length; i++) out[i] += x[i] * g;
    }
    return out;
  };

  /** Put it into the sound at a time. pan: -1 left .. 1 right, may move. */
  const add = (x, at = 0, gain = 1, pan = 0) => {
    const o = Math.round(at * RATE), side = Array.isArray(pan) ? (p) => pan[0] + (pan[1] - pan[0]) * p : typeof pan === 'function' ? pan : () => pan;
    let l = 0, r = 0;
    for (let i = 0; i < x.length && o + i < N; i++) {
      if (i % STEP === 0) {
        const a = ((side(i / x.length) + 1) * Math.PI) / 4;
        l = gain * Math.cos(a) * Math.SQRT2;
        r = gain * Math.sin(a) * Math.SQRT2;
      }
      if (o + i < 0) continue;
      L[o + i] += x[i] * l;
      R[o + i] += x[i] * r;
    }
  };

  /** The room around everything added so far. */
  const room = (amount = 0.2, decay = 1, bright = 4500) => {
    const damp = 1 - Math.exp((-2 * Math.PI * bright) / RATE);
    for (const [ch, off] of [[L, 0], [R, 23]]) {
      const wet = new Float32Array(N);
      for (const t of [1557, 1617, 1491, 1422, 1277, 1356]) {
        const buf = new Float32Array(t + off), back = 0.001 ** ((t + off) / RATE / decay);
        for (let i = 0, j = 0, low = 0; i < N; i++, j = j + 1 === buf.length ? 0 : j + 1) {
          const y = buf[j];
          low += (y - low) * damp;
          buf[j] = ch[i] + low * back;
          wet[i] += y / 6;
        }
      }
      for (const t of [225, 556, 341]) {
        const buf = new Float32Array(t + off);
        for (let i = 0, j = 0; i < N; i++, j = j + 1 === buf.length ? 0 : j + 1) {
          const y = buf[j], x = wet[i];
          buf[j] = x + y * 0.5;
          wet[i] = y - x * 0.5;
        }
      }
      for (let i = 0; i < N; i++) ch[i] += wet[i] * amount * 2;
    }
  };
  /** Repeats that jump from side to side. */
  const echo = (time, amount = 0.35) => {
    const t = Math.round(time * RATE);
    for (let i = t; i < N; i++) {
      const l = L[i - t], r = R[i - t];
      L[i] += r * amount;
      R[i] += l * amount;
    }
  };

  /** No low rumble that only moves the speaker, no clicks at the ends. */
  const finish = () => {
    for (const ch of [L, R]) {
      let px = 0, py = 0;
      for (let i = 0; i < N; i++) {
        const x = ch[i];
        py = x - px + 0.9975 * py;
        px = x;
        ch[i] = py;
      }
      const start = 24, end = Math.min(N >> 2, 720);
      for (let i = 0; i < start; i++) ch[i] *= i / start;
      for (let i = 0; i < end; i++) ch[N - 1 - i] *= i / end;
    }
    return [L, R];
  };
  const midi = (n) => 440 * 2 ** ((n - 69) / 12);
  return { seconds, random, between, midi, osc, noise, filt, hit, swell, vol, drive, crush, reverse, ring, add, room, echo, finish };
}
