/*
 * Tracking & AI in Advanced mode: run an analysis (engine/track/analyze.js) on a footage layer
 * and turn the result into ordinary keyframes, the way After Effects applies track data:
 *   Track Motion      -> a null that follows the point (parent anything to it)
 *   Two-point track   -> a null that follows, turns and scales
 *   Corner pin        -> a Corner Pin effect on the chosen layer (screen replacement)
 *   Warp Stabilizer   -> counter-motion keyframes on the footage itself
 *   Face tracking     -> an animated mask (outline) or nulls (eyes, nose, mouth…)
 *   Roto Brush        -> an animated mask around the object
 *   Track mask        -> a mask's path follows the surface under it
 * Results are in the footage's source frame (u, v 0..1); uvToComp maps them through the layer's
 * fit, transform and parents into comp pixels at each moment.
 */
import { useStudio } from '../store';
import { frameSize, valueAt } from '../model';
import { runTask } from '../actions';
import { apply, mul, parentMatrix, trs, layerPose } from '../engine/layerMath';
import { applyH, fitHomography } from '../engine/track/klt';
import { FACE_FEATURES, analyzeStabilize, rotoBrush, trackFace, trackPlanar, trackPoints } from '../engine/track/analyze';
import { makeEffect } from '../engine/gfx/effects';
import { commitComp, compAt, newLayer, toCompTime } from './comp';


const S = useStudio.getState;

/** How big the layer's media is drawn before its transform (comp pixels), as the compositor does. */
export function drawnSize(clip, media, W, H) {
  const box = clip.box || { x: 0, y: 0, w: 1, h: 1 };
  const bw = box.w * W, bh = box.h * H;
  const sw = media?.width || W, sh = media?.height || H;
  let fx = bw / sw, fy = bh / sh;
  const fit = clip.fit || 'contain';
  if (fit === 'contain') fx = fy = Math.min(fx, fy);
  else if (fit === 'cover') fx = fy = Math.max(fx, fy);
  else if (fit === 'width') fy = fx;
  else if (fit === 'height') fx = fy;
  return { dw: sw * fx, dh: sh * fy };
}

/** A point of the source frame (u, v) -> comp pixels, at layer time lt. */
export function uvToComp(clips, clip, media, lt, u, v, W, H) {
  const { dw, dh } = drawnSize(clip, media, W, H);
  const p = layerPose(clip, lt, W, H);
  const M = mul(parentMatrix(clips, clip, clip.start + lt, W, H), trs(p.cx, p.cy, p.rot, p.sx, p.sy));
  return apply(M, -dw / 2 + u * dw - p.ax, -dh / 2 + v * dh - p.ay);
}

/** Source (u, v) -> the layer's mask space (-0.5..0.5 of the drawn, cropped picture). */
function uvToMask(clip, u, v) {
  const c = clip.crop || { l: 0, t: 0, r: 0, b: 0 };
  return [(u - c.l) / Math.max(0.05, 1 - c.l - c.r) - 0.5, (v - c.t) / Math.max(0.05, 1 - c.t - c.b) - 0.5];
}
function maskToUv(clip, x, y) {
  const c = clip.crop || { l: 0, t: 0, r: 0, b: 0 };
  return [(x + 0.5) * (1 - c.l - c.r) + c.l, (y + 0.5) * (1 - c.t - c.b) + c.t];
}

// ---- picking points in the viewer ----------------------------------------------------------

/** Ask for n clicks on the layer in the viewer. Resolves [[u, v]] in source space, or null (Esc). */
export function pickPoints(clipId, labels) {
  return new Promise((resolve) => {
    const out = [];
    let unsub = null;
    const next = () => {
      if (out.length === labels.length) {
        unsub?.();
        return resolve(out);
      }
      S().notify(`Click ${labels[out.length]} in the viewer (${out.length + 1} of ${labels.length}). Esc cancels.`);
      S().setCanvasTool({
        type: 'pick',
        clipId,
        onPick: (u, v) => {
          out.push([u, v]);
          // the viewer clears the tool after a pick: ask for the next one a tick later
          setTimeout(next, 0);
        },
      });
    };
    // Esc (or another tool) ends the picking
    unsub = useStudio.subscribe((s, prev) => {
      if (prev.canvasTool?.type === 'pick' && prev.canvasTool.clipId === clipId && s.canvasTool !== prev.canvasTool && s.canvasTool?.type !== 'pick') {
        setTimeout(() => {
          if (S().canvasTool?.type !== 'pick' && out.length < labels.length) {
            unsub?.();
            resolve(null);
          }
        }, 0);
      }
    });
    next();
  });
}

// ---- helpers -------------------------------------------------------------------------------

function context(clipId) {
  const st = S();
  const comp = compAt(st.doc, st.compPath);
  const clip = comp.clips.find((c) => c.id === clipId);
  const media = clip && st.doc.media.find((m) => m.id === clip.mediaId);
  const { width: W, height: H } = frameSize(st.doc.settings);
  const fps = st.doc.settings.fps || 30;
  const lt = clip ? Math.max(0, Math.min(clip.duration - 1 / fps, toCompTime(comp, st.time) - clip.start)) : 0;
  return { comp, path: comp.path, clip, media, W, H, fps, lt };
}

function needFootage(ctx) {
  if (!ctx.clip || ctx.clip.kind !== 'video') {
    S().notify('Select a video layer to track', 'error');
    return false;
  }
  return true;
}

/** A null layer at the top with position (and rotation / scale) keyframes, on the footage's time span. */
function nullWith(cd, comp, name, clip, keys) {
  const id = newLayer(cd, comp, 'null', null);
  const n = cd.clips.find((c) => c.id === id);
  n.name = name;
  n.start = clip.start;
  n.duration = clip.duration;
  n.keyframes = keys;
  return id;
}

/** Keyframes from samples [[lt, value]], thinned where the motion is a straight line. */
function keysOf(samples, tol = 1e-4) {
  if (samples.length <= 2) return samples.map(([t, v]) => ({ t, v, ease: 'linear' }));
  const out = [samples[0]];
  for (let i = 1; i < samples.length - 1; i++) {
    const a = out[out.length - 1], b = samples[i], c = samples[i + 1];
    const k = (b[0] - a[0]) / Math.max(1e-9, c[0] - a[0]);
    if (Math.abs(a[1] + (c[1] - a[1]) * k - b[1]) > tol) out.push(b);
  }
  out.push(samples[samples.length - 1]);
  return out.map(([t, v]) => ({ t, v, ease: 'linear' }));
}

const range = (ctx) => ({ from: ctx.lt, to: ctx.clip.duration, fps: ctx.fps });

// ---- the actions ---------------------------------------------------------------------------

/** Track Motion: one point (or two: position, rotation and scale) -> a null that follows it. */
export async function trackMotion(clipId, twoPoint = false) {
  const ctx = context(clipId);
  if (!needFootage(ctx)) return;
  const pts = await pickPoints(clipId, twoPoint ? ['the first feature', 'the second feature'] : ['the feature to follow (a high-contrast spot)']);
  if (!pts) return;
  await runTask(twoPoint ? 'Two-point track' : 'Track motion', async (progress, signal) => {
    const tracks = await trackPoints(ctx.clip, pts, { ...range(ctx), onProgress: (p) => progress(p), signal });
    const fresh = context(clipId);
    if (!fresh.clip) return;
    const { clip, media, W, H, comp } = fresh;
    const at = (track, i) => {
      const [lt, u, v] = track.data[i];
      return uvToComp(comp.clips, clip, media, lt, u, v, W, H);
    };
    const n = tracks[0].data.length;
    const xs = [], ys = [], rs = [], ss = [];
    let a0 = 0, d0 = 1;
    for (let i = 0; i < n; i++) {
      const lt = tracks[0].data[i][0];
      let [x, y] = at(tracks[0], i);
      if (twoPoint) {
        const [x2, y2] = at(tracks[1], i);
        const ang = Math.atan2(y2 - y, x2 - x), d = Math.hypot(x2 - x, y2 - y);
        if (i === 0) (a0 = ang), (d0 = d || 1);
        rs.push([lt, ((ang - a0) * 180) / Math.PI]);
        ss.push([lt, d / d0]);
        x = (x + x2) / 2;
        y = (y + y2) / 2;
      }
      xs.push([lt, (x - W / 2) / W]);
      ys.push([lt, (y - H / 2) / H]);
    }
    const keys = { x: keysOf(xs), y: keysOf(ys) };
    if (twoPoint) {
      keys.rotation = keysOf(rs, 0.01);
      keys.scale = keysOf(ss);
    }
    const id = commitComp(fresh.path, (cd, c) => nullWith(cd, c, twoPoint ? 'Track (2-point)' : 'Track Point', clip, keys));
    if (id) S().select([id]);
    const lost = tracks.some((t) => (t.conf ?? 1) < 0.2);
    S().notify(`Tracked ${n} frames. Parent layers to the new null to make them follow.${lost ? ' The point was partly lost: check the end of the track.' : ''}`);
  });
}

/** Corner pin (planar): four corners of a flat surface -> a Corner Pin on the chosen layer. */
export async function trackCornerPin(clipId, targetId) {
  const ctx = context(clipId);
  if (!needFootage(ctx)) return;
  const pts = await pickPoints(clipId, ['the top-left corner', 'the top-right corner', 'the bottom-right corner', 'the bottom-left corner']);
  if (!pts) return;
  await runTask('Corner pin track', async (progress, signal) => {
    const data = await trackPlanar(ctx.clip, pts, { ...range(ctx), onProgress: (p) => progress(p), signal });
    const fresh = context(clipId);
    if (!fresh.clip) return;
    const { clip, media, W, H, comp } = fresh;
    const corner = { ul: [], ur: [], lr: [], ll: [] };
    for (const [lt, quad] of data) {
      const names = ['ul', 'ur', 'lr', 'll'];
      quad.forEach(([u, v], k) => corner[names[k]].push([lt, uvToComp(comp.clips, clip, media, lt, u, v, W, H)]));
    }
    commitComp(fresh.path, (cd, c) => {
      let target = targetId && cd.clips.find((x) => x.id === targetId);
      if (!target) {
        const id = newLayer(cd, c, 'color', null);
        target = cd.clips.find((x) => x.id === id);
        target.name = 'Screen (replace me)';
      }
      // the pinned layer fills the frame; the Corner Pin bends that frame onto the surface
      target.fit = 'fill';
      target.box = { x: 0, y: 0, w: 1, h: 1 };
      target.transform = { ...target.transform, x: 0, y: 0, scale: 1, scaleY: undefined, rotation: 0, ax: 0, ay: 0 };
      for (const k of ['x', 'y', 'scale', 'scaleY', 'rotation', 'ax', 'ay']) delete target.keyframes?.[k];
      const e = makeEffect('cornerPin');
      target.gfx = [...(target.gfx || []), e];
      target.keyframes ||= {};
      for (const [name, list] of Object.entries(corner)) {
        target.keyframes[`gfx.${e.id}.${name}X`] = keysOf(list.map(([t, p]) => [clip.start + t - target.start, p[0]]), 0.05);
        target.keyframes[`gfx.${e.id}.${name}Y`] = keysOf(list.map(([t, p]) => [clip.start + t - target.start, p[1]]), 0.05);
      }
    });
    S().notify(`Corner pin tracked over ${data.length} frames`);
  });
}

/** Warp Stabilizer: smooth the camera path, keyframe the counter-motion and the zoom that hides the edges. */
export async function warpStabilize(clipId, smoothness = 50) {
  const ctx = context(clipId);
  if (!needFootage(ctx)) return;
  await runTask('Warp Stabilizer', async (progress, signal) => {
    const { data, zoom } = await analyzeStabilize(ctx.clip, { from: 0, to: ctx.clip.duration, fps: ctx.fps, smoothness, onProgress: (p) => progress(p), signal });
    const fresh = context(clipId);
    if (!fresh.clip || !data.length) return;
    const { W, H, media } = fresh;
    commitComp(fresh.path, (cd) => {
      const c = cd.clips.find((x) => x.id === clipId);
      const base = { x: valueAt(c, 'x', 0), y: valueAt(c, 'y', 0), r: valueAt(c, 'rotation', 0), s: valueAt(c, 'scale', 0), sy: valueAt(c, 'scaleY', 0) };
      const uneven = base.s !== base.sy;
      const { dw, dh } = drawnSize(c, media, W, H);
      for (const k of ['x', 'y', 'rotation', 'scale', 'scaleY']) delete c.keyframes?.[k];
      c.keyframes ||= {};
      c.keyframes.x = keysOf(data.map(([lt, dx]) => [lt, base.x + (dx * dw * base.s * zoom) / W]));
      c.keyframes.y = keysOf(data.map(([lt, , dy]) => [lt, base.y + (dy * dh * base.sy * zoom) / H]));
      c.keyframes.rotation = keysOf(data.map(([lt, , , dr]) => [lt, base.r + dr]), 0.01);
      c.keyframes.scale = keysOf(data.map(([lt, , , , ds]) => [lt, base.s * zoom * ds]));
      if (uneven) c.keyframes.scaleY = keysOf(data.map(([lt, , , , ds]) => [lt, base.sy * zoom * ds]));
    });
    S().notify(`Stabilized (scaled ${Math.round((zoom - 1) * 100)}% to hide the moving edges)`);
  });
}

/** Face tracking: the face outline as an animated mask, or nulls on the eyes, nose, mouth… */
export async function faceTrack(clipId, mode = 'outline') {
  const ctx = context(clipId);
  if (!needFootage(ctx)) return;
  await runTask('Face tracking', async (progress, signal) => {
    const { data } = await trackFace(ctx.clip, { ...range(ctx), onProgress: (p) => progress(p), signal });
    const found = data.filter((d) => d[1]);
    if (!found.length) return S().notify('No face found from the playhead on', 'error');
    const fresh = context(clipId);
    if (!fresh.clip) return;
    const { clip, media, W, H, comp } = fresh;
    if (mode === 'outline') {
      commitComp(fresh.path, (cd) => {
        const c = cd.clips.find((x) => x.id === clipId);
        const pathAt = (oval) => oval.map(([u, v]) => {
          const [x, y] = uvToMask(c, u, v);
          return { x, y, ix: 0, iy: 0, ox: 0, oy: 0 };
        });
        const id = Math.random().toString(36).slice(2, 8);
        c.masks = [...(c.masks || []), { id, name: 'Face', mode: 'add', inverted: false, points: pathAt(found[0][1]), feather: 12, opacity: 1, expansion: 0 }];
        c.keyframes ||= {};
        c.keyframes[`mask.${id}.path`] = found.map(([lt, oval]) => ({ t: lt, v: pathAt(oval), ease: 'linear' }));
      });
      S().notify(`Face mask tracked over ${found.length} frames. Turn on Inverted to blur or grade around it.`);
      return;
    }
    commitComp(fresh.path, (cd, c) => {
      for (const [name] of FACE_FEATURES) {
        const xs = [], ys = [];
        for (const [lt, , feats] of found) {
          const [px, py] = uvToComp(comp.clips, clip, media, lt, feats[name][0], feats[name][1], W, H);
          xs.push([lt, (px - W / 2) / W]);
          ys.push([lt, (py - H / 2) / H]);
        }
        nullWith(cd, c, `Face: ${name}`, clip, { x: keysOf(xs), y: keysOf(ys) });
      }
    });
    S().notify(`Added ${FACE_FEATURES.length} face feature nulls`);
  });
}

/** Resample a closed outline to n points evenly along its length. */
export function resample(pts, n) {
  const loop = [...pts, pts[0]];
  const seg = [];
  let total = 0;
  for (let i = 1; i < loop.length; i++) {
    const d = Math.hypot(loop[i][0] - loop[i - 1][0], loop[i][1] - loop[i - 1][1]);
    seg.push(d);
    total += d;
  }
  const out = [];
  let i = 0, acc = 0;
  for (let k = 0; k < n; k++) {
    const target = (k / n) * total;
    while (i < seg.length - 1 && acc + seg[i] < target) acc += seg[i++];
    const f = seg[i] ? (target - acc) / seg[i] : 0;
    out.push([loop[i][0] + (loop[i + 1][0] - loop[i][0]) * f, loop[i][1] + (loop[i + 1][1] - loop[i][1]) * f]);
  }
  return out;
}

/** Turn and rotate outline b so its points line up with a's (masks morph point to point). */
export function alignLoop(a, b) {
  const area = (p) => p.reduce((s, q, i) => s + (p[(i + 1) % p.length][0] - q[0]) * (p[(i + 1) % p.length][1] + q[1]), 0);
  if (Math.sign(area(a)) !== Math.sign(area(b))) b = [...b].reverse();
  let best = 0, bestD = Infinity;
  for (let s = 0; s < b.length; s++) {
    let d = 0;
    for (let i = 0; i < a.length; i += 2) d += Math.hypot(a[i][0] - b[(i + s) % b.length][0], a[i][1] - b[(i + s) % b.length][1]);
    if (d < bestD) (bestD = d), (best = s);
  }
  return b.map((_, i) => b[(i + best) % b.length]);
}

/** Roto Brush: click the subject; the AI finds its outline on every frame -> an animated mask. */
export async function rotoBrushLayer(clipId) {
  const ctx = context(clipId);
  if (!needFootage(ctx)) return;
  const seed = await pickPoints(clipId, ['the subject to separate']);
  if (!seed) return;
  await runTask('Roto Brush', async (progress, signal) => {
    // 15 frames a second is plenty for the mask's keyframes (it morphs in between)
    const { data } = await rotoBrush(ctx.clip, seed[0], { from: ctx.lt, to: ctx.clip.duration, fps: Math.min(15, ctx.fps), onProgress: (p) => progress(p), signal });
    const N = 64;
    let prev = null;
    const frames = [];
    for (const [lt, outline] of data) {
      if (!outline || outline.length < 3) continue;
      let loop = resample(outline, N);
      if (prev) loop = alignLoop(prev, loop);
      prev = loop;
      frames.push([lt, loop]);
    }
    if (!frames.length) return S().notify('The Roto Brush found nothing there. Click right on the subject.', 'error');
    const fresh = context(clipId);
    if (!fresh.clip) return;
    commitComp(fresh.path, (cd) => {
      const c = cd.clips.find((x) => x.id === clipId);
      const toPath = (loop) => loop.map(([u, v]) => {
        const [x, y] = uvToMask(c, u, v);
        return { x, y, ix: 0, iy: 0, ox: 0, oy: 0 };
      });
      const id = Math.random().toString(36).slice(2, 8);
      c.masks = [...(c.masks || []), { id, name: 'Roto', mode: 'add', inverted: false, points: toPath(frames[0][1]), feather: 3, opacity: 1, expansion: 0 }];
      c.keyframes ||= {};
      c.keyframes[`mask.${id}.path`] = frames.map(([lt, loop]) => ({ t: lt, v: toPath(loop), ease: 'linear' }));
      // Refine Edge snaps the rough outline to hair and soft edges
      if (!c.gfx?.some((e) => e.type === 'refineEdge')) c.gfx = [...(c.gfx || []), makeEffect('refineEdge')];
    });
    S().notify(`Roto Brush: subject separated on ${frames.length} frames (a mask named Roto). Duplicate the layer and invert the mask to work on the background.`);
  });
}

/** Track a mask: its path follows the surface under it (planar track of the mask's area). */
export async function trackMask(clipId, maskId) {
  const ctx = context(clipId);
  if (!needFootage(ctx)) return;
  const mask = ctx.clip.masks?.find((m) => m.id === maskId);
  if (!mask) return;
  const pts0 = valueAt(ctx.clip, `mask.${maskId}.path`, ctx.lt);
  if (!pts0?.length) return;
  const uv = pts0.map((p) => maskToUv(ctx.clip, p.x, p.y));
  const xs = uv.map((p) => p[0]), ys = uv.map((p) => p[1]);
  const pad = 0.01;
  const quad = [[Math.min(...xs) - pad, Math.min(...ys) - pad], [Math.max(...xs) + pad, Math.min(...ys) - pad], [Math.max(...xs) + pad, Math.max(...ys) + pad], [Math.min(...xs) - pad, Math.max(...ys) + pad]]
    .map(([u, v]) => [Math.max(0, Math.min(1, u)), Math.max(0, Math.min(1, v))]);
  await runTask(`Track ${mask.name}`, async (progress, signal) => {
    const data = await trackPlanar(ctx.clip, quad, { ...range(ctx), onProgress: (p) => progress(p), signal });
    const fresh = context(clipId);
    if (!fresh.clip || !data.length) return;
    commitComp(fresh.path, (cd) => {
      const c = cd.clips.find((x) => x.id === clipId);
      const key = `mask.${maskId}.path`;
      const at = (H, p) => {
        const map = (x, y) => uvToMask(c, ...applyH(H, maskToUv(c, x, y)));
        const [x, y] = map(p.x, p.y);
        const [ix, iy] = map(p.x + (p.ix || 0), p.y + (p.iy || 0));
        const [ox, oy] = map(p.x + (p.ox || 0), p.y + (p.oy || 0));
        return { x, y, ix: ix - x, iy: iy - y, ox: ox - x, oy: oy - y };
      };
      const before = (c.keyframes?.[key] || []).filter((f) => f.t < ctx.lt - 1e-4);
      const tracked = data.map(([lt, corners]) => {
        const H = fitHomography(quad, corners) || [1, 0, 0, 0, 1, 0, 0, 0, 1];
        return { t: lt, v: pts0.map((p) => at(H, p)), ease: 'linear' };
      });
      c.keyframes ||= {};
      c.keyframes[key] = [...before, ...tracked];
    });
    S().notify(`${mask.name} tracked over ${data.length} frames`);
  });
}

/** For tests: lets the apply step run without the viewer. */
export const _internals = { keysOf, uvToMask, maskToUv };
