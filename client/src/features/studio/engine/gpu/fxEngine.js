/*
 * The WebGPU twin of the WebGL effect engine (gfx/engine.js): same run() contract, same pass model.
 * An effect runs here when it has `wgsl` passes (see gpu/wgsl.js for how they are written); the
 * router in gfx/engine.js sends a layer's stack here only when every effect in it can run here
 * and its pipelines are built, otherwise to WebGL. So this engine never draws a frame that is
 * missing an effect, and never makes playback wait for a shader to compile.
 *
 * Pixels stay premultiplied; 16 / 32 bit projects ping-pong in rgba16float (rgba32float only
 * where the GPU can filter it). The result is drawn to this engine's own WebGPU canvas, which the
 * 2D compositor reads with drawImage, as it reads the WebGL engine's canvas.
 */
import { gpuDevice, onDeviceLost, recoverGpu } from './device';

/** An effect's WGSL passes: its own, or (Custom Shader) the ones its values give. */
const passesOf = (def, values) => (def.wgslFor ? def.wgslFor(values) : def.wgsl);

// Custom Shaders that took the GPU down: left out for the rest of the session
const BAD_KEY = 'studio.webgpu.badShaders';
const bad = new Set((() => {
  try {
    return JSON.parse(sessionStorage.getItem(BAD_KEY) || '[]');
  } catch {
    return [];
  }
})());
const inFlight = new Map(); // device -> Set of custom shader keys whose work hasn't finished
if (typeof window !== 'undefined') {
  onDeviceLost((device) => {
    const keys = inFlight.get(device);
    if (!keys?.size) return;
    for (const k of keys) bad.add(k);
    try {
      sessionStorage.setItem(BAD_KEY, JSON.stringify([...bad]));
    } catch {}
    console.warn('[webgpu] a Custom Shader took the GPU down; it is left out from now on');
    // that was the shader, not the GPU: a new device, so everything else stays on WebGPU
    setTimeout(() => recoverGpu(), 300);
  });
}

/** Why a Custom Shader source doesn't run here (null when it does or hasn't been tried). */
export function shaderProblem(key, device = gpuDevice()?.device) {
  if (bad.has(key)) return 'It stopped the GPU (an endless or very long loop?), so it is switched off in this tab. Change the shader to try it again';
  const s = device && shared.get(device);
  return s?.failed.get(key) || null;
}
import { COPY_BODY, passModule, uniformLayout } from './wgsl';
import { particlePipeline, particleUniforms } from './particles';
import { encodeSort, sortPipeline } from './pixelSort';
import { boxMargin, boxPipeline, encodeBoxes, gaussBoxes, scratchFormat } from './compute';

const hexToRgb = (hex) => {
  const h = String(hex || '#000000').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

/* ---- pipelines: one per (shader, target format), shared by every engine on the device ---- */

const shared = new WeakMap(); // device -> { layout, sampler, pipelines: Map, failed: Set }
function deviceShared(device) {
  let s = shared.get(device);
  if (s) return s;
  const tex = (binding) => ({ binding, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } });
  const bgl = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      tex(2), tex(3), tex(4), tex(5),
    ],
  });
  s = {
    bgl,
    layout: device.createPipelineLayout({ bindGroupLayouts: [bgl] }),
    sampler: device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' }),
    pipelines: new Map(), // key -> { pipeline } | { promise } | { error }
    layouts: new Map(), // pass -> uniform layout
    failed: new Map(), // effect type -> message
  };
  shared.set(device, s);
  return s;
}

/** A pass's uniform layout and its whole WGSL module, worked out once. */
const layoutOf = (s, def, pass) => {
  let l = s.layouts.get(pass);
  if (!l) {
    l = uniformLayout(def, pass);
    l.code = passModule(l, pass.fs);
    s.layouts.set(pass, l);
  }
  return l;
};

/** Start building a pipeline (async: never blocks). Returns its cache entry. */
function build(device, s, code, format, label) {
  const key = `${format}\n${code}`;
  let e = s.pipelines.get(key);
  if (e) return e;
  e = {};
  s.pipelines.set(key, e);
  const module = device.createShaderModule({ code, label });
  e.promise = (async () => {
    const info = await module.getCompilationInfo?.();
    const errors = info?.messages?.filter((m) => m.type === 'error') || [];
    if (errors.length) throw new Error(errors.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join('\n'));
    return device.createRenderPipelineAsync({
      label,
      layout: s.layout,
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
    });
  })().then(
    (pipeline) => {
      e.pipeline = pipeline;
    },
    (err) => {
      e.error = err;
      console.error(`[webgpu] ${label} did not compile:`, err.message || err);
    },
  );
  return e;
}

// meshes (Puppet): vertices in canvas pixels with a clip-space depth, sampling the effect's input.
// The mesh's uv and depth follow WebGL (v from the bottom, z in -1..1), so they are turned here.
const MESH_WGSL = /* wgsl */ `
struct M { res: vec2f, pad: vec2f };
@group(0) @binding(0) var<uniform> m: M;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var t_tex: texture_2d<f32>;
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) light: f32 };
@vertex fn vs(@location(0) p: vec3f, @location(1) uv: vec2f, @location(2) more: vec2f) -> VOut {
  var o: VOut;
  o.light = more.y;
  o.pos = vec4f(p.x / m.res.x * 2.0 - 1.0, 1.0 - p.y / m.res.y * 2.0, p.z * 0.5 + 0.5, 1.0) * more.x;
  o.uv = vec2f(uv.x, 1.0 - uv.y);
  return o;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let c = textureSampleLevel(t_tex, samp, v.uv, 0.0);
  if (v.light == 1.0) { return c; }
  return vec4f(min(c.rgb * v.light, vec3f(c.a)), c.a);
}
`;

// 4 samples a pixel for pieces with edges inside the frame (32 bit can't be)
const samplesOf = (def, format) => (def.smooth && format !== 'rgba32float' ? 4 : 1);

function buildMesh(device, s, format, count = 1) {
  const key = `mesh\n${format}\n${count}`;
  let e = s.pipelines.get(key);
  if (e) return e;
  e = {};
  s.pipelines.set(key, e);
  const module = device.createShaderModule({ code: MESH_WGSL, label: 'mesh' });
  e.promise = device.createRenderPipelineAsync({
    label: 'mesh',
    layout: s.layout,
    vertex: {
      module,
      entryPoint: 'vs',
      buffers: [
        { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] },
        { arrayStride: 8, attributes: [{ shaderLocation: 1, offset: 0, format: 'float32x2' }] },
        { arrayStride: 8, attributes: [{ shaderLocation: 2, offset: 0, format: 'float32x2' }] },
      ],
    },
    fragment: { module, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
    multisample: { count },
    depthStencil: { format: 'depth16unorm', depthWriteEnabled: true, depthCompare: 'less' },
  }).then((p) => (e.pipeline = p), (err) => {
    e.error = err;
    console.error('[webgpu] mesh pipeline:', err.message || err);
  });
  return e;
}

export class GpuFxEngine {
  /** gpu: the state from gpuDevice(). */
  constructor(gpu) {
    this.gpu = gpu;
    this.device = gpu.device;
    this.s = deviceShared(this.device);
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('webgpu');
    if (!this.ctx) throw new Error('no WebGPU canvas context');
    this.ctx.configure({ device: this.device, format: gpu.format, alphaMode: 'premultiplied', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    this.size = { w: 0, h: 0, fmt: '' };
    this.targets = [];
    this.input = null;
    this.map = null;
    this.lut = this.makeTexture(1, 1, 'rgba8unorm');
    this.lutSize = [1, 1];
    this.mapSize = [0, 0];
    this.inSize = [0, 0];
    this.buffers = []; // uniform buffers, reused frame to frame (one per pass in a run)
    this.copyBody = COPY_BODY;
    this.lost = false;
    this.ran = false;
    this.fresh = false;
    this.backend = 'webgpu';
  }

  get failed() {
    return this.s.failed;
  }

  makeTexture(w, h, format, storage = false) {
    return this.device.createTexture({
      size: [w, h],
      format,
      usage:
        GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC |
        (storage ? GPUTextureUsage.STORAGE_BINDING : 0),
    });
  }

  /**
   * Two float textures for the compute blur's in-between boxes, `margin` px bigger on each side
   * than the picture (made on first use, grown when a bigger blur needs more).
   */
  scratchFor(fmt, margin) {
    const sf = scratchFormat(fmt);
    const max = this.device.limits.maxTextureDimension2D;
    const w = Math.min(max, this.size.w + 2 * margin), h = Math.min(max, this.size.h + 2 * margin);
    const s = this.scratch;
    if (!s || s.fmt !== sf || s.w < w || s.h < h || s.w > w * 2 || s.h > h * 2) {
      s?.tex.forEach((t) => t.destroy());
      this.scratch = { fmt: sf, w, h, tex: [0, 1].map(() => this.makeTexture(w, h, sf, true)) };
    }
    return this.scratch.tex;
  }

  /** The texture format of the ping-pong targets for a project bit depth. */
  formatFor(depth) {
    if (depth <= 8) return 'rgba8unorm';
    return depth >= 32 && this.gpu.features.has('float32-filterable') ? 'rgba32float' : 'rgba16float';
  }

  resize(w, h, depth) {
    const fmt = this.formatFor(depth);
    if (this.size.w === w && this.size.h === h && this.size.fmt === fmt) return;
    for (const t of this.targets) t.destroy();
    this.depthTex?.destroy();
    this.depthTex = null; // made when a mesh effect first needs it
    this.targets = [0, 1, 2].map(() => this.makeTexture(w, h, fmt, true));
    this.canvas.width = w;
    this.canvas.height = h;
    this.size = { w, h, fmt };
  }

  /** Can every pass of this effect run here, right now? Starts building what isn't built yet. */
  ready(def) {
    return this.state(def) === 'ready';
  }

  /** 'ready' | 'building' | 'no' (no WGSL, or it failed on this GPU), for a target format. */
  state(def, fmt = this.size.fmt || 'rgba8unorm', values) {
    if (this.s.failed.has(def.type)) return 'no';
    if (def.gpuParticles) {
      const e = particlePipeline(this.device, fmt);
      if (e.error) return 'no';
      return e.pipeline ? 'ready' : 'building';
    }
    if (def.gpuSort) {
      const e = sortPipeline(this.device, fmt);
      if (e.error) return 'no';
      return e.pipeline ? 'ready' : 'building';
    }
    if (def.draw) return 'no';
    if (def.mesh) {
      if (!def.wgslMesh) return 'no';
      const e = buildMesh(this.device, this.s, fmt, samplesOf(def, fmt));
      if (e.error) return 'no';
      return e.pipeline ? 'ready' : 'building';
    }
    const list = passesOf(def, values);
    if (!list?.length) return 'no';
    const fkey = list.key || def.type;
    if (this.s.failed.has(fkey) || bad.has(fkey)) return 'no';
    let building = false;
    if (list.some((p) => p.cblur)) {
      for (const f of [fmt, scratchFormat(fmt)]) {
        const e = boxPipeline(this.device, f);
        if (e.error) return 'no';
        if (!e.pipeline) building = true;
      }
    }
    for (const pass of list) {
      let e;
      try {
        e = build(this.device, this.s, layoutOf(this.s, def, pass).code, fmt, def.name);
      } catch (err) {
        this.s.failed.set(fkey, err.message);
        return 'no';
      }
      if (e.error) {
        this.s.failed.set(fkey, e.error.message || String(e.error));
        return 'no';
      }
      if (!e.pipeline) building = true;
    }
    return building ? 'building' : 'ready';
  }

  /** Build every pipeline these effects need, for a bit depth; resolves when all are done. */
  async prepare(defs, depth = 8) {
    const jobs = [];
    const fmts = new Set();
    for (const def of defs) {
      if (!def) continue;
      // effects that keep values outside 0..1 always run on float targets (as in run())
      const fmt = this.formatFor(def.float ? Math.max(depth, 16) : depth);
      fmts.add(fmt);
      if (def.mesh && def.wgslMesh) jobs.push(buildMesh(this.device, this.s, fmt, samplesOf(def, fmt)).promise);
      if (def.gpuParticles) jobs.push(particlePipeline(this.device, fmt).promise);
      if (def.gpuSort) jobs.push(sortPipeline(this.device, fmt).promise);
      const list = passesOf(def);
      if (!list?.length || def.mesh || def.draw) continue;
      if (list.some((p) => p.cblur)) jobs.push(boxPipeline(this.device, fmt).promise, boxPipeline(this.device, scratchFormat(fmt)).promise);
      for (const pass of list) {
        try {
          jobs.push(build(this.device, this.s, layoutOf(this.s, def, pass).code, fmt, def.name).promise);
        } catch (err) {
          this.s.failed.set(list.key || def.type, err.message);
        }
      }
    }
    if (!fmts.size) fmts.add(this.formatFor(depth));
    jobs.push(this.copyPipeline(this.gpu.format).promise, ...[...fmts].map((f) => this.copyPipeline(f).promise));
    await Promise.all(jobs);
    for (const def of defs) if (def) this.state(def, this.formatFor(def.float ? Math.max(depth, 16) : depth));
  }

  copyPipeline(format) {
    const def = { type: '__copy', params: [] };
    const pass = (this.copyPass ||= { fs: this.copyBody });
    return build(this.device, this.s, layoutOf(this.s, def, pass).code, format, 'copy');
  }

  /** Can this stack run here now: every effect has WGSL, none failed, all pipelines built. */
  canRun(items, depth = 8) {
    const fmt = this.formatFor(items.some((i) => i.def.float) ? Math.max(depth, 16) : depth);
    if (!this.copyPipeline(this.gpu.format).pipeline || !this.copyPipeline(fmt).pipeline) return false;
    let ok = true;
    for (const i of items) if (this.state(i.def, fmt, i.values) !== 'ready') ok = false;
    return ok;
  }

  upload(source, which) {
    const w = source.width, h = source.height;
    const sizeKey = which === 'map' ? 'mapSize' : 'inSize';
    if (!this[which] || this[sizeKey][0] !== w || this[sizeKey][1] !== h) {
      this[which]?.destroy();
      this[which] = this.makeTexture(w, h, 'rgba8unorm');
      this[sizeKey] = [w, h];
    }
    this.device.queue.copyExternalImageToTexture({ source }, { texture: this[which], premultipliedAlpha: true }, [w, h]);
    return this[which];
  }

  uploadLut({ width, height, data }) {
    if (this.lutSize[0] !== width || this.lutSize[1] !== height) {
      this.lut.destroy();
      this.lut = this.makeTexture(width, height, 'rgba8unorm');
      this.lutSize = [width, height];
    }
    this.device.queue.writeTexture({ texture: this.lut }, data, { bytesPerRow: width * 4 }, [width, height]);
  }

  uniformBuffer(i, bytes) {
    let b = this.buffers[i];
    if (!b || b.size < bytes) {
      b?.destroy();
      b = this.buffers[i] = this.device.createBuffer({ size: Math.max(256, bytes), usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    }
    return b;
  }

  /** Fill one pass's uniform buffer from the effect's values. */
  writeUniforms(buf, layout, def, pass, item, common) {
    const data = new Float32Array(layout.bytes / 4);
    const extra = pass.uniforms ? pass.uniforms(item.values, { w: common.res[0], h: common.res[1], unit: common.unit, frame: item.frame }) || {} : {};
    for (const f of layout.fields) {
      let v;
      if (f.from === 'common') v = common[f.key];
      else if (f.from === 'point') v = Number(item.values[f.key]) || 0;
      else if (f.from === 'color') v = hexToRgb(item.values[f.key]);
      else if (f.from === 'layer') v = item.map ? 1 : 0;
      else if (f.from === 'extra') v = extra[f.key] ?? 0;
      else v = Number(item.values[f.key]) || 0;
      if (Array.isArray(v)) data.set(v.slice(0, 4).map(Number), f.offset / 4);
      else data[f.offset / 4] = Number(v) || 0;
    }
    this.device.queue.writeBuffer(buf, 0, data);
  }

  bindGroup(buf, tex, inTex, mapTex) {
    const v = (t) => t.createView();
    return this.device.createBindGroup({
      layout: this.s.bgl,
      entries: [
        { binding: 0, resource: { buffer: buf } },
        { binding: 1, resource: this.s.sampler },
        { binding: 2, resource: v(tex) },
        { binding: 3, resource: v(inTex) },
        { binding: 4, resource: v(mapTex) },
        { binding: 5, resource: v(this.lut) },
      ],
    });
  }

  draw(enc, pipeline, bind, view, clear = false) {
    const pass = enc.beginRenderPass({ colorAttachments: [{ view, loadOp: clear ? 'clear' : 'load', clearValue: [0, 0, 0, 0], storeOp: 'store' }] });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bind);
    pass.draw(3);
    pass.end();
  }

  /**
   * Run effects on `source` (a canvas) and return this engine's canvas with the result.
   * Same arguments as the WebGL engine. Call canRun(items) first: effects that can't run here
   * are passed through unchanged.
   */
  run(source, items, { time = 0, unit = 1, depth = 8, lite = false } = {}) {
    const device = this.device;
    this.ran = true;
    const w = source.width, h = source.height;
    if (items.some((i) => i.def.float)) depth = Math.max(depth, 16);
    this.resize(w, h, depth);
    const input = this.upload(source, 'input');
    const common = { res: [w, h], time, unit, lite: lite ? 1 : 0 };
    const copyT = this.copyPipeline(this.size.fmt).pipeline;
    const copyC = this.copyPipeline(this.gpu.format).pipeline;
    let n = 0;
    const copyLayout = layoutOf(this.s, { type: '__copy', params: [] }, this.copyPass);
    const copyBuf = () => {
      const b = this.uniformBuffer(n++, copyLayout.bytes);
      this.writeUniforms(b, copyLayout, { params: [] }, this.copyPass, { values: {} }, common);
      return b;
    };
    device.pushErrorScope('validation');
    // each effect: its input in target 2, its passes ping-pong between 0 and 1
    let cur = input;
    let flip = 0;
    this.skipped = 0; // effects left out because they can't run here (the router never lets that happen)
    for (const item of items) {
      const { def } = item;
      if (this.state(def, this.size.fmt, item.values) !== 'ready') {
        this.skipped++;
        continue;
      }
      const passes = passesOf(def, item.values);
      const enc = device.createCommandEncoder();
      const keep = this.targets[2];
      this.draw(enc, copyT, this.bindGroup(copyBuf(), cur, cur, cur), keep.createView(), true);
      device.queue.submit([enc.finish()]);
      const map = item.map ? this.upload(item.map, 'map') : keep;
      const textures = item.frame?.lut ? { u_lut: item.frame.lut } : def.textures?.(item.values);
      if (textures?.u_lut) this.uploadLut(textures.u_lut);
      const enc2 = device.createCommandEncoder();
      let src = keep;
      if (def.gpuParticles) {
        const target = this.targets[flip];
        flip = 1 - flip;
        // "particles only" replaces the layer; on an adjustment layer they always go over what is below
        const over = !!item.values.composite || !!item.adjustment;
        if (over) this.draw(enc2, copyT, this.bindGroup(copyBuf(), keep, keep, keep), target.createView(), true);
        const { data, count } = particleUniforms(item.values, { w, h, time, unit });
        const pipe = particlePipeline(device, this.size.fmt);
        const buf = this.uniformBuffer(n++, data.byteLength);
        device.queue.writeBuffer(buf, 0, data);
        const pass = enc2.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: over ? 'load' : 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store' }] });
        if (count) {
          pass.setPipeline(pipe.pipeline);
          pass.setBindGroup(0, device.createBindGroup({ layout: pipe.bgl, entries: [{ binding: 0, resource: { buffer: buf } }] }));
          pass.draw(6, count);
        }
        pass.end();
        device.queue.submit([enc2.finish()]);
        this.particlesDrawn = count;
        cur = target;
        continue;
      }
      if (def.gpuSort) {
        // Pixel Sort: a compute pass straight into the next target
        const target = this.targets[flip];
        flip = 1 - flip;
        encodeSort(device, enc2, { src: keep, dst: target, fmt: this.size.fmt, values: item.values, w, h, ubuf: (bytes) => this.uniformBuffer(n++, bytes) });
        device.queue.submit([enc2.finish()]);
        cur = target;
        continue;
      }
      if (def.mesh) {
        const target = this.targets[flip];
        flip = 1 - flip;
        const mesh = def.mesh(item.values, { w, h, unit, time, map: item.map, entry: item.entry, k: item.k ?? 1 });
        const buf = this.uniformBuffer(n++, 16);
        device.queue.writeBuffer(buf, 0, new Float32Array([w, h, 0, 0]));
        this.drawMesh(enc2, mesh, this.bindGroup(buf, keep, keep, keep), target, samplesOf(def, this.size.fmt));
        device.queue.submit([enc2.finish()]);
        cur = target;
        continue;
      }
      passes.forEach((pass, i) => {
        const target = this.targets[flip];
        flip = 1 - flip;
        // a big blur: the compute version (same cost at any radius) instead of the fragment one
        const r = pass.cblur ? Number(pass.cblur.radius(item.values, unit)) || 0 : 0;
        if (r > (pass.cblur?.min ?? 24)) {
          // (the margin is capped so the scratch fits the GPU's biggest texture)
          const room = Math.floor((device.limits.maxTextureDimension2D - Math.max(w, h)) / 2);
          let sizes = pass.cblur.box ? [2 * Math.round(r) + 1] : gaussBoxes(r / 2);
          if (boxMargin(sizes) > room) sizes = gaussBoxes(Math.max(1, room / 3));
          encodeBoxes(device, enc2, {
            src: i === 0 ? keep : src, dst: target, dstFmt: this.size.fmt, scratch: this.scratchFor(this.size.fmt, boxMargin(sizes)),
            sizes, dir: pass.cblur.dir, w, h, ubuf: () => this.uniformBuffer(n++, 32),
          });
          this.computeRuns = (this.computeRuns || 0) + 1;
          src = target;
          return;
        }
        const layout = layoutOf(this.s, def, pass);
        const { pipeline } = build(device, this.s, layout.code, this.size.fmt, def.name);
        const buf = this.uniformBuffer(n++, layout.bytes);
        this.writeUniforms(buf, layout, def, pass, item, common);
        this.draw(enc2, pipeline, this.bindGroup(buf, i === 0 ? keep : src, keep, map), target.createView(), true);
        src = target;
      });
      // a Custom Shader's work is watched until it finishes: if the GPU goes down meanwhile,
      // that shader is the one left out (see onDeviceLost above)
      if (passes.key) {
        let set = inFlight.get(device);
        if (!set) inFlight.set(device, (set = new Set()));
        set.add(passes.key);
        device.queue.submit([enc2.finish()]);
        device.queue.onSubmittedWorkDone().then(() => set.delete(passes.key), () => {});
      } else device.queue.submit([enc2.finish()]);
      cur = src;
    }
    // to the canvas, 8 bit
    const enc = device.createCommandEncoder();
    this.draw(enc, copyC, this.bindGroup(copyBuf(), cur, cur, cur), this.ctx.getCurrentTexture().createView(), true);
    device.queue.submit([enc.finish()]);
    device.popErrorScope().then((err) => {
      if (err) {
        console.error('[webgpu] effect run failed:', err.message);
        this.broken = err.message;
      }
    });
    return this.canvas;
  }

  clearTarget(enc, target) {
    enc.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store' }] }).end();
  }

  /** Draw a bent mesh (Puppet) into `target`, its input bound as t_tex. */
  drawMesh(enc, { pos, uv, more, idx }, bind, target, count = 1) {
    const device = this.device;
    const grow = (name, data, usage) => {
      let b = this[name];
      if (!b || b.size < data.byteLength) {
        b?.destroy();
        b = this[name] = device.createBuffer({ size: Math.max(256, Math.ceil(data.byteLength / 256) * 256), usage: usage | GPUBufferUsage.COPY_DST });
      }
      device.queue.writeBuffer(b, 0, data);
      return b;
    };
    const pb = grow('meshPos', pos instanceof Float32Array ? pos : new Float32Array(pos), GPUBufferUsage.VERTEX);
    const ub = grow('meshUv', uv instanceof Float32Array ? uv : new Float32Array(uv), GPUBufferUsage.VERTEX);
    const ib = grow('meshIdx', idx instanceof Uint32Array ? idx : new Uint32Array(idx), GPUBufferUsage.INDEX);
    const mb = grow('meshMore', more || new Float32Array((pos.length / 3) * 2).fill(1), GPUBufferUsage.VERTEX);
    if (!idx.length) return this.clearTarget(enc, target);
    if (count > 1 && this.soft?.from !== this.targets) {
      for (const t of [this.soft?.color, this.soft?.depth]) t?.destroy();
      const at = { size: [this.size.w, this.size.h], sampleCount: count, usage: GPUTextureUsage.RENDER_ATTACHMENT };
      this.soft = { from: this.targets, color: device.createTexture({ ...at, format: this.size.fmt }), depth: device.createTexture({ ...at, format: 'depth16unorm' }) };
    }
    this.depthTex ||= device.createTexture({ size: [this.size.w, this.size.h], format: 'depth16unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    const pass = enc.beginRenderPass({
      colorAttachments: [count > 1 ? { view: this.soft.color.createView(), resolveTarget: target.createView(), loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: 'discard' } : { view: target.createView(), loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store' }],
      depthStencilAttachment: { view: (count > 1 ? this.soft.depth : this.depthTex).createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    pass.setPipeline(buildMesh(device, this.s, this.size.fmt, count).pipeline);
    pass.setBindGroup(0, bind);
    pass.setVertexBuffer(0, pb);
    pass.setVertexBuffer(1, ub);
    pass.setVertexBuffer(2, mb);
    pass.setIndexBuffer(ib, 'uint32');
    pass.drawIndexed(idx.length);
    pass.end();
  }

  dispose() {
    for (const b of [this.meshPos, this.meshUv, this.meshMore, this.meshIdx, this.soft?.color, this.soft?.depth]) b?.destroy();
    this.depthTex?.destroy();
    for (const t of [...this.targets, ...(this.scratch?.tex || []), this.input, this.map, this.lut]) t?.destroy();
    for (const b of this.buffers) b.destroy();
    this.targets = [];
    this.buffers = [];
    this.ctx.unconfigure?.();
    this.lost = true;
  }
}

/** A WebGPU engine if the device is ready, else null (the caller uses WebGL meanwhile). */
export function makeGpuFxEngine() {
  const gpu = gpuDevice();
  if (!gpu) return null;
  try {
    return new GpuFxEngine(gpu);
  } catch (e) {
    console.warn('[webgpu] engine failed:', e.message);
    return null;
  }
}
