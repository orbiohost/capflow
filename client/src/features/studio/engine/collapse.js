/*
 * Collapse Transformations (After Effects' sunburst switch): a pre-comp whose layers join the
 * composition it is in, instead of being drawn to one flat picture first. Text and shapes stay sharp
 * however far the pre-comp is scaled up, its 3D layers share the scene and camera around it, layers
 * may reach past its edges, and their blend modes and adjustment layers work on what is below.
 *
 * Done afresh for every frame: the pre-comp becomes a parent that draws nothing, its layers follow
 * it on the outer composition's clock. Expressions are worked out first, where they belong.
 */
import { clipEnd, sectionOff, sourceTimeAt, valueAt } from '../model';
import { colorIsNeutral, effectiveColor } from './gl';
import { hasCloner } from '@framity/shared/studio/cloner';
import { compFrame, pastEnd } from '@framity/shared/studio/comps';
import { textAt, textMoves } from './expressions';
import { withEssentials } from '../advanced/essentials';

const FULL = { x: 0, y: 0, w: 1, h: 1 };
const same = (a, b) => ['x', 'y', 'w', 'h'].every((k) => Math.abs(a[k] - b[k]) < 1e-6);

/** Why a pre-comp with the switch on is drawn flat all the same (words for the person), or null. */
export function collapseBlock(clip) {
  if (clip.masks?.some((m) => m.mode !== 'none') || clip.roto?.mediaId) return 'it has masks';
  if (!clip.fxOff && (clip.gfx?.some((e) => e.enabled !== false) || clip.effects?.some((e) => e.enabled !== false))) return 'it has effects';
  if (!colorIsNeutral(effectiveColor(clip.color)) || clip.color?.filter) return 'it has a colour grade';
  if (clip.matte?.id) return 'it has a track matte';
  if ((!sectionOff(clip, 'opacity') && clip.blend && clip.blend !== 'normal') || clip.preserve) return 'it has a blend mode';
  if (hasCloner(clip) || clip.glass || clip.paint?.strokes?.length || clip.kenBurns || clip.hookSlot || clip.cutout || clip.corners || clip.chroma?.enabled || clip.mosaic?.length || (clip.mask && clip.mask.type !== 'none') || (clip.bgFill && clip.bgFill.type !== 'none')) return 'it has settings that need one flat picture';
  if (['l', 't', 'r', 'b'].some((k) => clip.crop?.[k] || clip.keyframes?.[`crop.${k}`]?.length)) return 'it is cropped';
  if (clip.moves) return 'it has an animation';
  if (clip.transitionIn?.type || clip.transitionOut?.type) return 'it has a transition';
  if (!same(clip.box || FULL, compFrame(clip.nested) || FULL)) return 'it is in a split-screen cell';
  return null;
}

const KEYS = { position: ['x', 'y'], anchor: ['ax', 'ay'], 'shape.size': ['shape.w', 'shape.h'] };
/** The layer with what its expressions say at local time lt written into it. */
function bake(c, lt) {
  const on = Object.entries(c.expr || {}).filter(([, e]) => e?.code && e.on !== false).map(([k]) => k);
  if (!on.length) return c;
  const out = { ...c, keyframes: { ...(c.keyframes || {}) }, expr: null };
  for (const prop of on) {
    if (prop === 'text') {
      if (textMoves(c)) out.text = { ...c.text, content: textAt(c, lt) };
      delete out.keyframes['text.content'];
      continue;
    }
    for (const k of prop === 'scale' ? ['scale', 'scaleY'] : KEYS[prop] || [prop]) out.keyframes[k] = [{ t: 0, v: valueAt(c, k, lt), ease: 'linear' }];
  }
  return out;
}

const renamed = new WeakMap(); // layer -> Map(prefix -> the layer with ids of its own)
/** Two uses of one pre-comp must not share layer ids: put `prefix` before every id that is a layer's. */
function withIds(c, prefix, ids) {
  let by = renamed.get(c);
  if (!by) renamed.set(c, (by = new Map()));
  if (by.has(prefix)) return by.get(prefix);
  const swap = (v) => (typeof v === 'string' && ids.has(v) ? prefix + v : v);
  const out = { ...c, id: prefix + c.id, name: `${prefix}${c.name || c.kind}`, from0: c.from0 || c };
  if (c.parentId) out.parentId = swap(c.parentId);
  if (c.matte?.id) out.matte = { ...c.matte, id: swap(c.matte.id) };
  if (c.ik?.target) out.ik = { ...c.ik, target: swap(c.ik.target) };
  if (c.light?.source) out.light = { ...c.light, source: swap(c.light.source) };
  if (c.gfx) out.gfx = c.gfx.map((e) => (e.params && Object.values(e.params).some((v) => swap(v) !== v) ? { ...e, params: Object.fromEntries(Object.entries(e.params).map(([k, v]) => [k, swap(v)])) } : e));
  by.set(prefix, out);
  return out;
}

export const anyCollapsed = (clips, t) => clips.some((c) => c.collapse && c.kind === 'compound' && !c.hidden && t >= c.start && t < clipEnd(c) && !collapseBlock(c));

/**
 * { tracks, clips, opened } with the collapsed pre-comps on screen at t opened up (opened: them).
 * inside(clip, clips, T, fn): run fn where the pre-comp's own expressions work.
 */
export function openCollapsed(tracks, clips, t, inside, depth = 0) {
  const opened = [], outClips = [], added = new Map();
  for (const c of clips) {
    const next = clips.find((n) => n.trackId === c.trackId && n.transitionIn?.type && Math.abs(n.start - clipEnd(c)) < 0.05);
    if (!(c.collapse && c.kind === 'compound' && c.nested && !c.hidden && t >= c.start && t < clipEnd(c)) || next || depth > 3 || collapseBlock(c)) {
      outClips.push(c);
      continue;
    }
    const lt = t - c.start, T = sourceTimeAt(c, lt), shift = t - T;
    if (pastEnd(c.nested, T)) continue;
    const prefix = `${c.id}/`;
    const dim = Math.max(0, Math.min(1, valueAt(c, 'opacity', lt))) * fade(c, lt) * (c.dim ?? 1);
    opened.push(c);
    // still there for its layers to follow
    outClips.push({ ...c, kind: 'null', nested: undefined, hidden: true, solo: false });
    inside(c, T, () => {
      let own = { tracks: c.nested.tracks, clips: withEssentials(c) };
      if (anyCollapsed(own.clips, T)) own = openCollapsed(own.tracks, own.clips, T, inside, depth + 1);
      const ids = new Set(own.clips.map((x) => x.id));
      const soloed = own.clips.some((x) => x.solo) || own.tracks.some((x) => x.solo);
      const outer = tracks.find((x) => x.id === c.trackId);
      for (const x of own.clips) {
        if (x.kind === 'audio' || x.kind === 'camera') continue; // (the camera outside looks at them)
        const track = own.tracks.find((y) => y.id === x.trackId);
        const made = withIds(bake(x, Math.max(0, Math.min(x.duration, T - x.start))), prefix, ids);
        outClips.push({
          ...made, start: x.start + shift, trackId: prefix + x.trackId, parentId: made.parentId || c.id, dim: (x.dim ?? 1) * dim,
          hidden: !!x.hidden || !!track?.hidden || (soloed && !x.solo && !track?.solo), solo: !!(c.solo || outer?.solo), guide: !!(x.guide || c.guide),
        });
      }
      if (!added.has(c.trackId)) added.set(c.trackId, []);
      added.get(c.trackId).push(...own.tracks.filter((y) => y.type !== 'audio').map((y) => ({ ...y, id: prefix + y.id, hidden: false, solo: false })));
    });
  }
  return { tracks: tracks.flatMap((y) => [y, ...(y.hidden ? [] : added.get(y.id) || [])]), clips: outClips, opened };
}

function fade(c, lt) {
  const f = c.fade;
  let k = 1;
  if (f?.in > 0 && lt < f.in) k *= Math.max(0, lt / f.in);
  if (f?.out > 0 && c.duration - lt < f.out) k *= Math.max(0, (c.duration - lt) / f.out);
  return k;
}
