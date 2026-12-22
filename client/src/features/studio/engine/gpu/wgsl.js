/*
 * WGSL for the WebGPU effect engine: the helper library every effect shader gets (the twin of
 * COMMON in gfx/engine.js, written to give the same numbers), and the uniform block built from
 * an effect's parameters.
 *
 * An effect's WGSL pass is a module with `fn fx(uv: vec2f) -> vec4f`. `uv` is 0..1 with (0, 0)
 * at the TOP left (WebGL's v_uv has it at the bottom: v_uv.y == 1.0 - uv.y). It can use:
 *   u.res u.time u.unit u.lite        the frame size, layer time, project-pixel scale, lite mode
 *   u.<param>                         each parameter (a point gives u.<key>X and u.<key>Y; a
 *                                     colour is a vec3f; a reserved word gets a trailing _)
 *   u.<name>                          each uniform the pass's uniforms() returns as u_<name>
 *   t_tex t_in t_map t_lut            as u_tex u_in u_map u_lut in the GLSL engine
 *   pxOf(uv) at(t, px) smp(t, uv) unp pre luma hash vnoise fbm rgb2hsv hsv2rgb mod1 mod2 PI
 * Always sample with at() / smp() (textureSampleLevel): they work inside loops and branches.
 */

export const WGSL_COMMON = /* wgsl */ `
const PI = 3.14159265359;
fn pxOf(uv: vec2f) -> vec2f { return uv * u.res; }
fn smp(t: texture_2d<f32>, uv: vec2f) -> vec4f { return textureSampleLevel(t, samp, uv, 0.0); }
fn at(t: texture_2d<f32>, p: vec2f) -> vec4f { return textureSampleLevel(t, samp, p / u.res, 0.0); }
fn unp(c: vec4f) -> vec4f { if (c.a > 1e-5) { return vec4f(c.rgb / c.a, c.a); } return vec4f(0.0); }
fn pre(c: vec4f) -> vec4f { return vec4f(c.rgb * c.a, c.a); }
// GLSL's mod (the sign of the divisor), which WGSL's % is not
fn mod1(x: f32, y: f32) -> f32 { return x - y * floor(x / y); }
fn mod2(x: vec2f, y: vec2f) -> vec2f { return x - y * floor(x / y); }
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), w.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), w.x), w.y);
}
// fractal noise in 0..1; evolution moves through the noise without sliding it
fn fbm(p0: vec2f, octaves: f32, evo: f32) -> f32 {
  var p = p0;
  var sum = 0.0; var amp = 0.5; var norm = 0.0;
  for (var i = 0; i < 10; i++) {
    if (f32(i) >= octaves || (u.lite > 0.5 && i >= 5)) { break; }
    let e = evo + f32(i) * 13.7;
    sum += amp * mix(vnoise(p + floor(e) * 17.13), vnoise(p + (floor(e) + 1.0) * 17.13), smoothstep(0.0, 1.0, fract(e)));
    norm += amp;
    amp *= 0.5;
    p = p * 2.03 + vec2f(5.2, 1.3);
  }
  return sum / norm;
}
fn rgb2hsv(c: vec3f) -> vec3f {
  let K = vec4f(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  let p = mix(vec4f(c.bg, K.wz), vec4f(c.gb, K.xy), step(c.b, c.g));
  let q = mix(vec4f(p.xyw, c.r), vec4f(c.r, p.yzx), step(p.x, c.r));
  let d = q.x - min(q.w, q.y);
  return vec3f(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
fn hsv2rgb(c: vec3f) -> vec3f {
  let p = abs(fract(c.xxx + vec3f(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3f(1.0), clamp(p - 1.0, vec3f(0.0), vec3f(1.0)), c.y);
}
`;

// words WGSL keeps for itself, which a parameter key can't be as a struct member
const RESERVED = new Set(('active as asm async attribute auto await become cast catch class co_await co_return co_yield coherent column_major common compile ' +
  'compile_fragment concept const_cast consteval constexpr constinit crate debugger decltype delete demote demote_to_helper do dynamic_cast enum explicit export ' +
  'extends extern external fallthrough filter final finally friend from fxgroup get goto groupshared handle highp impl implements import inline instanceof ' +
  'interface layout lowp macro macro_rules match mediump meta mod module move mut mutable namespace new nil noexcept noinline nointerpolation noperspective ' +
  'null nullptr of operator package packoffset partition pass patch pixelfragment precise precision premerge priv protected pub public readonly ref ' +
  'regardless register reinterpret_cast require resource restrict self set shared sizeof smooth snorm static static_assert static_cast std subroutine super ' +
  'target template this thread_local throw trait try type typedef typeid typename typeof union unless unorm unsafe unsized use using varying virtual volatile ' +
  'wgsl where with writeonly yield alias break case const const_assert continue continuing default diagnostic discard else enable false fn for if let loop ' +
  'override requires return struct switch true var while bool f16 f32 i32 u32 array atomic sampler texture ptr res time unit lite').split(' '));

/** The member name a parameter key gets in the uniform struct. */
export const field = (key) => (RESERVED.has(key) ? `${key}_` : key);

const SIZE = { f32: [4, 4], vec2f: [8, 8], vec3f: [12, 16], vec4f: [16, 16] };
const typeOfValue = (v) => (Array.isArray(v) ? ['f32', 'f32', 'vec2f', 'vec3f', 'vec4f'][v.length] || null : 'f32');

/**
 * The uniform block of one pass: [{ name, type, from }] where `from` says where the value comes
 * from ('common' | 'param' | 'point' | 'extra'), laid out by WGSL's rules (std140-like).
 */
export function uniformLayout(def, pass) {
  const fields = [
    { name: 'res', type: 'vec2f', from: 'common', key: 'res' },
    { name: 'time', type: 'f32', from: 'common', key: 'time' },
    { name: 'unit', type: 'f32', from: 'common', key: 'unit' },
    { name: 'lite', type: 'f32', from: 'common', key: 'lite' },
  ];
  const seen = new Set(fields.map((f) => f.name));
  const add = (f) => {
    if (seen.has(f.name)) return;
    seen.add(f.name);
    fields.push(f);
  };
  for (const p of def.params || []) {
    if (p.type === 'curve' || p.type === 'gradient' || p.type === 'value') continue;
    if (p.type === 'point') {
      add({ name: field(`${p.key}X`), type: 'f32', from: 'point', key: `${p.key}X` });
      add({ name: field(`${p.key}Y`), type: 'f32', from: 'point', key: `${p.key}Y` });
    } else add({ name: field(p.key), type: p.type === 'color' ? 'vec3f' : 'f32', from: p.type === 'color' ? 'color' : p.type === 'layer' ? 'layer' : 'param', key: p.key });
  }
  // the pass's own uniforms: their types come from what uniforms() returns for the defaults
  if (pass.uniforms) {
    const defaults = Object.fromEntries((def.params || []).map((p) => [p.key, p.def]));
    let sample = {};
    try {
      sample = pass.uniforms(defaults, { w: 1920, h: 1080, unit: 1 }) || {};
    } catch {}
    for (const [k, v] of Object.entries({ ...sample, ...(pass.types || {}) })) {
      const type = pass.types?.[k] || typeOfValue(v);
      if (!type) throw new Error(`uniform ${k}: only numbers and 2-4 number arrays`);
      add({ name: field(k.replace(/^u_/, '')), type, from: 'extra', key: k });
    }
  }
  return layoutStruct(fields);
}

/**
 * Offsets for a uniform struct by WGSL's rules: fields [{ name, type }] with type f32, vec2f,
 * vec3f, vec4f or vec4f[N]. The first field stays first; the rest are ordered biggest alignment
 * first, so little padding is needed. Returns { fields (with offset), bytes, struct }.
 */
export function layoutStruct(fields, name = 'U') {
  const order = (t) => (t.includes('[') ? -1 : { vec4f: 0, vec3f: 1, vec2f: 2, f32: 3 }[t]);
  const sorted = [fields[0], ...fields.slice(1).sort((a, b) => order(a.type) - order(b.type))];
  let off = 0;
  for (const f of sorted) {
    const arr = /^vec4f\[(\d+)\]$/.exec(f.type);
    const [size, align] = arr ? [16 * Number(arr[1]), 16] : SIZE[f.type];
    off = Math.ceil(off / align) * align;
    f.offset = off;
    off += size;
  }
  const bytes = Math.max(16, Math.ceil(off / 16) * 16);
  const wgslType = (t) => (t.includes('[') ? `array<vec4f, ${t.match(/\[(\d+)\]/)[1]}>` : t);
  return { fields: sorted, bytes, struct: `struct ${name} {\n${sorted.map((f) => `  ${f.name}: ${wgslType(f.type)},`).join('\n')}\n};` };
}

/** Write values (by field name: numbers or number arrays) into a buffer for that layout. */
export function packStruct(layout, values) {
  const data = new Float32Array(layout.bytes / 4);
  for (const f of layout.fields) {
    const v = values[f.name];
    if (v == null) continue;
    if (Array.isArray(v) || ArrayBuffer.isView(v)) data.set(Array.from(v).map(Number), f.offset / 4);
    else data[f.offset / 4] = Number(v) || 0;
  }
  return data;
}

/** The whole module of a pass: header (bindings, vertex stage), helpers, the effect, entry point. */
export function passModule(layout, body) {
  return `${layout.struct}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var t_tex: texture_2d<f32>;
@group(0) @binding(3) var t_in: texture_2d<f32>;
@group(0) @binding(4) var t_map: texture_2d<f32>;
@group(0) @binding(5) var t_lut: texture_2d<f32>;
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  let xy = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  var o: VOut;
  o.pos = vec4f(xy, 0.0, 1.0);
  o.uv = vec2f(xy.x * 0.5 + 0.5, 0.5 - xy.y * 0.5);
  return o;
}
${WGSL_COMMON}
${body}
@fragment fn fs(v: VOut) -> @location(0) vec4f { return fx(v.uv); }
`;
}

/** Plain copy (blit / to the canvas), with the same bindings. */
export const COPY_BODY = 'fn fx(uv: vec2f) -> vec4f { return smp(t_tex, uv); }';
