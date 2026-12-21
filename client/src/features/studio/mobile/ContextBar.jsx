'use client';

/*
 * Phones: the bottom bar while a clip is selected (CapCut / Premiere on iPhone): Done, then the
 * clip's actions. Actions that are settings open the inspector sheet on their tab (Speed, Volume,
 * Adjust…) or on Effect Controls (Animate, Effects, Mask); the rest act straight away (Split, Duplicate, Delete…). Only what
 * the clip kind has is shown.
 */
import { useEffect } from 'react';
import {
  AlignCenterVertical, AudioLines, Blend, ChevronDown, Copy, Crop, Gauge, Layers, Move, Palette, Pencil, Replace, Rewind, Scissors, Shapes, SlidersHorizontal,
  ListChecks, MoreHorizontal, Snowflake, BoxSelect, Sparkles, Trash2, Type, Volume2, Wand2,
} from 'lucide-react';
import { useOpenStudio as useStudio } from '../store';
import { edit } from '../actions';
import { openAlignMenu, useAlign } from '../components/AlignTools';
import { clipMenu } from '../components/timeline/ClipView';
import { inspectorTabs } from '../components/inspector/Inspector';
import { haptic } from './back';

const S = () => useStudio.getState();

export function ContextBar({ clip, openInspector }) {
  const multi = useStudio((s) => s.multiPick);
  const count = useStudio((s) => s.selection.length);
  // the mode ends with the selection
  useEffect(() => () => useStudio.setState({ multiPick: false }), []);
  const cropMode = useStudio((s) => s.cropMode);
  const alignState = useAlign();
  const tabs = inspectorTabs(clip).map(([id]) => id);
  const has = (tab) => tabs.includes(tab);
  const tab = (id) => () => openInspector(id);
  // Effect Controls in the sheet, opened on one of its sections
  const controls = (section) => () => {
    S().focusEffectControls(clip.id, section);
    openInspector('controls');
  };
  const k = clip.kind;
  const visual = k !== 'audio';
  const media = ['video', 'image', 'gif', 'compound', 'lottie'].includes(k);

  const items = [
    k === 'compound' && ['open', 'Open', Layers, () => edit.openCompound(clip.id)],
    has('ess') && ['customize', 'Customize', Replace, tab('ess')],
    ['edit', 'Edit', SlidersHorizontal, tab(tabs[0])],
    ['split', 'Split', Scissors, () => (edit.split(), haptic(12))],
    ['video', 'image', 'gif', 'audio', 'placeholder'].includes(k) && ['replace', 'Replace', Replace, () => edit.replaceMediaPick(clip.id)],
    has('text') && ['text', 'Text', Type, tab('text')],
    has('element') && ['style', k === 'shape' ? 'Fill' : 'Style', k === 'shape' ? Shapes : Palette, tab('element')],
    has('speed') && ['speed', 'Speed', Gauge, tab('speed')],
    (has('audio') || k === 'audio') && ['volume', 'Volume', Volume2, tab('audio')],
    has('textanim') && ['anim', 'Animate', Sparkles, tab('textanim')],
    !has('textanim') && visual && ['anim', 'Animate', Sparkles, controls('motion')],
    ['effects', 'Effects', Wand2, controls(null)],
    has('color') && ['adjust', 'Adjust', Blend, tab('color')],
    media && ['mask', 'Mask', BoxSelect, controls('mask')],
    visual && has('video') && ['transform', media ? 'Opacity' : 'Transform', Move, tab('video')],
    alignState.count > 0 && ['align', 'Align', AlignCenterVertical, (e) => openAlignMenu(e, alignState)],
    media && ['crop', 'Crop', Crop, () => S().setCropMode(!S().cropMode)],
    k === 'video' && ['reverse', clip.reverse ? 'Forward' : 'Reverse', Rewind, () => S().commit((d) => {
      const c = d.clips.find((x) => x.id === clip.id);
      if (c) c.reverse = !c.reverse;
    })],
    k === 'video' && ['freeze', 'Freeze', Snowflake, edit.freezeFrame],
    k === 'video' && ['extract', 'Extract audio', AudioLines, edit.detachAudio],
    ['duplicate', 'Duplicate', Copy, edit.duplicate],
    k === 'compound' && ['rename', 'Rename', Pencil, () => edit.renameClip(clip.id)],
    k !== 'compound' && visual && ['precompose', 'Pre-comp', Layers, edit.precompose],
    ['delete', 'Delete', Trash2, () => (edit.delete(), haptic(12))],
    ['select', multi ? `${count} selected` : 'Select more', ListChecks, () => {
      useStudio.setState({ multiPick: !multi });
      if (!multi) S().notify('Tap other clips on the timeline to select them too');
    }],
    ['more', 'More', MoreHorizontal, (e) => clipMenu(e, clip)],
  ].filter(Boolean);

  return (
    <nav className="m-bar m-ctxbar" aria-label="Clip actions">
      <button type="button" className="m-bar-btn m-done" onClick={() => S().select([])}>
        <ChevronDown className="w-[18px] h-[18px]" /><span>Done</span>
      </button>
      <span className="m-bar-sep" />
      {items.map(([id, label, Icon, run]) => (
        <button key={id} type="button" className={`m-bar-btn ${id === 'delete' ? 'danger' : ''}`} data-action={id}
          aria-pressed={id === 'crop' ? cropMode : id === 'select' ? multi : undefined} onClick={run}>
          <Icon className="w-[18px] h-[18px]" /><span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
