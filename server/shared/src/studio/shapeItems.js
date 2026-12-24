/*
 * The contents of a shape layer as a list, After Effects style: paths, fills, strokes, path operators
 * and groups holding any of these. clip.shape = { type: 'group', items: [...], w, h }.
 *
 * The list reads from the top: an operator changes the paths above it, a fill or stroke paints the
 * paths above it (those of the groups above too), and what is higher is drawn in front. A group has a
 * transform and an opacity of its own.
 *
 * An item: { id, type, name?, on? (false: switched off), ...its settings }. Settings that can be
 * keyframed have the key `item.<id>.<setting>`. Places and sizes of paths are fractions of the layer's
 * box, so resizing the layer resizes all of it; the other lengths are px of a frame 1080 high.
 *
 * A layer without `items` is drawn as it always was.
 */
import { SHAPE_OPERATORS, SHAPE_OPS, uid } from './model.js';
import { outlineOf } from './morph.js';

const n = (label, def, min, max, extra = {}) => ({ label, def, min, max, ...extra });
const PCT = { scale: 100, suffix: '%' };

const NUMBERS = {
  path: {
    x: n('Position X', 0, -10, 10, PCT), y: n('Position Y', 0, -10, 10, PCT),
    w: n('Width', 1, 0, 10, PCT), h: n('Height', 1, 0, 10, PCT),
    rot: n('Rotation', 0, -36000, 36000, { suffix: '°' }),
    radius: n('Roundness', 0, 0, 2000, { suffix: ' px', only: (i) => i.shape?.type === 'rect' }),
  },
  group: {
    x: n('Position X', 0, -20000, 20000, { suffix: ' px' }), y: n('Position Y', 0, -20000, 20000, { suffix: ' px' }),
    ax: n('Anchor X', 0, -20000, 20000, { suffix: ' px' }), ay: n('Anchor Y', 0, -20000, 20000, { suffix: ' px' }),
    sx: n('Scale X', 1, -100, 100, PCT), sy: n('Scale Y', 1, -100, 100, PCT),
    rot: n('Rotation', 0, -36000, 36000, { suffix: '°' }), skew: n('Skew', 0, -85, 85, { suffix: '°' }),
    opacity: n('Opacity', 1, 0, 1, PCT),
  },
  fill: { opacity: n('Opacity', 1, 0, 1, PCT) },
  stroke: {
    width: n('Width', 6, 0, 2000, { suffix: ' px' }), opacity: n('Opacity', 1, 0, 1, PCT),
    dash: n('Dash', 0, 0, 5000, { suffix: ' px' }), gap: n('Gap', 0, 0, 5000, { suffix: ' px' }), dashOffset: n('Dash Offset', 0, -50000, 50000, { suffix: ' px' }),
    taStart: n('Taper Start', 0, 0, 1, PCT), taEnd: n('Taper End', 0, 0, 1, PCT),
    waAmount: n('Wave', 0, 0, 1, PCT), waLength: n('Wavelength', 80, 2, 5000, { suffix: ' px' }), waPhase: n('Wave Phase', 0, -36000, 36000, { suffix: '°' }),
  },
  merge: {},
};

const OP_LIMITS = {
  roRadius: [0, 2000, ' px'], zzSize: [-1000, 1000, ' px'], zzRidges: [1, 60], zzSmooth: [0, 1], puAmount: [-2, 2, '%'], twAngle: [-36000, 36000, '°'],
  wiSize: [0, 1000, ' px'], wiDetail: [0.1, 50], wiSpeed: [0, 50], ofAmount: [-1000, 1000, ' px'],
  trimStart: [0, 1, '%'], trimEnd: [0, 1, '%'], trimOffset: [-100, 100, '%'],
  repCopies: [1, 100], repX: [-20000, 20000, ' px'], repY: [-20000, 20000, ' px'], repRot: [-36000, 36000, '°'], repScale: [0, 10, '%'], repOpacity: [0, 1, '%'],
};
const OP_LABELS = {
  roRadius: 'Radius', zzSize: 'Size', zzRidges: 'Ridges per side', zzSmooth: 'Smooth (0 or 1)', puAmount: 'Amount', twAngle: 'Angle', wiSize: 'Size', wiDetail: 'Detail', wiSpeed: 'Wiggles per second',
  ofAmount: 'Amount', trimStart: 'Start', trimEnd: 'End', trimOffset: 'Offset', repCopies: 'Copies', repX: 'Offset X', repY: 'Offset Y', repRot: 'Rotation', repScale: 'Scale', repOpacity: 'End opacity',
};
/** Operators that can stand in the list (dashes and taper belong to a stroke). */
export const ITEM_OPS = ['round', 'zigzag', 'pucker', 'twist', 'wiggle', 'offset', 'trim', 'repeat'];
const opNumbers = new Map();
function numbersOfOp(op) {
  if (!opNumbers.has(op)) {
    const o = SHAPE_OPERATORS.find((x) => x.id === op);
    const keys = Object.keys(SHAPE_OPS).filter((k) => o && new RegExp(`^${o.prefix}[A-Z]`).test(k));
    opNumbers.set(op, Object.fromEntries(keys.map((k) => {
      const [min, max, suffix] = OP_LIMITS[k];
      return [k, n(OP_LABELS[k], SHAPE_OPS[k], min, max, suffix === '%' ? PCT : suffix ? { suffix } : {})];
    })));
  }
  return opNumbers.get(op);
}

export const MERGE_MODES = [['add', 'Add'], ['subtract', 'Subtract'], ['intersect', 'Intersect'], ['exclude', 'Exclude Intersections']];
export const STROKE_CAPS = [['butt', 'Butt'], ['round', 'Round'], ['square', 'Projecting']];
export const STROKE_JOINS = [['miter', 'Miter'], ['round', 'Round'], ['bevel', 'Bevel']];
/** What can be added to a shape layer's contents: [what, label]. */
export const ADDABLE = () => [
  ['group', 'Group (empty)'], ['rect', 'Rectangle'], ['circle', 'Ellipse'], ['triangle', 'Triangle'], ['star', 'Star'],
  ['fill', 'Fill'], ['stroke', 'Stroke'], ['merge', 'Merge Paths'],
  ...SHAPE_OPERATORS.filter((o) => ITEM_OPS.includes(o.id)).map((o) => [o.id, o.label]),
];

/** The settings of an item that are numbers: { key: { label, def, min, max, scale?, suffix? } }. */
export function itemNumbers(item) {
  const all = item.type === 'op' ? numbersOfOp(item.op) : NUMBERS[item.type] || {};
  if (!Object.values(all).some((d) => d.only)) return all;
  return Object.fromEntries(Object.entries(all).filter(([, d]) => !d.only || d.only(item)));
}

export const hasItems = (shape) => Array.isArray(shape?.items);

/** Every item, groups before what is in them: fn(item, depth, list, index). Stops when fn returns true. */
export function walkItems(items, fn, depth = 0) {
  for (let i = 0; i < (items || []).length; i++) {
    if (fn(items[i], depth, items, i) || (items[i].items && walkItems(items[i].items, fn, depth + 1))) return true;
  }
  return false;
}
/** Where an item is: { item, list, index, depth }, or null. */
export function findItem(shape, id) {
  let hit = null;
  walkItems(shape?.items, (item, depth, list, index) => item.id === id && !!(hit = { item, list, index, depth }));
  return hit;
}
export const itemLabel = (item) => item.name || {
  group: 'Group', fill: 'Fill', stroke: 'Stroke', merge: 'Merge Paths', path: { rect: 'Rectangle', circle: 'Ellipse', triangle: 'Triangle', star: 'Star' }[item.shape?.type] || 'Path',
}[item.type] || SHAPE_OPERATORS.find((o) => o.id === item.op)?.label || 'Item';

// ---- values (model.js reads and writes them for `item.<id>.<setting>`) ---------------------------

const split = (key) => {
  const at = key.lastIndexOf('.');
  return [key.slice(5, at), key.slice(at + 1)];
};
/** What kind of value `item.<id>.<setting>` has: 'number', 'paint', 'outline', or null when there is none. */
export function itemKind(shape, key) {
  const [id, field] = split(key);
  const item = findItem(shape, id)?.item;
  if (!item) return null;
  if (field === 'color') return ['fill', 'stroke'].includes(item.type) ? 'paint' : null;
  if (field === 'path') return item.type === 'path' ? 'outline' : null;
  return Object.hasOwn(itemNumbers(item), field) ? 'number' : null;
}
export function itemBase(shape, key) {
  const [id, field] = split(key);
  const item = findItem(shape, id)?.item;
  if (field === 'color') return item?.color ?? '#ffffff';
  if (field === 'path') return item ? outlineOf(item.shape) : [];
  return item?.[field] ?? (item && itemNumbers(item)[field]?.def) ?? 0;
}
export function setItemBase(shape, key, value) {
  const [id, field] = split(key);
  const item = findItem(shape, id)?.item;
  if (!item) return;
  if (field === 'path') item.shape = { type: 'contours', contours: structuredClone(value), rule: item.shape?.rule || 'nonzero' };
  else item[field] = value;
}

/** The items as they are at a moment: `read(key, fallback)` gives an animated value. Unmoved ones stay the same objects. */
export function itemsAt(items, moved, read) {
  return items.map((item) => {
    const pre = `item.${item.id}.`;
    let out = item;
    for (const key of moved) {
      if (!key.startsWith(pre)) continue;
      if (out === item) out = { ...item };
      const field = key.slice(pre.length), v = read(key);
      if (field === 'path') out.shape = { type: 'contours', contours: v, rule: item.shape?.rule || 'nonzero' };
      else out[field] = v;
    }
    if (item.items) {
      const inner = itemsAt(item.items, moved, read);
      if (inner.some((x, i) => x !== item.items[i])) out = { ...out, items: inner };
    }
    return out;
  });
}
/** Keys of a clip's contents that keyframes or expressions move. */
export const movedItems = (clip) => [...new Set([...Object.keys(clip.keyframes || {}).filter((k) => clip.keyframes[k]?.length), ...Object.keys(clip.expr || {})])].filter((k) => k.startsWith('item.'));

// ---- geometry ----------------------------------------------------------------------------------

/** a then b, as canvas matrices [a, b, c, d, e, f]: a point goes through `b` first. */
export const mulMatrix = (a, b) => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
];
const rad = (d) => ((d || 0) * Math.PI) / 180;
/** A group's transform, lengths times `unit`. */
export function groupMatrix(g, unit = 1) {
  const c = Math.cos(rad(g.rot)), s = Math.sin(rad(g.rot));
  const m = mulMatrix([c, s, -s, c, (g.x || 0) * unit, (g.y || 0) * unit], [1, 0, Math.tan(rad(g.skew)), 1, 0, 0]);
  return mulMatrix(m, [g.sx ?? 1, 0, 0, g.sy ?? 1, -(g.ax || 0) * (g.sx ?? 1) * unit, -(g.ay || 0) * (g.sy ?? 1) * unit]);
}
/** Where a path of w × h goes in the layer's box (W × H): its own place and rotation. */
export function pathMatrix(p, W, H) {
  const c = Math.cos(rad(p.rot)), s = Math.sin(rad(p.rot));
  return [c, s, -s, c, (p.x || 0) * W, (p.y || 0) * H];
}

/** All paths as outlines in fractions of the layer's box, without operators: for morphing, masks and conversions. */
export function itemOutlines(shape) {
  const W = Math.max(1, shape.w || 300), H = Math.max(1, shape.h || 300), out = [];
  const go = (items, m) => {
    for (const it of items) {
      if (it.on === false) continue;
      if (it.items) go(it.items, mulMatrix(m, groupMatrix(it)));
      else if (it.type === 'path') {
        const w = (it.w ?? 1) * W, h = (it.h ?? 1) * H, k = mulMatrix(m, pathMatrix(it, W, H));
        for (const o of outlineOf({ ...it.shape, w, h }, it.radius && it.shape.type === 'rect' ? { tl: it.radius, tr: it.radius, br: it.radius, bl: it.radius } : null)) {
          const dir = (x, y) => [(k[0] * x * w + k[2] * y * h) / W, (k[1] * x * w + k[3] * y * h) / H];
          out.push({ closed: o.closed, points: o.points.map((p) => {
            const [x, y] = dir(p.x, p.y), [ix, iy] = dir(p.ix || 0, p.iy || 0), [ox, oy] = dir(p.ox || 0, p.oy || 0);
            return { x: x + k[4] / W, y: y + k[5] / H, ix, iy, ox, oy };
          }) });
        }
      }
    }
  };
  go(shape.items, [1, 0, 0, 1, 0, 0]);
  return out;
}

/** Between a path item's own box (-0.5..0.5) and the layer's box, as it is now: { to(x, y), from(x, y) }, or null. */
export function itemSpace(shape, id) {
  const W = Math.max(1, shape.w || 300), H = Math.max(1, shape.h || 300);
  const find = (items, m) => {
    for (const it of items) {
      if (it.id === id && it.type === 'path') return mulMatrix(mulMatrix(m, pathMatrix(it, W, H)), [(it.w ?? 1) * W, 0, 0, (it.h ?? 1) * H, 0, 0]);
      const hit = it.items && find(it.items, mulMatrix(m, groupMatrix(it)));
      if (hit) return hit;
    }
    return null;
  };
  const m = find(shape.items || [], [1, 0, 0, 1, 0, 0]);
  const k = m && m[0] * m[3] - m[1] * m[2];
  if (!k || Math.abs(k) < 1e-9) return null;
  return {
    to: (x, y) => [(m[0] * x + m[2] * y + m[4]) / W, (m[1] * x + m[3] * y + m[5]) / H],
    from: (x, y) => {
      const a = x * W - m[4], b = y * H - m[5];
      return [(m[3] * a - m[2] * b) / k, (m[0] * b - m[1] * a) / k];
    },
  };
}

/** Colour or outline width for a shape layer made of items: the paints it has, or a new one. */
export function paintItems(shape, { fill, stroke, strokeWidth }) {
  const every = (type, fn) => {
    let n = 0;
    walkItems(shape.items, (i) => void (i.type === type && (n++, fn(i))));
    return n;
  };
  if (fill !== undefined && !every('fill', (i) => (i.color = fill)) && fill !== NONE) shape.items.push(newItem('fill', { color: fill }));
  if (stroke !== undefined || strokeWidth !== undefined) {
    const set = (i) => {
      if (stroke !== undefined) i.color = stroke;
      if (strokeWidth !== undefined) i.width = strokeWidth;
    };
    if (!every('stroke', set) && strokeWidth !== 0) {
      const at = shape.items.findIndex((i) => i.type === 'fill');
      shape.items.splice(at < 0 ? shape.items.length : at, 0, newItem('stroke', { ...(stroke !== undefined ? { color: stroke } : {}), ...(strokeWidth !== undefined ? { width: strokeWidth } : {}) }));
    }
  }
}
export function strokeOfItems(shape) {
  let w = 0;
  walkItems(shape.items, (i) => void (i.type === 'stroke' && i.on !== false && (w = Math.max(w, i.width ?? 6))));
  return w;
}

/** The paint a shape made of items is mostly seen in (morphs, summaries). */
export function itemFill(shape) {
  let hit;
  walkItems(shape.items, (i) => i.on !== false && i.type === 'fill' && ((hit = i.color ?? '#ffffff'), true));
  return hit;
}

// ---- making and editing --------------------------------------------------------------------------

/** A new item: what is one of ADDABLE, or 'path' with a shape of its own. */
export function newItem(what, extra = {}) {
  const id = uid('i_');
  if (what === 'group') return { id, type: 'group', items: [], ...extra };
  if (what === 'fill') return { id, type: 'fill', color: '#ff6b35', ...extra };
  if (what === 'stroke') return { id, type: 'stroke', color: '#ffffff', width: 6, cap: 'round', join: 'round', ...extra };
  if (what === 'merge') return { id, type: 'merge', mode: 'add', ...extra };
  if (ITEM_OPS.includes(what)) return { id, type: 'op', op: what, ...extra };
  if (what === 'path') return { id, type: 'path', ...extra };
  return { id, type: 'path', shape: { type: what }, ...extra };
}

const NONE = 'transparent';
const shown = (p) => !!p && p !== NONE;
/** The line ends and corners an ordinary shape is drawn with. */
function ends(sh, width) {
  if (sh.dash) return { cap: (sh.daLength ?? SHAPE_OPS.daLength) <= width ? 'round' : 'butt', join: 'round' };
  if (['round', 'zigzag', 'pucker', 'twist', 'wiggle', 'offset', 'trim', 'taper', 'wave'].some((k) => sh[k])) return { cap: 'round', join: 'round' };
  const cap = sh.cap || (sh.type === 'vector' ? 'round' : null);
  return cap ? { cap, join: cap === 'round' ? 'round' : 'miter' } : { cap: 'butt', join: 'miter' };
}
const strokeItem = (color, width, sh, extra = {}) => newItem('stroke', {
  color, width, ...ends(sh, width),
  ...(sh.dash ? { dash: sh.daLength ?? SHAPE_OPS.daLength, gap: sh.daGap ?? SHAPE_OPS.daGap, dashOffset: sh.daOffset ?? 0 } : {}),
  ...(sh.wave ? { waAmount: sh.waAmount ?? SHAPE_OPS.waAmount, waLength: sh.waLength ?? SHAPE_OPS.waLength, waPhase: sh.waPhase ?? 0 } : {}),
  ...(sh.taper ? { taStart: sh.taStart ?? SHAPE_OPS.taStart, taEnd: sh.taEnd ?? SHAPE_OPS.taEnd } : {}), ...extra,
});

/** Turn an ordinary shape layer into one with a list of contents. It looks the same; its keyframes go along. */
export function toItems(clip) {
  const sh = clip.shape;
  if (!sh || hasItems(sh)) return false;
  const w = sh.w || 300, h = sh.h || 300, long = Math.max(w, h);
  const renamed = new Map();
  const list = [];
  const paints = (fill, stroke, width) => {
    const f = shown(fill) && !(sh.type === 'path' && sh.closed === false) ? newItem('fill', { color: fill }) : null;
    const s = width > 0 ? strokeItem(shown(stroke) ? stroke : '#ffffff', width, sh) : null;
    return (sh.strokeBehind ? [f, s] : [s, f]).filter(Boolean);
  };
  const moving = clip.keyframes?.['shape.path']?.length;
  if (sh.type === 'vector' && !moving) {
    sh.parts.forEach((p, i) => {
      const width = p.strokeWidth === undefined ? sh.strokeWidth || 0 : p.strokeWidth * long;
      const mine = paints(p.fill ?? sh.fill, p.stroke ?? sh.stroke, width);
      for (const x of mine) if (x.color && typeof x.color === 'object' && p.box) x.box = p.box;
      if (p.rule === 'evenodd') for (const x of mine) if (x.type === 'fill') x.rule = 'evenodd';
      list.unshift(newItem('group', { name: p.name || `Part ${i + 1}`, items: [newItem('path', { shape: { type: 'contours', contours: structuredClone(p.contours), rule: p.rule || 'nonzero' } }), ...mine] }));
    });
  } else {
    let shape = { type: sh.type }, radius;
    const cs = clip.corners && ['rect', 'roundRect'].includes(sh.type) ? clip.corners : null;
    if (cs && new Set(Object.values(cs)).size === 1) {
      shape = { type: 'rect' };
      radius = cs.tl;
    } else if (cs) shape = { type: 'contours', contours: outlineOf(sh, cs), rule: 'nonzero' };
    else if (['path', 'contours', 'vector'].includes(sh.type)) shape = { type: 'contours', contours: structuredClone(outlineOf(sh)), rule: 'nonzero' };
    const path = newItem('path', { shape, ...(radius ? { radius } : {}) });
    const mine = paints(sh.fill, sh.stroke, sh.strokeWidth || 0);
    list.push(path, ...mine);
    renamed.set('shape.path', `item.${path.id}.path`);
    if (radius !== undefined) renamed.set('corner.tl', `item.${path.id}.radius`);
    for (const x of mine) {
      renamed.set(x.type === 'fill' ? 'shape.fill' : 'shape.stroke', `item.${x.id}.color`);
      if (x.type === 'stroke') for (const [a, b] of [['daLength', 'dash'], ['daGap', 'gap'], ['daOffset', 'dashOffset'], ['taStart', 'taStart'], ['taEnd', 'taEnd'], ['waAmount', 'waAmount'], ['waLength', 'waLength'], ['waPhase', 'waPhase']]) renamed.set(`shape.${a}`, `item.${x.id}.${b}`);
    }
  }
  for (const op of ITEM_OPS) {
    if (!sh[op]) continue;
    const item = newItem(op, op === 'trim' && sh.fillIn ? { fillIn: true } : {});
    if (item.fillIn) walkItems(list, (i, d, all) => void (i.type === 'fill' && !all.some((x) => x.type === 'stroke') && (i.sketch = true)));
    for (const k of Object.keys(itemNumbers(item))) {
      item[k] = sh[k] ?? SHAPE_OPS[k];
      renamed.set(`shape.${k}`, `item.${item.id}.${k}`);
    }
    list.push(item);
  }
  for (const bag of ['keyframes', 'expr']) {
    if (!clip[bag]) continue;
    for (const key of Object.keys(clip[bag])) {
      if (!renamed.has(key)) continue;
      clip[bag][renamed.get(key)] = clip[bag][key];
    }
    for (const key of Object.keys(clip[bag])) if (/^corner\./.test(key) || (/^shape\./.test(key) && !['shape.w', 'shape.h', 'shape.size'].includes(key))) delete clip[bag][key];
  }
  if (clip.corners && ['rect', 'roundRect'].includes(sh.type)) clip.corners = null;
  clip.shape = { type: 'group', items: list, w, h, ...(sh.anim ? { anim: sh.anim } : {}) };
  return true;
}

const forget = (clip, item) => {
  const ids = [];
  walkItems([item], (i) => void ids.push(i.id));
  for (const bag of ['keyframes', 'expr']) for (const key of Object.keys(clip[bag] || {})) if (ids.some((id) => key.startsWith(`item.${id}.`))) delete clip[bag][key];
};

/** Add an item: into group `into` (default: the top level) above item `before`, or at its end. Returns it. */
export function addItem(clip, item, { into = null, before = null } = {}) {
  if (!hasItems(clip.shape)) toItems(clip);
  const at = before && findItem(clip.shape, before);
  const list = at ? at.list : into ? findItem(clip.shape, into)?.item.items : clip.shape.items;
  if (!list) return null;
  list.splice(at ? at.index : item.type === 'path' || item.type === 'group' ? 0 : list.length, 0, item);
  return item;
}
export function removeItem(clip, id) {
  const at = findItem(clip.shape, id);
  if (!at) return false;
  forget(clip, at.item);
  at.list.splice(at.index, 1);
  return true;
}
/** Up (-1) or down (1) in its list. */
export function moveItem(clip, id, by) {
  const at = findItem(clip.shape, id);
  const to = at && at.index + by;
  if (!at || to < 0 || to >= at.list.length) return false;
  at.list.splice(at.index, 1);
  at.list.splice(to, 0, at.item);
  return true;
}
/** A copy right above the original, with copies of its keyframes and expressions. */
export function duplicateItem(clip, id) {
  const at = findItem(clip.shape, id);
  if (!at) return null;
  const copy = structuredClone(at.item);
  walkItems([copy], (i) => {
    const old = i.id;
    i.id = uid('i_');
    for (const bag of ['keyframes', 'expr']) for (const key of Object.keys(clip[bag] || {})) if (key.startsWith(`item.${old}.`)) clip[bag][`item.${i.id}.${key.slice(old.length + 6)}`] = structuredClone(clip[bag][key]);
  });
  at.list.splice(at.index, 0, copy);
  return copy;
}
/** Put an item into a new group in its place. */
export function groupItem(clip, id) {
  const at = findItem(clip.shape, id);
  if (!at) return null;
  const g = newItem('group', { items: [at.item] });
  at.list.splice(at.index, 1, g);
  return g;
}
/** Take a group apart; only one that isn't moved, faded or animated keeps its look. */
export function ungroupItem(clip, id) {
  const at = findItem(clip.shape, id);
  if (at?.item.type !== 'group') return false;
  const inner = at.item.items;
  at.item.items = [];
  forget(clip, at.item);
  at.list.splice(at.index, 1, ...inner);
  return true;
}
export function setItem(clip, id, changes) {
  const at = findItem(clip.shape, id);
  if (at) Object.assign(at.item, changes);
  return !!at;
}
