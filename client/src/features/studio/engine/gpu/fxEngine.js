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
import { gpuDevice } from './device';
import { COPY_BODY, passModule, uniformLayout } from './wgsl';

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

  makeTexture(w, h, format) {
    return this.device.createTexture({
      size: [w, h],
      format,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
    });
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
    this.targets = [0, 1, 2].map(() => this.makeTexture(w, h, fmt));
    this.canvas.width = w;
    this.canvas.height = h;
    this.size = { w, h, fmt };
  }

  /** Can every pass of this effect run here, right now? Starts building what isn't built yet. */
  ready(def) {
    return this.state(def) === 'ready';
  }

  /** 'ready' | 'building' | 'no' (no WGSL, or it failed on this GPU), for a target format. */
  state(def, fmt = this.size.fmt || 'rgba8unorm') {
    if (!def.wgsl || def.mesh || def.draw) return 'no';
    if (this.s.failed.has(def.type)) return 'no';
    let building = false;
    for (const pass of def.wgsl) {
      let e;
      try {
        e = build(this.device, this.s, layoutOf(this.s, def, pass).code, fmt, def.name);
      } catch (err) {
        this.s.failed.set(def.type, err.message);
        return 'no';
      }
      if (e.error) {
        this.s.failed.set(def.type, e.error.message || String(e.error));
        return 'no';
      }
      if (!e.pipeline) building = true;
    }
    return building ? 'building' : 'ready';
  }

  /** Build every pipeline these effects need, for a bit depth; resolves when all are done. */
  async prepare(defs, depth = 8) {
    const fmt = this.formatFor(depth);
    const jobs = [];
    for (const def of defs) {
      if (!def?.wgsl || def.mesh || def.draw) continue;
      for (const pass of def.wgsl) {
        try {
          jobs.push(build(this.device, this.s, layoutOf(this.s, def, pass).code, fmt, def.name).promise);
        } catch (err) {
          this.s.failed.set(def.type, err.message);
        }
      }
    }
    jobs.push(this.copyPipeline(this.gpu.format).promise, this.copyPipeline(fmt).promise);
    await Promise.all(jobs);
    for (const def of defs) if (def) this.state(def, fmt);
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
    for (const i of items) if (this.state(i.def, fmt) !== 'ready') ok = false;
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
    const extra = pass.uniforms ? pass.uniforms(item.values, { w: common.res[0], h: common.res[1], unit: common.unit }) || {} : {};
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
    for (const item of items) {
      const { def } = item;
      if (this.state(def) !== 'ready') continue;
      const enc = device.createCommandEncoder();
      const keep = this.targets[2];
      this.draw(enc, copyT, this.bindGroup(copyBuf(), cur, cur, cur), keep.createView(), true);
      device.queue.submit([enc.finish()]);
      const map = item.map ? this.upload(item.map, 'map') : keep;
      const textures = def.textures?.(item.values);
      if (textures?.u_lut) this.uploadLut(textures.u_lut);
      const enc2 = device.createCommandEncoder();
      let src = keep;
      def.wgsl.forEach((pass, i) => {
        const target = this.targets[flip];
        flip = 1 - flip;
        const layout = layoutOf(this.s, def, pass);
        const { pipeline } = build(device, this.s, layout.code, this.size.fmt, def.name);
        const buf = this.uniformBuffer(n++, layout.bytes);
        this.writeUniforms(buf, layout, def, pass, item, common);
        this.draw(enc2, pipeline, this.bindGroup(buf, i === 0 ? keep : src, keep, map), target.createView(), true);
        src = target;
      });
      device.queue.submit([enc2.finish()]);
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

  dispose() {
    for (const t of [...this.targets, this.input, this.map, this.lut]) t?.destroy();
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
