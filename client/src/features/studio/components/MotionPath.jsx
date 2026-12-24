'use client';

/*
 * The motion path of the selected layer, drawn over the preview (After Effects): the line its
 * position keyframes make, a dot per frame (close together = slow), a square per keyframe and the
 * handles that bend the line.
 *
 *   drag a square        move that keyframe             click it       go to it
 *   double-click it      smooth curve <-> corner        right-click    menu (smooth, corner, delete)
 *   drag a handle        bend the line; Alt: this side alone
 */
import { applyDir, invert, parentMatrix } from '../engine/layerMath';
import { hasHandle, pairKeys, pathKeys, setHandles, smoothPath } from '@framity/shared/studio/motionPath';
import { useStudio } from '../store';
import { valueAt } from '../model';
import { findClip, holderOf, localTime, projectTimeOf } from '../scope';
import { openMenu } from './ui';

const S = useStudio.getState;
// more keyframes than this (tracking, a sketch): the line only, squares would hide it
const MAX_KEYS = 40;
const MAX_DOTS = 240;

/** layout: { w, h } of the preview's picture; k: its px -> screen px; toCanvas(e); drag(e, move, up). */
export function MotionPath({ clip, layout, k, toCanvas, drag }) {
  const doc = useStudio((s) => s.doc);
  const compPath = useStudio((s) => s.compPath);
  const fps = doc.settings.fps || 30;
  const keys = pathKeys(clip);
  if (keys.length < 2 || clip.threeD || clip.expr?.position?.on !== false && clip.expr?.position?.code) return null;
  const holder = holderOf(doc, clip.id);
  // only in the composition that is open: elsewhere the preview shows it inside something else
  if ((holder.path || []).join('/') !== (compPath || []).join('/')) return null;
  const { w: W, h: H } = layout;
  const lt = localTime(clip);
  const P = clip.parentId ? parentMatrix(holder.clips, clip, clip.start + lt, W, H) : [1, 0, 0, 1, 0, 0];
  const inv = invert(P);
  const box = clip.box || { x: 0, y: 0, w: 1, h: 1 };
  const rx = (box.x + box.w / 2) * W, ry = (box.y + box.h / 2) * H;
  const at = (x, y) => {
    const px = rx + x * W, py = ry + y * H;
    return [(P[0] * px + P[2] * py + P[4]) * k, (P[1] * px + P[3] * py + P[5]) * k];
  };
  const pos = (t) => at(valueAt(clip, 'x', t), valueAt(clip, 'y', t));
  const t0 = keys[0].t, t1 = keys[keys.length - 1].t;
  const steps = Math.max(2, Math.min(MAX_DOTS, Math.round((t1 - t0) * fps)));
  const dots = Array.from({ length: steps + 1 }, (_, i) => pos(t0 + ((t1 - t0) * i) / steps));
  if (dots.every((d) => Math.hypot(d[0] - dots[0][0], d[1] - dots[0][1]) < 2)) return null;
  // the line itself, finer than the dots where the motion is fast
  const line = keys.slice(1).flatMap((b, i) => Array.from({ length: 25 }, (_, n) => pos(keys[i].t + ((b.t - keys[i].t) * n) / 24)));
  const editable = keys.length <= MAX_KEYS && !clip.locked;
  const near = (f, t) => Math.abs(f.t - t) < 1e-4;

  const change = (fn, coalesce) => S().mutate((d) => {
    const c = findClip(d, clip.id);
    if (c) fn(c, pathKeys(c));
  }, { clips: [clip.id], frame: coalesce });
  const commit = (fn) => S().commit((d) => {
    const c = findClip(d, clip.id);
    if (c) fn(c, pathKeys(c));
  }, undefined, { clips: [clip.id] });
  const seek = (t) => S().scrubTo(projectTimeOf(clip, t));

  const dragKey = (e, i) => {
    if (e.button === 2) return;
    const [sx, sy] = toCanvas(e);
    const { t, x, y } = keys[i];
    const [x0, y0] = [x.v, y.v];
    let moved = false;
    drag(e, (ev) => {
      const [px, py] = toCanvas(ev);
      let [dx, dy] = [px - sx, py - sy];
      if (!moved && Math.hypot(dx, dy) * k < 3) return;
      moved = true;
      if (ev.shiftKey) Math.abs(dx) >= Math.abs(dy) ? (dy = 0) : (dx = 0);
      const [lx, ly] = applyDir(inv, dx, dy);
      change((c, ks) => {
        const key = ks.find((q) => near(q, t));
        if (!key) return;
        key.x.v = x0 + lx / W;
        key.y.v = y0 + ly / H;
      }, `path:${clip.id}`);
    }, () => !moved && seek(t));
  };
  const dragHandle = (e, i, side) => {
    if (e.button === 2) return;
    const { t, x, y } = keys[i];
    const other = side === 'out' ? 'in' : 'out';
    const get = (sd) => (sd === 'out' ? [x.so || 0, y.so || 0] : [x.si || 0, y.si || 0]);
    const was = get(side), back = get(other);
    const len = Math.hypot(back[0] * W, back[1] * H);
    const [sx, sy] = toCanvas(e);
    drag(e, (ev) => {
      const [px, py] = toCanvas(ev);
      const [lx, ly] = applyDir(inv, px - sx, py - sy);
      const h = [was[0] + lx / W, was[1] + ly / H];
      const now = Math.hypot(h[0] * W, h[1] * H) || 1;
      change((c, ks) => {
        const key = ks.find((q) => near(q, t));
        if (!key) return;
        // the other side stays in line with it (Alt: a corner with two directions)
        setHandles(key, { [side]: h, ...(ev.altKey || !len ? {} : { [other]: [(-h[0] * len) / now, (-h[1] * len) / now] }) }, W / H);
      }, `path:${clip.id}`);
    });
  };
  const smooth = (t) => commit((c) => {
    pairKeys(c, (key, at0) => valueAt(c, key, at0));
    smoothPath(c, W / H, [t]);
  });
  const corner = (t) => commit((c, ks) => {
    const key = ks.find((q) => near(q, t));
    if (key) setHandles(key, { in: null, out: null }, W / H);
  });
  const bent = (q) => [q.x, q.y].some((f) => hasHandle(f) && (f.so || f.si));
  const menu = (e, q) => {
    e.preventDefault();
    e.stopPropagation();
    openMenu(e, [
      { label: 'Smooth curve here', onClick: () => smooth(q.t) },
      { label: 'Corner here', disabled: !bent(q), onClick: () => corner(q.t) },
      '-',
      { label: 'Smooth the whole path', disabled: keys.length < 3, onClick: () => commit((c) => smoothPath(c, W / H)) },
      '-',
      { label: `${q.x.rove ? '✓  ' : ''}Rove Across Time (even speed)`, disabled: q === keys[0] || q === keys[keys.length - 1], onClick: () => commit((c, ks) => {
        const key = ks.find((r) => near(r, q.t));
        for (const f of key ? [key.x, key.y] : []) {
          if (q.x.rove) delete f.rove;
          else f.rove = true;
        }
      }) },
      { label: 'Even speed along the whole path', disabled: keys.length < 3, onClick: () => commit((c, ks) => {
        for (const r of ks.slice(1, -1)) r.x.rove = r.y.rove = true;
      }) },
      '-',
      { label: 'Delete this keyframe', danger: true, onClick: () => commit((c) => {
        for (const key of ['x', 'y']) {
          c.keyframes[key] = c.keyframes[key].filter((f) => !near(f, q.t));
          if (!c.keyframes[key].length) delete c.keyframes[key];
        }
      }) },
    ]);
  };

  const pts = keys.map((q, i) => {
    const p = at(q.x.v, q.y.v);
    const handles = [];
    if (i > 0 && (q.x.si || q.y.si)) handles.push(['in', at(q.x.v + (q.x.si || 0), q.y.v + (q.y.si || 0))]);
    if (i < keys.length - 1 && (q.x.so || q.y.so)) handles.push(['out', at(q.x.v + (q.x.so || 0), q.y.v + (q.y.so || 0))]);
    return { q, i, p, handles };
  });
  return (
    <>
      <svg className="absolute inset-0 w-full h-full pointer-events-none overflow-visible st-mpath">
        <polyline points={line.map((p) => p.join(',')).join(' ')} />
        {dots.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="1.6" />)}
        {editable && pts.flatMap(({ p, handles, i }) => handles.map(([side, h]) => <line key={`${i}${side}`} x1={p[0]} y1={p[1]} x2={h[0]} y2={h[1]} />))}
      </svg>
      {editable && pts.map(({ q, i, p, handles }) => (
        <div key={i}>
          <div
            className="st-mpath-key"
            data-now={Math.abs(q.t - lt) < 1 / 120 || undefined}
            style={{ left: p[0] - 5, top: p[1] - 5 }}
            title="Position keyframe. Drag to move · click to go there · double-click: curve / corner · right-click: more"
            onPointerDown={(e) => dragKey(e, i)}
            onDoubleClick={(e) => { e.stopPropagation(); (bent(q) ? corner : smooth)(q.t); }}
            onContextMenu={(e) => menu(e, q)}
          />
          {handles.map(([side, h]) => (
            <div key={side} className="st-pen-handle" style={{ left: h[0] - 4, top: h[1] - 4 }} title="Drag to bend the path · Alt: this side alone" onPointerDown={(e) => dragHandle(e, i, side)} />
          ))}
        </div>
      ))}
    </>
  );
}
