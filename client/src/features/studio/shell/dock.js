/*
 * The docking layout: a tree of splits and tab groups, as in Premiere / After Effects.
 *
 *   split  { id, type: 'split', dir: 'row' | 'col', children: [node], sizes: [fraction] }
 *   group  { id, type: 'group', panels: [panelId], active: panelId, bare?: true }
 *
 * Any node may carry `fixed`: a size in px along its parent's direction (the Tools panel, the
 * audio meters); the other children share what is left by their `sizes` fractions.
 * Every function here is pure: it returns a new tree and never changes the one it was given.
 */

let seq = 0;
const newId = (p) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Build helpers for layout presets. */
export const group = (panels, opts = {}) => ({ id: newId('g'), type: 'group', panels, active: opts.active || panels[0], ...opts });
export const row = (children, sizes, opts = {}) => ({ id: newId('s'), type: 'split', dir: 'row', children, sizes: sizes || even(children), ...opts });
export const col = (children, sizes, opts = {}) => ({ id: newId('s'), type: 'split', dir: 'col', children, sizes: sizes || even(children), ...opts });
const even = (children) => children.map(() => 1 / children.length);

const clone = (t) => structuredClone(t);

export function walk(node, fn, parent = null) {
  if (!node) return;
  fn(node, parent);
  if (node.type === 'split') for (const c of node.children) walk(c, fn, node);
}

export function findGroup(tree, panelId) {
  let hit = null;
  walk(tree, (n) => {
    if (!hit && n.type === 'group' && n.panels.includes(panelId)) hit = n;
  });
  return hit;
}

export function findNode(tree, id) {
  let hit = null;
  walk(tree, (n) => {
    if (n.id === id) hit = n;
  });
  return hit;
}

export function allPanels(tree) {
  const out = [];
  walk(tree, (n) => n.type === 'group' && out.push(...n.panels));
  return out;
}

/** Fix sizes, drop empty groups and splits with a single child. */
export function normalize(node) {
  if (!node) return null;
  if (node.type === 'group') return node.panels.length ? { ...node, active: node.panels.includes(node.active) ? node.active : node.panels[0] } : null;
  const kept = [];
  const sizes = [];
  node.children.forEach((c, i) => {
    const n = normalize(c);
    if (!n) return;
    // a split inside a split of the same direction: lift its children
    if (n.type === 'split' && n.dir === node.dir && !n.fixed) {
      const share = node.sizes[i] ?? 0;
      n.children.forEach((cc, j) => {
        kept.push(cc);
        sizes.push(share * (n.sizes[j] ?? 0));
      });
    } else {
      kept.push(n);
      sizes.push(node.sizes[i] ?? 0);
    }
  });
  if (!kept.length) return null;
  if (kept.length === 1) return node.fixed && !kept[0].fixed ? { ...kept[0], fixed: node.fixed } : kept[0];
  const flexTotal = sizes.reduce((a, s, i) => a + (kept[i].fixed ? 0 : s), 0) || 1;
  return { ...node, children: kept, sizes: sizes.map((s, i) => (kept[i].fixed ? 0 : s / flexTotal)) };
}

export function activate(tree, groupId, panelId) {
  const t = clone(tree);
  const g = findNode(t, groupId);
  if (g?.type === 'group' && g.panels.includes(panelId)) g.active = panelId;
  return t;
}

export function removePanel(tree, panelId) {
  const t = clone(tree);
  const g = findGroup(t, panelId);
  if (!g) return tree;
  g.panels = g.panels.filter((p) => p !== panelId);
  if (g.active === panelId) g.active = g.panels[0];
  return normalize(t);
}

/**
 * Put `panelId` next to / into group `targetId`.
 * zone: 'center' (a tab in that group) | 'left' | 'right' | 'top' | 'bottom' (a new group beside it).
 */
export function dockPanel(tree, panelId, targetId, zone, index) {
  const src = findGroup(tree, panelId);
  if (src && src.id === targetId && (zone === 'center' || src.panels.length === 1)) {
    if (zone !== 'center' || index == null) return tree;
    // reorder inside the group
    const t = clone(tree);
    const g = findNode(t, targetId);
    const from = g.panels.indexOf(panelId);
    g.panels.splice(from, 1);
    g.panels.splice(Math.min(index > from ? index - 1 : index, g.panels.length), 0, panelId);
    return t;
  }
  let t = clone(tree);
  if (src) {
    const s = findNode(t, src.id);
    s.panels = s.panels.filter((p) => p !== panelId);
    if (s.active === panelId) s.active = s.panels[0];
  }
  const target = findNode(t, targetId);
  if (!target) return tree;
  if (zone === 'center') {
    target.panels.splice(index ?? target.panels.length, 0, panelId);
    target.active = panelId;
    return normalize(t);
  }
  const dir = zone === 'left' || zone === 'right' ? 'row' : 'col';
  const before = zone === 'left' || zone === 'top';
  const fresh = group([panelId]);
  let parent = null;
  walk(t, (n, p) => {
    if (n.id === targetId) parent = p;
  });
  if (parent && parent.dir === dir && !target.fixed) {
    const i = parent.children.indexOf(target);
    const half = (parent.sizes[i] || 0.5) / 2;
    parent.sizes[i] = half;
    parent.children.splice(before ? i : i + 1, 0, fresh);
    parent.sizes.splice(before ? i : i + 1, 0, half);
  } else {
    // wrap the target in a new split
    const wrapped = { ...target };
    const fixed = wrapped.fixed;
    delete wrapped.fixed;
    const split = { id: newId('s'), type: 'split', dir, children: before ? [fresh, wrapped] : [wrapped, fresh], sizes: [0.5, 0.5], ...(fixed ? { fixed } : {}) };
    if (!parent) t = split;
    else parent.children[parent.children.indexOf(target)] = split;
  }
  return normalize(t);
}

/** Open a panel: activate it where it is, or add it as a tab next to `near` (or the first group). */
export function showPanel(tree, panelId, near = []) {
  const g = findGroup(tree, panelId);
  if (g) return activate(tree, g.id, panelId);
  // never as a tab over the viewer or the timeline: it would hide what is being worked on
  const main = (n) => n.panels.includes('program') || n.panels.includes('timeline');
  const host = near.map((id) => findGroup(tree, id)).find((x) => x && !x.bare && !main(x)) || firstGroup(tree, (n) => !main(n));
  if (host) return dockPanel(tree, panelId, host.id, 'center');
  // a layout with only those two: a narrower column beside the viewer
  const viewer = findGroup(tree, 'program') || firstGroup(tree);
  if (!viewer) return tree;
  const t = dockPanel(tree, panelId, viewer.id, 'right');
  walk(t, (n) => {
    if (n.type !== 'split' || n.dir !== 'row') return;
    const i = n.children.findIndex((c) => c.type === 'group' && c.panels.includes(panelId));
    if (i < 1) return;
    const both = n.sizes[i - 1] + n.sizes[i];
    n.sizes[i - 1] = both * 0.7;
    n.sizes[i] = both * 0.3;
  });
  return t;
}

export function firstGroup(tree, ok = () => true) {
  let hit = null;
  walk(tree, (n) => {
    if (!hit && n.type === 'group' && !n.bare && ok(n)) hit = n;
  });
  return hit;
}

/** Resize: move the boundary after child `i` of split `splitId` by `delta` (a fraction of the flexible space, or px for fixed children). */
export function resizeSplit(tree, splitId, i, { sizes, fixed }) {
  const t = clone(tree);
  const s = findNode(t, splitId);
  if (!s) return tree;
  if (sizes) s.sizes = sizes;
  if (fixed) for (const [k, v] of Object.entries(fixed)) s.children[k].fixed = v;
  return t;
}
