/**
 * Keeps editor videos on the user's own device (Cache Storage, i.e. on disk, not in RAM),
 * so reopening a project starts instantly and seeking never waits for the network.
 *
 * Entries are keyed by the stable `/api/media/...` path (files never change once uploaded),
 * and the least recently used ones are evicted to stay inside the device's budget and the
 * browser's storage quota. Everything degrades gracefully: if Cache Storage is unavailable,
 * full, or the download is blocked (e.g. bucket CORS), callers fall back to streaming.
 */
const CACHE_NAME = 'capflow-editor-video-v1';
const INDEX_KEY = 'capflow:video-cache-index';
const MAX_ENTRIES = 6;
// leave this much of the quota for everything else the site stores
const QUOTA_HEADROOM = 0.8;

export class VideoTooLargeError extends Error {}

export const isVideoCacheSupported = () =>
  typeof window !== 'undefined' && 'caches' in window && window.isSecureContext;

function readIndex() {
  try {
    return JSON.parse(localStorage.getItem(INDEX_KEY) || '{}');
  } catch {
    return {};
  }
}

function writeIndex(index) {
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(index));
  } catch {}
}

function touch(url, bytes) {
  const index = readIndex();
  index[url] = { bytes: bytes ?? index[url]?.bytes ?? 0, lastUsed: Date.now() };
  writeIndex(index);
}

/** Absolute URL so the same path always maps to the same cache entry. */
const keyFor = (url) => new URL(url, window.location.origin).toString();

/** A blob: URL for a cached video, or null. Caller must URL.revokeObjectURL it. */
export async function getCachedVideo(url) {
  if (!isVideoCacheSupported()) return null;
  try {
    const cache = await caches.open(CACHE_NAME);
    const response = await cache.match(keyFor(url));
    if (!response) return null;
    const blob = await response.blob();
    if (!blob.size) return null;
    touch(url, blob.size);
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

/** Drop least-recently-used entries until `bytesNeeded` fits in the budget and the quota. */
async function makeRoom(cache, bytesNeeded, budget) {
  const index = readIndex();
  const entries = Object.entries(index).sort((a, b) => a[1].lastUsed - b[1].lastUsed);
  let used = entries.reduce((sum, [, e]) => sum + (e.bytes || 0), 0);

  let free = Infinity;
  try {
    const { quota = 0, usage = 0 } = (await navigator.storage?.estimate?.()) ?? {};
    if (quota) free = quota * QUOTA_HEADROOM - usage;
  } catch {}

  while (entries.length && (used + bytesNeeded > budget || bytesNeeded > free || entries.length >= MAX_ENTRIES)) {
    const [oldUrl, entry] = entries.shift();
    await cache.delete(keyFor(oldUrl)).catch(() => {});
    delete index[oldUrl];
    used -= entry.bytes || 0;
    free += entry.bytes || 0;
  }
  writeIndex(index);
  return used + bytesNeeded <= budget && bytesNeeded <= free;
}

const DIRECT_BLOCKED_KEY = 'capflow:s3-direct-blocked';
const DIRECT_RETRY_MS = 24 * 60 * 60 * 1000;

function directBlocked() {
  try {
    return Date.now() - Number(localStorage.getItem(DIRECT_BLOCKED_KEY) || 0) < DIRECT_RETRY_MS;
  } catch {
    return false;
  }
}

function markDirectBlocked() {
  try {
    localStorage.setItem(DIRECT_BLOCKED_KEY, String(Date.now()));
  } catch {}
}

/**
 * Open the download. First straight from S3 (fastest: no extra hop), which needs a GET rule in the
 * bucket's CORS config; if the bucket refuses, through the app's own server (`?via=app`).
 */
export async function openDownload(url, signal) {
  if (!directBlocked()) {
    try {
      const response = await fetch(url, { signal, credentials: 'same-origin', priority: 'high' });
      if (response.ok && response.body) return response;
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      markDirectBlocked(); // a CORS refusal looks like a network error
    }
  }
  const viaApp = `${url}${url.includes('?') ? '&' : '?'}via=app`;
  const response = await fetch(viaApp, { signal, credentials: 'same-origin', priority: 'high' });
  if (!response.ok || !response.body) throw new Error(`Video download failed (${response.status})`);
  return response;
}

/**
 * Download `url` straight into the cache (streamed to disk, never held whole in memory).
 * Calls onProgress({ loaded, total }) as bytes arrive. Resolves to a blob: URL.
 * `expectedBytes` is the size the server recorded, used when a proxy drops Content-Length.
 * Throws VideoTooLargeError if it won't fit in `maxBytes` / the quota (nothing is kept).
 */
export async function downloadVideoToCache(url, { signal, maxBytes, expectedBytes = 0, onProgress }) {
  if (!isVideoCacheSupported()) throw new Error('Cache Storage unavailable');

  // Don't even start a download we already know is too big
  if (expectedBytes > maxBytes) throw new VideoTooLargeError(`Video is ${Math.round(expectedBytes / 1e6)} MB`);

  const response = await openDownload(url, signal);
  const total = Number(response.headers.get('content-length')) || expectedBytes || 0;
  const cache = await caches.open(CACHE_NAME);
  if (!total || total > maxBytes || !(await makeRoom(cache, total, maxBytes))) {
    response.body.cancel().catch(() => {});
    throw new VideoTooLargeError(total ? `Video is ${Math.round(total / 1e6)} MB` : 'Unknown video size');
  }
  onProgress?.({ loaded: 0, total });

  let loaded = 0;
  const counter = new TransformStream({
    transform(chunk, controller) {
      loaded += chunk.byteLength;
      onProgress?.({ loaded, total });
      controller.enqueue(chunk);
    },
  });

  const key = keyFor(url);
  const headers = new Headers({
    'Content-Type': response.headers.get('content-type') || 'video/mp4',
    'Content-Length': String(total),
  });
  try {
    await cache.put(key, new Response(response.body.pipeThrough(counter, { signal }), { headers }));
  } catch (err) {
    await cache.delete(key).catch(() => {});
    throw err;
  }
  if (loaded < total) {
    await cache.delete(key).catch(() => {});
    throw new Error('Video download was cut short');
  }

  touch(url, loaded);
  const blobUrl = await getCachedVideo(url);
  if (!blobUrl) throw new Error('Cached video could not be read back');
  return blobUrl;
}

/** Forget a cached copy (e.g. it turned out to be unplayable). */
export async function evictCachedVideo(url) {
  if (!isVideoCacheSupported()) return;
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.delete(keyFor(url));
    const index = readIndex();
    delete index[url];
    writeIndex(index);
  } catch {}
}
