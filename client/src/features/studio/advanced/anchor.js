/*
 * Anchor point maths, for the aligner window, the inspector's grid and the marker on the preview.
 *
 * ax / ay is the anchor's offset from the middle of the layer's *uncropped* picture, as a fraction
 * of the frame. People mean the part they can see, so everything here works from the visible bounds
 * the compositor last drew: "centre" of a cropped clip is the centre of what is left of it.
 */
import { useStudio } from '../store';
import * as ops from '../ops';
import { ease, frameSize, rawValueAt, sectionOff, setBaseValue, valueAt } from '../model';
import { getPlayer } from '../engine/player';
import { commitComp, compAt, toCompTime } from './comp';

const S = useStudio.getState;

/** The nine spots of a layer's bounds: [u, v, label], u and v in 0..1. */
export const SPOTS = [
  [0, 0, 'Top left'], [0.5, 0, 'Top'], [1, 0, 'Top right'],
  [0, 0.5, 'Left'], [0.5, 0.5, 'Centre'], [1, 0.5, 'Right'],
  [0, 1, 'Bottom left'], [0.5, 1, 'Bottom'], [1, 1, 'Bottom right'],
];
const NO_ANCHOR = ['audio', 'camera', 'light'];

/** Whether a clip has an anchor that does something (its Motion section may be switched off). */
export const hasAnchor = (clip) => !!clip && !NO_ANCHOR.includes(clip.kind) && !sectionOff(clip, 'motion');

/** The composition the editor shows and the selected layer in it, at the playhead. */
export function anchorTarget(st = S()) {
  if (!st.doc) return null;
  const path = st.compPath;
  const comp = compAt(st.doc, path);
  const id = st.selection[st.selection.length - 1];
  const clip = id && comp.clips.find((c) => c.id === id);
  if (!hasAnchor(clip)) return null;
  const lt = Math.max(0, Math.min(clip.duration, toCompTime(comp, st.time) - clip.start));
  const { width: W, height: H } = frameSize(st.doc.settings);
  return { path: comp.path, clip, lt, W, H };
}

/** A layout entry's visible bounds relative to the anchor's zero point, in frame fractions. */
export function entryBounds(e, clip, lt, lw, lh) {
  // 3D layers: the entry is their outline on screen, which says nothing about the flat layer
  if (!e || !lw || !lh || e.three) return null;
  const ax = valueAt(clip, 'ax', lt), ay = valueAt(clip, 'ay', lt);
  return { x0: e.x0 / lw + ax, x1: e.x1 / lw + ax, y0: e.y0 / lh + ay, y1: e.y1 / lh + ay };
}

export function anchorBounds(tg) {
  const p = getPlayer();
  return entryBounds(p?.layout?.find((x) => x.id === tg.clip.id), tg.clip, tg.lt, p?.layoutSize?.w, p?.layoutSize?.h);
}

const spotAt = (b, u, v) => [b.x0 + u * (b.x1 - b.x0), b.y0 + v * (b.y1 - b.y0)];

/** Is the anchor (ax, ay) on spot (u, v) of the bounds? (to within a pixel) */
export function onSpot(b, u, v, ax, ay, W, H) {
  if (!b) return false;
  const [x, y] = spotAt(b, u, v);
  return Math.abs(x - ax) * W < 0.75 && Math.abs(y - ay) * H < 0.75;
}

/** The spot nearest to (ax, ay) when it is within `px` frame pixels, as [ax, ay], or null. */
export function snapSpot(b, ax, ay, W, H, px) {
  if (!b) return null;
  let best = null, dist = px;
  for (const [u, v] of SPOTS) {
    const [x, y] = spotAt(b, u, v);
    const d = Math.hypot((x - ax) * W, (y - ay) * H);
    if (d <= dist) { dist = d; best = [x, y]; }
  }
  return best;
}

/** The scale the layer is drawn at: its own, times Pan & zoom (kenBurns). */
function drawnScale(clip, lt, key = 'scale') {
  const k = clip.kenBurns;
  const own = valueAt(clip, key, lt);
  if (!k) return own;
  const p = ease('easeInOut', Math.max(0, Math.min(1, lt / clip.duration)));
  return own * (k.from.scale + (k.to.scale - k.from.scale) * p);
}

/**
 * Put the anchor of `id` at (ax, ay) in the draft `d`. `from` is the clip as it was before (a drag
 * passes the same one every time, so nothing adds up). keep: the position moves the other way, so
 * the picture doesn't jump. An animated position moves as a whole, so the move the user made stays
 * the same; only when the anchor itself is animated do both get a keyframe at the playhead.
 */
export function writeAnchor(d, id, from, { ax, ay, lt, W, H, keep = true }) {
  const clip = d.clips.find((c) => c.id === id);
  if (!clip) return;
  const animated = !!(from.keyframes?.ax?.length || from.keyframes?.ay?.length);
  ops.setAnimated(d, id, 'ax', ax, lt);
  ops.setAnimated(d, id, 'ay', ay, lt);
  if (!keep) return;
  // what the anchor change does on screen: R · S · Δanchor
  const sc = drawnScale(from, lt), scY = drawnScale(from, lt, 'scaleY');
  const rot = (valueAt(from, 'rotation', lt) * Math.PI) / 180;
  const vx = (ax - valueAt(from, 'ax', lt)) * W * sc * (from.transform?.flipH ? -1 : 1);
  const vy = (ay - valueAt(from, 'ay', lt)) * H * scY * (from.transform?.flipV ? -1 : 1);
  const move = { x: (vx * Math.cos(rot) - vy * Math.sin(rot)) / W, y: (vx * Math.sin(rot) + vy * Math.cos(rot)) / H };
  for (const key of ['x', 'y']) {
    const frames = from.keyframes?.[key];
    if (frames?.length && !animated) clip.keyframes[key] = frames.map((f) => ({ ...f, v: f.v + move[key] }));
    else if (frames?.length) ops.setAnimated(d, id, key, rawValueAt(from, key, lt) + move[key], lt);
    else setBaseValue(clip, key, (from.transform[key] ?? 0) + move[key]);
  }
}

/** Move the selected layer's anchor to (ax, ay) as one undo step. */
export function setAnchor(ax, ay, keep = true) {
  const tg = anchorTarget();
  if (!tg) return;
  const { clip, lt, W, H } = tg;
  if (clip.locked) { S().notify('The layer is locked'); return; }
  commitComp(tg.path, (cd) => writeAnchor(cd, clip.id, clip, { ax, ay, lt, W, H, keep }));
}

/** Snap the anchor to a spot of the visible bounds: u, v in 0..1 (0.5, 0.5 = centre). */
export function anchorToSpot(u, v, keep = true) {
  const tg = anchorTarget();
  if (!tg) return S().notify('Select a layer first');
  const b = anchorBounds(tg);
  if (b) return setAnchor(...spotAt(b, u, v), keep);
  // nothing drawn to measure (or a 3D layer): its own middle is still known
  if (u === 0.5 && v === 0.5) return setAnchor(0, 0, keep);
  return S().notify(S().doc && getPlayer()?.layout?.some((e) => e.id === tg.clip.id)
    ? 'Corners and edges work on 2D layers. Type the anchor in pixels instead.'
    : 'Move the playhead over the layer so its bounds are known');
}
