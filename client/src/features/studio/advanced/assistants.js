/*
 * Keyframe Assistants (After Effects). The ones that only change keyframes live in
 * @framity/shared/studio/assistants, so the MCP tools work the same way; Convert Audio to Keyframes
 * needs the sound, so it is here. All work on a comp doc (cd) so they run inside commitComp as one
 * undo step.
 */
import { makeClip } from '../model';
import { placeOnTop } from './comp';
import { bandLevels } from '../engine/soundMath';

export * from '@framity/shared/studio/assistants';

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
