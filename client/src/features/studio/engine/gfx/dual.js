/*
 * Effects written once for both engines. The body is a small part of GLSL; twin() turns it into
 * WGSL, so WebGL and WebGPU always run the same sums (Lab > GPU parity checks it all the same).
 *
 * A body has `vec4 fx(vec2 p)`: p in canvas pixels from the top left, a premultiplied colour back.
 * Rules, so that both languages can say it:
 *   sample with at(u_tex | u_in | u_map, p), lut(x) or strip(uv) of the table; no `c.xy = ...`, no `a ? b : c`: pick(cond, a, b)
 *   (both sides are worked out); braces round every if / for; a function never changes its arguments;
 *   no variable called `u` (the uniforms' name in WGSL); mod1(x, y), atan2(y, x), sat(v) = clamp to 0..1; min / max / clamp with values of one type.
 * Uniforms: u_<param> as everywhere, and u_time, u_unit, u_lite, u_res. rnd(cell, k): 0..1.
 */
import { shader } from './fxKit';

const GLSL_HELP = `#define pick(c, a, b) ((c) ? (a) : (b))
#define mod1 mod
#define atan2 atan
#define sat(v) clamp(v, 0.0, 1.0)
vec4 lut(float x) { return texture(u_lut, vec2(x * 0.99609 + 0.00195, 0.5)); }
vec4 strip(vec2 q) { return texture(u_lut, q); }
uint pcg(uint v) { uint s = v * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
float rnd(vec2 c, float k) { return float(pcg(uint(int(c.x)) + pcg(uint(int(c.y)) + pcg(uint(int(k))))) >> 8u) / 16777216.0; }
`;
const WGSL_HELP = /* wgsl */ `
fn lut(x: f32) -> vec4f { return smp(t_lut, vec2f(x * 0.99609 + 0.00195, 0.5)); }
fn strip(q: vec2f) -> vec4f { return smp(t_lut, q); }
fn pcg(v: u32) -> u32 { let s = v * 747796405u + 2891336453u; let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
fn rnd(c: vec2f, k: f32) -> f32 { return f32(pcg(u32(i32(c.x)) + pcg(u32(i32(c.y)) + pcg(u32(i32(k))))) >> 8u) / 16777216.0; }
`;
const TYPES = { float: 'f32', int: 'i32', bool: 'bool', vec2: 'vec2f', vec3: 'vec3f', vec4: 'vec4f' };
const ANY = Object.keys(TYPES).join('|');

/** Split at the commas that are not inside brackets. */
function parts(s) {
  const out = [];
  let deep = 0, from = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') deep++;
    else if (s[i] === ')') deep--;
    else if (s[i] === ',' && !deep) {
      out.push(s.slice(from, i));
      from = i + 1;
    }
  }
  return [...out, s.slice(from)].map((x) => x.trim());
}

/** pick(cond, a, b) -> select(b, a, cond), from the inside out. */
function selects(s) {
  for (let i = s.lastIndexOf('pick('); i >= 0; i = s.lastIndexOf('pick(')) {
    let deep = 0, end = i + 4;
    do {
      if (s[end] === '(') deep++;
      else if (s[end] === ')') deep--;
      end++;
    } while (deep);
    const [c, a, b] = parts(s.slice(i + 5, end - 1));
    s = `${s.slice(0, i)}select(${b}, ${a}, ${c})${s.slice(end)}`;
  }
  return s;
}

/** The body as WGSL. `reserved(name)`: what a setting is called in the uniform block. */
export function twin(body, reserved = (k) => k) {
  let s = body.replace(/\/\/.*$/gm, '');
  // functions, then the variables declared in them
  s = s.replace(new RegExp(`\\b(${ANY}) (\\w+)\\(([^)]*)\\) \\{`, 'g'), (m, type, name, args) => {
    const list = args.trim() ? args.split(',').map((a) => a.trim().split(/\s+/)).map(([t, n]) => `${n}: ${TYPES[t]}`) : [];
    return `fn ${name}(${list.join(', ')}) -> ${TYPES[type]} {`;
  });
  s = s.replace(new RegExp(`(^|[;{}(\\n]\\s*)(${ANY}) (\\w+(?: = |[,;])[^;]*);?`, 'g'), (m, before, type, rest) => {
    const list = parts(rest.replace(/;$/, ''));
    return `${before}${list.map((d) => {
      const [, name, value] = /^(\w+)(?: = ([\s\S]*))?$/.exec(d);
      return `var ${name}: ${TYPES[type]}${value === undefined ? '' : ` = ${value}`};`;
    }).join(' ')}`;
  });
  s = selects(s)
    .replace(/\b(float|int|vec2|vec3|vec4)\(/g, (m, t) => `${TYPES[t]}(`)
    .replace(/\bsat\(/g, 'saturate(')
    .replace(/\bu_(tex|in|map)\b/g, 't_$1')
    .replace(/\bu_(\w+)/g, (m, k) => `u.${['res', 'time', 'unit', 'lite'].includes(k) ? k : reserved(k)}`)
    .replace(/\bfx\(/g, 'fx0(');
  return `${WGSL_HELP}${s}\nfn fx(uv: vec2f) -> vec4f { return fx0(pxOf(uv)); }`;
}

const COMMON_UNIFORMS = new Set(['tex', 'in', 'map', 'lut', 'res', 'time', 'unit', 'lite']);

/** The GLSL pass: the body with the uniforms it names declared. */
function pass(def, body, uniforms) {
  const colours = new Set(def.params.filter((p) => p.type === 'color').map((p) => p.key));
  let extra = {};
  if (uniforms) extra = uniforms(Object.fromEntries(def.params.map((p) => [p.key, p.def])), { w: 1920, h: 1080, unit: 1 });
  const typeOf = (k) => (colours.has(k) ? 'vec3' : Array.isArray(extra[`u_${k}`]) ? `vec${extra[`u_${k}`].length}` : 'float');
  const names = new Set([...body.matchAll(/\bu_(\w+)/g)].map((m) => m[1]).filter((k) => !COMMON_UNIFORMS.has(k)));
  const decl = [...names].map((k) => `uniform ${typeOf(k)} u_${k};`).join('\n');
  return { fs: shader(`${GLSL_HELP}${decl}\n${body}\nvoid main() { o = fx(pxOf()); }`), ...(uniforms ? { uniforms } : {}), body };
}

/**
 * An effect from one body, or several run after each other (u_in is then the effect's input).
 * `code`: a body, or [body | { code, uniforms }].
 */
export function dual({ code, ...def }) {
  const list = (Array.isArray(code) ? code : [code]).map((c) => (typeof c === 'string' ? { code: c } : c));
  return { ...def, passes: list.map((c) => pass(def, c.code, c.uniforms)), twin: true };
}

/** A gaussian along one direction, `radius`: canvas pixels (GLSL). Two of them make a blur. */
export const gauss = (radius, dir) => ({
  code: `vec4 fx(vec2 p) {
  float r = max(0.0, ${radius});
  if (r < 0.5) { return at(u_tex, p); }
  float sigma = r / 2.0, n = pick(u_lite > 0.5, 12.0, 24.0), gap = max(1.0, r / n), w = 0.0;
  vec4 sum = vec4(0.0);
  for (float i = -n; i <= n; i += 1.0) {
    float k = exp(-0.5 * i * i * gap * gap / (sigma * sigma));
    sum += at(u_tex, p + u_dir * i * gap) * k;
    w += k;
  }
  return sum / w;
}`,
  uniforms: () => ({ u_dir: dir }),
});
