/*
 * Text to voice (server lib/speech.js, routes/studio.js). The first voice after a quiet time takes a
 * minute or two, so the work goes on at the server and this asks for it until it is there.
 */
import { api } from '@/lib/api';

/** { available, minutes }: minutes left, or null without a limit. */
export const voiceInfo = () => api('/api/studio/voice');

const stopped = (signal) => {
  if (signal?.aborted) throw new Error('Stopped');
};

// the server takes 100 lines and 20,000 characters at once; a whole video's captions can be more
function batches(lines) {
  const out = [[]];
  let size = 0;
  for (const l of lines) {
    if (out.at(-1).length >= 60 || (size && size + l.length > 18_000)) {
      out.push([]);
      size = 0;
    }
    out.at(-1).push(l);
    size += l.length;
  }
  return out;
}

/** Say every line. lines: ['words', ...]. Resolves to { buffers: AudioBuffer[], minutes }. */
export async function sayLines(lines, opts = {}) {
  const buffers = [];
  let minutes = 0;
  for (const part of batches(lines)) {
    const r = await sayBatch(part, opts);
    buffers.push(...r.buffers);
    minutes += r.minutes;
  }
  return { buffers, minutes };
}

async function sayBatch(lines, { onProgress, signal, ...how }) { // how: voice, emotion, style, … and title, as the server takes them
  let r = await api('/api/studio/voice', { method: 'POST', body: { ...how, lines: lines.map((text) => ({ text })) }, signal });
  while (r.running) {
    stopped(signal);
    onProgress?.((r.progress || 0) / 100, r.step);
    r = await api(`/api/studio/voice/work/${encodeURIComponent(r.work_id)}`, { signal });
  }
  const ctx = new OfflineAudioContext(1, 1, 48000);
  const buffers = [];
  for (const { id } of r.sounds) {
    const res = await fetch(`/api/studio/voice/${encodeURIComponent(id)}/file`, { credentials: 'same-origin', signal });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'The voice could not be loaded');
    buffers.push(await ctx.decodeAudioData(await res.arrayBuffer()));
  }
  return { buffers, minutes: r.minutes };
}
