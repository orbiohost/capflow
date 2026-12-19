/*
 * The browser's back button (and back swipe) in the phone editor. A page can't cancel going back, so
 * a few extra history entries for the same address sit above the editor's own: each press uses one up
 * and runs pressBack() instead of leaving.
 *
 *   - They are added on a tap. Chrome skips entries a page adds by itself, and a press of back is not
 *     a tap, so there are enough of them for several presses in a row.
 *   - Their state is a copy of Next's (__NA and its tree) plus our position, so a reload or Next's own
 *     navigation keeps working.
 *   - leaveHistory() steps back to the editor's own entry before the page changes, so they are not
 *     left behind in the history.
 */
import { pressBack } from './back';

const KEY = 'framityBack'; // our position above the editor's own entry (0)
const AHEAD = 5;

let pos = 0;
let active = false;
let leaving = null;

const read = () => Number(window.history.state?.[KEY]) || 0;

function topUp() {
  if (!active || leaving) return;
  while (pos < AHEAD) window.history.pushState({ ...window.history.state, [KEY]: ++pos }, '', window.location.href);
}

/** Start catching back; returns the function that stops. */
export function catchBrowserBack() {
  const path = window.location.pathname;
  active = true;
  pos = read();
  const onPop = (e) => {
    if (window.location.pathname !== path) return; // really going somewhere else: Next's job
    // same page, same tree: nothing for Next to do
    e.stopImmediatePropagation();
    const was = pos;
    pos = read();
    if (leaving) return leaving();
    if (pos < was) pressBack();
  };
  window.addEventListener('popstate', onPop, true);
  window.addEventListener('click', topUp, true);
  return () => {
    active = false;
    window.removeEventListener('popstate', onPop, true);
    window.removeEventListener('click', topUp, true);
  };
}

/** Before leaving the editor: go back to its own history entry. */
export function leaveHistory() {
  if (!active || !pos) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      leaving = null;
      resolve();
    };
    const timer = setTimeout(done, 600); // never hold the user here
    leaving = done;
    window.history.go(-pos);
  });
}
