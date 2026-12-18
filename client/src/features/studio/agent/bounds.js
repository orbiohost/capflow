/** Box of one entry of the compositor's layout (see Compositor.render), in its frame pixels. */
export function boundsOf(l) {
  let pts;
  if (l.quad?.length) pts = l.quad.map((p) => [p.x ?? p[0], p.y ?? p[1]]);
  else {
    const cos = Math.cos(l.rot), sin = Math.sin(l.rot);
    pts = [[l.x0, l.y0], [l.x1, l.y0], [l.x1, l.y1], [l.x0, l.y1]]
      .map(([px, py]) => [l.cx + px * l.sx * cos - py * l.sy * sin, l.cy + px * l.sx * sin + py * l.sy * cos]);
  }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}
