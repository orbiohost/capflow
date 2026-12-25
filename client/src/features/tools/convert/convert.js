/*
 * The converter: reads a file and makes another one, on this device (mediabunny and the browser's own
 * encoders; nothing is uploaded). The page is Converter.jsx, the list of work store.js, the sums plan.js.
 */
import {
  ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, Conversion, FlacOutputFormat, Input, MkvOutputFormat, MovOutputFormat, Mp3OutputFormat,
  Mp4OutputFormat, OggOutputFormat, Output, VideoSample, WavOutputFormat, WebMOutputFormat, canEncodeAudio, canEncodeVideo,
} from 'mediabunny';
import { openVideoTrack } from '@/features/studio/videoTrack';
import { mediaKindOf } from '@/features/studio/formats';
import { formatOf } from './formats';
import { copiesPicture, copiesSound, lengthOf, outFps, outSize, pictureRate, soundRate, videoCodec } from './plan';

const stopped = () => new DOMException('Stopped', 'AbortError');
const extOf = (name) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] || '').toLowerCase();
/** Wrappers no browser reads: said by name, so nobody wonders what is wrong with the file. */
const CLOSED = new Set(['avi', 'wmv', 'flv', 'f4v', 'mpg', 'mpeg', 'vob', 'mxf', 'wma', 'amr', 'aif', 'aiff', 'caf']);

const OUTPUTS = {
  mp4: (o) => new Mp4OutputFormat(o), mov: (o) => new MovOutputFormat(o), m4a: (o) => new Mp4OutputFormat(o), webm: () => new WebMOutputFormat(), mkv: () => new MkvOutputFormat(),
  mp3: () => new Mp3OutputFormat(), wav: () => new WavOutputFormat(), flac: () => new FlacOutputFormat(), ogg: () => new OggOutputFormat(),
};

// ---- what this browser lacks, fetched when first needed ---

const extra = {};
const EXTRA = {
  mp3: () => import('@mediabunny/mp3-encoder').then((m) => m.registerMp3Encoder()),
  aac: () => import('@mediabunny/aac-encoder').then((m) => m.registerAacEncoder()),
  flac: () => import('@mediabunny/flac-encoder').then((m) => m.registerFlacEncoder()),
};
const NOT_LOADED = 'A part of the converter could not be loaded. Check your internet connection and try again.';
/** how: { numberOfChannels, sampleRate, bitrate }. (Windows' own AAC, for one, stops at 192 kb/s.) */
async function needSoundEncoder(codec, how) {
  if (!EXTRA[codec] || extra[codec] || (await canEncodeAudio(codec, how).catch(() => false))) return;
  try {
    await EXTRA[codec]();
    extra[codec] = true;
  } catch {
    throw new Error(NOT_LOADED);
  }
}
/** Dolby Digital, the sound of many cameras and films: no browser reads it by itself. */
async function needSoundDecoder(track) {
  if (extra.dolby || !['ac3', 'eac3'].includes(await track?.getCodec()) || (await track.canDecode().catch(() => false))) return;
  try {
    (await import('@mediabunny/ac3')).registerAc3Decoder();
    extra.dolby = true;
  } catch {
    throw new Error(NOT_LOADED);
  }
}

/** Which picture codecs this device can make, at a normal size: { avc: true, ... }. */
export async function videoEncoders() {
  const list = ['avc', 'hevc', 'av1', 'vp9', 'vp8'];
  const can = await Promise.all(list.map((c) => canEncodeVideo(c, { width: 1920, height: 1080, bitrate: 6e6 }).catch(() => false)));
  return Object.fromEntries(list.map((c, i) => [c, can[i]]));
}

// ---- reading ---

const thumbOf = (source, w, h) => {
  const k = Math.min(1, 272 / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL('image/webp', 0.7);
};

/** What a file is: { kind, duration, width, height, fps, video, audio, ... , thumb }. Throws in plain words. */
export async function inspect(file) {
  const kind = mediaKindOf(file.name, file.type);
  const ext = extOf(file.name);
  if (kind === 'image' || kind === 'gif') {
    const { decodeAnyImage } = await import('@/features/studio/heic');
    const bmp = await decodeAnyImage(file).catch(() => null);
    if (!bmp) throw new Error('This picture could not be opened.');
    const info = { kind: 'image', width: bmp.width, height: bmp.height, thumb: thumbOf(bmp, bmp.width, bmp.height) };
    bmp.close?.();
    return info;
  }
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    if (!(await input.canRead().catch(() => false))) {
      throw new Error(CLOSED.has(ext) ? `Browsers can’t read ${ext.toUpperCase()} files, so they can’t be converted here.` : 'This file could not be read. It may be damaged, or not a video, sound or picture.');
    }
    const video = await openVideoTrack(input).catch(() => null);
    const audio = await input.getPrimaryAudioTrack().catch(() => null);
    if (!video && !audio) throw new Error('There is no picture or sound in this file.');
    await needSoundDecoder(audio);
    // (camera files often start their clock later than 0)
    const from = Math.max(0, await input.getFirstTimestamp().catch(() => 0));
    const duration = Math.max(0.05, (await input.computeDuration()) - from);
    const [vs, as] = await Promise.all([video?.computePacketStats(120).catch(() => null), audio?.computePacketStats(200).catch(() => null)]);
    const info = {
      kind: video ? 'video' : 'audio', duration, from,
      audio: audio ? await audio.getCodec() : null, audioRate: Math.round(as?.averageBitrate || 0), channels: audio ? await audio.getNumberOfChannels() : 0, sampleRate: audio ? await audio.getSampleRate() : 0,
      // (a sound codec this browser has no reader for can still be copied)
      audioOpens: audio ? await audio.canDecode().catch(() => false) : false,
    };
    if (!video) return info;
    Object.assign(info, {
      video: await video.getCodec(), width: await video.getDisplayWidth(), height: await video.getDisplayHeight(), fps: Math.round((vs?.averagePacketRate || 30) * 100) / 100,
      hdr: await video.hasHighDynamicRange().catch(() => false), videoOpens: await video.canDecode().catch(() => false),
    });
    // (the first seconds say little about a long video's data rate: the file's own size does)
    info.videoRate = Math.max(0, Math.round((file.size * 8) / Math.max(0.1, duration) - info.audioRate));
    if (info.videoOpens) {
      const k = Math.min(1, 272 / Math.max(info.width, info.height));
      const shot = await new CanvasSink(video, { width: Math.max(2, Math.round(info.width * k)), height: Math.max(2, Math.round(info.height * k)), fit: 'fill' }).getCanvas(from + Math.min(1, duration * 0.1)).catch(() => null);
      if (shot) info.thumb = thumbOf(shot.canvas, shot.canvas.width, shot.canvas.height);
    }
    return info;
  } finally {
    input.dispose?.();
  }
}

// ---- making ---

/** opts: { info, settings, trim: { start, end } | null, signal, onProgress(0..1) }. Resolves to a Blob. */
export async function convert(file, opts) {
  const f = formatOf(opts.settings.format);
  if (opts.signal?.aborted) throw stopped();
  if (f.kind === 'image') return picture(file, f, opts);
  if (f.kind === 'gif') return gif(file, opts);
  const { info, settings: s } = opts;
  if (f.kind === 'video' && s.quality === 'size') {
    // some encoders overshoot: once more with what that taught
    const most = s.targetMb * 1e6;
    const first = await media(file, f, { ...opts, onProgress: (p) => opts.onProgress?.(p) });
    if (first.size <= most) return first;
    const again = { ...s, targetMb: s.targetMb * (most / first.size) * 0.95 };
    const second = await media(file, f, { ...opts, settings: again });
    if (second.size <= most) return second;
    throw new Error(`This is too long to fit ${s.targetMb} MB. Cut out a part, or allow a larger file.`);
  }
  if (f.kind === 'audio' && !info.audio) throw new Error('This video has no sound.');
  return media(file, f, opts);
}

async function media(file, f, { info, settings: s, trim, signal, onProgress }) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const wantsPicture = f.kind === 'video', wantsSound = !!info.audio && (f.kind === 'audio' || s.sound);
  const copyPicture = wantsPicture && copiesPicture(info, s, trim), copySound = wantsSound && copiesSound(info, s, trim);
  let temp = null;
  try {
    const track = wantsPicture ? await openVideoTrack(input) : null; // (names its colours, and readies ProRes)
    if (wantsPicture && !copyPicture && !info.videoOpens) throw new Error('This device can’t open the picture in this file. Try it in Chrome or Edge on a computer.');
    if (wantsSound && !copySound && !info.audioOpens) throw new Error('This browser can’t open the sound in this file.');

    const audio = wantsSound ? { codec: f.audio.includes(info.audio) ? info.audio : f.audio[0] } : { discard: true };
    if (wantsSound && !copySound) {
      // (the usual one of this format, unless a format takes just one)
      audio.codec = f.audio[0];
      audio.forceTranscode = true;
      if (!f.lossless) audio.bitrate = soundRate(info, s) * 1000;
      if (s.channels || info.channels > 2) audio.numberOfChannels = s.channels || 2;
      // Opus knows 48 kHz only; MP3 at most that
      const rate = f.audio[0] === 'opus' ? 48000 : s.sampleRate || (info.sampleRate > 48000 && !f.lossless ? 48000 : 0);
      if (rate) audio.sampleRate = rate;
    }
    if (wantsSound && !copySound) {
      await needSoundEncoder(audio.codec, { numberOfChannels: audio.numberOfChannels || info.channels, sampleRate: audio.sampleRate || info.sampleRate, ...(audio.bitrate ? { bitrate: audio.bitrate } : {}) });
    }

    let video = { discard: true };
    if (wantsPicture) {
      const codec = videoCodec(info, s);
      const rate = pictureRate(info, s, trim);
      video = { codec };
      if (!copyPicture) {
        if (!(await canEncodeVideo(codec, { width: rate.width, height: rate.height, bitrate: rate.bitrate }).catch(() => false))) {
          throw new Error(codec === 'avc' ? 'This device can’t make a video of this size. Choose a smaller size.' : 'This device can’t make this codec. Choose H.264, or a smaller size.');
        }
        const size = outSize(info, s);
        Object.assign(video, { bitrate: rate.bitrate, forceTranscode: true, keyFrameInterval: 2, allowTransformationMetadata: false, ...(s.rotate ? { rotate: s.rotate } : {}), ...(s.flip ? { flip: true } : {}) });
        if (rate.width !== size.width || size.changed || info.width % 2 || info.height % 2) Object.assign(video, { width: rate.width, height: rate.height, fit: s.shape === 'keep' ? 'fill' : s.fit });
        const fps = outFps(info, s);
        if (fps) video.frameRate = fps;
        // Drawn first, so the encoder gets ordinary colours: HDR in an 8-bit file looks grey, and encoders
        // mix up the full range many phones film in (the picture comes out lighter or darker)
        let ctx = null;
        video.process = (sample) => {
          if (!info.hdr && !sample.colorSpace?.fullRange) return sample;
          const w = sample.displayWidth, h = sample.displayHeight;
          if (!ctx || ctx.canvas.width !== w || ctx.canvas.height !== h) ctx = new OffscreenCanvas(w, h).getContext('2d', { alpha: false });
          sample.draw(ctx, 0, 0, w, h);
          return new VideoSample(ctx.canvas, { timestamp: sample.timestamp, duration: sample.duration });
        };
      }
    }

    // a large result is written to the browser's private storage, so it needn't fit in memory
    const guess = copyPicture || !wantsPicture ? file.size : (pictureRate(info, s, trim).bitrate * lengthOf(info, trim)) / 8;
    if (guess > 150e6) temp = await import('@/features/studio/media').then((m) => m.tempFile(f.ext, f.mime));
    const target = temp?.target || new BufferTarget();
    const output = new Output({ format: OUTPUTS[f.id]({ fastStart: temp ? false : 'in-memory' }), target });
    const conversion = await Conversion.init({
      input, output, tracks: 'primary', video, audio, showWarnings: false,
      ...(trim ? { trim: { start: info.from + trim.start, end: info.from + trim.end } } : {}),
      tags: (t) => (s.strip ? {} : { title: t.title, artist: t.artist, album: t.album, albumArtist: t.albumArtist, genre: t.genre, date: t.date, trackNumber: t.trackNumber, images: t.images, comment: t.comment }),
    });
    const has = (type) => conversion.utilizedTracks.some((t) => t.type === type);
    if (!conversion.isValid || (track && !has('video')) || (wantsSound && !has('audio'))) throw new Error('This device can’t make that kind of file from this one. Try another format.');
    conversion.onProgress = (p) => onProgress?.(p);
    const stop = () => conversion.cancel().catch(() => {});
    signal?.addEventListener('abort', stop, { once: true });
    try {
      if (signal?.aborted) throw stopped();
      await conversion.execute();
    } finally {
      signal?.removeEventListener('abort', stop);
    }
    if (signal?.aborted) throw stopped();
    if (!temp) return new Blob([target.buffer], { type: f.mime });
    const blob = await temp.blob();
    kept.set(blob, temp);
    temp = null; // (removed by forget(), once it is saved or taken off the list)
    return blob;
  } catch (e) {
    throw signal?.aborted ? stopped() : e;
  } finally {
    input.dispose?.();
    await temp?.remove();
  }
}

const kept = new Map(); // result -> its file in the browser's private storage
/** A result is no longer needed: free the room it took. */
export function forget(blob) {
  const temp = kept.get(blob);
  kept.delete(blob);
  return temp?.remove();
}

export const MAX_GIF = 60; // seconds

async function gif(file, { info, settings: s, trim, signal, onProgress }) {
  const seconds = lengthOf(info, trim), from = info.from + (trim?.start || 0);
  if (seconds > MAX_GIF) throw new Error(`A GIF can be ${MAX_GIF} seconds long. Cut out a part first.`);
  if (!info.videoOpens) throw new Error('This device can’t open the picture in this file.');
  const { GifEncoder } = await import('@/features/studio/engine/gif');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await openVideoTrack(input);
    // (GIFs grow fast: the short side is chosen on its own)
    const { width, height } = outSize(info, { ...s, side: s.gifSide });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const turned = s.rotate % 180 !== 0;
    const full = { w: turned ? info.height : info.width, h: turned ? info.width : info.height };
    const k = s.shape === 'keep' ? null : Math[s.fit === 'cover' ? 'max' : 'min'](width / full.w, height / full.h);
    const dw = k ? full.w * k : width, dh = k ? full.h * k : height;
    const first = Math.max(from, await track.getFirstTimestamp().catch(() => 0));
    const n = Math.max(1, Math.round(seconds * s.gifFps));
    const enc = new GifEncoder(width, height, s.gifFps);
    const sink = new CanvasSink(track, { width: turned ? Math.round(dh) : Math.round(dw), height: turned ? Math.round(dw) : Math.round(dh), fit: 'fill', poolSize: 2 });
    let i = 0;
    for await (const shot of sink.canvasesAtTimestamps(Array.from({ length: n }, (_, j) => Math.max(first, from + j / s.gifFps)))) {
      if (signal?.aborted) throw stopped();
      if (shot) {
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, width, height);
        ctx.save();
        ctx.translate(width / 2, height / 2);
        if (s.flip) ctx.scale(-1, 1);
        ctx.rotate((s.rotate * Math.PI) / 180);
        ctx.drawImage(shot.canvas, -shot.canvas.width / 2, -shot.canvas.height / 2);
        ctx.restore();
      }
      enc.addFrame(ctx);
      onProgress?.(++i / n);
      if (i % 3 === 0) await new Promise((r) => setTimeout(r)); // (the page stays alive)
    }
    return enc.finish();
  } finally {
    input.dispose?.();
  }
}

async function picture(file, f, { settings: s }) {
  const { decodeAnyImage } = await import('@/features/studio/heic');
  const bmp = await decodeAnyImage(file);
  const k = s.longSide ? Math.min(1, s.longSide / Math.max(bmp.width, bmp.height)) : 1;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const ctx = c.getContext('2d');
  if (f.id === 'jpg') {
    // JPG has no see-through parts: white, as paper
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  const blob = await new Promise((r) => c.toBlob(r, f.mime, s.imageQuality));
  // (a browser without that encoder hands back a PNG under another name)
  if (!blob || blob.type !== f.mime) throw new Error(`This browser can’t make ${f.name} pictures, or this one is too large.`);
  return blob;
}
