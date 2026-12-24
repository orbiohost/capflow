'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Clock, Film, MoreHorizontal } from 'lucide-react';
import { useOpenStudio as useStudio, useShownTime, useTimeEffect } from '../../store';
import { clipEnd, formatTime, formatUnit, frameAt } from '../../model';
import { edit } from '../../actions';
import { askText, openMenu } from '../ui';
import { useDrawWindow } from '../timeline-media';
import { RenderBar, RenderButton } from '../CacheSettings';
import { RulerMarks } from '../../together/RulerMarks';
import { HEADER_W, RULER_H } from './shared';
// true while the CTI is dragged on the ruler: the drag scrolls the lanes itself, so Playhead doesn't
let scrubbing = false;
const EDGE = 40; // px from the lanes' edges where a scrub starts scrolling

// Shift held while placing the CTI: pull it onto the nearest clip in / out point within reach
const CTI_SNAP_PX = 14;
export const snapCti = (t, shift) => {
  if (!shift) return t;
  const s = useStudio.getState();
  const th = CTI_SNAP_PX / s.zoom;
  let best = t, dist = th;
  for (const c of s.doc.clips) {
    for (const edge of [c.start, clipEnd(c)]) {
      const d = Math.abs(edge - t);
      if (d < dist) { dist = d; best = edge; }
    }
  }
  return best;
};

export function Ruler({ timeAt, duration, scrollRef, mobile, onTools }) {
  const zoom = useStudio((s) => s.zoom);
  const markers = useStudio((s) => s.doc.markers);
  const fps = useStudio((s) => s.doc.settings.fps);
  const selectedMarkerId = useStudio((s) => s.selectedMarkerId);
  const ref = useRef(null);
  const S = useStudio.getState;

  const unit = useStudio((s) => s.prefs.timeUnit);
  const total = Math.max(duration + 30, 60);
  const win = useDrawWindow(0, total * zoom);
  const [winStart, winEnd] = win || [];

  // label spacing that leaves ~90px between labels; `div` minor ticks per label
  const scale = useMemo(() => {
    const f = 1 / fps;
    const opts = unit === 'frames'
      ? [1, 2, 5, 10, 20, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000].map((n) => ({ step: n * f, div: n === 1 ? 1 : n === 2 ? 2 : 5 }))
      : [{ step: f, div: 1 }, { step: 2 * f, div: 2 }, { step: 5 * f, div: 5 }, { step: 10 * f, div: 5 }, ...[0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].map((v) => ({ step: v, div: 5 }))];
    return opts.find((o) => o.step * zoom >= 90) || opts[opts.length - 1];
  }, [fps, unit, zoom]);

  useLayoutEffect(() => {
    const c = ref.current;
    if (!c || winStart === undefined) return;
    const x0 = winStart, x1 = winEnd;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.ceil((x1 - x0) * dpr);
    c.height = RULER_H * dpr;
    c.style.left = `${x0}px`;
    c.style.width = `${x1 - x0}px`;
    const ctx = c.getContext('2d');
    ctx.scale(dpr, dpr);
    const css = getComputedStyle(c);
    const faint = css.getPropertyValue('--s-faint') || '#777';
    const dim = css.getPropertyValue('--s-dim') || '#999';
    ctx.font = '10px Inter, sans-serif';
    const { step, div } = scale;
    const minor = step / div;
    // ticks from an integer index: adding 0.2 s repeatedly drifts (1.9999 s would label as 00:01)
    const i0 = Math.max(0, Math.floor(x0 / zoom / minor) - div);
    const i1 = Math.ceil(x1 / zoom / minor);
    for (let i = i0; i <= i1; i++) {
      const tt = i * minor;
      const x = Math.round(tt * zoom - x0) + 0.5;
      const major = i % div === 0;
      ctx.strokeStyle = major ? dim : faint;
      ctx.beginPath();
      ctx.moveTo(x, RULER_H);
      ctx.lineTo(x, RULER_H - (major ? 10 : 4));
      ctx.stroke();
      if (major) {
        ctx.fillStyle = dim;
        ctx.fillText(formatUnit(tt, fps, unit, step < 1), x + 3, 11);
      }
    }
  }, [zoom, scale, fps, unit, winStart, winEnd]);

  const onPointerDown = (e) => {
    if (e.button !== 0 || e.target.closest('[data-marker]')) return;
    if (mobile && e.pointerType === 'touch') {
      // phones: a swipe on the ruler pans like the rest of the timeline; a tap jumps there
      const x0 = e.clientX, y0 = e.clientY;
      const up = (ev) => {
        window.removeEventListener('pointerup', up);
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) return;
        S().setPlaying(false);
        S().scrubTo(timeAt(ev.clientX));
      };
      window.addEventListener('pointerup', up);
      return;
    }
    // clicking / scrubbing the ruler while playing stops playback at that spot
    S().setPlaying(false);
    S().scrubTo(snapCti(timeAt(e.clientX), e.shiftKey));
    scrubbing = true;
    let x = e.clientX;
    let shift = e.shiftKey;
    let raf = 0;
    // dragging the CTI to (or past) either edge of the lanes scrolls them, faster the further out
    const tick = () => {
      raf = 0;
      const el = scrollRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const left = r.left + HEADER_W, right = r.left + el.clientWidth;
      let v = 0;
      if (x > right - EDGE) v = Math.min(60, (x - (right - EDGE)) / 2 + 2);
      else if (x < left + EDGE && el.scrollLeft > 0) v = -Math.min(60, (left + EDGE - x) / 2 + 2);
      if (!v) return;
      const before = el.scrollLeft;
      el.scrollLeft += v;
      if (el.scrollLeft === before) return; // hit the start / end
      S().scrubTo(snapCti(timeAt(Math.max(left, Math.min(right, x))), shift));
      raf = requestAnimationFrame(tick);
    };
    const move = (ev) => {
      x = ev.clientX;
      shift = ev.shiftKey;
      S().scrubTo(snapCti(timeAt(x), shift));
      if (!raf) tick();
    };
    const up = () => {
      scrubbing = false;
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const renameMarker = async (m) => {
    const label = await askText({ title: 'Rename marker', label: 'Marker label', value: m.label, confirmLabel: 'Rename' });
    if (label != null) S().commit((d) => (d.markers.find((x) => x.id === m.id).label = label));
  };
  const markerMenu = (e, m) =>
    openMenu(e, [
      { label: 'Rename…', onClick: () => renameMarker(m) },
      ...['#ff453a', '#ff9f0a', '#ffd60a', '#30d158', '#64d2ff', '#bf5af2'].map((color) => ({
        label: `● Colour ${color}`,
        onClick: () => S().commit((d) => (d.markers.find((x) => x.id === m.id).color = color)),
      })),
      '-',
      { label: 'Delete marker', onClick: () => S().commit((d) => (d.markers = d.markers.filter((x) => x.id !== m.id))) },
    ]);

  return (
    <div className="flex sticky top-0 z-30" style={{ height: RULER_H }}>
      <div className="st-ruler-head sticky left-0 z-40 shrink-0 flex items-center px-2" style={{ width: HEADER_W, background: 'var(--s-ruler)', borderRight: '1px solid var(--s-line)', borderBottom: '1px solid var(--s-line)' }}>
        {onTools && <button type="button" className="m-lane" aria-label="Timeline tools" onClick={onTools}><MoreHorizontal className="w-4 h-4" /></button>}
        <TimeReadout />
        <RenderButton />
      </div>
      <div className="st-ruler-area relative flex-1 cursor-pointer" style={{ background: 'var(--s-ruler)', borderBottom: '1px solid var(--s-line)' }} onPointerDown={onPointerDown}>
        <canvas ref={ref} className="absolute top-0 pointer-events-none" style={{ height: RULER_H }} />
        {/* Premiere-style render bar: green rendered, red / yellow needs rendering, grey plays live */}
        <RenderBar xOf={(t) => t * zoom} />
        <InOutBar zoom={zoom} timeAt={timeAt} />
        <RulerMarks x={(t) => t * zoom} />
        {markers.map((m) => (
          <div
            key={m.id}
            data-marker
            className="absolute top-0 cursor-pointer"
            style={{ left: m.time * zoom - 5 }}
            title={`${m.label} (${formatTime(m.time, fps)}) — double-click to rename, right-click for options`}
            onPointerDown={(e) => {
              e.stopPropagation();
              S().selectMarker(m.id);
              S().setPlaying(false);
              S().setTime(m.time);
            }}
            onDoubleClick={() => renameMarker(m)}
            onContextMenu={(e) => markerMenu(e, m)}
          >
            <svg width="10" height="14" viewBox="0 0 10 14"><path d="M0 0h10v9l-5 5-5-5z" fill={m.color} stroke={selectedMarkerId === m.id ? '#fff' : 'none'} /></svg>
            {zoom > 30 && <span className="absolute left-3 top-0 text-[11px] whitespace-nowrap" style={{ color: m.color }}>{m.label}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The In / Out range on the ruler: drag the body to move it, an edge to trim it; right-click for more. */
function InOutBar({ zoom, timeAt }) {
  const wa = useStudio((s) => s.doc.workArea);
  const fps = useStudio((s) => s.doc.settings.fps || 30);
  const S = useStudio.getState;
  if (!(wa?.end > wa?.start)) return null;
  const q = (t) => Math.max(0, Math.round(t * fps) / fps);
  const start = (e, part) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const t0 = timeAt(e.clientX);
    const w0 = { ...wa };
    let first = true;
    const move = (ev) => {
      const d = timeAt(ev.clientX) - t0;
      let a = w0.start, b = w0.end;
      if (part === 'in') a = Math.min(q(w0.start + d), b - 1 / fps);
      else if (part === 'out') b = Math.max(q(w0.end + d), a + 1 / fps);
      else {
        const dd = Math.max(-w0.start, d);
        a = q(w0.start + dd);
        b = a + (w0.end - w0.start);
      }
      if (first) S().checkpoint();
      first = false;
      S().mutate((x) => (x.workArea = { start: Math.max(0, a), end: b }));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const menu = (e) =>
    openMenu(e, [
      { label: 'Go to In point', shortcut: 'Shift+I', onClick: () => S().scrubTo(wa.start) },
      { label: 'Go to Out point', shortcut: 'Shift+O', onClick: () => S().scrubTo(wa.end) },
      { label: 'Select clips In → Out', onClick: edit.selectInOut },
      '-',
      { label: 'Lift (leave gap)', shortcut: ';', onClick: edit.lift },
      { label: 'Extract (close gap)', shortcut: "'", onClick: edit.extract },
      '-',
      { label: 'Clear In point', shortcut: 'Alt+I', onClick: () => edit.clearInOut('in') },
      { label: 'Clear Out point', shortcut: 'Alt+O', onClick: () => edit.clearInOut('out') },
      { label: 'Clear In and Out', shortcut: 'Alt+X', onClick: () => edit.clearInOut('both') },
    ]);
  const left = wa.start * zoom, width = Math.max(2, (wa.end - wa.start) * zoom);
  return (
    <div className="st-inout" style={{ left, width }} onPointerDown={(e) => start(e, 'move')} onContextMenu={menu}
      title={`In ${formatTime(wa.start, fps)} → Out ${formatTime(wa.end, fps)} (${formatTime(wa.end - wa.start, fps)}) · drag to move, edges to trim, right-click for options`}>
      <span className="st-inout-edge in" onPointerDown={(e) => start(e, 'in')} />
      <span className="st-inout-edge out" onPointerDown={(e) => start(e, 'out')} />
    </div>
  );
}

/** Outside In → Out the lanes are dimmed, like Premiere. */
export function InOutShade({ zoom }) {
  const wa = useStudio((s) => s.doc.workArea);
  if (!(wa?.end > wa?.start)) return null;
  return (
    <>
      <div className="st-inout-shade" style={{ left: HEADER_W, width: wa.start * zoom }} />
      <div className="st-inout-shade" style={{ left: HEADER_W + wa.end * zoom, right: 0 }} />
      <div className="st-inout-line" style={{ left: HEADER_W + wa.start * zoom }} />
      <div className="st-inout-line" style={{ left: HEADER_W + wa.end * zoom }} />
    </>
  );
}

function TimeReadout() {
  const time = useShownTime();
  const fps = useStudio((s) => s.doc.settings.fps);
  const unit = useStudio((s) => s.prefs.timeUnit);
  const setUnit = (u) => useStudio.getState().setPref('timeUnit', u);
  return (
    <div className="flex items-center gap-2 w-full">
      <span className="flex-1 font-mono text-[11px] tabular-nums truncate" style={{ color: 'var(--s-accent-text)' }} title={unit === 'frames' ? `Frame ${frameAt(time, fps)} · ${formatTime(time, fps)}` : `${formatTime(time, fps)} · frame ${frameAt(time, fps)}`}>
        {unit === 'frames' ? <>{frameAt(time, fps)}<span className="ml-1 opacity-60">fr</span></> : formatTime(time, fps)}
      </span>
      <div className="st-seg st-seg-icons" role="group" aria-label="Show time as">
        <button type="button" aria-pressed={unit !== 'frames'} onClick={() => setUnit('time')} title="Time (minutes:seconds:frames)" aria-label="Show time">
          <Clock className="w-3 h-3" />
        </button>
        <button type="button" aria-pressed={unit === 'frames'} onClick={() => setUnit('frames')} title="Frame numbers" aria-label="Show frames">
          <Film className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}

export function Playhead({ scrollRef, mobile }) {
  const zoom = useStudio((s) => s.zoom);
  const line = useRef(null);
  // where the lanes are scrolled to and how wide they are, kept up to date by events: reading them
  // from the page on every tick would make the browser lay the whole editor out each time
  const box = useRef({ left: 0, width: 0 });
  // scrolled under the sticky track headers: don't draw over them
  const place = (time) => {
    const el = line.current;
    if (!el) return;
    const x = HEADER_W + time * zoom;
    el.style.transform = `translateX(${x - 0.5}px)`;
    const vis = !mobile && x < box.current.left + HEADER_W - 0.5 ? 'hidden' : '';
    if (el.style.visibility !== vis) el.style.visibility = vis;
  };
  const placeRef = useRef(place);
  placeRef.current = place;
  // not a layout effect: those run before the parent's ref is set, so there would be nothing to listen to
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const on = () => {
      box.current.left = el.scrollLeft;
      placeRef.current(useStudio.getState().time);
    };
    const ro = new ResizeObserver(() => {
      box.current.width = el.clientWidth;
      on();
    });
    box.current.width = el.clientWidth;
    on();
    ro.observe(el);
    el.addEventListener('scroll', on, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener('scroll', on);
    };
  }, [scrollRef]);

  // keep the CTI on screen when the time moves (playback, clicks, keys, jumps).
  // Only on time changes: a zoom anchored at the pointer may leave it off screen on purpose.
  const prevTime = useRef(null);
  useTimeEffect((time) => {
    // the zoom changed in the same step: this runs again once the lanes have their new width
    if (useStudio.getState().zoom !== zoom) return;
    place(time);
    const moved = prevTime.current !== null && prevTime.current !== time;
    prevTime.current = time;
    const el = scrollRef.current;
    // phones keep the playhead centred themselves; a ruler drag scrolls on its own
    if (!el || mobile || !moved || scrubbing) return;
    const { playing } = useStudio.getState();
    const x = HEADER_W + time * zoom;
    const { left, width } = box.current;
    if (x >= left + HEADER_W && x <= left + width - (playing ? EDGE : 0)) return;
    const lanesL = el.scrollLeft + HEADER_W, lanesR = el.scrollLeft + el.clientWidth;
    const lanesW = lanesR - lanesL;
    if (x >= lanesL && x <= lanesR - (playing ? EDGE : 0)) return;
    if (playing) el.scrollLeft = x - HEADER_W - EDGE; // page along with playback
    else if (x > lanesR && x - lanesR < lanesW / 2) el.scrollLeft += x - lanesR + EDGE; // just past the edge: nudge
    else if (x < lanesL && lanesL - x < lanesW / 2) el.scrollLeft -= lanesL - x + EDGE;
    else el.scrollLeft = x - HEADER_W - lanesW / 2; // far away: centre it
    box.current.left = el.scrollLeft;
    place(time);
  });

  return (
    <div ref={line} className="absolute top-0 bottom-0 left-0 pointer-events-none z-40" style={{ width: 1, background: 'var(--s-accent)' }}>
      {/* sticky, like the ruler it sits on: the browser keeps it in place while the tracks scroll,
          in the same frame as the ruler (moving it from a scroll handler lags and jitters) */}
      <div className="sticky top-0 h-0">
        <div className="absolute -left-[5px] top-0 w-[11px] h-[12px]" style={{ background: 'var(--s-accent)', clipPath: 'polygon(0 0,100% 0,100% 60%,50% 100%,0 60%)' }} />
      </div>
    </div>
  );
}
