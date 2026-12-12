/*
 * Shake pack: camera-shake transitions as in CapCut / Premiere preset packs. They have the
 * same shape. The motion builds up to the cut, hits hardest on it (a hard cut from A to B at
 * the middle) and dies away like a real camera settling: a decaying envelope applied to smooth noise.
 *
 *  shakeCamera     Camera shake    hard handheld jitter, x / y / roll
 *  shakeZoom       Zoom shake      punch-in to the cut, shakes, eases back out on B
 *  shakeTremble    Tremble zoom    fine fast tremble on a slow push, cross-dissolve
 *  shakeWhip       Whip shake      sideways whips with motion blur, back and forth
 *  shakeRgb        RGB shake       the colour channels jitter apart (chromatic shake)
 *  shakeEarthquake Earthquake      slow heavy rolls and drops
 *  shakeImpact     Impact bump     one hit on the cut: a scale kick and a damped spring
 *  shakeBlur       Blur shake      shake with a blur that peaks on the cut
 *
 * The frame is scaled up just enough that its edges never show while it moves.
 * o: { I: intensity (0.05..3), dur: seconds }. A or B may be null (a transition at a clip's end).
 */

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const hash = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
/** Smooth 1D value noise, -1..1: organic motion, not the frame-to-frame jumps of a raw hash. */
function noise(x, seed = 0) {
  const i = Math.floor(x), f = x - i;
  const u = f * f * (3 - 2 * f);
  return (hash(i + seed * 101.3) * (1 - u) + hash(i + 1 + seed * 101.3) * u) * 2 - 1;
}
/** Two octaves: a big sway with fine jitter on top. */
const shakeNoise = (x, seed) => noise(x, seed) * 0.75 + noise(x * 2.7, seed + 7) * 0.25;

/**
 * Strength of the shake over the transition: rises to the cut (p = 0.5), then dies away fast,
 * the way a camera settles after a hit.
 */
function envelope(p, attack = 0.35) {
  const d = p - 0.5;
  if (d < 0) return Math.pow(clamp01(1 + d / (0.5 * Math.max(0.05, attack * 2))), 2);
  return Math.exp(-d * 7) * (1 - clamp01((p - 0.95) / 0.05));
}

export const SHAKE_TRANSITIONS = new Set(['shakeCamera', 'shakeZoom', 'shakeTremble', 'shakeWhip', 'shakeRgb', 'shakeEarthquake', 'shakeImpact', 'shakeBlur']);
export const isShakeTransition = (type) => SHAKE_TRANSITIONS.has(type);

let scratchA = null, scratchB = null;
function scratch(which, w, h) {
  const make = () => (typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(w, h));
  let c = which ? (scratchB ||= make()) : (scratchA ||= make());
  if (c.width !== w || c.height !== h) (c.width = w), (c.height = h);
  return c;
}

/** The scale that keeps the edges hidden for a shift of (dx, dy) px and a roll of rot rad. */
function cover(W, H, dx, dy, rot) {
  const r = Math.abs(rot);
  const rotK = Math.cos(r) + (Math.sin(r) * Math.max(W, H)) / Math.min(W, H);
  return rotK + (2 * Math.abs(dx)) / W + (2 * Math.abs(dy)) / H;
}

export function drawShakeTransition(ctx, type, A, B, p, W, H, o) {
  p = clamp01(p);
  const I = o.I ?? 1;
  const dur = Math.max(0.1, o.dur || 0.6);
  // noise speed in cycles per second of the transition: same feel at any length
  const time = p * dur;
  const unit = Math.min(W, H);
  const cut = p < 0.5 ? A : B;

  const draw = (img, { alpha = 1, dx = 0, dy = 0, rot = 0, scale = 1, filter = null } = {}) => {
    if (!img || alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha *= Math.min(1, alpha);
    if (filter) ctx.filter = filter;
    ctx.translate(W / 2 + dx, H / 2 + dy);
    if (rot) ctx.rotate(rot);
    const k = scale * cover(W, H, dx, dy, rot);
    if (k !== 1) ctx.scale(k, k);
    ctx.drawImage(img, -W / 2, -H / 2, W, H);
    ctx.restore();
  };

  switch (type) {
    case 'shakeCamera': {
      const env = envelope(p) * I;
      const f = 14;
      draw(cut, { dx: shakeNoise(time * f, 1) * unit * 0.06 * env, dy: shakeNoise(time * f, 2) * unit * 0.05 * env, rot: shakeNoise(time * f, 3) * 0.035 * env });
      break;
    }
    case 'shakeZoom': {
      const env = envelope(p, 0.5) * I;
      // punch in towards the cut, settle back after it
      const zoom = p < 0.5 ? 1 + 0.35 * Math.pow(p / 0.5, 3) * I : 1 + 0.35 * I * Math.exp(-(p - 0.5) * 9);
      const f = 18;
      draw(cut, { dx: shakeNoise(time * f, 4) * unit * 0.045 * env, dy: shakeNoise(time * f, 5) * unit * 0.045 * env, rot: shakeNoise(time * f, 6) * 0.02 * env, scale: zoom });
      break;
    }
    case 'shakeTremble': {
      const env = Math.sin(Math.PI * p) * I;
      const f = 34;
      const s = { dx: shakeNoise(time * f, 7) * unit * 0.012 * env, dy: shakeNoise(time * f, 8) * unit * 0.012 * env };
      const mix = clamp01((p - 0.3) / 0.4);
      draw(A, { ...s, alpha: 1, scale: 1 + 0.12 * p * I });
      draw(B, { ...s, alpha: mix * mix * (3 - 2 * mix), scale: 1 + 0.12 * (1 - p) * I });
      break;
    }
    case 'shakeWhip': {
      const env = envelope(p, 0.45) * I;
      // a few fast sideways swings, smeared by drawing the frame at points along its path
      const swing = Math.sin(time * Math.PI * 2 * 5) * unit * 0.14 * env;
      const speed = Math.abs(Math.cos(time * Math.PI * 2 * 5)) * env;
      const n = speed > 0.08 ? 7 : 1;
      const spread = unit * 0.09 * speed;
      for (let j = 0; j < n; j++) {
        const off = n > 1 ? (j / (n - 1) - 0.5) * spread : 0;
        draw(cut, { dx: swing + off, alpha: 1 / (j + 1), dy: shakeNoise(time * 10, 9) * unit * 0.01 * env });
      }
      break;
    }
    case 'shakeRgb': {
      const env = envelope(p) * I;
      const f = 16;
      const base = { dx: shakeNoise(time * f, 10) * unit * 0.035 * env, dy: shakeNoise(time * f, 11) * unit * 0.03 * env };
      if (!cut) break;
      if (env < 0.02) {
        draw(cut, base);
        break;
      }
      // split the channels with their own jitter, then add them back together
      const out = scratch(0, W, H), oc = out.getContext('2d');
      const tint = scratch(1, W, H), tc = tint.getContext('2d');
      oc.setTransform(1, 0, 0, 1, 0, 0);
      oc.globalCompositeOperation = 'source-over';
      oc.fillStyle = '#000';
      oc.fillRect(0, 0, W, H);
      ['#ff0000', '#00ff00', '#0000ff'].forEach((col, i) => {
        const dx = base.dx + shakeNoise(time * 22, 20 + i) * unit * 0.03 * env;
        const dy = base.dy + shakeNoise(time * 22, 30 + i) * unit * 0.015 * env;
        tc.setTransform(1, 0, 0, 1, 0, 0);
        tc.globalCompositeOperation = 'source-over';
        tc.clearRect(0, 0, W, H);
        tc.save();
        tc.translate(W / 2 + dx, H / 2 + dy);
        const k = cover(W, H, dx, dy, 0);
        tc.scale(k, k);
        tc.drawImage(cut, -W / 2, -H / 2, W, H);
        tc.restore();
        tc.globalCompositeOperation = 'multiply';
        tc.fillStyle = col;
        tc.fillRect(0, 0, W, H);
        oc.globalCompositeOperation = 'lighter';
        oc.drawImage(tint, 0, 0);
      });
      ctx.drawImage(out, 0, 0, W, H);
      break;
    }
    case 'shakeEarthquake': {
      const env = envelope(p, 0.6) * I;
      const f = 5;
      // heavy: slow rolls, a vertical drop, plus a rumble
      draw(cut, {
        dx: (shakeNoise(time * f, 12) * 0.035 + noise(time * 40, 13) * 0.006) * unit * env,
        dy: (Math.abs(shakeNoise(time * f, 14)) * 0.05 + noise(time * 40, 15) * 0.006) * unit * env,
        rot: shakeNoise(time * f * 0.8, 16) * 0.07 * env,
      });
      break;
    }
    case 'shakeImpact': {
      // nothing before the hit but a slight lean in; at the cut a kick, then a damped spring
      if (p < 0.5) {
        const k = Math.pow(p / 0.5, 4);
        draw(A, { scale: 1 + 0.05 * k * I });
        break;
      }
      const s = (p - 0.5) * dur; // seconds since the hit
      const spring = Math.exp(-s * 9) * Math.cos(s * 2 * Math.PI * 7);
      draw(B, { scale: 1 + 0.18 * spring * I, dy: spring * unit * 0.03 * I, rot: spring * 0.02 * I });
      // a quick flash on the hit
      const flash = Math.exp(-s * 30) * 0.5 * Math.min(1, I);
      if (flash > 0.01) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = flash;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
      break;
    }
    case 'shakeBlur': {
      const env = envelope(p) * I;
      const f = 15;
      const blur = env * (unit / 1080) * 14;
      draw(cut, {
        dx: shakeNoise(time * f, 17) * unit * 0.05 * env,
        dy: shakeNoise(time * f, 18) * unit * 0.04 * env,
        rot: shakeNoise(time * f, 19) * 0.025 * env,
        filter: blur > 0.3 ? `blur(${blur.toFixed(1)}px)` : null,
      });
      break;
    }
    default:
      draw(cut);
  }
}
