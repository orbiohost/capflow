'use client';

import { useLayoutEffect, useRef } from 'react';
import { Diamond, Info, Link2, Magnet, Maximize2, Minus, MoreHorizontal, MousePointer2, PenTool, Pencil, Plus, Scissors, Unlink } from 'lucide-react';
import { useOpenStudio as useStudio, useShownTime, ZOOM_MAX, ZOOM_MIN } from '../../store';
import * as ops from '../../ops';
import { addClip, edit, KEYFRAME_VIEWS } from '../../actions';
import { SHAPES } from '../../engine/catalog';
import { formatTime, frameAt } from '../../model';
import { useT } from '../../i18n';
import { Btn, openMenu } from '../ui';
import { drawShape } from '../../engine/draw';
import { characterItems, pickPencil } from '../../drawing';

const S = useStudio.getState;
const check = (on, label) => `${on ? '✓  ' : '    '}${label}`;

/**
 * Basic timeline toolbar, Resolve style: tools and snapping / linking on the left, keyframes and zoom on the right; everything else is in the ⋯ menu.
 */
export function TimelineToolbar({ fit, mobile }) {
  const t = useT();
  const zoom = useStudio((s) => s.zoom);
  const snapping = useStudio((s) => !!s.prefs.snapping);
  const linked = useStudio((s) => s.doc.settings.linkedSelection !== false);
  const tool = useStudio((s) => s.tlTool);
  // the Tools strip beside the timeline has these two: they show here only without it
  const strip = useStudio((s) => s.toolsShown > 0);
  const pickTool = (id) => {
    S().setTlTool(id);
    if (['pen', 'pencil'].includes(S().canvasTool?.type)) S().setCanvasTool(null);
  };
  const logZoom = Math.log(zoom);
  return (
    <div className="st-tbar">
      <div className="st-tbar-zone">
        {!mobile && !strip && (
          <div className="st-tgroup" role="group" aria-label={t('Tools')}>
            <button type="button" className="st-tmode" aria-label={t('Selection tool')} aria-pressed={tool === 'select'} title={`${t('Selection tool')} (V)`} onClick={() => pickTool('select')}>
              <MousePointer2 className="w-3.5 h-3.5" />
            </button>
            <button type="button" className="st-tmode" aria-label={t('Razor tool')} aria-pressed={tool === 'razor'} title={`${t('Razor tool')} (C): click a clip to cut it; Shift cuts every track`} onClick={() => pickTool('razor')}>
              <Scissors className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        <div className="st-tgroup" role="group" aria-label={t('Snapping and linking')}>
          <button type="button" className="st-tmode" aria-label={t('Snapping')} aria-pressed={snapping} title={`${t('Snapping')} (N)`} onClick={() => S().setPref('snapping', !snapping)}>
            <Magnet className="w-3.5 h-3.5" />
          </button>
          <button type="button" className="st-tmode" aria-label={t('Linked selection')} aria-pressed={linked}
            title={`${t('Linked selection')}: ${linked ? 'clicking a clip also picks up its linked audio / video' : 'off: clicks and cuts affect one clip only'}`}
            onClick={() => S().commit((d) => { d.settings.linkedSelection = !linked; })}>
            {linked ? <Link2 className="w-3.5 h-3.5" /> : <Unlink className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* on a computer the time is in the track header (and under the viewer) */}
      {mobile ? <TimelineTimecode /> : <span />}

      <div className="st-tbar-zone end">
        <div className="st-tgroup" role="group" aria-label={t('Keyframes')}><KeyframeViewButton /></div>
        <div className="st-tgroup" role="group" aria-label={t('Zoom')}>
          <button type="button" className="st-ttool" title="Zoom out (-)" aria-label="Zoom out" onClick={() => S().setZoom(zoom / 1.25)}><Minus className="w-3.5 h-3.5" /></button>
          <div className="st-tzoom">
            <input type="range" className="st-range" min={Math.log(ZOOM_MIN)} max={Math.log(ZOOM_MAX)} step={0.01} value={logZoom} onChange={(e) => S().setZoom(Math.exp(Number(e.target.value)))} title="Zoom" aria-label="Zoom" />
          </div>
          <button type="button" className="st-ttool" title="Zoom in (+)" aria-label="Zoom in" onClick={() => S().setZoom(zoom * 1.25)}><Plus className="w-3.5 h-3.5" /></button>
          <span className="st-tsep" />
          <button type="button" className="st-ttool" title={`${t('Fit')} (Shift+Z)`} aria-label={t('Fit')} onClick={fit}><Maximize2 className="w-3.5 h-3.5" /></button>
        </div>
        <button type="button" className="st-ttool st-tmore" aria-label={t('More timeline tools')} aria-haspopup="menu" title={t('More timeline tools')} onClick={(e) => openMenu(e, moreItems(t))}>
          <MoreHorizontal className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

/** The playhead's time (click: switch between timecode and frame numbers). */
function TimelineTimecode() {
  const time = useShownTime();
  const fps = useStudio((s) => s.doc.settings.fps);
  const frames = useStudio((s) => s.prefs.timeUnit === 'frames');
  return (
    <button type="button" className="st-ttc" aria-label={`Playhead at ${formatTime(time, fps)}`} title={frames ? 'Frame number (click: show timecode)' : 'Timecode (click: show frame numbers)'}
      onClick={() => S().setPref('timeUnit', frames ? 'time' : 'frames')}>
      {frames ? <>{frameAt(time, fps)}<span className="st-ttc-unit">fr</span></> : formatTime(time, fps)}
    </button>
  );
}

/** Phones (portrait): the toolbar's own buttons, then the ⋯ menu. Zooming is a pinch. */
export function phoneTimelineItems(t, fit) {
  const s = S();
  const linked = s.doc.settings.linkedSelection !== false;
  return [
    { label: t('Fit'), onClick: fit },
    { label: check(!!s.prefs.snapping, t('Snapping')), onClick: () => s.setPref('snapping', !s.prefs.snapping) },
    { label: check(linked, t('Linked selection')), onClick: () => s.commit((d) => { d.settings.linkedSelection = !linked; }) },
    { label: t('Keyframes'), items: KEYFRAME_VIEWS.map(([v, l]) => ({ label: check((s.prefs.kfShow || 'selected') === v, t(l)), onClick: () => s.setPref('kfShow', v) })) },
    '-',
    ...moreItems(t),
  ];
}

/** Phones: the + under the layers. */
export function AddLaneButton() {
  const add = (type) => S().commit((d) => ops.addTrack(d, type));
  return (
    <button type="button" className="m-lane" aria-label="Add a layer" onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => openMenu(e, [{ label: 'Video track', onClick: () => add('video') }, { label: 'Audio track', onClick: () => add('audio') }])}>
      <Plus className="w-4 h-4" />
    </button>
  );
}

/** The ⋯ menu: edits, In / Out, editing modes, adding things and track height. */
function moreItems(t) {
  const s = S();
  const prefs = s.prefs;
  const hasSel = s.selection.length > 0;
  const hasInOut = s.doc.workArea?.end > s.doc.workArea?.start;
  const size = prefs.trackSize || 'normal';
  const anyOpen = s.doc.tracks.some((x) => !x.collapsed);
  const anyCustom = s.doc.tracks.some((x) => x.height || x.collapsed);
  const setAll = (changes) => S().mutate((d) => d.tracks.forEach((x) => Object.assign(x, changes)));
  const addTrack = (type) => S().commit((d) => ops.addTrack(d, type));
  return [
    { label: t('Split'), shortcut: 'S', onClick: edit.split },
    { label: t('Delete'), shortcut: 'Del', disabled: !hasSel, onClick: () => edit.delete() },
    { label: t('Freeze frame'), onClick: edit.freezeFrame },
    { label: t('Add marker'), shortcut: 'M', onClick: () => edit.addMarker() },
    '-',
    { label: 'Mark In', shortcut: 'I', onClick: () => edit.markIn() },
    { label: 'Mark Out', shortcut: 'O', onClick: () => edit.markOut() },
    { label: 'In / Out', disabled: !hasInOut, items: [
      { label: 'Lift In → Out (leave gap)', shortcut: ';', onClick: edit.lift },
      { label: 'Extract In → Out (close gap)', shortcut: "'", onClick: edit.extract },
      { label: 'Select clips In → Out', onClick: edit.selectInOut },
      '-',
      { label: 'Clear In and Out', shortcut: 'Alt+X', onClick: () => edit.clearInOut('both') },
    ] },
    '-',
    { label: check(!!prefs.ripple, `${t('Ripple')}: trims and deletes close the gap`), shortcut: 'R', onClick: () => S().setPref('ripple', !prefs.ripple) },
    { label: check(!!s.doc.settings.magnetic, t('Magnetic main track')), onClick: () => S().commit((d) => {
      d.settings.magnetic = !d.settings.magnetic;
      if (d.settings.magnetic) d.tracks.filter((x) => x.main).forEach((x) => ops.settleClips(d, d.clips.filter((c) => c.trackId === x.id).map((c) => c.id)));
    }) },
    { label: check(!!prefs.ctiSnap, 'Playhead snaps to frames'), onClick: () => S().setPref('ctiSnap', !prefs.ctiSnap) },
    { label: check(!!prefs.scrubAudio, 'Hear sound while dragging the playhead'), onClick: () => S().setPref('scrubAudio', !prefs.scrubAudio) },
    '-',
    { label: t('Add track'), items: [
      { label: 'Video track', onClick: () => addTrack('video') },
      { label: 'Audio track', onClick: () => addTrack('audio') },
    ] },
    { label: 'Add shape', items: [{ render: shapeMenu }] },
    { label: 'Add character', items: characterItems() },
    { label: 'Apply default transition', shortcut: 'T', onClick: edit.defaultTransition },
    '-',
    { label: 'Track height', items: [
      ...[['compact', 'Compact'], ['normal', 'Normal'], ['large', 'Large']].map(([v, label]) => ({ label: check(size === v, `${label} tracks`), shortcut: v === 'compact' ? 'Alt+C' : undefined, onClick: () => S().setPref('trackSize', v) })),
      '-',
      anyOpen ? { label: 'Collapse all tracks', onClick: () => setAll({ collapsed: true }) } : { label: 'Expand all tracks', onClick: () => setAll({ collapsed: false }) },
      { label: 'Reset all track heights', disabled: !anyCustom, onClick: () => setAll({ collapsed: false, height: null }) },
    ] },
  ];
}

/** ◆: where the timeline shows keyframe diamonds — Off, the selected clip, or every clip (Alt+K). */
function KeyframeViewButton() {
  const t = useT();
  const mode = useStudio((s) => s.prefs.kfShow || 'selected');
  const label = t(KEYFRAME_VIEWS.find(([v]) => v === mode)?.[1] || 'Selected clip');
  const menu = (e) => openMenu(e, KEYFRAME_VIEWS.map(([v, l]) => ({ label: `${mode === v ? '✓  ' : '    '}${t(l)}`, onClick: () => S().setPref('kfShow', v) })));
  return (
    <button type="button" className="st-tmode" aria-label={t('Keyframes')} aria-pressed={mode !== 'off'} aria-haspopup="menu" title={`${t('Keyframes')}: ${label} (Alt+K)`} onClick={menu}>
      <Diamond className="w-3.5 h-3.5" />
    </button>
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

/** Shapes: a built-in shape at the playhead, or draw your own with the pen tool (⋯ ▸ Add shape). */
function shapeMenu(close) {
  return (
    <div className="st-shape-menu">
      <button type="button" className="st-shape-pen" onClick={() => (close(), S().setCanvasTool({ type: 'pen', mode: 'shape' }))}>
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
      <button type="button" className="st-shape-pen" onClick={() => (close(), pickPencil())}>
        <span className="st-shape-pen-icon"><Pencil className="w-4 h-4" /></span>
        <span className="flex flex-col items-start min-w-0 flex-1">
          <span className="font-semibold">Draw freely</span>
          <span className="st-shape-sub">Pencil: lines in one layer</span>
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
  );
}

export function AddTrackButton({ compact } = {}) {
  const t = useT();
  const add = (type) => useStudio.getState().commit((d) => ops.addTrack(d, type));
  const open = (e) => openMenu(e, [
    { label: 'Video track', onClick: () => add('video') },
    { label: 'Audio track', onClick: () => add('audio') },
  ]);
  return (
    <Btn size="sm" variant="ghost" title="Add a new track (layer)" onClick={open}>
      <Plus className="w-3.5 h-3.5" />{compact ? 'Track' : t('Add track')}
    </Btn>
  );
}
