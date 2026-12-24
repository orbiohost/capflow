/*
 * The language of expressions, run by a small interpreter instead of eval: project files can come
 * from other people, so expression code must never reach the page (no globals, no prototypes, no
 * network). It understands the part of JavaScript expressions are written in: numbers, text, lists
 * (with vector + - * /), objects, variables, if / else, loops, functions, try / catch, templates.
 *
 * Every step is counted (spend) and text and lists have a longest length, so an expression that
 * never ends, or doubles something again and again, stops with a message instead of hanging the page.
 */
export class ExprError extends Error {
  constructor(message, line) {
    super(message);
    this.line = line;
  }
}

// ---- the budget --------------------------------------------------------------------------------
const MAX_STEPS = 500000;
const MAX_LENGTH = 100000;
let left = MAX_STEPS;
let nested = 0;
export function spend(n = 1, line) {
  left -= n;
  if (left < 0) throw new ExprError('The expression does too much work (a loop that never ends?)', line);
}
/** Run fn with a full budget; what it evaluates on the way (other layers' expressions) shares it. */
export function budgeted(fn) {
  if (!nested) left = MAX_STEPS;
  nested++;
  try {
    return fn();
  } finally {
    nested--;
  }
}
const tooLong = () => new ExprError('That text or list gets too long');

// ---- tokenizer ---------------------------------------------------------------------------------
const PUNCT = ['===', '!==', '**=', '=>', '==', '!=', '<=', '>=', '&&', '||', '++', '--', '**', '+=', '-=', '*=', '/=', '%=', '(', ')', '[', ']', '{', '}', ',', ';', '.', '?', ':', '+', '-', '*', '/', '%', '!', '=', '<', '>'];
export const KEYWORDS = new Set(['var', 'let', 'const', 'if', 'else', 'return', 'true', 'false', 'null', 'undefined', 'for', 'while', 'do', 'break', 'continue', 'function', 'typeof', 'try', 'catch', 'finally', 'throw']);
const ESCAPES = { n: '\n', t: '\t', r: '\r' };
const ends = (t) => t && (t.t === 'num' || t.t === 'str' || t.t === 'tpl' || t.t === 'id' || (t.t === 'p' && (t.v === ')' || t.v === ']')) || (t.t === 'kw' && ['true', 'false', 'null', 'undefined'].includes(t.v)));

/** The pieces of the code: { t, v, line, at, end } (at / end: where it is, for the editor's colours). */
export function tokenize(src, { comments = false } = {}) {
  const out = [];
  let i = 0, line = 1, last = null;
  const push = (tok, from) => {
    out.push({ ...tok, at: from, end: i });
    if (tok.t !== 'nl' && tok.t !== 'comment') last = tok;
  };
  while (i < src.length) {
    const ch = src[i], from = i;
    if (ch === '\n') {
      i++;
      push({ t: 'nl', line }, from);
      line++;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      if (comments) push({ t: 'comment', line }, from);
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const body = src.slice(i, end < 0 ? src.length : end + 2);
      i += body.length;
      if (comments) push({ t: 'comment', line }, from);
      line += (body.match(/\n/g) || []).length;
      continue;
    }
    const num = /^(0x[\da-f]+|(\d+\.?\d*|\.\d+)(e[+-]?\d+)?)/i.exec(src.slice(i, i + 64));
    if (num) {
      i += num[0].length;
      push({ t: 'num', v: Number(num[0]), line }, from);
      continue;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1, s = '';
      while (j < src.length && src[j] !== ch) {
        if (src[j] === '\n') throw new ExprError('Unclosed string', line);
        if (src[j] === '\\' && j + 1 < src.length) {
          j++;
          s += ESCAPES[src[j]] ?? src[j];
          j++;
        } else s += src[j++];
      }
      if (j >= src.length) throw new ExprError('Unclosed string', line);
      i = j + 1;
      push({ t: 'str', v: s, line }, from);
      continue;
    }
    if (ch === '`') {
      // `text ${code} text`: the parts of text, and the code between them
      const parts = [''], codes = [];
      const start = line;
      let j = i + 1;
      for (;;) {
        if (j >= src.length) throw new ExprError('Unclosed string', start);
        if (src[j] === '`') break;
        if (src[j] === '\\' && j + 1 < src.length) {
          parts[parts.length - 1] += ESCAPES[src[j + 1]] ?? src[j + 1];
          j += 2;
        } else if (src[j] === '$' && src[j + 1] === '{') {
          let deep = 1, k = j + 2;
          while (k < src.length && deep) {
            if (src[k] === '{') deep++;
            else if (src[k] === '}') deep--;
            k++;
          }
          if (deep) throw new ExprError('Missing "}"', line);
          codes.push(src.slice(j + 2, k - 1));
          parts.push('');
          j = k;
        } else {
          if (src[j] === '\n') line++;
          parts[parts.length - 1] += src[j++];
        }
      }
      i = j + 1;
      push({ t: 'tpl', parts, codes, line: start }, from);
      continue;
    }
    if (ch === '/' && !ends(last)) {
      const m = /^\/((?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n])+)\/([a-z]*)/.exec(src.slice(i));
      if (m) {
        i += m[0].length;
        push({ t: 're', v: m[1], flags: m[2], line }, from);
        continue;
      }
    }
    const id = /^[A-Za-z_$][\w$]*/.exec(src.slice(i));
    if (id) {
      i += id[0].length;
      push({ t: KEYWORDS.has(id[0]) ? 'kw' : 'id', v: id[0], line }, from);
      continue;
    }
    const p = PUNCT.find((x) => src.startsWith(x, i));
    if (!p) throw new ExprError(`Unexpected character "${ch}"`, line);
    i += p.length;
    push({ t: 'p', v: p, line }, from);
  }
  push({ t: 'eof', line }, i);
  return out;
}

/** A pattern from an expression. Only ones that can't take forever: no repeated groups, few repeats. */
class Pattern {
  constructor(source, flags, line) {
    // 1234567 -> 1,234,567, which every counter on the web uses
    const known = source === '\\B(?=(\\d{3})+(?!\\d))';
    if (!/^[gim]*$/.test(flags)) throw new ExprError('Patterns can use the flags g, i and m', line);
    if (!known && (/\)\s*[*+{?]/.test(source) || /\\[1-9k]/.test(source) || (source.match(/[*+{]/g) || []).length > 2)) throw new ExprError('That pattern is too complicated for an expression', line);
    try {
      this.re = new RegExp(source, flags);
    } catch {
      throw new ExprError('That pattern has a mistake', line);
    }
    Object.freeze(this);
  }
}

// ---- parser (Pratt) ----------------------------------------------------------------------------
const ASSIGN = ['=', '+=', '-=', '*=', '/=', '%=', '**='];
const BIN = { '||': 1, '&&': 2, '==': 3, '!=': 3, '===': 3, '!==': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6, '**': 7 };
// an operator that can't start a statement carries on the line above
const CARRIES = new Set(['||', '&&', '==', '!=', '===', '!==', '<', '>', '<=', '>=', '*', '/', '%', '**', '.']);

export function parse(src, depth = 0) {
  if (depth > 4) throw new ExprError('Templates inside templates go too deep');
  const toks = tokenize(src);
  let k = 0, level = 0;
  const peek = (skipNl = true) => {
    let j = k;
    while (skipNl && toks[j].t === 'nl') j++;
    return toks[j];
  };
  /** The next operator: on this line, or on the next one when it can only carry this one on. */
  const operator = () => {
    const here = peek(false);
    if (here.t !== 'nl') return here;
    const p = peek();
    return p.t === 'p' && CARRIES.has(p.v) ? p : here;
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
    if (p.v !== v || p.t === 'str') throw new ExprError(`Expected "${v}" but found "${p.v ?? 'end'}"`, p.line);
    return p;
  };
  const name = () => {
    const p = next();
    if (p.t !== 'id') throw new ExprError('Expected a variable name', p.line);
    return p.v;
  };
  const endOfStatement = () => {
    // a statement ends at ; or a line break (or a closing brace / the end)
    if (toks[k].t === 'nl') return;
    if (is(';')) return next();
    const p = peek();
    if (p.t === 'eof' || (p.t === 'p' && p.v === '}') || (p.t === 'kw' && p.v === 'else') || (p.t === 'kw' && p.v === 'while')) return;
    if (toks[k].t !== 'nl') throw new ExprError(`Unexpected "${p.v}"`, p.line);
  };
  const guard = (fn) => {
    if (++level > 200) throw new ExprError('The expression is nested too deeply', peek().line);
    try {
      return fn();
    } finally {
      level--;
    }
  };

  function block() {
    const p = expect('{');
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

  function declaration() {
    const p = next();
    const decls = [];
    do {
      const id = name();
      let init = null;
      if (is('=')) {
        next();
        init = expression();
      }
      decls.push({ name: id, init });
    } while (is(',') && next());
    return { type: 'decl', decls, line: p.line };
  }

  function params() {
    expect('(');
    const list = [];
    while (!is(')')) {
      const id = name();
      let def = null;
      if (is('=')) {
        next();
        def = expression();
      }
      list.push({ name: id, def });
      if (!is(')')) expect(',');
    }
    next();
    return list;
  }

  const statement = () => guard(() => {
    const p = peek();
    if (p.t === 'p' && p.v === '{') return block();
    if (p.t === 'kw') {
      switch (p.v) {
        case 'var': case 'let': case 'const': {
          const d = declaration();
          endOfStatement();
          return d;
        }
        case 'if': {
          next();
          expect('(');
          const test = expression();
          expect(')');
          const then = statement();
          let other = null;
          if (is(';')) {
            // "if (a) b; else c": the ; belonged to b
            const at = k;
            next();
            if (!is('else', 'kw')) k = at;
          }
          if (is('else', 'kw')) {
            next();
            other = statement();
          }
          return { type: 'if', test, then, other, line: p.line };
        }
        case 'for': {
          next();
          expect('(');
          let init = null;
          if (!is(';')) {
            if (peek().t === 'kw' && ['var', 'let', 'const'].includes(peek().v)) {
              init = declaration();
              if (init.decls.length === 1 && !init.decls[0].init && (is('of', 'id') || is('in', 'id'))) {
                const keys = next().v === 'in';
                const list = expression();
                expect(')');
                return { type: 'each', name: init.decls[0].name, keys, list, body: statement(), line: p.line };
              }
            } else init = { type: 'expr', expr: sequence(), line: p.line };
          }
          expect(';');
          const test = is(';') ? null : expression();
          expect(';');
          const step = is(')') ? null : sequence();
          expect(')');
          return { type: 'for', init, test, step, body: statement(), line: p.line };
        }
        case 'while': {
          next();
          expect('(');
          const test = expression();
          expect(')');
          return { type: 'for', init: null, test, step: null, body: statement(), line: p.line };
        }
        case 'do': {
          next();
          const body = statement();
          if (is(';')) next();
          expect('while');
          expect('(');
          const test = expression();
          expect(')');
          return { type: 'for', first: true, init: null, test, step: null, body, line: p.line };
        }
        case 'break': case 'continue':
          next();
          endOfStatement();
          return { type: p.v, line: p.line };
        case 'return': {
          next();
          const bare = toks[k].t === 'nl' || is(';') || is('}') || peek().t === 'eof';
          const arg = bare ? { type: 'lit', v: null } : expression();
          endOfStatement();
          return { type: 'return', arg, line: p.line };
        }
        case 'throw': {
          next();
          const arg = expression();
          endOfStatement();
          return { type: 'throw', arg, line: p.line };
        }
        case 'function': {
          next();
          const id = name();
          const args = params();
          return { type: 'decl', hoist: true, decls: [{ name: id, init: { type: 'fn', params: args, body: block(), line: p.line } }], line: p.line };
        }
        case 'try': {
          next();
          const body = block();
          let param = null, handler = null, after = null;
          if (is('catch', 'kw')) {
            next();
            if (is('(')) {
              next();
              param = name();
              expect(')');
            }
            handler = block();
          }
          if (is('finally', 'kw')) {
            next();
            after = block();
          }
          return { type: 'try', body, param, handler, after, line: p.line };
        }
        default:
      }
    }
    const expr = sequence();
    endOfStatement();
    return { type: 'expr', expr, line: p.line };
  });

  function sequence() {
    const first = expression();
    if (!is(',')) return first;
    const items = [first];
    while (is(',')) {
      next();
      items.push(expression());
    }
    return { type: 'seq', items };
  }

  const target = (node, line) => {
    if (node.type !== 'id' && node.type !== 'member') throw new ExprError('Only variables can be assigned to', line);
    return node;
  };

  /** Is the "(" ahead the start of (a, b) => …? */
  function arrowAhead() {
    let j = k;
    while (toks[j].t === 'nl') j++;
    if (toks[j].t === 'id') return toks[j + 1].t === 'p' && toks[j + 1].v === '=>';
    if (toks[j].v !== '(' || toks[j].t !== 'p') return false;
    for (let open = 0; j < toks.length; j++) {
      if (toks[j].t !== 'p') continue;
      if (toks[j].v === '(') open++;
      else if (toks[j].v === ')' && --open === 0) return toks[j + 1]?.t === 'p' && toks[j + 1].v === '=>';
    }
    return false;
  }

  const expression = () => guard(() => {
    if (arrowAhead()) {
      const line = peek().line;
      const args = is('(') ? params() : [{ name: name(), def: null }];
      expect('=>');
      const body = is('{') ? block() : { type: 'return', arg: expression(), line };
      return { type: 'fn', params: args, body, line };
    }
    const lhs = ternary();
    const p = peek();
    if (p.t === 'p' && ASSIGN.includes(p.v)) {
      target(lhs, p.line);
      next();
      return { type: 'assign', op: p.v, to: lhs, value: expression(), line: p.line };
    }
    return lhs;
  });

  function ternary() {
    const test = binary(1);
    if (!is('?')) return test;
    next();
    const a = expression();
    expect(':');
    return { type: 'cond', test, a, b: expression() };
  }

  function binary(min) {
    let lhs = unary();
    for (;;) {
      const p = operator();
      const prec = p.t === 'p' ? BIN[p.v] : null;
      if (!prec || prec < min) return lhs;
      next();
      lhs = { type: 'bin', op: p.v, left: lhs, right: binary(p.v === '**' ? prec : prec + 1), line: p.line };
    }
  }

  const unary = () => guard(() => {
    const p = peek();
    if (p.t === 'p' && (p.v === '++' || p.v === '--')) {
      next();
      return { type: 'step', op: p.v[0], to: target(unary(), p.line), before: true, line: p.line };
    }
    if ((p.t === 'p' && (p.v === '-' || p.v === '+' || p.v === '!')) || (p.t === 'kw' && p.v === 'typeof')) {
      next();
      return { type: 'un', op: p.v, arg: unary(), line: p.line };
    }
    const node = postfix(primary());
    const q = peek(false);
    if (q.t === 'p' && (q.v === '++' || q.v === '--')) {
      next();
      return { type: 'step', op: q.v[0], to: target(node, q.line), before: false, line: q.line };
    }
    return node;
  });

  function postfix(node) {
    for (;;) {
      const p = operator();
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
        const key = next();
        if (key.t !== 'id' && key.t !== 'kw') throw new ExprError('Expected a property name after "."', key.line);
        node = { type: 'member', obj: node, prop: { type: 'lit', v: key.v }, line: p.line };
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
    if (p.t === 're') return { type: 'lit', v: new Pattern(p.v, p.flags, p.line) };
    if (p.t === 'tpl') {
      return { type: 'tpl', parts: p.parts, codes: p.codes.map((c) => {
        const body = parse(c, depth + 1);
        if (body.length !== 1 || body[0].type !== 'expr') throw new ExprError('Expected a value inside ${ }', p.line);
        return body[0].expr;
      }), line: p.line };
    }
    if (p.t === 'kw') {
      if (p.v === 'true') return { type: 'lit', v: true };
      if (p.v === 'false') return { type: 'lit', v: false };
      if (p.v === 'null' || p.v === 'undefined') return { type: 'lit', v: null };
      if (p.v === 'function') {
        if (peek().t === 'id') name();
        const args = params();
        return { type: 'fn', params: args, body: block(), line: p.line };
      }
    }
    if (p.t === 'id') return { type: 'id', name: p.v, line: p.line };
    if (p.t === 'p' && p.v === '(') {
      const e = sequence();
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
      return { type: 'arr', items, line: p.line };
    }
    if (p.t === 'p' && p.v === '{') {
      const props = [];
      while (!is('}')) {
        const key = next();
        if (!['id', 'kw', 'str', 'num'].includes(key.t)) throw new ExprError('Expected a name', key.line);
        if (is(':')) {
          next();
          props.push([String(key.v), expression()]);
        } else props.push([key.v, { type: 'id', name: key.v, line: key.line }]);
        if (!is('}')) expect(',');
      }
      next();
      return { type: 'obj', props, line: p.line };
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

// ---- values --------------------------------------------------------------------------------------
/** An object the interpreter may read: no prototype, so nothing beyond its own keys. */
export const bag = (props) => Object.assign(Object.create(null), props);
export const lazyBag = (getters) => {
  const o = Object.create(null);
  for (const [k, get] of Object.entries(getters)) Object.defineProperty(o, k, { get, enumerable: true });
  return o;
};
const isBag = (v) => v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === null;
/** Objects an expression made itself ({ a: 1 }): only these may be changed. */
const made = new WeakSet();
/** Where the properties of a layer are (not just their values): position.valueAtTime(t). See refOf. */
export const REFS = Symbol('refs');

/** A copy of a list, all the way down: nothing an expression does reaches the project's own data. */
function own(v) {
  if (!Array.isArray(v)) return v;
  if (v.length > MAX_LENGTH) throw tooLong();
  spend(1 + v.length);
  return Array.from(v, own);
}

/** Any value as text, as JavaScript writes it. */
export function text(v) {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return joined(v, ',');
  if (typeof v === 'function') throw new ExprError('A function has no text (call it with "()")');
  if (v instanceof Pattern) return String(v.re);
  if (v !== null && typeof v === 'object') return '[object Object]';
  return String(v);
}
function joined(list, between) {
  let s = '';
  for (let i = 0; i < list.length; i++) {
    spend();
    s += (i ? between : '') + (list[i] == null ? '' : text(list[i]));
    if (s.length > MAX_LENGTH) throw tooLong();
  }
  return s;
}
const plain = (v) => (v !== null && typeof v === 'object' ? text(v) : v);

export function vec(op, a, b, line) {
  const A = Array.isArray(a), B = Array.isArray(b);
  if (!A && !B) {
    if (op === '+' && (typeof a === 'string' || typeof b === 'string')) {
      const s = text(a) + text(b);
      if (s.length > MAX_LENGTH) throw tooLong();
      spend(s.length >> 5);
      return s;
    }
    const x = plain(a), y = plain(b);
    switch (op) {
      case '+': return x + y;
      case '-': return x - y;
      case '*': return x * y;
      case '/': return x / y;
      case '**': return x ** y;
      default: return x % y;
    }
  }
  spend(A ? a.length : b.length);
  if (A && B) {
    if (op === '+' || op === '-') return a.map((x, i) => (op === '+' ? vec('+', x, b[i] ?? 0) : vec('-', x, b[i] ?? 0)));
    throw new ExprError(`Can't use "${op}" on two arrays (use mul / div)`, line);
  }
  const [arr, n, flip] = A ? [a, b, false] : [b, a, true];
  if (op === '*') return arr.map((x) => plain(x) * n);
  if (op === '/' && !flip) return arr.map((x) => plain(x) / n);
  if (op === '+' || op === '-') return arr.map((x) => (op === '+' ? vec('+', x, n) : flip ? n - plain(x) : plain(x) - n));
  throw new ExprError(`Can't use "${op}" here`, line);
}

// ---- the methods of text, lists and numbers ------------------------------------------------------
const int = (v, def = 0) => (v == null ? def : Math.trunc(Number(plain(v))) || 0);
const fnArg = (f) => {
  if (typeof f !== 'function') throw new ExprError('That needs a function, like (x) => x * 2');
  return f;
};
const pattern = (v) => (v instanceof Pattern ? v.re : text(v));
/** Patterns are only tried on short text: a slow one can't hold up the page. */
const forPattern = (s, v) => {
  if (v instanceof Pattern && s.length > 2000) throw new ExprError('That text is too long for a pattern');
  spend(s.length >> 3);
  return s;
};
const sized = (s) => {
  if (s.length > MAX_LENGTH) throw tooLong();
  spend(s.length >> 5);
  return s;
};
const filled = (n) => {
  if (n > MAX_LENGTH) throw tooLong();
  return n;
};
function swap(s, from, to, all) {
  forPattern(s, from);
  const by = typeof to === 'function' ? (...m) => text(to(...m.filter((x) => typeof x === 'string'))) : () => null;
  const p = pattern(from), fixed = typeof to === 'function' ? null : text(to);
  if (fixed !== null && fixed.length * s.length > MAX_LENGTH * 10) throw tooLong();
  return sized(all ? s.replaceAll(p, fixed ?? by) : s.replace(p, fixed ?? by));
}

export const TEXT_METHODS = bag({
  charAt: (s, i) => s.charAt(int(i)), charCodeAt: (s, i) => s.charCodeAt(int(i)), concat: (s, ...x) => sized(x.reduce((a, b) => sized(a + text(b)), s)),
  endsWith: (s, x) => s.endsWith(text(x)), startsWith: (s, x) => s.startsWith(text(x)), includes: (s, x) => s.includes(text(x)),
  indexOf: (s, x, i) => s.indexOf(text(x), int(i)), lastIndexOf: (s, x) => s.lastIndexOf(text(x)),
  padStart: (s, n, x = ' ') => sized(s.padStart(filled(int(n)), text(x))), padEnd: (s, n, x = ' ') => sized(s.padEnd(filled(int(n)), text(x))),
  repeat: (s, n) => (filled(s.length * Math.max(0, int(n))), sized(s.repeat(Math.max(0, int(n))))),
  replace: (s, a, b) => swap(s, a, b, false), replaceAll: (s, a, b) => swap(s, a, b, true),
  slice: (s, a, b) => s.slice(int(a), int(b, undefined)), substring: (s, a, b) => s.substring(int(a), int(b, undefined)),
  substr: (s, a, n) => s.slice(int(a), n == null ? undefined : (int(a) < 0 ? Math.max(0, s.length + int(a)) : int(a)) + Math.max(0, int(n))),
  split: (s, x, n) => (x == null ? [s] : own(forPattern(s, x).split(pattern(x), int(n, undefined)))),
  match: (s, x) => own([...(forPattern(s, x).match(pattern(x)) || [])]),
  toLowerCase: (s) => s.toLowerCase(), toUpperCase: (s) => s.toUpperCase(), trim: (s) => s.trim(), trimStart: (s) => s.trimStart(), trimEnd: (s) => s.trimEnd(),
  toString: (s) => s, valueOf: (s) => s,
});

const each = (a, f) => (fnArg(f), a.map((x, i) => (spend(), f(x, i))));
const grow = (a, n) => {
  if (Object.isFrozen(a)) throw new ExprError('That list can\'t be changed (copy it first: list.slice())');
  filled(a.length + n);
};
export const LIST_METHODS = bag({
  concat: (a, ...x) => own(a.concat(...x)), slice: (a, i, j) => own(a.slice(int(i), int(j, undefined))),
  map: (a, f) => own(each(a, f)), filter: (a, f) => own(a.filter((x, i) => (spend(), fnArg(f)(x, i)))),
  forEach: (a, f) => (each(a, f), null), some: (a, f) => a.some((x, i) => (spend(), fnArg(f)(x, i))), every: (a, f) => a.every((x, i) => (spend(), fnArg(f)(x, i))),
  find: (a, f) => a.find((x, i) => (spend(), fnArg(f)(x, i))) ?? null, findIndex: (a, f) => a.findIndex((x, i) => (spend(), fnArg(f)(x, i))),
  reduce: (a, f, ...init) => (fnArg(f), a.reduce((m, x, i) => (spend(), f(m, x, i)), ...init)),
  includes: (a, x) => a.includes(x), indexOf: (a, x) => a.indexOf(x), lastIndexOf: (a, x) => a.lastIndexOf(x),
  join: (a, s = ',') => joined(a, text(s)), flat: (a, n = 1) => own(a.flat(Math.min(8, int(n, 1)))),
  push: (a, ...x) => (grow(a, x.length), a.push(...x.map(own))), unshift: (a, ...x) => (grow(a, x.length), a.unshift(...x.map(own))),
  pop: (a) => (grow(a, 0), a.pop() ?? null), shift: (a) => (grow(a, 0), a.shift() ?? null),
  splice: (a, i, n, ...x) => (grow(a, x.length), a.splice(int(i), int(n, a.length), ...x.map(own))), fill: (a, v) => (grow(a, 0), a.fill(own(v))),
  reverse: (a) => (grow(a, 0), a.reverse()),
  sort: (a, f) => (grow(a, 0), f && fnArg(f), a.sort(f ? (x, y) => (spend(), Number(f(x, y)) || 0) : (x, y) => (spend(), (text(x) > text(y)) - (text(x) < text(y))))),
  toString: (a) => text(a),
});
export const NUMBER_METHODS = bag({
  toFixed: (n, d) => n.toFixed(Math.max(0, Math.min(20, int(d)))), toPrecision: (n, d) => (d == null ? String(n) : n.toPrecision(Math.max(1, Math.min(20, int(d))))),
  toString: (n, r) => n.toString(Math.max(2, Math.min(36, int(r, 10)))), valueOf: (n) => n,
  // always written the same way, whatever the computer's language: 1,234.5
  toLocaleString: (n, _lang, o) => n.toLocaleString('en-US', isBag(o) ? { minimumFractionDigits: Math.max(0, Math.min(10, int(o.minimumFractionDigits))), maximumFractionDigits: Math.max(int(o.minimumFractionDigits), Math.min(10, int(o.maximumFractionDigits, 3))) } : undefined),
});
const methodsOf = (v) => (typeof v === 'string' ? TEXT_METHODS : Array.isArray(v) ? LIST_METHODS : typeof v === 'number' ? NUMBER_METHODS : null);

// ---- evaluation ----------------------------------------------------------------------------------
class Return {
  constructor(v) {
    this.v = v;
  }
}
const BREAK = Symbol('break'), CONTINUE = Symbol('continue');

/**
 * Run a parsed expression. env: { globals (name -> value, or a function marked `lazy` that works it
 * out), refs? } Its value is that of the last statement that has one.
 */
export function run(program, env) {
  const { globals } = env;
  let calls = 0;
  const scopes = (vars) => ({ vars: new Map(), refs: new Map(), up: vars });
  const root = scopes(null);
  const find = (s, name) => {
    for (; s; s = s.up) if (s.vars.has(name)) return s;
    return null;
  };
  const has = (name) => Object.prototype.hasOwnProperty.call(globals, name);

  function make(n, s) {
    return (...args) => {
      if (++calls > 100) throw new ExprError('The functions call each other too deeply', n.line);
      const inner = scopes(s);
      try {
        n.params.forEach((p, i) => inner.vars.set(p.name, args[i] ?? (p.def ? ev(p.def, inner) : null)));
        exec(n.body, inner, {});
        return null;
      } catch (e) {
        if (e instanceof Return) return e.v;
        throw e;
      } finally {
        calls--;
      }
    };
  }

  const hoist = (body, s) => {
    for (const x of body) if (x.hoist) s.vars.set(x.decls[0].name, make(x.decls[0].init, s));
  };

  function put(node, v, s, ref) {
    if (node.type === 'id') {
      const where = find(s, node.name) || root;
      where.vars.set(node.name, v);
      if (ref) where.refs.set(node.name, ref);
      else where.refs.delete(node.name);
      return v;
    }
    const obj = ev(node.obj, s), key = ev(node.prop, s);
    if (Array.isArray(obj) && Number.isInteger(key) && key >= 0 && !Object.isFrozen(obj)) {
      if (key > obj.length + 1000) throw tooLong();
      while (obj.length < key) obj.push(null);
      obj[key] = own(v);
    } else if (made.has(obj)) obj[text(key)] = own(v);
    else throw new ExprError('Only your own variables can be changed', node.line);
    return v;
  }

  function loop(body, s, out) {
    try {
      exec(body, s, out);
    } catch (e) {
      if (e === BREAK) return true;
      if (e !== CONTINUE) throw e;
    }
    return false;
  }

  function exec(n, s, out) {
    spend(1, n.line);
    switch (n.type) {
      case 'decl':
        for (const d of n.decls) {
          const ref = d.init && refOf(d.init, s);
          s.vars.set(d.name, d.init ? ev(d.init, s) : null);
          if (ref) s.refs.set(d.name, ref);
          else s.refs.delete(d.name);
        }
        return;
      case 'if':
        if (ev(n.test, s)) exec(n.then, s, out);
        else if (n.other) exec(n.other, s, out);
        return;
      case 'return': throw new Return(ev(n.arg, s));
      case 'throw': throw new ExprError(text(ev(n.arg, s)), n.line);
      case 'break': throw BREAK;
      case 'continue': throw CONTINUE;
      case 'block':
        hoist(n.body, s);
        for (const x of n.body) exec(x, s, out);
        return;
      case 'for':
        if (n.init) exec(n.init, s, {});
        if (n.first && loop(n.body, s, out)) return;
        while (!n.test || ev(n.test, s)) {
          spend(1, n.line);
          if (loop(n.body, s, out)) return;
          if (n.step) ev(n.step, s);
        }
        return;
      case 'each': {
        const v = ev(n.list, s);
        const list = n.keys ? (Array.isArray(v) ? v.map((_, i) => i) : isBag(v) ? Object.keys(v) : []) : typeof v === 'string' ? [...v] : v;
        if (!Array.isArray(list)) throw new ExprError('That is not a list', n.line);
        for (const x of [...list]) {
          spend(1, n.line);
          s.vars.set(n.name, x);
          if (loop(n.body, s, out)) return;
        }
        return;
      }
      case 'try':
        try {
          exec(n.body, s, out);
        } catch (e) {
          // running out of steps can't be caught, or a loop could go on for ever
          if (e instanceof Return || e === BREAK || e === CONTINUE || left < 0 || !n.handler) throw e;
          spend(500, n.line); // making an error is slow work
          if (n.param) s.vars.set(n.param, bag({ message: String(e.message) }));
          exec(n.handler, s, out);
        } finally {
          if (n.after) exec(n.after, s, {});
        }
        return;
      default:
        out.v = ev(n.expr, s);
    }
  }

  /** The property a piece of code names (thisLayer.position), so it can be asked for other times. */
  function refOf(n, s) {
    if (n.type === 'id') {
      const where = find(s, n.name);
      return where ? where.refs.get(n.name) : has(n.name) ? globals[REFS]?.[n.name]?.() : null;
    }
    if (n.type === 'call') {
      if (n.callee.type !== 'call') return null; // effect("Slider")("Slider") is two calls
      const fn = ev(n.callee, s);
      return fn?.ref ? fn.ref(...n.args.map((a) => ev(a, s))) : null;
    }
    if (n.type !== 'member') return null;
    const obj = n.obj.type === 'member' || n.obj.type === 'call' || n.obj.type === 'id' ? ev(n.obj, s) : null;
    if (!isBag(obj) || !obj[REFS]) return null;
    return obj[REFS][text(ev(n.prop, s))]?.() ?? null;
  }

  function ev(n, s) {
    spend(1, n.line);
    switch (n.type) {
      case 'lit': return n.v;
      case 'arr': return n.items.map((x) => own(ev(x, s)));
      case 'obj': {
        const o = bag(Object.fromEntries(n.props.map(([k, x]) => [k, own(ev(x, s))])));
        made.add(o);
        return o;
      }
      case 'fn': return make(n, s);
      case 'seq': return n.items.map((x) => ev(x, s)).at(-1);
      case 'tpl': return sized(n.parts.reduce((a, p, i) => sized(a + p + (i < n.codes.length ? text(ev(n.codes[i], s)) : '')), ''));
      case 'id': {
        const where = find(s, n.name);
        if (where) return where.vars.get(n.name);
        if (has(n.name)) {
          const v = globals[n.name];
          return typeof v === 'function' && v.lazy ? v() : v;
        }
        throw new ExprError(`"${n.name}" is not defined`, n.line);
      }
      case 'assign': {
        const ref = n.op === '=' ? refOf(n.value, s) : null;
        const cur = n.op === '=' ? null : n.to.type === 'id' && !find(s, n.to.name) && !has(n.to.name) ? 0 : ev(n.to, s);
        const v = ev(n.value, s);
        return put(n.to, n.op === '=' ? v : vec(n.op.slice(0, -1), cur, v, n.line), s, ref);
      }
      case 'step': {
        const cur = Number(plain(ev(n.to, s)));
        const v = n.op === '+' ? cur + 1 : cur - 1;
        put(n.to, v, s);
        return n.before ? v : cur;
      }
      case 'cond': return ev(n.test, s) ? ev(n.a, s) : ev(n.b, s);
      case 'un': {
        if (n.op === 'typeof') {
          const v = n.arg.type === 'id' && !find(s, n.arg.name) && !has(n.arg.name) ? null : ev(n.arg, s);
          return v === null ? 'undefined' : typeof v;
        }
        const v = ev(n.arg, s);
        if (n.op === '!') return !v;
        if (n.op === '-') return Array.isArray(v) ? v.map((x) => -plain(x)) : -plain(v);
        return +plain(v);
      }
      case 'bin': {
        if (n.op === '&&') return ev(n.left, s) && ev(n.right, s);
        if (n.op === '||') return ev(n.left, s) || ev(n.right, s);
        const a = ev(n.left, s), b = ev(n.right, s);
        switch (n.op) {
          case '==': case '===': return a === b;
          case '!=': case '!==': return a !== b;
          case '<': return plain(a) < plain(b);
          case '>': return plain(a) > plain(b);
          case '<=': return plain(a) <= plain(b);
          case '>=': return plain(a) >= plain(b);
          default: return vec(n.op, a, b, n.line);
        }
      }
      case 'member': {
        const v = member(n, s);
        if (v !== undefined) return v;
        throw new ExprError(`Unknown property "${text(ev(n.prop, s))}"`, n.line);
      }
      case 'call': {
        const fn = ev(n.callee, s);
        if (typeof fn !== 'function') throw new ExprError('That is not a function', n.line);
        spend(5, n.line);
        return fn(...n.args.map((x) => ev(x, s)));
      }
      default:
        throw new ExprError('Not supported', n.line);
    }
  }

  function member(n, s) {
    const key = ev(n.prop, s);
    // position.valueAtTime(1): asked of the property, not of its value now
    if (typeof key === 'string' && PROPERTY_MEMBERS.has(key)) {
      const ref = refOf(n.obj, s);
      if (ref && key in ref) return ref[key];
    }
    const obj = ev(n.obj, s);
    // only our own data: list items / length, text, keys of the objects we made
    if (Array.isArray(obj) || typeof obj === 'string') {
      if (key === 'length') return obj.length;
      if (typeof key === 'number') return Array.isArray(obj) ? obj[key] ?? null : obj[key] ?? '';
    } else if (isBag(obj) && typeof key !== 'symbol' && Object.prototype.hasOwnProperty.call(obj, key)) return obj[key];
    const methods = typeof key === 'string' && methodsOf(obj);
    if (methods && Object.prototype.hasOwnProperty.call(methods, key)) return (...args) => methods[key](obj, ...args);
    if (obj === null || obj === undefined) throw new ExprError(`Can't read "${text(key)}" of nothing`, n.line);
    return made.has(obj) ? null : undefined;
  }

  const out = {};
  try {
    hoist(program, root);
    for (const x of program) exec(x, root, out);
  } catch (e) {
    if (e instanceof Return) return e.v;
    if (e === BREAK || e === CONTINUE) throw new ExprError('break and continue belong inside a loop');
    throw e;
  }
  return out.v;
}

/** What can be asked of a property itself (thisLayer.position.velocity). See propObj in expressions.js. */
export const PROPERTY_MEMBERS = new Set(['value', 'valueAtTime', 'velocity', 'velocityAtTime', 'speed', 'speedAtTime', 'numKeys', 'key', 'nearestKey', 'loopOut', 'loopIn', 'loopOutDuration', 'loopInDuration', 'wiggle', 'temporalWiggle', 'smooth',
  'points', 'inTangents', 'outTangents', 'isClosed', 'pointOnPath', 'tangentOnPath', 'normalOnPath']);
