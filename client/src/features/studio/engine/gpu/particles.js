/*
 * Particle World on WebGPU: every live particle is one instanced quad, placed in the vertex shader
 * from its birth index alone (the same closed form as drawParticles in gfx/effects.js, with the
 * same integer hash). There is no state carried from frame to frame, so any frame, scrubbed to or
 * exported, shows exactly what playback shows, and up to MAX_GPU_PARTICLES can be alive at once.
 * Past that (and past the 2D canvas's own cap) an even share of them is drawn.
 */

export const MAX_GPU_PARTICLES = 1_000_000;

const WGSL = /* wgsl */ `
struct U {
  res: vec2f, time: f32, unit: f32,
  emitter: vec2f, radius: f32, rate: f32,
  life: f32, velocity: f32, dir: f32, spread: f32,
  gravity: f32, size: f32, sizeEnd: f32, seed: u32,
  c0: vec4f, c1: vec4f,
  first: u32, every: u32, count: u32, pad: u32,
};
@group(0) @binding(0) var<uniform> u: U;

// the twin of rand() in gfx/effects.js: a PCG-style integer hash, 24 bits out
fn rnd(i: u32, k: u32) -> f32 {
  var h = i * 747796405u + u.seed * 1013904223u + k * 2891336453u;
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  h = (h >> 22u) ^ h;
  return f32(h >> 8u) / 16777216.0;
}

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) centre: vec2f,
  @location(1) @interpolate(flat) half: f32,
  @location(2) @interpolate(flat) col: vec4f,
};

@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  var o: VOut;
  o.pos = vec4f(2.0, 2.0, 0.0, 1.0); // off screen: a particle that isn't there
  let i = u.first + ii * u.every;
  let age = u.time - f32(i) / u.rate;
  if (age < 0.0 || age > u.life) { return o; }
  let k = age / u.life;
  let r = sqrt(rnd(i, 1u)) * u.radius;
  let ra = rnd(i, 2u) * 6.283185307;
  let a = u.dir + (rnd(i, 3u) - 0.5) * u.spread;
  let sp = u.velocity * (0.6 + rnd(i, 4u) * 0.8);
  let x = u.emitter.x + cos(ra) * r + cos(a) * sp * age;
  let y = u.emitter.y + sin(ra) * r + sin(a) * sp * age + 0.5 * u.gravity * age * age;
  let size = max(0.0, (u.size + (u.sizeEnd - u.size) * k) * u.unit);
  if (size < 0.2) { return o; }
  let c = round(mix(u.c0.rgb, u.c1.rgb, k));
  o.col = vec4f(c / 255.0, min(1.0, (1.0 - k) * 1.4));
  o.half = size / 2.0;
  o.centre = vec2f(x, y) * u.unit;
  // two triangles around the particle, a pixel bigger than it for the soft edge
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  let corner = corners[vi];
  let p = o.centre + corner * (o.half + 1.0);
  o.pos = vec4f(p.x / u.res.x * 2.0 - 1.0, 1.0 - p.y / u.res.y * 2.0, 0.0, 1.0);
  return o;
}

@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let d = length(v.pos.xy - v.centre);
  let cover = clamp(v.half - d + 0.5, 0.0, 1.0);
  let a = v.col.a * cover;
  return vec4f(v.col.rgb * a, a);
}`;

const shared = new WeakMap(); // device -> Map(format -> entry)

/** The particle pipeline for a target format: { pipeline } once built, { error } if it failed. */
export function particlePipeline(device, format) {
  let m = shared.get(device);
  if (!m) shared.set(device, (m = new Map()));
  let e = m.get(format);
  if (e) return e;
  e = {};
  m.set(format, e);
  // 32-bit float targets only blend with this feature; without it the 2D canvas draws them
  if (format === 'rgba32float' && !device.features.has('float32-blendable')) {
    e.error = new Error('rgba32float does not blend on this GPU');
    return e;
  }
  const module = device.createShaderModule({ code: WGSL, label: 'particles' });
  const bgl = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } }] });
  e.bgl = bgl;
  const blend = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
  e.promise = device
    .createRenderPipelineAsync({
      label: 'particles',
      layout: device.createPipelineLayout({ bindGroupLayouts: [bgl] }),
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format, blend: { color: blend, alpha: blend } }] },
      primitive: { topology: 'triangle-list' },
    })
    .then((p) => (e.pipeline = p), (err) => {
      e.error = err;
      console.error('[webgpu] particles:', err.message || err);
    });
  return e;
}

const rgb = (hex) => {
  const n = parseInt(String(hex || '#fff').replace('#', '').padEnd(6, '0').slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/**
 * Which particles are alive at `time` and how many to draw: { first, every, count } (count 0:
 * none). `cap` is the most drawn at once; past it every n-th one is drawn, spread evenly.
 */
export function liveParticles(v, time, cap) {
  const rate = Math.max(0, Number(v.rate) || 0), life = Math.max(0.05, Number(v.life) || 0);
  if (!rate) return { first: 0, every: 1, count: 0 };
  const first = Math.max(0, Math.floor((time - life) * rate)), last = Math.floor(time * rate);
  const every = Math.max(1, Math.ceil((last - first + 1) / cap));
  const start = Math.ceil(first / every) * every;
  return { first: start, every, count: last < start ? 0 : Math.floor((last - start) / every) + 1 };
}

/** The 112-byte uniform block for one draw. */
export function particleUniforms(v, { w, h, time, unit }) {
  const { first, every, count } = liveParticles(v, time, MAX_GPU_PARTICLES);
  const buf = new ArrayBuffer(112);
  const f = new Float32Array(buf), u = new Uint32Array(buf);
  f.set([w, h, time, unit, Number(v.emitterX) || 0, Number(v.emitterY) || 0, Number(v.radius) || 0, Math.max(1e-6, Number(v.rate) || 0)]);
  f.set([Math.max(0.05, Number(v.life) || 0), Number(v.velocity) || 0, (((Number(v.direction) || 0) - 90) * Math.PI) / 180, ((Number(v.spread) || 0) * Math.PI) / 180], 8);
  f.set([Number(v.gravity) || 0, Number(v.size) || 0, Number(v.sizeEnd) || 0], 12);
  u[15] = Math.max(0, Math.round(Number(v.seed) || 0));
  f.set(rgb(v.color), 16);
  f.set(rgb(v.colorEnd), 20);
  u.set([first, every, count, 0], 24);
  return { data: buf, count };
}
