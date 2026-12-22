/*
 * Scopes on the GPU: the viewer frame is copied to a texture (GPU to GPU, no readback of the
 * picture) and a compute shader counts every pixel of it into the waveform / parade / vectorscope
 * / histogram with atomics. Only the small result (counts) is read back, asynchronously, so
 * scopes can follow playback at full resolution instead of a 256 px sample.
 *
 * analyse() returns the same stats the CPU path in components/Scopes.jsx computes, so one set of
 * drawing code serves both.
 */
import { gpuDevice } from './device';

export const LEVELS = 128; // vertical resolution of waveform / parade
export const VEC_N = 160; // vectorscope grid
const MAX_COLS = 512;

const WGSL = /* wgsl */ `
struct P { w: u32, h: u32, mode: u32, cols: u32 };
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> out: array<atomic<u32>>;
const LEVELS = ${LEVELS}u;
const N = ${VEC_N};
var<workgroup> hist: array<atomic<u32>, 1024>;

fn level(v: f32) -> u32 { return LEVELS - 1u - min(LEVELS - 1u, u32(round(v / 255.0 * f32(LEVELS - 1u)))); }

@compute @workgroup_size(16, 16) fn main(@builtin(global_invocation_id) g: vec3u, @builtin(local_invocation_index) li: u32) {
  // the histogram is counted per workgroup first (256 pixels share 1024 counters), then merged
  if (p.mode == 3u) {
    for (var i = li; i < 1024u; i += 256u) { atomicStore(&hist[i], 0u); }
    workgroupBarrier();
  }
  let inside = g.x < p.w && g.y < p.h;
  var c = vec4f(0.0);
  if (inside) { c = round(textureLoad(src, g.xy, 0) * 255.0); }
  let ok = inside && c.a >= 8.0;
  let y = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  if (ok && p.mode == 0u) {
    let col = g.x * p.cols / p.w;
    atomicAdd(&out[level(y) * p.cols + col], 1u);
  }
  if (ok && p.mode == 1u) {
    let col = g.x * p.cols / p.w;
    for (var ch = 0u; ch < 3u; ch++) { atomicAdd(&out[(ch * LEVELS + level(c[ch])) * p.cols + col], 1u); }
  }
  if (ok && p.mode == 2u) {
    let u = -0.1146 * c.r - 0.3854 * c.g + 0.5 * c.b;
    let v = 0.5 * c.r - 0.4542 * c.g - 0.0458 * c.b;
    let x = i32(round((u / 255.0 + 0.5) * f32(N - 1)));
    let yy = i32(round((0.5 - v / 255.0) * f32(N - 1)));
    if (x >= 0 && yy >= 0 && x < N && yy < N) {
      let k = u32(yy * N + x);
      atomicAdd(&out[k], 1u);
      let s = u32(N * N) + k * 3u;
      atomicAdd(&out[s], u32(c.r)); atomicAdd(&out[s + 1u], u32(c.g)); atomicAdd(&out[s + 2u], u32(c.b));
    }
  }
  if (p.mode == 3u) {
    if (ok) {
      atomicAdd(&hist[u32(c.r)], 1u); atomicAdd(&hist[256u + u32(c.g)], 1u); atomicAdd(&hist[512u + u32(c.b)], 1u);
      atomicAdd(&hist[768u + u32(round(y))], 1u);
    }
    workgroupBarrier();
    for (var i = li; i < 1024u; i += 256u) {
      let n = atomicLoad(&hist[i]);
      if (n > 0u) { atomicAdd(&out[i], n); }
    }
  }
}`;

const MODES = { waveform: 0, parade: 1, vector: 2, histogram: 3 };

export class GpuScopes {
  constructor(gpu) {
    this.device = gpu.device;
    const d = this.device;
    this.bgl = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'unfilterable-float' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    this.ready = d
      .createComputePipelineAsync({ label: 'scopes', layout: d.createPipelineLayout({ bindGroupLayouts: [this.bgl] }), compute: { module: d.createShaderModule({ code: WGSL, label: 'scopes' }), entryPoint: 'main' } })
      .then((p) => (this.pipeline = p), (e) => {
        this.failed = e.message || String(e);
        console.error('[webgpu] scopes:', this.failed);
      });
    this.uni = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.tex = null;
    this.busy = false;
  }

  sizeOf(mode, cols) {
    if (mode === 0) return LEVELS * cols;
    if (mode === 1) return 3 * LEVELS * cols;
    if (mode === 2) return VEC_N * VEC_N * 4;
    return 1024;
  }

  /**
   * Count `source` (a canvas or video frame) for scope `mode`. Resolves with stats, or null when
   * the last count is still being read back (the caller asks again on the next frame).
   */
  async analyse(source, modeName) {
    if (!this.pipeline || this.busy) return null;
    const d = this.device;
    const w = source.width, h = source.height;
    if (!w || !h) return null;
    const mode = MODES[modeName] ?? 0;
    this.busy = true;
    try {
      if (!this.tex || this.tex.width !== w || this.tex.height !== h) {
        this.tex?.destroy();
        this.tex = d.createTexture({ size: [w, h], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
      }
      d.queue.copyExternalImageToTexture({ source }, { texture: this.tex, premultipliedAlpha: false }, [w, h]);
      const cols = Math.min(MAX_COLS, w);
      const bytes = this.sizeOf(mode, cols) * 4;
      if (!this.out || this.out.size < bytes) {
        this.out?.destroy();
        this.read?.destroy();
        this.out = d.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
        this.read = d.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
      }
      d.queue.writeBuffer(this.uni, 0, new Uint32Array([w, h, mode, cols]));
      const enc = d.createCommandEncoder();
      enc.clearBuffer(this.out, 0, bytes);
      const pass = enc.beginComputePass();
      pass.setPipeline(this.pipeline);
      pass.setBindGroup(0, d.createBindGroup({
        layout: this.bgl,
        entries: [
          { binding: 0, resource: { buffer: this.uni } },
          { binding: 1, resource: this.tex.createView() },
          { binding: 2, resource: { buffer: this.out } },
        ],
      }));
      pass.dispatchWorkgroups(Math.ceil(w / 16), Math.ceil(h / 16));
      pass.end();
      enc.copyBufferToBuffer(this.out, 0, this.read, 0, bytes);
      d.queue.submit([enc.finish()]);
      await this.read.mapAsync(GPUMapMode.READ, 0, bytes);
      const all = new Uint32Array(this.read.getMappedRange(0, bytes).slice(0));
      this.read.unmap();
      return statsFrom(modeName, all, { w, h, cols });
    } finally {
      this.busy = false;
    }
  }

  dispose() {
    for (const b of [this.tex, this.out, this.read, this.uni]) b?.destroy();
  }
}

/** The GPU counts in the shape the drawing code takes (see components/Scopes.jsx). */
function statsFrom(mode, all, { w, h, cols }) {
  if (mode === 'waveform' || mode === 'parade') {
    const n = LEVELS * cols;
    const chans = mode === 'parade' ? [0, 1, 2].map((c) => all.subarray(c * n, (c + 1) * n)) : [all.subarray(0, n)];
    return { cols, chans, perCol: (h * w) / cols };
  }
  if (mode === 'vector') {
    const nn = VEC_N * VEC_N;
    return { dens: all.subarray(0, nn), col: all.subarray(nn, nn * 4), total: w * h };
  }
  return { bins: [0, 1, 2, 3].map((c) => all.subarray(c * 256, (c + 1) * 256)) };
}

let scopes = null;
/** The shared GPU scopes (null until the WebGPU device is up, or if the shader failed). */
export function gpuScopes() {
  const gpu = gpuDevice();
  if (!gpu) return null;
  if (scopes && scopes.device !== gpu.device) {
    scopes.dispose();
    scopes = null;
  }
  scopes ||= new GpuScopes(gpu);
  return scopes.failed ? null : scopes;
}
