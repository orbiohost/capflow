/*
 * Compute-shader blurs for the WebGPU effect engine: a box mean by running sum, one invocation per
 * row (or column), so the cost per pixel is the same at any radius. Three boxes in a row make a
 * Gaussian (central limit), so Gaussian Blur, Glow, Drop Shadow and Refine Edge's feather blur
 * stay exact and fast at radii where the fragment version has to skip pixels.
 *
 * Effects opt in per pass with `cblur: { dir, radius(values, unit), box?, min? }` (effectsWgsl.js):
 * below `min` pixels (default 24) the fragment pass runs as before, so small blurs still match the
 * WebGL engine exactly; above it the compute path takes over on WebGPU.
 */

/** Box sizes (odd, in pixels) whose three-fold convolution has standard deviation `sigma`. */
export function gaussBoxes(sigma, n = 3) {
  const ideal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(ideal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4));
  return Array.from({ length: n }, (_, i) => (i < m ? wl : wu));
}

// One box along a line. Input and output may run past the picture's edges by inE / outE pixels
// (stored from index 0): the in-between boxes keep that margin, so only the original picture is
// ever clamped at its edges, the same as a single Gaussian with clamp-to-edge.
const BOX_WGSL = (fmt) => /* wgsl */ `
struct P { r: i32, dir: i32, n: i32, lines: i32, inE: i32, outE: i32, pad0: i32, pad1: i32 };
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var dst: texture_storage_2d<${fmt}, write>;
fn xy(i: i32, line: i32) -> vec2i { return select(vec2i(i, line), vec2i(line, i), p.dir == 1); }
fn ld(i: i32, line: i32) -> vec4f { return textureLoad(src, xy(clamp(i, -p.inE, p.n - 1 + p.inE) + p.inE, line), 0); }
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g: vec3u) {
  let line = i32(g.x);
  if (line >= p.lines) { return; }
  let r = p.r;
  let x0 = -p.outE;
  var sum = vec4f(0.0);
  for (var i = x0 - r; i <= x0 + r; i++) { sum += ld(i, line); }
  let inv = 1.0 / f32(2 * r + 1);
  for (var x = x0; x < p.n + p.outE; x++) {
    textureStore(dst, xy(x + p.outE, line), sum * inv);
    sum += ld(x + r + 1, line) - ld(x - r, line);
  }
}`;

const shared = new WeakMap(); // device -> { bgl: Map(fmt), pipes: Map(fmt) }

/** The box pipeline writing `fmt`: { pipeline } once built, { error } if it failed, else building. */
export function boxPipeline(device, fmt) {
  let s = shared.get(device);
  if (!s) shared.set(device, (s = { pipes: new Map() }));
  let e = s.pipes.get(fmt);
  if (e) return e;
  e = {};
  s.pipes.set(fmt, e);
  const module = device.createShaderModule({ code: BOX_WGSL(fmt), label: `box ${fmt}` });
  const bgl = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'unfilterable-float' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: 'write-only', format: fmt } },
    ],
  });
  e.bgl = bgl;
  e.promise = device
    .createComputePipelineAsync({ label: `box ${fmt}`, layout: device.createPipelineLayout({ bindGroupLayouts: [bgl] }), compute: { module, entryPoint: 'main' } })
    .then((p) => (e.pipeline = p), (err) => {
      e.error = err;
      console.error('[webgpu] box blur pipeline:', err.message || err);
    });
  return e;
}

/** Scratch format for the boxes between passes (float, so three boxes don't band). */
export const scratchFormat = (fmt) => (fmt === 'rgba32float' ? 'rgba32float' : 'rgba16float');

/** The margin the in-between boxes need: the radii of the boxes after the first. */
export const boxMargin = (sizes) => sizes.slice(1).reduce((m, s) => m + ((s - 1) >> 1), 0);

/**
 * Encode a blur of `src` into `dst` (both w x h) along dir [1,0] / [0,1].
 * `sizes`: box widths (odd); `scratch`: two textures of scratchFormat(dst format), at least
 * boxMargin(sizes) * 2 bigger than the picture along dir. `ubuf()`: a fresh 32-byte uniform buffer.
 */
export function encodeBoxes(device, enc, { src, dst, dstFmt, scratch, sizes, dir, w, h, ubuf }) {
  const sFmt = scratchFormat(dstFmt);
  const vertical = !!dir[1];
  const n = vertical ? h : w, lines = vertical ? w : h;
  let from = src;
  let inE = 0;
  sizes.forEach((size, i) => {
    const last = i === sizes.length - 1;
    const outE = boxMargin(sizes.slice(i));
    const to = last ? dst : scratch[i % 2];
    const pipe = boxPipeline(device, last ? dstFmt : sFmt);
    const buf = ubuf();
    device.queue.writeBuffer(buf, 0, new Int32Array([(size - 1) >> 1, vertical ? 1 : 0, n, lines, inE, outE, 0, 0]));
    const bind = device.createBindGroup({
      layout: pipe.bgl,
      entries: [
        { binding: 0, resource: { buffer: buf } },
        { binding: 1, resource: from.createView() },
        { binding: 2, resource: to.createView() },
      ],
    });
    const pass = enc.beginComputePass();
    pass.setPipeline(pipe.pipeline);
    pass.setBindGroup(0, bind);
    pass.dispatchWorkgroups(Math.ceil(lines / 64));
    pass.end();
    from = to;
    inE = outE;
  });
}
