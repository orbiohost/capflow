'use client';
/*
 * Bottom sheet for phones: three snap points (peek, half, full) as fractions of the viewport
 * height, a drag handle, and a fling to close. The preview stays visible above it.
 */
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

const SNAPS = [0.3, 0.5, 0.92];

export function BottomSheet({ open, onClose, title, children, snaps = SNAPS, initial = 1, actions, modal = false }) {
  const [snap, setSnap] = useState(initial);
  const [dragH, setDragH] = useState(null);
  const sheet = useRef(null);
  useEffect(() => {
    if (open) setSnap(initial);
  }, [open, initial]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;

  const vh = typeof window === 'undefined' ? 800 : window.innerHeight;
  const height = dragH ?? Math.round(snaps[snap] * vh);

  const down = (e) => {
    e.preventDefault();
    const y0 = e.clientY, h0 = sheet.current.offsetHeight, t0 = performance.now();
    let h = h0, moved = false;
    const move = (ev) => {
      const dy = ev.clientY - y0;
      if (!moved && Math.abs(dy) < 5) return;
      moved = true;
      h = Math.max(60, Math.min(vh * 0.96, h0 - dy));
      setDragH(h);
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setDragH(null);
      if (!moved) {
        // tap on the handle: cycle peek -> half -> full -> peek
        setSnap((s) => (s + 1) % snaps.length);
        return;
      }
      const v = (ev.clientY - y0) / Math.max(1, performance.now() - t0); // px / ms, + = down
      if (v > 0.9 || h < snaps[0] * vh * 0.6) return onClose?.();
      if (v < -0.9) return setSnap(snaps.length - 1);
      // nearest snap point
      let best = 0;
      snaps.forEach((f, i) => Math.abs(f * vh - h) < Math.abs(snaps[best] * vh - h) && (best = i));
      setSnap(best);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  return (
    <>
      {modal && <div className="uk-sheet-scrim" onClick={onClose} />}
      <div ref={sheet} className="uk-sheet" role="dialog" aria-label={title} style={{ height, transition: dragH == null ? undefined : 'none' }}>
        <div className="uk-sheet-handle" role="button" aria-label="Drag to resize, tap to change size" onPointerDown={down}><span /></div>
        <header className="uk-sheet-head">
          <span className="uk-sheet-title">{title}</span>
          {actions}
          <button type="button" className="uk-icon-btn uk-touch" aria-label="Close" onClick={onClose}><X className="w-5 h-5" strokeWidth={1.75} /></button>
        </header>
        <div className="uk-sheet-body">{children}</div>
      </div>
    </>
  );
}
