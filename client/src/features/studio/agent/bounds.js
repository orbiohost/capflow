import { corners } from '../layoutSpace';

/** Box of one entry of the compositor's layout (see Compositor.render), in its frame pixels. */
export function boundsOf(l) {
  const pts = l.quad?.length ? l.quad.map((p) => [p.x ?? p[0], p.y ?? p[1]]) : corners(l);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}
