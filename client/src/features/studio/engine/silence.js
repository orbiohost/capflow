/* Where nobody talks: the quiet parts of clips, in timeline time (AI panel, AI assistants). */
import { getAudioBuffer } from '../media';
import { detectSilence } from './audio';

/** The clips silence is looked for in when none are picked: the footage on the main track. */
export const speechClips = (doc) => doc.clips.filter((c) => c.kind === 'video' && doc.tracks.find((x) => x.id === c.trackId)?.main);

/** Ranges [[start, end]] on the timeline. Reversed and speed-ramped clips are left alone. */
export async function silentRanges(clips, { db = -38, min = 0.6, pad = 0.12, onProgress } = {}) {
  const ranges = [];
  for (const [i, clip] of clips.entries()) {
    const buf = clip.reverse || clip.ramp || !clip.mediaId ? null : await getAudioBuffer(clip.mediaId);
    if (buf) {
      const speed = clip.speed || 1;
      const from = clip.in, to = clip.in + clip.duration * speed;
      for (const [a, b] of detectSilence(buf, db, min, pad)) {
        const lo = Math.max(from, a), hi = Math.min(to, b);
        if (hi - lo > 0.1) ranges.push([clip.start + (lo - clip.in) / speed, clip.start + (hi - clip.in) / speed]);
      }
    }
    onProgress?.((i + 1) / clips.length);
  }
  return ranges;
}
