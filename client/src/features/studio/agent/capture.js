/*
 * Pictures of the video for an AI assistant (MCP get_frame / get_frames), drawn with the export's
 * own renderer, so it sees what the viewer will see. One frame, or a grid with the time under each.
 * Every frame also comes as words: what is on screen, where, and what covers what, because some
 * assistants never get to see a picture from a connector.
 */
import { soloHides, soloTest } from '../engine/visibility';
import { gpuStatus } from '../engine/gpu/device';
import { webgpuOnlyEffects } from '../engine/gpu/needs';
import { CAPTIONS_ID } from '../captions';
import { clipEnd, frameSize, projectDuration, valueAt } from '../model';
import { segmentFrame } from '../engine/ai';
import { Compositor } from '../engine/compositor';
import { lutResolver, prepare } from '../engine/export';
import { ExportFrames, unplayableVideos } from '../engine/frames';
import { createFx, getFx } from '../engine/gl';
import { whileCapturing } from '../engine/gpuGuard';
import { perfProfile } from '../engine/perf';
import { useStudio } from '../store';
import { boundsOf } from './bounds';

// base64 characters: assistants drop answers of about 1 MB (the server allows 950,000)
const MAX_CHARS = 900_000;
const LABEL_H = 26;
const GAP = 6;

// Phones have little to spare: the pictures are drawn at this size, with the preview's own GPU context
// and one video decoder at a time. (Full size next to the preview made some of them drop the preview.)
const PHONE_SIDE = 960;

/** Phones: not while the video plays; both at once stutters. Not forever either: the Assistant waits. */
async function whenPaused(max) {
  const until = Date.now() + max;
  while (useStudio.getState().playing && Date.now() < until) await new Promise((r) => setTimeout(r, 200));
}

// one GPU context for all captures (browsers allow only a few), and one capture at a time
let fx;
let queue = Promise.resolve();
export function captureFrames(doc, opts) {
  const run = queue.then(() => whileCapturing(() => capture(doc, opts)));
  queue = run.catch(() => {});
  return run;
}

/** The grid that gives each frame the most room inside a size x size picture. */
function layoutGrid(n, aspect, size) {
  let best = null;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const w = Math.min((size - GAP * (cols - 1)) / cols, ((size - GAP * (rows - 1)) / rows - LABEL_H) * aspect);
    if (w > 0 && (!best || w > best.w)) best = { cols, rows, w };
  }
  return { ...best, w: Math.floor(best.w), h: Math.floor(best.w / aspect) };
}

const makeCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const round = (n, p = 100) => Math.round(n * p) / p;

async function capture(docIn, { times, size = 1024, labels = false }) {
  const doc = structuredClone(docIn);
  await prepare(doc);
  const phone = perfProfile().mobile;
  if (phone) await whenPaused(6000);
  const full = frameSize(doc.settings);
  const single = times.length === 1;
  const grid = single ? null : layoutGrid(times.length, full.width / full.height, size);
  const k = Math.min(1, size / Math.max(full.width, full.height));
  const w = single ? Math.round(full.width * k) : grid.w;
  const h = single ? Math.round(full.height * k) : grid.h;
  const sheet = single ? makeCanvas(w, h) : makeCanvas(grid.cols * (w + GAP) - GAP, grid.rows * (h + LABEL_H + GAP) - GAP);
  const out = sheet.getContext('2d');
  out.fillStyle = '#17171a';
  out.fillRect(0, 0, sheet.width, sheet.height);

  // drawn at full size and scaled down, so text and effects look as they will in the export
  const d = phone ? Math.min(1, PHONE_SIDE / Math.max(full.width, full.height)) : 1;
  const W = Math.round(full.width * d), H = Math.round(full.height * d);
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  if (!phone && (!fx || fx.lost)) fx = createFx();
  let frames = new ExportFrames({ lenient: true });
  let comp = null;
  const seen = [];
  try {
    if (!phone) await frames.init(doc, times, Math.max(W, H));
    let t = 0;
    const renderer = () => new Compositor({ fx: phone ? getFx() : fx, ...(phone && { fxFactory: getFx }), frames, segment: (_c, s) => segmentFrame(s, t * 1000), luts: lutResolver(doc) });
    if (!phone) comp = renderer();
    for (let i = 0; i < times.length; i++) {
      t = times[i];
      if (phone) {
        frames.destroy();
        comp?.dispose();
        frames = new ExportFrames({ lenient: true });
        comp = renderer();
        await frames.init(doc, [t], Math.max(W, H));
      }
      await frames.prepare(phone ? 0 : i);
      const layout = await comp.renderWhole(ctx, doc, t, W, H, {});
      const x = single ? 0 : (i % grid.cols) * (w + GAP);
      const y = single ? 0 : Math.floor(i / grid.cols) * (h + LABEL_H + GAP);
      out.imageSmoothingQuality = 'high';
      out.drawImage(canvas, x, y, w, h);
      const items = onScreen(doc, layout, t, { width: W, height: H });
      if (labels) drawLabels(out, items, x, y, w, h);
      if (!single) {
        out.fillStyle = '#ffffff';
        out.font = '600 15px Inter, system-ui, sans-serif';
        out.textBaseline = 'middle';
        out.fillText(`${i + 1}.  ${round(t)} s`, x + 4, y + h + LABEL_H / 2);
      }
      const over = textsOver(items);
      seen.push({ time: round(t), ...look(canvas), on_screen: items, ...(over.length ? { text_overlaps: over } : {}) });
    }
  } finally {
    frames.destroy();
    if (phone) {
      comp?.dispose();
      canvas.width = canvas.height = 0; // (phones count canvas memory until it is given back)
    }
  }
  const notShown = await unplayableVideos(doc);
  const notDrawn = gpuStatus().on ? [] : webgpuOnlyEffects(doc);
  const kept = soloHides(doc.tracks, doc.clips);
  return {
    ...(await encode(sheet)),
    info: {
      ...(notShown.length ? { not_shown: notShown, not_shown_why: 'These videos are in a format the browser that drew this can not play (often HEVC from an iPhone), so they are missing from the picture. The video itself is fine. When the editor is closed, ask the user to open the project to see them.' } : {}),
      ...(notDrawn.length ? { effects_not_drawn: notDrawn, effects_not_drawn_why: 'These effects need WebGPU, which the browser that drew this does not have, so the layers are shown without them.' } : {}),
      ...(kept ? { solo_is_on: `${kept} layer${kept === 1 ? ' is' : 's are'} not shown because others are soloed (get_project shows which)` } : {}),
      canvas: { width: full.width, height: full.height, aspect: doc.settings.aspect },
      video_duration: round(projectDuration(doc)),
      note: 'left, top, right, bottom are % of the frame (0, 0 = top left). on_screen is listed from front to back.',
      frames: seen,
    },
  };
}

const MEANT_INSIDE = new Set(['text', 'sticker', 'shape', 'motion', 'captions']);

/** What is visible, front to back, with its box in % of the frame. */
function onScreen(doc, layout, t, { width, height }) {
  const items = [];
  const clips = new Map(doc.clips.map((c) => [c.id, c]));
  const done = new Set();
  for (const l of [...layout].reverse()) {
    const clip = clips.get(l.id);
    if ((!clip && l.id !== CAPTIONS_ID) || l.null || l.adjustment || done.has(l.id)) continue;
    done.add(l.id);
    const b = boundsOf(l);
    const pct = (v, of) => round((v / of) * 100, 10);
    const kind = clip ? clip.kind : 'captions';
    const item = { id: clip ? clip.id : 'captions', kind, left: pct(b.x0, width), top: pct(b.y0, height), right: pct(b.x1, width), bottom: pct(b.y1, height) };
    const name = clip?.name || doc.media.find((m) => m.id === clip?.mediaId)?.name;
    if (name) item.name = String(name).slice(0, 60);
    if (kind === 'text') item.text = String(clip.text?.content || '').slice(0, 200);
    if (kind === 'captions') item.text = captionAt(doc, t);
    if (clip) {
      const opacity = valueAt(clip, 'opacity', Math.max(0, Math.min(clip.duration, t - clip.start)));
      if (opacity < 0.995) item.opacity = round(opacity);
    }
    if (item.right <= 0 || item.left >= 100 || item.bottom <= 0 || item.top >= 100) item.outside_frame = true;
    else if (MEANT_INSIDE.has(kind) && (item.left < -0.5 || item.top < -0.5 || item.right > 100.5 || item.bottom > 100.5)) item.cut_off_by_frame = true;
    items.push(item);
  }
  // on the timeline here but without a box of their own (overlays, adjustment layers…)
  const soloed = soloTest(doc.tracks, doc.clips);
  const off = new Set(doc.tracks.filter((x) => x.hidden).map((x) => x.id));
  for (const c of doc.clips) {
    if (done.has(c.id) || c.kind === 'audio' || c.hidden || off.has(c.trackId) || (soloed && !soloed(c)) || t < c.start || t >= clipEnd(c)) continue;
    items.push({ id: c.id, kind: c.kind, ...(c.name ? { name: c.name } : {}), position: 'unknown' });
  }
  return items;
}

function captionAt(doc, t) {
  const clip = doc.clips.find((c) => c.mediaId && c.mediaId === doc.captions?.mediaId && t >= c.start && t < clipEnd(c));
  const at = clip ? (t - clip.start) * (clip.speed || 1) + (clip.in || 0) : t;
  return doc.captions?.segments?.find((s) => at >= s.start && at <= s.end)?.text?.slice(0, 200);
}

/** Texts that sit on each other, as pairs of ids. */
function textsOver(items) {
  const texts = items.filter((i) => (i.kind === 'text' || i.kind === 'captions') && i.left !== undefined);
  const out = [];
  texts.forEach((a, i) => texts.slice(i + 1).forEach((b) => {
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (w > 1 && h > 1) out.push([a.id, b.id]);
  }));
  return out;
}

/** The picture in a few numbers: 3 x 3 average colours (rows from the top), and whether it is empty. */
function look(canvas) {
  const N = 24;
  const small = makeCanvas(N, N);
  const c = small.getContext('2d', { willReadFrequently: true });
  c.imageSmoothingQuality = 'high';
  c.drawImage(canvas, 0, 0, N, N);
  const { data } = c.getImageData(0, 0, N, N);
  const cells = Array.from({ length: 9 }, () => [0, 0, 0]);
  let min = 255, max = 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      const cell = cells[Math.floor(y / 8) * 3 + Math.floor(x / 8)];
      for (let j = 0; j < 3; j++) cell[j] += data[i + j] / 64;
      const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      min = Math.min(min, luma);
      max = Math.max(max, luma);
    }
  }
  const hex = cells.map((cell) => `#${cell.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`);
  return { ...(max - min < 2 ? { one_flat_colour: true } : {}), colours_3x3: [hex.slice(0, 3), hex.slice(3, 6), hex.slice(6)].map((r) => r.join(' ')) };
}

const LABEL_COLORS = ['#ff5c5c', '#ffd166', '#4cd97b', '#4dabff', '#c08bff', '#ff9f45'];

function drawLabels(ctx, items, x, y, w, h) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.font = '600 12px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  items.filter((i) => i.left !== undefined).forEach((item, n) => {
    const color = LABEL_COLORS[n % LABEL_COLORS.length];
    const bx = x + (item.left / 100) * w, by = y + (item.top / 100) * h;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, ((item.right - item.left) / 100) * w, ((item.bottom - item.top) / 100) * h);
    const tw = ctx.measureText(item.id).width + 8;
    const tx = Math.max(x, Math.min(x + w - tw, bx)), ty = Math.max(y, Math.min(y + h - 18, by - 18));
    ctx.fillStyle = color;
    ctx.fillRect(tx, ty, tw, 18);
    ctx.fillStyle = '#101012';
    ctx.fillText(item.id, tx + 4, ty + 9);
  });
  ctx.restore();
}

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1]);
  r.onerror = () => reject(new Error('The picture could not be read'));
  r.readAsDataURL(blob);
});

/** JPEG under the size limit: first lower quality, then a smaller picture. */
async function encode(canvas) {
  let c = canvas;
  let quality = 0.86;
  for (;;) {
    const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', quality));
    if (!blob) throw new Error('The picture could not be made');
    if (blob.size * 1.34 < MAX_CHARS) return { image: await toBase64(blob), mimeType: 'image/jpeg' };
    if (quality > 0.6) quality -= 0.13;
    else {
      const small = makeCanvas(Math.round(c.width * 0.8), Math.round(c.height * 0.8));
      small.getContext('2d').drawImage(c, 0, 0, small.width, small.height);
      c = small;
    }
  }
}
