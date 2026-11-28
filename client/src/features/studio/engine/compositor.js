/*
 * Renders one frame of a project into a 2D canvas. Shared by the preview and the export, so
 * what you see is what you get. Frame sources are injected:
 *   frames.frame(clip, sourceTime) -> drawable | null      (video clips)
 *   segment(clip, drawable, t)     -> { width, height, data } | null   (AI cutout)
 */
import { animatedState, clipEnd, ease, sourceTimeAt, valueAt } from '../model';
import { gifFrameAt } from '../media';
import { assetGif, assetImage, assetLottie, emojiKey } from './assets';
import { compositeOp, transitionWindow } from './catalog';
import { drawLensFlare, drawOverlay, drawShape, drawSocial, drawText, drawTransition, hash, stickerAnim } from './draw';
import { drawCaptions, drawWatermark } from './captionRender';
import { drawMotion } from './motion';
import { CAPTIONS_ID } from '../captions';
import { colorIsNeutral, effectiveColor } from './gl';

const MEDIA_KINDS = ['video', 'image', 'gif', 'lottie', 'compound', 'placeholder', 'color', 'overlay'];

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export class Compositor {
  constructor({ fx, frames, segment, luts }) {
    this.fx = fx;
    this.frames = frames;
    this.segment = segment || (() => null);
    this.luts = luts || (() => null);
    this.layers = [];
    this.scratch = null;
    this.smoothing = 'high';
  }

  layer(i, W, H) {
    let c = this.layers[i];
    if (!c) c = this.layers[i] = makeCanvas(W, H);
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    const ctx = c.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingQuality = this.smoothing;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.clearRect(0, 0, W, H);
    return { canvas: c, ctx };
  }

  /**
   * Draw `doc` at time `t`. Returns hit-test layout for the preview's handles:
   * [{ id, cx, cy, rot (rad), sx, sy, x0, y0, x1, y1 }] (local rect around the pivot).
   */
  render(ctx, doc, t, W, H, opts = {}) {
    const layout = [];
    // big video frames scaled down to the canvas: 'low' smoothing makes them shimmer and alias
    this.smoothing = opts.smoothing || 'high';
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = this.smoothing;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = opts.background || doc.settings?.background || '#000';
    if (opts.transparent) ctx.clearRect(0, 0, W, H);
    else ctx.fillRect(0, 0, W, H);
    if (!opts.captionsOnly) this.renderTracks(ctx, doc.tracks, doc.clips, t, W, H, layout, opts, 0, doc);
    if (!opts.noCaptions) {
      const box = drawCaptions(ctx, doc, t, W, H);
      if (box) layout.push({ id: CAPTIONS_ID, cx: (box.x0 + box.x1) / 2, cy: (box.y0 + box.y1) / 2, rot: 0, sx: 1, sy: 1, x0: (box.x0 - box.x1) / 2, y0: (box.y0 - box.y1) / 2, x1: (box.x1 - box.x0) / 2, y1: (box.y1 - box.y0) / 2, caption: true });
    }
    if (opts.watermark) drawWatermark(ctx, opts.watermark, W, H);
    ctx.restore();
    return layout;
  }

  renderTracks(ctx, tracks, clips, t, W, H, layout, opts, depth, doc) {
    const solo = tracks.some((tr) => tr.solo && tr.type !== 'audio');
    // bottom of the list draws first
    for (let i = tracks.length - 1; i >= 0; i--) {
      const track = tracks[i];
      if (track.type === 'audio' || track.hidden || (solo && !track.solo)) continue;
      const onTrack = clips.filter((c) => c.trackId === track.id).sort((a, b) => a.start - b.start);
      // a transition into clip B overlaps the end of the clip A before it
      let drawn = false;
      for (let k = 0; k < onTrack.length && !drawn; k++) {
        const B = onTrack[k];
        const tr = B.transitionIn;
        if (!tr?.type || !(tr.duration > 0)) continue;
        const A = onTrack[k - 1];
        if (!A || A.kind === 'adjustment' || B.kind === 'adjustment' || Math.abs(clipEnd(A) - B.start) > 0.05) continue;
        const win = transitionWindow(B.start, tr);
        if (t >= win.from && t < win.to) {
          const p = (t - win.from) / tr.duration;
          const la = this.layer(1 + depth * 3, W, H);
          const lb = this.layer(2 + depth * 3, W, H);
          this.drawClip(la.ctx, A, t, W, H, null, opts, depth, doc, true);
          this.drawClip(lb.ctx, B, t, W, H, layout, opts, depth, doc, true);
          ctx.save();
          ctx.globalCompositeOperation = compositeOp(B.blend);
          // live: playing in the preview, where weaker GPUs morph at a smaller size (paused + export: full)
          drawTransition(ctx, tr.type, la.canvas, lb.canvas, p, W, H, opts.preview && opts.playing ? { ...tr, live: true } : tr);
          ctx.restore();
          drawn = true;
        }
      }
      if (drawn) continue;
      for (let k = 0; k < onTrack.length; k++) {
        const clip = onTrack[k];
        if (!(t >= clip.start && t < clipEnd(clip))) continue;
        if (clip.kind === 'adjustment') {
          this.applyAdjustment(ctx, clip, t - clip.start, W, H, doc);
          continue;
        }
        // a transition at the clip's own start / end with no clip on the other side (from / to black)
        const solo = soloTransition(clip, onTrack[k - 1], onTrack[k + 1], t);
        if (solo) {
          const l = this.layer(1 + depth * 3, W, H);
          this.drawClip(l.ctx, clip, t, W, H, layout, opts, depth, doc, true);
          ctx.save();
          ctx.globalCompositeOperation = compositeOp(clip.blend);
          if (solo.side === 'in') drawTransition(ctx, solo.type, null, l.canvas, solo.p, W, H, solo.tr);
          else drawTransition(ctx, solo.type, l.canvas, null, solo.p, W, H, solo.tr);
          ctx.restore();
        } else this.drawClip(ctx, clip, t, W, H, layout, opts, depth, doc, false);
      }
    }
  }

  /** Adjustment layer: grade / effect everything drawn so far. */
  applyAdjustment(ctx, clip, local, W, H, doc) {
    const fx = this.fx;
    const color = effectiveColor(clip.color);
    const effects = effectMap(clip, local);
    const opacity = valueAt(clip, 'opacity', local);
    if (!fx || opacity <= 0) return;
    const src = ctx.canvas;
    const snapshot = this.scratchCanvas(W, H);
    snapshot.getContext('2d').drawImage(src, 0, 0);
    const lut = color.lutId ? this.luts(color.lutId, doc) : null;
    const out = fx.process(snapshot, W, H, { color, effects, lut, time: local });
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = 'source-over';
    if (effects.blur?.intensity) ctx.filter = `blur(${effects.blur.intensity * 30 * (H / 1080)}px)`;
    ctx.drawImage(out, 0, 0, W, H);
    ctx.restore();
    applyShakeFlare(ctx, effects, local, W, H, null);
  }

  scratchCanvas(W, H) {
    if (!this.scratch || this.scratch.width !== W || this.scratch.height !== H) this.scratch = makeCanvas(W, H);
    else this.scratch.getContext('2d').clearRect(0, 0, W, H);
    return this.scratch;
  }

  /** The drawable and its size for a media clip at time t, or null. */
  source(clip, t, W, H, opts, depth, doc) {
    const local = t - clip.start;
    switch (clip.kind) {
      case 'video': {
        const f = this.frames.frame(clip, Math.max(0, sourceTimeAt(clip, Math.max(-clip.in, local))));
        if (!f) return null;
        return { src: f, w: f.videoWidth || f.width, h: f.videoHeight || f.height };
      }
      case 'image': {
        const img = assetImage(clip.mediaId);
        return img ? { src: img, w: img.width, h: img.height } : null;
      }
      case 'gif': {
        const gif = assetGif(clip.mediaId);
        const bmp = gif && gifFrameAt(gif, sourceTimeAt(clip, local));
        return bmp ? { src: bmp, w: bmp.width, h: bmp.height } : null;
      }
      case 'lottie': {
        const c = assetLottie(clip.mediaId, sourceTimeAt(clip, local));
        return c ? { src: c, w: c.width, h: c.height } : null;
      }
      case 'compound': {
        if (depth > 3) return null;
        const l = this.layer(4 + depth * 3, W, H);
        this.renderTracks(l.ctx, clip.nested.tracks, clip.nested.clips, sourceTimeAt(clip, local) - clip.in, W, H, [], opts, depth + 1, doc);
        return { src: l.canvas, w: W, h: H };
      }
      case 'overlay': {
        // generated overlays (light leaks, dust, frames...)
        const l = this.layer(6 + depth * 3, W, H);
        drawOverlay(l.ctx, clip.overlay, local, W, H);
        return { src: l.canvas, w: W, h: H };
      }
      case 'color': {
        const c = this.layer(5 + depth * 3, 16, 16);
        c.ctx.fillStyle = clip.fill || '#222';
        c.ctx.fillRect(0, 0, 16, 16);
        return { src: c.canvas, w: W, h: H };
      }
      case 'placeholder': {
        if (!opts.preview) return null;
        const c = this.layer(5 + depth * 3, Math.round(W / 2), Math.round(H / 2));
        const w = c.canvas.width, h = c.canvas.height;
        c.ctx.fillStyle = 'rgba(255,107,53,0.12)';
        c.ctx.fillRect(0, 0, w, h);
        c.ctx.strokeStyle = 'rgba(255,107,53,0.9)';
        c.ctx.setLineDash([12, 8]);
        c.ctx.lineWidth = 4;
        c.ctx.strokeRect(4, 4, w - 8, h - 8);
        c.ctx.fillStyle = '#fff';
        c.ctx.font = `600 ${Math.round(h * 0.07)}px Inter, sans-serif`;
        c.ctx.textAlign = 'center';
        c.ctx.textBaseline = 'middle';
        c.ctx.fillText(clip.name || 'Drop media here', w / 2, h / 2);
        return { src: c.canvas, w: W, h: H };
      }
      default:
        return null;
    }
  }

  drawClip(ctx, clip, t, W, H, layout, opts, depth, doc, inTransition) {
    const local = t - clip.start;
    const lt = Math.max(0, Math.min(clip.duration, local));
    const { transform: tr, crop } = animatedState(clip, lt);
    tr.opacity *= fadeFactor(clip, lt);
    if (tr.opacity <= 0.001) return;
    const unit = H / 1080;
    const box = clip.box || { x: 0, y: 0, w: 1, h: 1 };
    const bx = box.x * W, by = box.y * H, bw = box.w * W, bh = box.h * H;
    let scale = tr.scale;
    let ox = tr.x * W, oy = tr.y * H;
    if (clip.kenBurns) {
      const k = ease('easeInOut', Math.max(0, Math.min(1, lt / clip.duration)));
      const { from, to } = clip.kenBurns;
      scale *= from.scale + (to.scale - from.scale) * k;
      ox += (from.x + (to.x - from.x) * k) * W;
      oy += (from.y + (to.y - from.y) * k) * H;
    }
    const effects = effectMap(clip, lt);
    const cx = bx + bw / 2 + ox;
    const cy = by + bh / 2 + oy;
    const rot = (tr.rotation * Math.PI) / 180;
    const sx = scale * (tr.flipH ? -1 : 1);
    const sy = scale * (tr.flipV ? -1 : 1);

    ctx.save();
    ctx.globalCompositeOperation = inTransition ? 'source-over' : compositeOp(clip.blend);
    ctx.globalAlpha *= Math.max(0, Math.min(1, tr.opacity));
    const fullBox = box.x === 0 && box.y === 0 && box.w === 1 && box.h === 1;
    if (!fullBox) {
      ctx.beginPath();
      ctx.rect(bx, by, bw, bh);
      ctx.clip();
    }

    if (!MEDIA_KINDS.includes(clip.kind)) {
      // text, stickers and shapes
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.scale(sx, sy);
      shakeOffset(ctx, effects, lt, unit);
      if (effects.blur?.intensity) ctx.filter = `blur(${effects.blur.intensity * 20 * unit}px)`;
      let size;
      if (clip.kind === 'text') size = drawText(ctx, clip.text, lt, clip.duration, unit);
      else if (clip.kind === 'motion') size = drawMotion(ctx, clip.motion, lt, clip.duration, unit, W, H);
      else size = this.drawSticker(ctx, clip, lt, unit);
      ctx.restore();
      if (layout && size) layout.push({ id: clip.id, cx, cy, rot, sx, sy, x0: -size.w / 2, y0: -size.h / 2, x1: size.w / 2, y1: size.h / 2 });
      return;
    }

    const s = this.source(clip, t, W, H, opts, depth, doc);
    if (!s || !s.w || !s.h) {
      ctx.restore();
      return;
    }
    const fit = ['compound', 'placeholder', 'color', 'overlay'].includes(clip.kind) ? 'fill' : clip.fit || 'contain';
    let fx = bw / s.w, fy = bh / s.h;
    if (fit === 'contain') fx = fy = Math.min(fx, fy);
    else if (fit === 'cover') fx = fy = Math.max(fx, fy);
    else if (fit === 'width') fy = fx;
    else if (fit === 'height') fx = fy;
    const dw = s.w * fx, dh = s.h * fy;

    // background fill behind the clip (vertical videos in a wide frame and the other way round)
    if (clip.bgFill && clip.bgFill.type !== 'none') {
      ctx.save();
      if (clip.bgFill.type === 'color') {
        ctx.fillStyle = clip.bgFill.color;
        ctx.fillRect(bx, by, bw, bh);
      } else {
        const img = clip.bgFill.type === 'image' ? assetImage(clip.bgFill.mediaId) : s.src;
        if (img) {
          const iw = img.videoWidth || img.width, ih = img.videoHeight || img.height;
          const k = Math.max(bw / iw, bh / ih) * (clip.bgFill.type === 'blur' ? 1.1 : 1);
          if (clip.bgFill.type === 'blur') ctx.filter = `blur(${(clip.bgFill.blur || 30) * unit}px) brightness(0.85)`;
          ctx.drawImage(img, bx + bw / 2 - (iw * k) / 2, by + bh / 2 - (ih * k) / 2, iw * k, ih * k);
        }
      }
      ctx.restore();
    }

    // grade / key / mask in WebGL at roughly the size it will be shown
    let drawable = s.src;
    let pw = s.w, ph = s.h;
    const color = effectiveColor(clip.color);
    const glFx = Object.keys(effects).some((k) => effects[k].gl && effects[k].intensity > 0);
    const seg = clip.cutout ? this.segment(clip, s.src, t) : null;
    const mosaic = mosaicAt(clip, lt);
    const needsGL = this.fx && (glFx || !colorIsNeutral(color) || clip.chroma?.enabled || (clip.mask && clip.mask.type !== 'none') || seg || mosaic.length);
    if (needsGL) {
      const k = Math.min(1, Math.max(0.1, (Math.max(dw, dh) * Math.abs(scale)) / Math.max(s.w, s.h)));
      pw = Math.max(16, Math.round(s.w * k));
      ph = Math.max(16, Math.round(s.h * k));
      const lut = color.lutId ? this.luts(color.lutId, doc) : null;
      drawable = this.fx.process(s.src, pw, ph, { color, effects, chroma: clip.chroma, mask: clip.mask, mosaic, lut, seg, time: lt });
    }

    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.scale(sx, sy);
    shakeOffset(ctx, effects, lt, unit);
    if (effects.blur?.intensity) ctx.filter = `blur(${effects.blur.intensity * 30 * unit}px)`;
    const cl = Math.max(0, Math.min(0.95, crop.l)), ct = Math.max(0, Math.min(0.95, crop.t));
    const cr = Math.max(0, Math.min(0.95 - cl, crop.r)), cb = Math.max(0, Math.min(0.95 - ct, crop.b));
    const srcX = cl * pw, srcY = ct * ph, srcW = pw * (1 - cl - cr), srcH = ph * (1 - ct - cb);
    const x0 = -dw / 2 + cl * dw, y0 = -dh / 2 + ct * dh;
    const w1 = dw * (1 - cl - cr), h1 = dh * (1 - ct - cb);
    ctx.drawImage(drawable, srcX, srcY, srcW, srcH, x0, y0, w1, h1);
    if (effects.glow?.intensity) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha *= effects.glow.intensity * 0.6;
      ctx.filter = `blur(${18 * unit}px)`;
      ctx.drawImage(drawable, srcX, srcY, srcW, srcH, x0, y0, w1, h1);
    }
    ctx.restore();
    if (effects.lensFlare?.intensity) {
      ctx.save();
      drawLensFlare(ctx, cx - (dw * scale) / 3, cy - (dh * scale) / 3, W, H, effects.lensFlare.intensity, lt);
      ctx.restore();
    }
    if (layout) layout.push({ id: clip.id, cx, cy, rot, sx, sy, x0, y0, x1: x0 + w1, y1: y0 + h1, media: true });
  }

  drawSticker(ctx, clip, t, unit) {
    const a = stickerAnim(clip.sticker?.anim || clip.shape?.anim, t, unit * 200);
    ctx.translate(a.dx, a.dy);
    ctx.rotate((a.rotation * Math.PI) / 180);
    ctx.scale(a.scale, a.scale);
    if (clip.kind === 'shape') {
      const w = (clip.shape.w || 300) * unit, h = (clip.shape.h || 300) * unit;
      drawShape(ctx, { ...clip.shape, strokeWidth: (clip.shape.strokeWidth || 0) * unit }, w, h);
      return { w, h };
    }
    const st = clip.sticker || {};
    if (st.type === 'social') return drawSocial(ctx, st.value, t, clip.duration, unit * 100);
    const size = (st.size || 220) * unit;
    // Twemoji artwork when it has loaded; the system emoji font until then (or if it can't)
    const art = assetImage(emojiKey(st.value || '⭐'));
    if (art) {
      ctx.drawImage(art, -size / 2, -size / 2, size, size);
      return { w: size * 1.1, h: size * 1.1 };
    }
    ctx.font = `${size}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(st.value || '⭐', 0, size * 0.05);
    return { w: size * 1.1, h: size * 1.1 };
  }
}

// ---- helpers -------------------------------------------------------------------------------

/** Opacity from the clip's fade in / fade out handles (seconds at each end). */
export function fadeFactor(clip, lt) {
  const f = clip.fade;
  if (!f) return 1;
  let k = 1;
  if (f.in > 0 && lt < f.in) k *= Math.max(0, lt / f.in);
  if (f.out > 0 && clip.duration - lt < f.out) k *= Math.max(0, (clip.duration - lt) / f.out);
  return k;
}

const touches = (a, b) => a && b && Math.abs(clipEnd(a) - b.start) < 0.05;

/**
 * A transition that plays against nothing: a clip's transitionIn with no clip right before it,
 * or its transitionOut with no clip right after it (or one whose own transitionIn takes over).
 */
export function soloTransition(clip, prev, next, t) {
  const tin = clip.transitionIn;
  if (tin?.type && tin.duration > 0 && (prev?.kind === 'adjustment' || !touches(prev, clip)) && t < clip.start + tin.duration) {
    return { side: 'in', type: tin.type, tr: tin, p: Math.max(0, (t - clip.start) / tin.duration) };
  }
  const tout = clip.transitionOut;
  const end = clipEnd(clip);
  if (tout?.type && tout.duration > 0 && !(touches(clip, next) && next.kind !== 'adjustment' && next.transitionIn?.type) && t >= end - tout.duration) {
    return { side: 'out', type: tout.type, tr: tout, p: Math.min(1, (t - (end - tout.duration)) / tout.duration) };
  }
  return null;
}

export function effectMap(clip, local) {
  const out = {};
  for (const e of clip.effects || []) {
    if (e.enabled === false) continue;
    const intensity = clip.keyframes?.[`fx.${e.id}`] ? valueAt(clip, `fx.${e.id}`, local) : e.intensity;
    const gl = ['glitch', 'vhs', 'grain', 'oldFilm', 'mirror', 'rgbSplit', 'zoomBlur', 'pixelate', 'invert', 'flash', 'vignette'].includes(e.type);
    const prev = out[e.type];
    out[e.type] = { intensity: Math.min(1.5, (prev?.intensity || 0) + intensity), params: e.params || {}, gl };
  }
  if (clip.kind === 'overlay' && clip.overlay) out.__overlay = clip.overlay;
  return out;
}

function shakeOffset(ctx, effects, t, unit) {
  const s = effects.shake?.intensity;
  if (!s) return;
  const f = Math.floor(t * 30);
  ctx.translate((hash(f) - 0.5) * 40 * s * unit, (hash(f + 99) - 0.5) * 40 * s * unit);
  ctx.rotate((hash(f + 7) - 0.5) * 0.04 * s);
}

function applyShakeFlare(ctx, effects, t, W, H) {
  if (effects.lensFlare?.intensity) drawLensFlare(ctx, W * 0.25, H * 0.25, W, H, effects.lensFlare.intensity, t);
}

/** Mosaic / blur regions at a local time (regions can follow a tracked path). */
export function mosaicAt(clip, t) {
  if (!clip.mosaic?.length) return [];
  return clip.mosaic.map((r) => {
    if (!r.track?.length) return r;
    let p = r.track[0];
    for (const q of r.track) if (q[0] <= t) p = q;
    const next = r.track.find((q) => q[0] > t);
    if (next && next[0] > p[0]) {
      const k = (t - p[0]) / (next[0] - p[0]);
      return { ...r, x: p[1] + (next[1] - p[1]) * k, y: p[2] + (next[2] - p[2]) * k };
    }
    return { ...r, x: p[1], y: p[2] };
  });
}

