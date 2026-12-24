/*
 * The Advanced timeline's property groups, as After Effects has them: Text, Contents, Masks,
 * Effects > each effect, Transform, Audio... `propsFor` (layerProps.jsx) stays the one flat list of
 * a layer's properties; this file only decides where each one sits and which rows are on screen.
 *
 * A node is a property ({ prop, name }) or a group ({ id, label, type, children, top, ... }).
 * `top`: one of the layer's own groups. Its name is left out when a shortcut shows a single
 * property (P: just Position); the name of an effect or a mask always shows.
 */
import { EFFECTS } from '../engine/catalog';
import { modeLabel } from '../components/inspector/EffectControls/sections';
import { SHAPE_GROUPS } from './layerProps';

/** The group that holds a layer's effects (the timeline opens it by this id). */
export const FX_GROUP = 'fx.group';

// top groups in the order they are listed, as in After Effects
const TOP = [
  ['text', 'Text'], ['contents', 'Contents'], ['solid', 'Solid'], ['camera', 'Camera Options'], ['light', 'Light Options'], ['masks', 'Masks'],
  [FX_GROUP, 'Effects'], ['transform', 'Transform'], ['mesh', '3D Shape'], ['geometry', 'Geometry Options'], ['material', 'Material Options'],
  ['corners', 'Corners'], ['glass', 'Glass'], ['cloner', 'Cloner'], ['controls', 'Controls'], ['audio', 'Audio'],
];
const TRANSFORM_IDS = new Set(['anchor', 'position', 'scale', 'rotation', 'rx', 'ry', 'opacity', 'poi']);
const BY_GROUP = { Glass: 'glass', Cloner: 'cloner', Text: 'text' };

/** The top group a property goes in, or null: on its own above the groups (Time Remap). */
function topOf(clip, p) {
  if (p.id === 'remap') return null;
  if (p.group === 'Effects') return FX_GROUP;
  if (p.group === 'Masks') return 'masks';
  if (p.control) return 'controls';
  if (p.id === 'volume') return 'audio';
  if (TRANSFORM_IDS.has(p.id)) return 'transform';
  if (BY_GROUP[p.group]) return BY_GROUP[p.group];
  if (p.group === 'Corners') return clip.kind === 'shape' ? 'contents' : 'corners';
  const head = p.id.split('.')[0];
  if (head === 'cam') return 'camera';
  if (head === 'light') return 'light';
  if (head === 'model' || head === 'mesh') return 'mesh';
  if (head === 'ex' || head === 'extrude') return 'geometry';
  if (head === 'material') return 'material';
  if (clip.kind === 'text') return 'text';
  if (clip.kind === 'shape') return 'contents';
  if (p.id === 'fill') return 'solid';
  return null;
}

// "Mask 1 · Feather" is "Feather" under its mask's name
const shortName = (label) => label.slice(label.lastIndexOf(' · ') + 1).replace(/^· /, '');

/** The properties of a layer as a tree of groups. */
export function propTree(clip, props) {
  const loose = [];
  const tops = new Map();
  const top = (id) => {
    if (!tops.has(id)) tops.set(id, { id: id === FX_GROUP ? id : `grp.${id}`, type: id, label: TOP.find(([k]) => k === id)[1], top: true, children: [] });
    return tops.get(id);
  };
  // a group inside a group, made the first time one of its properties comes by
  const subs = new Map();
  const sub = (parent, id, make) => {
    if (!subs.has(id)) {
      subs.set(id, { id, children: [], ...make() });
      parent.children.push(subs.get(id));
    }
    return subs.get(id);
  };

  for (const p of props) {
    if (p.groupHeader) {
      top(FX_GROUP).count = p.count;
      continue;
    }
    const where = topOf(clip, p);
    if (!where) {
      loose.push({ prop: p, name: p.label });
      continue;
    }
    const g = top(where);
    const leaf = { prop: p, name: p.label };
    if (p.header) sub(g, `gfx.${p.effect.id}`, () => ({ type: 'effect', label: p.label, prop: p }));
    else if (p.basicFx) {
      const e = clip.effects.find((x) => `fx.${x.id}` === p.id);
      const mode = EFFECTS.find((x) => x.type === e.type)?.params?.mode;
      const fx = sub(g, `fxhead.${e.id}`, () => ({ type: 'basic', label: p.label, effect: e }));
      fx.children.push({ prop: p, name: 'Intensity' });
      if (mode) fx.children.push({ prop: { id: `fx.${e.id}:mode`, label: modeLabel(e.type), keys: [], static: true, basic: e, group: 'Effects', param: { type: 'select', key: 'mode', label: modeLabel(e.type), options: mode.map((m) => [m, m[0].toUpperCase() + m.slice(1)]) } } });
    } else if (p.effect) sub(g, `gfx.${p.effect.id}`, () => ({ type: 'effect', label: p.label, prop: p })).children.push(leaf);
    else if (p.mask) sub(g, `mask.${p.mask.id}`, () => ({ type: 'mask', label: p.mask.name, mask: p.mask, prop: p })).children.push({ prop: p, name: shortName(p.label) });
    else if (p.item) {
      const within = p.within[p.within.length - 1];
      const parent = within ? subs.get(`item.${within}`) : g;
      // a group in the contents starts open, its items closed
      const node = sub(parent, `item.${p.item.id}`, () => ({ type: 'item', label: p.label, prop: p, startOpen: p.item.type === 'group' }));
      if (!p.itemHeader) node.children.push(leaf);
    } else if (p.group === 'Text Animators') {
      const name = p.label.slice(0, p.label.lastIndexOf(' · '));
      // two animators can have the same name: the one that owns this row (or its selector)
      const id = p.id.split('.')[1];
      const own = clip.text.animators.find((a) => a.id === id || a.selectors?.some((s) => s.id === id));
      sub(g, `animator.${own?.id || name}`, () => ({ type: 'plain', label: name })).children.push({ prop: p, name: shortName(p.label) });
    } else if (where === 'text' && p.group === 'Path') sub(g, 'textPath', () => ({ type: 'plain', label: 'Path Options' })).children.push({ prop: p, name: shortName(p.label) });
    else if (where === 'contents' && (SHAPE_GROUPS.has(p.group) || p.group === 'Corners')) {
      sub(g, `op.${p.group}`, () => ({ type: 'operator', label: p.group, operator: SHAPE_GROUPS.get(p.group), prop: p })).children.push({ prop: p, name: shortName(p.label) });
    } else g.children.push(['glass', 'cloner', 'corners'].includes(where) ? { prop: p, name: shortName(p.label) } : leaf);
  }
  // the layer's own properties first, then the groups inside (Path Options, Trim Paths...)
  for (const id of ['text', 'contents']) if (tops.has(id)) tops.get(id).children.sort((a, b) => !!a.children - !!b.children);
  return [...loose, ...TOP.map(([id]) => tops.get(id)).filter(Boolean)];
}

/** Every property under a node. */
export const leavesOf = (node) => (node.children ? node.children.flatMap(leavesOf) : [node.prop]);
/** The ids of a node's groups, its own included (Ctrl + click opens or closes them all). */
export const groupIds = (nodes) => nodes.flatMap((n) => (n.children ? [n.id, ...groupIds(n.children)] : []));

/**
 * The rows of a layer. listed: null for the whole layer, or a Set of the property and group ids a
 * shortcut or the search asked for. isOpen(id): true / false once the user (or a command) opened or
 * closed that group, else undefined.
 * Returns [{ prop, name, depth } | { group, open, depth }].
 */
export function groupRows(nodes, { listed = null, isOpen }) {
  const out = [];
  const holds = (n) => (n.children ? n.children.some((c) => listed.has(c.children ? c.id : c.prop.id) || holds(c)) : false);
  const walk = (list, depth, all) => {
    for (const n of list) {
      if (!n.children) {
        if (all || listed.has(n.prop.id)) out.push({ prop: n.prop, name: n.name || n.prop.label, depth });
        continue;
      }
      const own = all || listed.has(n.id);
      const has = !all && holds(n);
      if (!own && !has) continue;
      // only the name of a top group that was asked for itself shows
      const named = own || !n.top;
      const said = named ? isOpen(n.id) : true;
      const open = said ?? (has || (all && !!n.startOpen));
      if (named) out.push({ group: n, open, depth });
      // opened by hand: everything in it; otherwise what was asked for
      if (open) walk(n.children, named ? depth + 1 : depth, own && (all || said === true || !has));
    }
  };
  walk(nodes, 0, !listed);
  return out;
}

/** The ids of the groups whose name has `q` in it (the timeline's search). */
export const groupsNamed = (nodes, q) => nodes.flatMap((n) => (n.children ? [...(n.label.toLowerCase().includes(q) ? [n.id] : []), ...groupsNamed(n.children, q)] : []));
