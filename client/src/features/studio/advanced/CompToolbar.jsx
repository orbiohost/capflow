'use client';

import {
  ChevronDown, ChevronRight, Layers2, Plus, Search, Sparkles, X, ZoomIn, ZoomOut, LineChart, Orbit, Move, ArrowUpDown, Camera, Brush, Eraser, Stamp, Gauge, TrendingUp, ArrowLeft, Wrench,
} from 'lucide-react';
import { cacheSettings, cancelRamPreview, clearRamPreview, setCacheSettings } from '../engine/ramPreview';
import { createAtTrackPoints } from './camtrack';
import { essentialsOf } from './essentials';
import { queueItemFor, useRenderQueue } from './renderQueue';
import { useStudio } from '../store';
import { openMenu } from '../components/ui';
import { NEW_LAYERS, setWorkArea, LIGHT_TYPES } from './comp';
import { PIN_TYPES } from '../engine/gfx/puppet';
import { Scrub } from './layerProps';
import { S } from './compShared';
import { CompTimecode } from './CompRuler';

const VIEWS = [['active', 'Active Camera'], ['front', 'Front'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right'], ['top', 'Top'], ['bottom', 'Bottom'], ['custom', 'Custom View']];
const check = (on, label) => `${on ? '✓  ' : '    '}${label}`;

/**
 * The Advanced timeline's toolbar: breadcrumb, timecode and search | + Layer, Effects, Graph | one
 * Tools menu (Tracker & AI, data, scripts, precompose, render queue, cache and the comp switches).
 * Paint, puppet and 3D tools add their own bars while they're in use.
 */
export function CompToolbar({ doc, view3d, canvasTool, trackPick, comp, path, fps, hideShy, setHideShy, query, setQuery, view, setView, graph, setGraph, graphMode, setGraphMode, setScriptsOpen, setRqOpen, span, viewStart, compSel, selLayers, compTime, addLayer, doPrecompose, effectBrowser, ramPreview, trackMenu, owner, essentialsMenu, insertTemplate, sources, dataMenu, brush, setBrush, ram, wa }) {
  const openRenderQueue = () => (S().dockActive ? S().showPanel('renderQueue') : setRqOpen(true));
  const layerMenu = (e) => openMenu(e, [
    ...NEW_LAYERS.map(([k, label]) => (k === 'light' ? { label, items: LIGHT_TYPES.map(([lt, ll]) => ({ label: ll, onClick: () => addLayer('light', lt) })) } : { label, onClick: () => addLayer(k) })),
    '-',
    { label: 'From template', items: (S().prefs.mogrts || []).length ? S().prefs.mogrts.map((t) => ({ label: t.name, onClick: () => insertTemplate(t) })) : [{ label: 'No templates yet: right-click a pre-comp → Save as Motion Graphics template', disabled: true }] },
  ]);
  const toolsMenu = (e) => {
    const bpc = doc.settings.bitDepth || 8;
    const shutter = doc.settings.shutterAngle ?? 180;
    const building = ram.building && !ram.auto;
    openMenu(e, [
      { label: 'Tracker & AI', items: trackMenu(selLayers()) },
      { label: `Data files${sources.length ? ` (${sources.length})` : ''}`, items: dataMenu() },
      owner && { label: `Essential Graphics (${essentialsOf(owner).length})`, items: essentialsMenu() },
      { label: 'Scripts…', onClick: () => setScriptsOpen(true) },
      { label: 'Precompose', shortcut: 'Ctrl+Shift+C', disabled: !compSel.length, onClick: doPrecompose },
      '-',
      { label: 'Add to Render Queue', shortcut: 'Ctrl+M', onClick: () => (useRenderQueue.getState().add(queueItemFor(S().doc, S().compPath)), openRenderQueue()) },
      { label: 'Render Queue…', onClick: openRenderQueue },
      { label: 'Cache', items: [
        { label: building ? 'Stop RAM preview' : 'RAM preview: render the work area, then play it', shortcut: 'Num 0', onClick: () => (building ? cancelRamPreview() : ramPreview()) },
        { label: `Purge preview cache${ram.frames.size ? ` (${ram.frames.size} frames, ${Math.round(ram.bytes / 1048576)} MB)` : ''}`, onClick: clearRamPreview },
        '-',
        ...[['auto', 'Cache when idle: heavy timelines only'], ['always', 'Cache when idle: always'], ['off', 'Cache when idle: off']].map(([v, l]) => ({ label: check(cacheSettings().mode === v, l), onClick: () => setCacheSettings({ mode: v }) })),
      ] },
      '-',
      { label: check(!!doc.settings.motionBlur, 'Motion blur (layers with the switch on)'), onClick: () => S().commit((d) => (d.settings.motionBlur = !d.settings.motionBlur)) },
      { label: `Shutter angle: ${shutter}°`, items: [90, 180, 270, 360].map((a) => ({ label: check(shutter === a, `${a}°`), onClick: () => S().commit((d) => (d.settings.shutterAngle = a)) })) },
      { label: `Colour depth: ${bpc} bits`, items: [[8, '8 bits per channel'], [16, '16 bits per channel'], [32, '32 bits (float, for glows past white)']].map(([v, l]) => ({ label: check(bpc === v, l), onClick: () => S().commit((d) => (d.settings.bitDepth = v)) })) },
      { label: check(hideShy, 'Hide shy layers'), onClick: () => setHideShy((v) => !v) },
      comp.root && { label: check(!!doc.settings.magnetic, 'Magnetic main track'), onClick: () => S().commit((d) => (d.settings.magnetic = !d.settings.magnetic)) },
      wa && { label: 'Clear work area', onClick: () => S().commit((d) => setWorkArea(d, null)) },
    ].filter(Boolean));
  };
  return (
    <div className="ae-toolbar">
      {!comp.root && (
        <button type="button" className="ae-back" onClick={() => S().setCompPath(path.slice(0, -1))} title={`Back to ${comp.chain[comp.chain.length - 2].name} (Esc / Alt+↑)`}>
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{useStudio.getState().compReturn && comp.chain.length === 2 ? 'Back to editor' : `Back to ${comp.chain[comp.chain.length - 2].name}`}</span>
        </button>
      )}
      <nav className="ae-crumbs" aria-label="Compositions" data-nested={!comp.root || undefined}>
        {comp.chain.map((c, i) => (
          <span key={c.id || 'root'} className="flex items-center gap-1 min-w-0">
            {i > 0 && <ChevronRight className="w-3 h-3 shrink-0 opacity-50" />}
            <button type="button" className="ae-crumb" aria-current={i === comp.chain.length - 1 || undefined} onClick={() => S().setCompPath(path.slice(0, i))} title={i ? 'Open this composition' : 'The project composition'}>
              <Layers2 className="w-3 h-3 shrink-0" /><span className="truncate">{c.name}</span>
            </button>
          </span>
        ))}
      </nav>
      <CompTimecode comp={comp} fps={fps} />
      <div className="ae-search">
        <Search className="w-3.5 h-3.5 shrink-0 opacity-60" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search properties" aria-label="Search layer properties" />
        {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search" title="Clear search"><X className="w-3 h-3" /></button>}
      </div>
      <span className="flex-1" />
      <div className="ae-tlabels" role="group" aria-label="Layers and animation">
        <button type="button" className="ae-tbtn" data-menu aria-haspopup="menu" onClick={layerMenu} title="New layer: text, solid, shape, null, adjustment, camera, light…">
          <Plus className="w-3.5 h-3.5" />Layer
        </button>
        <button type="button" className="ae-tbtn" data-menu aria-haspopup="menu" onClick={(e) => effectBrowser(e, selLayers())} title="Effects & Presets for the selected layers">
          <Sparkles className="w-3.5 h-3.5" />Effects
        </button>
        <button type="button" className="ae-tbtn" aria-pressed={graph} onClick={() => setGraph((g) => !g)} title="Graph Editor (Shift+F3)">
          <LineChart className="w-3.5 h-3.5" />Graph
        </button>
        {graph && (
          <button type="button" className="ae-ticon" aria-label={graphMode === 'value' ? 'Value graph' : 'Speed graph'} onClick={() => setGraphMode((m) => (m === 'value' ? 'speed' : 'value'))} title={`${graphMode === 'value' ? 'Value graph' : 'Speed graph'}: click to show the ${graphMode === 'value' ? 'speed' : 'value'} graph`}>
            {graphMode === 'value' ? <TrendingUp className="w-3.5 h-3.5" /> : <Gauge className="w-3.5 h-3.5" />}
          </button>
        )}
        <button type="button" className="ae-tbtn" data-menu aria-haspopup="menu" onClick={toolsMenu} title="Tools: Tracker & AI, data files, scripts, precompose, render queue, cache, motion blur…">
          <Wrench className="w-3.5 h-3.5" />Tools<ChevronDown className="w-3 h-3 opacity-60" />
        </button>
      </div>
      {trackPick?.ids?.length > 0 && (
        <span className="ae-brushbar" role="toolbar" aria-label="3D track points">
          <span className="ae-brush-lbl">{trackPick.ids.length} track point{trackPick.ids.length === 1 ? '' : 's'}: create</span>
          {[['null', 'Null'], ['text', 'Text'], ['solid', 'Solid']].map(([k, l]) => (
            <button key={k} type="button" className="ae-tbtn" onClick={() => createAtTrackPoints(trackPick.clipId, k)} title={trackPick.ids.length >= 3 ? 'Lies flat on the plane through the picked points' : 'Pick 3 or more points to lie it on their surface'}>{l}</button>
          ))}
          <button type="button" className="ae-ticon" onClick={() => useStudio.setState({ trackPick: null })} title="Clear the picked points"><X className="w-3.5 h-3.5" /></button>
        </span>
      )}
      {canvasTool?.type === 'puppet' && (
        <span className="ae-brushbar" role="toolbar" aria-label="Puppet">
          <span className="ae-brush-lbl">New pins:</span>
          <button type="button" className="ae-pick" onClick={(e) => openMenu(e, PIN_TYPES.map(([t, l]) => ({ label: `${(canvasTool.pinType || 'position') === t ? '✓  ' : '    '}${l}`, onClick: () => S().setCanvasTool({ ...S().canvasTool, pinType: t }) })))}>
            {PIN_TYPES.find(([t]) => t === (canvasTool.pinType || 'position'))?.[1].split(' (')[0]}
          </button>
          <span className="ae-brush-lbl">Drag: move · Shift+drag: turn · Ctrl+drag: scale · Alt+click: remove</span>
          <button type="button" className="ae-tbtn" onClick={() => S().setCanvasTool(null)}>Done</button>
        </span>
      )}
      {brush && (
        <span className="ae-brushbar" role="toolbar" aria-label="Paint">
          {[['brush', Brush, 'Brush'], ['eraser', Eraser, 'Eraser'], ['clone', Stamp, 'Clone stamp (Alt+click sets the source)']].map(([id, Icon, title]) => (
            <button key={id} type="button" className="ae-ticon" aria-pressed={brush.tool === id} title={title} onClick={() => setBrush({ tool: id })}><Icon className="w-3.5 h-3.5" /></button>
          ))}
          {brush.tool === 'brush' && <input type="color" className="ae-color" value={brush.color} onChange={(e) => setBrush({ color: e.target.value })} aria-label="Brush color" />}
          <span className="ae-brush-lbl">Size</span>
          <Scrub value={brush.size} units={{ to: (v) => v, from: (d) => Math.max(1, Math.min(600, d)), step: 0.5, suffix: ' px' }} onChange={(v) => setBrush({ size: v })} />
          <span className="ae-brush-lbl">Opacity</span>
          <Scrub value={brush.opacity} units={{ to: (v) => v * 100, from: (d) => Math.max(0.05, Math.min(1, d / 100)), step: 0.5, suffix: '%' }} onChange={(v) => setBrush({ opacity: v })} />
          <button type="button" className="ae-pick" onClick={(e) => openMenu(e, [
            { label: `${!brush.single ? '✓  ' : '    '}Constant (from the playhead on)`, onClick: () => setBrush({ single: false }) },
            { label: `${brush.single ? '✓  ' : '    '}Single frame (frame-by-frame paint)`, onClick: () => setBrush({ single: true }) },
            '-',
            ...[0, 0.5, 1, 2].map((s) => ({ label: `${(brush.writeOn || 0) === s ? '✓  ' : '    '}${s ? `Write on over ${s} s` : 'Appear at once'}`, onClick: () => setBrush({ writeOn: s }) })),
          ])}>{brush.single ? 'Single frame' : 'Constant'}{brush.writeOn ? ` · write on ${brush.writeOn}s` : ''}</button>
          <button type="button" className="ae-tbtn" onClick={() => S().setCanvasTool(null)}>Done</button>
        </span>
      )}
      {comp.clips.some((c) => c.threeD || ['camera', 'light', 'model'].includes(c.kind)) && (
        <div className="ae-tgroup" role="group" aria-label="3D camera">
          <button type="button" className="ae-ticon" data-menu aria-label="3D view" title={`3D view: ${VIEWS.find(([k]) => k === view3d.kind)?.[1] || 'Active Camera'} (the export always uses the active camera)`} onClick={(e) => openMenu(e, VIEWS.map(([k, l]) => ({ label: `${view3d.kind === k ? '✓  ' : '    '}${l}`, onClick: () => S().setPref('view3d', { ...view3d, kind: k }) })))}>
            <Camera className="w-3.5 h-3.5" />
          </button>
          {[['orbit', Orbit, 'Orbit camera (drag in the viewer)'], ['track', Move, 'Track XY camera (drag in the viewer)'], ['dolly', ArrowUpDown, 'Track Z camera: dolly in and out (drag up / down in the viewer)']].map(([mode, Icon, title]) => (
            <button key={mode} type="button" className="ae-ticon" aria-label={title} aria-pressed={canvasTool?.type === 'camera3d' && canvasTool.mode === mode} title={title}
              onClick={() => S().setCanvasTool(canvasTool?.type === 'camera3d' && canvasTool.mode === mode ? null : { type: 'camera3d', mode })}>
              <Icon className="w-3.5 h-3.5" />
            </button>
          ))}
        </div>
      )}
      {/* zoom */}
      <div className="ae-tgroup" role="group" aria-label="Zoom">
        <button type="button" className="ae-ticon" aria-label="Zoom out" onClick={() => setView((v) => ({ ...v, zoom: Math.max(1, v.zoom / 1.5) }))} title="Zoom out (Alt + wheel)"><ZoomOut className="w-3.5 h-3.5" /></button>
        <input type="range" className="st-range ae-zoom" min={0} max={1} step={0.001} value={Math.log(view.zoom) / Math.log(400)} onChange={(e) => {
          const zoom = Math.pow(400, Number(e.target.value));
          const centre = viewStart + span / 2;
          setView({ zoom, start: Math.max(0, centre - comp.duration / zoom / 2) });
        }} aria-label="Timeline zoom" />
        <button type="button" className="ae-ticon" aria-label="Zoom in" onClick={() => setView((v) => ({ zoom: Math.min(400, v.zoom * 1.5), start: Math.max(0, compTime() - comp.duration / Math.min(400, v.zoom * 1.5) / 2) }))} title="Zoom in (Alt + wheel)"><ZoomIn className="w-3.5 h-3.5" /></button>
      </div>
    </div>
  );
}
