/*
 * Roto Brush: paint on the subject, and it is cut out on every frame. Strokes are kept with the
 * layer (clip.roto, see engine/mattes.js), at the source frame they were made on. "Run" carries the
 * matte from the first stroked frame to both ends; a correction on another frame runs on outwards
 * from there, so what is nearer to the first frame stays as it was.
 */
import { useStudio } from '../store';
import { sourceTimeAt, uid } from '../model';
import { db } from '../db';
import { sampleFrames } from '../engine/ai';
import { Tracker, likelyAt, loadRoto } from '../engine/track/analyze';
import { matteOf, middleOf, moveMatte, overlap } from '../engine/track/roto';
import { matteIndex, newMattes, putMatte, unpackMatte, writeMattes } from '../engine/matteFile';
import { mattesOf, rotoView } from '../engine/mattes';
import { makeEffect } from '../engine/gfx/effects';
import { getPlayer } from '../engine/player';
import { findClip, localTime } from '../scope';
import { done, fail, work } from './job';

const S = useStudio.getState;
const WIDTH = 512; // px the mattes are made at; Refine Edge brings back the detail of the full picture
const CHUNK = 16; // frames read at once going backwards

const rateOf = (media) => Math.max(5, Math.min(60, media?.fps || 30));
/** The source frame at t: its number; the time it starts at; and in its middle, to read it. */
const frameAt = (t, fps) => Math.floor(t * fps + 1e-3);
const starts = (k, fps) => k / fps;
const middle = (k, fps) => (k + 0.5) / fps;
const refresh = () => getPlayer().invalidate();

export const strokesPending = (roto) => !!roto?.strokes?.length && roto.strokes.some((s) => !roto.used?.includes(s.id));

function footageOfClip(clipId) {
  const clip = findClip(S().doc, clipId);
  const media = clip && S().doc.media.find((m) => m.id === clip.mediaId);
  return { clip, media, fps: rateOf(media) };
}

/** The Roto Brush in hand, on a video layer. */
export function pickRoto(clipId) {
  const st = S();
  if (st.canvasTool?.type === 'roto' && (!clipId || st.canvasTool.clipId === clipId)) return closeRoto();
  const clip = findClip(st.doc, clipId ?? st.selection[0]);
  if (clip?.kind !== 'video') return st.notify('Select a video layer for the Roto Brush', 'error');
  st.setCanvasTool({ type: 'roto', clipId: clip.id, sub: false, size: 0.05 });
  rotoView.clipId = clip.id;
  rotoView.frame = null;
  refresh();
  loadRoto().catch(() => {}); // the strokes alone will do without it
}
export function closeRoto() {
  if (S().canvasTool?.type === 'roto') S().setCanvasTool(null);
  rotoView.clipId = rotoView.frame = null;
  refresh();
}
// Esc, or another tool: the layer shows cut out again
useStudio.subscribe((s, prev) => {
  if (prev.canvasTool?.type === 'roto' && s.canvasTool?.type !== 'roto' && rotoView.clipId) {
    rotoView.clipId = rotoView.frame = null;
    refresh();
  }
});

const pixels = (canvas) => canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height).data;

/** The matte of a stroked frame: from its strokes, and the matte it had. */
function strokedMatte(canvas, strokes, prior, isNew) {
  const w = canvas.width, h = canvas.height, rgba = pixels(canvas);
  if (prior) return matteOf(rgba, w, h, { prior, band: isNew ? 2 : 6, strokes });
  const add = strokes.find((s) => !s.sub);
  if (!add) return null;
  const at = add.pts[add.pts.length >> 1];
  let seg = null;
  try {
    seg = likelyAt(canvas, at[0], at[1]);
  } catch (e) {
    console.warn('[roto] no model:', e.message);
  }
  return matteOf(rgba, w, h, { strokes, seg });
}

let last = Promise.resolve();
/** A finished stroke: kept with the layer, and its frame cut out anew straight away. */
export function addRotoStroke(clipId, { pts, size, sub }) {
  const { clip, fps } = footageOfClip(clipId);
  if (!clip) return null;
  const k = frameAt(sourceTimeAt(clip, localTime(clip)), fps);
  const had = clip.roto?.strokes || [];
  if (sub && !clip.roto?.mediaId && !had.some((s) => !s.sub)) return S().notify('Paint on the subject first, then hold Alt to take parts away', 'error');
  const round = (v) => Math.round(v * 1e4) / 1e4;
  const stroke = { id: uid('rs_'), t: middle(k, fps), pts: pts.map((p) => p.map(round)), size: round(size), ...(sub ? { sub: true } : {}) };
  S().commit((d) => {
    const c = findClip(d, clipId);
    c.roto = { on: true, ...c.roto, strokes: [...(c.roto?.strokes || []), stroke] };
  });
  // one after another: a stroke builds on the matte of the one before
  last = last.then(() => showFrame(clipId)).catch((e) => S().notify(`Roto Brush: ${e.message}`, 'error'));
  return last;
}

/** Work out the frame at the playhead from its strokes, for the viewer. */
export async function showFrame(clipId) {
  const { clip, fps } = footageOfClip(clipId);
  if (!clip?.roto) return;
  const k = frameAt(sourceTimeAt(clip, localTime(clip)), fps), t = starts(k, fps);
  const here = clip.roto.strokes.filter((s) => frameAt(s.t, fps) === k);
  if (!here.length) {
    rotoView.frame = null;
    return refresh();
  }
  await loadRoto().catch(() => {});
  const stored = clip.roto.mediaId ? await mattesOf(clip.roto.mediaId) : null;
  const i = stored ? matteIndex(stored, t) : -1;
  for await (const f of sampleFrames(clip.mediaId, [middle(k, fps)], WIDTH)) {
    if (!f.canvas) return;
    const prior = i >= 0 && Math.abs(stored.times[i] - t) < 0.6 / fps ? unpackMatte(stored.frames[i], stored.w * stored.h) : null;
    const a = strokedMatte(f.canvas, here, prior, true);
    if (a && rotoView.clipId === clipId) rotoView.frame = { t, step: 1 / fps, w: f.canvas.width, h: f.canvas.height, a };
  }
  refresh();
}

/** Forget strokes and matte. */
export function clearRoto(clipId) {
  rotoView.frame = null;
  S().commit((d) => {
    const c = findClip(d, clipId);
    dropFile(d, c.roto?.mediaId, clipId);
    delete c.roto;
  });
  refresh();
}
export const setRoto = (clipId, changes) => S().commit((d) => Object.assign(findClip(d, clipId).roto, changes));

/** A matte file no other clip uses any more leaves the project. */
function dropFile(d, id, clipId) {
  if (!id) return;
  let used = false;
  const walk = (clips) => {
    for (const c of clips || []) {
      if (c.id !== clipId && c.roto?.mediaId === id) used = true;
      if (c.nested) walk(c.nested.clips);
    }
  };
  walk(d.clips);
  for (const e of d.comps || []) walk(e.nested?.clips);
  if (!used) d.media = d.media.filter((m) => m.id !== id);
}

/** The source frames a layer shows: [first, last]. */
function framesShown(clip, fps) {
  let a = Infinity, b = -Infinity;
  const n = Math.max(1, Math.ceil(clip.duration * 60));
  for (let i = 0; i <= n; i++) {
    const s = Math.max(0, sourceTimeAt(clip, Math.min(clip.duration - 1e-3, (i / n) * clip.duration)));
    a = Math.min(a, s);
    b = Math.max(b, s);
  }
  return [frameAt(a, fps), frameAt(b, fps)];
}

/** Pictures of frames from..to in that order (backwards too), as { k, canvas }. */
async function* pictures(mediaId, from, to, fps) {
  if (from <= to) {
    let k = from;
    const times = Array.from({ length: to - from + 1 }, (_, i) => middle(from + i, fps));
    for await (const f of sampleFrames(mediaId, times, WIDTH)) yield { k: k++, canvas: f.canvas };
    return;
  }
  for (let hi = from; hi >= to; hi -= CHUNK) {
    const lo = Math.max(to, hi - CHUNK + 1), got = [];
    let k = lo;
    for await (const f of sampleFrames(mediaId, Array.from({ length: hi - lo + 1 }, (_, i) => middle(lo + i, fps)), WIDTH)) got.push({ k: k++, canvas: f.canvas });
    yield* got.reverse();
  }
}

/** Carry the matte from frame `from` to `to`; strokes met on the way correct it. */
async function carry(clip, mattes, byFrame, from, to, fps, tick, signal) {
  const T = await Tracker.create();
  let a = null, feats = [];
  try {
    for await (const { k, canvas } of pictures(clip.mediaId, from, to, fps)) {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      tick();
      if (!canvas) continue;
      const w = canvas.width, h = canvas.height, t = starts(k, fps);
      if (!mattes.w) Object.assign(mattes, { w, h });
      await T.frame(canvas);
      const here = byFrame.get(k);
      if (!a) {
        const i = matteIndex(mattes, t);
        const prior = i >= 0 && Math.abs(mattes.times[i] - t) < 0.6 / fps ? unpackMatte(mattes.frames[i], w * h) : null;
        a = here ? strokedMatte(canvas, here, prior, true) : prior;
        if (!a) throw new Error('Paint on the subject first');
      } else {
        const moved = feats.length ? await T.call('track', { points: feats }) : [];
        const moves = [];
        moved.forEach((r, i) => r[2] && moves.push([feats[i][0], feats[i][1], r[0] - feats[i][0], r[1] - feats[i][1]]));
        const prior = moveMatte(a, w, h, moves);
        // the model's opinion counts when it sees the same thing
        const at = middleOf(prior, w, h);
        let seg = null;
        if (at) {
          try {
            seg = likelyAt(canvas, at[0], at[1]);
          } catch {}
          if (seg && overlap(seg, prior) < 0.75) seg = null;
        }
        // further for quick movement
        const quick = moves.length ? moves.reduce((s, m) => s + Math.hypot(m[2], m[3]), 0) / moves.length : 0;
        a = matteOf(pixels(canvas), w, h, { prior, band: Math.round(6 + Math.min(8, quick * 0.4)), seg });
        if (here) a = strokedMatte(canvas, here, a, true);
      }
      putMatte(mattes, t, a);
      // what to follow to the next frame: features inside the matte
      let x0 = w, x1 = 0, y0 = h, y1 = 0;
      for (let i = 0; i < a.length; i++) if (a[i] > 127) {
        const x = i % w, y = (i / w) | 0;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
      feats = x1 > x0 ? (await T.call('features', { box: { x0, y0, x1, y1 }, max: 220, minDist: 7 })).filter(([x, y]) => a[Math.round(y) * w + Math.round(x)] > 200) : [];
      await new Promise((r) => setTimeout(r, 0));
    }
  } finally {
    T.dispose();
  }
}

/** Run the matte through the layer. For an assistant `job` brings its points (add) and `without` (subtract). */
export async function runRoto(clipId, job = null, without = null) {
  let { clip, media, fps } = footageOfClip(clipId);
  if (clip?.kind !== 'video') return fail(job, 'Select a video layer for the Roto Brush');
  if (job) {
    const lt = Math.max(0, Math.min(clip.duration - 1 / fps, job.time !== undefined ? job.time - clip.start : 0));
    const t = middle(frameAt(sourceTimeAt(clip, lt), fps), fps);
    const fresh = [...(job.points || []).map((p) => ({ pts: [p] })), ...(without || []).map((p) => ({ pts: [p], sub: true }))].map((s) => ({ id: uid('rs_'), t, size: 0.03, ...s }));
    S().commit((d) => {
      const c = findClip(d, clipId);
      c.roto = { on: true, ...c.roto, strokes: [...(c.roto?.strokes || []), ...fresh] };
    });
    ({ clip, media, fps } = footageOfClip(clipId));
  }
  const strokes = clip.roto?.strokes || [];
  if (!strokes.some((s) => !s.sub)) return fail(job, 'Paint on the subject first');
  return work('Roto Brush', job, async (progress, signal) => {
    await loadRoto().catch((e) => console.warn('[roto] without the model:', e.message));
    const old = clip.roto.mediaId ? await mattesOf(clip.roto.mediaId) : null;
    const mattes = old ? { w: old.w, h: old.h, times: [...old.times], frames: [...old.frames] } : newMattes(0, 0);
    const [first, final] = framesShown(clip, fps);
    const byFrame = new Map();
    for (const s of strokes) {
      const k = Math.max(first, Math.min(final, frameAt(s.t, fps)));
      byFrame.set(k, [...(byFrame.get(k) || []), s]);
    }
    const base = Math.max(first, Math.min(final, frameAt(strokes.find((s) => !s.sub).t, fps)));
    const have = (k) => mattes.times.some((t) => frameAt(t, fps) === k);
    // from where on each way: the nearest new stroke, or frames there is no matte for (a longer trim)
    const changed = old ? [...byFrame].filter(([, list]) => list.some((s) => !clip.roto.used?.includes(s.id))).map(([k]) => k) : [base];
    let fwd = Math.min(...changed.filter((k) => k >= base), Infinity), back = Math.max(...changed.filter((k) => k <= base), -Infinity);
    if (old && !have(final)) fwd = Math.min(fwd, frameAt(old.times[old.times.length - 1], fps));
    if (old && !have(first)) back = Math.max(back, frameAt(old.times[0], fps));
    const total = Math.max(1, (fwd <= final ? final - fwd + 1 : 0) + (back >= first ? back - first + 1 : 0));
    let n = 0;
    const tick = () => progress(0.02 + 0.95 * (n++ / total), `Frame ${Math.min(n, total)} of ${total}`);
    if (fwd <= final) await carry(clip, mattes, byFrame, fwd, final, fps, tick, signal);
    if (back >= first) await carry(clip, mattes, byFrame, back, first, fps, tick, signal);
    if (!mattes.times.length) return fail(job, 'No frames could be read from this clip');
    const blob = writeMattes(mattes);
    const entry = { id: uid('m_'), name: `${clip.name || 'Clip'} – roto.matte`, type: 'matte', mime: blob.type, size: blob.size, folder: '', createdAt: Date.now(), proxy: 'none', hasAudio: false, width: mattes.w, height: mattes.h, duration: media?.duration || 0 };
    const saved = await db.putBlob(entry.id, blob);
    if (saved?.content) entry.content = saved.content;
    await mattesOf(entry.id); // ready to draw before the edit shows it
    if (!findClip(S().doc, clipId)) return fail(job, 'The clip was removed while it was being analysed');
    S().commit((d) => {
      const c = findClip(d, clipId);
      dropFile(d, c.roto?.mediaId, clipId);
      d.media.push(entry);
      c.roto = { on: true, ...c.roto, mediaId: entry.id, used: strokes.map((s) => s.id) };
      // brings back hair and soft edges from the full picture
      if (!old && !c.gfx?.some((e) => e.type === 'refineEdge')) {
        const edge = makeEffect('refineEdge');
        edge.params.radius = 3;
        c.gfx = [...(c.gfx || []), edge];
      }
    });
    rotoView.frame = null;
    refresh();
    return done(job, `Roto Brush: ${n} frames done. Look through them; where the edge is off, paint there and run again.`, { frames: n });
  });
}
