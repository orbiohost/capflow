/* Hearing a sound before it is added: one at a time, starting another (or the same again) stops the last. */
import { useEffect, useState } from 'react';

let ctx = null;
let now = null; // { key, src }
const listeners = new Set();
const tell = () => listeners.forEach((fn) => fn(now?.key || null));

export function stopPreview() {
  if (!now) return;
  try { now.src.stop(); } catch {}
  now = null;
  tell();
}

/** Play (or stop) a sound. `seconds`: at most this much of it. */
export async function togglePreview(key, buffer, seconds = Infinity) {
  const same = now?.key === key;
  stopPreview();
  if (same) return;
  ctx ||= new AudioContext();
  await ctx.resume();
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start(0, 0, Math.min(seconds, buffer.duration));
  const mine = { key, src };
  src.onended = () => now === mine && stopPreview();
  now = mine;
  tell();
}

/** The key of what plays now, or null. */
export function usePreviewKey() {
  const [key, setKey] = useState(now?.key || null);
  useEffect(() => {
    listeners.add(setKey);
    setKey(now?.key || null);
    return () => listeners.delete(setKey);
  }, []);
  return key;
}
