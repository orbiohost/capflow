'use client';

/*
 * The phone editor (portrait). Its own layout, sharing the store, the engine and the panels'
 * content with the desktop editor:
 *
 *   top bar      back · project name · undo / redo · more · Export            48px
 *   preview      the viewer with its transport row (time, play, fullscreen)
 *   Basic        the timeline (centred playhead, swipe to scrub, pinch to zoom)
 *   Motion       (Advanced) keyframe strip of the selected layer + the layer list
 *   bottom bar   tools (scrolls sideways); with a clip selected, the clip's actions
 *   sheets       tools and settings open as bottom sheets (peek / half / full) over the
 *                timeline, so the preview stays in view
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, Loader2, MoreVertical, Redo2, Undo2 } from 'lucide-react';
import { useStudio } from '../store';
import { edit } from '../actions';
import { useT } from '../i18n';
import { CAPTIONS_ID } from '../captions';
import { compAt } from '../advanced/comp';
import { Preview } from '../components/Preview';
import { Timeline } from '../components/Timeline';
import { Inspector } from '../components/inspector/Inspector';
import { PanelBoundary } from '../shell/PanelBoundary';
import { Sheet } from './Sheet';
import { ContextBar } from './ContextBar';
import { KeyframeStrip, MotionLayers } from './MotionLayers';
import { handleBack } from './back';
import './mobile.css';

const S = () => useStudio.getState();

export function MobileShell({ tools, tool, setTool, panel, onExport, onMore, onLeave, timelineKey }) {
  const t = useT();
  const advanced = useStudio((s) => s.prefs.editorMode === 'advanced');
  const doc = useStudio((s) => s.doc);
  const compPath = useStudio((s) => s.compPath);
  const selection = useStudio((s) => s.selection);
  const [sheet, setSheet] = useState(null); // 'tool' | 'inspector' | null

  // the selected clip, in the composition that is open (Motion mode can be inside a pre-comp)
  const clips = useMemo(() => (advanced ? compAt(doc, compPath).clips : doc.clips), [advanced, doc, compPath]);
  const lastId = selection[selection.length - 1];
  const clip = lastId && lastId !== CAPTIONS_ID ? clips.find((c) => c.id === lastId) : null;

  const openInspector = useCallback((tab) => {
    setSheet('inspector');
    if (tab) S().setInspectorTab(tab);
  }, []);
  const closeSheet = useCallback(() => setSheet(null), []);

  // captions picked on the timeline: their style sheet; a clip that goes away takes its sheet along
  useEffect(() => {
    if (lastId === CAPTIONS_ID) setSheet('inspector');
  }, [lastId]);
  useEffect(() => {
    if (sheet === 'inspector' && !lastId) setSheet(null);
  }, [sheet, lastId]);
  // Escape: close the newest sheet / menu first (Android back will call handleBack too)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.target.closest?.('input, textarea')) return;
      if (handleBack()) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const pickTool = (id) => {
    if (sheet === 'tool' && id === tool) return setSheet(null);
    setTool(id);
    setSheet('tool');
  };
  const toolLabel = t(tools.find((x) => x[0] === tool)?.[1] || '');

  return (
    <div className="m-shell" data-motion={advanced || undefined}>
      <TopBar onExport={onExport} onMore={onMore} onLeave={onLeave} />
      <TaskLine />
      <div className="m-preview">
        <Preview />
      </div>
      {advanced ? (
        <MotionPane clip={clip} openInspector={openInspector} />
      ) : (
        <div className="m-lower m-timeline">
          <Timeline key={timelineKey} mobile />
        </div>
      )}
      {clip ? (
        <ContextBar clip={clip} openInspector={openInspector} />
      ) : (
        <nav className="m-bar" role="tablist" aria-label="Tools">
          {tools.map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" className="m-bar-btn" data-tool={id} aria-selected={sheet === 'tool' && tool === id} onClick={() => pickTool(id)}>
              <Icon className="w-5 h-5" /><span>{t(label)}</span>
            </button>
          ))}
        </nav>
      )}
      {sheet && (
        <Sheet key={sheet === 'tool' ? `tool:${tool}` : 'inspector'} title={sheet === 'inspector' ? (lastId === CAPTIONS_ID ? 'Captions' : clip?.name || 'Edit') : toolLabel}
          initial={sheet === 'inspector' ? 'half' : 'half'} onClose={closeSheet} progress={<SheetTask />}>
          <PanelBoundary name={sheet === 'inspector' ? 'Edit' : toolLabel}>{sheet === 'inspector' ? <Inspector /> : panel}</PanelBoundary>
        </Sheet>
      )}
    </div>
  );
}

function TopBar({ onExport, onMore, onLeave }) {
  const t = useT();
  const name = useStudio((s) => s.doc.name);
  const dirty = useStudio((s) => s.dirty);
  const saving = useStudio((s) => s.saving);
  const canUndo = useStudio((s) => s.past.length > 0);
  const canRedo = useStudio((s) => s.future.length > 0);
  return (
    <header className="m-top">
      <button type="button" className="m-icon-btn" aria-label="Back to home" title="Back to home" onClick={onLeave}><ArrowLeft className="w-5 h-5" /></button>
      <div className="m-top-name">
        <input value={name} aria-label={t('Project name')} onChange={(e) => S().commit((d) => (d.name = e.target.value), 'name')} />
        <span className="m-top-save" data-state={saving ? 'saving' : dirty ? 'dirty' : 'saved'} aria-label={saving ? 'Saving' : dirty ? 'Unsaved changes' : 'Saved'}>
          {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : dirty ? '•' : <Check className="w-3 h-3" />}
        </span>
      </div>
      <button type="button" className="m-icon-btn" aria-label={t('Undo')} title={t('Undo')} disabled={!canUndo} onClick={edit.undo}><Undo2 className="w-5 h-5" /></button>
      <button type="button" className="m-icon-btn" aria-label={t('Redo')} title={t('Redo')} disabled={!canRedo} onClick={edit.redo}><Redo2 className="w-5 h-5" /></button>
      <button type="button" className="m-icon-btn" aria-label="More: mode, project, settings" title="More: mode, project, settings" onClick={onMore}><MoreVertical className="w-5 h-5" /></button>
      <button type="button" className="m-export" onClick={onExport}>{t('Export')}</button>
    </header>
  );
}

/** Long jobs (import, transcription, export) as a thin line under the top bar. */
function TaskLine() {
  const task = useStudio((s) => s.tasks[0]);
  if (!task) return null;
  return <div className="m-taskline" role="progressbar" aria-label={task.label} aria-valuenow={Math.round((task.progress || 0) * 100)}><span style={{ width: `${Math.max(3, Math.round((task.progress || 0) * 100))}%` }} /></div>;
}

function SheetTask() {
  const task = useStudio((s) => s.tasks[0]);
  if (!task) return null;
  return <span className="m-sheet-progress" style={{ width: `${Math.max(3, Math.round((task.progress || 0) * 100))}%` }} />;
}

/** The selected clip of the composition that is open (Motion mode can be inside a pre-comp). */
export function useOpenClip() {
  const advanced = useStudio((s) => s.prefs.editorMode === 'advanced');
  const doc = useStudio((s) => s.doc);
  const compPath = useStudio((s) => s.compPath);
  const lastId = useStudio((s) => s.selection[s.selection.length - 1]);
  const clips = useMemo(() => (advanced ? compAt(doc, compPath).clips : doc.clips), [advanced, doc, compPath]);
  return lastId && lastId !== CAPTIONS_ID ? clips.find((c) => c.id === lastId) || null : null;
}

/** Motion mode on phones: the selected layer's keyframe strip over the layer list. Used in portrait
 *  and in landscape (where it takes the timeline's place). */
export function MotionPane({ clip, openInspector, className = 'm-lower' }) {
  const open = useOpenClip();
  const c = clip === undefined ? open : clip;
  return (
    <>
      {c && <KeyframeStrip clip={c} openKeyframes={() => openInspector('controls')} />}
      <div className={className}>
        <MotionLayers openInspector={() => openInspector()} />
      </div>
    </>
  );
}
