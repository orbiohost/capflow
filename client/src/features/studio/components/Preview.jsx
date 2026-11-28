'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Camera, ChevronDown, ChevronFirst, ChevronLast, ChevronsLeft, ChevronsRight, Gauge, Grid3x3, Maximize, Pause, Play, Repeat,
  PenTool, StepBack, StepForward,
} from 'lucide-react';
import { useStudio } from '../store';
import { DEFAULT_MASK, formatTime, formatUnit, frameAt, frameSize, projectDuration, timelineEnd, valueAt } from '../model';
import * as ops from '../ops';
import { addClip, playback, queueProxy, saveFrame } from '../actions';
import { Player, getPlayer } from '../engine/player';
import { describePerf } from '../engine/perf';
import { useT } from '../i18n';
import { openMenu } from './ui';
import { CAPTIONS_ID } from '../captions';

export function Preview() {
  const t = useT();
  const wrapRef = useRef(null);
  const boxRef = useRef(null);
  const canvasRef = useRef(null);
  const [box, setBox] = useState({ w: 0, h: 0, fit: 1 });
  const settings = useStudio((s) => s.doc.settings);
  const prefs = useStudio((s) => s.prefs);
  const { width: FW, height: FH } = frameSize(settings);

  useEffect(() => {
    const player = new Player(canvasRef.current);
    return () => player.destroy();
  }, []);

  // fit the frame into the viewer, or show it at a fixed zoom (scrolls when larger than the viewer)
  const zoom = prefs.viewerZoom;
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const pad = 24;
      const fit = Math.min((r.width - pad) / FW, (r.height - pad) / FH);
      const k = zoom === 'fit' ? fit : zoom;
      setBox({ w: Math.max(1, Math.floor(FW * k)), h: Math.max(1, Math.floor(FH * k)), fit });
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [FW, FH, zoom]);

  // the canvas renders at the size it is shown at, so it needs to know that size
  useEffect(() => {
    getPlayer()?.setView(box.w, box.h);
  }, [box.w, box.h]);

  useEffect(() => {
    const onFs = () => wrapRef.current && (document.fullscreenElement ? document.exitFullscreen() : wrapRef.current.requestFullscreen?.());
    window.addEventListener('studio:fullscreen', onFs);
    return () => window.removeEventListener('studio:fullscreen', onFs);
  }, []);

  return (
    <div ref={wrapRef} className="flex flex-col h-full min-h-0" style={{ background: 'var(--s-panel)' }} data-tour="preview">
      <div ref={boxRef} className={`st-viewer flex-1 min-h-0 flex relative bg-${prefs.viewerBg || 'dark'} ${zoom === 'fit' ? 'overflow-hidden' : 'overflow-auto st-scroll'}`}>
        <div className="relative m-auto shrink-0 st-frame" style={{ width: box.w, height: box.h }}>
          <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" style={{ background: '#000' }} />
          {prefs.grid && <GridGuide />}
          {prefs.safeArea && <SafeGuide aspect={settings.aspect} />}
          <Interaction cssW={box.w} cssH={box.h} />
        </div>
      </div>
      <Transport fitScale={box.fit} />
    </div>
  );
}

function GridGuide() {
  return (
    <svg className="absolute inset-0 w-full h-full pointer-events-none" preserveAspectRatio="none" viewBox="0 0 300 300">
      {[100, 200].map((v) => (
        <g key={v} stroke="rgba(255,255,255,0.35)" strokeWidth="0.6" vectorEffect="non-scaling-stroke">
          <line x1={v} y1="0" x2={v} y2="300" />
          <line x1="0" y1={v} x2="300" y2={v} />
        </g>
      ))}
      <g stroke="rgba(255,255,255,0.5)" vectorEffect="non-scaling-stroke">
        <line x1="145" y1="150" x2="155" y2="150" />
        <line x1="150" y1="145" x2="150" y2="155" />
      </g>
    </svg>
  );
}

function SafeGuide({ aspect }) {
  const vertical = aspect === '9:16';
  return (
    <div className="absolute inset-0 pointer-events-none">
      <div className="absolute border border-dashed" style={{ inset: '5%', borderColor: 'rgba(255,214,10,0.7)' }} title="Action safe" />
      <div className="absolute border border-dashed" style={{ inset: '10%', borderColor: 'rgba(100,210,255,0.7)' }} title="Title safe" />
      {vertical && (
        // where Reels / TikTok / Shorts put their own buttons and captions
        <>
          <div className="absolute left-0 right-0 bottom-0" style={{ height: '18%', background: 'rgba(255,69,58,0.13)' }} />
          <div className="absolute right-0" style={{ top: '45%', bottom: '18%', width: '14%', background: 'rgba(255,69,58,0.13)' }} />
        </>
      )}
    </div>
  );
}

/** Corners of a layout entry in canvas pixels. */
function corners(e) {
  const pts = [[e.x0, e.y0], [e.x1, e.y0], [e.x1, e.y1], [e.x0, e.y1]];
  const c = Math.cos(e.rot), s = Math.sin(e.rot);
  return pts.map(([x, y]) => {
    const X = x * e.sx, Y = y * e.sy;
    return [e.cx + X * c - Y * s, e.cy + X * s + Y * c];
  });
}

function toLocal(e, px, py) {
  const dx = px - e.cx, dy = py - e.cy;
  const c = Math.cos(-e.rot), s = Math.sin(-e.rot);
  return [(dx * c - dy * s) / e.sx, (dx * s + dy * c) / e.sy];
}

function hit(e, px, py) {
  const [x, y] = toLocal(e, px, py);
  return x >= Math.min(e.x0, e.x1) && x <= Math.max(e.x0, e.x1) && y >= Math.min(e.y0, e.y1) && y <= Math.max(e.y0, e.y1);
}

/** Canvas point -> the clip's source uv (0..1), using its base crop. */
export function canvasToUv(e, clip, px, py) {
  const [lx, ly] = toLocal(e, px, py);
  const c = clip.crop || { l: 0, t: 0, r: 0, b: 0 };
  const u = c.l + ((lx - e.x0) / (e.x1 - e.x0)) * (1 - c.l - c.r);
  const v = c.t + ((ly - e.y0) / (e.y1 - e.y0)) * (1 - c.t - c.b);
  return [Math.max(0, Math.min(1, u)), Math.max(0, Math.min(1, v))];
}

/** The pen cursor: a pen nib (white with a dark edge), its tip at the click point. */
const PEN_CURSOR = (() => {
  const paths = '<path d="M15.7 21.3a1 1 0 0 1-1.4 0l-1.6-1.6a1 1 0 0 1 0-1.4l5.6-5.6a1 1 0 0 1 1.4 0l1.6 1.6a1 1 0 0 1 0 1.4z"/><path d="m18 13-1.4-6.9a1 1 0 0 0-.7-.8L3.2 2a1 1 0 0 0-1.2 1.2l3.3 12.7a1 1 0 0 0 .8.7L13 18"/><path d="m2.3 2.3 7.3 7.3"/><circle cx="11" cy="11" r="2"/>';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#000" stroke-width="3.5">${paths}</g><g stroke="#fff" stroke-width="1.6">${paths}</g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 2 2, crosshair`;
})();

/** Like canvasToUv, without clamping (pen points and their handles may sit outside the clip). */
function uvOf(e, clip, px, py) {
  const [lx, ly] = toLocal(e, px, py);
  const c = clip.crop || { l: 0, t: 0, r: 0, b: 0 };
  return [c.l + ((lx - e.x0) / (e.x1 - e.x0)) * (1 - c.l - c.r), c.t + ((ly - e.y0) / (e.y1 - e.y0)) * (1 - c.t - c.b)];
}

/** Clip uv -> canvas pixels (the inverse of uvOf). */
function uvToCanvas(e, clip, u, v) {
  const c = clip.crop || { l: 0, t: 0, r: 0, b: 0 };
  const lx = e.x0 + ((u - c.l) / (1 - c.l - c.r)) * (e.x1 - e.x0);
  const ly = e.y0 + ((v - c.t) / (1 - c.t - c.b)) * (e.y1 - e.y0);
  const X = lx * e.sx, Y = ly * e.sy;
  const co = Math.cos(e.rot), si = Math.sin(e.rot);
  return [e.cx + X * co - Y * si, e.cy + X * si + Y * co];
}

/** SVG path data for pen points already in screen pixels. */
function pathD(pts, closed) {
  if (!pts.length) return '';
  const seg = (a, b) => (a.ox || a.oy || b.ix || b.iy ? `C${a.x + a.ox},${a.y + a.oy} ${b.x + b.ix},${b.y + b.iy} ${b.x},${b.y}` : `L${b.x},${b.y}`);
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) d += seg(pts[i - 1], pts[i]);
  if (closed && pts.length > 2) d += `${seg(pts[pts.length - 1], pts[0])}Z`;
  return d;
}

/**
 * Where a path's points live and how to get them on screen and back:
 * a pen mask in the clip's uv space, or a custom shape in its own -0.5..0.5 box.
 */
function pathSpace(kind, e, clip) {
  if (kind === 'mask') {
    return {
      toCanvas: (x, y) => uvToCanvas(e, clip, x, y),
      fromCanvas: (px, py) => uvOf(e, clip, px, py),
    };
  }
  const w = e.x1 - e.x0 || 1, h = e.y1 - e.y0 || 1;
  const co = Math.cos(e.rot), si = Math.sin(e.rot);
  return {
    toCanvas: (x, y) => {
      const X = x * w * e.sx, Y = y * h * e.sy;
      return [e.cx + X * co - Y * si, e.cy + X * si + Y * co];
    },
    fromCanvas: (px, py) => {
      const [lx, ly] = toLocal(e, px, py);
      return [lx / w, ly / h];
    },
  };
}

function Interaction({ cssW, cssH }) {
  const [layout, setLayout] = useState({ entries: [], w: 1, h: 1 });
  const selection = useStudio((s) => s.selection);
  const tool = useStudio((s) => s.canvasTool);
  const cropMode = useStudio((s) => s.cropMode);
  const doc = useStudio((s) => s.doc);
  const ref = useRef(null);
  const [draft, setDraft] = useState(null);
  // the path being drawn with the pen tool, in canvas pixels
  const [pen, setPen] = useState(null);
  const penRef = useRef(null);
  penRef.current = pen;
  const S = useStudio.getState;

  useEffect(() => {
    let raf = 0;
    const attach = () => {
      const p = getPlayer();
      if (!p) return (raf = requestAnimationFrame(attach));
      return p.subscribe((entries, w, h) => {
        setLayout((prev) => {
          const sel = new Set(S().selection);
          const key = (list) => JSON.stringify(list.filter((x) => sel.has(x.id)).map((x) => [x.cx | 0, x.cy | 0, x.rot.toFixed(3), x.sx.toFixed(3), x.x0 | 0, x.y0 | 0, x.x1 | 0, x.y1 | 0]));
          if (prev.w === w && prev.h === h && key(prev.entries) === key(entries) && prev.entries.length === entries.length) return prev;
          return { entries, w, h };
        });
      });
    };
    const unsub = attach();
    return () => {
      cancelAnimationFrame(raf);
      typeof unsub === 'function' && unsub();
    };
  }, [S]);

  const k = cssW / layout.w || 1;
  // the overlay can be re-mounted mid-drag (hot reload, layout change): fall back to where it last was
  const lastRect = useRef(null);
  const toCanvas = (e) => {
    const r = ref.current?.getBoundingClientRect() || lastRect.current;
    if (ref.current) lastRect.current = r;
    if (!r) return [0, 0];
    return [(e.clientX - r.left) / k, (e.clientY - r.top) / k];
  };
  const selected = layout.entries.filter((e) => selection.includes(e.id));
  const primary = selected[selected.length - 1];
  const clip = primary && doc.clips.find((c) => c.id === primary.id);
  const local = () => S().time - (clip?.start || 0);

  const drag = (e, onMove, onUp) => {
    e.preventDefault();
    e.stopPropagation();
    let started = false;
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    const move = (ev) => {
      // the overlay went away mid-drag: end the drag instead of acting on a stale layout
      if (!ref.current) return stop();
      if (!started) {
        S().checkpoint();
        started = true;
      }
      onMove(ev);
    };
    const up = (ev) => {
      stop();
      if (ref.current) onUp?.(ev, started);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onBackgroundDown = (e) => {
    if (e.button !== 0) return;
    const [px, py] = toCanvas(e);
    if (tool) return startTool(e, px, py);
    // topmost first (layout is in draw order)
    const target = [...layout.entries].reverse().find((x) => hit(x, px, py));
    if (!target) return S().select([]);
    if (target.id === CAPTIONS_ID) {
      S().select([CAPTIONS_ID]);
      return startCaptionMove(e);
    }
    const track = S().doc.tracks.find((t) => t.id === S().doc.clips.find((c) => c.id === target.id)?.trackId);
    if (track?.locked) return;
    if (!S().selection.includes(target.id)) S().select([target.id], e.shiftKey);
    startMove(e, target.id);
  };

  const startMove = (e, id) => {
    const c0 = S().doc.clips.find((c) => c.id === id);
    const lt = S().time - c0.start;
    const x0 = valueAt(c0, 'x', lt), y0 = valueAt(c0, 'y', lt);
    const [sx, sy] = toCanvas(e);
    drag(e, (ev) => {
      const [px, py] = toCanvas(ev);
      let nx = x0 + (px - sx) / layout.w;
      let ny = y0 + (py - sy) / layout.h;
      // snap to centre lines
      if (Math.abs(nx) < 0.01) nx = 0;
      if (Math.abs(ny) < 0.01) ny = 0;
      S().mutate((d) => {
        ops.setAnimated(d, id, 'x', nx, lt);
        ops.setAnimated(d, id, 'y', ny, lt);
      });
    });
  };

  // the caption's position is stored like the caption templates do it: % of the frame
  const startCaptionMove = (e) => {
    const style = S().doc.captions.style;
    const [sx, sy] = toCanvas(e);
    drag(e, (ev) => {
      const [px, py] = toCanvas(ev);
      let x = style.positionX + ((px - sx) / layout.w) * 100;
      let y = style.positionY + ((py - sy) / layout.h) * 100;
      if (Math.abs(x - 50) < 1.2) x = 50;
      S().mutate((d) => (d.captions = { ...d.captions, style: { ...d.captions.style, positionX: Math.round(Math.max(0, Math.min(100, x)) * 10) / 10, positionY: Math.round(Math.max(0, Math.min(100, y)) * 10) / 10, position: 'custom' } }));
    });
  };

  const startScale = (e) => {
    const s0 = valueAt(clip, 'scale', local());
    const [px0, py0] = toCanvas(e);
    const d0 = Math.hypot(px0 - primary.cx, py0 - primary.cy) || 1;
    const lt = local();
    drag(e, (ev) => {
      const [px, py] = toCanvas(ev);
      const s = Math.max(0.02, (s0 * Math.hypot(px - primary.cx, py - primary.cy)) / d0);
      S().mutate((d) => ops.setAnimated(d, clip.id, 'scale', Math.round(s * 1000) / 1000, lt));
    });
  };

  const startRotate = (e) => {
    const r0 = valueAt(clip, 'rotation', local());
    const [px0, py0] = toCanvas(e);
    const a0 = Math.atan2(py0 - primary.cy, px0 - primary.cx);
    const lt = local();
    drag(e, (ev) => {
      const [px, py] = toCanvas(ev);
      let r = r0 + ((Math.atan2(py - primary.cy, px - primary.cx) - a0) * 180) / Math.PI;
      if (ev.shiftKey) r = Math.round(r / 15) * 15;
      S().mutate((d) => ops.setAnimated(d, clip.id, 'rotation', Math.round(r * 10) / 10, lt));
    });
  };

  const startCrop = (e, edge) => {
    const crop = { ...clip.crop };
    const dw = (primary.x1 - primary.x0) / (1 - crop.l - crop.r);
    const dh = (primary.y1 - primary.y0) / (1 - crop.t - crop.b);
    const fullL = primary.x0 - crop.l * dw, fullT = primary.y0 - crop.t * dh;
    const lt = local();
    drag(e, (ev) => {
      const [px, py] = toCanvas(ev);
      const [lx, ly] = toLocal(primary, px, py);
      const u = (lx - fullL) / dw, v = (ly - fullT) / dh;
      const val = { l: u, r: 1 - u, t: v, b: 1 - v }[edge];
      const other = { l: crop.r, r: crop.l, t: crop.b, b: crop.t }[edge];
      S().mutate((d) => ops.setAnimated(d, clip.id, `crop.${edge}`, Math.max(0, Math.min(0.95 - other, Math.round(val * 1000) / 1000)), lt));
    });
  };

  // text box sides: the box stays centred on the clip, so both opposite sides move together
  const startBoxResize = (e, edge) => {
    const unit = layout.h / 1080;
    const horiz = edge === 'l' || edge === 'r';
    drag(e, (ev) => {
      const [px, py] = toCanvas(ev);
      const [lx, ly] = toLocal(primary, px, py);
      const v = Math.round(Math.max(horiz ? 40 : 20, (2 * Math.abs(horiz ? lx : ly)) / unit));
      S().mutate((d) => {
        const c = d.clips.find((x) => x.id === clip.id);
        if (c?.text) c.text[horiz ? 'boxW' : 'boxH'] = v;
      });
    });
  };

  const startTool = (e, px, py) => {
    if (tool.type === 'pen') return penDown(e, px, py);
    const target = layout.entries.find((x) => x.id === tool.clipId);
    const tclip = S().doc.clips.find((c) => c.id === tool.clipId);
    if (!target || !tclip) return S().notify('Move the playhead over the clip first', 'error');
    if (tool.type === 'pick') {
      const [u, v] = canvasToUv(target, tclip, px, py);
      tool.onPick?.(u, v);
      S().setCanvasTool(null);
      return;
    }
    if (tool.type === 'box') {
      const start = [px, py];
      drag(e, (ev) => setDraft({ a: start, b: toCanvas(ev) }), (ev) => {
        const end = toCanvas(ev);
        setDraft(null);
        const [u0, v0] = canvasToUv(target, tclip, start[0], start[1]);
        const [u1, v1] = canvasToUv(target, tclip, end[0], end[1]);
        const boxUv = { x: Math.min(u0, u1), y: Math.min(v0, v1), w: Math.abs(u1 - u0), h: Math.abs(v1 - v0) };
        S().setCanvasTool(null);
        if (boxUv.w > 0.01 && boxUv.h > 0.01) tool.onDone?.(boxUv);
      });
      return;
    }
    if (tool.type === 'brush') {
      const points = [canvasToUv(target, tclip, px, py)];
      S().checkpoint();
      const stroke = { points, size: tool.size || 0.06, erase: !!tool.erase, soft: tool.soft ?? 0.01 };
      S().mutate((d) => {
        const c = d.clips.find((x) => x.id === tclip.id);
        c.mask.type = 'brush';
        c.mask.strokes = [...(c.mask.strokes || []), stroke];
      });
      const move = (ev) => {
        const [qx, qy] = toCanvas(ev);
        points.push(canvasToUv(target, tclip, qx, qy));
        S().mutate((d) => {
          const c = d.clips.find((x) => x.id === tclip.id);
          c.mask.strokes[c.mask.strokes.length - 1] = { ...stroke, points: [...points] };
        });
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    }
  };

  // ---- pen tool: click to add a corner, drag to pull out curve handles ----
  const penDown = (e, px, py) => {
    e.preventDefault();
    e.stopPropagation();
    const pts = penRef.current?.points || [];
    if (pts.length >= 3 && Math.hypot(px - pts[0].x, py - pts[0].y) * k < 9) return finishPen(true);
    const p = { x: px, y: py, ix: 0, iy: 0, ox: 0, oy: 0 };
    setPen({ points: [...pts, p], hover: null });
    const move = (ev) => {
      const [qx, qy] = toCanvas(ev);
      const dx = qx - px, dy = qy - py;
      if (Math.hypot(dx, dy) * k < 3) return;
      // symmetric handles, as Premiere / Resolve pull them out
      Object.assign(p, { ox: dx, oy: dy, ix: -dx, iy: -dy });
      setPen((cur) => cur && { ...cur, points: [...cur.points] });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const finishPen = (closed) => {
    const t0 = S().canvasTool;
    const pts = penRef.current?.points || [];
    setPen(null);
    S().setCanvasTool(null);
    if (!t0) return;
    if (t0.mode === 'mask') {
      const target = layout.entries.find((x) => x.id === t0.clipId);
      const tclip = S().doc.clips.find((c) => c.id === t0.clipId);
      if (!target || !tclip) return S().notify('Move the playhead over the clip to draw its mask', 'error');
      if (pts.length < 3) return S().notify('A mask needs at least 3 points', 'error');
      const space = pathSpace('mask', target, tclip);
      const points = pts.map((p) => {
        const [x, y] = space.fromCanvas(p.x, p.y);
        const [ix, iy] = space.fromCanvas(p.x + p.ix, p.y + p.iy);
        const [ox, oy] = space.fromCanvas(p.x + p.ox, p.y + p.oy);
        return { x, y, ix: ix - x, iy: iy - y, ox: ox - x, oy: oy - y };
      });
      S().commit((d) => {
        const c = d.clips.find((x) => x.id === tclip.id);
        c.mask = { ...DEFAULT_MASK, ...c.mask, type: 'path', points };
      });
      return;
    }
    // a new custom shape: its box is the path's bounds; points are stored relative to it
    if (pts.length < 2) return;
    const W = layout.w, H = layout.h, unit = H / 1080;
    const xs = pts.flatMap((p) => [p.x, p.x + p.ix, p.x + p.ox]);
    const ys = pts.flatMap((p) => [p.y, p.y + p.iy, p.y + p.oy]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const bw = Math.max(4, maxX - minX), bh = Math.max(4, maxY - minY);
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const isClosed = closed && pts.length > 2;
    const points = pts.map((p) => ({ x: (p.x - cx) / bw, y: (p.y - cy) / bh, ix: p.ix / bw, iy: p.iy / bh, ox: p.ox / bw, oy: p.oy / bh }));
    addClip('shape', {
      name: 'Custom shape',
      shape: { type: 'path', points, closed: isClosed, fill: isClosed ? '#ff6b35' : 'transparent', stroke: '#ffffff', strokeWidth: isClosed ? 0 : 6, w: bw / unit, h: bh / unit, anim: 'none' },
      transform: { x: (cx - W / 2) / W, y: (cy - H / 2) / H, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false },
    });
  };

  // pen keys: Enter finishes, Shift+Enter leaves a shape open, Backspace removes the last point, Esc cancels
  const finishRef = useRef(finishPen);
  finishRef.current = finishPen;
  useEffect(() => {
    if (tool?.type !== 'pen') {
      setPen(null);
      return;
    }
    setPen({ points: [], hover: null });
    const onKey = (e) => {
      const keys = ['Enter', 'Escape', 'Backspace', 'Delete'];
      if (!keys.includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setPen(null);
        S().setCanvasTool(null);
      } else if (e.key === 'Enter') finishRef.current(!(e.shiftKey && S().canvasTool?.mode !== 'mask'));
      else setPen((cur) => cur && { ...cur, points: cur.points.slice(0, -1) });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool?.type, tool?.mode, tool?.clipId]);

  // ---- editing an existing path: drag points and handles ----
  const editing = (() => {
    if (!primary || !clip || tool) return null;
    if (clip.kind === 'shape' && clip.shape?.type === 'path' && clip.shape.points?.length) return { kind: 'shape', points: clip.shape.points, closed: clip.shape.closed !== false };
    if (clip.mask?.type === 'path' && clip.mask.points?.length) return { kind: 'mask', points: clip.mask.points, closed: true };
    return null;
  })();
  const space = editing && pathSpace(editing.kind, primary, clip);
  const writePoints = (d, fn) => {
    const c = d.clips.find((x) => x.id === clip.id);
    const list = editing.kind === 'mask' ? c.mask.points : c.shape.points;
    fn(list);
  };
  const dragPoint = (e, i, part) => {
    if (e.button === 2) return;
    const p0 = editing.points[i];
    drag(e, (ev) => {
      const [px, py] = toCanvas(ev);
      const [x, y] = space.fromCanvas(px, py);
      S().mutate((d) => writePoints(d, (list) => {
        const p = list[i];
        if (part === 'pt') {
          p.x = x;
          p.y = y;
        } else {
          const dx = x - p.x, dy = y - p.y;
          const [a, b] = part === 'out' ? ['o', 'i'] : ['i', 'o'];
          p[`${a}x`] = dx;
          p[`${a}y`] = dy;
          // Alt breaks the tangent (a corner with independent handles)
          if (!ev.altKey) {
            const len = Math.hypot(p0[`${b}x`] || 0, p0[`${b}y`] || 0) || Math.hypot(dx, dy);
            const k2 = len / (Math.hypot(dx, dy) || 1);
            p[`${b}x`] = -dx * k2;
            p[`${b}y`] = -dy * k2;
          }
        }
      }));
    });
  };
  // double-click a point: sharp corner <-> smooth curve
  const toggleSmooth = (i) => S().commit((d) => writePoints(d, (list) => {
    const p = list[i];
    if (p.ix || p.iy || p.ox || p.oy) Object.assign(p, { ix: 0, iy: 0, ox: 0, oy: 0 });
    else {
      const a = list[(i - 1 + list.length) % list.length], b = list[(i + 1) % list.length];
      const dx = (b.x - a.x) * 0.2, dy = (b.y - a.y) * 0.2;
      Object.assign(p, { ox: dx, oy: dy, ix: -dx, iy: -dy });
    }
  }));
  // right-click a point: remove it
  const removePoint = (e, i) => {
    e.preventDefault();
    e.stopPropagation();
    if (editing.points.length <= (editing.kind === 'mask' || editing.closed ? 3 : 2)) return S().notify('A path needs more points than that', 'error');
    S().commit((d) => writePoints(d, (list) => list.splice(i, 1)));
  };

  const css = (p) => [p[0] * k, p[1] * k];
  const sel = selected.map((e) => ({ e, pts: corners(e).map(css) }));
  const isMedia = clip && ['video', 'image', 'gif', 'compound', 'lottie'].includes(clip.kind);

  return (
    <div
      ref={ref}
      className="absolute inset-0"
      style={{ cursor: tool?.type === 'pen' ? PEN_CURSOR : tool ? 'crosshair' : 'default', touchAction: 'none' }}
      onPointerDown={onBackgroundDown}
      onPointerMove={tool?.type === 'pen' ? (e) => {
        const h = toCanvas(e);
        setPen((cur) => cur && { ...cur, hover: h });
      } : undefined}
      onDragOver={(e) => e.preventDefault()}
    >
      <svg className="absolute inset-0 w-full h-full pointer-events-none overflow-visible">
        {sel.map(({ e, pts }) => (
          <polygon key={e.id} points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke={cropMode && isMedia ? '#ffd60a' : '#ff6b35'} strokeWidth="1.5" />
        ))}
        {draft && <rect x={Math.min(draft.a[0], draft.b[0]) * k} y={Math.min(draft.a[1], draft.b[1]) * k} width={Math.abs(draft.b[0] - draft.a[0]) * k} height={Math.abs(draft.b[1] - draft.a[1]) * k} fill="rgba(255,107,53,0.15)" stroke="#ff6b35" strokeDasharray="4 3" />}
        {clip && clip.mask?.type && !['none', 'brush', 'path'].includes(clip.mask.type) && primary && <MaskOutline e={primary} clip={clip} k={k} />}
        {editing && (() => {
          const scr = editing.points.map((p) => {
            const [x, y] = css(space.toCanvas(p.x, p.y));
            const [ix, iy] = css(space.toCanvas(p.x + (p.ix || 0), p.y + (p.iy || 0)));
            const [ox, oy] = css(space.toCanvas(p.x + (p.ox || 0), p.y + (p.oy || 0)));
            return { x, y, ix: ix - x, iy: iy - y, ox: ox - x, oy: oy - y };
          });
          return (
            <g>
              <path d={pathD(scr, editing.closed)} fill="none" stroke={editing.kind === 'mask' ? '#64d2ff' : '#ff9a3c'} strokeWidth="1.5" strokeDasharray={editing.kind === 'mask' ? '5 4' : undefined} />
              {scr.map((p, i) => (p.ix || p.iy || p.ox || p.oy) && (
                <g key={i} stroke="rgba(255,255,255,0.7)" strokeWidth="1">
                  <line x1={p.x} y1={p.y} x2={p.x + p.ix} y2={p.y + p.iy} />
                  <line x1={p.x} y1={p.y} x2={p.x + p.ox} y2={p.y + p.oy} />
                </g>
              ))}
            </g>
          );
        })()}
        {pen && (() => {
          const pts = pen.points.map((p) => ({ x: p.x * k, y: p.y * k, ix: p.ix * k, iy: p.iy * k, ox: p.ox * k, oy: p.oy * k }));
          const last = pts[pts.length - 1];
          const nearFirst = pen.hover && pts.length >= 3 && Math.hypot(pen.hover[0] - pen.points[0].x, pen.hover[1] - pen.points[0].y) * k < 9;
          return (
            <g>
              {pts.length > 0 && <path d={pathD(pts, false)} fill={tool?.mode === 'mask' ? 'rgba(100,210,255,0.12)' : 'rgba(255,154,60,0.15)'} stroke={tool?.mode === 'mask' ? '#64d2ff' : '#ff9a3c'} strokeWidth="1.5" />}
              {last && pen.hover && <line x1={last.x} y1={last.y} x2={pen.hover[0] * k} y2={pen.hover[1] * k} stroke="rgba(255,255,255,0.55)" strokeDasharray="4 4" />}
              {pts.map((p, i) => (
                <g key={i}>
                  {(p.ox || p.oy) && (
                    <g stroke="rgba(255,255,255,0.7)">
                      <line x1={p.x + p.ix} y1={p.y + p.iy} x2={p.x + p.ox} y2={p.y + p.oy} />
                      <circle cx={p.x + p.ox} cy={p.y + p.oy} r="3" fill="#fff" />
                      <circle cx={p.x + p.ix} cy={p.y + p.iy} r="3" fill="#fff" />
                    </g>
                  )}
                  <rect x={p.x - 4} y={p.y - 4} width="8" height="8" fill={i === 0 && nearFirst ? '#ff9a3c' : '#fff'} stroke="#000" strokeWidth="1" />
                </g>
              ))}
            </g>
          );
        })()}
      </svg>
      {editing && (() => editing.points.map((p, i) => {
        const pt = css(space.toCanvas(p.x, p.y));
        const handles = [];
        if (p.ix || p.iy) handles.push(['in', css(space.toCanvas(p.x + p.ix, p.y + p.iy))]);
        if (p.ox || p.oy) handles.push(['out', css(space.toCanvas(p.x + p.ox, p.y + p.oy))]);
        return (
          <div key={i}>
            <div
              className="st-pen-pt"
              style={{ left: pt[0] - 5, top: pt[1] - 5 }}
              title="Drag to move · double-click: corner / curve · right-click: remove"
              onPointerDown={(e) => dragPoint(e, i, 'pt')}
              onDoubleClick={() => toggleSmooth(i)}
              onContextMenu={(e) => removePoint(e, i)}
            />
            {handles.map(([part, h]) => (
              <div key={part} className="st-pen-handle" style={{ left: h[0] - 4, top: h[1] - 4 }} title="Drag to bend · Alt: move this handle alone" onPointerDown={(e) => dragPoint(e, i, part)} />
            ))}
          </div>
        );
      }))()}
      {primary && clip && !tool && (() => {
        const pts = corners(primary).map(css);
        const top = [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2];
        const c = [primary.cx * k, primary.cy * k];
        const dirX = top[0] - c[0], dirY = top[1] - c[1];
        const len = Math.hypot(dirX, dirY) || 1;
        const rot = [top[0] + (dirX / len) * 24, top[1] + (dirY / len) * 24];
        const mids = { t: top, r: [(pts[1][0] + pts[2][0]) / 2, (pts[1][1] + pts[2][1]) / 2], b: [(pts[2][0] + pts[3][0]) / 2, (pts[2][1] + pts[3][1]) / 2], l: [(pts[3][0] + pts[0][0]) / 2, (pts[3][1] + pts[0][1]) / 2] };
        return (
          <>
            {cropMode && isMedia
              ? Object.entries(mids).map(([edge, p]) => (
                  <Handle key={edge} p={p} shape="bar" onPointerDown={(e) => startCrop(e, edge)} title={`Crop ${edge}`} />
                ))
              : pts.map((p, i) => <Handle key={i} p={p} onPointerDown={startScale} title="Scale" cursor="nwse-resize" />)}
            {!cropMode && clip.kind === 'text' && clip.text?.box &&
              Object.entries(mids)
                .filter(([edge]) => clip.text.boxFit !== 'height' || edge === 'l' || edge === 'r')
                .map(([edge, p]) => (
                  <Handle key={`box-${edge}`} p={p} shape="bar" onPointerDown={(e) => startBoxResize(e, edge)} title={edge === 'l' || edge === 'r' ? 'Box width' : 'Box height'} cursor={edge === 'l' || edge === 'r' ? 'ew-resize' : 'ns-resize'} />
                ))}
            {!cropMode && <Handle p={rot} round onPointerDown={startRotate} title="Rotate (Shift = 15° steps)" cursor="grab" />}
          </>
        );
      })()}
    </div>
  );
}

function MaskOutline({ e, clip, k }) {
  const m = clip.mask;
  const c = clip.crop || { l: 0, t: 0, r: 0, b: 0 };
  // uv -> local -> canvas
  const toCss = (u, v) => {
    const lx = e.x0 + ((u - c.l) / (1 - c.l - c.r)) * (e.x1 - e.x0);
    const ly = e.y0 + ((v - c.t) / (1 - c.t - c.b)) * (e.y1 - e.y0);
    const X = lx * e.sx, Y = ly * e.sy;
    const co = Math.cos(e.rot), si = Math.sin(e.rot);
    return [(e.cx + X * co - Y * si) * k, (e.cy + X * si + Y * co) * k];
  };
  const cu = 0.5 + m.x, cv = 0.5 + m.y;
  const pts = [];
  const N = 48;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    let du, dv;
    if (m.type === 'ellipse' || m.type === 'circle' || m.type === 'heart' || m.type === 'star') {
      du = Math.cos(a) * m.w / 2;
      dv = Math.sin(a) * m.h / 2;
    } else {
      const q = i / N;
      const side = Math.floor(q * 4), f = (q * 4) % 1;
      [du, dv] = [[-0.5 + f, -0.5], [0.5, -0.5 + f], [0.5 - f, 0.5], [-0.5, 0.5 - f]][side];
      du *= m.w;
      dv *= m.h;
    }
    const r = ((m.rotation || 0) * Math.PI) / 180;
    pts.push(toCss(cu + du * Math.cos(r) - dv * Math.sin(r), cv + du * Math.sin(r) + dv * Math.cos(r)));
  }
  return <polygon points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke="#64d2ff" strokeDasharray="5 4" strokeWidth="1.2" />;
}

function Handle({ p, onPointerDown, title, round, shape, cursor = 'pointer' }) {
  const size = shape === 'bar' ? [16, 6] : [10, 10];
  return (
    <div
      title={title}
      onPointerDown={onPointerDown}
      className="absolute z-10"
      style={{
        left: p[0] - size[0] / 2, top: p[1] - size[1] / 2, width: size[0], height: size[1],
        background: shape === 'bar' ? '#ffd60a' : '#fff', border: '1.5px solid #ff6b35', borderRadius: round ? '50%' : 2, cursor,
      }}
    />
  );
}

const VIEWER_ZOOMS = [0.25, 0.5, 0.75, 1, 1.5, 2];

/** Read a typed time: frames ("1250"), seconds ("12.5s"), or timecode ("1:02", "01:02:12", "1:01:02:12"). */
function parseTime(text, fps, unit) {
  const v = text.trim().toLowerCase();
  if (!v) return null;
  if (/^\d+(\.\d+)?s$/.test(v)) return parseFloat(v);
  if (/^\d+$/.test(v) && unit === 'frames') return Number(v) / fps;
  if (/^\d+(\.\d+)?$/.test(v)) return parseFloat(v);
  const parts = v.split(/[:;.]/).map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 60 + parts[1] + parts[2] / fps;
  if (parts.length === 4) return parts[0] * 3600 + parts[1] * 60 + parts[2] + parts[3] / fps;
  return null;
}

/** Current time: click to type a time and jump there. */
function Timecode() {
  const time = useStudio((s) => s.time);
  const fps = useStudio((s) => s.doc.settings.fps);
  const total = useStudio((s) => projectDuration(s.doc));
  const limit = useStudio((s) => timelineEnd(s.doc));
  const unit = useStudio((s) => s.prefs.timeUnit);
  const [editing, setEditing] = useState(null);
  const commit = () => {
    const t = parseTime(editing ?? '', fps, unit);
    if (t != null) playback.seek(Math.max(0, Math.min(limit, t)));
    setEditing(null);
  };
  return (
    <div className="st-tc" title={`Click to go to a time. Frame ${frameAt(time, fps)} of ${frameAt(total, fps)} · ${fps} fps`}>
      {editing != null ? (
        <input
          autoFocus
          className="st-tc-input"
          value={editing}
          onChange={(e) => setEditing(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') setEditing(null);
            e.stopPropagation();
          }}
          aria-label="Go to time"
        />
      ) : (
        <button type="button" className="st-tc-now" onClick={() => setEditing(formatUnit(time, fps, unit))}>
          {formatUnit(time, fps, unit)}
        </button>
      )}
      <span className="st-tc-total">/ {formatUnit(total, fps, unit)}{unit === 'frames' ? ' fr' : ''}</span>
    </div>
  );
}

function Transport({ fitScale }) {
  const t = useT();
  const playing = useStudio((s) => s.playing);
  const prefs = useStudio((s) => s.prefs);
  const cropMode = useStudio((s) => s.cropMode);
  const S = useStudio.getState;
  const zoom = prefs.viewerZoom;
  const zoomLabel = zoom === 'fit' ? `Fit ${Math.round((fitScale || 1) * 100)}%` : `${Math.round(zoom * 100)}%`;
  const qualityLabel = { auto: 'Auto', 1: 'Full', 0.5: '1/2', 0.25: '1/4' }[prefs.quality] || 'Auto';
  const media = useStudio((s) => s.doc.media);
  const videos = media.filter((m) => m.type === 'video');
  const proxiesReady = videos.filter((m) => m.proxy === 'ready').length;
  const proxiesMaking = videos.some((m) => m.proxy === 'making');
  const proxyTitle = prefs.proxies
    ? `Proxy on: plays light copies of your videos (${proxiesReady}/${videos.length} ready${proxiesMaking ? ', making more' : ''}). The export always uses the originals. Click to use the originals.`
    : 'Proxy off: playing the original files. Click to play light copies instead (smoother on slower devices).';
  const toggleProxies = () => {
    const on = !prefs.proxies;
    S().setPref('proxies', on);
    if (on) for (const m of videos) if (m.proxy === 'none' || m.proxy === 'failed' || !m.proxy) queueProxy(m.id);
  };

  const zoomItems = [
    { label: `${zoom === 'fit' ? '✓  ' : '    '}Fit to viewer`, onClick: () => S().setPref('viewerZoom', 'fit') },
    '-',
    ...VIEWER_ZOOMS.map((z) => ({ label: `${zoom === z ? '✓  ' : '    '}${Math.round(z * 100)}%`, onClick: () => S().setPref('viewerZoom', z) })),
    '-',
    ...[['dark', 'Dark backdrop'], ['black', 'Black backdrop'], ['grey', 'Grey backdrop (for judging colour)']].map(([v, l]) => ({
      label: `${(prefs.viewerBg || 'dark') === v ? '✓  ' : '    '}${l}`, onClick: () => S().setPref('viewerBg', v),
    })),
  ];
  const zoomMenu = (e) => openMenu(e, zoomItems);
  const current = prefs.quality || 'auto';
  const projectFps = useStudio.getState().doc?.settings.fps || 30;
  const autoNow = getPlayer()?.perfStatus().auto;
  const autoLabel = autoNow && autoNow < 1 ? ` (now ${Math.round(autoNow * 100)}%)` : '';
  const qualityItems = [
    // what the editor detected, and so what Auto tunes itself for
    { label: describePerf(), disabled: true },
    '-',
    { label: 'Resolution while playing', disabled: true },
    ...[['auto', `Auto: adapts to this device${autoLabel}`], [1, 'Full: the real clip, sharpest'], [0.5, 'Half (1/2): smoother playback'], [0.25, 'Quarter (1/4): fastest']].map(([v, l]) => ({
      label: `${current === v ? '✓  ' : '    '}${l}`, onClick: () => S().setPref('quality', v),
    })),
    '-',
    { label: 'Frame rate while playing', disabled: true },
    ...[
      ['smooth', `Smooth: every screen refresh (${getPlayer()?.hz || 60} fps on this screen)`],
      [60, 'Up to 60 fps'],
      ['project', `Project rate (${projectFps} fps, lightest)`],
    ].map(([v, l]) => ({ label: `${(prefs.previewFps ?? 'smooth') === v ? '✓  ' : '    '}${l}`, onClick: () => S().setPref('previewFps', v) })),
  ];
  const qualityMenu = (e) => openMenu(e, qualityItems);
  // narrow viewer: zoom, quality and proxy share one menu
  const viewMenu = (e) => openMenu(e, [
    { label: 'Zoom', disabled: true },
    ...zoomItems,
    '-',
    { label: t('Quality'), disabled: true },
    ...qualityItems,
    '-',
    { label: `${prefs.proxies ? '✓  ' : '    '}Proxy playback${proxiesMaking ? ' (making…)' : ''}`, onClick: toggleProxies },
  ]);
  const guidesOn = cropMode || prefs.safeArea || prefs.grid;
  const guidesMenu = (e) => openMenu(e, [
    { label: `${cropMode ? '✓  ' : '    '}${t('Crop')} on canvas`, onClick: () => S().setCropMode(!cropMode) },
    { label: `${prefs.safeArea ? '✓  ' : '    '}${t('Safe area')}`, onClick: () => S().setPref('safeArea', !prefs.safeArea) },
    { label: `${prefs.grid ? '✓  ' : '    '}${t('Grid')}`, onClick: () => S().setPref('grid', !prefs.grid) },
  ]);

  return (
    <div className="st-transport">
      <div className="st-tx-row">
        {/* left: where we are */}
        <div className="flex items-center gap-2 min-w-0">
          <Timecode />
        </div>

        {/* centre: transport */}
        <div className="flex items-center gap-2">
          <div className="st-htools" role="group" aria-label="Transport">
            <button type="button" className="st-htool" title="Go to start (Home)" aria-label="Go to start" onClick={playback.toStart}><ChevronFirst className="w-4 h-4" /></button>
            <button type="button" className="st-htool st-hide-sm st-tx-edit" title="Previous edit point (↑)" aria-label="Previous edit point" onClick={playback.prevEdit}><ChevronsLeft className="w-4 h-4" /></button>
            <button type="button" className="st-htool" title="Previous frame (←)" aria-label="Previous frame" onClick={() => playback.step(-1)}><StepBack className="w-4 h-4" /></button>
          </div>
          <button type="button" className="st-play" data-playing={playing || undefined} title={`${playing ? t('Pause') : t('Play')} (Space)`} aria-label={playing ? t('Pause') : t('Play')} onClick={playback.toggle}>
            {playing ? <Pause className="w-4 h-4" fill="currentColor" /> : <Play className="w-4 h-4 ml-0.5" fill="currentColor" />}
          </button>
          <div className="st-htools" role="group" aria-label="Transport">
            <button type="button" className="st-htool" title="Next frame (→)" aria-label="Next frame" onClick={() => playback.step(1)}><StepForward className="w-4 h-4" /></button>
            <button type="button" className="st-htool st-hide-sm st-tx-edit" title="Next edit point (↓)" aria-label="Next edit point" onClick={playback.nextEdit}><ChevronsRight className="w-4 h-4" /></button>
            <button type="button" className="st-htool" title="Go to end (End)" aria-label="Go to end" onClick={playback.toEnd}><ChevronLast className="w-4 h-4" /></button>
          </div>
          <button type="button" className="st-htool st-solo st-tx-loop" aria-pressed={!!prefs.loop} title={`${t('Loop')} (\\)`} aria-label={t('Loop')} onClick={() => S().setPref('loop', !prefs.loop)}><Repeat className="w-4 h-4" /></button>
        </div>

        {/* right: guides, viewer, output */}
        <div className="flex items-center gap-2 justify-end min-w-0">
          <div className="st-htools st-hide-sm st-tx-guides" role="group" aria-label="Guides">
            <button type="button" className="st-htool st-menu-btn" aria-pressed={guidesOn} title={`${t('Crop')}, ${t('Safe area')} and ${t('Grid')}`} onClick={guidesMenu}><Grid3x3 className="w-4 h-4" /><ChevronDown className="w-3 h-3 opacity-60" /></button>
          </div>
          <div className="st-htools st-hide-sm st-tx-viewgroup" role="group" aria-label="Viewer">
            <button type="button" className="st-htool st-menu-btn" title="Viewer zoom and backdrop" onClick={zoomMenu}>{zoomLabel}<ChevronDown className="w-3 h-3 opacity-60" /></button>
            <span className="st-hsep" />
            <button type="button" className="st-htool st-menu-btn" title={`${t('Quality')}: playback resolution (lower plays smoother). Paused frames and the export are always full quality.`} onClick={qualityMenu}><Gauge className="w-3.5 h-3.5 opacity-70" />{qualityLabel}<ChevronDown className="w-3 h-3 opacity-60" /></button>
            <span className="st-hsep" />
            <button type="button" className="st-htool st-menu-btn" aria-pressed={!!prefs.proxies} title={proxyTitle} onClick={toggleProxies}>
              Proxy{proxiesMaking && <span className="st-proxy-dot" aria-hidden />}
            </button>
          </div>
          <div className="st-htools st-hide-sm st-tx-view" role="group" aria-label="Viewer">
            <button type="button" className="st-htool st-menu-btn" title={`Zoom, ${t('Quality')} (${qualityLabel}) and proxy${prefs.proxies ? ' (on)' : ''}`} onClick={viewMenu}>
              {zoomLabel}{prefs.proxies && <span className="st-tx-badge">P</span>}<ChevronDown className="w-3 h-3 opacity-60" />
            </button>
          </div>
          <div className="st-htools" role="group" aria-label="Output">
            <button type="button" className="st-htool st-hide-sm st-tx-shot" title={`${t('Export frame')}: click = PNG, right-click = JPG`} aria-label={t('Export frame')} onClick={() => saveFrame('image/png')} onContextMenu={(e) => {
              e.preventDefault();
              saveFrame('image/jpeg');
            }}><Camera className="w-4 h-4" /></button>
            <button type="button" className="st-htool" title={`${t('Fullscreen')} (F)`} aria-label={t('Fullscreen')} onClick={() => window.dispatchEvent(new Event('studio:fullscreen'))}><Maximize className="w-4 h-4" /></button>
          </div>
        </div>
      </div>
    </div>
  );
}
