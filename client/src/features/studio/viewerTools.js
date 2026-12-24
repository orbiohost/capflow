/*
 * What the viewer shows on top of the picture: region of interest, exposure, snapshots. Only for
 * looking: none of it is saved with the project, and the export never reads it.
 */
import { create } from 'zustand';

const START = { roi: null, drawing: false, exposure: 0, shots: [], shown: null, wipe: null };
/**
 * roi: { x, y, w, h } (fractions of the canvas) or null; drawing: the region is being dragged out;
 * exposure: stops; shots: [{ id, name, canvas }]; shown: the id of the snapshot over the picture;
 * wipe: how much of the picture it covers from the left (0..1), or null for all of it.
 */
export const useViewerTools = create(() => START);
const set = useViewerTools.setState;
const get = useViewerTools.getState;

export const MAX_SHOTS = 4;
export const EXPOSURES = [-4, -3, -2, -1, -0.5, 0, 0.5, 1, 2, 3, 4];
export const stops = (v) => `${v > 0 ? '+' : ''}${v}`;

/** Another project: start clean. */
export const resetViewerTools = () => set(START);

let count = 0;
/** Keep a copy of what the viewer shows now. The oldest one goes when there are too many. */
export function takeSnapshot(canvas, name) {
  if (!canvas?.width) return null;
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  copy.getContext('2d').drawImage(canvas, 0, 0);
  const shot = { id: ++count, name, canvas: copy };
  const { shots, shown } = get();
  const next = [...shots, shot].slice(-MAX_SHOTS);
  set({ shots: next, ...(next.some((s) => s.id === shown) ? null : { shown: null, wipe: null }) });
  return shot;
}

export const showSnapshot = (id, wipe = null) => set({ shown: id, wipe });
export const hideSnapshot = () => set({ shown: null, wipe: null });
export const clearSnapshots = () => set({ shots: [], shown: null, wipe: null });
