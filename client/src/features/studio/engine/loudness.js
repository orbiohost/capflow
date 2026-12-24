/*
 * Loudness (ITU-R BS.1770 / EBU R128): K-weighting, 400 ms blocks with 75% overlap, an absolute
 * gate at -70 LUFS and a relative gate 10 LU under the ungated level. Gives integrated LUFS.
 *
 * Used by Properties > Audio ("Auto-match": bring a clip to the loudness its type should have) and the
 * mixer ("Normalize": bring the whole mix to -14 LUFS, the level YouTube / Instagram / TikTok play at).
 */
import { getAudioBuffer } from '../media';
import { renderMix } from './audio';
import { projectDuration } from '../model';
import { LOUDNESS_TARGETS, kWeighting } from '@framity/shared/studio/loudnessMeter';

export { LOUDNESS_TARGETS };

/** Integrated loudness of `buffer` between `from` and `to` seconds. -Infinity for silence. */
export async function measureLufs(buffer, from = 0, to = buffer.duration) {
  from = Math.max(0, from);
  to = Math.min(buffer.duration, Math.max(from, to));
  const sr = buffer.sampleRate;
  const length = Math.max(1, Math.round((to - from) * sr));
  const chans = Math.min(2, buffer.numberOfChannels);
  const ctx = new OfflineAudioContext(chans, length, sr);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  // K-weighting with the exact BS.1770 filters (derived for this sample rate, as libebur128 does):
  // the "head" high shelf (+4 dB above ~1.7 kHz), then the RLB high-pass (~38 Hz)
  const [shelf, hp] = kWeighting(sr).map(([feedforward, feedback]) => new IIRFilterNode(ctx, { feedforward, feedback }));
  src.connect(shelf).connect(hp).connect(ctx.destination);
  src.start(0, from, to - from);
  const k = await ctx.startRendering();
  const data = Array.from({ length: k.numberOfChannels }, (_, i) => k.getChannelData(i));
  const block = Math.round(sr * 0.4);
  const hop = Math.round(sr * 0.1);
  const powers = [];
  for (let s = 0; s + block <= k.length; s += hop) {
    let sum = 0;
    for (const ch of data) {
      let ms = 0;
      for (let i = s; i < s + block; i++) ms += ch[i] * ch[i];
      sum += ms / block;
    }
    powers.push(sum);
  }
  // shorter than one block: measure what there is
  if (!powers.length) {
    let sum = 0;
    for (const ch of data) {
      let ms = 0;
      for (let i = 0; i < ch.length; i++) ms += ch[i] * ch[i];
      sum += ms / Math.max(1, ch.length);
    }
    powers.push(sum);
  }
  const lufs = (p) => -0.691 + 10 * Math.log10(p);
  const gated = powers.filter((p) => lufs(p) > -70);
  if (!gated.length) return -Infinity;
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const rel = lufs(mean(gated)) - 10;
  const final = gated.filter((p) => lufs(p) > rel);
  return lufs(mean(final.length ? final : gated));
}

/** Loudness of the part of the source a clip plays, at unity volume. */
export async function clipLoudness(clip) {
  const buf = clip.mediaId && (await getAudioBuffer(clip.mediaId));
  if (!buf) return null;
  const from = clip.in || 0;
  return measureLufs(buf, from, from + clip.duration * (clip.speed || 1));
}

/** The whole mix as exported (faders and master included). */
export async function mixLoudness(doc) {
  const end = projectDuration(doc);
  if (!end) return null;
  const mix = await renderMix(doc, 0, end, 44100);
  return measureLufs(mix);
}
