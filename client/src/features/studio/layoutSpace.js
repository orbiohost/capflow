/*
 * A layer's own space <-> the frame, for the entries of the compositor's layout: position (cx, cy:
 * where its anchor is), rot, sx / sy, and sh, the skew a turned layer gets from a parent that is
 * scaled unevenly (see decompose in layerMath).
 */

/** A point in the layer's own pixels (around its anchor) -> frame pixels. */
export function toFrame(e, x, y) {
  const X = (x + (e.sh || 0) * y) * (e.sx ?? 1), Y = y * (e.sy ?? 1);
  const c = Math.cos(e.rot || 0), s = Math.sin(e.rot || 0);
  return [e.cx + X * c - Y * s, e.cy + X * s + Y * c];
}

/** A direction in frame pixels -> the layer's own pixels. */
export function dirToLocal(e, dx, dy) {
  const c = Math.cos(e.rot || 0), s = Math.sin(e.rot || 0);
  const y = (dy * c - dx * s) / (e.sy ?? 1);
  return [(dx * c + dy * s) / (e.sx ?? 1) - (e.sh || 0) * y, y];
}

/** Frame pixels -> the layer's own pixels. */
export const toLocal = (e, px, py) => dirToLocal(e, px - e.cx, py - e.cy);

/** The four corners of an entry in frame pixels (3D layers: projected in perspective). */
export const corners = (e) => e.quad || [[e.x0, e.y0], [e.x1, e.y0], [e.x1, e.y1], [e.x0, e.y1]].map(([x, y]) => toFrame(e, x, y));
