/*
 * An SVG drawing as shape layers: one layer for all of it, or a layer per part, so each part can be
 * animated on its own. Used by the editor (Import SVG as shapes) and by the AI assistant's tools.
 *
 * Sizes are in shape units: pixels of a frame 1080 high, whatever the project's size.
 */
import { SvgError, boundsOf, intoBox } from './svg.js';

/** The most layers one drawing may become. */
export const MAX_SVG_LAYERS = 100;

const NONE = 'transparent';
const round = (n) => Math.round(n * 1000) / 1000;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Parts of a drawing -> shape fields. What all parts share goes on the shape, so it can be recoloured. */
export function drawing(parts, box, size) {
  const long = Math.max(box.w, box.h) || 1;
  const out = { fill: NONE, stroke: '#ffffff', strokeWidth: 0 };
  const list = parts.map((p) => ({ contours: intoBox(p.contours, box), ...(p.rule === 'evenodd' ? { rule: p.rule } : {}), fill: p.fill, stroke: p.stroke, strokeWidth: p.strokeWidth / long }));
  for (const key of ['fill', 'stroke']) {
    const used = list.filter((p) => p[key] !== NONE && (key === 'fill' || p.strokeWidth > 0));
    const own = used.filter((p) => p[key] !== 'currentColor');
    const shared = own.length ? own[0][key] : '#ffffff';
    const one = own.every((p) => same(p[key], shared));
    if (used.length) out[key] = one ? shared : '#ffffff';
    else if (key === 'fill') for (const p of list) delete p.fill;
    for (const p of used) if (one || p[key] === 'currentColor') delete p[key];
  }
  const widths = list.filter((p) => p.strokeWidth > 0);
  if (widths.length && widths.every((p) => Math.abs(p.strokeWidth - widths[0].strokeWidth) < 1e-6)) {
    out.strokeWidth = round(widths[0].strokeWidth * Math.max(size.w, size.h));
    for (const p of widths) delete p.strokeWidth;
  }
  for (const p of list) if (p.stroke === NONE || p.strokeWidth === 0) delete p.stroke;
  // a gradient of a part's own runs across that part, not across the whole drawing
  if (list.length > 1) for (const p of list) if ([p.fill, p.stroke].some((v) => v && typeof v === 'object')) p.box = boundsOf(p.contours);
  // one outline: an ordinary pen shape, whose points the user can drag
  const only = list.length === 1 && list[0].contours.length === 1 ? list[0] : null;
  if (only && !(only.strokeWidth > 0)) {
    const c = only.contours[0];
    const filled = out.fill !== NONE;
    return { ...out, type: 'path', points: c.points, closed: filled || c.closed, cap: 'round' };
  }
  return { ...out, type: 'vector', parts: list };
}

/** The box around a whole drawing (parseSvg's parts), in its own units. */
export const drawingBox = (parts) => boundsOf(parts.flatMap((p) => p.contours));

/**
 * The layers of a drawing, bottom first: [{ name, shape, x, y }], x / y in shape units from where the
 * drawing's centre goes. scale: shape units per SVG unit. split: a layer per part.
 */
export function svgLayers(parts, { scale, split = false, name = 'Drawing' }) {
  if (split && parts.length > MAX_SVG_LAYERS) throw new SvgError(`The drawing has ${parts.length} parts; at most ${MAX_SVG_LAYERS} can be layers of their own. Add it as one layer`);
  const all = drawingBox(parts);
  if (!(all.w > 0) && !(all.h > 0)) throw new SvgError('The drawing has no size');
  return (split ? parts.map((p) => [p]) : [parts]).map((group, i) => {
    const box = split ? boundsOf(group[0].contours) : all;
    // a straight line has no height (or width) of its own
    const size = { w: round(Math.max(box.w * scale, 1)), h: round(Math.max(box.h * scale, 1)) };
    return {
      name: split ? group[0].name || `${name} ${i + 1}` : name,
      shape: { anim: 'none', ...drawing(group, box, size), ...size },
      x: (box.x + box.w / 2 - all.x - all.w / 2) * scale,
      y: (box.y + box.h / 2 - all.y - all.h / 2) * scale,
    };
  });
}
