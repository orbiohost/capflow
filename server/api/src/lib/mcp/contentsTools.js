// The contents of a shape layer for an AI assistant: paths, groups, fills, strokes, Merge Paths and
// operators as one list (shared shapeItems.js). One tool makes several changes in order.
import { badRequest } from '../errors.js';
import { intoBox, parsePath } from '@framity/shared/studio/svg';
import { SHAPES } from '@framity/shared/studio/catalog';
import {
  ITEM_OPS, MERGE_MODES, STROKE_CAPS, STROKE_JOINS, addItem, duplicateItem, findItem, groupItem, hasItems, itemLabel, itemNumbers, moveItem, newItem, removeItem, toItems, ungroupItem,
} from '@framity/shared/studio/shapeItems';
import { BASE, P, editableClip, num, obj, oneOf, paint, paintArg, round, str } from './helpers.js';
import { readSvg } from './shapeTools.js';

const MAX_ITEMS = 400;
const ids = (list) => list.map(([id]) => id);

/** The list as an assistant reads it: ids, what each is and the settings that aren't at their default. */
export function describeItems(items) {
  return items.map((i) => ({
    id: i.id, type: i.type === 'op' ? i.op : i.type, name: itemLabel(i), ...(i.on === false ? { on: false } : {}),
    ...(i.type === 'path' ? { shape: i.shape?.type } : {}), ...(i.color !== undefined ? { color: i.color } : {}), ...(i.mode ? { mode: i.mode } : {}),
    ...Object.fromEntries(Object.entries(itemNumbers(i)).filter(([k, d]) => i[k] !== undefined && i[k] !== d.def).map(([k]) => [k, round(i[k])])),
    ...(i.items ? { items: describeItems(i.items) } : {}),
  }));
}

function settings(item, set) {
  if (set === undefined) return;
  if (!set || typeof set !== 'object' || Array.isArray(set)) throw badRequest('set must be an object of settings');
  const numbers = itemNumbers(item);
  for (const [k, v] of Object.entries(set)) {
    if (k === 'name') item.name = str(v, 'name', 100);
    else if (k === 'on') item.on = !!v;
    else if (k === 'color' && ['fill', 'stroke'].includes(item.type)) item.color = paint(v, 'color');
    else if (k === 'mode' && item.type === 'merge') item.mode = oneOf(v, ids(MERGE_MODES), 'mode');
    else if (k === 'cap' && item.type === 'stroke') item.cap = oneOf(v, ids(STROKE_CAPS), 'cap');
    else if (k === 'join' && item.type === 'stroke') item.join = oneOf(v, ids(STROKE_JOINS), 'join');
    else if (k === 'rule' && item.type === 'fill') item.rule = oneOf(v, ['nonzero', 'evenodd'], 'rule');
    else if (Object.hasOwn(numbers, k)) item[k] = num(v, k, { min: numbers[k].min, max: numbers[k].max });
    else throw badRequest(`A ${item.op || item.type} has no "${k}". It has: ${['name', 'on', ...(item.color !== undefined ? ['color'] : []), ...Object.keys(numbers)].join(', ')}`);
  }
}

function make(spec, depth = 0) {
  if (!spec || typeof spec !== 'object') throw badRequest('item must be an object with a type');
  if (depth > 8) throw badRequest('Groups can be at most 8 deep');
  const type = oneOf(spec.type, ['group', 'path', 'fill', 'stroke', 'merge', ...ITEM_OPS, ...ids(SHAPES)], 'item type');
  let item;
  if (type === 'path') {
    const contours = intoBox(readSvg(() => parsePath(str(spec.d, 'd', 300_000))), box(spec.view_box));
    item = newItem('path', { shape: { type: 'contours', contours, rule: spec.fill_rule === 'evenodd' ? 'evenodd' : 'nonzero' } });
  } else item = newItem(type);
  settings(item, spec.set);
  if (type === 'group') item.items = (Array.isArray(spec.items) ? spec.items : []).map((s) => make(s, depth + 1));
  return item;
}
function box(v) {
  if (v === undefined) return { x: 0, y: 0, w: 1, h: 1 };
  const b = String(v).trim().split(/[\s,]+/).map(Number);
  if (b.length !== 4 || b.some((x) => !Number.isFinite(x)) || !(b[2] > 0) || !(b[3] > 0)) throw badRequest('view_box must be "x y width height"');
  return { x: b[0], y: b[1], w: b[2], h: b[3] };
}
const count = (items) => items.reduce((n, i) => n + 1 + (i.items ? count(i.items) : 0), 0);

export const CONTENTS_TOOLS = [{
  name: 'edit_shape_contents',
  title: "Edit a shape's contents",
  description: `One shape layer holding many paths, groups, fills and strokes, like After Effects shape contents: a logo with holes, two outlines and Merge Paths in one layer. An ordinary shape is turned into such a list first and looks the same. The list reads from the top: an operator changes the paths above it, a fill or stroke paints the paths above it, higher is in front. Example: rect, circle, merge (set.mode "subtract"), stroke, fill = a rectangle with a round hole. changes run in order; with none it only lists the contents. Animate a setting with set_keyframes on item.<item_id>.<setting> (path data: item.<item_id>.path).`,
  scope: 'write',
  inputSchema: obj({
    ...P, ...BASE, clip_id: { type: 'string' },
    changes: { type: 'array', maxItems: 200, items: { type: 'object', required: ['action'], properties: {
      action: { type: 'string', enum: ['add', 'update', 'remove', 'move', 'duplicate', 'group', 'ungroup', 'clear'], description: 'clear empties the list' },
      item_id: { type: 'string', description: 'For all but add and clear' },
      item: { type: 'object', description: `For add: { type, set, items (for a group), d + view_box (for a path) }. type: group, path, fill, stroke, merge, ${ITEM_OPS.join(', ')}, or a built-in shape (${ids(SHAPES).join(', ')})` },
      into: { type: 'string', description: 'For add: the group it goes in' }, before: { type: 'string', description: 'For add: the item it goes above. Default: the end of the list' },
      by: { type: 'integer', description: 'For move: places down (below 0: up)' },
      set: { type: 'object', description: 'For update: settings to change. path: x, y, w, h (fractions of the layer box, x / y from its middle), rot, radius (rect). group: x, y, ax, ay (px), sx, sy (1 = 100%), rot, skew, opacity. fill: color, opacity, rule. stroke: color, width, opacity, cap, join, dash, gap, dashOffset, taStart, taEnd (taper 0..1), waAmount, waLength, waPhase (wave). merge: mode (add, subtract, intersect, exclude). Operators: the setting names of add_shape (trimStart, repCopies, roRadius…). All: name, on. px are of a 1080 px tall frame', properties: { color: paintArg('Colour or gradient of a fill or stroke') } },
    } } },
  }, ['project_id', 'clip_id']),
  apply: (doc, a) => {
    const clip = editableClip(doc, a.clip_id);
    if (clip.kind !== 'shape') throw badRequest(`That is a ${clip.kind} clip, not a shape`);
    if (!hasItems(clip.shape)) toItems(clip);
    const made = [];
    for (const c of Array.isArray(a.changes) ? a.changes : []) {
      const action = oneOf(c?.action, ['add', 'update', 'remove', 'move', 'duplicate', 'group', 'ungroup', 'clear'], 'action');
      if (action === 'clear') {
        for (const i of [...clip.shape.items]) removeItem(clip, i.id);
        continue;
      }
      if (action === 'add') {
        for (const k of ['into', 'before']) if (c[k] !== undefined && !findItem(clip.shape, c[k])) throw badRequest(`There is no item "${c[k]}"`);
        if (c.into && !findItem(clip.shape, c.into).item.items) throw badRequest('into must be a group');
        const item = make(c.item);
        if (c.before) addItem(clip, item, { before: c.before });
        else (c.into ? findItem(clip.shape, c.into).item.items : clip.shape.items).push(item);
        made.push(item.id);
        continue;
      }
      const at = findItem(clip.shape, c.item_id);
      if (!at) throw badRequest(`There is no item "${c.item_id}"`);
      if (action === 'update') settings(at.item, c.set);
      else if (action === 'remove') removeItem(clip, c.item_id);
      else if (action === 'move') moveItem(clip, c.item_id, Math.round(num(c.by ?? 1, 'by', { min: -MAX_ITEMS, max: MAX_ITEMS })));
      else if (action === 'duplicate') made.push(duplicateItem(clip, c.item_id).id);
      else if (action === 'group') made.push(groupItem(clip, c.item_id).id);
      else if (!ungroupItem(clip, c.item_id)) throw badRequest('Only a group can be ungrouped');
    }
    if (count(clip.shape.items) > MAX_ITEMS) throw badRequest(`A shape can have at most ${MAX_ITEMS} items`);
    return { clip_id: clip.id, start: round(clip.start), ...(made.length ? { made } : {}), contents: describeItems(clip.shape.items) };
  },
}];
