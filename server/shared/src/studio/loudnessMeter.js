// Loudness (ITU-R BS.1770 / EBU R128) without Web Audio, for sound made on the server or by code.
// The editor's own meter (client engine/loudness.js) uses the same filters and targets.

/** Target loudness per sound type (social-media friendly levels). */
export const LOUDNESS_TARGETS = { voice: -16, music: -22, sfx: -20, ambience: -28, mix: -14 };

/** BS.1770 K-weighting biquads for sample rate `sr`: [[b, a] shelf, [b, a] high-pass]. */
export function kWeighting(sr) {
  let f0 = 1681.974450955533, Q = 0.7071752369554196;
  const G = 3.999843853973347;
  let K = Math.tan((Math.PI * f0) / sr);
  const Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const shelf = [
    [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0],
    [1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0],
  ];
  f0 = 38.13547087602444;
  Q = 0.5003270373238773;
  K = Math.tan((Math.PI * f0) / sr);
  a0 = 1 + K / Q + K * K;
  const hp = [[1, -2, 1], [1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0]];
  return [shelf, hp];
}

function weighted(samples, filters) {
  let x = samples;
  for (const [b, a] of filters) {
    const out = new Float64Array(x.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const y = b[0] * x[i] + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2;
      (x2 = x1), (x1 = x[i]), (y2 = y1), (y1 = y);
      out[i] = y;
    }
    x = out;
  }
  return x;
}

/** Integrated loudness of `channels` (arrays of samples) in LUFS; -Infinity for silence. */
export function lufsOf(channels, rate) {
  const filters = kWeighting(rate);
  const data = channels.slice(0, 2).map((c) => weighted(c, filters));
  const length = data[0].length, block = Math.min(length, Math.round(rate * 0.4)), hop = Math.round(rate * 0.1);
  const powers = [];
  for (let s = 0; s + block <= length && block > 0; s += hop) {
    let sum = 0;
    for (const ch of data) {
      let ms = 0;
      for (let i = s; i < s + block; i++) ms += ch[i] * ch[i];
      sum += ms / block;
    }
    powers.push(sum);
  }
  const lufs = (p) => -0.691 + 10 * Math.log10(p);
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const gated = powers.filter((p) => lufs(p) > -70);
  if (!gated.length) return -Infinity;
  const rel = lufs(mean(gated)) - 10;
  const final = gated.filter((p) => lufs(p) > rel);
  return lufs(mean(final.length ? final : gated));
}

/**
 * Bring samples to the loudness of their type, in place, with the peak below -0.5 dB.
 * Returns { peak, peakAt }: peakAt is the moment it is loudest, in seconds.
 */
export function level(channels, rate, role) {
  const loud = lufsOf(channels, rate);
  let top = 0;
  for (const c of channels) for (let i = 0; i < c.length; i++) top = Math.max(top, Math.abs(c[i]));
  if (!Number.isFinite(loud) || top < 1e-4) throw new Error('The sound is silent');
  const target = LOUDNESS_TARGETS[role] ?? LOUDNESS_TARGETS.sfx;
  const gain = Math.min(10 ** ((target - loud) / 20), 0.944 / top);
  for (const c of channels) for (let i = 0; i < c.length; i++) c[i] *= gain;
  // loudest 20 ms, so a single crackle is not taken for the hit
  const win = Math.max(1, Math.round(rate * 0.02));
  let best = -1, at = 0;
  for (let s = 0; s < channels[0].length; s += win) {
    let e = 0;
    for (const c of channels) for (let i = s; i < Math.min(s + win, c.length); i++) e += c[i] * c[i];
    if (e > best * 1.0001) (best = e), (at = s);
  }
  return { peak: top * gain, peakAt: at / rate };
}
