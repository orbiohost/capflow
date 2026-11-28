/*
 * Transition pack 2: 50 transitions in eight packs (AI vision, paper & print, shatter & break, ink & paint,
 * elements, screens & pixels, geometric, social & UI). engine/draw.js hands these types over, so they play in
 * the preview, the library thumbnails and the export like every other transition.
 *
 * Several of them reveal B through a "field": a small grid of values (noise, distance, the shot's own
 * brightness...) compared with a threshold that sweeps 0 -> 1. The mask is built at low resolution and
 * scaled up, which keeps the cost per frame small and gives soft, organic edges (ink, smoke, burn, frost).
 */

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeIn = (k) => k * k * k;
const easeOut = (k) => 1 - Math.pow(1 - k, 3);
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const backOut = (k) => {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
};
/** 0 at both ends of a transition, 1 in the middle. */
const peak = (p) => 1 - Math.abs(clamp01(p) * 2 - 1);
const bump = (p, at, w) => Math.exp(-(((p - at) / w) ** 2));
const hash = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const hash2 = (x, y) => hash(x * 12.9898 + y * 78.233);
const hexRgb = (hex) => {
  const h = String(hex || '#ffffff').replace('#', '');
  const v = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h.slice(0, 6), 16);
  const n = Number.isFinite(v) ? v : 0xffffff;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** Smooth value noise and its fractal sum (0..1). */
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return lerp(lerp(hash2(xi, yi), hash2(xi + 1, yi), u), lerp(hash2(xi, yi + 1), hash2(xi + 1, yi + 1), u), v);
}
function fbm(x, y, oct = 4) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise(x * f + i * 17.3, y * f - i * 9.1);
    n += a;
    a *= 0.5;
    f *= 2;
  }
  return s / n;
}

// ---- canvases, buffers, fields ------------------------------------------------------------------

const canvases = {};
function scratch(key, w, h, read = false) {
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  let c = canvases[key];
  if (!c) {
    c = canvases[key] = typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(w, h);
    c._read = read;
  }
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return c;
}
function ctxOf(c) {
  const g = c._g || (c._g = c.getContext('2d', c._read ? { willReadFrequently: true } : undefined));
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.filter = 'none';
  g.imageSmoothingEnabled = true;
  g.shadowColor = 'transparent';
  g.shadowBlur = 0;
  return g;
}
/** A cleared scratch canvas and its context. */
function fresh(key, w, h, read = false) {
  const c = scratch(key, w, h, read);
  const g = ctxOf(c);
  g.clearRect(0, 0, c.width, c.height);
  return [c, g];
}
const imageDatas = {};
function imageData(g, key, w, h) {
  let d = imageDatas[key];
  if (!d || d.width !== w || d.height !== h) d = imageDatas[key] = g.createImageData(w, h);
  return d;
}
const bufs = {};
function buf(key, n) {
  let b = bufs[key];
  if (!b || b.length !== n) b = bufs[key] = new Float32Array(n);
  return b;
}

/** Size of the low-resolution grid a field is evaluated on (same aspect as the frame). */
function fieldDims(W, H, long = 192) {
  const L = Math.max(8, Math.min(long, Math.max(W, H)));
  return W >= H ? [L, Math.max(4, Math.round((L * H) / W))] : [Math.max(4, Math.round((L * W) / H)), L];
}

/** A cached field, normalised to 0..1. gen(u, v, aspect) gets the cell centre in 0..1 frame coordinates. */
const fields = {};
function field(name, fw, fh, gen) {
  const key = `${name}:${fw}x${fh}`;
  if (fields[key]) return fields[key];
  const f = new Float32Array(fw * fh);
  const asp = fw / fh;
  let mn = Infinity, mx = -Infinity;
  for (let y = 0; y < fh; y++) {
    for (let x = 0; x < fw; x++) {
      const v = gen((x + 0.5) / fw, (y + 0.5) / fh, asp);
      f[y * fw + x] = v;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
  }
  const span = mx - mn || 1;
  for (let i = 0; i < f.length; i++) f[i] = (f[i] - mn) / span;
  return (fields[key] = f);
}

/** RGBA pixels of `img` scaled to w x h, or null if they can't be read (a cross-origin source). */
function pixels(img, w, h, key) {
  if (!img) return null;
  const [, g] = fresh(key, w, h, true);
  try {
    g.drawImage(img, 0, 0, w, h);
    return g.getImageData(0, 0, w, h).data;
  } catch {
    return null;
  }
}
/** Brightness (0..1) of `img` on a w x h grid, or null. */
function luma(img, w, h, key) {
  const d = pixels(img, w, h, key);
  if (!d) return null;
  const f = buf(`${key}L`, w * h);
  for (let i = 0, j = 0; i < f.length; i++, j += 4) f[i] = (0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]) / 255;
  return f;
}

const EDGE = [255, 255, 255];
/**
 * B shows where field `f` is below `th` (A where it's above), soft over ±`soft`. `edge(d, rgb)` (d = f - th)
 * may return an alpha for a band drawn along the edge (burn glow, ink rim) after setting rgb.
 * opts.crisp: hard pixel edges; opts.edgeOp: blend for the edge band.
 */
function reveal(ctx, A, B, W, H, f, fw, fh, th, soft, edge, opts = {}) {
  const [mc, mg] = fresh('rvM', fw, fh);
  const mi = imageData(mg, 'rvM', fw, fh);
  const md = mi.data;
  let ec = null, eg = null, ei = null;
  if (edge) {
    [ec, eg] = fresh('rvE', fw, fh);
    ei = imageData(eg, 'rvE', fw, fh);
  }
  const ed = ei && ei.data;
  for (let i = 0, j = 0; i < fw * fh; i++, j += 4) {
    const d = f[i] - th;
    const m = soft > 0 ? 1 - smooth(-soft, soft, d) : d < 0 ? 1 : 0;
    md[j] = md[j + 1] = md[j + 2] = 255;
    md[j + 3] = m * 255;
    if (ed) {
      const a = edge(d, EDGE);
      ed[j] = EDGE[0];
      ed[j + 1] = EDGE[1];
      ed[j + 2] = EDGE[2];
      ed[j + 3] = clamp01(a) * 255;
    }
  }
  mg.putImageData(mi, 0, 0);
  if (eg) eg.putImageData(ei, 0, 0);
  const smoothUp = !opts.crisp;
  if (B) {
    if (A) ctx.drawImage(A, 0, 0, W, H);
    const [lc, lg] = fresh('rvL', W, H);
    lg.drawImage(B, 0, 0, W, H);
    lg.globalCompositeOperation = 'destination-in';
    lg.imageSmoothingEnabled = smoothUp;
    lg.drawImage(mc, 0, 0, W, H);
    ctx.drawImage(lc, 0, 0, W, H);
  } else if (A) {
    // nothing comes in: A is taken away where the field has passed
    const [lc, lg] = fresh('rvL', W, H);
    lg.drawImage(A, 0, 0, W, H);
    lg.globalCompositeOperation = 'destination-out';
    lg.imageSmoothingEnabled = smoothUp;
    lg.drawImage(mc, 0, 0, W, H);
    ctx.drawImage(lc, 0, 0, W, H);
  }
  if (ec) {
    ctx.save();
    ctx.globalCompositeOperation = opts.edgeOp || 'source-over';
    ctx.imageSmoothingEnabled = smoothUp;
    ctx.drawImage(ec, 0, 0, W, H);
    ctx.restore();
  }
}

/** `img` kept only where `mask` is opaque (or only where it isn't, with invert). */
function maskedLayer(key, img, mask, invert, W, H) {
  const [c, g] = fresh(key, W, H);
  g.drawImage(img, 0, 0, W, H);
  g.globalCompositeOperation = invert ? 'destination-out' : 'destination-in';
  g.drawImage(mask, 0, 0, W, H);
  return c;
}

/** White edges on black: the shot minus itself nudged by a pixel (a cheap edge detector). */
function edgeLayer(key, img, W, H) {
  const [c, g] = fresh(key, W, H);
  const d = Math.max(1, Math.round(H / 540));
  g.filter = 'grayscale(1)';
  g.drawImage(img, 0, 0, W, H);
  g.globalCompositeOperation = 'difference';
  g.drawImage(img, d, d, W, H);
  return c;
}

/** `img` as chunky pixels, `n` blocks along its long side. */
function pixelated(key, img, n, W, H) {
  const [sw, sh] = fieldDims(W, H, n);
  const [sc, sg] = fresh(`${key}s`, sw, sh);
  sg.drawImage(img, 0, 0, sw, sh);
  const [c, g] = fresh(key, W, H);
  g.imageSmoothingEnabled = false;
  g.drawImage(sc, 0, 0, W, H);
  return c;
}

function rrPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Sutherland-Hodgman: the part of polygon `pts` where fn(point) >= 0. */
function clipPoly(pts, fn) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const fa = fn(a), fb = fn(b);
    if (fa >= 0) out.push(a);
    if (fa >= 0 !== fb >= 0) {
      const t = fa / (fa - fb);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/** Jittered triangle mesh over the unit square (glass shards), cached per grid size. */
const meshes = {};
function shardMesh(cols, rows) {
  const key = `${cols}x${rows}`;
  if (meshes[key]) return meshes[key];
  const pt = (i, j) => {
    const inner = i > 0 && i < cols && j > 0 && j < rows;
    return [(i + (inner ? (hash2(i, j) - 0.5) * 0.8 : 0)) / cols, (j + (inner ? (hash2(j + 40, i) - 0.5) * 0.8 : 0)) / rows];
  };
  const tris = [];
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1);
      const pair = hash2(i * 3 + 1, j * 7 + 2) > 0.5 ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]];
      for (const t of pair) {
        const n = tris.length;
        tris.push({ pts: t, cx: (t[0][0] + t[1][0] + t[2][0]) / 3, cy: (t[0][1] + t[1][1] + t[2][1]) / 3, r: hash(n * 3.3 + 1), r2: hash(n * 7.7 + 2) });
      }
    }
  }
  return (meshes[key] = tris);
}

const GLYPHS = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホ0123456789ZXCVBNM<>*+';
const ASCII_RAMP = ' .:-=+*#%@';

/** Every type this module draws. */
export const PACK2_TRANSITIONS = new Set([
  'lumaReveal', 'shadowReveal', 'depthPop', 'colorPop', 'thermalScan', 'hologram', 'edgeSketch', 'neonEdges',
  'paperTear', 'pageCurl', 'origamiFold', 'crumple', 'comicHalftone', 'newsSpin',
  'glassShatter', 'impactBurst', 'puzzle', 'disintegrate', 'tileFlip', 'blocksFall',
  'inkBloom', 'watercolor', 'paintDrip', 'splatter', 'smokeDissolve', 'twirl', 'meltDown',
  'burnAway', 'floodRise', 'lightning', 'frostFreeze', 'cloudPass', 'bubbles', 'eclipse',
  'pixelDissolve', 'pixelSort', 'matrixRain', 'asciiArt', 'crtRoll', 'tvStatic',
  'hexReveal', 'spiralWipe', 'fanReveal', 'checkerboard', 'zigzag', 'targetRings',
  'appSwitch', 'glassCard', 'splitScreen', 'pipExpand',
]);
export const isPack2Transition = (type) => PACK2_TRANSITIONS.has(type);

/** Combine A (outgoing) and B (incoming) at progress p. o: { I: intensity, color }. Either side may be null. */
export function drawPack2Transition(ctx, type, A, B, p, W, H, o) {
  p = clamp01(p);
  const I = o.I;
  const col = o.color;
  const e = easeInOut(p);
  const pk = peak(p);
  const amt = pk * I;
  const src = p < 0.5 ? A : B;
  const cx = W / 2, cy = H / 2;
  const maxDim = Math.max(W, H);
  const [fw, fh] = fieldDims(W, H);

  const draw = (img, alpha = 1, x = 0, y = 0, scale = 1, rot = 0) => {
    if (!img || alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha *= Math.min(1, alpha);
    ctx.translate(cx + x, cy + y);
    if (rot) ctx.rotate(rot);
    if (scale !== 1) ctx.scale(scale, scale);
    ctx.drawImage(img, -W / 2, -H / 2, W, H);
    ctx.restore();
  };
  /** Rotated / scaled, with mirrored copies filling any gaps at the corners. */
  const drawFill = (img, alpha, rot, scale = 1) => {
    if (!img || alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha *= Math.min(1, alpha);
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.scale(scale, scale);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        ctx.save();
        ctx.translate(i * W, j * H);
        ctx.scale(i ? -1 : 1, j ? -1 : 1);
        ctx.drawImage(img, -W / 2, -H / 2, W, H);
        ctx.restore();
      }
    }
    ctx.restore();
  };
  const tint = (color, alpha, op = 'source-over') => {
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalCompositeOperation = op;
    ctx.globalAlpha *= clamp01(alpha);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  };
  const clip = (path, fn) => {
    ctx.save();
    ctx.beginPath();
    path();
    ctx.clip();
    fn();
    ctx.restore();
  };
  const clipRect = (x, y, w, h, fn) => clip(() => ctx.rect(x, y, w, h), fn);
  const scanlines = (alpha) => {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.fillStyle = `rgba(0,0,0,${alpha})`;
    const step = Math.max(2, H / 180);
    for (let y = 0; y < H; y += step) ctx.fillRect(0, y, W, step / 2);
    ctx.restore();
  };
  /** Source-rect scale for drawing part of an image (layers are usually W x H already). */
  const kx = (img) => (img.width || W) / W;
  const ky = (img) => (img.height || H) / H;

  switch (type) {
    // ---- AI vision: the picture's own content steers the transition ------------------------------
    case 'lumaReveal':
    case 'shadowReveal': {
      // B's brightest (or darkest) areas arrive first, as if the AI paints in the light / the shadows
      const light = type === 'lumaReveal';
      const l = luma(B || A, fw, fh, 'lum');
      const n = field('clouds', fw, fh, (u, v, a) => fbm(u * a * 4, v * 4, 4));
      const f = buf('lumMix', fw * fh);
      for (let i = 0; i < f.length; i++) {
        const v = l ? l[i] : n[i];
        f[i] = (light ? 1 - v : v) * 0.78 + n[i] * 0.22;
      }
      const [r, g, b] = hexRgb(col || '#ffffff');
      const glow = 0.75 * Math.min(1, pk * 3) * Math.min(1.5, I);
      reveal(ctx, A, B, W, H, f, fw, fh, lerp(-0.12, 1.12, e), 0.07, (d, c) => {
        c[0] = r; c[1] = g; c[2] = b;
        return Math.exp(-(((d - 0.03) / 0.05) ** 2)) * glow;
      }, { edgeOp: 'screen' });
      break;
    }
    case 'depthPop': {
      // a depth guess from brightness: A's background falls away first, its foreground lifts towards the camera
      draw(B, 1, 0, 0, 1.12 - 0.12 * e);
      if (!A) break;
      const l = luma(A, fw, fh, 'lum');
      const [mc, mg] = fresh('dpM', fw, fh);
      const mi = imageData(mg, 'dpM', fw, fh);
      const md = mi.data;
      for (let y = 0, i = 0; y < fh; y++) {
        for (let x = 0; x < fw; x++, i++) {
          const fg = l ? smooth(0.42, 0.62, l[i]) : 1 - smooth(0.25, 0.45, Math.hypot(x / fw - 0.5, y / fh - 0.5));
          md[i * 4] = md[i * 4 + 1] = md[i * 4 + 2] = 255;
          md[i * 4 + 3] = fg * 255;
        }
      }
      mg.putImageData(mi, 0, 0);
      const lift = smooth(0.08, 0.85, p);
      draw(maskedLayer('dpBg', A, mc, true, W, H), 1 - smooth(0.05, 0.45, p), 0, 0, 1 + 0.04 * e);
      ctx.save();
      if (amt > 0.05) ctx.filter = `blur(${amt * 3 * (H / 1080)}px)`;
      draw(maskedLayer('dpFg', A, mc, false, W, H), 1 - smooth(0.4, 0.88, p), 0, -H * 0.03 * lift, 1 + 0.45 * I * lift);
      ctx.restore();
      break;
    }
    case 'colorPop': {
      // the colour drains away, the shots swap in black and white, then B's colour floods back from the centre
      const gray = smooth(0, 0.35, p), mix = smooth(0.3, 0.62, p), back = smooth(0.55, 1, p);
      if (mix < 1) {
        ctx.save();
        ctx.filter = `grayscale(${gray}) contrast(${1 + 0.25 * gray})`;
        draw(A);
        ctx.restore();
      }
      if (mix > 0) {
        ctx.save();
        ctx.filter = 'grayscale(1) contrast(1.25)';
        draw(B, mix);
        ctx.restore();
      }
      if (back > 0) clip(() => ctx.arc(cx, cy, Math.max(0.01, Math.hypot(W, H) * 0.5 * back), 0, Math.PI * 2), () => draw(B));
      break;
    }
    case 'thermalScan': {
      // a scanner line sweeps down; just behind it B shows in false-colour heat, then settles to normal
      const ys = H * lerp(-0.05, 1.42, e);
      const band = H * 0.4;
      const heat = 'grayscale(1) contrast(1.6) sepia(1) saturate(9) hue-rotate(-35deg) brightness(1.05)';
      draw(A);
      clipRect(0, 0, W, Math.max(0, ys - band), () => draw(B));
      const n = 8;
      for (let i = 0; i < n; i++) {
        const y0 = ys - band + (band * i) / n;
        if (y0 > H || y0 + band / n < 0) continue;
        clipRect(0, y0, W, band / n + 1, () => {
          draw(B);
          ctx.save();
          ctx.filter = heat;
          draw(B, ((i + 1) / n) * Math.min(1, I));
          ctx.restore();
        });
      }
      if (ys > -H * 0.02 && ys < H * 1.02) {
        const [r, g, b] = hexRgb(col || '#ff5a1f');
        const gr = ctx.createLinearGradient(0, ys - H * 0.03, 0, ys + H * 0.01);
        gr.addColorStop(0, `rgba(${r},${g},${b},0)`);
        gr.addColorStop(0.75, `rgba(${r},${g},${b},0.85)`);
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = gr;
        ctx.fillRect(0, ys - H * 0.03, W, H * 0.04);
        ctx.restore();
      }
      break;
    }
    case 'hologram': {
      // B beams in as a flickering hologram with scanlines and glitchy rows, then turns solid
      const f = Math.floor(p * 40);
      draw(A, 1 - smooth(0.1, 0.5, p));
      draw(B, smooth(0.65, 1, p));
      const ha = smooth(0.15, 0.45, p) * (1 - smooth(0.7, 1, p)) * (0.7 + 0.3 * hash(f * 3.7));
      if (B && ha > 0.01) {
        const [hc, hg] = fresh('holo', W, H);
        hg.filter = 'grayscale(1) contrast(1.3) brightness(1.25)';
        hg.drawImage(B, 0, 0, W, H);
        hg.filter = 'none';
        hg.globalCompositeOperation = 'multiply';
        hg.fillStyle = col || '#3df5ff';
        hg.fillRect(0, 0, W, H);
        hg.globalCompositeOperation = 'destination-in';
        hg.drawImage(B, 0, 0, W, H);
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const rows = 12;
        for (let i = 0; i < rows; i++) {
          const off = hash(i * 7 + f) > 0.8 ? (hash(i + f * 5) - 0.5) * W * 0.06 * I : 0;
          clipRect(0, (i * H) / rows, W, H / rows + 1, () => draw(hc, ha, off));
        }
        ctx.restore();
      }
      scanlines(0.3 * Math.min(1, pk * 2));
      break;
    }
    case 'edgeSketch': {
      // A turns into a pencil sketch, the sketch redraws itself as B, then B is coloured back in
      const sketch = (img, key, alpha) => {
        if (!img || alpha <= 0) return;
        const c = edgeLayer(key, img, W, H);
        ctx.save();
        ctx.filter = `invert(1) contrast(${3 + 2 * Math.min(1.5, I)}) grayscale(1)`;
        draw(c, alpha);
        ctx.restore();
      };
      let paper;
      if (p < 0.35) {
        draw(A);
        paper = smooth(0, 0.3, p);
        sketch(A, 'skA', paper);
      } else if (p < 0.65) {
        paper = 1;
        sketch(A, 'skA', 1);
        sketch(B, 'skB', smooth(0.35, 0.65, p));
      } else {
        paper = 1 - smooth(0.7, 1, p);
        sketch(B, 'skB', 1);
        draw(B, smooth(0.7, 1, p));
      }
      tint('#f3ead8', 0.6 * paper, 'multiply');
      break;
    }
    case 'neonEdges': {
      // the shot goes dark until only glowing neon outlines are left; the outlines become B
      const color = col || '#29f0ff';
      const dark = p < 0.5 ? smooth(0, 0.4, p) : 1 - smooth(0.6, 1, p);
      draw(src);
      tint('#000', dark * 0.92);
      if (src && dark > 0.01) {
        const ed = edgeLayer('neonE', src, W, H);
        const [nc, ng] = fresh('neon', W, H);
        ng.filter = 'contrast(6) brightness(1.8)';
        ng.drawImage(ed, 0, 0, W, H);
        ng.filter = 'none';
        ng.globalCompositeOperation = 'multiply';
        ng.fillStyle = color;
        ng.fillRect(0, 0, W, H);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        draw(nc, dark);
        ctx.filter = `blur(${6 * (H / 1080)}px)`;
        draw(nc, dark * 0.8 * Math.min(1.5, I));
        ctx.restore();
      }
      tint(color, bump(p, 0.5, 0.03) * 0.5, 'screen');
      break;
    }

    // ---- paper & print ---------------------------------------------------------------------------
    case 'paperTear': {
      // A rips down the middle; the halves peel away with torn white paper edges
      draw(B, 1, 0, 0, 1.08 - 0.08 * e);
      tint('#000', 0.35 * (1 - e));
      if (!A) break;
      const n = 28;
      const pts = [];
      for (let i = 0; i <= n; i++) pts.push([W * 0.5 + (hash(i * 3.1 + 7) - 0.5) * W * 0.07 + Math.sin(i * 0.9) * W * 0.015, -H * 0.05 + (H * 1.1 * i) / n]);
      const fiber = Math.max(2, H * 0.018) * smooth(0, 0.12, p);
      for (const side of [-1, 1]) {
        const px = side < 0 ? 0 : W;
        ctx.save();
        ctx.translate(side * W * 0.72 * e, 0);
        ctx.translate(px, H);
        ctx.rotate(side * 0.14 * e * Math.min(1.5, I));
        ctx.translate(-px, -H);
        ctx.beginPath();
        const ex = side < 0 ? -W * 0.3 : W * 1.3;
        ctx.moveTo(ex, -H * 0.1);
        for (const [x, y] of pts) ctx.lineTo(x, y);
        ctx.lineTo(ex, H * 1.1);
        ctx.closePath();
        ctx.shadowColor = `rgba(0,0,0,${0.45 * smooth(0, 0.1, p)})`;
        ctx.shadowBlur = H * 0.03;
        ctx.fillStyle = '#f4f1ea';
        ctx.fill();
        ctx.shadowColor = 'transparent';
        if (fiber > 0.5) {
          ctx.lineWidth = fiber;
          ctx.strokeStyle = '#f4f1ea';
          ctx.stroke();
        }
        ctx.clip();
        ctx.drawImage(A, 0, 0, W, H);
        ctx.restore();
      }
      break;
    }
    case 'pageCurl': {
      // A peels off from the bottom-right corner like a page, showing the back of the paper
      draw(B);
      if (!A) break;
      const ul = Math.hypot(W, H * 0.8);
      const ux = -W / ul, uy = (-H * 0.8) / ul;
      const dmax = -W * ux - H * uy;
      const d = e * dmax * 1.05;
      const s = ([x, y]) => (x - W) * ux + (y - H) * uy - d; // < 0: already peeled
      const rect = [[0, 0], [W, 0], [W, H], [0, H]];
      const keep = clipPoly(rect, s);
      const gone = clipPoly(rect, (q) => -s(q));
      const poly = (pts) => {
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
      };
      if (keep.length > 2) {
        ctx.save();
        poly(keep);
        ctx.clip();
        ctx.drawImage(A, 0, 0, W, H);
        ctx.restore();
      }
      if (gone.length > 2 && d > 0.5) {
        const refl = gone.map((q) => {
          const v = s(q);
          return [q[0] - 2 * v * ux, q[1] - 2 * v * uy];
        });
        const fx = W + ux * d, fy = H + uy * d;
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = H * 0.04;
        poly(refl);
        const gr = ctx.createLinearGradient(fx, fy, fx + ux * d, fy + uy * d);
        gr.addColorStop(0, '#c9c9c9');
        gr.addColorStop(0.25, '#f7f7f7');
        gr.addColorStop(1, '#e2e2e2');
        ctx.fillStyle = gr;
        ctx.fill();
        ctx.restore();
        // the print showing faintly through the back of the page
        ctx.save();
        poly(refl);
        ctx.clip();
        ctx.globalAlpha *= 0.12;
        const t = 2 * (ux * W + uy * H + d);
        ctx.transform(1 - 2 * ux * ux, -2 * ux * uy, -2 * ux * uy, 1 - 2 * uy * uy, t * ux, t * uy);
        ctx.drawImage(A, 0, 0, W, H);
        ctx.restore();
      }
      break;
    }
    case 'origamiFold': {
      // A folds in half like paper (top over bottom), then the folded half tips away
      draw(B);
      if (!A) break;
      const m = H / 2;
      if (p < 0.6) {
        const th = easeInOut(p / 0.6) * Math.PI;
        const c = Math.cos(th);
        clipRect(0, m, W, H - m, () => draw(A));
        if (c > 0) {
          ctx.save();
          ctx.translate(0, m);
          ctx.scale(1, Math.max(0.001, c));
          ctx.translate(0, -m);
          clipRect(0, 0, W, m, () => draw(A));
          ctx.restore();
          ctx.fillStyle = `rgba(0,0,0,${0.5 * Math.sin(th)})`;
          ctx.fillRect(0, m - m * c, W, m * c);
        } else {
          const h = m * -c;
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.4)';
          ctx.shadowBlur = H * 0.03;
          const gr = ctx.createLinearGradient(0, m, 0, m + Math.max(1, h));
          gr.addColorStop(0, '#d8d4cc');
          gr.addColorStop(1, '#f3f0e8');
          ctx.fillStyle = gr;
          ctx.fillRect(0, m, W, h);
          ctx.restore();
        }
      } else {
        const ph = easeInOut((p - 0.6) / 0.4) * (Math.PI / 2);
        const h = (H - m) * Math.cos(ph);
        if (h > 0.5) {
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.4)';
          ctx.shadowBlur = H * 0.03;
          const shade = Math.round(243 - 90 * Math.sin(ph));
          ctx.fillStyle = `rgb(${shade},${shade - 3},${shade - 11})`;
          ctx.fillRect(0, m, W, h);
          ctx.restore();
        }
      }
      break;
    }
    case 'crumple': {
      // A is scrunched into a paper ball and tossed away, B underneath
      draw(B, 1, 0, 0, 1.06 - 0.06 * e);
      if (!A) break;
      const k = easeInOut(clamp01(p / 0.6));
      const t = easeIn(clamp01((p - 0.55) / 0.45));
      if (t >= 1) break;
      const sc = (1 - 0.72 * k) * (1 - 0.7 * t);
      const hw = W / 2, hh = H / 2, R = Math.min(hw, hh);
      ctx.save();
      ctx.translate(cx + W * 0.9 * t, cy - H * 0.8 * t + H * 0.4 * t * t);
      ctx.rotate((0.4 * k + 2.5 * t) * I);
      ctx.scale(sc, sc);
      const n = 32;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const c = Math.cos(a), s = Math.sin(a);
        const r = 1 / Math.max(Math.abs(c) / hw, Math.abs(s) / hh);
        const rr = lerp(r, R * (1 + (hash(i * 5.3) - 0.5) * 0.3), k);
        i ? ctx.lineTo(c * rr, s * rr) : ctx.moveTo(c * rr, s * rr);
      }
      ctx.closePath();
      ctx.shadowColor = `rgba(0,0,0,${0.5 * k})`;
      ctx.shadowBlur = H * 0.04;
      ctx.fillStyle = '#ddd';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.clip();
      ctx.drawImage(A, -hw, -hh, W, H);
      // creases: a jittered triangle mesh shaded light and dark
      if (k > 0.01) {
        const g = 5;
        const P = (i, j) => [-hw + (W * i) / g + (hash2(i, j) - 0.5) * (W / g) * 0.9 * k, -hh + (H * j) / g + (hash2(j + 9, i) - 0.5) * (H / g) * 0.9 * k];
        for (let i = 0; i < g; i++) {
          for (let j = 0; j < g; j++) {
            const q = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)];
            for (const [a, b, c, idx] of [[q[0], q[1], q[2], 0], [q[0], q[2], q[3], 1]]) {
              const hv = hash(i * 31 + j * 7 + idx * 3);
              ctx.beginPath();
              ctx.moveTo(a[0], a[1]);
              ctx.lineTo(b[0], b[1]);
              ctx.lineTo(c[0], c[1]);
              ctx.closePath();
              ctx.fillStyle = hv > 0.5 ? `rgba(255,255,255,${0.3 * k * hv})` : `rgba(0,0,0,${0.45 * k * (1 - hv)})`;
              ctx.fill();
              ctx.strokeStyle = `rgba(0,0,0,${0.18 * k})`;
              ctx.lineWidth = Math.max(1, H / 500) / Math.max(0.2, sc);
              ctx.stroke();
            }
          }
        }
      }
      ctx.restore();
      break;
    }
    case 'comicHalftone': {
      // the shot turns into a comic-book halftone print (dots sized by darkness) and back out as B
      draw(src);
      const ha = clamp01(pk * 2.2 - 0.1);
      if (!src || ha <= 0.01) break;
      const [gw, gh] = fieldDims(W, H, Math.round(lerp(64, 26, clamp01(pk * 1.3))));
      const d = pixels(src, gw, gh, 'htPx');
      if (!d) break;
      const cw = W / gw, ch = H / gh, rmax = Math.max(cw, ch) * 0.62;
      const [lc, lg] = fresh('htL', W, H);
      lg.fillStyle = '#fbf6e9';
      lg.fillRect(0, 0, W, H);
      lg.fillStyle = col || '#151515';
      lg.beginPath();
      for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
          const j = (y * gw + x) * 4;
          const l = (0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]) / 255;
          const r = rmax * Math.sqrt(1 - l);
          if (r < 0.4) continue;
          const px = (x + 0.5) * cw, py = (y + 0.5) * ch;
          lg.moveTo(px + r, py);
          lg.arc(px, py, r, 0, Math.PI * 2);
        }
      }
      lg.fill();
      // print colour: the shot multiplied over the paper
      lg.globalCompositeOperation = 'multiply';
      lg.globalAlpha = 0.65;
      lg.drawImage(src, 0, 0, W, H);
      draw(lc, ha);
      break;
    }
    case 'newsSpin': {
      // the classic spinning newspaper: B whirls in from a speck, sepia-toned, and lands
      draw(A, 1, 0, 0, 1 + 0.1 * e);
      tint('#000', 0.85 * smooth(0, 0.6, p));
      if (!B) break;
      const k = easeOut(p);
      const old = 1 - smooth(0.75, 1, p);
      ctx.save();
      ctx.filter = `sepia(${old}) contrast(${1 + 0.2 * old})`;
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = H * 0.03 * (1 - k);
      draw(B, 1, 0, 0, 0.02 + 0.98 * k, (1 - k) * Math.PI * 4 * Math.min(1.5, I));
      ctx.restore();
      break;
    }

    // ---- shatter & break -------------------------------------------------------------------------
    case 'glassShatter': {
      // A cracks like glass and its shards fall away under gravity
      draw(B, 1, 0, 0, 1.06 - 0.06 * e);
      if (!A) break;
      const land = W >= H;
      const list = shardMesh(land ? 7 : 5, land ? 5 : 8);
      const crack = smooth(0, 0.18, p);
      const fall = clamp01((p - 0.15) / 0.85);
      const lw = Math.max(1, H / 600);
      for (const s of list) {
        const dist = Math.hypot(s.cx - 0.5, (s.cy - 0.45) * (H / W));
        const t = clamp01((fall - dist * 0.5 - s.r * 0.15) / 0.55);
        if (t >= 1) continue;
        const pcx = s.cx * W, pcy = s.cy * H;
        ctx.save();
        ctx.globalAlpha *= 1 - smooth(0.75, 1, t);
        ctx.translate(pcx + (s.cx - 0.5) * W * 0.5 * t + (s.r - 0.5) * W * 0.1 * t, pcy + t * t * H * 1.4);
        ctx.rotate((s.r2 - 0.5) * 3 * t * I);
        ctx.translate(-pcx, -pcy);
        ctx.beginPath();
        s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * W, y * H) : ctx.moveTo(x * W, y * H)));
        ctx.closePath();
        ctx.save();
        ctx.clip();
        ctx.drawImage(A, 0, 0, W, H);
        ctx.restore();
        if (crack > 0.01) {
          ctx.strokeStyle = `rgba(255,255,255,${0.55 * crack})`;
          ctx.lineWidth = lw;
          ctx.stroke();
        }
        ctx.restore();
      }
      tint('#fff', bump(p, 0.12, 0.04) * 0.6 * Math.min(1, I), 'screen');
      break;
    }
    case 'impactBurst': {
      // cracks race out from an impact, then A bursts into wedges that fly at the camera
      draw(B, 1, 0, 0, 1.25 - 0.25 * e);
      if (!A) break;
      const R = Math.hypot(W, H) / 2;
      const n = 14;
      const angs = [];
      for (let i = 0; i <= n; i++) angs.push((i / n) * Math.PI * 2 + (i < n ? (hash(i * 4.1) - 0.5) * 0.3 : 0));
      const rings = [0, 0.22, 0.5, 1.6];
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < 3; k++) {
          const t = easeIn(clamp01((p - 0.25 - k * 0.04 - hash(i * 7 + k) * 0.06) / 0.6));
          if (t >= 1) continue;
          const a0 = angs[i], a1 = angs[i + 1], am = (a0 + a1) / 2;
          const r0 = rings[k] * R, r1 = rings[k + 1] * R, rm = ((r0 + Math.min(r1, R)) / 2);
          const pcx = cx + Math.cos(am) * rm, pcy = cy + Math.sin(am) * rm;
          const fly = t * R * (0.6 + k * 0.4) * I;
          ctx.save();
          ctx.globalAlpha *= 1 - t;
          ctx.translate(pcx + Math.cos(am) * fly, pcy + Math.sin(am) * fly);
          ctx.rotate((hash(i * 3 + k * 11) - 0.5) * t * 1.5);
          ctx.scale(1 + t * 0.8, 1 + t * 0.8);
          ctx.translate(-pcx, -pcy);
          ctx.beginPath();
          ctx.arc(cx, cy, r1, a0, a1);
          if (r0 > 0) ctx.arc(cx, cy, r0, a1, a0, true);
          else ctx.lineTo(cx, cy);
          ctx.closePath();
          ctx.clip();
          ctx.drawImage(A, 0, 0, W, H);
          ctx.restore();
        }
      }
      const cr = smooth(0, 0.25, p) * (1 - smooth(0.3, 0.45, p));
      if (cr > 0.01) {
        const len = R * 1.6 * smooth(0, 0.25, p);
        ctx.save();
        ctx.strokeStyle = `rgba(255,255,255,${0.8 * cr})`;
        ctx.lineWidth = Math.max(1, H / 450);
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(angs[i]) * len, cy + Math.sin(angs[i]) * len);
        }
        for (const rk of [0.22, 0.5]) {
          if (len > rk * R) {
            ctx.moveTo(cx + rk * R, cy);
            ctx.arc(cx, cy, rk * R, 0, Math.PI * 2);
          }
        }
        ctx.stroke();
        ctx.restore();
      }
      tint('#fff', bump(p, 0.27, 0.03) * 0.7 * Math.min(1, I), 'screen');
      break;
    }
    case 'puzzle': {
      // B is assembled from jigsaw pieces that fly in from every side
      if (!B) { draw(A, 1 - e); break; }
      draw(A);
      tint('#000', 0.3 * e);
      const cols = W >= H ? 5 : 4;
      const rows = Math.max(3, Math.round((cols * H) / W));
      const cw = W / cols, ch = H / rows, r = Math.min(cw, ch) * 0.17;
      const V = (i, j) => (hash(i * 7.1 + j * 13.3 + 1) > 0.5 ? 1 : -1); // right edge of column i bulges right?
      const Hs = (i, j) => (hash(i * 3.7 + j * 5.9 + 2) > 0.5 ? 1 : -1); // bottom edge of row j bulges down?
      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
          const t = easeOut(clamp01((p - hash(i * 17 + j * 31) * 0.45) / 0.5));
          if (t <= 0) continue;
          const x0 = i * cw, y0 = j * ch, x1 = x0 + cw, y1 = y0 + ch, xm = x0 + cw / 2, ym = y0 + ch / 2;
          const ang = hash(i * 5 + j * 9 + 3) * Math.PI * 2;
          const dist = maxDim * 1.2 * (1 - t);
          ctx.save();
          ctx.translate(xm + Math.cos(ang) * dist, ym + Math.sin(ang) * dist);
          ctx.rotate((hash(i * 11 + j * 2) - 0.5) * 1.6 * (1 - t) * I);
          ctx.translate(-xm, -ym);
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          if (j > 0) { ctx.lineTo(xm - r, y0); ctx.arc(xm, y0, r, Math.PI, 0, Hs(i, j - 1) !== -1); }
          ctx.lineTo(x1, y0);
          if (i < cols - 1) { ctx.lineTo(x1, ym - r); ctx.arc(x1, ym, r, -Math.PI / 2, Math.PI / 2, V(i, j) !== 1); }
          ctx.lineTo(x1, y1);
          if (j < rows - 1) { ctx.lineTo(xm + r, y1); ctx.arc(xm, y1, r, 0, Math.PI, Hs(i, j) !== 1); }
          ctx.lineTo(x0, y1);
          if (i > 0) { ctx.lineTo(x0, ym + r); ctx.arc(x0, ym, r, Math.PI / 2, -Math.PI / 2, V(i - 1, j) !== -1); }
          ctx.closePath();
          ctx.save();
          ctx.clip();
          ctx.drawImage(B, 0, 0, W, H);
          ctx.restore();
          if (t < 1) {
            ctx.strokeStyle = `rgba(0,0,0,${0.35 * (1 - t)})`;
            ctx.lineWidth = Math.max(1, H / 400);
            ctx.stroke();
          }
          ctx.restore();
        }
      }
      draw(B, smooth(0.93, 1, p));
      break;
    }
    case 'disintegrate': {
      // A crumbles into dust that blows away to the right, uncovering B
      const f = field('dust', fw, fh, (u, v, a) => u * 0.7 + fbm(u * a * 5, v * 5, 4) * 0.3);
      const th = lerp(-0.1, 1.15, e);
      reveal(ctx, A, B, W, H, f, fw, fh, th, 0.03, null);
      const [gw, gh] = fieldDims(W, H, 56);
      const d = pixels(A, gw, gh, 'dsPx');
      if (!d) break;
      const cw = W / gw, ch = H / gh;
      ctx.save();
      for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
          const fv = f[Math.min(fh - 1, Math.floor(((y + 0.5) / gh) * fh)) * fw + Math.min(fw - 1, Math.floor(((x + 0.5) / gw) * fw))];
          const age = (th - fv) / 0.3;
          if (age <= 0 || age >= 1) continue;
          const h1 = hash2(x, y);
          const j = (y * gw + x) * 4;
          const sz = cw * 0.9 * (1 - age);
          ctx.fillStyle = `rgba(${d[j]},${d[j + 1]},${d[j + 2]},${1 - age})`;
          ctx.fillRect(
            (x + 0.5) * cw + age * W * 0.3 * I + Math.sin(h1 * 6 + age * 8) * cw,
            (y + 0.5) * ch - age * H * 0.18 * (0.5 + h1),
            sz,
            sz,
          );
        }
      }
      ctx.restore();
      break;
    }
    case 'tileFlip': {
      // a wave of tiles flips over in 3D, each with A on the front and B on the back
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      const cols = W >= H ? 8 : 5;
      const rows = Math.max(3, Math.round((cols * H) / W));
      const tw = W / cols, th = H / rows;
      const span = cols + rows - 2 || 1;
      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
          const ang = easeInOut(clamp01((p - ((i + j) / span) * 0.5) / 0.5)) * Math.PI;
          const img = ang < Math.PI / 2 ? A : B;
          if (!img) continue;
          const tcx = i * tw + tw / 2, tcy = j * th + th / 2;
          ctx.save();
          ctx.translate(tcx, tcy);
          ctx.scale(Math.max(0.001, Math.abs(Math.cos(ang))), 1);
          ctx.translate(-tcx, -tcy);
          ctx.beginPath();
          ctx.rect(i * tw, j * th, tw + 0.5, th + 0.5);
          ctx.clip();
          ctx.drawImage(img, 0, 0, W, H);
          ctx.fillStyle = `rgba(0,0,0,${0.5 * Math.sin(ang)})`;
          ctx.fillRect(i * tw, j * th, tw + 0.5, th + 0.5);
          ctx.restore();
        }
      }
      break;
    }
    case 'blocksFall': {
      // A breaks into blocks that drop out of frame, bottom rows first
      draw(B);
      tint('#000', 0.35 * (1 - e));
      if (!A) break;
      const cols = W >= H ? 8 : 5;
      const rows = Math.max(3, Math.round((cols * H) / W));
      const tw = W / cols, th = H / rows;
      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
          const t = clamp01((p - ((rows - 1 - j) / rows) * 0.35 - hash(i * 5 + j * 11) * 0.2) / 0.45);
          if (t >= 1) continue;
          const tcx = i * tw + tw / 2, tcy = j * th + th / 2;
          ctx.save();
          ctx.translate(tcx + (hash(i + j * 3) - 0.5) * tw * t, tcy + t * t * H * 1.3);
          ctx.rotate((hash(i * 9 + j) - 0.5) * t * 1.2 * I);
          ctx.translate(-tcx, -tcy);
          ctx.beginPath();
          ctx.rect(i * tw, j * th, tw + 0.5, th + 0.5);
          ctx.clip();
          ctx.drawImage(A, 0, 0, W, H);
          ctx.restore();
        }
      }
      break;
    }

    // ---- ink & paint -----------------------------------------------------------------------------
    case 'inkBloom': {
      // drops of ink bloom and spread across the frame, B inside, with a dark wet rim
      const f = field('ink', fw, fh, (u, v, a) => {
        let md = Infinity;
        for (let k = 0; k < 6; k++) {
          const sx = 0.12 + hash(k * 3.7 + 1) * 0.76, sy = 0.12 + hash(k * 5.3 + 2) * 0.76;
          md = Math.min(md, Math.hypot((u - sx) * a, v - sy) / (0.6 + hash(k * 9.1) * 0.8));
        }
        return md * 0.75 + fbm(u * a * 7, v * 7, 4) * 0.35;
      });
      const [r, g, b] = hexRgb(col || '#0b0b14');
      reveal(ctx, A, B, W, H, f, fw, fh, lerp(-0.02, 1.05, p * p * (3 - 2 * p)), 0.012, (d, c) => {
        c[0] = r; c[1] = g; c[2] = b;
        return d > 0 && d < 0.05 ? 0.9 * (1 - d / 0.05) : 0;
      });
      break;
    }
    case 'watercolor': {
      // B bleeds in like watercolour on paper, pigment pooling darker at the wet edge
      const f = field('wc', fw, fh, (u, v, a) => fbm(u * a * 2.5, v * 2.5, 5) * 0.75 + fbm(u * a * 9 + 5, v * 9, 3) * 0.25);
      const [r, g, b] = hexRgb(col || '#4a3426');
      reveal(ctx, A, B, W, H, f, fw, fh, lerp(-0.1, 1.1, e), 0.06, (d, c) => {
        c[0] = r; c[1] = g; c[2] = b;
        return d < 0 && d > -0.07 ? 0.4 * (1 - Math.abs(d + 0.035) / 0.035) * Math.min(1, pk * 4) : 0;
      }, { edgeOp: 'multiply' });
      break;
    }
    case 'paintDrip': {
      // B pours down from the top in thick paint drips
      if (!B) { draw(A, 1 - e); break; }
      draw(A);
      const n = 14, cw = W / n;
      clip(() => {
        const col_ = (x, w, hgt) => {
          if (hgt <= 0) return;
          const r = Math.min(w / 2, hgt / 2);
          ctx.rect(x, -1, w, hgt - r + 1);
          ctx.moveTo(x + w / 2 + r, hgt - r);
          ctx.arc(x + w / 2, hgt - r, r, 0, Math.PI * 2);
        };
        for (let i = 0; i < n; i++) col_(i * cw - cw * 0.03, cw * 1.06, H * 1.25 * Math.pow(e, 0.55 + hash(i * 3.3) * 0.9));
        for (let i = 0; i < 10; i++) col_(hash(i * 8.1 + 4) * W, cw * 0.35, H * 1.3 * Math.pow(e, 0.45 + hash(i * 2.2) * 0.5));
      }, () => draw(B));
      break;
    }
    case 'splatter': {
      // paint splats burst across the frame, each one a window onto B
      if (!B) { draw(A, 1 - e); break; }
      draw(A);
      const K = 7;
      clip(() => {
        for (let k = 0; k < K; k++) {
          const t = easeOut(clamp01((p - (k / K) * 0.55) / 0.22));
          if (t <= 0) continue;
          const sx = W * (0.1 + hash(k * 4.4) * 0.8), sy = H * (0.1 + hash(k * 6.6 + 1) * 0.8);
          const r = maxDim * (0.28 + 0.25 * hash(k * 2.7)) * t;
          const s1 = hash(k * 9.9) * 6, s2 = hash(k * 1.3) * 6;
          for (let i = 0; i <= 40; i++) {
            const th = (i / 40) * Math.PI * 2;
            const rr = r * (1 + 0.18 * Math.sin(th * 7 + s1) + 0.1 * Math.sin(th * 13 + s2));
            const x = sx + Math.cos(th) * rr, y = sy + Math.sin(th) * rr;
            i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
          ctx.closePath();
          for (let q = 0; q < 6; q++) {
            const a = hash(k * 13 + q) * Math.PI * 2, dd = r * (1.15 + hash(k + q * 5) * 0.35), dr = r * (0.06 + hash(q * 3 + k) * 0.07);
            ctx.moveTo(sx + Math.cos(a) * dd + dr, sy + Math.sin(a) * dd);
            ctx.arc(sx + Math.cos(a) * dd, sy + Math.sin(a) * dd, dr, 0, Math.PI * 2);
          }
        }
      }, () => draw(B));
      draw(B, smooth(0.88, 1, p));
      break;
    }
    case 'smokeDissolve': {
      // A dissolves into drifting smoke that clears on B
      const f = field('smoke', fw, fh, (u, v, a) => {
        const q = fbm(u * a * 3, v * 3, 4);
        return fbm(u * a * 3 + q * 2.5, v * 3 + q * 1.5, 5);
      });
      const glow = 0.55 * Math.min(1, pk * 3) * Math.min(1.5, I);
      const [r, g, b] = hexRgb(col || '#dcdce1');
      reveal(ctx, A, B, W, H, f, fw, fh, lerp(-0.12, 1.12, e), 0.07, (d, c) => {
        c[0] = r; c[1] = g; c[2] = b;
        return d > -0.02 && d < 0.12 ? glow * (1 - Math.abs(d - 0.05) / 0.07) : 0;
      }, { edgeOp: 'screen' });
      break;
    }
    case 'twirl': {
      // the frame twists like stirred paint (inner rings turn most), swaps, and unwinds as B
      const n = 12;
      const R = Math.hypot(W, H) / 2 * 1.02;
      const mix = smooth(0.35, 0.65, p);
      for (let i = 0; i < n; i++) {
        const r0 = (R * i) / n, r1 = (R * (i + 1)) / n;
        const ang = amt * Math.PI * 1.4 * Math.pow(1 - i / n, 1.5);
        const fill = r1 > Math.min(W, H) / 2;
        clip(() => {
          ctx.arc(cx, cy, r1 + 0.5, 0, Math.PI * 2);
          if (r0 > 0) ctx.arc(cx, cy, r0, 0, Math.PI * 2, true);
        }, () => {
          const one = (img, a) => (fill ? drawFill(img, a, ang) : draw(img, a, 0, 0, 1, ang));
          if (mix < 1) one(A, 1);
          if (mix > 0) one(B, mix);
        });
      }
      break;
    }
    case 'meltDown': {
      // A melts and slides down the screen in uneven streaks, B behind
      draw(B);
      if (!A) break;
      const n = 48, sw = W / n;
      const ax = kx(A), ay = ky(A);
      for (let i = 0; i < n; i++) {
        const t = clamp01((p - vnoise(i * 0.25, 3.3) * 0.35) / 0.62);
        const k = t * t;
        const y = k * H * 1.25;
        if (y >= H) continue;
        ctx.drawImage(A, i * sw * ax, 0, sw * ax, H * ay, i * sw, y, sw + 0.6, H * (1 + 0.5 * k));
      }
      break;
    }

    // ---- elements: fire, water, sky ----------------------------------------------------------------
    case 'burnAway': {
      // A burns away from the inside out: a glowing ember front with charred paper behind it
      const f = field('burn', fw, fh, (u, v, a) => fbm(u * a * 4, v * 4, 5));
      const [r, g, b] = hexRgb(col || '#ff7a1a');
      reveal(ctx, A, B, W, H, f, fw, fh, lerp(-0.08, 1.1, e), 0.008, (d, c) => {
        if (d <= 0) return 0;
        if (d < 0.008) { c[0] = 255; c[1] = 232; c[2] = 160; return 1; }
        if (d < 0.024) { c[0] = r; c[1] = g; c[2] = b; return 1; }
        c[0] = 20; c[1] = 8; c[2] = 0;
        return d < 0.075 ? 0.78 * (1 - (d - 0.024) / 0.051) : 0;
      });
      break;
    }
    case 'floodRise': {
      // water floods up from the bottom; B is under the rippling surface
      if (!B) { draw(A, 1 - e); break; }
      draw(A);
      const lvl = H * lerp(1.06, -0.08, e);
      const calm = 1 - smooth(0.7, 1, p);
      const wave = (x) => lvl + Math.sin((x / W) * 9 + p * 12) * H * 0.022 * Math.min(1.5, I) + Math.sin((x / W) * 23 - p * 7) * H * 0.008;
      const surf = () => {
        ctx.moveTo(0, H * 1.2);
        for (let x = 0; x <= W + 1; x += W / 48) ctx.lineTo(x, wave(x));
        ctx.lineTo(W, H * 1.2);
        ctx.closePath();
      };
      clip(surf, () => {
        const rows = 20, rh = H / rows;
        for (let i = 0; i < rows; i++) {
          if ((i + 1) * rh < lvl - H * 0.05) continue;
          clipRect(0, i * rh, W, rh + 1, () => draw(B, 1, Math.sin(i * 0.8 + p * 14) * W * 0.012 * calm, 0, 1 + 0.02 * calm));
        }
        tint(col || '#1f7ae0', 0.22 * calm);
      });
      ctx.save();
      ctx.beginPath();
      for (let x = 0; x <= W + 1; x += W / 48) x ? ctx.lineTo(x, wave(x)) : ctx.moveTo(x, wave(x));
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = Math.max(2, H * 0.008);
      ctx.stroke();
      ctx.restore();
      break;
    }
    case 'lightning': {
      // the sky darkens, a bolt strikes twice and the flash lands on B
      const [r, g, b] = hexRgb(col || '#cfe3ff');
      draw(src);
      tint('#050a1e', 0.65 * Math.min(1, pk * 1.6));
      if (p > 0.4 && p < 0.6) {
        const seed = p < 0.5 ? 1 : 2;
        const bolt = (x0, y0, x1, y1, segs, jit, s) => {
          ctx.moveTo(x0, y0);
          const pts = [];
          for (let i = 1; i <= segs; i++) {
            const t = i / segs;
            const x = lerp(x0, x1, t) + (i < segs ? (hash(s * 31 + i * 7.7) - 0.5) * jit : 0);
            const y = lerp(y0, y1, t);
            ctx.lineTo(x, y);
            pts.push([x, y]);
          }
          return pts;
        };
        const fl = 0.6 + 0.4 * hash(Math.floor(p * 80));
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.shadowColor = `rgb(${r},${g},${b})`;
        ctx.shadowBlur = H * 0.03;
        ctx.strokeStyle = `rgba(${r},${g},${b},${fl})`;
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(2, H * 0.008);
        ctx.beginPath();
        const main = bolt(W * (0.35 + 0.3 * hash(seed)), -H * 0.02, W * (0.4 + 0.3 * hash(seed + 5)), H * 1.02, 16, W * 0.07, seed);
        ctx.stroke();
        ctx.lineWidth = Math.max(1, H * 0.004);
        ctx.beginPath();
        for (let k = 0; k < 3; k++) {
          const [bx, by] = main[2 + Math.floor(hash(seed * 9 + k) * 9)];
          bolt(bx, by, bx + (hash(seed + k * 3) - 0.5) * W * 0.5, by + H * (0.15 + hash(k + seed * 2) * 0.2), 6, W * 0.04, seed * 10 + k);
        }
        ctx.stroke();
        ctx.restore();
      }
      tint('#ffffff', Math.min(1, Math.max(bump(p, 0.44, 0.018), bump(p, 0.5, 0.018) * 1.2, bump(p, 0.53, 0.018) * 0.6) * 0.9 * I), 'screen');
      break;
    }
    case 'frostFreeze': {
      // frost creeps in from the edges and freezes A over; it thaws on B
      const f = field('frost', fw, fh, (u, v, a) => Math.min(u, 1 - u, v, 1 - v) * 2 * 0.6 + fbm(u * a * 9, v * 9, 3) * 0.4);
      const tex = field('frostTex', fw, fh, (u, v, a) => fbm(u * a * 24, v * 24, 2));
      const cover = Math.min(1.1, pk * 1.25);
      ctx.save();
      if (pk > 0.02) ctx.filter = `blur(${pk * 6 * (H / 1080)}px) saturate(${1 - 0.5 * pk})`;
      draw(src);
      ctx.restore();
      if (cover > 0.01) {
        const [r, g, b] = hexRgb(col || '#e3f6ff');
        const [mc, mg] = fresh('frM', fw, fh);
        const mi = imageData(mg, 'frM', fw, fh);
        const md = mi.data;
        for (let i = 0, j = 0; i < f.length; i++, j += 4) {
          const t = tex[i];
          md[j] = lerp(r, 255, t * t);
          md[j + 1] = lerp(g, 255, t * t);
          md[j + 2] = lerp(b, 255, t * t);
          md[j + 3] = (1 - smooth(cover - 0.06, cover + 0.06, f[i])) * (0.55 + 0.45 * t) * 0.95 * 255;
        }
        mg.putImageData(mi, 0, 0);
        ctx.drawImage(mc, 0, 0, W, H);
      }
      break;
    }
    case 'cloudPass': {
      // we fly through a bank of clouds: they thicken to white, then part on B
      draw(src, 1, 0, 0, 1 + 0.12 * amt);
      const cover = pk * 1.15 * Math.min(1.3, I);
      if (cover < 0.01) break;
      const f = field('cloud', fw * 2, fh, (u, v, a) => fbm(u * a * 3, v * 3, 5));
      const off = Math.round(p * fw);
      const [mc, mg] = fresh('clM', fw, fh);
      const mi = imageData(mg, 'clM', fw, fh);
      const md = mi.data;
      const fade = Math.min(1, cover * 3);
      for (let y = 0, j = 0; y < fh; y++) {
        for (let x = 0; x < fw; x++, j += 4) {
          const v = f[y * fw * 2 + Math.min(fw * 2 - 1, x + off)];
          const shade = 255 - (1 - v) * 40;
          md[j] = shade;
          md[j + 1] = shade;
          md[j + 2] = Math.min(255, shade + 8);
          md[j + 3] = smooth(0.62 - cover * 0.62, 0.78 - cover * 0.62, v) * fade * 255;
        }
      }
      mg.putImageData(mi, 0, 0);
      ctx.drawImage(mc, 0, 0, W, H);
      break;
    }
    case 'bubbles': {
      // bubbles rise and swell; through each one you see B
      if (!B) { draw(A, 1 - e); break; }
      draw(A);
      const list = [];
      for (let k = 0; k < 24; k++) {
        const t = clamp01((p - hash(k * 5.7) * 0.45) / 0.55);
        if (t <= 0) continue;
        list.push([
          hash(k * 3.1) * W + Math.sin(t * 8 + k) * W * 0.02,
          H * (1.15 - t * (1 + 0.5 * hash(k * 2.3))),
          maxDim * (0.08 + 0.22 * hash(k * 9.1)) * (0.3 + t * 1.2),
        ]);
      }
      clip(() => list.forEach(([x, y, r]) => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); }), () => draw(B));
      const rim = 0.55 * (1 - smooth(0.8, 1, p));
      if (rim > 0.01) {
        ctx.save();
        ctx.lineWidth = Math.max(1.5, H * 0.004);
        ctx.strokeStyle = `rgba(255,255,255,${rim})`;
        ctx.beginPath();
        list.forEach(([x, y, r]) => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); });
        ctx.stroke();
        ctx.lineWidth = Math.max(2, H * 0.008);
        ctx.beginPath();
        list.forEach(([x, y, r]) => { ctx.moveTo(x + Math.cos(-2.4) * r * 0.7, y + Math.sin(-2.4) * r * 0.7); ctx.arc(x, y, r * 0.7, -2.4, -1.7); });
        ctx.stroke();
        ctx.restore();
      }
      draw(B, smooth(0.85, 1, p));
      break;
    }
    case 'eclipse': {
      // a dark moon crosses the frame; at totality the corona flares and the shot changes
      const r = Math.min(W, H) * 0.24;
      const mx = lerp(-r * 1.2, W + r * 1.2, e), my = H * 0.5;
      draw(src);
      tint('#000', 0.88 * Math.pow(pk, 1.4));
      const [cr, cg, cb] = hexRgb(col || '#fff4dc');
      const align = Math.pow(pk, 3) * Math.min(1.5, I);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(mx, my, r * 0.9, mx, my, r * 2.4);
      g.addColorStop(0, `rgba(${cr},${cg},${cb},${Math.min(1, 0.9 * align)})`);
      g.addColorStop(0.25, `rgba(${cr},${cg},${cb},${0.35 * align})`);
      g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      ctx.fillStyle = '#030303';
      ctx.beginPath();
      ctx.arc(mx, my, r, 0, Math.PI * 2);
      ctx.fill();
      tint('#fff', bump(p, 0.5, 0.025) * 0.7, 'screen');
      break;
    }

    // ---- screens & pixels ------------------------------------------------------------------------
    case 'pixelDissolve': {
      // an 8-bit dissolve: chunky pixels flip from A to B in random order
      const [gw, gh] = fieldDims(W, H, 40);
      const f = field('pix', gw, gh, (u, v) => hash2(u * 97.1, v * 61.3));
      const n = Math.round(lerp(240, 40, clamp01(amt)));
      const a = A && pk > 0.08 ? pixelated('pxA', A, n, W, H) : A;
      const b = B && pk > 0.08 ? pixelated('pxB', B, n, W, H) : B;
      reveal(ctx, a, b, W, H, f, gw, gh, p * 1.02, 0, null, { crisp: true });
      break;
    }
    case 'pixelSort': {
      // glitch-art pixel sorting: rows smear into long colour streaks, hiding the swap
      draw(A);
      draw(B, smooth(0.42, 0.58, p));
      if (!src || amt < 0.02) break;
      const rows = 90, rh = H / rows;
      const sx = kx(src), sy = ky(src);
      const f = Math.floor(p * 6);
      for (let r = 0; r < rows; r++) {
        if (hash(r * 7.3 + f * 13) > Math.min(1, amt) * 0.85) continue;
        const x0 = hash(r * 3.1 + 9) * W * 0.7;
        const len = (W - x0) * Math.min(1, amt * (0.5 + hash(r * 1.7)));
        const hh = rh * (1 + Math.floor(hash(r * 2.9) * 3));
        ctx.drawImage(src, x0 * sx, r * rh * sy, Math.max(1, 2 * sx), Math.max(1, hh * sy), x0, r * rh, len, hh);
      }
      break;
    }
    case 'matrixRain': {
      // falling green code rains over the frame and washes A into B
      draw(src);
      const cov = Math.min(1, pk * 1.5);
      tint('#000', 0.8 * cov);
      if (cov < 0.02) break;
      const [r, g, b] = hexRgb(col || '#36ff6a');
      const fs = Math.max(8, Math.round(H / 30));
      const ncol = Math.ceil(W / fs);
      const trail = 16;
      const span = H + trail * fs;
      const tf = Math.floor(p * 40);
      ctx.save();
      ctx.font = `${fs}px monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (let c = 0; c < ncol; c++) {
        const head = ((p * (0.8 + hash(c * 1.7) * 0.9) * 2 + hash(c * 4.3)) % 1) * span;
        for (let k = 0; k < trail; k++) {
          const y = head - k * fs;
          if (y < -fs || y > H) continue;
          const row = Math.floor(y / fs);
          const ch = GLYPHS[Math.floor(hash(c * 31 + row * 7 + (k === 0 ? tf : 0)) * GLYPHS.length)];
          ctx.fillStyle = k === 0 ? `rgba(220,255,230,${cov})` : `rgba(${r},${g},${b},${(1 - k / trail) * cov})`;
          ctx.fillText(ch, c * fs + fs / 2, y);
        }
      }
      ctx.restore();
      break;
    }
    case 'asciiArt': {
      // the shot is rendered as coloured ASCII characters at the peak, then resolves into B
      draw(src);
      const aa = clamp01(pk * 2.2 - 0.15);
      if (!src || aa <= 0.01) break;
      const cols = Math.max(16, Math.round(lerp(110, 50, clamp01(pk * 1.2)) * (W >= H ? 1 : 0.6)));
      const cw = W / cols;
      const fsz = cw / 0.6;
      const rows = Math.max(4, Math.ceil(H / fsz));
      const d = pixels(src, cols, rows, 'ascPx');
      if (!d) break;
      const [lc, lg] = fresh('ascL', W, H);
      lg.fillStyle = '#000';
      lg.fillRect(0, 0, W, H);
      lg.fillStyle = '#fff';
      lg.font = `bold ${fsz}px monospace`;
      lg.textBaseline = 'top';
      for (let y = 0; y < rows; y++) {
        let line = '';
        for (let x = 0; x < cols; x++) {
          const j = (y * cols + x) * 4;
          const l = (0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]) / 255;
          line += ASCII_RAMP[Math.min(ASCII_RAMP.length - 1, Math.floor(l * ASCII_RAMP.length))];
        }
        lg.fillText(line, 0, y * fsz, W);
      }
      lg.globalCompositeOperation = 'multiply';
      lg.filter = 'saturate(1.4) brightness(1.3)';
      lg.drawImage(src, 0, 0, W, H);
      draw(lc, aa);
      break;
    }
    case 'crtRoll': {
      // the old-TV vertical hold slips: A rolls up past a black bar and B rolls into place
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      const bar = H * 0.14;
      const yA = -e * (H + bar), yB = yA + H + bar;
      const jit = (hash(Math.floor(p * 30)) - 0.5) * W * 0.02 * amt;
      ctx.save();
      if (amt > 0.05) ctx.filter = `brightness(${1 + 0.25 * amt}) contrast(${1 + 0.2 * amt})`;
      const n = amt > 0.05 ? 3 : 1;
      for (let j = 0; j < n; j++) {
        draw(A, 1 / (j + 1), jit, yA + j * H * 0.012 * amt);
        draw(B, 1 / (j + 1), jit, yB + j * H * 0.012 * amt);
      }
      ctx.restore();
      scanlines(0.35 * Math.min(1, amt * 2));
      break;
    }
    case 'tvStatic': {
      // the signal drops into snowy static with a rolling bar, then locks onto B
      draw(src);
      const cov = clamp01(pk * 2.4 - 0.25) * Math.min(1, I);
      if (cov <= 0) break;
      const nw = W >= H ? 240 : 136;
      const nh = Math.max(4, Math.round((nw * H) / W));
      const [nc, ng] = fresh('tvN', nw, nh);
      const id = imageData(ng, 'tvN', nw, nh);
      const d = id.data;
      let seed = ((Math.floor(p * 60) + 1) * 2654435761) >>> 0;
      for (let j = 0; j < d.length; j += 4) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        d[j] = d[j + 1] = d[j + 2] = seed >>> 24;
        d[j + 3] = 255;
      }
      ng.putImageData(id, 0, 0);
      ctx.save();
      ctx.globalAlpha *= cov;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(nc, 0, 0, W, H);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(0, ((p * 3) % 1) * H - H * 0.06, W, H * 0.12);
      ctx.restore();
      break;
    }

    // ---- geometric -------------------------------------------------------------------------------
    case 'hexReveal': {
      // a honeycomb of hexagons opens out from the centre
      draw(A);
      const r = maxDim / 13, hw = Math.sqrt(3) * r;
      const maxD = Math.hypot(W, H) / 2 + r;
      const hexes = () => {
        for (let row = -1; row <= H / (1.5 * r) + 1; row++) {
          for (let c = -1; c <= W / hw + 1; c++) {
            const x = c * hw + (row & 1 ? hw / 2 : 0), y = row * 1.5 * r;
            const t = easeOut(clamp01((p - (Math.hypot(x - cx, y - cy) / maxD) * 0.55) / 0.45));
            if (t <= 0) continue;
            const s = r * t * 1.04;
            for (let k = 0; k < 6; k++) {
              const a = -Math.PI / 2 + (k * Math.PI) / 3;
              k ? ctx.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s) : ctx.moveTo(x + Math.cos(a) * s, y + Math.sin(a) * s);
            }
            ctx.closePath();
          }
        }
      };
      clip(hexes, () => draw(B, 1, 0, 0, 1.06 - 0.06 * e));
      if (pk > 0.02) {
        const [cr, cg, cb] = hexRgb(col || '#ffffff');
        ctx.save();
        ctx.beginPath();
        hexes();
        ctx.strokeStyle = `rgba(${cr},${cg},${cb},${0.6 * pk})`;
        ctx.lineWidth = Math.max(1, H / 400);
        ctx.stroke();
        ctx.restore();
      }
      break;
    }
    case 'spiralWipe': {
      // B spirals out from the centre along a rotating arm
      const f = field('spiral', fw, fh, (u, v, a) => {
        const X = (u - 0.5) * a, Y = v - 0.5;
        const rr = Math.hypot(X, Y) / (0.5 * Math.hypot(a, 1));
        const ang = Math.atan2(Y, X) / (Math.PI * 2) + 0.5;
        return rr * 2.5 + ang;
      });
      const [r, g, b] = hexRgb(col || '#ffffff');
      const glow = 0.8 * Math.min(1, pk * 4);
      reveal(ctx, A, B, W, H, f, fw, fh, lerp(-0.02, 1.02, e), 0.006, (d, c) => {
        c[0] = r; c[1] = g; c[2] = b;
        return d > 0 && d < 0.014 ? glow * (1 - d / 0.014) : 0;
      }, { edgeOp: 'screen' });
      break;
    }
    case 'fanReveal': {
      // eight wedges open together like a hand fan, turning as they go
      draw(A);
      const n = 8;
      const R = Math.hypot(W, H);
      const base = -Math.PI / 2 + e * 0.6;
      if (e > 0) {
        clip(() => {
          for (let i = 0; i < n; i++) {
            const a0 = base + (i * Math.PI * 2) / n;
            ctx.moveTo(cx, cy);
            ctx.arc(cx, cy, R, a0, a0 + e * ((Math.PI * 2) / n) * 1.002);
            ctx.closePath();
          }
        }, () => draw(B, 1, 0, 0, 1.05 - 0.05 * e));
      }
      break;
    }
    case 'checkerboard': {
      // half the squares of a checkerboard flip to B, then the other half
      draw(A);
      const cols = W >= H ? 8 : 5;
      const rows = Math.max(3, Math.round((cols * H) / W));
      const tw = W / cols, th = H / rows;
      clip(() => {
        for (let i = 0; i < cols; i++) {
          for (let j = 0; j < rows; j++) {
            const t = easeOut(clamp01((p - ((i + j) % 2 ? 0.45 : 0) - (i / cols) * 0.1) / 0.45));
            if (t <= 0) continue;
            const w = tw * t + 0.5, h = th * t + 0.5;
            ctx.rect(i * tw + (tw - w) / 2, j * th + (th - h) / 2, w, h);
          }
        }
      }, () => draw(B));
      break;
    }
    case 'zigzag': {
      // a slanted zig-zag edge with a bold colour stripe sweeps across
      draw(A);
      const amp = W * 0.06 * Math.min(1.5, I), per = H / 7, band = W * 0.05;
      const tri = (t) => 2 * Math.abs(t - Math.floor(t + 0.5));
      const bx = (y, extra) => lerp(-W * 0.35 - band * 2 - amp, W * 1.35 + amp, e) + extra + (y / H - 0.5) * W * 0.3 + tri(y / per) * amp;
      const poly = (extra) => () => {
        ctx.moveTo(-W * 0.5, -per);
        for (let y = -per; y <= H + per; y += per / 2) ctx.lineTo(bx(y, extra), y);
        ctx.lineTo(-W * 0.5, H + per);
        ctx.closePath();
      };
      clip(poly(band), () => tint(col || '#ffd60a', 1));
      clip(poly(0), () => draw(B));
      break;
    }
    case 'targetRings': {
      // concentric rings sweep round in alternating directions, from the centre outwards
      draw(A);
      const n = 7;
      const R = (Math.hypot(W, H) / 2) * 1.02;
      clip(() => {
        for (let i = 0; i < n; i++) {
          const t = easeInOut(clamp01((p - i * 0.06) / (1 - (n - 1) * 0.06)));
          if (t <= 0) continue;
          const r0 = Math.max(0.01, (R * i) / n), r1 = (R * (i + 1)) / n + 0.5;
          const dir = i % 2 ? 1 : -1;
          const a0 = -Math.PI / 2, a1 = a0 + dir * t * Math.PI * 2;
          ctx.moveTo(cx + Math.cos(a0) * r1, cy + Math.sin(a0) * r1);
          ctx.arc(cx, cy, r1, a0, a1, dir < 0);
          ctx.arc(cx, cy, r0, a1, a0, dir > 0);
          ctx.closePath();
        }
      }, () => draw(B));
      break;
    }

    // ---- social & UI -----------------------------------------------------------------------------
    case 'appSwitch': {
      // the phone app switcher: A shrinks to a card, the cards slide, B's card opens full screen
      ctx.fillStyle = '#0d0d10';
      ctx.fillRect(0, 0, W, H);
      const cs = 0.62, rad = Math.min(W, H) * 0.06;
      const k1 = easeInOut(clamp01(p / 0.3)), k2 = easeInOut(clamp01((p - 0.3) / 0.4)), k3 = easeInOut(clamp01((p - 0.7) / 0.3));
      const gap = W * cs * 1.08;
      const card = (img, x, s, rr) => {
        if (!img) return;
        ctx.save();
        ctx.translate(cx + x, cy);
        ctx.scale(s, s);
        ctx.shadowColor = 'rgba(0,0,0,0.5)';
        ctx.shadowBlur = (H * 0.05) / s;
        rrPath(ctx, -W / 2, -H / 2, W, H, rr / s);
        ctx.fillStyle = '#000';
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.clip();
        ctx.drawImage(img, -W / 2, -H / 2, W, H);
        ctx.restore();
      };
      const a = () => card(A, -k2 * gap, lerp(1, cs, k1), rad * k1);
      const b = () => card(B, (1 - k2) * gap, lerp(cs, 1, k3), rad * (1 - k3));
      if (p < 0.5) { b(); a(); } else { a(); b(); }
      break;
    }
    case 'glassCard': {
      // a frosted-glass sheet slides up over the frame and carries on off the top, leaving B
      draw(src);
      const yT = H - e * H * 2.1, h = H * 1.1;
      const rr = Math.min(W, H) * 0.05;
      const mix = smooth(0.42, 0.58, p);
      ctx.save();
      rrPath(ctx, -2, yT, W + 4, h, rr);
      ctx.clip();
      ctx.filter = `blur(${22 * (H / 1080)}px) saturate(1.5) brightness(1.08)`;
      if (mix < 1) draw(A, 1, 0, 0, 1.05);
      if (mix > 0) draw(B, mix, 0, 0, 1.05);
      ctx.filter = 'none';
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      rrPath(ctx, W / 2 - W * 0.06, yT + H * 0.015, W * 0.12, Math.max(3, H * 0.006), H * 0.003);
      ctx.fill();
      ctx.restore();
      ctx.save();
      rrPath(ctx, -2, yT, W + 4, h, rr);
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = Math.max(1.5, H * 0.003);
      ctx.stroke();
      ctx.restore();
      break;
    }
    case 'splitScreen': {
      // A slides into the left half as B fills the right; after a beat B takes the whole screen
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      const xd = W - (W / 2) * easeInOut(clamp01(p / 0.4)) - (W / 2) * easeInOut(clamp01((p - 0.6) / 0.4));
      clipRect(0, 0, xd, H, () => draw(A, 1, xd / 2 - W / 2));
      clipRect(xd, 0, W - xd, H, () => draw(B, 1, (xd + W) / 2 - W / 2));
      if (xd > 0.5 && xd < W - 0.5) {
        const lw = Math.max(2, W * 0.006);
        ctx.fillStyle = col || '#ffffff';
        ctx.fillRect(xd - lw / 2, 0, lw, H);
      }
      break;
    }
    case 'pipExpand': {
      // B pops up as a picture-in-picture window in the corner, then expands to full screen
      draw(A, 1, 0, 0, 1 + 0.04 * e);
      tint('#000', 0.25 * smooth(0.1, 0.5, p) * (1 - smooth(0.6, 1, p)));
      if (!B) break;
      const grow = easeInOut(clamp01((p - 0.5) / 0.5));
      const s0 = 0.32;
      const s = Math.max(0.001, lerp(s0 * Math.max(0, backOut(clamp01(p / 0.35))), 1, grow));
      const margin = Math.min(W, H) * 0.04;
      const px = lerp(W - margin - (W * s0) / 2, cx, grow), py = lerp(H - margin - (H * s0) / 2, cy, grow);
      const rr = Math.min(W, H) * 0.05 * (1 - grow);
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(s, s);
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = (H * 0.04 * (1 - grow)) / s;
      rrPath(ctx, -W / 2, -H / 2, W, H, rr / s);
      ctx.fillStyle = '#000';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.save();
      ctx.clip();
      ctx.drawImage(B, -W / 2, -H / 2, W, H);
      ctx.restore();
      if (grow < 1) {
        ctx.strokeStyle = `rgba(255,255,255,${0.6 * (1 - grow)})`;
        ctx.lineWidth = (H * 0.004) / s;
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    default:
      draw(A, 1 - e);
      draw(B, e);
  }
}
