/*
 * Text animators, modelled on After Effects.
 *
 * An animator holds properties (position, scale, rotation, also in depth, opacity, fill, tracking, blur, skew)
 * and one or more selectors. The selectors decide how strongly (0..1, or below 0 for wiggly)
 * each unit of the text is selected; the properties are applied at that strength.
 *
 *   range       Start / End / Offset in %, a Shape, units based on characters, words or lines
 *   wiggly      a random amount per unit that drifts over time
 *   expression  a small formula: textIndex, textTotal, time, selectorValue, ...
 *
 * Selectors stack with a mode (add, subtract, intersect, min, max, difference) just like AE.
 * A range selector can sweep one of its values (offset, start or end) from one number to another
 * over a stretch of the clip. Selector values and properties can also be keyframed, as
 * ta.<selector id>.<value> and ta.<animator id>.<property>.
 */

import { clusters } from './graphemes.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const clamp01 = (v) => clamp(v, 0, 1);

export const EASINGS = {
  linear: (k) => k,
  easeIn: (k) => k * k * k,
  easeOut: (k) => 1 - Math.pow(1 - k, 3),
  easeInOut: (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2),
  back: (k) => {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
  },
  elastic: (k) => (k === 0 || k === 1 ? k : Math.pow(2, -10 * k) * Math.sin((k * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1),
};

const rnd = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
// smooth 1D value noise in -1..1
const noise = (x) => {
  const i = Math.floor(x), f = x - i;
  const u = f * f * (3 - 2 * f);
  return (rnd(i) * (1 - u) + rnd(i + 1) * u) * 2 - 1;
};

// ---- defaults ----------------------------------------------------------------------------

let seq = 0;
const uid = (p) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

export const PROPS = {
  x: { label: 'Position X', def: 0, min: -800, max: 800, step: 1 },
  y: { label: 'Position Y', def: 80, min: -800, max: 800, step: 1 },
  scale: { label: 'Scale', def: 0, min: 0, max: 400, step: 1, suffix: '%' },
  rotation: { label: 'Rotation', def: 90, min: -720, max: 720, step: 1, suffix: '°' },
  // in depth: each letter turns and moves in perspective, about its own middle
  z: { label: 'Position Z', def: 800, min: -1500, max: 6000, step: 5 },
  rx: { label: 'Rotation X', def: 90, min: -720, max: 720, step: 1, suffix: '°' },
  ry: { label: 'Rotation Y', def: 90, min: -720, max: 720, step: 1, suffix: '°' },
  opacity: { label: 'Opacity', def: 0, min: 0, max: 100, step: 1, suffix: '%' },
  blur: { label: 'Blur', def: 12, min: 0, max: 80, step: 0.5 },
  tracking: { label: 'Tracking', def: 30, min: -100, max: 300, step: 1 },
  skew: { label: 'Skew', def: 20, min: -80, max: 80, step: 1, suffix: '°' },
  color: { label: 'Fill colour', def: '#ffd60a', color: true },
};

export const SHAPES = [['square', 'Square'], ['rampUp', 'Ramp up'], ['rampDown', 'Ramp down'], ['triangle', 'Triangle'], ['round', 'Round'], ['smooth', 'Smooth']];
export const BASED_ON = [['chars', 'Characters'], ['charsNoSpaces', 'Characters excl. spaces'], ['words', 'Words'], ['lines', 'Lines']];
export const MODES = [['add', 'Add'], ['subtract', 'Subtract'], ['intersect', 'Intersect'], ['min', 'Min'], ['max', 'Max'], ['difference', 'Difference']];

export function makeSelector(type) {
  const base = { id: uid('sel'), type, mode: type === 'wiggly' ? 'intersect' : 'add', basedOn: 'chars', amount: 100 };
  if (type === 'range') {
    return {
      ...base, start: 0, end: 100, offset: 0, shape: 'square', smoothness: 100, easeHigh: 0, easeLow: 0, randomize: false, seed: 1,
      animate: { prop: 'offset', from: -100, to: 100, delay: 0, duration: 1, ease: 'easeOut', anchor: 'in', loop: 'none' },
    };
  }
  if (type === 'wiggly') return { ...base, minAmount: -100, maxAmount: 100, wigglesPerSecond: 2, correlation: 50, seed: 1 };
  return { ...base, expression: 'selectorValue * textIndex / textTotal' };
}

export function makeAnimator(name = 'Animator 1', props = { opacity: 0 }) {
  return { id: uid('anim'), name, enabled: true, props: { ...props }, selectors: [makeSelector('range')] };
}

// ---- keyframes on animators ------------------------------------------------------------------

/** What can be keyframed on a selector: its value's name, label and range (%). */
export const SELECTOR_NUMBERS = {
  start: { label: 'Start', def: 0, min: 0, max: 100, only: 'range' },
  end: { label: 'End', def: 100, min: 0, max: 100, only: 'range' },
  offset: { label: 'Offset', def: 0, min: -100, max: 100, only: 'range' },
  amount: { label: 'Amount', def: 100, min: -100, max: 100 },
};

/** The object and field a `ta.<id>.<field>` key sets, or null. */
export function animatorField(clip, key) {
  const [group, id, field] = key.split('.');
  if (group !== 'ta' || !field) return null;
  for (const a of clip.text?.animators || []) {
    if (a.id === id) return PROPS[field] && !PROPS[field].color ? { of: (a.props ||= {}), field, def: PROPS[field].def } : null;
    const s = a.selectors?.find((x) => x.id === id);
    if (s) return SELECTOR_NUMBERS[field] ? { of: s, field, def: SELECTOR_NUMBERS[field].def } : null;
  }
  return null;
}

/** A text's animators as they are now: keyframed (or expression) values put in. read(key) gives a value. */
export function liveAnimators(clip, read) {
  const list = clip.text?.animators;
  const keys = [...new Set([...Object.keys(clip.keyframes || {}).filter((k) => clip.keyframes[k]?.length), ...Object.keys(clip.expr || {})])].filter((k) => k.startsWith('ta.'));
  if (!list?.length || !keys.length) return list;
  const out = list.map((a) => ({ ...a, props: { ...a.props }, selectors: (a.selectors || []).map((s) => ({ ...s })) }));
  const copy = { text: { animators: out } };
  for (const key of keys) {
    const at = animatorField(copy, key);
    // (a property taken off the animator keeps its old keyframes: they do nothing)
    if (!at || !(at.field in at.of)) continue;
    at.of[at.field] = read(key);
    // keyframes take over from the sweep of the same value
    if (at.of.animate?.prop === at.field) at.of.animate = { ...at.of.animate, prop: 'none' };
  }
  return out;
}

// ---- expressions: a tiny, safe formula language (no JS is ever run) ------------------------

const FUNCS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, abs: Math.abs, sqrt: Math.sqrt, floor: Math.floor, ceil: Math.ceil, round: Math.round,
  min: Math.min, max: Math.max, pow: Math.pow, exp: Math.exp, log: Math.log, sign: Math.sign,
  clamp: (v, a = 0, b = 1) => clamp(v, a, b),
  linear: (v, a, b, c, d) => (b === a ? c : c + clamp01((v - a) / (b - a)) * (d - c)),
  ease: (v, a, b, c, d) => (b === a ? c : c + EASINGS.easeInOut(clamp01((v - a) / (b - a))) * (d - c)),
  random: (seed = 0) => rnd(seed),
  noise: (x) => noise(x),
  mod: (a, b) => ((a % b) + b) % b,
};
const CONSTS = { PI: Math.PI, E: Math.E };
const VAR_ALIASES = { i: 'textIndex', n: 'textTotal', t: 'time', s: 'selectorValue', d: 'duration' };

const exprCache = new Map();

/** Compile an expression into fn(vars) -> number. Throws with a readable message on bad input. */
export function compileExpression(src) {
  if (exprCache.has(src)) return exprCache.get(src);
  const toks = [];
  const re = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)|([A-Za-z_]\w*)|(\*\*|[-+*/%^(),?:<>]=?|==|!=|&&|\|\||!))/gy;
  let m, pos = 0;
  const s = src.trim();
  while (pos < s.length) {
    re.lastIndex = pos;
    m = re.exec(s);
    if (!m || m[0].length === 0) throw new Error(`Unexpected "${s[pos]}"`);
    pos = re.lastIndex;
    if (m[1] !== undefined) toks.push({ t: 'num', v: parseFloat(m[1]) });
    else if (m[2] !== undefined) toks.push({ t: 'id', v: m[2] });
    else toks.push({ t: 'op', v: m[3] });
    while (pos < s.length && /\s/.test(s[pos])) pos++;
  }
  let i = 0;
  const peek = () => toks[i];
  const isOp = (v) => peek()?.t === 'op' && peek().v === v;
  const expect = (v) => {
    if (!isOp(v)) throw new Error(`Expected "${v}"`);
    i++;
  };
  // precedence climbing; each level returns a closure (vars) => number
  const ternary = () => {
    const c = or();
    if (!isOp('?')) return c;
    i++;
    const a = ternary();
    expect(':');
    const b = ternary();
    return (v) => (c(v) ? a(v) : b(v));
  };
  const bin = (next, ops) => () => {
    let l = next();
    while (peek()?.t === 'op' && ops[peek().v]) {
      const f = ops[toks[i++].v];
      const r = next(), ll = l;
      l = (v) => f(ll(v), r(v));
    }
    return l;
  };
  const unary = () => {
    if (isOp('-')) { i++; const a = unary(); return (v) => -a(v); }
    if (isOp('+')) { i++; return unary(); }
    if (isOp('!')) { i++; const a = unary(); return (v) => (a(v) ? 0 : 1); }
    return power();
  };
  const power = () => {
    const b = primary();
    if (isOp('^') || isOp('**')) {
      i++;
      const e = unary();
      return (v) => Math.pow(b(v), e(v));
    }
    return b;
  };
  const mul = bin(unary, { '*': (a, b) => a * b, '/': (a, b) => (b === 0 ? 0 : a / b), '%': (a, b) => (b === 0 ? 0 : a % b) });
  const add = bin(mul, { '+': (a, b) => a + b, '-': (a, b) => a - b });
  const cmp = bin(add, { '<': (a, b) => +(a < b), '>': (a, b) => +(a > b), '<=': (a, b) => +(a <= b), '>=': (a, b) => +(a >= b), '==': (a, b) => +(a === b), '!=': (a, b) => +(a !== b) });
  const and = bin(cmp, { '&&': (a, b) => +(a && b) });
  const or = bin(and, { '||': (a, b) => +(a || b) });
  const primary = () => {
    const tok = toks[i++];
    if (!tok) throw new Error('Unexpected end');
    if (tok.t === 'num') return () => tok.v;
    if (tok.t === 'op' && tok.v === '(') {
      const e = ternary();
      expect(')');
      return e;
    }
    if (tok.t === 'id') {
      if (isOp('(')) {
        const f = FUNCS[tok.v];
        if (!f) throw new Error(`Unknown function ${tok.v}()`);
        i++;
        const args = [];
        if (!isOp(')')) {
          args.push(ternary());
          while (isOp(',')) { i++; args.push(ternary()); }
        }
        expect(')');
        return (v) => f(...args.map((a) => a(v)));
      }
      if (tok.v in CONSTS) return () => CONSTS[tok.v];
      const name = VAR_ALIASES[tok.v] || tok.v;
      if (!['textIndex', 'textTotal', 'time', 'selectorValue', 'duration', 'progress', 'lineIndex', 'wordIndex'].includes(name)) throw new Error(`Unknown name "${tok.v}"`);
      return (v) => v[name];
    }
    throw new Error(`Unexpected "${tok.v}"`);
  };
  const fn = ternary();
  if (i < toks.length) throw new Error(`Unexpected "${toks[i].v}"`);
  const safe = (v) => {
    const r = fn(v);
    return Number.isFinite(r) ? r : 0;
  };
  if (exprCache.size > 200) exprCache.clear();
  exprCache.set(src, safe);
  return safe;
}

// ---- units -------------------------------------------------------------------------------

/**
 * Index every letter (grapheme cluster: क्ष, कि or an emoji is one) of the laid-out lines by character, character-without-spaces, word and
 * line, so a selector can pick any of them.
 */
export function indexUnits(lines) {
  const chars = [];
  let c = 0, cns = 0, w = -1, inWord = false;
  lines.forEach((line, li) => {
    inWord = false;
    for (const ch of clusters(line)) {
      const space = !ch.trim();
      if (!space && !inWord) w++;
      inWord = !space;
      chars.push({ ch, line: li, chars: c++, charsNoSpaces: space ? -1 : cns++, words: space ? -1 : w, lines: li, space });
    }
  });
  return { chars, totals: { chars: c, charsNoSpaces: cns, words: w + 1, lines: lines.length } };
}

// ---- selectors ---------------------------------------------------------------------------

/** Value of a range selector's swept property at local time t, or null if it isn't swept. */
function sweptValue(a, t, dur) {
  if (!a || a.prop === 'none') return null;
  const d = Math.max(0.01, a.duration ?? 1);
  const t0 = a.anchor === 'out' ? dur - (a.delay || 0) - d : a.delay || 0;
  let k = (t - t0) / d;
  if (a.loop === 'loop' && k > 0) k %= 1;
  else if (a.loop === 'pingpong' && k > 0) {
    k %= 2;
    if (k > 1) k = 2 - k;
  }
  k = clamp01(k);
  const e = (EASINGS[a.ease] || EASINGS.linear)(k);
  return a.from + (a.to - a.from) * e;
}

/** A shuffled order for "Randomize order", fixed per seed and count. */
const orderCache = new Map();
function randomOrder(n, seed) {
  const key = `${n}:${seed}`;
  if (orderCache.has(key)) return orderCache.get(key);
  const idx = Array.from({ length: n }, (_, k) => k);
  for (let k = n - 1; k > 0; k--) {
    const j = Math.floor(rnd(seed * 97.13 + k * 13.7) * (k + 1));
    [idx[k], idx[j]] = [idx[j], idx[k]];
  }
  if (orderCache.size > 100) orderCache.clear();
  orderCache.set(key, idx);
  return idx;
}

// ease high / low bend the shape's curve near full (high) and none (low) selection
function easeHL(v, hi, lo) {
  if (!hi && !lo) return v;
  const h = clamp(hi / 100, -1, 1), l = clamp(lo / 100, -1, 1);
  const k = clamp01(v);
  const eased = k < 0.5 ? 0.5 * Math.pow(2 * k, 1 + l) : 1 - 0.5 * Math.pow(2 * (1 - k), 1 + h);
  return eased;
}

function rangeAmount(sel, idx, total, t, dur) {
  if (idx < 0 || total <= 0) return 0;
  let { start = 0, end = 100, offset = 0 } = sel;
  const sw = sweptValue(sel.animate, t, dur);
  if (sw !== null) {
    if (sel.animate.prop === 'start') start = sw;
    else if (sel.animate.prop === 'end') end = sw;
    else offset = sw;
  }
  const lo = ((Math.min(start, end) + offset) / 100) * total;
  const hi = ((Math.max(start, end) + offset) / 100) * total;
  const i = sel.randomize ? randomOrder(total, sel.seed || 1)[idx] : idx;
  let v;
  if (sel.shape === 'square' || !sel.shape) {
    // how much of this unit lies inside the range; Smoothness 0 makes it all or nothing
    const cover = clamp01(Math.min(i + 1, hi) - Math.max(i, lo));
    const sm = clamp01((sel.smoothness ?? 100) / 100);
    v = sm >= 1 ? cover : sm <= 0 ? (cover >= 0.5 ? 1 : 0) : clamp01((cover - 0.5) / sm + 0.5);
  } else {
    const c = i + 0.5;
    const span = hi - lo;
    const k = span <= 0 ? (c < lo ? -1 : 2) : (c - lo) / span;
    switch (sel.shape) {
      case 'rampUp': v = k <= 0 ? 0 : k >= 1 ? 1 : k; break;
      case 'rampDown': v = k <= 0 ? 1 : k >= 1 ? 0 : 1 - k; break;
      case 'triangle': v = k < 0 || k > 1 ? 0 : 1 - Math.abs(2 * k - 1); break;
      case 'round': v = k < 0 || k > 1 ? 0 : Math.sqrt(Math.max(0, 1 - (2 * k - 1) ** 2)); break;
      case 'smooth': v = k < 0 || k > 1 ? 0 : 0.5 - 0.5 * Math.cos(2 * Math.PI * k); break;
      default: v = 0;
    }
  }
  return easeHL(v, sel.easeHigh, sel.easeLow);
}

function wigglyAmount(sel, idx, t) {
  if (idx < 0) return 0;
  const corr = clamp01((sel.correlation ?? 50) / 100);
  const n = noise((sel.seed || 1) * 31.7 + idx * (1 - corr) * 4.3 + t * (sel.wigglesPerSecond ?? 2));
  const a = (sel.minAmount ?? -100) / 100, b = (sel.maxAmount ?? 100) / 100;
  return a + (b - a) * (n * 0.5 + 0.5);
}

function combine(mode, a, b) {
  switch (mode) {
    case 'subtract': return a - b;
    case 'intersect': return a * b;
    case 'min': return Math.min(a, b);
    case 'max': return Math.max(a, b);
    case 'difference': return Math.abs(a - b);
    default: return a + b;
  }
}

/** How strongly one animator selects a character: -1..1. */
function selection(anim, unit, totals, t, dur) {
  let v = 0;
  anim.selectors.forEach((sel, k) => {
    const based = sel.basedOn || 'chars';
    const idx = unit[based];
    const total = totals[based];
    let a;
    if (sel.type === 'wiggly') a = wigglyAmount(sel, idx, t);
    else if (sel.type === 'expression') {
      let fn;
      try {
        fn = compileExpression(sel.expression || '0');
      } catch {
        fn = () => 0;
      }
      // like AE: textIndex is 1-based and the result is a percentage
      a = idx < 0 ? 0 : fn({ textIndex: idx + 1, textTotal: total, time: t, duration: dur, progress: dur > 0 ? t / dur : 0, selectorValue: 100, lineIndex: unit.line + 1, wordIndex: unit.words + 1 }) / 100;
    } else a = rangeAmount(sel, idx, total, t, dur);
    a *= (sel.amount ?? 100) / 100;
    v = k === 0 && sel.mode !== 'subtract' && sel.mode !== 'intersect' ? a : combine(sel.mode, v, a);
  });
  return clamp(v, -1, 1);
}

// ---- applying ----------------------------------------------------------------------------

const hexRgb = (hex) => {
  const h = (hex || '#ffffff').replace('#', '');
  const f = h.length === 3 ? h.split('').map((x) => x + x).join('') : h.padEnd(6, '0');
  return [parseInt(f.slice(0, 2), 16), parseInt(f.slice(2, 4), 16), parseInt(f.slice(4, 6), 16)];
};

/**
 * Per-character transforms from every enabled animator at local time t.
 * Returns one { dx, dy, dz, scale, rotation, rx, ry, alpha, blur, tracking, skew, color } per character
 * (design units for distances), or null when there's nothing to animate.
 */
export function evaluateAnimators(animators, lines, t, dur, baseColor) {
  const list = (animators || []).filter((a) => a.enabled !== false && a.selectors?.length && Object.keys(a.props || {}).length);
  if (!list.length) return null;
  const { chars, totals } = indexUnits(lines);
  const base = hexRgb(baseColor);
  return chars.map((unit) => {
    const out = { dx: 0, dy: 0, dz: 0, scale: 1, rotation: 0, rx: 0, ry: 0, alpha: 1, blur: 0, tracking: 0, skew: 0, color: null };
    let rgb = null;
    for (const anim of list) {
      const s = selection(anim, unit, totals, t, dur);
      if (!s) continue;
      const p = anim.props;
      if (p.x !== undefined) out.dx += p.x * s;
      if (p.y !== undefined) out.dy += p.y * s;
      if (p.scale !== undefined) out.scale *= 1 + (p.scale / 100 - 1) * s;
      if (p.rotation !== undefined) out.rotation += p.rotation * s;
      if (p.z !== undefined) out.dz += p.z * s;
      if (p.rx !== undefined) out.rx += p.rx * s;
      if (p.ry !== undefined) out.ry += p.ry * s;
      if (p.opacity !== undefined) out.alpha *= 1 + (p.opacity / 100 - 1) * s;
      if (p.blur !== undefined) out.blur += p.blur * Math.abs(s);
      if (p.tracking !== undefined) out.tracking += p.tracking * s;
      if (p.skew !== undefined) out.skew += p.skew * s;
      if (p.color !== undefined) {
        const from = rgb || base, to = hexRgb(p.color), k = clamp01(s);
        rgb = from.map((c, j) => Math.round(c + (to[j] - c) * k));
      }
    }
    out.alpha = clamp01(out.alpha);
    out.scale = Math.max(0, out.scale);
    if (rgb) out.color = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
    return out;
  });
}

// ---- presets: whole looks made of animators ---------------------------------------------

const sel = (over = {}, anim = {}) => {
  const s = makeSelector('range');
  return { ...s, ...over, animate: { ...s.animate, ...anim } };
};

/** One-click animator setups. `make(dur)` returns the animators list. */
export const ANIMATOR_PRESETS = [
  { id: 'fadeChars', name: 'Fade in · chars', make: () => [{ ...makeAnimator('Fade in', { opacity: 0 }), selectors: [sel({ shape: 'rampUp', start: 0, end: 30 }, { prop: 'offset', from: -30, to: 100, duration: 1 })] }] },
  { id: 'riseWords', name: 'Rise · words', make: () => [{ ...makeAnimator('Rise', { opacity: 0, y: 60 }), selectors: [sel({ basedOn: 'words', shape: 'rampUp', end: 40 }, { from: -40, to: 100, duration: 1, ease: 'easeOut' })] }] },
  { id: 'dropChars', name: 'Drop · chars', make: () => [{ ...makeAnimator('Drop', { opacity: 0, y: -120, rotation: -30 }), selectors: [sel({ shape: 'rampUp', end: 25 }, { from: -25, to: 100, duration: 1.2, ease: 'back' })] }] },
  { id: 'popChars', name: 'Pop · chars', make: () => [{ ...makeAnimator('Pop', { opacity: 0, scale: 0 }), selectors: [sel({ shape: 'rampUp', end: 20 }, { from: -20, to: 100, duration: 0.9, ease: 'back' })] }] },
  { id: 'blurWords', name: 'Blur in · words', make: () => [{ ...makeAnimator('Blur in', { opacity: 0, blur: 24, scale: 140 }), selectors: [sel({ basedOn: 'words', shape: 'rampUp', end: 50 }, { from: -50, to: 100, duration: 1.2 })] }] },
  { id: 'randomChars', name: 'Random fade', make: () => [{ ...makeAnimator('Random fade', { opacity: 0 }), selectors: [sel({ randomize: true, seed: 7 }, { prop: 'start', from: 0, to: 100, duration: 1.2, ease: 'linear' })] }] },
  { id: 'slideLines', name: 'Slide · lines', make: () => [{ ...makeAnimator('Slide lines', { opacity: 0, x: -300 }), selectors: [sel({ basedOn: 'lines', shape: 'rampUp', end: 60 }, { from: -60, to: 100, duration: 1.2 })] }] },
  { id: 'trackIn', name: 'Tracking in', make: () => [{ ...makeAnimator('Tracking in', { opacity: 0, tracking: 80 }), selectors: [sel({}, { prop: 'start', from: 0, to: 100, duration: 1.2, ease: 'easeOut' })] }] },
  { id: 'typeOn', name: 'Type on', make: () => [{ ...makeAnimator('Type on', { opacity: 0 }), selectors: [sel({ smoothness: 0 }, { prop: 'start', from: 0, to: 100, duration: 1.5, ease: 'linear' })] }] },
  { id: 'waveLoop', name: 'Wave (loop)', make: () => [{ ...makeAnimator('Wave', { y: -40 }), selectors: [{ ...makeSelector('expression'), expression: 'sin(time * 6 - textIndex * 0.6) * 100' }] }] },
  { id: 'highlight', name: 'Highlight sweep', make: () => [{ ...makeAnimator('Highlight', { color: '#ffd60a', scale: 120 }), selectors: [sel({ shape: 'smooth', start: 0, end: 25 }, { from: -25, to: 100, duration: 1.5, ease: 'linear', loop: 'loop' })] }] },
  { id: 'jitter', name: 'Jitter', make: () => [{ ...makeAnimator('Jitter', { x: 8, y: 8, rotation: 8 }), selectors: [sel({}, { prop: 'none' }), { ...makeSelector('wiggly'), wigglesPerSecond: 6, correlation: 0 }] }] },
  { id: 'flipChars', name: 'Flip in · 3D', make: () => [{ ...makeAnimator('Flip in', { opacity: 0, ry: -100 }), selectors: [sel({ shape: 'rampUp', end: 35 }, { from: -35, to: 100, duration: 1.3, ease: 'easeOut' })] }] },
  { id: 'tiltWords', name: 'Tilt up · 3D words', make: () => [{ ...makeAnimator('Tilt up', { opacity: 0, rx: 95, y: 50 }), selectors: [sel({ basedOn: 'words', shape: 'rampUp', end: 50 }, { from: -50, to: 100, duration: 1.3, ease: 'easeOut' })] }] },
  { id: 'flyThrough', name: 'Fly in · 3D', make: () => [{ ...makeAnimator('Fly in', { opacity: 0, z: -1100, rx: -40, ry: 60 }), selectors: [sel({ shape: 'rampUp', end: 40, randomize: true, seed: 5 }, { from: -40, to: 100, duration: 1.4, ease: 'easeOut' })] }] },
  { id: 'spinLoop', name: 'Spin wave · 3D (loop)', make: () => [{ ...makeAnimator('Spin wave', { ry: 360 }), selectors: [{ ...makeSelector('expression'), expression: 'ease(mod(time - textIndex * 0.08, 3), 0, 1, 0, 100)' }] }] },
  { id: 'outFall', name: 'Fall out · chars', make: () => [{ ...makeAnimator('Fall out', { opacity: 0, y: 200, rotation: 45 }), selectors: [sel({ shape: 'rampDown', end: 25 }, { from: -25, to: 100, duration: 1, ease: 'easeIn', anchor: 'out' })] }] },
];
