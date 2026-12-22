/*
 * Keyframe Assistants (After Effects): Convert Expression to Keyframes, Time-Reverse Keyframes,
 * Sequence Layers, Wiggler, Smoother, Exponential Scale and Convert Audio to Keyframes. All work on a comp doc (cd) so
 * they run inside commitComp as one undo step.
 */
import { clipEnd, makeClip, rawValueAt, valueAt } from '../model';
import { placeOnTop } from './comp';
import { bandLevels } from '../engine/soundMath';

const byId = (cd, id) => cd.clips.find((c) => c.id === id);
const r5 = (v) => Math.round(v * 1e5) / 1e5;

/** Bake an expression into one keyframe per frame, then drop the expression. */
export function expressionToKeyframes(cd, id, propId, keys, fps) {
  const c = byId(cd, id);
  if (!c?.expr?.[propId]) return 0;
  const n = Math.max(1, Math.round(c.duration * fps));
  const baked = {};
  for (const k of keys) {
    baked[k] = [];
    for (let i = 0; i <= n; i++) {
      const t = Math.min(c.duration, i / fps);
      baked[k].push({ t, v: r5(valueAt(c, k, t)), ease: 'linear' });
    }
  }
  delete c.expr[propId];
  if (!Object.keys(c.expr).length) c.expr = null;
  c.keyframes ||= {};
  Object.assign(c.keyframes, baked);
  return n + 1;
}

/** A segment's curve played backwards. */
function reverseEase(e) {
  if (Array.isArray(e)) return [1 - e[2], 1 - e[3], 1 - e[0], 1 - e[1]];
  return { easeIn: 'easeOut', easeOut: 'easeIn', elasticIn: 'elasticOut', elasticOut: 'elasticIn', bounceIn: 'bounceOut', bounceOut: 'bounceIn' }[e] || e;
}

/**
 * Time-reverse keyframes: the chosen keyframes (times per key) swap places in time, so the motion
 * plays backwards over the same span. picks: { [key]: [times] } (empty: all of that key).
 */
export function timeReverse(cd, id, picks) {
  const c = byId(cd, id);
  if (!c?.keyframes) return;
  for (const [key, times] of Object.entries(picks)) {
    const list = c.keyframes[key];
    if (!list || list.length < 2) continue;
    const chosen = times?.length ? list.filter((f) => times.some((t) => Math.abs(t - f.t) < 1e-4)) : list;
    if (chosen.length < 2) continue;
    const t0 = chosen[0].t, t1 = chosen[chosen.length - 1].t;
    // the curve leaving each key moves to the key that now starts that segment
    const eases = chosen.map((f) => f.ease);
    chosen.forEach((f, i) => {
      f.t = t0 + t1 - f.t;
      f.ease = i > 0 ? reverseEase(eases[i - 1]) : 'linear';
    });
    list.sort((a, b) => a.t - b.t);
  }
}

/** Sequence Layers: each layer starts as the one before ends (minus `overlap` seconds). */
export function sequenceLayers(cd, ids, overlap = 0) {
  const clips = ids.map((id) => byId(cd, id)).filter(Boolean);
  for (let i = 1; i < clips.length; i++) clips[i].start = Math.max(0, clipEnd(clips[i - 1]) - overlap);
}

/** Wiggler: random keyframes `frequency` times a second, up to `magnitude` away from the value. */
export function wiggler(cd, id, keys, frequency = 5, magnitude = 0.05, seed = 1) {
  const c = byId(cd, id);
  if (!c) return;
  let s = seed * 9973 + 7;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
  const n = Math.max(2, Math.round(c.duration * frequency));
  c.keyframes ||= {};
  for (const k of keys) {
    const out = [];
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * c.duration;
      out.push({ t, v: r5(rawValueAt(c, k, t) + rand() * magnitude), ease: [0.33, 0, 0.67, 1] });
    }
    c.keyframes[k] = out;
  }
}

/** Smoother: drop keyframes that a straight line between their neighbours already describes. */
export function smoother(cd, id, keys, tolerance) {
  const c = byId(cd, id);
  if (!c?.keyframes) return 0;
  let removed = 0;
  for (const k of keys) {
    const list = c.keyframes[k];
    if (!list || list.length < 3 || typeof list[0].v !== 'number') continue;
    const keep = new Uint8Array(list.length);
    keep[0] = keep[list.length - 1] = 1;
    const stack = [[0, list.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      let worst = -1, at = -1;
      for (let i = a + 1; i < b; i++) {
        const f = (list[i].t - list[a].t) / Math.max(1e-9, list[b].t - list[a].t);
        const d = Math.abs(list[a].v + (list[b].v - list[a].v) * f - list[i].v);
        if (d > worst) (worst = d), (at = i);
      }
      if (worst > tolerance && at > 0) {
        keep[at] = 1;
        stack.push([a, at], [at, b]);
      }
    }
    const next = list.filter((_, i) => keep[i]).map((f) => ({ ...f, ease: [0.33, 0, 0.67, 1] }));
    removed += list.length - next.length;
    c.keyframes[k] = next;
  }
  return removed;
}

/**
 * Exponential Scale: between each pair of the chosen scale keyframes, a keyframe per frame on the
 * curve v0 * (v1 / v0)^u, so a zoom looks steady (each frame grows by the same factor) instead of
 * slowing down as it gets bigger. picks: times of the chosen keyframes (empty: all). Returns how
 * many keyframes it made.
 */
export function exponentialScale(cd, id, keys, fps, picks = []) {
  const c = byId(cd, id);
  if (!c?.keyframes) return 0;
  let made = 0;
  for (const k of keys) {
    const list = c.keyframes[k];
    if (!list || list.length < 2) continue;
    const chosen = picks.length ? list.filter((f) => picks.some((t) => Math.abs(t - f.t) < 1e-4)) : list;
    const out = [];
    for (let i = 0; i + 1 < chosen.length; i++) {
      const a = chosen[i], b = chosen[i + 1];
      if (!(a.v > 0 && b.v > 0) || Math.abs(a.v - b.v) < 1e-9) continue;
      const n = Math.max(1, Math.round((b.t - a.t) * fps));
      for (let j = 1; j < n; j++) {
        const u = j / n;
        out.push({ t: r5(a.t + (b.t - a.t) * u), v: r5(a.v * Math.pow(b.v / a.v, u)), ease: 'linear' });
      }
      a.ease = 'linear';
    }
    if (!out.length) continue;
    // the frames in between replace whatever keyframes were there
    const spans = chosen.slice(1).map((b, i) => [chosen[i].t, b.t]);
    const inside = (t) => spans.some(([t0, t1]) => t > t0 + 1e-4 && t < t1 - 1e-4);
    c.keyframes[k] = [...list.filter((f) => !inside(f.t)), ...out].sort((x, y) => x.t - y.t);
    made += out.length;
  }
  return made;
}

// the bands Convert Audio to Keyframes makes, in Hz
const BANDS = [['Bass', 20, 250], ['Mids', 250, 2000], ['Highs', 2000, 16000]];

/**
 * Convert Audio to Keyframes: a null with sliders whose keyframes follow the comp's sound every
 * frame (0..100), for animations that react to music: Both Channels, Left and Right (as After
 * Effects), and Bass, Mids and Highs. levels: { both, left, right, bands } from levelsOf.
 */
export function audioToKeyframes(cd, levels, duration) {
  const n = makeClip('null', { name: 'Audio Amplitude', start: 0, duration });
  const series = Array.isArray(levels) ? [['Both Channels', levels]] : [
    ['Both Channels', levels.both], ['Left Channel', levels.left], ['Right Channel', levels.right],
    ...BANDS.map(([name], i) => [name, levels.bands.map(([t, b]) => [t, b[i]])]),
  ];
  n.controls = [];
  n.keyframes = {};
  for (const [name, list] of series) {
    if (!list?.length) continue;
    const ctl = { id: Math.random().toString(36).slice(2, 8), type: 'slider', name, value: 0 };
    n.controls.push(ctl);
    const peak = Math.max(1e-6, ...list.map(([, v]) => v));
    n.keyframes[`ctrl.${ctl.id}`] = list.map(([t, v]) => ({ t, v: Math.round((v / peak) * 1000) / 10, ease: 'linear' }));
  }
  return placeOnTop(cd, n);
}

/**
 * The sound of an audio buffer per frame: loudness (RMS) of both channels, the left and the right,
 * and the level of each band (Bass, Mids, Highs). Each a list of [t, value].
 */
export function levelsOf(buffer, fps, from = 0) {
  const ch = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const per = Math.max(1, Math.round(buffer.sampleRate / fps));
  const mono = new Float32Array(buffer.length);
  for (const d of ch) for (let i = 0; i < d.length; i++) mono[i] += d[i] / ch.length;
  const rms = (d, s) => {
    let sum = 0, n = 0;
    for (let i = s; i < Math.min(buffer.length, s + per); i++) (sum += d[i] * d[i]), n++;
    return Math.sqrt(sum / Math.max(1, n));
  };
  const out = { both: [], left: [], right: [], bands: [] };
  const edges = [BANDS[0][1], ...BANDS.map((b) => b[2])];
  for (let s = 0, f = 0; s < buffer.length; s += per, f++) {
    const t = from + f / fps;
    let sum = 0, n = 0;
    for (const d of ch) for (let i = s; i < Math.min(buffer.length, s + per); i++) (sum += d[i] * d[i]), n++;
    out.both.push([t, Math.sqrt(sum / Math.max(1, n))]);
    out.left.push([t, rms(ch[0], s)]);
    out.right.push([t, rms(ch[ch.length - 1], s)]);
    out.bands.push([t, bandLevels(mono, buffer.sampleRate, s + per / 2, edges)]);
  }
  return out;
}
