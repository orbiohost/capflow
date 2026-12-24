'use client';
/*
 * Choosing a workspace: the picker in the menu bar's dropdown (each layout drawn small, so it can be
 * recognised before it is opened) and the one-time tip that offers the tall layout to vertical projects.
 */
import { Trash2, X } from 'lucide-react';
import { useStudio } from '../store';
import { aspectOf } from '../model';
import { askText } from '../components/ui';
import { PRESET_GROUPS, PRESET_INFO, presetLabel, presetsFor } from './layouts';
import { applyCustom, applyPreset, currentLayout, customWorkspaces, deleteCustom, resetLayout, saveCustom } from './workspaces';

const S = () => useStudio.getState();

/** A layout drawn from its own tree, so it always matches what opens. The viewer is filled in. */
function Thumb({ node }) {
  if (node.type === 'group') {
    const what = node.panels.includes('program') ? 'program' : node.panels.includes('timeline') ? 'timeline' : undefined;
    return <span className="dk-thumb-cell" data-what={what} />;
  }
  // the thin strips (Tools, meters) would only be noise at this size
  const kids = node.children.map((c, i) => [c, node.sizes[i]]).filter(([c]) => !c.fixed);
  return (
    <span className="dk-thumb-split" style={{ flexDirection: node.dir === 'row' ? 'row' : 'column' }}>
      {kids.map(([c, size]) => <span key={c.id} className="dk-thumb-slot" style={{ flex: `${size || 1} 1 0px` }}><Thumb node={c} /></span>)}
    </span>
  );
}

function Card({ name, about, tree, on, onPick, onDelete }) {
  return (
    <div className="dk-wscard" data-on={on || undefined}>
      <button type="button" className="dk-wscard-main" aria-pressed={on} title={about} onClick={onPick}>
        <span className="dk-thumb" aria-hidden><Thumb node={tree} /></span>
        <span className="dk-wscard-text"><b>{name}</b>{about && <span>{about}</span>}</span>
      </button>
      {onDelete && <button type="button" className="uk-icon-btn dk-wscard-x" title={`Delete ${name}`} aria-label={`Delete ${name}`} onClick={onDelete}><Trash2 className="uk-icon" strokeWidth={1.5} /></button>}
    </div>
  );
}

function Picker({ mode, close }) {
  const cur = currentLayout(mode).name;
  const presets = presetsFor(mode);
  const mine = customWorkspaces(mode);
  const groups = PRESET_GROUPS.map((g) => [g, Object.keys(presets).filter((n) => (PRESET_INFO[mode][n]?.group || 'Workspaces') === g)]).filter(([, names]) => names.length);
  return (
    <div className="dk-wspick" role="group" aria-label="Workspaces">
      {groups.map(([g, names]) => (
        <section key={g}>
          <h4>{g}</h4>
          <div className="dk-wsgrid">
            {names.map((n) => <Card key={n} name={presetLabel(mode, n)} about={PRESET_INFO[mode][n]?.about} tree={presets[n]()} on={cur === n} onPick={() => (close(), applyPreset(mode, n))} />)}
          </div>
        </section>
      ))}
      {mine.length > 0 && (
        <section>
          <h4>My workspaces</h4>
          <div className="dk-wsgrid">
            {mine.map((w) => <Card key={w.name} name={w.name} tree={w.tree} on={cur === w.name} onPick={() => (close(), applyCustom(mode, w.name))} onDelete={() => (close(), deleteCustom(mode, w.name))} />)}
          </div>
        </section>
      )}
    </div>
  );
}

const resetAndSave = (mode) => [
  { label: 'Reset to saved layout', onClick: () => resetLayout(mode) },
  { label: 'Save as new workspace…', onClick: async () => {
    const name = await askText({ title: 'Save workspace', label: 'Name', value: 'My workspace' });
    if (name) saveCustom(mode, name, currentLayout(mode).tree);
  } },
];

/** The workspace dropdown in the menu bar. */
export const workspacePicker = (mode) => [{ render: (close) => <Picker mode={mode} close={close} /> }, '-', ...resetAndSave(mode)];

/** Window > Workspaces: the same choices as a plain submenu. */
export function workspaceMenu(mode) {
  const cur = currentLayout(mode).name;
  const item = (name, onClick) => ({ label: `${cur === name ? '✓  ' : '    '}${name}`, onClick });
  const mine = customWorkspaces(mode);
  return [
    ...Object.keys(presetsFor(mode)).map((name) => ({ ...item(name, () => applyPreset(mode, name)), label: `${cur === name ? '✓  ' : '    '}${presetLabel(mode, name)}` })),
    ...(mine.length ? ['-', ...mine.map((w) => item(w.name, () => applyCustom(mode, w.name)))] : []),
    '-',
    ...resetAndSave(mode),
  ];
}

/** A vertical project in a wide layout: offer the tall preview, once. It never switches by itself. */
export function VerticalTip() {
  const tall = useStudio((s) => {
    const [w, h] = s.doc ? aspectOf(s.doc.settings) : [1, 1];
    return h / w > 1.3;
  });
  const mode = useStudio((s) => (s.prefs.editorMode === 'advanced' ? 'advanced' : 'basic'));
  // each mode offers its own tall layout once
  const seenKey = mode === 'advanced' ? 'verticalTipSeenAdvanced' : 'verticalTipSeen';
  const ready = useStudio((s) => s.prefs.toured && !s.prefs[seenKey]);
  const name = useStudio((s) => s.prefs.dock?.[mode]?.name);
  if (!tall || !ready || PRESET_INFO[mode][name]?.group === 'Vertical video') return null;
  const done = () => S().setPref(seenKey, true);
  return (
    <div className="dk-tip" role="status">
      <span>This is a vertical video. Want a taller preview?</span>
      <button type="button" className="st-btn primary sm" onClick={() => (done(), applyPreset(mode, 'Vertical Video'))}>Use Vertical Video</button>
      <button type="button" className="uk-icon-btn" title="No thanks" aria-label="No thanks" onClick={done}><X className="uk-icon" strokeWidth={1.5} /></button>
    </div>
  );
}
