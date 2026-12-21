/*
 * Pre-compose sizes: where the selected layers are on the canvas, so a new composition can be
 * just that big (After Effects' comp size, "pre-compose to the layer bounds").
 *
 * Read from the frame the viewer drew last (its layout), so nothing extra is rendered. With
 * `animation`, the bounds also cover where the position and scale keyframes take the layers.
 */
import { getPlayer } from './engine/player';
import { corners } from './layoutSpace';
import { frameSize } from './model';

const KEYS_X = ['x'], KEYS_Y = ['y'], KEYS_S = ['scale', 'scaleY'];

function span(clip, keys, now) {
  let lo = now, hi = now;
  for (const k of keys) for (const f of clip.keyframes?.[k] || []) {
    if (typeof f.v !== 'number') continue;
    lo = Math.min(lo, f.v);
    hi = Math.max(hi, f.v);
  }
  return [lo, hi];
}

/**
 * The selected layers' bounds in canvas pixels: { x, y, w, h, missing } (missing: layers that
 * aren't on screen at the playhead, so they couldn't be measured), or null when none could be.
 * doc: the open composition (its clips); ids: the layers.
 */
export function selectionBounds(doc, ids, { animation = true, padding = 0 } = {}) {
  const player = getPlayer();
  const { width: W, height: H } = frameSize(doc.settings);
  const lw = player?.layoutSize?.w || W, lh = player?.layoutSize?.h || H;
  const kx = W / lw, ky = H / lh;
  const byId = new Map((player?.layout || []).filter((e) => !e.nested).map((e) => [e.id, e]));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  let missing = 0;
  for (const id of ids) {
    const e = byId.get(id);
    const clip = doc.clips.find((c) => c.id === id);
    if (!e || !clip || clip.kind === 'audio') {
      if (clip && clip.kind !== 'audio') missing++;
      continue;
    }
    const pts = corners(e).map(([x, y]) => [x * kx, y * ky]);
    let a = Math.min(...pts.map((p) => p[0])), b = Math.min(...pts.map((p) => p[1]));
    let c = Math.max(...pts.map((p) => p[0])), d = Math.max(...pts.map((p) => p[1]));
    if (animation && clip.keyframes) {
      // scale keyframes grow the box around its centre; position keyframes slide it
      const tr = clip.transform || {};
      const s = Math.abs(tr.scale ?? 1) || 1;
      const [, sHi] = span(clip, KEYS_S, s);
      const grow = Math.max(1, Math.abs(sHi) / s);
      if (grow > 1) {
        const mx = (a + c) / 2, my = (b + d) / 2, hw = ((c - a) / 2) * grow, hh = ((d - b) / 2) * grow;
        [a, b, c, d] = [mx - hw, my - hh, mx + hw, my + hh];
      }
      const [xLo, xHi] = span(clip, KEYS_X, tr.x ?? 0);
      const [yLo, yHi] = span(clip, KEYS_Y, tr.y ?? 0);
      a += (xLo - (tr.x ?? 0)) * W;
      c += (xHi - (tr.x ?? 0)) * W;
      b += (yLo - (tr.y ?? 0)) * H;
      d += (yHi - (tr.y ?? 0)) * H;
    }
    x0 = Math.min(x0, a);
    y0 = Math.min(y0, b);
    x1 = Math.max(x1, c);
    y1 = Math.max(y1, d);
  }
  if (!(x1 > x0 && y1 > y0)) return null;
  const p = Math.max(0, padding || 0);
  // only what is on the canvas: a composition shows the canvas and nothing outside it
  const x = Math.max(0, Math.floor(x0 - p)), y = Math.max(0, Math.floor(y0 - p));
  const r = Math.min(W, Math.ceil(x1 + p)), btm = Math.min(H, Math.ceil(y1 + p));
  if (r - x < 2 || btm - y < 2) return null;
  return { x, y, w: r - x, h: btm - y, missing };
}

/** A w × h window centred on (cx, cy), slid inside the canvas. */
export function windowAround(cx, cy, w, h, W, H) {
  w = Math.min(W, Math.max(2, Math.round(w)));
  h = Math.min(H, Math.max(2, Math.round(h)));
  const x = Math.min(W - w, Math.max(0, Math.round(cx - w / 2)));
  const y = Math.min(H - h, Math.max(0, Math.round(cy - h / 2)));
  return { x, y, w, h };
}
