'use client';

/*
 * Bottom sheet with three snap points: peek (a third of the screen), half and full. Drag the
 * grip or the title row to move it; let go and it settles on the nearest snap, or closes when
 * pulled well below peek. At peek and half the preview above stays visible and usable (no
 * scrim); at full a scrim covers what is left. Back (Escape / Android back) closes it.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { watchViewport } from '@/components/phoneSheet';
import { haptic, onBack } from './back';

export const SNAPS = { peek: 0.34, half: 0.52, full: 0.92 };
const ORDER = ['peek', 'half', 'full'];

export function Sheet({ title, onClose, children, initial = 'half', actions, progress, label }) {
  const [snap, setSnap] = useState(initial);
  const [dragH, setDragH] = useState(null);
  const ref = useRef(null);
  const vh = () => (typeof window === 'undefined' ? 800 : window.innerHeight);

  useEffect(() => onBack(onClose), [onClose]);
  // typing in the sheet: it sits above the keyboard, so its last options can still be reached
  useEffect(() => watchViewport(), []);
  // reopening with another tool keeps the size the user chose; a new `initial` only applies on mount
  useLayoutEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);

  const startDrag = (e) => {
    // buttons in the title row stay buttons
    if (e.target.closest('button, input, select, textarea, a')) return;
    const startY = e.clientY;
    const startH = ref.current.offsetHeight;
    let moved = false;
    let h = startH;
    const move = (ev) => {
      const dy = ev.clientY - startY;
      if (!moved && Math.abs(dy) < 6) return;
      moved = true;
      h = Math.max(80, Math.min(vh() * SNAPS.full, startH - dy));
      setDragH(h);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setDragH(null);
      if (!moved) {
        // a tap on the grip steps up a size, and from full back down to half
        if (e.target.closest('.m-sheet-grip')) setSnap((s) => (s === 'full' ? 'half' : ORDER[ORDER.indexOf(s) + 1]));
        return;
      }
      const f = h / vh();
      if (f < SNAPS.peek * 0.6) return onClose();
      const next = ORDER.reduce((best, k) => (Math.abs(SNAPS[k] - f) < Math.abs(SNAPS[best] - f) ? k : best), 'peek');
      if (next !== snap) haptic();
      setSnap(next);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const height = dragH ?? Math.round(vh() * SNAPS[snap]);
  return (
    <>
      {snap === 'full' && dragH == null && <div className="m-scrim" onClick={() => setSnap('half')} />}
      <section ref={ref} tabIndex={-1} className="m-sheet" role="dialog" aria-label={label || title} data-snap={snap} data-dragging={dragH != null || undefined}
        style={{ height }} onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), onClose())}>
        {progress}
        <div className="m-sheet-top" onPointerDown={startDrag}>
          <div className="m-sheet-grip" role="button" aria-label="Drag to resize · tap for a bigger sheet" />
          <div className="m-sheet-head">
            <span className="m-sheet-title">{title}</span>
            {actions}
            <button type="button" className="m-icon-btn" aria-label="Close" title="Close" onClick={onClose}><X className="w-5 h-5" /></button>
          </div>
        </div>
        <div className="m-sheet-body">{children}</div>
      </section>
    </>
  );
}
