/*
 * Scope counts on the CPU, from sampled pixels ({ data, w, h } RGBA bytes): the fallback for
 * components/Scopes.jsx without WebGPU, and the reference the GPU counts (gpu/scopes.js) are
 * checked against in Lab > GPU parity. Both return the same shapes.
 */
import { LEVELS, VEC_N } from './gpu/scopes';

// BT.709 (Cb, Cr) of an RGB colour, 0..255 in, about ±128 out
export const cbcr = (r, g, b) => [-0.1146 * r - 0.3854 * g + 0.5 * b, 0.5 * r - 0.4542 * g - 0.0458 * b];


/** Waveform / parade: per channel, a count per (level, column); perCol = samples per column. */
export function waveStats(f, parade) {
  const d = f.data;
  const chans = (parade ? [0, 1, 2] : [-1]).map((ch) => {
    const dens = new Uint32Array(f.w * LEVELS);
    for (let y = 0; y < f.h; y++) {
      for (let x = 0; x < f.w; x++) {
        const i = (y * f.w + x) * 4;
        if (d[i + 3] < 8) continue;
        const v = ch < 0 ? 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2] : d[i + ch];
        const row = LEVELS - 1 - Math.min(LEVELS - 1, Math.round((v / 255) * (LEVELS - 1)));
        dens[row * f.w + x]++;
      }
    }
    return dens;
  });
  return { cols: f.w, chans, perCol: f.h };
}

/** Vectorscope: a count and the summed colour per (Cb, Cr) cell. */
export function vectorStats(f) {
  const N = VEC_N;
  const dens = new Uint32Array(N * N);
  const col = new Float32Array(N * N * 3);
  const d = f.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    const [u, v] = cbcr(d[i], d[i + 1], d[i + 2]);
    // ±128 fills the circle; x = Cb, y = Cr (up)
    const x = Math.round(((u / 255) * 1.0 + 0.5) * (N - 1));
    const y = Math.round((0.5 - (v / 255) * 1.0) * (N - 1));
    if (x < 0 || y < 0 || x >= N || y >= N) continue;
    const k = y * N + x;
    dens[k]++;
    col[k * 3] += d[i]; col[k * 3 + 1] += d[i + 1]; col[k * 3 + 2] += d[i + 2];
  }
  return { dens, col, total: f.w * f.h };
}

/** Histogram: 256 bins of red, green, blue and luma. */
export function histStats(f) {
  const bins = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  const d = f.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    bins[0][d[i]]++; bins[1][d[i + 1]]++; bins[2][d[i + 2]]++;
    bins[3][Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])]++;
  }
  return { bins };
}

export function cpuStats(mode, f) {
  if (mode === 'vector') return vectorStats(f);
  if (mode === 'histogram') return histStats(f);
  return waveStats(f, mode === 'parade');
}
