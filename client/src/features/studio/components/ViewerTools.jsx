'use client';

/*
 * The viewer's own tools, drawn over the picture: region of interest, exposure and snapshots
 * (viewerTools.js). Nothing here touches the project or the export.
 */
import { useEffect, useRef, useState } from 'react';
import { Images } from 'lucide-react';
import { useOpenStudio as useStudio } from '../store';
import { formatUnit } from '../model';
import { getPlayer } from '../engine/player';
import { EXPOSURES, clearSnapshots, hideSnapshot, resetViewerTools, showSnapshot, stops, takeSnapshot, useViewerTools } from '../viewerTools';
import { openMenu } from './ui';

const S = useStudio.getState;
const EXPOSURE_ID = 'st-viewer-exposure';
const pct = (v) => `${v * 100}%`;
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

/** Which part of the canvas shows: the region of interest within the pre-comp's own area, or all of it (undefined). */
export function shownArea(win, roi) {
  if (!win && !roi) return undefined;
  const a = win || { x: 0, y: 0, w: 1, h: 1 }, b = roi || a;
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y), x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  return `inset(${pct(y0)} ${pct(Math.max(0, 1 - x1))} ${pct(Math.max(0, 1 - y1))} ${pct(x0)})`;
}
export const exposureStyle = (exposure) => (exposure ? { filter: `url(#${EXPOSURE_ID})` } : null);

const snapNow = () => {
  const { doc, time } = S();
  const shot = takeSnapshot(getPlayer()?.canvas, formatUnit(time, doc.settings.fps || 30, S().prefs.timeUnit));
  if (shot) S().notify('Snapshot taken: compare it from the Guides menu');
};

/** The Guides menu's part about these tools. */
export function viewerToolItems() {
  const { roi, exposure, shots, shown, wipe } = useViewerTools.getState();
  const tick = (on, label) => `${on ? '✓  ' : '    '}${label}`;
  return [
    { label: tick(!!roi, 'Region of interest'), items: [
      { label: roi ? 'Draw another region…' : 'Draw a region…', onClick: () => useViewerTools.setState({ drawing: true }) },
      { label: 'Show the whole picture', disabled: !roi, onClick: () => useViewerTools.setState({ roi: null }) },
    ] },
    { label: tick(exposure !== 0, `Exposure${exposure ? `: ${stops(exposure)} stops` : ''} (viewer only)`), items: EXPOSURES.map((v) => ({ label: tick(v === exposure, v ? `${stops(v)} stops` : 'Off'), onClick: () => useViewerTools.setState({ exposure: v }) })) },
    { label: tick(shown != null, 'Snapshots'), items: [
      { label: 'Take a snapshot', onClick: snapNow },
      ...(shots.length ? ['-', ...shots.map((s, i) => ({ label: tick(s.id === shown, `${i + 1}. ${s.name}`), items: [
        { label: tick(s.id === shown && wipe != null, 'Compare side by side (drag the line)'), onClick: () => showSnapshot(s.id, 0.5) },
        { label: tick(s.id === shown && wipe == null, 'Show over the picture'), onClick: () => showSnapshot(s.id) },
      ] })), '-', { label: 'Hide the snapshot', disabled: shown == null, onClick: hideSnapshot }, { label: 'Delete all snapshots', onClick: clearSnapshots }] : []),
    ] },
  ];
}
export const viewerToolsOn = (s) => !!s.roi || s.exposure !== 0 || s.shown != null;

/** Snapshot button: click takes one, press and hold shows the last one, right-click for the rest. */
export function SnapshotButton() {
  const has = useViewerTools((s) => s.shots.length > 0);
  const press = useRef({ timer: 0, held: false });
  const release = () => {
    clearTimeout(press.current.timer);
    if (press.current.held) hideSnapshot();
  };
  useEffect(() => () => clearTimeout(press.current.timer), []);
  const label = `Snapshot: click to take one${has ? ', hold to see the last one' : ''}, right-click for more`;
  return (
    <button type="button" className="st-htool" title={label} aria-label={label}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        press.current.held = false;
        if (!has) return;
        press.current.timer = setTimeout(() => {
          press.current.held = true;
          showSnapshot(useViewerTools.getState().shots.at(-1).id);
        }, 250);
      }}
      onPointerUp={release} onPointerLeave={release} onPointerCancel={release}
      onClick={() => {
        if (press.current.held) press.current.held = false;
        else snapNow();
      }}
      onContextMenu={(e) => (e.preventDefault(), openMenu(e, viewerToolItems().at(-1).items))}>
      <Images className="w-4 h-4" />
    </button>
  );
}

/** A snapshot over the picture, whole or up to a line you drag. */
function Snapshot({ area }) {
  const { shots, shown, wipe, exposure } = useViewerTools();
  const ref = useRef(null);
  const shot = shots.find((s) => s.id === shown);
  useEffect(() => {
    const c = ref.current;
    if (!c || !shot) return;
    c.width = shot.canvas.width;
    c.height = shot.canvas.height;
    c.getContext('2d').drawImage(shot.canvas, 0, 0);
  }, [shot]);
  if (!shot) return null;
  const onDown = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const line = e.currentTarget, r = line.parentElement.getBoundingClientRect();
    line.setPointerCapture(e.pointerId);
    const move = (ev) => useViewerTools.setState({ wipe: clamp((ev.clientX - r.left) / r.width) });
    const up = () => {
      line.removeEventListener('pointermove', move);
      line.removeEventListener('lostpointercapture', up);
    };
    line.addEventListener('pointermove', move);
    line.addEventListener('lostpointercapture', up);
  };
  return (
    <>
      <div className="st-snap" style={{ clipPath: wipe == null ? undefined : `inset(0 ${pct(1 - wipe)} 0 0)` }}>
        <canvas ref={ref} style={{ clipPath: area, ...exposureStyle(exposure) }} />
      </div>
      {wipe != null && (
        <div className="st-snap-line" style={{ left: pct(wipe) }} onPointerDown={onDown} role="slider" tabIndex={0} aria-label="Snapshot on the left, now on the right" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(wipe * 100)}
          onKeyDown={(e) => {
            const d = { ArrowLeft: -0.02, ArrowRight: 0.02 }[e.key];
            if (!d) return;
            e.preventDefault();
            e.stopPropagation();
            useViewerTools.setState({ wipe: clamp(wipe + d) });
          }} />
      )}
    </>
  );
}

/** Drag out the region of interest (Escape leaves it as it was). */
function DrawRegion() {
  const [box, setBox] = useState(null);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      useViewerTools.setState({ drawing: false });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  const onDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget, r = el.getBoundingClientRect();
    const at = (ev) => [clamp((ev.clientX - r.left) / r.width), clamp((ev.clientY - r.top) / r.height)];
    const [x0, y0] = at(e);
    let last = null;
    el.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const [x, y] = at(ev);
      last = { x: Math.min(x0, x), y: Math.min(y0, y), w: Math.abs(x - x0), h: Math.abs(y - y0) };
      setBox(last);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('lostpointercapture', up);
      // a click without a drag: no region that small
      useViewerTools.setState(last && last.w > 0.02 && last.h > 0.02 ? { roi: last, drawing: false } : { drawing: false });
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('lostpointercapture', up);
  };
  return (
    <div className="st-roi-draw" onPointerDown={onDown}>
      {box ? <div className="st-roi" style={{ left: pct(box.x), top: pct(box.y), width: pct(box.w), height: pct(box.h) }} /> : <span className="st-roi-hint">Drag over the part to show · Esc to cancel</span>}
    </div>
  );
}

/** Everything these tools draw over the picture. area: shownArea(). Sits above the layer handles. */
export function ViewerToolsLayer({ area }) {
  const { roi, drawing, exposure, shown } = useViewerTools();
  const docId = useStudio((s) => s.doc?.id);
  useEffect(() => resetViewerTools, [docId]);
  return (
    <>
      {exposure !== 0 && (
        <svg width="0" height="0" className="absolute" aria-hidden>
          {/* a stop doubles the light, so it is worked out in linear light */}
          <filter id={EXPOSURE_ID} colorInterpolationFilters="linearRGB" x="0" y="0" width="100%" height="100%">
            <feComponentTransfer>
              <feFuncR type="linear" slope={2 ** exposure} /><feFuncG type="linear" slope={2 ** exposure} /><feFuncB type="linear" slope={2 ** exposure} />
            </feComponentTransfer>
          </filter>
        </svg>
      )}
      <Snapshot area={area} />
      {roi && <div className="st-roi" style={{ left: pct(roi.x), top: pct(roi.y), width: pct(roi.w), height: pct(roi.h) }} />}
      {(roi || exposure !== 0 || shown != null) && (
        <div className="st-vt-badges">
          {roi && <button type="button" title="Show the whole picture" onClick={() => useViewerTools.setState({ roi: null })}>Region ×</button>}
          {exposure !== 0 && <button type="button" title="Only the viewer is brighter or darker, not the video. Click to turn off" onClick={() => useViewerTools.setState({ exposure: 0 })}>Exposure {stops(exposure)} ×</button>}
          {shown != null && <button type="button" title="Hide the snapshot" onClick={hideSnapshot}>Snapshot ×</button>}
        </div>
      )}
      {drawing && <DrawRegion />}
    </>
  );
}
