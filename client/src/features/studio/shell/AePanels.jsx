'use client';
/*
 * Panels of the Advanced workspace (After Effects' small panels): Info, Align, Character,
 * Paragraph, Tracker and Preview. They act on the open composition's selected layers and reuse
 * the editor's own operations (align.js, the text style helpers, the trackers, playback).
 */
import { useEffect, useState } from 'react';
import {
  AlignCenter, AlignHorizontalSpaceAround, AlignLeft, AlignRight, AlignVerticalSpaceAround, Bold, CaseUpper, ChevronFirst, ChevronLast, Crosshair,
  Italic, Pause, Play, Repeat, StepBack, StepForward, Zap,
} from 'lucide-react';
import { useStudio } from '../store';
import { clipEnd, formatTime, frameSize } from '../model';
import { align, distribute } from '../align';
import { ALIGNS, useAlign } from '../components/AlignTools';
import { activeGuide } from '../socialGuide';
import { playback } from '../actions';
import { compAt, toCompTime } from '../advanced/comp';
// the trackers are loaded when one is first used: they are large and most edits never need them
const tracking = () => import('../advanced/tracking');
const trackMotion = (...a) => tracking().then((m) => m.trackMotion(...a));
const trackCornerPin = (...a) => tracking().then((m) => m.trackCornerPin(...a));
const warpStabilize = (...a) => tracking().then((m) => m.warpStabilize(...a));
const faceTrack = (...a) => tracking().then((m) => m.faceTrack(...a));
const rotoBrushLayer = (...a) => tracking().then((m) => m.rotoBrushLayer(...a));
const trackMask = (...a) => tracking().then((m) => m.trackMask(...a));
const cameraTrack = (...a) => import('../advanced/camtrack').then((m) => m.cameraTrack(...a));
const contentAwareFill = (...a) => import('../advanced/fillLayer').then((m) => m.contentAwareFill(...a));
import { updText } from '../components/inspector/common';
import { FontPicker } from '../components/inspector/FontPicker';
import { useViewerProbe, watchViewerProbe } from '../components/Preview';
import { PaintButton, Dropdown, IconButton, ScrubbyNumber, SegmentedControl } from '../ui-kit';

const S = useStudio.getState;

function Note({ children }) {
  return <div className="ae-pnote">{children}</div>;
}

/** The open composition and its selected layers. */
function useComp() {
  const doc = useStudio((s) => s.doc);
  const path = useStudio((s) => s.compPath);
  const selection = useStudio((s) => s.selection);
  const comp = compAt(doc, path);
  const layers = selection.map((id) => comp.clips.find((c) => c.id === id)).filter(Boolean);
  return { doc, path, comp, layers };
}

// ---- Info ------------------------------------------------------------------------------------

export function InfoPanel() {
  useEffect(() => watchViewerProbe(), []);
  const info = useViewerProbe((s) => s.info);
  const { doc, comp, layers } = useComp();
  const time = useStudio((s) => s.time);
  const fps = doc.settings.fps || 30;
  const { width: W, height: H } = frameSize(doc.settings);
  const t = toCompTime(comp, time);
  const c = info?.c;
  const layer = layers[layers.length - 1];
  return (
    <div className="ae-panel ae-info">
      <div className="ae-info-top">
        <span className="ae-info-swatch" style={{ background: c ? `rgba(${c[0]},${c[1]},${c[2]},${c[3] / 255})` : 'transparent' }} />
        <dl className="ae-info-rgba">
          <dt style={{ color: '#ff6b6b' }}>R</dt><dd>{c ? c[0] : '–'}</dd>
          <dt style={{ color: '#6bdc7b' }}>G</dt><dd>{c ? c[1] : '–'}</dd>
          <dt style={{ color: '#6ba8ff' }}>B</dt><dd>{c ? c[2] : '–'}</dd>
          <dt>A</dt><dd>{c ? c[3] : '–'}</dd>
        </dl>
        <dl className="ae-info-xy">
          <dt>X</dt><dd>{info ? info.x : '–'}</dd>
          <dt>Y</dt><dd>{info ? info.y : '–'}</dd>
        </dl>
      </div>
      {!info && <Note>Point at the Composition viewer to read a pixel.</Note>}
      <div className="ae-info-rows">
        <div><span>Composition</span><b>{comp.root ? doc.name : comp.chain[comp.chain.length - 1].name}</b></div>
        <div><span>Size</span><b>{W} × {H} · {fps} fps</b></div>
        <div><span>Time</span><b className="ae-mono">{formatTime(Math.max(0, t), fps)} / {formatTime(comp.duration, fps)}</b></div>
        {layer && (
          <>
            <div><span>Layer</span><b>{layer.name || layer.kind}{layers.length > 1 ? ` (+${layers.length - 1})` : ''}</b></div>
            <div><span>In / Out</span><b className="ae-mono">{formatTime(layer.start, fps)} → {formatTime(clipEnd(layer), fps)}</b></div>
            <div><span>Duration</span><b className="ae-mono">{formatTime(clipEnd(layer) - layer.start, fps)}</b></div>
          </>
        )}
      </div>
    </div>
  );
}

// ---- Align -----------------------------------------------------------------------------------

/** Both editor modes: the Align tab beside Properties (Basic) or Character (Advanced). */
export function AlignPanel() {
  const { path } = useComp();
  const { count, to, setTo, target } = useAlign();
  const guide = useStudio((s) => !!activeGuide(s.doc));
  const off = !count || path.length > 0;
  const advanced = useStudio((s) => s.prefs.editorMode === 'advanced');
  const frame = advanced ? 'Composition' : 'Frame';
  const what = advanced ? 'layers' : 'clips';
  return (
    <div className="ae-panel">
      <div className="ae-prow">
        <span className="ae-plbl">Align {what} to</span>
        <SegmentedControl size="sm" value={to} onChange={setTo} options={[{ value: 'frame', label: frame }, ...(guide ? [{ value: 'safe', label: 'Safe area' }] : []), { value: 'selection', label: 'Selection' }]} />
      </div>
      <div className="ae-btnrow" role="group" aria-label="Align">
        {ALIGNS.map(([mode, label, Icon]) => <IconButton key={mode} icon={Icon} label={label} disabled={off} onClick={() => align(mode, target)} />)}
        <IconButton icon={Crosshair} label={target === 'safe' ? 'Centre in safe area' : `Centre in ${frame.toLowerCase()}`} disabled={off} onClick={() => align('center', target === 'safe' ? 'safe' : 'frame')} />
      </div>
      <div className="ae-plbl">Distribute {what}</div>
      <div className="ae-btnrow" role="group" aria-label="Distribute">
        <IconButton icon={AlignHorizontalSpaceAround} label={`Distribute horizontally (equal gaps, 3 or more ${what})`} disabled={off || count < 3} onClick={() => distribute('h')} />
        <IconButton icon={AlignVerticalSpaceAround} label={`Distribute vertically (equal gaps, 3 or more ${what})`} disabled={off || count < 3} onClick={() => distribute('v')} />
      </div>
      {path.length > 0 ? <Note>Align works in the project composition. Go back to it to align layers.</Note>
        : !count ? <Note>Select one or more {what}. A single one aligns to the {frame.toLowerCase()}.</Note> : null}
    </div>
  );
}

// ---- Character / Paragraph ---------------------------------------------------------------------

const WEIGHTS = [[300, 'Light'], [400, 'Regular'], [500, 'Medium'], [600, 'Semibold'], [700, 'Bold'], [800, 'Extra bold'], [900, 'Black']];

/** The selected text layer (project composition: the text style helpers edit the project's layers). */
function useTextLayer() {
  const { path, layers } = useComp();
  const clip = [...layers].reverse().find((c) => c.kind === 'text' && c.text);
  return { clip: path.length ? null : clip, nested: path.length > 0 && !!clip };
}

function TextGate({ nested, children }) {
  if (nested) return <div className="ae-panel"><Note>Edit text in the project composition, or open the text layer's own settings in Effect Controls.</Note></div>;
  return children || <div className="ae-panel"><Note>Select a text layer to style it.</Note></div>;
}

export function CharacterPanel() {
  const { clip, nested } = useTextLayer();
  if (!clip) return <TextGate nested={nested} />;
  const s = clip.text;
  const set = (k, v) => updText(clip, (c) => (c.text[k] = v), `text.${k}`);
  return (
    <div className="ae-panel">
      <FontPicker value={s.font} onPick={(family, addToDoc) => updText(clip, (c, d) => { if (c.id === clip.id) addToDoc?.(d); c.text.font = family; })} />
      <div className="ae-prow">
        <Dropdown value={s.weight} onChange={(v) => set('weight', Number(v))} ariaLabel="Font weight" options={WEIGHTS} />
      </div>
      <div className="ae-grid2">
        <label className="ae-field" title="Font size"><span>Size</span><ScrubbyNumber value={s.size} min={4} max={1000} suffix=" px" ariaLabel="Font size" onChange={(v) => set('size', v)} /></label>
        <label className="ae-field" title="Leading: the space between lines"><span>Leading</span><ScrubbyNumber value={s.lineHeight} min={0.5} max={4} step={0.05} ariaLabel="Leading" onChange={(v) => set('lineHeight', v)} /></label>
        <label className="ae-field" title="Tracking: the space between letters"><span>Tracking</span><ScrubbyNumber value={s.letterSpacing} min={-50} max={200} step={0.5} ariaLabel="Tracking" onChange={(v) => set('letterSpacing', v)} /></label>
        <label className="ae-field" title="Stroke width (0: no stroke)"><span>Stroke</span><ScrubbyNumber value={s.strokeWidth} min={0} max={60} step={0.5} suffix=" px" ariaLabel="Stroke width" onChange={(v) => set('strokeWidth', v)} /></label>
      </div>
      <div className="ae-prow">
        <span className="ae-plbl">Fill</span>
        <PaintButton value={s.color} label="Fill" allowNone={false} width={28} height={18} onChange={(v) => set('color', v)} />
        <span className="ae-plbl">Stroke</span>
        <PaintButton value={s.strokeColor} label="Stroke" allowNone={false} width={28} height={18} onChange={(v) => updText(clip, (c) => { c.text.strokeColor = v; if (!c.text.strokeWidth) c.text.strokeWidth = 4; }, 'text.strokeColor')} />
      </div>
      <div className="ae-btnrow" role="group" aria-label="Style">
        <IconButton icon={Bold} label="Bold" active={s.weight >= 700} onClick={() => set('weight', s.weight >= 700 ? 400 : 800)} />
        <IconButton icon={Italic} label="Italic" active={!!s.italic} onClick={() => set('italic', !s.italic)} />
        <IconButton icon={CaseUpper} label="All caps" active={!!s.uppercase} onClick={() => set('uppercase', !s.uppercase)} />
      </div>
    </div>
  );
}

export function ParagraphPanel() {
  const { clip, nested } = useTextLayer();
  if (!clip) return <TextGate nested={nested} />;
  const s = clip.text;
  const set = (k, v) => updText(clip, (c) => (c.text[k] = v), `text.${k}`);
  return (
    <div className="ae-panel">
      <div className="ae-btnrow" role="group" aria-label="Alignment">
        <IconButton icon={AlignLeft} label="Left align text" active={s.align === 'left'} onClick={() => set('align', 'left')} />
        <IconButton icon={AlignCenter} label="Centre text" active={s.align === 'center'} onClick={() => set('align', 'center')} />
        <IconButton icon={AlignRight} label="Right align text" active={s.align === 'right'} onClick={() => set('align', 'right')} />
      </div>
      <div className="ae-prow">
        <span className="ae-plbl">Text</span>
        <SegmentedControl size="sm" value={s.box ? 'box' : 'point'} onChange={(v) => set('box', v === 'box')}
          options={[{ value: 'point', label: 'Point' }, { value: 'box', label: 'Paragraph box' }]} />
      </div>
      {s.box && (
        <>
          <div className="ae-grid2">
            <label className="ae-field"><span>Width</span><ScrubbyNumber value={s.boxW} min={40} max={4000} ariaLabel="Box width" onChange={(v) => set('boxW', Math.round(v))} /></label>
            <label className="ae-field"><span>Height</span><ScrubbyNumber value={s.boxH} min={20} max={4000} ariaLabel="Box height" onChange={(v) => set('boxH', Math.round(v))} /></label>
          </div>
          <div className="ae-prow">
            <span className="ae-plbl">Fit</span>
            <Dropdown value={s.boxFit || 'shrink'} onChange={(v) => set('boxFit', v)} ariaLabel="Fit text in the box"
              options={[['shrink', 'Shrink text to fit'], ['height', 'Grow the box'], ['none', 'Overflow']]} />
          </div>
          <div className="ae-prow">
            <span className="ae-plbl">Vertical</span>
            <SegmentedControl size="sm" value={s.vAlign || 'middle'} onChange={(v) => set('vAlign', v)}
              options={[{ value: 'top', label: 'Top' }, { value: 'middle', label: 'Middle' }, { value: 'bottom', label: 'Bottom' }]} />
          </div>
        </>
      )}
    </div>
  );
}

// ---- Tracker ---------------------------------------------------------------------------------

export function TrackerPanel() {
  const { layers } = useComp();
  const footage = layers.find((c) => c.kind === 'video');
  const other = layers.find((c) => c !== footage && c.kind !== 'audio');
  const [smooth, setSmooth] = useState(50);
  const off = !footage;
  const masks = footage?.masks || [];
  return (
    <div className="ae-panel">
      <div className="ae-prow"><span className="ae-plbl">Source</span><b className="ae-pval">{footage ? footage.name || 'Video layer' : 'None: select a video layer'}</b></div>
      <div className="ae-plbl">Motion</div>
      <div className="ae-actions">
        <button type="button" className="st-btn sm" disabled={off} onClick={() => trackMotion(footage.id)}>Track Motion</button>
        <button type="button" className="st-btn sm" disabled={off} onClick={() => trackMotion(footage.id, true)} title="Position, rotation and scale from two points">Two-point</button>
        <button type="button" className="st-btn sm" disabled={off} onClick={() => trackCornerPin(footage.id, other?.id)} title={other ? `Pin “${other.name || other.kind}” onto a tracked plane` : 'Pin a new solid onto a tracked plane'}>Corner pin</button>
        <button type="button" className="st-btn sm" disabled={off} onClick={() => cameraTrack(footage.id)} title="Solve the camera, then place layers on the tracked points">Track Camera</button>
      </div>
      <div className="ae-prow">
        <button type="button" className="st-btn sm" disabled={off} onClick={() => warpStabilize(footage.id, smooth)}>Warp Stabilize</button>
        <span className="ae-plbl">Smoothness</span>
        <ScrubbyNumber value={smooth} min={5} max={100} suffix="%" ariaLabel="Stabilizer smoothness" onChange={(v) => setSmooth(Math.round(v))} />
      </div>
      <div className="ae-plbl">Subject</div>
      <div className="ae-actions">
        <button type="button" className="st-btn sm" disabled={off} onClick={() => faceTrack(footage.id, 'outline')}>Face outline</button>
        <button type="button" className="st-btn sm" disabled={off} onClick={() => faceTrack(footage.id, 'features')}>Face features</button>
        <button type="button" className="st-btn sm" disabled={off} onClick={() => rotoBrushLayer(footage.id)}>Roto Brush</button>
      </div>
      {footage && <div className="ae-plbl">Masks</div>}
      {footage && !masks.length && <Note>Draw a mask on the layer (Pen tool in its Masks group) to track it or fill what it covers.</Note>}
      {masks.map((m) => (
        <div key={m.id} className="ae-prow">
          <b className="ae-pval">{m.name}</b>
          <button type="button" className="st-btn sm" onClick={() => trackMask(footage.id, m.id)}>Track</button>
          <button type="button" className="st-btn sm" onClick={() => contentAwareFill(footage.id, m.id, { method: 'object' })} title="Content-Aware Fill: remove what the mask covers, from other frames">Fill</button>
        </div>
      ))}
    </div>
  );
}

// ---- Preview (playback settings) ----------------------------------------------------------------

export function PreviewPanel() {
  const playing = useStudio((s) => s.playing);
  const prefs = useStudio((s) => s.prefs);
  const advanced = prefs.editorMode === 'advanced';
  return (
    <div className="ae-panel">
      <div className="ae-btnrow ae-transport" role="group" aria-label="Playback">
        <IconButton icon={ChevronFirst} label="First frame (Home)" onClick={playback.toStart} />
        <IconButton icon={StepBack} label="Previous frame (←)" onClick={() => playback.step(-1)} />
        <IconButton icon={playing ? Pause : Play} label={playing ? 'Pause (Space)' : 'Play (Space)'} onClick={playback.toggle} />
        <IconButton icon={StepForward} label="Next frame (→)" onClick={() => playback.step(1)} />
        <IconButton icon={ChevronLast} label="Last frame (End)" onClick={playback.toEnd} />
        <IconButton icon={Repeat} label="Loop (\)" active={!!prefs.loop} onClick={() => S().setPref('loop', !prefs.loop)} />
        {advanced && <IconButton icon={Zap} label="RAM preview: render the work area ahead, then play it in real time (Numpad 0)" onClick={() => window.dispatchEvent(new Event('studio:ram-preview'))} />}
      </div>
      <div className="ae-prow">
        <span className="ae-plbl">Frame rate</span>
        <Dropdown value={String(prefs.previewFps)} onChange={(v) => S().setPref('previewFps', v === 'smooth' || v === 'project' ? v : Number(v))} ariaLabel="Preview frame rate"
          options={[['smooth', 'Smooth (screen rate)'], ['60', '60 fps'], ['project', 'Composition rate']]} />
      </div>
      <div className="ae-prow">
        <span className="ae-plbl">Resolution</span>
        <Dropdown value={String(prefs.quality ?? 'auto')} onChange={(v) => S().setPref('quality', v === 'auto' ? 'auto' : Number(v))} ariaLabel="Playback resolution"
          options={[['auto', 'Auto'], ['1', 'Full'], ['0.5', 'Half'], [String(1 / 3), 'Third'], ['0.25', 'Quarter']]} />
      </div>
      <div className="ae-prow">
        <span className="ae-plbl">When paused</span>
        <Dropdown value={String(prefs.pausedQuality ?? 1)} onChange={(v) => S().setPref('pausedQuality', Number(v))} ariaLabel="Paused resolution"
          options={[['1', 'Full'], ['0.5', 'Half']]} />
      </div>
      <label className="ae-check-row">
        <input type="checkbox" checked={!!prefs.hqPlayback} onChange={(e) => S().setPref('hqPlayback', e.target.checked)} />
        High quality playback
      </label>
    </div>
  );
}
