/*
 * Media import and the runtime caches the preview / export read from.
 *
 * A media entry (stored in project.media) is metadata only:
 *   { id, name, type: 'video' | 'audio' | 'image' | 'gif' | 'lottie' | 'model', mime, size, duration, width, height,
 *     hasAudio, fps, thumb (small data URL), folder, createdAt, proxy: 'none' | 'making' | 'ready' | 'failed' }
 * Its bytes live in IndexedDB under the same id.
 */
import { ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, Conversion, Input, Mp4OutputFormat, Output, getFirstEncodableVideoCodec } from 'mediabunny';
import { db } from './db';
import { uid } from './model';
import { isLowEnd, maxImageSide } from './engine/device';
import { decodeAnyImage, heicBitmap, isHeicFile as isHeic } from './heic';

const IMAGE_TYPES = /^image\/(png|jpe?g|webp|bmp|avif|svg\+xml|heic|heif)$/;

export function mediaTypeOf(file) {
  const name = file.name.toLowerCase();
  if (file.type === 'image/gif' || name.endsWith('.gif')) return 'gif';
  if (name.endsWith('.json') || name.endsWith('.lottie')) return 'lottie';
  if (/\.(glb|gltf|obj)$/.test(name)) return 'model';
  if (IMAGE_TYPES.test(file.type) || /\.(png|jpe?g|webp|bmp|avif|svg|heic|heif)$/.test(name)) return 'image';
  if (file.type.startsWith('video/') || /\.(mp4|mov|webm|mkv|m4v|3gp|ts|mts|m2ts|ogv)$/.test(name)) return 'video';
  if (file.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|opus|flac|weba)$/.test(name)) return 'audio';
  return null;
}

const once = (el, ok, timeout = 15000) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Timed out reading media')), timeout);
    el.addEventListener(ok, () => (clearTimeout(t), resolve()), { once: true });
    el.addEventListener('error', () => (clearTimeout(t), reject(new Error('This file could not be read'))), { once: true });
  });

function thumbFrom(source, sw, sh, maxW = 240) {
  const scale = Math.min(1, maxW / sw);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * scale));
  c.height = Math.max(1, Math.round(sh * scale));
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}

async function probeVideo(file) {
  const url = URL.createObjectURL(file);
  try {
    const v = document.createElement('video');
    v.muted = true;
    v.preload = 'auto';
    v.src = url;
    try {
      await once(v, 'loadedmetadata');
    } catch {
      // the browser can't play this one itself (AVI-like containers, HEVC / ProRes in some browsers)
      return probeWithDecoder(file);
    }
    // Chrome opens some unsupported video codecs as sound only: no picture
    if (!v.videoWidth) return probeWithDecoder(file);
    const duration = Number.isFinite(v.duration) ? v.duration : 0;
    v.currentTime = Math.min(duration * 0.1, 1);
    await once(v, 'seeked').catch(() => {});
    const thumb = v.videoWidth ? thumbFrom(v, v.videoWidth, v.videoHeight) : null;
    let hasAudio = true;
    let fps = 30;
    try {
      const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
      hasAudio = !!(await input.getPrimaryAudioTrack());
      const vt = await input.getPrimaryVideoTrack();
      if (vt) {
        const stats = await vt.computePacketStats(60).catch(() => null);
        if (stats?.averagePacketRate) fps = Math.round(stats.averagePacketRate);
      }
      input.dispose?.();
    } catch {}
    return { duration, width: v.videoWidth, height: v.videoHeight, thumb, hasAudio, fps };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Read a video with WebCodecs when <video> can't. It is marked playable: false, so it previews
 * from a proxy (made right after import) and exports straight from the original.
 */
async function probeWithDecoder(file) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const vt = await input.getPrimaryVideoTrack().catch(() => null);
    if (!vt || !(await vt.canDecode())) throw new Error(`${file.name}: this browser can't decode this video. Try converting it to MP4 (H.264).`);
    const duration = await input.computeDuration();
    const stats = await vt.computePacketStats(60).catch(() => null);
    const hasAudio = !!(await input.getPrimaryAudioTrack().catch(() => null));
    let thumb = null;
    try {
      const sink = new CanvasSink(vt, { width: 240, height: Math.max(2, Math.round((240 * vt.displayHeight) / vt.displayWidth)), fit: 'fill' });
      const first = await sink.getCanvas(Math.min(duration * 0.1, 1));
      if (first) thumb = first.canvas.toDataURL ? first.canvas.toDataURL('image/jpeg', 0.7) : null;
    } catch {}
    return { duration, width: vt.displayWidth, height: vt.displayHeight, thumb, hasAudio, fps: Math.round(stats?.averagePacketRate || 30), playable: false };
  } finally {
    input.dispose?.();
  }
}

async function probeAudio(file) {
  const url = URL.createObjectURL(file);
  try {
    const a = document.createElement('audio');
    a.preload = 'metadata';
    a.src = url;
    await once(a, 'loadedmetadata');
    return { duration: Number.isFinite(a.duration) ? a.duration : 0, hasAudio: true };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function decodeImage(file) {
  try {
    return await decodeAnyImage(file);
  } catch {
    if (isHeic(file)) throw new Error(`${file.name}: this HEIC photo could not be read. Try exporting it as JPEG.`);
    throw new Error(`${file.name}: this image could not be read`);
  }
}

/**
 * Images are kept at a size the editor can hold: a 48 MP photo is ~190 MB once decoded, which
 * is enough to crash a phone tab. Huge photos are scaled down and HEIC is turned into JPEG, so
 * every browser (and the server export) can read what's stored.
 */
async function probeImage(file) {
  const bitmap = await decodeImage(file);
  const max = maxImageSide();
  const big = Math.max(bitmap.width, bitmap.height) > max;
  let blob = null;
  let { width, height } = bitmap;
  if (big || isHeic(file)) {
    const k = Math.min(1, max / Math.max(width, height));
    width = Math.max(1, Math.round(width * k));
    height = Math.max(1, Math.round(height * k));
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bitmap, 0, 0, width, height);
    // keep transparency for formats that can have it
    const type = /png|webp|avif|svg/.test(file.type) ? 'image/webp' : 'image/jpeg';
    blob = await new Promise((r) => c.toBlob(r, type, 0.92));
    c.width = c.height = 0;
  }
  const thumb = thumbFrom(bitmap, bitmap.width, bitmap.height);
  bitmap.close();
  return { width, height, thumb, duration: 5, blob };
}

async function probeGif(file) {
  const gif = await decodeGif(file);
  const first = gif.frames[0];
  return { width: gif.width, height: gif.height, duration: gif.duration || 3, thumb: first ? thumbFrom(first.bitmap, gif.width, gif.height) : null };
}

async function probeLottie(file) {
  const json = JSON.parse(await file.text());
  const fr = json.fr || 30;
  const duration = Math.max(0.1, ((json.op || 60) - (json.ip || 0)) / fr);
  return { width: json.w || 512, height: json.h || 512, duration, thumb: null };
}

/** Read a dropped / picked file into a media entry and store its bytes. `id`: use this media id. */
export async function importFile(file, folder = '', { id } = {}) {
  const type = mediaTypeOf(file);
  if (!type) throw new Error(`${file.name}: unsupported file type`);
  const meta =
    type === 'video' ? await probeVideo(file)
    : type === 'audio' ? await probeAudio(file)
    : type === 'gif' ? await probeGif(file)
    : type === 'lottie' ? await probeLottie(file)
    : type === 'model' ? { width: 1024, height: 1024, duration: 10, thumb: null }
    : await probeImage(file);
  // a converted copy (scaled-down / HEIC photo) is stored instead of the original
  const stored = meta.blob || file;
  delete meta.blob;
  const entry = {
    id: id || uid('m_'),
    name: stored === file ? file.name : file.name.replace(/\.[^.]+$/, '') + (stored.type === 'image/webp' ? '.webp' : '.jpg'),
    type,
    mime: stored.type || file.type,
    size: stored.size,
    folder,
    createdAt: Date.now(),
    proxy: 'none',
    hasAudio: type === 'audio' || (type === 'video' && meta.hasAudio !== false),
    ...meta,
  };
  // the file's content id lets another device that already has this file skip downloading it
  const saved = await db.putBlob(entry.id, stored);
  if (saved?.content) entry.content = saved.content;
  return entry;
}

// ---- runtime caches --------------------------------------------------------------------------

const blobCache = new Map(); // key -> Blob
const urlCache = new Map(); // key -> object URL
const audioCache = new Map(); // mediaId -> Promise<AudioBuffer|null>
const imageCache = new Map(); // mediaId -> Promise<ImageBitmap>
const gifCache = new Map(); // mediaId -> Promise<{ frames, duration }>
const peaksCache = new Map(); // mediaId -> Promise<Float32Array>

export async function getBlob(key) {
  if (blobCache.has(key)) return blobCache.get(key);
  const blob = await db.getBlob(key);
  if (blob) blobCache.set(key, blob);
  return blob || null;
}

/** Object URL for a media id; `proxy` picks the low-res copy when it exists. */
export async function getMediaUrl(mediaId, proxy = false) {
  const key = proxy ? `${mediaId}:proxy` : mediaId;
  if (urlCache.has(key)) return urlCache.get(key);
  let blob = await getBlob(key);
  if (!blob && proxy) return getMediaUrl(mediaId, false);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urlCache.set(key, url);
  return url;
}

/** Forget cached copies (after a proxy is made or media is replaced). */
export function invalidateMedia(mediaId) {
  for (const key of [mediaId, `${mediaId}:proxy`]) {
    if (urlCache.has(key)) URL.revokeObjectURL(urlCache.get(key));
    urlCache.delete(key);
    blobCache.delete(key);
  }
  audioCache.delete(mediaId);
  imageCache.delete(mediaId);
  gifCache.delete(mediaId);
}

let decodeCtx = null;
/** Decoded audio of a media item, or null if it has none. Shared by preview, export and analysis. */
export function getAudioBuffer(mediaId) {
  if (!audioCache.has(mediaId)) {
    audioCache.set(
      mediaId,
      (async () => {
        const blob = await getBlob(mediaId);
        if (!blob) return null;
        decodeCtx ||= new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, 1, 48000);
        try {
          return await decodeCtx.decodeAudioData(await blob.arrayBuffer());
        } catch {
          // a container the browser can't decode (MKV, some MOVs): the proxy's AAC track will do
          const proxy = await getBlob(`${mediaId}:proxy`);
          if (!proxy) return null;
          try {
            return await decodeCtx.decodeAudioData(await proxy.arrayBuffer());
          } catch {
            return null;
          }
        }
      })(),
    );
  }
  return audioCache.get(mediaId);
}

/** Use an already-decoded buffer for a media id (voiceovers, TTS, generated audio). */
export function primeAudioBuffer(mediaId, buffer) {
  audioCache.set(mediaId, Promise.resolve(buffer));
}

export function getImage(mediaId) {
  if (!imageCache.has(mediaId)) {
    imageCache.set(mediaId, getBlob(mediaId).then((b) => (b ? cappedBitmap(b) : null)));
  }
  return imageCache.get(mediaId);
}

/** An ImageBitmap no bigger than the editor needs (old projects may hold huge photos). */
async function cappedBitmap(source) {
  // older projects may still hold a raw HEIC blob
  const bmp = await createImageBitmap(source).catch((err) => (/^image\/hei[cf]/.test(source.type) ? heicBitmap(source) : Promise.reject(err)));
  const max = maxImageSide();
  if (Math.max(bmp.width, bmp.height) <= max) return bmp;
  const k = max / Math.max(bmp.width, bmp.height);
  const small = await createImageBitmap(bmp, { resizeWidth: Math.round(bmp.width * k), resizeHeight: Math.round(bmp.height * k), resizeQuality: 'high' });
  bmp.close();
  return small;
}

/** Decode every frame of a GIF (ImageDecoder where available, else a single still). */
export async function decodeGif(blob) {
  if (typeof ImageDecoder !== 'undefined') {
    try {
      const decoder = new ImageDecoder({ data: await blob.arrayBuffer(), type: 'image/gif' });
      await decoder.tracks.ready;
      const count = decoder.tracks.selectedTrack.frameCount;
      const frames = [];
      let t = 0;
      for (let i = 0; i < count; i++) {
        const { image } = await decoder.decode({ frameIndex: i });
        // every frame stays decoded, so long or big GIFs are held smaller
        const side = Math.max(image.displayWidth, image.displayHeight);
        const cap = isLowEnd() ? 720 : 1280;
        const k = side > cap ? cap / side : 1;
        const bitmap = await createImageBitmap(image, k < 1 ? { resizeWidth: Math.round(image.displayWidth * k), resizeHeight: Math.round(image.displayHeight * k), resizeQuality: 'medium' } : {});
        const d = Math.max(0.02, (image.duration || 100000) / 1e6);
        frames.push({ bitmap, t, d });
        t += d;
        image.close();
      }
      decoder.close();
      return { frames, duration: t, width: frames[0]?.bitmap.width || 0, height: frames[0]?.bitmap.height || 0 };
    } catch {}
  }
  const bitmap = await createImageBitmap(blob);
  return { frames: [{ bitmap, t: 0, d: 1 }], duration: 0, width: bitmap.width, height: bitmap.height };
}

export function getGif(mediaId) {
  if (!gifCache.has(mediaId)) gifCache.set(mediaId, getBlob(mediaId).then((b) => (b ? decodeGif(b) : null)));
  return gifCache.get(mediaId);
}

export function gifFrameAt(gif, t) {
  if (!gif?.frames.length) return null;
  if (!gif.duration) return gif.frames[0].bitmap;
  const local = ((t % gif.duration) + gif.duration) % gif.duration;
  let lo = 0, hi = gif.frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (gif.frames[mid].t <= local) lo = mid;
    else hi = mid - 1;
  }
  return gif.frames[lo].bitmap;
}

export const PEAKS_PER_SECOND = 100;
/** Max-abs peaks per 10 ms, cached in IndexedDB. */
export function getPeaks(mediaId) {
  if (!peaksCache.has(mediaId)) {
    peaksCache.set(
      mediaId,
      (async () => {
        const stored = await db.getBlob(`${mediaId}:peaks`);
        if (stored) return new Float32Array(stored);
        const buffer = await getAudioBuffer(mediaId);
        if (!buffer) return new Float32Array(0);
        const peaks = computePeaks(buffer, PEAKS_PER_SECOND);
        db.putBlob(`${mediaId}:peaks`, peaks.buffer.slice(0)).catch(() => {});
        return peaks;
      })(),
    );
  }
  return peaksCache.get(mediaId);
}

export function computePeaks(buffer, perSecond) {
  const step = Math.max(1, Math.floor(buffer.sampleRate / perSecond));
  const n = Math.ceil(buffer.length / step);
  const out = new Float32Array(n);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  for (let i = 0; i < n; i++) {
    let max = 0;
    const end = Math.min(buffer.length, (i + 1) * step);
    for (let j = i * step; j < end; j += 2) {
      for (const ch of channels) {
        const v = Math.abs(ch[j]);
        if (v > max) max = v;
      }
    }
    out[i] = max;
  }
  return out;
}

// ---- proxies --------------------------------------------------------------------------------

/**
 * Make a low-resolution H.264 copy for smooth preview of large files.
 * Returns the proxy blob (also stored in IndexedDB under "<id>:proxy").
 */
export async function makeProxy(mediaId, onProgress) {
  const blob = await getBlob(mediaId);
  if (!blob) throw new Error('Media is missing');
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error('No video in this file');
  // 720 px on the short side (480 on weak devices), never upscaled, so portrait clips stay sharp too
  const short = Math.min(track.displayWidth, track.displayHeight);
  const side = Math.min(short, isLowEnd() ? 480 : 720);
  const k = side / short;
  const even = (v) => Math.max(2, Math.round((v * k) / 2) * 2);
  const width = even(track.displayWidth), height = even(track.displayHeight);
  const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height });
  if (!codec) throw new Error('This browser has no video encoder for proxies');
  const stats = await track.computePacketStats(60).catch(() => null);
  const fps = stats?.averagePacketRate || 30;
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const conversion = await Conversion.init({
    input,
    output,
    video: {
      width,
      height,
      fit: 'fill',
      codec,
      bitrate: isLowEnd() ? 1_200_000 : 3_000_000,
      // a key frame every second: scrubbing only ever decodes a few frames
      keyFrameInterval: 1,
      // keep the clip's motion: 60 fps stays 60 (only weak devices, or above 60, get 30)
      ...(fps > 61 || (fps > 31 && isLowEnd()) ? { frameRate: isLowEnd() ? 30 : 60 } : {}),
      forceTranscode: true,
    },
    audio: { codec: 'aac', bitrate: 96_000 },
  });
  if (!conversion.isValid) throw new Error('This video cannot be converted in the browser');
  conversion.onProgress = (p) => onProgress?.(p);
  await conversion.execute();
  const proxy = new Blob([output.target.buffer], { type: 'video/mp4' });
  input.dispose?.();
  await db.putBlob(`${mediaId}:proxy`, proxy);
  invalidateMedia(mediaId);
  return proxy;
}

/** Files that play noticeably better from a proxy: above 1080p, above 30 fps at 1080p, or > 150 MB. */
export const wantsProxy = (m) =>
  m.type === 'video' && (Math.min(m.width, m.height) > 1100 || Math.max(m.width, m.height) > 1950 || (m.fps > 31 && Math.min(m.width, m.height) >= 1080) || m.size > 150 * 1024 * 1024);

export function formatBytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`;
}
