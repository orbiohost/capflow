/* The sound maths of Audio Spectrum / Waveform: no browser APIs, so effect definitions can load anywhere. */

// in-place radix-2 FFT of re/im (length a power of two)
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

export const LUT_W = 256;

/**
 * How much sound there is in each band (edges in Hz: [20, 250, 2000, 16000] gives three bands),
 * from 2048 samples of `data` (mono, `rate` Hz) round sample `centre`: the RMS of the band's
 * FFT bins.
 */
export function bandLevels(data, rate, centre, edges) {
  const N = 2048;
  const re = new Float32Array(N), im = new Float32Array(N);
  const c = Math.round(centre) - N / 2;
  for (let i = 0; i < N; i++) re[i] = (data[c + i] || 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  fft(re, im);
  const hz = rate / N;
  const out = [];
  for (let b = 0; b + 1 < edges.length; b++) {
    const k0 = Math.max(1, Math.floor(edges[b] / hz)), k1 = Math.max(k0, Math.min(N / 2 - 1, Math.ceil(edges[b + 1] / hz)));
    let sum = 0;
    for (let k = k0; k <= k1; k++) sum += re[k] * re[k] + im[k] * im[k];
    out.push(Math.sqrt(sum / (k1 - k0 + 1)) / N);
  }
  return out;
}

/**
 * `bands` loudness values (0..1, -60..0 dB) from fMin to fMax Hz, spaced as the ear hears them,
 * from 4096 samples round `time` (seconds into the sound).
 */
export function spectrum(sound, time, bands, fMin, fMax) {
  const out = new Float32Array(bands);
  if (!sound) return out;
  const N = 4096;
  const re = new Float32Array(N), im = new Float32Array(N);
  const c = Math.round(time * sound.rate) - N / 2;
  for (let i = 0; i < N; i++) {
    const s = sound.data[c + i] || 0;
    re[i] = s * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1))); // Hann window
  }
  fft(re, im);
  const hz = sound.rate / N;
  const lo = Math.max(1, fMin), hi = Math.max(lo * 1.01, Math.min(fMax, sound.rate / 2));
  for (let b = 0; b < bands; b++) {
    const f0 = lo * Math.pow(hi / lo, b / bands), f1 = lo * Math.pow(hi / lo, (b + 1) / bands);
    const k0 = Math.max(1, Math.floor(f0 / hz)), k1 = Math.max(k0, Math.min(N / 2 - 1, Math.ceil(f1 / hz)));
    let m = 0;
    for (let k = k0; k <= k1; k++) m = Math.max(m, Math.hypot(re[k], im[k]));
    const db = 20 * Math.log10((m * 4) / N + 1e-9);
    out[b] = Math.max(0, Math.min(1, (db + 60) / 60));
  }
  return out;
}

/** The sound's lowest and highest sample in each of `n` slices of `span` seconds round `time`. */
export function waveform(sound, time, span, n) {
  const lo = new Float32Array(n), hi = new Float32Array(n);
  if (!sound) return { lo, hi };
  const a = (time - span / 2) * sound.rate, step = (span * sound.rate) / n;
  for (let i = 0; i < n; i++) {
    const s0 = Math.floor(a + i * step), s1 = Math.max(s0 + 1, Math.floor(a + (i + 1) * step));
    let mn = 0, mx = 0;
    for (let s = s0; s < s1; s++) {
      const v = sound.data[s] || 0;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    lo[i] = mn;
    hi[i] = mx;
  }
  return { lo, hi };
}

/** Values 0..1 (r, and g if given) as an LUT_W x 1 lookup texture. */
export function lutOf(r, g = null) {
  const data = new Uint8Array(LUT_W * 4);
  for (let i = 0; i < LUT_W; i++) {
    data[i * 4] = Math.round(Math.max(0, Math.min(1, r[i] ?? 0)) * 255);
    data[i * 4 + 1] = g ? Math.round(Math.max(0, Math.min(1, g[i] ?? 0)) * 255) : 0;
    data[i * 4 + 3] = 255;
  }
  return { width: LUT_W, height: 1, data };
}

/** A test sound (the Lab): chords and a beat, `seconds` long at 48 kHz. */
export function testSound(seconds = 4) {
  const rate = 48000, data = new Float32Array(seconds * rate);
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    data[i] = 0.3 * Math.sin(2 * Math.PI * 110 * t) + 0.2 * Math.sin(2 * Math.PI * 440 * t) + 0.1 * Math.sin(2 * Math.PI * 2500 * t) + 0.25 * Math.sin(2 * Math.PI * 60 * t) * Math.exp(-((t * 2) % 1) * 8);
  }
  return { data, rate };
}
