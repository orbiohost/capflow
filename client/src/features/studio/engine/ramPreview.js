/*
 * Preview cache (After Effects' RAM preview + "cache frames when idle"): stretches of the timeline
 * are rendered ahead of time into GPU-held ImageBitmaps, then played back (and scrubbed) in real
 * time however heavy the frames are (effects, motion blur, masks, 3D, AI cutouts). Frames are
 * rendered exactly like the export: their own decoders read every frame (no "nearest frame" while
 * seeking), their own compositor and effect engine.
 *
 * - Manual: Numpad 0 / the bolt button in the Advanced timeline renders the work area.
 * - Auto (engine/autoCache.js): when the editor has been idle for a moment, frames around the
 *   playhead are cached in the background; any click, key or edit pauses it at once.
 * - An edit only throws away the frames it can change (the edited layers' time ranges, plus what
 *   is parented to / matted by them); project-wide changes (settings, fonts, LUTs, track order,
 *   expressions) still empty the whole cache.
 * - The memory budget follows the device (about a fifth of its RAM, at most 3 GB) unless set in
 *   the cache settings; when full, the frames furthest from the playhead are dropped first.
 *
 * The cache belongs to one frame size: building at a clearly different size empties it.
 */
import { useSyncExternalStore } from 'react';
import { Compositor } from './compositor';
import { ExportFrames } from './frames';
import { createFx } from './gl';
import { createGfxEngine } from './gfx/engine';
import { GFX_BY_TYPE } from './gfx/effects';
import { segmentFrame } from './ai';
import { prepare } from './export';

// msPerFrame / eta: the build in progress (seconds left); last: the last finished build
let state = { doc: null, w: 0, h: 0, fps: 30, frames: new Map(), bytes: 0, building: false, auto: false, progress: 0, msPerFrame: 0, eta: 0, last: null, version: 0 };
const listeners = new Set();
const emit = () => {
  state = { ...state, version: state.version + 1 };
  listeners.forEach((fn) => fn());
};

// ---- settings (the performance panel's "Preview cache" section) ---------------------------

const SETTINGS_KEY = 'studio.cache.settings';
/**
 *  mode        'auto'   cache when idle, only if the timeline is too heavy to play in real time
 *              'always' cache when idle, whatever the timeline
 *              'off'    only the manual RAM preview
 *  idle        seconds without input before caching starts
 *  range       'playhead' from the playhead forward (then the part before it)
 *              'region'   the work area (Advanced mode) or the whole timeline, from its start
 *  resolution  'auto' (the viewer's size) | 1 | 0.5 | 0.25 of the project's frame size
 *  budgetMB    0 = automatic (about a fifth of the device's RAM, at most 3 GB)
 */
export const CACHE_DEFAULTS = { mode: 'auto', idle: 1.5, range: 'playhead', resolution: 'auto', budgetMB: 0 };
let settings = null;

export function cacheSettings() {
  if (settings) return settings;
  try {
    settings = { ...CACHE_DEFAULTS, ...(typeof localStorage !== 'undefined' ? JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') : {}) };
  } catch {
    settings = { ...CACHE_DEFAULTS };
  }
  return settings;
}

export function setCacheSettings(patch) {
  const prev = cacheSettings();
  settings = { ...prev, ...patch };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {}
  // a smaller budget takes effect now
  if (settings.budgetMB !== prev.budgetMB) trimTo(ramBudget(), null);
  emit();
}

export function autoBudget() {
  const gb = (typeof navigator !== 'undefined' && navigator.deviceMemory) || 4;
  return Math.min(3 * 1024 ** 3, gb * 1024 ** 3 * 0.2);
}

export function ramBudget() {
  const mb = cacheSettings().budgetMB;
  return mb > 0 ? mb * 1024 ** 2 : autoBudget();
}

// ---- reading the cache ---------------------------------------------------------------------

/** Same picture? An autosave adds a thumbnail to a copy of the doc; that changes nothing on screen. */
export function sameContent(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return ['clips', 'tracks', 'settings', 'media', 'captions', 'luts', 'fonts'].every((k) => a[k] === b[k]);
}

/** Drop every cached frame (a project-wide edit, a size change, or on request). */
export function clearRamPreview() {
  for (const b of state.frames.values()) b.close?.();
  const had = state.frames.size;
  state.frames = new Map();
  state.bytes = 0;
  state.doc = null;
  if (had) emit();
}

/** Media files arrived: frames drawn while they were missing showed placeholders, so drop them. */
export function invalidateMediaFrames(ids) {
  if (!state.doc || !state.frames.size) return false;
  const set = ids instanceof Set ? ids : new Set(ids);
  if (!state.doc.clips.some((c) => usesMediaIn(c, set) || (c.bgFill?.mediaId && set.has(c.bgFill.mediaId)))) return false;
  clearRamPreview();
  return true;
}

/** The cached frame for frame index `i`, if the cache was made from this doc. */
export function cachedFrame(doc, i) {
  if (!state.frames.size || !sameContent(state.doc, doc)) return null;
  return state.frames.get(i) || null;
}

/** For the timelines' green bar: [[startFrame, endFrame], ...] runs of cached frames. */
export function cachedRuns() {
  const idx = [...state.frames.keys()].sort((a, b) => a - b);
  const runs = [];
  for (const i of idx) {
    const last = runs[runs.length - 1];
    if (last && i === last[1] + 1) last[1] = i;
    else runs.push([i, i]);
  }
  return runs;
}

export const ramState = () => state;

/** Called with the cache state after every change (frames added / dropped, settings, building). */
export function onRamChange(fn) {
  const l = () => fn(state);
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useRamPreview() {
  return useSyncExternalStore(
    (fn) => (listeners.add(fn), () => listeners.delete(fn)),
    () => state,
    () => state,
  );
}

// ---- invalidation: only the frames an edit can change ---------------------------------------

// clip fields that never change the picture
const NON_VISUAL = new Set(['audio', 'label', 'name', 'locked', 'shy']);
// track fields that never change the picture
const TRACK_NON_VISUAL = new Set(['name', 'locked', 'muted', 'height', 'collapsed', 'volume']);

function visuallyDifferent(a, b, skip = NON_VISUAL) {
  if (a === b) return false;
  if (!a || !b) return true;
  if (a.kind === 'audio' && b.kind === 'audio') return false;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[k] !== b[k] && !skip.has(k)) return true;
  return false;
}

const hasExpr = (clips) => clips.some((c) => (c.expr && Object.values(c.expr).some((e) => e?.on !== false && e?.code)) || (c.nested && hasExpr(c.nested.clips)));
const usesMediaIn = (c, ids) => ids.has(c.mediaId) || !!c.nested?.clips.some((x) => usesMediaIn(x, ids));
const trDur = (c) => Math.max(c?.transitionIn?.duration || 0, c?.transitionOut?.duration || 0);

/**
 * The document changed from `prev` to `next`: drop the cached frames that can look different and
 * keep the rest. Returns true when anything was dropped.
 */
export function invalidateEdit(prev, next) {
  if (!state.doc || sameContent(prev, next)) return false;
  if (!next || !sameContent(state.doc, prev)) return clearRamPreview(), true;
  // nothing cached yet: follow the doc, so a build still rendering the old one throws its frame away
  if (!state.frames.size) return (state.doc = next), false;
  // project-wide: frame rate / size / background, fonts, LUTs, captions
  if (['settings', 'luts', 'fonts', 'captions'].some((k) => prev[k] !== next[k])) return clearRamPreview(), true;
  // expressions can read any layer at any time: an edit can change frames anywhere
  if (hasExpr(prev.clips) || hasExpr(next.clips)) return clearRamPreview(), true;

  const before = new Map(prev.clips.map((c) => [c.id, c]));
  const after = new Map(next.clips.map((c) => [c.id, c]));
  const dirty = new Set();
  for (const id of new Set([...before.keys(), ...after.keys()])) if (visuallyDifferent(before.get(id), after.get(id))) dirty.add(id);

  if (prev.tracks !== next.tracks) {
    const ids = (d) => d.tracks.map((t) => t.id).join('|');
    // added, removed or reordered tracks restack everything
    if (ids(prev) !== ids(next)) return clearRamPreview(), true;
    prev.tracks.forEach((t, i) => {
      if (!visuallyDifferent(t, next.tracks[i], TRACK_NON_VISUAL)) return;
      for (const c of [...before.values(), ...after.values()]) if (c.trackId === t.id && c.kind !== 'audio') dirty.add(c.id);
    });
  }
  if (prev.media !== next.media) {
    const old = new Map(prev.media.map((m) => [m.id, m]));
    const changed = new Set(next.media.filter((m) => old.has(m.id) && old.get(m.id) !== m).map((m) => m.id));
    if (changed.size) for (const c of [...before.values(), ...after.values()]) if (usesMediaIn(c, changed)) dirty.add(c.id);
  }
  if (!dirty.size) {
    state.doc = next;
    return false;
  }
  // layers that follow a changed layer (parenting, a limb's controller) or use it as a track matte change with it
  const limbs = [...after.values()].filter((c) => c.ik && c.parentId);
  for (let grew = true; grew; ) {
    grew = false;
    for (const c of after.values()) {
      if (dirty.has(c.id)) continue;
      if ((c.ik && dirty.has(c.ik.target)) || limbs.some((l) => l.parentId === c.id && dirty.has(l.id)) || (c.parentId && dirty.has(c.parentId)) || (c.matte?.id && dirty.has(c.matte.id))) dirty.add(c.id), (grew = true);
    }
  }
  const fps = next.settings.fps || 30;
  // transitions reach across the cut into the neighbour; motion blur a fraction of a frame
  const pad = Math.max(0, ...next.clips.map(trDur), ...prev.clips.map(trDur)) + 1 / fps;
  const ranges = [];
  for (const id of dirty) {
    for (const c of [before.get(id), after.get(id)]) {
      if (c) ranges.push([Math.floor((c.start - pad) * fps), Math.ceil((c.start + c.duration + pad) * fps)]);
    }
  }
  let dropped = 0;
  for (const [i, bmp] of state.frames) {
    if (ranges.some(([a, b]) => i >= a && i <= b)) {
      bmp.close?.();
      state.frames.delete(i);
      state.bytes -= state.w * state.h * 4;
      dropped++;
    }
  }
  state.doc = next;
  if (dropped) emit();
  return dropped > 0;
}

// ---- memory budget ------------------------------------------------------------------------

/** How far a frame is from the playhead (frames behind it count double: playback goes forward). */
const distance = (i, focus) => (i >= focus ? i - focus : (focus - i) * 2);

/** Drop the frames furthest from `focus` until `bytes` fit; false if `keepDist` frames would have to go. */
function trimTo(budget, focus, keepDist = Infinity) {
  const per = state.w * state.h * 4;
  if (state.bytes <= budget) return true;
  const order = [...state.frames.keys()].sort((a, b) => (focus == null ? b - a : distance(b, focus) - distance(a, focus)));
  let changed = false;
  for (const i of order) {
    if (state.bytes <= budget) break;
    if (focus != null && distance(i, focus) <= keepDist) break;
    state.frames.get(i).close?.();
    state.frames.delete(i);
    state.bytes -= per;
    changed = true;
  }
  if (changed) emit();
  return state.bytes <= budget;
}

// ---- how heavy is the timeline? -------------------------------------------------------------

/** Rough render cost of one layer, in "plain layers". */
function clipWeight(c, doc, why) {
  if (c.kind === 'audio' || c.hidden || c.guide) return 0;
  let w = c.kind === 'video' ? 2 : 1;
  const n = (k, v = 1) => (why[k] = (why[k] || 0) + v);
  n('layers');
  if (c.effects?.length) (w += c.effects.length * 1.5), n('effects', c.effects.length);
  const gfx = (c.gfx || []).filter((g) => g.enabled !== false && !GFX_BY_TYPE[g.type]?.audio);
  if (gfx.length && !c.fxOff) (w += gfx.length * 2.5), n('effects', gfx.length);
  if (c.masks?.length) (w += c.masks.length), n('masks', c.masks.length);
  if (c.mask?.type && c.mask.type !== 'none') (w += 0.5), n('masks');
  if (c.motionBlur && doc.settings?.motionBlur) (w += 5), n('motion blur');
  if (c.cutout) (w += 6), n('AI cutouts');
  if (c.interp === 'flow') (w += 4), n('optical flow');
  else if (c.interp === 'blend') w += 1;
  if (c.chroma?.enabled) (w += 1), n('keying');
  if (c.mosaic?.length) w += c.mosaic.length;
  if (c.threeD) (w += 2), n('3D layers');
  if (c.extrude) w += 3;
  if (c.matte) (w += 1), n('mattes');
  if (c.expr && Object.keys(c.expr).length) (w += 1), n('expressions');
  if (c.transitionIn?.type || c.transitionOut?.type) w += 1.5;
  if (c.kind === 'adjustment') w += 1;
  if (c.nested) {
    n('pre-comps');
    w += peakLoad(c.nested.clips, doc, why).peak;
  }
  return w;
}

/** The heaviest moment of a set of clips: layers that overlap in time add up. */
function peakLoad(clips, doc, why) {
  const ev = [];
  for (const c of clips) {
    const w = clipWeight(c, doc, why);
    if (w > 0) ev.push([c.start, w], [c.start + c.duration, -w]);
  }
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let cur = 0, peak = 0, at = 0;
  for (const [t, w] of ev) {
    cur += w;
    if (cur > peak) (peak = cur), (at = t);
  }
  return { peak, at };
}

/**
 * The timeline's render bar (Premiere style): [{ from, to, score, level }] for every stretch with
 * pictures, level 'red' (needs rendering to play in real time), 'yellow' (may stutter) or
 * 'none' (plays live). Cached frames are drawn green over it.
 */
export function loadSegments(doc) {
  if (!doc) return [];
  if (segMemo.clips !== doc.clips || segMemo.settings !== doc.settings || segMemo.slow !== measuredSlow(doc)) {
    const ev = [];
    for (const c of doc.clips) {
      const w = clipWeight(c, doc, {});
      if (w > 0) ev.push([c.start, w], [c.start + c.duration, -w]);
    }
    ev.sort((a, b) => a[0] - b[0]);
    const slow = measuredSlow(doc);
    const out = [];
    let cur = 0;
    for (let k = 0; k < ev.length; k++) {
      cur += ev[k][1];
      const next = ev[k + 1]?.[0];
      if (next == null || next - ev[k][0] < 1e-6 || cur < 0.01) continue;
      const score = Math.round(cur * 10) / 10;
      const level = score >= HEAVY_SCORE ? 'red' : score >= HEAVY_SCORE / 2 || slow ? 'yellow' : 'none';
      const prev = out[out.length - 1];
      if (prev && prev.level === level && Math.abs(prev.to - ev[k][0]) < 1e-6) (prev.to = next), (prev.score = Math.max(prev.score, score));
      else out.push({ from: ev[k][0], to: next, score, level });
    }
    segMemo = { clips: doc.clips, settings: doc.settings, slow, out };
  }
  return segMemo.out;
}
let segMemo = {};
const measuredSlow = (doc) => measured.n >= 3 && measured.ms > (1000 / (doc.settings.fps || 30)) * 0.8;

/** Frame render times measured by the player (paused, full preview size), smoothed. */
let measured = { ms: 0, n: 0 };
export function reportRenderCost(ms) {
  if (!(ms >= 0) || ms > 5000) return;
  measured = { ms: measured.n ? measured.ms * 0.7 + ms * 0.3 : ms, n: measured.n + 1 };
}

const HEAVY_SCORE = 10;
let loadMemo = { doc: null, out: null };

/**
 * { score, heavy, at, reasons: ['3 effects', 'motion blur', ...], ms, budget }. Heavy: the busiest
 * moment stacks more work than plays in real time on most devices, or this device measured
 * frames slower than the project's frame rate allows.
 */
export function timelineLoad(doc) {
  if (!doc) return { score: 0, heavy: false, reasons: [], ms: 0, budget: 0 };
  if (loadMemo.doc?.clips !== doc.clips || loadMemo.doc?.settings !== doc.settings) {
    const why = {};
    const { peak, at } = peakLoad(doc.clips, doc, why);
    const reasons = Object.entries(why).filter(([k, v]) => v && k !== 'layers').map(([k, v]) => (v > 1 ? `${v} ${k}` : k.replace(/s$/, '')));
    reasons.unshift(`${why.layers || 0} layers`);
    loadMemo = { doc, out: { score: Math.round(peak * 10) / 10, at, reasons } };
  }
  const budget = 1000 / (doc.settings.fps || 30);
  const slow = measuredSlow(doc);
  return { ...loadMemo.out, heavy: loadMemo.out.score >= HEAVY_SCORE || slow, slow, ms: Math.round(measured.ms), budget: Math.round(budget) };
}

// ---- building ------------------------------------------------------------------------------

// One renderer for every build: each WebGL context is precious (browsers keep ~16 at most and
// drop the oldest, which could be the preview's own), and building runs again and again when idle.
let renderer = null;
function getRenderer(doc) {
  if (!renderer) {
    const gfx = createGfxEngine();
    renderer = { doc, gfx };
    renderer.comp = new Compositor({
      fx: createFx(),
      frames: null,
      segment: (c, s, t) => segmentFrame(s, t * 1000, true),
      luts: (id, d) => (d || renderer.doc)?.luts?.find((l) => l.id === id) || null,
      gfx,
    });
  }
  renderer.doc = doc;
  return renderer;
}

let job = null;

/**
 * Render frames from..to (seconds), at about width x height. isCurrent is asked before each frame
 * whether to go on (an edit, playback or the user doing something stops the build).
 *  auto   built by the idle cache (shown as such; any input cancels it)
 *  focus  the playhead (seconds): when the budget is full, frames far from it make room
 * Resolves { cached, complete }: frames in the cache, and whether the whole range is in it.
 */
export async function buildRamPreview(doc, { from, to, width, height, fps, onProgress, isCurrent = () => true, auto = false, focus = from }) {
  cancelRamPreview();
  // a viewer resized by a few pixels keeps its cache (frames are scaled to fit when shown)
  const close = state.w && Math.abs(width / state.w - 1) < 0.15 && Math.abs(height / state.h - 1) < 0.15;
  if (sameContent(state.doc, doc) && close) (width = state.w), (height = state.h);
  else {
    clearRamPreview();
    state.doc = doc;
    state.w = width;
    state.h = height;
  }
  state.fps = fps;
  const my = { cancelled: false, auto };
  job = my;
  const first = Math.max(0, Math.floor(from * fps + 1e-6));
  const last = Math.max(first, Math.ceil(to * fps - 1e-6) - 1);
  const todo = [];
  for (let i = first; i <= last; i++) if (!state.frames.has(i)) todo.push(i);
  if (!todo.length) {
    if (job === my) job = null;
    return { cached: state.frames.size, complete: true };
  }

  const focusIdx = Math.floor(focus * fps + 1e-6);
  const perFrame = width * height * 4;
  // full, and every cached frame is nearer the playhead than the next one: nothing to do
  if (state.bytes + perFrame > ramBudget()) {
    const far = Math.max(-1, ...[...state.frames.keys()].map((i) => distance(i, focusIdx)));
    if (far <= distance(todo[0], focusIdx)) {
      if (job === my) job = null;
      return { cached: state.frames.size, complete: false, full: true };
    }
  }
  state.building = true;
  state.auto = auto;
  state.progress = 0;
  state.eta = 0;
  emit();
  const started = performance.now();
  let tick = started;
  let avg = state.msPerFrame || 0;
  let done = 0;
  let full = false;
  let frames = null;
  const r = getRenderer(doc);
  try {
    await prepare(doc);
    if (my.cancelled || !isCurrent()) return { cached: state.frames.size, complete: false };
    frames = new ExportFrames();
    const times = todo.map((i) => i / fps);
    await frames.init(doc, times, Math.max(width, height));
    r.comp.frames = frames;
    tick = performance.now(); // frame times without the decoder start-up
    const canvas = (r.canvas ||= document.createElement('canvas'));
    if (canvas.width !== width || canvas.height !== height) (canvas.width = width), (canvas.height = height);
    const ctx = canvas.getContext('2d');
    for (let k = 0; k < todo.length; k++) {
      if (my.cancelled || !isCurrent()) break;
      // full: make room by dropping frames further from the playhead than this one, or stop
      if (state.bytes + perFrame > ramBudget() && !trimTo(ramBudget() - perFrame, focusIdx, distance(todo[k], focusIdx))) {
        full = true;
        break;
      }
      await frames.prepare(k);
      if (my.cancelled || !isCurrent()) break;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, width, height);
      r.comp.render(ctx, doc, times[k], width, height, { preview: true });
      const bmp = await createImageBitmap(canvas);
      if (my.cancelled || !sameContent(state.doc, doc)) {
        bmp.close();
        break;
      }
      state.frames.set(todo[k], bmp);
      state.bytes += perFrame;
      done = k + 1;
      const now = performance.now();
      avg = avg ? avg * 0.8 + (now - tick) * 0.2 : now - tick;
      tick = now;
      state.msPerFrame = avg;
      state.eta = ((todo.length - done) * avg) / 1000;
      state.progress = done / todo.length;
      onProgress?.(state.progress);
      if (k % 3 === 0) emit();
      // let the UI breathe between frames (every frame when caching in the background)
      if (auto || k % 2 === 1) await new Promise((res) => setTimeout(res, 0));
    }
  } finally {
    frames?.destroy();
    if (r.comp.frames === frames) r.comp.frames = null;
    if (job === my) job = null;
    state.building = false;
    state.auto = false;
    state.eta = 0;
    if (done) state.last = { frames: done, seconds: (performance.now() - started) / 1000, auto, complete: done === todo.length, at: Date.now() };
    emit();
  }
  return { cached: state.frames.size, complete: done === todo.length, full };
}

export const isBuilding = () => !!job;
export const isAutoBuilding = () => !!job?.auto;

export function cancelRamPreview() {
  if (job) job.cancelled = true;
  job = null;
}
