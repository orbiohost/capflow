/*
 * Workspaces for the docking layout. prefs.dock[mode] = { name, tree } is what is on screen;
 * prefs.workspaces also holds the user's saved ones ({ name, mode, tree }; older entries without
 * a tree belong to the classic layout and are left alone).
 */
import { useStudio } from '../store';
import { allPanels, normalize } from './dock';
import { PANELS } from './panels';
import { PRESETS_VERSION, PRESET_INFO, defaultPreset, isStalePreset, presetsFor } from './layouts';

const S = () => useStudio.getState();

/** Drop panels this version doesn't have (a layout saved by a newer / older build). */
function clean(tree) {
  const strip = (n) => (n.type === 'group' ? { ...n, panels: n.panels.filter((p) => PANELS[p]) } : { ...n, children: n.children.map(strip) });
  return tree ? normalize(strip(structuredClone(tree))) : null;
}

/** Layouts saved before Transitions had a tab of its own (Basic v4, Advanced v5) get it once. */
const needsTransitions = (mode, v) => (v || 0) < (mode === 'advanced' ? 5 : 4);

/** It joins the Effects tab's group. Closing it later sticks. */
function withTransitions(tree) {
  if (!tree || allPanels(tree).includes('transitions')) return tree;
  const add = (n) => {
    if (n.type !== 'group') return { ...n, children: n.children.map(add) };
    const i = n.panels.indexOf('effects');
    return i < 0 ? n : { ...n, panels: [...n.panels.slice(0, i + 1), 'transitions', ...n.panels.slice(i + 1)] };
  };
  return add(tree);
}

export function currentLayout(mode) {
  const saved = S().prefs.dock?.[mode];
  // a built-in preset arranged by an older build: start again from the new preset (it may hold
  // panels the old one didn't). The user's own saved workspaces are never replaced.
  const stale = saved && presetsFor(mode)[saved.name] && isStalePreset(saved.name, saved.v);
  let tree = stale ? null : clean(saved?.tree);
  if (needsTransitions(mode, saved?.v)) tree = withTransitions(tree);
  if (tree && allPanels(tree).includes('program') && allPanels(tree).includes('timeline')) return { name: saved.name, tree };
  const name = stale ? saved.name : defaultPreset(mode);
  return { name, tree: presetsFor(mode)[name]() };
}

export function saveLayout(mode, layout) {
  S().setPref('dock', { ...(S().prefs.dock || {}), [mode]: { ...layout, v: PRESETS_VERSION } });
}

export function applyPreset(mode, name) {
  const make = presetsFor(mode)[name];
  if (!make) return;
  saveLayout(mode, { name, tree: make() });
  // the page bar's Edit page comes back to the editing layout used last
  if (mode === 'basic' && PRESET_INFO.basic[name]?.page === 'edit') S().setPref('editWorkspace', name);
  if (mode === 'basic' && name === 'Vertical Captions') S().setPref('editWorkspace', 'Vertical Video');
}

export const customWorkspaces = (mode) => (S().prefs.workspaces || []).filter((w) => w.tree && w.mode === mode);

export function applyCustom(mode, name) {
  const w = customWorkspaces(mode).find((x) => x.name === name);
  if (w) saveLayout(mode, { name, tree: needsTransitions(mode, w.v) ? withTransitions(clean(w.tree)) : clean(w.tree) });
}

export function saveCustom(mode, name, tree) {
  const rest = (S().prefs.workspaces || []).filter((w) => !(w.tree && w.mode === mode && w.name === name));
  S().setPref('workspaces', [...rest, { name, mode, tree, v: PRESETS_VERSION }]);
  saveLayout(mode, { name, tree });
}

export function deleteCustom(mode, name) {
  S().setPref('workspaces', (S().prefs.workspaces || []).filter((w) => !(w.tree && w.mode === mode && w.name === name)));
}

/** "Reset to saved layout": the preset (or the user's saved workspace) of that name, as first saved. */
export function resetLayout(mode) {
  const name = S().prefs.dock?.[mode]?.name || defaultPreset(mode);
  if (presetsFor(mode)[name]) applyPreset(mode, name);
  else if (customWorkspaces(mode).some((w) => w.name === name)) applyCustom(mode, name);
  else applyPreset(mode, defaultPreset(mode));
}

/** Basic / Advanced: what the header's mode switch does. */
export function switchEditorMode(m) {
  if ((S().prefs.editorMode || 'basic') === m) return;
  S().setPref('editorMode', m);
  if (!S().prefs.showTimeline) S().setPref('showTimeline', true);
  if (m === 'basic') S().setCompPath([]);
}
