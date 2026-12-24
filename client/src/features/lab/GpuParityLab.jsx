'use client';

/*
 * Lab > GPU parity: every effect that has a WGSL version is drawn on both engines (WebGL and
 * WebGPU) from the same test picture, at its default settings and at a stronger setting, and the
 * two results are compared (PSNR over premultiplied RGBA). An effect passes at 45 dB or more:
 * at that point the difference can't be seen. This is the gate for porting effects to WGSL.
 */
import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Play, X } from 'lucide-react';
import { GFX, makeEffect } from '@/features/studio/engine/gfx/effects';
import { createGfxEngine } from '@/features/studio/engine/gfx/engine';
import { gpuStatus, whenGpuReady } from '@/features/studio/engine/gpu/device';
import { createFx } from '@/features/studio/engine/gl';
import { gpuScopes } from '@/features/studio/engine/gpu/scopes';
import { cpuStats } from '@/features/studio/engine/scopeStats';
import { Retimer } from '@/features/studio/engine/retime';
import { makeGpuRetimer } from '@/features/studio/engine/gpu/retime';
import { testSound } from '@/features/studio/engine/soundMath';
import { sortLine } from '@/features/studio/engine/gpu/pixelSort';

const TEST_SOUND = testSound();
import { SHADER_TEMPLATES, compileShader } from '@/features/studio/engine/gpu/customShader';
import { DEFAULT_COLOR } from '@/features/studio/model';
import { Mix, needsMixer } from '@/features/studio/engine/mixer';
import { BLEND_MODES, compositeOp } from '@/features/studio/engine/catalog';

const W = 640, H = 360;
const PASS_DB = 45;
// a "same picture" check only: WebGL skips pixels in big blurs (worst on thin sources such as Edge
// Glow), the compute blur itself is checked exactly against the CPU Gaussian in its own rows
const COMPUTE_DB = 25;

/** A test picture with colour ramps, hard edges, text, soft alpha and a transparent corner. */
function testPicture() {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, W, 0);
  ['#ff2d55', '#ffcc00', '#34c759', '#0a84ff', '#bf5af2'].forEach((col, i, a) => g.addColorStop(i / (a.length - 1), col));
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  const v = x.createLinearGradient(0, 0, 0, H);
  v.addColorStop(0, 'rgba(255,255,255,0.35)');
  v.addColorStop(0.5, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.6)');
  x.fillStyle = v;
  x.fillRect(0, 0, W, H);
  x.fillStyle = '#fff';
  x.font = 'bold 64px system-ui, sans-serif';
  x.fillText('Framity 123', 40, 120);
  for (let i = 0; i < 8; i++) {
    x.fillStyle = i % 2 ? '#111' : '#eee';
    x.fillRect(40 + i * 30, 160, 30, 30);
  }
  x.beginPath();
  x.arc(470, 230, 80, 0, Math.PI * 2);
  x.fillStyle = 'rgba(20, 200, 255, 0.55)';
  x.fill();
  // a transparent corner: effects must keep clean edges on alpha
  x.clearRect(W - 120, H - 90, 120, 90);
  return c;
}

/** The default settings and a stronger one, for the effect. */
function paramSets(def) {
  const base = { ...makeEffect(def.type).params };
  const strong = { ...base };
  for (const p of def.params) {
    if (p.type === 'number' || p.type === 'percent') {
      const max = p.max ?? 100, d = Number(base[p.key]) || 0;
      strong[p.key] = d + (max - d) * 0.15;
    // (not a round angle: a 45° seam runs exactly through pixel centres, where either side is right)
    } else if (p.type === 'angle') strong[p.key] = (Number(base[p.key]) || 0) + 37;
    else if (p.type === 'checkbox') strong[p.key] = base[p.key] ? 0 : 1;
    else if (p.type === 'select' && p.options?.length > 1) strong[p.key] = p.options[1][0];
    // warp handles: moved, or the warp does nothing
    else if (p.at) [strong[`${p.key}X`], strong[`${p.key}Y`]] = [(p.at[0] - 0.4) * 260, (0.55 - p.at[1]) * 170];
    else if (p.type === 'strokes') strong[p.key] = [{ tool: 'push', size: 0.3, pressure: 0.8, pts: [[-0.2, -0.1], [-0.1, 0], [0.05, 0.1]] }, { tool: 'twirl', size: 0.4, pressure: 1, pts: Array(12).fill([0.2, 0.1]) }];
  }
  if (def.type === 'meshWarp') Object.assign(strong, { g1_1X: 140, g1_1Y: 60, g2_3X: -90, g2_3Y: -120 });
  return [['default', base], ['strong', strong]];
}

/* ---- the clip grade (engine/gl.js and gpu/grade.js): one case per feature ---- */

const color = (patch = {}) => ({ ...structuredClone(DEFAULT_COLOR), ...patch });
// a warm, crushed test LUT (17^3): any real .cube goes through the same code
function testLut() {
  const n = 17, data = [];
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    const x = [r, g, b].map((v) => v / (n - 1));
    data.push(Math.round(Math.min(1, x[0] * 1.1 + 0.05) * 255), Math.round(x[1] * 0.95 * 255), Math.round(Math.pow(x[2], 1.3) * 0.85 * 255));
  }
  return { id: 'lab-lut', size: n, data };
}
const mask = (type, extra = {}) => ({ type, x: 0.04, y: -0.03, w: 0.5, h: 0.6, rotation: 15, feather: 0.03, invert: false, ...extra });
const FX = ['glitch', 'vhs', 'grain', 'rgbSplit', 'oldFilm', 'zoomBlur', 'pixelate', 'invert', 'flash', 'mirror', 'vignette', 'spinBlur', 'motionBlur', 'tiltShift',
  'chromatic', 'kaleidoscope', 'fisheye', 'swirl', 'wave', 'ripple', 'jelly', 'neonEdges', 'sketch', 'comic', 'halftone', 'posterize', 'emboss',
  'duotone', 'colorPop', 'rainbow', 'thermal', 'nightVision', 'crt', 'dither', 'bloom', 'shine', 'zoomPulse', 'strobe'];
const MODES = { mirror: 'quad', motionBlur: 'diagonal', kaleidoscope: '8', duotone: 'neon', colorPop: 'blue' };

function gradeCases() {
  const hsl = DEFAULT_COLOR.hsl.map((_, i) => [((i * 37) % 60) - 30, ((i * 23) % 80) - 40, ((i * 53) % 50) - 25]);
  return [
    ['Neutral', { color: color() }],
    ['Basic correction', { color: color({ exposure: 30, contrast: 25, saturation: 40, vibrance: 30, temperature: 30, tint: -20, highlights: -30, shadows: 40, sharpness: 50, vignette: 40, hue: 10, whites: 20, blacks: -20, fade: 15, vignetteMid: 20, vignetteRound: 50, vignetteFeather: -30 }) }],
    ['Colour wheels', { color: color({ wheels: { lift: [0.1, -0.05, 0], gamma: [-0.1, 0.1, 0], gain: [0.05, 0, -0.1] } }) }],
    ['HSL bands', { color: color({ hsl }) }],
    ['Curves', { color: color({ curves: { m: [[0, 0], [0.3, 0.2], [0.7, 0.85], [1, 1]], r: [[0, 0.05], [1, 0.95]], g: [[0, 0], [0.5, 0.55], [1, 1]], b: [[0, 0], [1, 0.9]] } }) }],
    ['Hue curves', { color: color({ hueCurves: { hh: [[0, 0.5], [0.3, 0.7], [1, 0.5]], hs: [[0, 0.5], [0.6, 0.2], [1, 0.5]], ls: [[0, 0.6], [1, 0.4]] } }) }],
    ['HSL secondary', { color: color({ secondary: { on: true, hue: 200, hueRange: 40, satMin: 10, satMax: 100, lumMin: 0, lumMax: 100, soft: 10, exposure: 30, temperature: -20, tint: 10, saturation: 40, hueShift: 20 } }) }],
    ['HSL secondary (matte)', { color: color({ secondary: { on: true, show: true, hue: 30, hueRange: 30 } }) }],
    ['LUT', { color: color({ lutIntensity: 0.8 }), lut: testLut() }],
    ['Chroma key', { color: color(), chroma: { enabled: true, color: '#34c759', tolerance: 0.3, softness: 0.1, spill: 0.5 } }],
    ...['rect', 'ellipse', 'heart', 'star', 'linear'].map((t) => [`Mask: ${t}`, { color: color(), mask: mask(t) }]),
    ['Mask: inverted ellipse', { color: color(), mask: mask('ellipse', { invert: true }) }],
    ['Mask: brush', { color: color(), mask: { type: 'brush', strokes: [{ points: [[0.2, 0.3], [0.5, 0.5], [0.8, 0.4]], size: 0.08, soft: 0.01 }] } }],
    ['Mask: pen path', { color: color(), mask: { type: 'path', feather: 0.02, points: [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.25, ox: 0.1, oy: 0.1 }, { x: 0.7, y: 0.8 }, { x: 0.25, y: 0.7 }] } }],
    ['Mosaic regions', { color: color(), mosaic: [{ x: 0.1, y: 0.1, w: 0.3, h: 0.3, size: 0.05 }, { x: 0.55, y: 0.5, w: 0.3, h: 0.3, size: 0.02 }] }],
    ...FX.map((t) => [`Effect: ${t}`, { color: color(), effects: { [t]: { intensity: 0.7, ...(MODES[t] && { params: { mode: MODES[t] } }) } } }]),
  ];
}

function pixels(canvas) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(canvas, 0, 0, W, H);
  return { data: x.getImageData(0, 0, W, H).data, canvas: c };
}

function psnr(a, b) {
  let se = 0, max = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    se += d * d;
    if (Math.abs(d) > max) max = Math.abs(d);
  }
  const mse = se / a.length;
  return { db: mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse), max };
}

/** A picture of the difference, ×8 so small errors show. */
function diffImage(a, b) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d');
  const img = x.createImageData(W, H);
  for (let i = 0; i < a.length; i += 4) {
    for (let k = 0; k < 3; k++) img.data[i + k] = Math.min(255, Math.abs(a[i + k] - b[i + k]) * 8 + Math.abs(a[i + 3] - b[i + 3]) * 8);
    img.data[i + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  return c.toDataURL();
}

/**
 * For grain and other per-pixel noise: sin() of large numbers is rounded differently by each
 * GPU path, so the noise itself differs pixel by pixel while looking the same. Compare the
 * pictures averaged over 8x8 blocks instead (the look, not the exact noise).
 */
function blockPsnr(a, b, k = 8) {
  const avg = (d) => {
    const out = [];
    for (let y = 0; y + k <= H; y += k) for (let x = 0; x + k <= W; x += k) for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) sum += d[((y + j) * W + x + i) * 4 + c];
      out.push(sum / (k * k));
    }
    return out;
  };
  return psnr(avg(a), avg(b));
}
/** Premultiplied copy of canvas pixels (what the engines blur), as floats 0..255. */
function premul(d) {
  const o = new Float32Array(d.length);
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] / 255;
    o[i] = d[i] * a; o[i + 1] = d[i + 1] * a; o[i + 2] = d[i + 2] * a; o[i + 3] = d[i + 3];
  }
  return o;
}

/** An exact separable Gaussian (sigma = r / 2, taps to 3 sigma, edges clamped), the reference for the compute blur. */
function cpuGaussian(src, r) {
  const sigma = r / 2, n = Math.ceil(sigma * 3);
  const k = Array.from({ length: 2 * n + 1 }, (_, i) => Math.exp(-0.5 * ((i - n) / sigma) ** 2));
  const ks = k.reduce((a, b) => a + b, 0);
  const pass = (a, horiz) => {
    const o = new Float32Array(a.length);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let r0 = 0, g0 = 0, b0 = 0, a0 = 0;
      for (let i = -n; i <= n; i++) {
        const xx = horiz ? Math.min(W - 1, Math.max(0, x + i)) : x, yy = horiz ? y : Math.min(H - 1, Math.max(0, y + i));
        const j = (yy * W + xx) * 4, w = k[i + n];
        r0 += a[j] * w; g0 += a[j + 1] * w; b0 += a[j + 2] * w; a0 += a[j + 3] * w;
      }
      const j = (y * W + x) * 4;
      o[j] = r0 / ks; o[j + 1] = g0 / ks; o[j + 2] = b0 / ks; o[j + 3] = a0 / ks;
    }
    return o;
  };
  return pass(pass(src, true), false);
}

const NOISY = new Set(['vhs', 'grain', 'oldFilm', 'sketch', 'nightVision']);

function time(fn, n = 10) {
  const t0 = performance.now();
  for (let i = 0; i < n; i++) fn();
  return (performance.now() - t0) / n;
}

export function GpuParityLab() {
  const [status, setStatus] = useState(null);
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [depth, setDepth] = useState(() => (typeof location !== 'undefined' && Number(new URLSearchParams(location.search).get('depth'))) || 8);
  const running = useRef(false);

  useEffect(() => {
    whenGpuReady().then(() => setStatus(gpuStatus()));
  }, []);

  const run = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setRows([]);
    const get = createGfxEngine();
    try {
      await whenGpuReady();
      const router = get();
      // ?only=type1,type2 compares just those effects
      const only = new URLSearchParams(location.search).get('only')?.split(',');
      const ported = GFX.filter((d) => (d.wgsl || d.wgslMesh || d.gpuParticles) && (!only || only.includes(d.type)));
      await router.prepare(ported, depth);
      const src = testPicture();
      for (const def of ported) {
        for (const [set, values] of paramSets(def)) {
          // effects that look at the frame (Auto Levels, Audio Spectrum): the test picture and a test sound
          const frame = def.frame?.({ source: src, values, sound: TEST_SOUND, soundTime: 1.25 }) || undefined;
          // effects with a map (another layer, or the frames before and after side by side)
          const map = set === 'strong' && (def.nearPair || def.params.some((p) => p.type === 'layer')) ? src : undefined;
          if (map) for (const p of def.params) if (p.type === 'layer') values[p.key] = 'lab';
          const items = [{ def, values, map, frame: map && def.nearPair ? { pair: true } : frame }];
          const opts = { time: 1.25, unit: H / 1080, depth };
          let row;
          try {
            // Particle World: the 2D canvas version is the reference
            const draw2d = () => {
              const c = document.createElement('canvas');
              c.width = W;
              c.height = H;
              const x = c.getContext('2d');
              x.drawImage(src, 0, 0);
              def.draw(x, values, { ...opts, adjustment: false });
              return c;
            };
            const glRun = () => (def.draw ? draw2d() : router.run(src, items, { ...opts, force: 'webgl' }));
            const gl = pixels(glRun());
            const runs0 = router.webgpu?.computeRuns || 0;
            const gpu = pixels(router.run(src, items, { ...opts, force: 'webgpu' }));
            if (router.webgpu?.skipped) throw new Error('WebGPU left the effect out (its pipeline was not built)');
            // a big blur ran as the compute blur: an exact Gaussian, where WebGL skips pixels (and
            // shows ghost copies), so the two only look alike; the compute rows below check it exactly
            const compute = (router.webgpu?.computeRuns || 0) > runs0;
            // particles: compared premultiplied (their soft edges are mostly transparent, where
            // unpremultiplied colour means little), the 2D canvas rounding its edges its own way
            // thresholded effects (def.parity === 'block'): a last-bit difference flips a pixel a whole step,
            // so they are compared by 8x8 averages, as the noisy grade effects
            // pieces with softened edges (def.smooth): the two APIs place their 4 samples a pixel mirrored
            const byBlocks = def.smooth || def.parity === 'block';
            const { db, max } = def.draw ? psnr(premul(gl.data), premul(gpu.data)) : def.smooth ? blockPsnr(premul(gl.data), premul(gpu.data)) : def.parity === 'block' ? blockPsnr(gl.data, gpu.data) : psnr(gl.data, gpu.data);
            // timings include reading the result back, so both engines finish their work
            const msGl = time(() => pixels(glRun()));
            const msGpu = time(() => pixels(router.run(src, items, { ...opts, force: 'webgpu' })));
            row = { name: def.name, set: compute ? `${set} · compute blur` : byBlocks ? `${set} (8×8 average)` : set, bar: compute ? COMPUTE_DB : PASS_DB, db, max, msGl, msGpu, gl: gl.canvas.toDataURL(), gpu: gpu.canvas.toDataURL(), diff: diffImage(gl.data, gpu.data) };
          } catch (e) {
            row = { name: def.name, set, error: e.message };
          }
          const failed = router.webgpu?.failed.get(def.type);
          if (failed) row = { name: def.name, set, error: `WGSL failed: ${failed}` };
          setRows((r) => [...r, row]);
          await new Promise((r) => setTimeout(r, 0));
        }
      }
      // the GPU mixer against the 2D canvas, for the blend modes both have
      if (!only || only.includes('mixer')) {
        const make = (fn) => {
          const c = document.createElement('canvas');
          c.width = W;
          c.height = H;
          fn(c.getContext('2d'));
          return c;
        };
        const over = make((x) => {
          x.translate(W, 0);
          x.scale(-1, 1);
          x.globalAlpha = 0.8;
          x.drawImage(src, 0, 0);
        });
        for (const [mode, name] of BLEND_MODES.filter(([m]) => !needsMixer(m))) {
          const plain = () => make((x) => {
            x.drawImage(src, 0, 0);
            x.globalCompositeOperation = compositeOp(mode);
            x.drawImage(over, 0, 0);
          });
          const mixed = () => make((x) => {
            x.drawImage(src, 0, 0);
            const mix = Mix.open(router, x, W, H, { pool: {}, key: 0, settings: { bitDepth: depth, floatLayers: true }, seed: 0 });
            mix.blend(over, mode);
            mix.sync(true);
          });
          let row;
          try {
            const a = pixels(plain()), b = pixels(mixed());
            // (premultiplied: the canvas rounds thin colours its own way)
            const { db, max } = psnr(premul(a.data), premul(b.data));
            row = { name: `Blend: ${name}`, set: 'canvas vs GPU mixer', db, max: Math.round(max), msGl: time(() => pixels(plain()), 5), msGpu: time(() => pixels(mixed()), 5), gl: a.canvas.toDataURL(), gpu: b.canvas.toDataURL(), diff: diffImage(a.data, b.data) };
          } catch (e) {
            row = { name: `Blend: ${name}`, set: '', error: e.message };
          }
          setRows((rs) => [...rs, row]);
        }
      }
      // the compute blur against an exact Gaussian on the CPU (three running-sum boxes ~ a Gaussian)
      const gdef = GFX.find((d) => d.type === 'gaussianBlur');
      if (!only || only.includes('computeBlur')) {
        const ref = premul(pixels(src).data);
        for (const r of [40, 120, 300]) {
          let row;
          try {
            const unit = H / 1080;
            const items = [{ def: gdef, values: { blurriness: r / unit, dims: 0 } }];
            const opts = { time: 0, unit, depth, force: 'webgpu' };
            const runs0 = router.webgpu?.computeRuns || 0;
            const gpu = pixels(router.run(src, items, opts));
            if ((router.webgpu?.computeRuns || 0) - runs0 !== 2) throw new Error('the compute blur did not run');
            const want = cpuGaussian(ref, r);
            const got = premul(gpu.data);
            const { db, max } = psnr(want, got);
            const refCanvas = document.createElement('canvas');
            refCanvas.width = W;
            refCanvas.height = H;
            const img = refCanvas.getContext('2d').createImageData(W, H);
            for (let i = 0; i < want.length; i += 4) {
              const a = want[i + 3] / 255;
              for (let c = 0; c < 3; c++) img.data[i + c] = a > 0 ? want[i + c] / a : 0;
              img.data[i + 3] = want[i + 3];
            }
            refCanvas.getContext('2d').putImageData(img, 0, 0);
            const msGl = time(() => pixels(router.run(src, items, { ...opts, force: 'webgl' })));
            const msGpu = time(() => pixels(router.run(src, items, opts)));
            const refPx = pixels(refCanvas);
            row = { name: 'Compute blur', set: `${r} px vs exact Gaussian`, db, max: Math.round(max), msGl, msGpu, gl: refCanvas.toDataURL(), gpu: gpu.canvas.toDataURL(), diff: diffImage(refPx.data, gpu.data) };
          } catch (e) {
            row = { name: 'Compute blur', set: `${r} px`, error: e.message };
          }
          setRows((rs) => [...rs, row]);
          await new Promise((res) => setTimeout(res, 0));
        }
      }
      // Pixel Sort (compute only, no WebGL twin): the same sort done on the CPU, which it must match
      if (!only || only.includes('pixelSort')) {
        const sdef = GFX.find((d) => d.type === 'pixelSort');
        const base = { ...makeEffect('pixelSort').params };
        await router.prepare([sdef], depth);
        for (const [set, values] of [['rows', base], ['rows, reversed', { ...base, reverse: 1 }], ['columns', { ...base, direction: 1 }], ['columns, reversed, 40-100%', { ...base, direction: 1, reverse: 1, lower: 40, upper: 100 }]]) {
          let row;
          try {
            const opts = { time: 0, unit: H / 1080, depth, force: 'webgpu' };
            const gpu = pixels(router.run(src, [{ def: sdef, values }], opts));
            if (router.webgpu?.skipped) throw new Error('WebGPU left the effect out (its pipeline was not built)');
            const ref = pixels(src);
            const out = new Uint8ClampedArray(ref.data);
            const v = !!values.direction;
            const idx = (line, i) => 4 * (v ? i * W + line : line * W + i);
            for (let line = 0; line < (v ? W : H); line++) {
              sortLine(v ? H : W, (i) => Array.from(ref.data.subarray(idx(line, i), idx(line, i) + 4)), (i, c) => out.set(c, idx(line, i)), { lower: values.lower, upper: values.upper, reverse: values.reverse });
            }
            const { db, max } = psnr(out, gpu.data);
            const msGpu = time(() => pixels(router.run(src, [{ def: sdef, values }], opts)), 5);
            row = { name: 'Pixel Sort', set: `${set} (vs the CPU sort)`, db, max, msGl: NaN, msGpu, gpu: gpu.canvas.toDataURL() };
          } catch (e) {
            row = { name: 'Pixel Sort', set, error: e.message };
          }
          setRows((rs) => [...rs, row]);
        }
      }
      // a million particles alive at once (the 2D canvas would draw an even 2% of them)
      const pdef = GFX.find((d) => d.type === 'particles');
      if (!only || only.includes('particles')) {
        let row;
        try {
          const values = { ...makeEffect('particles').params, emitterX: 960, emitterY: 300, rate: 100000, life: 9.999, radius: 300, spread: 360, size: 3, sizeEnd: 1 };
          const items = [{ def: pdef, values }];
          const opts = { time: 10, unit: H / 1080, depth, force: 'webgpu' };
          const gpu = pixels(router.run(src, items, opts));
          const drawn = router.webgpu?.particlesDrawn || 0;
          const msGpu = time(() => pixels(router.run(src, items, opts)), 5);
          row = { name: 'Particle World', set: '1,000,000 alive', ok: drawn >= 999000, text: `${drawn.toLocaleString()} drawn`, max: 0, msGl: NaN, msGpu, gpu: gpu.canvas.toDataURL() };
        } catch (e) {
          row = { name: 'Particle World', set: '1,000,000 alive', error: e.message };
        }
        setRows((rs) => [...rs, row]);
      }
      // retime (Smooth slow-mo / frame blending): two frames of a picture moving, the in-between
      // frame made by both engines
      if (!only || only.includes('retime')) {
        const frame = (dx, dy) => {
          const c = document.createElement('canvas');
          c.width = W;
          c.height = H;
          const x = c.getContext('2d');
          x.fillStyle = '#000';
          x.fillRect(0, 0, W, H);
          x.drawImage(testPicture(), dx, dy);
          return c;
        };
        const fa = frame(0, 0), fb = frame(14, 6);
        let glR = null, gpuR = null;
        try {
          glR = new Retimer();
          gpuR = makeGpuRetimer();
          await gpuR?.s.ready;
        } catch (e) {
          setRows((rs) => [...rs, { name: 'Retime', set: 'start', error: e.message }]);
        }
        if (glR && gpuR) {
          if (gpuR.failed) setRows((rs) => [...rs, { name: 'Retime', set: 'compile', error: gpuR.failed }]);
          else for (const [mode, t] of [['blend', 0.5], ['flow', 0.5], ['flow', 0.3]]) {
            let row;
            try {
              let k = 0;
              const go = (r) => r.render(fa, fb, t, mode, `a${++k}`, `b${k}`);
              const gl = pixels(go(glR));
              const gpu = pixels(go(gpuR));
              const { db, max } = psnr(gl.data, gpu.data);
              const msGl = time(() => pixels(go(glR)), 5);
              const msGpu = time(() => pixels(go(gpuR)), 5);
              row = { name: 'Retime', set: `${mode === 'flow' ? 'optical flow' : 'frame blending'} at ${t}`, db, max, msGl, msGpu, gl: gl.canvas.toDataURL(), gpu: gpu.canvas.toDataURL(), diff: diffImage(gl.data, gpu.data) };
            } catch (e) {
              row = { name: 'Retime', set: mode, error: e.message };
            }
            setRows((rs) => [...rs, row]);
          }
        }
        glR?.gl.getExtension('WEBGL_lose_context')?.loseContext();
        gpuR?.dispose();
      }
      // Custom Shader: every starter template compiles and runs (no WebGL twin: WebGPU only)
      if (!only || only.includes('customShader')) {
        const cdef = GFX.find((d) => d.type === 'customShader');
        for (const t of SHADER_TEMPLATES) {
          let row;
          try {
            const r = await compileShader(t.source);
            if (!r.ok) throw new Error(r.errors.map((e) => `line ${e.line}: ${e.message}`).join('; '));
            const values = { ...makeEffect('customShader').params, source: t.source };
            for (const p of r.params) if (p.type === 'point') [values[`${p.slot}X`], values[`${p.slot}Y`]] = p.def; else values[p.slot] = p.def;
            const items = [{ def: cdef, values }];
            await router.prepare([{ ...cdef, wgsl: cdef.wgslFor(values), wgslFor: undefined }], depth);
            const opts = { time: 0.8, unit: H / 1080, depth, force: 'webgpu' };
            const gpu = pixels(router.run(src, items, opts));
            if (router.webgpu?.skipped) throw new Error('it did not run');
            const msGpu = time(() => pixels(router.run(src, items, opts)));
            const { db } = psnr(pixels(src).data, gpu.data);
            row = { name: 'Custom Shader', set: t.name, ok: true, text: db === Infinity ? 'runs (no change?)' : 'compiles · runs', max: 0, msGl: NaN, msGpu, gl: src.toDataURL(), gpu: gpu.canvas.toDataURL() };
          } catch (e) {
            row = { name: 'Custom Shader', set: t.name, error: e.message };
          }
          setRows((rs) => [...rs, row]);
        }
      }
      // GPU scopes: the counts must equal the CPU's for the same pixels (a 512 px wide picture, so
      // both count the same columns)
      const scopes = gpuScopes();
      if (scopes && (!only || only.includes('scopes'))) {
        await scopes.ready;
        const pic = document.createElement('canvas');
        pic.width = 512;
        pic.height = 288;
        pic.getContext('2d').drawImage(testPicture(), 0, 0, 512, 288);
        const f = { data: pic.getContext('2d').getImageData(0, 0, 512, 288).data, w: 512, h: 288 };
        const flat = (st) => [...(st.chans || []), ...(st.bins || []), ...(st.dens ? [st.dens, st.col] : [])].flatMap((a) => Array.from(a, Math.round));
        for (const mode of ['waveform', 'parade', 'vector', 'histogram']) {
          let row;
          try {
            const t0 = performance.now();
            const want = flat(cpuStats(mode, f));
            const msGl = performance.now() - t0;
            const t1 = performance.now();
            const st = await scopes.analyse(pic, mode);
            const msGpu = performance.now() - t1;
            if (!st) throw new Error('the GPU count did not run');
            const got = flat(st);
            let off = 0, sum = 0;
            for (let i = 0; i < want.length; i++) {
              off += Math.abs(want[i] - (got[i] || 0));
              sum += want[i];
            }
            const share = sum ? off / sum : 0;
            row = { name: 'Scopes', set: mode, ok: share <= 0.001, text: off ? `${(100 - share * 100).toFixed(3)} % same` : 'identical', max: off, msGl, msGpu };
          } catch (e) {
            row = { name: 'Scopes', set: mode, error: e.message };
          }
          setRows((rs) => [...rs, row]);
        }
      }
      // the clip grade: every colour tool, key, mask and Basic effect
      const fx = createFx();
      await fx?.prepare();
      if (fx?.webgpu?.failed) setRows((r) => [...r, { name: 'Clip grade', set: 'compile', error: fx.webgpu.failed }]);
      else if (fx && (!only || only.includes('grade'))) {
        const src = testPicture();
        for (const [name, opts] of gradeCases()) {
          let row;
          try {
            const o = { ...opts, time: 1.37 };
            const gl = pixels(fx.process(src, W, H, { ...o, force: 'webgl' }));
            const gpu = pixels(fx.process(src, W, H, { ...o, force: 'webgpu' }));
            if (fx.backend !== 'webgpu') throw new Error('the WebGPU grade did not run');
            const noisy = NOISY.has(name.replace('Effect: ', ''));
            const { db, max } = noisy ? blockPsnr(gl.data, gpu.data) : psnr(gl.data, gpu.data);
            const msGl = time(() => pixels(fx.process(src, W, H, { ...o, force: 'webgl' })));
            const msGpu = time(() => pixels(fx.process(src, W, H, { ...o, force: 'webgpu' })));
            row = { name: `Grade · ${name}`, set: noisy ? 'clip (noise: 8×8 average)' : 'clip', db, max, msGl, msGpu, gl: gl.canvas.toDataURL(), gpu: gpu.canvas.toDataURL(), diff: diffImage(gl.data, gpu.data) };
          } catch (e) {
            row = { name: `Grade · ${name}`, set: 'clip', error: e.message };
          }
          setRows((r) => [...r, row]);
          await new Promise((r) => setTimeout(r, 0));
        }
      }
      fx?.dispose();
    } finally {
      get.dispose();
      running.current = false;
      setBusy(false);
    }
  };

  const missing = GFX.filter((d) => !d.wgsl && !d.wgslMesh && !d.wgslFor && !d.gpuParticles && !d.gpuSort && !d.canvas2d && !d.audio && !d.time);
  const pass = (r) => !r.error && (r.ok ?? r.db >= (r.bar ?? PASS_DB));
  const passed = rows.filter(pass).length;

  return (
    <div className="font-apple mx-auto max-w-6xl px-4 py-10 text-white">
      <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">GPU parity</h1>
      <p className="mt-2 text-[14px] text-white/55 max-w-2xl">
        Each effect that has a WebGPU (WGSL) version is drawn on both engines and compared. {PASS_DB} dB or more passes: the two
        pictures look the same.
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-3 text-[13px]">
        <span className="rounded-full bg-white/[0.06] px-3 py-1">
          {status ? (status.on ? `WebGPU: ${[status.adapter?.vendor, status.adapter?.architecture, status.adapter?.description].filter(Boolean).join(' · ') || 'on'}` : `WebGPU off: ${status.reason}`) : 'Starting WebGPU…'}
        </span>
        <label className="flex items-center gap-2 text-white/70">
          Bit depth
          <select className="rounded bg-white/10 px-2 py-1" value={depth} onChange={(e) => setDepth(Number(e.target.value))} disabled={busy}>
            <option value={8}>8 bit</option>
            <option value={16}>16 bit</option>
            <option value={32}>32 bit</option>
          </select>
        </label>
        <button type="button" onClick={run} disabled={busy || !status?.on} className="inline-flex items-center gap-2 rounded-full bg-white text-black px-4 py-1.5 font-medium disabled:opacity-40">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />} Run the comparison
        </button>
        {rows.length > 0 && <span className="text-white/60" data-testid="parity-summary">{passed} / {rows.length} pass</span>}
      </div>

      {rows.length > 0 && (
        <table className="mt-6 w-full text-[13px]">
          <caption className="caption-bottom pt-3 text-left text-[12px] text-white/40">
            Compute blur rows show the exact CPU Gaussian in place of WebGL. Rows marked “compute blur” pass at {COMPUTE_DB} dB:
            above 24 px WebGPU blurs every pixel, while WebGL skips some (so they are only alike); the compute blur rows check it exactly.
          </caption>
          <thead className="text-left text-white/45">
            <tr>
              <th className="py-2 pr-3 font-medium">Effect</th>
              <th className="pr-3 font-medium">Setting</th>
              <th className="pr-3 font-medium">PSNR</th>
              <th className="pr-3 font-medium">Max diff</th>
              <th className="pr-3 font-medium">WebGL ms</th>
              <th className="pr-3 font-medium">WebGPU ms</th>
              <th className="font-medium">WebGL · WebGPU · difference ×8</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const ok = pass(r);
              return (
                <tr key={i} className="border-t border-white/[0.06] align-top" data-parity={ok ? 'pass' : 'fail'}>
                  <td className="py-2 pr-3">
                    <span className="inline-flex items-center gap-1.5">
                      {ok ? <Check className="w-4 h-4 text-emerald-400" /> : <X className="w-4 h-4 text-rose-400" />}
                      {r.name}
                    </span>
                  </td>
                  <td className="pr-3 text-white/60">{r.set}</td>
                  {r.error ? (
                    <td colSpan={5} className="text-rose-300 whitespace-pre-wrap font-mono text-[11px]">{r.error}</td>
                  ) : (
                    <>
                      <td className="pr-3 tabular-nums">{r.text || (r.db === Infinity ? 'identical' : `${r.db.toFixed(1)} dB`)}</td>
                      <td className="pr-3 tabular-nums">{r.max}</td>
                      <td className="pr-3 tabular-nums">{Number.isFinite(r.msGl) ? r.msGl.toFixed(1) : '–'}</td>
                      <td className="pr-3 tabular-nums">{r.msGpu.toFixed(1)}</td>
                      <td className="flex gap-1 py-1">
                        {[r.gl, r.gpu, r.diff].filter(Boolean).map((u, k) => <img key={k} src={u} alt="" className="w-40 rounded bg-[repeating-conic-gradient(#333_0_25%,#222_0_50%)] bg-[length:12px_12px]" />)}
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <p className="mt-8 text-[12px] text-white/40">
        WebGL only so far ({missing.length}): {missing.map((d) => d.name).join(', ')}
      </p>
    </div>
  );
}
