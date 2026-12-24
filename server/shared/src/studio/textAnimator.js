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
  bounce: (k) => {
    const n = 7.5625, d = 2.75;
    if (k < 1 / d) return n * k * k;
    if (k < 2 / d) return n * (k -= 1.5 / d) * k + 0.75;
    if (k < 2.5 / d) return n * (k -= 2.25 / d) * k + 0.9375;
    return n * (k -= 2.625 / d) * k + 0.984375;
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
  strokeColor: { label: 'Stroke colour', def: '#ff453a', color: true },
  // added to the text's own stroke
  strokeWidth: { label: 'Stroke width', def: 6, min: -100, max: 100, step: 0.5 },
  scaleX: { label: 'Scale X', def: 0, min: 0, max: 400, step: 1, suffix: '%' },
  scaleY: { label: 'Scale Y', def: 0, min: 0, max: 400, step: 1, suffix: '%' },
  // the point each letter turns and grows about, from its middle
  anchorX: { label: 'Anchor X', def: 0, min: -500, max: 500, step: 1 },
  anchorY: { label: 'Anchor Y', def: 40, min: -500, max: 500, step: 1 },
  lineSpacing: { label: 'Line spacing', def: 40, min: -400, max: 400, step: 1 },
  // other letters in place of these: so many further in the alphabet, or one given by its number (65 = A)
  charOffset: { label: 'Character offset', def: 10, min: -500, max: 500, step: 1 },
  charValue: { label: 'Character value', def: 65, min: 32, max: 1000, step: 1 },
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
 * Returns one { dx, dy, dz, scale, sx, sy, ax, ay, rotation, rx, ry, alpha, blur, tracking, skew, color,
 * strokeWidth, strokeColor, lineSpacing, charOffset, charValue } per character
 * (design units for distances), or null when there's nothing to animate.
 */
export function evaluateAnimators(animators, lines, t, dur, baseColor, baseStroke = '#000000') {
  const list = (animators || []).filter((a) => a.enabled !== false && a.selectors?.length && Object.keys(a.props || {}).length);
  if (!list.length) return null;
  const { chars, totals } = indexUnits(lines);
  const base = hexRgb(baseColor), strokeBase = hexRgb(baseStroke);
  const mix = (from, hex, s) => hexRgb(hex).map((c, j) => Math.round(from[j] + (c - from[j]) * clamp01(s)));
  return chars.map((unit) => {
    const out = { dx: 0, dy: 0, dz: 0, scale: 1, rotation: 0, rx: 0, ry: 0, alpha: 1, blur: 0, tracking: 0, skew: 0, color: null, sx: 1, sy: 1, ax: 0, ay: 0, strokeWidth: 0, strokeColor: null, lineSpacing: 0, charOffset: 0, charValue: null };
    let rgb = null, line = null;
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
      if (p.color !== undefined) rgb = mix(rgb || base, p.color, s);
      if (p.strokeColor !== undefined) line = mix(line || strokeBase, p.strokeColor, s);
      if (p.strokeWidth !== undefined) out.strokeWidth += p.strokeWidth * s;
      if (p.scaleX !== undefined) out.sx *= 1 + (p.scaleX / 100 - 1) * s;
      if (p.scaleY !== undefined) out.sy *= 1 + (p.scaleY / 100 - 1) * s;
      if (p.anchorX !== undefined) out.ax += p.anchorX * s;
      if (p.anchorY !== undefined) out.ay += p.anchorY * s;
      if (p.lineSpacing !== undefined) out.lineSpacing += p.lineSpacing * s;
      if (p.charOffset !== undefined) out.charOffset += p.charOffset * s;
      if (p.charValue !== undefined) {
        const now = out.charValue ?? (unit.ch.codePointAt(0) || 32);
        out.charValue = now + (p.charValue - now) * clamp01(s);
      }
    }
    out.alpha = clamp01(out.alpha);
    out.scale = Math.max(0, out.scale);
    out.sx = Math.max(0, out.sx);
    out.sy = Math.max(0, out.sy);
    if (rgb) out.color = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
    if (line) out.strokeColor = `rgb(${line[0]},${line[1]},${line[2]})`;
    return out;
  });
}

// the alphabets a letter stays in when it is offset: small letters stay small, digits stay digits
const ALPHABETS = [[97, 26], [65, 26], [48, 10]];
/**
 * The letter an animator puts in place of `ch` (Character Offset / Character Value). Spaces, and
 * letters outside those alphabets when offset (Hindi, emoji), stay what they are.
 */
export function otherLetter(ch, a) {
  if (!a || (!a.charOffset && a.charValue === null) || !ch.trim()) return ch;
  let code = ch.codePointAt(0);
  if (a.charValue !== null) {
    code = Math.max(33, Math.round(a.charValue));
    if (code >= 127 && code < 161) code = 161; // control characters: nothing to draw
  } else if (ch.length > 1) return ch;
  const by = Math.round(a.charOffset);
  const set = by && ALPHABETS.find(([from, n]) => code >= from && code < from + n);
  if (set) code = set[0] + ((((code - set[0] + by) % set[1]) + set[1]) % set[1]);
  return code === ch.codePointAt(0) ? ch : String.fromCodePoint(code);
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
  { id: 'decode', name: 'Decode · letters', make: () => [{ ...makeAnimator('Decode', { charOffset: 25 }), selectors: [sel({}, { prop: 'start', from: 0, to: 100, duration: 1.6, ease: 'linear' }), { ...makeSelector('wiggly'), wigglesPerSecond: 12, correlation: 0 }] }] },
  { id: 'outlineSweep', name: 'Outline sweep', make: () => [{ ...makeAnimator('Outline sweep', { strokeWidth: 5, strokeColor: '#ff453a' }), selectors: [sel({ shape: 'smooth', end: 30 }, { from: -30, to: 100, duration: 1.5, ease: 'linear', loop: 'loop' })] }] },
  { id: 'growUp', name: 'Grow up · chars', make: () => [{ ...makeAnimator('Grow up', { scaleY: 0, anchorY: 30 }), selectors: [sel({ shape: 'rampUp', end: 30 }, { from: -30, to: 100, duration: 1.1, ease: 'back' })] }] },
  { id: 'spinLoop', name: 'Spin wave · 3D (loop)', make: () => [{ ...makeAnimator('Spin wave', { ry: 360 }), selectors: [{ ...makeSelector('expression'), expression: 'ease(mod(time - textIndex * 0.08, 3), 0, 1, 0, 100)' }] }] },
  { id: 'outFall', name: 'Fall out · chars', make: () => [{ ...makeAnimator('Fall out', { opacity: 0, y: 200, rotation: 45 }), selectors: [sel({ shape: 'rampDown', end: 25 }, { from: -25, to: 100, duration: 1, ease: 'easeIn', anchor: 'out' })] }] },
];

// ---- the library: every look, by letter / word / line, in order, backwards or mixed up ---------

/** [id, name, props, extra]: how a piece looks before it comes in (or after it has gone). extra: { ease, dur } */
export const TEXT_LOOKS = [
  ['fade', 'Fade', { opacity: 0 }],
  ['rise', 'Rise', { opacity: 0, y: 60 }],
  ['drop', 'Drop', { opacity: 0, y: -90 }],
  ['fromLeft', 'From the left', { opacity: 0, x: -120 }],
  ['fromRight', 'From the right', { opacity: 0, x: 120 }],
  ['bounce', 'Bounce', { opacity: 0, y: -160 }, { ease: 'bounce', dur: 1.5 }],
  ['pop', 'Pop', { opacity: 0, scale: 0 }, { ease: 'back' }],
  ['shrink', 'From large', { opacity: 0, scale: 280 }],
  ['blur', 'Blur', { opacity: 0, blur: 24 }],
  ['blurRise', 'Blur and rise', { opacity: 0, blur: 18, y: 50 }],
  ['blurZoom', 'Blur zoom', { opacity: 0, blur: 30, scale: 190 }],
  ['spin', 'Spin', { opacity: 0, rotation: 200, scale: 0 }],
  ['swing', 'Swing', { opacity: 0, rotation: -75, anchorY: -40 }, { ease: 'back' }],
  ['tilt', 'Tilt', { opacity: 0, rotation: 25, y: 45 }],
  ['grow', 'Grow up', { scaleY: 0, anchorY: 30 }],
  ['open', 'Open sideways', { scaleX: 0 }],
  ['squash', 'Squash', { opacity: 0, scaleX: 240, scaleY: 10 }, { ease: 'back' }],
  ['skid', 'Skid', { opacity: 0, x: -160, skew: 45 }, { ease: 'back' }],
  ['spread', 'Spread', { opacity: 0, tracking: 70 }],
  ['flip', 'Flip · 3D', { opacity: 0, ry: -100 }],
  ['tumble', 'Tip over · 3D', { opacity: 0, rx: 95, y: 40 }],
  ['near', 'From the camera · 3D', { opacity: 0, z: 750 }],
  ['far', 'From far away · 3D', { opacity: 0, z: -1500 }],
  ['storm', 'Storm · 3D', { opacity: 0, z: -900, rx: 160, ry: 120, x: 90, y: -90 }],
  ['ink', 'Outline first', { opacity: 0, strokeWidth: 10, blur: 6 }],
  ['glint', 'Flash of colour', { opacity: 0, color: '#ffd60a', scale: 150 }],
  ['decode', 'Decode', { opacity: 0, charOffset: 14 }, { ease: 'linear', dur: 1.6 }],
];
export const LOOK_UNITS = [['chars', 'Letters'], ['words', 'Words'], ['lines', 'Lines']];
export const LOOK_ORDERS = [['forward', 'In order'], ['backward', 'Backwards'], ['mixed', 'Mixed up']];
const LOOK_WIDTH = { chars: 30, words: 45, lines: 60 };

/** Animators for a look. way: 'in' | 'out', unit: chars | words | lines, order: forward | backward | mixed. */
export function makeLook(id, { way = 'in', unit = 'chars', order = 'forward' } = {}) {
  const look = TEXT_LOOKS.find(([x]) => x === id);
  if (!look) return null;
  const [, name, props, { ease = 'easeOut', dur = 1.2 } = {}] = look;
  const w = LOOK_WIDTH[unit] || 30, back = order === 'backward', out = way === 'out';
  // the part of the text still (or already) away: behind the sweep when leaving, ahead of it when arriving
  const shape = out === back ? 'rampUp' : 'rampDown';
  const mixed = order === 'mixed' ? { randomize: true, seed: 14 } : {};
  return [{ ...makeAnimator(name, structuredClone(props)), selectors: [sel({ basedOn: unit, shape, start: 0, end: w, ...mixed }, {
    prop: 'offset', from: back ? 100 : -w, to: back ? -w : 100, duration: dur, ease: out ? { back: 'easeIn', bounce: 'easeIn', easeOut: 'easeIn' }[ease] || ease : ease, ...(out ? { anchor: 'out' } : {}),
  })] }];
}

const loop = (id, name, props, expression) => ({ id, name, make: () => [{ ...makeAnimator(name, structuredClone(props)), selectors: [{ ...makeSelector('expression'), expression }] }] });
const sweep = (id, name, props, over = {}, anim = {}) => ({ id, name, make: () => [{ ...makeAnimator(name, structuredClone(props)), selectors: [sel({ shape: 'smooth', end: 30, ...over }, { from: -30, to: 100, duration: 1.6, ease: 'linear', loop: 'loop', ...anim })] }] });
/** Text that keeps moving. */
export const LOOP_PRESETS = [
  loop('loopWave', 'Wave', { y: -40 }, 'sin(time * 6 - textIndex * 0.6) * 100'),
  loop('loopRipple', 'Ripple of size', { scale: 135 }, 'max(0, sin(time * 4 - textIndex * 0.5)) * 100'),
  loop('loopSway', 'Sway', { rotation: 14 }, 'sin(time * 3 - textIndex * 0.35) * 100'),
  loop('loopBreathe', 'Breathe', { tracking: 14 }, '(sin(time * 2) + 1) * 50'),
  loop('loopSnake', 'Snake', { x: 14, y: 22 }, 'sin(time * 5 - textIndex * 0.8) * 100'),
  loop('loopHop', 'Hop one by one', { y: -60 }, 'max(0, 1 - abs(mod(time * 8, textTotal + 4) - textIndex)) * 100'),
  loop('loopTurn', 'Turn · 3D', { ry: 360 }, 'ease(mod(time - textIndex * 0.08, 3), 0, 1, 0, 100)'),
  loop('loopRoll', 'Roll · 3D', { rx: 360 }, 'ease(mod(time - textIndex * 0.06, 2.6), 0, 0.9, 0, 100)'),
  loop('loopDepth', 'In and out · 3D', { z: 260 }, 'sin(time * 3 - textIndex * 0.45) * 100'),
  loop('loopBlink', 'Blink', { opacity: 15 }, 'mod(floor(time * 3 + textIndex * 0.7), 3) < 1 ? 100 : 0'),
  sweep('sweepColour', 'Colour sweep', { color: '#ffd60a' }),
  sweep('sweepGrow', 'Grow sweep', { scale: 140 }),
  sweep('sweepWords', 'Word by word', { color: '#30d158', scale: 112 }, { basedOn: 'words' }, { duration: 2.4 }),
  sweep('sweepBlur', 'Out of focus sweep', { blur: 14, opacity: 40 }),
  sweep('sweepOutline', 'Outline sweep', { strokeWidth: 6, strokeColor: '#0a84ff' }),
  sweep('sweepLift', 'Lift sweep', { y: -34, color: '#ff9f0a' }),
];

/**
 * Any preset by id: the classic ones, the loops, and the library's looks as
 * "<look>.<in|out>.<chars|words|lines>.<forward|backward|mixed>" (what is left out: in, chars, forward).
 */
export function presetAnimators(id) {
  const one = [...ANIMATOR_PRESETS, ...LOOP_PRESETS].find((p) => p.id === id);
  if (one) return one.make();
  const [look, way = 'in', unit = 'chars', order = 'forward'] = String(id).split('.');
  if (!['in', 'out'].includes(way) || !LOOK_UNITS.some(([u]) => u === unit) || !LOOK_ORDERS.some(([o]) => o === order)) return null;
  return makeLook(look, { way, unit, order });
}
