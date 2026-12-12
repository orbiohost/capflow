'use client';

/*
 * Anchor Point aligner (Ctrl+Alt+A): a small floating window that puts the selected layer's anchor
 * on one of nine spots of its bounds, or at exact pixels. "Keep layer in place" moves the position
 * the other way, so the layer doesn't jump (After Effects' Pan Behind); off, the layer moves so the
 * chosen spot lands on its position. Animated anchor / position get a keyframe at the playhead.
 */
import { useEffect, useRef, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { useStudio } from '../store';
import * as ops from '../ops';
import { frameSize, valueAt } from '../model';
import { getPlayer } from '../engine/player';
import { commitComp, compAt, toCompTime } from './comp';

const S = useStudio.getState;
const SPOTS = [
  [0, 0, 'Top left'], [0.5, 0, 'Top'], [1, 0, 'Top right'],
  [0, 0.5, 'Left'], [0.5, 0.5, 'Centre'], [1, 0.5, 'Right'],
  [0, 1, 'Bottom left'], [0.5, 1, 'Bottom'], [1, 1, 'Bottom right'],
];
const NO_ANCHOR = ['audio', 'camera', 'light'];

/** The composition the editor shows and the selected layer in it, at the playhead. */
function target(st = S()) {
  if (!st.doc) return null;
  const path = st.prefs.editorMode === 'advanced' ? st.compPath : [];
  const comp = compAt(st.doc, path);
  const id = st.selection[st.selection.length - 1];
  const clip = id && comp.clips.find((c) => c.id === id);
  if (!clip || NO_ANCHOR.includes(clip.kind)) return null;
  const lt = Math.max(0, Math.min(clip.duration, toCompTime(comp, st.time) - clip.start));
  const { width: W, height: H } = frameSize(st.doc.settings);
  return { path: comp.path, clip, lt, W, H };
}

/** The layer's own bounds (local, without the anchor) in frame fractions, from the last drawn frame. */
function boundsOf(tg) {
  const p = getPlayer();
  const e = p?.layout?.find((x) => x.id === tg.clip.id);
  const lw = p?.layoutSize?.w, lh = p?.layoutSize?.h;
  if (!e || !lw || !lh) return null;
  const ax = valueAt(tg.clip, 'ax', tg.lt) * lw, ay = valueAt(tg.clip, 'ay', tg.lt) * lh;
  return { x0: (e.x0 + ax) / lw, x1: (e.x1 + ax) / lw, y0: (e.y0 + ay) / lh, y1: (e.y1 + ay) / lh };
}

/** Move the anchor to (ax, ay) (frame fractions from the layer's centre). */
export function setAnchor(ax, ay, keep = true) {
  const tg = target();
  if (!tg) return;
  const { clip, lt, W, H } = tg;
  if (clip.locked) return S().notify('The layer is locked');
  const ax0 = valueAt(clip, 'ax', lt), ay0 = valueAt(clip, 'ay', lt);
  let x = null, y = null;
  if (keep) {
    // what the anchor change does on screen, undone by the position: R · S · Δanchor
    const sc = valueAt(clip, 'scale', lt);
    const rot = (valueAt(clip, 'rotation', lt) * Math.PI) / 180;
    const vx = (ax - ax0) * W * sc * (clip.transform?.flipH ? -1 : 1);
    const vy = (ay - ay0) * H * sc * (clip.transform?.flipV ? -1 : 1);
    x = valueAt(clip, 'x', lt) + (vx * Math.cos(rot) - vy * Math.sin(rot)) / W;
    y = valueAt(clip, 'y', lt) + (vx * Math.sin(rot) + vy * Math.cos(rot)) / H;
  }
  commitComp(tg.path, (cd) => {
    ops.setAnimated(cd, clip.id, 'ax', ax, lt);
    ops.setAnimated(cd, clip.id, 'ay', ay, lt);
    if (keep) {
      ops.setAnimated(cd, clip.id, 'x', x, lt);
      ops.setAnimated(cd, clip.id, 'y', y, lt);
    }
  });
}

/** Snap the anchor to a spot of the bounds: u, v in 0..1 (0.5, 0.5 = centre). */
export function anchorToSpot(u, v, keep = true) {
  const tg = target();
  if (!tg) return S().notify('Select a layer first');
  const b = boundsOf(tg);
  if (!b) return S().notify('Move the playhead over the layer so its bounds are known');
  setAnchor(b.x0 + u * (b.x1 - b.x0), b.y0 + v * (b.y1 - b.y0), keep);
}

export function AnchorAligner() {
  const open = useStudio((s) => s.anchorTool);
  // re-render on what the target depends on; target() itself makes a new object each call
  useStudio((s) => s.doc);
  useStudio((s) => s.selection);
  useStudio((s) => s.time);
  useStudio((s) => s.compPath);
  useStudio((s) => s.prefs.editorMode);
  const tg = open ? target() : null;
  const [keep, setKeep] = useState(true);
  const [pos, setPos] = useState(null);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !e.target.closest?.('input')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        S().setAnchorTool(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  if (!open) return null;
  const at = pos || { x: open.x, y: open.y };
  const close = () => S().setAnchorTool(null);

  const startMove = (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    const r = ref.current.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (ev) => setPos({ x: Math.max(0, Math.min(window.innerWidth - r.width, ev.clientX - dx)), y: Math.max(0, Math.min(window.innerHeight - 40, ev.clientY - dy)) });
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  let body;
  if (!tg) body = <p className="ae-anchor-empty">Select a layer to set its anchor point.</p>;
  else {
    const { clip, lt, W, H } = tg;
    const ax = valueAt(clip, 'ax', lt), ay = valueAt(clip, 'ay', lt);
    const b = boundsOf(tg);
    const near = (u, v) => b && Math.abs(b.x0 + u * (b.x1 - b.x0) - ax) * W < 0.75 && Math.abs(b.y0 + v * (b.y1 - b.y0) - ay) * H < 0.75;
    const animated = clip.keyframes?.ax?.length || clip.keyframes?.ay?.length;
    const num = (val, k) => (
      <label className="ae-anchor-num">
        <span>{k.toUpperCase()}</span>
        <input type="number" step="1" value={Math.round(val * (k === 'x' ? W : H) * 10) / 10}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (!Number.isFinite(n)) return;
            if (k === 'x') setAnchor(n / W, ay, keep);
            else setAnchor(ax, n / H, keep);
          }} />
        <i>px</i>
      </label>
    );
    body = (
      <>
        <div className="ae-anchor-name" title={clip.name || clip.kind}>{clip.name || clip.text?.content?.slice(0, 30) || clip.kind}{animated ? ' · keyframed' : ''}</div>
        <div className="ae-anchor-grid" role="group" aria-label="Anchor position">
          {SPOTS.map(([u, v, label]) => (
            <button key={label} type="button" title={label} aria-label={label} aria-pressed={near(u, v) || undefined} disabled={!b} onClick={() => anchorToSpot(u, v, keep)}>
              <span />
            </button>
          ))}
        </div>
        <div className="ae-anchor-row">{num(ax, 'x')}{num(ay, 'y')}</div>
        <label className="ae-anchor-keep">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          Keep layer in place
        </label>
        <button type="button" className="ae-anchor-reset" onClick={() => setAnchor(0, 0, keep)}><RotateCcw className="w-3 h-3" /> Reset to centre</button>
      </>
    );
  }

  return (
    <div ref={ref} className="ae-anchor" style={{ left: at.x, top: at.y }} role="dialog" aria-label="Anchor point">
      <div className="ae-anchor-head" onPointerDown={startMove}>
        <span>Anchor Point</span>
        <button type="button" onClick={close} aria-label="Close" title="Close (Esc)"><X className="w-3.5 h-3.5" /></button>
      </div>
      {body}
    </div>
  );
}

/** Ctrl+Alt+A: open (near the viewer) or close the aligner. */
export function toggleAnchorTool() {
  const st = S();
  if (st.anchorTool) return st.setAnchorTool(null);
  const v = document.querySelector('.st-viewer')?.getBoundingClientRect();
  const x = v ? Math.max(8, v.right - 220) : 120, y = v ? v.top + 12 : 120;
  st.setAnchorTool({ x, y });
}
