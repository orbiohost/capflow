/*
 * Zooming in on what matters in a screen recording: points in time and in the picture become scale
 * and position keyframes, as screen recorders do on clicks. The editor finds the points in the
 * video itself (client: autoZoom.js); an assistant can give them.
 *
 * Points are { t: seconds into the layer, x, y: 0..1 across the picture }.
 */
export const ZOOM_DEFAULTS = { zoom: 1.8, speed: 0.8, hold: 1.6 };
const EASE = [0.45, 0, 0.15, 1];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Points close in time share one zoom, and the picture glides from one to the next. */
export function zoomGroups(points, { speed, hold }) {
  const out = [];
  for (const p of [...points].sort((a, b) => a.t - b.t)) {
    const g = out[out.length - 1], last = g?.[g.length - 1];
    if (last && p.t - last.t < (last.hold ?? hold) + speed * 2) {
      if (p.t - last.t > 0.15) g.push(p);
    } else out.push([p]);
  }
  return out;
}

/**
 * Put the zooms on a layer. size: its picture before scale, { w, h } as parts of the frame (1, 1 = it
 * fills it). The layer's place and size now are where it goes back to. The picture never leaves
 * a gap where it covered the frame before. Returns how many times it zooms in.
 */
export function applyZooms(clip, points, size, opts = {}) {
  const o = { ...ZOOM_DEFAULTS, ...opts };
  const list = points.filter((p) => p.t >= 0 && p.t < clip.duration - 0.1);
  if (!list.length) return 0;
  const box = clip.box || { x: 0, y: 0, w: 1, h: 1 };
  const t0 = clip.transform;
  const base = { x: t0.x || 0, y: t0.y || 0, s: t0.scale || 1 };
  const tall = t0.scaleY != null ? t0.scaleY / base.s : 1; // a stretched picture stays as stretched
  const keys = { x: [], y: [], scale: [] };
  const put = (t, at) => {
    const time = clamp(Math.round(t * 1000) / 1000, 0, clip.duration);
    for (const k of ['x', 'y', 'scale']) {
      const l = keys[k];
      if (l.length && time - l[l.length - 1].t < 0.02) l.pop();
      l.push({ t: time, v: Math.round((k === 'scale' ? at.s : at[k]) * 1e5) / 1e5, ease: EASE });
    }
  };
  const axis = (k, p, s) => {
    const c = (k === 'x' ? box.x + box.w / 2 : box.y + box.h / 2) - 0.5, full = (k === 'x' ? size.w : size.h * tall);
    const mid = c + base[k], half = (base.s * full) / 2;
    const lo = Math.max(-0.5, mid - half), hi = Math.min(0.5, mid + half); // the part of the frame it covers
    const want = (lo + hi) / 2 - (p[k] - 0.5) * full * s - c;
    return clamp(want, hi - (s * full) / 2 - c, lo + (s * full) / 2 - c);
  };
  const groups = zoomGroups(list, o);
  if (groups[0][0].t - o.speed * 0.75 > 0.05) put(0, base);
  groups.forEach((g, n) => {
    const at = (p) => {
      const s = base.s * (p.zoom ?? o.zoom);
      return { s, x: axis('x', p, s), y: axis('y', p, s) };
    };
    // it arrives just as it happens
    const before = keys.scale.length ? keys.scale[keys.scale.length - 1].t : 0;
    put(Math.max(before, g[0].t - o.speed * 0.75), base);
    put(Math.max(g[0].t + o.speed * 0.25, before + 0.1), at(g[0]));
    for (let i = 1; i < g.length; i++) {
      const move = Math.min(o.speed, (g[i].t - g[i - 1].t) * 0.8);
      put(g[i].t - move * 0.75, at(g[i - 1]));
      put(g[i].t + move * 0.25, at(g[i]));
    }
    const last = g[g.length - 1], out = last.t + (last.hold ?? o.hold);
    // the video ends while it is still looking: stay
    if (n === groups.length - 1 && out + o.speed > clip.duration) return;
    put(out, at(last));
    put(out + o.speed, base);
  });
  clip.keyframes = { ...clip.keyframes, ...keys };
  delete clip.keyframes.scaleY;
  if (t0.scaleY != null) clip.keyframes.scaleY = keys.scale.map((k) => ({ ...k, v: k.v * tall }));
  return groups.length;
}

/** Small changes that stay on one line and go along it: words being typed. */
function typing(changes, least) {
  const runs = [];
  for (const c of changes) {
    if (c.area >= least) continue;
    const r = runs[runs.length - 1], last = r?.[r.length - 1];
    if (last && c.t - last.t < 0.8 && Math.abs(c.y - r[0].y) < 0.015 && Math.abs(c.x - last.x) < 0.08) r.push(c);
    else runs.push([c]);
  }
  return runs.filter((r) => r.length > 5 && r[r.length - 1].t - r[0].t > 1).map((r) => {
    const xs = r.map((c) => c.x);
    return { t: r[0].t, end: r[r.length - 1].t, x: (Math.min(...xs) + Math.max(...xs)) / 2, y: r[0].y, weight: 0.3, n: r.length };
  });
}

/**
 * Where something happened in a recording. changes: [{ t, x, y, area }] per frame: the middle of
 * what changed since the frame before (0..1) and how much of the picture it was. Small spots are
 * the mouse passing, big ones a new page or a scroll; what is between is a click opening something.
 * Small spots that stay on one line for a while are words being typed.
 */
export function busyPoints(changes, { least = 0.0025, most = 0.3, apart = 0.22, pause = 1.3, limit = 40 } = {}) {
  const groups = [];
  for (const c of changes) {
    if (c.area < least || c.area > most) continue;
    const g = groups[groups.length - 1];
    if (g && c.t - g.end < pause && Math.hypot(c.x - g.x, c.y - g.y) < apart) {
      const w = Math.sqrt(c.area), all = g.weight + w;
      g.x += ((c.x - g.x) * w) / all;
      g.y += ((c.y - g.y) * w) / all;
      Object.assign(g, { weight: all, end: c.t, n: g.n + 1 });
    } else groups.push({ t: c.t, end: c.t, x: c.x, y: c.y, weight: Math.sqrt(c.area), n: 1 });
  }
  // a single flicker is nothing; the busiest ones when there are too many
  return [...groups.filter((g) => g.n > 1 || g.weight > 0.12), ...typing(changes, least)]
    .sort((a, b) => b.weight - a.weight).slice(0, limit).sort((a, b) => a.t - b.t)
    .map((g) => ({ t: g.t, x: g.x, y: g.y, hold: clamp(g.end - g.t + 0.8, 1.2, 6) }));
}
