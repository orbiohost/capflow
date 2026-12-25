/*
 * Workspaces for the docking layout. prefs.dock[mode] = { name, tree } is what is on screen;
 * prefs.workspaces also holds the user's saved ones ({ name, mode, tree }; older entries without
 * a tree belong to the classic layout and are left alone).
 */
import { useStudio } from '../store';
import { allPanels, normalize, removePanel } from './dock';
import { CAPTIONS_ID } from '../captions';
import { MOVED_PANELS, PANELS } from './panels';
import { PRESETS_VERSION, PRESET_INFO, defaultPreset, isStalePreset, presetsFor } from './layouts';

const S = () => useStudio.getState();

/**
 * Fit a saved layout to this version: a panel whose settings moved (MOVED_PANELS) becomes the panel
 * that has them now, unless the layout holds that one already; panels it doesn't know are dropped.
 */
function clean(tree) {
  if (!tree) return null;
  const here = new Set(allPanels(tree));
  const strip = (n) => {
    if (n.type !== 'group') return { ...n, children: n.children.map(strip) };
    const panels = n.panels.flatMap((p) => {
      const to = MOVED_PANELS[p]?.panel;
      if (!to) return PANELS[p] ? [p] : [];
      if (here.has(to)) return [];
      here.add(to);
      return [to];
    });
    // the moved panel was the open tab: its new home is, when it is in the same group
    return { ...n, panels, active: MOVED_PANELS[n.active]?.panel || n.active };
  };
  return normalize(strip(structuredClone(tree)));
}

/** Tabs that came later: a layout saved before that version gets the tab once, beside its neighbour. Closing it later sticks. */
const NEW_TABS = [
  { tab: 'transitions', beside: 'effects', since: { basic: 4, advanced: 5 } },
  { tab: 'sound', beside: 'libraries', since: { basic: 6, advanced: 6 } }, // it was a page of Libraries
];

function withNewTabs(tree, mode, v) {
  if (!tree) return tree;
  for (const { tab, beside, since } of NEW_TABS) {
    if ((v || 0) >= since[mode] || allPanels(tree).includes(tab)) continue;
    const add = (n) => {
      if (n.type !== 'group') return { ...n, children: n.children.map(add) };
      const i = n.panels.indexOf(beside);
      return i < 0 ? n : { ...n, panels: [...n.panels.slice(0, i + 1), tab, ...n.panels.slice(i + 1)] };
    };
    tree = add(tree);
  }
  return tree;
}

/**
 * The Assistant's tab, beside Properties. Unlike other tabs it can be switched on and off (Admin -> AI
 * Editor), so a layout remembers whether it was on when it was saved (`ai`): the first time it is on
 * the tab is added, once; closing it sticks. While it is off the tab is taken out.
 */
function withAssistant(tree, saved) {
  if (!tree) return tree;
  const has = allPanels(tree).includes('assistant');
  if (!S().assistantOn) return has ? removePanel(tree, 'assistant') : tree;
  if (has || saved?.ai) return tree;
  let added = false;
  const add = (n) => {
    if (added) return n;
    if (n.type !== 'group') return { ...n, children: n.children.map(add) };
    const i = n.panels.indexOf('properties');
    if (i < 0) return n;
    added = true;
    return { ...n, panels: [...n.panels.slice(0, i + 1), 'assistant', ...n.panels.slice(i + 1)] };
  };
  return add(tree);
}

export function currentLayout(mode) {
  const saved = S().prefs.dock?.[mode];
  // a built-in preset arranged by an older build: start again from the new preset (it may hold
  // panels the old one didn't). The user's own saved workspaces are never replaced.
  const stale = saved && presetsFor(mode)[saved.name] && isStalePreset(saved.name, saved.v);
  const tree = stale ? null : withNewTabs(clean(saved?.tree), mode, saved?.v);
  if (tree && allPanels(tree).includes('program') && allPanels(tree).includes('timeline')) return { name: saved.name, tree: withAssistant(tree, saved) };
  const name = stale ? saved.name : defaultPreset(mode);
  return { name, tree: withAssistant(presetsFor(mode)[name]()) };
}

export function saveLayout(mode, layout) {
  S().setPref('dock', { ...(S().prefs.dock || {}), [mode]: { ...layout, v: PRESETS_VERSION, ai: !!S().assistantOn } });
}

export function applyPreset(mode, name) {
  const make = presetsFor(mode)[name];
  if (!make) return;
  saveLayout(mode, { name, tree: withAssistant(make()) });
  // the caption workspace opens on the caption style (it had a panel of its own)
  if (PRESET_INFO[mode][name]?.tab === 'captions' && !S().selection.length) S().select([CAPTIONS_ID]);
  // the page bar's Edit page comes back to the editing layout used last
  if (mode === 'basic' && PRESET_INFO.basic[name]?.page === 'edit') S().setPref('editWorkspace', name);
  if (mode === 'basic' && name === 'Vertical Captions') S().setPref('editWorkspace', 'Vertical Video');
}

export const customWorkspaces = (mode) => (S().prefs.workspaces || []).filter((w) => w.tree && w.mode === mode);

export function applyCustom(mode, name) {
  const w = customWorkspaces(mode).find((x) => x.name === name);
  if (w) saveLayout(mode, { name, tree: withAssistant(withNewTabs(clean(w.tree), mode, w.v), w) });
}

export function saveCustom(mode, name, tree) {
  const rest = (S().prefs.workspaces || []).filter((w) => !(w.tree && w.mode === mode && w.name === name));
  S().setPref('workspaces', [...rest, { name, mode, tree, v: PRESETS_VERSION, ai: !!S().assistantOn }]);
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
