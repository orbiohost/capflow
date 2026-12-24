'use client';

import { PAINT_BLENDS } from '../engine/paintStroke';
import {
  ChevronDown, ChevronRight, Layers2, Plus, Search, Sparkles, X, ZoomIn, ZoomOut, LineChart, Orbit, Move, ArrowUpDown, Camera, Brush, Eraser, Stamp, Gauge, TrendingUp, ArrowLeft, Wrench,
} from 'lucide-react';
import { clearRamPreview } from '../engine/ramPreview';
import { createAtTrackPoints } from './camtrack';
import { essentialsOf } from './essentials';
import { queueItemFor, useRenderQueue } from './renderQueue';
import { useStudio } from '../store';
import { openMenu } from '../components/ui';
import { VIEWS } from '../components/SideViews';
import { RenderButton } from '../components/CacheSettings';
import { NEW_LAYERS, commitComp, setWorkArea, LIGHT_TYPES, MESHES } from './comp';
import { characterItems } from '../drawing';
import { PIN_TYPES } from '../engine/gfx/puppet';
import { LIQUIFY_TOOLS } from '../engine/gfx/warps';
import { Scrub } from './layerProps';
import { S } from './compShared';
import { CompTimecode } from './CompRuler';

const check = (on, label) => `${on ? '✓  ' : '    '}${label}`;

/**
 * The Advanced timeline's toolbar: breadcrumb, timecode and search | + Layer, Effects, Graph | one
 * Tools menu (Tracker & AI, data, scripts, precompose, render queue, cache and the comp switches).
 * Paint, puppet and 3D tools add their own bars while they're in use.
 */
const SHARE = { to: (v) => v * 100, from: (d) => Math.max(0, Math.min(1, d / 100)), step: 0.5, suffix: '%' };

export function CompToolbar({ doc, view3d, canvasTool, trackPick, comp, path, fps, hideShy, setHideShy, query, setQuery, view, zoomTo, graph, setGraph, graphMode, setGraphMode, setScriptsOpen, setDialog, setRqOpen, compSel, selLayers, compTime, addLayer, doPrecompose, effectBrowser, ramPreview, trackMenu, owner, essentialsMenu, insertTemplate, sources, dataMenu, brush, setBrush, ram, wa }) {
  const openRenderQueue = () => (S().dockActive ? S().showPanel('renderQueue') : setRqOpen(true));
  const layerMenu = (e) => openMenu(e, [
    ...NEW_LAYERS.map(([k, label]) => (k === 'light' ? { label, items: LIGHT_TYPES.map(([lt, ll]) => ({ label: ll, onClick: () => addLayer('light', lt) })) } : k === 'model' ? { label, items: MESHES.map(([m, ml]) => ({ label: ml, onClick: () => addLayer('model', m) })) } : { label, onClick: () => addLayer(k) })),
    '-',
    { label: 'Character', items: characterItems() },
    { label: 'From template', items: (S().prefs.mogrts || []).length ? S().prefs.mogrts.map((t) => ({ label: t.name, onClick: () => insertTemplate(t) })) : [{ label: 'No templates yet: right-click a pre-comp → Save as Motion Graphics template', disabled: true }] },
  ]);
  const toolsMenu = (e) => {
    const bpc = doc.settings.bitDepth || 8;
    const shutter = doc.settings.shutterAngle ?? 180;
    openMenu(e, [
      { label: 'Tracker & AI', items: trackMenu(selLayers()) },
      { label: `Data files${sources.length ? ` (${sources.length})` : ''}`, items: dataMenu() },
      owner && { label: `Customize controls (${essentialsOf(owner).length})`, items: essentialsMenu() },
      { label: 'Scripts…', onClick: () => setScriptsOpen(true) },
      { label: 'Composition settings…', onClick: () => setDialog('settings') },
      { label: 'Composition flowchart…', onClick: () => setDialog('flow') },
      { label: 'Pre-compose…', shortcut: 'Ctrl+Shift+C', disabled: !compSel.length, onClick: doPrecompose },
      '-',
      { label: 'Add to Render Queue', shortcut: 'Ctrl+M', onClick: () => (useRenderQueue.getState().add(queueItemFor(S().doc, S().compPath)), openRenderQueue()) },
      { label: 'Render Queue…', onClick: openRenderQueue },
      { label: 'Cache', items: [
        { label: ram.building ? 'Stop rendering' : 'RAM preview: render from the playhead, then play', shortcut: 'Num 0', onClick: ramPreview },
        { label: `Purge preview cache${ram.frames.size ? ` (${ram.frames.size} frames, ${Math.round(ram.bytes / 1048576)} MB)` : ''}`, onClick: clearRamPreview },
      ] },
      '-',
      { label: check(!!doc.settings.motionBlur, 'Motion blur (layers with the switch on)'), onClick: () => S().commit((d) => (d.settings.motionBlur = !d.settings.motionBlur)) },
      { label: `Shutter angle: ${shutter}°`, items: [90, 180, 270, 360].map((a) => ({ label: check(shutter === a, `${a}°`), onClick: () => S().commit((d) => (d.settings.shutterAngle = a)) })) },
      { label: `Colour depth: ${bpc} bits`, items: [[8, '8 bits per channel'], [16, '16 bits per channel'], [32, '32 bits (float, for glows past white)']].map(([v, l]) => ({ label: check(bpc === v, l), onClick: () => S().commit((d) => (d.settings.bitDepth = v)) })) },
      { label: check(!!S().prefs.scrubAudio, 'Hear sound while dragging the playhead'), onClick: () => S().setPref('scrubAudio', !S().prefs.scrubAudio) },
      { label: check(hideShy, 'Hide shy layers'), onClick: () => setHideShy((v) => !v) },
      comp.root && { label: check(!!doc.settings.magnetic, 'Magnetic main track'), onClick: () => S().commit((d) => (d.settings.magnetic = !d.settings.magnetic)) },
      wa && { label: 'Clear work area', onClick: () => commitComp(path, (d) => setWorkArea(d, null)) },
    ].filter(Boolean));
  };
  return (
    <div className="ae-toolbar">
      {!comp.root && (
        <button type="button" className="ae-back" onClick={() => S().setCompPath(path.slice(0, -1))} title={`Back to ${comp.chain[comp.chain.length - 2].name} (Esc / Alt+↑)`}>
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" /><span className="truncate">Back</span>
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
        {comp.root && <RenderButton className="ae-tbtn" />}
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
      {canvasTool?.type === 'liquify' && (() => {
        const b = canvasTool.brush, set = (changes) => S().setCanvasTool({ ...S().canvasTool, brush: { ...b, ...changes } });
        return (
          <span className="ae-brushbar" role="toolbar" aria-label="Liquify">
            <button type="button" className="ae-pick" onClick={(e) => openMenu(e, LIQUIFY_TOOLS.map(([t, l]) => ({ label: `${b.tool === t ? '✓  ' : '    '}${l}`, onClick: () => set({ tool: t }) })))}>{LIQUIFY_TOOLS.find(([t]) => t === b.tool)?.[1]}</button>
            <span className="ae-brush-lbl">Size</span>
            <Scrub value={b.size} units={{ to: (v) => v, from: (d) => Math.max(5, Math.min(1500, d)), step: 1, suffix: ' px' }} onChange={(v) => set({ size: v })} />
            <span className="ae-brush-lbl">Pressure</span>
            <Scrub value={b.pressure} units={{ to: (v) => v * 100, from: (d) => Math.max(0.01, Math.min(1, d / 100)), step: 0.5, suffix: '%' }} onChange={(v) => set({ pressure: v })} />
            <button type="button" className="ae-tbtn" onClick={() => S().setCanvasTool(null)}>Done</button>
          </span>
        );
      })()}
      {brush && (
        <span className="ae-brushbar" role="toolbar" aria-label="Paint">
          {[['brush', Brush, 'Brush'], ['eraser', Eraser, 'Eraser'], ['clone', Stamp, 'Clone stamp (Alt+click sets the source)']].map(([id, Icon, title]) => (
            <button key={id} type="button" className="ae-ticon" aria-pressed={brush.tool === id} title={title} onClick={() => setBrush({ tool: id })}><Icon className="w-3.5 h-3.5" /></button>
          ))}
          {brush.tool === 'brush' && <input type="color" className="ae-color" value={brush.color} onChange={(e) => setBrush({ color: e.target.value })} aria-label="Brush colour" />}
          <span className="ae-brush-lbl">Size</span>
          <Scrub value={brush.size} units={{ to: (v) => v, from: (d) => Math.max(1, Math.min(600, d)), step: 0.5, suffix: ' px' }} onChange={(v) => setBrush({ size: v })} />
          <span className="ae-brush-lbl">Opacity</span>
          <Scrub value={brush.opacity} units={{ to: (v) => v * 100, from: (d) => Math.max(0.05, Math.min(1, d / 100)), step: 0.5, suffix: '%' }} onChange={(v) => setBrush({ opacity: v })} />
          <span className="ae-brush-lbl">Hardness</span>
          <Scrub value={brush.hardness ?? 1} units={SHARE} onChange={(v) => setBrush({ hardness: v })} />
          <button type="button" className="ae-tbtn" title="Shape, flow, blend mode and pen pressure" onClick={(e) => {
            const pct = (key, list) => list.map((v) => ({ label: check((brush[key] ?? 1) === v, `${Math.round(v * 100)}%`), onClick: () => setBrush({ [key]: v }) }));
            openMenu(e, [
              { label: `Roundness: ${Math.round((brush.roundness ?? 1) * 100)}%`, items: pct('roundness', [1, 0.75, 0.5, 0.25, 0.1]) },
              { label: `Angle: ${brush.angle || 0}°`, disabled: (brush.roundness ?? 1) >= 1, items: [0, 30, 45, 60, 90, 120, 135, 150].map((v) => ({ label: check((brush.angle || 0) === v, `${v}°`), onClick: () => setBrush({ angle: v }) })) },
              { label: `Flow: ${Math.round((brush.flow ?? 1) * 100)}%`, items: pct('flow', [1, 0.5, 0.25, 0.1, 0.05]) },
              brush.tool !== 'eraser' && { label: `Blend: ${PAINT_BLENDS.find(([v]) => v === (brush.blend || 'source-over'))[1]}`, items: PAINT_BLENDS.map(([v, l]) => ({ label: check((brush.blend || 'source-over') === v, l), onClick: () => setBrush({ blend: v }) })) },
              { label: 'Pen pressure', items: [[undefined, 'Off'], ['size', 'Changes the size'], ['flow', 'Changes the flow'], ['both', 'Changes both']].map(([v, l]) => ({ label: check(brush.press === v, l), onClick: () => setBrush({ press: v }) })) },
            ]);
          }}>Brush…</button>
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
          <button type="button" className="ae-ticon" data-menu aria-label="3D view" title={`3D view: ${VIEWS.find(([k]) => k === view3d.kind)?.[1] || 'Active Camera'} (the export always uses the active camera)`} onClick={(e) => openMenu(e, [
            ...VIEWS.map(([k, l]) => ({ label: `${view3d.kind === k ? '✓  ' : '    '}${l}`, onClick: () => S().setPref('view3d', { ...view3d, kind: k }) })),
            '-',
            ...[[1, '1 view'], [2, '2 views'], [4, '4 views']].map(([n, l]) => ({ label: `${(S().prefs.viewCount || 1) === n ? '✓  ' : '    '}${l}`, onClick: () => S().setPref('viewCount', n) })),
          ])}>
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
        <button type="button" className="ae-ticon" aria-label="Zoom out" onClick={() => zoomTo(view.zoom / 1.5)} title="Zoom out (Alt + wheel)"><ZoomOut className="w-3.5 h-3.5" /></button>
        <input type="range" className="st-range ae-zoom" min={0} max={1} step={0.001} value={Math.log(view.zoom) / Math.log(400)} onChange={(e) => zoomTo(Math.pow(400, Number(e.target.value)))} aria-label="Timeline zoom" />
        <button type="button" className="ae-ticon" aria-label="Zoom in" onClick={() => zoomTo(view.zoom * 1.5)} title="Zoom in (Alt + wheel)"><ZoomIn className="w-3.5 h-3.5" /></button>
      </div>
    </div>
  );
}
