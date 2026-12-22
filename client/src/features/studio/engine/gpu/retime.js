/*
 * The WebGPU twin of the Retimer in engine/retime.js (frame blending and optical flow for Smooth
 * slow-mo, morph cuts and Frame blending): the same passes in WGSL (luma pyramid, symmetric
 * coarse-to-fine block matching, edge-aware smoothing, warp and mix) on the shared WebGPU device,
 * so it needs no WebGL context of its own. Same interface: render() returns this.canvas, drawn by
 * the caller right away.
 *
 * Every pass works in "image uv" ((0,0) = top-left), which is also WebGPU's framebuffer order, so
 * unlike the WebGL version nothing is flipped for the canvas.
 */
import { gpuDevice } from './device';
import { markActivity, perfProfile } from '../perf';

const HEAD = /* wgsl */ `
struct P { size: vec2f, lod: f32, t: f32, hasPrev: f32, lambda: f32, radius: f32, mode: f32 };
@group(0) @binding(0) var<uniform> u: P;
@group(0) @binding(1) var samp: sampler;
struct VOut { @builtin(position) pos: vec4f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  let xy = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  var o: VOut;
  o.pos = vec4f(xy, 0.0, 1.0);
  return o;
}
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
`;

const LUMA = `${HEAD}
@group(0) @binding(2) var t_a: texture_2d<f32>;
@group(0) @binding(3) var t_b: texture_2d<f32>;
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let uv = v.pos.xy / u.size;
  return vec4f(luma(textureSampleLevel(t_a, samp, uv, u.lod).rgb), luma(textureSampleLevel(t_b, samp, uv, u.lod).rgb), 0.0, 1.0);
}`;

const SEARCH = `${HEAD}
@group(0) @binding(2) var t_pyr: texture_2d<f32>;
@group(0) @binding(3) var t_prev: texture_2d<f32>;
fn cost(uv: vec2f, v: vec2f, px: vec2f) -> f32 {
  let pa = uv - u.t * v;
  let pb = uv + (1.0 - u.t) * v;
  var c = 0.0;
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      let d = vec2f(f32(i), f32(j)) * px * 1.25;
      c += abs(textureSampleLevel(t_pyr, samp, pa + d, u.lod).r - textureSampleLevel(t_pyr, samp, pb + d, u.lod).g);
    }
  }
  // looking outside the picture is never a good match
  let oa = max(vec2f(0.0), abs(pa - 0.5) - 0.5);
  let ob = max(vec2f(0.0), abs(pb - 0.5) - 0.5);
  return c / 25.0 + (oa.x + oa.y + ob.x + ob.y) * 2.0;
}
// gently prefer less motion, so flat areas stay still
fn prior(v: vec2f, px: vec2f) -> f32 { return u.lambda * 0.08 * length(v / px); }
@fragment fn fs(vo: VOut) -> @location(0) vec4f {
  let uv = vo.pos.xy / u.size;
  let px = 1.0 / u.size;
  let has = u.hasPrev > 0.5;
  // (read always, ignored when there is no coarser level)
  let prev0 = textureSampleLevel(t_prev, samp, uv, 0.0).rg;
  let v0 = select(vec2f(0.0), prev0, has);
  var bv = v0;
  var best = cost(uv, v0, px) + prior(v0, px);
  if (has) {
    for (var k = 0; k < 8; k++) {
      let a = f32(k) * 0.785398;
      let vc = textureSampleLevel(t_prev, samp, uv + vec2f(cos(a), sin(a)) * px * 3.0, 0.0).rg;
      let c = cost(uv, vc, px) + prior(vc, px) + u.lambda * 0.5 * length((vc - v0) / px);
      if (c < best) { best = c; bv = vc; }
    }
  }
  let cz = cost(uv, vec2f(0.0), px) + u.lambda * 0.5 * length(v0 / px);
  if (cz < best) { best = cz; bv = vec2f(0.0); }
  let centre = bv;
  let rad = i32(u.radius);
  for (var j = -6; j <= 6; j++) {
    for (var i = -6; i <= 6; i++) {
      if (abs(i) > rad || abs(j) > rad || (i == 0 && j == 0)) { continue; }
      let st = vec2f(f32(i), f32(j));
      let v = centre + st * px;
      let c = cost(uv, v, px) + prior(v, px) + u.lambda * length(st);
      if (c < best) { best = c; bv = v; }
    }
  }
  let c0 = cost(uv, bv, px);
  let cx0 = cost(uv, bv - vec2f(px.x, 0.0), px);
  let cx1 = cost(uv, bv + vec2f(px.x, 0.0), px);
  let cy0 = cost(uv, bv - vec2f(0.0, px.y), px);
  let cy1 = cost(uv, bv + vec2f(0.0, px.y), px);
  let dx = clamp((cx0 - cx1) / max(1e-5, 2.0 * (cx0 + cx1 - 2.0 * c0)), -0.5, 0.5);
  let dy = clamp((cy0 - cy1) / max(1e-5, 2.0 * (cy0 + cy1 - 2.0 * c0)), -0.5, 0.5);
  return vec4f(bv + vec2f(dx, dy) * px, c0, 1.0);
}`;

const SMOOTH = `${HEAD}
@group(0) @binding(2) var t_flow: texture_2d<f32>;
@group(0) @binding(3) var t_pyr: texture_2d<f32>;
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let p = vec2i(v.pos.xy);
  let hi = vec2i(u.size) - 1;
  let uv = v.pos.xy / u.size;
  let lc = textureSampleLevel(t_pyr, samp, uv, u.lod).r;
  var acc = vec2f(0.0);
  var wsum = 0.0;
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      let q = clamp(p + vec2i(i, j), vec2i(0), hi);
      let f = textureLoad(t_flow, q, 0);
      let l = textureSampleLevel(t_pyr, samp, (vec2f(q) + 0.5) / u.size, u.lod).r;
      let w = exp(-abs(l - lc) * 16.0 - f32(i * i + j * j) * 0.15) / (0.008 + f.b);
      acc += f.rg * w;
      wsum += w;
    }
  }
  let c = textureLoad(t_flow, p, 0);
  return vec4f(acc / max(1e-6, wsum), c.b, 1.0);
}`;

const WARP = `${HEAD}
@group(0) @binding(2) var t_a: texture_2d<f32>;
@group(0) @binding(3) var t_b: texture_2d<f32>;
@group(0) @binding(4) var t_flow: texture_2d<f32>;
fn inside(p: vec2f) -> f32 { return step(0.0, p.x) * step(p.x, 1.0) * step(0.0, p.y) * step(p.y, 1.0); }
@fragment fn fs(vo: VOut) -> @location(0) vec4f {
  let uv = vo.pos.xy / u.size;
  let fa = textureSampleLevel(t_a, samp, uv, 0.0);
  let fb = textureSampleLevel(t_b, samp, uv, 0.0);
  let blended = mix(fa, fb, u.t);
  let v = textureSampleLevel(t_flow, samp, uv, 0.0).rg;
  if (u.mode < 0.5) { return vec4f(blended.rgb, 1.0); }
  let pa = uv - u.t * v;
  let pb = uv + (1.0 - u.t) * v;
  let ca = textureSampleLevel(t_a, samp, clamp(pa, vec2f(0.0), vec2f(1.0)), 0.0);
  let cb = textureSampleLevel(t_b, samp, clamp(pb, vec2f(0.0), vec2f(1.0)), 0.0);
  let ia = inside(pa);
  let ib = inside(pb);
  // a pixel that comes from outside one frame is taken from the other one only
  let wb = select(select(select(u.t, 0.0, ia > 0.5), 1.0, ib > 0.5), u.t, ia * ib > 0.5);
  let warped = mix(ca, cb, wb);
  // poor match (occlusion, motion too big): blend instead of tearing the picture
  let err = abs(luma(ca.rgb) - luma(cb.rgb));
  let conf = 1.0 - smoothstep(0.1, 0.32, err);
  return vec4f(mix(blended.rgb, warped.rgb, conf), 1.0);
}`;

// one mip level from the one above (a 2x2 mean: the bilinear sample between four texels)
const MIP = /* wgsl */ `
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var t_src: texture_2d<f32>;
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  let xy = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  var o: VOut;
  o.pos = vec4f(xy, 0.0, 1.0);
  o.uv = vec2f(xy.x * 0.5 + 0.5, 0.5 - xy.y * 0.5);
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f { return textureSampleLevel(t_src, samp, v.uv, 0.0); }`;

const PASSES = { LUMA, SEARCH, SMOOTH, WARP, MIP };

const shared = new WeakMap(); // device -> { pipes: Map(name|format), ready: Promise }

function pipelines(device, canvasFormat) {
  let s = shared.get(device);
  if (s) return s;
  s = { pipes: new Map() };
  shared.set(device, s);
  const want = [['LUMA', 'rgba8unorm'], ['SEARCH', 'rgba16float'], ['SMOOTH', 'rgba16float'], ['WARP', canvasFormat], ['MIP', 'rgba8unorm']];
  s.ready = Promise.all(
    want.map(async ([name, format]) => {
      const module = device.createShaderModule({ code: PASSES[name], label: `retime ${name}` });
      const info = await module.getCompilationInfo?.();
      const errors = info?.messages?.filter((m) => m.type === 'error') || [];
      if (errors.length) throw new Error(`${name}: ${errors.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join('; ')}`);
      const p = await device.createRenderPipelineAsync({
        label: `retime ${name}`,
        layout: 'auto',
        vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint: 'fs', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });
      s.pipes.set(name, p);
    }),
  ).then(
    () => (s.ok = true),
    (e) => {
      s.error = e.message || String(e);
      console.error('[webgpu] retime:', s.error);
    },
  );
  return s;
}

const mipCount = (w, h) => Math.floor(Math.log2(Math.max(w, h))) + 1;

export class GpuRetimer {
  constructor(gpu) {
    this.gpu = gpu;
    this.device = gpu.device;
    this.s = pipelines(this.device, gpu.format);
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('webgpu');
    if (!this.ctx) throw new Error('no WebGPU canvas context');
    this.ctx.configure({ device: this.device, format: gpu.format, alphaMode: 'opaque' });
    this.samp = this.device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.flowOk = true;
    this.lost = false;
    this.texA = this.texB = null;
    this.keyA = this.keyB = null;
    this.srcW = this.srcH = 0;
    this.pyr = null;
    this.flows = [];
    this.field = null;
    this.lastKey = null;
    this.flowBase = perfProfile().flowBase;
    this.base = 0;
    this.coarsest = 40;
    this.maxLevels = 6;
    this.coarseRadius = 5;
    this.bufs = [];
  }

  /** Are the shaders built (render() falls back to WebGL until then)? */
  get ready() {
    return !!this.s.ok;
  }

  get failed() {
    return this.s.error || null;
  }

  ubuf(i, vals) {
    let b = this.bufs[i];
    if (!b) b = this.bufs[i] = this.device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.device.queue.writeBuffer(b, 0, new Float32Array([vals.size[0], vals.size[1], vals.lod || 0, vals.t || 0, vals.hasPrev || 0, vals.lambda || 0, vals.radius || 0, vals.mode || 0]));
    return b;
  }

  texture(w, h, format, mips = 1) {
    return this.device.createTexture({
      size: [w, h],
      format,
      mipLevelCount: mips,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST,
    });
  }

  /** One full-screen pass into `view`. textures: views (or textures) for bindings 2, 3, ... */
  pass(enc, name, view, n, vals, textures) {
    const pipe = this.s.pipes.get(name);
    const entries = [];
    if (name !== 'MIP') entries.push({ binding: 0, resource: { buffer: this.ubuf(n, vals) } });
    entries.push({ binding: 1, resource: this.samp });
    textures.forEach((t, i) => entries.push({ binding: 2 + i, resource: t instanceof GPUTexture ? t.createView() : t }));
    const p = enc.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', clearValue: [0, 0, 0, 1], storeOp: 'store' }] });
    p.setPipeline(pipe);
    p.setBindGroup(0, this.device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries }));
    p.draw(3);
    p.end();
  }

  /** Fill mip levels 1.. of an rgba8 texture from level 0. */
  mips(enc, tex) {
    for (let l = 1; l < tex.mipLevelCount; l++) {
      const src = tex.createView({ baseMipLevel: l - 1, mipLevelCount: 1 });
      this.pass(enc, 'MIP', tex.createView({ baseMipLevel: l, mipLevelCount: 1 }), 0, null, [src]);
    }
  }

  upload(which, img, w, h) {
    let t = this[which];
    if (!t || t.width !== w || t.height !== h) {
      t?.destroy();
      t = this[which] = this.texture(w, h, 'rgba8unorm', mipCount(w, h));
    }
    this.device.queue.copyExternalImageToTexture({ source: img }, { texture: t }, [w, h]);
    const enc = this.device.createCommandEncoder();
    this.mips(enc, t);
    this.device.queue.submit([enc.finish()]);
  }

  ensureTargets(w, h, base) {
    if (this.pyr && this.srcW === w && this.srcH === h && this.base === base) return;
    this.srcW = w;
    this.srcH = h;
    this.base = base;
    const k = Math.min(1, base / Math.max(w, h));
    const fw = Math.max(8, Math.round(w * k)), fh = Math.max(8, Math.round(h * k));
    this.pyr?.tex.destroy();
    for (const lv of this.flows) for (const t of lv.pair) t.destroy();
    const levels = Math.max(1, Math.min(this.maxLevels, Math.floor(Math.log2(Math.max(fw, fh) / this.coarsest)) + 1));
    this.pyr = { tex: this.texture(fw, fh, 'rgba8unorm', mipCount(fw, fh)), w: fw, h: fh, levels };
    this.flows = [];
    for (let l = 0; l < levels; l++) {
      const lw = Math.max(1, fw >> l), lh = Math.max(1, fh >> l);
      this.flows.push({ pair: [0, 1].map(() => this.texture(lw, lh, 'rgba16float')), w: lw, h: lh });
    }
  }

  /** Motion field for time t between the uploaded frames: the finest level's texture. */
  estimate(t) {
    const { pyr, flows } = this;
    const enc = this.device.createCommandEncoder();
    let n = 1;
    this.pass(enc, 'LUMA', pyr.tex.createView({ baseMipLevel: 0, mipLevelCount: 1 }), n++, { size: [pyr.w, pyr.h], lod: Math.max(0, Math.log2(this.srcW / pyr.w)) }, [this.texA, this.texB]);
    this.mips(enc, pyr.tex);
    let prev = null;
    for (let l = flows.length - 1; l >= 0; l--) {
      const lv = flows[l];
      const [a, b] = lv.pair;
      this.pass(enc, 'SEARCH', a.createView(), n++, {
        size: [lv.w, lv.h], lod: l, t, hasPrev: prev ? 1 : 0, lambda: 0.004,
        radius: l === flows.length - 1 ? Math.min(6, this.coarseRadius) : 2,
      }, [pyr.tex, prev || b]);
      this.pass(enc, 'SMOOTH', b.createView(), n++, { size: [lv.w, lv.h], lod: l }, [a, pyr.tex]);
      prev = b;
    }
    this.device.queue.submit([enc.finish()]);
    return prev;
  }

  warp(t, field) {
    const enc = this.device.createCommandEncoder();
    this.pass(enc, 'WARP', this.ctx.getCurrentTexture().createView(), 0, { size: [this.srcW, this.srcH], t, mode: field ? 1 : 0 }, [this.texA, this.texB, field || this.flows[0]?.pair[1] || this.texA]);
    this.device.queue.submit([enc.finish()]);
  }

  /** Same contract as Retimer.render (engine/retime.js). */
  render(a, b, t, mode, keyA, keyB, scale = 1) {
    if (!this.ready) return null;
    const w = a.videoWidth || a.displayWidth || a.width, h = a.videoHeight || a.displayHeight || a.height;
    if (!w || !h) return null;
    const flow = mode === 'flow';
    const base = Math.max(128, Math.round(this.flowBase * scale));
    const key = `${keyA}|${keyB}|${Math.round(t * 1000)}|${flow ? base : 0}|${w}x${h}`;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    // same frame again: only the last pass (a WebGPU canvas is redrawn every time it's shown)
    if (key === this.lastKey) {
      this.warp(t, this.field);
      return this.canvas;
    }
    if (keyA != null && keyA === this.keyB && keyB !== this.keyA) {
      [this.texA, this.texB] = [this.texB, this.texA];
      [this.keyA, this.keyB] = [this.keyB, this.keyA];
    }
    if (keyA == null || keyA !== this.keyA || this.srcW !== w || this.srcH !== h) {
      this.upload('texA', a, w, h);
      this.keyA = keyA;
    }
    if (keyB == null || keyB !== this.keyB || this.srcW !== w || this.srcH !== h) {
      this.upload('texB', b, w, h);
      this.keyB = keyB;
    }
    this.ensureTargets(w, h, base);
    this.field = flow ? this.estimate(t) : null;
    markActivity('retime', flow ? 'Optical flow' : 'Frame blending');
    this.warp(t, this.field);
    this.lastKey = key;
    return this.canvas;
  }

  dispose() {
    for (const tex of [this.texA, this.texB, this.pyr?.tex, ...this.flows.flatMap((l) => l.pair)]) tex?.destroy();
    for (const b of this.bufs) b.destroy();
    this.ctx.unconfigure?.();
    this.lost = true;
  }
}

/** A WebGPU retimer if the device is up (null otherwise: the caller keeps WebGL). */
export function makeGpuRetimer() {
  const gpu = gpuDevice();
  if (!gpu) return null;
  try {
    return new GpuRetimer(gpu);
  } catch (e) {
    console.warn('[webgpu] retimer:', e.message);
    return null;
  }
}
