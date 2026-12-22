/* Filmstrip thumbnails for video clips on the timeline (decoded once per media item). */
import { useEffect, useState } from 'react';
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { openVideoTrack } from '../videoTrack';
import { getBlob, getPeaks, onMediaArrived } from '../media';
import { useOpenStudio as useStudio, whenNotPlaying } from '../store';
import { perfProfile } from '../engine/perf';

const THUMB_H = 48;
const cache = new Map(); // mediaId -> { times, frames, done }
const listeners = new Map();

const ping = (id) => listeners.get(id)?.forEach((fn) => fn());

// a file that wasn't on the device (cloud download, import in progress) or whose length wasn't
// known yet: forget the empty strip once it arrives, so the clip fills in without a reload
if (typeof window !== 'undefined') {
  onMediaArrived((mediaId, key) => {
    if (key !== mediaId) return;
    const e = cache.get(mediaId);
    if (e && e.done && !e.frames.length) {
      cache.delete(mediaId);
      ping(mediaId);
    }
  });
}

// phones decode one strip at a time: they have few video decoders, and playback needs them
let phoneQueue = Promise.resolve();

function build(media) {
  const entry = { times: [], frames: [], done: false };
  cache.set(media.id, entry);
  const go = () => decode(useStudio.getState().doc?.media.find((m) => m.id === media.id) || media, entry);
  const start = () => (perfProfile().mobile ? (phoneQueue = phoneQueue.then(go)) : go());
  if (useStudio.getState().optimize[media.id] === undefined) return void start();
  // its light copy is being made: the strip comes from that (decoding the original at the same time
  // slows both down), and until then the clip repeats the media's thumbnail
  if (media.thumb) {
    const img = new Image();
    img.onload = () => {
      if (entry.frames.length) return;
      entry.stand = true;
      entry.times.push(0);
      entry.frames.push(img);
      ping(media.id);
    };
    img.src = media.thumb;
  }
  const unsub = useStudio.subscribe((s) => {
    if (s.optimize[media.id] !== undefined) return;
    unsub();
    start();
  });
}

async function decode(media, entry) {
  let input = null;
  try {
    await whenNotPlaying();
    // the light copy is much quicker to read, and a thumbnail looks the same from it
    const blob = (media.proxy === 'ready' && (await getBlob(`${media.id}:proxy`))) || (await getBlob(media.id));
    if (!blob) return; // not here yet: rebuilt when it arrives
    if (!(media.duration > 0)) return;
    input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const track = await openVideoTrack(input);
    if (!track) return;
    const width = Math.max(2, Math.round((THUMB_H * track.displayWidth) / track.displayHeight));
    const sink = new CanvasSink(track, { width, height: THUMB_H, fit: 'fill' });
    const count = Math.max(4, Math.min(perfProfile().mobile ? 60 : 120, Math.ceil(media.duration)));
    const times = Array.from({ length: count }, (_, i) => ((i + 0.5) / count) * media.duration);
    let i = 0;
    for await (const wc of sink.canvasesAtTimestamps(times)) {
      if (wc) {
        // copy: the sink may reuse its canvases
        const c = document.createElement('canvas');
        c.width = width;
        c.height = THUMB_H;
        c.getContext('2d').drawImage(wc.canvas, 0, 0);
        if (entry.stand) entry.stand = entry.times.length = entry.frames.length = 0;
        entry.times.push(times[i]);
        entry.frames.push(c);
      }
      i++;
      if (i % 8 === 0) ping(media.id);
      await whenNotPlaying();
    }
  } catch (e) {
    console.warn('[studio] thumbnails failed', e);
  } finally {
    input?.dispose?.();
    entry.done = true;
    // nothing decoded (no file yet, unknown length, a failed read): let the next look try again
    if ((entry.stand || !entry.frames.length) && cache.get(media.id) === entry) entry.retry = true;
    ping(media.id);
  }
}

/** Thumbnails of a video ({ times, frames }), filling in as they decode. */
export function useThumbs(media) {
  const [, force] = useState(0);
  const hasLength = media?.duration > 0;
  useEffect(() => {
    if (!media || media.type !== 'video') return;
    const fn = () => force((n) => n + 1);
    if (!listeners.has(media.id)) listeners.set(media.id, new Set());
    listeners.get(media.id).add(fn);
    const e = cache.get(media.id);
    if (!e || (e.retry && media.duration > 0)) build(media);
    return () => listeners.get(media.id)?.delete(fn);
    // the length arrives after import on some files: that is worth a second try
    // eslint-disable-next-line react-hooks/exhaustive-deps -- not on every other change to the media
  }, [media?.id, hasLength]);
  const e = media ? cache.get(media.id) : null;
  // re-rendered after the cache dropped an empty strip: start it again
  if (media?.type === 'video' && !e) queueMicrotask(() => !cache.has(media.id) && build(media));
  return e;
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
  const [arrived, setArrived] = useState(0);
  useEffect(() => {
    if (!mediaId || !enabled) return;
    return onMediaArrived((id, key) => id === mediaId && key === id && setArrived((n) => n + 1));
  }, [mediaId, enabled]);
  useEffect(() => {
    if (!mediaId || !enabled) return;
    let alive = true;
    getPeaks(mediaId).then((p) => alive && setPeaks(p));
    return () => {
      alive = false;
    };
  }, [mediaId, enabled, arrived]);
  return peaks;
}

/**
 * The span of a canvas worth drawing, in its own pixels: what is on screen plus a screen either side,
 * snapped to 1024px steps so scrolling only redraws now and then. Keeps every canvas small at any zoom.
 */
const CHUNK = 1024;
export function useDrawWindow(left, width) {
  const lo = useStudio((s) => Math.floor(Math.max(0, s.view.left - s.view.width) / CHUNK));
  const hi = useStudio((s) => Math.ceil((s.view.left + s.view.width * 2) / CHUNK));
  const x0 = Math.max(0, lo * CHUNK - left);
  const x1 = Math.min(width, hi * CHUNK - left);
  return x1 > x0 ? [Math.floor(x0), Math.ceil(x1)] : null;
}
