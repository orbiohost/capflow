/*
 * Export: renders the timeline frame by frame with the same compositor as the preview, and
 * encodes in the browser (WebCodecs through mediabunny). Runs alongside editing: it works on
 * a snapshot of the project and its own WebGL context.
 */
import { EncodedPacket, EncodedVideoPacketSource,
  AudioBufferSource, BufferTarget, CanvasSource, MovOutputFormat, Mp3OutputFormat, Mp4OutputFormat, Output, WebMOutputFormat,
  canEncodeAudio, canEncodeVideo,
} from 'mediabunny';
import { projectDuration } from '../model';
import { ensureAssets, registerFonts } from './assets';
import { audibleClips, encodeWav, renderMix } from './audio';
import { Compositor } from './compositor';
import { ExportFrames } from './frames';
import { exrFrame, exrLayers } from './exrOut';
import { GifEncoder } from './gif';
import { createFx } from './gl';
import { createGfxEngine, effectDefsOf } from './gfx/engine';
import { loadSounds } from './soundFrame';
import { GFX_BY_TYPE } from './gfx/effects';
import { ensureModels, load3D, load3DGpu, needs3D } from './three/scene3d';
import { needWebGPU, whenGpuReady } from './gpu/device';
import { webgpuOnlyEffects } from './gpu/needs';
import { tempFile } from '../media';
import { clearActivity, markActivity, perfSettings, videoEngines } from './perf';
import { prepareTransitions } from './gpuTransitions';
import { loadFaceLandmarker, loadSegmenter, loadSubjectModels, segmentFrame } from './ai';
import { download, isApp, saveFile } from '../../platform';

export const EXPORT_FORMATS = [
  { id: 'mp4', label: 'MP4 (H.264)', kind: 'video', ext: 'mp4' },
  { id: 'webm', label: 'WebM (VP9)', kind: 'video', ext: 'webm', alpha: true },
  { id: 'mov', label: 'MOV (H.264)', kind: 'video', ext: 'mov' },
  { id: 'prores4444', label: 'MOV (ProRes 4444)', kind: 'video', ext: 'mov', prores: 'ap4h', alpha: true },
  { id: 'prores422', label: 'MOV (ProRes 422 HQ)', kind: 'video', ext: 'mov', prores: 'apch' },
  { id: 'gif', label: 'GIF', kind: 'gif', ext: 'gif', alpha: true },
  { id: 'mp3', label: 'MP3 (audio only)', kind: 'audio', ext: 'mp3' },
  { id: 'wav', label: 'WAV (audio only)', kind: 'audio', ext: 'wav' },
];

export const PLATFORM_PRESETS = [
  { id: 'youtube', name: 'YouTube 1080p', aspect: '16:9', height: 1080, fps: 30, bitrate: 12, format: 'mp4' },
  { id: 'youtube4k', name: 'YouTube 4K', aspect: '16:9', height: 2160, fps: 30, bitrate: 40, format: 'mp4' },
  { id: 'reels', name: 'Instagram Reels', aspect: '9:16', height: 1920, fps: 30, bitrate: 10, format: 'mp4' },
  { id: 'tiktok', name: 'TikTok', aspect: '9:16', height: 1920, fps: 30, bitrate: 10, format: 'mp4' },
  { id: 'shorts', name: 'YouTube Shorts', aspect: '9:16', height: 1920, fps: 60, bitrate: 14, format: 'mp4' },
  { id: 'facebook', name: 'Facebook feed', aspect: '1:1', height: 1080, fps: 30, bitrate: 8, format: 'mp4' },
  { id: 'instagram', name: 'Instagram post', aspect: '4:5', height: 1350, fps: 30, bitrate: 8, format: 'mp4' },
  // keep the project's own shape: an archive-grade master (very high bitrate MOV) and a light GIF
  { id: 'master', name: 'High quality master', aspect: null, height: null, fps: null, bitrate: 'master', format: 'mov' },
  { id: 'gif', name: 'GIF (480p)', aspect: null, height: 480, fps: 15, bitrate: null, format: 'gif' },
];

export const QUALITY_PRESETS = { small: 0.25, low: 0.5, medium: 1, high: 1.6, max: 2.5 };

// codecs per container. Newer codecs give the same picture in a smaller file, but older
// phones and some editors can't play them, so H.264 / VP9 stay the default.
export const VIDEO_CODECS = {
  mp4: [['avc', 'H.264'], ['hevc', 'HEVC'], ['av1', 'AV1']],
  mov: [['avc', 'H.264'], ['hevc', 'HEVC']],
  webm: [['vp9', 'VP9'], ['av1', 'AV1'], ['vp8', 'VP8']],
};
// rough bitrate a codec needs for the same look as H.264
export const CODEC_EFFICIENCY = { avc: 1, vp8: 1.1, vp9: 0.7, hevc: 0.6, av1: 0.5 };
export const AUDIO_RATES = [64, 128, 192, 320];

/** Recommended bitrate (Mbps) for a frame size and rate. */
export function suggestedBitrate(width, height, fps) {
  return Math.round(((width * height * fps) / (1920 * 1080 * 30)) * 10 * 10) / 10;
}

/** About what ProRes takes (Mbps): it is set by the size and rate, not chosen. */
export const proresBitrate = (codec, width, height, fps) => Math.round(((width * height * fps) / (1920 * 1080 * 30)) * (codec === 'ap4h' ? 330 : 220));

/** Video bitrate (Mbps) that lands the whole file near `mb` megabytes. */
export function bitrateForSize(mb, seconds, audioKbps = 0) {
  if (!(seconds > 0)) return 0;
  // ~3% goes to the container
  const total = (mb * 8 * 0.97) / seconds;
  return Math.max(0.05, Math.round((total - audioKbps / 1000) * 100) / 100);
}

/** Bits per pixel per frame: under ~0.03 H.264 starts to look blocky. */
export const bitsPerPixel = (mbps, width, height, fps) => (mbps * 1e6) / (width * height * fps);

function sliceBuffer(buffer, start, length) {
  const len = Math.max(1, Math.min(length, buffer.length - start));
  const out = new AudioBuffer({ length: len, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
  for (let c = 0; c < buffer.numberOfChannels; c++) out.copyToChannel(buffer.getChannelData(c).subarray(start, start + len), c);
  return out;
}

class Cancelled extends Error {
  constructor() {
    super('Export cancelled');
    this.cancelled = true;
  }
}

export function lutResolver(doc) {
  return (id) => doc.luts?.find((l) => l.id === id) || null;
}

const isMorph = (tr) => !!tr?.type && tr.type.startsWith('morph') && tr.type !== 'morph';
const usesMorph = (clips) => clips.some((c) => isMorph(c.transitionIn) || isMorph(c.transitionOut) || (c.nested && usesMorph(c.nested.clips)));
const isSubjectCut = (tr) => !!tr?.type && tr.type.startsWith('cutout');
const usesSubjectCut = (clips) => clips.some((c) => isSubjectCut(c.transitionIn) || isSubjectCut(c.transitionOut) || (c.nested && usesSubjectCut(c.nested.clips)));
// every media file of the project, when an effect draws a layer's sound (Audio Spectrum)
const soundFx = (clips) => clips.some((c) => c.gfx?.some((e) => GFX_BY_TYPE[e.type]?.sound) || (c.nested && soundFx(c.nested.clips)));
const mediaIdsOf = (clips, out = []) => {
  for (const c of clips) {
    if (c.mediaId) out.push(c.mediaId);
    if (c.nested) mediaIdsOf(c.nested.clips, out);
  }
  return out;
};
const usesCutout = (clips) => clips.some((c) => c.cutout || (c.nested && usesCutout(c.nested.clips)));

/** Fonts, images and AI models a render needs, loaded before the first frame. */
export async function prepare(doc) {
  // effects only WebGPU draws: get the device (any adapter) before frame one
  if (webgpuOnlyEffects(doc).length) {
    needWebGPU(true);
    await whenGpuReady();
  }
  await registerFonts(doc.fonts);
  await ensureAssets(doc);
  await document.fonts.ready;
  if (usesCutout(doc.clips)) await loadSegmenter();
  if (soundFx(doc.clips)) await loadSounds(mediaIdsOf(doc.clips));
  // morph transitions use the face mesh when both shots show a face: load it before frame one
  if (usesMorph(doc.clips)) await loadFaceLandmarker().catch(() => {});
  // GPU transitions: every shader before frame one
  await prepareTransitions(doc);
  // cutout transitions find the subject with on-device models: load them before frame one
  if (usesSubjectCut(doc.clips)) await loadSubjectModels().catch(() => {});
  // 3D layers: Three.js and every model file before frame one
  if (needs3D(doc.clips)) {
    await load3D();
    // the WebGPU 3D renderer, when the effects run on WebGPU: frame one draws on the same one
    await load3DGpu();
    await ensureModels(doc.clips);
  }
}

export const EXR_TYPE = 'image/x-exr';
/** Render a single frame at time t as a PNG / JPEG blob, or as an EXR with every layer in it. */
export async function exportFrame(docIn, t, opts) {
  const { width, height, type = 'image/png', quality = 0.92 } = opts;
  const doc = structuredClone(docIn);
  await prepare(doc);
  const frames = new ExportFrames();
  await frames.init(doc, [t], Math.max(width, height));
  await frames.prepare(0);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  // the WebGPU grade built first, so every frame is graded on the same engine
  const fx = createFx();
  await fx?.prepare?.();
  const comp = new Compositor({ fx, frames, segment: (c, s) => segmentFrame(s, t * 1000), luts: lutResolver(doc) });
  const draw = (d, more) => comp.renderWhole(canvas.getContext('2d'), d, t, width, height, { watermark: opts.watermark || null, ...more });
  try {
    if (type === EXR_TYPE) return await exrFrame(canvas, doc, exrLayers(doc, t, t), (d, more) => draw(d, { transparent: true, ...more }));
    await draw(doc);
  } finally {
    frames.destroy();
    comp.dispose();
  }
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * opts: { format, width, height, fps, bitrateMbps, from, to,
 *         background: 'project' | 'transparent' | 'green', captionsOnly, videoCodec, audioKbps, keyFrameInterval }
 * Transparent needs WebM (VP9 / VP8 with alpha) or GIF.
 * onProgress(fraction, label). signal: AbortSignal. Resolves to a Blob.
 */
export async function exportProject(docIn, opts, onProgress, signal) {
  const doc = structuredClone(docIn);
  const from = Math.max(0, opts.from ?? 0);
  const to = Math.min(projectDuration(doc), opts.to ?? projectDuration(doc));
  if (!(to > from)) throw new Error('Nothing to export: the timeline (or the selected range) is empty');
  const check = () => {
    if (signal?.aborted) throw new Cancelled();
  };
  const fmt = EXPORT_FORMATS.find((f) => f.id === opts.format) || EXPORT_FORMATS[0];
  onProgress?.(0, 'Preparing');

  if (fmt.kind === 'audio') {
    onProgress?.(0.1, 'Mixing audio');
    const mix = await renderMix(doc, from, to);
    check();
    if (fmt.id === 'wav') return encodeWav(mix);
    if (!(await canEncodeAudio('mp3'))) {
      throw new Error('This browser has no MP3 encoder. Export WAV instead (or MP4 for compressed audio).');
    }
    const output = new Output({ format: new Mp3OutputFormat(), target: new BufferTarget() });
    const src = new AudioBufferSource({ codec: 'mp3', bitrate: (opts.audioKbps || 192) * 1000 });
    output.addAudioTrack(src);
    await output.start();
    const chunk = mix.sampleRate;
    for (let i = 0; i < mix.length; i += chunk) {
      check();
      await src.add(sliceBuffer(mix, i, chunk));
      onProgress?.(0.1 + 0.9 * (i / mix.length), 'Encoding');
    }
    await output.finalize();
    return new Blob([output.target.buffer], { type: 'audio/mpeg' });
  }

  const { width, height } = opts;
  const fps = opts.fps || doc.settings.fps || 30;
  // for compositing in another editor: the whole edit or only the captions, over a see-through
  // or green background. Transparent keeps every pixel no clip covers (and AI cut-outs) clear.
  const captionsOnly = !!opts.captionsOnly;
  const alpha = opts.background === 'transparent';
  if (alpha && !fmt.alpha) throw new Error('Transparent video needs ProRes 4444, WebM or GIF: the other formats have no alpha channel');
  const renderOpts = {
    watermark: opts.watermark || null,
    captionsOnly,
    transparent: alpha,
    background: opts.background === 'green' ? '#00FF00' : undefined,
  };
  const count = Math.max(1, Math.round((to - from) * fps));
  const frameTimes = Array.from({ length: count }, (_, i) => from + i / fps);

  await prepare(doc);
  check();
  const frames = new ExportFrames();
  await frames.init(doc, frameTimes, Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: fmt.kind === 'gif' || !!fmt.prores });
  const gfx = createGfxEngine();
  // WebGPU shaders built before the first frame, so the whole export draws on one engine
  await gfx()?.prepare(effectDefsOf(doc, GFX_BY_TYPE), doc.settings?.bitDepth || 8);
  check();
  // the WebGPU grade built first, so every frame is graded on the same engine
  const fx = createFx();
  await fx?.prepare?.();
  const comp = new Compositor({ fx, frames, segment: (c, s, t) => segmentFrame(s, t * 1000, true), luts: lutResolver(doc), gfx });

  try {
    if (fmt.kind === 'gif') {
      const gif = new GifEncoder(width, height, fps, alpha);
      for (let i = 0; i < count; i++) {
        check();
        await frames.prepare(i);
        await comp.renderWhole(ctx, doc, frameTimes[i], width, height, renderOpts);
        gif.addFrame(ctx);
        onProgress?.((i + 1) / count, `Frame ${i + 1} / ${count}`);
        if (i % 4 === 0) await yieldTask();
      }
      return gif.finish();
    }

    if (fmt.prores) return await exportProRes({ doc, opts, fmt, from, to, fps, count, frameTimes, width, height, alpha, captionsOnly, frames, comp, ctx, renderOpts, onProgress, check });

    const isWebm = fmt.id === 'webm';
    const format = isWebm ? new WebMOutputFormat() : fmt.id === 'mov' ? new MovOutputFormat({ fastStart: 'in-memory' }) : new Mp4OutputFormat({ fastStart: 'in-memory' });
    // alpha is stored as side data, which the WebM muxer writes for VP9 / VP8
    const defaults = alpha ? ['vp9', 'vp8'] : isWebm ? ['vp9', 'vp8', 'av1'] : ['avc', 'hevc', 'vp9', 'av1'];
    const candidates = [...new Set([opts.videoCodec, ...defaults].filter((c) => c && (!alpha || c === 'vp9' || c === 'vp8')))];
    let videoCodec = null;
    for (const c of candidates) {
      if (await canEncodeVideo(c, { width, height })) {
        videoCodec = c;
        break;
      }
    }
    if (!videoCodec) throw new Error(`This browser cannot encode ${fmt.label} at ${width}x${height}. Try a lower resolution or another format.`);
    const output = new Output({ format, target: new BufferTarget() });
    const bitrate = Math.round((opts.bitrateMbps || suggestedBitrate(width, height, fps)) * 1e6);
    // the GPU's encoder (NVENC, AMD VCN, Intel Quick Sync, Apple VideoToolbox, MediaCodec) when the
    // browser confirms it takes this codec and size; otherwise the browser's own choice
    const hw = !alpha && perfSettings().hwVideo && (await canEncodeVideo(videoCodec, { width, height, bitrate, hardwareAcceleration: 'prefer-hardware' }).catch(() => false));
    // fewer keyframes = smaller file, at the cost of slower seeking in players
    const video = new CanvasSource(canvas, {
      codec: videoCodec, bitrate, bitrateMode: 'variable', keyFrameInterval: opts.keyFrameInterval || 2,
      ...(hw ? { hardwareAcceleration: 'prefer-hardware' } : {}), ...(alpha ? { alpha: 'keep' } : {}),
    });
    output.addVideoTrack(video, { frameRate: fps });

    let mix = null;
    let audio = null;
    if (!captionsOnly && audibleClips(doc).length) {
      onProgress?.(0.01, 'Mixing audio');
      mix = await renderMix(doc, from, to);
      check();
      // Chrome on Linux has no AAC encoder: Opus in an MP4 plays in current browsers, silence never helps
      const audioCodecs = isWebm ? ['opus'] : fmt.id === 'mp4' ? ['aac', 'opus'] : ['aac'];
      let audioCodec = null;
      for (const c of audioCodecs) if (!audioCodec && (await canEncodeAudio(c))) audioCodec = c;
      if (audioCodec) {
        audio = new AudioBufferSource({ codec: audioCodec, bitrate: (opts.audioKbps || 192) * 1000 });
        output.addAudioTrack(audio);
      }
    }
    await output.start();
    const encoderLabel = `Export · ${hw ? `${videoEngines()[1]} (hardware)` : `${videoCodec.toUpperCase()} encoder`}`;

    let audioPos = 0;
    const audioChunk = mix ? mix.sampleRate : 0;
    for (let i = 0; i < count; i++) {
      check();
      await frames.prepare(i);
      await comp.renderWhole(ctx, doc, frameTimes[i], width, height, renderOpts);
      await video.add(i / fps, 1 / fps);
      if (i % 15 === 0) markActivity('export', encoderLabel, 3000);
      // keep audio about a second ahead of the video
      while (audio && audioPos < mix.length && audioPos / mix.sampleRate <= (i + 1) / fps + 1) {
        await audio.add(sliceBuffer(mix, audioPos, audioChunk));
        audioPos += audioChunk;
      }
      onProgress?.((i + 1) / count, `Frame ${i + 1} / ${count}`);
    }
    while (audio && audioPos < mix.length) {
      await audio.add(sliceBuffer(mix, audioPos, audioChunk));
      audioPos += audioChunk;
    }
    onProgress?.(1, 'Finishing');
    await output.finalize();
    const mime = isWebm ? 'video/webm' : fmt.id === 'mov' ? 'video/quicktime' : 'video/mp4';
    return new Blob([output.target.buffer], { type: mime });
  } finally {
    clearActivity('export');
    frames.destroy();
    comp.dispose();
    gfx.dispose();
  }
}

/** ProRes in a MOV with uncompressed sound. The files are large, so they are written to disk as they grow. */
async function exportProRes({ doc, fmt, from, to, fps, count, frameTimes, width, height, alpha, captionsOnly, frames, comp, ctx, renderOpts, onProgress, check }) {
  const { ProResEncoder } = await import('./prores');
  const temp = await tempFile('mov', 'video/quicktime');
  const target = temp?.target || new BufferTarget();
  const output = new Output({ format: new MovOutputFormat({ fastStart: false }), target });
  const encoder = new ProResEncoder(width, height, { codec: fmt.prores, alpha });
  try {
    const video = new EncodedVideoPacketSource('prores');
    output.addVideoTrack(video, { frameRate: fps });
    let mix = null, audio = null;
    if (!captionsOnly && audibleClips(doc).length) {
      onProgress?.(0.01, 'Mixing audio');
      mix = await renderMix(doc, from, to);
      check();
      audio = new AudioBufferSource({ codec: 'pcm-s24' });
      output.addAudioTrack(audio);
    }
    await output.start();
    let meta = { decoderConfig: { codec: fmt.prores, codedWidth: width, codedHeight: height, colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false } } };
    let audioPos = 0;
    const second = mix ? mix.sampleRate : 0;
    for (let i = 0; i < count; i++) {
      check();
      await frames.prepare(i);
      await comp.renderWhole(ctx, doc, frameTimes[i], width, height, renderOpts);
      const data = await encoder.encode(ctx.getImageData(0, 0, width, height));
      await video.add(new EncodedPacket(data, 'key', i / fps, 1 / fps), meta);
      meta = undefined;
      while (audio && audioPos < mix.length && audioPos / second <= (i + 1) / fps + 1) {
        await audio.add(sliceBuffer(mix, audioPos, second));
        audioPos += second;
      }
      onProgress?.((i + 1) / count, `Frame ${i + 1} / ${count}`);
    }
    while (audio && audioPos < mix.length) {
      await audio.add(sliceBuffer(mix, audioPos, second));
      audioPos += second;
    }
    onProgress?.(1, 'Finishing');
    await output.finalize();
    return temp ? await temp.blob() : new Blob([target.buffer], { type: 'video/quicktime' });
  } catch (e) {
    if (output.state === 'started') await output.cancel().catch(() => {});
    await temp?.remove();
    throw e;
  } finally {
    encoder.close();
  }
}

/**
 * Let the page breathe between frames. Not setTimeout: in a hidden tab (or a phone with the
 * screen off) timers are slowed to once a second or less, which would stall the export.
 */
function yieldTask() {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => resolve();
    ch.port2.postMessage(0);
  });
}

/**
 * Hand a finished file to the user: a download in the browser; in the apps a save (the Windows
 * app asks where, the Android app puts videos and pictures in the Gallery). Resolves
 * { name, path? }, or null when the user cancels the save dialog.
 */
export async function downloadBlob(blob, name) {
  if (!isApp()) {
    download(blob, name);
    return { name };
  }
  const ext = /\.[^.]+$/.exec(name)?.[0] || '';
  return saveFile(blob, name, { types: ext ? [{ description: `${ext.slice(1).toUpperCase()} file`, mime: blob.type || 'application/octet-stream', ext }] : [] });
}
