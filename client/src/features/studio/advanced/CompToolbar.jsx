'use client';

import {
  ChevronRight, Ghost, Layers2, Magnet, Plus, Search, Sparkles, X, ZoomIn, ZoomOut, Crosshair, LineChart, Wind, Zap, Orbit, Move, ArrowUpDown, Camera, SlidersHorizontal, Database, Terminal, Brush, Eraser, Stamp, Gauge, TrendingUp, TimerReset, ArrowLeft,
} from 'lucide-react';
import { cacheSettings, cancelRamPreview, clearRamPreview, setCacheSettings } from '../engine/ramPreview';
import { createAtTrackPoints } from './camtrack';
import { essentialsOf } from './essentials';
import { useStudio } from '../store';
import { openMenu } from '../components/ui';
import { NEW_LAYERS, setWorkArea, LIGHT_TYPES } from './comp';
import { PIN_TYPES } from '../engine/gfx/puppet';
import { Scrub } from './layerProps';
import { S } from './compShared';
import { CompTimecode } from './CompRuler';

const VIEWS = [['active', 'Active Camera'], ['front', 'Front'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right'], ['top', 'Top'], ['bottom', 'Bottom'], ['custom', 'Custom View']];

/** The Advanced timeline's toolbar: breadcrumbs, timecode, search and the tool groups. */
export function CompToolbar({ doc, view3d, canvasTool, trackPick, comp, path, fps, hideShy, setHideShy, query, setQuery, view, setView, graph, setGraph, graphMode, setGraphMode, setScriptsOpen, span, viewStart, compSel, selLayers, compTime, addLayer, doPrecompose, effectBrowser, ramPreview, trackMenu, owner, essentialsMenu, insertTemplate, sources, dataMenu, brush, setBrush, ram, wa }) {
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
        {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search"><X className="w-3 h-3" /></button>}
      </div>
      <span className="flex-1" />
      {/* create: new layers, effects, data, precompose */}
      <div className="ae-tgroup" role="group" aria-label="Create">
        <button type="button" className="ae-ticon" data-menu aria-label="New layer" onClick={(e) => openMenu(e, [
          ...NEW_LAYERS.map(([k, label]) => (k === 'light' ? { label, items: LIGHT_TYPES.map(([lt, ll]) => ({ label: ll, onClick: () => addLayer('light', lt) })) } : { label, onClick: () => addLayer(k) })),
          '-',
          { label: 'From template', items: (S().prefs.mogrts || []).length ? S().prefs.mogrts.map((t) => ({ label: t.name, onClick: () => insertTemplate(t) })) : [{ label: 'No templates yet: right-click a pre-comp → Save as Motion Graphics template', disabled: true }] },
        ])} title="New layer">
          <Plus className="w-3.5 h-3.5" />
        </button>
        <button type="button" className="ae-ticon" data-menu aria-label="Effects and presets" onClick={(e) => effectBrowser(e, selLayers())} title="Effects & Presets: search effects and presets for the selected layers">
          <Sparkles className="w-3.5 h-3.5" />
        </button>
        <button type="button" className="ae-ticon" data-menu aria-label="Data files" onClick={(e) => openMenu(e, dataMenu())} title={`Data files (CSV / JSON) for data-driven animation: charts, scoreboards, counters${sources.length ? ` · ${sources.length} loaded` : ''}`}>
          <Database className="w-3.5 h-3.5" />{sources.length > 0 && <span className="ae-tbadge">{sources.length}</span>}
        </button>
        <button type="button" className="ae-ticon" aria-label="Precompose" onClick={doPrecompose} disabled={!compSel.length} title="Precompose the selected layers (Ctrl+Shift+C)">
          <Layers2 className="w-3.5 h-3.5" />
        </button>
      </div>
      {/* animate: tracking, templates, curves */}
      <div className="ae-tgroup" role="group" aria-label="Animate">
        <button type="button" className="ae-ticon" data-menu aria-label="Tracker and AI" onClick={(e) => openMenu(e, trackMenu(selLayers()))} title="Tracker & AI: motion tracking, corner pin, stabilizer, face tracking, Roto Brush (all on this device)">
          <Crosshair className="w-3.5 h-3.5" />
        </button>
        {owner && (
          <button type="button" className="ae-ticon" data-menu aria-label="Essential Graphics" onClick={(e) => openMenu(e, essentialsMenu())} title={`Essential Graphics (${essentialsOf(owner).length}): the controls this composition shows when it's used as a template`}>
            <SlidersHorizontal className="w-3.5 h-3.5" />{essentialsOf(owner).length > 0 && <span className="ae-tbadge">{essentialsOf(owner).length}</span>}
          </button>
        )}
        <button type="button" className="ae-ticon" aria-label="Graph Editor" aria-pressed={graph} onClick={() => setGraph((g) => !g)} title="Graph Editor (Shift+F3)">
          <LineChart className="w-3.5 h-3.5" />
        </button>
        {graph && (
          <button type="button" className="ae-ticon" aria-label={graphMode === 'value' ? 'Value graph' : 'Speed graph'} onClick={() => setGraphMode((m) => (m === 'value' ? 'speed' : 'value'))} title={`${graphMode === 'value' ? 'Value graph' : 'Speed graph'}: click to show the ${graphMode === 'value' ? 'speed' : 'value'} graph`}>
            {graphMode === 'value' ? <TrendingUp className="w-3.5 h-3.5" /> : <Gauge className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>
      {/* render: preview cache, motion blur, colour depth */}
      <div className="ae-tgroup" role="group" aria-label="Render">
        <button type="button" className="ae-ticon" aria-label="RAM preview" aria-pressed={ram.building && !ram.auto} onClick={() => (ram.building && !ram.auto ? cancelRamPreview() : ramPreview())}
          onContextMenu={(e) => openMenu(e, [
            { label: 'Purge preview cache', onClick: clearRamPreview },
            '-',
            ...[['auto', 'Cache when idle: heavy timelines only'], ['always', 'Cache when idle: always'], ['off', 'Cache when idle: off']].map(([v, l]) => ({ label: `${cacheSettings().mode === v ? '✓  ' : '    '}${l}`, onClick: () => setCacheSettings({ mode: v }) })),
          ])}
          title={`RAM preview (Numpad 0): render the work area ahead, then play it in real time. ${ram.frames.size ? `${ram.frames.size} frames cached (${Math.round(ram.bytes / 1048576)} MB). ` : ''}${ram.building && ram.auto ? 'Caching in the background… ' : ''}Right-click to purge or for idle caching.`}>
          <Zap className="w-3.5 h-3.5" />
        </button>
        <button type="button" className="ae-ticon" aria-label="Motion blur" aria-pressed={!!doc.settings.motionBlur} onClick={() => S().commit((d) => (d.settings.motionBlur = !d.settings.motionBlur))}
          onContextMenu={(e) => openMenu(e, [90, 180, 270, 360].map((a) => ({ label: `${(doc.settings.shutterAngle ?? 180) === a ? '✓  ' : '    '}Shutter angle ${a}°`, onClick: () => S().commit((d) => (d.settings.shutterAngle = a)) })))}
          title={`Motion blur for layers with their motion blur switch on (shutter ${doc.settings.shutterAngle ?? 180}°, right-click to change)`}>
          <Wind className="w-3.5 h-3.5" />
        </button>
        <button type="button" className="ae-ticon ae-bpc" aria-label={`Colour depth ${doc.settings.bitDepth || 8} bits per channel`} data-hi={(doc.settings.bitDepth || 8) > 8 || undefined} onClick={() => S().commit((d) => (d.settings.bitDepth = { 8: 16, 16: 32, 32: 8 }[d.settings.bitDepth || 8]))} title={`Colour depth: ${doc.settings.bitDepth || 8} bits per channel. Click to cycle 8 → 16 → 32 (float, for glows past white)`}>
          {doc.settings.bitDepth || 8}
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
      {/* view: what the timeline shows, scripts */}
      <div className="ae-tgroup" role="group" aria-label="View">
        <button type="button" className="ae-ticon" aria-label={hideShy ? 'Show shy layers' : 'Hide shy layers'} aria-pressed={hideShy} onClick={() => setHideShy((v) => !v)} title={hideShy ? 'Show shy layers' : 'Hide shy layers'}>
          <Ghost className="w-3.5 h-3.5" />
        </button>
        {comp.root && (
          <button type="button" className="ae-ticon" aria-label="Magnetic main track" aria-pressed={!!doc.settings.magnetic} onClick={() => S().commit((d) => (d.settings.magnetic = !d.settings.magnetic))} title={doc.settings.magnetic ? 'Magnetic main track is on: its footage stays packed at the bottom. Click to move it freely.' : 'Magnetic main track is off'}>
            <Magnet className="w-3.5 h-3.5" />
          </button>
        )}
        {wa && (
          <button type="button" className="ae-ticon" aria-label="Clear work area" aria-pressed onClick={() => S().commit((d) => setWorkArea(d, null))} title="Work area is set: click to preview and play the whole composition again">
            <TimerReset className="w-3.5 h-3.5" />
          </button>
        )}
        <button type="button" className="ae-ticon" aria-label="Scripts" onClick={() => setScriptsOpen(true)} title="Scripts: automate the editor with JavaScript (runs sandboxed)">
          <Terminal className="w-3.5 h-3.5" />
        </button>
      </div>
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
