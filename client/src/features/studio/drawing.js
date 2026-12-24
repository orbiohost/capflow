/*
 * Drawing and rigging on the canvas: what the pencil tool and the Rig limb tool (Preview.jsx runs
 * the pointer, components/CanvasToolBar.jsx shows their options) do to the project.
 */
import { hasItems, paintItems, strokeOfItems } from '@framity/shared/studio/shapeItems';
import { create } from 'zustand';
import { boundsOf, intoBox } from '@framity/shared/studio/svg';
import { CHARACTER_MOVES, flipLimb, limbOf, newCharacter, rigLimb, unrigLimb } from '@framity/shared/studio/rig';
import { useOpenStudio, useStudio } from './store';
import { frameSize, makeClip, setBaseValue, valueAt } from './model';
import { placeOnTop } from '@framity/shared/studio/layers';
import { edit, layerSpan } from './actions';
import { findClip, localTime } from './scope';
import { dirToLocal, toFrame } from './layoutSpace';
import { fitStroke } from './engine/freehand';

const S = useOpenStudio.getState;

/** The pencil's settings, kept while the editor is open. smooth: 0 = as drawn … 10 = very smooth. */
export const usePencil = create(() => ({ color: '#ffd60a', width: 10, smooth: 4, filled: false }));

/** Turn the pencil on (or off). It goes on with the selected drawing, if there is one. */
export function pickPencil() {
  const st = S();
  if (st.canvasTool?.type === 'pencil') return st.setCanvasTool(null);
  const sel = st.selection.length === 1 ? findClip(st.doc, st.selection[0]) : null;
  st.setCanvasTool({ type: 'pencil', clipId: isDrawing(sel) ? sel.id : null });
}

const isDrawing = (clip) => clip?.kind === 'shape' && !!clip.shape?.drawing && clip.shape.type === 'vector';
/** The drawing the next line joins: the pencil's own, while it is on screen and not locked. */
export function currentDrawing(tool, entries) {
  const clip = tool?.clipId && findClip(S().doc, tool.clipId);
  const entry = isDrawing(clip) && !clip.locked && entries.find((e) => e.id === clip.id && !e.quad);
  return entry ? { clip, entry } : null;
}

/**
 * A finished pencil line (canvas px) into the project: a new drawing layer, or one more line in the
 * pencil's current one. `k`: screen px per canvas px, `layout`: the canvas size and what is drawn.
 */
export function addPencilLine(raw, k, layout) {
  const tool = S().canvasTool;
  if (tool?.type !== 'pencil') return;
  const { color, width, smooth, filled } = usePencil.getState();
  const unit = layout.h / 1080;
  // fitted in screen px, so a line is as smooth at any zoom
  const fitted = fitStroke(raw.map(([x, y]) => [x * k, y * k]), 0.6 + smooth * 0.9);
  const scaled = (p, s) => Object.fromEntries(Object.entries(p).map(([key, v]) => [key, v / s]));
  let line;
  if (fitted) line = { closed: fitted.closed || (filled && fitted.points.length > 2), points: fitted.points.map((p) => scaled(p, k)) };
  else {
    // a tap: a dot as wide as the line
    const [x, y] = raw[0], z = { ix: 0, iy: 0, ox: 0, oy: 0 };
    line = { closed: false, points: [{ x, y, ...z }, { x: x + 0.1, y, ...z }] };
  }
  const part = (w) => ({ fill: filled && line.points.length > 1 && fitted ? color : 'transparent', stroke: color, strokeWidth: w });
  const cur = currentDrawing(tool, layout.entries);
  if (!cur) {
    const b = boundsOf([line]);
    const w = Math.max(b.w, unit), h = Math.max(b.h, unit);
    const box = { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h };
    const clip = makeClip('shape', {
      duration: 4, start: S().time,
      ...(S().prefs.editorMode === 'advanced' && layerSpan()),
      name: 'Drawing',
      shape: { type: 'vector', drawing: true, parts: [{ contours: intoBox([line], box), ...part((width * unit) / Math.max(w, h)) }], fill: 'transparent', stroke: color, strokeWidth: 0, cap: 'round', w: w / unit, h: h / unit, anim: 'none' },
      transform: { x: (box.x + w / 2) / layout.w - 0.5, y: (box.y + h / 2) / layout.h - 0.5, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false },
    });
    // on top of everything, like a pencil on paper
    const id = S().commit((d) => placeOnTop(d, clip));
    S().select([id]);
    S().setCanvasTool({ ...tool, clipId: id });
    return;
  }
  const { clip, entry: e } = cur;
  // into the layer's own pixels, around the middle of its box
  const mx = (e.x0 + e.x1) / 2, my = (e.y0 + e.y1) / 2;
  const dir = (x, y) => dirToLocal(e, x, y);
  const local = { closed: line.closed, points: line.points.map((p) => {
    const [x, y] = dir(p.x - e.cx, p.y - e.cy), [ix, iy] = dir(p.ix, p.iy), [ox, oy] = dir(p.ox, p.oy);
    return { x: x - mx, y: y - my, ix, iy, ox, oy };
  }) };
  const lw = e.x1 - e.x0, lh = e.y1 - e.y0;
  S().commit((d) => {
    const c = findClip(d, clip.id), sh = c.shape;
    const all = sh.parts.map((p) => p.contours.map((q) => ({ closed: q.closed, points: q.points.map((v) => ({ x: v.x * lw, y: v.y * lh, ix: v.ix * lw, iy: v.iy * lh, ox: v.ox * lw, oy: v.oy * lh })) })));
    const still = !c.keyframes['shape.w']?.length && !c.keyframes['shape.h']?.length;
    let box = { x: -lw / 2, y: -lh / 2, w: lw, h: lh };
    if (still) {
      const b = boundsOf([...all.flat(), local]);
      const w = Math.max(b.w, unit), h = Math.max(b.h, unit);
      box = { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h };
    }
    const was = Math.max(lw, lh), now = Math.max(box.w, box.h);
    sh.parts = sh.parts.map((p, i) => ({ ...p, contours: intoBox(all[i], box), ...(p.strokeWidth === undefined ? {} : { strokeWidth: (p.strokeWidth * was) / now }) }));
    sh.parts.push({ contours: intoBox([local], box), ...part((width * unit) / Math.abs(e.sx || 1) / now) });
    sh.w = box.w / unit;
    sh.h = box.h / unit;
    if (!still) return;
    // the box has a new middle: move the layer so what was drawn stays where it is
    const bx = box.x + box.w / 2, by = box.y + box.h / 2;
    const lt = Math.max(0, Math.min(c.duration, localTime(c, S().time, d)));
    const rot = (valueAt(c, 'rotation', lt) * Math.PI) / 180, sc = valueAt(c, 'scale', lt), scY = valueAt(c, 'scaleY', lt);
    const sx = bx * sc * (c.transform.flipH ? -1 : 1), sy = by * scY * (c.transform.flipV ? -1 : 1);
    for (const [key, dv] of [['x', (sx * Math.cos(rot) - sy * Math.sin(rot)) / layout.w], ['y', (sx * Math.sin(rot) + sy * Math.cos(rot)) / layout.h]]) {
      if (c.keyframes[key]?.length) c.keyframes[key].forEach((f) => (f.v += dv));
      else setBaseValue(c, key, c.transform[key] + dv);
    }
  });
}

/**
 * Colour or outline width for a shape layer, for a whole drawing too: its parts may have their own.
 * `width` in px of a 1080 px tall frame.
 */
export function paintShape(shape, { fill, stroke, strokeWidth }) {
  if (hasItems(shape)) return paintItems(shape, { fill, stroke, strokeWidth });
  const parts = shape.parts || [];
  const has = (p, key) => p[key] && p[key] !== 'transparent';
  for (const [key, v] of [['fill', fill], ['stroke', stroke]]) {
    if (v === undefined) continue;
    shape[key] = v;
    // one colour for a drawing whose parts have their own; a drawing of lines only can be filled too
    const all = parts.every((p) => !has(p, key));
    for (const p of parts) if (p[key] !== undefined && (all || has(p, key))) delete p[key];
  }
  if (strokeWidth !== undefined) {
    shape.strokeWidth = strokeWidth;
    for (const p of parts) if (p.strokeWidth) p.strokeWidth = strokeWidth / Math.max(shape.w, shape.h, 1);
  }
}

/** The outline width a shape shows: a drawing's widest line when its parts have their own. */
export const strokeOf = (shape) => hasItems(shape) ? strokeOfItems(shape) : Math.max(shape.strokeWidth || 0, ...(shape.parts || []).map((p) => Math.round((p.strokeWidth || 0) * Math.max(shape.w, shape.h) * 10) / 10));

/** Take the last line of the current drawing off again (the whole layer when it was the only one). */
export function undoPencilLine() {
  const st = S();
  const clip = findClip(st.doc, st.canvasTool?.clipId);
  if (!isDrawing(clip)) return;
  edit.undo();
  if (!findClip(S().doc, clip.id)) S().setCanvasTool({ type: 'pencil', clipId: null });
}

// ---- rigs ----------------------------------------------------------------------------------------

const PICTURE = (c) => c && !['audio', 'camera', 'light', 'adjustment', 'null'].includes(c.kind) && !c.threeD;

/** Start the Rig limb tool on the 2 or 3 selected layers (upper part, lower part and a hand or foot). */
export function pickRig() {
  const st = S();
  if (st.canvasTool?.type === 'rig') return st.setCanvasTool(null);
  const ids = st.selection.filter((id) => PICTURE(findClip(st.doc, id)));
  if (ids.length < 2 || ids.length > 3) return st.notify('Select the parts of one limb first: the upper and the lower part, and the hand or foot if there is one. For an arm drawn in one piece, use the Puppet tool.', 'error');
  if (ids.some((id) => !st.doc.clips.some((c) => c.id === id))) return st.notify('Open the composition the parts are in first', 'error');
  st.setCanvasTool({ type: 'rig', ids, joints: [] });
}

export const RIG_STEPS = ['Click where the limb starts (shoulder or hip)', 'Click where it bends (elbow or knee)', 'Click where it ends (wrist or ankle)'];

/** A click of the Rig limb tool, in canvas px. The third one makes the rig. */
export function addRigJoint(x, y, layout) {
  const st = S();
  const tool = st.canvasTool;
  if (tool?.type !== 'rig') return;
  const joints = [...tool.joints, [x, y]];
  if (joints.length < 3) return st.setCanvasTool({ ...tool, joints });
  const { width: W, height: H } = frameSize(st.doc.settings);
  const middle = (id) => {
    const e = layout.entries.find((v) => v.id === id);
    return toFrame(e, (e.x0 + e.x1) / 2, (e.y0 + e.y1) / 2);
  };
  if (tool.ids.some((id) => !layout.entries.some((v) => v.id === id))) return st.notify('Move the playhead to where all parts of the limb are on screen', 'error');
  // which part is which: the one nearest to the middle of each bone
  const left = new Set(tool.ids);
  const nearest = (p, q) => {
    const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const id = [...left].sort((i, j) => Math.hypot(middle(i)[0] - m[0], middle(i)[1] - m[1]) - Math.hypot(middle(j)[0] - m[0], middle(j)[1] - m[1]))[0];
    left.delete(id);
    return id;
  };
  const upper = nearest(joints[0], joints[1]), lower = nearest(joints[1], joints[2]);
  const end = [...left][0] || null;
  const px = joints.map(([a, b]) => [(a * W) / layout.w, (b * H) / layout.h]);
  st.setCanvasTool(null);
  let result = null;
  // tried on a copy first, so a limb that can't be made leaves the project alone
  const trial = rigLimb(structuredClone(S().doc), { upper, lower, end, joints: px, t: S().time, W, H });
  if (trial.error) return S().notify(trial.error, 'error');
  S().commit((d) => {
    result = rigLimb(d, { upper, lower, end, joints: px, t: S().time, W, H });
  });
  if (result?.controller) S().select([result.controller]);
  S().notify('Limb rigged. Drag its controller (the square) and the limb bends to follow; keyframe the controller to animate it.');
}

/** Menu entries for a layer that is part of a rigged limb. */
export function rigMenu(clipId) {
  const low = limbOf(S().doc, clipId);
  if (!low) return [];
  const { width: W, height: H } = frameSize(S().doc.settings);
  return [
    { label: 'Select the limb’s controller', disabled: low.ik.target === clipId, onClick: () => S().select([low.ik.target]) },
    { label: 'Bend the other way', onClick: () => S().commit((d) => flipLimb(d, low.id)) },
    { label: 'Remove the rig (keep the pose)', onClick: () => S().commit((d) => unrigLimb(d, low.id, S().time, W, H)) },
  ];
}

/** Add a ready-made character: a composition in Media, placed at the playhead. */
export function addCharacter(move = 'idle') {
  const { doc } = useStudio.getState();
  const { width: W, height: H } = frameSize(doc.settings);
  const used = new Set((doc.comps || []).map((c) => c.name));
  let name = 'Character', n = 1;
  while (used.has(name)) name = `Character ${++n}`;
  const id = useStudio.getState().commit((d) => newCharacter(d, { name, move, W, H, duration: 6 }));
  const clip = edit.addComp(id);
  S().notify('Character added. Open it (double-click) to pose it: drag the hand, foot and Body controllers.');
  return clip;
}

export const characterItems = () => CHARACTER_MOVES.map(([id, label]) => ({ label, onClick: () => addCharacter(id) }));
export { CHARACTER_MOVES };
