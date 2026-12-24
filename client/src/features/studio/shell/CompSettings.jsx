'use client';
/*
 * Composition Settings (After Effects' Composition > Composition Settings): the project
 * composition's name, frame size, frame rate, background, motion blur shutter and colour depth.
 * Changes apply as you make them (one undo step each), like the rest of the editor.
 */
import { useState } from 'react';
import { useStudio } from '../store';
import { compAt, compDuration, compFrame, setCompFrame } from '@framity/shared/studio/comps';
import { FrameRatePicker } from '../components/FrameRatePicker';
import { ASPECTS, RESOLUTIONS, contentEnd, formatTime, frameSize, isCustomCanvas, projectDuration, setAspect, setCanvasSize } from '../model';
import { CanvasSizeFields } from '../components/inspector/CanvasSizeFields';
import { Btn, Modal } from '../components/ui';
import { selectionBounds } from '../precompose';
import { VIEWS } from '@framity/shared/studio/footage';
import { PaintButton, Dropdown, ScrubbyNumber, SegmentedControl } from '../ui-kit';
import { Switch } from '../components/inspector/controls';

const S = useStudio.getState;
const ASPECT_NAMES = { '16:9': 'Landscape 16:9', '9:16': 'Vertical 9:16', '1:1': 'Square 1:1', '4:5': 'Portrait 4:5', '4:3': 'Classic 4:3', '21:9': 'Cinema 21:9' };

export function CompSettingsDialog({ onClose }) {
  const doc = useStudio((s) => s.doc);
  const nested = useStudio((s) => s.compPath.length > 0);
  const advanced = useStudio((s) => s.prefs.editorMode === 'advanced');
  const st = doc.settings;
  const { width, height } = frameSize(st);
  const custom = isCustomCanvas(st);
  const set = (fn, key) => S().commit(fn, key);
  return (
    <Modal title={advanced ? 'Composition settings' : 'Sequence settings'} onClose={onClose} width={460} footer={<><span className="flex-1" /><Btn variant="primary" onClick={onClose}>Done</Btn></>}>
      <div className="cs-form">
        {nested && <PrecompSize width={width} height={height} />}
        <CompTiming nested={nested} fps={st.fps} />
        {nested && <p className="cs-note">The settings below are the project composition's. A pre-comp works on the project's canvas; its size above is the part of it that shows.</p>}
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
          <FrameRatePicker value={st.fps} onChange={(v) => set((d) => (d.settings.fps = v))} />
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
          <SegmentedControl size="sm" value={st.bitDepth || 8} onChange={(v) => set((d) => { d.settings.bitDepth = v; d.settings.floatLayers = v > 8; })}
            options={[8, 16, 32].map((b) => ({ value: b, label: `${b} bpc` }))} />
          <span className="cs-unit">{st.floatLayers ? 'light brighter than white is kept' : ''}</span>
        </div>
        <div className="cs-row">
          <span>Blend in linear light</span>
          <Switch checked={!!st.linearBlend} onChange={(v) => set((d) => (d.settings.linearBlend = v))} label="Blend in linear light" />
          <span className="cs-unit">glows, blurs and see-through edges mix like real light</span>
        </div>
        <div className="cs-row">
          <span>Film look</span>
          <SegmentedControl size="sm" value={st.view || ''} onChange={(v) => set((d) => { if (v) d.settings.view = v; else delete d.settings.view; })}
            options={VIEWS.map(([value, label]) => ({ value, label }))} />
        </div>
      </div>
    </Modal>
  );
}

/** The length of the open composition, and for a pre-comp its own frame rate and protected parts. */
function CompTiming({ nested, fps }) {
  const doc = useStudio((s) => s.doc);
  const path = useStudio((s) => s.compPath);
  const comp = compAt(doc, path), h = comp.holder;
  const fixed = nested ? !!h.fixed : doc.settings.length > 0;
  const length = nested ? compDuration(h) : projectDuration(doc);
  const rate = h.fps || fps;
  const change = (fn, key) => S().commit((d) => fn(nested ? compAt(d, path).holder : d), key);
  const setLength = (v, key) => change((x) => {
    if (nested) {
      x.fixed = v != null || undefined;
      x.duration = v ?? Math.max(contentEnd(x), 0.1);
    } else if (v == null) delete x.settings.length;
    else x.settings.length = v;
  }, key);
  const parts = (nested && h.protect) || [];
  const setParts = (list, key) => change((x) => { x.protect = list.length ? list : undefined; }, key);
  const work = h.workArea;
  return (
    <>
      <div className="cs-row">
        <span>{nested ? 'Pre-comp length' : 'Duration'}</span>
        <SegmentedControl size="sm" value={fixed ? 'fixed' : 'auto'} ariaLabel="Length"
          onChange={(v) => setLength(v === 'fixed' ? Math.round(length * rate) / rate || 5 : null)}
          options={[{ value: 'auto', label: 'Last layer', title: 'As long as its layers' }, { value: 'fixed', label: 'Fixed' }]} />
        {fixed
          ? <ScrubbyNumber value={length} min={1 / rate} max={36000} step={0.1} precision={2} suffix=" s" ariaLabel="Length in seconds" onChange={(v) => setLength(Math.max(1, Math.round(v * rate)) / rate, 'complen')} />
          : <b className="cs-val">{formatTime(length, rate)}</b>}
      </div>
      {nested && (
        <div className="cs-row">
          <span>Pre-comp frame rate</span>
          <SegmentedControl size="sm" value={h.fps ? 'own' : 'same'} ariaLabel="Pre-comp frame rate" onChange={(v) => change((x) => { x.fps = v === 'own' ? 12 : undefined; })}
            options={[{ value: 'same', label: 'As the project' }, { value: 'own', label: 'Its own' }]} />
          {!!h.fps && <FrameRatePicker value={h.fps} onChange={(v) => change((x) => { x.fps = v; })} />}
        </div>
      )}
      {nested && (
        <div className="cs-row" style={{ alignItems: 'flex-start' }}>
          <span>Protected parts</span>
          <div className="cs-parts">
            {parts.map((p, i) => (
              <div key={i} className="cs-part">
                <ScrubbyNumber value={p.start} min={0} max={p.end - 0.05} step={0.05} precision={2} suffix=" s" ariaLabel="Protected from" onChange={(v) => setParts(parts.map((q, j) => (j === i ? { ...q, start: v } : q)), `prot${i}`)} />
                <span className="cs-unit">to</span>
                <ScrubbyNumber value={p.end} min={p.start + 0.05} max={length} step={0.05} precision={2} suffix=" s" ariaLabel="Protected until" onChange={(v) => setParts(parts.map((q, j) => (j === i ? { ...q, end: v } : q)), `prot${i}`)} />
                <Btn size="sm" variant="ghost" onClick={() => setParts(parts.filter((_, j) => j !== i))}>Remove</Btn>
              </div>
            ))}
            <div className="cs-part">
              <Btn size="sm" onClick={() => setParts([...parts, { start: 0, end: Math.min(1, length / 3) }])}>+ Intro</Btn>
              <Btn size="sm" onClick={() => setParts([...parts, { start: length - Math.min(1, length / 3), end: length }])}>+ Outro</Btn>
              {work && <Btn size="sm" onClick={() => setParts([...parts, { start: work.start, end: work.end }])}>+ Work area</Btn>}
            </div>
            <span className="cs-unit">These keep their speed when a clip of this pre-comp is made longer or shorter; the rest stretches to fit. Sound inside is not stretched.</span>
          </div>
        </div>
      )}
    </>
  );
}

// the 9 points a resized pre-comp can grow from (After Effects' anchor grid)
const ANCHORS = [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [0.5, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1]];

/** The open pre-comp's size: the whole canvas, or a window of it in pixels. */
function PrecompSize({ width: W, height: H }) {
  const holder = useStudio((s) => compAt(s.doc, s.compPath).holder);
  const compId = useStudio((s) => compAt(s.doc, s.compPath).chain.at(-1)?.compId);
  const f = compFrame(holder);
  const [anchor, setAnchor] = useState(4);
  const [draft, setDraft] = useState({});
  if (!compId) return null;
  const cur = f ? { x: Math.round(f.x * W), y: Math.round(f.y * H), w: Math.round(f.w * W), h: Math.round(f.h * H) } : { x: 0, y: 0, w: W, h: H };
  const apply = (next) => S().commit((d) => setCompFrame(d, compId, next, { w: W, h: H }));
  // After Effects' "Crop Comp to Region of Interest", from what the layers cover (and where their
  // position and scale keyframes take them), measured on the frame the viewer drew last
  const fitLayers = () => {
    const st = S();
    const comp = compAt(st.doc, st.compPath);
    const ids = comp.clips.filter((c) => c.kind !== 'audio' && !c.hidden && !c.guide).map((c) => c.id);
    const b = selectionBounds({ settings: st.doc.settings, clips: comp.clips }, ids, { animation: true, padding: 0 });
    if (!b) return st.notify('Move the playhead to where the layers show, then try again.', 'error');
    apply({ x: b.x, y: b.y, w: b.w, h: b.h });
  };
  // resize around the chosen anchor, slid back inside the canvas
  const resize = (w, h) => {
    w = Math.min(W, Math.max(2, Math.round(w)));
    h = Math.min(H, Math.max(2, Math.round(h)));
    const [ax, ay] = ANCHORS[anchor];
    const x = Math.min(W - w, Math.max(0, Math.round(cur.x + (cur.w - w) * ax)));
    const y = Math.min(H - h, Math.max(0, Math.round(cur.y + (cur.h - h) * ay)));
    apply({ x, y, w, h });
  };
  const field = (key, label) => (
    <label className="pc-px">
      <span>{label}</span>
      <input
        inputMode="numeric"
        aria-label={key === 'w' ? 'Pre-comp width in pixels' : 'Pre-comp height in pixels'}
        value={draft[key] ?? String(cur[key])}
        onFocus={(e) => (setDraft({ ...draft, [key]: String(cur[key]) }), requestAnimationFrame(() => e.target.select()))}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value.replace(/[^\d]/g, '') })}
        onBlur={() => {
          const n = parseInt(draft[key], 10);
          setDraft({});
          if (Number.isFinite(n) && n !== cur[key]) resize(key === 'w' ? n : cur.w, key === 'h' ? n : cur.h);
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      <em>px</em>
    </label>
  );
  return (
    <>
      <div className="cs-row">
        <span>Pre-comp size</span>
        <SegmentedControl size="sm" value={f ? 'custom' : 'canvas'} ariaLabel="Pre-comp size"
          onChange={(v) => (v === 'canvas' ? apply(null) : v === 'layers' ? fitLayers() : resize(W / 2, H / 2))}
          options={[{ value: 'canvas', label: 'Canvas' }, { value: 'layers', label: 'Its layers', title: 'Just the area its layers cover' }, { value: 'custom', label: 'Custom' }]} />
      </div>
      {f && (
        <div className="cs-row" style={{ alignItems: 'flex-start' }}>
          <span>Window</span>
          <div className="cs-win">
            <div className="pc-row">{field('w', 'W')}<span className="pc-x">×</span>{field('h', 'H')}</div>
            <div className="cs-anchor" role="radiogroup" aria-label="Grow from">
              {ANCHORS.map((_, i) => (
                <button key={i} type="button" role="radio" aria-checked={anchor === i} data-on={anchor === i || undefined} onClick={() => setAnchor(i)} title="Resizing keeps this point in place" />
              ))}
            </div>
            <span className="cs-unit">at {cur.x}, {cur.y} on the {W} × {H} canvas</span>
            <Btn size="sm" variant="ghost" onClick={fitLayers} title="Fit the pre-comp to what its layers cover">Fit to its layers</Btn>
          </div>
        </div>
      )}
    </>
  );
}
