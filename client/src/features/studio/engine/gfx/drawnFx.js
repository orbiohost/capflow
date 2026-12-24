/*
 * The effects of effectsRest.js that are drawn on a 2D canvas, or that need numbers worked out from
 * the whole picture first. `info`: { time, unit, lite, adjustment, near?, frame?, masks? }.
 */
import { rnd } from './rnd';
import { traceAlpha } from './vegas';

const TAU = Math.PI * 2, RAD = Math.PI / 180;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const pool = {};
function board(key, w, h) {
  const c = (pool[key] ||= document.createElement('canvas'));
  if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h });
  const x = c.getContext('2d', { willReadFrequently: key.startsWith('read') });
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.globalAlpha = 1;
  x.globalCompositeOperation = 'source-over';
  x.clearRect(0, 0, w, h);
  return x;
}
const rgb = (hex) => {
  const n = parseInt(String(hex || '#fff').replace('#', '').padEnd(6, '0').slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
/** Draw in canvas pixels from the top left; `only`: without the layer. */
function open(ctx, only, info, draw) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  if (only && !info.adjustment) ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  draw(ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}
/** Runs fn(i, age) for everything made at `rate` a second that is still alive; at most `most`. */
function alive(rate, life, time, most, fn) {
  if (rate <= 0) return;
  const last = Math.floor(time * rate), first = Math.max(0, Math.ceil((time - life) * rate));
  const step = Math.max(1, Math.ceil((last - first + 1) / most));
  for (let i = Math.ceil(first / step) * step; i <= last; i += step) fn(i, time - i / rate);
}

// ---- simulations ------------------------------------------------------------------------------

export function drawFoam(ctx, v, info) {
  const u = info.unit, [r, g, b] = rgb(v.color), seed = v.seed;
  open(ctx, v.only, info, () => alive(v.rate, v.life, info.time, info.lite ? 200 : 1500, (i, age) => {
    const R = (k) => rnd(i, seed, k), life = v.life * (0.7 + 0.3 * R(1)), k = age / life;
    if (k >= 1) return;
    const size = v.size * (1 - (v.sizeRandom / 100) * R(2)) * Math.min(1, age * 5 + 0.15), speed = 0.6 + 0.4 * (1 - size / v.size) + 0.3 * R(3);
    const x = (v.emitterX + (R(4) - 0.5) * v.width + v.wind * age + Math.sin(age * (1.5 + R(5)) + R(6) * TAU) * v.wobble) * u;
    const y = (v.emitterY - v.rise * speed * age) * u;
    // it stretches and vanishes in the last moments
    const gone = v.pop ? clamp((k - 0.96) / 0.04) : clamp((k - 0.8) / 0.2), rad = (size / 2) * u * (v.pop ? 1 + gone * 0.35 : 1);
    if (rad < 0.4) return;
    ctx.globalAlpha = 1 - gone;
    const body = ctx.createRadialGradient(x, y, rad * 0.5, x, y, rad);
    body.addColorStop(0, `rgba(${r},${g},${b},${(v.opacity / 100) * 0.35})`);
    body.addColorStop(0.82, `rgba(${r},${g},${b},${v.opacity / 100})`);
    body.addColorStop(0.95, `rgba(${r},${g},${b},${Math.min(1, v.opacity / 100 + 0.55)})`);
    body.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, TAU);
    ctx.fill();
    // two reflections: the window, and its echo on the far side
    for (const [dx, dy, s, a] of [[-0.42, -0.45, 0.22, 0.85], [0.45, 0.48, 0.13, 0.4]]) {
      const hx = x + dx * rad, hy = y + dy * rad, hr = rad * s, shine = ctx.createRadialGradient(hx, hy, 0, hx, hy, hr);
      shine.addColorStop(0, `rgba(255,255,255,${a})`);
      shine.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = shine;
      ctx.beginPath();
      ctx.arc(hx, hy, hr, 0, TAU);
      ctx.fill();
    }
  }));
}

export function drawHair(ctx, v, info) {
  const u = info.unit, seed = v.seed, W = ctx.canvas.width, H = ctx.canvas.height;
  // roots on a grid in project pixels, so the preview and the export grow the same hair
  const gap = Math.max(3, 34 / Math.sqrt(Math.max(1, v.density))) * (info.lite ? 1.6 : 1), PW = W / u, PH = H / u;
  const cols = Math.ceil(PW / gap), rows = Math.ceil(PH / gap);
  const pic = board('readHair', cols, rows);
  pic.imageSmoothingQuality = 'high';
  pic.drawImage(ctx.canvas, 0, 0, cols, rows);
  const d = pic.getImageData(0, 0, cols, rows).data, own = rgb(v.color), base = (v.angle - 90) * RAD;
  open(ctx, v.only, info, () => {
    ctx.lineCap = 'round';
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const j = (r * cols + c) * 4;
        if (d[j + 3] < 90) continue;
        const R = (k) => rnd(c + 1, r + 1, seed * 8 + k), x = (c + R(1)) * gap, y = (r + R(2)) * gap;
        const l = v.length * (0.6 + 0.4 * R(3)) * (d[j + 3] / 255), mess = (v.mess / 100) * 2.2;
        const a0 = base + (R(4) - 0.5) * mess, sway = Math.sin(info.time * 2.2 + x * 0.006 + y * 0.004 + R(5)) * v.wind * 0.35;
        const a1 = a0 + v.curl * (0.6 + 0.4 * R(6)) + sway, shade = 0.62 + 0.6 * R(7);
        const col = v.own ? [d[j], d[j + 1], d[j + 2]] : own;
        const mx = x + Math.cos(a0) * l * 0.5, my = y + Math.sin(a0) * l * 0.5;
        ctx.strokeStyle = `rgb(${col.map((q) => Math.min(255, Math.round(q * shade))).join()})`;
        ctx.lineWidth = Math.max(0.3, v.thickness * u * (0.7 + 0.5 * R(8)));
        ctx.beginPath();
        ctx.moveTo(x * u, y * u);
        ctx.quadraticCurveTo(mx * u, my * u, (mx + Math.cos(a1) * l * 0.5) * u, (my + Math.sin(a1) * l * 0.5) * u);
        ctx.stroke();
      }
    }
  });
}

export function drawPlayground(ctx, v, info) {
  const words = String(v.text || '★').split(/\s+/).filter(Boolean), u = info.unit, t = info.time, seed = v.seed;
  if (!words.length) return;
  open(ctx, v.only, info, (W, H) => {
    const PW = W / u, PH = H / u;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const put = (i, x, y, size, turn, alpha) => {
      if (alpha <= 0 || size * u < 0.5) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x * u, y * u);
      ctx.rotate(turn * RAD);
      // one font size, scaled: a new size for every letter would be laid out again each time
      ctx.scale((size * u) / 100, (size * u) / 100);
      ctx.font = '700 100px system-ui, "Segoe UI Symbol", "Segoe UI Emoji", sans-serif';
      ctx.fillStyle = rnd(i, seed, 20) < 0.5 ? v.color : v.color2;
      ctx.fillText(words[Math.floor(rnd(i, seed, 21) * words.length)], 0, 0);
      ctx.restore();
    };
    const sizeOf = (i) => v.size * (1 - (v.sizeRandom / 100) * rnd(i, seed, 1));
    if (Math.round(v.mode) === 2) {
      const gap = Math.max(10, v.size * 1.3), cols = Math.ceil(PW / gap), rows = Math.ceil(PH / gap);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const i = r * cols + c, x0 = (c + 0.5) * gap, y0 = (r + 0.5) * gap;
        // they let go one after another, the bottom rows first
        const age = Math.max(0, t - (1 - r / rows) * 0.8 - rnd(i, seed, 2) * 0.6 - 0.3);
        put(i, x0 + (rnd(i, seed, 3) - 0.5) * v.velocity * 0.3 * age, y0 + 0.5 * v.gravity * age * age, sizeOf(i), (rnd(i, seed, 4) - 0.5) * 2 * v.spin * age, 1);
      }
      return;
    }
    const rain = Math.round(v.mode) === 1;
    alive(v.rate, v.life, t, info.lite ? 300 : 3000, (i, age) => {
      const R = (k) => rnd(i, seed, k), a = (v.direction - 90 + (R(5) - 0.5) * v.spread) * RAD, sp = v.velocity * (0.6 + 0.5 * R(6));
      const x = rain ? R(7) * PW : v.emitterX + (R(7) - 0.5) * v.radius + Math.cos(a) * sp * age;
      const y = rain ? -v.size + (sp * 0.4 * age + 0.5 * v.gravity * age * age) * (0.6 + 0.4 * R(8)) : v.emitterY + Math.sin(a) * sp * age + 0.5 * v.gravity * age * age;
      put(i, x, y, sizeOf(i), (R(9) - 0.5) * 2 * v.spin * age, clamp((1 - age / v.life) * 4));
    });
  });
}

// ---- time -------------------------------------------------------------------------------------

export function drawTimewarp(ctx, v, info) {
  if (!info.near) return;
  const to = v.mode ? v.at : (info.time * v.speed) / 100, f = info.frame, dt = to - info.time;
  if (Math.abs(dt) < 1e-4) return;
  const k = v.blend ? (to / f) % 1 : 0, first = v.blend ? Math.floor(to / f) * f - info.time : dt, W = ctx.canvas.width, H = ctx.canvas.height;
  const out = board('warp', W, H);
  const a = info.near(first);
  if (!a) return;
  out.drawImage(a, 0, 0);
  if (k > 0.02) {
    const b = info.near(first + f);
    if (b) mixIn(out, b, k);
  }
  open(ctx, true, { ...info, adjustment: false }, () => ctx.drawImage(out.canvas, 0, 0));
}

/** out = out * (1 - k) + pic * k, transparency too. */
function mixIn(out, pic, k) {
  const { width, height } = out.canvas, t = board('mixIn', width, height);
  t.globalAlpha = k;
  t.drawImage(pic, 0, 0, width, height);
  out.save();
  out.globalCompositeOperation = 'destination-out';
  out.globalAlpha = k;
  out.fillRect(0, 0, width, height);
  out.globalCompositeOperation = 'lighter';
  out.globalAlpha = 1;
  out.drawImage(t.canvas, 0, 0);
  out.restore();
}

export function drawWideTime(ctx, v, info) {
  if (!info.near) return;
  const from = -Math.round(v.before), to = Math.round(v.after), W = ctx.canvas.width, H = ctx.canvas.height;
  if (from === to) return;
  const out = board('wide', W, H), own = board('wideOwn', W, H);
  own.drawImage(ctx.canvas, 0, 0);
  let n = 0;
  for (let i = from; i <= to; i++) {
    const pic = i ? info.near(i * info.frame) : own.canvas;
    if (!pic) continue;
    n++;
    mixIn(out, pic, 1 / n);
  }
  if (v.mix > 0) mixIn(out, own.canvas, v.mix / 100);
  open(ctx, true, { ...info, adjustment: false }, () => ctx.drawImage(out.canvas, 0, 0));
}

export function drawTimeDisplace(ctx, v, info) {
  if (!info.near || Math.abs(v.max) < 1e-4) return;
  const n = clamp(Math.round(v.steps), 2, info.lite ? 8 : 48), W = ctx.canvas.width, H = ctx.canvas.height, kind = Math.round(v.shape);
  const out = board('displace', W, H), own = board('displaceOwn', W, H);
  own.drawImage(ctx.canvas, 0, 0);
  for (let i = 0; i < n; i++) {
    const pic = i ? info.near((-v.max * i) / (n - 1)) || (info.near((-info.time * 0.999)) ?? own.canvas) : own.canvas;
    out.save();
    out.beginPath();
    const a = i / n, b = 1 / n;
    if (kind === 0) out.rect(0, Math.round(a * H), W, Math.ceil(b * H) + 1);
    else if (kind === 1) out.rect(0, Math.floor((1 - a - b) * H), W, Math.ceil(b * H) + 1);
    else if (kind === 2) out.rect(Math.round(a * W), 0, Math.ceil(b * W) + 1, H);
    else if (kind === 3) out.rect(Math.floor((1 - a - b) * W), 0, Math.ceil(b * W) + 1, H);
    else {
      // rings: each covers what is outside the one before
      out.rect(0, 0, W, H);
      const r = a * Math.hypot(W, H) * 0.5;
      if (i) out.arc(W / 2, H / 2, r, 0, TAU);
    }
    out.clip('evenodd');
    out.clearRect(0, 0, W, H);
    out.drawImage(pic, 0, 0, W, H);
    out.restore();
  }
  open(ctx, true, { ...info, adjustment: false }, () => ctx.drawImage(out.canvas, 0, 0));
}

// ---- drawn on top -----------------------------------------------------------------------------

/** The layer's outlines (or its masks) as a path to fill, canvas pixels. */
function outlinePath(ctx, v, info) {
  const path = new Path2D(), W = ctx.canvas.width, H = ctx.canvas.height;
  if (v.source && info.masks?.length) {
    for (const m of info.masks) {
      m.points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
      path.closePath();
    }
    return path;
  }
  const w = 480, h = Math.max(2, Math.round((480 * H) / W)), pic = board('readTrace', w, h);
  pic.drawImage(ctx.canvas, 0, 0, w, h);
  const d = pic.getImageData(0, 0, w, h).data, a = new Uint8Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
  for (const line of traceAlpha(a, w, h)) {
    line.forEach(([x, y], i) => (i ? path.lineTo((x * W) / w, (y * H) / h) : path.moveTo((x * W) / w, (y * H) / h)));
    path.closePath();
  }
  return path;
}

export function drawScribble(ctx, v, info) {
  const u = info.unit, W = ctx.canvas.width, H = ctx.canvas.height, PW = W / u, PH = H / u;
  const path = outlinePath(ctx, v, info), beat = v.wiggles > 0 ? Math.floor(info.time * v.wiggles) : 0;
  const x = board('scribble', W, H), far = Math.hypot(PW, PH) / 2, gap = Math.max(1, v.spacing), n = Math.ceil((far * 2) / gap);
  const from = Math.min(v.start, v.end) / 100, to = Math.max(v.start, v.end) / 100;
  x.save();
  x.clip(path, 'evenodd');
  x.scale(u, u);
  x.translate(PW / 2, PH / 2);
  x.rotate((v.angle - 90) * RAD);
  x.strokeStyle = v.color;
  x.lineWidth = v.width;
  x.lineCap = x.lineJoin = 'round';
  x.beginPath();
  const R = (i, k) => (rnd(i, beat, v.seed * 8 + k) - 0.5) * 2 * (v.variation / 100) * gap;
  // back and forth in one stroke
  const end = (i, s) => [s * far * (1 - 0.02 * Math.abs(R(i, 1))), -far + i * gap + R(i, 2)];
  x.moveTo(...end(0, -1));
  for (let i = Math.floor(from * n); i < to * n; i++) {
    const s = i % 2 ? -1 : 1, a = end(i, -s), b = end(i, s), part = Math.min(1, to * n - i);
    if (i === Math.floor(from * n)) x.moveTo(...a);
    const bow = (v.curviness / 100) * gap * 2.5 * (1 + R(i, 3) / gap);
    const q = [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part];
    x.quadraticCurveTo((a[0] + q[0]) / 2, (a[1] + q[1]) / 2 + bow, ...q);
    if (part === 1) x.lineTo(...end(i + 1, s));
  }
  x.stroke();
  x.restore();
  open(ctx, v.composite === 1, info, () => {
    ctx.globalAlpha = v.opacity / 100;
    if (v.composite === 2) ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(x.canvas, 0, 0);
  });
}

const two = (n) => String(Math.floor(n)).padStart(2, '0');
export function timecodeText(v, time) {
  const s0 = time + v.offset, sign = s0 < 0 ? '-' : '', s = Math.abs(s0), fps = Math.max(1, Math.round(v.fps)), frame = Math.floor(s * fps + 1e-4);
  const kind = Math.round(v.format), sec = Math.floor(frame / fps);
  if (kind === 1) return `${sign}${two(sec / 60)}:${two(sec % 60)}`;
  if (kind === 2) return `${sign}${frame}`;
  if (kind === 3) return `${sign}${(Math.floor(s * 100 + 1e-4) / 100).toFixed(2)}`;
  return `${sign}${two(sec / 3600)}:${two((sec / 60) % 60)}:${two(sec % 60)}:${two(frame % fps)}`;
}
const NUMBER_FONT = 'ui-monospace, Consolas, "SF Mono", Menlo, monospace';

export function drawTimecode(ctx, v, info) {
  open(ctx, v.only, info, () => {
    const s = v.size * info.unit, text = timecodeText(v, info.time), x = v.positionX * info.unit, y = v.positionY * info.unit;
    ctx.font = `600 ${s}px ${NUMBER_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (v.box) {
      const w = ctx.measureText(text).width + s * 0.7;
      ctx.fillStyle = `rgba(0,0,0,${v.boxOpacity / 100})`;
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - s * 0.7, w, s * 1.4, s * 0.2);
      ctx.fill();
    }
    ctx.fillStyle = v.color;
    ctx.fillText(text, x, y + s * 0.04);
  });
}

export function numberText(v, time) {
  let n = Number(v.value) || 0;
  if (v.random > 0) n += rnd(v.perSecond > 0 ? Math.floor(time * v.perSecond) : 0, 7, 1) * v.random;
  const kind = Math.round(v.format), places = clamp(Math.round(v.decimals), 0, 8);
  let text = n.toFixed(places);
  if (kind === 1) text = n.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places });
  else if (kind === 2) text = new Date(Date.UTC(2000, 0, 1) + Math.floor(n) * 864e5).toISOString().slice(0, 10); // days since 1 January 2000
  else if (kind === 3) text = `${two(n / 3600)}:${two((n / 60) % 60)}:${two(n % 60)}`;
  else if (kind === 4) text = `0x${Math.max(0, Math.floor(n)).toString(16).toUpperCase()}`;
  return `${v.before || ''}${text}${v.after || ''}`;
}

export function drawNumbers(ctx, v, info) {
  open(ctx, v.only, info, () => {
    ctx.font = `700 ${v.size * info.unit}px system-ui, sans-serif`;
    ctx.fontVariantCaps = 'normal';
    ctx.textAlign = ['center', 'left', 'right'][Math.round(v.align)] || 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = v.color;
    ctx.fillText(numberText(v, info.time), v.positionX * info.unit, v.positionY * info.unit);
  });
}

export function drawPaintBucket(ctx, v, info) {
  const W = ctx.canvas.width, H = ctx.canvas.height, big = Math.max(1, Math.max(W, H) / 960), w = Math.round(W / big), h = Math.round(H / big);
  const pic = board('readBucket', w, h);
  pic.drawImage(ctx.canvas, 0, 0, w, h);
  const img = pic.getImageData(0, 0, w, h), d = img.data, sx = Math.round((v.pointX * info.unit) / big), sy = Math.round((v.pointY * info.unit) / big);
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return;
  const at = (sy * w + sx) * 4, seed = [d[at], d[at + 1], d[at + 2], d[at + 3]], by = Math.round(v.by), tol = v.tolerance + 0.5;
  const fits = (i) => {
    const j = i * 4;
    if (by === 1) return d[j + 3] <= tol;
    if (by === 2) return d[j + 3] > tol;
    return Math.abs(d[j] - seed[0]) <= tol && Math.abs(d[j + 1] - seed[1]) <= tol && Math.abs(d[j + 2] - seed[2]) <= tol && Math.abs(d[j + 3] - seed[3]) <= tol;
  };
  // row by row, from the point outwards
  const seen = new Uint8Array(w * h), stack = [sy * w + sx], [r, g, b] = rgb(v.color), out = pic.createImageData(w, h);
  if (!fits(stack[0])) return;
  while (stack.length) {
    let i = stack.pop();
    if (seen[i]) continue;
    const row = Math.floor(i / w) * w;
    while (i > row && !seen[i - 1] && fits(i - 1)) i--;
    let up = false, down = false;
    for (; i < row + w && !seen[i] && fits(i); i++) {
      seen[i] = 1;
      out.data.set([r, g, b, 255], i * 4);
      const a = i - w, e = i + w, ua = a >= 0 && !seen[a] && fits(a), de = e < w * h && !seen[e] && fits(e);
      if (ua && !up) stack.push(a);
      if (de && !down) stack.push(e);
      up = ua;
      down = de;
    }
  }
  const fill = board('bucket', w, h);
  fill.putImageData(out, 0, 0);
  const edge = board('bucketEdge', w, h), grow = (v.spread * info.unit) / big;
  edge.drawImage(fill.canvas, 0, 0);
  for (let i = 0; i < 24 && grow; i++) {
    const a = (i / 24) * TAU;
    // smaller: only where every copy still covers
    if (grow < 0) edge.globalCompositeOperation = 'destination-in';
    edge.drawImage(fill.canvas, Math.cos(a) * Math.abs(grow), Math.sin(a) * Math.abs(grow));
  }
  open(ctx, false, info, () => {
    ctx.globalAlpha = v.opacity / 100;
    ctx.imageSmoothingQuality = 'high';
    if (v.soften > 0) ctx.filter = `blur(${v.soften * info.unit}px)`;
    ctx.drawImage(edge.canvas, 0, 0, W, H);
  });
}

// ---- tables from the whole picture ------------------------------------------------------------

/** For Equalize: 256 entries, where each level of red, green, blue and (in alpha) brightness goes. */
export function equalizeLut(source) {
  const w = 256, h = 144, pic = board('readEqual', w, h);
  pic.drawImage(source, 0, 0, w, h);
  const d = pic.getImageData(0, 0, w, h).data, bins = [0, 1, 2, 3].map(() => new Float64Array(256));
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] / 255;
    if (!a) continue;
    bins[0][d[i]] += a;
    bins[1][d[i + 1]] += a;
    bins[2][d[i + 2]] += a;
    bins[3][Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])] += a;
  }
  const data = new Uint8Array(1024);
  bins.forEach((b, k) => {
    const all = b.reduce((x, y) => x + y, 0) || 1;
    let run = 0;
    for (let i = 0; i < 256; i++) {
      run += b[i];
      data[i * 4 + k] = Math.round((255 * (run - b[i] / 2)) / all);
    }
  });
  return { width: 256, height: 1, data };
}

const strips = new WeakMap();
/** A .cube table (red fastest) as a strip of slices side by side, one for each blue. */
export function lutStrip(lut) {
  if (!lut?.size || !lut.data) return { n: 0 };
  if (!strips.has(lut)) {
    const n = lut.size, data = new Uint8Array(n * n * n * 4), step = Math.round(lut.data.length / n ** 3);
    for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
      const from = (b * n * n + g * n + r) * step, to = (g * n * n + b * n + r) * 4;
      for (let k = 0; k < 3; k++) data[to + k] = lut.data[from + k];
      data[to + 3] = 255;
    }
    strips.set(lut, { n, lut: { width: n * n, height: n, data } });
  }
  return strips.get(lut);
}
