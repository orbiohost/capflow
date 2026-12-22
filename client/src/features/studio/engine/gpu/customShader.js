/*
 * Custom Shader: an Advanced effect whose picture is the user's own WGSL (WebGPU only). The source
 * declares its controls in header comments (see @framity/shared/studio/customShader); here it
 * becomes a pass for the WebGPU effect engine (fxEngine.js), compiled on the shared device.
 *
 * What a shader writes: `fn fx(uv: vec2f) -> vec4f`, returning the premultiplied colour at uv
 * (0..1, top left). It gets the same helpers as the built-in effects (gpu/wgsl.js): t_tex (the
 * layer), smp(t, uv), at(t, px), pxOf(uv), unp, pre, luma, hash, vnoise, fbm, rgb2hsv, hsv2rgb,
 * mod1, mod2, PI, and u.res (frame size in pixels), u.time (layer seconds), u.unit (canvas pixels
 * per comp pixel). Each declared control is u.<name>: numbers as declared (angles in degrees,
 * percents 0..100, checkboxes 0 / 1), colours vec3f 0..1, points vec2f in canvas pixels.
 *
 * Safety: WGSL can't reach the network, the page or the user's files; it only computes pixels in
 * the browser's GPU sandbox. A shader that hangs the GPU loses the device: the engine marks that
 * shader as failed for the session, gets a new device and draws the layer without it.
 */
import { SHADER_MAX_BYTES, parseShaderParams, slotKeys } from '@framity/shared/studio/customShader';
import { field, passModule, uniformLayout } from './wgsl';
import { gpuDevice, whenGpuReady } from './device';

export const SHADER_TEMPLATES = [
  {
    name: 'Duotone (colour)',
    source: `// Duotone: dark parts take one colour, bright parts the other.
// @param shadows color #1b1f3b
// @param highlights color #ffcf70
// @param amount percent 100

fn fx(uv: vec2f) -> vec4f {
  let c = unp(smp(t_tex, uv));          // the layer, unpremultiplied
  let tone = mix(u.shadows, u.highlights, luma(c.rgb));
  return pre(vec4f(mix(c.rgb, tone, u.amount / 100.0), c.a));
}
`,
  },
  {
    name: 'Wave (distort)',
    source: `// Wave: shifts each row sideways along a moving sine wave.
// @param amplitude number 0 200 20
// @param wavelength number 4 2000 120
// @param speed number -10 10 1

fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);                      // this pixel, in canvas pixels
  let phase = p.y / (u.wavelength * u.unit) * 2.0 * PI + u.time * u.speed * 2.0 * PI;
  return at(t_tex, p + vec2f(sin(phase) * u.amplitude * u.unit, 0.0));
}
`,
  },
  {
    name: 'Plasma (generate)',
    source: `// Plasma: moving colour fields, over the layer or instead of it.
// @param scale number 10 2000 300
// @param speed number 0 10 1
// @param over checkbox 0

fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv) / (u.scale * u.unit);
  let t = u.time * u.speed;
  let v = sin(p.x * 3.0 + t) + sin(p.y * 4.0 - t * 1.3) + sin((p.x + p.y) * 2.0 + t * 0.7) + sin(length(p) * 5.0 - t);
  let col = vec4f(hsv2rgb(vec3f(fract(v * 0.125 + t * 0.05), 0.7, 1.0)), 1.0);
  if (u.over > 0.5) {
    let base = smp(t_tex, uv);
    return base + col * 0.5 * (1.0 - base.a);
  }
  return col;
}
`,
  },
  {
    name: 'RGB split (glitch)',
    source: `// RGB split: red and blue pulled apart around a centre.
// @param amount number 0 100 8
// @param centre point 960 540
// @param jitter percent 30

fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  let dir = normalize(p - u.centre + vec2f(0.001));
  let shake = 1.0 + (hash(vec2f(floor(u.time * 12.0), 3.0)) - 0.5) * u.jitter / 50.0;
  let off = dir * u.amount * u.unit * shake;
  let r = at(t_tex, p + off);
  let g = at(t_tex, p);
  let b = at(t_tex, p - off);
  return vec4f(r.r, g.g, b.b, max(max(r.a, g.a), b.a));
}
`,
  },
  {
    name: 'Spotlight (vignette)',
    source: `// Spotlight: darkens everything outside a soft circle.
// @param centre point 960 540
// @param radius number 10 3000 400
// @param softness number 0 2000 250
// @param darkness percent 80

fn fx(uv: vec2f) -> vec4f {
  let c = smp(t_tex, uv);
  let d = length(pxOf(uv) - u.centre) / u.unit;
  let k = smoothstep(u.radius, u.radius + u.softness, d) * u.darkness / 100.0;
  return vec4f(c.rgb * (1.0 - k), c.a);
}
`,
  },
];

export const DEFAULT_SHADER = SHADER_TEMPLATES[0].source;

const hexToRgb = (hex) => {
  const n = parseInt(String(hex || '#ffffff').replace('#', '').slice(0, 6), 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

const TYPES = { color: 'vec3f', point: 'vec2f' };
const passes = new Map(); // source -> passes (kept for the session: pipelines are cached by code)

/**
 * The engine passes for a source: [{ fs, uniforms, types }] with .key (what marks it failed) and
 * .errors (header mistakes: then there are no passes).
 */
export function customPasses(source) {
  const src = String(source || '');
  let list = passes.get(src);
  if (list) return list;
  const { params, errors } = parseShaderParams(src);
  if (src.length > SHADER_MAX_BYTES) errors.push({ line: 0, message: `The shader is over ${SHADER_MAX_BYTES / 1024} KB` });
  // (WGSL keeps these words for later: as a control's name the field would be renamed)
  for (const p of params) if (field(p.name) !== p.name) errors.push({ line: p.line, message: `"${p.name}" is a reserved word in WGSL: pick another name` });
  if (!/\bfn\s+fx\s*\(/.test(src)) errors.push({ line: 0, message: 'The shader needs fn fx(uv: vec2f) -> vec4f' });
  const types = {};
  for (const p of params) types[`u_${p.name}`] = TYPES[p.type] || 'f32';
  const pass = {
    fs: src,
    types,
    uniforms: (v, { unit = 1 } = {}) => {
      const out = {};
      for (const p of params) {
        const [k, k2] = slotKeys(p);
        if (p.type === 'color') out[`u_${p.name}`] = hexToRgb(v?.[k] ?? p.def);
        else if (p.type === 'point') out[`u_${p.name}`] = [(Number(v?.[k] ?? p.def[0]) || 0) * unit, (Number(v?.[k2] ?? p.def[1]) || 0) * unit];
        else out[`u_${p.name}`] = Number(v?.[k] ?? p.def) || 0;
      }
      return out;
    },
  };
  list = errors.length ? [] : [pass];
  list.key = `customShader:${hashOf(src)}`;
  list.errors = errors;
  list.params = params;
  if (passes.size > 200) passes.clear();
  passes.set(src, list);
  return list;
}

function hashOf(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** The whole WGSL module a source compiles to, and the line its source starts on (from 1). */
export function customModule(source) {
  const list = customPasses(source);
  const pass = list[0];
  if (!pass) return null;
  const layout = uniformLayout({ type: 'customShader', params: [] }, pass);
  const code = passModule(layout, pass.fs);
  const first = code.slice(0, code.indexOf(pass.fs)).split('\n').length;
  return { code, first, layout };
}

/**
 * Compile a source on the WebGPU device: { ok, errors: [{ line, col, message }], params, gpu }.
 * Lines are the source's own (from 1; 0 = not on a line of it). gpu: false without WebGPU (then
 * only the header was checked).
 */
export async function compileShader(source) {
  const list = customPasses(source);
  const out = { ok: false, errors: [...list.errors], params: list.params, gpu: false };
  if (list.errors.length) return out;
  await whenGpuReady();
  const gpu = gpuDevice();
  if (!gpu) return { ...out, ok: true, note: 'WebGPU is off here: only the controls were checked' };
  out.gpu = true;
  const mod = customModule(source);
  const lines = String(source).split('\n').length;
  gpu.device.pushErrorScope('validation');
  const module = gpu.device.createShaderModule({ code: mod.code, label: 'custom shader' });
  const info = await module.getCompilationInfo();
  await gpu.device.popErrorScope();
  for (const m of info.messages) {
    if (m.type !== 'error' && m.type !== 'warning') continue;
    let line = m.lineNum - mod.first + 1;
    if (line < 1 || line > lines) line = 0;
    if (m.type === 'error') out.errors.push({ line, col: line ? m.linePos : 0, message: m.message });
  }
  out.ok = !out.errors.length;
  return out;
}
