/*
 * Touch screens: a long-press opens the same menu as right-click, everywhere in the editor.
 *
 * An Android WebView fires `contextmenu` on a long-press only some of the time (and iOS never), so
 * after HOLD ms of a finger that hasn't moved we send the editor a `contextmenu` ourselves, with a
 * small vibration when a menu opened. When something used it, a browser one that follows is
 * dropped, and so is the click / mousedown the lifted finger may still make (it would close the
 * menu again). Unused, it was a slow tap, and the click goes through.
 *
 * The timeline keeps its own long-press (pick the clip up): its contextmenu guard ignores ours.
 * Inputs, text being edited and anything inside [data-no-longpress] are left alone.
 */
import { haptic } from './back';

const HOLD = 450; // ms
const SLOP = 10; // px the finger may wander

export function installLongPress(root = document) {
  let timer = 0;
  let start = null;
  let fired = false; // this touch already opened a menu (ours or the browser's)
  let eat = false; // swallow the click / mousedown the lifted finger makes

  const clear = () => {
    clearTimeout(timer);
    timer = 0;
    start = null;
  };
  const skip = (el) => !el?.closest || el.closest('input, textarea, select, [contenteditable="true"], [data-no-longpress]');

  const fire = () => {
    timer = 0;
    const s = start;
    if (!s || !s.target.isConnected || fired) return;
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window, clientX: s.x, clientY: s.y, button: 2 });
    // something used it (a menu opened, the timeline took the clip) when it was cancelled; otherwise
    // this was just a slow tap, and its click must still work
    if (s.target.dispatchEvent(ev)) return;
    fired = true;
    eat = true;
    // only buzz when a menu actually opened
    setTimeout(() => document.querySelector('.st-menu, [role="menu"]') && haptic(12), 0);
  };

  const down = (e) => {
    eat = false;
    if (e.pointerType !== 'touch' || !e.isPrimary) return;
    clear();
    fired = false;
    if (skip(e.target)) return;
    start = { x: e.clientX, y: e.clientY, target: e.target };
    timer = setTimeout(fire, HOLD);
  };
  const move = (e) => {
    if (start && e.pointerType === 'touch' && Math.hypot(e.clientX - start.x, e.clientY - start.y) > SLOP) clear();
  };
  const end = (e) => e.pointerType === 'touch' && clear();
  const native = (e) => {
    if (!e.isTrusted) return; // ours
    if (fired && eat) {
      // the browser's own long-press menu after ours: one menu is enough
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (start) {
      // the browser was quicker (a short long-press delay in Android's settings): use its event
      clearTimeout(timer);
      timer = 0;
      fired = true;
      eat = true;
    }
  };
  const swallow = (e) => {
    if (!eat) return;
    if (e.type === 'click') eat = false;
    e.preventDefault();
    e.stopPropagation();
  };

  root.addEventListener('pointerdown', down, { capture: true, passive: true });
  root.addEventListener('pointermove', move, { capture: true, passive: true });
  root.addEventListener('pointerup', end, { capture: true, passive: true });
  root.addEventListener('pointercancel', end, { capture: true, passive: true });
  root.addEventListener('contextmenu', native, true);
  window.addEventListener('mousedown', swallow, true);
  window.addEventListener('click', swallow, true);
  return () => {
    clear();
    root.removeEventListener('pointerdown', down, { capture: true });
    root.removeEventListener('pointermove', move, { capture: true });
    root.removeEventListener('pointerup', end, { capture: true });
    root.removeEventListener('pointercancel', end, { capture: true });
    root.removeEventListener('contextmenu', native, true);
    window.removeEventListener('mousedown', swallow, true);
    window.removeEventListener('click', swallow, true);
  };
}
