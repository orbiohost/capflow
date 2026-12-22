/*
 * Custom Shader (Advanced editor effect `customShader`): the user's WGSL source declares its
 * controls in header comments, one per line:
 *
 *   // @param amount  number  0 1 0.5        name, type, min, max, default
 *   // @param spin    angle   45             default in degrees
 *   // @param mix     percent 50
 *   // @param invert  checkbox 0
 *   // @param tint    color   #ff8800
 *   // @param centre  point   960 540        default in comp pixels
 *
 * Each declared control is stored in a fixed slot of the effect (s1..s8 numbers, c1..c4 colours,
 * q1..q2 points), so keyframes, expressions, Essential Graphics and presets treat them like any
 * other effect setting. Shared by the editor (engine/gpu/customShader.js) and the MCP tools.
 */

export const SHADER_MAX_BYTES = 64 * 1024;

export const SHADER_SLOTS = {
  number: ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'],
  color: ['c1', 'c2', 'c3', 'c4'],
  point: ['q1', 'q2'],
};

// controls are fields of u (u.<name>): not the frame's own fields, and not WGSL keywords
const TAKEN = new Set([
  'res', 'time', 'unit', 'lite',
  'fn', 'let', 'var', 'const', 'if', 'else', 'for', 'loop', 'while', 'return', 'struct', 'true', 'false', 'switch', 'case',
  'default', 'break', 'continue', 'discard', 'override', 'alias', 'enable', 'requires', 'diagnostic', 'array', 'mat2x2f',
  'vec2f', 'vec3f', 'vec4f', 'f32', 'i32', 'u32', 'bool', 'f16', 'sampler', 'smooth', 'texture', 'target', 'filter', 'module',
]);

const KIND = { number: 'number', float: 'number', angle: 'number', percent: 'number', checkbox: 'number', bool: 'number', color: 'color', colour: 'color', point: 'point' };

/**
 * The controls declared in `source`: { params: [{ name, type, slot, min, max, def, line }],
 * errors: [{ line, message }] } (lines from 1). type is number | angle | percent | checkbox |
 * color | point.
 */
export function parseShaderParams(source) {
  const params = [];
  const errors = [];
  const used = { number: 0, color: 0, point: 0 };
  const names = new Set();
  String(source || '').split('\n').forEach((text, i) => {
    const m = /^\s*\/\/\s*@param\s+(.*)$/.exec(text);
    if (!m) return;
    const line = i + 1;
    const [name, rawType = 'number', ...rest] = m[1].trim().split(/\s+/);
    let type = String(rawType).toLowerCase();
    if (type === 'float') type = 'number';
    if (type === 'bool') type = 'checkbox';
    if (type === 'colour') type = 'color';
    const kind = KIND[type];
    if (!name || !/^[A-Za-z][A-Za-z0-9_]{0,30}$/.test(name)) return errors.push({ line, message: `"${name || ''}" is not a usable name (letters, digits and _, starting with a letter)` });
    if (TAKEN.has(name) || name.startsWith('__')) return errors.push({ line, message: `"${name}" is already used by WGSL or the effect: pick another name` });
    if (names.has(name)) return errors.push({ line, message: `"${name}" is declared twice` });
    if (!kind) return errors.push({ line, message: `Unknown type "${rawType}": number, angle, percent, checkbox, color or point` });
    const slots = SHADER_SLOTS[kind];
    if (used[kind] >= slots.length) return errors.push({ line, message: `At most ${slots.length} ${kind === 'number' ? 'number / angle / percent / checkbox' : kind} controls` });
    const slot = slots[used[kind]++];
    names.add(name);
    const n = rest.map(Number);
    let p;
    if (type === 'color') {
      const hex = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(rest[0] || '');
      p = { def: hex ? `#${hex[1].length === 3 ? hex[1].split('').map((x) => x + x).join('') : hex[1]}`.toLowerCase() : '#ffffff' };
    } else if (type === 'point') p = { def: [Number.isFinite(n[0]) ? n[0] : 960, Number.isFinite(n[1]) ? n[1] : 540] };
    else if (type === 'checkbox') p = { min: 0, max: 1, def: n[0] ? 1 : 0 };
    else if (type === 'angle') p = { min: -36000, max: 36000, def: Number.isFinite(n[0]) ? n[0] : 0 };
    else if (type === 'percent') p = { min: 0, max: 100, def: Number.isFinite(n[0]) ? n[0] : 50 };
    else {
      // number: min max default, or just a default
      const [a, b, d] = n;
      if (rest.length >= 2 && Number.isFinite(a) && Number.isFinite(b)) p = { min: Math.min(a, b), max: Math.max(a, b), def: Number.isFinite(d) ? d : Math.min(a, b) };
      else p = { min: -1e6, max: 1e6, def: Number.isFinite(a) ? a : 0 };
      p.def = Math.max(p.min, Math.min(p.max, p.def));
    }
    params.push({ name, type, slot, line, ...p });
  });
  return { params, errors };
}

/** The slot keys a declared control is stored under (points have X and Y). */
export const slotKeys = (p) => (p.type === 'point' ? [`${p.slot}X`, `${p.slot}Y`] : [p.slot]);

/**
 * Effect params after the source changed from `before` to `after`: a control that is new, or now
 * stored in another slot, starts at its declared default; the others keep their values.
 */
export function applyShaderSource(params, after, before = params.source) {
  const old = new Map(parseShaderParams(before).params.map((p) => [p.name, p]));
  const out = { ...params, source: after };
  for (const p of parseShaderParams(after).params) {
    const was = old.get(p.name);
    if (was && was.slot === p.slot && was.type === p.type) continue;
    if (p.type === 'point') [out[`${p.slot}X`], out[`${p.slot}Y`]] = p.def;
    else out[p.slot] = p.def;
  }
  return out;
}
