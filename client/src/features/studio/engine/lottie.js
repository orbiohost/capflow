/*
 * Lottie (Bodymovin JSON) export of a composition: shape, solid, text and null layers, pre-comps,
 * transforms with their keyframes and easing, parenting, masks, track mattes, Trim Paths and
 * Repeater. Things Lottie can't hold (video, images, GPU effects, 3D) are left out and listed.
 *
 * Units: Lottie works in comp pixels with y down, like After Effects, so positions convert directly.
 * Keyframe easing maps 1:1 (our segment curve [x1, y1, x2, y2] = Lottie's o / i handles).
 * Expressions, bounce-style eases and other things Lottie can't describe are baked per frame.
 */
import { EASINGS, SHAPE_OPERATORS, clipEnd, frameSize, hasGlass, isPhysicsEase, scaleSplit, valueAt } from '../model';
import { drawShape, shapeParts } from './draw';
import { alphaOf, isGradient, paintColor, renderStops } from './paint';
import { textAt, textMoves } from './expressions';
import { turnOf } from './layerMath';
import { hasHandle } from '@framity/shared/studio/motionPath';
import { shapeWithOutlines } from '@framity/shared/studio/morph';
import { itemLabel, itemOutlines, itemsAt, movedItems, walkItems } from '@framity/shared/studio/shapeItems';
import { itemDraws } from './shapeItems';

const BLEND = { normal: 0, multiply: 1, screen: 2, overlay: 3, darken: 4, lighten: 5, 'color-dodge': 6, 'color-burn': 7, 'hard-light': 8, 'soft-light': 9, difference: 10, exclusion: 11, hue: 12, saturation: 13, color: 14, luminosity: 15, add: 16 };
const MASK_MODE = { add: 'a', subtract: 's', intersect: 'i', lighten: 'l', darken: 'd', difference: 'f', none: 'n' };
const MATTE = { alpha: 1, alphaInv: 2, luma: 3, lumaInv: 4 };
const LINEAR = { o: { x: [0], y: [0] }, i: { x: [1], y: [1] } };

function rgb(hex, alpha = 1) {
  const m = String(hex || '').match(/^#?([0-9a-f]{6})/i);
  if (m) {
    const n = parseInt(m[1], 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, alpha];
  }
  const r = String(hex || '').match(/rgba?\(([^)]+)\)/);
  if (r) {
    const [a, b, c, d = 1] = r[1].split(',').map(Number);
    return [a / 255, b / 255, c / 255, d * alpha];
  }
  return [1, 1, 1, alpha];
}

/**
 * A Lottie gradient fill ('gf') or stroke ('gs') for a paint over a w × h box centred on 0, 0.
 * Lottie has linear and radial only: angular and diamond come out radial.
 */
function gradientItem(p, w, h, stroke) {
  const stops = renderStops(p);
  const [cx, cy] = (p.center || [0.5, 0.5]).map((v, i) => (v - 0.5) * (i ? h : w));
  let t = 2, sp, ep;
  if (p.type === 'linear' || !p.type) {
    const a = (((p.angle ?? 90) - 90) * Math.PI) / 180;
    const dx = Math.cos(a), dy = Math.sin(a);
    const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
    t = 1; sp = [-dx * half, -dy * half]; ep = [dx * half, dy * half];
  } else {
    const r = Math.hypot(w / 2 + Math.abs(cx), h / 2 + Math.abs(cy));
    sp = [cx, cy]; ep = [cx + r, cy];
  }
  const cols = stops.flatMap((st) => [st.pos, ...rgb(paintColor(st.color)).slice(0, 3)]);
  const alphas = stops.some((st) => alphaOf(st.color) < 0.999) ? stops.flatMap((st) => [st.pos, alphaOf(st.color)]) : [];
  return {
    ty: stroke ? 'gs' : 'gf', o: { a: 0, k: 100 }, r: 1, t,
    s: { a: 0, k: r3(sp) }, e: { a: 0, k: r3(ep) },
    g: { p: stops.length, k: { a: 0, k: r3([...cols, ...alphas]) } },
  };
}

const r3 = (v) => (Array.isArray(v) ? v.map(r3) : typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);

class Exporter {
  constructor(doc, fps, W, H) {
    this.doc = doc;
    this.fps = fps;
    this.W = W;
    this.H = H;
    this.unit = H / 1080;
    this.assets = [];
    this.fonts = new Map();
    this.skipped = new Map();
  }

  skip(what, name) {
    this.skipped.set(what, [...(this.skipped.get(what) || []), name]);
  }

  /**
   * A Lottie animated property for one of a layer's keys. map(v) converts our value to Lottie's.
   * Keyframes keep their easing; expressions and physics eases are baked frame by frame.
   */
  prop(clip, key, map, t0 = 0) {
    const frames = clip.keyframes?.[key];
    const hasExpr = exprAffects(clip, key);
    if (hasExpr || frames?.some((f) => isPhysicsEase(f.ease) || hasHandle(f))) return this.bake(clip, (lt) => map(valueAt(clip, key, lt)), t0);
    if (!frames?.length) return { a: 0, k: r3(map(valueAt(clip, key, 0))) };
    if (frames.length === 1) return { a: 0, k: r3(map(frames[0].v)) };
    return {
      a: 1,
      k: frames.map((f, i) => {
        const kf = { t: r3((clip.start + f.t - t0) * this.fps), s: [r3(map(f.v))].flat() };
        if (i === frames.length - 1) return kf;
        if (f.ease === 'hold') return { ...kf, h: 1 };
        const c = Array.isArray(f.ease) ? f.ease : EASINGS[f.ease || 'linear'] || EASINGS.linear;
        return { ...kf, o: { x: [r3(c[0])], y: [r3(c[1])] }, i: { x: [r3(c[2])], y: [r3(c[3])] } };
      }),
    };
  }

  /** Sample a value every frame of the layer (linear between frames). */
  bake(clip, fn, t0 = 0) {
    const k = [];
    const n = Math.max(1, Math.round(clip.duration * this.fps));
    let last = null;
    for (let i = 0; i <= n; i++) {
      const lt = Math.min(clip.duration, i / this.fps);
      const s = [r3(fn(lt))].flat();
      const same = last && JSON.stringify(s) === last;
      last = JSON.stringify(s);
      // drop frames in the middle of a still stretch
      if (same && i < n && JSON.stringify([r3(fn(Math.min(clip.duration, (i + 1) / this.fps)))].flat()) === last) continue;
      k.push({ t: r3((clip.start + lt - t0) * this.fps), s, ...LINEAR });
    }
    return k.length > 1 ? { a: 1, k } : { a: 0, k: k[0]?.s.length === 1 ? k[0].s[0] : k[0]?.s };
  }

  /** The layer's ks (transform). origin: where its content's (0, 0) sits relative to the anchor. */
  transform(clip, origin, t0) {
    const { W, H } = this;
    const box = clip.box || { x: 0, y: 0, w: 1, h: 1 };
    const rx = (box.x + box.w / 2) * W, ry = (box.y + box.h / 2) * H;
    const fx = clip.transform?.flipH ? -1 : 1, fy = clip.transform?.flipV ? -1 : 1;
    const anchorAnimated = clip.keyframes?.ax?.length || clip.keyframes?.ay?.length || exprAffects(clip, 'ax');
    const anchor = (lt) => [origin[0] + valueAt(clip, 'ax', lt) * W, origin[1] + valueAt(clip, 'ay', lt) * H];
    const fade = clip.fade?.in > 0 || clip.fade?.out > 0;
    return {
      a: anchorAnimated ? this.bake(clip, anchor, t0) : { a: 0, k: r3(anchor(0)) },
      p: { s: true, x: this.prop(clip, 'x', (v) => rx + v * W, t0), y: this.prop(clip, 'y', (v) => ry + v * H, t0) },
      s: clip.keyframes?.scaleY?.length || (scaleSplit(clip) && (clip.keyframes?.scale?.length || exprAffects(clip, 'scale')))
        ? this.bake(clip, (lt) => [valueAt(clip, 'scale', lt) * 100 * fx, valueAt(clip, 'scaleY', lt) * 100 * fy, 100], t0)
        : clip.keyframes?.scale?.length || exprAffects(clip, 'scale')
        ? this.prop(clip, 'scale', (v) => [v * 100 * fx, v * 100 * fy, 100], t0)
        : { a: 0, k: r3([valueAt(clip, 'scale', 0) * 100 * fx, valueAt(clip, 'scaleY', 0) * 100 * fy, 100]) },
      // a rigged limb turns to its controller, and a layer may face along its path: worked out for each frame
      r: turnOf(this.clips || [], clip, clip.start, W, H) != null ? this.turned(clip, t0)
        : this.prop(clip, 'rotation', (v) => v, t0),
      o: fade ? this.bake(clip, (lt) => valueAt(clip, 'opacity', lt) * 100 * fadeK(clip, lt), t0) : this.prop(clip, 'opacity', (v) => v * 100, t0),
    };
  }

  /** The rotation of such a layer, always the short way round from one frame to the next. */
  turned(clip, t0) {
    let last = null;
    const seen = new Map();
    return this.bake(clip, (lt) => {
      if (seen.has(lt)) return seen.get(lt);
      let a = turnOf(this.clips || [], clip, clip.start + lt, this.W, this.H) ?? 0;
      if (last !== null) a -= Math.round((a - last) / 360) * 360;
      seen.set(lt, (last = a));
      return a;
    }, t0);
  }

  /** Our clips (one composition) as Lottie layers, top first. */
  layers(clips, tracks, t0 = 0) {
    const order = [];
    for (const tr of tracks) {
      if (tr.type === 'audio' || tr.hidden) continue;
      for (const c of clips.filter((x) => x.trackId === tr.id).sort((a, b) => a.start - b.start)) order.push(c);
    }
    const ind = new Map(order.map((c, i) => [c.id, i + 1]));
    const out = [], outer = this.clips;
    order.forEach((c, i) => {
      this.clips = clips; // a pre-comp among them sets its own
      const L = this.layer(c, t0);
      if (!L) return;
      L.ind = ind.get(c.id);
      if (c.parentId && ind.has(c.parentId)) L.parent = ind.get(c.parentId);
      if (c.hidden) L.hd = true;
      if (c.blend && BLEND[c.blend] != null) L.bm = BLEND[c.blend];
      // a track matte has to be the layer right above it in Lottie
      if (c.matte?.id) {
        const above = order[i - 1];
        const prev = out[out.length - 1];
        if (above?.id === c.matte.id && prev?.ind === ind.get(above.id)) {
          L.tt = MATTE[c.matte.mode] || 1;
          prev.td = 1;
          delete prev.hd;
        } else this.skip('Track mattes from a layer that isn’t right above', c.name || c.kind);
      }
      out.push(L);
    });
    this.clips = outer;
    return out;
  }

  layer(c, t0) {
    const { W, H, fps } = this;
    if (c.guide || c.kind === 'adjustment' || c.kind === 'camera' || c.kind === 'light') return null;
    const base = {
      ddd: 0, nm: c.name || c.kind, sr: 1, st: 0, ao: 0,
      ip: r3((c.start - t0) * fps), op: r3((clipEnd(c) - t0) * fps),
    };
    if (c.gfx?.length || c.effects?.length) this.skip('Effects', c.name || c.kind);
    if (hasGlass(c)) this.skip('Glass (background blur)', c.name || c.kind);
    if (c.corners && (c.kind !== 'shape' || new Set(Object.values(c.corners)).size > 1)) this.skip(c.kind === 'shape' ? 'Different corner radii (the first one kept)' : 'Rounded corners', c.name || c.kind);
    if (c.threeD) this.skip('3D (exported flat)', c.name || c.kind);
    if (c.paint?.strokes?.length) this.skip('Paint strokes', c.name || c.kind);
    let L;
    if (c.kind === 'null') L = { ...base, ty: 3, ks: this.transform(c, [0, 0], t0) };
    else if (c.kind === 'color') {
      const box = c.box || { x: 0, y: 0, w: 1, h: 1 };
      const sw = Math.round(box.w * W), sh = Math.round(box.h * H);
      L = { ...base, ty: 1, sc: paintColor(c.fill, '#222222'), sw, sh, ks: this.transform(c, [sw / 2, sh / 2], t0) };
    } else if (c.kind === 'shape') L = { ...base, ty: 4, ks: this.transform(c, [0, 0], t0), shapes: this.shapes(c, t0) };
    else if (c.kind === 'text') L = this.text(c, base, t0);
    else if (c.kind === 'compound' && c.nested) {
      const id = `comp_${this.assets.length}`;
      // nested times: layer time = in + (comp time - start) * speed
      this.assets.push({ id, nm: c.name || 'Pre-comp', layers: this.layers(c.nested.clips, c.nested.tracks, 0) });
      if (c.ramp || c.keyframes?.remap?.length) this.skip('Speed ramps / time remapping on pre-comps', c.name || 'Pre-comp');
      L = { ...base, ty: 0, refId: id, w: W, h: H, sr: r3(1 / (c.speed || 1)), st: r3((c.start - t0 - (c.in || 0) / (c.speed || 1)) * fps), ks: this.transform(c, [W / 2, H / 2], t0) };
    } else {
      this.skip({ video: 'Video', image: 'Images', gif: 'GIFs', audio: 'Audio', sticker: 'Stickers', motion: 'Motion graphics', lottie: 'Lottie layers', model: '3D models', overlay: 'Overlays' }[c.kind] || c.kind, c.name || c.kind);
      return null;
    }
    const masks = this.masks(c, t0);
    if (masks.length) {
      L.hasMask = true;
      L.masksProperties = masks;
    }
    return L;
  }

  text(c, base, t0) {
    const { unit } = this;
    const tx = c.text || {};
    if (isGradient(tx.color) || isGradient(tx.strokeColor)) this.skip('Gradient text (exported as its first colour)', c.name || 'Text');
    if (tx.runs?.list?.length) this.skip('Styles of single words (the text\'s own kept)', c.name || 'Text');
    const font = tx.font || 'Montserrat';
    const style = tx.weight >= 700 ? 'Bold' : 'Regular';
    const fName = `${font.replace(/\s+/g, '')}-${style}`;
    this.fonts.set(fName, { fName, fFamily: font, fStyle: style, ascent: 75 });
    const doc = (content) => ({
      s: r3((tx.size || 80) * unit), f: fName, t: tx.uppercase ? String(content).toUpperCase() : String(content),
      j: tx.align === 'left' ? 0 : tx.align === 'right' ? 1 : 2,
      tr: r3((tx.letterSpacing || 0) * 10), lh: r3((tx.size || 80) * (tx.lineHeight || 1.15) * unit), ls: 0,
      fc: rgb(paintColor(tx.color)).slice(0, 3), ...(tx.strokeWidth > 0 ? { sc: rgb(paintColor(tx.strokeColor, '#000000')).slice(0, 3), sw: r3(tx.strokeWidth * unit), of: true } : {}),
    });
    let k = [{ s: doc(tx.content ?? ''), t: 0 }];
    // Source Text keyframes and expressions (counters, data): one text keyframe per change
    if (textMoves(c)) {
      k = [];
      let last = null;
      const n = Math.max(1, Math.round(c.duration * this.fps));
      // the frame at the out point isn't shown
      for (let i = 0; i < n; i++) {
        const lt = i / this.fps;
        const v = textAt(c, lt);
        if (v !== last) k.push({ s: doc(v), t: r3((c.start + lt - t0) * this.fps) });
        last = v;
      }
    }
    if (tx.advanced || (tx.anim && (tx.anim.in !== 'none' || tx.anim.out !== 'none' || tx.anim.loop !== 'none'))) this.skip('Text animations', c.name || 'Text');
    // Lottie text sits on its baseline: lift it so the block is centred like ours
    return { ...base, ty: 5, ks: this.transform(c, [0, -(tx.size || 80) * unit * 0.35], t0), t: { d: { k }, p: {}, m: { g: 1, a: { a: 0, k: [0, 0] } }, a: [] } };
  }

  shapes(c, t0) {
    const { unit } = this;
    const sh = c.shape || {};
    if (sh.items) return this.contents(c, t0);
    const size = (lt) => [Math.max(0, valueAt(c, 'shape.w', lt)) * unit, Math.max(0, valueAt(c, 'shape.h', lt)) * unit];
    const sized = c.keyframes?.['shape.w']?.length || c.keyframes?.['shape.h']?.length || c.expr?.['shape.size'];
    const s = sized ? this.bake(c, size, t0) : { a: 0, k: r3(size(0)) };
    const [w, h] = size(0);
    // a drawing is one group per part, the topmost first
    const morph = c.keyframes?.['shape.path']?.length > 0 || (!!c.expr?.['shape.path']?.code && c.expr['shape.path'].on !== false);
    const drawn = { ...sh, strokeWidth: (sh.strokeWidth || 0) * unit };
    const out = shapeParts(morph ? { ...shapeWithOutlines(drawn, valueAt(c, 'shape.path', 0)), morph: true } : drawn, w, h).map((p) => this.shapeGroup(c, p, w, h, s, sized, t0)).reverse();
    if (sh.repeat) {
      const lt = 0;
      out.push({
        ty: 'rp', m: 1, c: { a: 0, k: Math.round(valueAt(c, 'shape.repCopies', lt)) }, o: { a: 0, k: 0 },
        tr: {
          ty: 'tr', p: { a: 0, k: r3([valueAt(c, 'shape.repX', lt) * unit, valueAt(c, 'shape.repY', lt) * unit]) }, a: { a: 0, k: [0, 0] },
          s: { a: 0, k: r3([valueAt(c, 'shape.repScale', lt) * 100, valueAt(c, 'shape.repScale', lt) * 100]) }, r: { a: 0, k: r3(valueAt(c, 'shape.repRot', lt)) },
          so: { a: 0, k: 100 }, eo: { a: 0, k: r3(valueAt(c, 'shape.repOpacity', lt) * 100) },
        },
      });
      if (['shape.repCopies', 'shape.repX', 'shape.repY', 'shape.repRot', 'shape.repScale', 'shape.repOpacity'].some((k) => c.keyframes?.[k]?.length)) this.skip('Animated Repeater settings (first value kept)', c.name || 'Shape');
    }
    if (sh.anim && sh.anim !== 'none') this.skip('Sticker animations', c.name || 'Shape');
    return out;
  }

  /**
   * A shape's contents. Lists, groups, trims and repeaters are the same in Lottie. Merge Paths and the
   * operators players don't know are worked out here and exported as plain paths.
   */
  contents(c, t0) {
    const { unit } = this, sh = c.shape, name = c.name || 'Shape';
    const w = Math.max(0, valueAt(c, 'shape.w', 0)) * unit, h = Math.max(0, valueAt(c, 'shape.h', 0)) * unit;
    if (sh.anim && sh.anim !== 'none') this.skip('Sticker animations', name);
    const moved = movedItems(c);
    if (c.keyframes?.['shape.w']?.length || c.keyframes?.['shape.h']?.length) this.skip('Animated size of custom shapes', name);
    const num = (i, k, fn = (v) => v) => this.prop(c, `item.${i.id}.${k}`, fn, t0);
    const pair = (i, kx, ky, f) => (moved.some((k) => k === `item.${i.id}.${kx}` || k === `item.${i.id}.${ky}`)
      ? this.bake(c, (lt) => [f(valueAt(c, `item.${i.id}.${kx}`, lt)), f(valueAt(c, `item.${i.id}.${ky}`, lt))], t0)
      : { a: 0, k: r3([f(valueAt(c, `item.${i.id}.${kx}`, 0)), f(valueAt(c, `item.${i.id}.${ky}`, 0))]) });
    const px = (v) => v * unit, pct = (v) => v * 100;
    const paint = (i, width, own) => {
      const line = { lc: { butt: 1, round: 2, square: 3 }[i.cap] || 2, lj: { miter: 1, round: 2, bevel: 3 }[i.join] || 2, ml: 4 };
      const o = own === undefined ? num(i, 'opacity', pct) : { a: 0, k: r3(own * 100) };
      if (isGradient(i.color)) {
        if (['angular', 'diamond'].includes(i.color.type)) this.skip('Angular / diamond gradients (exported as radial)', name);
        const g = { ...gradientItem(i.color, w, h, i.type === 'stroke'), o };
        return i.type === 'stroke' ? { ...g, w: width, ...line } : { ...g, r: i.rule === 'evenodd' ? 2 : 1 };
      }
      const key = `item.${i.id}.color`, colour = moved.includes(key) && !c.keyframes?.[key]?.some((f) => isGradient(f.v)) ? this.bake(c, (lt) => rgb(valueAt(c, key, lt)), t0) : { a: 0, k: rgb(i.color) };
      if (i.type === 'fill') return { ty: 'fl', c: colour, o, r: i.rule === 'evenodd' ? 2 : 1 };
      // our dashes are as long as they say, ends included; a player adds the ends to them
      const ends = i.cap === 'butt' ? 0 : i.width ?? 6;
      const dash = i.dash > 0 || i.gap > 0 ? { d: [{ n: 'd', nm: 'dash', v: num(i, 'dash', (v) => (ends ? Math.max(0.01, v - ends) : v) * unit) }, { n: 'g', nm: 'gap', v: num(i, 'gap', (v) => (v + ends) * unit) }, { n: 'o', nm: 'offset', v: num(i, 'dashOffset', (v) => -v * unit) }] } : {};
      return { ty: 'st', c: colour, o, w: width, ...line, ...dash };
    };
    const still = { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } };
    const native = ['trim', 'repeat'];
    let bake = false;
    walkItems(sh.items, (i) => {
      if (i.on === false) return;
      if (i.type === 'merge' || (i.op && !native.includes(i.op))) bake = true;
      if (i.type === 'stroke' && (i.taStart > 0 || i.taEnd > 0 || i.waAmount > 0)) this.skip('Taper and wave of strokes', name);
    });
    if (bake) {
      if (moved.some((k) => !k.endsWith('.color'))) this.skip('Animated contents with Merge Paths or path operators (first frame kept)', name);
      return itemDraws({ ...sh, items: itemsAt(sh.items, moved, (k) => valueAt(c, k, 0)) }, w, h, unit).map((d) => ({
        ty: 'gr', nm: d.item.name || name, it: [
          ...d.paths.map((p) => {
            const v = p.closed ? p.pts.slice(0, -1) : p.pts, zero = v.map(() => [0, 0]);
            return { ty: 'sh', d: 1, ks: { a: 0, k: { c: !!p.closed, v: v.map((q) => r3(q)), i: zero, o: zero } } };
          }),
          paint({ ...d.item, rule: d.rule }, { a: 0, k: r3((d.item.width ?? 6) * unit * d.scale) }, d.alpha), still,
        ],
      }));
    }
    const list = (items) => items.filter((i) => i.on !== false).flatMap((i) => {
      if (i.type === 'group') {
        const skew = valueAt(c, `item.${i.id}.skew`, 0);
        return [{ ty: 'gr', nm: itemLabel(i), it: [...list(i.items), { ty: 'tr', p: pair(i, 'x', 'y', px), a: pair(i, 'ax', 'ay', px), s: pair(i, 'sx', 'sy', pct), r: num(i, 'rot'), o: num(i, 'opacity', pct), ...(skew ? { sk: { a: 0, k: r3(-skew) }, sa: { a: 0, k: 0 } } : {}) }] }];
      }
      if (i.type === 'path') {
        const mine = moved.filter((k) => k.startsWith(`item.${i.id}.`));
        const shapeAt = (lt) => itemOutlines({ w: w / unit, h: h / unit, items: itemsAt([i], mine, (k) => valueAt(c, k, lt)) });
        const path = (o) => ({ c: o.closed !== false, v: o.points.map((p) => r3([p.x * w, p.y * h])), i: o.points.map((p) => r3([(p.ix || 0) * w, (p.iy || 0) * h])), o: o.points.map((p) => r3([(p.ox || 0) * w, (p.oy || 0) * h])) });
        const first = shapeAt(0);
        if (!mine.length) return first.map((o) => ({ ty: 'sh', d: 1, ks: { a: 0, k: path(o) } }));
        const steps = Array.from({ length: Math.max(1, Math.round(c.duration * this.fps)) + 1 }, (_, n) => Math.min(c.duration, n / this.fps)).map((lt) => [r3((c.start + lt - t0) * this.fps), shapeAt(lt)]);
        if (steps.some(([, s]) => s.length !== first.length || s.some((o, j) => o.points.length !== first[j].points.length))) {
          this.skip('Paths that change their number of points (first frame kept)', name);
          return first.map((o) => ({ ty: 'sh', d: 1, ks: { a: 0, k: path(o) } }));
        }
        return first.map((_, j) => ({ ty: 'sh', d: 1, ks: { a: 1, k: steps.map(([t, s]) => ({ t, s: [path(s[j])], h: 1 })) } }));
      }
      if (i.type === 'fill' || i.type === 'stroke') return [paint(i, i.type === 'stroke' ? num(i, 'width', px) : null)];
      if (i.op === 'trim') return [{ ty: 'tm', m: 1, s: num(i, 'trimStart', pct), e: num(i, 'trimEnd', pct), o: num(i, 'trimOffset', (v) => v * 360) }];
      return [{ ty: 'rp', m: 1, c: num(i, 'repCopies', Math.round), o: { a: 0, k: 0 }, tr: { ty: 'tr', p: pair(i, 'repX', 'repY', px), a: { a: 0, k: [0, 0] }, s: pair(i, 'repScale', 'repScale', pct), r: num(i, 'repRot'), so: { a: 0, k: 100 }, eo: num(i, 'repOpacity', pct) } }];
    });
    return list(sh.items);
  }

  /** A plain colour, following its keyframes. A drawing's parts have their own, which don't change. */
  colour(c, key, value, t0) {
    const frames = c.keyframes?.[key];
    if ((!frames?.length && !c.expr?.[key]) || (c.shape.type === 'vector' && !c.shape.flat) || frames?.some((f) => isGradient(f.v))) return { a: 0, k: rgb(value) };
    return this.bake(c, (lt) => rgb(valueAt(c, key, lt)), t0);
  }

  /** One shape (or one part of a drawing) as a Lottie group. Outline widths are in output pixels. */
  shapeGroup(c, sh, w, h, s, sized, t0) {
    const items = [];
    if (sh.type === 'rect' || sh.type === 'roundRect') items.push({ ty: 'rc', d: 1, p: { a: 0, k: [0, 0] }, s, r: c.corners ? this.prop(c, 'corner.tl', (v) => v * this.unit, t0) : { a: 0, k: sh.type === 'roundRect' ? r3(Math.min(w, h) * 0.2) : 0 } });
    else if (sh.type === 'circle') items.push({ ty: 'el', d: 1, p: { a: 0, k: [0, 0] }, s });
    else if (sh.type === 'star' || sh.type === 'burst') {
      const or = Math.min(w, h) / 2;
      items.push({ ty: 'sr', sy: 1, d: 1, pt: { a: 0, k: sh.type === 'star' ? 5 : 12 }, p: { a: 0, k: [0, 0] }, r: { a: 0, k: 0 }, or: { a: 0, k: r3(or) }, ir: { a: 0, k: r3(or * (sh.type === 'star' ? 0.45 : 0.72)) }, os: { a: 0, k: 0 }, is: { a: 0, k: 0 } });
    } else {
      if (sized && !sh.morph) this.skip('Animated size of custom shapes', c.name || 'Shape');
      if (sh.morph) items.push(...this.morph(c, t0));
      else for (const path of tracePaths(sh, w, h)) items.push({ ty: 'sh', d: 1, ks: { a: 0, k: path } });
    }
    const filled = sh.fill && sh.fill !== 'transparent' && !(sh.type === 'path' && sh.closed === false);
    if (filled) items.push(isGradient(sh.fill) ? gradientItem(sh.fill, w, h, false) : { ty: 'fl', c: this.colour(c, 'shape.fill', sh.fill, t0), o: { a: 0, k: 100 }, r: sh.rule === 'evenodd' ? 2 : 1 });
    if (sh.strokeWidth > 0) {
      const line = { w: { a: 0, k: r3(sh.strokeWidth) }, lc: sh.trim || sh.cap ? 2 : 1, lj: 2 };
      items.push(isGradient(sh.stroke) ? { ...gradientItem(sh.stroke, w, h, true), ...line, ml: 4 } : { ty: 'st', c: this.colour(c, 'shape.stroke', sh.stroke || '#ffffff', t0), o: { a: 0, k: 100 }, ...line });
    }
    if ([sh.fill, sh.stroke].some((p) => isGradient(p) && (p.type === 'angular' || p.type === 'diamond'))) this.skip('Angular / diamond gradients (exported as radial)', c.name || 'Shape');
    const lost = SHAPE_OPERATORS.filter((o) => sh[o.id] && !['trim', 'repeat'].includes(o.id)).map((o) => o.label);
    if (lost.length) this.skip(lost.join(', '), c.name || 'Shape');
    if (sh.trim) {
      items.push({
        ty: 'tm', m: 1,
        s: this.prop(c, 'shape.trimStart', (v) => v * 100, t0),
        e: this.prop(c, 'shape.trimEnd', (v) => v * 100, t0),
        o: this.prop(c, 'shape.trimOffset', (v) => v * 360, t0),
      });
    }
    items.push({ ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } });
    return { ty: 'gr', nm: c.name || 'Shape', it: items };
  }

  /**
   * An animated outline: one path per outline, a picture of it every frame. Between two keyframes the
   * outlines are the same ones; there may be more or fewer after the next, so each stretch has its own
   * paths, empty the rest of the time.
   */
  morph(c, t0) {
    const frames = [];
    const n = Math.max(1, Math.round(c.duration * this.fps));
    let most = 0;
    for (let i = 0; i <= n; i++) {
      const lt = Math.min(c.duration, i / this.fps);
      const list = valueAt(c, 'shape.path', lt);
      frames.push({ t: r3((c.start + lt - t0) * this.fps), list, w: valueAt(c, 'shape.w', lt) * this.unit, h: valueAt(c, 'shape.h', lt) * this.unit });
      most = Math.max(most, list.length);
    }
    const toPath = (o, w, h) => (o ? {
      c: o.closed !== false,
      v: o.points.map((p) => r3([p.x * w, p.y * h])), i: o.points.map((p) => r3([(p.ix || 0) * w, (p.iy || 0) * h])), o: o.points.map((p) => r3([(p.ox || 0) * w, (p.oy || 0) * h])),
    } : { c: true, v: [[0, 0]], i: [[0, 0]], o: [[0, 0]] });
    // players keep the number of points the path starts with: shorter ones repeat their last point
    const pad = (s, n) => {
      const m = s.v.length;
      if (m >= n) return s;
      const more = Array.from({ length: n - m }, () => [0, 0]);
      return { c: s.c, v: [...s.v, ...more.map(() => s.v[m - 1])], i: [...s.i, ...more], o: [...s.o.slice(0, -1), ...more, s.o[m - 1]] };
    };
    return Array.from({ length: most }, (_, j) => {
      const k = [], count = Math.max(1, ...frames.map((f) => f.list[j]?.points.length || 1));
      let last = null;
      for (const f of frames) {
        const s = pad(toPath(f.list[j], f.w, f.h), count), now = JSON.stringify(s);
        if (now === last) continue;
        last = now;
        k.push({ t: f.t, s: [s], h: 1 });
      }
      return { ty: 'sh', d: 1, ks: k.length > 1 ? { a: 1, k } : { a: 0, k: k[0].s[0] } };
    });
  }

  masks(c, t0) {
    if (!c.masks?.length) return [];
    let box;
    if (c.kind === 'shape') {
      const w = valueAt(c, 'shape.w', 0) * this.unit, h = valueAt(c, 'shape.h', 0) * this.unit;
      box = { w, h, cx: 0, cy: 0 };
    } else if (c.kind === 'color') {
      const b = c.box || { x: 0, y: 0, w: 1, h: 1 };
      box = { w: b.w * this.W, h: b.h * this.H, cx: (b.w * this.W) / 2, cy: (b.h * this.H) / 2 };
    } else if (c.kind === 'compound') box = { w: this.W, h: this.H, cx: this.W / 2, cy: this.H / 2 };
    else {
      this.skip('Masks on this kind of layer', c.name || c.kind);
      return [];
    }
    const toShape = (pts) => ({
      c: true,
      v: pts.map((p) => r3([box.cx + p.x * box.w, box.cy + p.y * box.h])),
      i: pts.map((p) => r3([(p.ix || 0) * box.w, (p.iy || 0) * box.h])),
      o: pts.map((p) => r3([(p.ox || 0) * box.w, (p.oy || 0) * box.h])),
    });
    return c.masks.map((m) => {
      const key = `mask.${m.id}.path`;
      const frames = c.keyframes?.[key];
      const pt = frames?.length > 1 && frames.every((f) => f.v?.length === frames[0].v.length)
        ? { a: 1, k: frames.map((f, i) => ({ t: r3((c.start + f.t - t0) * this.fps), s: [toShape(f.v)], ...(i < frames.length - 1 ? LINEAR : {}) })) }
        : { a: 0, k: toShape(valueAt(c, key, 0) || m.points) };
      return {
        nm: m.name, inv: !!m.inverted, mode: MASK_MODE[m.mode] || 'a', pt,
        o: this.prop(c, `mask.${m.id}.opacity`, (v) => v * 100, t0),
        x: this.prop(c, `mask.${m.id}.expansion`, (v) => v * this.unit, t0),
      };
    });
  }
}

const exprProps = { x: 'position', y: 'position', ax: 'anchor', ay: 'anchor' };
const exprAffects = (clip, key) => !!clip.expr?.[exprProps[key] || key]?.code && clip.expr[exprProps[key] || key].on !== false;

function fadeK(clip, lt) {
  const f = clip.fade || {};
  let k = 1;
  if (f.in > 0 && lt < f.in) k *= lt / f.in;
  if (f.out > 0 && clip.duration - lt < f.out) k *= (clip.duration - lt) / f.out;
  return Math.max(0, k);
}

/** A shape's outline as Lottie paths ({ c, v, i, o } per sub-path), from the same drawing code. */
function tracePaths(shape, w, h) {
  const paths = [];
  let cur = null;
  const start = (x, y) => {
    cur = { c: false, v: [[x, y]], i: [[0, 0]], o: [[0, 0]] };
    paths.push(cur);
  };
  const last = () => cur.v[cur.v.length - 1];
  const K = 0.5523;
  const rec = {
    beginPath() {},
    moveTo: (x, y) => start(x, y),
    lineTo(x, y) {
      if (!cur) return start(x, y);
      cur.v.push([x, y]);
      cur.i.push([0, 0]);
      cur.o.push([0, 0]);
    },
    bezierCurveTo(ax, ay, bx, by, x, y) {
      if (!cur) start(ax, ay);
      const [px, py] = last();
      cur.o[cur.o.length - 1] = [ax - px, ay - py];
      cur.v.push([x, y]);
      cur.i.push([bx - x, by - y]);
      cur.o.push([0, 0]);
    },
    quadraticCurveTo(qx, qy, x, y) {
      const [px, py] = cur ? last() : [qx, qy];
      rec.bezierCurveTo(px + (2 / 3) * (qx - px), py + (2 / 3) * (qy - py), x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), x, y);
    },
    arcTo(x1, y1, x2, y2, r) {
      const [x0, y0] = cur ? last() : [x1, y1];
      const d1 = Math.hypot(x0 - x1, y0 - y1) || 1, d2 = Math.hypot(x2 - x1, y2 - y1) || 1;
      const u1 = [(x0 - x1) / d1, (y0 - y1) / d1], u2 = [(x2 - x1) / d2, (y2 - y1) / d2];
      const ang = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])));
      const t = Math.min(d1, d2, r / Math.tan(ang / 2 || 1e-6));
      const a = [x1 + u1[0] * t, y1 + u1[1] * t], b = [x1 + u2[0] * t, y1 + u2[1] * t];
      rec.lineTo(a[0], a[1]);
      rec.bezierCurveTo(a[0] - u1[0] * t * K, a[1] - u1[1] * t * K, b[0] - u2[0] * t * K, b[1] - u2[1] * t * K, b[0], b[1]);
    },
    closePath() {
      if (!cur) return;
      cur.c = true;
      // a closing point on top of the first: merge them
      const n = cur.v.length;
      if (n > 1 && Math.hypot(cur.v[n - 1][0] - cur.v[0][0], cur.v[n - 1][1] - cur.v[0][1]) < 1e-6) {
        cur.i[0] = cur.i[n - 1];
        cur.v.pop();
        cur.i.pop();
        cur.o.pop();
      }
      cur = null;
    },
    rect(x, y, rw, rh) {
      start(x, y);
      rec.lineTo(x + rw, y);
      rec.lineTo(x + rw, y + rh);
      rec.lineTo(x, y + rh);
      rec.closePath();
    },
    ellipse(cx, cy, rx, ry) {
      start(cx, cy - ry);
      const kx = rx * K, ky = ry * K;
      rec.bezierCurveTo(cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy);
      rec.bezierCurveTo(cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry);
      rec.bezierCurveTo(cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy);
      rec.bezierCurveTo(cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry);
      rec.closePath();
    },
    fill() {},
    stroke() {},
  };
  drawShape(rec, { ...shape, fill: null, strokeWidth: 0 }, w, h);
  // a path that ends where it started (drawn without closePath) is closed
  for (const p of paths) {
    const n = p.v.length;
    if (!p.c && n > 2 && Math.hypot(p.v[n - 1][0] - p.v[0][0], p.v[n - 1][1] - p.v[0][1]) < 1e-6) {
      p.c = true;
      p.i[0] = p.i[n - 1];
      p.v.pop();
      p.i.pop();
      p.o.pop();
    }
  }
  return paths.filter((p) => p.v.length > 1).map((p) => ({ c: p.c, v: r3(p.v), i: r3(p.i), o: r3(p.o) }));
}

/**
 * The composition (clips + tracks) as a Lottie animation. range: { from, to } in comp seconds.
 * Returns { json, skipped: [[what, [layer names]]] }.
 */
export function exportLottie(doc, { clips = doc.clips, tracks = doc.tracks, from = 0, to, name } = {}) {
  const { width: W, height: H } = frameSize(doc.settings);
  const fps = doc.settings.fps || 30;
  const end = to ?? Math.max(...clips.map(clipEnd), 0.1);
  const ex = new Exporter(doc, fps, W, H);
  const layers = ex.layers(clips, tracks, 0);
  const json = {
    v: '5.7.4', fr: fps, ip: Math.round(from * fps), op: Math.round(end * fps), w: W, h: H, nm: name || doc.name || 'Framity', ddd: 0,
    assets: ex.assets,
    fonts: { list: [...ex.fonts.values()] },
    layers,
    markers: (doc.markers || []).map((m) => ({ tm: Math.round(m.time * fps), cm: m.label || '', dr: 0 })),
  };
  return { json, skipped: [...ex.skipped.entries()] };
}
