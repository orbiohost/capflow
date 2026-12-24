/*
 * After Effects style expressions. exprLang.js is the language (an interpreter, never eval); this
 * file is what an expression can ask for: time, wiggle, other layers, effects, where a point is…
 *
 * Values are seen in After Effects units: position / anchor in pixels as [x, y], scale as
 * [x%, y%], rotation in degrees, opacity in %.
 */
import { frameToParts } from './frameRate.js';
import { clipEnd, ease as easeCurve, rawValueAt, rgbaOf, setExpressionHook, wordsAt } from './model.js';
import { ExprError, REFS, bag, budgeted, lazyBag, parse, run, spend, text, vec } from './exprLang.js';
import * as space from './layerSpace.js';
import { liveCamera } from './layers.js';

// ---- scope set by the compositor / timeline: the layers of the comp being drawn ----------------
let scope = { clips: [], tracks: [], W: 1920, H: 1080 };
export function setExprScope(next) {
  const prev = scope;
  scope = { ...scope, ...next };
  return prev;
}
export const restoreExprScope = (prev) => (scope = prev);

/** What effects there are: (effect on a layer) -> { name, params: [{ key, label, type }] }. Set by the editor and the API. */
let effectDef = () => null;
export const setEffectDefs = (fn) => (effectDef = fn);

// ---- units ---------------------------------------------------------------------------------
/** Colours that can take an expression. Inside it a colour is [red, green, blue, alpha], each 0..1, as in After Effects. */
const PAINT_KEYS = new Set(['fill', 'shape.fill', 'shape.stroke', 'text.color', 'text.strokeColor', 'text.bgColor']);
const isPaintProp = (clip, prop) => PAINT_KEYS.has(prop) || (prop.startsWith('ctrl.') && clip.controls?.find((c) => c.id === prop.slice(5))?.type === 'color');
/** A paint as [r, g, b, a]; a gradient counts as its first colour. */
function colorArray(paint) {
  const [r, g, b, a] = rgbaOf(paint?.stops ? paint.stops[0]?.color : paint);
  return [r / 255, g / 255, b / 255, a];
}
function cssColor(v) {
  if (typeof v === 'string') return /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v.trim()) ? v.trim() : undefined;
  if (!Array.isArray(v) || v.length < 3) return undefined;
  const c = (x) => Math.round(clampN(x, 0, 1) * 255);
  return `rgba(${c(v[0])},${c(v[1])},${c(v[2])},${Math.round(clampN(v[3] ?? 1, 0, 1) * 1000) / 1000})`;
}

/** The property a key belongs to (Position X and Y are one property, as in After Effects). */
export const exprProp = (key) => (key === 'x' || key === 'y' ? 'position' : key === 'ax' || key === 'ay' ? 'anchor' : key === 'scaleY' ? 'scale' : key === 'shape.w' || key === 'shape.h' ? 'shape.size' : key);
const PCT = (k) => k === 'opacity' || k === 'volume' || k.startsWith('fx.') || k.startsWith('shape.trim') || k === 'shape.repScale' || k === 'shape.repOpacity' || k === 'shape.puAmount' || k === 'shape.taStart' || k === 'shape.taEnd';

const isPathProp = (prop) => prop === 'shape.path' || (prop.startsWith('mask.') && prop.endsWith('.path'));

function present(clip, prop, t) {
  const { W, H } = scope;
  if (isPathProp(prop)) return pathBag(clip, prop, rawValueAt(clip, prop, t), t);
  const box = clip.box || { x: 0, y: 0, w: 1, h: 1 };
  if (prop === 'position') return [(box.x + box.w / 2) * W + rawValueAt(clip, 'x', t) * W, (box.y + box.h / 2) * H + rawValueAt(clip, 'y', t) * H];
  if (prop === 'anchor') return [rawValueAt(clip, 'ax', t) * W, rawValueAt(clip, 'ay', t) * H];
  if (prop === 'shape.size') return [rawValueAt(clip, 'shape.w', t), rawValueAt(clip, 'shape.h', t)];
  if (prop === 'text') return wordsAt(clip, t);
  if (prop === 'scale') {
    return [rawValueAt(clip, 'scale', t) * 100, rawValueAt(clip, 'scaleY', t) * 100];
  }
  const g = prop.startsWith('gfx.') && gfxParam(clip, prop);
  if (g) return effectValue(clip, g.e, g.p, t, 9);
  const v = rawValueAt(clip, prop, t);
  if (isPaintProp(clip, prop)) return colorArray(v);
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
function looped(clip, prop, t, type, num, dir, span = 0) {
  const keys = prop === 'position' ? ['x', 'y'] : prop === 'anchor' ? ['ax', 'ay'] : [prop];
  const frames = clip.keyframes?.[keys.find((k) => clip.keyframes?.[k]?.length >= 2)];
  if (!frames) return present(clip, prop, t);
  const n = frames.length;
  let first = dir > 0 ? frames[num > 0 ? Math.max(0, n - 1 - num) : 0].t : frames[0].t;
  let last = dir > 0 ? frames[n - 1].t : frames[num > 0 ? Math.min(n - 1, num) : n - 1].t;
  // loopOutDuration: the last seconds repeat instead of the last keyframes
  if (span > 0 && dir > 0) first = last - span;
  else if (span > 0) last = first + span;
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

/** `fn` with another composition's layers in reach. */
function inScope(sc, fn) {
  if (sc === scope) return fn();
  const was = scope;
  scope = sc;
  try {
    return fn();
  } finally {
    scope = was;
  }
}

// expressions being worked out now: a layer that asks where it is (toComp) must not ask itself again
const running = new Map();
let placing = 0;
function placed(fn) {
  placing++;
  try {
    spend(20);
    return fn();
  } finally {
    placing--;
  }
}

const keysOf = (prop) => ({ position: ['x', 'y'], anchor: ['ax', 'ay'], scale: ['scale', 'scaleY'], 'shape.size': ['shape.w', 'shape.h'], text: ['text.content'] }[prop] || [prop]);
/** When the property has keyframes (layer seconds, in order). */
function keyTimes(clip, prop) {
  const own = prop.startsWith('gfx.') ? gfxParam(clip, prop) : null;
  const keys = own?.p.type === 'point' ? [`${prop}X`, `${prop}Y`] : clip.controls?.find((c) => `ctrl.${c.id}` === prop)?.type === 'point' ? [`${prop}.x`, `${prop}.y`] : keysOf(prop);
  const all = keys.flatMap((k) => (clip.keyframes?.[k] || []).map((f) => f.t)).sort((a, b) => a - b);
  return all.filter((t, i) => !i || t - all[i - 1] > 1e-4);
}

const numbers = (v) => (Array.isArray(v) ? v : typeof v === 'number' ? v : typeof v === 'boolean' ? +v : 0);
const sizeOf = (v) => (Array.isArray(v) ? Math.hypot(...v) : Math.abs(v));

/**
 * A property itself, not only its value now: valueAtTime, velocity, keyframes, loops. read(localT)
 * gives its value then; times are the composition's.
 */
function propObj(clip, prop, compT, read) {
  const sc = scope;
  const at = (T) => inScope(sc, () => (spend(10), read(T - clip.start)));
  // (a narrow look: bounces ask for the speed just before a keyframe, which must not see past it)
  const speedVector = (T, h = 1 / 1000) => vec('/', vec('-', numbers(at(T + h)), numbers(at(T - h))), 2 * h);
  const times = () => keyTimes(clip, prop);
  const key = (n) => {
    const t = times()[Math.round(n) - 1];
    if (t === undefined) throw new ExprError(`There is no keyframe ${n} on that property`);
    const value = inScope(sc, () => present(clip, prop, t));
    return bag({ time: clip.start + t, value, index: Math.round(n), ...(Array.isArray(value) ? { ...value } : { 0: value }) });
  };
  return lazyBag({
    value: () => at(compT),
    valueAtTime: () => at,
    velocity: () => speedVector(compT, 1 / 120),
    velocityAtTime: () => (T) => speedVector(T),
    speed: () => sizeOf(speedVector(compT, 1 / 120)),
    speedAtTime: () => (T) => sizeOf(speedVector(T)),
    numKeys: () => times().length,
    key: () => key,
    nearestKey: () => (T = compT) => {
      const list = times();
      if (!list.length) throw new ExprError('That property has no keyframes');
      return key(list.reduce((best, t, i) => (Math.abs(clip.start + t - T) < Math.abs(clip.start + list[best] - T) ? i : best), 0) + 1);
    },
    loopOut: () => (type = 'cycle', num = 0) => inScope(sc, () => looped(clip, prop, compT - clip.start, type, num, 1)),
    loopIn: () => (type = 'cycle', num = 0) => inScope(sc, () => looped(clip, prop, compT - clip.start, type, num, -1)),
    loopOutDuration: () => (type = 'cycle', span = 0) => inScope(sc, () => looped(clip, prop, compT - clip.start, type, 0, 1, span)),
    loopInDuration: () => (type = 'cycle', span = 0) => inScope(sc, () => looped(clip, prop, compT - clip.start, type, 0, -1, span)),
    // the value itself shakes
    wiggle: () => (freq, amp, octaves = 1, mult = 0.5, T = compT) => {
      const seed = seedOf(clip.id + prop), v = at(T);
      const w = (i) => fractal(seed + i * 101, T * freq, octaves, mult) * amp;
      return Array.isArray(v) ? v.map((x, i) => x + w(i)) : v + w(0);
    },
    // the moment it is read at shakes: it stays on its own path
    temporalWiggle: () => (freq, amp, octaves = 1, mult = 0.5, T = compT) => at(T + fractal(seedOf(clip.id + prop) + 977, T * freq, octaves, mult) * amp),
    // the average over a moment, which rounds off corners
    smooth: () => (width = 0.2, samples = 5, T = compT) => {
      const n = Math.max(1, Math.min(200, Math.round(samples)));
      let sum = null;
      for (let i = 0; i < n; i++) {
        const v = numbers(at(T + (n === 1 ? 0 : i / (n - 1) - 0.5) * width));
        sum = sum === null ? v : vec('+', sum, v);
      }
      return vec('/', sum, n);
    },
  });
}

/** Getters for the properties of a layer: { name: value now }, with the properties themselves under REFS. */
function propBag(clip, compT, depth, props, more = {}) {
  const sc = scope;
  const read = (prop) => (lt) => (depth > 4 ? present(clip, prop, lt) : evaluated(clip, prop, lt, depth + 1));
  const out = lazyBag({
    ...Object.fromEntries(Object.entries(props).map(([name, prop]) => [name, () => inScope(sc, () => {
      const v = read(prop)(compT - clip.start);
      return Array.isArray(v) ? [...v] : v; // a copy: the value is shared by whoever asks for it at this time
    })])),
    ...more,
  });
  out[REFS] = Object.fromEntries(Object.entries(props).map(([name, prop]) => [name, () => inScope(sc, () => propObj(clip, prop, compT, read(prop)))]));
  Object.defineProperty(out, REFS, { enumerable: false });
  return out;
}

const TRANSFORM = { position: 'position', anchorPoint: 'anchor', scale: 'scale', rotation: 'rotation', opacity: 'opacity' };
const TRANSFORM_3D = { zPosition: 'z', xRotation: 'rx', yRotation: 'ry', zRotation: 'rotation' };

function layerObj(clip, compT, depth) {
  const lt = compT - clip.start;
  const sc = scope;
  const here = (fn) => () => inScope(sc, fn);
  const transform = propBag(clip, compT, depth, { ...TRANSFORM, ...TRANSFORM_3D });
  const spot = (how) => (p, T = compT) => inScope(sc, () => placed(() => how(sc.clips, clip, p, T, sc.W, sc.H)));
  const rect = (T = compT) => inScope(sc, () => rectOf(clip, T - clip.start));
  const layer = propBag(clip, compT, depth, TRANSFORM, {
    name: () => clip.name || clip.kind,
    index: here(() => layerIndexOf(clip)),
    inPoint: () => clip.start,
    outPoint: () => clipEnd(clip),
    startTime: () => clip.start,
    active: () => compT >= clip.start && compT < clipEnd(clip) && !clip.hidden,
    enabled: () => !clip.hidden,
    hasParent: () => !!clip.parentId,
    parent: here(() => {
      const p = sc.clips.find((c) => c.id === clip.parentId);
      if (!p) throw new ExprError(`"${clip.name || clip.kind}" has no parent layer`);
      return layerObj(p, compT, depth + 1);
    }),
    width: () => rect().width,
    height: () => rect().height,
    transform: () => transform,
    // the layer's own size in project pixels, before its scale: { width, height, left, top } from its middle
    sourceRectAtTime: () => rect,
    // the words of a title: thisComp.layer("Title").text.sourceText
    text: here(() => {
      if (clip.kind !== 'text') throw new ExprError(`"${clip.name || clip.kind}" is not a text layer`);
      return bag({ sourceText: depth > 4 ? wordsAt(clip, lt) : textAt(clip, lt, depth + 1) });
    }),
    effect: () => (name) => inScope(sc, () => controlFn(clip, name, lt, depth)),
    mask: () => (name) => inScope(sc, () => maskObj(clip, name, compT, depth)),
    // the outline of a shape layer
    path: here(() => {
      if (clip.kind !== 'shape') throw new ExprError(`"${clip.name || clip.kind}" is not a shape layer`);
      return pathBag(clip, 'shape.path', rawValueAt(clip, 'shape.path', lt), lt);
    }),
    // the layer's own markers, in composition time: thisLayer.marker.key(1).time
    marker: () => markerObj((clip.markers || []).map((m) => ({ ...m, time: clip.start + m.t })), 'on this layer'),
    // where a point of the layer (from its middle) is, and back
    toComp: () => spot(space.toComp),
    fromComp: () => spot(space.fromComp),
    fromCompToSurface: () => spot(space.fromComp),
    toWorld: () => spot(space.toWorld),
    fromWorld: () => spot(space.fromWorld),
    toWorldVec: () => spot((...a) => space.vectorTo(...a)),
    fromWorldVec: () => spot((...a) => space.vectorTo(...a, true)),
    toCompVec: () => spot((clips, c, p, T, W, H) => {
      const a = space.toComp(clips, c, p, T, W, H), o = space.toComp(clips, c, [0, 0, 0], T, W, H);
      return a.map((x, i) => x - o[i]);
    }),
    // the colour of the layer around a point: [r, g, b, a], each 0..1
    sampleImage: () => (p, radius = [0.5, 0.5], postEffect = true, T = compT) => inScope(sc, () => {
      spend(2000);
      looked = true;
      return [...(sc.sample?.(clip, p, Array.isArray(radius) ? radius : [radius, radius], postEffect !== false, T) || [0, 0, 0, 0])];
    }),
  });
  if (clip.kind === 'shape') layer[REFS].path = here(() => layer.path);
  return layer;
}

// ---- effects, masks and paths ---------------------------------------------------------------------

/** The effect and setting a key like gfx.<id>.<param> names, when it isn't a plain number. */
function gfxParam(clip, prop) {
  const [, id, ...rest] = prop.split('.');
  const e = clip.gfx?.find((x) => x.id === id);
  const p = e && effectDef(e)?.params?.find((x) => x.key === rest.join('.'));
  return p && p.type !== 'number' && p.type !== 'angle' && p.type !== 'percent' ? { e, p } : null;
}

function effectValue(clip, e, p, lt, depth) {
  const key = `gfx.${e.id}.${p.key}`;
  const num = (k) => (depth > 4 ? rawValueAt(clip, k, lt) : evaluated(clip, k, lt, depth + 1));
  switch (p.type) {
    case 'number': case 'angle': case 'percent': return num(key);
    case 'point': return [rawValueAt(clip, `${key}X`, lt), rawValueAt(clip, `${key}Y`, lt)];
    case 'color': return colorArray(e.params[p.key]);
    case 'gradient': return colorArray(e.params[p.key]);
    case 'layer': {
      const target = scope.clips.find((c) => c.id === e.params[p.key]);
      if (!target) throw new ExprError(`"${p.label}" has no layer chosen`);
      return layerObj(target, clip.start + lt, depth + 1);
    }
    case 'checkbox': return e.params[p.key] ? 1 : 0;
    default: return e.params[p.key] ?? 0;
  }
}

/** The editor shows "Tint Colour" where the catalog says "Tint Color": both work. An exact name always wins. */
const catalogName = (name) => String(name).toLowerCase().replace(/colour grading/g, 'lumetri color').replace(/colour/g, 'color');

/** effect("Gaussian Blur")("Blurriness"): a setting of a real effect, by its name or number. */
function effectFn(clip, e, def, lt, depth) {
  const sc = scope;
  const find = (name) => {
    const low = String(name).toLowerCase();
    const p = typeof name === 'number' ? def.params[Math.round(name) - 1] : def.params.find((x) => x.label.toLowerCase() === low || x.key.toLowerCase() === low) || def.params.find((x) => x.label.toLowerCase() === catalogName(name));
    if (!p) throw new ExprError(`"${def.name}" has no setting "${name}". It has: ${def.params.map((x) => x.label).slice(0, 12).join(', ')}`);
    return p;
  };
  const fn = (name = 1) => inScope(sc, () => effectValue(clip, e, find(name), lt, depth));
  fn.ref = (name = 1) => {
    const p = find(name);
    return inScope(sc, () => propObj(clip, `gfx.${e.id}.${p.key}`, clip.start + lt, (at) => effectValue(clip, e, p, at, depth)));
  };
  return fn;
}

function maskObj(clip, name, compT, depth) {
  const list = clip.masks || [];
  const m = typeof name === 'number' ? list[Math.round(name) - 1] : list.find((x) => x.name.toLowerCase() === String(name).toLowerCase());
  if (!m) throw new ExprError(`No mask "${name}" on "${clip.name || clip.kind}"`);
  const o = propBag(clip, compT, depth, { maskPath: `mask.${m.id}.path`, maskFeather: `mask.${m.id}.feather`, maskOpacity: `mask.${m.id}.opacity`, maskExpansion: `mask.${m.id}.expansion` }, { name: () => m.name, inverted: () => !!m.inverted });
  o[REFS].maskPath = () => o.maskPath;
  return o;
}

const PATH = Symbol('path');
/** How big the box is that a path's points are fractions of (px). */
function pathSize(clip, prop, lt) {
  if (prop === 'shape.path') return [rawValueAt(clip, 'shape.w', lt) || 1, rawValueAt(clip, 'shape.h', lt) || 1];
  const r = measuring < 3 && scope.measure ? rectOf(clip, lt) : null;
  return [r?.width || scope.W, r?.height || scope.H];
}

/** An outline as expressions see it: points in the layer's own pixels, from its middle. */
function pathBag(clip, prop, raw, lt) {
  const list = Array.isArray(raw) && raw[0]?.points ? raw : [{ points: raw || [], closed: true }];
  const size = pathSize(clip, prop, lt);
  return pathOf(list.map((o) => ({ closed: o.closed !== false, points: o.points.map((p) => [p.x, p.y, p.ix || 0, p.iy || 0, p.ox || 0, p.oy || 0].map((v, i) => v * size[i % 2])) })));
}

/** outlines: [{ closed, points: [x, y, inX, inY, outX, outY] }] in pixels. The functions read the first one. */
function pathOf(outlines) {
  const { points = [], closed = true } = outlines[0] || {};
  let line = null;
  const measured = () => {
    if (line) return line;
    line = [];
    let total = 0;
    const n = points.length;
    spend(n * 8);
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = points[i], b = points[(i + 1) % n];
      const c = [[a[0], a[1]], [a[0] + a[4], a[1] + a[5]], [b[0] + b[2], b[1] + b[3]], [b[0], b[1]]];
      let prev = c[0];
      for (let s = 1; s <= 32; s++) {
        const p = cubic(c, s / 32), len = Math.hypot(p[0] - prev[0], p[1] - prev[1]);
        line.push({ c, u0: (s - 1) / 32, u1: s / 32, from: total, to: total + len });
        total += len;
        prev = p;
      }
    }
    return line;
  };
  const find = (k) => {
    const all = measured();
    if (!all.length) throw new ExprError('That path has no points');
    const d = Math.max(0, Math.min(1, Number(k) || 0)) * all.at(-1).to;
    const s = all.find((x) => d <= x.to) || all.at(-1);
    return { c: s.c, u: s.u0 + (s.u1 - s.u0) * (s.to > s.from ? (d - s.from) / (s.to - s.from) : 0) };
  };
  const tangent = (k = 0) => {
    const { c, u } = find(k);
    const a = cubic(c, Math.max(0, u - 1e-3)), b = cubic(c, Math.min(1, u + 1e-3));
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  const o = bag({
    points: () => points.map((p) => [p[0], p[1]]),
    inTangents: () => points.map((p) => [p[2], p[3]]),
    outTangents: () => points.map((p) => [p[4], p[5]]),
    isClosed: () => closed,
    pointOnPath: (k = 0) => (({ c, u }) => cubic(c, u))(find(k)),
    tangentOnPath: tangent,
    normalOnPath: (k = 0) => (([x, y]) => [-y, x])(tangent(k)),
  });
  Object.defineProperty(o, PATH, { value: outlines });
  return o;
}
const cubic = ([a, b, c, d], u) => {
  const m = 1 - u;
  return [0, 1].map((i) => m * m * m * a[i] + 3 * m * m * u * b[i] + 3 * m * u * u * c[i] + u * u * u * d[i]);
};

/** createPath(points, inTangents, outTangents, isClosed): an outline for a Path expression. */
function createPath(points, ins = [], outs = [], closed = true) {
  const ok = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
  if (!Array.isArray(points) || !points.length || points.length > 2000 || !points.every(ok)) throw new ExprError('createPath needs a list of up to 2000 points, each [x, y]');
  const side = (list, i) => (ok(list?.[i]) ? [list[i][0], list[i][1]] : [0, 0]);
  return pathOf([{ closed: closed !== false, points: points.map((p, i) => [p[0], p[1], ...side(ins, i), ...side(outs, i)]) }]);
}

/** What a Path expression made, the way the project keeps it. */
function storedPath(clip, prop, v, lt) {
  const [w, h] = pathSize(clip, prop, lt);
  const out = v[PATH].map((o) => ({ closed: o.closed, points: o.points.map(([x, y, ix, iy, ox, oy]) => ({ x: x / w, y: y / h, ix: ix / w, iy: iy / h, ox: ox / w, oy: oy / h })) }));
  return prop === 'shape.path' ? out : out[0].points;
}

// ---- compositions -----------------------------------------------------------------------------

function compObj(compT, depth, name = 'Main') {
  const sc = scope;
  return lazyBag({
    name: () => name,
    layer: () => (n, rel) => inScope(sc, () => {
      spend(20 + sc.clips.length);
      // layer(otherLayer, -1): the one above it
      if (rel !== undefined && n !== null && typeof n === 'object') n = n.index + rel;
      const target = typeof n === 'number' ? sc.clips.find((c) => layerIndexOf(c) === n) : sc.clips.find((c) => (c.name || c.kind) === n);
      if (!target) throw new ExprError(`No layer "${text(n)}" in this composition`);
      return layerObj(target, compT, depth + 1);
    }),
    width: () => sc.W,
    height: () => sc.H,
    frameDuration: () => 1 / (sc.fps || 30),
    duration: () => sc.clips.reduce((end, c) => Math.max(end, clipEnd(c)), 0),
    numLayers: () => sc.clips.length,
    marker: () => inScope(sc, () => markerObj()),
    activeCamera: () => inScope(sc, () => {
      const cam = liveCamera(sc.clips, compT);
      if (!cam) throw new ExprError('This composition has no camera layer');
      return layerObj(cam, compT, depth + 1);
    }),
  });
}

/** comp("Name"): another composition of the project. */
function otherComp(name, compT, depth) {
  const c = (scope.comps || []).find((x) => (x.name || '').toLowerCase() === String(name).toLowerCase());
  if (!c?.nested) throw new ExprError(`No composition "${name}" in this project`);
  if (depth > 4) throw new ExprError('The compositions ask each other round in a circle');
  return inScope({ ...scope, clips: c.nested.clips, tracks: c.nested.tracks, markers: [] }, () => compObj(compT, depth + 1, c.name));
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

/** thisComp.marker (the timeline's) and layer.marker (the layer's own). key(n) counts from 1, key("label") finds one by its label. */
function markerObj(markers = scope.markers || [], where = 'on the timeline') {
  const list = [...markers].sort((a, b) => a.time - b.time);
  const one = (i) => {
    if (!list[i]) throw new ExprError(`There is no such marker ${where}`);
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

/** effect("Name")("Slider") / effect("Name")(1): an expression control's value, or a setting of an effect on the layer. */
function controlFn(clip, name, lt, depth = 0) {
  const list = clip.controls || [];
  const low = String(name).toLowerCase();
  const ctl = typeof name === 'number' ? list[name - 1] : list.find((c) => c.name.toLowerCase() === low);
  if (!ctl) {
    // "Gaussian Blur", or "Gaussian Blur 2" for the second one on the layer
    const fx = (clip.gfx || []).map((e) => ({ e, def: effectDef(e) })).filter((x) => x.def);
    const named = (want) => {
      const seen = new Map();
      return fx.find(({ def }) => {
        const n = (seen.get(def.name) || 0) + 1;
        seen.set(def.name, n);
        return (n === 1 ? def.name : `${def.name} ${n}`).toLowerCase() === want;
      });
    };
    const hit = typeof name === 'number' ? fx[name - list.length - 1] : named(low) || named(catalogName(name));
    if (hit) return effectFn(clip, hit.e, hit.def, lt, depth);
    throw new ExprError(`No expression control or effect named "${name}" on this layer`);
  }
  if (ctl.type === 'layer') {
    // the layer it points at: effect("Target")().position
    return () => {
      const target = scope.clips.find((c) => c.id === ctl.value);
      if (!target) throw new ExprError(`The Layer control "${ctl.name}" has no layer chosen`);
      return layerObj(target, clip.start + lt, depth + 1);
    };
  }
  const read = (at) => {
    if (ctl.type === 'color') return colorArray(rawValueAt(clip, `ctrl.${ctl.id}`, at));
    return ctl.type === 'point' ? [rawValueAt(clip, `ctrl.${ctl.id}.x`, at), rawValueAt(clip, `ctrl.${ctl.id}.y`, at)] : rawValueAt(clip, `ctrl.${ctl.id}`, at);
  };
  const fn = () => read(lt);
  fn.ref = () => propObj(clip, `ctrl.${ctl.id}`, clip.start + lt, read);
  return fn;
}

const pad2 = (n) => String(Math.floor(n)).padStart(2, '0');
function timecode(s, fps) {
  const p = frameToParts(Math.abs(s) * fps, fps);
  return `${s < 0 ? '-' : ''}${pad2(p.h)}:${pad2(p.m)}:${pad2(p.s)}${p.sep}${pad2(p.f)}`;
}

// colours are [r, g, b, a], hue / saturation / lightness are [h, s, l, a], all 0..1
function rgbToHsl([r = 0, g = 0, b = 0, a = 1]) {
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2;
  if (d < 1e-9) return [0, 0, l, a];
  const h = hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, d / (1 - Math.abs(2 * l - 1)), l, a];
}
function hslToRgb([h = 0, s = 0, l = 0, a = 1]) {
  const f = (n) => {
    const k = (n + (h - Math.floor(h)) * 12) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4), a];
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
  // this property before its expression, at any time
  const self = propObj(clip, prop, compT, (lt) => present(clip, prop, lt));
  const lazy = (fn) => Object.assign(() => fn(), { lazy: true });
  const comp = compObj(compT, depth);
  const g = {
    time: compT, value, marker: me.marker, thisLayer: me, thisComp: comp, index: layerIndexOf(clip),
    inPoint: clip.start, outPoint: clipEnd(clip),
    transform: me.transform, position: me.position, scale: me.scale, rotation: me.rotation, opacity: me.opacity, anchorPoint: me.anchorPoint,
    thisProperty: self,
    comp: (name) => otherComp(name, compT, depth),
    effect: (name) => controlFn(clip, name, t, depth),
    // a control of the pre-comp this layer is drawn in (its Customize tab), or of one around it
    hook: (name) => {
      const v = scope.hook ? scope.hook(String(name)) : undefined;
      if (v === undefined) throw new ExprError(`No hook named "${name}" on a pre-comp around this layer`);
      return v;
    },
    Math: MATH,
    String: (v) => text(v),
    Number: (v) => Number(typeof v === 'object' && v !== null ? text(v) : v),
    parseInt: (v, r = 10) => parseInt(text(v), r), parseFloat: (v) => parseFloat(text(v)), isNaN: (v) => Number.isNaN(Number(typeof v === 'object' ? text(v) : v)),
    Array: bag({ isArray: (v) => Array.isArray(v), from: (v, f) => (typeof v === 'string' ? [...v] : Array.isArray(v) ? [...v] : Array.from({ length: Math.min(100000, Math.max(0, Number(v?.length) || 0)) }, () => null)).map((x, i) => (spend(), typeof f === 'function' ? f(x, i) : x)) }),
    // (measured from the value, as it always was: wiggle(…, time) of another moment keeps this one's)
    wiggle: (freq, amp, octaves = 1, mult = 0.5, at = compT) => {
      const w = (i) => fractal(seed + i * 101, at * freq, octaves, mult) * amp;
      return Array.isArray(value) ? value.map((v, i) => v + w(i)) : value + w(0);
    },
    temporalWiggle: self.temporalWiggle,
    smooth: self.smooth,
    noise: (x) => noise1(seed, Array.isArray(x) ? x[0] : x),
    loopOut: (type = 'cycle', num = 0) => looped(clip, prop, t, type, num, 1),
    loopIn: (type = 'cycle', num = 0) => looped(clip, prop, t, type, num, -1),
    loopOutDuration: self.loopOutDuration,
    loopInDuration: self.loopInDuration,
    valueAtTime: self.valueAtTime,
    velocity: lazy(() => self.velocity),
    velocityAtTime: self.velocityAtTime,
    speed: lazy(() => self.speed),
    speedAtTime: self.speedAtTime,
    numKeys: lazy(() => self.numKeys),
    key: self.key,
    nearestKey: self.nearestKey,
    name: me.name, startTime: clip.start, hasParent: !!clip.parentId,
    width: lazy(() => me.width), height: lazy(() => me.height), parent: lazy(() => me.parent),
    sourceRectAtTime: me.sourceRectAtTime,
    mask: me.mask,
    toComp: me.toComp, fromComp: me.fromComp, fromCompToSurface: me.fromCompToSurface, toWorld: me.toWorld, fromWorld: me.fromWorld,
    toWorldVec: me.toWorldVec, fromWorldVec: me.fromWorldVec, toCompVec: me.toCompVec,
    sampleImage: me.sampleImage,
    lookAt: (from, to) => space.lookAt(from, to),
    createPath,
    rgbToHsl: (c) => rgbToHsl(c), hslToRgb: (c) => hslToRgb(c),
    hexToRgb: (h) => colorArray(`#${text(h).replace(/^#/, '')}`),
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
    timeToTimecode: (s = compT) => timecode(s, scope.fps || 30),
    timeToCurrentFormat: (s = compT) => timecode(s, scope.fps || 30),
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
  // position.valueAtTime(1), without "thisLayer." before it
  g[REFS] = me[REFS];
  return g;
}

// ---- data sources --------------------------------------------------------------------------

const bags = new WeakMap();
/** Plain data the interpreter may read: objects without prototypes, all the way down. */
function toBag(v, depth = 0) {
  if (depth > 12 || v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return Object.freeze(v.map((x) => toBag(x, depth + 1)));
  return Object.freeze(bag(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toBag(x, depth + 1)]))));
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
// did the expression look at a picture (sampleImage)? Its result is not kept: a video's frame may still be loading
let looked = false;
function evaluated(clip, prop, t, depth = 0) {
  const e = clip.expr?.[prop];
  if (!e?.code || e.on === false) return present(clip, prop, t);
  const key = `${clip.id}:${prop}`;
  // inside a pre-comp with hooks, the same layer gives another result for each use's values
  const mk = scope.hookKey ? `${key}@${t}#${scope.hookKey}` : `${key}@${t}`;
  const m = memo.get(mk);
  if (m && m.code === e.code && m.clip === clip && m.clips === scope.clips) return m.v;
  const c = compile(e.code);
  const before = looked;
  looked = false;
  let v;
  if (c.error) {
    errors.set(key, { message: c.error.message, line: c.error.line || 1 });
    v = present(clip, prop, t);
  } else {
    try {
      running.set(key, (running.get(key) || 0) + 1);
      try {
        v = budgeted(() => run(c.program, { globals: globalsFor(clip, prop, t, depth) }));
      } finally {
        running.set(key, running.get(key) - 1);
      }
      if (isPathProp(prop) && !v?.[PATH]) throw new ExprError('A Path expression needs a path: createPath(points), or the path of a layer or mask');
      if (typeof v === 'function' || (v && typeof v === 'object' && !Array.isArray(v) && !v[PATH])) throw new ExprError('The result must be a value, not a function or a layer');
      if (v === undefined || v === null || (typeof v === 'number' && !Number.isFinite(v))) throw new ExprError('The expression has no value (the last line should be a value)');
      if (Array.isArray(v) && v.some((x) => typeof x !== 'number' || !Number.isFinite(x))) throw new ExprError('The result array must hold numbers');
      if (isPaintProp(clip, prop) && !cssColor(v)) throw new ExprError('A colour needs [red, green, blue], each 0 to 1, or "#rrggbb"');
      errors.delete(key);
    } catch (err) {
      errors.set(key, { message: err instanceof ExprError ? err.message : String(err.message || err), line: err.line || 1 });
      v = present(clip, prop, t);
    }
  }
  if (!looked) {
    if (memo.size > 4000) memo.clear();
    memo.set(mk, { v, code: e.code, clip, clips: scope.clips });
  }
  looked ||= before; // an expression that reads this one looked too
  return v;
}

/** What a text layer says at layer time t: its expression, else its Source Text keyframes, else its text. */
export const textAt = (clip, t, depth = 0) => exprText(clip, t, depth) ?? wordsAt(clip, t);

/** Do the words of a text layer change over time? */
export const textMoves = (clip) => !!clip.expr?.text?.code || !!clip.keyframes?.['text.content']?.length;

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
    const v = budgeted(() => run(c.program, { globals: globalsFor(clip, 'text', t, depth) }));
    if (typeof v === 'function' || (v && typeof v === 'object' && !Array.isArray(v))) throw new ExprError('The result must be text, not a function or a layer');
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
  if (placing && running.get(`${clip.id}:${prop}`) > 0) return undefined;
  if (isPathProp(prop)) {
    const v = evaluated(clip, prop, t);
    return errors.has(`${clip.id}:${prop}`) || !v?.[PATH] ? undefined : storedPath(clip, prop, v, t);
  }
  if (isPaintProp(clip, prop)) {
    const c = cssColor(evaluated(clip, prop, t));
    // a mistake in the expression: the colour stays its own (a gradient too)
    return errors.has(`${clip.id}:${prop}`) ? undefined : c;
  }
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
  ['Follow a colour control (on a colour)', 'thisComp.layer("Controls").effect("Color")()'],
  ['Follow the layer a control points at (Position)', 'effect("Layer")().position'],
  ['Follow a pre-comp hook', 'hook("Size")'],
  ['Fit a box behind a title (Size of a shape)', 'r = thisComp.layer("Title").sourceRectAtTime()\n[r.width + 80, r.height + 50]'],
  ['Wiggle in steps, 8 a second', 'posterizeTime(8)\nwiggle(4, 30)'],
  ['Pop on the nearest marker', 't = time - thisComp.marker.nearestKey(time).time\ns = 100 + (t < 0 ? 0 : 25 * Math.exp(-6 * t))\n[s, s]'],
  ['Pop on the nearest marker of this layer', 't = time - marker.nearestKey(time).time\ns = 100 + (t < 0 ? 0 : 25 * Math.exp(-6 * t))\n[s, s]'],
  ['Fade in over 1 second', 'linear(time, inPoint, inPoint + 1, 0, 100)'],
];
