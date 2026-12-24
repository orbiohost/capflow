/* Draws a GPU transition with WebGPU, on a canvas of its own that the compositor reads. */
import { BACK_END, KIT, KIT3D, PICTURE_END, U_FLOATS, WGSL_HEAD, isPieces, needsMips, uniformsOf } from './kit';

const FULL = `
struct FO { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> FO { let c = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: FO; o.pos = vec4f(c * 2.0 - 1.0, 0.99999, 1.0); o.uv = vec2f(c.x, 1.0 - c.y); return o; }
@fragment fn fs(i: FO) -> @location(0) vec4f { return whole(i.uv); }`;
const PIECES = `
struct PO { @builtin(position) pos: vec4f, @location(0) a: vec4f, @location(1) b: vec4f };
@vertex fn vs2(@builtin(vertex_index) k: u32, @builtin(instance_index) i: u32) -> PO {
  let c = vec2f(f32(k == 1u || k == 2u || k == 4u), f32(k == 2u || k == 4u || k == 5u)); let v = vert(i32(i), c); var o: PO; o.pos = v.pos; o.a = v.a; o.b = v.b; return o; }
@fragment fn fs2(i: PO) -> @location(0) vec4f { let c = clamp(frag(i.a, i.b), vec4f(0.0), vec4f(1.0)); if (c.a + c.r + c.g + c.b < 0.02) { discard; } return vec4f(c.rgb, max(c.a, max(c.r, max(c.g, c.b)))); }`;
const MIP = `
@group(0) @binding(0) var s: sampler; @group(0) @binding(1) var t: texture_2d<f32>;
struct FO { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> FO { let c = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: FO; o.pos = vec4f(c * 2.0 - 1.0, 0.0, 1.0); o.uv = vec2f(c.x, 1.0 - c.y); return o; }
@fragment fn fs(i: FO) -> @location(0) vec4f { return textureSampleLevel(t, s, i.uv, 0.0); }`;

const FMT = 'rgba8unorm';
const over = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } };
const plus = { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } };
const levels = (w, h) => Math.min(9, Math.floor(Math.log2(Math.max(w, h))) + 1);

export const wgslOf = (def) => WGSL_HEAD + KIT + (isPieces(def) ? KIT3D : '') + def.src + (isPieces(def) ? BACK_END + FULL + PIECES : PICTURE_END + FULL);

export class WebGpuTransitions {
  constructor(device) {
    this.device = device;
    this.pipes = new Map(); // id -> { full, pieces } | 'building' | 'failed'
    this.outs = new Map(); // "WxH" -> canvas, textures
    this.layout = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility: 3, buffer: {} }, { binding: 1, visibility: 3, sampler: {} }, { binding: 2, visibility: 3, texture: {} }, { binding: 3, visibility: 3, texture: {} },
    ] });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
    const m = device.createShaderModule({ code: MIP });
    this.mip = device.createRenderPipeline({ layout: 'auto', vertex: { module: m }, fragment: { module: m, targets: [{ format: FMT }] } });
  }

  /** Resolves true once it can be drawn here, false when it can't. */
  build(def) {
    const had = this.pipes.get(def.id);
    if (had) return had.promise;
    const entry = { ready: false, failed: false };
    this.pipes.set(def.id, entry);
    entry.promise = (async () => {
      const { device } = this;
      const module = device.createShaderModule({ code: wgslOf(def) });
      const layout = device.createPipelineLayout({ bindGroupLayouts: [this.layout] });
      const three = isPieces(def);
      const make = (vs, fs, blend, write) => device.createRenderPipelineAsync({
        layout, vertex: { module, entryPoint: vs }, fragment: { module, entryPoint: fs, targets: [{ format: FMT, ...(blend ? { blend } : {}) }] },
        ...(three ? { multisample: { count: 4 }, depthStencil: { format: 'depth24plus', depthWriteEnabled: write, depthCompare: write ? 'less' : 'always' } } : {}),
      });
      [entry.full, entry.pieces] = await Promise.all([make('vs', 'fs', null, false), three ? make('vs2', 'fs2', def.add ? plus : over, !def.add) : null]);
      entry.ready = true;
      return true;
    })().catch((e) => {
      entry.failed = true;
      entry.error = e.message;
      console.warn(`[transitions] ${def.id} does not run on WebGPU:`, e.message);
      return false;
    });
    return entry.promise;
  }

  state(id) {
    const e = this.pipes.get(id);
    return !e ? 'new' : e.failed ? 'failed' : e.ready ? 'ready' : 'building';
  }

  out(W, H) {
    const key = `${W}x${H}`;
    let o = this.outs.get(key);
    if (o) {
      this.outs.delete(key); // the last used one stays longest
      this.outs.set(key, o);
      return o;
    }
    while (this.outs.size >= 3) {
      const [k, old] = this.outs.entries().next().value;
      for (const t of [old.a, old.b, old.ms, old.depth]) t?.destroy();
      old.ctx.unconfigure();
      this.outs.delete(k);
    }
    const { device } = this;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('webgpu');
    ctx.configure({ device, format: FMT, alphaMode: 'premultiplied' });
    const tex = () => device.createTexture({ size: [W, H], format: FMT, mipLevelCount: levels(W, H), usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    o = { canvas, ctx, a: tex(), b: tex(), ubo: device.createBuffer({ size: U_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }) };
    o.group = device.createBindGroup({ layout: this.layout, entries: [{ binding: 0, resource: { buffer: o.ubo } }, { binding: 1, resource: this.sampler }, { binding: 2, resource: o.a.createView() }, { binding: 3, resource: o.b.createView() }] });
    o.mips = [o.a, o.b].map((t) => Array.from({ length: levels(W, H) - 1 }, (_, i) => ({
      view: t.createView({ baseMipLevel: i + 1, mipLevelCount: 1 }),
      group: device.createBindGroup({ layout: this.mip.getBindGroupLayout(0), entries: [{ binding: 0, resource: this.sampler }, { binding: 1, resource: t.createView({ baseMipLevel: i, mipLevelCount: 1 }) }] }),
    })));
    this.outs.set(key, o);
    return o;
  }

  /** The finished picture as a canvas. Only when state(def.id) is 'ready'. */
  draw(def, A, B, p, W, H, opts, quality) {
    const { device } = this, pipe = this.pipes.get(def.id), o = this.out(W, H);
    const { data, count } = uniformsOf(def, p, W, H, opts, quality);
    device.queue.writeBuffer(o.ubo, 0, data);
    for (const [src, texture] of [[A, o.a], [B, o.b]]) device.queue.copyExternalImageToTexture({ source: src }, { texture, premultipliedAlpha: true }, [W, H]);
    const enc = device.createCommandEncoder();
    const pass = (view, extra) => enc.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0], ...extra?.color }], ...(extra?.depth ? { depthStencilAttachment: extra.depth } : {}) });
    if (needsMips(def)) for (const chain of o.mips) for (const m of chain) {
      const r = pass(m.view);
      r.setPipeline(this.mip);
      r.setBindGroup(0, m.group);
      r.draw(3);
      r.end();
    }
    const screen = o.ctx.getCurrentTexture().createView();
    let r;
    if (pipe.pieces) {
      const size = { size: [W, H], sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT };
      o.ms ||= device.createTexture({ ...size, format: FMT });
      o.depth ||= device.createTexture({ ...size, format: 'depth24plus' });
      r = pass(o.ms.createView(), { color: { resolveTarget: screen, storeOp: 'discard' }, depth: { view: o.depth.createView(), depthLoadOp: 'clear', depthStoreOp: 'discard', depthClearValue: 1 } });
    } else r = pass(screen);
    r.setBindGroup(0, o.group);
    r.setPipeline(pipe.full);
    r.draw(3);
    if (pipe.pieces) {
      r.setPipeline(pipe.pieces);
      r.draw(6, count);
    }
    r.end();
    device.queue.submit([enc.finish()]);
    return { canvas: o.canvas, x: 0, y: 0 };
  }
}
