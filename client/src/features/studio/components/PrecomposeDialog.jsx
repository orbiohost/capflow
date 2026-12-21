'use client';

/*
 * The Pre-compose dialog (After Effects' Pre-compose, Premiere's Nest): the new composition's name,
 * its size (the whole canvas, the selected layers' bounds, or a size in pixels) and its timing.
 *
 *   const choice = await askPrecompose({ doc, ids, name });   // null when cancelled
 *   choice = { name, frame (pixels on the canvas, or null: the whole canvas), keepTiming, open }
 *
 * The last choices are remembered (prefs.precompose).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { Crop, Frame, Maximize, Scan } from 'lucide-react';
import { useStudio } from '../store';
import { frameSize } from '../model';
import { selectionBounds, windowAround } from '../precompose';
import { Btn, Modal } from './ui';

const useAsk = create((set) => ({
  req: null,
  open: (req) => new Promise((resolve) => set({ req: { ...req, resolve } })),
  close: () => set({ req: null }),
}));

export function askPrecompose(req) {
  return useAsk.getState().open(req);
}

export function PrecomposeHost() {
  const req = useAsk((s) => s.req);
  return req ? <PrecomposeDialog key={req.ids.join()} req={req} /> : null;
}

const DEFAULTS = { size: 'canvas', animation: true, padding: 0, keepTiming: false, open: false, w: 1080, h: 1080 };

/** The canvas with the composition's window in it, as a small picture. */
function Diagram({ W, H, win, on }) {
  const k = Math.min(64 / W, 40 / H);
  const w = W * k, h = H * k, ox = (72 - w) / 2, oy = (46 - h) / 2;
  return (
    <svg width="72" height="46" viewBox="0 0 72 46" aria-hidden="true" className="pc-diagram">
      <rect x={ox} y={oy} width={w} height={h} rx="2.5" className="pc-dg-canvas" />
      {win && <rect x={ox + win.x * k} y={oy + win.y * k} width={Math.max(2, win.w * k)} height={Math.max(2, win.h * k)} rx="1.5" className="pc-dg-win" data-on={on || undefined} />}
    </svg>
  );
}

function PxField({ label, value, min = 2, max, onChange, ariaLabel }) {
  const [draft, setDraft] = useState(null);
  const commit = () => {
    if (draft == null) return;
    const n = parseInt(draft, 10);
    setDraft(null);
    if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
  };
  return (
    <label className="pc-px">
      <span>{label}</span>
      <input
        inputMode="numeric"
        aria-label={ariaLabel || (label === 'W' ? 'Width in pixels' : 'Height in pixels')}
        value={draft ?? String(value)}
        onFocus={(e) => (setDraft(String(value)), requestAnimationFrame(() => e.target.select()))}
        onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, ''))}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      <em>px</em>
    </label>
  );
}

function PrecomposeDialog({ req }) {
  const { doc, ids } = req;
  const saved = useStudio((s) => s.prefs.precompose);
  const [o, setO] = useState(() => ({ ...DEFAULTS, ...(saved || {}) }));
  const set = (patch) => setO((cur) => ({ ...cur, ...patch }));
  const [name, setName] = useState(req.name);
  const nameRef = useRef(null);
  const { width: W, height: H } = frameSize(doc.settings);
  const taken = useMemo(() => new Set((useStudio.getState().doc?.comps || []).map((e) => e.name)), []);
  const nameError = !name.trim() ? 'Give it a name' : taken.has(name.trim()) ? 'Another composition has that name' : null;

  const bounds = useMemo(() => selectionBounds(doc, ids, { animation: o.animation, padding: o.padding }), [doc, ids, o.animation, o.padding]);
  // where a custom size sits: around the layers, or in the middle of the canvas
  const centre = bounds ? [bounds.x + bounds.w / 2, bounds.y + bounds.h / 2] : [W / 2, H / 2];
  const custom = windowAround(centre[0], centre[1], Math.min(o.w, W), Math.min(o.h, H), W, H);
  const size = o.size === 'layer' && !bounds ? 'canvas' : o.size;
  const win = size === 'layer' ? bounds : size === 'custom' ? custom : null;

  useEffect(() => {
    requestAnimationFrame(() => nameRef.current?.select());
  }, []);

  const finish = (ok) => {
    useAsk.getState().close();
    if (!ok) return req.resolve(null);
    useStudio.getState().setPref('precompose', { size: o.size, animation: o.animation, padding: o.padding, keepTiming: o.keepTiming, open: o.open, w: o.w, h: o.h });
    req.resolve({ name: name.trim(), frame: win ? { x: win.x, y: win.y, w: win.w, h: win.h } : null, ref: { w: W, h: H }, keepTiming: o.keepTiming, open: o.open });
  };
  const submit = () => !nameError && finish(true);

  const cards = [
    { id: 'canvas', Icon: Maximize, title: 'Canvas size', dims: `${W} × ${H}`, win: { x: 0, y: 0, w: W, h: H }, about: 'The composition is as big as the canvas, as before.' },
    {
      id: 'layer', Icon: Scan, title: 'Layer bounds', disabled: !bounds,
      dims: bounds ? `${bounds.w} × ${bounds.h}` : 'Not on screen',
      win: bounds, about: bounds ? 'Just the area the selected layers cover.' : 'Move the playhead to where the layers show to measure them.',
    },
    { id: 'custom', Icon: Crop, title: 'Custom size', dims: `${custom.w} × ${custom.h}`, win: custom, about: 'A size in pixels, centred on the layers.' },
  ];
  const n = ids.length;

  return (
    <Modal
      title="Pre-compose"
      onClose={() => finish(false)}
      width={560}
      footer={
        <>
          <span className="pc-foot-note">{n} layer{n === 1 ? '' : 's'} → one composition</span>
          <span className="flex-1" />
          <Btn variant="ghost" onClick={() => finish(false)}>Cancel</Btn>
          <Btn variant="primary" disabled={!!nameError} onClick={submit}>Pre-compose</Btn>
        </>
      }
    >
      <div className="pc" onKeyDown={(e) => e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type === 'text' && submit()}>
        <label className="pc-field">
          <span className="pc-label">Composition name</span>
          <input ref={nameRef} type="text" className="pc-name" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={!!nameError} aria-describedby={nameError ? 'pc-name-err' : undefined} />
          {nameError && <span id="pc-name-err" className="pc-err">{nameError}</span>}
        </label>

        <div className="pc-label">Composition size</div>
        <div className="pc-cards" role="radiogroup" aria-label="Composition size">
          {cards.map((c) => {
            const on = size === c.id;
            return (
              <button key={c.id} type="button" role="radio" aria-checked={on} className="pc-card" data-on={on || undefined} disabled={c.disabled}
                onClick={() => set({ size: c.id })} title={c.about}>
                <Diagram W={W} H={H} win={c.win} on={on} />
                <span className="pc-card-title"><c.Icon className="w-3.5 h-3.5" />{c.title}</span>
                <span className="pc-card-dims">{c.dims}</span>
              </button>
            );
          })}
        </div>

        <div className="pc-opts">
          {size === 'layer' && (
            <>
              <label className="pc-check">
                <input type="checkbox" checked={o.animation} onChange={(e) => set({ animation: e.target.checked })} />
                <span>Include animation<em>Room for where the position and scale keyframes take them</em></span>
              </label>
              <div className="pc-row">
                <span className="pc-row-label">Padding</span>
                <PxField label="+" value={o.padding} min={0} max={2000} ariaLabel="Padding in pixels" onChange={(v) => set({ padding: v })} />
              </div>
              {bounds?.missing > 0 && <p className="pc-note">{bounds.missing} of the layers {bounds.missing === 1 ? "isn't" : "aren't"} on screen at the playhead, so {bounds.missing === 1 ? "it isn't" : "they aren't"} measured.</p>}
            </>
          )}
          {size === 'custom' && (
            <div className="pc-row">
              <span className="pc-row-label">Size</span>
              <PxField label="W" value={custom.w} max={W} onChange={(v) => set({ w: v })} />
              <span className="pc-x">×</span>
              <PxField label="H" value={custom.h} max={H} onChange={(v) => set({ h: v })} />
              <span className="pc-hint">up to {W} × {H}</span>
            </div>
          )}
          {win && size !== 'canvas' && (
            <p className="pc-note"><Frame className="w-3.5 h-3.5 inline -mt-0.5 mr-1" />The layers inside keep their positions; only this area of the canvas shows. You can change it later in Composition Settings.</p>
          )}
        </div>

        <div className="pc-label">Timing</div>
        <label className="pc-check">
          <input type="checkbox" checked={!o.keepTiming} onChange={(e) => set({ keepTiming: !e.target.checked })} />
          <span>Trim to the selected layers<em>The composition starts with the first layer and ends with the last</em></span>
        </label>
        <label className="pc-check">
          <input type="checkbox" checked={o.open} onChange={(e) => set({ open: e.target.checked })} />
          <span>Open the new composition</span>
        </label>
      </div>
    </Modal>
  );
}
