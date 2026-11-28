/*
 * Animated travel maps, the way travel creators make them: a route draws itself from place to
 * place with a plane (car, train, ship…) riding its head, pins drop as it arrives, the camera
 * flies in close, pulls out to the whole trip and lands on the destination. Flat Web Mercator
 * map or a dotted 3D globe; countries can be lit up ("countries I've visited").
 *
 * Performance: the world is turned into Path2D shapes once (mapData.js) and drawn with a camera
 * transform, so a frame is a few fills plus the route; routes are cached per stop list.
 */
import { countriesNamed, haversine, mapData, mercX, mercY } from './mapData';
import { backOut, clamp01, drawPin, eio, eo3, font, label, lerp, noShadow, pill, shadow, win } from './motionKit';
import { roundRect } from './draw';

const RAD = Math.PI / 180;

export const MAP_DEFAULTS = {
  stops: [
    { name: 'New Delhi', lat: 28.6139, lon: 77.209 },
    { name: 'Dubai', lat: 25.2048, lon: 55.2708 },
    { name: 'London', lat: 51.5074, lon: -0.1278 },
  ],
  projection: 'flat',
  style: 'dark',
  camera: 'cinematic',
  vehicle: 'plane',
  routeColor: '#ff6b35',
  routeStyle: 'solid',
  routeWidth: 6,
  curve: 0.3,
  pinColor: '#ff3b30',
  labels: true,
  distance: true,
  units: 'km',
  highlight: '',
  highlightColor: '#ff6b35',
  borders: true,
  frame: 'full',
  start: 0.18,
  end: 0.8,
  font: 'Montserrat',
};

export const PALETTES = {
  dark: { ocean: ['#0d1b30', '#08111f'], land: '#1e2c44', border: 'rgba(130,160,210,0.28)', dot: '#41608f', glow: 'rgba(80,140,255,0.35)', labelBg: 'rgba(10,14,22,0.88)', labelText: '#ffffff', ghost: 'rgba(255,255,255,0.22)', vignette: 0.5 },
  light: { ocean: ['#d3e6f4', '#b9d3e8'], land: '#f7f3ea', border: 'rgba(120,110,90,0.4)', dot: '#8aa2bd', glow: 'rgba(120,170,230,0.45)', labelBg: '#ffffff', labelText: '#111111', ghost: 'rgba(0,0,0,0.22)', vignette: 0.12 },
  satellite: { ocean: ['#0f5a8a', '#062c4a'], land: '#4f7d4a', border: 'rgba(255,255,255,0.22)', dot: '#7fb46f', glow: 'rgba(110,190,255,0.45)', labelBg: 'rgba(0,0,0,0.7)', labelText: '#ffffff', ghost: 'rgba(255,255,255,0.3)', vignette: 0.4 },
  vintage: { ocean: ['#d9c9a2', '#c2ad7f'], land: '#f0e4c6', border: 'rgba(120,85,45,0.5)', dot: '#9c7f52', glow: 'rgba(150,110,60,0.3)', labelBg: '#3b2a1a', labelText: '#f3e7cc', ghost: 'rgba(90,60,30,0.35)', vignette: 0.42 },
  neon: { ocean: ['#0d0424', '#05010f'], land: '#160b31', border: 'rgba(200,100,255,0.85)', dot: '#b14cff', glow: 'rgba(180,80,255,0.55)', labelBg: 'rgba(22,6,44,0.9)', labelText: '#ffffff', ghost: 'rgba(0,240,255,0.25)', vignette: 0.45, neon: true },
  dots: { ocean: ['#121218', '#09090c'], land: '#3a4150', border: null, dot: '#4a5466', glow: 'rgba(255,255,255,0.18)', labelBg: '#ffffff', labelText: '#111111', ghost: 'rgba(255,255,255,0.2)', vignette: 0.4, dotted: true },
};

const eioInv = (k) => (k < 0.5 ? Math.cbrt(k / 4) : 1 - Math.cbrt(2 * (1 - k)) / 2);
const validStops = (stops) => (Array.isArray(stops) ? stops.filter((s) => Number.isFinite(+s?.lat) && Number.isFinite(+s?.lon)).map((s) => ({ ...s, lat: +s.lat, lon: +s.lon })) : []);

// ---- routes ----------------------------------------------------------------------------------

const routeCache = new Map();
function cachedRoute(key, make) {
  let r = routeCache.get(key);
  if (!r) {
    r = make();
    routeCache.set(key, r);
    if (routeCache.size > 40) routeCache.delete(routeCache.keys().next().value);
  }
  return r;
}

/** A route on the Mercator square: arcs between stops (longitudes unwrapped the short way). */
function flatRoute(stops, curve) {
  return cachedRoute(`f|${curve}|${stops.map((s) => `${s.lat},${s.lon}`).join(';')}`, () => {
    const P = [];
    let prev = null;
    for (const s of stops) {
      let x = mercX(s.lon);
      if (prev != null) {
        while (x - prev > 0.5) x -= 1;
        while (x - prev < -0.5) x += 1;
      }
      P.push([x, mercY(s.lat)]);
      prev = x;
    }
    return sampled(P, (a, b, n) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1e-9;
      // bend towards the top of the map, so routes arc like flight paths
      let nx = -dy / d, ny = dx / d;
      if (ny > 0) (nx = -nx), (ny = -ny);
      const cx = (a[0] + b[0]) / 2 + nx * d * curve, cy = (a[1] + b[1]) / 2 + ny * d * curve;
      const out = [];
      for (let i = 0; i <= n; i++) {
        const k = i / n, m = 1 - k;
        out.push([m * m * a[0] + 2 * m * k * cx + k * k * b[0], m * m * a[1] + 2 * m * k * cy + k * k * b[1]]);
      }
      return out;
    }, P);
  });
}

const toVec = (s) => [Math.cos(s.lat * RAD) * Math.cos(s.lon * RAD), Math.cos(s.lat * RAD) * Math.sin(s.lon * RAD), Math.sin(s.lat * RAD)];

/** A route on the globe: great circles, lifted off the surface in the middle. Points are [x, y, z, lift]. */
function globeRoute(stops, curve) {
  return cachedRoute(`g|${curve}|${stops.map((s) => `${s.lat},${s.lon}`).join(';')}`, () => {
    const V = stops.map(toVec);
    return sampled(V, (a, b, n) => {
      const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
      const om = Math.acos(dot);
      const so = Math.sin(om) || 1e-9;
      const out = [];
      for (let i = 0; i <= n; i++) {
        const k = i / n;
        const wa = om < 1e-6 ? 1 - k : Math.sin((1 - k) * om) / so, wb = om < 1e-6 ? k : Math.sin(k * om) / so;
        const lift = 1 + curve * 0.45 * Math.sin(Math.PI * k) * Math.min(1, om / 1.2);
        out.push([a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb, lift]);
      }
      return out;
    }, V, (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
  });
}

/** Samples each leg, then measures: pts, cumulative lengths, and where each stop falls (0..1). */
function sampled(P, leg, anchors, dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1])) {
  const pts = [anchors[0]];
  const stopAt = [0];
  for (let i = 0; i < P.length - 1; i++) {
    const seg = leg(P[i], P[i + 1], 64);
    for (let j = 1; j < seg.length; j++) pts.push(seg[j]);
    stopAt.push(pts.length - 1);
  }
  const cum = new Float64Array(pts.length);
  for (let i = 1; i < pts.length; i++) cum[i] = cum[i - 1] + dist(pts[i], pts[i - 1]);
  const total = cum[pts.length - 1] || 1;
  return { pts, cum, total, stopK: stopAt.map((i) => cum[i] / total), anchors: P };
}

/** Index and fraction of the point `k` (0..1) of the way along the route. */
function along(route, k) {
  const L = route.total * clamp01(k);
  const { cum } = route;
  let lo = 0, hi = cum.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= L) lo = mid;
    else hi = mid;
  }
  const f = cum[hi] > cum[lo] ? (L - cum[lo]) / (cum[hi] - cum[lo]) : 0;
  return { i: lo, f: Math.min(1, Math.max(0, f)) };
}

// ---- timing ----------------------------------------------------------------------------------

/** When things happen: the route draws between a and b; progress k (eased) along it. */
function timing(p, T, D, nStops) {
  const a = clamp01(p.start ?? 0.18) * D;
  const b = Math.max(a + 0.1, clamp01(p.end ?? 0.8) * D);
  const k = nStops > 1 ? eio(win(T, a, b)) : 1;
  // the moment each stop is reached
  const reach = (sk) => a + (b - a) * eioInv(sk);
  return { a, b, k, reach };
}

/** When the pin of stop j drops: the start just before the route draws, the others as the vehicle arrives. */
function pinTime(tm, route, j, n, D) {
  if (n < 2) return D * 0.68; // a single place: once the camera has flown in
  return j === 0 ? Math.max(0, tm.a - 0.6) : tm.reach(route.stopK[j]);
}

// ---- vehicles --------------------------------------------------------------------------------

function vehicle(ctx, type, s, color) {
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  switch (type) {
    case 'plane': {
      // top view, nose to +x
      ctx.moveTo(s * 0.58, 0);
      ctx.quadraticCurveTo(s * 0.52, -s * 0.075, s * 0.36, -s * 0.075);
      ctx.lineTo(s * 0.14, -s * 0.075);
      ctx.lineTo(-s * 0.1, -s * 0.56);
      ctx.lineTo(-s * 0.24, -s * 0.56);
      ctx.lineTo(-s * 0.1, -s * 0.075);
      ctx.lineTo(-s * 0.36, -s * 0.06);
      ctx.lineTo(-s * 0.5, -s * 0.24);
      ctx.lineTo(-s * 0.58, -s * 0.24);
      ctx.lineTo(-s * 0.5, 0);
      ctx.lineTo(-s * 0.58, s * 0.24);
      ctx.lineTo(-s * 0.5, s * 0.24);
      ctx.lineTo(-s * 0.36, s * 0.06);
      ctx.lineTo(-s * 0.1, s * 0.075);
      ctx.lineTo(-s * 0.24, s * 0.56);
      ctx.lineTo(-s * 0.1, s * 0.56);
      ctx.lineTo(s * 0.14, s * 0.075);
      ctx.lineTo(s * 0.36, s * 0.075);
      ctx.quadraticCurveTo(s * 0.52, s * 0.075, s * 0.58, 0);
      ctx.fill();
      break;
    }
    case 'car': {
      roundRect(ctx, -s * 0.5, -s * 0.26, s, s * 0.52, s * 0.14);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.fillStyle = 'rgba(20,24,32,0.85)';
      ctx.beginPath();
      roundRect(ctx, s * 0.06, -s * 0.2, s * 0.2, s * 0.4, s * 0.06);
      ctx.fill();
      ctx.beginPath();
      roundRect(ctx, -s * 0.38, -s * 0.18, s * 0.14, s * 0.36, s * 0.05);
      ctx.fill();
      ctx.fillStyle = '#ffe680';
      ctx.fillRect(s * 0.44, -s * 0.2, s * 0.05, s * 0.1);
      ctx.fillRect(s * 0.44, s * 0.1, s * 0.05, s * 0.1);
      break;
    }
    case 'train': {
      roundRect(ctx, -s * 0.62, -s * 0.19, s * 1.24, s * 0.38, s * 0.16);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.fillRect(-s * 0.56, -s * 0.05, s * 1.06, s * 0.1);
      ctx.fillStyle = 'rgba(20,24,32,0.85)';
      ctx.beginPath();
      roundRect(ctx, s * 0.36, -s * 0.14, s * 0.18, s * 0.28, s * 0.08);
      ctx.fill();
      break;
    }
    case 'ship': {
      ctx.moveTo(s * 0.62, 0);
      ctx.bezierCurveTo(s * 0.45, -s * 0.2, s * 0.25, -s * 0.24, s * 0.1, -s * 0.24);
      ctx.lineTo(-s * 0.52, -s * 0.22);
      ctx.lineTo(-s * 0.52, s * 0.22);
      ctx.lineTo(s * 0.1, s * 0.24);
      ctx.bezierCurveTo(s * 0.25, s * 0.24, s * 0.45, s * 0.2, s * 0.62, 0);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.fillRect(-s * 0.34, -s * 0.12, s * 0.36, s * 0.24);
      break;
    }
    default: {
      // a glowing dot
      ctx.fillStyle = color;
      ctx.globalAlpha *= 0.35;
      ctx.arc(0, 0, s * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha /= 0.35;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.2, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
    }
  }
}

// ---- shared overlays (pins, labels, vehicle, distance) ---------------------------------------

function strokeRoute(ctx, p, u, pal) {
  const w = (p.routeWidth || 6) * u;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash(p.routeStyle === 'dashed' ? [w * 2.6, w * 2] : p.routeStyle === 'dots' ? [0.01, w * 2.3] : []);
  ctx.strokeStyle = p.routeColor;
  ctx.shadowColor = p.routeColor;
  ctx.shadowBlur = (pal.neon ? 22 : 10) * u;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'transparent';
  ctx.setLineDash([]);
}

function ghostRoute(ctx, p, u, pal) {
  ctx.lineWidth = Math.max(1, (p.routeWidth || 6) * 0.45 * u);
  ctx.setLineDash([6 * u, 8 * u]);
  ctx.strokeStyle = pal.ghost;
  ctx.stroke();
  ctx.setLineDash([]);
}

export function placePin(ctx, p, u, pal, x, y, name, T, at, final, alpha = 1) {
  if (T < at) return;
  const k = backOut(win(T, at, at + 0.45));
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  if (final) {
    // a ring pulses out from where the trip ends
    const r = ((T - at) * 0.9) % 1;
    ctx.strokeStyle = p.pinColor;
    ctx.globalAlpha *= 1 - r;
    ctx.lineWidth = 4 * u;
    ctx.beginPath();
    ctx.ellipse(0, 0, (10 + 50 * r) * u, (4 + 20 * r) * u, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha /= 1 - r || 1;
  }
  ctx.save();
  ctx.scale(k, k);
  shadow(ctx, u, 14, 'rgba(0,0,0,0.45)', 5);
  drawPin(ctx, 64 * u, p.pinColor);
  noShadow(ctx);
  ctx.restore();
  if (p.labels && name) {
    const lk = eo3(win(T, at + 0.15, at + 0.5));
    if (lk > 0) {
      const f = font(p, 800, 32 * u);
      ctx.font = f;
      const tw = ctx.measureText(name).width + 34 * u, th = 54 * u;
      ctx.globalAlpha *= lk;
      const ly = -86 * u - th / 2 - (1 - lk) * 14 * u;
      shadow(ctx, u, 14, 'rgba(0,0,0,0.35)', 4);
      pill(ctx, -tw / 2, ly - th / 2, tw, th, th / 2, pal.labelBg);
      noShadow(ctx);
      label(ctx, name, 0, ly + 1.5 * u, f, pal.labelText);
    }
  }
  ctx.restore();
}

function drawVehicle(ctx, p, u, x, y, ang, alpha) {
  if (p.vehicle === 'none' || alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.rotate(ang);
  shadow(ctx, u, 12, 'rgba(0,0,0,0.5)', 6);
  vehicle(ctx, p.vehicle, (p.vehicle === 'dot' ? 44 : 64) * u, p.routeColor);
  noShadow(ctx);
  ctx.restore();
}

function distanceChip(ctx, p, u, pal, stops, k, bw, bh) {
  let km = 0;
  for (let i = 0; i < stops.length - 1; i++) km += haversine(stops[i], stops[i + 1]);
  if (!km) return;
  const v = km * k * (p.units === 'mi' ? 0.621371 : 1);
  const text = `${Math.round(v).toLocaleString('en-US')} ${p.units === 'mi' ? 'mi' : 'km'}`;
  const f = font(p, 800, 34 * u);
  ctx.font = f;
  const tw = ctx.measureText(text).width + 40 * u, th = 60 * u;
  const x = -bw / 2 + 40 * u, y = bh / 2 - 40 * u - th;
  ctx.globalAlpha *= clamp01(k * 6);
  shadow(ctx, u, 16, 'rgba(0,0,0,0.35)', 4);
  pill(ctx, x, y, tw, th, th / 2, pal.labelBg);
  noShadow(ctx);
  label(ctx, text, x + tw / 2, y + th / 2 + 1.5 * u, f, pal.labelText);
  ctx.globalAlpha /= clamp01(k * 6) || 1;
}

export function vignette(ctx, bw, bh, amount) {
  if (!amount) return;
  const g = ctx.createRadialGradient(0, 0, Math.min(bw, bh) * 0.35, 0, 0, Math.hypot(bw, bh) * 0.6);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${amount})`);
  ctx.fillStyle = g;
  ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
}

export function oceanFill(ctx, pal, bw, bh) {
  const g = ctx.createLinearGradient(0, -bh / 2, 0, bh / 2);
  g.addColorStop(0, pal.ocean[0]);
  g.addColorStop(1, pal.ocean[1]);
  ctx.fillStyle = g;
  ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
}

// ---- flat map --------------------------------------------------------------------------------

export function fitView(pts, bw, bh) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const w = Math.max(x1 - x0, 0.004), h = Math.max(y1 - y0, 0.004);
  // leave room above for the pins and labels
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 - h * 0.08, s: Math.min((bw * 0.6) / w, (bh * 0.5) / h) };
}

export function clampView(v, bw, bh) {
  const minS = bh; // the world is one unit tall: never show past the poles
  const maxS = Math.min(bw, bh) / 0.0035;
  const s = Math.max(minS, Math.min(maxS, v.s));
  const half = bh / 2 / s;
  return { x: v.x, y: Math.max(half, Math.min(1 - half, v.y)), s };
}

export const mixView = (a, b, k) => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), s: Math.exp(lerp(Math.log(a.s), Math.log(b.s), k)) });

function flatCamera(p, route, head, tm, T, D, bw, bh) {
  const first = route.anchors[0], last = route.anchors[route.anchors.length - 1];
  const single = route.anchors.length < 2;
  const fit = fitView(route.anchors, bw, bh);
  const closeS = Math.min(Math.min(bw, bh) / 0.03, Math.max(fit.s * 3, Math.min(bw, bh) / 0.12));
  const close = (pt) => ({ x: pt[0], y: pt[1] - 0.08 * (bh / closeS), s: closeS });
  const mode = single && (p.camera === 'cinematic' || p.camera === 'follow') ? 'zoomIn' : p.camera;
  switch (mode) {
    case 'fit':
      return { ...fit, s: fit.s * (1 + 0.06 * (T / D)) };
    case 'follow': {
      const s = Math.max(fit.s * 1.8, Math.min(bw, bh) / 0.35);
      const start = mixView(close(first), { x: head[0], y: head[1], s }, eio(win(T, 0, tm.a)));
      const fin = mixView(start, close(last), eio(win(T, tm.b, Math.min(D, tm.b + (D - tm.b) * 0.8))));
      return fin;
    }
    case 'zoomIn': {
      const world = { x: last[0], y: 0.5, s: bh };
      const end = { ...close(last), s: closeS * 1.6 };
      return mixView(world, end, eio(win(T, D * 0.06, Math.max(D * 0.1, (single ? D * 0.75 : tm.b)))));
    }
    default: {
      // cinematic: close on the start, out to the whole trip, then in on the destination
      const drift = { x: lerp(fit.x, head[0], 0.2), y: lerp(fit.y, head[1], 0.2), s: fit.s * (1 + 0.05 * win(T, tm.a, tm.b)) };
      let v = mixView(close(first), drift, eio(win(T, tm.a * 0.3, tm.a + (tm.b - tm.a) * 0.2)));
      v = mixView(v, close(last), eio(win(T, tm.b, Math.min(D, tm.b + (D - tm.b) * 0.85))));
      return v;
    }
  }
}

function drawFlat(ctx, p, T, D, u, bw, bh, stops, pal, data) {
  const route = flatRoute(stops, p.curve ?? 0.3);
  const tm = timing(p, T, D, stops.length);
  const { i, f } = along(route, tm.k);
  const pa = route.pts[i], pb = route.pts[Math.min(route.pts.length - 1, i + 1)];
  const head = [lerp(pa[0], pb[0], f), lerp(pa[1], pb[1], f)];
  const v = clampView(flatCamera(p, route, head, tm, T, D, bw, bh), bw, bh);
  const sx = (x) => (x - v.x) * v.s, sy = (y) => (y - v.y) * v.s;

  oceanFill(ctx, pal, bw, bh);
  if (data) {
    const left = v.x - bw / 2 / v.s, right = v.x + bw / 2 / v.s;
    const copies = [];
    for (let k = Math.floor(left); k <= Math.floor(right) && copies.length < 4; k++) copies.push(k);
    ctx.save();
    ctx.scale(v.s, v.s);
    ctx.translate(-v.x, -v.y);
    const hl = p.highlight ? countriesNamed(p.highlight) : [];
    const hk = eo3(win(T, D * 0.05, D * 0.3));
    for (const k of copies) {
      ctx.save();
      ctx.translate(k, 0);
      if (pal.dotted) {
        ctx.restore();
        continue;
      }
      ctx.fillStyle = pal.land;
      ctx.fill(data.land);
      if (hl.length && hk > 0) {
        ctx.globalAlpha = 0.85 * hk;
        ctx.fillStyle = p.highlightColor;
        for (const c of hl) ctx.fill(c.path);
        ctx.globalAlpha = 1;
      }
      if (p.borders && pal.border) {
        ctx.strokeStyle = pal.border;
        ctx.lineWidth = (pal.neon ? 1.6 : 1.1) * u / v.s;
        if (pal.neon) {
          ctx.shadowColor = pal.border;
          ctx.shadowBlur = 8 * u;
        }
        ctx.stroke(data.borders);
        ctx.shadowBlur = 0;
      }
      ctx.restore();
    }
    ctx.restore();
    if (pal.dotted) {
      // dots stay the same size on screen; only the ones in view are drawn
      const d = data.flatDots;
      const r = Math.max(1, Math.min(8 * u, (v.s / 200) * 0.36));
      const top = v.y - bh / 2 / v.s, bottom = v.y + bh / 2 / v.s;
      ctx.fillStyle = pal.dot;
      ctx.beginPath();
      for (const k of copies) {
        for (let j = 0; j < d.length; j += 2) {
          const x = d[j] + k, y = d[j + 1];
          if (x < left - 0.01 || x > right + 0.01 || y < top - 0.01 || y > bottom + 0.01) continue;
          ctx.rect(sx(x) - r, sy(y) - r, r * 2, r * 2);
        }
      }
      ctx.fill();
      if (p.highlight) {
        // highlighted countries keep their outline on the dotted map
        const hl = countriesNamed(p.highlight);
        if (hl.length) {
          ctx.save();
          ctx.scale(v.s, v.s);
          ctx.translate(-v.x, -v.y);
          ctx.globalAlpha = 0.6 * eo3(win(T, D * 0.05, D * 0.3));
          ctx.fillStyle = p.highlightColor;
          for (const k of copies) {
            ctx.translate(k, 0);
            for (const c of hl) ctx.fill(c.path);
            ctx.translate(-k, 0);
          }
          ctx.restore();
        }
      }
    }
  }
  vignette(ctx, bw, bh, pal.vignette);

  // the route: a faint guide of the whole trip, then the drawn part up to the vehicle
  if (stops.length > 1) {
    ctx.beginPath();
    route.pts.forEach(([x, y], j) => (j ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y))));
    ghostRoute(ctx, p, u, pal);
    if (tm.k > 0) {
      ctx.beginPath();
      for (let j = 0; j <= i; j++) (j ? ctx.lineTo(sx(route.pts[j][0]), sy(route.pts[j][1])) : ctx.moveTo(sx(route.pts[j][0]), sy(route.pts[j][1])));
      ctx.lineTo(sx(head[0]), sy(head[1]));
      strokeRoute(ctx, p, u, pal);
    }
  }
  // pins drop as the vehicle reaches each place
  route.anchors.forEach(([x, y], j) => {
    placePin(ctx, p, u, pal, sx(x), sy(y), stops[j].name, T, pinTime(tm, route, j, stops.length, D), j === stops.length - 1);
  });
  if (stops.length > 1) {
    const ang = Math.atan2(pb[1] - pa[1], pb[0] - pa[0]);
    const alpha = Math.min(win(T, tm.a - 0.25, tm.a + 0.1), 1 - win(T, tm.b, tm.b + 0.35));
    drawVehicle(ctx, p, u, sx(head[0]), sy(head[1]), ang, alpha);
    if (p.distance) distanceChip(ctx, p, u, pal, stops, tm.k, bw, bh);
  }
}

// ---- globe -----------------------------------------------------------------------------------

function drawGlobe(ctx, p, T, D, u, bw, bh, stops, pal, data) {
  const route = globeRoute(stops, p.curve ?? 0.3);
  const tm = timing(p, T, D, stops.length);
  const { i, f } = along(route, tm.k);
  const pa = route.pts[i], pb = route.pts[Math.min(route.pts.length - 1, i + 1)];
  const hv = [lerp(pa[0], pb[0], f), lerp(pa[1], pb[1], f), lerp(pa[2], pb[2], f)];
  const vlat = (vv) => Math.atan2(vv[2], Math.hypot(vv[0], vv[1])) / RAD, vlon = (vv) => Math.atan2(vv[1], vv[0]) / RAD;
  const first = stops[0], last = stops[stops.length - 1];
  const single = stops.length < 2;
  const mode = single && p.camera !== 'fit' ? 'zoomIn' : p.camera;

  // where the globe faces, and how close it is
  let lat0, lon0, zoom;
  const lonMix = (a, b, k) => {
    let d = b - a;
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    return a + d * k;
  };
  if (mode === 'fit') {
    const mid = route.pts[Math.floor(route.pts.length / 2)];
    lat0 = vlat(mid) * 0.8;
    lon0 = vlon(mid) + (T / D - 0.5) * 20;
    zoom = 0.95 + 0.05 * (T / D);
  } else if (mode === 'zoomIn') {
    const k = eio(win(T, D * 0.05, single ? D * 0.75 : tm.b));
    lat0 = lerp(last.lat * 0.2, last.lat, k);
    lon0 = lonMix(last.lon - 90, last.lon, k);
    zoom = lerp(0.85, 1.9, k);
  } else {
    // cinematic / follow: the globe turns with the vehicle
    const hk = mode === 'follow' ? 1 : 0.85;
    const pre = eio(win(T, 0, tm.a));
    const headLat = vlat(hv), headLon = vlon(hv);
    lat0 = T < tm.a ? first.lat * hk : lerp(first.lat, headLat, 1) * hk;
    lon0 = T < tm.a ? first.lon : headLon;
    const endK = eio(win(T, tm.b, Math.min(D, tm.b + (D - tm.b) * 0.85)));
    lat0 = lerp(lat0, last.lat, endK);
    lon0 = lonMix(lon0, last.lon, endK);
    zoom = lerp(1.45, mode === 'follow' ? 1.25 : 1.0, pre) * lerp(1, 1.5, endK);
  }
  const R = Math.min(bw, bh) * 0.4 * zoom;
  const c0 = Math.cos(lat0 * RAD), s0 = Math.sin(lat0 * RAD), cl0 = Math.cos(lon0 * RAD), sl0 = Math.sin(lon0 * RAD);
  // orthographic projection of a unit vector (world frame) -> [x, y, z] on screen, z > 0 = facing us
  const proj = (x, y, z) => {
    const cl = x, sl = y; // x = cosLat cosLon, y = cosLat sinLon
    const cd = cl * cl0 + sl * sl0, sd = sl * cl0 - cl * sl0;
    return [sd, -(c0 * z - s0 * cd), s0 * z + c0 * cd];
  };
  const cy = bh * 0.02;

  oceanFill(ctx, { ocean: [pal.ocean[1], pal.ocean[1]] }, bw, bh);
  // atmosphere
  const atm = ctx.createRadialGradient(0, cy, R * 0.92, 0, cy, R * 1.25);
  atm.addColorStop(0, pal.glow);
  atm.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = atm;
  ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
  const sea = ctx.createRadialGradient(-R * 0.35, cy - R * 0.4, R * 0.1, 0, cy, R);
  sea.addColorStop(0, pal.ocean[0]);
  sea.addColorStop(1, pal.ocean[1]);
  ctx.fillStyle = sea;
  ctx.beginPath();
  ctx.arc(0, cy, R, 0, Math.PI * 2);
  ctx.fill();

  if (data) {
    const d = data.globeDots;
    const r = Math.max(0.8, R * 0.0072);
    // three depth bands, so the edge of the globe fades without a fill per dot
    const bands = [[0, 0.3, 0.35], [0.3, 0.6, 0.65], [0.6, 1.01, 1]];
    ctx.fillStyle = pal.dot;
    for (const [z0, z1, a] of bands) {
      ctx.globalAlpha = a;
      ctx.beginPath();
      for (let j = 0; j < d.length; j += 4) {
        const cLat = d[j], sLat = d[j + 1], cLon = d[j + 2], sLon = d[j + 3];
        const cdd = cLon * cl0 + sLon * sl0;
        const z = s0 * sLat + c0 * cLat * cdd;
        if (z < z0 || z >= z1) continue;
        const x = cLat * (sLon * cl0 - cLon * sl0) * R;
        const y = -(c0 * sLat - s0 * cLat * cdd) * R + cy;
        const rr = r * (0.55 + 0.45 * z);
        ctx.rect(x - rr, y - rr, rr * 2, rr * 2);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  // a soft light from the top left
  const shade = ctx.createRadialGradient(-R * 0.4, cy - R * 0.45, R * 0.05, 0, cy, R * 1.02);
  shade.addColorStop(0, 'rgba(255,255,255,0.10)');
  shade.addColorStop(0.6, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.arc(0, cy, R, 0, Math.PI * 2);
  ctx.fill();

  const screen = (pt) => {
    const [x, y, z] = proj(pt[0], pt[1], pt[2]);
    const h = pt[3] || 1;
    const visible = z > 0 || (x * x + y * y) * h * h > 1;
    return [x * R * h, y * R * h + cy, visible, z];
  };
  if (stops.length > 1) {
    const path = (to, withHead) => {
      ctx.beginPath();
      let pen = false;
      for (let j = 0; j <= to; j++) {
        const [x, y, vis] = screen(route.pts[j]);
        if (!vis) {
          pen = false;
          continue;
        }
        if (pen) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
        pen = true;
      }
      if (withHead) {
        const hp = screen([hv[0], hv[1], hv[2], lerp(pa[3], pb[3], f)]);
        if (hp[2] && pen) ctx.lineTo(hp[0], hp[1]);
      }
    };
    path(route.pts.length - 1, false);
    ghostRoute(ctx, p, u, pal);
    if (tm.k > 0) {
      path(i, true);
      strokeRoute(ctx, p, u, pal);
    }
  }
  stops.forEach((s, j) => {
    const v = toVec(s);
    const [x, y, vis, z] = screen(v);
    if (!vis || z < 0.05) return;
    placePin(ctx, p, u, pal, x, y, s.name, T, pinTime(tm, route, j, stops.length, D), j === stops.length - 1, clamp01(z * 4));
  });
  if (stops.length > 1) {
    const h = lerp(pa[3], pb[3], f);
    const a1 = screen([hv[0], hv[1], hv[2], h]);
    const nb = route.pts[Math.min(route.pts.length - 1, i + 2)];
    const a2 = screen(nb);
    const alpha = Math.min(win(T, tm.a - 0.25, tm.a + 0.1), 1 - win(T, tm.b, tm.b + 0.35));
    if (a1[2]) drawVehicle(ctx, p, u, a1[0], a1[1], Math.atan2(a2[1] - a1[1], a2[0] - a1[0]), alpha);
    if (p.distance) distanceChip(ctx, p, u, pal, stops, tm.k, bw, bh);
  }
  vignette(ctx, bw, bh, pal.vignette * 0.8);
}

// ---- entry -----------------------------------------------------------------------------------

/** Draw the map graphic centred on (0, 0). Returns its box. */
export function drawMap(ctx, p, T, D, u, W, H) {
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
  const stops = validStops(p.stops);
  const data = mapData();
  ctx.save();
  // the card floats in and rests with a soft shadow
  if (card) {
    const k = eo3(win(T, 0, 0.5));
    ctx.translate(0, (1 - k) * 60 * u);
    ctx.globalAlpha *= k;
    shadow(ctx, u, 50, 'rgba(0,0,0,0.5)', 16);
    pill(ctx, -bw / 2, -bh / 2, bw, bh, 40 * u, pal.ocean[1]);
    noShadow(ctx);
  }
  const out = 1 - eio(win(T, D - 0.35, D));
  ctx.globalAlpha *= card ? out : 1;
  ctx.beginPath();
  if (card) roundRect(ctx, -bw / 2, -bh / 2, bw, bh, 40 * u);
  else ctx.rect(-bw / 2, -bh / 2, bw, bh);
  ctx.clip();
  if (!stops.length) {
    oceanFill(ctx, pal, bw, bh);
    label(ctx, 'Add a place in the inspector', 0, 0, font(p, 700, 40 * u), pal.labelText === '#111111' ? '#111' : '#fff');
  } else if (p.projection === 'globe') drawGlobe(ctx, p, T, D, u, bw, bh, stops, pal, data);
  else drawFlat(ctx, p, T, D, u, bw, bh, stops, pal, data);
  if (!data) {
    ctx.globalAlpha = 0.7;
    label(ctx, 'Loading map…', 0, bh / 2 - 60 * u, font(p, 600, 30 * u), '#fff');
  }
  ctx.restore();
  if (card) {
    ctx.save();
    ctx.globalAlpha *= eo3(win(T, 0, 0.5)) * out;
    ctx.translate(0, (1 - eo3(win(T, 0, 0.5))) * 60 * u);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 6 * u;
    ctx.beginPath();
    roundRect(ctx, -bw / 2, -bh / 2, bw, bh, 40 * u);
    ctx.stroke();
    ctx.restore();
  }
  return { w: bw, h: bh };
}
