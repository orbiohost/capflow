'use client';
/*
 * Lumetri-style scopes, read from the program viewer's frame: luma waveform, RGB parade,
 * vectorscope (BT.709 Cb/Cr with colour targets and the skin-tone line) and histogram.
 * The frame is sampled small (256 px wide) and at most ~12 times a second, so scopes stay cheap
 * while playing.
 */
import { useEffect, useRef, useState } from 'react';
import { getPlayer } from '../engine/player';
import { SegmentedControl } from '../ui-kit';

const MODES = [
  { value: 'waveform', label: 'Waveform' },
  { value: 'parade', label: 'Parade' },
  { value: 'vector', label: 'Vector' },
  { value: 'histogram', label: 'Histogram' },
];
const MODE_KEY = 'capflow:studio:scopeMode';
const SW = 256; // sample width

/** The current viewer frame, shrunk to SW px wide: { data, w, h } (null before the first frame). */
function sampleFrame(scratch) {
  const src = getPlayer()?.canvas;
  if (!src || !src.width || !src.height) return null;
  const w = SW;
  const h = Math.max(1, Math.round((SW * src.height) / src.width));
  if (scratch.width !== w || scratch.height !== h) (scratch.width = w), (scratch.height = h);
  const cx = scratch.getContext('2d', { willReadFrequently: true });
  cx.clearRect(0, 0, w, h);
  cx.drawImage(src, 0, 0, w, h);
  return { data: cx.getImageData(0, 0, w, h).data, w, h };
}

/** Density plot -> image: each cell's count becomes brightness in `rgb`. */
function densityImage(ctx, dens, w, h, rgb, gain) {
  const img = ctx.createImageData(w, h);
  const o = img.data;
  for (let i = 0; i < w * h; i++) {
    const d = dens[i];
    if (!d) continue;
    const a = Math.min(1, Math.sqrt(d) * gain);
    o[i * 4] = rgb[0] * a + 40 * a;
    o[i * 4 + 1] = rgb[1] * a + 40 * a;
    o[i * 4 + 2] = rgb[2] * a + 40 * a;
    o[i * 4 + 3] = 255 * Math.min(1, a * 1.4);
  }
  return img;
}

const LEVELS = 128; // vertical resolution of waveform / parade

function drawWaveform(ctx, f, W, H, parade) {
  const chans = parade ? [[0, [255, 60, 60]], [1, [60, 230, 90]], [2, [70, 140, 255]]] : [[-1, [120, 255, 140]]];
  const gain = 2.2 / Math.sqrt(f.h);
  const off = document.createElement('canvas');
  off.width = f.w;
  off.height = LEVELS;
  const oc = off.getContext('2d');
  const pad = 26;
  const pw = (W - pad) / chans.length;
  chans.forEach(([ch, rgb], n) => {
    const dens = new Uint32Array(f.w * LEVELS);
    const d = f.data;
    for (let y = 0; y < f.h; y++) {
      for (let x = 0; x < f.w; x++) {
        const i = (y * f.w + x) * 4;
        if (d[i + 3] < 8) continue;
        const v = ch < 0 ? 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2] : d[i + ch];
        const row = LEVELS - 1 - Math.min(LEVELS - 1, Math.round((v / 255) * (LEVELS - 1)));
        dens[row * f.w + x]++;
      }
    }
    oc.putImageData(densityImage(oc, dens, f.w, LEVELS, rgb, gain), 0, 0);
    ctx.drawImage(off, pad + n * pw + (n ? 2 : 0), 4, pw - (n ? 2 : 0), H - 8);
  });
  // IRE graticule 0 / 25 / 50 / 75 / 100
  ctx.font = '9px ui-monospace, monospace';
  ctx.textBaseline = 'middle';
  for (const ire of [0, 25, 50, 75, 100]) {
    const y = 4 + (H - 8) * (1 - ire / 100);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(pad, Math.round(y), W - pad, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillText(String(ire), 2, Math.max(8, Math.min(H - 6, y)));
  }
}

// BT.709: 75% colour bar targets, in (Cb, Cr)
const TARGETS = [['R', [191, 0, 0]], ['Mg', [191, 0, 191]], ['B', [0, 0, 191]], ['Cy', [0, 191, 191]], ['G', [0, 191, 0]], ['Yl', [191, 191, 0]]];
const cbcr = (r, g, b) => [-0.1146 * r - 0.3854 * g + 0.5 * b, 0.5 * r - 0.4542 * g - 0.0458 * b];

function drawVector(ctx, f, W, H) {
  const S = Math.min(W, H) - 12;
  const cx = W / 2, cy = H / 2, R = S / 2;
  const N = 160;
  const dens = new Uint32Array(N * N);
  const col = new Float32Array(N * N * 3);
  const d = f.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    const [u, v] = cbcr(d[i], d[i + 1], d[i + 2]);
    // ±128 fills the circle; x = Cb, y = Cr (up)
    const x = Math.round(((u / 255) * 1.0 + 0.5) * (N - 1));
    const y = Math.round((0.5 - (v / 255) * 1.0) * (N - 1));
    if (x < 0 || y < 0 || x >= N || y >= N) continue;
    const k = y * N + x;
    dens[k]++;
    col[k * 3] += d[i]; col[k * 3 + 1] += d[i + 1]; col[k * 3 + 2] += d[i + 2];
  }
  const off = document.createElement('canvas');
  off.width = N;
  off.height = N;
  const oc = off.getContext('2d');
  const img = oc.createImageData(N, N);
  const gain = 3 / Math.sqrt(f.w * f.h / 400);
  for (let k = 0; k < N * N; k++) {
    const n = dens[k];
    if (!n) continue;
    const a = Math.min(1, Math.sqrt(n) * gain);
    // each dot in its own colour, lifted so dark colours still show
    for (let c = 0; c < 3; c++) img.data[k * 4 + c] = Math.min(255, (col[k * 3 + c] / n) * 0.7 + 90);
    img.data[k * 4 + 3] = 255 * a;
  }
  oc.putImageData(img, 0, 0);
  // graticule
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
  ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
  ctx.stroke();
  // skin-tone line (about 123° — the "I" line)
  const sk = cbcr(224, 172, 140);
  const ang = Math.atan2(-sk[1], sk[0]);
  ctx.strokeStyle = 'rgba(255,190,140,0.45)';
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R);
  ctx.stroke();
  ctx.drawImage(off, cx - R, cy - R, R * 2, R * 2);
  ctx.font = '9px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [name, rgb] of TARGETS) {
    const [u, v] = cbcr(...rgb);
    const x = cx + (u / 255) * 2 * R, y = cy - (v / 255) * 2 * R;
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.strokeRect(x - 4, y - 4, 8, 8);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText(name, x + (x > cx ? 12 : -12), y);
  }
}

function drawHistogram(ctx, f, W, H) {
  const bins = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  const d = f.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    bins[0][d[i]]++; bins[1][d[i + 1]]++; bins[2][d[i + 2]]++;
    bins[3][Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])]++;
  }
  // scale to the 99th-percentile bin so one flat colour doesn't flatten the rest
  const all = [...bins[0], ...bins[1], ...bins[2]].sort((a, b) => a - b);
  const top = Math.max(1, all[Math.floor(all.length * 0.99)]);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  for (const q of [0.25, 0.5, 0.75]) ctx.fillRect(Math.round(W * q), 0, 1, H);
  ctx.globalCompositeOperation = 'lighter';
  const draw = (b, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let i = 0; i < 256; i++) ctx.lineTo((i / 255) * W, H - Math.min(1, b[i] / top) * (H - 6));
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
  };
  draw(bins[0], 'rgba(255,60,60,0.55)');
  draw(bins[1], 'rgba(60,220,90,0.55)');
  draw(bins[2], 'rgba(70,130,255,0.6)');
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.beginPath();
  for (let i = 0; i < 256; i++) {
    const y = H - Math.min(1, bins[3][i] / top) * (H - 6);
    i ? ctx.lineTo((i / 255) * W, y) : ctx.moveTo(0, y);
  }
  ctx.stroke();
}

/** The scopes. `compact` drops the mode bar's labels for narrow places (inside the colour tab). */
export function Scopes({ compact = false, height }) {
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem(MODE_KEY) || 'waveform'; } catch { return 'waveform'; }
  });
  const wrap = useRef(null);
  const cv = useRef(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const redraw = useRef(() => {});

  useEffect(() => { try { localStorage.setItem(MODE_KEY, mode); } catch {} redraw.current(); }, [mode]);

  useEffect(() => {
    const scratch = document.createElement('canvas');
    let last = 0, timer = 0, raf = 0, unsub = null, poll = 0;
    const paint = () => {
      raf = 0;
      last = performance.now();
      const canvas = cv.current, box = wrap.current;
      if (!canvas || !box) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = Math.max(60, box.clientWidth), H = Math.max(60, box.clientHeight);
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const f = sampleFrame(scratch);
      if (!f) return;
      const m = modeRef.current;
      if (m === 'vector') drawVector(ctx, f, W, H);
      else if (m === 'histogram') drawHistogram(ctx, f, W, H);
      else drawWaveform(ctx, f, W, H, m === 'parade');
    };
    // at most ~12 updates a second; the last frame always lands
    const schedule = () => {
      if (raf || timer) return;
      const wait = 80 - (performance.now() - last);
      if (wait > 0) timer = setTimeout(() => { timer = 0; raf = requestAnimationFrame(paint); }, wait);
      else raf = requestAnimationFrame(paint);
    };
    redraw.current = schedule;
    const attach = () => {
      const p = getPlayer();
      if (!p) return false;
      unsub = p.subscribe(schedule);
      schedule();
      return true;
    };
    if (!attach()) poll = setInterval(() => attach() && clearInterval(poll), 400);
    const ro = new ResizeObserver(schedule);
    if (wrap.current) ro.observe(wrap.current);
    return () => {
      unsub?.();
      clearInterval(poll);
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  return (
    <div className="st-scopes" data-compact={compact || undefined} style={height ? { height } : undefined}>
      <div className="st-scopes-bar">
        <SegmentedControl size="sm" value={mode} onChange={setMode} options={MODES} />
      </div>
      <div ref={wrap} className="st-scopes-view" data-mode={mode}>
        <canvas ref={cv} aria-label={`${MODES.find((m) => m.value === mode)?.label} scope`} role="img" />
      </div>
    </div>
  );
}
