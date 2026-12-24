/*
 * The shader language of the GPU transitions: WGSL with every type written out, so that one source
 * runs on both engines. runWebGpu.js uses it as it is; toGlsl() below turns it into WebGL's language.
 *
 * Two kinds of transition (packs/*.js):
 *   picture  fn tr(uv: vec2f) -> vec4f                 the colour of every pixel
 *   pieces   fn back(uv: vec2f) -> vec4f               what is behind
 *            fn vert(i: i32, c: vec2f) -> V            corner c (0..1) of piece i: V(place, a, b)
 *            fn frag(a: vec4f, b: vec4f) -> vec4f      its colour (nearly clear pixels are left out)
 *
 * uv is 0..1 from the top left. cen(uv) gives q: the middle is 0, the shorter side of the frame is 1
 * long, y goes down. Colours are premultiplied. Everything depends on u.p (0..1) alone.
 *
 * Rules, so that both languages take it: `let` / `var` / `const` always with a type; no array, no
 * pointer, no assignment to several components; ss() instead of smoothstep(); i32 and f32 converted
 * by hand; every `if` with braces.
 */
const U_FIELDS = [['res', 'vec2f'], ['p', 'f32'], ['amt', 'f32'], ['col', 'vec3f'], ['t', 'f32'], ['grid', 'vec2f'], ['px', 'f32'], ['asp', 'f32'], ['ext', 'vec2f'], ['lite', 'f32'], ['pad', 'f32']];
export const U_FLOATS = 16;

export const WGSL_HEAD = `
struct Uni { ${U_FIELDS.map(([n, t]) => `${n}: ${t}`).join(', ')} };
struct V { pos: vec4f, a: vec4f, b: vec4f };
@group(0) @binding(0) var<uniform> u: Uni;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var texA: texture_2d<f32>;
@group(0) @binding(3) var texB: texture_2d<f32>;
fn tA(uv: vec2f, l: f32) -> vec4f { return textureSampleLevel(texA, samp, uv, l); }
fn tB(uv: vec2f, l: f32) -> vec4f { return textureSampleLevel(texB, samp, uv, l); }
`;

const TYPES = { f32: 'float', i32: 'int', vec2f: 'vec2', vec3f: 'vec3', vec4f: 'vec4', vec2i: 'ivec2', mat2x2f: 'mat2', mat3x3f: 'mat3' };
const glType = (s) => s.replace(/\b(?:f32|i32|vec[234]f|vec2i|mat2x2f|mat3x3f)\b/g, (t) => TYPES[t]);

export const GLSL_HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(std140) uniform Uni { ${U_FIELDS.map(([n, t]) => `${glType(t)} ${n};`).join(' ')} } u;
uniform sampler2D texA;
uniform sampler2D texB;
struct V { vec4 pos; vec4 a; vec4 b; };
vec4 tA(vec2 uv, float l) { return textureLod(texA, uv, l); }
vec4 tB(vec2 uv, float l) { return textureLod(texB, uv, l); }
float atan2(float y, float x) { return atan(y, x); }
float select(float a, float b, bool c) { return c ? b : a; }
vec2 select(vec2 a, vec2 b, bool c) { return c ? b : a; }
vec3 select(vec3 a, vec3 b, bool c) { return c ? b : a; }
vec4 select(vec4 a, vec4 b, bool c) { return c ? b : a; }
`;

/** The typed WGSL described above as GLSL ES 3. */
export function toGlsl(src) {
  return glType(src
    .replace(/\bfn (\w+)\(([^)]*)\)\s*(?:->\s*(\w+))?\s*\{/g, (_, name, args, ret) => `${ret || 'void'} ${name}(${args.split(',').filter((a) => a.trim()).map((a) => a.split(':').map((x) => x.trim()).reverse().join(' ')).join(', ')}) {`)
    .replace(/\bconst (\w+)\s*:\s*(\w+)/g, 'const $2 $1')
    .replace(/\b(?:let|var) (\w+)\s*:\s*(\w+)/g, '$2 $1'));
}

/** What every transition can use. */
export const KIT = `
const PI: f32 = 3.14159265;
fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
fn ss(a: f32, b: f32, x: f32) -> f32 { let t: f32 = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
fn part(a: f32, b: f32) -> f32 { return clamp((u.p - a) / (b - a), 0.0, 1.0); }
fn eio(x: f32) -> f32 { let t: f32 = sat(x); if (t < 0.5) { return 4.0 * t * t * t; } let r: f32 = 2.0 - 2.0 * t; return 1.0 - r * r * r * 0.5; }
fn eo(x: f32) -> f32 { let t: f32 = 1.0 - sat(x); return 1.0 - t * t * t; }
fn ei(x: f32) -> f32 { let t: f32 = sat(x); return t * t * t; }
fn eback(x: f32) -> f32 { let t: f32 = sat(x) - 1.0; return 1.0 + 2.4 * t * t * t + 1.4 * t * t; }
fn bell(x: f32) -> f32 { return sin(PI * sat(x)); }
fn mod1(x: f32, y: f32) -> f32 { return x - y * floor(x / y); }
fn cen(uv: vec2f) -> vec2f { return (uv - vec2f(0.5)) * u.ext * 2.0; }
fn unc(q: vec2f) -> vec2f { return q / (u.ext * 2.0) + vec2f(0.5); }
fn rot(q: vec2f, a: f32) -> vec2f { let c: f32 = cos(a); let s: f32 = sin(a); return vec2f(q.x * c - q.y * s, q.x * s + q.y * c); }
fn mir(uv: vec2f) -> vec2f { return vec2f(1.0) - abs(fract(uv * 0.5) * 2.0 - vec2f(1.0)); }
fn A(uv: vec2f) -> vec4f { return tA(uv, 0.0); }
fn B(uv: vec2f) -> vec4f { return tB(uv, 0.0); }
fn mA(uv: vec2f) -> vec4f { return tA(mir(uv), 0.0); }
fn mB(uv: vec2f) -> vec4f { return tB(mir(uv), 0.0); }
fn inside(uv: vec2f) -> f32 { let d: vec2f = min(uv, vec2f(1.0) - uv); return step(0.0, min(d.x, d.y)); }
fn h11(x: f32) -> f32 { var a: f32 = fract((x + 3.7) * 0.1031); a = a * (a + 33.33); a = a * (a + a); return fract(a); }
fn h21(p: vec2f) -> f32 { var a: vec3f = fract(vec3f(p.x, p.y, p.x) * 0.1031); a = a + vec3f(dot(a, vec3f(a.y, a.z, a.x) + vec3f(33.33))); return fract((a.x + a.y) * a.z); }
fn h22(p: vec2f) -> vec2f { return vec2f(h21(p), h21(p + vec2f(37.3, 91.7))); }
fn vn(p: vec2f) -> f32 {
  let i: vec2f = floor(p); let f: vec2f = p - i; let w: vec2f = f * f * (vec2f(3.0) - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2f(1.0, 0.0)), w.x), mix(h21(i + vec2f(0.0, 1.0)), h21(i + vec2f(1.0, 1.0)), w.x), w.y);
}
fn fbm(p0: vec2f) -> f32 {
  var p: vec2f = p0; var s: f32 = 0.0; var a: f32 = 0.533;
  for (var i: i32 = 0; i < 4; i++) { s = s + a * vn(p); a = a * 0.5; p = p * 2.03 + vec2f(5.2, 1.3); }
  return s;
}
fn curl(p: vec2f) -> vec2f { let e: f32 = 0.08; return vec2f(vn(p + vec2f(0.0, e)) - vn(p - vec2f(0.0, e)), vn(p - vec2f(e, 0.0)) - vn(p + vec2f(e, 0.0))) / (2.0 * e); }
fn lum(c: vec4f) -> f32 { return dot(c.rgb, vec3f(0.2126, 0.7152, 0.0722)); }
fn over(d: vec4f, s: vec4f) -> vec4f { return s + d * (1.0 - s.a); }
fn dim(c: vec4f, k: f32) -> vec4f { return vec4f(c.rgb * k, c.a); }
fn lit(c: vec4f, l: vec3f) -> vec4f { return vec4f(c.rgb + l, c.a); }
fn solid(c: vec3f, a: f32) -> vec4f { return vec4f(c * a, a); }
fn hue(h: f32) -> vec3f { return clamp(abs(fract(vec3f(h, h + 0.6667, h + 0.3333)) * 6.0 - vec3f(3.0)) - vec3f(1.0), vec3f(0.0), vec3f(1.0)); }
fn sdBox(q: vec2f, b: vec2f) -> f32 { let d: vec2f = abs(q) - b; return length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0); }
fn sdR(q: vec2f, b: vec2f, r: f32) -> f32 { return sdBox(q, b - vec2f(r)) - r; }
fn sdSeg(q: vec2f, a: vec2f, b: vec2f) -> f32 { let pa: vec2f = q - a; let ba: vec2f = b - a; return length(pa - ba * clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0)); }
// how much of the pixel is inside, for a distance in q units
fn cov(d: f32) -> f32 { return clamp(0.5 - d / u.px, 0.0, 1.0); }
fn shadow(d: f32, soft: f32) -> f32 { return exp(-max(d, 0.0) / soft); }
// the whole frame of A / B as a card: its middle, its size (1 = full), its corner radius
fn cardA(q: vec2f, c: vec2f, s: f32, r: f32) -> vec4f { let k: vec2f = q - c; return A(unc(k / s)) * cov(sdR(k, u.ext * s, r)); }
fn cardB(q: vec2f, c: vec2f, s: f32, r: f32) -> vec4f { let k: vec2f = q - c; return B(unc(k / s)) * cov(sdR(k, u.ext * s, r)); }
// split colours along a direction (in uv)
fn cA(uv: vec2f, d: vec2f) -> vec4f { let m: vec4f = mA(uv); return vec4f(mA(uv + d).r, m.g, mA(uv - d).b, m.a); }
fn cB(uv: vec2f, d: vec2f) -> vec4f { let m: vec4f = mB(uv); return vec4f(mB(uv + d).r, m.g, mB(uv - d).b, m.a); }
// a round blur of radius r (q units)
fn softA(uv: vec2f, r: f32) -> vec4f {
  let l: f32 = max(log2(max(r / u.px, 0.001)) - 1.6, 0.0); var s: vec4f = tA(mir(uv), l);
  for (var i: i32 = 1; i < 14; i++) { let k: f32 = f32(i); s = s + tA(mir(uv + vec2f(cos(k * 2.4), sin(k * 2.4)) * sqrt(k / 14.0) * r / (u.ext * 2.0)), l); }
  return s / 14.0;
}
fn softB(uv: vec2f, r: f32) -> vec4f {
  let l: f32 = max(log2(max(r / u.px, 0.001)) - 1.6, 0.0); var s: vec4f = tB(mir(uv), l);
  for (var i: i32 = 1; i < 14; i++) { let k: f32 = f32(i); s = s + tB(mir(uv + vec2f(cos(k * 2.4), sin(k * 2.4)) * sqrt(k / 14.0) * r / (u.ext * 2.0)), l); }
  return s / 14.0;
}
// distance to the edge of the nearest uneven cell, and the cell: (edge, id x, id y)
fn cells(p: vec2f) -> vec3f {
  let n: vec2f = floor(p); let f: vec2f = p - n; var best: vec2f = vec2f(0.0); var at: vec2f = vec2f(0.0); var m: f32 = 9.0;
  for (var j: i32 = -1; j < 2; j++) { for (var i: i32 = -1; i < 2; i++) { let g: vec2f = vec2f(f32(i), f32(j)); let r: vec2f = g + h22(n + g) - f; let d: f32 = dot(r, r); if (d < m) { m = d; best = r; at = g; } } }
  var e: f32 = 9.0;
  for (var j: i32 = -2; j < 3; j++) { for (var i: i32 = -2; i < 3; i++) { let g: vec2f = at + vec2f(f32(i), f32(j)); let r: vec2f = g + h22(n + g) - f; let d: vec2f = r - best; if (dot(d, d) > 0.00001) { e = min(e, dot(0.5 * (best + r), normalize(d))); } } }
  return vec3f(e, n + at);
}
`;

/** Places in depth, for the pieces kind. z = 0 is the frame itself; the eye is 1.6 in front of it. */
export const KIT3D = `
fn proj(p: vec3f) -> vec4f { let w: f32 = (1.6 - p.z) / 1.6; let f: f32 = 14.0; let n: f32 = 0.03; return vec4f(p.x / u.ext.x, -p.y / u.ext.y, f / (f - n) * (w - n), w); }
fn cellOf(i: i32) -> vec2f { let n: i32 = i32(u.grid.x); return vec2f(f32(i % n), f32(i / n)); }
fn rx(p: vec3f, a: f32) -> vec3f { let c: f32 = cos(a); let s: f32 = sin(a); return vec3f(p.x, p.y * c - p.z * s, p.y * s + p.z * c); }
fn ry(p: vec3f, a: f32) -> vec3f { let c: f32 = cos(a); let s: f32 = sin(a); return vec3f(p.x * c + p.z * s, p.y, p.z * c - p.x * s); }
fn rz(p: vec3f, a: f32) -> vec3f { let c: f32 = cos(a); let s: f32 = sin(a); return vec3f(p.x * c - p.y * s, p.x * s + p.y * c, p.z); }
// side f (0 front, 1 back, 2 left, 3 right, 4 top, 5 bottom) of a cube 1 wide around 0
fn cubeAt(f: i32, c: vec2f) -> vec3f {
  let k: vec2f = c - vec2f(0.5);
  if (f == 0) { return vec3f(k, 0.5); } if (f == 1) { return vec3f(-k.x, k.y, -0.5); } if (f == 2) { return vec3f(-0.5, k.y, k.x); }
  if (f == 3) { return vec3f(0.5, k.y, -k.x); } if (f == 4) { return vec3f(k.x, -0.5, k.y); } return vec3f(k.x, 0.5, -k.y);
}
fn cubeN(f: i32) -> vec3f {
  if (f == 0) { return vec3f(0.0, 0.0, 1.0); } if (f == 1) { return vec3f(0.0, 0.0, -1.0); } if (f == 2) { return vec3f(-1.0, 0.0, 0.0); }
  if (f == 3) { return vec3f(1.0, 0.0, 0.0); } if (f == 4) { return vec3f(0.0, -1.0, 0.0); } return vec3f(0.0, 1.0, 0.0);
}
`;

// the first and last moments run into the plain shots, whatever the shader does there
export const PICTURE_END = `
fn whole(uv: vec2f) -> vec4f {
  var c: vec4f = clamp(tr(uv), vec4f(0.0), vec4f(1.0));
  c = mix(mix(A(uv), c, ss(0.0, 0.06, u.p)), B(uv), ss(0.94, 1.0, u.p));
  return vec4f(c.rgb, max(c.a, max(c.r, max(c.g, c.b))));
}
`;
export const BACK_END = `
fn whole(uv: vec2f) -> vec4f { let c: vec4f = clamp(back(uv), vec4f(0.0), vec4f(1.0)); return vec4f(c.rgb, max(c.a, max(c.r, max(c.g, c.b)))); }
`;
export const isPieces = (def) => def.src.includes('fn vert(');
/** Reads blurred pictures: needs the smaller copies of both shots. */
export const needsMips = (def) => /\b(?:soft[AB]|t[AB])\(/.test(def.src);

/** The numbers a shader reads. */
export function uniformsOf(def, p, W, H, o, quality) {
  const min = Math.min(W, H), hex = parseInt(String(o.color || def.color || '#ffffff').slice(1, 7), 16);
  const [nx, ny] = def.grid ? def.grid(quality, W / H) : [1, 1];
  return {
    data: new Float32Array([W, H, p, o.I ?? 1, ((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255, p * (o.dur || 1), nx, ny, 1 / min, W / H, W / min / 2, H / min / 2, quality < 1 ? 1 : 0, 0]),
    count: nx * ny * (def.per || 1),
  };
}
