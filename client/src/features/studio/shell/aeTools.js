/*
 * The Advanced workspace's tools (After Effects toolbar): what each one does when picked.
 * Viewer navigation (Hand, Zoom) is `viewTool`; drawing and painting are `canvasTool` (Preview.jsx
 * runs them); Type adds a layer to the open composition.
 */
import { create } from 'zustand';
import { useStudio } from '../store';
import { frameSize } from '../model';
import { commitComp, compAt, ensurePuppet, newLayer, toCompTime } from '../advanced/comp';
import { toggleAnchorTool } from '../advanced/AnchorAligner';
import { editTextOnCanvas } from '../actions';

const S = useStudio.getState;

/** Fill and stroke for the next shape drawn when no shape layer is selected. */
export const useShapeStyle = create(() => ({ fill: '#ff6b35', stroke: '#ffffff', strokeWidth: 0 }));

export const SHAPES = [
  ['rect', 'Rectangle'],
  ['circle', 'Ellipse'],
  ['triangle', 'Triangle'],
  ['star', 'Star'],
];

/** The layers selected in the open composition. */
export function selectedLayers(kinds) {
  const { doc, compPath, selection } = S();
  if (!doc) return [];
  const comp = compAt(doc, compPath);
  return selection.map((id) => comp.clips.find((c) => c.id === id)).filter((c) => c && (!kinds || kinds.includes(c.kind)));
}

/** Which toolbar tool is on, from the store's tool state. */
export function activeTool(st) {
  const t = st.canvasTool;
  if (st.viewTool) return st.viewTool;
  if (st.anchorTool) return 'anchor';
  if (!t) return 'select';
  if (t.type === 'shapeDraw') return 'shape';
  if (t.type === 'pen' && t.mode === 'shape') return 'pen';
  if (t.type === 'camera3d') return 'camera';
  if (t.type === 'paint') return t.brush?.tool === 'eraser' ? 'eraser' : t.brush?.tool === 'clone' ? 'clone' : 'brush';
  if (t.type === 'puppet') return 'puppet';
  return null;
}

export const has3D = (st) => {
  if (!st.doc) return false;
  const comp = compAt(st.doc, st.compPath);
  return comp.clips.some((c) => c.threeD || ['camera', 'light', 'model'].includes(c.kind));
};

export function pickSelect() {
  const st = S();
  st.setViewTool(null);
  st.setCanvasTool(null);
  if (st.anchorTool) st.setAnchorTool(null);
}

export function pickViewTool(id) {
  const st = S();
  st.setViewTool(st.viewTool === id ? null : id);
}

export function pickShape(shape) {
  S().setCanvasTool({ type: 'shapeDraw', shape, style: { ...useShapeStyle.getState() } });
}

export function pickPen() {
  const st = S();
  st.setCanvasTool(st.canvasTool?.type === 'pen' ? null : { type: 'pen', mode: 'shape' });
}

const CAMERA_ORDER = ['orbit', 'track', 'dolly'];
export function pickCamera(mode) {
  const st = S();
  if (!has3D(st)) return st.notify('Make a layer 3D (its cube switch) or add a camera to use the camera tools.', 'error');
  const cur = st.canvasTool?.type === 'camera3d' ? st.canvasTool.mode : null;
  const next = mode || CAMERA_ORDER[(CAMERA_ORDER.indexOf(cur) + 1) % CAMERA_ORDER.length];
  st.setCanvasTool({ type: 'camera3d', mode: next });
}

export function pickAnchor() {
  toggleAnchorTool();
}

/** Type: a new text layer in the open composition, over its work area (as After Effects' New > Text). */
export function addTextLayer() {
  const st = S();
  const { width: W, height: H } = frameSize(st.doc.settings);
  const id = commitComp(st.compPath, (cd, c, d) => newLayer(cd, c, 'text', d.workArea, { W, H }));
  if (!id) return;
  st.select([id]);
  // in the project composition: type the words straight away
  if (!st.compPath.length) editTextOnCanvas(id);
}

/** Brush / Eraser / Clone stamp on the selected layer (in the project composition). */
export function pickPaint(tool = 'brush') {
  const st = S();
  const cur = st.canvasTool;
  if (cur?.type === 'paint') return st.setCanvasTool({ ...cur, brush: { ...cur.brush, tool } });
  if (st.compPath.length) return st.notify('Paint in the project composition. Go back to it to paint a layer.', 'error');
  const clip = selectedLayers().find((c) => c.kind !== 'audio');
  if (!clip) return st.notify('Select the layer to paint on first.', 'error');
  if (st.time < clip.start) st.scrubTo(clip.start);
  st.setCanvasTool({ type: 'paint', clipId: clip.id, brush: { tool, color: '#ff3b30', size: 24, opacity: 1, writeOn: 0, single: false } });
}

/** Puppet Position pins on the selected layer. */
export function pickPuppet() {
  const st = S();
  if (st.canvasTool?.type === 'puppet') return st.setCanvasTool(null);
  if (st.compPath.length) return st.notify('Puppet pins are placed in the project composition. Go back to it to pin a layer.', 'error');
  const clip = selectedLayers().find((c) => c.kind !== 'audio');
  if (!clip) return st.notify('Select the layer to pin first.', 'error');
  const effectId = commitComp(st.compPath, (cd) => ensurePuppet(cd, clip.id));
  if (st.time < clip.start) st.scrubTo(clip.start);
  st.setCanvasTool({ type: 'puppet', clipId: clip.id, effectId });
  st.notify('Click on the layer to add pins (at least 2), drag a pin to bend it (keyframed at the playhead). Alt+click removes a pin. Esc when done.');
}

/** Fill / stroke from the toolbar: the selected shape layers, or the next shape drawn. */
export function setShapePaint(changes, key) {
  const shapes = selectedLayers(['shape']);
  if (!shapes.length) {
    useShapeStyle.setState(changes);
    const t = S().canvasTool;
    if (t?.type === 'shapeDraw') S().setCanvasTool({ ...t, style: { ...t.style, ...changes } });
    return;
  }
  const ids = shapes.map((c) => c.id);
  commitComp(S().compPath, (cd) => {
    for (const id of ids) {
      const c = cd.clips.find((x) => x.id === id);
      if (c?.shape) Object.assign(c.shape, changes);
    }
  }, key ? `ae-shape:${ids.join(',')}:${key}` : undefined);
}

/** The composition time the playhead is at (for panels that show layer times). */
export function compTimeNow() {
  const st = S();
  return toCompTime(compAt(st.doc, st.compPath), st.time);
}
