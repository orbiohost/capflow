'use client';
/*
 * Every panel the docking workspace can show. Each entry: { title, render(mode), near, modes } where
 * `near` lists panels to open beside when it is opened from the Window menu, and `modes` (when set)
 * the editor modes whose Window menu offers it.
 * Panel bodies are the editor's existing components; the new ones live in this folder.
 */
import { useOpenStudio as useStudio } from '../store';
import { CAPTIONS_ID } from '../captions';
import { Preview } from '../components/Preview';
import { Timeline } from '../components/Timeline';
import { CompTimeline } from '../advanced/LazyCompTimeline';
import { AudioMeters } from '../components/AudioMeters';
import { Scopes } from '../components/Scopes';
import { AudioMixer } from '../components/AudioMixer';
import { HistoryPanel } from '../components/HistoryPanel';
import { MarkersPanel } from '../components/MarkersPanel';
import { Inspector } from '../components/inspector/Inspector';
import { EffectControls } from '../components/inspector/EffectControls';
import { MediaPanel } from '../components/panels/MediaPanel';
import { EffectsPanel, StickersPanel, TextPanel, TransitionsPanel } from '../components/panels/LibraryPanels';
import { SocialPanel } from '../components/panels/SocialPanel';
import { SoundPanel } from '../components/sound/SoundPanel';
import { CaptionsPanel } from '../components/panels/CaptionsPanel';
import { MotionPanel } from '../components/panels/MotionPanels';
import { RecordPanel } from '../components/panels/RecordPanel';
import { AiPanel } from '../components/panels/LazyAiPanel';
import { AssistantPanel } from '../components/panels/LazyAssistant';
import { TemplatesPanel } from '../components/panels/TemplatesPanel';
import { BrandPanel } from '../components/panels/BrandPanel';
import { RenderQueuePanel } from '../advanced/RenderQueue';
import { SegmentedControl } from '../ui-kit';
import { CommentsPanel } from '../together/CommentsPanel';
import { ToolsPanel } from './ToolsPanel';
import { SourceMonitor } from './SourceMonitor';
import { InfoPanel, PreviewPanel, TrackerPanel } from './AePanels';

/** Panels with sub-sections (Premiere's folders) get a small segmented bar on top. */
function Sections({ sections }) {
  // in the store, so a search result or a link can open the right page
  const cur = useStudio((s) => s.librarySection);
  const setCur = (id) => useStudio.setState({ librarySection: id });
  const item = sections.find((s) => s[0] === cur) || sections[0];
  return (
    <div className="dk-sections">
      <div className="dk-sections-bar">
        <SegmentedControl size="sm" value={item[0]} onChange={setCur} options={sections.map(([value, label]) => ({ value, label }))} />
      </div>
      <div className="dk-sections-body">{item[2]()}</div>
    </div>
  );
}

const useSelectedClip = () => useStudio((s) => {
  const id = s.selection[s.selection.length - 1];
  return id && id !== CAPTIONS_ID ? s.doc.clips.find((c) => c.id === id) || null : null;
});

function Empty({ children }) {
  return <div className="dk-empty">{children}</div>;
}

/** Effect Controls (Premiere): everything about the selected clip in one list, with its keyframes. */
function EffectControlsPanel() {
  const clip = useSelectedClip();
  if (!clip) return <Empty>Select a clip to see its effects and keyframes.</Empty>;
  return <EffectControls key={clip.id} clip={clip} />;
}

export const PANELS = {
  program: { title: (m) => (m === 'advanced' ? 'Composition' : 'Program'), render: () => <Preview /> },
  timeline: { title: 'Timeline', render: (m) => (m === 'advanced' ? <CompTimeline /> : <Timeline />) },
  source: { title: 'Source', render: () => <SourceMonitor />, near: ['effectControls'] },
  project: { title: 'Project', render: () => <MediaPanel /> },
  properties: { title: 'Properties', render: () => <Inspector />, near: ['comments', 'effectControls'] },
  effectControls: { title: 'Effect Controls', render: () => <EffectControlsPanel />, near: ['source'] },
  scopes: { title: 'Scopes', render: () => <Scopes />, near: ['source', 'effectControls'] },
  mixer: { title: 'Audio Track Mixer', render: () => <AudioMixer />, near: ['source', 'effectControls'] },
  effects: {
    title: 'Effects',
    near: ['project'],
    // one library: effects, filters and overlays are its chips (transitions have their own tab)
    render: () => <EffectsPanel />,
  },
  libraries: {
    title: 'Libraries',
    near: ['project'],
    render: () => <Sections sections={[['text', 'Text', () => <TextPanel />], ['stickers', 'Stickers', () => <StickersPanel />], ['social', 'Social', () => <SocialPanel />]]} />,
  },
  sound: { title: 'Sound', render: () => <SoundPanel />, near: ['libraries', 'project'] },
  // (its id is from when it was called Text: saved layouts use it)
  text: { title: 'Captions', render: () => <CaptionsPanel />, near: ['effectControls'] },
  motion: { title: 'Motion graphics', render: () => <MotionPanel />, near: ['project'] },
  record: { title: 'Record', render: () => <RecordPanel />, near: ['project'] },
  // only while the AI Editor is on: see withAssistant in workspaces.js
  assistant: { title: 'Assistant', render: () => <AssistantPanel />, near: ['properties', 'effects', 'project'] },
  ai: { title: 'AI tools', render: () => <AiPanel openTab={openToolPanel} />, near: ['project'] },
  templates: { title: 'Templates', render: () => <TemplatesPanel />, near: ['project'] },
  brand: { title: 'Brand kit', render: () => <BrandPanel />, near: ['project'] },
  tools: { title: 'Tools', render: () => <ToolsPanel />, modes: ['basic'] },
  meters: { title: 'Audio meters', render: () => <AudioMeters /> },
  transitions: { title: 'Transitions', render: () => <TransitionsPanel />, near: ['effects', 'project'] },
  history: { title: 'History', render: () => <div className="dk-scroll"><HistoryPanel /></div>, near: ['project', 'effects'] },
  markers: { title: 'Markers', render: () => <MarkersPanel />, near: ['project', 'effects'] },
  // what people say about the project, pinned to moments of it (together/)
  comments: { title: 'Comments', render: () => <CommentsPanel />, near: ['properties', 'markers', 'project'] },
  // After Effects' small panels (Advanced workspace)
  info: { title: 'Info', render: () => <InfoPanel />, near: ['preview', 'effects'], modes: ['advanced'] },
  preview: { title: 'Preview', render: () => <PreviewPanel />, near: ['info', 'effects'], modes: ['advanced'] },
  tracker: { title: 'Tracker', render: () => <TrackerPanel />, near: ['properties', 'effects'], modes: ['advanced'] },
  renderQueue: { title: 'Render Queue', render: () => <RenderQueuePanel />, near: ['timeline'], modes: ['advanced'] },
};

/**
 * Panels that are gone, because each repeated settings that live elsewhere -> where those are now.
 * tab: the Properties tab to show ('captions': the caption style). Asking for one (a shortcut, an old
 * link) opens that place, and a saved layout gets that panel instead (workspaces.js).
 */
export const MOVED_PANELS = {
  color: { panel: 'properties', tab: 'color' },
  audioClip: { panel: 'properties', tab: 'audio' },
  essentialSound: { panel: 'properties', tab: 'audio' },
  captionStyle: { panel: 'properties', tab: 'captions' },
  character: { panel: 'properties', tab: 'text' },
  align: { panel: 'properties', tab: 'video' },
  essentials: { panel: 'templates' },
};

/** Whether the Window menu offers a panel in this editor mode. */
export const panelInMode = (id, mode) => !!PANELS[id] && (id !== 'assistant' || useStudio.getState().assistantOn) && (!PANELS[id].modes || PANELS[id].modes.includes(mode));

/** The old icon rail's tools -> the panel that holds them now. */
export const TOOL_PANEL = {
  media: 'project', audio: 'sound', text: 'libraries', stickers: 'libraries', social: 'libraries', effects: 'effects', transitions: 'transitions',
  captions: 'text', motion: 'motion', record: 'record', assistant: 'assistant', ai: 'ai', templates: 'templates', brand: 'brand', comments: 'comments',
};

/** Open the panel that holds a tool, on its own page (Libraries has three). */
export function openToolPanel(id) {
  if (TOOL_PANEL[id] === 'libraries') useStudio.setState({ librarySection: id });
  useStudio.getState().showPanel(TOOL_PANEL[id] || 'project');
}

export const panelTitle = (id, mode) => {
  const t = PANELS[id]?.title;
  return typeof t === 'function' ? t(mode) : t || id;
};

/** Window menu order. */
export const WINDOW_PANELS = [
  'project', 'source', 'program', 'timeline', 'properties', 'effectControls', 'scopes', 'mixer', 'effects', 'transitions', 'libraries', 'sound', 'text', 'motion', 'tools', 'meters', 'history', 'markers', 'comments',
  'info', 'preview', 'tracker', 'renderQueue',
  'assistant', 'ai', 'templates', 'brand', 'record',
];
