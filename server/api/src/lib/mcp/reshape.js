// A project in another shape (16:9 -> 9:16…). Places are fractions of the frame, but most sizes are
// pixels of a 1080-high frame, so in a taller frame they come out larger. Here every layer is scaled
// back: a title keeps its size against the short side of the frame, and is made smaller only when it
// would no longer fit. The layers' own settings (text size, stroke, corners…) stay as they are.
//
//   growth   how much larger a layer is drawn in the new frame, before its scale is changed
//   goal     how much larger it should be
import { frameSize, valueAt } from '@framity/shared/studio/model';
import { compBox, fitFrame } from '@framity/shared/studio/comps';
import { MOTION_GRAPHICS } from '@framity/shared/studio/layerCatalog';
import { DEFAULT_STYLE } from '@framity/shared';
import { contentSize } from './safeArea.js';

const FULL = { x: 0, y: 0, w: 1, h: 1 };
const DRAWN = ['text', 'shape', 'sticker', 'motion'], PICTURES = ['video', 'image', 'gif', 'lottie', 'placeholder'];
const FILL = 0.95; // from here on a layer is meant to go from side to side
const ROOM = 0.92;
const SCALES = ['scale', 'scaleY'];
const isFull = (c) => c.kind === 'motion' && MOTION_GRAPHICS.find((m) => m.id === c.motion?.type)?.full;
const middle = (c) => { const b = c.box || FULL; return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; };

/** A property's value and all its keyframes, with their curve handles, through v * k + add. */
function change(c, key, k, add = 0) {
  if (k === 1 && !add) return;
  if (c.transform[key] != null) c.transform[key] = c.transform[key] * k + add;
  for (const f of c.keyframes?.[key] || []) {
    f.v = f.v * k + add;
    if (f.so !== undefined) f.so *= k;
    if (f.si !== undefined) f.si *= k;
  }
}

function sizeOf(doc, c, W, H) {
  if (c.kind === 'motion') {
    const box = MOTION_GRAPHICS.find((m) => m.id === c.motion?.type)?.box;
    return box ? { w: (box[0] * H) / 1080, h: (box[1] * H) / 1080 } : null;
  }
  if (c.kind === 'compound') return { w: (c.box?.w ?? 1) * W, h: (c.box?.h ?? 1) * H };
  return contentSize(doc, c, W, H, 0);
}

/** Change `doc` (in place) from the frame of `from` (settings) to the frame its settings say now. */
export function reshape(doc, from) {
  const { width: W0, height: H0 } = frameSize(from), { width: W, height: H } = frameSize(doc.settings);
  const unit = H / H0, wide = W / W0;
  const short = Math.min(W, H) / Math.min(W0, H0), cover = Math.max(wide, unit), whole = Math.min(wide, unit);

  /** The goal for a layer that is `w` × `h` px in the old frame. */
  const goalFor = (w, h, text) => {
    const across = w / W0 >= FILL, down = h / H0 >= FILL;
    if (!text) {
      if (across && down) return cover;
      if (across) return Math.max(short, wide);
      if (down) return Math.max(short, unit);
    }
    return Math.min(short, (ROOM * W) / Math.max(1, w), (ROOM * H) / Math.max(1, h));
  };

  /** Is it a background, or a bar from side to side? Those follow the frame, not the layers around them. */
  const spans = (c, w, h) => c.kind !== 'text' && (w / W0 >= FILL || h / H0 >= FILL);

  /** The layers of a composition were laid out to fit each other (cards, a scene): they stay one block, as large as fits. */
  function together(clips) {
    let box = null;
    for (const c of clips) {
      const size = c.kind === 'audio' || c.parentId || isFull(c) ? null : sizeOf(doc, c, W0, H0);
      if (!size) continue;
      const at = (key) => valueAt(c, key, c.duration / 2), m = middle(c);
      const w = size.w * Math.abs(at('scale')), h = size.h * Math.abs(at('scaleY'));
      if (spans(c, w, h) && c.kind !== 'compound') continue;
      const x = (m.x + at('x') - (at('ax') || 0) * at('scale')) * W0, y = (m.y + at('y') - (at('ay') || 0) * at('scaleY')) * H0;
      const b = { l: x - w / 2, r: x + w / 2, t: y - h / 2, b: y + h / 2 };
      box = box ? { l: Math.min(box.l, b.l), r: Math.max(box.r, b.r), t: Math.min(box.t, b.t), b: Math.max(box.b, b.b) } : b;
    }
    if (!box) return null;
    return { goal: goalFor(box.r - box.l, box.b - box.t, true), from: { x: (box.l + box.r) / 2 / W0, y: (box.t + box.b) / 2 / H0 }, to: { x: 0.5, y: 0.5 }, loose: true };
  }

  const comps = new Map(); // composition content -> its goal (a composition is changed once)
  function comp(nested) {
    if (comps.has(nested)) return comps.get(nested);
    const b = compBox(nested);
    if (!nested.frame) {
      comps.set(nested, null);
      layers(nested.clips, together(nested.clips));
      return null;
    }
    // a composition with a size of its own keeps its shape, and what is in it stays together
    const w0 = b.w * W0, h0 = b.h * H0, goal = goalFor(w0, h0, true);
    const w = w0 * goal, h = h0 * goal;
    const x = Math.min(Math.max((b.x + b.w / 2) * W - w / 2, 0), W - w), y = Math.min(Math.max((b.y + b.h / 2) * H - h / 2, 0), H - h);
    const frame = fitFrame({ x, y, w, h }, { w: W, h: H });
    if (frame) Object.assign(nested, { frame, ref: { w: W, h: H } });
    else {
      delete nested.frame;
      delete nested.ref;
    }
    comps.set(nested, goal);
    layers(nested.clips, { goal, from: { x: b.x + b.w / 2, y: b.y + b.h / 2 }, to: { x: (x + w / 2) / W, y: (y + h / 2) / H } });
    return goal;
  }

  function layers(clips, all) {
    const byId = new Map(clips.map((c) => [c.id, c])), done = new Map();
    // the places the layers had, before any box is changed
    const before = new Map(clips.map((c) => [c.id, middle(c)]));
    const parents = new Set(clips.map((c) => c.parentId).filter(Boolean));

    const visit = (c, depth) => {
      if (done.has(c.id)) return done.get(c.id);
      const parent = depth < 16 && c.parentId ? byId.get(c.parentId) : null;
      const up = parent ? visit(parent, depth + 1) : null;
      const was = before.get(c.id), old = c.kind === 'audio' ? null : sizeOf(doc, c, W0, H0);
      const most = (key) => Math.max(...[c.transform[key] ?? c.transform.scale ?? 1, ...(c.keyframes?.[key] || []).map((f) => f.v)].map(Math.abs));
      const inner = c.kind === 'compound' && c.nested ? comp(c.nested) : null;
      if (inner) c.box = { ...compBox(c.nested) };

      let growth = 1, fills = false;
      if (DRAWN.includes(c.kind)) {
        growth = unit;
        fills = !!isFull(c);
      } else if (inner) growth = inner;
      else if (PICTURES.includes(c.kind)) {
        const now = old && sizeOf(doc, c, W, H);
        growth = now ? now.w / old.w : whole;
        const w = old ? old.w * most('scale') : W0, h = old ? old.h * most('scaleY') : H0;
        // footage fits the frame by itself, also in a cell of a split screen
        fills = c.fit === 'fill' || w / W0 >= FILL || h / H0 >= FILL || (c.box && (c.box.w < 1 || c.box.h < 1));
      } else if (!['null', 'model'].includes(c.kind)) fills = true; // colours, overlays, cameras, whole compositions

      const group = all?.loose && old && c.kind !== 'compound' && spans(c, old.w * most('scale'), old.h * most('scaleY')) ? null : all;
      let goal;
      if (up) goal = up.goal;
      else if (group) goal = group.goal;
      else if (c.kind === 'null') goal = whole; // everything that hangs on it stays in the frame, in place
      else if (old) goal = goalFor(old.w * most('scale'), old.h * most('scaleY'), c.kind === 'text' || !!inner || parents.has(c.id));
      else goal = short;
      if (fills) goal = growth;

      const k = goal / growth / (up ? up.k : 1);
      if (!(fills && !up)) for (const key of SCALES) change(c, key, k);
      const now = middle(c);
      if (up) {
        const p0 = before.get(parent.id), p1 = middle(parent);
        const kx = (goal / up.k) / wide, ky = (goal / up.k) / unit;
        change(c, 'x', kx, (was.x - p0.x) * kx + p1.x - now.x);
        change(c, 'y', ky, (was.y - p0.y) * ky + p1.y - now.y);
      } else if (group && !fills) {
        const kx = group.goal / wide, ky = group.goal / unit;
        change(c, 'x', kx, (was.x - group.from.x) * kx + group.to.x - now.x);
        change(c, 'y', ky, (was.y - group.from.y) * ky + group.to.y - now.y);
      } else {
        change(c, 'x', 1, was.x - now.x);
        change(c, 'y', 1, was.y - now.y);
      }
      if (!fills || c.kind === 'video' || c.kind === 'image') {
        const ax = growth / wide, ay = growth / unit;
        change(c, 'ax', ax);
        change(c, 'ay', ay);
        if (c.ik?.tip) c.ik.tip = [c.ik.tip[0] * ax, c.ik.tip[1] * ay];
        // corners and mask edges are px of the frame, also on pictures that grew by another amount
        const edge = growth / unit;
        if (Math.abs(edge - 1) > 1e-6) {
          for (const corner of Object.keys(c.corners || {})) c.corners[corner] *= edge;
          for (const m of c.masks || []) for (const key of ['feather', 'expansion']) if (m[key]) m[key] *= edge;
          for (const [key, list] of Object.entries(c.keyframes || {})) {
            if (/^corner\.|^mask\..+\.(feather|expansion)$/.test(key)) for (const f of list) f.v *= edge;
          }
        }
      }
      const result = { goal, k: fills && !up ? 1 : k * (up ? up.k : 1) };
      done.set(c.id, result);
      return result;
    };
    for (const c of clips) visit(c, 0);
  }

  layers(doc.clips, null);
  // compositions in the library that nothing on the timeline plays
  for (const e of doc.comps || []) if (e.nested) comp(e.nested);
  if (doc.captions?.style) {
    const style = { ...DEFAULT_STYLE, ...doc.captions.style };
    doc.captions.style = { ...doc.captions.style, fontSize: Math.max(12, Math.round((style.fontSize * short) / unit)) };
  }
  return doc;
}

/** Layers whose look this can't promise: worth a look afterwards. */
export function hardToReshape(doc) {
  return doc.clips.filter((c) => valueAt(c, 'opacity', 0) !== undefined && (c.threeD || ['camera', 'light', 'model'].includes(c.kind) || ['position', 'scale', 'anchor'].some((k) => c.expr?.[k]?.code))).map((c) => c.id);
}
