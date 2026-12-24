/*
 * Two AI models that run on the user's device (ONNX Runtime: WebGPU, else the processor), loaded
 * when they are first used and kept in the browser's cache:
 *   depth    Depth Anything V2 Small (Apache-2.0; the bigger ones are not for commercial use)
 *   upscale  Real-ESRGAN general x4 v3 (BSD-3-Clause)
 */

const HF = 'https://huggingface.co';
const DEPTH = `${HF}/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx`;
const FILES = {
  // half precision where the graphics card has it; the 8-bit one is made for the processor
  depth: (gpu) => (gpu === 'f16' ? `${DEPTH}/model_fp16.onnx` : gpu ? `${DEPTH}/model.onnx` : `${DEPTH}/model_int8.onnx`),
  upscale: () => `${HF}/CoderViking/realesr-general-x4v3-onnx/resolve/c6a971706797c7502945a2b4c4274fce4900d4ab/realesr-general-x4v3.onnx`,
};
const CACHE = 'framity-ai-models-1';

async function download(url, onProgress, signal) {
  const cache = await globalThis.caches?.open(CACHE).catch(() => null);
  const have = await cache?.match(url);
  if (have) return new Uint8Array(await have.arrayBuffer());
  const res = await fetch(url, { signal }).catch((e) => {
    if (e.name === 'AbortError') throw e;
    throw new Error('The AI model could not be downloaded. Check the connection and try again');
  });
  if (!res.ok) throw new Error(`The AI model could not be downloaded (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0, parts = [];
  let got = 0;
  for (const reader = res.body.getReader(); ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress?.(total ? got / total : 0.5);
  }
  const blob = new Blob(parts);
  if (total && blob.size < total) throw new Error('The AI model did not download completely');
  await cache?.put(url, new Response(blob)).catch(() => {}); // no room: downloaded again next time
  return new Uint8Array(await blob.arrayBuffer());
}

const loaded = new Map(); // name -> Promise<{ ort, session }>
export function loadModel(name, onProgress, signal) {
  if (!loaded.has(name)) {
    const p = (async () => {
      const ort = await import('onnxruntime-web/webgpu');
      ort.env.wasm.numThreads = 1; // more need cross-origin isolation
      ort.env.logLevel = 'error';
      const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
      const open = async (gpu) => ort.InferenceSession.create(await download(FILES[name](gpu), onProgress, signal), { executionProviders: [gpu ? 'webgpu' : 'wasm'], graphOptimizationLevel: 'all' });
      if (adapter) {
        try {
          return { ort, session: await open(adapter.features.has('shader-f16') ? 'f16' : 'f32'), gpu: true };
        } catch (e) {
          if (e.name === 'AbortError') throw e;
          console.warn(`[nn] ${name} without the graphics card:`, e.message);
        }
      }
      return { ort, session: await open(null), gpu: false };
    })();
    loaded.set(name, p);
    p.catch(() => loaded.delete(name));
  }
  return loaded.get(name);
}

/** float16 bits -> number (for models that answer in half precision). */
function half(h) {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
  return e === 0 ? s * f * 2 ** -24 : e === 31 ? (f ? NaN : s * Infinity) : s * (1 + f / 1024) * 2 ** (e - 15);
}
const floats = (t) => (t.type === 'float16' && t.data instanceof Uint16Array ? Float32Array.from(t.data, half) : t.data);

const canvasOf = (w, h) => new OffscreenCanvas(w, h);

/**
 * Depth of a picture: { w, h, d } with bigger = nearer (the model's own scale: see depthRange).
 * draw(ctx, w, h) puts the picture in; aspect = width / height.
 */
export async function depthOf(model, draw, aspect, side = 322) {
  const to14 = (v) => Math.max(14, Math.round(v / 14) * 14);
  const w = aspect >= 1 ? to14(side * Math.min(aspect, 2.4)) : side, h = aspect >= 1 ? side : to14(side / Math.max(aspect, 1 / 2.4));
  const c = (model.canvas ||= canvasOf(w, h));
  if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h });
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  draw(ctx, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const n = w * h, x = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    x[i] = (data[i * 4] / 255 - 0.485) / 0.229;
    x[n + i] = (data[i * 4 + 1] / 255 - 0.456) / 0.224;
    x[2 * n + i] = (data[i * 4 + 2] / 255 - 0.406) / 0.225;
  }
  const { ort, session } = model;
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, h, w]) });
  const t = out[session.outputNames[0]], d = floats(t), [H, W] = t.dims.slice(-2);
  t.dispose?.();
  return { w: W, h: H, d };
}

/** The nearest and farthest a picture's depth goes, without the odd pixel. */
export function depthRange(d) {
  const some = Float32Array.from({ length: Math.min(8000, d.length) }, (_, i) => d[Math.floor((i * d.length) / Math.min(8000, d.length))]).sort();
  return [some[Math.floor(some.length * 0.01)], some[Math.floor(some.length * 0.99)]];
}

const TILE = 192, PAD = 10, SCALE = 4;
/** A picture (canvas w x h) four times as big, onto `out` (a 2D context) at whatever size that is. */
export async function upscaleInto(model, source, out, onTile) {
  const { ort, session } = model;
  const w = source.width, h = source.height, inner = TILE - 2 * PAD;
  const src = source.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  const big = (model.tile ||= canvasOf(TILE * SCALE, TILE * SCALE)), bctx = big.getContext('2d');
  const kx = out.canvas.width / w, ky = out.canvas.height / h;
  out.imageSmoothingQuality = 'high';
  const nx = Math.ceil(w / inner), ny = Math.ceil(h / inner), n = TILE * TILE;
  for (let ty = 0; ty < ny; ty++) for (let tx = 0; tx < nx; tx++) {
    const x0 = tx * inner - PAD, y0 = ty * inner - PAD, x = new Float32Array(n * 3);
    for (let y = 0, i = 0; y < TILE; y++) {
      const sy = Math.max(0, Math.min(h - 1, y0 + y)) * w;
      for (let q = 0; q < TILE; q++, i++) {
        const s = (sy + Math.max(0, Math.min(w - 1, x0 + q))) * 4;
        x[i] = src[s] / 255;
        x[n + i] = src[s + 1] / 255;
        x[2 * n + i] = src[s + 2] / 255;
      }
    }
    const res = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, TILE, TILE]) });
    const t = res[session.outputNames[0]], y = floats(t), N = n * SCALE * SCALE;
    const img = new ImageData(TILE * SCALE, TILE * SCALE);
    for (let i = 0; i < N; i++) {
      img.data[i * 4] = y[i] * 255 + 0.5;
      img.data[i * 4 + 1] = y[N + i] * 255 + 0.5;
      img.data[i * 4 + 2] = y[2 * N + i] * 255 + 0.5;
      img.data[i * 4 + 3] = 255;
    }
    t.dispose?.();
    bctx.putImageData(img, 0, 0);
    // whole output pixels, so tiles meet without a seam
    const X = tx * inner, Y = ty * inner, a = Math.round(X * kx), b = Math.round(Y * ky);
    const a1 = Math.round(Math.min(w, X + inner) * kx), b1 = Math.round(Math.min(h, Y + inner) * ky);
    out.drawImage(big, (a / kx - x0) * SCALE, (b / ky - y0) * SCALE, ((a1 - a) / kx) * SCALE, ((b1 - b) / ky) * SCALE, a, b, a1 - a, b1 - b);
    await onTile?.((ty * nx + tx + 1) / (nx * ny));
  }
}
