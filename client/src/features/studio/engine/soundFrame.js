/*
 * Sound for the effects that draw it (Audio Spectrum, Audio Waveform): a layer's decoded audio,
 * looked up synchronously while a frame is drawn, and turned into a small lookup texture (u_lut)
 * the effect's shader reads. Everything is computed from the decoded file, so the preview and the
 * export draw exactly the same frame.
 */
import { getAudioBuffer } from '../media';

const ready = new Map(); // mediaId -> { data (mono Float32Array), rate } | null
const asked = new Set();
const listeners = new Set();

/** fn() once a layer's sound has been decoded: the player redraws so the effect shows it. */
export function onSoundReady(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function mono(buffer) {
  const n = buffer.length, k = buffer.numberOfChannels;
  if (k === 1) return buffer.getChannelData(0);
  const out = new Float32Array(n);
  for (let c = 0; c < k; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < n; i++) out[i] += d[i] / k;
  }
  return out;
}

/** The sound of a media item if it is decoded, else null (and it starts decoding). */
export function soundNow(mediaId) {
  if (!mediaId) return null;
  if (ready.has(mediaId)) return ready.get(mediaId);
  if (!asked.has(mediaId)) {
    asked.add(mediaId);
    getAudioBuffer(mediaId)
      .then((b) => {
        ready.set(mediaId, b ? { data: mono(b), rate: b.sampleRate } : null);
        for (const fn of listeners) fn(mediaId);
      })
      .catch(() => asked.delete(mediaId));
  }
  return null;
}

/** Wait for the sound of these media items (the export, before its first frame). */
export async function loadSounds(mediaIds) {
  await Promise.all(
    [...new Set(mediaIds.filter(Boolean))].map(async (id) => {
      if (ready.has(id)) return;
      const b = await getAudioBuffer(id).catch(() => null);
      ready.set(id, b ? { data: mono(b), rate: b.sampleRate } : null);
    }),
  );
}
