'use client';
/*
 * Panels of the Advanced workspace (After Effects' small panels): Info, Tracker and
 * Preview. They act on the open composition's selected layers and reuse the editor's own operations
 * (the trackers).
 */
import { useEffect, useState } from 'react';
import {
  Aperture, Brush, CloudFog, Crosshair, Frame, Hand, Lightbulb, Maximize2, PersonStanding, ScanFace, Smile, Video, Waypoints, Zap,
} from 'lucide-react';
import { useOpenStudio as useStudio, useShownTime } from '../store';
import { clipEnd, formatTime, frameSize, fpsLabel } from '../model';
import { compAt, toCompTime } from '../advanced/comp';
// the trackers are loaded when one is first used: they are large and most edits never need them
const tracking = () => import('../advanced/tracking');
const trackMotion = (...a) => tracking().then((m) => m.trackMotion(...a));
const trackCornerPin = (...a) => tracking().then((m) => m.trackCornerPin(...a));
const warpStabilize = (...a) => tracking().then((m) => m.warpStabilize(...a));
const faceTrack = (...a) => tracking().then((m) => m.faceTrack(...a));
const aiVideo = () => import('../advanced/aiVideo');
const pickRoto = (id) => import('../advanced/roto').then((m) => m.pickRoto(id));
const rotoBrushLayer = (...a) => tracking().then((m) => m.rotoBrushLayer(...a));
const maskMenu = (e, footage, m, other) => {
  const at = { clientX: e.clientX, clientY: e.clientY, preventDefault() {}, stopPropagation() {} };
  tracking().then(({ trackMaskItems }) => openMenu(at, trackMaskItems(footage, m, other)));
};
const cameraTrack = (...a) => import('../advanced/camtrack').then((m) => m.cameraTrack(...a));
const contentAwareFill = (...a) => import('../advanced/fillLayer').then((m) => m.contentAwareFill(...a));
import { Slider, openMenu } from '../components/ui';
import { Card, SwitchRow } from '../components/inspector/controls';
import { useViewerProbe, watchViewerProbe } from '../components/Preview';
import { Dropdown } from '../ui-kit';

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
  const time = useShownTime();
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
        <div><span>Size</span><b>{W} × {H} · {fpsLabel(fps)} fps</b></div>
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

// ---- Tracker ---------------------------------------------------------------------------------

/** One tool: icon, name, and what it does in a few words. */
function Tool({ icon: Icon, name, hint, off, onClick }) {
  return (
    <button type="button" className="ae-tool" disabled={off} onClick={onClick}>
      <Icon className="ae-tool-icon" strokeWidth={1.5} />
      <span className="ae-tool-text"><b>{name}</b><span>{hint}</span></span>
    </button>
  );
}

/** In four groups, by what you want to do: follow something, steady the shot, cut something out, use its depth. */
export function TrackerPanel() {
  const { layers } = useComp();
  const footage = layers.find((c) => c.kind === 'video');
  const other = layers.find((c) => c !== footage && c.kind !== 'audio');
  const [smooth, setSmooth] = useState(50);
  const [method, setMethod] = useState('move');
  const [rolling, setRolling] = useState(false);
  const off = !footage;
  const masks = footage?.masks || [];
  const depth = (fx) => () => aiVideo().then((m) => m.depthMap(footage.id, fx));
  return (
    <div className="st-cards ae-tracker">
      <div className="ae-prow"><span className="ae-plbl">Source</span><b className="ae-pval">{footage ? footage.name || 'Video layer' : 'None: select a video layer'}</b></div>
      <Card id="tracker.follow" title="Follow" defaultOpen info="Follow something in the video, so text or a picture can move with it.">
        <Tool icon={Crosshair} name="Track motion" hint="One point: things move with it" off={off} onClick={() => trackMotion(footage.id)} />
        <Tool icon={Waypoints} name="Track two points" hint="Follows turning and size too" off={off} onClick={() => trackMotion(footage.id, true)} />
        <Tool icon={Frame} name="Corner pin" hint={other ? `Puts “${other.name || other.kind}” on a screen or sign` : 'Puts a layer on a screen or sign'} off={off} onClick={() => trackCornerPin(footage.id, other?.id)} />
        <Tool icon={ScanFace} name="Face points" hint="Follows eyes, nose and mouth" off={off} onClick={() => faceTrack(footage.id, 'features')} />
      </Card>
      <Card id="tracker.steady" title="Steady" defaultOpen info="Takes the shake out of handheld video.">
        <Slider label="Smoothness" value={smooth} min={5} max={100} step={1} suffix="%" onChange={(v) => setSmooth(Math.round(v))} rest={50} />
        <div className="st-row">
          <span className="st-name">Method</span>
          <Dropdown className="flex-1" value={method} onChange={setMethod} ariaLabel="Stabilizer method" options={[['move', 'Position, turn, size'], ['perspective', 'Perspective'], ['mesh', 'Mesh (near and far apart)']]} />
        </div>
        {method !== 'move' && <SwitchRow label="Straighten leaning lines" info="Repairs rolling shutter: upright things that lean when a phone camera moves fast." checked={rolling} onChange={setRolling} />}
        <Tool icon={Hand} name="Stabilize" hint="Smooths the camera's movement" off={off} onClick={() => warpStabilize(footage.id, smooth, null, { method, rolling: rolling && method !== 'move' ? 50 : 0 })} />
      </Card>
      <Card id="tracker.cut" title="Cut out" defaultOpen info="Separate a person or thing from the background, or remove it from the shot.">
        <Tool icon={Brush} name="Roto brush" hint="Paint on it to cut it out of every frame" off={off} onClick={() => pickRoto(footage.id)} />
        <Tool icon={PersonStanding} name="Subject outline" hint="One click: an animated mask" off={off} onClick={() => rotoBrushLayer(footage.id)} />
        <Tool icon={Smile} name="Face outline" hint="A mask that follows the face" off={off} onClick={() => faceTrack(footage.id, 'outline')} />
        {footage && !masks.length && <Note>Draw a mask on the layer (Pen tool in its Masks group) to track it or to remove what it covers.</Note>}
        {masks.map((m) => (
          <div key={m.id} className="ae-prow">
            <b className="ae-pval">{m.name}</b>
            <button type="button" className="st-btn sm" onClick={(e) => maskMenu(e, footage, m, other)} title="Follow the surface under this mask, or put a layer on it">Track…</button>
            <button type="button" className="st-btn sm" onClick={() => contentAwareFill(footage.id, m.id, { method: 'object' })} title="Content-aware fill: removes what the mask covers, using other frames">Remove</button>
          </div>
        ))}
      </Card>
      <Card id="tracker.depth" title="Depth" defaultOpen info="Works out how near and far everything is. This takes a while the first time, then the result is kept.">
        <Tool icon={Video} name="Track camera" hint="Place layers inside the scene" off={off} onClick={() => cameraTrack(footage.id)} />
        <Tool icon={Aperture} name="Depth blur" hint="Blurs what is far away" off={off} onClick={depth('depthBlur')} />
        <Tool icon={CloudFog} name="Fog" hint="Thicker with distance" off={off} onClick={depth('depthFog')} />
        <Tool icon={Lightbulb} name="Relight" hint="Adds a light to the scene" off={off} onClick={depth('depthLight')} />
        <Tool icon={Maximize2} name="Upscale 2×" hint="Twice the size, with sharper detail" off={off} onClick={() => aiVideo().then((m) => m.upscaleLayer(footage.id, 2))} />
      </Card>
    </div>
  );
}

// ---- Preview (playback settings) ----------------------------------------------------------------

export function PreviewPanel() {
  const prefs = useStudio((s) => s.prefs);
  return (
    <div className="ae-panel">
      {/* play, step and loop are under the viewer */}
      <button type="button" className="st-btn sm" title="Renders from the playhead, then plays in real time (Enter or Numpad 0)" onClick={() => window.dispatchEvent(new Event('studio:ram-preview'))}>
        <Zap className="w-3.5 h-3.5" />RAM preview
      </button>
      <div className="ae-prow">
        <span className="ae-plbl">Frame rate</span>
        <Dropdown value={String(prefs.previewFps)} onChange={(v) => S().setPref('previewFps', v === 'auto' || v === 'smooth' || v === 'project' ? v : Number(v))} ariaLabel="Preview frame rate"
          options={[['auto', 'Auto'], ['smooth', 'Smooth (screen rate)'], ['60', '60 fps'], ['project', 'Composition rate']]} />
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
