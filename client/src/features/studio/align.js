/*
 * Align and distribute the selected clips on the canvas (the header's align bar).
 *
 * Works from what is actually drawn: each clip's box as the compositor laid it out for the
 * current frame (size, scale and rotation included), so "left" puts the visible left edge on the
 * frame's left edge, whatever the clip is. Positions are written at the playhead, so animated
 * clips get a keyframe there, as when a clip is dragged on the preview.
 *
 *   one clip            aligns to the frame
 *                       (or to the social media guide's safe area: `to: 'safe'`)
 *   several clips       aligns to the frame, or to the selection's own bounds (`to: 'selection'`)
 *   three or more       can also be distributed evenly
 */
import { useOpenStudio as useStudio } from './store';
import * as ops from './ops';
import { valueAt } from './model';
import { getPlayer } from './engine/player';
import { toFrame } from './layoutSpace';
import { CAPTIONS_ID } from './captions';
import { activeGuide, safeRect } from '@framity/shared/studio/guides';

const S = () => useStudio.getState();

/** Axis-aligned bounds of a layout entry, in frame pixels. */
export function boundsOf(e) {
  const pts = [[e.x0, e.y0], [e.x1, e.y0], [e.x1, e.y1], [e.x0, e.y1]];
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const [x, y] of pts) {
    const [px, py] = toFrame(e, x, y);
    l = Math.min(l, px); r = Math.max(r, px); t = Math.min(t, py); b = Math.max(b, py);
  }
  return { l, t, r, b, cx: (l + r) / 2, cy: (t + b) / 2, w: r - l, h: b - t };
}

/** The selected clips that are on screen right now, with their boxes. */
function selectedBoxes() {
  const p = getPlayer();
  const { selection, doc } = S();
  if (!p || !doc) return { items: [], W: 1, H: 1, missing: 0 };
  const W = p.layoutSize?.w || 1, H = p.layoutSize?.h || 1;
  const ids = selection.filter((id) => id !== CAPTIONS_ID);
  const items = [];
  for (const id of ids) {
    const clip = doc.clips.find((c) => c.id === id);
    const track = clip && doc.tracks.find((t) => t.id === clip.trackId);
    if (!clip || track?.locked) continue;
    const entry = p.layout.find((e) => e.id === id);
    if (entry) items.push({ clip, box: boundsOf(entry) });
  }
  return { items, W, H, missing: ids.length - items.length };
}

/** Clips that can be aligned: selected, visual, and on screen at the playhead. */
export function alignableCount() {
  return selectedBoxes().items.length;
}

/** Move each clip by (dx, dy) frame pixels, at the playhead, as one undo step. */
function moveBy(moves, W, H) {
  const now = S().time;
  S().commit((d) => {
    for (const { clip, dx, dy } of moves) {
      if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) continue;
      const lt = now - clip.start;
      const c = d.clips.find((x) => x.id === clip.id);
      if (!c) continue;
      if (dx) ops.setAnimated(d, c.id, 'x', round(valueAt(c, 'x', lt) + dx / W), lt);
      if (dy) ops.setAnimated(d, c.id, 'y', round(valueAt(c, 'y', lt) + dy / H), lt);
    }
  });
}
const round = (v) => Math.round(v * 100000) / 100000;

function nothingToAlign(missing) {
  S().notify(missing ? 'Move the playhead over the selected clip to align it.' : 'Select a text, sticker, image or video clip to align it.', 'error');
}

/**
 * mode: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom' | 'center'
 * to:   'frame' (default) | 'selection' (several clips: line them up with each other) |
 *       'safe' (the free area of the project's social media guide)
 */
export function align(mode, to = 'frame') {
  const { items, W, H, missing } = selectedBoxes();
  if (!items.length) return nothingToAlign(missing);
  const useSel = to === 'selection' && items.length > 1;
  const guide = to === 'safe' && activeGuide(S().doc);
  const safe = guide && safeRect(guide);
  // the composition's frame: inside a pre-comp smaller than the canvas (layer bounds), its own area,
  // not the whole canvas (that would move the layers out of what the comp shows)
  const win = getPlayer()?.openWindow?.();
  const fr = win ? { l: win.x * W, t: win.y * H, r: (win.x + win.w) * W, b: (win.y + win.h) * H } : { l: 0, t: 0, r: W, b: H };
  const fw = fr.r - fr.l, fh = fr.b - fr.t;
  const ref = safe ? { l: fr.l + safe.l * fw, t: fr.t + safe.t * fh, r: fr.l + safe.r * fw, b: fr.t + safe.b * fh } : useSel
    ? items.reduce((a, { box }) => ({ l: Math.min(a.l, box.l), t: Math.min(a.t, box.t), r: Math.max(a.r, box.r), b: Math.max(a.b, box.b) }), { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity })
    : fr;
  const rcx = (ref.l + ref.r) / 2, rcy = (ref.t + ref.b) / 2;
  const moves = items.map(({ clip, box }) => {
    let dx = 0, dy = 0;
    if (mode === 'left') dx = ref.l - box.l;
    if (mode === 'right') dx = ref.r - box.r;
    if (mode === 'hcenter' || mode === 'center') dx = rcx - box.cx;
    if (mode === 'top') dy = ref.t - box.t;
    if (mode === 'bottom') dy = ref.b - box.b;
    if (mode === 'vcenter' || mode === 'center') dy = rcy - box.cy;
    return { clip, dx, dy };
  });
  moveBy(moves, W, H);
}

/** Equal gaps between the selected clips, along 'h' or 'v' (needs three or more). */
export function distribute(axis) {
  const { items, W, H, missing } = selectedBoxes();
  if (!items.length) return nothingToAlign(missing);
  if (items.length < 3) return S().notify('Select three or more clips to distribute them.', 'error');
  const h = axis === 'h';
  const lo = (b) => (h ? b.l : b.t), size = (b) => (h ? b.w : b.h);
  const sorted = [...items].sort((a, b) => lo(a.box) - lo(b.box));
  const start = lo(sorted[0].box);
  const end = Math.max(...sorted.map(({ box }) => lo(box) + size(box)));
  const gap = (end - start - sorted.reduce((n, { box }) => n + size(box), 0)) / (sorted.length - 1);
  let at = start;
  const moves = sorted.map(({ clip, box }) => {
    const d = at - lo(box);
    at += size(box) + gap;
    return { clip, dx: h ? d : 0, dy: h ? 0 : d };
  });
  moveBy(moves, W, H);
}
