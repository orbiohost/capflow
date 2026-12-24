/*
 * Effects that look at the layer a moment earlier and later (Pixel Motion Blur, Deflicker).
 * info.near(seconds, small) draws the layer as it is that much later (null: it isn't there then, or
 * its video frame is still being read: the frame is drawn again when it has come), so a frame
 * looks the same however you get to it.
 */
import { getRetimer } from '../retime';

let runs = 0, ready = null, isReady = false;
const boards = [];
function board(i, w, h) {
  const c = (boards[i] ||= document.createElement('canvas'));
  if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h });
  return c;
}
const paint = (c, op, alpha, ...pics) => {
  const x = c.getContext('2d');
  x.globalCompositeOperation = op;
  x.globalAlpha = alpha;
  for (const p of pics) x.drawImage(p, 0, 0, c.width, c.height);
  x.globalAlpha = 1;
  x.globalCompositeOperation = 'source-over';
};

const probe = () => (probe.c ||= Object.assign(document.createElement('canvas'), { width: 96, height: 54 }));
const pixels = (pic) => {
  const x = probe().getContext('2d', { willReadFrequently: true });
  x.clearRect(0, 0, 96, 54);
  x.drawImage(pic, 0, 0, 96, 54);
  return x.getImageData(0, 0, 96, 54).data;
};
const seeThrough = (pic) => {
  const d = pixels(pic);
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
};

/**
 * The average of the in-between pictures from a shutter before this moment to one after it.
 * draw(k) puts the picture k frames away on a canvas and returns it. Averages in pairs, so
 * the rounding of 8-bit canvases never adds up.
 */
function average(draw, n, W, H, first) {
  const levels = [];
  for (let i = 0; i < n; i++) {
    let cur = draw(i), l = 0;
    for (; levels[l]; l++) {
      const sum = board(first + l * 2 + ((i >> (l + 1)) & 1), W, H);
      paint(sum, 'copy', 0.5, levels[l]);
      paint(sum, 'lighter', 0.5, cur);
      levels[l] = null;
      cur = sum;
    }
    if (l === 0) {
      const own = board(first + 12, W, H);
      paint(own, 'copy', 1, cur);
      cur = own;
    }
    levels[l] = cur;
  }
  return levels[levels.length - 1];
}

export function drawPixelMotionBlur(ctx, v, info) {
  const W = ctx.canvas.width, H = ctx.canvas.height, reach = Math.min(1, Math.max(0, Number(v.shutter) || 0) / 720);
  const retimer = getRetimer();
  if (reach < 0.01 || !retimer || !info.near) return;
  // the same engine for every frame: wait for its shaders once
  if (!isReady) {
    ready ||= retimer.prepare().then(() => (isReady = true));
    info.wait(ready);
    return;
  }
  const step = info.frame, id = `pmb${++runs}`;
  // (each picture is copied: the next one is drawn on the same canvas)
  const take = (i, dt) => {
    const p = info.near(dt);
    if (!p) return null;
    const c = board(i, W, H);
    paint(c, 'copy', 1, p);
    return c;
  };
  const now = take(0, 0);
  if (!now) return;
  const before = take(1, -step) || now, after = take(2, step) || now;
  if (before === now && after === now) return;
  const n = 2 ** Math.max(1, Math.min(5, Math.round(Math.log2(Math.max(2, Number(v.samples) || 8))) - (info.lite ? 1 : 0)));
  const pass = (A, B, C, key, first) => average((i) => {
    const k = ((i + 0.5) / n) * 2 * reach - reach;
    return (k < 0 ? retimer.render(A, B, 1 + k, 'flow', `${id}${key}a`, `${id}${key}b`) : retimer.render(B, C, k, 'flow', `${id}${key}b`, `${id}${key}c`)) || B;
  }, n, W, H, first);
  const clear = [before, now, after].some(seeThrough);
  if (!clear) {
    paint(ctx.canvas, 'copy', 1, pass(before, now, after, '', 6));
    return;
  }
  // a layer with see-through parts: the colours over black and the transparency as grey, each blurred
  const flat = [before, now, after].map((p, i) => {
    const c = board(3 + i, W, H), x = c.getContext('2d');
    x.globalCompositeOperation = 'copy';
    x.fillStyle = '#000';
    x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = 'source-over';
    x.drawImage(p, 0, 0);
    return c;
  });
  const colour = pass(...flat, 'c', 6).getContext('2d').getImageData(0, 0, W, H);
  flat.forEach((c, i) => {
    const x = c.getContext('2d');
    paint(c, 'copy', 1, [before, now, after][i]);
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = '#fff';
    x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = 'destination-over';
    x.fillStyle = '#000';
    x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = 'source-over';
  });
  const cover = pass(...flat, 'm', 6).getContext('2d').getImageData(0, 0, W, H).data;
  const d = colour.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = cover[i];
    d[i + 3] = a;
    if (a && a < 255) for (let j = 0; j < 3; j++) d[i + j] = Math.min(255, (d[i + j] * 255) / a);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.putImageData(colour, 0, 0);
  ctx.restore();
}

/** Mean colour of what is there, 0..255 each. */
function mean(pic) {
  const d = pixels(pic), sum = [0, 0, 0];
  let a = 0;
  for (let i = 0; i < d.length; i += 4) {
    for (let j = 0; j < 3; j++) sum[j] += d[i + j] * d[i + 3];
    a += d[i + 3];
  }
  return a ? sum.map((s) => s / a) : null;
}

export function deflickerFrame({ values, near, frame }) {
  if (!near) return null;
  // (this frame read the same way as its neighbours, so only real differences count)
  const here = near(0, true), me = here && mean(here);
  if (!me) return null;
  const n = Math.max(1, Math.min(12, Math.round(Number(values.window) || 4)));
  const total = [...me];
  let w = 1;
  for (let i = 1; i <= n; i++) {
    for (const s of [-1, 1]) {
      const p = near(s * i * frame, true), m = p && mean(p);
      if (!m) continue;
      const k = Math.exp(-((i / (n * 0.7)) ** 2));
      m.forEach((x, j) => (total[j] += x * k));
      w += k;
    }
  }
  const amount = Math.max(0, Math.min(1, (Number(values.amount) || 0) / 100));
  const grey = (c) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  const gains = values.color ? me.map((x, j) => total[j] / w / Math.max(1, x)) : me.map(() => grey(total) / w / Math.max(1, grey(me)));
  return { gain: gains.map((g) => 1 + (Math.max(0.25, Math.min(4, g)) - 1) * amount) };
}
