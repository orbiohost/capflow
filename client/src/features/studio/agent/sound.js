/*
 * Sounds an AI assistant asked for (server mcp/soundTools.js): made in this editor, sent to the server
 * as WAV files. The server puts them in the project, so they arrive here like any other edit.
 */
import { makeSound } from '../audio/makeSound';
import { encodeWav } from '../engine/audio';

export async function makeSounds(id, list) {
  const sounds = [];
  for (const { id: soundId, made } of list || []) {
    const { buffer, peakAt } = await makeSound(made);
    const url = `/api/studio/projects/${encodeURIComponent(id)}/agent/sounds/${encodeURIComponent(soundId)}`;
    const res = await fetch(url, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream' }, body: encodeWav(buffer) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `could not send the sound (${res.status})`);
    sounds.push({ id: soundId, peak_at: peakAt });
  }
  return { sounds };
}
