/*
 * The part of a clip's ready-made animation (shared/studio/moves.js) that changes its picture: turning in
 * 3D, blurs, glitch, glow, waves, a flash, and opening or closing like a wipe. Position, size, turn and
 * opacity are already in animatedState().
 */
import { apply, trs } from './layerMath';

const fx = (type, params) => ({ id: `mv_${type}`, type, enabled: true, params });
const poseOf = (e) => {
  const m = trs(e.cx, e.cy, e.rot, e.sx, e.sy);
  return e.sh ? [m[0], m[1], m[0] * e.sh + m[2], m[1] * e.sh + m[3], m[4], m[5]] : m;
};

/**
 * The effects (as in clip.gfx) for a moment of the animations. e: where the layer is on the canvas (its
 * layout entry). k: composition px per canvas px. flat: a layer of the 3D scene, which turns there.
 */
export function moveEffects(v, e, W, H, k, flat) {
  const list = [], P = poseOf(e), mid = apply(P, (e.x0 + e.x1) / 2, (e.y0 + e.y1) / 2);
  const pt = (key, x, y) => ({ [`${key}X`]: x * k, [`${key}Y`]: y * k });
  if (v.wave) list.push(fx('waveWarp', { height: v.wave, width: 220, direction: 90, speed: 0, phase: v.phase || 0 }));
  if (v.glitch > 0.5) list.push(fx('glitch', { amount: Math.min(100, v.glitch), blocks: 46, split: v.glitch * 0.35, speed: 18, seed: 3 }));
  if (v.glow > 0.01) list.push(fx('glow', { threshold: 0, radius: 40, intensity: v.glow, tint: '#ffffff' }));
  if ((v.rx || v.ry) && !flat) {
    // turned about a line through its middle (or an edge: a hinge), seen from a little way off
    const rx = (v.rx || 0) * (Math.PI / 180), ry = (v.ry || 0) * (Math.PI / 180);
    const hw = (Math.abs(e.x1 - e.x0) * Math.hypot(P[0], P[1])) / 2, hh = (Math.abs(e.y1 - e.y0) * Math.hypot(P[2], P[3])) / 2;
    const ox = mid[0] + (v.hx || 0) * hw, oy = mid[1] + (v.hy || 0) * hh;
    // (edge on there is nothing to see, and no way to work it out)
    const thin = (c) => (Math.abs(c) < 0.004 ? (c < 0 ? -0.004 : 0.004) : c);
    const cx = thin(Math.cos(rx)), cy = thin(Math.cos(ry)), sx = Math.sin(rx), sy = Math.sin(ry);
    const turn = (x, y) => {
      const a = x - ox, b = y - oy;
      return [a * cy, b * cx, -a * sy + b * sx];
    };
    const corners = [[0, 0], [W, 0], [W, H], [0, H]].map(([x, y]) => turn(x, y));
    // as near as looks right for its size, but never so near that a corner of the frame is behind the eye
    const d = Math.max(3.2 * Math.max(hw, hh), 1.2 * Math.max(...corners.map((c) => c[2])), 1);
    const at = corners.map(([a, b, z]) => { const s = d / (d - z); return [mid[0] + (ox + a - mid[0]) * s, mid[1] + (oy + b - mid[1]) * s]; });
    list.push(fx('cornerPin', { ...pt('ul', ...at[0]), ...pt('ur', ...at[1]), ...pt('lr', ...at[2]), ...pt('ll', ...at[3]) }));
  }
  if (v.zoomBlur > 0.05) list.push(fx('radialBlur', { amount: Math.min(100, v.zoomBlur), ...pt('center', ...mid), kind: 1 }));
  if (v.blur > 0.05) list.push(fx('gaussianBlur', { blurriness: v.blur, dims: 0 }));
  return list;
}

/** Cut the layer drawn on `ctx` to the part a wipe shows, and whiten it for a flash. */
export function moveCuts(ctx, v, e, W, H) {
  ctx.save();
  const P = poseOf(e), unit = H / 1080, sx = Math.hypot(P[0], P[1]) || 1, sy = Math.hypot(P[2], P[3]) || 1;
  // (letters, outlines and shadows reach a little past their box)
  const px = (e.media ? 1 : 28) * (unit / sx), py = (e.media ? 1 : 28) * (unit / sy);
  const x = Math.min(e.x0, e.x1) - px, y = Math.min(e.y0, e.y1) - py, w = Math.abs(e.x1 - e.x0) + 2 * px, h = Math.abs(e.y1 - e.y0) + 2 * py;
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = '#fff';
  for (const [type, p] of v.cuts || []) {
    ctx.setTransform(...P);
    ctx.beginPath();
    if (type === 'left') ctx.rect(x + w * (1 - p), y, w * p, h);
    else if (type === 'right') ctx.rect(x, y, w * p, h);
    else if (type === 'up') ctx.rect(x, y + h * (1 - p), w, h * p);
    else if (type === 'down') ctx.rect(x, y, w, h * p);
    else if (type === 'splitX') ctx.rect(x + (w * (1 - p)) / 2, y, w * p, h);
    else if (type === 'splitY') ctx.rect(x, y + (h * (1 - p)) / 2, w, h * p);
    else if (type === 'blindsX') for (let i = 0; i < 8; i++) ctx.rect(x + (w * i) / 8, y, ((w * p) / 8) * 1.002, h);
    else if (type === 'blindsY') for (let i = 0; i < 8; i++) ctx.rect(x, y + (h * i) / 8, w, ((h * p) / 8) * 1.002);
    else {
      // a round opening on screen, whatever the layer's own proportions
      const r = (Math.hypot(w * sx, h * sy) / 2) * p;
      ctx.ellipse(x + w / 2, y + h / 2, r / sx, r / sy, 0, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  if (v.flash > 0.004) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.globalAlpha = Math.min(1, v.flash);
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}
