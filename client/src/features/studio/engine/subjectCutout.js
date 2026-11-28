/*
 * AI cutout transitions (the "cutout transition" style of short-form editors).
 *
 * How the effect works:
 *  1. Find: on-device AI cuts the main subject out of the incoming shot B (engine/ai.js
 *     findSubject): a person through the selfie segmenter (the face detector marks the face), or
 *     else the most prominent object from the object detector, cut out by the interactive
 *     ("magic touch") segmenter at that object.
 *  2. Enter: only that subject moves in over the outgoing shot A (slide, pop, pull-in, drop,
 *     sticker), with a drop shadow so it reads as a layer above A, while A dims a little.
 *  3. Switch: once it has landed in exactly the spot it has in B, the rest of B is revealed
 *     behind it (a wipe that follows the motion, or a circle that opens from the face / subject).
 *     The shadow and outline fade as the reveal ends, so the last frame is B itself: no jump.
 *
 * "Subject stays" runs it the other way: A's subject stays put while the world behind it changes
 * to B, then it melts into B.
 *
 * The subject is found on every frame (people) or every ~90 ms while playing (objects, two
 * models), so it follows B as B plays. When nothing is found, or the models are still loading,
 * the whole of B plays the same motion (a push / pop / drop of the full frame).
 */
import { findSubject } from './ai';

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (k) => k * k * (3 - 2 * k);
const easeOut = (k) => 1 - Math.pow(1 - k, 3);
const backOut = (k, c1 = 1.70158) => 1 + (c1 + 1) * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
const bounceOut = (k) => {
  const n1 = 7.5625, d1 = 2.75;
  if (k < 1 / d1) return n1 * k * k;
  if (k < 2 / d1) return n1 * (k -= 1.5 / d1) * k + 0.75;
  if (k < 2.5 / d1) return n1 * (k -= 2.25 / d1) * k + 0.9375;
  return n1 * (k -= 2.625 / d1) * k + 0.984375;
};

/** The pack. `from`: the side the subject comes in from ([x, y], 1 = right / bottom). */
const PACK = {
  cutoutSlideLeft: { enter: 'slide', from: [1, 0], reveal: 'wipe' },
  cutoutSlideRight: { enter: 'slide', from: [-1, 0], reveal: 'wipe' },
  cutoutSlideUp: { enter: 'slide', from: [0, 1], reveal: 'wipe' },
  cutoutPop: { enter: 'pop', reveal: 'circle' },
  cutoutPullIn: { enter: 'pull', reveal: 'circle' },
  cutoutDrop: { enter: 'drop', reveal: 'circle' },
  cutoutSticker: { enter: 'slide', from: [-1, 0], sticker: true, tilt: true, reveal: 'circle' },
  cutoutStay: { stay: true },
};
export const isCutoutTransition = (type) => !!PACK[type];

// share of the transition the subject spends coming in, and where the reveal starts
const ENTER_END = 0.55;
const REVEAL_START = 0.5;

/* ---- finding the subject ------------------------------------------------------------------ */

const FULL = { kind: 'frame', mask: null, box: { x0: 0, y0: 0, x1: 1, y1: 1 }, cx: 0.5, cy: 0.5, focus: null };
const recent = new WeakMap(); // source canvas -> { at, subj }
const thumbs = new WeakMap();

/** Library thumbnails (tiny, synthetic frames): the bright letter is the "subject", no models. */
function thumbSubject(img) {
  if (thumbs.has(img)) return thumbs.get(img);
  const w = img.width, h = img.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, w, h).data;
  const data = new Uint8Array(w * h);
  let n = 0, x0 = w, y0 = h, x1 = 0, y1 = 0, sx = 0, sy = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const v = Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
      data[i] = v > 200 ? 255 : v > 150 ? (v - 150) * 5 : 0;
      if (data[i] > 128) {
        n++; sx += x; sy += y;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
    }
  }
  const s = n ? { kind: 'thumb', mask: { width: w, height: h, data }, box: { x0: x0 / w, y0: y0 / h, x1: (x1 + 1) / w, y1: (y1 + 1) / h }, cx: sx / n / w, cy: sy / n / h, focus: null } : FULL;
  thumbs.set(img, s);
  return s;
}

function subjectOf(img, live, thumb) {
  if (thumb) return thumbSubject(img);
  const now = performance.now();
  const prev = recent.get(img);
  // while playing, objects (two models) are refreshed ~11 times a second; people every frame
  if (live && prev && prev.subj && prev.subj.kind === 'object' && now - prev.at < 90) return prev.subj;
  const subj = findSubject(img) || FULL;
  recent.set(img, { at: now, subj });
  return subj;
}

/* ---- layers ------------------------------------------------------------------------------- */

const work = {};
function canvas(key, w, h) {
  const c = (work[key] ||= document.createElement('canvas'));
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.filter = 'none';
  g.shadowColor = 'transparent';
  g.clearRect(0, 0, w, h);
  return c;
}

const maskCanvases = new WeakMap();
/** The mask as an alpha picture, edges tightened a little so halos don't show. */
function maskImage(m) {
  let c = maskCanvases.get(m);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = m.width;
  c.height = m.height;
  const g = c.getContext('2d');
  const id = g.createImageData(m.width, m.height);
  for (let i = 0; i < m.data.length; i++) {
    const k = clamp01((m.data[i] / 255 - 0.3) / 0.4);
    id.data[i * 4 + 3] = Math.round(smooth(k) * 255);
  }
  g.putImageData(id, 0, 0);
  maskCanvases.set(m, c);
  return c;
}

/** Just the subject of img (the rest transparent), full frame. */
function cutoutOf(key, img, subj, W, H) {
  if (!subj.mask) return img;
  const c = canvas(key, W, H);
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0, W, H);
  g.globalCompositeOperation = 'destination-in';
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(maskImage(subj.mask), 0, 0, W, H);
  return c;
}

/** A sticker border: the subject's silhouette grown by r pixels, in one colour. */
function outlineOf(cut, r, color, W, H) {
  const c = canvas('coOutline', W, H);
  const g = c.getContext('2d');
  const n = 16;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    g.drawImage(cut, Math.cos(a) * r, Math.sin(a) * r, W, H);
  }
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, W, H);
  return c;
}

/** B revealed behind the subject: a soft wipe from `from`'s side, or a circle from (fx, fy). */
function revealed(B, r, cfg, fx, fy, W, H) {
  if (r >= 1) return B;
  const c = canvas('coReveal', W, H);
  const g = c.getContext('2d');
  g.drawImage(B, 0, 0, W, H);
  g.globalCompositeOperation = 'destination-in';
  const f = 0.18; // feather, of the travel
  let grad;
  if (cfg.reveal === 'wipe') {
    const [dx, dy] = cfg.from || [1, 0];
    const x0 = dx > 0 ? W : 0, x1 = dx > 0 ? 0 : dx < 0 ? W : 0;
    const y0 = dy > 0 ? H : 0, y1 = dy > 0 ? 0 : dy < 0 ? H : 0;
    grad = g.createLinearGradient(x0, y0, x1, y1);
    const at = r * (1 + f) - f;
    grad.addColorStop(clamp01(at), 'rgba(0,0,0,1)');
    grad.addColorStop(clamp01(at + f), 'rgba(0,0,0,0)');
  } else {
    const px = fx * W, py = fy * H;
    const far = Math.max(Math.hypot(px, py), Math.hypot(W - px, py), Math.hypot(px, H - py), Math.hypot(W - px, H - py));
    const R = r * far * (1 + f);
    grad = g.createRadialGradient(px, py, Math.max(0, R - far * f), px, py, Math.max(1, R));
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  return c;
}

/* ---- the transition ----------------------------------------------------------------------- */

/**
 * Draw cutout transition `type` from A to B at p (0..1). o: { I (intensity), live, color }.
 * A or B may be null (from / to nothing).
 */
export function drawCutoutTransition(ctx, type, A, B, p, W, H, o) {
  const cfg = PACK[type];
  const I = o.I ?? 1;
  const thumb = W * H <= 160 * 90 * 1.5;
  const shadowPx = (H / 1080) * 38 * I;
  const plain = (img, alpha = 1) => {
    if (!img || alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.drawImage(img, 0, 0, W, H);
    ctx.restore();
  };
  /** img at a pose around pivot (px, py) in pixels, with an optional drop shadow. */
  const posed = (img, { x = 0, y = 0, s = 1, rot = 0, alpha = 1, shadow = 0 }, px, py) => {
    if (!img || alpha <= 0 || s <= 0.001) return;
    ctx.save();
    ctx.globalAlpha *= clamp01(alpha);
    ctx.translate(px + x, py + y);
    if (rot) ctx.rotate(rot);
    if (s !== 1) ctx.scale(s, s);
    ctx.translate(-px, -py);
    if (shadow > 0.01) {
      ctx.shadowColor = `rgba(0,0,0,${(0.5 * clamp01(shadow)).toFixed(3)})`;
      ctx.shadowBlur = shadowPx;
      ctx.shadowOffsetY = shadowPx * 0.35;
    }
    ctx.drawImage(img, 0, 0, W, H);
    ctx.restore();
  };

  // ---- subject stays: A's subject holds while the world behind it turns into B ----
  if (cfg.stay) {
    if (!A) return plain(B, p);
    if (!B) return plain(A, 1 - p);
    const subj = subjectOf(A, o.live, thumb);
    const cut = cutoutOf('coCutA', A, subj, W, H);
    plain(A);
    // B comes in behind the subject (wipe from the right, settling from a slight zoom)
    const r = smooth(clamp01(p / 0.6));
    ctx.save();
    const z = 1 + 0.08 * I * (1 - r);
    ctx.translate(W / 2, H / 2);
    ctx.scale(z, z);
    ctx.translate(-W / 2, -H / 2);
    ctx.drawImage(revealed(B, r, { reveal: 'wipe', from: [1, 0] }, 0.5, 0.5, W, H), 0, 0, W, H);
    ctx.restore();
    // then the subject melts into B
    const out = smooth(clamp01((p - 0.55) / 0.45));
    posed(cut, { alpha: 1 - out, shadow: Math.min(r, 1 - out) }, 0, 0);
    return;
  }

  // ---- B's subject enters over A, then B is revealed behind it ----
  if (!B) return plain(A, 1 - p);
  const subj = subjectOf(B, o.live, thumb);
  const cut = cutoutOf('coCutB', B, subj, W, H);
  const k = clamp01(p / ENTER_END);
  const r = smooth(clamp01((p - REVEAL_START) / (1 - REVEAL_START)));
  const { box } = subj;
  const px = subj.cx * W, py = subj.cy * H;

  // A: a slow push in, dimmed so the subject stands out (A null: black)
  if (A && r < 1) {
    ctx.save();
    const z = 1 + 0.05 * I * smooth(k);
    ctx.translate(W / 2, H / 2);
    ctx.scale(z, z);
    ctx.translate(-W / 2, -H / 2);
    ctx.drawImage(A, 0, 0, W, H);
    ctx.restore();
    const dim = 0.32 * Math.min(1, I) * smooth(k);
    if (dim > 0) {
      ctx.save();
      ctx.globalAlpha *= dim;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }

  // the rest of B, behind the subject
  if (r > 0) {
    const f = subj.focus || { x: subj.cx, y: subj.cy };
    plain(revealed(B, r, cfg, f.x, f.y, W, H));
  }

  // the subject's pose at enter progress k (rest pose = exactly where it is in B)
  const pose = (kk) => {
    switch (cfg.enter) {
      case 'slide': {
        const [fx, fy] = cfg.from;
        const m = 0.06;
        const dist = fx > 0 ? (1 - box.x0 + m) * W : fx < 0 ? (box.x1 + m) * W : fy > 0 ? (1 - box.y0 + m) * H : (box.y1 + m) * H;
        // a gentler start, so the entrance reads as a move rather than a jump
        const e = backOut(Math.pow(kk, 1.35), 0.9 * I);
        return { x: fx * dist * (1 - e), y: fy * dist * (1 - e), rot: cfg.tilt ? -fx * 0.28 * I * (1 - easeOut(kk)) : 0 };
      }
      case 'pop':
        return { s: Math.max(0, backOut(kk, 1.70158 * I)), alpha: Math.min(1, kk * 4) };
      case 'pull':
        return { s: 1 + 2.2 * I * (1 - easeOut(kk)), alpha: Math.min(1, kk * 2.5) };
      case 'drop':
        return { y: -(box.y1 + 0.06) * H * (1 - bounceOut(kk)) };
      default:
        return {};
    }
  };
  const now = pose(k);
  const shadow = (1 - r) * Math.min(1, k * 3);

  // motion trail while it's moving fast (slide / pull)
  if ((cfg.enter === 'slide' || cfg.enter === 'pull') && k < 0.85 && !thumb) {
    for (let j = 3; j >= 1; j--) {
      const g = pose(Math.max(0, k - j * 0.05));
      posed(cut, { ...g, alpha: (g.alpha ?? 1) * 0.16 * (1 - k) }, px, py);
    }
  }
  if (cfg.sticker && r < 1) {
    // white sticker border (thicker at first, gone once B is fully in)
    const rad = Math.max(1, (H / 1080) * 14 * I);
    posed(outlineOf(cut, rad, o.color || '#ffffff', W, H), { ...now, alpha: (now.alpha ?? 1) * (1 - r), shadow }, px, py);
    posed(cut, now, px, py);
  } else {
    posed(cut, { ...now, shadow }, px, py);
  }
}
