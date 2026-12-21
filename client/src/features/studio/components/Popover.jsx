'use client';

/*
 * A popover anchored to a button, for big content (the effects library) that the context menu was
 * never meant for. Fixed size, so it doesn't jump while its content loads; it opens below the
 * anchor or flips above it, and stays on screen. Closes on Escape or a pointer-down outside it
 * (not when the window loses focus, nor on hover previews inside it). Phones: a bottom sheet.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { usePhoneSheet } from '@/components/phoneSheet';
import { portalHost } from './portalHost';

export function Popover({ anchor, onClose, width = 440, height = 520, className = '', label, children }) {
  const box = useRef(null);
  const [pos, setPos] = useState(null);
  const phone = usePhoneSheet(onClose);

  useLayoutEffect(() => {
    if (phone) return;
    const place = () => {
      const r = anchor?.getBoundingClientRect?.() || { left: window.innerWidth / 2, right: window.innerWidth / 2, top: window.innerHeight / 2, bottom: window.innerHeight / 2, width: 0 };
      const w = Math.min(width, window.innerWidth - 16);
      const h = Math.min(height, window.innerHeight - 16);
      const below = r.bottom + 6 + h <= window.innerHeight - 8;
      const above = r.top - 6 - h >= 8;
      const top = below ? r.bottom + 6 : above ? r.top - 6 - h : Math.max(8, window.innerHeight - 8 - h);
      // centred on the anchor, kept on screen
      const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8));
      setPos({ left, top, width: w, height: h });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor, width, height, phone]);

  // the first frame is hidden while it measures, and a hidden input can't take focus (autoFocus
  // fails): focus the first text box once it shows. Phones: no keyboard popping up.
  const shown = !!pos;
  useEffect(() => {
    if (shown && !phone) box.current?.querySelector('input[type="text"], input:not([type])')?.focus();
  }, [shown, phone]);

  useEffect(() => {
    const onDown = (e) => {
      if (box.current?.contains(e.target) || anchor?.contains?.(e.target)) return;
      // a dialog the popover opened (a name prompt) is not "outside"
      if (e.target.closest?.('.st-dialog, [role="dialog"]')) return;
      onClose();
    };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      // Escape in a search box with text clears it first (the box handles that)
      if (e.target instanceof HTMLInputElement && e.target.value && box.current?.contains(e.target)) return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [anchor, onClose]);

  const host = portalHost(anchor?.closest ? anchor : null);
  if (!host) return null;
  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-label={label}
      className={`st-popover${phone ? ' ph-sheet' : ''} ${className}`}
      style={phone ? undefined : { left: pos?.left ?? -9999, top: pos?.top ?? -9999, width: pos?.width ?? width, height: pos?.height ?? height, visibility: pos ? 'visible' : 'hidden' }}
    >
      {children}
    </div>,
    host,
  );
}

// ---- opened from code (a menu item, a shortcut): one at a time, mounted by PopoverHost ---------

const usePop = create((set) => ({ pop: null, open: (pop) => set({ pop }), close: () => set({ pop: null }) }));

/**
 * Open a popover from an event or an element: under the clicked button, or at the pointer when
 * the click came from a menu (whose row is gone by now). render: (close) => node.
 * opts: { label, width, height, className }.
 */
export function openPopover(from, render, opts = {}) {
  const el = from instanceof Element ? from : from?.currentTarget instanceof Element && from.currentTarget.isConnected ? from.currentTarget : null;
  let anchor = el;
  if (!anchor && Number.isFinite(from?.clientX) && (from.clientX || from.clientY)) {
    const { clientX: x, clientY: y } = from;
    anchor = { getBoundingClientRect: () => ({ left: x, right: x, top: y, bottom: y, width: 0, height: 0 }) };
  }
  usePop.getState().open({ anchor, render, ...opts, key: Date.now() });
}

export const closePopover = () => usePop.getState().close();

export function PopoverHost() {
  const pop = usePop((s) => s.pop);
  if (!pop) return null;
  return (
    <Popover key={pop.key} anchor={pop.anchor} onClose={closePopover} label={pop.label} width={pop.width} height={pop.height} className={pop.className}>
      {pop.render(closePopover)}
    </Popover>
  );
}
