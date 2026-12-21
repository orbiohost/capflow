'use client';
/*
 * Every panel the docking workspace can show. Each entry: { title, render(mode), near, modes } where
 * `near` lists panels to open beside when it is opened from the Window menu, and `modes` (when set)
 * the editor modes whose Window menu offers it.
 * Panel bodies are the editor's existing components; the new ones live in this folder.
 */
import { useState } from 'react';
import { useOpenStudio as useStudio } from '../store';
import { CAPTIONS_ID } from '../captions';
import { Preview } from '../components/Preview';
import { Timeline } from '../components/Timeline';
import { CompTimeline } from '../advanced/LazyCompTimeline';
import { AudioMeters } from '../components/AudioMeters';
import { Scopes } from '../components/Scopes';
import { AudioMixer } from '../components/AudioMixer';
import { EssentialSound } from '../components/EssentialSound';
import { HistoryPanel } from '../components/HistoryPanel';
import { MarkersPanel } from '../components/MarkersPanel';
import { Inspector, CaptionInspector, ClipInspector } from '../components/inspector/Inspector';
import { EffectControls } from '../components/inspector/EffectControls';
import { MediaPanel } from '../components/panels/MediaPanel';
import { AudioPanel, EffectsPanel, StickersPanel, TextPanel, TransitionsPanel } from '../components/panels/LibraryPanels';
import { EssentialGraphicsPanel } from '../components/panels/EssentialGraphicsPanel';
import { CaptionsPanel } from '../components/panels/CaptionsPanel';
import { MotionPanel } from '../components/panels/MotionPanels';
import { RecordPanel } from '../components/panels/RecordPanel';
import { AiPanel } from '../components/panels/LazyAiPanel';
import { TemplatesPanel } from '../components/panels/TemplatesPanel';
import { BrandPanel } from '../components/panels/BrandPanel';
import { RenderQueuePanel } from '../advanced/RenderQueue';
import { SegmentedControl } from '../ui-kit';
import { ToolsPanel } from './ToolsPanel';
import { SourceMonitor } from './SourceMonitor';
import { AlignPanel, CharacterPanel, InfoPanel, PreviewPanel, TrackerPanel } from './AePanels';

/** Panels with sub-sections (Premiere's folders) get a small segmented bar on top. */
function Sections({ sections }) {
  const [cur, setCur] = useState(sections[0][0]);
  const item = sections.find((s) => s[0] === cur) || sections[0];
  return (
    <div className="dk-sections">
      <div className="dk-sections-bar">
        <SegmentedControl size="sm" value={cur} onChange={setCur} options={sections.map(([value, label]) => ({ value, label }))} />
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

function ClipTab({ tab, kinds, what }) {
  const clip = useSelectedClip();
  if (!clip) return <Empty>Select a clip to adjust its {what}.</Empty>;
  if (kinds && !kinds.includes(clip.kind)) return <Empty>The selected clip has no {what}.</Empty>;
  return <div className="dk-scroll"><ClipInspector key={clip.id} clip={clip} tab={tab} /></div>;
}

const VISUAL = ['video', 'image', 'gif', 'compound', 'placeholder', 'lottie', 'color', 'overlay', 'adjustment'];

export const PANELS = {
  program: { title: (m) => (m === 'advanced' ? 'Composition' : 'Program'), render: () => <Preview /> },
  timeline: { title: 'Timeline', render: (m) => (m === 'advanced' ? <CompTimeline /> : <Timeline />) },
  source: { title: 'Source', render: () => <SourceMonitor />, near: ['effectControls'] },
  project: { title: 'Project', render: () => <MediaPanel /> },
  properties: { title: 'Properties', render: () => <Inspector />, near: ['color'] },
  effectControls: { title: 'Effect Controls', render: () => <EffectControlsPanel />, near: ['source'] },
  scopes: { title: 'Lumetri Scopes', render: () => <Scopes />, near: ['source', 'effectControls', 'color'] },
  color: { title: 'Color', render: () => <ClipTab tab="color" kinds={VISUAL} what="colour" />, near: ['properties'] },
  essentialSound: { title: 'Essential Sound', render: () => <div className="dk-scroll"><EssentialSound /></div>, near: ['properties', 'libraries'] },
  mixer: { title: 'Audio Track Mixer', render: () => <AudioMixer />, near: ['source', 'audioClip', 'effectControls'] },
  audioClip: { title: 'Audio Clip', render: () => <ClipTab tab="audio" kinds={['audio', 'video']} what="audio" />, near: ['effectControls'] },
  effects: {
    title: 'Effects',
    near: ['project'],
    // one library: effects, filters, overlays and transitions are its chips
    render: () => <EffectsPanel />,
  },
  libraries: {
    title: 'Libraries',
    near: ['project'],
    render: () => <Sections sections={[['text', 'Text', () => <TextPanel />], ['stickers', 'Stickers', () => <StickersPanel />], ['audio', 'Music & sound', () => <AudioPanel />]]} />,
  },
  text: { title: 'Text', render: () => <CaptionsPanel />, near: ['effectControls'] },
  captionStyle: { title: 'Caption style', render: () => <CaptionInspector docked />, near: ['properties', 'text'] },
  motion: { title: 'Motion graphics', render: () => <MotionPanel />, near: ['project'] },
  record: { title: 'Record', render: () => <RecordPanel />, near: ['project'] },
  ai: { title: 'AI tools', render: () => <AiPanel openTab={(id) => useStudio.getState().showPanel(TOOL_PANEL[id] || 'project')} />, near: ['project'] },
  templates: { title: 'Templates', render: () => <TemplatesPanel />, near: ['project'] },
  brand: { title: 'Brand kit', render: () => <BrandPanel />, near: ['project'] },
  tools: { title: 'Tools', render: () => <ToolsPanel />, modes: ['basic'] },
  meters: { title: 'Audio meters', render: () => <AudioMeters /> },
  // the same library as the Transitions chip in Effects, one click away
  transitions: { title: 'Transitions', render: () => <TransitionsPanel />, near: ['effects', 'project'] },
  // replace cards, texts and colours of the pre-comps in the timeline (made with Assign)
  essentials: { title: 'Essential Graphics', render: () => <EssentialGraphicsPanel />, near: ['properties', 'effects'] },
  history: { title: 'History', render: () => <div className="dk-scroll"><HistoryPanel /></div>, near: ['project', 'effects'] },
  markers: { title: 'Markers', render: () => <MarkersPanel />, near: ['project', 'effects'] },
  // After Effects' small panels (Advanced workspace; Align and Preview are in Basic too)
  info: { title: 'Info', render: () => <InfoPanel />, near: ['preview', 'effects'], modes: ['advanced'] },
  preview: { title: 'Preview', render: () => <PreviewPanel />, near: ['info', 'effects'] },
  align: { title: 'Align', render: () => <AlignPanel />, near: ['character', 'properties', 'effects'] },
  // Character holds Paragraph too (it was a panel of its own: saved layouts drop it)
  character: { title: 'Character', render: () => <CharacterPanel />, near: ['align', 'effects'], modes: ['advanced'] },
  tracker: { title: 'Tracker', render: () => <TrackerPanel />, near: ['align', 'effects'], modes: ['advanced'] },
  renderQueue: { title: 'Render Queue', render: () => <RenderQueuePanel />, near: ['timeline'], modes: ['advanced'] },
};

/** Whether the Window menu offers a panel in this editor mode. */
export const panelInMode = (id, mode) => !!PANELS[id] && (!PANELS[id].modes || PANELS[id].modes.includes(mode));

/** The old icon rail's tools -> the panel that holds them now. */
export const TOOL_PANEL = {
  media: 'project', audio: 'libraries', text: 'libraries', stickers: 'libraries', effects: 'effects', transitions: 'transitions', essentials: 'essentials',
  captions: 'text', motion: 'motion', record: 'record', ai: 'ai', templates: 'templates', brand: 'brand',
};

export const panelTitle = (id, mode) => {
  const t = PANELS[id]?.title;
  return typeof t === 'function' ? t(mode) : t || id;
};

/** Window menu order. */
export const WINDOW_PANELS = [
  'project', 'source', 'program', 'timeline', 'properties', 'effectControls', 'color', 'scopes', 'audioClip', 'essentialSound', 'mixer', 'effects', 'transitions', 'essentials', 'libraries', 'text', 'captionStyle', 'motion', 'tools', 'meters', 'history', 'markers',
  'info', 'preview', 'align', 'character', 'tracker', 'renderQueue',
  'ai', 'templates', 'brand', 'record',
];
