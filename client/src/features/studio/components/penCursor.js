/*
 * Cursors for the pen and pencil tools: a slim nib (or pencil) with a thin dark edge, its click
 * point exactly at the tip, and a small badge for what a click will do, as drawing apps show it:
 *
 *   pen      start a new path            add      add a point (+)
 *   close    close the path (○)          remove   remove this point (−)
 *   convert  corner ⇄ curve (^)
 *
 * Our own drawing (no Adobe artwork), 24 × 24 with the nib about 16 px long.
 */
const EDGE = '#141414';

// the nib points up-left, its tip at (2, 2)
const NIB = `
  <path d="M2 2 L10.4 5.6 L12.3 8.7 L8.7 12.3 L5.6 10.4 Z" fill="#fff" stroke="${EDGE}" stroke-width="1" stroke-linejoin="round"/>
  <path d="M2 2 L5.4 5.4" stroke="${EDGE}" stroke-width="1" stroke-linecap="round"/>
  <circle cx="6.3" cy="6.3" r="1.05" fill="#fff" stroke="${EDGE}" stroke-width="1"/>
  <path d="M13.2 9.2 L15.3 11.3 L11.3 15.3 L9.2 13.2 Z" fill="#fff" stroke="${EDGE}" stroke-width="1" stroke-linejoin="round"/>`;

// badges sit below-left of the nib, out of the way of the tip; each has a white halo so it reads
// on light and dark footage
const halo = (d) => `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#fff" stroke-width="3">${d}</g><g stroke="${EDGE}" stroke-width="1.25">${d}</g></g>`;
const BADGES = {
  pen: '',
  add: halo('<path d="M2.5 19 H7.5 M5 16.5 V21.5"/>'),
  close: halo('<circle cx="5" cy="19" r="2.3"/>'),
  remove: halo('<path d="M2.5 19 H7.5"/>'),
  convert: halo('<path d="M2.5 21 L5 16.5 L7.5 21"/>'),
};

// the pencil points down-left, its tip at (2, 22)
const PENCIL = `
  <path d="M2 22 L3.98 16.9 L12.46 8.42 L15.58 11.54 L7.1 20 Z" fill="#fff" stroke="${EDGE}" stroke-width="1" stroke-linejoin="round"/>
  <path d="M3.98 16.9 L7.1 20 M10.69 10.19 L13.81 13.31" stroke="${EDGE}" stroke-width="1"/>
  <path d="M2 22 L2.77 19.95 L4.05 21.23 Z" fill="${EDGE}"/>`;

const url = (body, x, y) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${body}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${x} ${y}, crosshair`;
};

const PEN = Object.fromEntries(Object.entries(BADGES).map(([k, b]) => [k, url(NIB + b, 2, 2)]));

/** The pen cursor for what a click does now (see the list above). */
export const penCursor = (kind = 'pen') => PEN[kind] || PEN.pen;

export const PENCIL_CURSOR = url(PENCIL, 2, 22);
