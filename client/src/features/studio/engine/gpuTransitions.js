/*
 * The door to the GPU transitions (transitions/): small, because draw.js always loads it. The shaders
 * come with the first transition that needs them; until one can be drawn, a dissolve stands in.
 */
import { GPU_TRANSITIONS } from './catalog';

const IDS = new Set(GPU_TRANSITIONS.map((t) => t.id));
export const isGpuTransition = (type) => IDS.has(type);

let mod = null, loading = null;
const listeners = new Set();
const ready = () => listeners.forEach((fn) => fn());
/** fn() when more transitions can be drawn than before. Returns unsubscribe(). */
export function onTransitionReady(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function load() {
  loading ||= import('./transitions').then((m) => {
    m.setOnReady(ready);
    mod = m;
    ready();
    return m;
  }).catch((e) => {
    loading = null; // offline: tried again the next time
    console.warn('[transitions] not loaded:', e.message);
  });
  return loading;
}

let none = null; // nothing on that side of the clip
const orNone = (img) => {
  if (img) return img;
  if (!none) {
    none = document.createElement('canvas');
    none.getContext('2d');
  }
  return none;
};
const sized = (img, W, H) => {
  if (img === none && (none.width !== W || none.height !== H)) (none.width = W), (none.height = H);
  return img;
};

export function drawGpuTransition(ctx, type, A, B, p, W, H, o) {
  const plain = (img, alpha = 1) => {
    if (!img || alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.drawImage(img, 0, 0, W, H);
    ctx.restore();
  };
  if (p <= 0) return plain(A);
  if (p >= 1) return plain(B);
  const w = Math.round(W), h = Math.round(H);
  if (!mod) load();
  let r = null;
  try {
    r = mod?.render(type, sized(orNone(A), w, h), sized(orNone(B), w, h), p, w, h, o);
  } catch (e) {
    console.warn(`[transitions] ${type}:`, e.message);
  }
  if (!r) {
    plain(A, B ? 1 : 1 - p);
    return plain(B, p);
  }
  // a clip on its own comes out of nothing, or goes into it: the scene around the pieces does too
  const alone = Math.min(A ? 1 : p / 0.15, B ? 1 : (1 - p) / 0.15, 1);
  ctx.save();
  ctx.globalAlpha *= alone;
  ctx.drawImage(r.canvas, r.x, r.y, w, h, 0, 0, W, H);
  ctx.restore();
  // the pieces kind joins the plain shots at both ends
  if (p < 0.05) plain(A, 1 - p / 0.05);
  if (p > 0.95) plain(B, (p - 0.95) / 0.05);
}

const typesIn = (clips, out = new Set()) => {
  for (const c of clips || []) {
    for (const tr of [c.transitionIn, c.transitionOut]) if (isGpuTransition(tr?.type)) out.add(tr.type);
    if (c.nested) typesIn(c.nested.clips, out);
  }
  return out;
};
/** Make every shader the project uses. */
export async function prepareTransitions(doc) {
  const types = typesIn(doc?.clips);
  if (types.size) await (await load())?.prepare([...types]);
}
