'use client';
/*
 * The pro layout's top bar (Premiere style, 32px):
 *   [home] File Edit Clip Sequence Markers Graphics View Window Help | Import · Edit · Export | project, sync, mode, workspace, Export
 * Menu items run the same actions as the shortcuts and the command palette.
 */
import Link from 'next/link';
import { useState } from 'react';
import { ArrowLeft, CheckCircle2, ChevronDown, Download, Loader2, Search } from 'lucide-react';
import { useOpenStudio as useStudio } from '../store';
import { importFromFigma } from '../figmaImport';
import { addClip, edit, importFiles, importSvgShapes, playback, saveFrame, setProxies } from '../actions';
import { align, distribute } from '../align';
import * as ops from '../ops';
import { LANGUAGES, useT } from '../i18n';
import { MEDIA_ACCEPT } from '../formats';
import { CAPTIONS_ID } from '../captions';
import { activeGuide, socialGuideItems } from '../socialGuide';
import { openMenu, pickFiles } from '../components/ui';
import { askConvertCaptions } from '../components/captionConvert';
import { allPanels } from './dock';
import { WINDOW_PANELS, panelInMode, panelTitle } from './panels';
import { characterItems, pickPencil, pickRig } from '../drawing';
import { CompSettingsDialog } from './CompSettings';
import { currentLayout } from './workspaces';
import { workspaceMenu, workspacePicker } from './WorkspacePicker';
import { askExplodeText, explodableText } from '../advanced/ExplodeText';
import { textToMasks, textToShapes } from '../advanced/textToOutlines';
import { perfSettings, setPerfSettings } from '../engine/perf';
import { gpuStatus, resetGpu } from '../engine/gpu/device';

const S = () => useStudio.getState();
const check = (on, label) => `${on ? '✓  ' : '    '}${label}`;
const togglePref = (k) => S().setPref(k, !S().prefs[k]);

/** View > Graphics engine: what draws effects on this device (WebGL stays the fallback). */
function engineItems() {
  const mode = perfSettings().engine || 'auto';
  const now = gpuStatus().on ? 'WebGPU' : 'WebGL';
  const pick = (v) => {
    setPerfSettings({ engine: v });
    resetGpu();
    S().notify(v === 'webgl' ? 'Effects draw with WebGL.' : v === 'webgpu' ? 'Effects draw with WebGPU where it can, WebGL for the rest.' : 'Effects use WebGPU on computers that have it, WebGL elsewhere.');
  };
  return [
    { label: check(mode === 'auto', `Auto (now: ${now})`), onClick: () => pick('auto') },
    { label: check(mode === 'webgpu', 'WebGPU'), onClick: () => pick('webgpu') },
    { label: check(mode === 'webgl', 'WebGL'), onClick: () => pick('webgl') },
    '-',
    { label: 'Compare the two engines…', onClick: () => window.open('/lab/gpu', '_blank') },
  ];
}

function buildMenus({ mode, onCompSettings, onExport, onSaveFile, onOpenFile, onReduce, onShortcuts, onPalette, onTour, onSaveTemplate, isAdmin, router, t }) {
  const prefs = S().prefs;
  const hasSel = S().selection.some((id) => id !== CAPTIONS_ID);
  const open = allPanels(currentLayout(mode).tree);
  const quality = prefs.quality ?? 'auto';
  return [
    ['File', [
      { label: 'Import from Figma…', onClick: importFromFigma },
      { label: 'Import…', shortcut: 'Ctrl+I', onClick: async () => importFiles(await pickFiles({ accept: MEDIA_ACCEPT })) },
      { label: 'Open project file…', onClick: onOpenFile },
      '-',
      { label: 'Save project to device…', shortcut: 'Ctrl+Shift+S', onClick: onSaveFile },
      { label: 'Sync to account', shortcut: 'Ctrl+S', onClick: () => import('../sync').then((m) => m.syncCurrent()) },
      { label: 'Reduce project (remove unused media)…', onClick: onReduce },
      ...(isAdmin ? [{ label: S().doc?.templateSource?.id ? 'Update reel template…' : 'Save as reel template…', onClick: onSaveTemplate }] : []),
      '-',
      { label: 'Export', items: [
        { label: 'Media (video)…', onClick: onExport },
        { label: 'Frame as PNG', onClick: () => saveFrame('image/png') },
        { label: 'Frame as JPEG', onClick: () => saveFrame('image/jpeg') },
      ] },
      '-',
      { label: 'Back to home', onClick: () => router.push('/dashboard') },
    ]],
    ['Edit', [
      { label: t('Undo'), shortcut: 'Ctrl+Z', disabled: !S().past.length, onClick: edit.undo },
      { label: t('Redo'), shortcut: 'Ctrl+Y', disabled: !S().future.length, onClick: edit.redo },
      '-',
      { label: 'Cut', shortcut: 'Ctrl+X', disabled: !hasSel, onClick: edit.cut },
      { label: 'Copy', shortcut: 'Ctrl+C', disabled: !hasSel, onClick: edit.copy },
      { label: 'Paste', shortcut: 'Ctrl+V', disabled: !S().clipboard?.length, onClick: edit.paste },
      { label: 'Duplicate', shortcut: 'Ctrl+D', disabled: !hasSel, onClick: edit.duplicate },
      { label: 'Clear', shortcut: 'Del', disabled: !hasSel, onClick: () => edit.delete(false) },
      { label: 'Ripple delete', shortcut: 'Shift+Del', disabled: !hasSel, onClick: () => edit.delete(true) },
      '-',
      { label: 'Select all', shortcut: 'Ctrl+A', onClick: edit.selectAll },
      { label: 'Deselect all', shortcut: 'Esc', onClick: () => S().select([]) },
      '-',
      { label: 'Find a tool or action…', shortcut: 'Ctrl+K', onClick: onPalette },
      { label: 'Keyboard shortcuts', shortcut: '?', onClick: onShortcuts },
    ]],
    ['Clip', [
      { label: 'Split at playhead', shortcut: 'S', onClick: edit.split },
      { label: 'Freeze frame', disabled: !hasSel, onClick: edit.freezeFrame },
      { label: 'Detach audio', disabled: !hasSel, onClick: edit.detachAudio },
      '-',
      { label: 'Group', shortcut: 'Ctrl+G', disabled: S().selection.length < 2, onClick: edit.group },
      { label: 'Ungroup', shortcut: 'Ctrl+Shift+G', disabled: !hasSel, onClick: edit.ungroup },
      { label: 'Pre-compose (nest)…', shortcut: 'Ctrl+Shift+C', disabled: !hasSel, onClick: edit.precompose },
      mode === 'advanced' && { label: 'Explode text…', disabled: !explodableText(), onClick: askExplodeText },
      mode === 'advanced' && { label: 'Create shapes from text', disabled: !explodableText(), onClick: () => textToShapes(explodableText().id) },
      mode === 'advanced' && { label: 'Create masks from text', disabled: !explodableText(), onClick: () => textToMasks(explodableText().id) },
      '-',
      { label: 'Speed / duration…', disabled: !hasSel, onClick: () => (S().showPanel('properties'), useStudio.setState({ inspectorTabReq: { tab: 'speed', at: Date.now() } })) },
      { label: 'Apply default transition', shortcut: 'T', onClick: edit.defaultTransition },
      { label: 'Add adjustment layer', onClick: () => addClip('adjustment', { duration: 5, name: 'Adjustment layer' }) },
    ]],
    [mode === 'advanced' ? 'Composition' : 'Sequence', [
      { label: mode === 'advanced' ? 'Composition settings…' : 'Sequence settings…', onClick: onCompSettings },
      '-',
      { label: 'Render from playhead', shortcut: 'Enter', onClick: () => import('../engine/renderTimeline').then(async (m) => m.renderTimeline((await import('../engine/player')).getPlayer())) },
      '-',
      { label: 'Lift', shortcut: ';', onClick: edit.lift },
      { label: 'Extract', shortcut: "'", onClick: edit.extract },
      '-',
      { label: 'Add video track', onClick: () => S().commit((d) => ops.addTrack(d, 'video')) },
      { label: 'Add audio track', onClick: () => S().commit((d) => ops.addTrack(d, 'audio')) },
      '-',
      { label: check(prefs.snapping, 'Snap in timeline'), shortcut: 'N', onClick: () => togglePref('snapping') },
      { label: check(prefs.ripple, 'Ripple edits'), shortcut: 'R', onClick: () => togglePref('ripple') },
      { label: check(S().doc.settings.magnetic, 'Magnetic main track'), onClick: () => S().commit((d) => (d.settings.magnetic = !d.settings.magnetic)) },
      '-',
      { label: 'Zoom in', shortcut: '=', onClick: () => S().setZoom(S().zoom * 1.25) },
      { label: 'Zoom out', shortcut: '-', onClick: () => S().setZoom(S().zoom / 1.25) },
      { label: 'Fit sequence in timeline', shortcut: 'Shift+Z', onClick: () => window.dispatchEvent(new Event('studio:fit-timeline')) },
      '-',
      { label: 'Sequence settings…', onClick: () => (S().select([]), S().showPanel('properties')) },
    ]],
    ['Markers', [
      { label: 'Mark In', shortcut: 'I', onClick: () => edit.markIn() },
      { label: 'Mark Out', shortcut: 'O', onClick: () => edit.markOut() },
      { label: 'Mark clip (selection)', disabled: !hasSel, onClick: () => edit.selectInOut?.() },
      '-',
      { label: 'Go to In', shortcut: 'Shift+I', onClick: () => S().doc.workArea && playback.seek(S().doc.workArea.start) },
      { label: 'Go to Out', shortcut: 'Shift+O', onClick: () => S().doc.workArea && playback.seek(S().doc.workArea.end) },
      '-',
      { label: 'Clear In', shortcut: 'Alt+I', onClick: () => edit.clearInOut('in') },
      { label: 'Clear Out', shortcut: 'Alt+O', onClick: () => edit.clearInOut('out') },
      { label: 'Clear In and Out', shortcut: 'Alt+X', onClick: () => edit.clearInOut('both') },
      '-',
      { label: 'Add marker', shortcut: 'M', onClick: () => edit.addMarker() },
      { label: 'Go to previous edit', shortcut: '↑', onClick: playback.prevEdit },
      { label: 'Go to next edit', shortcut: '↓', onClick: playback.nextEdit },
    ]],
    ['Graphics', [
      { label: 'New text layer', onClick: () => addClip('text', {}) },
      { label: 'Convert captions to text layers…', onClick: askConvertCaptions },
      { label: 'Import SVG as shape layers…', onClick: importSvgShapes },
      { label: 'Draw a shape (Pen)', onClick: () => S().setCanvasTool({ type: 'pen', mode: 'shape' }) },
      { label: 'Draw freely (Pencil)', onClick: pickPencil },
      { label: 'Add character', items: characterItems() },
      { label: 'Rig a limb…', disabled: S().selection.length < 2, onClick: pickRig },
      '-',
      { label: 'Align to frame', items: [
        ['left', 'Left'], ['hcenter', 'Horizontal centre'], ['right', 'Right'], ['top', 'Top'], ['vcenter', 'Vertical centre'], ['bottom', 'Bottom'],
      ].map(([m, l]) => ({ label: l, onClick: () => align(m, 'frame') })).concat([{ label: 'Centre in frame', onClick: () => align('center', 'frame') }]) },
      { label: 'Align to each other', disabled: S().selection.length < 2, items: [
        ['left', 'Left'], ['hcenter', 'Horizontal centre'], ['right', 'Right'], ['top', 'Top'], ['vcenter', 'Vertical centre'], ['bottom', 'Bottom'],
      ].map(([m, l]) => ({ label: l, onClick: () => align(m, 'selection') })) },
      { label: 'Distribute', disabled: S().selection.length < 3, items: [
        { label: 'Horizontally', onClick: () => distribute('h') },
        { label: 'Vertically', onClick: () => distribute('v') },
      ] },
      '-',
      { label: 'Captions & transcript', onClick: () => S().showPanel('text') },
      { label: 'Caption style', onClick: () => (S().select([CAPTIONS_ID]), S().showPanel('properties')) },
      { label: 'Motion graphics', onClick: () => S().showPanel('motion') },
    ]],
    ['View', [
      { label: 'Playback resolution', items: [['auto', 'Auto'], [1, 'Full'], [0.5, '1/2'], [1 / 3, '1/3'], [0.25, '1/4']].map(([v, l]) => ({ label: check(quality === v, l), onClick: () => S().setPref('quality', v) })) },
      { label: 'Paused resolution', items: [[1, 'Full'], [0.5, '1/2']].map(([v, l]) => ({ label: check((prefs.pausedQuality ?? 1) === v, l), onClick: () => S().setPref('pausedQuality', v) })) },
      { label: check(prefs.hqPlayback, 'High quality playback'), onClick: () => togglePref('hqPlayback') },
      { label: 'Proxy playback', items: [['auto', 'Auto'], [true, 'On'], [false, 'Off']].map(([v, l]) => ({ label: check(prefs.proxies === v, l), onClick: () => setProxies(v) })) },
      '-',
      { label: check(activeGuide(S().doc), 'Social media guide'), items: socialGuideItems() },
      { label: check(prefs.safeArea, 'Safe margins'), onClick: () => togglePref('safeArea') },
      { label: check(prefs.grid, 'Grid'), onClick: () => togglePref('grid') },
      { label: check(prefs.transparencyGrid, 'Transparency grid'), onClick: () => togglePref('transparencyGrid') },
      '-',
      { label: 'Full-screen preview', shortcut: 'F', onClick: () => window.dispatchEvent(new Event('studio:fullscreen')) },
      { label: prefs.theme === 'dark' ? 'Light theme' : 'Dark theme', onClick: () => S().setPref('theme', prefs.theme === 'dark' ? 'light' : 'dark') },
      { label: 'Graphics engine', items: engineItems() },
      { label: 'Interface size', items: [[0.8, '80%'], [0.9, '90% (default)'], [1, '100%'], [1.1, '110%']].map(([v, l]) => ({ label: check((prefs.uiScale ?? 0.9) === v, l), onClick: () => S().setPref('uiScale', v) })) },
      { label: 'Language', items: LANGUAGES.map(([v, l]) => ({ label: check(prefs.lang === v, l), onClick: () => S().setPref('lang', v) })) },
    ]],
    ['Window', [
      { label: 'Workspaces', items: workspaceMenu(mode) },
      { label: 'Maximize panel under pointer', shortcut: '`', onClick: () => window.dispatchEvent(new Event('studio:maximize-panel')) },
      '-',
      ...WINDOW_PANELS.filter((id) => panelInMode(id, mode)).map((id) => ({ label: check(open.includes(id), panelTitle(id, mode)), onClick: () => S().showPanel(id) })),
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', shortcut: '?', onClick: onShortcuts },
      { label: 'Take the tour', onClick: onTour },
      { label: 'Check this device (GPU, codecs)', onClick: () => window.open('/lab/device', '_blank') },
    ]],
  ];
}

export function MenuBar(props) {
  const { onExport, onPalette, onHome, right } = props;
  const t = useT();
  const mode = useStudio((s) => (s.prefs.editorMode === 'advanced' ? 'advanced' : 'basic'));
  const name = useStudio((s) => s.doc.name);
  const dirty = useStudio((s) => s.dirty);
  const saving = useStudio((s) => s.saving);
  // re-render on workspace changes so the dropdown shows the current one
  useStudio((s) => s.prefs.dock?.[mode]?.name);
  const ws = currentLayout(mode).name;
  const openAt = (e, items) => {
    const r = e.currentTarget.getBoundingClientRect();
    openMenu({ clientX: r.left, clientY: r.bottom + 1, preventDefault() {}, stopPropagation() {} }, items);
  };
  const [compSettings, setCompSettings] = useState(false);
  const menus = () => buildMenus({ ...props, mode, t, onCompSettings: () => setCompSettings(true) });
  const projectMaximized = () => {
    S().showPanel('project');
    setTimeout(() => {
      const el = document.querySelector('.dk-group[data-panel="project"]');
      if (el) window.dispatchEvent(new CustomEvent('studio:set-maximized', { detail: el.dataset.groupId }));
    }, 30);
  };
  return (
    <header className="dk-menubar" role="menubar" aria-label="Menu bar">
      <Link href="/dashboard" onClick={onHome} className="dk-home" title="Back to home" aria-label="Back to home"><ArrowLeft className="w-4 h-4" /></Link>
      <nav className="dk-menus">
        {menus().map(([label]) => (
          <button key={label} type="button" role="menuitem" className="dk-menu" onClick={(e) => openAt(e, menus().find((m) => m[0] === label)[1])}>{label}</button>
        ))}
      </nav>
      <div className="dk-headtabs" role="tablist" aria-label="Workflow">
        <button type="button" role="tab" aria-selected={false} onClick={projectMaximized} title="Bring in media: the Project panel, full size">Import</button>
        <button type="button" role="tab" aria-selected onClick={() => window.dispatchEvent(new CustomEvent('studio:set-maximized', { detail: null }))}>Edit</button>
        <button type="button" role="tab" aria-selected={false} onClick={onExport}>Export</button>
      </div>
      <div className="dk-right">
        <input className="dk-name" size={Math.max(6, Math.min(28, name.length + 1))} value={name} aria-label={t('Project name')} title="Rename project"
          onChange={(e) => S().commit((d) => (d.name = e.target.value), 'name')} />
        <span className="dk-save" data-state={saving ? 'saving' : dirty ? 'dirty' : 'saved'} title={saving ? t('Saving…') : dirty ? t('Unsaved changes') : 'Saved on this device'}>
          {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : dirty ? <span className="dk-dot" /> : <CheckCircle2 className="w-3 h-3" />}
        </span>
        <button type="button" className="uk-icon-btn" title="Find a tool or action (Ctrl+K)" aria-label="Search tools and actions" onClick={onPalette}><Search className="uk-icon" strokeWidth={1.5} /></button>
        {right}
        <button type="button" className="dk-ws" title="Workspace" onClick={(e) => openAt(e, workspacePicker(mode))}>{ws}<ChevronDown className="w-3 h-3 opacity-70" /></button>
        <button type="button" className="st-btn primary st-export dk-export" data-tour="export" onClick={onExport}><Download className="w-3.5 h-3.5" />{t('Export')}</button>
      </div>
      {compSettings && <CompSettingsDialog onClose={() => setCompSettings(false)} />}
    </header>
  );
}
