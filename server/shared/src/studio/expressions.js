/*
 * After Effects style expressions, run by a small interpreter instead of eval: project files can
 * come from other people, so expression code must never reach the page (no globals, no
 * prototypes, no network). It understands the part of JavaScript expressions are written in:
 * numbers, strings, arrays (with vector + - * /), variables, if / else, ternaries, maths and the
 * functions given below. There are no loops, so every expression finishes.
 *
 * Values are seen in After Effects units: position / anchor in pixels as [x, y], scale as
 * [x%, y%], rotation in degrees, opacity in %.
 */
import { clipEnd, ease as easeCurve, rawValueAt, setExpressionHook } from './model.js';

// ---- scope set by the compositor / timeline: the layers of the comp being drawn ----------------
let scope = { clips: [], tracks: [], W: 1920, H: 1080 };
export function setExprScope(next) {
  const prev = scope;
  scope = { ...scope, ...next };
  return prev;
}
export const restoreExprScope = (prev) => (scope = prev);

// ---- tokenizer -----------------------------------------------------------------------------
const PUNCT = ['===', '!==', '==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '(', ')', '[', ']', '{', '}', ',', ';', '.', '?', ':', '+', '-', '*', '/', '%', '!', '=', '<', '>'];
const KEYWORDS = new Set(['var', 'let', 'const', 'if', 'else', 'return', 'true', 'false', 'null', 'undefined']);

class ExprError extends Error {
  constructor(message, line) {
    super(message);
    this.line = line;
  }
}

function tokenize(src) {
  const out = [];
  let i = 0, line = 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\n') {
      out.push({ t: 'nl', line });
      line++;
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const body = src.slice(i, end < 0 ? src.length : end + 2);
      line += (body.match(/\n/g) || []).length;
      i += body.length;
      continue;
    }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i));
    if (num) {
      out.push({ t: 'num', v: parseFloat(num[0]), line });
      i += num[0].length;
      continue;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1, s = '';
      while (j < src.length && src[j] !== ch) {
        if (src[j] === '\\' && j + 1 < src.length) j++;
        if (src[j] === '\n') throw new ExprError('Unclosed string', line);
        s += src[j++];
      }
      if (j >= src.length) throw new ExprError('Unclosed string', line);
      out.push({ t: 'str', v: s, line });
      i = j + 1;
      continue;
    }
    const id = /^[A-Za-z_$][\w$]*/.exec(src.slice(i));
    if (id) {
      out.push({ t: KEYWORDS.has(id[0]) ? 'kw' : 'id', v: id[0], line });
      i += id[0].length;
      continue;
    }
    const p = PUNCT.find((x) => src.startsWith(x, i));
    if (!p) throw new ExprError(`Unexpected character "${ch}"`, line);
    out.push({ t: 'p', v: p, line });
    i += p.length;
  }
  out.push({ t: 'eof', line });
  return out;
}

// ---- parser (Pratt) ------------------------------------------------------------------------
function parse(src) {
  const toks = tokenize(src);
  let k = 0;
  const peek = (skipNl = true) => {
    let j = k;
    while (skipNl && toks[j].t === 'nl') j++;
    return toks[j];
  };
  const next = () => {
    while (toks[k].t === 'nl') k++;
    return toks[k++];
  };
  const is = (v, t = 'p') => {
    const p = peek();
    return p.t === t && p.v === v;
  };
  const expect = (v) => {
    const p = next();
    if (p.v !== v) throw new ExprError(`Expected "${v}" but found "${p.v ?? 'end'}"`, p.line);
    return p;
  };
  const endOfStatement = () => {
    // a statement ends at ; or a line break (or a closing brace / the end)
    if (toks[k].t === 'nl') return;
    if (is(';')) return next();
    const p = peek();
    if (p.t === 'eof' || (p.t === 'p' && p.v === '}') || (p.t === 'kw' && p.v === 'else')) return;
    if (toks[k].t !== 'nl') throw new ExprError(`Unexpected "${p.v}"`, p.line);
  };

  function statement() {
    const p = peek();
    if (p.t === 'kw' && (p.v === 'var' || p.v === 'let' || p.v === 'const')) {
      next();
      const decls = [];
      do {
        const name = next();
        if (name.t !== 'id') throw new ExprError('Expected a variable name', name.line);
        let init = null;
        if (is('=')) {
          next();
          init = expression();
        }
        decls.push({ name: name.v, init });
      } while (is(',') && next());
      endOfStatement();
      return { type: 'decl', decls, line: p.line };
    }
    if (p.t === 'kw' && p.v === 'if') {
      next();
      expect('(');
      const test = expression();
      expect(')');
      const then = statement();
      let other = null;
      if (peek().t === 'kw' && peek().v === 'else') {
        next();
        other = statement();
      }
      return { type: 'if', test, then, other, line: p.line };
    }
    if (p.t === 'kw' && p.v === 'return') {
      next();
      const arg = expression();
      endOfStatement();
      return { type: 'return', arg, line: p.line };
    }
    if (p.t === 'p' && p.v === '{') {
      next();
      const body = [];
      while (!is('}')) {
        if (peek().t === 'eof') throw new ExprError('Missing "}"', p.line);
        if (is(';')) {
          next();
          continue;
        }
        body.push(statement());
      }
      next();
      return { type: 'block', body, line: p.line };
    }
    const expr = expression();
    endOfStatement();
    return { type: 'expr', expr, line: p.line };
  }

  const BIN = { '||': 1, '&&': 2, '==': 3, '!=': 3, '===': 3, '!==': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };

  function expression() {
    const left = ternary();
    const p = peek();
    if (p.t === 'p' && ['=', '+=', '-=', '*=', '/='].includes(p.v)) {
      if (left.type !== 'id') throw new ExprError('Only variables can be assigned to', p.line);
      next();
      return { type: 'assign', op: p.v, name: left.name, value: expression(), line: p.line };
    }
    return left;
  }

  function ternary() {
    const test = binary(1);
    if (!is('?')) return test;
    next();
    const a = expression();
    expect(':');
    return { type: 'cond', test, a, b: expression() };
  }

  function binary(min) {
    let left = unary();
    for (;;) {
      const p = peek(false);
      const prec = p.t === 'p' ? BIN[p.v] : null;
      if (!prec || prec < min) return left;
      next();
      left = { type: 'bin', op: p.v, left, right: binary(prec + 1), line: p.line };
    }
  }

  function unary() {
    const p = peek();
    if (p.t === 'p' && (p.v === '-' || p.v === '+' || p.v === '!')) {
      next();
      return { type: 'un', op: p.v, arg: unary(), line: p.line };
    }
    return postfix(primary());
  }

  function postfix(node) {
    for (;;) {
      const p = peek(false);
      if (p.t !== 'p') return node;
      if (p.v === '(') {
        next();
        const args = [];
        while (!is(')')) {
          args.push(expression());
          if (!is(')')) expect(',');
        }
        next();
        node = { type: 'call', callee: node, args, line: p.line };
      } else if (p.v === '.') {
        next();
        const name = next();
        if (name.t !== 'id' && name.t !== 'kw') throw new ExprError('Expected a property name after "."', name.line);
        node = { type: 'member', obj: node, prop: { type: 'lit', v: name.v }, line: p.line };
      } else if (p.v === '[') {
        next();
        const prop = expression();
        expect(']');
        node = { type: 'member', obj: node, prop, line: p.line };
      } else return node;
    }
  }

  function primary() {
    const p = next();
    if (p.t === 'num' || p.t === 'str') return { type: 'lit', v: p.v };
    if (p.t === 'kw') {
      if (p.v === 'true') return { type: 'lit', v: true };
      if (p.v === 'false') return { type: 'lit', v: false };
      if (p.v === 'null' || p.v === 'undefined') return { type: 'lit', v: null };
    }
    if (p.t === 'id') return { type: 'id', name: p.v, line: p.line };
    if (p.t === 'p' && p.v === '(') {
      const e = expression();
      expect(')');
      return e;
    }
    if (p.t === 'p' && p.v === '[') {
      const items = [];
      while (!is(']')) {
        items.push(expression());
        if (!is(']')) expect(',');
      }
      next();
      return { type: 'arr', items };
    }
    throw new ExprError(p.t === 'eof' ? 'The expression ends too early' : `Unexpected "${p.v}"`, p.line);
  }

  const body = [];
  while (peek().t !== 'eof') {
    if (is(';')) {
      next();
      continue;
    }
    body.push(statement());
  }
  return body;
}

// ---- evaluation ----------------------------------------------------------------------------
const RETURN = Symbol('return');
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function vec(op, a, b, line) {
  const A = Array.isArray(a), B = Array.isArray(b);
  if (!A && !B) {
    switch (op) {
      case '+': return a + b;
      case '-': return a - b;
      case '*': return a * b;
      case '/': return a / b;
      default: return a % b;
    }
  }
  if (A && B) {
    if (op === '+' || op === '-') return a.map((x, i) => (op === '+' ? x + (b[i] ?? 0) : x - (b[i] ?? 0)));
    throw new ExprError(`Can't use "${op}" on two arrays (use mul / div)`, line);
  }
  const [arr, n, flip] = A ? [a, b, false] : [b, a, true];
  if (op === '*') return arr.map((x) => x * n);
  if (op === '/' && !flip) return arr.map((x) => x / n);
  if (op === '+' || op === '-') return arr.map((x) => (op === '+' ? x + n : flip ? n - x : x - n));
  throw new ExprError(`Can't use "${op}" here`, line);
}

function run(program, env) {
  let last;
  const exec = (s) => {
    switch (s.type) {
      case 'decl':
        for (const d of s.decls) env.locals.set(d.name, d.init ? ev(d.init) : null);
        return;
      case 'if':
        if (ev(s.test)) exec(s.then);
        else if (s.other) exec(s.other);
        return;
      case 'return':
        last = ev(s.arg);
        throw RETURN;
      case 'block':
        s.body.forEach(exec);
        return;
      default:
        last = ev(s.expr);
    }
  };
  const ev = (n) => {
    switch (n.type) {
      case 'lit': return n.v;
      case 'arr': return n.items.map(ev);
      case 'id': {
        if (env.locals.has(n.name)) return env.locals.get(n.name);
        if (Object.prototype.hasOwnProperty.call(env.globals, n.name)) {
          const v = env.globals[n.name];
          return typeof v === 'function' && v.lazy ? v() : v;
        }
        throw new ExprError(`"${n.name}" is not defined`, n.line);
      }
      case 'assign': {
        const cur = env.locals.has(n.name) ? env.locals.get(n.name) : 0;
        const v = ev(n.value);
        env.locals.set(n.name, n.op === '=' ? v : vec(n.op[0], cur, v, n.line));
        return env.locals.get(n.name);
      }
      case 'cond': return ev(n.test) ? ev(n.a) : ev(n.b);
      case 'un': {
        const v = ev(n.arg);
        if (n.op === '!') return !v;
        if (n.op === '-') return Array.isArray(v) ? v.map((x) => -x) : -v;
        return +v;
      }
      case 'bin': {
        if (n.op === '&&') return ev(n.left) && ev(n.right);
        if (n.op === '||') return ev(n.left) || ev(n.right);
        const a = ev(n.left), b = ev(n.right);
        switch (n.op) {
          case '==': case '===': return a === b;
          case '!=': case '!==': return a !== b;
          case '<': return a < b;
          case '>': return a > b;
          case '<=': return a <= b;
          case '>=': return a >= b;
          default: return vec(n.op, a, b, n.line);
        }
      }
      case 'member': {
        const obj = ev(n.obj);
        const key = ev(n.prop);
        // only our own data: array items / length, string length, keys of the objects we made
        if (Array.isArray(obj)) {
          if (key === 'length') return obj.length;
          if (typeof key === 'number') return obj[key];
        } else if (typeof obj === 'string') {
          if (key === 'length') return obj.length;
        } else if (isObj(obj) && Object.getPrototypeOf(obj) === null && Object.prototype.hasOwnProperty.call(obj, key)) {
          return obj[key];
        }
        throw new ExprError(`Unknown property "${key}"`, n.line);
      }
      case 'call': {
        const fn = ev(n.callee);
        if (typeof fn !== 'function') throw new ExprError('That is not a function', n.line);
        return fn(...n.args.map(ev));
      }
      default:
        throw new ExprError('Not supported', n.line);
    }
  };
  try {
    program.forEach(exec);
  } catch (e) {
    if (e !== RETURN) throw e;
  }
  return last;
}

/** An object the interpreter may read: no prototype, so nothing beyond its own keys. */
const bag = (props) => Object.assign(Object.create(null), props);
const lazyBag = (getters) => {
  const o = Object.create(null);
  for (const [k, get] of Object.entries(getters)) Object.defineProperty(o, k, { get, enumerable: true });
  return o;
};

// ---- units ---------------------------------------------------------------------------------
/** The property a key belongs to (Position X and Y are one property, as in After Effects). */
export const exprProp = (key) => (key === 'x' || key === 'y' ? 'position' : key === 'ax' || key === 'ay' ? 'anchor' : key === 'scaleY' ? 'scale' : key === 'shape.w' || key === 'shape.h' ? 'shape.size' : key);
const PCT = (k) => k === 'opacity' || k === 'volume' || k.startsWith('fx.') || k.startsWith('shape.trim') || k === 'shape.repScale' || k === 'shape.repOpacity' || k === 'shape.puAmount' || k === 'shape.taStart' || k === 'shape.taEnd';

function present(clip, prop, t) {
  const { W, H } = scope;
  const box = clip.box || { x: 0, y: 0, w: 1, h: 1 };
  if (prop === 'position') return [(box.x + box.w / 2) * W + rawValueAt(clip, 'x', t) * W, (box.y + box.h / 2) * H + rawValueAt(clip, 'y', t) * H];
  if (prop === 'anchor') return [rawValueAt(clip, 'ax', t) * W, rawValueAt(clip, 'ay', t) * H];
  if (prop === 'shape.size') return [rawValueAt(clip, 'shape.w', t), rawValueAt(clip, 'shape.h', t)];
  if (prop === 'text') return clip.text?.content ?? '';
  if (prop === 'scale') {
    return [rawValueAt(clip, 'scale', t) * 100, rawValueAt(clip, 'scaleY', t) * 100];
  }
  const v = rawValueAt(clip, prop, t);
  return PCT(prop) ? v * 100 : v;
}

function unpresent(clip, key, r) {
  const { W, H } = scope;
  const box = clip.box || { x: 0, y: 0, w: 1, h: 1 };
  const pick = (i) => (Array.isArray(r) ? r[i] ?? r[0] : r);
  if (key === 'x') return (pick(0) - (box.x + box.w / 2) * W) / W;
  if (key === 'y') return (pick(1) - (box.y + box.h / 2) * H) / H;
  if (key === 'ax') return pick(0) / W;
  if (key === 'ay') return pick(1) / H;
  if (key === 'shape.w') return pick(0);
  if (key === 'shape.h') return pick(1);
  if (key === 'scale') return pick(0) / 100;
  if (key === 'scaleY') return pick(1) / 100;
  const v = Array.isArray(r) ? r[0] : r;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return PCT(key) ? v / 100 : v;
}

// ---- noise & random ------------------------------------------------------------------------
function hash(n) {
  let x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}
const seedOf = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 100003, 7);
function noise1(seed, x) {
  const i = Math.floor(x), f = x - i;
  const u = f * f * (3 - 2 * f);
  return (hash(seed * 1.31 + i) * (1 - u) + hash(seed * 1.31 + i + 1) * u) * 2 - 1;
}
function fractal(seed, x, octaves, mult) {
  let sum = 0, amp = 1, norm = 0, freq = 1;
  for (let o = 0; o < Math.max(1, Math.min(8, octaves)); o++) {
    sum += noise1(seed + o * 17, x * freq) * amp;
    norm += amp;
    amp *= mult;
    freq *= 2;
  }
  return sum / norm;
}

// ---- the functions expressions can call -----------------------------------------------------
const clampN = (v, a, b) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), v));
const mix = (a, b, k) => (Array.isArray(a) ? a.map((x, i) => x + ((Array.isArray(b) ? b[i] : b) - x) * k) : a + (b - a) * k);
function interp(curve) {
  return (t, a, b, c, d) => {
    // linear(t, v1, v2) maps 0..1; linear(t, tMin, tMax, v1, v2) maps tMin..tMax
    if (c === undefined) [a, b, c, d] = [0, 1, a, b];
    const k = clampN((t - a) / ((b - a) || 1e-9), 0, 1);
    return mix(c, d, curve(k));
  };
}

const MATH = bag(Object.fromEntries(['abs', 'acos', 'asin', 'atan', 'atan2', 'ceil', 'cos', 'exp', 'floor', 'log', 'max', 'min', 'pow', 'round', 'sin', 'sqrt', 'tan', 'sign', 'hypot', 'PI', 'E'].map((k) => [k, Math[k]])));

/** Value of `prop` with loopOut / loopIn behaviour, at local time t. */
function looped(clip, prop, t, type, num, dir) {
  const keys = prop === 'position' ? ['x', 'y'] : prop === 'anchor' ? ['ax', 'ay'] : [prop];
  const frames = clip.keyframes?.[keys.find((k) => clip.keyframes?.[k]?.length >= 2)];
  if (!frames) return present(clip, prop, t);
  const n = frames.length;
  const first = dir > 0 ? frames[num > 0 ? Math.max(0, n - 1 - num) : 0].t : frames[0].t;
  const last = dir > 0 ? frames[n - 1].t : frames[num > 0 ? Math.min(n - 1, num) : n - 1].t;
  const len = Math.max(1e-6, last - first);
  if (dir > 0 ? t <= last : t >= first) return present(clip, prop, t);
  if (type === 'continue') {
    const edge = dir > 0 ? last : first;
    const h = 1 / 60;
    const a = present(clip, prop, edge - h * dir), b = present(clip, prop, edge);
    const v = vec('/', vec('-', b, a), h * dir);
    return vec('+', b, vec('*', v, t - edge));
  }
  const cycles = dir > 0 ? Math.floor((t - first) / len) : Math.floor((last - t) / len);
  let local = dir > 0 ? first + ((t - first) % len) : last - ((last - t) % len);
  if (type === 'pingpong' && cycles % 2 === 1) local = first + last - local;
  const v = present(clip, prop, local);
  if (type === 'offset') return vec('+', v, vec('*', vec('-', present(clip, prop, last), present(clip, prop, first)), cycles * dir));
  return v;
}

function layerObj(clip, compT, depth) {
  const lt = compT - clip.start;
  const val = (prop) => (depth > 4 ? present(clip, prop, lt) : evaluated(clip, prop, lt, depth + 1));
  const transform = lazyBag({
    position: () => val('position'), anchorPoint: () => val('anchor'), scale: () => val('scale'),
    rotation: () => val('rotation'), opacity: () => val('opacity'),
  });
  const order = layerIndexOf(clip);
  return lazyBag({
    name: () => clip.name || clip.kind,
    index: () => order,
    inPoint: () => clip.start,
    outPoint: () => clipEnd(clip),
    startTime: () => clip.start,
    transform: () => transform,
    // the layer's own size in project pixels, before its scale: { width, height, left, top } from its middle
    sourceRectAtTime: () => (T = compT) => rectOf(clip, T - clip.start),
    // the words of a title: thisComp.layer("Title").text.sourceText
    text: () => {
      if (clip.kind !== 'text') throw new ExprError(`"${clip.name || clip.kind}" is not a text layer`);
      return bag({ sourceText: depth > 4 ? clip.text?.content ?? '' : exprText(clip, lt, depth + 1) ?? clip.text?.content ?? '' });
    },
    position: () => transform.position,
    anchorPoint: () => transform.anchorPoint,
    scale: () => transform.scale,
    rotation: () => transform.rotation,
    opacity: () => transform.opacity,
    effect: () => (name) => controlFn(clip, name, lt),
  });
}

// (a text's own size expression may ask for the text that asks for the size: stop there)
let measuring = 0;
function rectOf(clip, lt) {
  measuring++;
  try {
    const r = measuring < 4 && scope.measure?.(clip, Math.max(0, Math.min(clip.duration, lt)));
    if (!r) throw new ExprError(`The size of "${clip.name || clip.kind}" is not known`);
    return bag({ width: r.w, height: r.h, left: -r.w / 2, top: -r.h / 2 });
  } finally {
    measuring--;
  }
}

/** thisComp.marker: the timeline's markers. key(n) counts from 1, key("label") finds one by its label. */
function markerObj() {
  const list = [...(scope.markers || [])].sort((a, b) => a.time - b.time);
  const one = (i) => {
    if (!list[i]) throw new ExprError('There is no such marker on the timeline');
    return bag({ time: list[i].time, comment: list[i].label || '', index: i + 1 });
  };
  return bag({
    numKeys: list.length,
    key: (k) => one(typeof k === 'string' ? list.findIndex((m) => (m.label || '').toLowerCase() === k.toLowerCase()) : Math.round(k) - 1),
    nearestKey: (t) => one(list.reduce((best, m, i) => (best < 0 || Math.abs(m.time - t) < Math.abs(list[best].time - t) ? i : best), -1)),
  });
}

function layerIndexOf(clip) {
  let i = 0;
  for (const tr of scope.tracks || []) {
    for (const c of scope.clips.filter((x) => x.trackId === tr.id).sort((a, b) => a.start - b.start)) {
      i++;
      if (c.id === clip.id) return i;
    }
  }
  return 0;
}

/** effect("Name")("Slider") / effect("Name")(1): an expression control's value. */
function controlFn(clip, name, lt) {
  const list = clip.controls || [];
  const ctl = typeof name === 'number' ? list[name - 1] : list.find((c) => c.name.toLowerCase() === String(name).toLowerCase());
  if (!ctl) throw new ExprError(`No expression control named "${name}"`);
  const read = () => (ctl.type === 'point' ? [rawValueAt(clip, `ctrl.${ctl.id}.x`, lt), rawValueAt(clip, `ctrl.${ctl.id}.y`, lt)] : rawValueAt(clip, `ctrl.${ctl.id}`, lt));
  return () => read();
}

function globalsFor(clip, prop, t, depth) {
  const compT = clip.start + t;
  const value = present(clip, prop, t);
  const me = layerObj(clip, compT, depth);
  const seed = seedOf(clip.id + prop);
  let rnd = { seed, timeless: false, n: 0 };
  const random = (a, b) => {
    const frame = rnd.timeless ? 0 : Math.floor(compT * 120);
    const r = hash(rnd.seed * 7.13 + frame * 0.917 + rnd.n++ * 13.37);
    if (a === undefined) return r;
    if (b === undefined) return Array.isArray(a) ? a.map((x) => x * r) : r * a;
    return Array.isArray(a) ? a.map((x, i) => x + (b[i] - x) * hash(r * 91 + i)) : a + (b - a) * r;
  };
  const valueAtTime = (T) => present(clip, prop, T - clip.start);
  const h = 1 / 120;
  const velocity = () => vec('/', vec('-', valueAtTime(compT + h), valueAtTime(compT - h)), 2 * h);
  velocity.lazy = true;
  const comp = bag({
    layer: (n) => {
      const target = typeof n === 'number' ? scope.clips.find((c) => layerIndexOf(c) === n) : scope.clips.find((c) => (c.name || c.kind) === n);
      if (!target) throw new ExprError(`No layer "${n}" in this composition`);
      return layerObj(target, compT, depth + 1);
    },
    width: scope.W,
    height: scope.H,
    frameDuration: 1 / (scope.fps || 30),
    numLayers: scope.clips.length,
    marker: markerObj(),
  });
  const g = {
    time: compT, value, thisLayer: me, thisComp: comp, index: layerIndexOf(clip),
    inPoint: clip.start, outPoint: clipEnd(clip),
    transform: me.transform, position: me.position, scale: me.scale, rotation: me.rotation, opacity: me.opacity, anchorPoint: me.anchorPoint,
    thisProperty: bag({ value, valueAtTime, velocity: velocity(), numKeys: (clip.keyframes?.[prop === 'position' ? 'x' : prop === 'anchor' ? 'ax' : prop] || []).length }),
    effect: (name) => controlFn(clip, name, t),
    // a control of the pre-comp this layer is drawn in (its Customize tab), or of one around it
    hook: (name) => {
      const v = scope.hook ? scope.hook(String(name)) : undefined;
      if (v === undefined) throw new ExprError(`No hook named "${name}" on a pre-comp around this layer`);
      return v;
    },
    Math: MATH,
    wiggle: (freq, amp, octaves = 1, mult = 0.5, at = compT) => {
      const w = (i) => fractal(seed + i * 101, at * freq, octaves, mult) * amp;
      return Array.isArray(value) ? value.map((v, i) => v + w(i)) : value + w(0);
    },
    noise: (x) => noise1(seed, Array.isArray(x) ? x[0] : x),
    loopOut: (type = 'cycle', num = 0) => looped(clip, prop, t, type, num, 1),
    loopIn: (type = 'cycle', num = 0) => looped(clip, prop, t, type, num, -1),
    valueAtTime,
    velocity,
    sourceRectAtTime: me.sourceRectAtTime,
    // from here on, time (and value, wiggle…) moves in steps of this many a second
    posterizeTime: (fps) => {
      const step = Math.max(0.01, Number(fps) || 1);
      const { posterizeTime: _once, ...held } = globalsFor(clip, prop, Math.floor(compT * step + 1e-6) / step - clip.start, depth);
      Object.assign(g, held);
      return 0;
    },
    linear: interp((k) => k),
    ease: interp((k) => easeCurve('easeInOut', k)),
    easeIn: interp((k) => easeCurve('easeIn', k)),
    easeOut: interp((k) => easeCurve('easeOut', k)),
    clamp: (v, a, b) => (Array.isArray(v) ? v.map((x, i) => clampN(x, Array.isArray(a) ? a[i] : a, Array.isArray(b) ? b[i] : b)) : clampN(v, a, b)),
    random,
    gaussRandom: (a, b) => random(a, b),
    seedRandom: (s, timeless = false) => {
      rnd = { seed: seed + s * 7919, timeless, n: 0 };
      return 0;
    },
    length: (a, b) => (b === undefined ? Math.hypot(...(Array.isArray(a) ? a : [a])) : Math.hypot(...a.map((x, i) => x - b[i]))),
    add: (a, b) => vec('+', a, b), sub: (a, b) => vec('-', a, b), mul: (a, b) => vec('*', a, b), div: (a, b) => vec('/', a, b),
    normalize: (a) => {
      const l = Math.hypot(...a) || 1;
      return a.map((x) => x / l);
    },
    degreesToRadians: (d) => (d * Math.PI) / 180,
    radiansToDegrees: (r) => (r * 180) / Math.PI,
    framesToTime: (f) => f / (scope.fps || 30),
    timeToFrames: (s = compT) => Math.round(s * (scope.fps || 30)),
    sin: Math.sin, cos: Math.cos, abs: Math.abs, min: Math.min, max: Math.max, round: Math.round, floor: Math.floor, PI: Math.PI,
    // data-driven animation: CSV / JSON files imported into the project
    data: (name) => dataBag(name),
    dataValue: (name, row, col) => {
      const rows = dataBag(name);
      const r = Array.isArray(rows) ? rows[row] : null;
      if (r == null) throw new ExprError(`${name} has no row ${row}`);
      if (!Object.prototype.hasOwnProperty.call(r, col)) throw new ExprError(`${name} has no column "${col}"`);
      return r[col];
    },
  };
  return g;
}

// ---- data sources --------------------------------------------------------------------------

const bags = new WeakMap();
/** Plain data the interpreter may read: objects without prototypes, all the way down. */
function toBag(v, depth = 0) {
  if (depth > 12 || v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => toBag(x, depth + 1));
  return bag(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toBag(x, depth + 1)])));
}
function dataBag(name) {
  const src = (scope.data || []).find((d) => d.name === name || d.name.replace(/\.[^.]+$/, '') === name);
  if (!src) throw new ExprError(`No data file named "${name}" in this project (import it from Data in the toolbar)`);
  let b = bags.get(src);
  if (!b) bags.set(src, (b = toBag(src.rows)));
  return b;
}

// ---- compile + cache -----------------------------------------------------------------------
const compiled = new Map();
function compile(code) {
  let entry = compiled.get(code);
  if (!entry) {
    try {
      entry = { program: parse(code) };
    } catch (e) {
      entry = { error: e };
    }
    if (compiled.size > 500) compiled.clear();
    compiled.set(code, entry);
  }
  return entry;
}

/** Last error per layer property: `${clipId}:${prop}` -> { message, line }. */
const errors = new Map();
export const exprError = (clipId, prop) => errors.get(`${clipId}:${prop}`) || null;
/** Check an expression's syntax without running it. */
export function checkExpression(code) {
  const e = compile(code).error;
  return e ? { message: e.message, line: e.line || 1 } : null;
}

// one result per property and time, so Position X and Y share one run
const memo = new Map();
function evaluated(clip, prop, t, depth = 0) {
  const e = clip.expr?.[prop];
  if (!e?.code || e.on === false) return present(clip, prop, t);
  const key = `${clip.id}:${prop}`;
  // inside a pre-comp with hooks, the same layer gives another result for each use's values
  const mk = scope.hookKey ? `${key}@${t}#${scope.hookKey}` : `${key}@${t}`;
  const m = memo.get(mk);
  if (m && m.code === e.code && m.clip === clip && m.clips === scope.clips) return m.v;
  const c = compile(e.code);
  let v;
  if (c.error) {
    errors.set(key, { message: c.error.message, line: c.error.line || 1 });
    v = present(clip, prop, t);
  } else {
    try {
      v = run(c.program, { locals: new Map(), globals: globalsFor(clip, prop, t, depth) });
      if (v === undefined || v === null || (typeof v === 'number' && !Number.isFinite(v))) throw new ExprError('The expression has no value (the last line should be a value)');
      if (Array.isArray(v) && v.some((x) => typeof x !== 'number' || !Number.isFinite(x))) throw new ExprError('The result array must hold numbers');
      errors.delete(key);
    } catch (err) {
      errors.set(key, { message: err instanceof ExprError ? err.message : String(err.message || err), line: err.line || 1 });
      v = present(clip, prop, t);
    }
  }
  if (memo.size > 4000) memo.clear();
  memo.set(mk, { v, code: e.code, clip, clips: scope.clips });
  return v;
}

/** A text layer's Source Text expression at layer time t, or null when it has none. */
export function exprText(clip, t, depth = 0) {
  const e = clip.expr?.text;
  if (!e?.code || e.on === false) return null;
  const c = compile(e.code);
  const key = `${clip.id}:text`;
  if (c.error) {
    errors.set(key, { message: c.error.message, line: c.error.line || 1 });
    return null;
  }
  try {
    const v = run(c.program, { locals: new Map(), globals: globalsFor(clip, 'text', t, depth) });
    errors.delete(key);
    if (v == null) return '';
    return Array.isArray(v) ? v.join(', ') : String(typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v);
  } catch (err) {
    errors.set(key, { message: err instanceof ExprError ? err.message : String(err.message || err), line: err.line || 1 });
    return null;
  }
}

setExpressionHook((clip, key, t) => {
  const prop = exprProp(key);
  if (!clip.expr?.[prop]?.code || clip.expr[prop].on === false) return undefined;
  const v = unpresent(clip, key, evaluated(clip, prop, t));
  return Number.isFinite(v) ? v : undefined;
});

export const EXPRESSION_PRESETS = [
  ['Wiggle', 'wiggle(2, 30)'],
  ['Loop (cycle)', 'loopOut("cycle")'],
  ['Loop (ping-pong)', 'loopOut("pingpong")'],
  ['Keep going after the last keyframe', 'loopOut("continue")'],
  ['Spin (degrees per second)', 'time * 90'],
  ['Sway', 'value + Math.sin(time * 3) * 20'],
  ['Pulse', 's = 100 + Math.sin(time * 6) * 8\n[s, s]'],
  ['Bounce in', 'freq = 3; decay = 5\nt = time - inPoint\nvalue * (1 - Math.cos(freq * t * 2 * Math.PI) * Math.exp(-decay * t) * (t < 2 ? 1 : 0))'],
  ['Follow a slider', 'effect("Slider")()'],
  ['Follow a pre-comp hook', 'hook("Size")'],
  ['Fit a box behind a title (Size of a shape)', 'r = thisComp.layer("Title").sourceRectAtTime()\n[r.width + 80, r.height + 50]'],
  ['Wiggle in steps, 8 a second', 'posterizeTime(8)\nwiggle(4, 30)'],
  ['Pop on the nearest marker', 't = time - thisComp.marker.nearestKey(time).time\ns = 100 + (t < 0 ? 0 : 25 * Math.exp(-6 * t))\n[s, s]'],
  ['Fade in over 1 second', 'linear(time, inPoint, inPoint + 1, 0, 100)'],
];
