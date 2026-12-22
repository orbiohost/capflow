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
    } else if (p.type === 'angle') strong[p.key] = (Number(base[p.key]) || 0) + 45;
    else if (p.type === 'checkbox') strong[p.key] = base[p.key] ? 0 : 1;
    else if (p.type === 'select' && p.options?.length > 1) strong[p.key] = p.options[1][0];
  }
  return [['default', base], ['strong', strong]];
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

function time(fn, n = 10) {
  const t0 = performance.now();
  for (let i = 0; i < n; i++) fn();
  return (performance.now() - t0) / n;
}

export function GpuParityLab() {
  const [status, setStatus] = useState(null);
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [depth, setDepth] = useState(8);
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
      const ported = GFX.filter((d) => d.wgsl);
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
    } finally {
      get.dispose();
      running.current = false;
      setBusy(false);
    }
  };

  const missing = GFX.filter((d) => !d.wgsl && !d.audio);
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
