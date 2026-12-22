/*
 * Pixel Sort on WebGPU (compute only): each row (or column) is one workgroup. Runs of pixels whose
 * brightness / hue / saturation lies in the threshold range are sorted by it; every other pixel
 * stays where it is. A line is sorted in chunks of 4096 pixels (the keys fill the workgroup's
 * 16 KB): a key packs the run (12 bits), the sort value (8 bits) and the pixel's place (12 bits),
 * so one bitonic sort of the whole chunk sorts each run on its own and keeps the runs in order.
 * sortLine() is the same sort on the CPU, for the Lab.
 */

export const CHUNK = 4096;
const WG = 256;

const SORT_WGSL = (fmt) => /* wgsl */ `
struct P { dir: f32, lo: f32, hi: f32, mode: f32, reverse: f32, blend: f32, w: f32, h: f32 };
@group(0) @binding(0) var<uniform> pr: P;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var dst: texture_storage_2d<${fmt}, write>;
var<workgroup> keys: array<u32, ${CHUNK}>;

fn at(line: u32, i: u32) -> vec2<i32> {
  if (pr.dir < 0.5) { return vec2<i32>(i32(i), i32(line)); }
  return vec2<i32>(i32(line), i32(i));
}
// the sort value 0..255 of a (premultiplied) pixel
fn metric(c: vec4f) -> u32 {
  let q = vec3<u32>(round(clamp(c.rgb, vec3f(0.0), vec3f(1.0)) * 255.0));
  if (pr.mode < 0.5) { return (q.r * 2126u + q.g * 7152u + q.b * 722u) / 10000u; }
  let f = vec3f(q) / 255.0;
  let mx = max(f.r, max(f.g, f.b));
  let mn = min(f.r, min(f.g, f.b));
  if (pr.mode > 1.5) { return u32(select(0.0, (mx - mn) / mx, mx > 0.0) * 255.0); }
  let d = mx - mn;
  if (d <= 0.0) { return 0u; }
  var h: f32;
  if (mx == f.r) { h = (f.g - f.b) / d; } else if (mx == f.g) { h = 2.0 + (f.b - f.r) / d; } else { h = 4.0 + (f.r - f.g) / d; }
  return u32(fract(h / 6.0 + 1.0) * 255.0);
}

@compute @workgroup_size(${WG})
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) t: u32) {
  let line = wg.x;
  let total = u32(select(pr.h, pr.w, pr.dir < 0.5));
  let start = wg.y * ${CHUNK}u;
  if (start >= total) { return; }
  let len = min(${CHUNK}u, total - start);
  var n = 1u;
  loop { if (n >= len) { break; } n = n * 2u; }
  for (var i = t; i < n; i += ${WG}u) {
    if (i < len) {
      let m = metric(textureLoad(src, at(line, start + i), 0));
      keys[i] = m | select(0u, 256u, f32(m) >= pr.lo && f32(m) <= pr.hi);
    } else { keys[i] = 0xffffffffu; }
  }
  workgroupBarrier();
  // runs: pixels in range next to each other share one; every other pixel is a run of its own
  if (t == 0u) {
    var run = 0u;
    var prevIn = false;
    for (var i = 0u; i < len; i++) {
      let k = keys[i];
      let inr = (k & 256u) != 0u;
      var m = k & 255u;
      if (pr.reverse > 0.5) { m = 255u - m; }
      if (i > 0u && (!inr || !prevIn)) { run++; }
      keys[i] = (run << 20u) | (select(0u, m, inr) << 12u) | i;
      prevIn = inr;
    }
  }
  workgroupBarrier();
  for (var k = 2u; k <= n; k = k << 1u) {
    for (var j = k >> 1u; j > 0u; j = j >> 1u) {
      for (var i = t; i < n; i += ${WG}u) {
        let l = i ^ j;
        if (l > i) {
          let a = keys[i];
          let b = keys[l];
          if ((a > b) == ((i & k) == 0u)) { keys[i] = b; keys[l] = a; }
        }
      }
      workgroupBarrier();
    }
  }
  for (var i = t; i < len; i += ${WG}u) {
    let s = textureLoad(src, at(line, start + (keys[i] & 0xfffu)), 0);
    let o = textureLoad(src, at(line, start + i), 0);
    textureStore(dst, at(line, start + i), mix(s, o, pr.blend / 100.0));
  }
}`;

const shared = new WeakMap(); // device -> Map(fmt -> { pipeline, bgl, promise, error })

/** The compute pipeline for a target format (built once, asynchronously). */
export function sortPipeline(device, fmt) {
  let s = shared.get(device);
  if (!s) shared.set(device, (s = new Map()));
  let e = s.get(fmt);
  if (e) return e;
  e = {};
  s.set(fmt, e);
  const bgl = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: 'unfilterable-float' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: 'write-only', format: fmt } },
    ],
  });
  e.bgl = bgl;
  // its keys need the whole 16 KB of workgroup memory WebGPU promises
  if (device.limits.maxComputeWorkgroupStorageSize < CHUNK * 4) {
    e.error = new Error('not enough workgroup memory');
    return e;
  }
  const module = device.createShaderModule({ code: SORT_WGSL(fmt), label: `pixel sort ${fmt}` });
  e.promise = device
    .createComputePipelineAsync({ label: `pixel sort ${fmt}`, layout: device.createPipelineLayout({ bindGroupLayouts: [bgl] }), compute: { module, entryPoint: 'main' } })
    .then((p) => (e.pipeline = p), (err) => {
      e.error = err;
      console.error('[webgpu] pixel sort pipeline:', err.message || err);
    });
  return e;
}

/** Uniforms (32 bytes) and the dispatch size for a frame of w x h. */
export function sortJob(v, w, h) {
  const dir = Number(v.direction) ? 1 : 0;
  const data = new Float32Array([dir, ((Number(v.lower) || 0) / 100) * 255, ((Number(v.upper) || 0) / 100) * 255, Number(v.sortBy) || 0, Number(v.reverse) ? 1 : 0, Number(v.blend) || 0, w, h]);
  const lines = dir ? w : h, len = dir ? h : w;
  return { data, groups: [lines, Math.ceil(len / CHUNK)] };
}

/** Encode the sort of `src` (a texture) into `dst` (a storage texture of `fmt`). */
export function encodeSort(device, enc, { src, dst, fmt, values, w, h, ubuf }) {
  const pipe = sortPipeline(device, fmt);
  const { data, groups } = sortJob(values, w, h);
  const buf = ubuf(data.byteLength);
  device.queue.writeBuffer(buf, 0, data);
  const pass = enc.beginComputePass();
  pass.setPipeline(pipe.pipeline);
  pass.setBindGroup(0, device.createBindGroup({ layout: pipe.bgl, entries: [{ binding: 0, resource: { buffer: buf } }, { binding: 1, resource: src.createView() }, { binding: 2, resource: dst.createView() }] }));
  pass.dispatchWorkgroups(groups[0], groups[1]);
  pass.end();
}

/**
 * The same sort on the CPU (brightness only), on RGBA bytes: the Lab's reference. `get(i)` and
 * `put(i, rgba)` read and write pixel i of the line.
 */
export function sortLine(len, get, put, { lower, upper, reverse }) {
  // (v / 100 * 255, not v * 2.55: 100% must be exactly 255 here and on the GPU)
  const lo = (lower / 100) * 255, hi = (upper / 100) * 255;
  for (let s0 = 0; s0 < len; s0 += CHUNK) {
    const n = Math.min(CHUNK, len - s0);
    const px = [], keys = [];
    let run = 0, prevIn = false;
    for (let i = 0; i < n; i++) {
      const c = get(s0 + i);
      px.push(c);
      let m = Math.floor((c[0] * 2126 + c[1] * 7152 + c[2] * 722) / 10000);
      const inr = m >= lo && m <= hi;
      if (reverse) m = 255 - m;
      if (i > 0 && (!inr || !prevIn)) run++;
      keys.push(run * 2 ** 20 + (inr ? m : 0) * 2 ** 12 + i);
      prevIn = inr;
    }
    keys.sort((a, b) => a - b);
    for (let i = 0; i < n; i++) put(s0 + i, px[keys[i] % CHUNK]);
  }
}
