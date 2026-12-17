'use client';

import { useLayoutEffect, useRef } from 'react';
import {
  Anchor, ArrowLeftRight, ArrowRightLeft, ChevronDown, ChevronsDownUp, Info, PenTool, Shapes, Film, Flag, Magnet, Maximize2, Minus, Plus, Scissors, Snowflake, Trash2, Brackets, Diamond,
} from 'lucide-react';
import { useStudio, ZOOM_MAX, ZOOM_MIN } from '../../store';
import * as ops from '../../ops';
import { addClip, edit, KEYFRAME_VIEWS } from '../../actions';
import { SHAPES } from '../../engine/catalog';
import { useT } from '../../i18n';
import { Btn, openMenu } from '../ui';
import { drawShape } from '../../engine/draw';
export function TimelineToolbar({ fit }) {
  const t = useT();
  const zoom = useStudio((s) => s.zoom);
  const prefs = useStudio((s) => s.prefs);
  const magnetic = useStudio((s) => s.doc.settings.magnetic);
  const canUndo = useStudio((s) => s.past.length > 0);
  const canRedo = useStudio((s) => s.future.length > 0);
  const hasSel = useStudio((s) => s.selection.length > 0);
  const S = useStudio.getState;
  const logZoom = Math.log(zoom);
  return (
    <div className="st-tbar">
      {/* edit tools */}
      <div className="st-tgroup" role="group" aria-label="Edit">
        <button type="button" className="st-ttool" title={`${t('Split')} (S)`} aria-label={t('Split')} onClick={edit.split}><Scissors className="w-3.5 h-3.5" /></button>
        <button type="button" className="st-ttool danger" title={`${t('Delete')} (Del)`} aria-label={t('Delete')} onClick={() => edit.delete()} disabled={!hasSel}><Trash2 className="w-3.5 h-3.5" /></button>
        <button type="button" className="st-ttool" title={t('Freeze frame')} aria-label={t('Freeze frame')} onClick={edit.freezeFrame}><Snowflake className="w-3.5 h-3.5" /></button>
        <button type="button" className="st-ttool" title={`${t('Add marker')} (M)`} aria-label={t('Add marker')} onClick={() => edit.addMarker()}><Flag className="w-3.5 h-3.5" /></button>
      </div>

      {/* In / Out points */}
      <InOutTools />

      {/* editing modes: on = tinted with the accent */}
      <div className="st-tgroup" role="group" aria-label="Editing modes">
        <button type="button" className="st-tmode" aria-label={t('Snapping')} aria-pressed={!!prefs.snapping} title={`${t('Snapping')} (N)`} onClick={() => S().setPref('snapping', !prefs.snapping)}>
          <Magnet className="w-3.5 h-3.5" />
        </button>
        <button type="button" className="st-tmode" aria-label={t('Ripple')} aria-pressed={!!prefs.ripple} title={`${t('Ripple')} (R): trims and deletes close the gap`} onClick={() => S().setPref('ripple', !prefs.ripple)}>
          <ArrowLeftRight className="w-3.5 h-3.5" />
        </button>
        <button type="button" className="st-tmode" aria-label="Magnetic main track" aria-pressed={!!magnetic} title={`${t('Magnetic main track')}: clips on the main track stay packed together`} onClick={() => S().commit((d) => {
          d.settings.magnetic = !d.settings.magnetic;
          if (d.settings.magnetic) d.tracks.filter((x) => x.main).forEach((x) => ops.settleClips(d, d.clips.filter((c) => c.trackId === x.id).map((c) => c.id)));
        })}>
          <Anchor className="w-3.5 h-3.5" />
        </button>
        <button type="button" className="st-tmode" aria-label="Frame snap" aria-pressed={!!prefs.ctiSnap} title="CTI snap to frames: the playhead lands exactly on a frame when you click, scrub, seek or pause" onClick={() => S().setPref('ctiSnap', !prefs.ctiSnap)}>
          <Film className="w-3.5 h-3.5" />
        </button>
        <KeyframeViewButton />
      </div>

      {/* add things */}
      <div className="st-tgroup" role="group" aria-label="Add">
        <AddTrackButton toolbar />
        <ShapeButton />
        <button type="button" className="st-ttool" aria-label="Transition" title="Apply the default transition to the selected clips, or the edge nearest the playhead (T)" onClick={edit.defaultTransition}>
          <ArrowRightLeft className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1" />

      <TrackSizeControl />

      {/* zoom */}
      <div className="st-tgroup" role="group" aria-label="Zoom">
        <button type="button" className="st-ttool" title="Zoom out (-)" aria-label="Zoom out" onClick={() => S().setZoom(zoom / 1.25)}><Minus className="w-3.5 h-3.5" /></button>
        <div className="st-tzoom">
          <input type="range" className="st-range" min={Math.log(ZOOM_MIN)} max={Math.log(ZOOM_MAX)} step={0.01} value={logZoom} onChange={(e) => S().setZoom(Math.exp(Number(e.target.value)))} title="Zoom" aria-label="Zoom" />
        </div>
        <button type="button" className="st-ttool" title="Zoom in (+)" aria-label="Zoom in" onClick={() => S().setZoom(zoom * 1.25)}><Plus className="w-3.5 h-3.5" /></button>
        <span className="st-tsep" />
        <button type="button" className="st-ttool" title={`${t('Fit')} (Shift+Z)`} aria-label={t('Fit')} onClick={fit}><Maximize2 className="w-3.5 h-3.5" /></button>
      </div>
    </div>
  );
}

/** ◆: where the timeline shows keyframe diamonds — Off, the selected clip, or every clip (Alt+K). */
function KeyframeViewButton() {
  const t = useT();
  const mode = useStudio((s) => s.prefs.kfShow || 'selected');
  const S = useStudio.getState;
  const label = t(KEYFRAME_VIEWS.find(([v]) => v === mode)?.[1] || 'Selected clip');
  const menu = (e) => openMenu(e, KEYFRAME_VIEWS.map(([v, l]) => ({ label: `${mode === v ? '✓  ' : '    '}${t(l)}`, onClick: () => S().setPref('kfShow', v) })));
  return (
    <button type="button" className="st-tmode" aria-label={t('Keyframes')} aria-pressed={mode !== 'off'} aria-haspopup="menu" title={`${t('Keyframes')}: ${label} (Alt+K)`} onClick={menu}>
      <Diamond className="w-3.5 h-3.5" />
    </button>
  );
}

/**
 * Track height for the whole timeline. One click squeezes every track (Compact) and back; the
 * arrow next to it picks a size, or folds every track to its name bar (and back).
 */
function TrackSizeControl() {
  const size = useStudio((s) => s.prefs.trackSize);
  const anyOpen = useStudio((s) => s.doc.tracks.some((x) => !x.collapsed));
  const anyCustom = useStudio((s) => s.doc.tracks.some((x) => x.height || x.collapsed));
  const S = useStudio.getState;
  const compact = size === 'compact';
  const setSize = (v) => S().setPref('trackSize', v);
  const setAll = (changes) => S().mutate((d) => d.tracks.forEach((x) => Object.assign(x, changes)));
  const menu = (e) =>
    openMenu(e, [
      ...[['compact', 'Compact'], ['normal', 'Normal'], ['large', 'Large']].map(([v, label]) => ({ label: `${size === v ? '✓  ' : '    '}${label} tracks`, onClick: () => setSize(v) })),
      '-',
      anyOpen ? { label: 'Collapse all tracks', onClick: () => setAll({ collapsed: true }) } : { label: 'Expand all tracks', onClick: () => setAll({ collapsed: false }) },
      { label: 'Reset all track heights', disabled: !anyCustom, onClick: () => setAll({ collapsed: false, height: null }) },
    ]);
  return (
    <div className="st-tgroup" role="group" aria-label="Track height">
      <button type="button" className="st-tmode" aria-label="Compact tracks" aria-pressed={compact} title="Compact tracks: squeeze every track so more fit (Alt+C)" onClick={() => setSize(compact ? 'normal' : 'compact')}>
        <ChevronsDownUp className="w-3.5 h-3.5" />
      </button>
      <button type="button" className="st-ttool !w-5" title="Track height and collapse options" aria-label="Track height options" onClick={menu}><ChevronDown className="w-3 h-3" /></button>
    </div>
  );
}

/** Preset sizes for the built-in shapes (in 1080p units). */
export const shapeDefaults = (id) => ({
  type: id, fill: id === 'line' ? '#ffffff' : '#ff6b35', strokeWidth: 0, anim: 'none',
  w: id === 'line' ? 600 : id === 'arrow' ? 420 : 300, h: id === 'line' ? 40 : id === 'arrow' ? 200 : 300,
});

/** Pen tool controls, shown in the Shape menu's tooltip. */
const PEN_KEYS = [
  ['Click', 'Add a corner'],
  ['Drag', 'Add a curve'],
  ['Click first point', 'Close the shape'],
  ['Enter', 'Finish'],
  ['Shift + Enter', 'Finish as an open line'],
  ['Backspace', 'Remove last point'],
  ['Esc', 'Cancel'],
];

/** A built-in shape drawn small, by the same code that draws it in the video. */
function ShapePreview({ id }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const W = 40, H = 28;
    c.width = W * dpr;
    c.height = H * dpr;
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, W / 2 * dpr, H / 2 * dpr);
    const d = shapeDefaults(id);
    // fit the shape's own proportions into the tile
    const k = Math.min((W - 8) / d.w, (H - 6) / d.h);
    drawShape(ctx, { ...d, fill: getComputedStyle(c).getPropertyValue('--s-accent').trim() || '#ff6b35' }, d.w * k, Math.max(d.h * k, id === 'line' ? 10 : 0));
  }, [id]);
  return <canvas ref={ref} style={{ width: 40, height: 28 }} aria-hidden="true" />;
}

/** Shapes: a built-in shape at the playhead, or draw your own with the pen tool. */
function ShapeButton() {
  const tool = useStudio((s) => s.canvasTool);
  const drawing = tool?.type === 'pen' && tool.mode === 'shape';
  const S = useStudio.getState;
  const startPen = () => {
    S().setCanvasTool({ type: 'pen', mode: 'shape' });
  };
  const open = (e) => {
    if (drawing) return S().setCanvasTool(null);
    openMenu(e, [
      { render: (close) => (
        <div className="st-shape-menu">
          <button type="button" className="st-shape-pen" onClick={() => (close(), startPen())}>
            <span className="st-shape-pen-icon"><PenTool className="w-4 h-4" /></span>
            <span className="flex flex-col items-start min-w-0 flex-1">
              <span className="font-semibold">Custom shape</span>
              <span className="st-shape-sub">Draw with the pen tool</span>
            </span>
            <span className="st-pen-info" tabIndex={0} aria-label="Pen tool controls" onClick={(ev) => ev.stopPropagation()}>
              <Info className="w-3.5 h-3.5" />
              <span className="st-pen-tip" role="tooltip">
                {PEN_KEYS.map(([k, v]) => (
                  <span key={k} className="st-pen-tip-row"><kbd>{k}</kbd><span>{v}</span></span>
                ))}
              </span>
            </span>
          </button>
          <div className="st-shape-title">Shapes</div>
          <div className="st-shape-grid">
            {SHAPES.map(([id, name]) => (
              <button key={id} type="button" className="st-shape-tile" title={`Add ${name.toLowerCase()} at the playhead`} onClick={() => {
                close();
                addClip('shape', { name, shape: shapeDefaults(id) });
              }}>
                <ShapePreview id={id} />
                <span>{name}</span>
              </button>
            ))}
          </div>
        </div>
      ) },
    ]);
  };
  return (
    <button type="button" className="st-ttool" data-on={drawing || undefined} aria-label={drawing ? 'Stop drawing' : 'Shape'} title={drawing ? 'Drawing a shape: click to stop' : 'Add a shape, or draw a custom one with the pen tool'} onClick={open}>
      {drawing ? <PenTool className="w-3.5 h-3.5" /> : <Shapes className="w-3.5 h-3.5" />}
    </button>
  );
}

export function AddTrackButton({ compact, toolbar } = {}) {
  const t = useT();
  const add = (type) => useStudio.getState().commit((d) => ops.addTrack(d, type));
  const open = (e) => openMenu(e, [
    { label: 'Video track', onClick: () => add('video') },
    { label: 'Audio track', onClick: () => add('audio') },
  ]);
  if (toolbar) {
    return (
      <button type="button" className="st-ttool" aria-label="Add track" title="Add a new track (layer)" onClick={open}>
        <Plus className="w-3.5 h-3.5" />
      </button>
    );
  }
  return (
    <Btn size="sm" variant="ghost" title="Add a new track (layer)" onClick={open}>
      <Plus className="w-3.5 h-3.5" />{compact ? 'Track' : t('Add track')}
    </Btn>
  );
}

function InOutTools() {
  const has = useStudio((s) => !!(s.doc.workArea?.end > s.doc.workArea?.start));
  return (
    <div className="st-tgroup" role="group" aria-label="In and Out points">
      <button type="button" className="st-ttool st-inout-btn" title="Mark In at the playhead (I)" aria-label="Mark In" onClick={() => edit.markIn()}>{'{'}</button>
      <button type="button" className="st-ttool st-inout-btn" title="Mark Out at the playhead (O)" aria-label="Mark Out" onClick={() => edit.markOut()}>{'}'}</button>
      <button type="button" className="st-ttool st-inout-btn" title="In / Out options" aria-label="In and Out options" disabled={!has} onClick={(e) => openMenu(e, [
        { label: 'Lift In → Out (leave gap)', shortcut: ';', onClick: edit.lift },
        { label: 'Extract In → Out (close gap)', shortcut: "'", onClick: edit.extract },
        { label: 'Select clips In → Out', onClick: edit.selectInOut },
        '-',
        { label: 'Clear In and Out', shortcut: 'Alt+X', onClick: () => edit.clearInOut('both') },
      ])}><Brackets className="w-3.5 h-3.5" /></button>
    </div>
  );
}
