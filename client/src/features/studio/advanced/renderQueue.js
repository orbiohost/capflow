/*
 * Render Queue (After Effects): several renders lined up and run one after another, each with its
 * own composition, range, format and size. Formats: the video / GIF exports, PNG and EXR sequences (a zip)
 * and Lottie JSON. The plan's limits (resolution, watermark, transparency) apply as in Export.
 */
import { create } from 'zustand';
import { aspectOf, frameSize, makeClip, uid } from '../model';
import { useStudio } from '../store';
import { compAt } from './comp';
import { downloadBlob, exportProject, lutResolver, prepare } from '../engine/export';
import { Compositor } from '../engine/compositor';
import { ExportFrames } from '../engine/frames';
import { createFx } from '../engine/gl';
import { createGfxEngine, effectDefsOf } from '../engine/gfx/engine';
import { GFX_BY_TYPE } from '../engine/gfx/effects';
import { writeZip } from '../engine/zip';
import { exrFrame, exrLayers } from '../engine/exrOut';
import { exportLottie } from '../engine/lottie';
import { WATERMARK_TEXT, exportLimits, maxShortSide } from '../plan';
import { deviceCanvasMax } from '../engine/perf';
import { safeFileName } from '../projectFile';

export const RQ_FORMATS = [
  ['mp4', 'MP4 (H.264)', 'mp4'],
  ['webm', 'WebM (VP9)', 'webm'],
  ['mov', 'MOV (H.264)', 'mov'],
  ['prores4444', 'ProRes 4444', 'mov'],
  ['prores422', 'ProRes 422 HQ', 'mov'],
  ['gif', 'GIF', 'gif'],
  ['png', 'PNG sequence (zip)', 'zip'],
  ['exr', 'EXR sequence with layers (zip)', 'zip'],
  ['lottie', 'Lottie JSON', 'json'],
];
export const RQ_SIZES = [480, 720, 1080, 1440, 2160];

export const useRenderQueue = create((set, get) => ({
  items: [],
  running: false,
  add: (item) => set((s) => ({ items: [...s.items, { id: uid('rq_'), status: 'queued', progress: 0, ...item }] })),
  update: (id, changes) => set((s) => ({ items: s.items.map((x) => (x.id === id ? { ...x, ...changes } : x)) })),
  remove: (id) => set((s) => ({ items: s.items.filter((x) => x.id !== id) })),
  clearDone: () => set((s) => ({ items: s.items.filter((x) => x.status !== 'done') })),
  set: (patch) => set(patch),
  get,
}));

/** A queue item for the composition at `path` (its work area when set, else all of it). */
export function queueItemFor(doc, path) {
  const comp = compAt(doc, path);
  const name = comp.chain[comp.chain.length - 1].name || doc.name;
  const wa = comp.holder.workArea?.end > comp.holder.workArea?.start ? comp.holder.workArea : null;
  return {
    name,
    path: comp.path,
    from: wa ? wa.start : 0,
    to: wa ? wa.end : comp.duration,
    format: 'mp4',
    size: Math.min(1080, frameSize(doc.settings).height, frameSize(doc.settings).width),
    fps: doc.settings.fps || 30,
  };
}

/** The project narrowed to one composition (a nested comp renders like a project of its own). */
function docFor(doc, path) {
  const comp = compAt(doc, path);
  if (comp.root) return doc;
  return { ...doc, tracks: comp.tracks, clips: comp.clips, markers: [], captions: { ...doc.captions, enabled: false } };
}

function sizeFor(doc, short) {
  const [aw, ah] = aspectOf(doc.settings);
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  return aw >= ah ? { width: even((short * aw) / ah), height: even(short) } : { width: even(short), height: even((short * ah) / aw) };
}

async function renderPictures(doc, { format, from, to, width, height, fps, watermark }, onProgress, signal) {
  await prepare(doc);
  const count = Math.max(1, Math.round((to - from) * fps));
  const times = Array.from({ length: count }, (_, i) => from + i / fps);
  const frames = new ExportFrames();
  await frames.init(doc, times, Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const gfx = createGfxEngine();
  await gfx()?.prepare(effectDefsOf(doc, GFX_BY_TYPE), doc.settings?.bitDepth || 8);
  // the WebGPU grade built first, so every frame is graded on the same engine
  const fx = createFx();
  await fx?.prepare?.();
  const comp = new Compositor({ fx, frames, luts: lutResolver(doc), gfx });
  const entries = [];
  const layers = format === 'exr' ? exrLayers(doc, from, to) : null;
  const digits = String(count).length;
  try {
    for (let i = 0; i < count; i++) {
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      await frames.prepare(i);
      // transparent where nothing covers the frame
      const draw = (d, opts) => comp.renderWhole(canvas.getContext('2d'), d, times[i], width, height, { transparent: true, watermark, ...opts });
      let blob;
      if (layers) blob = await exrFrame(canvas, doc, layers, draw);
      else {
        await draw(doc);
        blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
      }
      entries.push({ path: `frame_${String(i).padStart(digits, '0')}.${format}`, blob });
      onProgress(((i + 1) / count) * 0.9, `Frame ${i + 1} / ${count}`);
    }
  } finally {
    frames.destroy();
    comp.dispose();
    gfx.dispose();
  }
  return writeZip(entries, { signal, onProgress: (p) => onProgress(0.9 + p * 0.1, 'Packing') });
}

function renderLottie(doc, { from, to, watermark }) {
  const { json, skipped } = exportLottie(doc, { from, to });
  if (watermark) {
    // the plan's watermark, as a text layer on top
    const { width: W, height: H } = frameSize(doc.settings);
    const wm = makeClip('text', { name: 'Watermark' });
    json.fonts.list.push({ fName: 'Inter-Bold', fFamily: 'Inter', fStyle: 'Bold', ascent: 75 });
    json.layers.unshift({
      ddd: 0, ind: json.layers.length + 1, ty: 5, nm: wm.name, sr: 1, st: 0, ao: 0, ip: json.ip, op: json.op,
      ks: { a: { a: 0, k: [0, 0] }, p: { a: 0, k: [W - 40, H - 40] }, s: { a: 0, k: [100, 100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 60 } },
      t: { d: { k: [{ s: { s: Math.round(H * 0.035), f: 'Inter-Bold', t: watermark, j: 1, tr: 0, lh: Math.round(H * 0.04), ls: 0, fc: [1, 1, 1] }, t: 0 }] }, p: {}, m: { g: 1, a: { a: 0, k: [0, 0] } }, a: [] },
    });
  }
  return { blob: new Blob([JSON.stringify(json)], { type: 'application/json' }), skipped };
}

let controller = null;

/** Render every queued item, one at a time. Each finished file downloads. */
export async function runQueue() {
  const Q = useRenderQueue.getState();
  if (Q.running) return;
  Q.set({ running: true });
  try {
    const limits = await exportLimits();
    for (;;) {
      const item = useRenderQueue.getState().items.find((x) => x.status === 'queued');
      if (!item) break;
      const up = (changes) => useRenderQueue.getState().update(item.id, changes);
      controller = new AbortController();
      const signal = controller.signal;
      up({ status: 'rendering', progress: 0, error: null, note: null });
      try {
        if (limits && limits.allowed === false) throw new Error(limits.reason || 'Your plan does not allow exports right now');
        const live = useStudio.getState().doc;
        const doc = structuredClone(docFor(live, item.path));
        let short = Math.min(item.size, maxShortSide(limits));
        let { width, height } = sizeFor(doc, short);
        // a canvas larger than this device's GPU can draw: as large as it can
        if (Math.max(width, height) > deviceCanvasMax()) {
          short = Math.floor((short * deviceCanvasMax()) / Math.max(width, height));
          ({ width, height } = sizeFor(doc, short));
        }
        const watermark = limits?.watermark ? WATERMARK_TEXT : null;
        const progress = (p, label) => up({ progress: p, note: label || null });
        let blob;
        let note = short < item.size ? `Limited to ${short}p by your plan or this device` : null;
        if (item.format === 'png' || item.format === 'exr') blob = await renderPictures(doc, { format: item.format, from: item.from, to: item.to, width, height, fps: item.fps, watermark }, progress, signal);
        else if (item.format === 'lottie') {
          const r = renderLottie(doc, { from: item.from, to: item.to, watermark });
          blob = r.blob;
          if (r.skipped.length) note = `Left out: ${r.skipped.map(([w, names]) => `${w} (${names.length})`).join(', ')}`;
        } else {
          blob = await exportProject(doc, {
            format: item.format, width, height, fps: item.fps, from: item.from, to: item.to, watermark,
            background: item.format === 'prores4444' && limits?.transparentExport ? 'transparent' : 'project',
          }, (p, label) => progress(p, label), signal);
        }
        const ext = RQ_FORMATS.find((f) => f[0] === item.format)?.[2] || 'bin';
        downloadBlob(blob, `${safeFileName(item.name)}.${ext}`);
        up({ status: 'done', progress: 1, note });
      } catch (e) {
        const cancelled = signal.aborted || e?.name === 'AbortError' || e?.constructor?.name === 'Cancelled';
        up({ status: cancelled ? 'queued' : 'failed', error: cancelled ? null : e.message || String(e), progress: 0, note: null });
        if (cancelled) break;
      }
    }
  } finally {
    controller = null;
    useRenderQueue.getState().set({ running: false });
  }
}

export function stopQueue() {
  controller?.abort();
}
