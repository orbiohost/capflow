/*
 * Media import and the runtime caches the preview / export read from.
 *
 * A media entry (stored in project.media) is metadata only:
 *   { id, name, type: 'video' | 'audio' | 'image' | 'gif' | 'lottie' | 'model', mime, size, duration, width, height,
 *     hasAudio, fps, deep (10-bit colour), thumb (small data URL), folder, createdAt, proxy: 'none' | 'making' | 'ready' | 'failed' }
 * Its bytes live in IndexedDB under the same id.
 */
import { ALL_FORMATS, AudioBufferSink, BlobSource, BufferTarget, CanvasSink, Conversion, Input, Mp4OutputFormat, Output, StreamTarget, VideoSample, getFirstEncodableVideoCodec } from 'mediabunny';
import { db, onBlobStored } from './db';
import { measuredFps, uid } from './model';
import { isLowEnd, maxImageSide } from './engine/device';
import { perfProfile } from './engine/perf';
import { decodeAnyImage, isHeicFile as isHeic } from './heic';
import { forPlaying } from './colourLabel';
import { isDeepColor, openVideoTrack } from './videoTrack';
import { dropPieces, makeInPieces } from './proxyPieces';
import { isHdrFile, isQuickTimeFile, isSvgFile, mediaKindOf } from './formats';
import { openSequence, packSequence, withAlpha } from './engine/footage';
import { sequenceDuration } from '@framity/shared/studio/footage';
import { MAX_SVG_CHARS, slimSvg } from '@framity/shared/studio/svg';

export function mediaTypeOf(file) {
  return mediaKindOf(file.name, file.type);
}

const extOf = (name) => (/\.([^.]+)$/.exec(name || '')?.[1] || '').toLowerCase();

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

/** Wait for a <video> to read a source's metadata; false when it can't. */
async function loadsIn(v, src) {
  v.src = src;
  try {
    await once(v, 'loadedmetadata');
    return true;
  } catch {
    return false;
  }
}

/** Length from the container, for files whose <video> duration is Infinity (MediaRecorder WebM / MKV). */
async function containerDuration(file) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    return await input.computeDuration();
  } catch {
    return 0;
  } finally {
    input.dispose?.();
  }
}

async function probeVideo(file) {
  // QuickTime is MP4's parent format: a browser that won't take "video/quicktime" (Firefox,
  // Chrome on Linux) usually plays the very same bytes when they are called MP4
  const asMp4 = isQuickTimeFile(file) ? new Blob([file], { type: 'video/mp4' }) : null;
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  const urls = [];
  const open = async (blob) => {
    const url = URL.createObjectURL(blob);
    urls.push(url);
    return (await loadsIn(v, url)) && v.videoWidth > 0;
  };
  try {
    let stored = null;
    if (!(await open(file))) {
      if (asMp4 && (await open(asMp4))) stored = asMp4;
      // the browser can't play this one itself (AVI-like containers, HEVC / ProRes in some
      // browsers), or Chrome opened an unsupported video codec as sound only: no picture
      else return probeWithDecoder(file);
    }
    let duration = Number.isFinite(v.duration) ? v.duration : 0;
    if (!duration) duration = await containerDuration(file);
    v.currentTime = Math.min(duration * 0.1, 1);
    await once(v, 'seeked', 5000).catch(() => {});
    const thumb = v.videoWidth ? thumbFrom(v, v.videoWidth, v.videoHeight) : null;
    let hasAudio = true;
    let fps = 30;
    let deep = false;
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    try {
      hasAudio = !!(await input.getPrimaryAudioTrack());
      const vt = await input.getPrimaryVideoTrack();
      if (vt) {
        const stats = await vt.computePacketStats(60).catch(() => null);
        if (stats?.averagePacketRate) fps = measuredFps(stats.averagePacketRate);
        deep = await isDeepColor(vt);
      }
    } catch {
    } finally {
      input.dispose?.();
    }
    return { duration, width: v.videoWidth, height: v.videoHeight, thumb, hasAudio, fps, ...(deep ? { deep } : {}), ...(stored ? { blob: stored } : {}) };
  } finally {
    v.removeAttribute('src');
    v.load();
    urls.forEach((u) => URL.revokeObjectURL(u));
  }
}

/**
 * Read a video with WebCodecs when <video> can't. It is marked playable: false, so it previews
 * from a proxy (made right after import) and exports straight from the original.
 */
async function probeWithDecoder(file) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const vt = await openVideoTrack(input).catch(() => null);
    // a "video" file with sound only (voice notes, audio-only WebM / MP4 / MOV)
    if (!vt && (await input.getPrimaryAudioTrack().catch(() => null))) return { audioOnly: true };
    if (!vt) throw new Error(`${file.name}: no video found in this file. It may be damaged, or in a format the browser can't open (${extOf(file.name).toUpperCase() || 'unknown'}). Try converting it to MP4 (H.264).`);
    if (!(await vt.canDecode())) {
      const codec = await Promise.resolve(vt.getCodecParameterString?.()).catch(() => null);
      const what = /^(hvc1|hev1)/.test(codec || '') ? 'HEVC (H.265)' : /^(ap4|apc|ap4x)/.test(codec || '') ? 'ProRes' : 'this video codec';
      throw new Error(`${file.name}: this browser can't decode ${what}. Try Chrome or Edge with hardware decoding, or convert it to MP4 (H.264).`);
    }
    const duration = await input.computeDuration();
    const stats = await vt.computePacketStats(60).catch(() => null);
    const hasAudio = !!(await input.getPrimaryAudioTrack().catch(() => null));
    let thumb = null;
    try {
      const sink = new CanvasSink(vt, { width: 240, height: Math.max(2, Math.round((240 * vt.displayHeight) / vt.displayWidth)), fit: 'fill' });
      const first = await sink.getCanvas(Math.min(duration * 0.1, 1));
      // the sink may hand back an OffscreenCanvas, which has no toDataURL: draw it instead
      if (first) thumb = thumbFrom(first.canvas, first.canvas.width, first.canvas.height);
    } catch {}
    return { duration, width: vt.displayWidth, height: vt.displayHeight, thumb, hasAudio, fps: measuredFps(stats?.averagePacketRate), playable: false };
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
    try {
      await once(a, 'loadedmetadata');
    } catch {
      throw new Error(`${file.name}: this browser can't play ${extOf(file.name).toUpperCase() || 'this'} audio. Try converting it to MP3, M4A or WAV.`);
    }
    let duration = Number.isFinite(a.duration) ? a.duration : 0;
    if (!duration) duration = await containerDuration(file);
    return { duration, hasAudio: true };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function decodeImage(file) {
  try {
    return await decodeAnyImage(file);
  } catch {
    if (isHeic(file)) throw new Error(`${file.name}: this HEIC photo could not be read. Try exporting it as JPEG.`);
    if (/^tiff?$/.test(extOf(file.name)) || /tiff/.test(file.type)) throw new Error(`${file.name}: this browser can't open TIFF images. Save it as PNG or JPEG.`);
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
  // HEIC / TIFF / SVG / ICO aren't read everywhere (nor by the server export): store a PNG / JPEG / WebP
  const convert = big || isHeic(file) || isSvgFile(file) || !/^image\/(png|jpeg|webp|avif|bmp)$/.test(file.type);
  if (convert) {
    const k = Math.min(1, max / Math.max(width, height));
    width = Math.max(1, Math.round(width * k));
    height = Math.max(1, Math.round(height * k));
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bitmap, 0, 0, width, height);
    // keep transparency for formats that can have it (SVGs as lossless PNG: sharp edges)
    const svg = isSvgFile(file);
    const type = svg ? 'image/png' : /png|webp|avif|gif|ico|icon|tiff|bmp/.test(file.type) || /^(png|webp|avif|ico|tiff?|bmp|apng)$/.test(extOf(file.name)) ? 'image/webp' : 'image/jpeg';
    blob = await new Promise((r) => c.toBlob(r, type, 0.92));
    c.width = c.height = 0;
  }
  const thumb = thumbFrom(bitmap, bitmap.width, bitmap.height);
  bitmap.close();
  return { width, height, thumb, duration: 5, blob };
}

/** .hdr / .exr: the picture as the eye sees it, with the light values behind the end of the file. */
async function probeHdr(file) {
  const { packLight, readHdrFile, seenAs } = await import('./engine/hdr');
  const pic = await readHdrFile(file);
  const { canvas, clear } = seenAs(pic);
  const seen = await new Promise((r) => canvas.toBlob(r, clear ? 'image/png' : 'image/jpeg', 0.94));
  const light = await packLight(pic);
  const k = Math.min(1, maxImageSide() / Math.max(pic.w, pic.h));
  if (k < 1) throw new Error(`${file.name}: too big (${pic.w}×${pic.h}); this device takes up to ${maxImageSide()} px`);
  return { width: pic.w, height: pic.h, thumb: thumbFrom(canvas, pic.w, pic.h), duration: 5, blob: new Blob([seen, light], { type: seen.type }), hdr: light.size };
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

/** The source kept with an SVG's media entry (saved with the project), or null when shapes couldn't be made of it anyway. */
export function svgToKeep(text) {
  const svg = slimSvg(text);
  return svg.length <= MAX_SVG_CHARS ? svg : null;
}

/** Read a dropped / picked file into a media entry and store its bytes. `id`: use this media id. */
export async function importFile(file, folder = '', { id } = {}) {
  let type = mediaTypeOf(file);
  if (!type) throw new Error(`${file.name}: unsupported file type${extOf(file.name) ? ` (.${extOf(file.name)})` : ''}`);
  let meta =
    type === 'video' ? await probeVideo(file)
    : type === 'audio' ? await probeAudio(file)
    : type === 'gif' ? await probeGif(file)
    : type === 'lottie' ? await probeLottie(file)
    : type === 'model' ? { width: 1024, height: 1024, duration: 10, thumb: null }
    : isHdrFile(file) ? await probeHdr(file)
    : await probeImage(file);
  if (meta.audioOnly) {
    type = 'audio';
    meta = await probeAudio(file).catch(() => containerDuration(file).then((duration) => ({ duration, hasAudio: true })));
  }
  // a converted copy (scaled-down / HEIC / SVG photo, or a MOV relabelled as MP4) is stored instead of the original
  const stored = meta.blob || file;
  delete meta.blob;
  // an SVG is stored as a picture; its source goes along, so it can also be added as shape layers
  const svg = type === 'image' && isSvgFile(file) ? svgToKeep(await file.text()) : null;
  const imageExt = { 'image/webp': '.webp', 'image/png': '.png', 'image/jpeg': '.jpg' }[stored.type];
  const entry = {
    id: id || uid('m_'),
    name: stored !== file && type === 'image' && imageExt ? file.name.replace(/\.[^.]+$/, '') + imageExt : file.name,
    type,
    mime: stored.type || file.type,
    size: stored.size,
    folder,
    createdAt: Date.now(),
    proxy: 'none',
    hasAudio: type === 'audio' || (type === 'video' && meta.hasAudio !== false),
    ...meta,
    ...(svg ? { svg } : {}),
  };
  // the file's content id lets another device that already has this file skip downloading it
  const saved = await db.putBlob(entry.id, stored);
  if (saved?.content) entry.content = saved.content;
  return entry;
}

/**
 * Media an AI assistant added arrives without what only a browser can tell: its thumbnail, and
 * whether this browser plays it. Resolves to the fields to set, or null when the file isn't here.
 */
export async function inspectMedia(entry) {
  const blob = await db.getBlob(entry.id);
  if (!blob) return null;
  const file = new File([blob], entry.name, { type: entry.mime || blob.type || '' });
  const read = { video: probeVideo, image: probeImage, gif: probeGif }[entry.type];
  const meta = read ? await read(file) : {};
  const out = {};
  // (the duration stays: clips were already cut to it)
  for (const k of ['thumb', 'hasAudio', 'fps', 'playable', 'deep']) if (meta[k] !== undefined && meta[k] !== null) out[k] = meta[k];
  // a photo's rotation is only known here; a scaled-down size is not the file's own size
  if (meta.width && !(entry.type === 'image' && meta.blob)) Object.assign(out, { width: meta.width, height: meta.height });
  // a MOV this browser only plays when it is called MP4: same bytes, other label
  if (entry.type === 'video' && meta.blob) {
    await db.putBlob(entry.id, meta.blob);
    out.mime = meta.blob.type;
  }
  return out;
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

const misread = new Set(); // keys of files a <video> shows in the wrong colours
/** After getMediaUrl: whether a <video> gets this file's colours wrong, so it should play from decoded frames. */
export const playsMisread = (mediaId, proxy = false) => misread.has(proxy ? `${mediaId}:proxy` : mediaId);

/** Object URL for a media id; `proxy` picks the low-res copy when it exists. */
export async function getMediaUrl(mediaId, proxy = false) {
  const key = proxy ? `${mediaId}:proxy` : mediaId;
  if (urlCache.has(key)) return urlCache.get(key);
  let blob = await getBlob(key);
  if (!blob && proxy) return getMediaUrl(mediaId, false);
  if (!blob) return null;
  // (a <video> guesses the colours of a file that doesn't name them: playing would look different from pausing)
  const file = /^(audio|image)\//.test(blob.type) ? { blob } : await forPlaying(blob);
  if (urlCache.has(key)) return urlCache.get(key); // asked for twice at once
  if (file.misread) misread.add(key);
  else misread.delete(key);
  const url = URL.createObjectURL(file.blob);
  urlCache.set(key, url);
  return url;
}

/** A lookup found no file: drop the cached answer so the next one looks again. Returns null. */
function forgetMissing(cache, mediaId) {
  cache.delete(mediaId);
  return null;
}

// ---- files arriving after the editor asked for them ------------------------------------------
const arrivedListeners = new Set();
/**
 * fn(mediaId) once a media file is on this device: downloaded by cloud sync, imported, linked or
 * given a proxy. Everything that drew a placeholder for it (filmstrips, waveforms, the player,
 * cached preview frames) refreshes from here, so it shows without reloading the page.
 */
export function onMediaArrived(fn) {
  arrivedListeners.add(fn);
  return () => arrivedListeners.delete(fn);
}
if (typeof window !== 'undefined') {
  onBlobStored((mediaId, key) => {
    // (an object URL already handed to a <video> stays valid: it is only dropped from the cache)
    blobCache.delete(key);
    urlCache.delete(key);
    if (key === mediaId) peaksCache.delete(mediaId);
    for (const fn of arrivedListeners) {
      try {
        fn(mediaId, key);
      } catch (e) {
        console.warn('[studio] media arrived listener failed', e);
      }
    }
  });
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
let quiet = null;
/** fn() -> a promise while the playhead is being dragged, else null: reading a long file's sound waits for it. */
export const setQuietWhile = (fn) => (quiet = fn);

/** Decoded audio of a media item, or null if it has none. Shared by preview, export and analysis. */
export function getAudioBuffer(mediaId) {
  if (!audioCache.has(mediaId)) {
    audioCache.set(
      mediaId,
      (async () => {
        const blob = await getBlob(mediaId);
        // not on this device yet: don't remember "no audio", ask again once the file arrives
        if (!blob) return forgetMissing(audioCache, mediaId);
        decodeCtx ||= new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, 1, 48000);
        // a big file: read only its sound, not gigabytes of picture
        const big = blob.size > 48 * 1024 * 1024;
        if (big) {
          const sound = await soundOf(blob).catch(() => undefined);
          if (sound !== undefined) return sound;
        }
        try {
          return await decodeCtx.decodeAudioData(await blob.arrayBuffer());
        } catch {
          // a container or sound the browser can't decode whole (MKV, MOV with PCM)
          const sound = big ? null : await soundOf(blob).catch(() => null);
          if (sound) return sound;
          // the proxy's AAC track will do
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

/**
 * The decoded sound of a file, reading only its audio track: an AudioBuffer at 48 kHz, null when it
 * has no sound, undefined when this browser can't decode it this way.
 */
async function soundOf(blob) {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) return null;
    if (!(await track.canDecode())) return undefined;
    const end = await track.computeDuration();
    let out = null;
    let at = 0; // where the next samples go
    let n = 0;
    for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers()) {
      const rate = buffer.sampleRate;
      out ||= decodeCtx.createBuffer(buffer.numberOfChannels, Math.max(1, Math.ceil(end * rate)), rate);
      // packets follow each other exactly, though containers round their times: only a real gap moves the position
      const due = Math.round(timestamp * rate);
      if (Math.abs(due - at) > rate * 0.02) at = due;
      const skip = Math.max(0, -at); // before zero: the encoder's lead-in
      const room = out.length - Math.max(0, at);
      if (skip < buffer.length && room > 0) {
        for (let c = 0; c < out.numberOfChannels; c++) {
          out.getChannelData(c).set(buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1)).subarray(skip, skip + room), Math.max(0, at));
        }
      }
      at += buffer.length;
      if (++n % 8 === 0) await quiet?.();
    }
    if (!out || out.sampleRate === 48000) return out;
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const ctx = new Ctx(out.numberOfChannels, Math.ceil(out.duration * 48000), 48000);
    const src = ctx.createBufferSource();
    src.buffer = out;
    src.connect(ctx.destination);
    src.start();
    return await ctx.startRendering();
  } finally {
    input.dispose?.();
  }
}

/** Use an already-decoded buffer for a media id (voiceovers, TTS, generated audio). */
export function primeAudioBuffer(mediaId, buffer) {
  audioCache.set(mediaId, Promise.resolve(buffer));
}

export function getImage(mediaId) {
  if (!imageCache.has(mediaId)) {
    imageCache.set(mediaId, getBlob(mediaId).then((b) => (b ? cappedBitmap(b) : forgetMissing(imageCache, mediaId))));
  }
  return imageCache.get(mediaId);
}

/** An ImageBitmap no bigger than the editor needs (old projects may hold huge photos). */
async function cappedBitmap(source) {
  // older projects may hold a raw HEIC / SVG blob
  const bmp = await decodeAnyImage(source);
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

let sequenceRead = null;
/** Called when another picture of an image sequence has been read (the player draws again). */
export const onSequenceFrame = (fn) => (sequenceRead = fn);

/** Numbered pictures (files in order, null where one is missing) as one media entry, stored. */
export async function importSequence({ name, ext, first, files }, folder = '', fps = 30) {
  // rendered light (.hdr, .exr): each picture as the first one is seen, so the brightness doesn't jump
  if (isHdrFile(files.find(Boolean))) {
    const { readHdrFile, seenAs } = await import('./engine/hdr');
    let k;
    for (const [i, f] of files.entries()) if (f) {
      const { canvas, exposure } = seenAs(await readHdrFile(f), k);
      k ??= exposure;
      files[i] = new File([await new Promise((r) => canvas.toBlob(r, 'image/webp', 0.95))], f.name.replace(/\.\w+$/, '.webp'), { type: 'image/webp' });
    }
  }
  const start = files.find(Boolean);
  const bmp = await decodeImage(start);
  const { width, height } = bmp;
  const thumb = thumbFrom(bmp, width, height);
  bmp.close?.();
  const blob = packSequence(files);
  const seq = { count: files.length, fps, loop: 1, first, missing: files.filter((f) => !f).length };
  const entry = {
    id: uid('m_'), name: `${name} [${first}-${first + files.length - 1}].${ext}`, type: 'gif', mime: blob.type, size: blob.size, folder,
    createdAt: Date.now(), proxy: 'none', hasAudio: false, width, height, thumb, seq, duration: sequenceDuration(seq),
  };
  const saved = await db.putBlob(entry.id, blob);
  if (saved?.content) entry.content = saved.content;
  return entry;
}

export function getGif(mediaId) {
  if (!gifCache.has(mediaId)) gifCache.set(mediaId, getBlob(mediaId).then(async (b) => (b ? (await openSequence(b, () => sequenceRead?.())) || decodeGif(b) : forgetMissing(gifCache, mediaId))));
  return gifCache.get(mediaId);
}

/**
 * The picture of a GIF or an image sequence at source time t. pending: gets a promise when the
 * right one is still being read (the nearest is returned until then).
 */
export function gifFrameAt(gif, t, { seq, alphaMode, pending } = {}) {
  if (gif?.parts) {
    const fps = seq?.fps || 30, total = gif.count / fps;
    const { bitmap, wait } = gif.get(Math.floor((((t % total) + total) % total) * fps + 1e-4));
    if (wait) pending?.push(wait);
    return withAlpha(bitmap, alphaMode);
  }
  return withAlpha(stillAt(gif, t), alphaMode);
}

function stillAt(gif, t) {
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
        if (!buffer) {
          // no file yet: try again when it is stored; a file without audio stays empty
          if (!(await db.hasBlob(mediaId))) peaksCache.delete(mediaId);
          return new Float32Array(0);
        }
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

// ---- proxies (the app calls them optimized copies) -------------------------------------------

/** Size and data rate of the light copy for this device. The short side in pixels, never upscaled. */
function proxyBudget() {
  const { mobile, tier } = perfProfile();
  if (tier === 'low') return { side: mobile ? 360 : 480, bitrate: 1_600_000 };
  if (mobile && tier === 'medium') return { side: 540, bitrate: 2_400_000 };
  if (mobile || tier === 'medium') return { side: 720, bitrate: 3_500_000 };
  return { side: 1080, bitrate: 8_000_000 };
}

const PIECES_FROM = 15; // seconds
const TEMP_DIR = 'studio-optimize';
/**
 * Delete the temporary files nobody uses any more: left behind by a tab that was closed or crashed.
 * Every file in use is held by a lock, which the browser drops together with the tab.
 */
export async function sweepTemp() {
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(TEMP_DIR);
    const names = [];
    for await (const name of dir.keys()) names.push(name);
    const held = navigator.locks ? new Set((await navigator.locks.query()).held.map((l) => l.name)) : null;
    // (files made without a lock: a day old, another tab may be writing one now)
    for (const name of names) if (held && name.includes(LOCKED) ? !held.has(lockOf(name)) : Date.now() - Number.parseInt(name, 10) > 864e5) await dir.removeEntry(name).catch(() => {});
  } catch {} // no private storage here, or nothing in it
}
const LOCKED = '_held_', lockOf = (name) => `framity:temp:${name}`;
/** Hold a file until the returned function is called. */
const hold = (name) => new Promise((resolve, reject) => {
  navigator.locks.request(lockOf(name), () => new Promise((release) => { resolve(release); })).catch(reject);
});

/**
 * A file in the browser's private storage to write a copy into, so a long one never has to fit in
 * memory. null where the browser can't (older Safari, private windows): it is built in memory there.
 */
export async function tempFile(ext = 'mp4', mime = 'video/mp4') {
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(TEMP_DIR, { create: true });
    await sweepTemp();
    const name = `${Date.now()}_${navigator.locks ? `${LOCKED.slice(1)}` : ''}${uid('o_')}.${ext}`;
    // (held before it exists, so no other tab can take it for a leftover)
    const release = navigator.locks ? await hold(name) : () => {};
    const handle = await dir.getFileHandle(name, { create: true });
    const file = await handle.createWritable();
    // (a stream of our own in between: the output keeps hold of the one it is given, also after a cancel)
    const writable = new WritableStream({ write: (chunk) => file.write(chunk), close: () => file.close() });
    return {
      target: new StreamTarget(writable, { chunked: true, chunkSize: 4 * 1024 * 1024 }),
      blob: async () => {
        const done = await handle.getFile();
        return done.slice(0, done.size, mime);
      },
      remove: async () => {
        await file.abort().catch(() => {}); // still open after a cancel or an error
        await dir.removeEntry(name).catch(() => {});
        release();
      },
    };
  } catch {
    return null;
  }
}

/**
 * Make a low-resolution H.264 copy for smooth preview of large files, stored in IndexedDB under
 * "<id>:proxy".
 * `pause()`: a promise to wait for before the next frame (while the preview plays), or null.
 * `signal`: aborting it stops the conversion; the promise then rejects with an AbortError.
 * `focus()`: where in the file the user works now (seconds) or null; a long video starts there.
 */
export async function makeProxy(mediaId, onProgress, pause, signal, focus) {
  const blob = await getBlob(mediaId);
  if (!blob) throw new Error('Media is missing');
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  let temp = null;
  try {
    const track = await openVideoTrack(input);
    if (!track) throw new Error('No video in this file');
    const short = Math.min(track.displayWidth, track.displayHeight);
    const low = isLowEnd();
    const budget = proxyBudget();
    const k = Math.min(short, budget.side) / short;
    const even = (v) => Math.max(2, Math.round((v * k) / 2) * 2);
    const width = even(track.displayWidth), height = even(track.displayHeight);
    const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height });
    if (!codec) throw new Error('This browser has no video encoder for light copies');
    const stats = await track.computePacketStats(60).catch(() => null);
    const fps = stats?.averagePacketRate || 30;
    // keep the clip's motion: 60 fps stays 60 (only weak devices, or above 60, get 30)
    const outFps = low && fps > 31 ? 30 : fps > 61 ? 60 : null;
    const stopped = new Promise((r) => signal?.addEventListener('abort', r, { once: true }));
    const bitrate = (outFps || fps) > 31 ? budget.bitrate * 1.5 : budget.bitrate;
    // a short clip's copy fits in memory. The disk is slower: right after a big import it is still
    // busy writing the original, which holds the copy up for seconds
    const duration = await input.computeDuration().catch(() => Infinity);
    const bytes = (bitrate / 8) * duration;
    const MB = 1024 * 1024;
    const newTarget = async () => {
      await temp?.remove();
      temp = bytes > (perfProfile().mobile ? 32 : 200) * MB ? await tempFile() : null;
      return temp?.target || new BufferTarget();
    };
    let target = await newTarget();
    // a key frame every 10 frames: scrubbing and jumping only ever decode a few frames
    const keyFrameInterval = 10 / Math.max(10, outFps || fps);
    const store = async () => {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      await db.putBlob(`${mediaId}:proxy`, temp ? await temp.blob() : new Blob([target.buffer], { type: 'video/mp4' }));
      // (storing it dropped the cached copy and its URL; the original's stay, it may be playing)
      // sound the browser couldn't read from the original can now come from the copy
      const sound = audioCache.get(mediaId);
      if (sound && !(await sound.catch(() => null))) audioCache.delete(mediaId);
    };
    // long: in pieces, the one the user is at first (they are held next to the result until it is done)
    if (duration > PIECES_FROM && bytes < (perfProfile().mobile ? 256 : 1024) * MB) {
      try {
        const work = makeInPieces({ input, track, mediaId, duration, width, height, encoding: { codec, bitrate, keyFrameInterval }, fps: outFps, target, fastStart: temp ? false : 'in-memory', pause, signal, focus, onProgress });
        // (a stop doesn't wait for a slow disk: what is still running ends by itself)
        work.catch(() => {});
        await Promise.race([work, stopped.then(() => Promise.reject(new DOMException('Stopped', 'AbortError')))]);
        return await store();
      } catch (e) {
        if (signal?.aborted) throw e;
        console.warn('[studio] optimizing in pieces failed, trying in one go', e);
        target = await newTarget();
      }
    }
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: temp ? false : 'in-memory' }), target });
    // an HDR picture goes through a canvas, as the paused frame does: 8 bits can't hold its own colours
    // (full range too: encoders write it down as standard range, and the copy comes out darker)
    let sdr = null;
    const full = (await track.getDecoderConfig().catch(() => null))?.colorSpace?.fullRange;
    if (full || (await track.hasHighDynamicRange().catch(() => false))) sdr = new OffscreenCanvas(width, height).getContext('2d', { alpha: false });
    const each = async (sample) => {
      if (pause) await Promise.race([pause(), stopped]);
      if (!sdr) return sample;
      sample.draw(sdr, 0, 0, width, height);
      return new VideoSample(sdr.canvas, { timestamp: sample.timestamp, duration: sample.duration });
    };
    const conversion = await Conversion.init({
      input,
      output,
      video: {
        width,
        height,
        fit: 'fill',
        codec,
        bitrate,
        keyFrameInterval,
        ...(outFps ? { frameRate: outFps } : {}),
        ...(pause || sdr ? { process: each } : {}),
        forceTranscode: true,
      },
      audio: { codec: 'aac', bitrate: 96_000 },
    });
    if (!conversion.isValid) throw new Error('This video cannot be converted in the browser');
    conversion.onProgress = (p) => onProgress?.(p);
    const stop = () => conversion.cancel().catch(() => {});
    signal?.addEventListener('abort', stop, { once: true });
    if (signal?.aborted) stop();
    try {
      await conversion.execute();
    } finally {
      signal?.removeEventListener('abort', stop);
    }
    await store();
  } catch (e) {
    throw signal?.aborted ? new DOMException('Stopped', 'AbortError') : e;
  } finally {
    dropPieces(mediaId);
    input.dispose?.();
    await temp?.remove();
  }
}

/** Files that play noticeably better from a proxy: above 1080p, above 30 fps at 1080p, 10-bit, or > 150 MB. */
export const wantsProxy = (m) =>
  m.type === 'video' && (m.deep || Math.min(m.width, m.height) > 1100 || Math.max(m.width, m.height) > 1950 || (m.fps > 31 && Math.min(m.width, m.height) >= 1080) || m.size > 150 * 1024 * 1024);

export function formatBytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`;
}
