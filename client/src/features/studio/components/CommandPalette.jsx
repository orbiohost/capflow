'use client';

/*
 * Ctrl+K command palette: every tool, panel and action in one searchable list, so the
 * editor stays clean and nothing is more than a few keystrokes away.
 */
import { useTogether } from '../together/store';
import { useBack } from '../mobile/back';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft, AudioLines, Bot, Camera, Captions, CircleDot, Clapperboard, Copy, CornerDownLeft, Download, Film, Flag, Keyboard,
  LayoutPanelLeft, LayoutTemplate, Layers, Magnet, Maximize, Moon, PanelBottom, PanelLeft, PanelRight, Play, Plus, Redo2, Repeat, Scissors, Search,
  Settings2, Smile, ThumbsUp, Snowflake, Sparkles, Trash2, Type, Undo2, Upload, ZoomIn, ZoomOut, Ratio, Languages, HelpCircle, SkipBack,
  Bone, MessageCircle, Mic, Music2, Orbit, Pencil, PersonStanding, RefreshCw, Smartphone, UserPlus } from 'lucide-react';
import { useOpenStudio as useStudio } from '../store';
import { ASPECTS, setAspect } from '../model';
import { importFromFigma } from '../figmaImport';
import { addClip, edit, importFiles, importSvgShapes, playback, saveFrame } from '../actions';
import { CAPTIONS_ID } from '../captions';
import { SOCIAL_GUIDES, moveInsideGuide, setSocialGuide } from '../socialGuide';
import { LANGUAGES } from '../i18n';
import { CHARACTER_MOVES, addCharacter, pickPencil, pickRig } from '../drawing';
import { pickFiles } from './ui';
import { askConvertCaptions } from './captionConvert';
import { MEDIA_ACCEPT } from '../formats';
import { openConvertImport } from '../convertImport';
import { ADVANCED_PRESETS, BASIC_PRESETS, presetLabel } from '../shell/layouts';
import { TOOL_PANEL, WINDOW_PANELS, panelInMode, panelTitle } from '../shell/panels';
import { applyPreset, switchEditorMode } from '../shell/workspaces';
import { useSound } from '../audio/soundStore';

const S = () => useStudio.getState();

const SOUND_PAGES = [
  ['voice', 'Text to voice (voiceover, text to speech)…', Mic], ['music', 'Background music…', Music2],
  ['effects', 'Sound effects…', AudioLines], ['code', 'Sound from code…', AudioLines],
];

export function buildCommands({ setTool, openModal, startTour, router, docked, phone = false, editorMode = 'basic' }) {
  const tools = [
    ['media', 'Media', Film], ['audio', 'Sound: voice, music, effects', AudioLines], ['text', 'Text', Type], ['stickers', 'Stickers', Smile], ['social', 'Social: subscribe, follow, comments', ThumbsUp],
    ['effects', 'Effects & filters', Sparkles], ['transitions', 'Transitions', ArrowRightLeft], ['captions', 'Captions', Captions],
    ['record', 'Record screen / webcam', CircleDot], ...(S().assistantOn ? [['assistant', 'Assistant: say what should change', Sparkles]] : []), ['ai', 'AI tools', Bot], ['templates', 'Templates', LayoutTemplate],
  ];
  const showPanel = (key) => S().setPref(key, true);
  return [
    ...tools.map(([id, label, icon]) => ({ group: 'Open panel', label, icon, run: () => (setTool(id), showPanel('showLeft')) })),
    // the docking workspace's other panels, as in the Window menu
    ...(docked ? WINDOW_PANELS.filter((id) => panelInMode(id, editorMode) && !(Object.values(TOOL_PANEL).includes(id) && !['motion', 'brand', 'comments'].includes(id)))
      .map((id) => ({ group: 'Open panel', label: panelTitle(id, editorMode), icon: LayoutPanelLeft, run: () => S().showPanel(id) })) : []),
    { group: 'Open panel', label: 'Customize pre-comps', icon: Layers, run: () => (setTool('templates'), showPanel('showLeft')) },
    { group: 'Add', label: 'Import media…', icon: Upload, run: async () => importFiles(await pickFiles({ accept: MEDIA_ACCEPT })) },
    { group: 'Add', label: 'Convert and import media…', icon: RefreshCw, run: async () => openConvertImport(await pickFiles({ accept: MEDIA_ACCEPT })) },
    { group: 'Add', label: 'Import SVG as shape layers…', icon: Upload, run: importSvgShapes },
    { group: 'Add', label: 'Import from Figma…', icon: Upload, run: importFromFigma },
    ...SOUND_PAGES.map(([tab, label, icon]) => ({ group: 'Add', label, icon, run: () => (useSound.setState({ tab }), setTool('audio'), showPanel('showLeft')) })),
    { group: 'Add', label: 'New text layer', icon: Type, run: () => addClip('text', {}) },
    { group: 'Add', label: 'Draw freely (Pencil)', icon: Pencil, run: pickPencil },
    ...CHARACTER_MOVES.map(([id, label]) => ({ group: 'Add', label: `Character: ${label}`, icon: PersonStanding, run: () => addCharacter(id) })),
    { group: 'Edit', label: 'Rig a limb (select its parts first)', icon: Bone, run: pickRig },
    { group: 'Add', label: 'Convert captions to text layers…', icon: Type, run: askConvertCaptions },
    { group: 'Add', label: 'Marker at playhead', icon: Flag, keys: 'M', run: () => edit.addMarker() },
    { group: 'Add', label: 'Adjustment layer', icon: Layers, run: () => addClip('adjustment', { duration: 5, name: 'Adjustment layer' }) },
    { group: 'Add', label: 'Freeze frame at playhead', icon: Snowflake, run: edit.freezeFrame },
    { group: 'Edit', label: 'Split at playhead', icon: Scissors, keys: 'S', run: edit.split },
    { group: 'Edit', label: 'Delete selection', icon: Trash2, keys: 'Del', run: () => edit.delete() },
    { group: 'Edit', label: 'Ripple delete', icon: Trash2, keys: 'Shift+Del', run: () => edit.delete(true) },
    { group: 'Edit', label: 'Duplicate', icon: Copy, keys: 'Ctrl+D', run: edit.duplicate },
    { group: 'Edit', label: 'Undo', icon: Undo2, keys: 'Ctrl+Z', run: edit.undo },
    { group: 'Edit', label: 'Redo', icon: Redo2, keys: 'Ctrl+Y', run: edit.redo },
    { group: 'Edit', label: 'Select all clips', icon: Layers, keys: 'Ctrl+A', run: edit.selectAll },
    { group: 'Edit', label: 'Detach audio from video', icon: AudioLines, run: edit.detachAudio },
    { group: 'Captions', label: 'Caption style & templates', icon: Captions, run: () => (S().select([CAPTIONS_ID]), S().showPanel('properties')) },
    { group: 'Captions', label: 'Auto captions / transcript', icon: Captions, run: () => (setTool('captions'), showPanel('showLeft')) },
    { group: 'Motion', label: 'Motion graphics & map animations', icon: Orbit, run: () => (setTool('motion'), showPanel('showLeft')) },
    { group: 'Playback', label: 'Play / pause', icon: Play, keys: 'Space', run: playback.toggle },
    { group: 'Playback', label: 'Go to start', icon: SkipBack, keys: 'Home', run: playback.toStart },
    { group: 'Playback', label: 'Loop playback', icon: Repeat, keys: '\\', run: () => S().setPref('loop', !S().prefs.loop) },
    { group: 'Playback', label: 'Full-screen preview', icon: Maximize, keys: 'F', run: () => window.dispatchEvent(new Event('studio:fullscreen')) },
    { group: 'Timeline', label: 'Fit timeline to window', icon: ZoomOut, keys: 'Shift+Z', run: () => window.dispatchEvent(new Event('studio:fit-timeline')) },
    { group: 'Timeline', label: 'Zoom in', icon: ZoomIn, keys: '+', run: () => S().setZoom(S().zoom * 1.25) },
    { group: 'Timeline', label: 'Zoom out', icon: ZoomOut, keys: '-', run: () => S().setZoom(S().zoom / 1.25) },
    { group: 'Timeline', label: 'Snapping on / off', icon: Magnet, keys: 'N', run: () => S().setPref('snapping', !S().prefs.snapping) },
    { group: 'Timeline', label: 'Ripple editing on / off', icon: ArrowRightLeft, keys: 'R', run: () => S().setPref('ripple', !S().prefs.ripple) },
    { group: 'Timeline', label: 'CTI snap to frames on / off', icon: Film, run: () => S().setPref('ctiSnap', !S().prefs.ctiSnap) },
    { group: 'Timeline', label: 'Sound while dragging the playhead on / off', icon: AudioLines, run: () => S().setPref('scrubAudio', !S().prefs.scrubAudio) },
    { group: 'Timeline', label: 'Show time as frames / timecode', icon: Film, run: () => S().setPref('timeUnit', S().prefs.timeUnit === 'frames' ? 'time' : 'frames') },
    ...Object.keys(ASPECTS).map((a) => ({ group: 'Canvas', label: `Aspect ratio ${a}`, icon: Ratio, run: () => S().commit((d) => setAspect(d.settings, a)) })),
    ...SOCIAL_GUIDES.map((g) => ({ group: 'Guides', label: `Social media guide: ${g.name}`, icon: Smartphone, run: () => setSocialGuide(g.id) })),
    { group: 'Guides', label: 'Social media guide: off', icon: Smartphone, run: () => setSocialGuide(null) },
    { group: 'Guides', label: 'Move text and captions into the safe area', icon: Smartphone, run: moveInsideGuide },
    { group: 'Canvas', label: 'Project settings', icon: Settings2, run: () => (S().select([]), S().showPanel('properties')) },
    { group: 'Canvas', label: 'Composition settings: length, frame rate, colour depth…', icon: Settings2, run: () => openModal('compSettings') },
    { group: 'Canvas', label: 'Composition flowchart', icon: Settings2, run: () => openModal('flowchart') },
    ...(['edit', 'comment'].includes(useTogether.getState().role) ? [] : [{ group: 'Export', label: 'Share the project: work together, get comments…', icon: UserPlus, run: () => openModal('share') }]),
    ...(docked ? [] : [{ group: 'Open panel', label: 'Comments', icon: MessageCircle, run: () => S().showPanel('comments') }]),
    { group: 'Export', label: 'Export video…', icon: Download, run: () => openModal('export') },
    { group: 'Export', label: 'Save project to device (.framity)…', icon: Download, keys: 'Ctrl+Shift+S', run: () => openModal('saveFile') },
    { group: 'Export', label: 'Save current frame as PNG', icon: Camera, run: () => saveFrame('image/png') },
    { group: 'Export', label: 'Save current frame as EXR with layers', icon: Camera, run: () => saveFrame('image/x-exr') },
    // (the docking workspace opens and closes its panels itself; phones use sheets)
    ...(docked || phone ? [] : [
      { group: 'View', label: 'Show / hide media panel', icon: PanelLeft, run: () => S().setPref('showLeft', !S().prefs.showLeft) },
      { group: 'View', label: 'Show / hide Properties', icon: PanelRight, run: () => S().setPref('showRight', !S().prefs.showRight) },
      { group: 'View', label: 'Show / hide timeline', icon: PanelBottom, run: () => S().setPref('showTimeline', !S().prefs.showTimeline) },
    ]),
    { group: 'View', label: 'Light / dark theme', icon: Moon, run: () => S().setPref('theme', S().prefs.theme === 'dark' ? 'light' : 'dark') },
    ...LANGUAGES.map(([v, l]) => ({ group: 'View', label: `Language: ${l}`, icon: Languages, run: () => S().setPref('lang', v) })),
    // the docking workspace only exists on computers
    ...(docked ? Object.keys(BASIC_PRESETS).map((name) => ({ group: 'Workspace', label: `Workspace: ${presetLabel('basic', name)}`, icon: LayoutPanelLeft, run: () => (switchEditorMode('basic'), applyPreset('basic', name)) })) : []),
    ...(docked ? Object.keys(ADVANCED_PRESETS).map((name) => ({ group: 'Workspace', label: `Workspace: ${presetLabel('advanced', name)} (Advanced)`, icon: LayoutPanelLeft, run: () => (switchEditorMode('advanced'), applyPreset('advanced', name)) })) : []),
    { group: 'Help', label: 'Keyboard shortcuts', icon: Keyboard, keys: '?', run: () => openModal('shortcuts') },
    { group: 'Help', label: 'Take the tour', icon: HelpCircle, run: startTour },
    { group: 'Help', label: 'Back to home', icon: Clapperboard, run: () => router.push('/dashboard') },
  ];
}

/** Matches when every typed word is in the label or group ("aspect 9" -> "Aspect ratio 9:16"). */
const matches = (cmd, q) => {
  // "color" finds "Colour" too
  const one = (s) => s.toLowerCase().replace(/colour/g, 'color');
  const hay = one(`${cmd.label} ${cmd.group}`);
  return one(q).split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
};

export function CommandPalette({ commands, onClose }) {
  const [q, setQ] = useState('');
  const [index, setIndex] = useState(0);
  const input = useRef(null);
  const list = useRef(null);
  const results = useMemo(() => (q.trim() ? commands.filter((c) => matches(c, q)) : commands), [commands, q]);
  useBack(true, onClose);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => setIndex(0), [q]);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const run = (cmd) => {
    onClose();
    // after the palette is gone, so focus / selection changes land in the editor
    setTimeout(() => cmd.run(), 0);
  };

  let lastGroup = null;
  return (
    <div className="st-modal-bg !items-start pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="st-modal !max-w-[560px] overflow-hidden" role="dialog" aria-label="Command palette">
        <div className="flex items-center gap-2.5 px-4 h-12 border-b" style={{ borderColor: 'var(--s-line)' }}>
          <Search className="w-4 h-4" style={{ color: 'var(--s-dim)' }} />
          <input
            ref={input}
            className="flex-1 bg-transparent outline-none text-[13px]"
            placeholder="Search tools and actions…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') (e.preventDefault(), setIndex((i) => Math.min(results.length - 1, i + 1)));
              else if (e.key === 'ArrowUp') (e.preventDefault(), setIndex((i) => Math.max(0, i - 1)));
              else if (e.key === 'Enter' && results[index]) (e.preventDefault(), run(results[index]));
              else if (e.key === 'Escape') onClose();
            }}
          />
          <kbd className="st-kbd px-1.5 py-0.5 rounded" style={{ border: '1px solid var(--s-line)' }}>Esc</kbd>
        </div>
        <div ref={list} className="max-h-[52vh] overflow-y-auto st-scroll p-1.5">
          {results.length === 0 && <p className="text-center py-8" style={{ color: 'var(--s-dim)' }}>Nothing matches “{q}”.</p>}
          {results.map((cmd, i) => {
            const header = cmd.group !== lastGroup ? cmd.group : null;
            lastGroup = cmd.group;
            const Icon = cmd.icon || Plus;
            const on = i === index;
            return (
              <div key={`${cmd.group}:${cmd.label}`}>
                {header && <div className="px-2.5 pt-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--s-faint)' }}>{header}</div>}
                <button
                  type="button"
                  data-index={i}
                  onMouseMove={() => setIndex(i)}
                  onClick={() => run(cmd)}
                  className="w-full flex items-center gap-3 px-2.5 h-9 rounded-lg text-left"
                  style={{ background: on ? 'var(--s-hover)' : 'transparent' }}
                >
                  <span className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ background: on ? 'var(--s-accent)' : 'var(--s-raised)', color: on ? '#fff' : 'var(--s-dim)' }}>
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <span className="flex-1 text-[13px]">{cmd.label}</span>
                  {cmd.keys && <kbd className="st-kbd px-1.5 py-0.5 rounded" style={{ background: 'var(--s-bg)', border: '1px solid var(--s-line)' }}>{cmd.keys}</kbd>}
                  {on && <CornerDownLeft className="w-3.5 h-3.5" style={{ color: 'var(--s-faint)' }} />}
                </button>
              </div>
            );
          })}
        </div>
        <div className="flex items-center gap-3 px-4 h-9 border-t text-[11px]" style={{ borderColor: 'var(--s-line)', color: 'var(--s-faint)' }}>
          <span>↑ ↓ to move</span>
          <span>Enter to run</span>
          <span className="flex-1" />
          <span>Ctrl + K anywhere</span>
        </div>
      </div>
    </div>
  );
}
