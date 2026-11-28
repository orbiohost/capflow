/* Filmstrip thumbnails for video clips on the timeline (decoded once per media item). */
import { useEffect, useState } from 'react';
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { getBlob, getPeaks } from '../media';

const THUMB_H = 48;
const cache = new Map(); // mediaId -> { times, frames, done }
const listeners = new Map();

async function build(media) {
  const entry = { times: [], frames: [], done: false };
  cache.set(media.id, entry);
  try {
    const blob = await getBlob(media.id);
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track) return;
    const width = Math.max(2, Math.round((THUMB_H * track.displayWidth) / track.displayHeight));
    const sink = new CanvasSink(track, { width, height: THUMB_H, fit: 'fill' });
    const count = Math.max(4, Math.min(120, Math.ceil(media.duration)));
    const times = Array.from({ length: count }, (_, i) => ((i + 0.5) / count) * media.duration);
    let i = 0;
    for await (const wc of sink.canvasesAtTimestamps(times)) {
      if (wc) {
        // copy: the sink may reuse its canvases
        const c = document.createElement('canvas');
        c.width = width;
        c.height = THUMB_H;
        c.getContext('2d').drawImage(wc.canvas, 0, 0);
        entry.times.push(times[i]);
        entry.frames.push(c);
      }
      i++;
      if (i % 8 === 0) listeners.get(media.id)?.forEach((fn) => fn());
    }
    input.dispose?.();
  } catch (e) {
    console.warn('[studio] thumbnails failed', e);
  } finally {
    entry.done = true;
    listeners.get(media.id)?.forEach((fn) => fn());
  }
}

/** Thumbnails of a video ({ times, frames }), filling in as they decode. */
export function useThumbs(media) {
  const [, force] = useState(0);
  useEffect(() => {
    if (!media || media.type !== 'video') return;
    const fn = () => force((n) => n + 1);
    if (!listeners.has(media.id)) listeners.set(media.id, new Set());
    listeners.get(media.id).add(fn);
    if (!cache.has(media.id)) build(media);
    return () => listeners.get(media.id)?.delete(fn);
  }, [media?.id]);
  return media ? cache.get(media.id) : null;
}

export function thumbAt(strip, t) {
  if (!strip?.frames.length) return null;
  let best = 0;
  for (let i = 1; i < strip.times.length; i++) if (Math.abs(strip.times[i] - t) < Math.abs(strip.times[best] - t)) best = i;
  return strip.frames[best];
}

/** Peaks for a media item's waveform (null until decoded). */
export function usePeaks(mediaId, enabled = true) {
  const [peaks, setPeaks] = useState(null);
  useEffect(() => {
    if (!mediaId || !enabled) return;
    let alive = true;
    getPeaks(mediaId).then((p) => alive && setPeaks(p));
    return () => {
      alive = false;
    };
  }, [mediaId, enabled]);
  return peaks;
}
