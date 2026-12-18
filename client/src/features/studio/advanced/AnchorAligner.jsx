'use client';

/*
 * Anchor Point aligner (Ctrl+Alt+A): a small floating window that puts the selected layer's anchor
 * on one of nine spots of its bounds, or at exact pixels. "Keep layer in place" moves the position
 * the other way, so the layer doesn't jump (After Effects' Pan Behind); off, the layer moves so the
 * chosen spot lands on its position. While it is open the anchor can also be dragged on the preview.
 * The maths is in anchor.js.
 */
import { useEffect, useRef, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { useStudio } from '../store';
import { valueAt } from '../model';
import { getPlayer } from '../engine/player';
import { SPOTS, anchorBounds, anchorTarget, anchorToSpot, onSpot, setAnchor } from './anchor';

const S = useStudio.getState;

/** Re-render once the viewer has drawn: the bounds come from the last frame, one step behind an edit. */
export function useDrawn() {
  const [, bump] = useState(0);
  useEffect(() => {
    let raf = 0;
    const off = getPlayer()?.subscribe(() => {
      if (!useStudio.getState().playing && !raf) raf = requestAnimationFrame(() => { raf = 0; bump((n) => n + 1); });
    });
    return () => {
      off?.();
      cancelAnimationFrame(raf);
    };
  }, []);
}

/** Nine dots for the corners, edges and centre of the selected layer (this window, the inspector). */
export function AnchorGrid({ keep = true, className = '' }) {
  // re-render on what the target depends on; anchorTarget() itself makes a new object each call
  useStudio((s) => s.doc);
  useStudio((s) => s.selection);
  useStudio((s) => s.time);
  useStudio((s) => s.compPath);
  useDrawn();
  const tg = anchorTarget();
  if (!tg) return null;
  const b = anchorBounds(tg);
  const ax = valueAt(tg.clip, 'ax', tg.lt), ay = valueAt(tg.clip, 'ay', tg.lt);
  return (
    <div className={`ae-anchor-grid ${className}`} role="group" aria-label="Anchor position">
      {SPOTS.map(([u, v, label]) => (
        <button key={label} type="button" title={`Anchor: ${label.toLowerCase()}`} aria-label={label} aria-pressed={onSpot(b, u, v, ax, ay, tg.W, tg.H) || undefined}
          disabled={!b && label !== 'Centre'} onClick={() => anchorToSpot(u, v, keep)}>
          <span />
        </button>
      ))}
    </div>
  );
}

export function AnchorAligner() {
  const open = useStudio((s) => s.anchorTool);
  // as in AnchorGrid: what the target depends on
  useStudio((s) => s.doc);
  useStudio((s) => s.selection);
  useStudio((s) => s.time);
  useStudio((s) => s.compPath);
  useStudio((s) => s.prefs.editorMode);
  const tg = open ? anchorTarget() : null;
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
        <AnchorGrid keep={keep} />
        <div className="ae-anchor-row">{num(ax, 'x')}{num(ay, 'y')}</div>
        <label className="ae-anchor-keep">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          Keep layer in place
        </label>
        <p className="ae-anchor-tip">Or drag the target on the preview. It snaps; hold Ctrl to place it freely.</p>
        <button type="button" className="ae-anchor-reset" onClick={() => anchorToSpot(0.5, 0.5, keep)}><RotateCcw className="w-3 h-3" /> Reset to centre</button>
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
