/*
 * Region highlight maps: light up countries, a city area or a hand-drawn region (a state, a park,
 * a route corridor…). The rest of the world dims, the outline draws itself, the region pops up
 * in 3D with a shadow, and the camera flies in, frames everything or tours one region after another.
 *
 * A highlight is { kind: 'country' | 'city' | 'custom', name, label, color,
 *   lat, lon, radius (km, city), points: [[lat, lon], …] (custom) }.
 */
import { findCountry, mapData, mercX, mercY } from './mapData';
import { PALETTES, clampView, mixView, oceanFill, vignette } from './mapMotion';
import { backOut, drawPin, eio, eo3, font, label, noShadow, pill, shadow, win } from './motionKit';
import { roundRect } from './draw';

export const REGION_DEFAULTS = {
  highlights: [{ kind: 'country', name: 'India', label: 'INDIA', color: '#ff6b35' }],
  style: 'dark',
  camera: 'zoomIn',
  zoom: 1,
  dim: 0.55,
  fillOpacity: 0.92,
  lift: 18,
  outline: true,
  outlineColor: '#ffffff',
  outlineWidth: 3,
  glow: true,
  pulse: true,
  labelStyle: 'pill',
  textColor: '#ffffff',
  title: '',
  subtitle: '',
  titlePos: 'top',
  reveal: 1.2,
  stagger: 0.7,
  drawTime: 1.2,
  borders: true,
  frame: 'full',
  font: 'Montserrat',
};

const KM_PER_WORLD = 40075; // the Mercator square is one equator wide

// ---- shapes ----------------------------------------------------------------------------------

const shapeCache = new Map();

/** The drawable shape of a highlight in Mercator units: { path, bbox, len, center, point }. */
function shapeOf(h) {
  if (h.kind === 'country') {
    const c = findCountry(h.name);
    if (!c) return null;
    const b = c.bbox;
    return { path: c.path, bbox: b, len: c.len || 1, center: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] };
  }
  const key = h.kind === 'city' ? `c|${h.lat}|${h.lon}|${h.radius}` : `p|${JSON.stringify(h.points || [])}`;
  let s = shapeCache.get(key);
  if (s) return s;
  if (h.kind === 'city') {
    if (!Number.isFinite(+h.lat) || !Number.isFinite(+h.lon)) return null;
    const x = mercX(+h.lon), y = mercY(+h.lat);
    const r = Math.max(0.5, +h.radius || 25) / (KM_PER_WORLD * Math.max(0.05, Math.cos((+h.lat * Math.PI) / 180)));
    const path = new Path2D();
    path.arc(x, y, r, 0, Math.PI * 2);
    s = { path, bbox: [x - r, y - r, x + r, y + r], len: Math.PI * 2 * r, center: [x, y], point: [x, y], r };
  } else {
    const pts = (h.points || []).filter((q) => Number.isFinite(+q?.[0]) && Number.isFinite(+q?.[1]));
    if (pts.length < 3) return null;
    const path = new Path2D();
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    let len = 0, prev = null, px = 0, py = 0, cx = 0, cy = 0;
    pts.forEach(([lat, lon], i) => {
      let L = +lon;
      if (prev != null) {
        while (L - prev > 180) L -= 360;
        while (L - prev < -180) L += 360;
      }
      prev = L;
      const x = mercX(L), y = mercY(+lat);
      if (i) {
        path.lineTo(x, y);
        len += Math.hypot(x - px, y - py);
      } else path.moveTo(x, y);
      px = x;
      py = y;
      cx += x;
      cy += y;
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x);
      box[3] = Math.max(box[3], y);
    });
    path.closePath();
    s = { path, bbox: box, len: len + 1e-9, center: [cx / pts.length, cy / pts.length] };
  }
  shapeCache.set(key, s);
  if (shapeCache.size > 60) shapeCache.delete(shapeCache.keys().next().value);
  return s;
}

function unionBox(shapes) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of shapes) {
    b[0] = Math.min(b[0], s.bbox[0]);
    b[1] = Math.min(b[1], s.bbox[1]);
    b[2] = Math.max(b[2], s.bbox[2]);
    b[3] = Math.max(b[3], s.bbox[3]);
  }
  return b;
}

function shade(hex, k) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

// ---- camera ----------------------------------------------------------------------------------

function regionCamera(p, shapes, times, T, D, bw, bh) {
  const zoom = Math.max(0.3, +p.zoom || 1);
  // framed tighter than a route (a city area can be a few km across); a title at the top leaves room
  const frame = (box) => {
    const w = Math.max(box[2] - box[0], 0.0003), h = Math.max(box[3] - box[1], 0.0003);
    const s = Math.min((bw * 0.62) / w, (bh * (p.title ? 0.56 : 0.66)) / h) * zoom;
    return { x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2 - (p.title && p.titlePos !== 'bottom' ? (bh * 0.06) / s : 0), s };
  };
  const all = frame(unionBox(shapes));
  const world = { x: all.x, y: 0.5, s: bh };
  switch (p.camera) {
    case 'fit':
      return { ...all, s: all.s * (1 + 0.06 * (T / D)) };
    case 'tour': {
      // fly in to the first, then on to each one as it lights up, and pull out to all at the end
      let v = mixView(world, frame(shapes[0].bbox), eio(win(T, 0.05 * D, times[0] + 0.3)));
      for (let i = 1; i < shapes.length; i++) v = mixView(v, frame(shapes[i].bbox), eio(win(T, times[i] - 0.5, times[i] + 0.4)));
      if (shapes.length > 1) v = mixView(v, all, eio(win(T, D - 1.4, D - 0.3)));
      return v;
    }
    case 'static':
      return all;
    default:
      // zoom in from the whole world
      return mixView(world, all, eio(win(T, 0.05 * D, Math.max(0.1 * D, times[0] + 0.4))));
  }
}

// ---- drawing ---------------------------------------------------------------------------------

function drawWorld(ctx, data, v, bw, bh, pal, p, u) {
  const left = v.x - bw / 2 / v.s, right = v.x + bw / 2 / v.s;
  const copies = [];
  for (let k = Math.floor(left); k <= Math.floor(right) && copies.length < 4; k++) copies.push(k);
  if (pal.dotted) {
    const d = data.flatDots;
    const r = Math.max(1, Math.min(8 * u, (v.s / 200) * 0.36));
    const top = v.y - bh / 2 / v.s, bottom = v.y + bh / 2 / v.s;
    ctx.fillStyle = pal.dot;
    ctx.beginPath();
    for (const k of copies) {
      for (let j = 0; j < d.length; j += 2) {
        const x = d[j] + k, y = d[j + 1];
        if (x < left - 0.01 || x > right + 0.01 || y < top - 0.01 || y > bottom + 0.01) continue;
        ctx.rect((x - v.x) * v.s - r, (y - v.y) * v.s - r, r * 2, r * 2);
      }
    }
    ctx.fill();
    return copies;
  }
  ctx.save();
  ctx.scale(v.s, v.s);
  ctx.translate(-v.x, -v.y);
  for (const k of copies) {
    ctx.translate(k, 0);
    ctx.fillStyle = pal.land;
    ctx.fill(data.land);
    if (p.borders && pal.border) {
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = (1.1 * u) / v.s;
      ctx.stroke(data.borders);
    }
    ctx.translate(-k, 0);
  }
  ctx.restore();
  return copies;
}

/** One highlight: shadow, 3D side wall, top face, outline drawing itself, pulse. */
function drawHighlight(ctx, p, h, s, v, T, at, u, copies) {
  const dt = Math.max(0.2, +p.drawTime || 1.2);
  const lineK = eio(win(T, at, at + dt));
  const fillK = eo3(win(T, at + dt * 0.35, at + dt));
  const liftK = backOut(win(T, at + dt * 0.5, at + dt + 0.45));
  if (lineK <= 0) return;
  const color = h.color || '#ff6b35';
  const lift = Math.max(0, +p.lift || 0) * u * liftK; // screen pixels
  const steps = lift > 0.5 ? Math.min(10, Math.ceil(lift / 2.5)) : 0;
  const base = ctx.globalAlpha;
  ctx.save();
  ctx.scale(v.s, v.s);
  ctx.translate(-v.x, -v.y);
  for (const k of copies) {
    ctx.save();
    ctx.translate(k, 0);
    if (fillK > 0) {
      // the side wall: the shape stacked up in a darker shade, the lowest layer casting the shadow
      // a city area stays see-through, so the streets and coast under it still read
      ctx.globalAlpha = base * Math.min(1, p.fillOpacity ?? 0.92) * fillK * (h.kind === 'city' ? 0.55 : 1);
      for (let i = 0; i <= steps; i++) {
        ctx.save();
        ctx.translate(0, -(lift * (i / Math.max(1, steps))) / v.s);
        if (i === 0 && lift > 0) shadow(ctx, u, 34, 'rgba(0,0,0,0.55)', 10 + lift * 0.6);
        ctx.fillStyle = i === steps ? color : shade(color, 0.55);
        ctx.fill(s.path);
        ctx.restore();
      }
    }
    if (p.outline && p.outlineWidth > 0) {
      ctx.save();
      ctx.translate(0, -lift / v.s);
      ctx.globalAlpha = base;
      ctx.strokeStyle = p.outlineColor || '#fff';
      ctx.lineWidth = (p.outlineWidth * u) / v.s;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (p.glow) {
        ctx.shadowColor = p.outlineColor || '#fff';
        ctx.shadowBlur = 16 * u;
      }
      if (lineK < 1) {
        // reveal along the outline (each island draws itself at the same pace)
        ctx.setLineDash([s.len, s.len]);
        ctx.lineDashOffset = s.len * (1 - lineK);
      }
      ctx.stroke(s.path);
      ctx.restore();
    }
    ctx.restore();
  }
  ctx.restore();
  // a city: rings pulse out from its centre
  if (h.kind === 'city' && p.pulse && fillK > 0) {
    const cx = (s.point[0] - v.x) * v.s, cy = (s.point[1] - v.y) * v.s - lift;
    const R = s.r * v.s;
    for (let i = 0; i < 2; i++) {
      const r = (((T - at) * 0.7 + i * 0.5) % 1 + 1) % 1;
      ctx.strokeStyle = color;
      ctx.globalAlpha = base * (1 - r) * 0.8 * fillK;
      ctx.lineWidth = 3 * u;
      ctx.beginPath();
      ctx.arc(cx, cy, R * (1 + r * 0.9), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = base;
  }
}

function drawLabel(ctx, p, h, s, v, T, at, u, pal) {
  const text = h.label ?? h.name;
  if (!text || p.labelStyle === 'none') return;
  const dt = Math.max(0.2, +p.drawTime || 1.2);
  const k = eo3(win(T, at + dt * 0.6, at + dt + 0.3));
  if (k <= 0) return;
  const lift = Math.max(0, +p.lift || 0) * u * backOut(win(T, at + dt * 0.5, at + dt + 0.45));
  let x = (s.center[0] - v.x) * v.s, y = (s.center[1] - v.y) * v.s - lift;
  ctx.save();
  ctx.globalAlpha *= k;
  if (h.kind === 'city') {
    // a pin on the city, the label above it
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(k, k);
    shadow(ctx, u, 12, 'rgba(0,0,0,0.45)', 4);
    drawPin(ctx, 60 * u, '#ffffff', h.color || '#ff3b30');
    noShadow(ctx);
    ctx.restore();
    y -= 82 * u;
  }
  y -= (1 - k) * 16 * u;
  if (p.labelStyle === 'big') {
    shadow(ctx, u, 24, 'rgba(0,0,0,0.6)', 4);
    label(ctx, text, x, y, font(p, 900, 70 * u), p.textColor || '#fff');
    noShadow(ctx);
  } else {
    const f = font(p, 800, 34 * u);
    ctx.font = f;
    const tw = ctx.measureText(text).width + 38 * u, th = 58 * u;
    shadow(ctx, u, 16, 'rgba(0,0,0,0.4)', 4);
    pill(ctx, x - tw / 2, y - th / 2, tw, th, th / 2, pal.labelBg);
    noShadow(ctx);
    ctx.fillStyle = h.color || '#ff6b35';
    ctx.beginPath();
    ctx.arc(x - tw / 2 + 22 * u, y, 7 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.translate(8 * u, 0);
    label(ctx, text, x, y + 1.5 * u, f, pal.labelText);
  }
  ctx.restore();
}

function drawTitle(ctx, p, T, u, bw, bh) {
  if (!p.title && !p.subtitle) return;
  const k = eo3(win(T, 0.3, 0.9));
  const top = p.titlePos !== 'bottom';
  const y = top ? -bh / 2 + 130 * u : bh / 2 - 170 * u;
  ctx.save();
  ctx.globalAlpha *= k;
  shadow(ctx, u, 30, 'rgba(0,0,0,0.65)', 4);
  if (p.title) label(ctx, p.title, 0, y + (1 - k) * 30 * u, font(p, 900, 96 * u), p.textColor || '#fff');
  if (p.subtitle) {
    ctx.globalAlpha *= eo3(win(T, 0.5, 1.1));
    label(ctx, p.subtitle, 0, y + 80 * u + (1 - k) * 30 * u, font(p, 600, 42 * u), p.textColor || '#fff');
  }
  noShadow(ctx);
  ctx.restore();
}

/** Draw the region map centred on (0, 0) in a W x H frame (or a card). Returns its box. */
export function drawRegionMap(ctx, p, T, D, u, W, H) {
  const pal = PALETTES[p.style] || PALETTES.dark;
  let bw = W, bh = H;
  const card = p.frame === 'card';
  if (card) {
    if (H > W) {
      bw = W * 0.88;
      bh = Math.min(H * 0.46, bw * 1.15);
    } else {
      bh = H * 0.78;
      bw = Math.min(W * 0.62, bh * 1.5);
    }
  }
  const data = mapData();
  const list = (Array.isArray(p.highlights) ? p.highlights : []).map((h) => ({ h, s: data || h.kind !== 'country' ? shapeOf(h) : null })).filter((x) => x.s);
  const times = list.map((_, i) => Math.max(0, +p.reveal || 0) + i * Math.max(0, +p.stagger || 0));
  const appear = card ? eo3(win(T, 0, 0.5)) : 1;
  const out = card ? 1 - eio(win(T, D - 0.35, D)) : 1;
  ctx.save();
  ctx.translate(0, (1 - appear) * 60 * u);
  ctx.globalAlpha *= appear * out;
  if (card) {
    shadow(ctx, u, 50, 'rgba(0,0,0,0.5)', 16);
    pill(ctx, -bw / 2, -bh / 2, bw, bh, 40 * u, pal.ocean[1]);
    noShadow(ctx);
  }
  ctx.save();
  ctx.beginPath();
  if (card) roundRect(ctx, -bw / 2, -bh / 2, bw, bh, 40 * u);
  else ctx.rect(-bw / 2, -bh / 2, bw, bh);
  ctx.clip();
  oceanFill(ctx, pal, bw, bh);
  if (data) {
    const v = list.length ? clampView(regionCamera(p, list.map((x) => x.s), times, T, D, bw, bh), bw, bh) : { x: 0.5, y: 0.5, s: bh };
    const copies = drawWorld(ctx, data, v, bw, bh, pal, p, u);
    // everything else steps back as the first region lights up
    const dk = (+p.dim || 0) * eo3(win(T, (times[0] ?? 0) - 0.2, (times[0] ?? 0) + 0.8));
    if (dk > 0) {
      ctx.fillStyle = `rgba(0,0,0,${dk})`;
      ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
    }
    vignette(ctx, bw, bh, pal.vignette);
    list.forEach(({ h, s }, i) => drawHighlight(ctx, p, h, s, v, T, times[i], u, copies));
    list.forEach(({ h, s }, i) => drawLabel(ctx, p, h, s, v, T, times[i], u, pal));
  } else {
    label(ctx, 'Loading map…', 0, 0, font(p, 600, 30 * u), 'rgba(255,255,255,0.7)');
  }
  if (!list.length && data) label(ctx, 'Add a country, city or region in the inspector', 0, 0, font(p, 700, 36 * u), pal.labelText === '#111111' ? '#111' : '#fff');
  drawTitle(ctx, p, T, u, bw, bh);
  ctx.restore();
  if (card) {
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 6 * u;
    roundRect(ctx, -bw / 2, -bh / 2, bw, bh, 40 * u);
    ctx.stroke();
  }
  ctx.restore();
  return { w: bw, h: bh };
}
