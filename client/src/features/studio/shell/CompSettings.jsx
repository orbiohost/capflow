'use client';
/*
 * Composition Settings (After Effects' Composition > Composition Settings): the project
 * composition's name, frame size, frame rate, background, motion blur shutter and colour depth.
 * Changes apply as you make them (one undo step each), like the rest of the editor.
 */
import { useStudio } from '../store';
import { ASPECTS, FRAME_RATES, RESOLUTIONS, formatTime, frameSize, isCustomCanvas, projectDuration, setAspect, setCanvasSize } from '../model';
import { CanvasSizeFields } from '../components/inspector/CanvasSizeFields';
import { Btn, Modal } from '../components/ui';
import { PaintButton, Dropdown, ScrubbyNumber, SegmentedControl } from '../ui-kit';

const S = useStudio.getState;
const ASPECT_NAMES = { '16:9': 'Landscape 16:9', '9:16': 'Vertical 9:16', '1:1': 'Square 1:1', '4:5': 'Portrait 4:5', '4:3': 'Classic 4:3', '21:9': 'Cinema 21:9' };

export function CompSettingsDialog({ onClose }) {
  const doc = useStudio((s) => s.doc);
  const nested = useStudio((s) => s.compPath.length > 0);
  const st = doc.settings;
  const { width, height } = frameSize(st);
  const custom = isCustomCanvas(st);
  const set = (fn, key) => S().commit(fn, key);
  return (
    <Modal title="Composition Settings" onClose={onClose} width={460} footer={<><span className="flex-1" /><Btn variant="primary" onClick={onClose}>Done</Btn></>}>
      <div className="cs-form">
        {nested && <p className="cs-note">These are the project composition's settings. A pre-comp takes its size from the project.</p>}
        <label className="cs-row">
          <span>Name</span>
          <input className="st-input" value={doc.name} aria-label="Composition name" onChange={(e) => set((d) => (d.name = e.target.value), 'name')} />
        </label>
        <div className="cs-row">
          <span>Frame</span>
          <Dropdown value={custom ? 'custom' : st.aspect} ariaLabel="Aspect ratio"
            onChange={(v) => set((d) => (v === 'custom' ? setCanvasSize(d.settings, width, height) : setAspect(d.settings, v)))}
            options={[...Object.keys(ASPECTS).map((a) => [a, ASPECT_NAMES[a] || a]), ['custom', 'Custom size (px)']]} />
        </div>
        {custom ? (
          <div className="cs-row" style={{ alignItems: 'flex-start' }}>
            <span>Pixels</span>
            <div style={{ flex: 1, minWidth: 0 }}><CanvasSizeFields settings={st} commit={set} /></div>
          </div>
        ) : (
          <div className="cs-row">
            <span>Resolution</span>
            <SegmentedControl size="sm" value={st.resolution} onChange={(v) => set((d) => (d.settings.resolution = v))}
              options={Object.keys(RESOLUTIONS).map((r) => ({ value: r, label: r }))} />
          </div>
        )}
        <div className="cs-row">
          <span>Size</span>
          <b className="cs-val">{width} × {height} px · square pixels</b>
        </div>
        <div className="cs-row">
          <span>Frame rate</span>
          <SegmentedControl size="sm" value={st.fps} onChange={(v) => set((d) => (d.settings.fps = v))}
            options={FRAME_RATES.map((f) => ({ value: f, label: `${f}` }))} />
          <span className="cs-unit">fps</span>
        </div>
        <div className="cs-row">
          <span>Duration</span>
          <b className="cs-val">{formatTime(projectDuration(doc), st.fps)} <span className="cs-unit">(follows the last layer)</span></b>
        </div>
        <div className="cs-row">
          <span>Background</span>
          <PaintButton value={st.background || '#000000'} allowNone={false} width={40} height={22} label="Background" onChange={(v) => set((d) => (d.settings.background = v), 'bg')} />
        </div>
        <div className="cs-row">
          <span>Shutter angle</span>
          <ScrubbyNumber value={st.shutterAngle ?? 180} min={0} max={720} step={1} suffix="°" ariaLabel="Motion blur shutter angle"
            onChange={(v) => set((d) => (d.settings.shutterAngle = Math.round(v)), 'shutter')} />
          <span className="cs-unit">motion blur for layers with it switched on</span>
        </div>
        <div className="cs-row">
          <span>Colour depth</span>
          <SegmentedControl size="sm" value={st.bitDepth || 8} onChange={(v) => set((d) => (d.settings.bitDepth = v))}
            options={[8, 16, 32].map((b) => ({ value: b, label: `${b} bpc` }))} />
        </div>
      </div>
    </Modal>
  );
}
