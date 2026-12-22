/*
 * Auto layout: a box that lines up the layers inside it (a row, a column or a grid, with gaps and
 * padding) and can grow to fit them, so a card follows its words when they change.
 *
 * The box is a rectangle shape with `flow`; what is in it are the layers parented to it. Laying out
 * only moves their positions: every keyframe moves by the same amount, so a layer that slides in
 * still does, and ends in its place. Sizes come from the caller: the editor measures with the real
 * fonts (client: autoLayout.js) and does so on every change; the API estimates, and the editor
 * puts it right when it opens the project.
 *
 * Sizes, gaps and padding are px of a frame 1080 high, like a shape's own.
 */
import { clipEnd, frameSize, makeClip } from './model.js';
import { setParent } from './layers.js';
import * as ops from './ops.js';

export const FLOW_DIRS = [['row', 'Row'], ['column', 'Column'], ['grid', 'Grid']];
export const FLOW_ALIGNS = [['start', 'Start'], ['center', 'Centre'], ['end', 'End']];
export const FLOW_JUSTIFY = [...FLOW_ALIGNS, ['between', 'Spread out']];
export const FLOW_HUGS = [['both', 'Fit what is inside'], ['w', 'Fit the width'], ['h', 'Fit the height'], ['none', 'Fixed size']];
export const FLOW_DEFAULTS = { dir: 'column', gap: 24, padX: 40, padY: 40, align: 'center', justify: 'center', cols: 2, hug: 'both' };

export const canFlow = (clip) => clip?.kind === 'shape' && ['rect', 'roundRect'].includes(clip.shape?.type);
export const flowOf = (clip) => (clip?.flow && canFlow(clip) ? { ...FLOW_DEFAULTS, ...clip.flow } : null);
export const hasFlow = (clips) => !!clips?.some((c) => c.flow);

const NOT_LAID = new Set(['audio', 'null', 'camera', 'light', 'adjustment', 'model']);

/** The layers in the box, in their order. Hidden ones take no room. */
export function flowItems(clips, box) {
  const at = new Map((box.flow?.order || []).map((id, i) => [id, i]));
  return clips
    .filter((c) => c.parentId === box.id && !c.hidden && !c.flowSkip && !NOT_LAID.has(c.kind))
    .map((c, i) => [at.get(c.id) ?? 1e6 + i, c]).sort((a, b) => a[0] - b[0]).map(([, c]) => c);
}

/**
 * Where a value stands while the layer rests: the one it holds the longest, or its last. (The last
 * keyframe alone would be wrong for a layer that also leaves.)
 */
export function restValue(clip, key) {
  const keys = clip.keyframes?.[key];
  if (!keys?.length) return clip.transform?.[key] ?? (key === 'scaleY' ? restValue(clip, 'scale') : 0);
  const last = keys[keys.length - 1];
  let best = Math.max(0, clip.duration - last.t), v = last.v;
  for (let i = 1; i < keys.length; i++) {
    const long = keys[i].t - keys[i - 1].t;
    if (Math.abs(keys[i].v - keys[i - 1].v) < 1e-6 && long > best) (best = long), (v = keys[i].v);
  }
  return v;
}

/** The places of items [{ w, h }] in a box of w x h: { w, h, at: [{ x, y }] }, from the box's middle. */
export function layoutFlow(flow, items, box) {
  const f = { ...FLOW_DEFAULTS, ...flow };
  const n = items.length;
  const hugW = f.hug === 'both' || f.hug === 'w', hugH = f.hug === 'both' || f.hug === 'h';
  const sum = (l) => l.reduce((a, b) => a + b, 0), top = (l) => Math.max(0, ...l);
  // everything is a grid: a row is one of n columns, a column one of n rows
  const cols = f.dir === 'row' ? n : f.dir === 'column' ? 1 : Math.max(1, Math.min(n || 1, Math.round(f.cols) || 1));
  const rows = Math.ceil(n / Math.max(1, cols));
  const cw = Array.from({ length: cols }, (_, c) => top(items.filter((__, i) => i % cols === c).map((i) => i.w)));
  const rh = Array.from({ length: rows }, (_, r) => top(items.slice(r * cols, (r + 1) * cols).map((i) => i.h)));
  const need = { w: sum(cw) + f.gap * Math.max(0, cols - 1), h: sum(rh) + f.gap * Math.max(0, rows - 1) };
  const w = hugW ? need.w + 2 * f.padX : box.w, h = hugH ? need.h + 2 * f.padY : box.h;
  const inner = { w: w - 2 * f.padX, h: h - 2 * f.padY };
  // where tracks of the given sizes start, along one side
  const spread = (sizes, need1, room, how) => {
    const free = room - need1;
    const between = how === 'between' && sizes.length > 1 && free > 0;
    const gap = f.gap + (between ? free / (sizes.length - 1) : 0);
    let at = -room / 2 + (between || how === 'start' ? 0 : how === 'end' ? free : free / 2);
    return sizes.map((s) => {
      const from = at;
      at += s + gap;
      return from;
    });
  };
  // the main direction is spread as `justify` says; a single line fills the other side
  if (f.dir === 'row' && rows) rh[0] = Math.max(rh[0], inner.h);
  if (f.dir === 'column' && n) cw[0] = Math.max(cw[0], inner.w);
  const xs = spread(cw, sum(cw) + f.gap * (cols - 1), inner.w, f.dir === 'column' ? 'start' : f.justify);
  const ys = spread(rh, sum(rh) + f.gap * (rows - 1), inner.h, f.dir === 'row' ? 'start' : f.justify);
  const place = (from, size, own, how) => (how === 'start' ? from + own / 2 : how === 'end' ? from + size - own / 2 : from + size / 2);
  const at = items.map((it, i) => {
    const c = i % cols, r = Math.floor(i / cols);
    return {
      x: place(xs[c], cw[c], it.w, f.dir === 'row' ? 'center' : f.align),
      y: place(ys[r], rh[r], it.h, f.dir === 'column' ? 'center' : f.align),
    };
  });
  return { w: Math.max(1, w), h: Math.max(1, h), at };
}

const TOL = 0.25; // px: a smaller difference is rounding, not a change

/**
 * Lay out every box among `clips`. sizeOf(clip): { w, h } in px at 1080 before its scale, or null
 * when it isn't known (the layer then stays where it is). prev(id): the clip before this change,
 * to see what the user dragged: a layer dragged past its neighbour changes places with it.
 * Returns the same list when nothing moved, else a new one (changed clips are copies).
 */
export function layoutClips(clips, sizeOf, aspect, prev = null) {
  if (!hasFlow(clips)) return clips;
  const out = clips.slice();
  const at = new Map(out.map((c, i) => [c.id, i]));
  const get = (id) => out[at.get(id)];
  const copies = new Set();
  let changed = false;
  const own = (id) => {
    changed = true;
    if (!copies.has(id)) {
      out[at.get(id)] = structuredClone(get(id));
      copies.add(id);
    }
    return get(id);
  };
  const depth = (c, n = 0) => (c?.parentId && n < 32 ? depth(get(c.parentId), n + 1) : n);
  // boxes inside boxes: the innermost first, their size decides the rest
  const boxes = out.filter((c) => flowOf(c)).map((c) => [depth(c), c.id]).sort((a, b) => b[0] - a[0]);
  const W = 1080 * aspect;
  const spot = (c) => { // the middle of the layer, from the middle of its parent's own space
    const box = c.box || { x: 0, y: 0, w: 1, h: 1 };
    const sx = restValue(c, 'scale') * (c.transform.flipH ? -1 : 1), sy = restValue(c, 'scaleY') * (c.transform.flipV ? -1 : 1);
    return {
      x: (restValue(c, 'x') + box.x + box.w / 2 - 0.5 - (c.transform.ax || 0) * sx) * W,
      y: (restValue(c, 'y') + box.y + box.h / 2 - 0.5 - (c.transform.ay || 0) * sy) * 1080,
      sx: Math.abs(sx), sy: Math.abs(sy),
    };
  };
  for (const [, id] of boxes) {
    const flow = flowOf(get(id));
    let list = flowItems(out, get(id)).map((c) => {
      const size = sizeOf(c), s = spot(c);
      return size && { id: c.id, s, w: size.w * s.sx, h: size.h * s.sy };
    }).filter(Boolean);
    if (!list.length) continue;
    if (prev) {
      const before = prev(id);
      const same = before?.flow && JSON.stringify(before.flow) === JSON.stringify(get(id).flow);
      const moved = same && list.filter((i) => {
        const p = prev(i.id), c = get(i.id);
        return p?.parentId === id && (Math.abs(restValue(p, 'x') - restValue(c, 'x')) * W > 1 || Math.abs(restValue(p, 'y') - restValue(c, 'y')) * 1080 > 1);
      });
      // one layer was dragged: it takes the place it is nearest to
      if (moved?.length === 1 && list.length > 1) {
        const was = layoutFlow(flow, list, get(id).shape);
        const ax = (get(id).transform.ax || 0) * W, ay = (get(id).transform.ay || 0) * 1080;
        const [m] = moved, from = list.indexOf(m);
        const far = was.at.map((p) => Math.hypot(p.x - ax - m.s.x, p.y - ay - m.s.y));
        const to = far.indexOf(Math.min(...far));
        if (to !== from) {
          list = list.filter((i) => i !== m);
          list.splice(to, 0, m);
          own(id).flow.order = list.map((i) => i.id);
        }
      }
    }
    const box = get(id);
    const { w, h, at: places } = layoutFlow(flow, list, { w: box.shape.w || 300, h: box.shape.h || 300 });
    for (const [k, v] of [['w', w], ['h', h]]) {
      const key = `shape.${k}`, keys = box.keyframes?.[key];
      const rest = keys?.length ? restValue({ ...box, transform: box.shape }, key) : box.shape[k] || 300;
      if (Math.abs(rest - v) <= TOL) continue;
      const c = own(id);
      // a box that is animated open keeps opening, to its new size
      c.keyframes?.[key]?.forEach((f) => (f.v = rest > 0 ? (f.v * v) / rest : v));
      c.shape[k] = Math.round(v * 100) / 100;
    }
    // children sit around the box's anchor
    const ax = (box.transform.ax || 0) * W, ay = (box.transform.ay || 0) * 1080;
    list.forEach((item, i) => {
      for (const [k, d] of [['x', (places[i].x - ax - item.s.x) / W], ['y', (places[i].y - ay - item.s.y) / 1080]]) {
        if (Math.abs(d) * 1080 <= TOL) continue;
        const c = own(item.id);
        c.transform[k] = (c.transform[k] || 0) + d;
        c.keyframes?.[k]?.forEach((f) => (f.v += d));
      }
    });
  }
  return changed ? out : clips;
}

/** Turn a rectangle's auto layout on (with changes to it), or off with null. */
export function setFlow(cd, id, changes) {
  const c = cd.clips.find((x) => x.id === id);
  if (!canFlow(c)) return false;
  if (changes === null) delete c.flow;
  else c.flow = { ...FLOW_DEFAULTS, ...c.flow, ...changes };
  return true;
}

/**
 * Put layers into a new box behind them. bounds: where they are now, { x, y, w, h } in frame pixels.
 * look: the box's shape (fill, corners…). Returns the box's id.
 */
export function wrapInFlow(cd, ids, flow, { bounds, look = {}, name = 'Box', settings, time } = {}) {
  const list = ids.map((id) => cd.clips.find((c) => c.id === id)).filter(Boolean);
  if (!list.length) return null;
  const { width: W, height: H } = frameSize(settings || cd.settings);
  const start = Math.min(...list.map((c) => c.start)), end = Math.max(...list.map(clipEnd));
  const { radius, ...shape } = look;
  const px = H / 1080, f = { ...FLOW_DEFAULTS, ...flow };
  const parent = list.every((c) => c.parentId === list[0].parentId) ? list[0].parentId || null : null;
  const box = makeClip('shape', {
    name, duration: end - start,
    shape: { type: 'rect', w: bounds.w / px + 2 * f.padX, h: bounds.h / px + 2 * f.padY, fill: '#ffffff', stroke: '#ffffff', strokeWidth: 0, anim: 'none', ...shape },
    ...(radius ? { corners: { tl: radius, tr: radius, br: radius, bl: radius } } : {}),
  });
  box.start = start;
  box.transform.x = (bounds.x + bounds.w / 2) / W - 0.5;
  box.transform.y = (bounds.y + bounds.h / 2) / H - 0.5;
  // behind everything it holds: a track of its own under the lowest of them
  const lowest = Math.max(...list.map((c) => cd.tracks.findIndex((t) => t.id === c.trackId)));
  const track = ops.addTrack(cd, 'video', lowest + 1);
  box.trackId = track.id;
  cd.clips.push(box);
  const at = time ?? start;
  if (parent) setParent(cd, box.id, parent, at, W, H);
  for (const c of list) setParent(cd, c.id, box.id, at, W, H);
  // in the order they stand in now
  const main = f.dir === 'row' ? 'x' : 'y', other = main === 'x' ? 'y' : 'x';
  const order = [...list].sort((a, b) => {
    const d = restValue(a, main) - restValue(b, main);
    return (f.dir === 'grid' && Math.abs(d) < 0.06 ? 0 : d) || restValue(a, other) - restValue(b, other);
  }).map((c) => c.id);
  box.flow = { ...f, order };
  return box.id;
}
