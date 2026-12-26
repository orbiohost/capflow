'use client';

/*
 * Phones: the bottom bar while a clip is selected (CapCut / Premiere on iPhone): Done, then the
 * clip's actions. Actions that are settings open the inspector sheet on their tab (Speed, Volume,
 * Adjust…) or on Effect Controls (Animate, Effects, Mask); the rest act straight away (Split, Delete…). Only what
 * the clip kind has is shown; everything else is in More (the clip's menu).
 */
import { useEffect } from 'react';
import {
  Blend, BoxSelect, ChevronDown, Copy, Crop, Gauge, Layers, MoreHorizontal, Move, Palette, Replace, Scissors, Shapes, SlidersHorizontal,
  Sparkles, Trash2, Type, Volume2, Wand2,
} from 'lucide-react';
import { useOpenStudio as useStudio } from '../store';
import { edit } from '../actions';
import { alignItems, useAlign } from '../components/AlignTools';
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

  // at most 11 (12 with Done), most used first: what the clip is made of, cutting, then its look.
  // Two buttons never open the same page
  const items = [
    k === 'compound' && ['open', 'Open', Layers, () => edit.openCompound(clip.id)],
    has('ess') && ['customize', 'Customize', Replace, tab('ess')],
    has('text') && ['text', 'Text', Type, tab('text')],
    has('element') && ['style', k === 'shape' ? 'Fill' : 'Style', k === 'shape' ? Shapes : Palette, tab('element')],
    has('motion') && ['edit', 'Edit', SlidersHorizontal, tab('motion')],
    ['split', 'Split', Scissors, () => (edit.split(), haptic(12))],
    has('speed') && ['speed', 'Speed', Gauge, tab('speed')],
    has('audio') && ['volume', 'Volume', Volume2, tab('audio')],
    ['delete', 'Delete', Trash2, () => (edit.delete(), haptic(12))],
    has('textanim') && ['anim', 'Animate', Sparkles, tab('textanim')],
    !has('textanim') && visual && ['anim', 'Animate', Sparkles, has('anim') ? tab('anim') : controls('motion')],
    ['effects', 'Effects', Wand2, controls(null)],
    has('color') && ['adjust', 'Adjust', Blend, tab('color')],
    media && ['crop', 'Crop', Crop, () => S().setCropMode(!S().cropMode)],
    has('video') && ['transform', 'Transform', Move, tab('video')],
    // a pre-comp's mask is on the Effects page
    media && k !== 'compound' && ['mask', 'Mask', BoxSelect, controls('mask')],
    !media && ['duplicate', 'Duplicate', Copy, edit.duplicate],
    ['more', 'More', MoreHorizontal, (e) => clipMenu(e, clip, {
      // these are buttons on the bar
      skip: ['split', 'delete', !media && 'duplicate', k === 'compound' && 'open'],
      first: [
        { label: multi ? '✓  Select more clips' : '    Select more clips', onClick: () => {
          useStudio.setState({ multiPick: !multi });
          if (!multi) S().notify('Tap other clips on the timeline to select them too');
        } },
        alignState.count > 0 && { label: '    Align', items: alignItems(alignState) },
        '-',
      ],
    })],
  ].filter(Boolean);

  return (
    <nav className="m-bar m-ctxbar" aria-label="Clip actions">
      <button type="button" className="m-bar-btn m-done" onClick={() => S().select([])}>
        <ChevronDown className="w-[18px] h-[18px]" /><span>{multi || count > 1 ? `Done (${count})` : 'Done'}</span>
      </button>
      <span className="m-bar-sep" />
      {items.map(([id, label, Icon, run]) => (
        <button key={id} type="button" className={`m-bar-btn ${id === 'delete' ? 'danger' : ''}`} data-action={id}
          aria-pressed={id === 'crop' ? cropMode : undefined} onClick={run}>
          <Icon className="w-[18px] h-[18px]" /><span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
