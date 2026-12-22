/*
 * Text on a path: an arc, a circle or a wave. Each letter is placed and turned on the curve; extra
 * lines run beside the first one. Letters keep their own shapes (nothing is bent), so any font works.
 */
import { TEXT_PATH } from '../model';

const { cos, sin, PI } = Math;
const rad = (d) => (d * PI) / 180;

export const onPath = (s) => !!s.path && s.path !== 'none';

/** d (px along the curve from its middle) and v (px below the line) -> [x, y, angle]. `w`: the widest line. */
function curve(s, w, px) {
  const get = (k) => s[k] ?? TEXT_PATH[k];
  if (s.path === 'wave') {
    const amp = get('pathHeight') * px, len = Math.max(20, get('pathLength')) * px, shift = get('pathOffset') * px;
    const y = (x) => amp * sin((2 * PI * (x + shift)) / len), slope = (x) => ((amp * 2 * PI) / len) * cos((2 * PI * (x + shift)) / len);
    return (d, v) => {
      // walk along the wave, so letters are evenly spaced on slopes too
      const n = Math.max(1, Math.ceil(Math.abs(d) / (6 * px))), step = d / n;
      let x = 0;
      for (let i = 0; i < n; i++) x += step / Math.hypot(1, slope(x + step / (2 * Math.hypot(1, slope(x)))));
      const a = Math.atan(slope(x));
      return [x - sin(a) * v, y(x) + cos(a) * v, a];
    };
  }
  let R;
  if (s.path === 'circle') {
    R = get('pathRadius') * px;
    if (Math.abs(R) < 1) R = 1;
  } else {
    const bend = rad(get('pathBend'));
    if (Math.abs(bend) < 1e-3) return (d, v) => [d, v, 0];
    R = w / bend;
  }
  // a circle is centred on the layer; a negative radius reads along the bottom
  const down = s.path === 'circle' ? 0 : R, off = rad(get('pathOffset'));
  return (d, v) => {
    const a = d / R + off;
    return [sin(a) * (R - v), down - cos(a) * (R - v), a];
  };
}

/**
 * Where every letter goes: { letters: [{ text, w, x, y, a, line }], box: { w, h } }, centred on (0, 0).
 * `units`: per line { cl, xs } (draw.js lineUnits), `widths`: line widths, `ys`: middle of each line
 * from the middle of the block.
 */
export function layTextPath(s, { units, widths, ys, lineH, px }) {
  const at = curve(s, Math.max(1, ...widths), px);
  const letters = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const widest = Math.max(...widths);
  units.forEach((u, li) => {
    const start = s.align === 'left' ? -widest / 2 : s.align === 'right' ? widest / 2 - widths[li] : -widths[li] / 2;
    u.cl.forEach((text, i) => {
      const { x: gx, w } = u.xs[i];
      const [x, y, a] = at(start + gx + w / 2, ys[li]);
      letters.push({ text, w, x, y, a, line: li, i });
      for (const [cx, cy] of [[-w / 2, -lineH / 2], [w / 2, -lineH / 2], [w / 2, lineH / 2], [-w / 2, lineH / 2]]) {
        const X = x + cx * cos(a) - cy * sin(a), Y = y + cx * sin(a) + cy * cos(a);
        x0 = Math.min(x0, X);
        x1 = Math.max(x1, X);
        y0 = Math.min(y0, Y);
        y1 = Math.max(y1, Y);
      }
    });
  });
  if (!letters.length) return { letters, box: { w: 1, h: 1 } };
  if (s.path === 'circle') {
    // centred on the circle, so turning it (Offset) turns it on the spot
    const r = Math.max(...letters.map((l) => Math.hypot(l.x, l.y))) + lineH / 2;
    return { letters, box: { w: r * 2, h: r * 2 } };
  }
  const mx = s.path === 'wave' ? 0 : (x0 + x1) / 2, my = s.path === 'wave' ? 0 : (y0 + y1) / 2;
  for (const l of letters) {
    l.x -= mx;
    l.y -= my;
  }
  return { letters, box: { w: 2 * Math.max(x1 - mx, mx - x0), h: 2 * Math.max(y1 - my, my - y0) } };
}
