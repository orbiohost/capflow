'use client';
/*
 * Colour and gradient swatches. A "paint" is what fills text, shapes, solids and backgrounds:
 *   '#rrggbb' / '#rrggbbaa'                                  a solid colour (every old value)
 *   { type: 'linear' | 'radial' | 'angular' | 'diamond',
 *     stops: [{ pos: 0..1, color: '#rrggbbaa', mid?: 0.5 }], angle?: deg, center?: [x, y] }
 * paintToCss() previews any paint in the UI; the renderer's own version (canvas / WebGL) comes
 * with the gradient work (paint/ in the plan).
 */
import { ColorButton } from '@/components/color/ColorPicker';
import { renderStops } from '../engine/paint';

export const isGradient = (p) => !!p && typeof p === 'object' && Array.isArray(p.stops);

/** A CSS background for any paint (diamond is shown as radial in the UI preview). */
export function paintToCss(paint, fallback = 'transparent') {
  if (!paint) return fallback;
  if (typeof paint === 'string') return paint;
  if (!isGradient(paint) || !paint.stops.length) return fallback;
  const stops = renderStops(paint).map((s) => `${s.color} ${(s.pos * 100).toFixed(1)}%`).join(', ');
  const [cx, cy] = paint.center || [0.5, 0.5];
  const at = `${(cx * 100).toFixed(1)}% ${(cy * 100).toFixed(1)}%`;
  switch (paint.type) {
    case 'radial':
    case 'diamond':
      return `radial-gradient(circle at ${at}, ${stops})`;
    case 'angular':
      return `conic-gradient(from ${(paint.angle || 0) + 90}deg at ${at}, ${stops})`;
    default:
      return `linear-gradient(${(paint.angle ?? 90)}deg, ${stops})`;
  }
}

/** paintToCss as an image layer (a solid colour can't sit above other background layers). */
const paintLayer = (p) => (isGradient(p) ? paintToCss(p) : `linear-gradient(${p || 'transparent'}, ${p || 'transparent'})`);

const CHECKER = 'repeating-conic-gradient(#808080 0 25%, #b0b0b0 0 50%) 0 0 / 8px 8px';

/** A solid colour swatch; click opens the editor's colour picker. */
export function ColorSwatch({ value, onChange, size = 18, label = 'Colour', alpha = true }) {
  return (
    <ColorButton value={value} onChange={onChange} alpha={alpha} className="uk-swatch" title={label} style={{ width: size, height: size, background: `linear-gradient(${value}, ${value}), ${CHECKER}` }}>
      <span className="sr-only">{label}</span>
    </ColorButton>
  );
}

/** A swatch that shows any paint (solid or gradient). onClick opens whatever editor the caller wants. */
export function GradientSwatch({ paint, onClick, width = 36, height = 18, label = 'Fill' }) {
  return (
    <button type="button" className="uk-swatch uk-swatch-wide" title={label} aria-label={label} onClick={onClick}
      style={{ width, height, background: `${paintLayer(paint)}, ${CHECKER}` }} />
  );
}
