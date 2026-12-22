// Rounded corners and frosted glass, for the tools that make or change a layer.
import { badRequest } from '../errors.js';
import { GLASS_DEFAULTS, canGlass, canRound, setCorners } from '@framity/shared/studio/model';
import { num } from './helpers.js';

/** corner_radius and glass, on a layer that can have them (set_layer, add_layer, add_shape, update_shape). */
export function applyLook(clip, a) {
  if (a.corner_radius !== undefined) {
    const r = a.corner_radius;
    if (r !== null && !canRound(clip)) throw badRequest(clip.kind === 'shape' ? 'corner_radius is for the shapes rect and roundRect. For other outlines use operators.round' : `A ${clip.kind} clip has no corners to round`);
    if (Array.isArray(r) && r.length !== 4) throw badRequest('corner_radius must be a number or [top left, top right, bottom right, bottom left]');
    const px = (v) => num(v, 'corner_radius', { min: 0, max: 2000 });
    setCorners(clip, r === null ? null : Array.isArray(r) ? r.map(px) : px(r));
  }
  if (a.glass !== undefined) {
    if (a.glass === null || a.glass === false) {
      clip.glass = null;
      for (const k of Object.keys(clip.keyframes || {})) if (k.startsWith('glass.')) delete clip.keyframes[k];
      return;
    }
    if (!canGlass(clip)) throw badRequest(`A ${clip.kind} clip can't have glass`);
    const given = a.glass === true ? {} : a.glass;
    if (typeof given !== 'object' || Array.isArray(given)) throw badRequest('glass must be { blur, saturation, brightness }, true or null');
    const next = { ...GLASS_DEFAULTS, ...clip.glass, on: true };
    for (const [k, v] of Object.entries(given)) {
      if (!Object.hasOwn(GLASS_DEFAULTS, k)) throw badRequest(`glass: "${k.slice(0, 40)}" is not one of ${Object.keys(GLASS_DEFAULTS).join(', ')}`);
      next[k] = num(v, `glass.${k}`, k === 'blur' ? { min: 0, max: 250 } : { min: -100, max: 100 });
      delete clip.keyframes?.[`glass.${k}`];
    }
    clip.glass = next;
  }
}

export const LOOK_ARGS = {
  corner_radius: { type: ['number', 'array', 'null'], items: { type: 'number' }, description: 'Rounded corners of pictures, videos, solids, compositions and rectangles: px of a 1080 px tall frame, or [top left, top right, bottom right, bottom left]. null = off. Animate with corner.tl, corner.tr, corner.br, corner.bl' },
  glass: { type: ['object', 'boolean', 'null'], description: 'Frosted glass: blurs what is behind the layer, inside its outline. Give the layer a partly see-through fill, e.g. rgba(255,255,255,0.12). blur (px of a 1080 px tall frame, default 24), saturation and brightness (-100..100). null = off. Works on 3D layers too (it blurs what is behind them in space) and inside compositions (it sees through to what is behind the composition). Animate with glass.blur…', properties: { blur: { type: 'number' }, saturation: { type: 'number' }, brightness: { type: 'number' } } },
};
