'use client';

import { boxAround } from '../../autoLayout';
import { shownName } from '../../spelling';
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightLeft, Check, ChevronLeft, ChevronRight, Diamond, Plus, Spline } from 'lucide-react';
import { useOpenStudio as useStudio } from '../../store';
import { MAIN_KINDS, clipEnd, formatTime, sourceTimeAt } from '../../model';
import { useT } from '../../i18n';
import * as ops from '../../ops';
import { edit, editTextOnCanvas, openEffectControls } from '../../actions';
import { PEAKS_PER_SECOND } from '../../media';
import { EFFECTS, TRANSITIONS, transitionWindow } from '../../engine/catalog';
import { openMenu } from '../ui';
import { compUses } from '@framity/shared/studio/comps';
import { limbOf } from '@framity/shared/studio/rig';
import { pickRig, rigMenu } from '../../drawing';
import { thumbAt, useDrawWindow, usePeaks, useThumbs } from '../timeline-media';
import { KeyMark, KeyRow, KEY_ROW_H, ValueLine, animatedKeys, lineChoices } from '../ClipKeys';
import { GFX_BY_TYPE } from '../../engine/gfx/effects';
import { copyEffects, hasEffectsClipboard, pasteEffects, removeAllEffects, setEffectOn } from '../effects/library';
import { KIND_COLORS, CLIP_HEAD_H, LABEL_COLORS, PHONE_TL, TINY_CLIP_W, clipDetail, setFade, fadeOf } from './shared';
// keeps unticked rows lined up with ticked ones
const NoIcon = (props) => <span {...props} />;

// Premiere / After Effects style Transform submenu; a tick marks the clip's current fit
function transformItems(clip) {
  const fittable = ['video', 'image', 'gif', 'lottie'].includes(clip.kind);
  const fit = clip.fit || 'contain';
  const t = (cmd) => () => edit.transform(cmd);
  const fitItem = (label, mode, cmd, shortcut) => ({ label, icon: fit === mode ? Check : NoIcon, onClick: t(cmd), shortcut });
  return [
    fittable && fitItem('Fit to frame', 'contain', 'fitFrame'),
    fittable && fitItem('Fill frame', 'cover', 'fillFrame'),
    fittable && fitItem('Fit to frame width', 'width', 'fitWidth'),
    fittable && fitItem('Fit to frame height', 'height', 'fitHeight'),
    fittable && fitItem('Stretch to frame', 'fill', 'stretch'),
    fittable && clip.mediaId && { label: 'Actual size (100%)', icon: NoIcon, onClick: t('actualSize') },
    fittable && '-',
    { label: 'Center', icon: NoIcon, onClick: t('center') },
    '-',
    { label: 'Flip horizontal', icon: clip.transform?.flipH ? Check : NoIcon, onClick: t('flipH') },
    { label: 'Flip vertical', icon: clip.transform?.flipV ? Check : NoIcon, onClick: t('flipV') },
    '-',
    { label: 'Rotate 90° clockwise', icon: NoIcon, onClick: t('rotateCW') },
    { label: 'Rotate 90° counter-clockwise', icon: NoIcon, onClick: t('rotateCCW') },
    { label: 'Rotate 180°', icon: NoIcon, onClick: t('rotate180') },
    '-',
    { label: 'Reset transform', icon: NoIcon, onClick: t('reset') },
  ];
}

/** "Show on clip": one property's value as a line over the clip (tracks 48px and taller). */
function showOnClipItems(clip) {
  const S = useStudio.getState;
  const cur = S().clipLine?.clipId === clip.id ? S().clipLine.prop : null;
  const media = S().doc.media.find((m) => m.id === clip.mediaId);
  const mark = (on) => (on ? '✓  ' : '    ');
  return [
    { label: `${mark(!cur)}None`, onClick: () => S().setClipLine(null) },
    ...lineChoices(clip, media).map((p) => ({ label: `${mark(cur === p.id)}${p.label}`, onClick: () => S().setClipLine({ clipId: clip.id, prop: p.id }) })),
  ];
}

/**
 * The clip's menu. Phones: `first` (entries on top) and `skip` (ids of what the bar has as buttons).
 * `keysOpen`: on a computer, whether the clip shows its keyframes now (undefined: it has none).
 */
export function clipMenu(e, clip, { first = [], skip = [], keysOpen } = {}) {
  const S = useStudio.getState;
  if (!S().selection.includes(clip.id)) S().select(ops.linkedOf(S().doc, clip.id));
  const sel = S().selection;
  const shown = (id) => !skip.includes(id);
  openMenu(e, [
    ...first,
    shown('split') && { label: 'Split at playhead', shortcut: 'S', onClick: edit.split },
    { label: 'Copy', shortcut: 'Ctrl+C', onClick: edit.copy },
    { label: 'Cut', shortcut: 'Ctrl+X', onClick: edit.cut },
    { label: 'Paste', shortcut: 'Ctrl+V', onClick: edit.paste, disabled: !S().clipboard },
    shown('duplicate') && { label: 'Duplicate', shortcut: 'Ctrl+D', onClick: edit.duplicate },
    '-',
    shown('delete') && { label: 'Delete', shortcut: 'Del', onClick: () => edit.delete(false) },
    { label: 'Ripple delete', shortcut: 'Shift+Del', onClick: () => edit.delete(true) },
    '-',
    sel.length > 1 && { label: 'Group', shortcut: 'Ctrl+G', onClick: edit.group },
    clip.groupId && { label: 'Ungroup', shortcut: 'Ctrl+Shift+G', onClick: edit.ungroup },
    { label: 'Pre-compose…', shortcut: 'Ctrl+Shift+C', onClick: edit.precompose },
    clip.kind !== 'audio' && { label: sel.length > 1 ? 'Put in a box (auto layout)' : 'Put in a box that fits', onClick: () => boxAround(S().selection) },
    sel.length <= 1 && ['video', 'image', 'gif', 'audio', 'placeholder'].includes(clip.kind) && { label: 'Replace media…', shortcut: 'Alt+drag', onClick: () => edit.replaceMediaPick(clip.id) },
    clip.kind === 'compound' && shown('open') && { label: 'Open pre-comp', shortcut: 'Double-click', onClick: () => edit.openCompound(clip.id) },
    S().selection.length > 1 && clip.kind !== 'audio' && { label: 'Rig limb…', onClick: pickRig },
    ...(limbOf(S().doc, clip.id) ? [{ label: 'Limb', items: rigMenu(clip.id) }] : []),
    clip.kind === 'compound' && { label: 'Make independent (a separate copy)', disabled: compUses(S().doc, clip.compId) < 2, onClick: () => edit.duplicateComp(clip.compId, clip.id) },
    clip.kind === 'compound' && { label: 'Show in Media', onClick: () => S().showPanel('project') },
    clip.kind === 'compound' && { label: 'Break apart pre-comp', onClick: edit.breakCompound },
    { label: clip.kind === 'compound' ? 'Rename pre-comp…' : 'Rename…', onClick: () => edit.renameClip(clip.id) },
    clip.hidden && { label: 'Show layer (hidden in Advanced mode)', onClick: () => edit.updateClip(clip.id, (c) => (c.hidden = false)) },
    clip.kind === 'video' && !clip.audioDetached && { label: 'Detach audio', onClick: edit.detachAudio },
    clip.kind === 'video' && { label: 'Freeze frame at playhead', onClick: edit.freezeFrame },
    ['video', 'audio'].includes(clip.kind) && { label: clip.reverse ? 'Play forward' : 'Reverse', onClick: () => edit.updateClip(clip.id, (c) => (c.reverse = !c.reverse)) },
    '-',
    clip.kind !== 'audio' && { label: 'Transform', items: transformItems(clip) },
    { label: 'Label colour', swatches: LABEL_COLORS, value: clip.label ?? null, onPick: (c) => edit.setLabel(c) },
    '-',
    clip.kind !== 'audio' && { label: 'Add default transition (T)', onClick: edit.defaultTransition },
    (clip.transitionIn || clip.transitionOut) && { label: 'Remove transitions', onClick: () => edit.updateClip(clip.id, (c) => ((c.transitionIn = null), (c.transitionOut = null))) },
    (fadeOf(clip, 'in') || fadeOf(clip, 'out')) && { label: 'Remove fades', onClick: () => edit.updateClip(clip.id, (c) => (setFade(c, 'in', 0), setFade(c, 'out', 0))) },
    '-',
    keysOpen !== undefined && { label: keysOpen ? 'Hide keyframes' : 'Show keyframes', onClick: () => S().setKfOpen(clip.id, !keysOpen) },
    keysOpen !== undefined && { label: 'Open curves', onClick: () => S().openCurves(clip.id) },
    { label: 'Copy keyframes', onClick: edit.copyKeyframes, disabled: !Object.keys(clip.keyframes || {}).length },
    { label: 'Paste keyframes', onClick: edit.pasteKeyframes, disabled: !S().keyframeClipboard },
    { label: 'Show on clip', items: showOnClipItems(clip) },
    { label: 'Copy colour', onClick: edit.copyColor },
    { label: 'Paste colour', onClick: edit.pasteColor, disabled: !S().colorClipboard },
    // on a computer these are on the clip's fx badge
    PHONE_TL && { label: 'Copy effects', disabled: !clip.effects?.length && !clip.gfx?.length, onClick: () => copyEffects(clip) },
    PHONE_TL && { label: 'Paste effects', disabled: !hasEffectsClipboard(), onClick: () => pasteEffects(clip.id) },
  ]);
}

export const ClipView = memo(function ClipView({ clip, media, zoom, selected, locked, onPointerDown, height, collapsed }) {
  const left = clip.start * zoom;
  const w = Math.max(2, clip.duration * zoom);
  const labelColor = clip.label || media?.label || null;
  const color = labelColor || KIND_COLORS[clip.kind] || '#444';
  const fin = fadeOf(clip, 'in') * zoom;
  const fout = fadeOf(clip, 'out') * zoom;
  const label =
    clip.kind === 'text' ? clip.text.content.split('\n')[0]
    : clip.kind === 'sticker' ? `${clip.sticker?.value || ''}`
    : clip.kind === 'shape' ? (clip.name || `Shape: ${clip.shape?.type}`)
    : clip.kind === 'motion' ? (clip.motion?.type === 'region' ? `Region: ${(clip.motion.highlights || []).map((h) => h.label || h.name).filter(Boolean).join(', ') || 'map'}` : clip.motion?.type === 'map' ? `Map: ${(clip.motion.stops || []).map((s) => s.name).filter(Boolean).join(' → ') || 'route'}` : clip.name || 'Motion graphic')
    : clip.kind === 'adjustment' ? 'Adjustment layer'
    : clip.kind === 'overlay' ? `Overlay: ${clip.overlay}`
    : clip.name || media?.name || clip.kind;
  // the light copy of this clip's video being made: 0..1 or 'wait'
  const optimizing = useStudio((s) => (clip.kind === 'video' ? s.optimize[clip.mediaId] : undefined));
  const badges = [];
  if (optimizing !== undefined) badges.push(optimizing === 'wait' ? 'waiting to optimize' : `optimizing ${Math.round(optimizing * 100)}%`);
  if (clip.speed !== 1 && !clip.freeze) badges.push(`${Math.round(clip.speed * 100) / 100}x`);
  if (clip.ramp) badges.push('ramp');
  if (!clip.freeze && clip.interp === 'flow') badges.push('flow');
  else if (!clip.freeze && clip.interp === 'blend') badges.push('blend');
  if (clip.reverse) badges.push('◀');
  if (clip.freeze) badges.push('❄');
  if (clip.color?.filter || clip.color?.lutId) badges.push('🎨');
  if (clip.groupId) badges.push('⛓');
  // the preview plays a light copy of this clip
  if (media?.type === 'video' && media.proxy === 'ready' && optimizing === undefined) badges.push('⚡');
  if (clip.cutout) badges.push('AI');
  // what there is room for (shared.js clipDetail): small rows are one solid bar with the name
  const H = height - 2; // 2px between rows: 1px above the clip and the row line
  const detail = clipDetail(height, collapsed);
  const small = detail === 'small';
  const tiny = !PHONE_TL && w < TINY_CLIP_W;
  const hasWave = clip.kind === 'audio' || (clip.kind === 'video' && media?.hasAudio && !clip.audioDetached);
  // phones: no name bar, the name lies over the clip
  const headH = PHONE_TL ? 0 : CLIP_HEAD_H;
  const bodyH = small ? 0 : Math.max(0, H - headH);
  // the picture and the sound together need a tall row
  const both = PHONE_TL ? bodyH >= 40 : detail === 'large';
  // small audio clips keep their wave, behind the name
  const waveH = clip.kind === 'audio' ? (small ? H : bodyH) : hasWave && both ? Math.max(12, Math.round(bodyH * 0.36)) : 0;
  const picH = clip.kind === 'audio' || tiny ? 0 : bodyH - waveH;
  // keyframes: a diamond row along the bottom (the selected clip, or every clip), else a tiny ◆ by the name
  const kfShow = useStudio((s) => s.prefs.kfShow || 'selected');
  const keyed = animatedKeys(clip).length > 0;
  // "Show keyframes" on the clip overrides the timeline-wide setting for this clip
  const kfOpen = useStudio((s) => s.kfOpen[clip.id]);
  const rowWanted = kfOpen ?? (kfShow === 'all' || (kfShow === 'selected' && selected));
  // on a small row the diamonds take the name's place, so only when asked for on this clip
  const keyRow = keyed && (small ? !PHONE_TL && !!kfOpen && H >= KEY_ROW_H : bodyH >= KEY_ROW_H && rowWanted);
  // shown under the pointer or on the selected clip; small rows have them in the clip's menu
  const keyBtns = !PHONE_TL && keyed && !small && w >= 44; // too small for a finger: phones have them by the preview
  const hasFx = clip.effects?.length > 0 || clip.gfx?.length > 0;
  const fxOn = hasFx && !clip.fxOff && [...(clip.effects || []), ...(clip.gfx || [])].some((x) => x.enabled !== false);
  const lineProp = useStudio((s) => (s.clipLine?.clipId === clip.id ? s.clipLine.prop : null));
  return (
    <div
      className={`st-clip kind-${clip.kind} ${selected ? 'selected' : ''} ${small ? 'small' : ''} ${tiny ? 'tiny' : ''}`}
      data-clip-id={clip.id}
      style={{
        left, width: w,
        background: clip.kind === 'placeholder' ? 'repeating-linear-gradient(45deg,#3f3f46 0 8px,#52525b 8px 16px)' : undefined,
        '--clip-c': color,
        cursor: locked ? 'not-allowed' : undefined,
        // switched off in Advanced mode (eye), e.g. a track matte's source
        opacity: clip.hidden ? 0.5 : undefined,
      }}
      onPointerDown={(e) => onPointerDown(e, clip, 'move')}
      onContextMenu={(e) => clipMenu(e, clip, { keysOpen: keyed && !PHONE_TL ? !!keyRow : undefined })}
      onDoubleClick={() => (clip.kind === 'compound' ? edit.openCompound(clip.id) : clip.kind === 'text' ? editTextOnCanvas(clip.id) : undefined)}
      title={[label, formatTime(clip.duration), ...badges].join(' · ')}
    >
      <div className="clip-head">
        {PHONE_TL && selected && <span className="clip-len">{clip.duration.toFixed(1)}s</span>}
        {keyed && !keyRow && <KeyMark />}
        {hasFx && (small ? <span className="st-fxdot" data-on={fxOn || undefined} aria-hidden="true" /> : <FxBadge clip={clip} />)}
        <span className="label">
          {label}
          {!small && badges.length > 0 && <span className="ml-1.5 opacity-75 font-normal">{badges.join(' · ')}</span>}
        </span>
        {keyBtns && (
          // Resolve: a keyframe toggle and a curve toggle on the clip
          <span className="clip-kbtns" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
            <button type="button" className="clip-kbtn" aria-pressed={keyRow} title={keyRow ? 'Hide keyframes' : 'Show keyframes'} aria-label={keyRow ? 'Hide keyframes' : 'Show keyframes'}
              onClick={(e) => { e.stopPropagation(); useStudio.getState().setKfOpen(clip.id, !keyRow); }}>
              <Diamond className="w-2.5 h-2.5" />
            </button>
            <button type="button" className="clip-kbtn" title="Curves: shape the motion" aria-label="Open curves"
              onClick={(e) => { e.stopPropagation(); useStudio.getState().openCurves(clip.id); }}>
              <Spline className="w-2.5 h-2.5" />
            </button>
          </span>
        )}
      </div>
      {clip.kind === 'video' && media && picH >= 6 && <Filmstrip clip={clip} media={media} zoom={zoom} left={left} width={w} height={picH} top={headH} />}
      {(clip.kind === 'image' || clip.kind === 'gif') && media?.thumb && !small && !tiny && (
        <div className="absolute left-0 right-0 bottom-0" style={{ top: headH, backgroundImage: `url(${media.thumb})`, backgroundSize: 'auto 100%', backgroundRepeat: 'repeat-x' }} />
      )}
      {optimizing !== undefined && <span className="st-clip-opt" aria-hidden><span style={{ width: `${optimizing === 'wait' ? 0 : optimizing * 100}%` }} /></span>}
      {hasWave && waveH >= 6 && (
        <div className="clip-wave" style={{ height: waveH }}>
          <Waveform clip={clip} zoom={zoom} left={left} width={w} height={waveH} />
        </div>
      )}
      {(fin > 0 || fout > 0) && (
        // the opacity / volume ramp, like Resolve's fade curves
        <svg className="absolute inset-0 pointer-events-none z-[2]" width={w} height={H} preserveAspectRatio="none">
          {fin > 0 && <path d={`M0 ${H} L${fin} 0 L0 0 Z`} fill="rgba(0,0,0,0.38)" />}
          {fin > 0 && <line x1="0" y1={H} x2={fin} y2="0" stroke="rgba(255,255,255,0.8)" strokeWidth="1.2" />}
          {fout > 0 && <path d={`M${w} ${H} L${w - fout} 0 L${w} 0 Z`} fill="rgba(0,0,0,0.38)" />}
          {fout > 0 && <line x1={w} y1={H} x2={w - fout} y2="0" stroke="rgba(255,255,255,0.8)" strokeWidth="1.2" />}
        </svg>
      )}
      {!locked && !small && clip.kind !== 'adjustment' && (PHONE_TL ? selected && w > 90 && height >= 44 : w > 30) && (
        <>
          <div className="fade-h" title="Drag to fade in" style={{ left: Math.min(w - 10, Math.max(2, fin - 4)) }} onPointerDown={(e) => onPointerDown(e, clip, 'fade-in')} />
          <div className="fade-h" title="Drag to fade out" style={{ left: Math.max(2, Math.min(w - 10, w - fout - 4)) }} onPointerDown={(e) => onPointerDown(e, clip, 'fade-out')} />
        </>
      )}
      {lineProp && height >= 48 && !small && (
        <ValueLine clip={clip} prop={lineProp} zoom={zoom} width={w} top={headH} height={bodyH - (keyRow ? KEY_ROW_H : 0)} locked={locked} />
      )}
      {keyRow && <KeyRow clip={clip} zoom={zoom} width={w} left={left} locked={locked} onEdge={locked ? null : (e, mode) => onPointerDown(e, clip, mode)} />}
      {/* phones: TrimHandles, drawn outside the clip */}
      {!locked && !PHONE_TL && (
        <>
          <div className="trim l" style={{ left: 0 }} onPointerDown={(e) => onPointerDown(e, clip, 'trim-start')} />
          <div className="trim r" style={{ right: 0 }} onPointerDown={(e) => onPointerDown(e, clip, 'trim-end')} />
        </>
      )}
    </div>
  );
});

/**
 * Phones: the selected clip's frame with a thick handle on each end, outside the clip so a short one
 * can still be grabbed. The touch area reaches further out than the handle.
 */
export function TrimHandles({ clip, zoom, onPointerDown }) {
  const left = clip.start * zoom;
  const w = Math.max(2, clip.duration * zoom);
  return (
    <div className="m-trim" style={{ left, width: w }}>
      <span className="m-trim-h l" role="button" aria-label="Drag to change the start" data-no-longpress onPointerDown={(e) => onPointerDown(e, clip, 'trim-start')}><ChevronLeft className="w-3.5 h-3.5" strokeWidth={3} /></span>
      <span className="m-trim-h r" role="button" aria-label="Drag to change the end" data-no-longpress onPointerDown={(e) => onPointerDown(e, clip, 'trim-end')}><ChevronRight className="w-3.5 h-3.5" strokeWidth={3} /></span>
    </div>
  );
}

/**
 * Transitions as blocks on the timeline: on a cut, or at a clip's own start / end.
 * Stretch them as in Premiere: drag either edge (the other one stays put, so the transition can sit
 * before, on or after the cut), drag the middle to slide it across the cut, double-click to centre it.
 */
export function TransitionBlocks({ clips, zoom, selection, locked, small }) {
  const S = useStudio.getState;
  const [live, setLive] = useState(null); // { id, d } while stretching: shows the length
  // adjustment layers sit on the same tracks as media but never take part in transitions
  const sorted = clips.filter((c) => c.kind !== 'adjustment').sort((a, b) => a.start - b.start);
  const blocks = [];
  sorted.forEach((c, i) => {
    const prev = sorted[i - 1];
    const next = sorted[i + 1];
    const cutBefore = prev && Math.abs(clipEnd(prev) - c.start) < 0.05;
    if (c.transitionIn?.type) {
      const d = c.transitionIn.duration;
      const win = transitionWindow(c.start, c.transitionIn);
      blocks.push({ clip: c, prev: cutBefore ? prev : null, side: 'in', kind: cutBefore ? 'cut' : 'solo', from: cutBefore ? win.from : c.start, d, at: win.at, type: c.transitionIn.type });
    }
    const cutAfter = next && Math.abs(next.start - clipEnd(c)) < 0.05 && next.transitionIn?.type;
    if (c.transitionOut?.type && !cutAfter) blocks.push({ clip: c, side: 'out', kind: 'solo', from: clipEnd(c) - c.transitionOut.duration, d: c.transitionOut.duration, type: c.transitionOut.type });
  });
  const key = (b) => (b.side === 'in' ? 'transitionIn' : 'transitionOut');
  const round = (v) => Math.round(v * 100) / 100;
  const timeAt = (e, ev) => {
    const r = e.target.closest('[data-track-id]').querySelector('.relative').getBoundingClientRect();
    return (ev.clientX - r.left) / S().zoom;
  };
  // the fps grid, so stretched edges land on frames
  const snap = (t) => {
    const fps = S().doc.settings.fps || 30;
    return Math.round(t * fps) / fps;
  };
  const write = (b, changes) => S().mutate((doc) => {
    const c = doc.clips.find((x) => x.id === b.clip.id);
    if (c?.[key(b)]) c[key(b)] = { ...c[key(b)], ...changes };
  });
  const track = (e, b, onMove) => {
    e.stopPropagation();
    e.preventDefault();
    if (locked) return;
    S().select([b.clip.id]);
    let started = false;
    const x0 = e.clientX;
    const move = (ev) => {
      if (!started) {
        if (Math.abs(ev.clientX - x0) < 3) return;
        S().checkpoint();
        started = true;
      }
      onMove(snap(timeAt(e, ev)));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setLive(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const cut = (b) => b.clip.start;
  // how far a cut transition may reach into each clip
  const reach = (b) => ({ before: b.prev ? b.prev.duration : 0, after: b.clip.duration });
  const resize = (e, b, edge) =>
    track(e, b, (t) => {
      let d;
      let at = b.at;
      if (b.kind === 'cut') {
        const { before, after } = reach(b);
        const lo = b.from, hi = b.from + b.d;
        // the dragged edge moves, the other stays
        let from = edge === 'l' ? Math.min(t, hi - 0.1) : lo;
        let to = edge === 'r' ? Math.max(t, lo + 0.1) : hi;
        from = Math.max(from, cut(b) - before);
        to = Math.min(to, cut(b) + after);
        // a cut transition always touches the cut
        from = Math.min(from, cut(b));
        to = Math.max(to, cut(b));
        d = Math.max(0.1, to - from);
        at = d ? Math.max(0, Math.min(1, (cut(b) - from) / d)) : 0.5;
        write(b, { duration: round(d), at: Math.round(at * 1000) / 1000 });
      } else {
        d = b.side === 'in' ? t - b.clip.start : clipEnd(b.clip) - t;
        d = Math.max(0.1, Math.min(b.clip.duration * 0.5, d));
        write(b, { duration: round(d) });
      }
      setLive({ id: `${b.clip.id}:${b.side}`, d: round(d), at });
    });
  // drag the middle of a cut transition: slide it across the cut, same length
  const slide = (e, b) => {
    if (b.kind !== 'cut') {
      e.stopPropagation();
      S().select([b.clip.id]);
      return;
    }
    const grab = timeAt(e, e) - b.from;
    track(e, b, (t) => {
      const { before, after } = reach(b);
      let from = t - grab;
      from = Math.max(cut(b) - b.d, Math.min(cut(b), from));
      from = Math.max(from, cut(b) - before);
      if (from + b.d > cut(b) + after) from = cut(b) + after - b.d;
      const at = Math.max(0, Math.min(1, (cut(b) - from) / b.d));
      write(b, { at: Math.round(at * 1000) / 1000 });
      setLive({ id: `${b.clip.id}:${b.side}`, d: b.d, at });
    });
  };
  const ALIGN_NAMES = [[0, 'Start at cut'], [0.5, 'Centre at cut'], [1, 'End at cut']];
  const menu = (e, b) =>
    openMenu(e, [
      // just the current transition's pack: the inspector and the Transitions panel list all of them
      ...TRANSITIONS.filter((x) => x.cat === (TRANSITIONS.find((y) => y.id === b.type)?.cat || 'basic')).map((x) => ({ label: `${x.id === b.type ? '✓  ' : '    '}${x.name}`, onClick: () => edit.updateClip(b.clip.id, (c) => (c[key(b)] = { ...c[key(b)], type: x.id })) })),
      '-',
      ...(b.kind === 'cut' ? [
        ...ALIGN_NAMES.map(([at, label]) => ({ label: `${Math.abs(b.at - at) < 0.01 ? '✓  ' : '    '}${label}`, onClick: () => edit.updateClip(b.clip.id, (c) => (c[key(b)] = { ...c[key(b)], at })) })),
        '-',
      ] : []),
      ...[0.25, 0.5, 1, 1.5, 2].map((d) => ({ label: `${Math.abs(b.d - d) < 0.01 ? '✓  ' : '    '}Length ${d}s`, onClick: () => edit.updateClip(b.clip.id, (c) => (c[key(b)] = { ...c[key(b)], duration: Math.min(d, b.kind === 'cut' ? Math.min(c.duration, b.prev?.duration ?? c.duration) : c.duration / 2) })) })),
      '-',
      { label: 'Use as default transition', onClick: () => S().setPref('defaultTransition', { type: b.type, duration: b.d }) },
      { label: 'Remove transition', onClick: () => edit.updateClip(b.clip.id, (c) => (c[key(b)] = null)) },
    ]);
  // phones: a cut has its own button (CutButtons)
  return blocks.filter((b) => !PHONE_TL || b.kind !== 'cut').map((b) => {
    const name = TRANSITIONS.find((x) => x.id === b.type)?.name || b.type;
    const w = Math.max(14, b.d * zoom);
    const on = selection.includes(b.clip.id);
    const id = `${b.clip.id}:${b.side}`;
    const now = live?.id === id ? live : null;
    const alignName = b.kind === 'cut' ? (b.at < 0.02 ? 'starts at the cut' : b.at > 0.98 ? 'ends at the cut' : Math.abs(b.at - 0.5) < 0.02 ? 'centred on the cut' : `${Math.round(b.at * 100)}% before the cut`) : '';
    return (
      <div
        key={id}
        className={`st-trans ${on ? 'on' : ''} ${b.kind} ${now ? 'live' : ''} ${small ? 'small' : ''}`}
        style={{ left: b.from * zoom + (b.kind === 'cut' ? 0 : b.side === 'in' ? 1 : -1), width: w }}
        title={`${name} · ${b.d.toFixed(2)}s${alignName ? ` · ${alignName}` : ''}\nDrag an edge to stretch it${b.kind === 'cut' ? ', drag the middle to slide it across the cut, double-click to centre it' : ''}. Right-click for options.`}
        onPointerDown={(e) => slide(e, b)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (b.kind === 'cut' && !locked) edit.updateClip(b.clip.id, (c) => (c[key(b)] = { ...c[key(b)], at: 0.5 }));
        }}
        onContextMenu={(e) => menu(e, b)}
      >
        <span className="st-trans-edge l" onPointerDown={(e) => resize(e, b, 'l')} />
        {b.kind === 'cut' && <span className="st-trans-cut" style={{ left: `${b.at * 100}%` }} />}
        {now ? (
          <span className="st-trans-live">{now.d.toFixed(2)}s</span>
        ) : w > 54 ? (
          <span className="truncate px-1">{name}{w > 110 ? ` · ${b.d.toFixed(1)}s` : ''}</span>
        ) : (
          <ArrowRightLeft className="w-3 h-3 shrink-0" />
        )}
        <span className="st-trans-edge r" onPointerDown={(e) => resize(e, b, 'r')} />
      </div>
    );
  });
}

const CUT_GAP = 44; // px between two buttons, so a finger hits the right one

/**
 * Phones: a button on the cut between two touching clips: + adds a transition there; with one on the
 * cut it shows the transition's icon and opens it. Cuts next to the selected clip have its trim handles
 * instead, and where cuts are too close together only those with room get a button.
 */
export function CutButtons({ clips, zoom, selection }) {
  const t = useT();
  const cutId = useStudio((s) => s.cutPick);
  const picture = (c) => MAIN_KINDS.includes(c.kind) || c.kind === 'overlay';
  const sorted = clips.filter((c) => c.kind !== 'adjustment').sort((a, b) => a.start - b.start);
  const cuts = sorted.filter((c, i) => {
    const prev = sorted[i - 1];
    if (!prev || Math.abs(clipEnd(prev) - c.start) >= 0.05) return false;
    if (selection.includes(c.id) || selection.includes(prev.id)) return false;
    return c.transitionIn?.type || (picture(c) && picture(prev));
  });
  // cuts that have a transition get their button first
  const shown = [];
  for (const c of [...cuts].sort((a, b) => !!b.transitionIn?.type - !!a.transitionIn?.type)) {
    if (shown.every((x) => Math.abs(x.start - c.start) * zoom >= CUT_GAP)) shown.push(c);
  }
  const open = (c) => {
    const s = useStudio.getState();
    s.setPlaying(false);
    s.select([]);
    s.setTime(c.start);
    s.setCutPick(c.id);
    window.dispatchEvent(new CustomEvent('studio:phone-tool', { detail: 'transitions' }));
  };
  return shown.map((c) => {
    const has = c.transitionIn?.type;
    const label = has ? `${t('Transition')}: ${TRANSITIONS.find((x) => x.id === has)?.name || has}` : t('Add transition');
    return (
      <button key={c.id} type="button" className="m-cut" data-on={has ? true : undefined} aria-pressed={cutId === c.id} aria-label={label} data-no-longpress
        style={{ left: c.start * zoom }} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); open(c); }}>
        {has ? <ArrowRightLeft className="w-3 h-3" strokeWidth={2.5} /> : <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />}
      </button>
    );
  });
}

/**
 * The fx badge on a clip with effects: purple while any is on, grey when all are off. Click: Effect
 * Controls on its effects; right-click: switch them on / off, copy, paste, remove all.
 */
function FxBadge({ clip }) {
  const list = [...(clip.effects || []).map((e) => ['fx', e]), ...(clip.gfx || []).map((e) => ['gfx', e])];
  const on = !clip.fxOff && list.some(([, e]) => e.enabled !== false);
  const nameOf = (kind, e) => (kind === 'gfx' ? shownName(GFX_BY_TYPE[e.type]?.name) : EFFECTS.find((x) => x.type === e.type)?.name) || e.type;
  const first = list[0];
  const menu = (e) => openMenu(e, [
    ...list.map(([kind, fx]) => ({ label: `${fx.enabled !== false ? '✓  ' : '    '}${nameOf(kind, fx)}`, onClick: () => setEffectOn(clip.id, kind, fx.id, fx.enabled === false) })),
    '-',
    { label: 'Open in Effect Controls', onClick: () => openEffectControls(clip.id, first && `${first[0]}:${first[1].id}`) },
    { label: 'Copy effects', onClick: () => copyEffects(clip) },
    { label: 'Paste effects', disabled: !hasEffectsClipboard(), onClick: () => pasteEffects(clip.id) },
    { label: 'Remove all effects', danger: true, onClick: () => removeAllEffects(clip.id) },
  ]);
  return (
    <button type="button" className="st-fxbadge" data-on={on || undefined} title={`${list.length} effect${list.length > 1 ? 's' : ''}${on ? '' : ' (off)'}: click to edit, right-click for more`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        openEffectControls(clip.id, first && `${first[0]}:${first[1].id}`);
      }}
      onContextMenu={(e) => {
        e.stopPropagation();
        menu(e);
      }}>fx</button>
  );
}

function Filmstrip({ clip, media, zoom, left, width, height, top = 0 }) {
  const ref = useRef(null);
  const strip = useThumbs(media);
  const count = strip?.frames.length || 0;
  const win = useDrawWindow(left, width);
  const [winStart, winEnd] = win || [];
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c || !win || !strip?.frames.length) return;
    const [x0, x1] = win;
    c.width = x1 - x0;
    c.height = height;
    const ctx = c.getContext('2d');
    const tileW = Math.max(16, (strip.frames[0].width / strip.frames[0].height) * height);
    // tiles stay anchored to the clip, so scrolling never shifts them
    for (let x = Math.floor(x0 / tileW) * tileW; x < x1; x += tileW) {
      const local = (x + tileW / 2) / zoom;
      const img = thumbAt(strip, sourceTimeAt(clip, Math.min(local, clip.duration)));
      if (!img) continue;
      // crop each frame to cover its tile so frames never stretch
      const iw = img.width, ih = img.height;
      const k = Math.max(tileW / iw, height / ih);
      const sw = tileW / k, sh = height / k;
      ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x - x0, 0, tileW, height);
      // a hairline between frames, like Resolve's filmstrip
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(Math.round(x - x0), 0, 1, height);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only what the drawing reads: `clip` changes on every drag step
  }, [strip, count, winStart, winEnd, height, zoom, clip.in, clip.speed, clip.reverse, clip.freeze, clip.ramp, clip.keyframes?.remap, clip.duration]);
  if (!win) return null;
  return <canvas ref={ref} className="absolute pointer-events-none" style={{ top, left: win[0], width: win[1] - win[0], height }} />;
}

function Waveform({ clip, zoom, left, width, height }) {
  const ref = useRef(null);
  const peaks = usePeaks(clip.mediaId);
  const win = useDrawWindow(left, width);
  const [winStart, winEnd] = win || [];
  // scaled to the media's loudest peak, so the waveform fills the clip's height (once per media)
  const gain = useMemo(() => {
    let top = 0;
    for (let i = 0; i < (peaks?.length || 0); i++) if (peaks[i] > top) top = peaks[i];
    return top > 0.02 ? 1 / top : 1;
  }, [peaks]);
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c || !win || !peaks?.length) return;
    const [x0, x1] = win;
    c.width = x1 - x0;
    c.height = height;
    const ctx = c.getContext('2d');
    ctx.fillStyle = getComputedStyle(c).getPropertyValue('--label-audio').trim() || '#4f9c6b';
    const vol = Math.min(2, clip.audio?.volume ?? 1);
    for (let x = x0; x < x1; x++) {
      const a = sourceTimeAt(clip, x / zoom);
      const b = sourceTimeAt(clip, (x + 1) / zoom);
      let i0 = Math.floor(Math.min(a, b) * PEAKS_PER_SECOND);
      const i1 = Math.max(i0 + 1, Math.ceil(Math.max(a, b) * PEAKS_PER_SECOND));
      let m = 0;
      for (; i0 < i1 && i0 < peaks.length; i0++) m = Math.max(m, peaks[i0]);
      // centred around a midline, as editors draw audio
      const hh = Math.max(1, Math.min(1, m * gain * vol) * (height - 2));
      ctx.fillRect(x - x0, Math.round((height - hh) / 2), 1, hh);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only what the drawing reads: `clip` changes on every drag step
  }, [peaks, gain, winStart, winEnd, height, zoom, clip.in, clip.speed, clip.reverse, clip.freeze, clip.ramp, clip.keyframes?.remap, clip.duration, clip.audio?.volume, clip.kind]);
  if (!win) return null;
  return <canvas ref={ref} className="absolute bottom-0 pointer-events-none" style={{ left: win[0], width: win[1] - win[0], height }} />;
}


