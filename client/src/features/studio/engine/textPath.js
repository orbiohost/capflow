/*
 * Text on a path: an arc, a circle, a wave or one of the layer's masks. Each letter is placed and turned on the curve; extra
 * lines run beside the first one. Letters keep their own shapes (nothing is bent), so any font works.
 */
import { TEXT_PATH, alignSide } from '../model';

const { cos, sin, PI } = Math;
const rad = (d) => (d * PI) / 180;

export const onPath = (s) => (s.path === 'mask' ? s.pathPoints?.length > 1 && !!s.pathBox : !!s.path && s.path !== 'none');

/**
 * A mask as a curve to walk along: at(d) -> [x, y, angle], d px from its first point. Past the end
 * of an open one it goes straight on; a closed one comes round again.
 */
function maskCurve(s, px) {
  const W = s.pathBox.w * px, H = s.pathBox.h * px;
  const closed = !s.pathOpen && s.pathPoints.length > 2;
  const pts = s.pathReverse ? s.pathPoints.map((p) => ({ x: p.x, y: p.y, ix: p.ox, iy: p.oy, ox: p.ix, oy: p.iy })).reverse() : s.pathPoints;
  // (a closed one read backwards still starts at the same point)
  if (closed && s.pathReverse) pts.unshift(pts.pop());
  const line = [[pts[0].x * W, pts[0].y * H]];
  for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const c = [a.x, a.y, a.x + (a.ox || 0), a.y + (a.oy || 0), b.x + (b.ix || 0), b.y + (b.iy || 0), b.x, b.y].map((v, k) => v * (k % 2 ? H : W));
    const n = a.ox || a.oy || b.ix || b.iy ? 40 : 1;
    for (let k = 1; k <= n; k++) {
      const t = k / n, u = 1 - t;
      line.push([0, 1].map((j) => u * u * u * c[j] + 3 * u * u * t * c[2 + j] + 3 * u * t * t * c[4 + j] + t * t * t * c[6 + j]));
    }
  }
  const path = line.filter((p, i) => !i || Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) > 1e-6);
  if (path.length < 2) path.push([path[0][0] + 1, path[0][1]]);
  const dist = [0];
  for (let i = 1; i < path.length; i++) dist.push(dist[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const length = dist[dist.length - 1];
  const point = (d) => {
    if (closed) d = ((d % length) + length) % length;
    let lo = 1, hi = path.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (dist[mid] < d) lo = mid + 1;
      else hi = mid;
    }
    const [a, b] = [path[lo - 1], path[lo]], k = (d - dist[lo - 1]) / (dist[lo] - dist[lo - 1]);
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  };
  return {
    length,
    /** The middle of a letter `w` wide: turned by where its two sides stand, so corners don't jerk. */
    at: (d, w) => {
      const [x, y] = point(d), r = Math.max(1, w / 2);
      const [a, b] = [point(d - r), point(d + r)];
      return [x, y, Math.atan2(b[1] - a[1], b[0] - a[0])];
    },
  };
}

/** Letters along a mask, in the layer's box (its size stays pathBox). */
function onMask(s, { units, widths, ys, px, drop }) {
  const get = (k) => (s[k] ?? TEXT_PATH[k]) * px;
  const { length, at } = maskCurve(s, px);
  const from = get('pathStart'), to = length - get('pathEnd');
  const letters = [];
  units.forEach((u, li) => {
    const start = (alignSide(s.align) === 'left' ? from : alignSide(s.align) === 'right' ? to - widths[li] : (from + to - widths[li]) / 2) + get('pathOffset');
    // the first line stands on the path, the others under it
    const v = ys[li] - ys[0] - drop;
    u.cl.forEach((text, i) => {
      const { x: gx, w } = u.xs[i];
      const [x, y, turn] = at(start + gx + w / 2, w);
      const a = s.pathUpright ? 0 : turn;
      letters.push({ text, w, x: x - sin(turn) * v, y: y + cos(turn) * v, a, line: li, i });
    });
  });
  return { letters, fixed: true, box: { w: s.pathBox.w * px, h: s.pathBox.h * px } };
}

// letters that stand upright in vertical text even when Latin ones lie on their side
const UPRIGHT = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u;
/** Vertical text: each line is a column, the first one on the right. */
function inColumns(s, { units, ys, lineH, size, px }) {
  const gap = (s.letterSpacing || 0) * px;
  const cols = units.map((u) => {
    let y = 0;
    const list = u.cl.map((text, i) => {
      const w = u.xs[i].w, lying = !!s.pathSide && !UPRIGHT.test(text);
      const step = lying ? w : text.trim() ? size * 1.02 + gap : size * 0.45 + gap;
      y += step;
      return { text, w, i, y: y - step / 2, a: lying ? PI / 2 : 0 };
    });
    return { list, h: y };
  });
  const tall = Math.max(1, ...cols.map((c) => c.h)), side = alignSide(s.align);
  const letters = cols.flatMap((c, line) => {
    const top = side === 'left' ? -tall / 2 : side === 'right' ? tall / 2 - c.h : -c.h / 2;
    return c.list.map((l) => ({ ...l, line, x: -ys[line], y: top + l.y }));
  });
  return { letters, box: { w: ys[ys.length - 1] - ys[0] + lineH, h: tall } };
}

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
 * from the middle of the block, `drop`: from there down to the baseline.
 */
export function layTextPath(s, { units, widths, ys, lineH, size, px, drop }) {
  if (s.path === 'vertical') return inColumns(s, { units, ys, lineH, size, px });
  if (s.path === 'mask') return onMask(s, { units, widths, ys, px, drop });
  const at = curve(s, Math.max(1, ...widths), px);
  const letters = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const widest = Math.max(...widths);
  units.forEach((u, li) => {
    const start = alignSide(s.align) === 'left' ? -widest / 2 : alignSide(s.align) === 'right' ? widest / 2 - widths[li] : -widths[li] / 2;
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
