/*
 * Content-Aware Fill (After Effects): remove the object inside a mask from a video layer.
 * Frames stream through a window of ±12 frames; each frame's hole is filled from its neighbours
 * aligned by the background's motion (engine/track/fill.js), the result is encoded on this device
 * and placed as a fill layer right above the source, masked to the hole, like AE's fill layer.
 */
import { useStudio } from '../store';
import { makeClip, valueAt } from '../model';
import { importFile } from '../media';
import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, canEncodeVideo } from 'mediabunny';
import { goodFeatures, invertH, lkTrackChecked, pyramid, ransac, toGray } from '../engine/track/klt';
import { dilate, fillFrame, mulH, rasterize } from '../engine/track/fill';
import { layerFrames } from '../engine/track/analyze';
import { commitComp, compAt, layerOrder, placeOnTop, restack } from './comp';
import { done, fail, work } from './job';

const S = useStudio.getState;
const R = 12; // frames looked at on each side
const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** The mask's outline at layer time lt, flattened (curves sampled), in source uv space. */
function maskOutlineUv(clip, mask, lt) {
  const pts = valueAt(clip, `mask.${mask.id}.path`, lt) || mask.points;
  const c = clip.crop || { l: 0, t: 0, r: 0, b: 0 };
  const uv = (x, y) => [(x + 0.5) * (1 - c.l - c.r) + c.l, (y + 0.5) * (1 - c.t - c.b) + c.t];
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const p0 = [a.x, a.y], p1 = [a.x + (a.ox || 0), a.y + (a.oy || 0)], p2 = [b.x + (b.ix || 0), b.y + (b.iy || 0)], p3 = [b.x, b.y];
    const curved = a.ox || a.oy || b.ix || b.iy;
    const steps = curved ? 10 : 1;
    for (let k = 0; k < steps; k++) {
      const t = k / steps, m = 1 - t;
      const x = m * m * m * p0[0] + 3 * m * m * t * p1[0] + 3 * m * t * t * p2[0] + t * t * t * p3[0];
      const y = m * m * m * p0[1] + 3 * m * m * t * p1[1] + 3 * m * t * t * p2[1] + t * t * t * p3[1];
      out.push(uv(x, y));
    }
  }
  return out;
}

/** Background motion from frame A to B (pyramids), ignoring the hole: a homography A -> B. */
function backgroundMotion(A, B, hole, w) {
  const feats = goodFeatures(A[0], { x0: 4, y0: 4, x1: A[0].w - 5, y1: A[0].h - 5 }, 220, 10).filter(([x, y]) => !hole[Math.round(y) * w + Math.round(x)]);
  const src = [], dst = [];
  for (const [x, y] of feats) {
    const r = lkTrackChecked(A, B, x, y);
    if (r.ok) (src.push([x, y]), dst.push([r.x, r.y]));
  }
  return (src.length >= 8 && ransac(src, dst, 'homography', 1.5)?.model) || I3;
}

/**
 * Fill the object inside `maskId` on a video layer, from layer time `from` to `to`.
 * method 'object': from other frames, then spread; 'edge': spread the edges only (fast, still shots).
 */
export async function contentAwareFill(clipId, maskId, { method = 'object', from, to } = {}, job = null) {
  const st = S();
  const comp = compAt(st.doc, job?.path ?? st.compPath);
  const path = comp.path;
  const clip = comp.clips.find((c) => c.id === clipId);
  const mask = clip?.masks?.find((m) => m.id === maskId);
  if (!clip || clip.kind !== 'video' || !mask) return fail(job, 'Draw a mask around the object on a video layer first');
  const media = st.doc.media.find((m) => m.id === clip.mediaId);
  const fps = st.doc.settings.fps || 30;
  const wa = comp.holder.workArea?.end > comp.holder.workArea?.start ? comp.holder.workArea : null;
  const a = from ?? (wa ? Math.max(0, wa.start - clip.start) : 0);
  const b = to ?? (wa ? Math.min(clip.duration, wa.end - clip.start) : clip.duration);
  if (!(b > a)) return fail(job, 'The work area doesn’t cover this layer');
  const width = Math.min(1280, media?.width || 1280);

  return work('Content-Aware Fill', job, async (progress, signal) => {
    const buf = new Map(); // frame index -> { lt, rgba, w, h, hole, pyr, toNext }
    let count = 0, emitted = 0, filledFromTime = 0;
    let output = null, video = null, canvas = null, ctx2 = null;
    const total = Math.max(1, Math.round((b - a) * fps));

    const start = async (w, h) => {
      canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      ctx2 = canvas.getContext('2d');
      const codec = (await canEncodeVideo('avc', { width: w, height: h })) ? 'avc' : 'vp9';
      output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
      video = new CanvasSource(canvas, { codec, bitrate: Math.round(w * h * fps * 0.18) });
      output.addVideoTrack(video, { frameRate: fps });
      await output.start();
    };

    // H from frame i to frame j through the per-frame motions
    const between = (i, j) => {
      let H = I3;
      if (j > i) for (let k = i; k < j; k++) H = mulH(buf.get(k).toNext, H);
      else {
        for (let k = j; k < i; k++) H = mulH(buf.get(k).toNext, H);
        H = invertH(H) || I3;
      }
      return H;
    };

    const emit = async (i) => {
      const t = buf.get(i);
      let rgba = t.rgba;
      if (t.hole.some((v) => v)) {
        const neighbours = [];
        if (method === 'object') {
          for (let o = 1; o <= R; o++) for (const s of [i + o, i - o]) if (buf.has(s)) neighbours.push({ frame: buf.get(s), H: between(i, s) });
        }
        const r = fillFrame(t, neighbours);
        rgba = r.rgba;
        filledFromTime += r.fromTime;
      } else filledFromTime += 1;
      ctx2.putImageData(new ImageData(rgba, t.w, t.h), 0, 0);
      await video.add(emitted / fps, 1 / fps);
      emitted++;
      // the oldest frame nobody looks back to any more
      buf.delete(i - R);
      progress(0.05 + 0.9 * (emitted / total), `Frame ${emitted} / ${total}`);
    };

    let next = 0;
    for await (const f of layerFrames(clip, a, b, fps, width)) {
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      if (!f.canvas) continue;
      if (!output) await start(f.w, f.h);
      const img = f.canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, f.w, f.h);
      const poly = maskOutlineUv(clip, mask, f.lt).map(([u, v]) => [u * f.w, v * f.h]);
      // grown a little, so the object's soft edge goes too
      const hole = rasterize(poly, f.w, f.h, Math.max(2, Math.round(f.w * 0.006)));
      const entry = { lt: f.lt, rgba: img.data, w: f.w, h: f.h, hole, pyr: pyramid(toGray(img.data, f.w, f.h), f.w, f.h), toNext: I3 };
      const prev = buf.get(count - 1);
      if (prev && method === 'object') {
        prev.toNext = backgroundMotion(prev.pyr, entry.pyr, dilate(prev.hole, f.w, f.h, 4), f.w);
        prev.pyr = null; // only needed once
      }
      buf.set(count, entry);
      count++;
      while (next < count && count - 1 - next >= R) await emit(next++);
      if (count % 4 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    if (!output) throw new Error('No frames could be read from this clip');
    while (next < count) await emit(next++);
    await output.finalize();
    progress(0.97, 'Adding the fill layer');
    const blob = new Blob([output.target.buffer], { type: 'video/mp4' });
    const entry = await importFile(new File([blob], `${clip.name || 'Clip'} – fill.mp4`, { type: 'video/mp4' }));

    const made = commitComp(path, (cd, c, d) => {
      d.media.push(entry);
      const src = cd.clips.find((x) => x.id === clipId);
      if (!src) return;
      const fill = makeClip('video', {
        mediaId: entry.id, name: 'Content-Aware Fill', start: src.start + a, duration: emitted / fps, in: 0,
        fit: src.fit, box: structuredClone(src.box), crop: structuredClone(src.crop), transform: structuredClone(src.transform),
        parentId: src.parentId, threeD: src.threeD,
      });
      fill.audio = { ...fill.audio, volume: 0 };
      // the same transform animation, from the fill's own start
      for (const k of ['x', 'y', 'scale', 'scaleY', 'rotation', 'opacity', 'ax', 'ay', 'z', 'rx', 'ry']) {
        if (src.keyframes?.[k]) fill.keyframes[k] = src.keyframes[k].map((kf) => ({ ...kf, t: kf.t - a }));
      }
      // only the hole shows (with a soft edge), so the rest stays the original footage
      const mid = Math.random().toString(36).slice(2, 8);
      fill.masks = [{ ...structuredClone(mask), id: mid, name: 'Fill area', mode: 'add', inverted: false, feather: Math.max(mask.feather || 0, 8), expansion: Math.max(mask.expansion || 0, 6) }];
      const path0 = src.keyframes?.[`mask.${mask.id}.path`];
      if (path0) fill.keyframes[`mask.${mid}.path`] = path0.map((kf) => ({ ...kf, t: kf.t - a, v: structuredClone(kf.v) }));
      placeOnTop(cd, fill);
      // right above the source, not above everything
      const order = layerOrder(cd).filter((id) => id !== fill.id);
      order.splice(Math.max(0, order.indexOf(src.id)), 0, fill.id);
      restack(cd, order, [fill.id]);
      return fill.id;
    });
    const share = emitted ? filledFromTime / emitted : 0;
    return done(job, `Content-Aware Fill done (${emitted} frames). ${method === 'object' ? `${Math.round(share * 100)}% came from other frames` : 'Edge blend'}; the fill layer sits right above the clip.`, { ids: [made] });
  });
}

