/**
 * Where floating UI (popovers, pickers, panels drawn over everything) is mounted.
 *
 * The editor's colours, radii and fonts are CSS variables set on its root (`.studio`), not on
 * :root, so anything portaled to document.body has none of them: no background, no border, the
 * page's font. That is how the effects popover came out see-through. Portal here instead: inside
 * the editor root (position: fixed still places it against the window), or the body outside it.
 */
export function portalHost(anchor) {
  if (typeof document === 'undefined') return null;
  return anchor?.closest?.('.studio') || document.querySelector('.studio') || document.body;
}
