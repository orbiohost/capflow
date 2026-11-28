/*
 * The caption panels (transcript editor, templates, style, grouping, language tools) are the
 * caption editor's own components, which read and write `useEditorStore`. This keeps that store
 * and the Studio project in step:
 *
 *   Studio doc.captions  ──load / undo / redo──▶  useEditorStore (segments, style, preset, language)
 *   useEditorStore edits ──commit (one undo step)──▶  Studio doc.captions
 *   Studio playhead      ──▶  useEditorStore.currentTime in SOURCE time (so the transcript highlights)
 *
 * and saves the transcript + style back to the CapFlow server project (debounced), so the
 * Projects list and other devices see the same captions.
 */
import { editorApi } from '@/features/captions/editor/api';
import { useEditorStore } from '@/features/captions/editor/store';
import { timelineToSource } from './captions';
import { projectDuration } from './model';
import { useStudio } from './store';

let fromStudio = null; // the editor-store values we last pushed (to ignore their echo)
let saveTimer = 0;
let lastSaved = null;

function pushToEditor(doc) {
  const cap = doc.captions;
  const media = doc.media.find((m) => m.id === cap.mediaId);
  fromStudio = { segments: cap.segments, style: cap.style, activePresetId: cap.presetId, language: cap.language };
  useEditorStore.setState({
    projectId: cap.capflowProjectId,
    projectTitle: doc.name,
    segments: cap.segments,
    style: cap.style,
    activePresetId: cap.presetId,
    language: cap.language,
    duration: media?.duration || projectDuration(doc),
    videoWidth: media?.width || 0,
    videoHeight: media?.height || 0,
    pastSegments: [],
    futureSegments: [],
    hasUnsavedChanges: false,
  });
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const doc = useStudio.getState().doc;
    const cap = doc?.captions;
    // only transcripts tied to the server project's own video are saved there
    if (!cap?.capflowProjectId || !cap.mediaId) return;
    const key = `${doc.name}|${cap.language}`;
    if (lastSaved && lastSaved.segments === cap.segments && lastSaved.style === cap.style && lastSaved.key === key) return;
    lastSaved = { segments: cap.segments, style: cap.style, key };
    editorApi
      .saveProject(cap.capflowProjectId, { title: doc.name, segments: cap.segments, style: cap.style, language: cap.language })
      .catch((e) => console.warn('[studio] saving captions to the server failed', e));
  }, 1500);
}

/** Start syncing; returns the stop function. */
export function startCaptionSync() {
  const doc = useStudio.getState().doc;
  if (doc?.captions) pushToEditor(doc);
  lastSaved = doc?.captions ? { segments: doc.captions.segments, style: doc.captions.style, key: `${doc.name}|${doc.captions.language}` } : null;

  const unsubStudio = useStudio.subscribe((s, prev) => {
    if (!s.doc) return;
    if (s.doc.captions !== prev.doc?.captions) {
      const ed = useEditorStore.getState();
      const cap = s.doc.captions;
      // an echo of an edit made in the panels: nothing to push back
      if (!(ed.segments === cap.segments && ed.style === cap.style && ed.activePresetId === cap.presetId && ed.language === cap.language)) pushToEditor(s.doc);
      scheduleSave();
    } else if (s.doc.name !== prev.doc?.name) scheduleSave();
    if (s.time !== prev.time || s.playing !== prev.playing || s.doc.clips !== prev.doc?.clips) {
      const src = timelineToSource(s.doc, s.time);
      useEditorStore.setState({ currentTime: src ?? -1, isPlaying: s.playing });
    }
  });

  const unsubEditor = useEditorStore.subscribe((e, prev) => {
    const changed = e.segments !== prev.segments || e.style !== prev.style || e.activePresetId !== prev.activePresetId || e.language !== prev.language;
    if (!changed || !useStudio.getState().doc) return;
    if (fromStudio && e.segments === fromStudio.segments && e.style === fromStudio.style && e.activePresetId === fromStudio.activePresetId && e.language === fromStudio.language) return;
    const styleOnly = e.segments === prev.segments;
    useStudio.getState().commit(
      (d) => {
        d.captions = { ...d.captions, segments: e.segments, style: e.style, presetId: e.activePresetId, language: e.language };
      },
      styleOnly ? 'caption-style' : undefined,
    );
  });

  return () => {
    unsubStudio();
    unsubEditor();
    clearTimeout(saveTimer);
  };
}
