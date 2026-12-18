'use client';

/*
 * Align tools, shared by every place that offers them: the floating bar over the desktop viewer,
 * the header (tablets), the phone action bar and the Align panel. What the buttons do is in align.js.
 *
 * One clip lines up with the frame; several can line up with the frame or with each other, and
 * three or more can be spaced evenly.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import {
  Anchor, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalDistributeCenter,
  AlignStartHorizontal, AlignStartVertical, AlignVerticalDistributeCenter, ChevronDown, Crosshair, Minimize2,
} from 'lucide-react';
import { create } from 'zustand';
import { useStudio } from '../store';
import { VISUAL_KINDS } from '../model';
import { align, distribute } from '../align';
import { activeGuide } from '../socialGuide';
import { toggleAnchorTool } from '../advanced/AnchorAligner';
import { openMenu } from './ui';

export const ALIGNS = [
  ['left', 'Align left', AlignStartVertical],
  ['hcenter', 'Align centre (horizontal)', AlignCenterVertical],
  ['right', 'Align right', AlignEndVertical],
  ['top', 'Align top', AlignStartHorizontal],
  ['vcenter', 'Align middle (vertical)', AlignCenterHorizontal],
  ['bottom', 'Align bottom', AlignEndHorizontal],
];

// what several clips line up with; one choice for every align bar and panel
const useAlignTo = create(() => ({ to: 'frame' }));
const setTo = (to) => useAlignTo.setState({ to });

const TO_LABEL = { frame: 'to the frame', safe: 'to the safe area', selection: 'to each other' };
const TO_NAME = { frame: 'Frame', safe: 'Safe area', selection: 'Selection' };

/** How many selected clips can be aligned, and what they line up with. */
export function useAlign() {
  const count = useStudio((s) => {
    const kinds = new Map((s.doc?.clips || []).map((c) => [c.id, c.kind]));
    return s.selection.filter((id) => VISUAL_KINDS.includes(kinds.get(id))).length;
  });
  const guide = useStudio((s) => !!activeGuide(s.doc));
  const picked = useAlignTo((s) => s.to);
  // each choice while it means something: 'selection' needs several clips, 'safe' a social media guide
  const choices = ['frame', guide && 'safe', count > 1 && 'selection'].filter(Boolean);
  const target = choices.includes(picked) ? picked : 'frame';
  return { count, to: picked === 'safe' && !guide ? 'frame' : picked, setTo, target, choices };
}

const Sep = () => <span className="st-hsep" />;

function Tool({ icon: Icon, label, onClick }) {
  return <button type="button" className="st-htool" title={label} aria-label={label} onClick={onClick}><Icon className="w-4 h-4" /></button>;
}

/** The buttons in a row: six edges and centres, centre in frame, then spacing and the target when they apply. */
export function AlignButtons() {
  const { count, target, choices } = useAlign();
  const toLabel = TO_LABEL[target];
  const centreIn = target === 'safe' ? 'safe' : 'frame';
  return (
    <>
      {ALIGNS.map(([mode, label, icon], i) => (
        <span key={mode} className="contents">
          {i === 3 && <Sep />}
          <Tool icon={icon} label={`${label} ${toLabel}`} onClick={() => align(mode, target)} />
        </span>
      ))}
      <Sep />
      <Tool icon={Crosshair} label={centreIn === 'safe' ? 'Centre in the safe area' : 'Centre in frame'} onClick={() => align('center', centreIn)} />
      {count > 2 && (
        <>
          <Sep />
          <Tool icon={AlignHorizontalDistributeCenter} label="Distribute horizontally (equal gaps)" onClick={() => distribute('h')} />
          <Tool icon={AlignVerticalDistributeCenter} label="Distribute vertically (equal gaps)" onClick={() => distribute('v')} />
        </>
      )}
      {choices.length > 1 && (
        <>
          <Sep />
          <button type="button" className="st-htool !w-auto shrink-0 whitespace-nowrap px-2 text-[11px] font-semibold" title={`Aligning ${toLabel}. Click to change`} onClick={() => setTo(choices[(choices.indexOf(target) + 1) % choices.length])}>
            {TO_NAME[target]}
          </button>
        </>
      )}
    </>
  );
}

/** The same choices as a menu, for places with room for one button only. */
export function openAlignMenu(e, { count, target, choices }, extra = []) {
  const toLabel = TO_LABEL[target];
  const centreIn = target === 'safe' ? 'safe' : 'frame';
  const check = (on, label) => `${on ? '✓  ' : '    '}${label}`;
  openMenu(e, [
    ...ALIGNS.map(([mode, label]) => ({ label: `${label} ${toLabel}`, onClick: () => align(mode, target) })),
    { label: centreIn === 'safe' ? 'Centre in the safe area' : 'Centre in frame', onClick: () => align('center', centreIn) },
    ...(choices.length > 1 ? ['-', ...choices.map((c) => ({ label: check(target === c, `Align ${TO_LABEL[c]}`), onClick: () => setTo(c) }))] : []),
    ...(count > 2 ? ['-',
      { label: 'Distribute horizontally', onClick: () => distribute('h') },
      { label: 'Distribute vertically', onClick: () => distribute('v') },
    ] : []),
    ...extra,
  ]);
}

/** Header (tablets): one button that opens the menu, while visual clips are selected. */
export function AlignMenuButton() {
  const state = useAlign();
  if (!state.count) return null;
  return (
    <button type="button" className="st-htool st-align st-align-menu" title="Align" aria-label="Align" aria-haspopup="menu" onClick={(e) => openAlignMenu(e, state)}>
      <AlignCenterVertical className="w-4 h-4" />
    </button>
  );
}

// narrower viewers get the one-button version
const FULL_BAR = 400;

/**
 * Desktop, Basic editor: the bar floating at the foot of the viewer while visual clips are selected.
 * It folds to a single button that opens the menu, by choice (remembered) or when the viewer is narrow.
 * Advanced mode keeps its Align panel instead.
 */
export function AlignFloat() {
  const state = useAlign();
  const basic = useStudio((s) => s.prefs.editorMode !== 'advanced');
  const folded = useStudio((s) => !!s.prefs.alignFolded);
  const busy = useStudio((s) => s.playing || s.cropMode || !!s.canvasTool || !!s.viewTool);
  const show = basic && !busy && state.count > 0;
  const host = useRef(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return undefined;
    const read = () => setRoom(el.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fold = (v) => useStudio.getState().setPref('alignFolded', v);
  // three or more clips add the two spacing buttons
  const narrow = room < FULL_BAR + (state.count > 2 ? 60 : 0);
  const anchorOpen = useStudio((s) => !!s.anchorTool);
  const one = state.count === 1;
  return (
    <div ref={host} className="st-alignfloat">
      {show && (folded || narrow ? (
        <div className="st-alignfloat-bar" role="toolbar" aria-label="Align">
          <button type="button" className="st-htool st-menu-btn" title="Align" aria-label="Align" aria-haspopup="menu"
            onClick={(e) => openAlignMenu(e, state, [
              ...(one ? ['-', { label: 'Anchor point…', shortcut: 'Ctrl+Alt+A', onClick: toggleAnchorTool }] : []),
              ...(narrow ? [] : ['-', { label: 'Show the align bar', onClick: () => fold(false) }]),
            ])}>
            <AlignCenterVertical className="w-4 h-4" /><ChevronDown className="w-3 h-3 opacity-60" />
          </button>
        </div>
      ) : (
        <div className="st-alignfloat-bar" role="toolbar" aria-label="Align">
          <AlignButtons />
          <Sep />
          {one && (
            <button type="button" className="st-htool" aria-pressed={anchorOpen} title="Anchor point: the spot the clip turns and scales from (Ctrl+Alt+A)" aria-label="Anchor point" onClick={toggleAnchorTool}><Anchor className="w-4 h-4" /></button>
          )}
          <Tool icon={Minimize2} label="Fold the align bar to one button" onClick={() => fold(true)} />
        </div>
      ))}
    </div>
  );
}
