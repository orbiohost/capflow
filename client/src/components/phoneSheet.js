'use client';
/*
 * Phones: popovers (font list, colour picker, fill, context menus) open as bottom sheets that sit
 * above the on-screen keyboard, instead of desktop popups placed next to their button.
 *
 *   usePhoneSheet(onClose)  true on a phone; also lets back (Android / Escape) close the popover
 *                           before the sheet under it
 *   watchViewport()         keeps --kb (keyboard height) and --vvh (visible height) on <html>
 */
import { useEffect, useState } from 'react';
import { onBack } from '@/features/studio/mobile/back';
import './phoneSheet.css';

export const PHONE_QUERY = '(max-width: 767px), (pointer: coarse) and (max-height: 560px)';

export const isPhone = () => typeof window !== 'undefined' && !!window.matchMedia?.(PHONE_QUERY).matches;

let users = 0;
let stopWatch = null;

/** Start writing --kb / --vvh on <html>; returns the function that stops (counted, so shared). */
export function watchViewport() {
  if (typeof window === 'undefined') return () => {};
  if (users++ === 0) {
    const vv = window.visualViewport;
    const root = document.documentElement;
    const update = () => {
      const h = vv ? vv.height : window.innerHeight;
      // the keyboard covers what the layout viewport still counts as page
      const kb = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
      root.style.setProperty('--kb', `${kb}px`);
      root.style.setProperty('--vvh', `${Math.round(h)}px`);
      root.toggleAttribute('data-kb', kb > 80);
    };
    update();
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    stopWatch = () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      root.style.removeProperty('--kb');
      root.style.removeProperty('--vvh');
      root.removeAttribute('data-kb');
    };
  }
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--users === 0) stopWatch?.();
  };
}

/** For a popover: true when it should be a bottom sheet. Back closes it first. */
export function usePhoneSheet(onClose) {
  const [phone] = useState(isPhone);
  useEffect(() => (onClose ? onBack(onClose) : undefined), [onClose]);
  useEffect(() => (phone ? watchViewport() : undefined), [phone]);
  return phone;
}
