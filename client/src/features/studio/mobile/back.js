/*
 * Phones: what "back" closes, newest first (a menu, a sheet, text being typed, a dialog), then what
 * the editor itself has going on (crop, a canvas tool, the selected clip), then the project.
 *
 * The same order for the Android app's back button (platform/NativeBridge), the browser's back
 * button / swipe (browserBack.js) and the arrow at the top of the phone editor: pressBack().
 * Escape only closes open things: handleBack().
 */
import { useEffect, useRef } from 'react';
import { haptic as platformHaptic } from '../../platform';

const stack = [];
let base = null;

/** Register something back can close; returns the function that unregisters it. */
export function onBack(close) {
  const entry = { close };
  stack.push(entry);
  return () => {
    const i = stack.indexOf(entry);
    if (i >= 0) stack.splice(i, 1);
  };
}

/** Back closes this while `active`. Keeps its place in the order when `close` changes between renders. */
export function useBack(active, close) {
  const ref = useRef(close);
  ref.current = close;
  useEffect(() => (active ? onBack(() => ref.current?.()) : undefined), [active]);
}

/** Close the newest thing. False when there was nothing to close. (It unregisters itself when it closes.) */
export function handleBack() {
  const top = stack[stack.length - 1];
  if (!top) return false;
  top.close();
  return true;
}

/** What back does with nothing open (the phone editor: its own state, then leaving). */
export function setBackBase(fn) {
  base = fn;
  return () => {
    if (base === fn) base = null;
  };
}

/** The back button. False when nothing here used it (the page before this one is next). */
export function pressBack() {
  if (handleBack()) return true;
  // an open panel that only listens for Escape
  if (document.querySelector('[role="dialog"]')) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    return true;
  }
  return base ? base() !== false : false;
}

// what was open when the finger went down: touching outside a menu or a text box already closes it,
// and the same tap on the arrow must not then close the next thing too
let openAtDown = null;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => { openAtDown = stack[stack.length - 1] || null; }, { capture: true, passive: true });
}

/** A tap on a back arrow in the page. */
export function tapBack() {
  const was = openAtDown;
  openAtDown = null;
  if (was && !stack.includes(was)) return;
  pressBack();
}

/** A short tap of vibration (snaps, splits), where the device has it. */
export function haptic(ms = 8) {
  platformHaptic(ms);
}
