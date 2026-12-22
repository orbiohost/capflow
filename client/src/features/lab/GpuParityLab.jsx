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
import { DEFAULT_COLOR } from '@/features/studio/model';

const W = 640, H = 360;
const PASS_DB = 45;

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
  }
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
      const ported = GFX.filter((d) => (d.wgsl || d.wgslMesh) && (!only || only.includes(d.type)));
      await router.prepare(ported, depth);
      const src = testPicture();
      for (const def of ported) {
        for (const [set, values] of paramSets(def)) {
          const items = [{ def, values }];
          const opts = { time: 1.25, unit: H / 1080, depth };
          let row;
          try {
            const gl = pixels(router.run(src, items, { ...opts, force: 'webgl' }));
            const gpu = pixels(router.run(src, items, { ...opts, force: 'webgpu' }));
            if (router.webgpu?.skipped) throw new Error('WebGPU left the effect out (its pipeline was not built)');
            const { db, max } = psnr(gl.data, gpu.data);
            // timings include reading the result back, so both engines finish their work
            const msGl = time(() => pixels(router.run(src, items, { ...opts, force: 'webgl' })));
            const msGpu = time(() => pixels(router.run(src, items, { ...opts, force: 'webgpu' })));
            row = { name: def.name, set, db, max, msGl, msGpu, gl: gl.canvas.toDataURL(), gpu: gpu.canvas.toDataURL(), diff: diffImage(gl.data, gpu.data) };
          } catch (e) {
            row = { name: def.name, set, error: e.message };
          }
          const failed = router.webgpu?.failed.get(def.type);
          if (failed) row = { name: def.name, set, error: `WGSL failed: ${failed}` };
          setRows((r) => [...r, row]);
          await new Promise((r) => setTimeout(r, 0));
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

  const missing = GFX.filter((d) => !d.wgsl && !d.wgslMesh && !d.audio && !d.time);
  const passed = rows.filter((r) => !r.error && r.db >= PASS_DB).length;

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
              const ok = !r.error && r.db >= PASS_DB;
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
                      <td className="pr-3 tabular-nums">{r.db === Infinity ? 'identical' : `${r.db.toFixed(1)} dB`}</td>
                      <td className="pr-3 tabular-nums">{r.max}</td>
                      <td className="pr-3 tabular-nums">{r.msGl.toFixed(1)}</td>
                      <td className="pr-3 tabular-nums">{r.msGpu.toFixed(1)}</td>
                      <td className="flex gap-1 py-1">
                        {[r.gl, r.gpu, r.diff].map((u, k) => <img key={k} src={u} alt="" className="w-40 rounded bg-[repeating-conic-gradient(#333_0_25%,#222_0_50%)] bg-[length:12px_12px]" />)}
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
