/*
 * Renders one frame of a project into a 2D canvas. Shared by the preview and the export, so
 * what you see is what you get. Frame sources are injected:
 *   frames.frame(clip, sourceTime) -> drawable | null      (video clips)
 *   segment(clip, drawable, t)     -> { width, height, data } | null   (AI cutout)
 */
import { soloTest } from './visibility';
import { CORNERS, SHAPE_OPERATORS, SHAPE_OPS, TEXT_NUMBERS, TEXT_PATH_KEYS, animatedState, clipEnd, ease, frameSize, hasGlass, scaleSplit, sectionOff, sourceTimeAt, valueAt } from '../model';
import { gifFrameAt } from '../media';
import { isMasked, isViewed, rotoAt } from './mattes';
import { footageOf, withAlpha } from './footage';
import { assetGif, assetImage, assetLottie, emojiKey } from './assets';
import { GL_EFFECTS, compositeOp, transitionWindow } from './catalog';
import { flatOutline, hasSoftPoints } from '@framity/shared/studio/maskShape';
import { cornerRect, drawLensFlare, drawOverlay, drawSocial, drawText, drawTransition, hash, stickerAnim, tracePath } from './draw';
import { drawCaptions, drawWatermark } from './captionRender';
import { drawMotion } from './motion';
import { perfProfile } from './perf';
import { LITE_ECHOES, LITE_SHUTTER, SAMPLED_FX } from './gpuGuard';
import { CAPTIONS_ID } from '../captions';
import { colorIsNeutral, createFx, effectiveColor } from './gl';
import { layerSize } from './layerSize';
import { liveAnimators } from './textAnimator';
import { CLONER_NUMBERS, cloneList, hasCloner } from '@framity/shared/studio/cloner';
import { IDENTITY, applyDir, decompose, invert, lumaFilter, lumaToAlpha, mul, parentMatrix, trs, turnOf } from './layerMath';
import { shapeWithOutlines } from '@framity/shared/studio/morph';
import { itemsAt, movedItems } from '@framity/shared/studio/shapeItems';
import { textAt, textMoves, restoreExprScope, setEffectDefs, setExprScope } from './expressions';
import { drawShapeLayer } from './shapeOps';
import { canvasPaint, isEmptyPaint, isGradient, paintColor } from './paint';

// colours / gradients that can be keyframed (keys `<obj>.<field>`), per kind
const PAINT_KEYS = { text: ['color', 'strokeColor', 'bgColor'], shape: ['fill', 'stroke'] };
/** `obj` with its keyframed paints at local time t (the same object when none are keyframed). */
function animatedPaints(clip, prefix, obj, fields, t) {
  if (!obj) return obj;
  let out = obj;
  for (const f of fields) {
    if (clip.keyframes?.[`${prefix}.${f}`]?.length || clip.expr?.[`${prefix}.${f}`]) {
      if (out === obj) out = { ...obj };
      out[f] = valueAt(clip, `${prefix}.${f}`, t);
    }
  }
  return out;
}
import { hookKeyOf, lookupHook, withEssentials } from '../advanced/essentials';
import { hasDabs, strokeBlend, strokePicture } from './paintStroke';
import { compFrame, pastEnd } from '@framity/shared/studio/comps';
import { gfxEngine } from './gfx/engine';
import { soundNow } from './soundFrame';
import { GFX_BY_TYPE, LIGHT_COST, effectParams, fxCost, isAnimatable, isPictureFx, paramKeys } from './gfx/effects';
import { lightOf } from './hdr';
import { movesAt, movesPicture } from '@framity/shared/studio/moves';
import { moveCuts, moveEffects } from './movePicture';
import { Renderer3D, flatLayer, is3D, load3D, needs3D, threeReady } from './three/scene3d';
import { liveCamera } from '@framity/shared/studio/layers';
import { Mix, drawProfile, freeMixes, mixesAll, needsMixer } from './mixer';
import { anyCollapsed, openCollapsed } from './collapse';

// effect("Gaussian Blur")("Blurriness") in an expression
setEffectDefs((e) => (GFX_BY_TYPE[e.type] ? { name: GFX_BY_TYPE[e.type].name, params: effectParams(GFX_BY_TYPE[e.type], e) } : null));

const MEDIA_KINDS = ['video', 'image', 'gif', 'lottie', 'compound', 'placeholder', 'color', 'overlay'];

// offscreen canvases: each nesting depth (compound clips / pre-comps) gets its own block, so a
// nested comp never draws into a canvas its parent is still using
const slot = (depth, i) => depth * 26 + i;
const EYE_SLOT = 960; // the pictures of a stereo camera's two eyes, past every nesting depth

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export class Compositor {
  constructor({ fx, fxFactory, frames, segment, luts, gfx }) {
    this.ownFx = fx;
    // where a new processor comes from when the GPU context of this one is lost
    this.fxFactory = fxFactory || (fx ? createFx : null);
    // the effect engine: the preview shares one; export and RAM preview bring their own
    this.gfx = gfx || gfxEngine;
    this.frames = frames;
    this.segment = segment || (() => null);
    this.luts = luts || (() => null);
    this.layers = [];
    this.hookStack = []; // pre-comp uses being drawn, outside in (hook() in expressions)
    this.scratch = null;
    this.smoothing = 'high';
    // for glass inside pre-comps: the picture behind the layer being drawn (a canvas), and what is
    // behind the pre-comp being drawn, seen from inside it
    this.behind = null;
    this.through = null;
  }

  /** The GL processor; replaced by a fresh one after its GPU context was lost. */
  get fx() {
    if (this.ownFx?.lost && this.fxFactory) this.ownFx = this.fxFactory();
    return this.ownFx;
  }

  set fx(v) {
    this.ownFx = v;
  }

  /** Free the offscreen canvases (export / RAM preview are done with them). */
  dispose() {
    for (const r of this.r3ds || []) r?.dispose();
    this.r3ds = [];
    for (const c of this.layers) if (c) c.width = c.height = 0;
    this.layers = [];
    if (this.scratch) this.scratch.width = this.scratch.height = 0;
    this.scratch = null;
    this.sampler?.dispose();
    this.sampler = this.samples = null;
    for (const c of this.nearComps || []) c?.dispose();
    this.nearComps = null;
    freeMixes(this.mixes);
    this.mixes = null;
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

  /** render(), drawn again until nothing is missing (exports: effects that look at the frames around). */
  async renderWhole(...args) {
    let layout = this.render(...args);
    for (let i = 0; this.pending.length && i < 60; i++) {
      await Promise.all(this.pending);
      layout = this.render(...args);
    }
    return layout;
  }

  /**
   * Draw `doc` at time `t`. Returns hit-test layout for the preview's handles:
   * [{ id, cx, cy, rot (rad), sx, sy, x0, y0, x1, y1 }] (local rect around the pivot).
   * Only the phone preview (gpuGuard.js) sets: fxScale (the size heavy effects run at), lite
   * (fewer reads and copies), lazy (don't wait for shaders), noFx (leave effects out).
   */
  render(ctx, doc, t, W, H, opts = {}) {
    const layout = [];
    this.pending = []; // what this frame still waits for (frames around it): draw it again after
    // big video frames scaled down to the canvas: 'low' smoothing makes them shimmer and alias
    this.smoothing = opts.smoothing || 'high';
    this.noFx = !!opts.noFx;
    this.fxScale = opts.fxScale || 1;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = this.smoothing;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    // a camera set to 3D glasses: the whole frame is drawn once per eye, then put together
    const cam = !opts.captionsOnly && !(opts.preview && opts.view3d && opts.view3d.kind !== 'active') && threeReady() ? liveCamera(doc.clips, t) : null;
    const stereo = cam?.cam?.stereo && cam.cam.stereo !== 'off' ? cam.cam.stereo : null;
    if (stereo) this.stereo(ctx, stereo, W, H, (c, eye) => {
      this.eye = eye;
      try {
        this.paintFrame(c, doc, t, W, H, opts, eye === (stereo === 'right' ? 1 : -1) ? layout : []);
      } finally {
        this.eye = 0;
      }
    });
    else this.paintFrame(ctx, doc, t, W, H, opts, layout);
    ctx.restore();
    // two pictures in one frame: no layer is where its handles would be
    return stereo === 'sideBySide' || stereo === 'overUnder' ? [] : layout;
  }

  /** Put the pictures of both eyes together. draw(ctx, eye): -1 = the left eye, 1 = the right one. */
  stereo(ctx, mode, W, H, draw) {
    if (mode === 'left' || mode === 'right') return draw(ctx, mode === 'left' ? -1 : 1);
    const pair = [-1, 1].map((eye) => {
      const l = this.layer(EYE_SLOT + (eye < 0 ? 0 : 1), W, H);
      l.ctx.save();
      draw(l.ctx, eye);
      l.ctx.restore();
      return l;
    });
    ctx.clearRect(0, 0, W, H);
    if (mode === 'anaglyph') {
      // the left eye's red with the right eye's green and blue
      pair.forEach(({ canvas, ctx: c }, i) => {
        const cut = this.layer(EYE_SLOT + 2, W, H);
        cut.ctx.drawImage(canvas, 0, 0);
        c.save();
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'multiply';
        c.fillStyle = i ? '#00ffff' : '#ff0000';
        c.fillRect(0, 0, W, H);
        c.globalCompositeOperation = 'destination-in'; // keep what was see-through see-through
        c.drawImage(cut.canvas, 0, 0);
        c.restore();
        ctx.globalCompositeOperation = i ? 'lighter' : 'source-over';
        ctx.drawImage(canvas, 0, 0);
      });
      ctx.globalCompositeOperation = 'source-over';
    } else pair.forEach(({ canvas }, i) => (mode === 'sideBySide' ? ctx.drawImage(canvas, (i * W) / 2, 0, W / 2, H) : ctx.drawImage(canvas, 0, (i * H) / 2, W, H / 2)));
    return undefined;
  }

  /** The background, every layer, the captions and the watermark. */
  paintFrame(ctx, doc, t, W, H, opts, layout) {
    const bg = opts.background || doc.settings?.background || '#000';
    ctx.fillStyle = isGradient(bg) ? canvasPaint(ctx, bg, 0, 0, W, H) : bg;
    if (opts.transparent) ctx.clearRect(0, 0, W, H);
    else ctx.fillRect(0, 0, W, H);
    if (!opts.captionsOnly) this.renderTracks(ctx, doc.tracks, doc.clips, t, W, H, layout, opts, 0, doc);
    if (!opts.noCaptions) {
      const box = drawCaptions(ctx, doc, t, W, H);
      if (box) layout.push({ id: CAPTIONS_ID, cx: (box.x0 + box.x1) / 2, cy: (box.y0 + box.y1) / 2, rot: 0, sx: 1, sy: 1, x0: (box.x0 - box.x1) / 2, y0: (box.y0 - box.y1) / 2, x1: (box.x1 - box.x0) / 2, y1: (box.y1 - box.y0) / 2, caption: true });
    }
    if (opts.watermark) drawWatermark(ctx, opts.watermark, W, H);
  }

  renderTracks(ctx, tracks, clips, t, W, H, layout, opts, depth, doc) {
    // parents and mattes are looked up among the layers of the composition being drawn
    const outer = this.clips;
    this.clips = clips;
    // expressions see this composition's layers, in project pixels
    const size = doc?.settings ? frameSize(doc.settings) : { width: W, height: H };
    // hook("Name"): the pre-comp uses being drawn around these layers, nearest first
    const stack = this.hookStack;
    const hooks = stack.length ? { hook: (name) => lookupHook(stack, name), hookKey: hookKeyOf(stack) } : { hook: null, hookKey: null };
    if (!depth && this.samples && !this.sampling) this.samples.pictures.clear(); // sampled pictures last one frame
    const scopeOf = (list, rows, more) => ({ clips: list, tracks: rows, W: size.width, H: size.height, fps: doc?.settings?.fps || 30, data: doc?.dataSources || [], comps: doc?.comps || [], measure: (c, lt) => layerSize(c, lt, doc), sample: (...a) => this.sampleLayer(doc, list, rows, size, opts, ...a), ...more });
    const exprScope = setExprScope(scopeOf(clips, tracks, { markers: depth ? [] : doc?.markers || [], ...hooks }));
    try {
      let opened = null;
      if (anyCollapsed(clips, t)) {
        const all = openCollapsed(tracks, clips, t, (use, T, fn) => {
          const before = this.hookStack;
          if (use.nested.essentials?.length) this.hookStack = [...before, use];
          const s = this.hookStack;
          const scope = setExprScope(scopeOf(use.nested.clips, use.nested.tracks, { markers: [], ...(s.length ? { hook: (name) => lookupHook(s, name), hookKey: hookKeyOf(s) } : { hook: null, hookKey: null }) }));
          try {
            fn();
          } finally {
            this.hookStack = before;
            restoreExprScope(scope);
          }
        });
        ({ tracks, clips, opened } = all);
        this.clips = clips;
      }
      const inner = opened && layout ? [] : layout;
      const mixing = mixesAll(doc?.settings) || clips.some((c) => needsMixer(blendOf(c)) && t >= c.start && t < clipEnd(c) + 5);
      const mix = mixing && !this.sampling ? Mix.open(this.gfx(), ctx, W, H, { pool: (this.mixes ||= {}), key: depth, settings: doc?.settings, view: depth ? '' : doc?.settings?.view, seed: 1 + Math.round(t * 1000) }) : null;
      this.drawTracks(ctx, tracks, clips, t, W, H, inner, opts, depth, doc, mix);
      mix?.sync(true);
      if (opened && layout) this.openedLayout(layout, inner, opened, t, W, H);
    } finally {
      this.clips = outer;
      restoreExprScope(exprScope);
    }
  }

  /** Layers of a collapsed pre-comp are picked, outlined and moved as the pre-comp. */
  openedLayout(layout, inner, opened, t, W, H) {
    const own = new Map(opened.map((c) => [`${c.id}/`, []]));
    for (const e of inner) {
      const key = [...own.keys()].find((k) => e.id.startsWith(k));
      if (key) own.get(key).push(e);
      else layout.push(e);
    }
    for (const c of opened) {
      const parts = own.get(`${c.id}/`);
      if (!c.threeD) {
        const lt = Math.max(0, Math.min(c.duration, t - c.start)), { transform: tr } = animatedState(c, lt, W, H);
        const ax = (tr.ax || 0) * W, ay = (tr.ay || 0) * H, f = compFrame(c.nested) || { w: 1, h: 1 };
        const { cx, cy, rot, sx, sy, sh } = this.poseOf(c, t, W, H);
        layout.push({ id: c.id, cx, cy, rot, sx, sy, sh, x0: (-W * f.w) / 2 - ax, y0: (-H * f.h) / 2 - ay, x1: (W * f.w) / 2 - ax, y1: (H * f.h) / 2 - ay });
        continue;
      }
      // in 3D: around everything it shows
      const pts = parts.flatMap((e) => e.quad || [[e.cx + e.x0 * e.sx, e.cy + e.y0 * e.sy], [e.cx + e.x1 * e.sx, e.cy + e.y1 * e.sy]]).map((p) => (Array.isArray(p) ? p : [p.x, p.y])).filter((p) => p.every(Number.isFinite));
      if (!pts.length) continue;
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      layout.push({ id: c.id, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, rot: 0, sx: 1, sy: 1, x0: (x0 - x1) / 2, y0: (y0 - y1) / 2, x1: (x1 - x0) / 2, y1: (y1 - y0) / 2 });
    }
  }

  /** A layer (or a transition into one) drawn by draw(layer) on its own and mixed in on the GPU. */
  mixIn(mix, clip, W, H, depth, draw) {
    const l = this.layer(slot(depth, 23), W, H);
    this.floatPic = null;
    draw(l);
    const pic = this.floatPic;
    this.floatPic = null;
    const mode = clip.preserve ? 'atop' : blendOf(clip) || 'normal';
    mix.blend(pic && pic.clip === clip && pic.engine === mix.mixer.engine && pic.engine.runs === pic.run ? pic : l.canvas, mode);
  }

  /**
   * sampleImage() in expressions: the average colour of a layer around point p (px from its middle),
   * [r, g, b, a] each 0..1. The layer is drawn small, on a compositor of its own (this one is in the
   * middle of a frame), and its picture is kept for the other expressions of the frame.
   */
  sampleLayer(doc, clips, tracks, size, opts, clip, p, radius, postEffect, T) {
    if (this.sampling) return null; // a layer sampled while it is being sampled
    const k = Math.min(1, 480 / Math.max(size.width, size.height));
    const W = Math.max(1, Math.round(size.width * k)), H = Math.max(1, Math.round(size.height * k));
    const key = `${clip.id}@${T}:${postEffect}`;
    const memo = (this.samples ||= { doc: null, pictures: new Map() });
    if (memo.doc !== doc) Object.assign(memo, { doc, pictures: new Map() });
    let px = memo.pictures.get(key);
    if (!px) {
      this.sampler ||= new Compositor({ fx: this.ownFx, fxFactory: this.fxFactory, frames: this.frames, segment: this.segment, luts: this.luts, gfx: this.gfx });
      const s = this.sampler;
      const { canvas, ctx } = s.layer(slot(0, 20), W, H);
      this.sampling = s.sampling = true;
      s.clips = clips;
      const flat = { ...flatLayer(clip), hidden: false, ...(postEffect ? {} : { gfx: null, effects: [], masks: null }) };
      try {
        s.drawLayer(ctx, flat, T, W, H, null, { ...opts, view3d: null }, 0, doc, true);
        px = canvas.getContext('2d').getImageData(0, 0, W, H).data;
      } catch {
        px = new Uint8ClampedArray(W * H * 4);
      } finally {
        this.sampling = s.sampling = false;
      }
      if (memo.pictures.size > 24) memo.pictures.clear();
      memo.pictures.set(key, px);
    }
    const box = clip.box || { x: 0, y: 0, w: 1, h: 1 };
    const cx = ((box.x + box.w / 2) * size.width + (Number(p?.[0]) || 0)) * k, cy = ((box.y + box.h / 2) * size.height + (Number(p?.[1]) || 0)) * k;
    const rx = Math.max(0.5, Math.abs(radius[0] || 0) * k), ry = Math.max(0.5, Math.abs(radius[1] ?? radius[0] ?? 0) * k);
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let y = Math.max(0, Math.floor(cy - ry + 0.5)); y < Math.min(H, Math.max(Math.floor(cy - ry + 0.5) + 1, Math.ceil(cy + ry - 0.5))); y++) {
      for (let x = Math.max(0, Math.floor(cx - rx + 0.5)); x < Math.min(W, Math.max(Math.floor(cx - rx + 0.5) + 1, Math.ceil(cx + rx - 0.5))); x++) {
        const i = (y * W + x) * 4, al = px[i + 3];
        r += px[i] * al;
        g += px[i + 1] * al;
        b += px[i + 2] * al;
        a += al;
        n++;
      }
    }
    return a ? [r / a / 255, g / a / 255, b / a / 255, a / n / 255] : [0, 0, 0, 0];
  }

  drawTracks(ctx, tracks, clips, t, W, H, layout, opts, depth, doc, mix = null) {
    // solo, of tracks (Basic mode) and of layers (Advanced mode): only soloed layers draw
    const soloed = soloTest(tracks, clips);
    const skip = (c) => c.hidden || (c.guide && !opts.preview) || (soloed && !soloed(c));
    // a comp with 3D layers or a camera goes through the 3D path (Three.js, loaded on first use)
    if (needs3D(clips)) {
      if (threeReady()) return this.drawTracks3D(ctx, tracks, clips, t, W, H, layout, opts, depth, doc, skip, mix);
      load3D();
    }
    // bottom of the list draws first
    for (let i = tracks.length - 1; i >= 0; i--) {
      const track = tracks[i];
      if (track.type === 'audio' || track.hidden) continue;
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
          // neither side shows: no transition either (one through black would still paint the frame)
          if (skip(A) && skip(B)) break;
          const p = (t - win.from) / tr.duration;
          mix?.sync();
          const la = this.layer(slot(depth, 1), W, H);
          const lb = this.layer(slot(depth, 2), W, H);
          if (!skip(A)) this.drawLayer(la.ctx, A, t, W, H, null, opts, depth, doc, true, ctx.canvas);
          if (!skip(B)) this.drawLayer(lb.ctx, B, t, W, H, layout, opts, depth, doc, true, ctx.canvas);
          // live: playing in the preview, where weaker GPUs morph at a smaller size (paused + export: full)
          const how = opts.preview && opts.playing ? { ...tr, live: true } : tr;
          if (mix?.takes(B, blendOf(B))) this.mixIn(mix, B, W, H, depth, (l) => drawTransition(l.ctx, tr.type, la.canvas, lb.canvas, p, W, H, how));
          else {
            ctx.save();
            ctx.globalCompositeOperation = compositeOp(blendOf(B));
            drawTransition(ctx, tr.type, la.canvas, lb.canvas, p, W, H, how);
            ctx.restore();
            mix?.touched();
          }
          drawn = true;
        }
      }
      if (drawn) continue;
      for (let k = 0; k < onTrack.length; k++) {
        const clip = onTrack[k];
        if (!(t >= clip.start && t < clipEnd(clip))) continue;
        if (skip(clip)) continue;
        if (clip.kind === 'adjustment') {
          mix?.sync();
          this.applyAdjustment(ctx, clip, t - clip.start, W, H, doc, opts, depth, layout);
          mix?.touched();
          continue;
        }
        // a transition at the clip's own start / end with no clip on the other side (from / to black)
        const solo = soloTransition(clip, onTrack[k - 1], onTrack[k + 1], t);
        if (solo) {
          mix?.sync();
          const l = this.layer(slot(depth, 1), W, H);
          this.drawLayer(l.ctx, clip, t, W, H, layout, opts, depth, doc, true, ctx.canvas);
          const show = (c) => (solo.side === 'in' ? drawTransition(c, solo.type, null, l.canvas, solo.p, W, H, solo.tr) : drawTransition(c, solo.type, l.canvas, null, solo.p, W, H, solo.tr));
          if (mix?.takes(clip, blendOf(clip))) {
            this.mixIn(mix, clip, W, H, depth, (own) => show(own.ctx));
            continue;
          }
          ctx.save();
          ctx.globalCompositeOperation = compositeOp(blendOf(clip));
          show(ctx);
          ctx.restore();
          mix?.touched();
        } else this.putLayer(ctx, clip, t, W, H, layout, opts, depth, doc, mix);
      }
    }
  }

  /** A layer onto the picture: straight on the canvas, or through the GPU mixer. */
  putLayer(ctx, clip, t, W, H, layout, opts, depth, doc, mix) {
    if (!mix) return this.drawLayer(ctx, clip, t, W, H, layout, opts, depth, doc);
    if (!mix.takes(clip, blendOf(clip))) {
      mix.sync();
      this.drawLayer(ctx, clip, t, W, H, layout, opts, depth, doc);
      return mix.touched();
    }
    // glass looks at the picture behind it
    if (hasGlass(clip) || (clip.kind === 'compound' && deepGlass(clip.nested?.clips))) mix.sync();
    return this.mixIn(mix, clip, W, H, depth, (l) => this.drawLayer(l.ctx, clip, t, W, H, layout, { ...opts, floats: mix.always }, depth, doc, true, ctx.canvas));
  }

  /**
   * A composition with 3D layers: layers draw bottom to top as usual, but each run of consecutive
   * 3D layers is rendered together in one Three.js scene (so they sort and intersect in depth) and
   * composited as one picture, the way After Effects groups 3D layers between 2D ones. The camera
   * and lights affect every 3D run.
   */
  drawTracks3D(ctx, tracks, clips, t, W, H, layout, opts, depth, doc, skip, mix = null) {
    const order = [];
    for (let i = tracks.length - 1; i >= 0; i--) {
      const track = tracks[i];
      if (track.type === 'audio' || track.hidden) continue;
      for (const c of clips.filter((x) => x.trackId === track.id).sort((a, b) => a.start - b.start)) {
        if (t >= c.start && t < clipEnd(c) && !skip(c)) order.push(c);
      }
    }
    const size = doc?.settings ? frameSize(doc.settings) : { width: W, height: H };
    // one scene per nesting depth: a 3D pre-comp inside a 3D comp renders while its parent's
    // scene is being built
    const r3d = ((this.r3ds ||= [])[depth] ||= new Renderer3D());
    let block = [];
    const flush = () => {
      if (!block.length) return;
      const seeing = block.some((c) => hasGlass(c) || (c.kind === 'compound' && deepGlass(c.nested?.clips)));
      if (!mix?.always || seeing) mix?.sync();
      const out = r3d.render({
        layers: block, all: clips, t, W, H, PW: size.width, PH: size.height,
        view: opts.preview ? opts.view3d : null,
        eye: this.eye || 0,
        // each 3D layer's own picture: drawn untransformed, with its masks and effects
        // under: what is behind it, in its own space (a pre-comp with glass inside)
        texture: (c, under = null) => {
          const tex = r3d.texture(c.id, W, H);
          // the flat draw reports where the content really is: that, not the whole plane, is what
          // the viewer outlines and picks
          const flat = [];
          const outside = this.through;
          this.through = null;
          this.drawLayer(tex.ctx, { ...flatLayer(c), glass: null }, t, W, H, flat, opts, depth, doc, true, under);
          this.through = outside;
          const e = flat.find((x) => x.id === c.id);
          r3d.rects.set(c.id, e ? { x0: e.cx + Math.min(e.x0, e.x1) * Math.abs(e.sx), y0: e.cy + Math.min(e.y0, e.y1) * Math.abs(e.sy), x1: e.cx + Math.max(e.x0, e.x1) * Math.abs(e.sx), y1: e.cy + Math.max(e.y0, e.y1) * Math.abs(e.sy) } : null);
          return tex.canvas;
        },
        // a title whose letters stand on their own: its picture without them, and the letters
        letters: (c) => {
          const list = [], before = this.letters;
          this.letters = { id: c.id, list };
          const tex = r3d.texture(c.id, W, H);
          this.drawLayer(tex.ctx, { ...flatLayer(c), glass: null, gfx: [], masks: [] }, t, W, H, [], opts, depth, doc, true);
          this.letters = before;
          return { canvas: tex.canvas, list };
        },
        // which layers need what is behind them drawn first: 'glass', or 'inside' (a pre-comp with glass in it)
        sees: (c) => (hasGlass(c) && this.glassAt(c, t - c.start, H) ? 'glass' : null) || (c.kind === 'compound' && deepGlass(c.nested?.clips) ? 'inside' : null),
        // a glass layer's outline, untransformed like its picture
        pane: (c) => {
          const tex = r3d.texture(`pane:${c.id}`, W, H);
          this.drawPane(tex.ctx, flatLayer(c), t, W, H, opts, depth, doc);
          return tex.canvas;
        },
        // the outline as the camera sees it: blur what is drawn so far inside it
        frost: (c, seen) => {
          const pane = this.layer(slot(depth, 16), W, H);
          pane.ctx.drawImage(seen, 0, 0);
          const lt = Math.max(0, Math.min(c.duration, t - c.start));
          this.frost(ctx, ctx.canvas, pane.canvas, c, lt, valueAt(c, 'opacity', lt) * fadeFactor(c, lt), W, H, opts, depth);
        },
        backs: () => [this.through, ctx.canvas].filter(Boolean),
        composite: (picture) => {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.globalCompositeOperation = 'source-over';
          ctx.drawImage(picture, 0, 0);
          ctx.restore();
        },
        // the real light values, when that layer shows an HDR picture and nothing was done to it
        envLight: (c) => (c.kind === 'image' && !c.gfx?.some((e) => e.enabled !== false) && !c.masks?.length ? lightOf(doc?.media?.find((m) => m.id === c.mediaId), (p) => this.pending?.push(p)) : null),
        // an environment light's source: that layer's whole picture (shown or hidden), untransformed
        envTexture: (c) => {
          const tex = r3d.texture(`env:${c.id}`, W, H);
          this.drawLayer(tex.ctx, { ...flatLayer(c), hidden: false }, t, W, H, [], opts, depth, doc, true);
          return tex.canvas;
        },
        // depth of field: a gaussian blur of that picture, on the effect engine
        blur: (canvas, px) => {
          const engine = this.gfx();
          const def = GFX_BY_TYPE.gaussianBlur;
          if (!engine || !def) return;
          const out2 = engine.run(canvas, [{ def, values: { blurriness: px * 2, dims: 0 } }], { unit: 0.5 });
          const c2 = canvas.getContext('2d');
          c2.save();
          c2.globalCompositeOperation = 'copy';
          c2.drawImage(out2, 0, 0);
          c2.restore();
        },
      });
      // (with glass in the block, it has already drawn itself in, back to front)
      if (seeing) mix?.touched();
      if (out && mix?.always && out.width === W && out.height === H) mix.blend(out);
      else if (out) {
        mix?.sync();
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(out, 0, 0);
        ctx.restore();
        mix?.touched();
      }
      // the viewer picks 3D layers by their projected outline and moves them with the gizmo
      if (layout) {
        for (const e of r3d.lastLayout) {
          if (!e.bounds) continue;
          const { x0, y0, x1, y1 } = e.bounds;
          const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
          // quad: the content's four corners in perspective (outline + picking follow the shape)
          layout.push({ id: e.id, cx, cy, rot: 0, sx: 1, sy: 1, x0: x0 - cx, y0: y0 - cy, x1: x1 - cx, y1: y1 - cy, quad: e.quad, three: { origin: e.origin, axes: e.axes } });
        }
      }
      block = [];
    };
    for (const c of order) {
      if (c.kind === 'camera' || c.kind === 'light') continue;
      if (is3D(c)) {
        block.push(c);
        continue;
      }
      flush();
      if (c.kind === 'adjustment') {
        mix?.sync();
        this.applyAdjustment(ctx, c, t - c.start, W, H, doc, opts, depth, layout);
        mix?.touched();
      } else this.putLayer(ctx, c, t, W, H, layout, opts, depth, doc, mix);
    }
    flush();
    // where the camera is, for the camera tools
    if (depth === 0) this.projection3d = r3d.projection;
  }

  /**
   * One layer of an Advanced mode composition. Plain layers draw straight in; the rest go through
   * an offscreen copy: drawn (averaged over the shutter for motion blur), cut by its masks, cut by
   * its track matte, then composited with its blending mode.
   * under: the picture behind the layer when `ctx` isn't it (a side of a transition), for its glass.
   */
  drawLayer(ctx, clip, t, W, H, layout, opts, depth, doc, inTransition = false, under = null) {
    // frosted glass goes in first, the layer over it. A 3D layer's own picture has nothing behind it.
    const behind = under || (inTransition ? null : ctx.canvas);
    const before = this.behind;
    // glass inside a pre-comp looks through it, except where its blend mode would add that picture twice
    this.behind = behind && clip.kind === 'compound' && (blendOf(clip) || 'normal') === 'normal' ? behind : null;
    try {
      this.drawLayerOn(ctx, clip, t, W, H, layout, opts, depth, doc, inTransition, behind);
    } finally {
      this.behind = before;
    }
  }

  drawLayerOn(ctx, clip, t, W, H, layout, opts, depth, doc, inTransition, behind) {
    // (with a cloner the masks cut every copy, in drawClones)
    const masks = !hasCloner(clip) && isMasked(clip, this.brushing);
    const blur = clip.motionBlur && doc?.settings?.motionBlur && this.shutter(clip, t, doc);
    const matte = clip.matte?.id ? this.matteSource(clip, t) : null;
    if (matte === 'hide') return;
    const live = clip.fxOff || opts.noFx ? [] : (clip.gfx || []).filter((e) => e.enabled !== false && GFX_BY_TYPE[e.type] && !(e.type === 'refineEdge' && isViewed(clip, this.brushing)));
    const gfx = live.some((e) => isPictureFx(GFX_BY_TYPE[e.type]));
    // time effects draw the layer at other moments: Posterize Time holds frames, Echo adds trails
    const lt0 = Math.max(0, Math.min(clip.duration, t - clip.start));
    const post = live.find((e) => e.type === 'posterizeTime');
    const echo = live.find((e) => e.type === 'echo');
    if (post) {
      const fr = Math.max(0.5, valueAt(clip, `gfx.${post.id}.fps`, lt0));
      t = clip.start + Math.floor((t - clip.start) * fr + 1e-6) / fr;
    }
    if (behind && hasGlass(clip)) this.drawGlass(ctx, behind, clip, t, W, H, opts, depth, doc, { masks, matte, blur });
    const paint = clip.paint?.strokes?.length > 0;
    const move = clip.moves ? movesAt(clip, Math.max(0, Math.min(clip.duration, t - clip.start)), { W, H }) : null, moved = movesPicture(move);
    if (!masks && !blur && !matte && !gfx && !echo && !paint && !moved) return this.drawClip(ctx, clip, t, W, H, layout, opts, depth, doc, inTransition);
    const a = this.layer(slot(depth, 8), W, H);
    const local = [];
    if (echo) this.drawEcho(a.ctx, clip, echo, t, W, H, local, opts, depth, doc);
    else if (blur) this.drawBlurred(a.ctx, clip, blur, W, H, local, opts, depth, doc);
    else this.drawClip(a.ctx, clip, t, W, H, local, opts, depth, doc, true);
    const entry = local.find((e) => e.id === clip.id);
    if (paint && entry) this.applyPaint(a.ctx, clip, t, entry, W, H, depth);
    // Refine Edge looks at the picture as it was before the masks cut it
    if (masks && live.some((e) => e.type === 'refineEdge')) {
      const pre = this.layer(slot(depth, 3), W, H);
      pre.ctx.drawImage(a.canvas, 0, 0);
      this.preMask = pre.canvas;
    }
    if (masks && entry) this.applyMasks(a.ctx, clip, t, entry, W, H, depth);
    if (gfx) this.applyEffects(a.ctx, clip, t, W, H, opts, depth, doc, false, entry);
    this.preMask = null;
    if (moved && entry) {
      const list = moveEffects(move, entry, W, H, (doc?.settings ? frameSize(doc.settings).height : H) / H, !!clip.movesFlat);
      moveCuts(a.ctx, move, entry, W, H);
      if (list.length) this.applyEffects(a.ctx, { ...clip, gfx: list, keyframes: {}, expr: null }, t, W, H, opts, depth, doc, false, entry);
    }
    if (matte) this.applyMatte(a.ctx, clip, matte, t, W, H, opts, depth, doc);
    if (matte || (behind && hasGlass(clip))) this.floatPic = null;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = inTransition ? 'source-over' : layerOp(clip);
    ctx.drawImage(a.canvas, 0, 0);
    ctx.restore();
    if (layout) layout.push(...local);
  }

  /**
   * Frosted glass: what is behind the layer, blurred, inside the layer's outline. The outline is the
   * layer drawn solid (a see-through fill still makes a full pane) and cut by its masks and matte;
   * the layer's opacity fades the glass with it.
   */
  drawGlass(ctx, behind, clip, t, W, H, opts, depth, doc, { masks, matte, blur }) {
    const lt = Math.max(0, Math.min(clip.duration, t - clip.start));
    const opacity = animatedState(clip, lt, W, H).transform.opacity * fadeFactor(clip, lt);
    if (opacity <= 0.001 || !this.glassAt(clip, lt, H)) return;
    const pane = this.layer(slot(depth, 16), W, H);
    if (!this.drawPane(pane.ctx, clip, t, W, H, opts, depth, doc, { masks, matte, blur })) return;
    this.frost(ctx, behind, pane.canvas, clip, lt, opacity, W, H, opts, depth);
  }

  /** The glass settings at local time lt in canvas px, or null when they change nothing. */
  glassAt(clip, lt, H) {
    const px = Math.max(0, valueAt(clip, 'glass.blur', lt)) * (H / 1080);
    const saturation = valueAt(clip, 'glass.saturation', lt), lightness = valueAt(clip, 'glass.brightness', lt);
    return px < 0.5 && Math.abs(saturation) < 0.5 && Math.abs(lightness) < 0.5 ? null : { px, saturation, lightness };
  }

  /** The outline of a layer's glass, drawn solid into lctx. False when the layer isn't there. */
  drawPane(lctx, clip, t, W, H, opts, depth, doc, { masks = !hasCloner(clip) && isMasked(clip, this.brushing), matte = null, blur = null } = {}) {
    const solid = glassPane(clip), local = [];
    const { behind } = this;
    this.behind = null;
    if (blur) this.drawBlurred(lctx, solid, blur, W, H, local, opts, depth, doc);
    else this.drawClip(lctx, solid, t, W, H, local, opts, depth, doc, true);
    this.behind = behind;
    const entry = local.find((e) => e.id === clip.id);
    if (!entry) return false;
    if (masks) this.applyMasks(lctx, clip, t, entry, W, H, depth);
    if (matte) this.applyMatte(lctx, clip, matte, t, W, H, opts, depth, doc);
    return true;
  }

  /** Blur `behind` inside `pane` (a canvas: where the glass is) and put that on ctx. */
  frost(ctx, behind, pane, clip, lt, opacity, W, H, opts, depth) {
    const at = this.glassAt(clip, lt, H);
    if (!at) return;
    const { px, saturation, lightness } = at;
    // a strong blur looks the same from a smaller copy and costs far less
    const k = Math.min(px > 24 ? 0.25 : px > 8 ? 0.5 : 1, opts.fxScale || 1);
    const small = this.layer(slot(depth, 17), Math.max(2, Math.round(W * k)), Math.max(2, Math.round(H * k)));
    // inside a pre-comp: first what shows through it
    for (const pic of [this.through, behind]) if (pic) small.ctx.drawImage(pic, 0, 0, small.canvas.width, small.canvas.height);
    const items = [];
    if (px >= 0.5) items.push({ def: GFX_BY_TYPE.gaussianBlur, values: { blurriness: px * k, dims: 0 } });
    if (saturation || lightness) items.push({ def: GFX_BY_TYPE.hueSaturation, values: { hue: 0, saturation, lightness, colorize: 0 } });
    const engine = this.gfx();
    const glass = this.layer(slot(depth, 18), W, H);
    if (engine) glass.ctx.drawImage(engine.run(small.canvas, items, { unit: 1, lite: !!opts.lite, lazy: !!opts.lazy }), 0, 0, W, H);
    else {
      // no GPU: the 2D canvas's own blur
      glass.ctx.filter = `blur(${px / 2}px) saturate(${1 + saturation / 100}) brightness(${1 + lightness / 100})`;
      glass.ctx.drawImage(small.canvas, 0, 0, W, H);
      glass.ctx.filter = 'none';
    }
    blendThrough(ctx, glass, pane, Math.max(0, Math.min(1, opacity)));
  }

  /**
   * The layer's GPU effect stack (engine/gfx), top to bottom, on the layer's offscreen copy.
   * Consecutive shader effects run in one go; 2D-canvas effects (particles) draw in between.
   */
  applyEffects(lctx, clip, t, W, H, opts, depth, doc, adjustment = false, entry = null) {
    const lt = Math.max(0, Math.min(clip.duration, t - clip.start));
    const size = doc?.settings ? frameSize(doc.settings) : { height: H };
    const unit = H / size.height;
    const info = { time: lt, unit, depth: doc?.settings?.bitDepth || 8, adjustment, lite: !!opts.lite, lazy: !!opts.lazy };
    let batch = [];
    const flush = () => {
      if (!batch.length) return;
      const engine = this.gfx();
      if (engine) {
        // playing: heavy effects (blurs, glows, shadows) run on a half-size copy, 4x less GPU
        // work; paused frames and the export always run at full size
        let k = opts.playing && batch.some((b) => b.def.heavy) ? 0.5 : 1;
        // the phone preview sets its own size, also while paused
        if (opts.fxScale && batch.reduce((sum, b) => sum + fxCost(b.def.type), 0) > LIGHT_COST) k = Math.min(k, opts.fxScale);
        const draft = k < 1;
        let src = lctx.canvas;
        if (draft) {
          const half = this.layer(slot(depth, 14), Math.max(2, Math.round(W * k)), Math.max(2, Math.round(H * k)));
          half.ctx.drawImage(lctx.canvas, 0, 0, half.canvas.width, half.canvas.height);
          src = half.canvas;
        }
        // mesh effects (Puppet) place themselves with the layer's pose, at the canvas's scale
        const items = draft ? batch.map((b) => ({ ...b, k: src.width / W })) : batch;
        // mixed in float: the WebGL engine shares its textures with the mixer
        const keep = opts.floats && !adjustment && !draft && batch.every((b) => b.def.passes || b.def.mesh);
        const out = engine.run(src, items, draft ? { ...info, unit: info.unit * k } : keep ? { ...info, depth: Math.max(16, info.depth), force: 'webgl' } : info);
        this.floatPic = keep && engine.webgl?.result ? { clip, engine: engine.webgl, tex: engine.webgl.result, run: engine.webgl.runs } : null;
        lctx.save();
        lctx.setTransform(1, 0, 0, 1, 0, 0);
        lctx.globalCompositeOperation = 'copy';
        lctx.drawImage(out, 0, 0, W, H);
        lctx.restore();
      }
      batch = [];
    };
    for (const [index, e] of clip.gfx.entries()) {
      const def = GFX_BY_TYPE[e.type];
      if (!isPictureFx(def) || e.enabled === false) continue;
      const values = { ...e.params };
      for (const p of def.params) if (isAnimatable(p)) for (const k of paramKeys(p)) values[k] = valueAt(clip, `gfx.${e.id}.${k}`, lt);
      // points kept with the effect, not in its list of settings (Puppet pins, Mesh Warp)
      if (def.mesh) for (const k of Object.keys(values)) if (typeof values[k] === 'number') values[k] = valueAt(clip, `gfx.${e.id}.${k}`, lt);
      const fxInfo = def.near && !adjustment ? { ...info, frame: 1 / (doc?.settings?.fps || 30), near: this.nearPicture(clip, index, t, W, H, opts, doc), wait: (p) => this.pending?.push(p) } : info;
      if (def.draw) {
        flush();
        this.floatPic = null;
        // Particle World: instanced on WebGPU where it can run now, else the 2D canvas
        const engine = def.gpuParticles && this.gfx();
        const item = { def, values, adjustment: info.adjustment };
        if (engine && engine.pick([item], info.depth) === 'webgpu') {
          const out = engine.run(lctx.canvas, [item], info);
          lctx.save();
          lctx.setTransform(1, 0, 0, 1, 0, 0);
          lctx.globalCompositeOperation = 'copy';
          lctx.drawImage(out, 0, 0, W, H);
          lctx.restore();
        } else def.draw(lctx, values, def.masks ? { ...fxInfo, masks: entry ? this.maskOutlines(clip, lt, entry) : [] } : fxInfo);
        continue;
      }
      // effects that look at this frame (Auto Levels: the picture as the effects above left it;
      // Audio Spectrum: a layer's sound now) work it out before their shader runs
      let frame = null;
      if (def.frame) {
        flush();
        frame = this.effectFrame(def, values, clip, t, lctx.canvas, { ...fxInfo, lut: (id) => (id ? this.luts(id, doc) : null) });
      }
      // a layer parameter (Displacement Map): that layer drawn on its own (not a sound source)
      let map = null;
      const lp = !def.sound && def.params.find((p) => p.type === 'layer');
      const src = lp && values[lp.key] && this.clips?.find((c) => c.id === values[lp.key]);
      if (src && t >= src.start && t < clipEnd(src)) {
        const m = this.layer(slot(depth, 12), W, H);
        const { behind } = this;
        this.behind = null;
        this.drawClip(m.ctx, src, t, W, H, null, opts, depth, doc, true);
        this.behind = behind;
        map = m.canvas;
      }
      if (def.type === 'refineEdge') map = this.preMask || null;
      // the frames before and after, side by side (Remove Grain)
      if (def.nearPair && fxInfo.near && values.temporal > 0) {
        flush();
        const pair = (this.pairCanvas ||= makeCanvas(2, 2));
        if (pair.width !== W * 2 || pair.height !== H) Object.assign(pair, { width: W * 2, height: H });
        const x = pair.getContext('2d');
        x.globalCompositeOperation = 'copy';
        x.drawImage(lctx.canvas, 0, 0); // (where one is missing: this frame, which changes nothing)
        x.globalCompositeOperation = 'source-over';
        x.drawImage(lctx.canvas, W, 0);
        [-1, 1].forEach((s, i) => {
          const p = fxInfo.near(s * fxInfo.frame);
          if (!p) return;
          x.clearRect(i * W, 0, W, H);
          x.drawImage(p, i * W, 0);
        });
        map = pair;
        frame = { pair: true };
      }
      batch.push({ def, values, map, entry, frame });
    }
    flush();
  }

  /**
   * The layer's masks (any mode, None included: AE's paths for strokes) as polylines in canvas
   * pixels, placed as applyMasks() places them: [{ points: [[x, y]], closed }].
   */
  maskOutlines(clip, lt, e) {
    const w = e.x1 - e.x0, h = e.y1 - e.y0, mx = (e.x0 + e.x1) / 2, my = (e.y0 + e.y1) / 2;
    const cos = Math.cos(e.rot), sin = Math.sin(e.rot);
    // shear, scale, rotate, translate: the canvas transform applyMasks() sets
    const place = (x, y) => {
      const sx = (x + (e.sh || 0) * y) * e.sx, sy = y * e.sy;
      return [e.cx + sx * cos - sy * sin, e.cy + sx * sin + sy * cos];
    };
    const out = [];
    for (const m of clip.masks || []) {
      const pts = valueAt(clip, `mask.${m.id}.path`, lt);
      if (!Array.isArray(pts) || pts.length < 2) continue;
      const P = (p, dx = 0, dy = 0) => [(p.x + dx) * w + mx, (p.y + dy) * h + my];
      const line = [place(...P(pts[0]))];
      const seg = (a, b) => {
        if (a.ox || a.oy || b.ix || b.iy) {
          // a cubic, flattened
          const p0 = P(a), p1 = P(a, a.ox || 0, a.oy || 0), p2 = P(b, b.ix || 0, b.iy || 0), p3 = P(b);
          for (let i = 1; i <= 24; i++) {
            const t = i / 24, u = 1 - t;
            const x = u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0];
            const y = u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1];
            line.push(place(x, y));
          }
        } else line.push(place(...P(b)));
      };
      for (let i = 1; i < pts.length; i++) seg(pts[i - 1], pts[i]);
      const closed = pts.length > 2;
      if (closed) seg(pts[pts.length - 1], pts[0]);
      // (a closed one already ends where it began)
      out.push({ points: closed ? line.slice(0, -1) : line, closed });
    }
    return out;
  }

  /**
   * near(seconds, small) for an effect: the layer as it is that much later (earlier when negative),
   * with the effects above this one, on a canvas that holds until the next call. null when the
   * layer isn't there then, or its video frame is still being read (this.pending gets it).
   * Drawn by a compositor of its own: this one is in the middle of the layer.
   */
  nearPicture(clip, index, t, W, H, opts, doc) {
    const above = clip.gfx.slice(0, index).filter((e) => isPictureFx(GFX_BY_TYPE[e.type]) && !GFX_BY_TYPE[e.type].near);
    const plain = { ...clip, gfx: above.length ? above : null, matte: null, motionBlur: false, blend: 'normal', glass: null };
    return (dt, small = false) => {
      const at = t + dt;
      if (at < clip.start - 1e-6 || at >= clipEnd(clip)) return null;
      const comps = (this.nearComps ||= []);
      const c = (comps[small ? 1 : 0] ||= new Compositor({ fx: this.ownFx, fxFactory: this.fxFactory, frames: this.frames, segment: this.segment, luts: this.luts, gfx: this.gfx }));
      const w = small ? 192 : W, h = small ? Math.max(2, Math.round((192 * H) / W)) : H;
      c.clips = this.clips;
      c.pending = [];
      c.smoothing = this.smoothing;
      c.isNear = true;
      const l = c.layer(slot(0, 20), w, h);
      c.drawLayer(l.ctx, plain, Math.max(clip.start, at), w, h, null, { ...opts, playing: false }, 0, doc, true);
      if (c.pending.length) {
        this.pending?.push(...c.pending);
        return null;
      }
      return l.canvas;
    };
  }

  /** What an effect with def.frame needs for this frame: its input picture, a layer's sound. */
  effectFrame(def, values, clip, t, source, info) {
    let sound = null, soundTime = 0;
    if (def.sound) {
      // the chosen layer's sound, else the layer's own
      const id = values[def.sound];
      const src = (id && this.clips?.find((c) => c.id === id)) || clip;
      sound = soundNow(src.mediaId);
      soundTime = sourceTimeAt(src, t - src.start);
    }
    try {
      return def.frame({ source, values, sound, soundTime, near: info.near, frame: info.frame, lut: info.lut }) || null;
    } catch (e) {
      console.warn(`[effects] ${def.name}: frame data failed`, e);
      return null;
    }
  }

  /** Echo: copies of the layer from `echoTime` apart, each weaker by `decay`. */
  drawEcho(lctx, clip, e, t, W, H, layout, opts, depth, doc) {
    const lt = Math.max(0, Math.min(clip.duration, t - clip.start));
    const v = (k) => valueAt(clip, `gfx.${e.id}.${k}`, lt);
    const step = v('echoTime'), n = Math.max(0, Math.min(opts.lite ? LITE_ECHOES : 30, Math.round(v('echoes'))));
    const intensity = v('intensity'), decay = v('decay');
    const op = e.params.operator || 0;
    const order = op === 3 ? [...Array(n + 1).keys()].reverse() : [...Array(n + 1).keys()];
    for (const k of order) {
      const tk = t + k * step;
      // an echo only exists where the layer does
      if (tk < clip.start || tk >= clipEnd(clip)) continue;
      const one = this.layer(slot(depth, 10), W, H);
      this.drawClip(one.ctx, clip, tk, W, H, k === 0 ? layout : null, opts, depth, doc, true);
      lctx.globalAlpha = Math.max(0, Math.min(1, intensity * Math.pow(decay, k)));
      lctx.globalCompositeOperation = ['lighter', 'lighten', 'destination-over', 'source-over'][op] || 'lighter';
      lctx.drawImage(one.canvas, 0, 0);
    }
    lctx.globalAlpha = 1;
    lctx.globalCompositeOperation = 'source-over';
  }

  /** The track matte layer to use now, 'hide' (an alpha matte with nothing on screen), or null. */
  matteSource(clip, t) {
    const src = this.clips?.find((c) => c.id === clip.matte.id);
    if (!src) return null; // the matte layer was deleted: no matte
    const live = t >= src.start && t < clipEnd(src);
    if (live) return src;
    // no matte on screen: an alpha matte hides everything, an inverted one hides nothing
    return (clip.matte.mode || 'alpha').endsWith('Inv') ? null : 'hide';
  }

  /** Track matte: keep the layer only where the matte layer is opaque (alpha) or bright (luma). */
  applyMatte(lctx, clip, src, t, W, H, opts, depth, doc) {
    const mode = clip.matte.mode || 'alpha';
    const b = this.layer(slot(depth, 9), W, H);
    const { behind } = this;
    this.behind = null; // a matte is only the layer itself
    this.drawClip(b.ctx, src, t, W, H, null, opts, depth, doc, true);
    this.behind = behind;
    lctx.save();
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    lctx.globalCompositeOperation = mode.endsWith('Inv') ? 'destination-out' : 'destination-in';
    if (mode.startsWith('luma')) {
      const f = lumaFilter();
      if (f) lctx.filter = f;
      else lumaToAlpha(b.canvas);
    }
    lctx.drawImage(b.canvas, 0, 0);
    lctx.restore();
  }

  /**
   * Paint strokes (brush, eraser, clone stamp) on the layer, in its own space so they move with it.
   * A stroke shows from its start for its duration (or to the end), drawn on over `writeOn` seconds.
   */
  applyPaint(lctx, clip, t, e, W, H, depth) {
    const lt = t - clip.start;
    const w = e.x1 - e.x0, h = e.y1 - e.y0, mx = (e.x0 + e.x1) / 2, my = (e.y0 + e.y1) / 2;
    const place = (c) => {
      c.translate(e.cx, e.cy);
      c.rotate(e.rot);
      c.scale(e.sx, e.sy);
      if (e.sh) c.transform(1, 0, e.sh, 1, 0, 0);
    };
    let snapshot = null;
    for (const s of clip.paint.strokes) {
      if (lt < s.t0 - 1e-6 || (s.dur != null && lt >= s.t0 + s.dur)) continue;
      const pts = s.points;
      const reveal = s.writeOn > 0 ? Math.max(0, Math.min(1, (lt - s.t0) / s.writeOn)) : 1;
      if (reveal <= 0) continue;
      const trace = (c) => {
        // the first `reveal` of the stroke's length
        const P = pts.map(([x, y]) => [mx + x * w, my + y * h]);
        let total = 0;
        for (let i = 1; i < P.length; i++) total += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
        const stop = total * reveal;
        c.beginPath();
        c.moveTo(P[0][0], P[0][1]);
        let run = 0;
        for (let i = 1; i < P.length; i++) {
          const d = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
          if (run + d >= stop) {
            const k = d ? (stop - run) / d : 0;
            c.lineTo(P[i - 1][0] + (P[i][0] - P[i - 1][0]) * k, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * k);
            break;
          }
          c.lineTo(P[i][0], P[i][1]);
          run += d;
        }
        // a single dab
        if (P.length === 1) c.lineTo(P[0][0] + 0.01, P[0][1]);
        c.lineCap = 'round';
        c.lineJoin = 'round';
        c.lineWidth = Math.max(0.5, s.size * w);
      };
      if (s.tool === 'clone') {
        // the layer as it was before the clone strokes, shifted by the clone offset, inside the stroke
        if (!snapshot) {
          snapshot = this.layer(slot(depth, 15), W, H);
          snapshot.ctx.drawImage(lctx.canvas, 0, 0);
        }
        const m = this.layer(slot(depth, 7), W, H);
        m.ctx.save();
        place(m.ctx);
        const soft = hasDabs(s) && strokePicture(s, w, h, Math.abs(e.sx), reveal, '#ffffff');
        if (soft) m.ctx.drawImage(soft.canvas, mx + soft.x, my + soft.y, soft.w, soft.h);
        else {
          trace(m.ctx);
          m.ctx.strokeStyle = '#fff';
          m.ctx.stroke();
        }
        m.ctx.restore();
        const [ox, oy] = s.offset || [0, 0];
        const dx = ox * w * e.sx, dy = oy * h * e.sy;
        const co = Math.cos(e.rot), si = Math.sin(e.rot);
        m.ctx.globalCompositeOperation = 'source-in';
        m.ctx.drawImage(snapshot.canvas, -(dx * co - dy * si), -(dx * si + dy * co));
        lctx.save();
        lctx.setTransform(1, 0, 0, 1, 0, 0);
        lctx.globalAlpha = s.opacity ?? 1;
        lctx.globalCompositeOperation = strokeBlend(s);
        lctx.drawImage(m.canvas, 0, 0);
        lctx.restore();
        continue;
      }
      lctx.save();
      place(lctx);
      lctx.globalAlpha = s.opacity ?? 1;
      lctx.globalCompositeOperation = s.tool === 'eraser' ? 'destination-out' : strokeBlend(s);
      const pic = hasDabs(s) ? strokePicture(s, w, h, Math.abs(e.sx), reveal) : null;
      if (pic) lctx.drawImage(pic.canvas, mx + pic.x, my + pic.y, pic.w, pic.h);
      else if (!hasDabs(s)) {
        trace(lctx);
        lctx.strokeStyle = s.color || '#ffffff';
        lctx.stroke();
      }
      lctx.restore();
    }
  }

  /**
   * Layer masks, After Effects style: each mask path is drawn white (feathered, expanded) and
   * combined with the ones before it by its mode; the result cuts the layer.
   */
  applyMasks(lctx, clip, t, e, W, H, depth) {
    const masks = (clip.masks || []).filter((m) => m.mode !== 'none' && m.points?.length > 2);
    const lt = Math.max(0, Math.min(clip.duration, t - clip.start));
    const unit = H / 1080;
    const acc = this.layer(slot(depth, 11), W, H);
    // starting with Subtract / Intersect cuts out of the whole layer, as in AE
    if (!masks.length || masks[0].mode === 'subtract' || masks[0].mode === 'intersect' || masks[0].mode === 'darken') {
      acc.ctx.fillStyle = '#fff';
      acc.ctx.fillRect(0, 0, W, H);
    }
    const w = e.x1 - e.x0, h = e.y1 - e.y0, mx = (e.x0 + e.x1) / 2, my = (e.y0 + e.y1) / 2;
    for (const m of masks) {
      const one = this.layer(slot(depth, 22), W, H);
      const c = one.ctx;
      const pts = valueAt(clip, `mask.${m.id}.path`, lt);
      if (!Array.isArray(pts) || pts.length < 3) continue;
      const feather = Math.max(0, valueAt(clip, `mask.${m.id}.feather`, lt)) * unit * Math.abs(e.sx);
      const grow = valueAt(clip, `mask.${m.id}.expansion`, lt) * unit;
      const opacity = Math.max(0, Math.min(1, valueAt(clip, `mask.${m.id}.opacity`, lt)));
      c.translate(e.cx, e.cy);
      c.rotate(e.rot);
      c.scale(e.sx, e.sy);
      if (e.sh) c.transform(1, 0, e.sh, 1, 0, 0);
      const soft = hasSoftPoints(pts);
      if (feather > 0.3 && !soft) c.filter = `blur(${feather / 2}px)`;
      c.fillStyle = '#fff';
      c.strokeStyle = '#fff';
      c.lineJoin = 'round';
      let smooth = 0;
      if (soft) smooth = softOutline(c, flatOutline(pts, w, h, mx, my), unit, grow) * Math.abs(e.sx);
      else {
        c.beginPath();
        tracePath(c, pts, true, w, h, mx, my);
        c.fill();
      }
      if (!soft && Math.abs(grow) > 0.01) {
        c.lineWidth = Math.abs(grow) * 2;
        if (grow < 0) c.globalCompositeOperation = 'destination-out';
        c.stroke();
      }
      if (m.inverted) {
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.filter = 'none';
        c.globalCompositeOperation = 'xor';
        c.fillRect(0, 0, W, H);
      }
      acc.ctx.globalAlpha = opacity;
      acc.ctx.globalCompositeOperation = MASK_OPS[m.mode] || 'source-over';
      const blur = soft ? Math.hypot(feather / 2, smooth) : 0;
      if (blur > 0.3) acc.ctx.filter = `blur(${blur}px)`;
      acc.ctx.drawImage(one.canvas, 0, 0);
      acc.ctx.filter = 'none';
      acc.ctx.globalAlpha = 1;
    }
    // the Roto Brush's matte, laid over the picture it was made from
    const roto = rotoAt(clip, lt, this.pending, this.brushing);
    if (roto) {
      const one = this.layer(slot(depth, 22), W, H);
      const c = clip.crop || { l: 0, t: 0, r: 0, b: 0 }, { pic } = roto;
      const cw = Math.max(0.05, 1 - c.l - c.r), ch = Math.max(0.05, 1 - c.t - c.b);
      if (roto.dim) {
        // under the brush: what is left out goes dark
        one.ctx.fillStyle = 'rgba(0,0,0,0.72)';
        one.ctx.fillRect(0, 0, W, H);
        one.ctx.globalCompositeOperation = 'destination-out';
      }
      one.ctx.translate(e.cx, e.cy);
      one.ctx.rotate(e.rot);
      one.ctx.scale(e.sx, e.sy);
      if (e.sh) one.ctx.transform(1, 0, e.sh, 1, 0, 0);
      one.ctx.imageSmoothingQuality = 'high';
      one.ctx.drawImage(pic, c.l * pic.width, c.t * pic.height, cw * pic.width, ch * pic.height, e.x0, e.y0, w, h);
      if (roto.dim) {
        lctx.save();
        lctx.setTransform(1, 0, 0, 1, 0, 0);
        lctx.globalCompositeOperation = 'source-atop';
        lctx.drawImage(one.canvas, 0, 0);
        lctx.restore();
      } else {
        acc.ctx.globalCompositeOperation = 'destination-in';
        acc.ctx.drawImage(one.canvas, 0, 0);
      }
    }
    lctx.save();
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    lctx.globalCompositeOperation = 'destination-in';
    lctx.drawImage(acc.canvas, 0, 0);
    lctx.restore();
  }

  /** The shutter for motion blur at t: { from, open } in comp seconds, or null when nothing moves. */
  shutter(clip, t, doc) {
    const fps = doc.settings.fps || 30;
    const angle = doc.settings.shutterAngle ?? 180;
    const open = angle / 360 / fps;
    const from = t + (doc.settings.shutterPhase ?? -angle / 2) / 360 / fps;
    return open > 0 && this.moving(clip, from, from + open, 0) ? { from, open, t } : null;
  }

  /**
   * Motion blur: the layer drawn at several moments while the virtual shutter is open, averaged.
   * Shutter angle 180° = open for half a frame, as in After Effects.
   */
  drawBlurred(lctx, clip, sh, W, H, layout, opts, depth, doc) {
    const n = opts.playing || opts.lite ? LITE_SHUTTER : Math.max(2, Math.min(32, doc.settings.shutterSamples || 12));
    for (let i = 0; i < n; i++) {
      const one = this.layer(slot(depth, 10), W, H);
      const ti = sh.from + (sh.open * (i + 0.5)) / n;
      this.drawClip(one.ctx, clip, Math.max(clip.start, Math.min(clipEnd(clip) - 1e-4, ti)), W, H, i === n >> 1 ? layout : null, opts, depth, doc, true);
      lctx.globalCompositeOperation = 'lighter';
      lctx.globalAlpha = 1 / n;
      lctx.drawImage(one.canvas, 0, 0);
    }
    lctx.globalCompositeOperation = 'source-over';
    lctx.globalAlpha = 1;
  }

  /** Does the layer (or a parent) move between comp times a and b? */
  moving(clip, a, b, depth) {
    if (hasCloner(clip)) for (const k of Object.keys(CLONER_NUMBERS)) {
      if (Math.abs(valueAt(clip, `clone.${k}`, a - clip.start) - valueAt(clip, `clone.${k}`, b - clip.start)) > 1e-6) return true;
    }
    if (clip.moves) {
      const [p, q] = [a, b].map((t) => movesAt(clip, Math.max(0, Math.min(clip.duration, t - clip.start))));
      if (p && ['x', 'y', 'sx', 'sy', 'r'].some((k) => Math.abs(p[k] - q[k]) > 1e-6)) return true;
    }
    for (const k of ['x', 'y', 'scale', 'scaleY', 'rotation', 'ax', 'ay']) {
      if (Math.abs(valueAt(clip, k, a - clip.start) - valueAt(clip, k, b - clip.start)) > 1e-6) return true;
    }
    if (this.clips && depth < 8) {
      const size = [1920, 1080];
      const turn = turnOf(this.clips, clip, a, ...size);
      if (turn != null && Math.abs(turn - turnOf(this.clips, clip, b, ...size)) > 1e-6) return true;
    }
    const p = clip.parentId && depth < 8 && this.clips?.find((c) => c.id === clip.parentId);
    return !!p && this.moving(p, a, b, depth + 1);
  }

  /** Where the layer's anchor lands and how it is turned, with its parent chain applied. */
  pose(clip, t, cx, cy, rot, sx, sy, W, H) {
    if (!clip.parentId || !this.clips) return { cx, cy, rot, sx, sy };
    const P = parentMatrix(this.clips, clip, t, W, H);
    if (P === IDENTITY) return { cx, cy, rot, sx, sy };
    const w = decompose(mul(P, trs(cx, cy, rot, sx, sy)));
    return { cx: w.x, cy: w.y, rot: w.rot, sx: w.sx, sy: w.sy, sh: w.sh || undefined };
  }

  /**
   * Adjustment layer: grade / effect everything drawn so far, inside its masks and track matte when
   * it has them. The masks move with the layer's transform; without any it covers the whole frame.
   */
  applyAdjustment(ctx, clip, local, W, H, doc, opts = {}, depth = 0, layout = null) {
    const t = clip.start + local;
    const masks = isMasked(clip, this.brushing);
    const lt = Math.max(0, Math.min(clip.duration, local));
    const { transform: tr } = animatedState(clip, lt, W, H);
    tr.rotation = turnOf(this.clips || [], clip, t, W, H) ?? tr.rotation;
    const ax = (tr.ax || 0) * W, ay = (tr.ay || 0) * H;
    const at = this.pose(clip, t, W / 2 + tr.x * W, H / 2 + tr.y * H, (tr.rotation * Math.PI) / 180, tr.scale * (tr.flipH ? -1 : 1), tr.scaleY * (tr.flipV ? -1 : 1), W, H);
    const entry = { id: clip.id, ...at, x0: -W / 2 - ax, y0: -H / 2 - ay, x1: W / 2 - ax, y1: H / 2 - ay };
    // for drawing and editing its masks in the viewer: it is never picked by a click there
    // (whole: it covers the frame, so there is nothing to move or scale)
    layout?.push({ ...entry, adjustment: true, whole: !masks });
    const matte = clip.matte?.id ? this.matteSource(clip, t) : null;
    if (matte === 'hide') return;
    if (!masks && !matte) {
      this.adjust(ctx, clip, local, W, H, doc, opts, depth);
      return;
    }
    const cut = this.layer(slot(depth, 8), W, H);
    cut.ctx.fillStyle = '#fff';
    cut.ctx.fillRect(0, 0, W, H);
    if (masks) this.applyMasks(cut.ctx, clip, t, entry, W, H, depth);
    if (matte) this.applyMatte(cut.ctx, clip, matte, t, W, H, opts, depth, doc);
    const after = this.layer(slot(depth, 3), W, H);
    after.ctx.drawImage(ctx.canvas, 0, 0);
    this.adjust(after.ctx, clip, local, W, H, doc, opts, depth);
    blendThrough(ctx, after, cut.canvas, 1);
  }

  /** The adjustment itself, on the whole canvas. */
  adjust(ctx, clip, local, W, H, doc, opts, depth) {
    const fx = this.fx;
    const color = effectiveColor(clip.color);
    const effects = this.effects(clip, local);
    const opacity = valueAt(clip, 'opacity', local);
    if (opacity <= 0) return;
    // Advanced mode effects on an adjustment layer work on everything below it
    if (!clip.fxOff && !opts.noFx && clip.gfx?.some((e) => e.enabled !== false && isPictureFx(GFX_BY_TYPE[e.type]))) {
      const l = this.layer(slot(depth, 13), W, H);
      l.ctx.drawImage(ctx.canvas, 0, 0);
      this.applyEffects(l.ctx, clip, clip.start + local, W, H, opts, depth, doc, true);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = opacity;
      ctx.globalCompositeOperation = opacity >= 0.999 ? 'copy' : 'source-over';
      ctx.drawImage(l.canvas, 0, 0);
      ctx.restore();
    }
    if (!fx) return;
    // nothing else to do: skip the colour pass (it costs a full-frame copy)
    if (colorIsNeutral(color) && !color.filter && !clip.color?.filter && !Object.keys(effects).length) return;
    const src = ctx.canvas;
    const snapshot = this.scratchCanvas(W, H);
    snapshot.getContext('2d').drawImage(src, 0, 0);
    const lut = color.lutId ? this.luts(color.lutId, doc) : null;
    const ps = this.passScale(effects);
    const out = fx.process(snapshot, Math.round(W * ps), Math.round(H * ps), { color, effects, lut, time: local });
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = 'source-over';
    if (effects.blur?.intensity) ctx.filter = `blur(${effects.blur.intensity * 30 * (H / 1080)}px)`;
    ctx.drawImage(out, 0, 0, W, H);
    ctx.restore();
    applyShakeFlare(ctx, effects, local, W, H, null);
  }

  /** The clip's effects (none while the preview leaves them out). */
  effects(clip, local) {
    return this.noFx ? {} : effectMap(clip, local);
  }

  /** The size of the colour pass: smaller on a phone for effects that read the picture many times. */
  passScale(effects) {
    return this.fxScale < 1 && Object.keys(effects).some((k) => SAMPLED_FX.has(k) && effects[k].intensity > 0) ? this.fxScale : 1;
  }

  scratchCanvas(W, H) {
    if (!this.scratch || this.scratch.width !== W || this.scratch.height !== H) this.scratch = makeCanvas(W, H);
    else this.scratch.getContext('2d').clearRect(0, 0, W, H);
    return this.scratch;
  }

  /** Footage shot in a log or HDR profile (Interpret footage), as an ordinary picture. */
  profiled(clip, pic, depth) {
    const profile = footageOf(clip.mediaId)?.profile;
    if (!profile || !pic.w || !pic.h) return pic;
    const l = this.layer(slot(depth, 24), pic.w, pic.h);
    return drawProfile(this.gfx(), l.ctx, pic.src, pic.w, pic.h, profile) ? { ...pic, src: l.canvas } : pic;
  }

  /** The drawable and its size for a media clip at time t, or null. */
  source(clip, t, W, H, opts, depth, doc, through = null) {
    const local = t - clip.start;
    switch (clip.kind) {
      case 'video': {
        const at = Math.max(0, sourceTimeAt(clip, Math.max(-clip.in, local)));
        const near = this.isNear && !clip.freeze ? this.frames.near?.(clip.from0 || clip, at) : null;
        if (near?.wait) this.pending?.push(near.wait);
        const f = near ? near.frame : this.frames.frame(clip.from0 || clip, at);
        if (!f) return null;
        return this.profiled(clip, { src: f, w: f.videoWidth || f.width, h: f.videoHeight || f.height }, depth);
      }
      case 'image': {
        const img = withAlpha(assetImage(clip.mediaId), footageOf(clip.mediaId)?.alphaMode);
        return img ? this.profiled(clip, { src: img, w: img.width, h: img.height }, depth) : null;
      }
      case 'gif': {
        const gif = assetGif(clip.mediaId);
        const bmp = gif && gifFrameAt(gif, sourceTimeAt(clip, local), { ...footageOf(clip.mediaId), pending: this.pending });
        return bmp ? { src: bmp, w: bmp.width, h: bmp.height } : null;
      }
      case 'lottie': {
        const c = assetLottie(clip.mediaId, sourceTimeAt(clip, local));
        return c ? { src: c, w: c.width, h: c.height } : null;
      }
      case 'compound': {
        if (depth > 3 || pastEnd(clip.nested, sourceTimeAt(clip, local))) return null;
        const l = this.layer(slot(depth, 4), W, H);
        // this use of the comp, with its Essential Graphics values applied
        // its controls are what hook("Name") reads inside (only uses that have some go on the stack)
        const own = clip.nested.essentials?.length ? clip : null;
        if (own) this.hookStack = [...this.hookStack, own];
        const outside = this.through;
        this.through = through;
        try {
          this.renderTracks(l.ctx, clip.nested.tracks, withEssentials(clip), sourceTimeAt(clip, local), W, H, [], opts, depth + 1, doc);
        } finally {
          this.through = outside;
          if (own) this.hookStack = this.hookStack.slice(0, -1);
        }
        // a comp smaller than the frame (pre-composed to the layer bounds): only its window, which
        // the clip's box puts back where it was. Drawn as usual, then one copy of that part.
        const f = compFrame(clip.nested);
        if (!f) return { src: l.canvas, w: W, h: H };
        const x = Math.round(f.x * W), y = Math.round(f.y * H);
        const w = Math.max(1, Math.min(W - x, Math.round(f.w * W))), h = Math.max(1, Math.min(H - y, Math.round(f.h * H)));
        const win = this.layer(slot(depth, 0), w, h);
        win.ctx.drawImage(l.canvas, x, y, w, h, 0, 0, w, h);
        return { src: win.canvas, w, h };
      }
      case 'overlay': {
        // generated overlays (light leaks, dust, frames...)
        const l = this.layer(slot(depth, 6), W, H);
        drawOverlay(l.ctx, clip.overlay, local, W, H);
        return { src: l.canvas, w: W, h: H };
      }
      case 'color': {
        // drawn at frame size: masks and effects on a solid then stay sharp
        const c = this.layer(slot(depth, 5), W, H);
        const fill = clip.keyframes?.fill?.length || clip.expr?.fill ? valueAt(clip, 'fill', local) : clip.fill;
        c.ctx.fillStyle = isGradient(fill) ? canvasPaint(c.ctx, fill, 0, 0, W, H) : paintColor(fill, '#222');
        c.ctx.fillRect(0, 0, W, H);
        return { src: c.canvas, w: W, h: H };
      }
      case 'placeholder': {
        if (!opts.preview) return null;
        // as big as the slot it stands for (half the pixels), so its words aren't stretched
        const pw = Math.max(8, Math.round((W * (clip.box?.w || 1)) / 2)), ph = Math.max(8, Math.round((H * (clip.box?.h || 1)) / 2));
        const c = this.layer(slot(depth, 5), pw, ph);
        const w = c.canvas.width, h = c.canvas.height;
        c.ctx.clearRect(0, 0, w, h);
        c.ctx.fillStyle = 'rgba(45,140,235,0.12)';
        c.ctx.fillRect(0, 0, w, h);
        c.ctx.strokeStyle = 'rgba(45,140,235,0.9)';
        c.ctx.setLineDash([12, 8]);
        c.ctx.lineWidth = 4;
        c.ctx.strokeRect(4, 4, w - 8, h - 8);
        c.ctx.fillStyle = '#fff';
        c.ctx.font = `600 ${Math.round(Math.min(h * 0.07, w * 0.1))}px Inter, sans-serif`;
        c.ctx.textAlign = 'center';
        c.ctx.textBaseline = 'middle';
        c.ctx.fillText(clip.name || 'Drop media here', w / 2, h / 2);
        return { src: c.canvas, w, h };
      }
      default:
        return null;
    }
  }

  /** One layer's picture, or all its copies when it has a cloner. */
  drawClip(ctx, clip, t, W, H, layout, opts, depth, doc, inTransition) {
    if (hasCloner(clip)) this.drawClones(ctx, clip, t, W, H, layout, opts, depth, doc, inTransition);
    else this.drawOne(ctx, clip, t, W, H, layout, opts, depth, doc, inTransition);
  }

  /**
   * The copies of a layer with a cloner (its masks cut each one). Copies are placed in the layer's
   * own space: with P the layer's pose and C a copy's place in it, drawing the layer under
   * P · C · P⁻¹ gives P · C. With a delay the steps between copies don't scale or turn with the
   * animation: each copy pops, spins or slides at its own place. The selection box stays the layer's own.
   */
  drawClones(ctx, clip, t, W, H, layout, opts, depth, doc, inTransition) {
    const lt = Math.max(0, Math.min(clip.duration, t - clip.start));
    const unit = H / 1080;
    const list = cloneList(clip.cloner, (k) => valueAt(clip, `clone.${k}`, lt));
    const masks = isMasked(clip, this.brushing);
    // expensive to draw and the same in every copy: drawn once, then the picture is repeated
    const together = list.every((c) => Math.abs(c.lag - list[0].lag) < 1e-4);
    const costly = masks || clip.kind === 'compound' || clip.kind === 'video' || clip.cutout || clip.chroma?.enabled || clip.effects?.length || (clip.mask && clip.mask.type !== 'none') || !colorIsNeutral(effectiveColor(clip.color));
    const at = (c) => clip.start + Math.max(0, Math.min(clip.duration - 1e-4, t - clip.start - c.lag));
    const poseMatrix = (time) => {
      const p = this.poseOf(clip, time, W, H);
      const m = trs(p.cx, p.cy, p.rot, p.sx, p.sy);
      return p.sh ? mul(m, [1, 0, p.sh, 1, 0, 0]) : m;
    };
    const steps = together ? null : this.restingPose(clip, lt, t, W, H);
    let entry = null, once = null;
    const copies = [];
    const picture = (time) => {
      const one = this.layer(slot(depth, 20), W, H), got = [];
      this.drawOne(one.ctx, clip, time, W, H, got, opts, depth, doc, true);
      const e = got.find((x) => x.id === clip.id);
      entry ||= e;
      if (masks && e) this.applyMasks(one.ctx, clip, time, e, W, H, depth);
      return one.canvas;
    };
    for (const c of list) {
      if (c.opacity <= 0.001 || c.scale <= 0.0001) continue;
      const time = at(c);
      const P = poseMatrix(time);
      if (Math.abs(P[0] * P[3] - P[1] * P[2]) < 1e-9) continue; // scaled to nothing
      const M = steps
        ? mul(mul(mul([1, 0, 0, 1, ...applyDir(steps, c.x * unit, c.y * unit)], P), trs(0, 0, c.rot, c.scale, c.scale)), invert(P))
        : mul(mul(P, trs(c.x * unit, c.y * unit, c.rot, c.scale, c.scale)), invert(P));
      if (layout) copies.push(invert(M));
      ctx.save();
      ctx.transform(...M);
      ctx.globalAlpha *= c.opacity;
      if (costly) {
        const pic = together ? (once ||= picture(time)) : picture(time);
        ctx.globalCompositeOperation = inTransition ? 'source-over' : layerOp(clip);
        ctx.drawImage(pic, 0, 0);
      } else {
        const got = entry ? null : [];
        this.drawOne(ctx, clip, time, W, H, got, opts, depth, doc, inTransition);
        entry ||= got?.find((x) => x.id === clip.id);
      }
      ctx.restore();
    }
    // the layer itself, where it is now (a copy may lag behind it)
    if (layout && entry) {
      const { cx, cy, rot, sx, sy, sh } = this.poseOf(clip, t, W, H);
      layout.push({ ...entry, cx, cy, rot, sx, sy, sh, copies });
    }
  }

  /** The layer's turn and size once its own animation is out of the way: at its largest, as it ends up turned. */
  restingPose(clip, lt, t, W, H) {
    const { transform: tr } = animatedState(clip, lt, W, H);
    const keys = (k) => clip.keyframes?.[k];
    const most = (k) => keys(k).reduce((m, f) => (Math.abs(f.v) > Math.abs(m) ? f.v : m), 0);
    if (keys('scale')?.length) tr.scale = most('scale');
    if (keys('scaleY')?.length) tr.scaleY = most('scaleY');
    else if (keys('scale')?.length && !scaleSplit(clip)) tr.scaleY = tr.scale;
    if (keys('rotation')?.length) tr.rotation = keys('rotation').at(-1).v;
    const p = this.placeOf(clip, tr, lt, t, W, H);
    return trs(0, 0, p.rot, p.sx, p.sy);
  }

  /** Where the layer is at t, as drawOne() places it. */
  poseOf(clip, t, W, H) {
    const lt = Math.max(0, Math.min(clip.duration, t - clip.start));
    const { transform: tr } = animatedState(clip, lt, W, H);
    const turn = turnOf(this.clips || [], clip, t, W, H);
    if (turn != null) tr.rotation = turn;
    return this.placeOf(clip, tr, lt, t, W, H);
  }

  placeOf(clip, tr, lt, t, W, H) {
    const box = clip.box || { x: 0, y: 0, w: 1, h: 1 };
    let { scale, scaleY } = tr;
    let ox = tr.x * W, oy = tr.y * H;
    if (clip.kenBurns) {
      const k = ease('easeInOut', Math.max(0, Math.min(1, lt / clip.duration)));
      const { from, to } = clip.kenBurns;
      const zoom = from.scale + (to.scale - from.scale) * k;
      scale *= zoom;
      scaleY *= zoom;
      ox += (from.x + (to.x - from.x) * k) * W;
      oy += (from.y + (to.y - from.y) * k) * H;
    }
    return { scale, scaleY, ...this.pose(clip, t, (box.x + box.w / 2) * W + ox, (box.y + box.h / 2) * H + oy, (tr.rotation * Math.PI) / 180, scale * (tr.flipH ? -1 : 1), scaleY * (tr.flipV ? -1 : 1), W, H) };
  }

  drawOne(ctx, clip, t, W, H, layout, opts, depth, doc, inTransition) {
    const local = t - clip.start;
    const lt = Math.max(0, Math.min(clip.duration, local));
    const { transform: tr, crop } = animatedState(clip, lt, W, H);
    // part of a rigged limb: it turns to where its controller is; auto-orient: the way it moves
    const turn = turnOf(this.clips || [], clip, t, W, H);
    if (turn != null) tr.rotation = turn;
    tr.opacity *= fadeFactor(clip, lt) * (clip.dim ?? 1);
    if (tr.opacity <= 0.001) return;
    const unit = H / 1080;
    const box = clip.box || { x: 0, y: 0, w: 1, h: 1 };
    const bx = box.x * W, by = box.y * H, bw = box.w * W, bh = box.h * H;
    const effects = this.effects(clip, lt);
    const { cx, cy, rot, sx, sy, sh, scale, scaleY } = this.placeOf(clip, tr, lt, t, W, H);
    // anchor point: the spot of the layer that sits at its position and that it turns around
    const ax = (tr.ax || 0) * W, ay = (tr.ay || 0) * H;

    ctx.save();
    ctx.globalCompositeOperation = inTransition ? 'source-over' : layerOp(clip);
    ctx.globalAlpha *= Math.max(0, Math.min(1, tr.opacity));
    // a box is a split-screen cell the clip stays inside, except for a sized comp: there the box is
    // only where the comp sits, and it moves and scales freely like any layer
    const fullBox = (box.x === 0 && box.y === 0 && box.w === 1 && box.h === 1) || (clip.kind === 'compound' && !!compFrame(clip.nested))
      // a hook's slot crops in the layer's own space instead (below), so it moves with the layer
      || !!clip.hookSlot;
    if (!fullBox) {
      ctx.beginPath();
      ctx.rect(bx, by, bw, bh);
      ctx.clip();
    }

    if (!MEDIA_KINDS.includes(clip.kind)) {
      // text, stickers and shapes. With a grade or picture effects (Effects / Color tabs) the layer is
      // drawn on its own full-frame canvas first and run through the same WebGL pass as media.
      const color = effectiveColor(clip.color);
      const glFx = Object.keys(effects).some((k) => effects[k].gl && effects[k].intensity > 0);
      const graded = !!this.fx && clip.kind !== 'null' && clip.kind !== 'camera' && clip.kind !== 'light' && clip.kind !== 'model' && (glFx || !colorIsNeutral(color));
      const glow = effects.glow?.intensity > 0 && clip.kind !== 'null';
      const own = graded || glow ? this.layer(slot(depth, 6), W, H) : null;
      const outer = ctx;
      if (own) {
        own.ctx.setTransform(1, 0, 0, 1, 0, 0);
        own.ctx.clearRect(0, 0, W, H);
        own.ctx.save();
        ctx = own.ctx;
      }
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.scale(sx, sy);
      if (sh) ctx.transform(1, 0, sh, 1, 0, 0);
      ctx.translate(-ax, -ay);
      shakeOffset(ctx, effects, lt, unit);
      if (effects.blur?.intensity) ctx.filter = `blur(${effects.blur.intensity * 20 * unit}px)`;
      let size;
      // a null object draws nothing: it only carries a transform for its children
      if (clip.kind === 'null' || clip.kind === 'camera' || clip.kind === 'light') size = opts.preview ? { w: 100 * unit, h: 100 * unit } : null;
      // a model shows only in 3D (Three.js still loading)
      else if (clip.kind === 'model') size = null;
      else if (clip.kind === 'text') {
        // Source Text keyframes, or an expression (data-driven titles, counters)
        const content = textMoves(clip) ? textAt(clip, lt) : null;
        let tx = animatedPaints(clip, 'text', clip.text, PAINT_KEYS.text, lt);
        // keyframed size, spacing and outline, and keyframes on its animators
        const moved = TEXT_NUMBERS.filter(([k]) => clip.keyframes?.[`text.${k}`]?.length || clip.expr?.[`text.${k}`]);
        if (moved.length) tx = { ...tx, ...Object.fromEntries(moved.map(([k, , lo, hi]) => [k, Math.max(lo, Math.min(hi, valueAt(clip, `text.${k}`, lt)))])) };
        if (tx.advanced) tx = { ...tx, animators: liveAnimators(clip, (k) => valueAt(clip, k, lt)) };
        if (moved.some(([k]) => k === 'weight')) tx = { ...tx, weight: Math.round(tx.weight), anyWeight: true };
        if (tx.path === 'mask') tx = { ...tx, pathPoints: valueAt(clip, `mask.${tx.pathMask}.path`, lt) };
        if (TEXT_PATH_KEYS[tx.path]) tx = { ...tx, ...Object.fromEntries(TEXT_PATH_KEYS[tx.path].map((k) => [k, valueAt(clip, `text.${k}`, lt)])) };
        // preview on a slow device skips the per-letter blur (export always draws it)
        size = drawText(ctx, content == null ? tx : { ...tx, content }, lt, clip.duration, unit, { letters: this.letters?.id === clip.id ? this.letters.list : null, fast: !!opts.preview && perfProfile().tier === 'low', markerImage: tx.list?.type === 'image' ? assetImage(tx.list.mediaId) : null });
      }
      else if (clip.kind === 'motion') size = drawMotion(ctx, clip.motion, lt, clip.duration, unit, W, H);
      else size = this.drawSticker(ctx, clip, lt, unit);
      ctx.restore();
      if (own) {
        ctx = outer;
        let pic = own.canvas;
        if (graded) {
          const lut = color.lutId ? this.luts(color.lutId, doc) : null;
          const ps = this.passScale(effects);
          pic = this.fx.process(own.canvas, Math.round(W * ps), Math.round(H * ps), { color, effects, lut, time: lt });
        }
        ctx.drawImage(pic, 0, 0, W, H);
        if (glow) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha *= effects.glow.intensity * 0.6;
          ctx.filter = `blur(${18 * unit}px)`;
          ctx.drawImage(pic, 0, 0, W, H);
        }
        ctx.restore();
        if (effects.lensFlare?.intensity) {
          ctx.save();
          drawLensFlare(ctx, cx - (size?.w || 0) / 3, cy - (size?.h || 0) / 3, W, H, effects.lensFlare.intensity, lt);
          ctx.restore();
        }
      }
      if (layout && size) layout.push({ id: clip.id, cx, cy, rot, sx, sy, sh, x0: -size.w / 2 - ax, y0: -size.h / 2 - ay, x1: size.w / 2 - ax, y1: size.h / 2 - ay, null: clip.kind === 'null' || undefined });
      return;
    }

    // where the picture goes (its size on screen before the layer's own scale)
    const place = (w, h) => {
      const at = pictureFit(clip, w, h, bw, bh, W, H, sx, sy);
      return { ...at, x: -at.dw / 2 - ax + at.offX, y: -at.dh / 2 - ay + at.offY };
    };
    const through = this.behind && clip.kind === 'compound' && deepGlass(clip.nested?.clips) ? this.seenThrough(clip, { cx, cy, rot, sx, sy, sh }, place, W, H, depth) : null;
    const s = this.source(clip, t, W, H, opts, depth, doc, through);
    if (!s || !s.w || !s.h) {
      ctx.restore();
      return;
    }
    const hs = clip.hookSlot;
    const { dw, dh, sw, sh2, offX, offY } = place(s.w, s.h);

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
    const seg = clip.cutout ? this.segment(clip.from0 || clip, s.src, t) : null;
    const mosaic = mosaicAt(clip, lt);
    const needsGL = this.fx && (glFx || !colorIsNeutral(color) || clip.chroma?.enabled || (clip.mask && clip.mask.type !== 'none') || seg || mosaic.length);
    if (needsGL) {
      const k = Math.min(1, Math.max(0.1, (Math.max(dw * Math.abs(scale), dh * Math.abs(scaleY))) / Math.max(s.w, s.h))) * this.passScale(effects);
      pw = Math.max(16, Math.round(s.w * k));
      ph = Math.max(16, Math.round(s.h * k));
      const lut = color.lutId ? this.luts(color.lutId, doc) : null;
      drawable = this.fx.process(s.src, pw, ph, { color, effects, chroma: clip.chroma, mask: clip.mask, mosaic, lut, seg, time: lt, smoothing: this.smoothing });
    }

    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.scale(sx, sy);
    if (sh) ctx.transform(1, 0, sh, 1, 0, 0);
    shakeOffset(ctx, effects, lt, unit);
    const radii = cornersAt(clip, lt, unit);
    const round = radii?.some((r) => r > 0.01);
    if (hs) {
      ctx.beginPath();
      if (round) cornerRect(ctx, -sw / 2 - ax, -sh2 / 2 - ay, sw, sh2, radii);
      else ctx.rect(-sw / 2 - ax, -sh2 / 2 - ay, sw, sh2);
      ctx.clip();
    }
    if (effects.blur?.intensity) ctx.filter = `blur(${effects.blur.intensity * 30 * unit}px)`;
    const cl = Math.max(0, Math.min(0.95, crop.l)), ct = Math.max(0, Math.min(0.95, crop.t));
    const cr = Math.max(0, Math.min(0.95 - cl, crop.r)), cb = Math.max(0, Math.min(0.95 - ct, crop.b));
    let srcX = cl * pw, srcY = ct * ph, srcW = pw * (1 - cl - cr), srcH = ph * (1 - ct - cb);
    const x0 = -dw / 2 + cl * dw - ax + offX, y0 = -dh / 2 + ct * dh - ay + offY;
    const w1 = dw * (1 - cl - cr), h1 = dh * (1 - ct - cb);
    if (round && !hs) {
      if (effects.blur?.intensity || effects.glow?.intensity) {
        // these reach past the picture's edge: round a copy of it, so they aren't cut off
        const k = Math.min(1, 4096 / Math.max(w1 * Math.abs(sx), h1 * Math.abs(sy), 1));
        const cw = Math.max(1, Math.round(w1 * Math.abs(sx) * k)), ch = Math.max(1, Math.round(h1 * Math.abs(sy) * k));
        const c = this.layer(slot(depth, 19), cw, ch);
        c.ctx.save();
        c.ctx.scale(cw / w1, ch / h1);
        c.ctx.beginPath();
        cornerRect(c.ctx, 0, 0, w1, h1, radii);
        c.ctx.clip();
        c.ctx.drawImage(drawable, srcX, srcY, srcW, srcH, 0, 0, w1, h1);
        c.ctx.restore();
        drawable = c.canvas;
        [srcX, srcY, srcW, srcH] = [0, 0, cw, ch];
      } else {
        ctx.beginPath();
        cornerRect(ctx, x0, y0, w1, h1, radii);
        ctx.clip();
      }
    }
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
    // a slot is picked and moved by its rectangle, not by the (cropped) picture inside
    if (layout) layout.push(hs ? { id: clip.id, cx, cy, rot, sx, sy, x0: -sw / 2 - ax, y0: -sh2 / 2 - ay, x1: sw / 2 - ax, y1: sh2 / 2 - ay, media: true } : { id: clip.id, cx, cy, rot, sx, sy, x0, y0, x1: x0 + w1, y1: y0 + h1, media: true });
  }

  /**
   * What is behind a pre-comp, as seen from inside it: the picture so far, moved back by the
   * pre-comp's own transform. Glass in there blurs it together with the pre-comp's own layers.
   */
  seenThrough(clip, p, place, W, H, depth) {
    const f = compFrame(clip.nested);
    const x = f ? Math.round(f.x * W) : 0, y = f ? Math.round(f.y * H) : 0;
    const w = f ? Math.max(1, Math.min(W - x, Math.round(f.w * W))) : W, h = f ? Math.max(1, Math.min(H - y, Math.round(f.h * H))) : H;
    const at = place(w, h);
    // pre-comp px -> frame px, the way drawClip puts its picture down
    const cos = Math.cos(p.rot), sin = Math.sin(p.rot);
    const m = new DOMMatrix([cos, sin, -sin, cos, p.cx, p.cy]).multiply(new DOMMatrix([p.sx, 0, 0, p.sy, 0, 0])).multiply(new DOMMatrix([1, 0, p.sh || 0, 1, 0, 0]))
      .multiply(new DOMMatrix([at.dw / w, 0, 0, at.dh / h, at.x, at.y])).multiply(new DOMMatrix([1, 0, 0, 1, -x, -y]));
    if (!(Math.abs(m.a * m.d - m.b * m.c) > 1e-6)) return null; // scaled to nothing
    const l = this.layer(slot(depth, 21), W, H);
    l.ctx.setTransform(m.inverse());
    for (const pic of [this.through, this.behind]) if (pic) l.ctx.drawImage(pic, 0, 0);
    l.ctx.setTransform(1, 0, 0, 1, 0, 0);
    return l.canvas;
  }

  drawSticker(ctx, clip, t, unit) {
    const a = stickerAnim(clip.sticker?.anim || clip.shape?.anim, t, unit * 200);
    ctx.translate(a.dx, a.dy);
    ctx.rotate((a.rotation * Math.PI) / 180);
    ctx.scale(a.scale, a.scale);
    if (clip.kind === 'shape') {
      // size can be keyframed or driven by an expression (charts)
      const w = Math.max(0, valueAt(clip, 'shape.w', t)) * unit, h = Math.max(0, valueAt(clip, 'shape.h', t)) * unit;
      const shape = { ...animatedPaints(clip, 'shape', clip.shape, PAINT_KEYS.shape, t), strokeWidth: (clip.shape.strokeWidth || 0) * unit };
      // the operators' settings can be keyframed
      if (SHAPE_OPERATORS.some((o) => shape[o.id])) for (const k of Object.keys(SHAPE_OPS)) shape[k] = valueAt(clip, `shape.${k}`, t);
      if (shape.items) {
        const moved = movedItems(clip);
        if (moved.length) shape.items = itemsAt(shape.items, moved, (k) => valueAt(clip, k, t));
      }
      const radii = cornersAt(clip, t, unit);
      if (radii) shape.corners = radii;
      // an animated path: drawn from its outlines, whatever the shape was
      drawShapeLayer(ctx, clip.keyframes?.['shape.path']?.length || clip.expr?.['shape.path']?.code ? shapeWithOutlines(shape, valueAt(clip, 'shape.path', t)) : shape, w, h, unit, t);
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

const whiteItems = (items) => items.map((i) => ({ ...i, ...(i.color !== undefined ? { color: solidPaint(i.color) } : {}), ...(i.items ? { items: whiteItems(i.items) } : {}) }));

/** Is there glass in a pre-comp's layers, or in the pre-comps inside it? */
const deepGlass = (clips) => !!clips?.some((c) => !c.hidden && (hasGlass(c) || deepGlass(c.nested?.clips)));

/** The size a w × h picture is drawn at before the layer's own scale, and its hook slot (sw × sh2) with the shift inside it. */
function pictureFit(clip, w, h, bw, bh, W, H, sx, sy) {
  // hookFit: a pre-comp a hook put in a layer's place keeps its shape in that box (older hooks)
  const fit = clip.hookFit || (['compound', 'placeholder', 'color', 'overlay'].includes(clip.kind) ? 'fill' : clip.fit || 'contain');
  let fx = bw / w, fy = bh / h;
  if (fit === 'contain') fx = fy = Math.min(fx, fy);
  else if (fit === 'cover') fx = fy = Math.max(fx, fy);
  else if (fit === 'width') fy = fx;
  else if (fit === 'height') fx = fy;
  let dw = w * fx, dh = h * fy;
  // a media hook's slot (essentials.js): the picture fills the rectangle the replaced layer showed,
  // measured as it ends up on screen, so a solid scaled to 3:1 still shows the picture unstretched
  const hs = clip.hookSlot;
  if (!hs) return { dw, dh, sw: 0, sh2: 0, offX: 0, offY: 0 };
  const sw = hs.w * W, sh2 = hs.h * H;
  const ax2 = Math.abs(sx) || 1e-6, ay2 = Math.abs(sy) || 1e-6;
  if (hs.fit === 'stretch') {
    dw = sw;
    dh = sh2;
  } else {
    const kx = (sw * ax2) / w, ky = (sh2 * ay2) / h;
    const k = hs.fit === 'contain' ? Math.min(kx, ky) : Math.max(kx, ky);
    dw = (w * k) / ax2;
    dh = (h * k) / ay2;
  }
  const zoom = hs.zoom > 0 ? hs.zoom : 1;
  return { dw: dw * zoom, dh: dh * zoom, sw, sh2, offX: (hs.x || 0) * sw, offY: (hs.y || 0) * sh2 };
}

/** The layer's corner radii in canvas px [tl, tr, br, bl] at local time lt, or null when it has none. */
function cornersAt(clip, lt, unit) {
  return clip.corners ? CORNERS.map((k) => Math.max(0, valueAt(clip, `corner.${k}`, lt)) * unit) : null;
}

/**
 * Swap `ctx`'s picture for `pic`'s where `cut` is opaque: old × (1 − cut) + new × cut. Exact on a
 * transparent background too. `pic` ({ canvas, ctx }) is cut in the process.
 */
function blendThrough(ctx, pic, cut, opacity) {
  pic.ctx.save();
  pic.ctx.setTransform(1, 0, 0, 1, 0, 0);
  pic.ctx.globalAlpha = 1;
  pic.ctx.globalCompositeOperation = 'destination-in';
  pic.ctx.drawImage(cut, 0, 0);
  pic.ctx.restore();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = opacity;
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(cut, 0, 0);
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(pic.canvas, 0, 0);
  ctx.restore();
}

const without = (obj, keys) => (obj ? Object.fromEntries(Object.entries(obj).filter(([k]) => !keys.includes(k))) : obj);
const solidPaint = (p) => (isEmptyPaint(p) ? p : '#fff');
/**
 * The layer as its glass sees it: the same outline and motion, drawn fully opaque, with nothing
 * around it (shadow, glow, blur). A shape without a fill is glass inside its outline as well.
 */
function glassPane(clip) {
  const c = {
    ...clip,
    transform: { ...clip.transform, opacity: 1 },
    keyframes: without(clip.keyframes, ['opacity', 'fill', 'shape.fill', 'shape.stroke', 'text.color', 'text.strokeColor', 'text.bgColor', ...movedItems(clip).filter((k) => k.endsWith('.color'))]),
    expr: without(clip.expr, ['opacity']),
    fade: null,
    movesSolid: true,
    color: null,
    bgFill: null,
    // shake moves the layer; the rest only change how it looks
    effects: clip.effects?.filter((e) => e.type === 'shake') || [],
  };
  if (clip.kind === 'color') c.fill = '#fff';
  if (clip.kind === 'shape' && clip.shape) {
    const s = clip.shape;
    c.shape = { ...s, fill: '#fff', stroke: solidPaint(s.stroke) };
    if (s.items) c.shape.items = whiteItems(s.items);
    if (s.parts) c.shape.parts = s.parts.map((p) => ({ ...p, ...(p.fill === undefined ? {} : { fill: solidPaint(p.fill) }), ...(p.stroke === undefined ? {} : { stroke: solidPaint(p.stroke) }) }));
  }
  if (clip.kind === 'text' && clip.text) {
    const x = clip.text;
    c.text = { ...x, color: '#fff', strokeColor: solidPaint(x.strokeColor), bgColor: solidPaint(x.bgColor), shadow: false };
  }
  return c;
}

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

// how a mask combines with the masks above it (canvas has no alpha min / max, so Darken and
// Lighten use the closest operation)
/**
 * A mask whose soft edge differs from point to point: outlines from the path to where each point's
 * feather ends, each adding a little. Returns the size of a step, for smoothing them over.
 */
function softOutline(c, line, unit, grow) {
  const far = Math.max(...line.map((p) => Math.abs(p.f))) * unit;
  const steps = far > 100 ? 64 : far > 12 ? 32 : 16;
  c.globalCompositeOperation = 'lighter';
  c.globalAlpha = 1 / steps;
  for (let i = 0; i < steps; i++) {
    c.beginPath();
    for (const p of line) {
      const d = grow + p.f * unit * ((i + 0.5) / steps);
      c.lineTo(p.x + p.nx * d, p.y + p.ny * d);
    }
    c.closePath();
    c.fill();
  }
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  return far / steps;
}
const MASK_OPS = { add: 'source-over', lighten: 'source-over', subtract: 'destination-out', intersect: 'destination-in', darken: 'destination-in', difference: 'xor' };

/** How a layer composites onto what is below it. */
export const layerOp = (clip) => (clip.preserve ? 'source-atop' : compositeOp(blendOf(clip)));
/** The blend mode a clip draws with: Normal while its Opacity & blend section is switched off. */
export const blendOf = (clip) => (sectionOff(clip, 'opacity') ? 'normal' : clip.blend);

export function effectMap(clip, local) {
  const out = {};
  for (const e of clip.fxOff ? [] : clip.effects || []) {
    if (e.enabled === false) continue;
    const intensity = clip.keyframes?.[`fx.${e.id}`] ? valueAt(clip, `fx.${e.id}`, local) : e.intensity;
    const gl = GL_EFFECTS.has(e.type);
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

