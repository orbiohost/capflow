'use client';

/*
 * Two or four views of a 3D composition at once (After Effects' 2 Views / 4 Views): the main viewer
 * keeps its handles, the smaller panes beside it show the scene from other sides. In a straight view
 * (Front, Top, Left…) layers, lights and the camera can be dragged along its two directions; the
 * Custom view is turned by dragging. Wheel: nearer or farther. Double click: that view in the main one.
 */
import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useOpenStudio as useStudio } from '../store';
import { frameSize, valueAt } from '../model';
import { getPlayer } from '../engine/player';
import { findClip, localTime } from '../scope';
import * as ops from '../ops';
import { openMenu } from './ui';

const S = () => useStudio.getState();
export const VIEWS = [['active', 'Active Camera'], ['front', 'Front'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right'], ['top', 'Top'], ['bottom', 'Bottom'], ['custom', 'Custom View']];
export const viewName = (kind) => VIEWS.find(([k]) => k === kind)?.[1] || 'Active Camera';
const START = [{ kind: 'top' }, { kind: 'front' }, { kind: 'right' }];
/** What a step to the right and a step down on the screen are, in the composition's x, y and z. */
const AXES = { front: [['x', 1], ['y', 1]], back: [['x', -1], ['y', 1]], top: [['x', 1], ['z', -1]], bottom: [['x', 1], ['z', 1]], left: [['z', -1], ['y', 1]], right: [['z', 1], ['y', 1]] };

export const sideViewsOf = (prefs) => (prefs.views3d?.length ? prefs.views3d : START);
export const setSideView = (i, view) => {
  const list = START.map((v, k) => sideViewsOf(S().prefs)[k] || v);
  list[i] = view;
  S().setPref('views3d', list);
};

function Pane({ index, view }) {
  const ref = useRef(null), canvas = useRef(null), marks = useRef([]), latest = useRef(view);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [seen, setSeen] = useState([]); // cameras and lights, drawn over the picture
  const selection = useStudio((s) => s.selection);
  const settings = useStudio((s) => s.doc?.settings);
  const { width: PW, height: PH } = settings ? frameSize(settings) : { width: 16, height: 9 };
  const draw = useRef(() => {});

  useEffect(() => {
    const el = ref.current;
    const ro = new ResizeObserver(() => {
      const k = Math.min(el.clientWidth / PW, el.clientHeight / PH);
      setSize({ w: Math.max(1, Math.floor(PW * k)), h: Math.max(1, Math.floor(PH * k)) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [PW, PH]);

  useEffect(() => {
    let raf = 0, last = 0, timer = 0;
    const paint = () => {
      raf = 0;
      const wait = S().playing ? 120 - (performance.now() - last) : 0; // playing: the main view comes first
      clearTimeout(timer);
      if (wait > 0) return void (timer = setTimeout(paint, wait));
      last = performance.now();
      const out = getPlayer()?.renderSide(canvas.current, index, latest.current);
      if (!out) return;
      marks.current = out;
      setSeen(out.marks);
    };
    draw.current = () => (raf ||= requestAnimationFrame(paint));
    const off = getPlayer()?.subscribe(draw.current);
    draw.current();
    return () => {
      off?.();
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [index]);
  useEffect(() => {
    latest.current = view;
    draw.current();
  }, [view, size]);

  const spot = (e) => {
    const r = canvas.current.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * canvas.current.width, ((e.clientY - r.top) / r.height) * canvas.current.height];
  };
  const onDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const [x, y] = spot(e), px = [e.clientX, e.clientY];
    const { layout = [], marks: icons = [] } = marks.current;
    const near = 12 * (window.devicePixelRatio || 1);
    const hit = icons.find((m) => Math.hypot(m.at[0] - x, m.at[1] - y) < near)?.id
      ?? [...layout].reverse().find((b) => x >= b.cx + b.x0 && x <= b.cx + b.x1 && y >= b.cy + b.y0 && y <= b.cy + b.y1)?.id;
    const axes = AXES[view.kind];
    let move = null;
    if (view.kind === 'custom') {
      const v0 = { yaw: -30, pitch: 20, dist: 1.6, ...view };
      move = (dx, dy) => setSideView(index, { ...v0, yaw: v0.yaw - dx * 0.4, pitch: Math.max(-89, Math.min(89, v0.pitch + dy * 0.4)) });
    } else if (hit && axes) {
      const c = findClip(S().doc, hit);
      if (!c || c.locked) return;
      const lt = Math.max(0, Math.min(c.duration, localTime(c)));
      const from = { x: valueAt(c, 'x', lt), y: valueAt(c, 'y', lt), z: valueAt(c, 'z', lt) };
      const deep = c.threeD || ['camera', 'light', 'model'].includes(c.kind);
      const k = (Math.max(PW, PH) * (view.zoom || 1.4)) / canvas.current.getBoundingClientRect().width; // comp px per screen px
      let begun = false;
      move = (dx, dy) => {
        if (!begun) {
          S().checkpoint();
          begun = true;
        }
        S().mutate((d) => {
          for (const [[axis, sign], by] of [[axes[0], dx], [axes[1], dy]]) {
            if (axis === 'z' && !deep) continue;
            ops.setAnimated(d, c.id, axis, from[axis] + (sign * by * k) / (axis === 'x' ? PW : axis === 'y' ? PH : 1), lt);
          }
        }, { clips: [c.id], frame: `side:${c.id}` });
      };
    }
    if (view.kind !== 'custom') S().select(hit ? [hit] : []);
    if (!move) return;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    let far = false;
    const onMove = (ev) => {
      const dx = ev.clientX - px[0], dy = ev.clientY - px[1];
      far ||= Math.hypot(dx, dy) > 3;
      if (far) move(dx, dy);
    };
    const onUp = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  };
  const toMain = () => {
    const main = S().prefs.view3d || { kind: 'active' };
    S().setPref('view3d', view);
    setSideView(index, main);
  };
  useEffect(() => {
    // (React's own wheel handler can't stop the page from scrolling)
    const el = ref.current;
    const onWheel = (e) => {
      const v = latest.current;
      if (v.kind === 'active') return;
      e.preventDefault();
      const k = Math.exp(e.deltaY * 0.0012);
      setSideView(index, v.kind === 'custom' ? { ...v, dist: Math.max(0.1, Math.min(20, (v.dist ?? 1.6) * k)) } : { ...v, zoom: Math.max(0.1, Math.min(20, (v.zoom || 1.4) * k)) });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [index]);

  const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  const css = (p) => [p[0] / dpr, p[1] / dpr];
  return (
    <div ref={ref} className="st-side3d" data-kind={view.kind} onPointerDown={onDown} onDoubleClick={toMain} title="Drag to move a layer (Custom View: to turn). Wheel: zoom. Double click: show in the main viewer">
      <div className="relative" style={{ width: size.w, height: size.h }}>
        <canvas ref={canvas} width={Math.round(size.w * dpr)} height={Math.round(size.h * dpr)} style={{ width: size.w, height: size.h }} />
        <svg className="absolute inset-0 pointer-events-none" width={size.w} height={size.h} aria-hidden>
          {seen.map((m) => {
            const [x, y] = css(m.at), on = selection.includes(m.id), color = on ? 'var(--s-accent)' : m.kind === 'camera' ? '#8ab4ff' : '#ffd54a';
            const aim = m.aim && css(m.aim);
            return (
              <g key={m.id} stroke={color} fill="none" strokeWidth={on ? 2 : 1.25}>
                {aim && <line x1={x} y1={y} x2={aim[0]} y2={aim[1]} strokeDasharray="3 3" />}
                {m.kind === 'camera' ? <path d={`M${x - 6} ${y - 4}h8v8h-8z M${x + 2} ${y}l5 -3v6z`} /> : <circle cx={x} cy={y} r="5" />}
              </g>
            );
          })}
        </svg>
      </div>
      <button type="button" className="st-side3d-name" data-menu onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} aria-label={`3D view of this pane: ${viewName(view.kind)}`}
        onClick={(e) => openMenu(e, VIEWS.map(([kind, label]) => ({ label: `${view.kind === kind ? '✓  ' : '    '}${label}`, onClick: () => setSideView(index, { ...view, kind }) })))}>
        {viewName(view.kind)}<ChevronDown className="w-3 h-3" />
      </button>
    </div>
  );
}

/** The panes beside the main viewer. */
export function SideViews() {
  const count = useStudio((s) => (s.prefs.editorMode === 'advanced' ? s.prefs.viewCount || 1 : 1));
  const prefs = useStudio((s) => s.prefs);
  const deep = useStudio((s) => !!s.doc?.clips.some((c) => c.threeD || ['camera', 'light', 'model'].includes(c.kind)));
  if (count < 2 || !deep) return null;
  const views = sideViewsOf(prefs);
  return <div className="st-side3d-list" data-count={count - 1}>{Array.from({ length: count - 1 }, (_, i) => <Pane key={i} index={i} view={views[i] || START[i]} />)}</div>;
}
