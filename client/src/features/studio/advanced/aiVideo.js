/*
 * A clip's footage made anew by an AI model, once, as a video of the project (so playing and
 * exporting cost nothing extra):
 *   Depth map  white is near, black is far: a hidden layer the depth effects read
 *   Upscale    2x or 4x as many pixels, with the detail put back; the layer shows the new video
 * The new video covers just the part of the source the layer uses.
 */
import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, getFirstEncodableVideoCodec } from 'mediabunny';
import { useStudio } from '../store';
import { sourceTimeAt, uid } from '../model';
import { getBlob, importFile, tempFile } from '../media';
import { depthOf, depthRange, loadModel, upscaleInto } from '../engine/nn';
import { makeEffect } from '../engine/gfx/effects';
import { commitComp, compAt, layerOrder, placeOnTop, restack } from './comp';
import { done, fail, work } from './job';

const S = useStudio.getState;

function partUsed(clip, media) {
  let a = Infinity, b = -Infinity;
  const n = Math.max(1, Math.ceil(clip.duration * 30));
  for (let i = 0; i <= n; i++) {
    const s = sourceTimeAt(clip, Math.min(clip.duration, (i / n) * clip.duration));
    (a = Math.min(a, s)), (b = Math.max(b, s));
  }
  const frame = 1 / (media?.fps || 30);
  return [Math.max(0, a - frame), Math.min(media?.duration || Infinity, b + 2 * frame)];
}

/** The same clip on a video that starts `from` seconds into its old source. */
function retimed(c, mediaId, from) {
  c.mediaId = mediaId;
  c.in = Math.max(0, c.in - from);
  if (c.keyframes?.remap) c.keyframes.remap = c.keyframes.remap.map((k) => ({ ...k, v: Math.max(0, k.v - from) }));
  delete c.roto; // its mattes belong to the old source's frames
  return c;
}

/** Re-encode the source from..to through frame(sample, ctx): what it draws is the new picture. */
async function remake(media, [from, to], { width, height, bits, audio, frame, onProgress, signal, name }) {
  const blob = await getBlob(media.id);
  if (!blob) throw new Error('This video is not on this device yet');
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  const temp = await tempFile().catch(() => null);
  const canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d', { alpha: false });
  try {
    const codec = await getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width, height, bitrate: bits });
    if (!codec) throw new Error(`This browser can't save a video of ${width}×${height}`);
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: temp ? false : 'in-memory' }), target: temp ? temp.target : new BufferTarget() });
    const conversion = await Conversion.init({
      input, output, trim: { start: from, ...(Number.isFinite(to) ? { end: to } : {}) },
      video: {
        codec, bitrate: bits, forceTranscode: true, processedWidth: width, processedHeight: height,
        process: async (sample) => {
          if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
          await frame(sample, ctx);
          return canvas;
        },
      },
      audio: audio ? {} : { discard: true },
      showWarnings: false,
    });
    if (!conversion.isValid) throw new Error('This video cannot be converted in the browser');
    conversion.onProgress = onProgress;
    const stop = () => conversion.cancel().catch(() => {});
    signal?.addEventListener('abort', stop, { once: true });
    try {
      await conversion.execute();
    } finally {
      signal?.removeEventListener('abort', stop);
    }
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const made = temp ? await temp.blob() : new Blob([output.target.buffer], { type: 'video/mp4' });
    return await importFile(new File([made], name, { type: 'video/mp4' }));
  } finally {
    input.dispose?.();
    await temp?.remove?.().catch?.(() => {});
  }
}

function find(clipId, job) {
  const comp = compAt(S().doc, job?.path ?? S().compPath);
  const clip = comp.clips.find((c) => c.id === clipId);
  return { comp, clip, media: clip && S().doc.media.find((m) => m.id === clip.mediaId) };
}

export const DEPTH_USES = [['depthBlur', 'Blur by depth (focus)'], ['depthFog', 'Fog in the distance'], ['depthLight', 'Relight with a lamp'], [null, 'Only the map (for any effect that reads a layer)']];

/** The layer's depth map (made when it has none), and the effect that uses it. */
export async function depthMap(clipId, effect = null, job = null) {
  const { comp, clip, media } = find(clipId, job);
  if (clip?.kind !== 'video' || !media) return fail(job, 'Select a video layer to work out its depth');
  const apply = (cd, mapId) => {
    const c = cd.clips.find((x) => x.id === clipId);
    if (!c || !effect) return;
    const e = makeEffect(effect);
    e.params.mapLayer = mapId;
    c.gfx = [...(c.gfx || []), e];
  };
  const have = comp.clips.find((c) => c.depthOf === clipId);
  if (have) {
    commitComp(comp.path, (cd) => apply(cd, have.id));
    return done(job, effect ? 'Effect added: it reads the depth map this layer has' : 'This layer has a depth map already', { ids: [have.id] });
  }
  return work('Depth map', job, async (progress, signal) => {
    progress(0, 'Loading the AI model (once, about 50 MB)');
    const model = await loadModel('depth', (p) => progress(p * 0.15, 'Loading the AI model (once, about 50 MB)'), signal);
    const part = partUsed(clip, media), aspect = media.width / media.height;
    const k = Math.min(1, 960 / Math.max(media.width, media.height)), even = (v) => Math.max(2, Math.round((v * k) / 2) * 2);
    const width = even(media.width), height = even(media.height);
    let range = null, small = null;
    const entry = await remake(media, part, {
      width, height, bits: Math.max(1_500_000, width * height * 6), audio: false, signal, name: `${clip.name || 'Clip'} – depth.mp4`,
      onProgress: (p) => progress(0.15 + p * 0.8, 'Working out how far everything is'),
      frame: async (sample, ctx) => {
        const { w, h, d } = await depthOf(model, (x, a, b) => sample.draw(x, 0, 0, a, b), aspect);
        // each picture has a scale of its own: let it drift slowly, so the map doesn't flicker
        const now = depthRange(d);
        const jump = range && Math.abs(now[1] - range[1]) > (range[1] - range[0]) * 0.5;
        range = range && !jump ? [range[0] * 0.9 + now[0] * 0.1, range[1] * 0.9 + now[1] * 0.1] : now;
        small ||= new OffscreenCanvas(w, h);
        const img = new ImageData(w, h), s = 255 / Math.max(1e-6, range[1] - range[0]);
        for (let i = 0; i < d.length; i++) {
          const v = (d[i] - range[0]) * s;
          img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
          img.data[i * 4 + 3] = 255;
        }
        small.getContext('2d').putImageData(img, 0, 0);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(small, 0, 0, ctx.canvas.width, ctx.canvas.height);
      },
    });
    progress(0.98, 'Adding the map');
    const made = commitComp(comp.path, (cd, c, d) => {
      const src = cd.clips.find((x) => x.id === clipId);
      if (!src) return null;
      d.media.push(entry);
      const map = retimed(structuredClone(src), entry.id, part[0]);
      Object.assign(map, { id: uid('c_'), name: `${src.name || 'Clip'} depth`, depthOf: clipId, hidden: true, gfx: [], effects: Array.isArray(src.effects) ? [] : src.effects, masks: [], matte: null, blend: 'normal', groupId: null, transitionIn: null, transitionOut: null });
      map.audio = { ...map.audio, volume: 0 };
      map.keyframes = Object.fromEntries(Object.entries(map.keyframes || {}).filter(([key]) => !/^(gfx|mask)\./.test(key) && key !== 'opacity'));
      map.transform = { ...map.transform, opacity: 1 };
      placeOnTop(cd, map);
      const order = layerOrder(cd).filter((id) => id !== map.id);
      order.splice(order.indexOf(src.id) + 1, 0, map.id);
      restack(cd, order, [map.id]);
      apply(cd, map.id);
      return map.id;
    });
    if (!made) return fail(job, 'The clip was removed while it was being analysed');
    return done(job, `Depth map made (white is near). ${effect ? 'The effect reads it' : 'Choose it as the map layer of an effect'}; it is the hidden layer under the clip.`, { ids: [made] });
  });
}

/** 2 or 4 times as many pixels, sharp ones: the layer's video is replaced by the new one. */
export async function upscaleLayer(clipId, times = 2, job = null) {
  const { comp, clip, media } = find(clipId, job);
  if (clip?.kind !== 'video' || !media) return fail(job, 'Select a video layer to upscale');
  // 4K is as much as browsers save well
  const k = Math.min(times, 3840 / Math.max(media.width, media.height));
  if (k < 1.2) return fail(job, 'This video is 4K already');
  const even = (v) => Math.round((v * k) / 2) * 2, width = even(media.width), height = even(media.height);
  return work('Upscale', job, async (progress, signal) => {
    progress(0, 'Loading the AI model (once, 5 MB)');
    const model = await loadModel('upscale', (p) => progress(p * 0.03, 'Loading the AI model (once, 5 MB)'), signal);
    const part = partUsed(clip, media);
    const canvas = new OffscreenCanvas(media.width, media.height);
    let n = 0;
    const total = Math.max(1, Math.round((part[1] - part[0]) * (media.fps || 30)));
    const entry = await remake(media, part, {
      width, height, bits: Math.min(80_000_000, Math.round(width * height * (media.fps || 30) * 0.12)), audio: true, signal, name: `${(media.name || 'Clip').replace(/\.[^.]+$/, '')} – ${width}×${height}.mp4`,
      frame: async (sample, ctx) => {
        sample.draw(canvas.getContext('2d', { willReadFrequently: true }), 0, 0, media.width, media.height);
        await upscaleInto(model, canvas, ctx, (p) => {
          if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
          progress(0.03 + 0.95 * Math.min(1, (n + p) / total), `Frame ${Math.min(n + 1, total)} of ${total}`);
        });
        n++;
      },
    });
    const ok = commitComp(comp.path, (cd, c, d) => {
      const src = cd.clips.find((x) => x.id === clipId);
      if (!src) return false;
      d.media.push(entry);
      retimed(src, entry.id, part[0]);
      return true;
    });
    if (!ok) return fail(job, 'The clip was removed while it was being worked on');
    return done(job, `Upscaled to ${width}×${height}. The layer shows the new video; the old one is still in Media.`, { media_id: entry.id });
  });
}
