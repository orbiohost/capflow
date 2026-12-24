'use client';

/*
 * Handles in the viewer for the effects that bend a layer: Corner Pin (four corners), Bezier Warp
 * (its outline as four curves) and Mesh Warp (a grid of points). Drag one; where the setting is
 * animated, the drag writes a keyframe at the playhead. Double-click puts a handle back.
 */
import { useStudio } from '../store';
import { frameSize, valueAt } from '../model';
import { localTime } from '../scope';
import * as ops from '../ops';
import { GFX_BY_TYPE } from '../engine/gfx/effects';
import { bezierPatch, gridKey, gridMove, gridSize, warpBox } from '../engine/gfx/warps';

const S = useStudio.getState;
const CORNER_KEYS = ['ul', 'ur', 'lr', 'll'];

/** The effect of this layer whose handles are shown: the one picked in Effect Controls, or its last one. */
export function warpEffect(clip, picked) {
  const list = (clip?.gfx || []).filter((e) => e.enabled !== false && (e.type === 'cornerPin' || GFX_BY_TYPE[e.type]?.handles));
  if (picked === 'none') return null;
  return list.find((e) => e.id === picked) || list[list.length - 1] || null;
}

/** layout: { w, h, entries } of the preview's picture; k: its px -> screen px; drag(e, move, up). */
export function WarpHandles({ clip, layout, k, toCanvas, drag }) {
  const picked = useStudio((s) => s.prefs.warpHandles);
  const project = useStudio((s) => s.doc.settings);
  const e = warpEffect(clip, picked);
  const entry = layout.entries.find((x) => x.id === clip.id);
  if (!e || !entry || clip.locked) return null;
  const lt = Math.max(0, Math.min(clip.duration, localTime(clip)));
  const unit = layout.w / frameSize(project).width; // project px -> layout px
  const key = (name) => `gfx.${e.id}.${name}`;
  const val = (name) => Number(valueAt(clip, key(name), lt)) || 0;
  const frame = e.type === 'cornerPin'; // its points are places in the frame, the others' are moves of the layer
  const box = warpBox({ w: layout.w, h: layout.h, entry, k: 1 });

  const points = []; // { name, at: [x, y] layout px, small }
  const lines = []; // polylines, layout px
  if (frame) {
    for (const name of CORNER_KEYS) points.push({ name, at: [val(`${name}X`) * unit, val(`${name}Y`) * unit] });
    lines.push([...points, points[0]].map((p) => p.at));
  } else {
    const values = { ...e.params };
    for (const name of Object.keys(values)) if (typeof values[name] === 'number') values[name] = Number(valueAt(clip, key(name), lt)) || 0;
    const { cw, ch, toCanvas: put } = box;
    const along = (fn, n = 24) => Array.from({ length: n + 1 }, (_, i) => put(...fn(i / n)));
    if (e.type === 'bezierWarp') {
      const patch = bezierPatch(values, cw, ch, unit);
      const at = {};
      for (const p of GFX_BY_TYPE.bezierWarp.params) {
        at[p.key] = put((p.at[0] - 0.5) * cw + (values[`${p.key}X`] || 0) * unit, (p.at[1] - 0.5) * ch + (values[`${p.key}Y`] || 0) * unit);
        points.push({ name: p.key, label: p.label, at: at[p.key], small: /\d/.test(p.key) });
      }
      for (const v of [0, 0.25, 0.5, 0.75, 1]) lines.push(along((t) => patch(t, v)), along((t) => patch(v, t)));
      for (const [a, b] of [['tl', 't1'], ['tl', 'l2'], ['tr', 't2'], ['tr', 'r1'], ['br', 'r2'], ['br', 'b1'], ['bl', 'b2'], ['bl', 'l1']]) lines.push([at[a], at[b]]);
    } else {
      const { rows, columns } = gridSize(values), move = gridMove(values);
      const at = (u, v) => {
        const [dx, dy] = move(u, v);
        return [(u - 0.5) * cw + dx * unit, (v - 0.5) * ch + dy * unit];
      };
      for (let r = 0; r <= rows; r++) lines.push(along((t) => at(t, r / rows)));
      for (let c = 0; c <= columns; c++) lines.push(along((t) => at(c / columns, t)));
      for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) points.push({ name: gridKey(r, c), label: `Point ${r + 1}, ${c + 1}`, at: put(...at(c / columns, r / rows)) });
    }
  }

  // screen movement -> the units the point is kept in
  const inverse = (dx, dy) => {
    if (frame) return [dx / unit, dy / unit];
    const [ox, oy] = box.toCanvas(0, 0), [ax, ay] = box.toCanvas(1, 0), [bx, by] = box.toCanvas(0, 1);
    const a = ax - ox, b = ay - oy, c = bx - ox, d = by - oy, det = a * d - b * c || 1;
    const amount = e.type === 'meshWarp' ? Math.max(0.05, val('amount') / 100) : 1;
    return [(d * dx - c * dy) / det / unit / amount, (-b * dx + a * dy) / det / unit / amount];
  };
  const round = (v) => Math.round(v * 10) / 10;
  const put = (d, name, x, y) => {
    ops.setAnimated(d, clip.id, key(`${name}X`), round(x), lt);
    ops.setAnimated(d, clip.id, key(`${name}Y`), round(y), lt);
  };
  const grab = (ev, name) => {
    if (ev.button !== 0) return;
    const [sx, sy] = toCanvas(ev), x0 = val(`${name}X`), y0 = val(`${name}Y`);
    drag(ev, (m) => {
      const [px, py] = toCanvas(m);
      let [dx, dy] = [px - sx, py - sy];
      if (m.shiftKey) Math.abs(dx) >= Math.abs(dy) ? (dy = 0) : (dx = 0);
      const [x, y] = inverse(dx, dy);
      S().mutate((d) => put(d, name, x0 + x, y0 + y), { clips: [clip.id], frame: `warp:${clip.id}` });
    });
  };
  const reset = (name) => {
    const p = frame && GFX_BY_TYPE.cornerPin.params.find((q) => q.key === name), { width, height } = frameSize(project);
    const [x, y] = p ? [(p.def[0] / 1920) * width, (p.def[1] / 1080) * height] : [0, 0];
    S().commit((d) => put(d, name, x, y), undefined, { clips: [clip.id] });
  };
  return (
    <>
      <svg className="absolute inset-0 w-full h-full pointer-events-none overflow-visible st-warp">
        {lines.map((l, i) => <polyline key={i} points={l.map(([x, y]) => `${x * k},${y * k}`).join(' ')} />)}
      </svg>
      {points.map((p) => (
        <div key={p.name} className={p.small ? 'st-pen-handle' : 'st-mpath-key'} style={{ left: p.at[0] * k - (p.small ? 4 : 5), top: p.at[1] * k - (p.small ? 4 : 5) }}
          title={`${p.label || GFX_BY_TYPE.cornerPin.params.find((q) => q.key === p.name)?.label || 'Handle'}: drag to bend · Shift: one direction · double-click: put back`}
          onPointerDown={(ev) => grab(ev, p.name)} onDoubleClick={(ev) => { ev.stopPropagation(); reset(p.name); }} />
      ))}
    </>
  );
}

/** Liquify brush: strokes kept in shares of the layer's box. */
export const LIQUIFY_BRUSH = { tool: 'push', size: 200, pressure: 0.6 };

/** Where a point of the frame (layout px) is on the layer's box, -0.5..0.5 each way. */
export function onLayer(layout, entry, px, py) {
  const box = warpBox({ w: layout.w, h: layout.h, entry, k: 1 });
  const [ox, oy] = box.toCanvas(0, 0), [ax, ay] = box.toCanvas(box.cw, 0), [bx, by] = box.toCanvas(0, box.ch);
  const a = ax - ox, b = ay - oy, c = bx - ox, d = by - oy, det = a * d - b * c || 1, dx = px - ox, dy = py - oy;
  return { p: [(d * dx - c * dy) / det, (-b * dx + a * dy) / det], width: Math.hypot(a, b) };
}
