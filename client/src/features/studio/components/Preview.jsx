'use client';

import { useBack } from '../mobile/back';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Camera, Eye, ChevronDown, ChevronFirst, ChevronLast, ChevronsLeft, ChevronsRight, Gauge, Grid2x2, Grid3x3, Maximize, Pause, Play, Repeat,
  Layers2, StepBack, StepForward, ArrowLeftToLine, ArrowRightToLine, ArrowUpFromLine, FoldVertical, Loader2,
} from 'lucide-react';
import { PhoneKeys } from './ClipKeys';
import { RenderButton } from './CacheSettings';
import { create } from 'zustand';
import { useOpenStudio as useStudio, useShownTime, useStudio as useRootStudio } from '../store';
import { compFrame } from '@framity/shared/studio/comps';
import { alignSide, setBaseValue, DEFAULT_MASK, clipEnd, formatUnit, frameAt, frameSize, projectDuration, timelineEnd, valueAt, wordsAt, fpsLabel, partsToTime } from '../model';
import { invert, parentMatrix } from '../engine/layerMath';
import { outwards } from '@framity/shared/studio/maskShape';
import { limbOf } from '@framity/shared/studio/rig';
import { findItem, itemSpace, itemsAt, movedItems } from '@framity/shared/studio/shapeItems';
import { anchorToSpot, entryBounds, hasAnchor, snapSpot, writeAnchor } from '../advanced/anchor';
import { capShift, fontString } from '../engine/draw';
import { hasDevanagari } from '../engine/textLayout';
import { DEFAULT_LIST, LIST_ICONS, listMarkers, listOn, markerWidth } from '../engine/textList';
import { markEmpty, readLines, writeLines } from './textEditDom';
import { TEXT_TOOLS_KEEP, TEXT_TOOLS_OPEN, TextTools } from './TextTools';
import { isPhone } from '@/components/phoneSheet';
import { isGradient, paintColor } from '../engine/paint';
import { clearSolo, soloHides } from '../engine/visibility';
import { addMask, addPin, addStroke, commitComp, compAt, layersOf, newLayer, removePin } from '../advanced/comp';
import { pinShownAt, pinsOf } from '../engine/gfx/puppet';
import * as ops from '../ops';
import { addClip, edit, playback, saveFrame, setProxies } from '../actions';
import { MEDIA_MIME } from './timeline/shared';
import { Player, getPlayer, usePreviewCanvas } from '../engine/player';
import { flattenVideoClips } from '../engine/frames';
import { describePerf, perfProfile } from '../engine/perf';
import { usePreviewGuard } from '../engine/gpuGuard';
import { useT } from '../i18n';
import { openMenu } from './ui';
import { AlignViewerButton } from './AlignTools';
import { CanvasToolBar } from './CanvasToolBar';
import { addPencilLine, addRigJoint, currentDrawing, usePencil } from '../drawing';
import { MotionPath } from './MotionPath';
import { LIQUIFY_BRUSH, WarpHandles, onLayer } from './WarpHandles';
import { linesAt, snapToLines } from '@framity/shared/studio/guideLines';
import { GuideLines, RULER, Rulers, guideMenuItems, guidesShown } from './Rulers';
import { SnapshotButton, ViewerToolsLayer, exposureStyle, shownArea, viewerToolItems, viewerToolsOn } from './ViewerTools';
import { useViewerTools } from '../viewerTools';
import { SocialGuide } from './SocialGuide';
import { SideViews } from './SideViews';
import { PENCIL_CURSOR, penCursor } from './penCursor';
import { usePenOptions, useShapeStyle } from '../shell/aeTools';
import { activeGuide, socialGuideItems } from '../socialGuide';
import { CAPTIONS_ID } from '../captions';
import { corners, toFrame, toLocal } from '../layoutSpace';
import { findClip, holderOf, isNestedClip, localTime, trackOfClip } from '../scope';

const S = useStudio.getState;
// wheel zoom limits (scale of the project frame); the canvas never renders above the project size
const MIN_ZOOM = 0.1;
// playback resolution "Third" (After Effects' 1/3), stored as this exact number
export const THIRD = 1 / 3;
const MAX_ZOOM = 8;

/**
 * The pixel under the pointer, shared with the Info panel. `watchers` counts open Info panels:
 * while one is open the viewer reads pixels even with the on-canvas readout turned off.
 */
export const useViewerProbe = create(() => ({ info: null, watchers: 0 }));
export function watchViewerProbe() {
  useViewerProbe.setState((s) => ({ watchers: s.watchers + 1 }));
  return () => useViewerProbe.setState((s) => ({ watchers: Math.max(0, s.watchers - 1), info: s.watchers > 1 ? s.info : null }));
}

/** bare: no bar under the picture (the portrait phone editor has its own). */
export function Preview({ bare = false } = {}) {
  const wrapRef = useRef(null);
  const boxRef = useRef(null);
  const canvasRef = useRef(null);
  const [box, setBox] = useState({ w: 0, h: 0, fit: 1 });
  const settings = useStudio((s) => s.doc.settings);
  const prefs = useStudio((s) => s.prefs);
  const { width: FW, height: FH } = frameSize(settings);
  // an open pre-comp smaller than the canvas (pre-composed to the layer bounds): the viewer shows
  // just its area, at its own size, as After Effects shows a composition. Its layers still live in
  // canvas coordinates, so everything drawn over the picture (handles, paths, guides) is unchanged.
  const win = useRootStudio((s) => (s.compPath.length && s.doc ? compFrame(compAt(s.doc, s.compPath).holder) : null), shallowFrame);
  const roi = useViewerTools((s) => s.roi), exposure = useViewerTools((s) => s.exposure);
  // Info: the pixel under the pointer, in project pixels (Advanced mode, off unless turned on in
  // the Guides menu: each reading copies a pixel back from the canvas, which costs playback time)
  const [info, setInfo] = useState(null);
  const infoRaf = useRef(0);
  const showInfo = prefs.editorMode === 'advanced' && !!prefs.pixelInfo;
  const probing = useViewerProbe((s) => s.watchers > 0);
  const pixelInfo = showInfo || probing;
  const clearInfo = () => {
    // a reading still waiting for its frame would put the readout back after the pointer left
    cancelAnimationFrame(infoRaf.current);
    infoRaf.current = 0;
    setInfo(null);
    useViewerProbe.setState({ info: null });
  };
  useEffect(() => {
    if (!pixelInfo) clearInfo();
  }, [pixelInfo]);
  const readPixel = (e) => {
    const c = canvasRef.current;
    if (!c || infoRaf.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
    infoRaf.current = requestAnimationFrame(() => {
      infoRaf.current = 0;
      if (fx < 0 || fy < 0 || fx > 1 || fy > 1) return clearInfo();
      try {
        const d = c.getContext('2d').getImageData(Math.min(c.width - 1, Math.floor(fx * c.width)), Math.min(c.height - 1, Math.floor(fy * c.height)), 1, 1).data;
        const next = { x: Math.round(fx * FW), y: Math.round(fy * FH), c: [d[0], d[1], d[2], d[3]] };
        setInfo(next);
        useViewerProbe.setState({ info: next });
      } catch {
        clearInfo();
      }
    });
  };

  useEffect(() => {
    const player = new Player(canvasRef.current);
    return () => player.destroy();
  }, []);
  // the browser took the canvas away (phones short of memory): the player goes on with a new one
  const canvasKey = usePreviewCanvas((s) => s.key);
  useLayoutEffect(() => getPlayer()?.attach(canvasRef.current), [canvasKey]);

  // fit the frame into the viewer, or show it at a fixed zoom (scrolls when larger than the viewer)
  const zoom = prefs.viewerZoom;
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const pad = prefs.rulers ? 24 + 2 * RULER : 24;
      // fit the pre-comp's own area, not the whole canvas
      const fit = Math.min((r.width - pad) / (FW * (win?.w || 1)), (r.height - pad) / (FH * (win?.h || 1)));
      const k = zoom === 'fit' ? fit : zoom;
      // whole device pixels, so the canvas maps 1:1 onto the screen (no fractional resampling)
      const dpr = window.devicePixelRatio || 1;
      const snap = (v) => Math.max(1, Math.floor(v * dpr)) / dpr;
      setBox({ w: snap(FW * k), h: snap(FH * k), fit });
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    // another pixel density (browser zoom, another monitor) changes the device-pixel grid
    let mq = null;
    const watch = () => {
      mq?.removeEventListener?.('change', onDpr);
      mq = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      mq.addEventListener?.('change', onDpr);
    };
    const onDpr = () => {
      measure();
      watch();
    };
    watch();
    return () => {
      ro.disconnect();
      mq?.removeEventListener?.('change', onDpr);
    };
  }, [FW, FH, zoom, win?.w, win?.h, prefs.rulers]);

  // ---- zoom with the wheel, around the pointer; pan by dragging around the frame ----------------
  // the point under the pointer to keep there after the zoom: { fx, fy, cx, cy } (frame fractions, viewer px)
  const anchor = useRef(null);
  const boxState = useRef(box);
  boxState.current = box;
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = (e) => {
      // a scrollable panel inside the viewer (none today) or a pinned menu keeps its own wheel
      if (e.target.closest?.('[data-wheel-own]')) return;
      e.preventDefault();
      const cur = boxState.current;
      const k0 = cur.fit && cur.w ? cur.w / FW : 1;
      // pixels per notch differ by device: lines / pages are made pixels, pinches (ctrl) count more
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      // Shift + wheel pans sideways when zoomed in, like a document
      if (e.shiftKey && !e.ctrlKey && el.scrollWidth > el.clientWidth) {
        el.scrollLeft += dy;
        return;
      }
      const k = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, k0 * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0018))));
      const frame = el.querySelector('.st-frame');
      const fr = frame?.getBoundingClientRect(), vr = el.getBoundingClientRect();
      if (fr && fr.width) anchor.current = { fx: (e.clientX - fr.left) / fr.width, fy: (e.clientY - fr.top) / fr.height, cx: e.clientX - vr.left, cy: e.clientY - vr.top };
      // back at (or under) the fitted size: fit, so it follows the window again
      S().setPref('viewerZoom', k <= cur.fit * 1.02 ? 'fit' : Math.round(k * 1000) / 1000);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [FW]);

  // after a wheel zoom: scroll so the point that was under the pointer still is
  useLayoutEffect(() => {
    const a = anchor.current, el = boxRef.current;
    if (!a || !el) return;
    anchor.current = null;
    const frame = el.querySelector('.st-frame');
    if (!frame) return;
    const vr = el.getBoundingClientRect(), fr = frame.getBoundingClientRect();
    // where that point is now, in the viewer's scrolled content
    const x = fr.left - vr.left + el.scrollLeft + a.fx * fr.width;
    const y = fr.top - vr.top + el.scrollTop + a.fy * fr.height;
    el.scrollLeft = x - a.cx;
    el.scrollTop = y - a.cy;
  }, [box.w, box.h]);

  /**
   * The viewer tools (After Effects toolbar). Hand: drag anywhere pans. Zoom: click zooms in around
   * the pointer, Alt+click zooms out. They take the click before the layers can.
   */
  const viewTool = useStudio((s) => s.viewTool);
  const onViewerToolDown = (e) => {
    if (!viewTool || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = boxRef.current;
    if (viewTool === 'hand') {
      const x0 = e.clientX, y0 = e.clientY, sl = el.scrollLeft, st = el.scrollTop;
      el.dataset.grabbing = '1';
      const move = (ev) => {
        el.scrollLeft = sl - (ev.clientX - x0);
        el.scrollTop = st - (ev.clientY - y0);
      };
      const up = () => {
        delete el.dataset.grabbing;
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      return;
    }
    // zoom: steps of 2x, like After Effects (Alt zooms out)
    const cur = boxState.current;
    const k0 = cur.fit && cur.w ? cur.w / FW : 1;
    const k = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, e.altKey ? k0 / 2 : k0 * 2));
    const frame = el.querySelector('.st-frame');
    const fr = frame?.getBoundingClientRect(), vr = el.getBoundingClientRect();
    if (fr && fr.width) anchor.current = { fx: (e.clientX - fr.left) / fr.width, fy: (e.clientY - fr.top) / fr.height, cx: e.clientX - vr.left, cy: e.clientY - vr.top };
    S().setPref('viewerZoom', k <= cur.fit * 1.02 ? 'fit' : Math.round(k * 1000) / 1000);
  };

  /** Middle-drag anywhere, or drag on the backdrop around the frame: pan. Double-click the backdrop: fit. */
  const onViewerDown = (e) => {
    const el = boxRef.current;
    const backdrop = e.target === el;
    if (!(e.button === 1 || (e.button === 0 && backdrop && e.pointerType !== 'touch'))) return;
    if (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight) return;
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY, sl = el.scrollLeft, st = el.scrollTop;
    el.style.cursor = 'grabbing';
    const move = (ev) => {
      el.scrollLeft = sl - (ev.clientX - x0);
      el.scrollTop = st - (ev.clientY - y0);
    };
    const up = () => {
      el.style.cursor = '';
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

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
      <ViewerTabs />
      <CanvasToolBar />
      <div className="st-viewer-wrap relative flex-1 min-h-0 min-w-0 flex">
      <div ref={boxRef} className={`st-viewer flex-1 min-h-0 flex relative bg-${prefs.viewerBg || 'dark'} ${zoom === 'fit' ? 'overflow-hidden' : 'overflow-auto st-scroll'}`}
        data-zoomed={zoom !== 'fit' || undefined}
        data-view-tool={viewTool || undefined}
        onPointerDownCapture={viewTool ? onViewerToolDown : undefined}
        onPointerDown={onViewerDown}
        onAuxClick={(e) => e.button === 1 && e.preventDefault()}
        onDoubleClick={(e) => e.target === boxRef.current && S().setPref('viewerZoom', 'fit')}>
        {(() => {
          const pct = (v) => `${v * 100}%`;
          // the guides measure the pre-comp's area; the picture shows only that area
          const area = win ? { position: 'absolute', left: pct(win.x), top: pct(win.y), width: pct(win.w), height: pct(win.h) } : null;
          const clip = shownArea(win, roi);
          const frame = (
            <div className={`${win ? 'absolute' : 'relative m-auto'} shrink-0 st-frame`}
              style={win ? { width: box.w, height: box.h, left: -win.x * box.w, top: -win.y * box.h } : { width: box.w, height: box.h }}
              onPointerMove={pixelInfo ? (e) => readPixel(e) : undefined} onPointerLeave={clearInfo}>
              <canvas key={canvasKey} ref={canvasRef} className={`absolute inset-0 w-full h-full ${prefs.transparencyGrid ? 'st-checker' : ''}`}
                style={{ ...(prefs.transparencyGrid ? null : { background: '#000' }), clipPath: clip, ...exposureStyle(exposure) }} />
              {(() => {
                const guides = (
                  <>
                    <ViewerBadges />
                    <OptimizePill />
                    <EffectsGuard />
                    <CanvasTrouble />
                    <DownloadPill />
                    {prefs.grid && <GridGuide />}
                    {prefs.safeArea && <SafeGuide />}
                    <SocialGuide />
                  </>
                );
                return area ? <div style={area}>{guides}</div> : guides;
              })()}
              <CompWindowGuide />
              <Interaction cssW={box.w} cssH={box.h} />
              <GuideLines />
              <ViewerToolsLayer area={clip} />
              {showInfo && info && (
                <div className="st-info" aria-live="off">
                  <span className="st-info-swatch" style={{ background: `rgba(${info.c[0]},${info.c[1]},${info.c[2]},${info.c[3] / 255})` }} />
                  X {info.x} Y {info.y} · R {info.c[0]} G {info.c[1]} B {info.c[2]} A {info.c[3]}
                </div>
              )}
            </div>
          );
          if (!win) return frame;
          // the pre-comp's own size takes the room; the whole canvas hangs around it (the pasteboard)
          return (
            <div className="relative m-auto shrink-0 st-compview" style={{ width: win.w * box.w, height: win.h * box.h }}>
              {frame}
            </div>
          );
        })()}
      </div>
      {prefs.rulers && <Rulers viewer={boxRef} box={box} win={win} />}
      {!bare && <SideViews />}
      {!bare && <LayerViewBar />}
      </div>
      <SoloNotice />
      {!bare && <Transport fitScale={box.fit} />}
    </div>
  );
}

/**
 * Phones: an effect is being prepared for its first use, or effects were too much for this phone and
 * the preview leaves them out (engine/gpuGuard.js). The project and the export keep them.
 */
function EffectsGuard() {
  const t = useT();
  const { preparing, off } = usePreviewGuard();
  if (off) {
    return (
      <div className="st-fx-off" role="status" onPointerDown={(e) => e.stopPropagation()}>
        <span>{off === 'reopened' ? t('This project froze last time, so the preview hides its effects.') : t('These effects are too heavy for this phone, so the preview hides them.')} {t('Your export keeps them.')}</span>
        <button type="button" onClick={() => getPlayer()?.guard.showEffects()}>{t('Show effects')}</button>
      </div>
    );
  }
  if (!preparing) return null;
  return (
    <div className="st-opt-pill" role="status">
      <Loader2 className="w-3 h-3 animate-spin" />
      {t('Preparing effect')}
    </div>
  );
}

/** A project made in the downloader opens before its video is there: say that it is coming. */
function DownloadPill() {
  const t = useT();
  const d = useStudio((s) => s.downloads.find((x) => x.status !== 'failed' && x.status !== 'missed') || null);
  if (!d) return null;
  return (
    <div className="st-opt-pill" role="status">
      <Loader2 className="w-3 h-3 animate-spin" />
      {t('Your video is on its way')}{d.status === 'downloading' ? ` ${Math.round((d.progress || 0) * 100)}%` : ''}
    </div>
  );
}

/** The preview could not be drawn, not even after trying again: say so instead of a black picture. */
function CanvasTrouble() {
  const t = useT();
  const trouble = usePreviewCanvas((s) => s.trouble);
  if (!trouble) return null;
  return (
    <div className="st-fx-off" role="alert" onPointerDown={(e) => e.stopPropagation()}>
      <span>{t('The preview could not be drawn. Your project is safe.')}</span>
      <button type="button" onClick={() => getPlayer()?.reload()}>{t('Reload preview')}</button>
    </div>
  );
}

/** While the video under the playhead is still getting its light copy: says why it may not be smooth yet. */
function OptimizePill() {
  const progress = useStudio((s) => {
    if (!s.doc) return null;
    for (const id in s.optimize) {
      const here = flattenVideoClips(s.doc.clips).some(({ clip, offset, from, to }) => clip.mediaId === id && s.time >= Math.max(from, clip.start + offset) && s.time < Math.min(to, clipEnd(clip) + offset));
      if (here) return s.optimize[id];
    }
    return null;
  });
  if (progress === null) return null;
  return (
    <div className="st-opt-pill" role="status">
      <Loader2 className="w-3 h-3 animate-spin" />
      {progress === 'wait' ? 'Waiting to optimize' : `Optimizing for smooth playback ${Math.round(progress * 100)}%`}
    </div>
  );
}

/**
 * Viewer corner badges: "Optimized" whenever a light copy's frame is on screen, and on hover the size the
 * frame is rendered at (e.g. 1080x1920), like a pro viewer's resolution readout.
 */
function ViewerBadges() {
  const [st, setSt] = useState({ proxy: false, w: 0, h: 0 });
  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = 0;
      const p = getPlayer();
      if (!p) return;
      const s = p.perfStatus();
      setSt((o) => (o.proxy === s.proxy && o.w === s.width && o.h === s.height ? o : { proxy: s.proxy, w: s.width, h: s.height }));
    };
    const off = getPlayer()?.subscribe(() => {
      if (!raf) raf = requestAnimationFrame(read);
    });
    read();
    return () => {
      off?.();
      cancelAnimationFrame(raf);
    };
  }, []);
  return (
    <div className="st-viewer-badges" aria-hidden>
      {st.proxy && <span className="st-viewer-badge st-viewer-badge-proxy" title="A light copy is on screen. Paused at Full resolution shows the original.">Optimized</span>}
      {st.w > 0 && <span className="st-viewer-badge st-viewer-res">{st.w}×{st.h}</span>}
    </div>
  );
}

/** Solo keeps other layers off the canvas (and out of the export): say so, with a way out. */
function SoloNotice() {
  const doc = useStudio((s) => s.doc);
  const path = useStudio((s) => s.compPath);
  const comp = useMemo(() => (doc ? compAt(doc, path) : null), [doc, path]);
  const n = useMemo(() => (comp ? soloHides(comp.tracks, comp.clips) : 0), [comp]);
  if (!n) return null;
  return (
    <div className="st-solo-note" role="status">
      <span>Solo is on: {n} {n === 1 ? 'layer is' : 'layers are'} not shown</span>
      <button type="button" className="st-btn sm" onClick={() => commitComp(comp.path, clearSolo)}>Show all layers</button>
    </div>
  );
}

/** Compositions opened in the viewer this session (paths; [] = the project). */
const useOpenComps = create(() => ({ paths: [[]] }));
const pathKey = (p) => p.join('/');

/**
 * A tab per composition opened in the viewer (After Effects' Composition panel tabs), above the
 * picture so nothing covers it. Click to switch; compositions close with their ×, the project stays.
 * The open one is always the tab that is lit, which is how you tell you are inside a pre-comp.
 */
function ViewerTabs() {
  const path = useStudio((s) => s.compPath);
  const doc = useStudio((s) => s.doc);
  const paths = useOpenComps((s) => s.paths);
  const idAt = (p) => {
    const { chain } = compAt(S().doc, p);
    return chain[chain.length - 1].compId || null;
  };
  useEffect(() => {
    if (!S().doc) return; // the project is being closed
    // one tab per composition, whichever clip it was opened from
    const id = idAt(path);
    useOpenComps.setState((st) => {
      const i = st.paths.findIndex((p) => idAt(p) === id);
      if (i < 0) return { paths: [...st.paths, path] };
      return pathKey(st.paths[i]) === pathKey(path) ? st : { paths: st.paths.map((p, k) => (k === i ? path : p)) };
    });
  }, [path]);
  if (!doc || isPhone()) return null; // phones have the bar over the timeline
  // drop comps that no longer exist (a pre-comp deleted or undone)
  const tabs = paths.filter((p) => compAt(doc, p).path.length === p.length);
  if (tabs.length < 2) return null;
  const cur = pathKey(path);
  const close = (e, p) => {
    e.stopPropagation();
    useOpenComps.setState((st) => ({ paths: st.paths.filter((x) => pathKey(x) !== pathKey(p)) }));
    if (pathKey(p) === cur) S().setCompPath(p.slice(0, -1));
  };
  return (
    <div className="ae-vtabs" role="tablist" aria-label="Open compositions">
      {tabs.map((p) => {
        const { chain } = compAt(doc, p);
        const name = chain[chain.length - 1].name || 'Composition';
        const on = pathKey(p) === cur;
        return (
          <div key={pathKey(p)} role="tab" aria-selected={on} tabIndex={0} className="ae-vtab" title={chain.map((x) => x.name).join(' › ')}
            onClick={() => S().setCompPath(p)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && S().setCompPath(p)}>
            {p.length > 0 && <Layers2 className="w-3 h-3 shrink-0 opacity-70" />}
            <span className="truncate">{name}</span>
            {p.length > 0 && <button type="button" className="ae-vtab-x" aria-label={`Close ${name}`} onClick={(e) => close(e, p)}>×</button>}
          </div>
        );
      })}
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

/** Broadcast margins, for any shape of frame. What apps cover is SocialGuide's job. */
/**
 * An open composition that is smaller than the canvas (pre-composed to the layer bounds): its edge
 * and size. The viewer shows only its area (see Preview); its layers are edited in canvas
 * coordinates as before, so their handles can reach out past the edge.
 */
function CompWindowGuide() {
  const win = useRootStudio((s) => (s.compPath.length && s.doc ? compFrame(compAt(s.doc, s.compPath).holder) : null), shallowFrame);
  const size = useRootStudio((s) => (s.doc ? frameSize(s.doc.settings) : null), shallowSize);
  if (!win || !size) return null;
  const pct = (v) => `${v * 100}%`;
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
      <div className="st-compwin" style={{ left: pct(win.x), top: pct(win.y), width: pct(win.w), height: pct(win.h) }}>
        <span>{Math.round(win.w * size.width)} × {Math.round(win.h * size.height)}</span>
      </div>
    </div>
  );
}
const shallowFrame = (a, b) => a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h);
const shallowSize = (a, b) => a === b || (!!a && !!b && a.width === b.width && a.height === b.height);

function SafeGuide() {
  return (
    <div className="absolute inset-0 pointer-events-none">
      <div className="absolute border border-dashed" style={{ inset: '5%', borderColor: 'rgba(255,214,10,0.7)' }} title="Action safe" />
      <div className="absolute border border-dashed" style={{ inset: '10%', borderColor: 'rgba(100,210,255,0.7)' }} title="Title safe" />
    </div>
  );
}

function hit(e, px, py) {
  if (e.quad) {
    // inside the projected outline (any quad: even-odd crossing test)
    let inside = false;
    for (let i = 0, j = e.quad.length - 1; i < e.quad.length; j = i++) {
      const [xi, yi] = e.quad[i], [xj, yj] = e.quad[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-9) + xi) inside = !inside;
    }
    return inside;
  }
  // a cloner's copies: the point as each copy sees it (compositor drawClones)
  if (e.copies) return e.copies.some((m) => hit({ ...e, copies: null }, m[0] * px + m[2] * py + m[4], m[1] * px + m[3] * py + m[5]));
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

/**
 * RotoBezier (the pen's option): curve handles worked out from the points around each one, so a
 * click is enough for a smooth curve (Catmull-Rom). An open path's ends stay corners.
 */
function rotoPoints(pts, closed) {
  const n = pts.length;
  if (n < 3) return pts.map((p) => ({ ...p, ix: 0, iy: 0, ox: 0, oy: 0 }));
  return pts.map((p, i) => {
    const prev = pts[i - 1] || (closed ? pts[n - 1] : null);
    const next = pts[i + 1] || (closed ? pts[0] : null);
    if (!prev || !next) return { ...p, ix: 0, iy: 0, ox: 0, oy: 0 };
    const tx = (next.x - prev.x) / 6, ty = (next.y - prev.y) / 6;
    return { ...p, ix: -tx, iy: -ty, ox: tx, oy: ty };
  });
}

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
  return toFrame(e, lx, ly);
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
  if (kind === 'layer') {
    // Advanced mode masks and paint: -0.5..0.5 of the layer's drawn content, around its centre
    const w = e.x1 - e.x0 || 1, h = e.y1 - e.y0 || 1, mx = (e.x0 + e.x1) / 2, my = (e.y0 + e.y1) / 2;
    return {
      toCanvas: (x, y) => toFrame(e, mx + x * w, my + y * h),
      fromCanvas: (px, py) => {
        const [lx, ly] = toLocal(e, px, py);
        return [(lx - mx) / w, (ly - my) / h];
      },
    };
  }
  if (kind === 'mask') {
    return {
      toCanvas: (x, y) => uvToCanvas(e, clip, x, y),
      fromCanvas: (px, py) => uvOf(e, clip, px, py),
    };
  }
  const w = e.x1 - e.x0 || 1, h = e.y1 - e.y0 || 1;
  return {
    toCanvas: (x, y) => toFrame(e, x * w, y * h),
    fromCanvas: (px, py) => {
      const [lx, ly] = toLocal(e, px, py);
      return [lx / w, ly / h];
    },
  };
}

/** While one layer is shown on its own: which one, its effects on or off, and the way back. */
function LayerViewBar() {
  const view = useStudio((s) => s.layerView);
  const name = useStudio((s) => view && (s.doc.clips.find((c) => c.id === view.clipId)?.name || s.doc.clips.find((c) => c.id === view.clipId)?.kind));
  if (!view || !name) return null;
  const S = useRootStudio.getState;
  return (
    <div className="st-layerview" role="status">
      <span>Layer: <b>{name}</b></span>
      <label title="Draw the layer's effects too"><input type="checkbox" checked={!!view.effects} onChange={(e) => S().setLayerView({ ...view, effects: e.target.checked })} />Effects</label>
      <button type="button" className="st-btn sm" onClick={() => S().setLayerView(null)}>Back to the composition</button>
    </div>
  );
}

function Interaction({ cssW, cssH }) {
  const [layout, setLayout] = useState({ entries: [], w: 1, h: 1 });
  const selection = useStudio((s) => s.selection);
  const tool = useStudio((s) => s.canvasTool);
  const cropMode = useStudio((s) => s.cropMode);
  const doc = useStudio((s) => s.doc);
  const activeMask = useStudio((s) => s.activeMask);
  const alone = useStudio((s) => s.layerView);
  const activeItem = useStudio((s) => s.activeItem);
  const trackPick = useStudio((s) => s.trackPick);
  const anchorTool = useStudio((s) => s.anchorTool);
  const motionPaths = useStudio((s) => s.prefs.motionPaths !== false);
  const [, setDrawn] = useState(0);
  const ref = useRef(null);
  const [draft, setDraft] = useState(null);
  const [rotoLine, setRotoLine] = useState(null); // the Roto Brush's stroke being painted
  // the selection box being dragged on the empty frame (canvas px)
  const [marq, setMarq] = useState(null);
  // Alt held: a drag copies the layer (the cursor says so)
  const [altDown, setAltDown] = useState(false);
  useEffect(() => {
    const on = (e) => setAltDown(e.altKey);
    const off = () => setAltDown(false);
    window.addEventListener('keydown', on);
    window.addEventListener('keyup', on);
    window.addEventListener('blur', off);
    return () => {
      window.removeEventListener('keydown', on);
      window.removeEventListener('keyup', on);
      window.removeEventListener('blur', off);
    };
  }, []);
  // the path being drawn with the pen tool, in canvas pixels
  const [pen, setPen] = useState(null);
  // the paint stroke being drawn (canvas px) for live feedback
  const [stroke, setStroke] = useState(null);
  const penRef = useRef(null);
  penRef.current = pen;
  const penRoto = usePenOptions((o) => o.roto);
  const S = useStudio.getState;
  // the text layer being typed into on the canvas (double-click it, or a text clip in a timeline)
  const [textEdit, setTextEdit] = useState(null);
  useEffect(() => {
    const on = (e) => setTextEdit(e.detail || null);
    window.addEventListener('studio:edit-text', on);
    return () => window.removeEventListener('studio:edit-text', on);
  }, []);

  useEffect(() => {
    let raf = 0;
    const attach = () => {
      const p = getPlayer();
      if (!p) return (raf = requestAnimationFrame(attach));
      return p.subscribe((entries, w, h) => {
        setLayout((prev) => {
          const sel = new Set(S().selection);
          const key = (list) => JSON.stringify(list.filter((x) => sel.has(x.id)).map((x) => [x.cx | 0, x.cy | 0, x.rot.toFixed(3), x.sx.toFixed(3), x.sy.toFixed(3), (x.sh || 0).toFixed(3), x.x0 | 0, x.y0 | 0, x.x1 | 0, x.y1 | 0]));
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
  // adjustment layers cover what they adjust: a click goes to the layers under them
  const pickable = layout.entries.filter((e) => !e.adjustment);
  const primary = selected[selected.length - 1];
  const clip = primary && findClip(doc, primary.id);
  // 3D track points move with the camera: redraw them whenever the viewer draws a frame
  const hasTrack = !!clip?.track3d?.points?.length;
  useEffect(() => (hasTrack ? getPlayer()?.subscribe(() => setDrawn((n) => (n + 1) % 1e6)) : undefined), [hasTrack]);
  const local = () => (clip ? localTime(clip) : S().time);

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
      S().flushEdits(); // the last move may still wait for its frame
      if (ref.current) onUp?.(ev, started);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onBackgroundDown = (e) => {
    if (e.button !== 0) return;
    const [px, py] = toCanvas(e);
    if (tool) return startTool(e, px, py);
    if (alone) return; // only its points and strokes: the layer itself stays put
    // 3D Camera Tracker points of the selected clip: click picks one, Shift adds
    const tp = trackPointsShown();
    if (tp) {
      const near = tp.pts.filter((p) => Math.hypot(p.x - px, p.y - py) < 7 / k).sort((a, b) => Math.hypot(a.x - px, a.y - py) - Math.hypot(b.x - px, b.y - py))[0];
      if (near) {
        const cur = S().trackPick?.clipId === tp.clipId ? S().trackPick.ids : [];
        const ids = e.shiftKey ? (cur.includes(near.i) ? cur.filter((x) => x !== near.i) : [...cur, near.i]) : [near.i];
        useStudio.setState({ trackPick: { clipId: tp.clipId, ids } });
        return;
      }
    }
    // topmost first (layout is in draw order)
    const target = [...pickable].reverse().find((x) => hit(x, px, py));
    if (!target) return startMarquee(e, px, py);
    if (target.id === CAPTIONS_ID) {
      S().select([CAPTIONS_ID]);
      return startCaptionMove(e);
    }
    const hitClip = findClip(S().doc, target.id);
    // a layer inside a pre-comp (Advanced mode): select it, edit it in the layer timeline
    if (!hitClip) return S().select([target.id], e.shiftKey);
    const track = trackOfClip(S().doc, hitClip);
    if (track?.locked || hitClip?.locked) return;
    // touch: a tap on a text layer that is already selected types into it (double-tap is awkward on phones)
    const tapEdit = e.pointerType === 'touch' && hitClip.kind === 'text' && hitClip.text && S().selection.length === 1 && S().selection[0] === target.id;
    if (!S().selection.includes(target.id)) S().select([target.id], e.shiftKey);
    const t0 = performance.now(), cx = e.clientX, cy = e.clientY;
    startMove(e, target.id, tapEdit ? (ev) => {
      if (Math.hypot(ev.clientX - cx, ev.clientY - cy) < 10 && performance.now() - t0 < 450) setTextEdit(target.id);
    } : undefined);
  };

  /** Drag on an empty part of the frame: a box that selects the layers it touches (Shift adds). */
  const startMarquee = (e, px, py) => {
    if (e.pointerType === 'touch') return S().select([]);
    const before = e.shiftKey ? S().selection : [];
    let box = null;
    const d = S().doc;
    const pick = (b) => pickable.filter((x) => {
      if (x.id === CAPTIONS_ID) return false;
      const c = findClip(d, x.id);
      if (!c || c.locked || d.tracks.find((t) => t.id === c.trackId)?.locked) return false;
      const pts = corners(x);
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      return Math.max(...xs) >= b.x0 && Math.min(...xs) <= b.x1 && Math.max(...ys) >= b.y0 && Math.min(...ys) <= b.y1;
    }).map((x) => x.id);
    e.preventDefault();
    const move = (ev) => {
      const [qx, qy] = toCanvas(ev);
      if (!box && Math.hypot(qx - px, qy - py) * k < 4) return;
      box = { x0: Math.min(px, qx), y0: Math.min(py, qy), x1: Math.max(px, qx), y1: Math.max(py, qy) };
      setMarq(box);
      S().select([...new Set([...before, ...pick(box)])]);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setMarq(null);
      if (!box && !e.shiftKey) S().select([]);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** What a drag on `id` moves: the selection (with groups) when `id` is in it, else `id`'s group. */
  const moveSetFor = (id) => {
    const d = S().doc;
    const shown = new Set(layout.entries.map((x) => x.id));
    const base = S().selection.includes(id) ? S().selection : [id];
    const ids = [...new Set(base.flatMap((x) => ops.linkedOf(d, x)))];
    return ids.filter((x) => {
      const c = findClip(d, x);
      if (!c || c.locked || !shown.has(x)) return false;
      return !d.tracks.find((t) => t.id === c.trackId)?.locked;
    });
  };

  /** Double-click a text layer: type into it right on the canvas. */
  const onOverlayDoubleClick = (e) => {
    if (tool) return;
    const [px, py] = toCanvas(e);
    const target = [...pickable].reverse().find((x) => hit(x, px, py));
    const c = target && findClip(S().doc, target.id);
    const track = c && S().doc.tracks.find((t) => t.id === c.trackId);
    if (c?.kind !== 'text' || !c.text || c.locked || track?.locked) return;
    e.preventDefault();
    S().select([c.id]);
    setTextEdit(c.id);
  };

  const startMove = (e, id, onUp) => {
    let ids = moveSetFor(id);
    if (!ids.includes(id)) ids = [id];
    const t = S().time;
    const start = Object.fromEntries(ids.map((cid) => {
      const c0 = findClip(S().doc, cid);
      const lt = localTime(c0, t);
      // a layer with a parent (Advanced mode) moves in its parent's space
      const inv = c0.parentId ? invert(parentMatrix(holderOf(S().doc, c0.id).clips, c0, localTime(c0, t) + c0.start, layout.w, layout.h)) : null;
      return [cid, { lt, x: valueAt(c0, 'x', lt), y: valueAt(c0, 'y', lt), inv }];
    }));
    // the selection's box (canvas px), for snapping a group by its centre
    const boxes = layout.entries.filter((x) => ids.includes(x.id)).map(corners);
    const pts = boxes.flat();
    const box = pts.length ? { xs: [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0]))], ys: [Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))], cx: (Math.min(...pts.map((p) => p[0])) + Math.max(...pts.map((p) => p[0]))) / 2, cy: (Math.min(...pts.map((p) => p[1])) + Math.max(...pts.map((p) => p[1]))) / 2 } : null;
    const [sx, sy] = toCanvas(e);
    // the centre lines to snap to: the frame's, or inside a pre-comp smaller than the canvas (layer
    // bounds) its own area's, which is all that composition shows
    const win = getPlayer()?.openWindow?.();
    const midX = win ? win.x + win.w / 2 - 0.5 : 0, midY = win ? win.y + win.h / 2 - 0.5 : 0;
    const lineX = layout.w * (0.5 + midX), lineY = layout.h * (0.5 + midY);
    // Alt + drag (Select tool): leave a copy behind and move the layers (decided at pointer-down)
    const copy = e.altKey && !tool && !isNestedClip(S().doc, id);
    let copied = false;
    // Windows: letting go of Alt would focus the window / browser menu
    const noAltMenu = (ev) => ev.key === 'Alt' && ev.preventDefault();
    if (copy) window.addEventListener('keyup', noAltMenu, true);
    drag(e, (ev) => {
      const [px, py] = toCanvas(ev);
      let dx = px - sx, dy = py - sy;
      // Shift: only along the axis moved most
      if (ev.shiftKey) Math.abs(dx) >= Math.abs(dy) ? (dy = 0) : (dx = 0);
      const snapOn = !!S().prefs.snapping !== !!(ev.ctrlKey || ev.metaKey);
      if (copy && !copied) {
        copied = true;
        S().mutate((d) => {
          ops.cloneInPlace(d, ids);
          ops.liftAbove(d, ids);
        });
      }
      // guides: the edges and the middle land on them
      let onX = null, onY = null;
      if (snapOn && box && guidesShown(S().prefs) && S().doc.guideLines?.length) {
        const reach = layout.w * 0.008;
        onX = ev.shiftKey && !dx ? null : snapToLines([...box.xs, box.cx].map((v) => v + dx), linesAt(S().doc, 'x').map((v) => v * layout.w), reach);
        onY = ev.shiftKey && !dy ? null : snapToLines([...box.ys, box.cy].map((v) => v + dy), linesAt(S().doc, 'y').map((v) => v * layout.h), reach);
        dx += onX || 0;
        dy += onY || 0;
      }
      if (ids.length > 1 && snapOn && box) {
        // snap the group's centre to the frame's centre lines
        if (onX === null && Math.abs(box.cx + dx - lineX) < layout.w * 0.01) dx = lineX - box.cx;
        if (onY === null && Math.abs(box.cy + dy - lineY) < layout.h * 0.01) dy = lineY - box.cy;
      }
      S().mutate((d) => {
        for (const cid of ids) {
          const o = start[cid];
          let [ex, ey] = [dx, dy];
          if (o.inv) [ex, ey] = [o.inv[0] * dx + o.inv[2] * dy, o.inv[1] * dx + o.inv[3] * dy];
          let nx = o.x + ex / layout.w;
          let ny = o.y + ey / layout.h;
          // one layer: snap to the centre lines (the Snapping toggle; Ctrl inverts it for this drag)
          if (ids.length === 1 && snapOn) {
            // (a layer with a parent moves in its parent's space: its centre is its parent's)
            const [cx, cy] = o.inv ? [0, 0] : [midX, midY];
            if (onX === null && Math.abs(nx - cx) < 0.01) nx = cx;
            if (onY === null && Math.abs(ny - cy) < 0.01) ny = cy;
          }
          ops.setAnimated(d, cid, 'x', nx, o.lt);
          ops.setAnimated(d, cid, 'y', ny, o.lt);
        }
      }, { clips: ids, frame: 'move:canvas' });
    }, (ev, started) => {
      if (copy) setTimeout(() => window.removeEventListener('keyup', noAltMenu, true), 400);
      if (copied) S().notify(`Duplicated ${ids.length > 1 ? `${ids.length} layers` : 'the layer'}`);
      onUp?.(ev, started);
    });
  };

  /**
   * Camera tools (After Effects): Orbit turns the camera around its point of interest, Track XY
   * slides camera and point of interest sideways, Track Z dollies in and out. In the Custom 3D
   * view they move that view instead of the camera.
   */
  const startCameraTool = (e, mode) => {
    const [sx, sy] = toCanvas(e);
    const view = S().prefs.view3d;
    if (view && view.kind !== 'active' && view.kind !== 'custom') return S().notify('Switch the 3D view to Active Camera or Custom View to use the camera tools');
    if (view?.kind === 'custom') {
      const v0 = { yaw: -30, pitch: 20, dist: 1.6, ...view };
      drag(e, (ev) => {
        const [px, py] = toCanvas(ev);
        const dx = px - sx, dy = py - sy;
        const next = { ...v0 };
        if (mode === 'orbit') {
          next.yaw = v0.yaw - dx * 0.3;
          next.pitch = Math.max(-89, Math.min(89, v0.pitch + dy * 0.3));
        } else if (mode === 'dolly') next.dist = Math.max(0.1, v0.dist * Math.exp(dy * 0.005));
        S().setPref('view3d', next);
      });
      return;
    }
    const d = S().doc;
    const { width: PW, height: PH } = frameSize(d.settings);
    const t = S().time;
    const find = (doc) => layersOf(compAt(doc, [])).map((l) => l.clip).find((c) => c.kind === 'camera' && !c.hidden && t >= c.start && t < c.start + c.duration);
    let cam = find(d);
    if (!cam) {
      // no camera yet: make one where the default view is, then move that
      commitComp(S().compPath, (cd, comp, dd) => newLayer(cd, comp, 'camera', dd.workArea, { W: PW, H: PH }));
      cam = find(S().doc);
      if (!cam) return;
      S().notify('Added a camera layer for the camera tools');
    }
    const lt = Math.max(0, Math.min(cam.duration, localTime(cam, t)));
    const pos0 = [PW / 2 + valueAt(cam, 'x', lt) * PW, PH / 2 + valueAt(cam, 'y', lt) * PH, valueAt(cam, 'z', lt)];
    const poi0 = [valueAt(cam, 'cam.poiX', lt) || PW / 2, valueAt(cam, 'cam.poiY', lt) || PH / 2, valueAt(cam, 'cam.poiZ', lt)];
    const rot0 = [valueAt(cam, 'rx', lt), valueAt(cam, 'ry', lt)];
    const zoom = valueAt(cam, 'cam.zoom', lt) || PW * 1.38889;
    const twoNode = (cam.cam?.twoNode ?? 1) !== 0;
    const sub = (a, b) => a.map((x, i) => x - b[i]);
    const add = (a, b) => a.map((x, i) => x + b[i]);
    const scale = (a, k) => a.map((x) => x * k);
    const norm = (a) => scale(a, 1 / (Math.hypot(...a) || 1));
    const v0 = sub(pos0, poi0);
    const r = Math.hypot(...v0) || zoom;
    const f = norm(scale(v0, -1)); // towards the point of interest
    const right = norm([f[2], 0, -f[0]]);
    const down = [f[1] * right[2] - f[2] * right[1], f[2] * right[0] - f[0] * right[2], f[0] * right[1] - f[1] * right[0]];
    // a screen pixel at the point of interest, in comp pixels
    const px2 = (PW / layout.w) * (r / zoom);
    S().checkpoint();
    drag(e, (ev) => {
      const [px, py] = toCanvas(ev);
      const dx = px - sx, dy = py - sy;
      let pos = pos0, poi = poi0, rot = rot0;
      if (mode === 'orbit') {
        if (twoNode) {
          const az = Math.atan2(v0[0], -v0[2]) - dx * 0.006;
          const el = Math.max(-1.5, Math.min(1.5, Math.atan2(-v0[1], Math.hypot(v0[0], v0[2])) + dy * 0.006));
          pos = add(poi0, [r * Math.cos(el) * Math.sin(az), -r * Math.sin(el), -r * Math.cos(el) * Math.cos(az)]);
        } else rot = [rot0[0] - dy * 0.3, rot0[1] + dx * 0.3];
      } else if (mode === 'track') {
        const delta = add(scale(right, -dx * px2), scale(down, -dy * px2));
        pos = add(pos0, delta);
        poi = add(poi0, delta);
      } else {
        const dist = Math.max(10, r + dy * px2 * 2);
        pos = twoNode ? add(poi0, scale(norm(v0), dist)) : add(pos0, scale(f, -dy * px2 * 2));
      }
      S().mutate((dd) => {
        ops.setAnimated(dd, cam.id, 'x', (pos[0] - PW / 2) / PW, lt);
        ops.setAnimated(dd, cam.id, 'y', (pos[1] - PH / 2) / PH, lt);
        ops.setAnimated(dd, cam.id, 'z', pos[2], lt);
        if (mode === 'track' && twoNode) {
          ops.setAnimated(dd, cam.id, 'cam.poiX', poi[0], lt);
          ops.setAnimated(dd, cam.id, 'cam.poiY', poi[1], lt);
          ops.setAnimated(dd, cam.id, 'cam.poiZ', poi[2], lt);
        }
        if (!twoNode && mode === 'orbit') {
          ops.setAnimated(dd, cam.id, 'rx', rot[0], lt);
          ops.setAnimated(dd, cam.id, 'ry', rot[1], lt);
        }
      }, { clips: [cam.id], frame: `cam:${cam.id}` });
    });
  };

  // ---- Puppet pins, in the layer's own space: click to add (the pin type picked in the toolbar),
  // drag to move (keyframed at the playhead), Shift+drag turns and Ctrl+drag scales Advanced / Bend
  // pins, Alt+click removes one
  const PW = frameSize(doc.settings).width;
  const toProj = (v) => (v * PW) / layout.w;
  const puppetCtx = () => {
    const c = findClip(S().doc, tool?.clipId);
    const fx = c?.gfx?.find((g) => g.id === tool?.effectId);
    const entry = layout.entries.find((x) => x.id === tool?.clipId);
    if (!c || !fx || !entry) return null;
    const lt = Math.max(0, Math.min(c.duration, localTime(c)));
    const values = { ...fx.params };
    for (const k of Object.keys(values)) if (typeof values[k] === 'number') values[k] = valueAt(c, `gfx.${fx.id}.${k}`, lt);
    const space = pathSpace('layer', entry, c);
    const cw = entry.x1 - entry.x0, ch = entry.y1 - entry.y0;
    const pins = pinsOf(values).map((pin) => {
      const at = pinShownAt(values, pin, cw, ch);
      return { ...pin, at, canvas: space.toCanvas(at[0], at[1]) };
    });
    return { c, fx, entry, lt, space, pins };
  };
  const pinsNow = () => puppetCtx()?.pins || [];
  const puppetDown = (e, px, py) => {
    const P = puppetCtx();
    if (!P) return S().notify('Move the playhead over the layer to pin it', 'error');
    const { c, fx, lt, space } = P;
    const hitPin = P.pins.find((p) => Math.hypot(p.canvas[0] - px, p.canvas[1] - py) < 10 / k);
    if (hitPin && (e.altKey || e.button === 2)) return S().commit((d) => removePin(d, c.id, fx.id, hitPin.i));
    if (!hitPin) {
      if (!hit(P.entry, px, py)) return S().notify('Put pins on the layer itself');
      const [x, y] = space.fromCanvas(px, py);
      S().commit((d) => addPin(d, c.id, fx.id, Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000, lt, tool.pinType || 'position'));
      return;
    }
    const key = (name) => `gfx.${fx.id}.${name}${hitPin.i}`;
    const turns = hitPin.type === 'bend' || hitPin.type === 'advanced';
    const mode = turns && e.shiftKey ? 'rotate' : turns && (e.ctrlKey || e.metaKey) ? 'scale' : hitPin.type === 'position' || hitPin.type === 'advanced' ? 'move' : null;
    if (!mode) return S().notify('Starch and Overlap pins are set with their Amount and Extent in the timeline. Alt+click removes one.');
    const [ox, oy] = hitPin.canvas;
    const a0 = Math.atan2(py - oy, px - ox), d0 = Math.hypot(px - ox, py - oy) || 1;
    const [sx0, sy0] = space.fromCanvas(px, py);
    S().checkpoint();
    drag(e, (ev) => {
      const [qx, qy] = toCanvas(ev);
      S().mutate((d) => {
        if (mode === 'move') {
          const [x, y] = space.fromCanvas(qx, qy);
          ops.setAnimated(d, c.id, `${key('p')}X`, Math.round((hitPin.cur[0] + x - sx0) * 10000) / 10000, lt);
          ops.setAnimated(d, c.id, `${key('p')}Y`, Math.round((hitPin.cur[1] + y - sy0) * 10000) / 10000, lt);
        } else if (mode === 'rotate') {
          const r = hitPin.rot + ((Math.atan2(qy - oy, qx - ox) - a0) * 180) / Math.PI;
          ops.setAnimated(d, c.id, key('rot'), Math.round(r * 10) / 10, lt);
        } else {
          ops.setAnimated(d, c.id, key('scl'), Math.max(0.05, Math.round(hitPin.scl * (Math.hypot(qx - ox, qy - oy) / d0) * 1000) / 1000), lt);
        }
      });
    });
  };

  // ---- Liquify: the layer is pushed about with a brush; every stroke is kept with the effect ----
  const liquifyDown = (e, px, py) => {
    const target = layout.entries.find((x) => x.id === tool.clipId);
    if (!target || e.button !== 0) return target ? undefined : S().notify('Move the playhead over the layer to work on it', 'error');
    const b = { ...LIQUIFY_BRUSH, ...tool.brush };
    const r = (v) => Math.round(v * 100000) / 100000;
    const { p, width } = onLayer(layout, target, px, py);
    const stroke = { tool: b.tool, size: r(b.size / (PW / layout.w) / Math.max(1, width)), pressure: b.pressure, pts: [p.map(r)] };
    const put = () => S().mutate((d) => {
      const fx = findClip(d, tool.clipId)?.gfx?.find((g) => g.id === tool.effectId);
      if (!fx) return;
      const list = (fx.params.strokes || []).filter((s) => s.id !== stroke.id);
      fx.params.strokes = [...list, { ...stroke, pts: stroke.pts.map((q) => [...q]) }];
    }, { clips: [tool.clipId], frame: `liquify:${tool.clipId}` });
    stroke.id = Math.random().toString(36).slice(2, 8);
    S().checkpoint();
    put();
    let last = stroke.pts[0];
    // these go on working while the brush is held still
    const holds = ['twirl', 'twirlLeft', 'pucker', 'bloat', 'ripple', 'restore'].includes(b.tool);
    const timer = holds ? setInterval(() => { if (stroke.pts.length < 2000) { stroke.pts.push([...last]); put(); } }, 40) : null;
    const end = () => {
      clearInterval(timer);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    drag(e, (ev) => {
      const q = onLayer(layout, target, ...toCanvas(ev)).p.map(r);
      // short steps, so a fast stroke bends as smoothly as a slow one
      const gap = Math.max(0.004, stroke.size * 0.12), dist = Math.hypot(q[0] - last[0], q[1] - last[1]), n = Math.min(40, Math.floor(dist / gap));
      if (!n || stroke.pts.length > 2000) return;
      const from = last;
      for (let i = 1; i <= n; i++) stroke.pts.push([r(from[0] + ((q[0] - from[0]) * i) / n), r(from[1] + ((q[1] - from[1]) * i) / n)]);
      last = q;
      put();
    }, end);
  };

  // ---- Paint: brush / eraser / clone stamp strokes, in the layer's own space ----
  const paintDown = (e, px, py) => {
    const target = layout.entries.find((x) => x.id === tool.clipId);
    const c = findClip(S().doc, tool.clipId);
    if (!target || !c) return S().notify('Move the playhead over the layer to paint on it', 'error');
    const sp = pathSpace('layer', target, c);
    const b = tool.brush || {};
    if (b.tool === 'clone' && e.altKey) {
      S().setCanvasTool({ ...tool, cloneFrom: sp.fromCanvas(px, py) });
      return S().notify('Clone source set: paint to copy from there');
    }
    if (b.tool === 'clone' && !tool.cloneFrom) return S().notify('Alt+click to pick where to clone from first');
    const first = sp.fromCanvas(px, py);
    const pen = b.press && e.pointerType === 'pen';
    const force = (ev) => (pen ? [Math.max(0.02, ev.pressure || 0)] : []);
    const pts = [[...first, ...force(e)]];
    const lt = Math.max(0, Math.min(c.duration, localTime(c)));
    // the brush size is in project pixels; strokes keep it as a share of the layer's width
    const wProj = toProj(target.x1 - target.x0) * Math.abs(target.sx);
    setStroke({ pts: [[px, py]], size: (b.size || 20) / (PW / layout.w), color: b.color, tool: b.tool });
    drag(e, (ev) => {
      const [qx, qy] = toCanvas(ev);
      const p = sp.fromCanvas(qx, qy);
      const last = pts[pts.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.002) return;
      pts.push([...p, ...force(ev)]);
      setStroke((cur) => cur && { ...cur, pts: [...cur.pts, [qx, qy]] });
    }, () => {
      setStroke(null);
      const r = (v) => Math.round(v * 10000) / 10000;
      S().commit((d) => addStroke(d, c.id, {
        tool: b.tool || 'brush', color: b.color || '#ffffff', size: (b.size || 20) / Math.max(1, wProj), opacity: b.opacity ?? 1,
        t0: b.single ? lt : b.fromStart ? 0 : lt, dur: b.single ? 1 / (S().doc.settings.fps || 30) : null, writeOn: b.writeOn || 0,
        ...Object.fromEntries(['hardness', 'roundness', 'flow'].filter((k) => b[k] < 1).map((k) => [k, b[k]])),
        ...(b.roundness < 1 && b.angle ? { angle: b.angle } : {}), ...(b.blend && b.blend !== 'source-over' ? { blend: b.blend } : {}), ...(pen ? { press: b.press } : {}),
        points: pts.map((p) => p.map(r)),
        ...(b.tool === 'clone' ? { offset: [r(tool.cloneFrom[0] - first[0]), r(tool.cloneFrom[1] - first[1])] } : {}),
      }));
    });
  };

  // ---- Motion Sketch: the comp plays while the button is held; where the pointer is on each frame
  // becomes a position keyframe (the layer keeps its offset from the pointer) ----
  const sketchDown = (e, px, py) => {
    const c0 = findClip(S().doc, tool.clipId);
    if (!c0) return;
    const fps = S().doc.settings.fps || 30;
    const lt0 = Math.max(0, Math.min(c0.duration, localTime(c0, S().time)));
    const x0 = valueAt(c0, 'x', lt0), y0 = valueAt(c0, 'y', lt0);
    // a layer with a parent moves in its parent's space
    const inv = c0.parentId ? invert(parentMatrix(holderOf(S().doc, c0.id).clips, c0, lt0 + c0.start, layout.w, layout.h)) : null;
    const w = layout.w, h = layout.h;
    const at = ([qx, qy]) => {
      let dx = qx - px, dy = qy - py;
      if (inv) [dx, dy] = [inv[0] * dx + inv[2] * dy, inv[1] * dx + inv[3] * dy];
      return [x0 + dx / w, y0 + dy / h];
    };
    let cur = [px, py];
    let lastF = -1;
    let done = false;
    const samples = new Map(); // frame -> [x, y]
    const record = () => {
      if (done) return;
      const lt = localTime(c0, S().time);
      const f = Math.round(lt * fps);
      // past the layer's end, or playback looped back: stop recording
      if (lt > c0.duration + 1e-6 || f < lastF) return (done = true);
      if (lt < -1e-6) return;
      lastF = f;
      samples.set(f, at(cur));
      S().mutate((d) => {
        const c = findClip(d, c0.id);
        if (!c) return;
        const [nx, ny] = at(cur);
        if (!c.keyframes?.x?.length) c.transform.x = nx;
        if (!c.keyframes?.y?.length) c.transform.y = ny;
      }, { clips: [c0.id], frame: `sketch:${c0.id}` });
    };
    samples.set(Math.round(lt0 * fps), [x0, y0]);
    lastF = Math.round(lt0 * fps);
    const unsub = getPlayer()?.subscribe(record);
    playback.play();
    drag(e, (ev) => {
      cur = toCanvas(ev);
    }, () => {
      done = true;
      playback.pause();
      typeof unsub === 'function' && unsub();
      const frames = [...samples.keys()].sort((a, b) => a - b);
      if (frames.length < 2) return;
      const t0 = frames[0] / fps, t1 = frames[frames.length - 1] / fps;
      const r = (v) => Math.round(v * 1e5) / 1e5;
      S().commit((d) => {
        const c = findClip(d, c0.id);
        if (!c) return;
        c.keyframes ||= {};
        for (const [k, i] of [['x', 0], ['y', 1]]) {
          // the sketch replaces the keyframes of the time it covers
          const keep = (c.keyframes[k] || []).filter((f) => f.t < t0 - 1e-4 || f.t > t1 + 1e-4);
          c.keyframes[k] = [...keep, ...frames.map((f) => ({ t: r(f / fps), v: r(samples.get(f)[i]), ease: 'linear' }))].sort((a, b) => a.t - b.t);
        }
      });
      S().notify(`Motion Sketch: ${frames.length} keyframes. Keyframe Assistant > Smoother thins them out.`);
    });
  };

  /** The selected clip's 3D track points as the camera sees them now (canvas px), or null. */
  function trackPointsShown() {
    const c = clip?.track3d?.points?.length ? clip : null;
    const proj = getPlayer()?.compositor?.projection3d;
    if (!c || !proj) return null;
    const pts = [];
    c.track3d.points.forEach((P, i) => {
      const q = proj.project(P[0], P[1], P[2]);
      if (q[2] < 1 && q[2] > -1) pts.push({ i, x: q[0], y: q[1] });
    });
    return { clipId: c.id, pts };
  }

  /** 3D gizmo: drag an arrow to move the layer along that world axis (After Effects' axis mode). */
  const startAxis = (e, entry, axis) => {
    e.preventDefault();
    e.stopPropagation();
    const c0 = findClip(S().doc, entry.id);
    if (!c0 || c0.locked) return;
    const { width: PW, height: PH } = frameSize(S().doc.settings);
    const lt = Math.max(0, Math.min(c0.duration, localTime(c0)));
    const o = entry.three.origin, end = entry.three.axes[axis];
    const dir = [end[0] - o[0], end[1] - o[1]];
    const len2 = dir[0] * dir[0] + dir[1] * dir[1] || 1;
    const start = { x: valueAt(c0, 'x', lt), y: valueAt(c0, 'y', lt), z: valueAt(c0, 'z', lt) };
    const [sx, sy] = toCanvas(e);
    S().checkpoint();
    drag(e, (ev) => {
      const [px, py] = toCanvas(ev);
      // how far along the arrow the pointer went; the arrow is 150 comp pixels long
      const amount = (((px - sx) * dir[0] + (py - sy) * dir[1]) / len2) * 150;
      S().mutate((d) => {
        if (axis === 'x') ops.setAnimated(d, c0.id, 'x', start.x + amount / PW, lt);
        else if (axis === 'y') ops.setAnimated(d, c0.id, 'y', start.y + amount / PH, lt);
        else ops.setAnimated(d, c0.id, 'z', start.z + amount, lt);
      }, { clips: [c0.id], frame: `axis:${c0.id}` });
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

  /**
   * A corner scales both axes in proportion (unlinked Scale X / Y: each on its own, Shift keeps the
   * proportions); a side handle stretches just its axis. axis: null (corner) | 'x' | 'y'.
   */
  const startScale = (e, axis = null) => {
    const s0 = valueAt(clip, 'scale', local()), sy0 = valueAt(clip, 'scaleY', local());
    const free = clip.scaleLink === false;
    const [lx0, ly0] = toLocal(primary, ...toCanvas(e));
    const bx = (primary.x0 + primary.x1) / 2, by = (primary.y0 + primary.y1) / 2;
    // how many times wider / taller, from the pointer in the layer's own space
    const grow = (at, from, mid, size) => (Math.abs(from) < Math.abs(size) * 0.08
      ? 1 + (at - from) / (2 * (from - mid) || 1) // the anchor is on this very side
      : at / from);
    const round = (v) => Math.round(Math.max(0.02, v) * 1000) / 1000;
    const [px0, py0] = toCanvas(e);
    const d0 = Math.hypot(px0 - primary.cx, py0 - primary.cy) || 1;
    const lt = local();
    // the corner the anchor sits on has no distance to scale by: pull it away from the box's middle instead
    const pts = corners(primary);
    const mx = (pts[0][0] + pts[2][0]) / 2, my = (pts[0][1] + pts[2][1]) / 2;
    const reach = Math.hypot(px0 - mx, py0 - my) || 1;
    const onAnchor = d0 * k < 12;
    drag(e, (ev) => {
      const [px, py] = toCanvas(ev);
      if (axis || (free && !ev.shiftKey)) {
        const [lx, ly] = toLocal(primary, px, py);
        const x = axis === 'y' ? s0 : round(s0 * grow(lx, lx0, bx, primary.x1 - primary.x0));
        const y = axis === 'x' ? sy0 : round(sy0 * grow(ly, ly0, by, primary.y1 - primary.y0));
        S().mutate((d) => ops.setScaleXY(d, clip.id, x, y, lt), { clips: [clip.id], frame: `scale:${clip.id}` });
        return;
      }
      const f = onAnchor
        ? 1 + ((px - px0) * (px0 - mx) + (py - py0) * (py0 - my)) / (2 * reach * reach)
        : Math.hypot(px - primary.cx, py - primary.cy) / d0;
      S().mutate((d) => ops.setScaleXY(d, clip.id, round(s0 * f), s0 === sy0 ? round(s0 * f) : round(sy0 * f), lt), { clips: [clip.id], frame: `scale:${clip.id}` });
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
      S().mutate((d) => ops.setAnimated(d, clip.id, 'rotation', Math.round(r * 10) / 10, lt), { clips: [clip.id], frame: `rot:${clip.id}` });
    });
  };

  /** Drag the anchor: it snaps to the corners, edges and centre (Ctrl: free) and the picture stays put. */
  const startAnchor = (e) => {
    if (e.button !== 0) return;
    const lt = Math.max(0, Math.min(clip.duration, local()));
    const from = clip, entry = primary;
    const b = entryBounds(entry, from, lt, layout.w, layout.h);
    const ax0 = valueAt(from, 'ax', lt), ay0 = valueAt(from, 'ay', lt);
    const [gx, gy] = toLocal(entry, ...toCanvas(e));
    const { width: W, height: H } = frameSize(S().doc.settings);
    // 8 screen pixels, in frame pixels of the unscaled layer
    const reach = ((8 / k) * (W / layout.w)) / Math.max(0.01, Math.abs(entry.sx));
    drag(e, (ev) => {
      const [lx, ly] = toLocal(entry, ...toCanvas(ev));
      let at = [ax0 + (lx - gx) / layout.w, ay0 + (ly - gy) / layout.h];
      if (!ev.ctrlKey && !ev.metaKey) at = snapSpot(b, at[0], at[1], W, H, reach) || at;
      S().mutate((d) => writeAnchor(d, from.id, from, { ax: at[0], ay: at[1], lt, W, H }), { clips: [from.id], frame: `anchor:${from.id}` });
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
      S().mutate((d) => ops.setAnimated(d, clip.id, `crop.${edge}`, Math.max(0, Math.min(0.95 - other, Math.round(val * 1000) / 1000)), lt), { clips: [clip.id], frame: `crop:${clip.id}:${edge}` });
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
        const c = findClip(d, clip.id);
        if (c?.text) c.text[horiz ? 'boxW' : 'boxH'] = v;
      }, { clips: [clip.id], frame: `box:${clip.id}` });
    });
  };

  const startTool = (e, px, py) => {
    if (tool.type === 'pen') return penDown(e, px, py);
    if (tool.type === 'shapeDraw') return shapeDrawDown(e, px, py);
    if (tool.type === 'pencil') return pencilDown(e, px, py);
    if (tool.type === 'rig') return addRigJoint(px, py, { ...layout });
    if (tool.type === 'puppet') return puppetDown(e, px, py);
    if (tool.type === 'paint') return paintDown(e, px, py);
    if (tool.type === 'liquify') return liquifyDown(e, px, py);
    if (tool.type === 'sketch') return sketchDown(e, px, py);
    if (tool.type === 'camera3d') return startCameraTool(e, tool.mode);
    const target = layout.entries.find((x) => x.id === tool.clipId);
    const tclip = findClip(S().doc, tool.clipId);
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
    if (tool.type === 'roto') {
      if (e.button !== 0) return;
      const sub = tool.sub !== e.altKey, pts = [canvasToUv(target, tclip, px, py)];
      // the brush is measured against the picture's own width
      const edge = uvToCanvas(target, tclip, tool.size, 0), zero = uvToCanvas(target, tclip, 0, 0);
      const wide = Math.hypot(edge[0] - zero[0], edge[1] - zero[1]);
      const line = [[px, py]];
      setRotoLine({ line: [...line], wide, sub });
      const move = (ev) => {
        const q = toCanvas(ev);
        line.push(q);
        pts.push(canvasToUv(target, tclip, q[0], q[1]));
        setRotoLine({ line: [...line], wide, sub });
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        setRotoLine(null);
        const { clipId, size } = tool;
        import('../advanced/roto').then((m) => m.addRotoStroke(clipId, { pts, size, sub }));
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
      return;
    }
    if (tool.type === 'brush') {
      const points = [canvasToUv(target, tclip, px, py)];
      S().checkpoint();
      const stroke = { points, size: tool.size || 0.06, erase: !!tool.erase, soft: tool.soft ?? 0.01 };
      S().mutate((d) => {
        const c = findClip(d, tclip.id);
        c.mask.type = 'brush';
        c.mask.strokes = [...(c.mask.strokes || []), stroke];
      });
      const move = (ev) => {
        const [qx, qy] = toCanvas(ev);
        points.push(canvasToUv(target, tclip, qx, qy));
        S().mutate((d) => {
          const c = findClip(d, tclip.id);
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

  // ---- shape tools (After Effects Q): drag a box to draw a shape layer; Shift keeps it square,
  // Alt draws from the centre. A click without a drag makes a default-size shape there. ----
  const shapeDrawDown = (e, px, py) => {
    e.preventDefault();
    e.stopPropagation();
    const start = [px, py];
    const boxOf = (ev, end) => {
      let dx = end[0] - start[0], dy = end[1] - start[1];
      if (ev.shiftKey) {
        const m = Math.max(Math.abs(dx), Math.abs(dy));
        dx = Math.sign(dx || 1) * m;
        dy = Math.sign(dy || 1) * m;
      }
      return ev.altKey ? { a: [start[0] - dx, start[1] - dy], b: [start[0] + dx, start[1] + dy] } : { a: start, b: [start[0] + dx, start[1] + dy] };
    };
    // its own pointer loop: drag() takes an undo checkpoint, and adding the layer is the only undo step
    const move = (ev) => setDraft(boxOf(ev, toCanvas(ev)));
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!ref.current) return;
      const box = boxOf(ev, toCanvas(ev));
      setDraft(null);
      const W = layout.w, H = layout.h, unit = H / 1080;
      let bw = Math.abs(box.b[0] - box.a[0]), bh = Math.abs(box.b[1] - box.a[1]);
      let cx = (box.a[0] + box.b[0]) / 2, cy = (box.a[1] + box.b[1]) / 2;
      // a click: a 300 x 300 shape centred on it
      if (bw * k < 4 && bh * k < 4) {
        bw = bh = 300 * unit;
        cx = start[0];
        cy = start[1];
      }
      const type = S().canvasTool?.shape || 'rect';
      const base = S().canvasTool?.style || {};
      addClip('shape', {
        name: { rect: 'Rectangle', circle: 'Ellipse', triangle: 'Triangle', star: 'Star' }[type] || 'Shape',
        shape: { type, fill: '#ff6b35', strokeWidth: 0, stroke: '#ffffff', anim: 'none', ...base, w: Math.max(4, bw / unit), h: Math.max(4, bh / unit) },
        transform: { x: (cx - W / 2) / W, y: (cy - H / 2) / H, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false },
      });
      // the tool stays on, as in After Effects: draw the next shape, or V / Esc to leave
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // ---- pencil: draw freely; Shift draws a straight line. Each line is one undo step. ----
  const pencilDown = (e, px, py) => {
    if (e.isPrimary === false) return; // a second finger doesn't draw
    e.preventDefault();
    e.stopPropagation();
    const { color, width } = usePencil.getState();
    const on = currentDrawing(tool, layout.entries);
    const size = width * (layout.h / 1080);
    let pts = [[px, py]];
    const show = () => setStroke({ pts: [...pts, pts[pts.length - 1]], size, color, tool: 'pencil', join: !!on });
    show();
    const move = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      if (ev.shiftKey) pts = [pts[0], toCanvas(ev)];
      // a pointer reports more often than the screen draws: take every point of a fast line
      else for (const c of ev.getCoalescedEvents?.().length ? ev.getCoalescedEvents() : [ev]) pts.push(toCanvas(c));
      show();
    };
    const stop = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      setStroke(null);
      if (ev.type === 'pointerup' && ref.current) addPencilLine(pts, k, layout);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  // ---- pen tool: click to add a corner, drag to pull out curve handles ----
  // the drawn point under (px, py), within 8 screen px
  const penPointAt = (pts, px, py) => pts.findIndex((p) => Math.hypot(px - p.x, py - p.y) * k < 8);
  // pull out symmetric curve handles from point p while the pointer drags
  const pullHandles = (p, px, py) => {
    const move = (ev) => {
      const [qx, qy] = toCanvas(ev);
      const dx = qx - px, dy = qy - py;
      if (Math.hypot(dx, dy) * k < 3) return;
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
  const penDown = (e, px, py) => {
    e.preventDefault();
    e.stopPropagation();
    const pts = penRef.current?.points || [];
    const roto = usePenOptions.getState().roto;
    const at = penPointAt(pts, px, py);
    // Ctrl (Cmd): remove that point. Alt: a curve point becomes a corner, a corner gets handles
    if (at >= 0 && (e.ctrlKey || e.metaKey)) return setPen((cur) => cur && { ...cur, points: cur.points.filter((_, i) => i !== at) });
    if (at >= 0 && e.altKey && !roto) {
      const p = pts[at];
      if (p.ix || p.iy || p.ox || p.oy) {
        Object.assign(p, { ix: 0, iy: 0, ox: 0, oy: 0 });
        return setPen((cur) => cur && { ...cur, points: [...cur.points] });
      }
      return pullHandles(p, p.x, p.y);
    }
    if (pts.length >= 3 && at === 0) return finishPen(true);
    const p = { x: px, y: py, ix: 0, iy: 0, ox: 0, oy: 0 };
    setPen((cur) => ({ ...cur, points: [...pts, p], hover: null }));
    // a drag pulls out curve handles, as Premiere / Resolve do; RotoBezier works them out itself
    if (!roto) pullHandles(p, px, py);
  };

  const finishPen = (closed) => {
    const t0 = S().canvasTool;
    const opts = usePenOptions.getState();
    const raw = penRef.current?.points || [];
    const pts = opts.roto ? rotoPoints(raw, closed) : raw;
    if (!t0) return setPen(null);
    // the pen stays on for the next path (After Effects); a Basic clip mask has only one path
    const next = () => setPen({ points: [], hover: null });
    if (t0.mode === 'layerMask') {
      // an Advanced mode mask: points in the layer's own -0.5..0.5 box
      const target = layout.entries.find((x) => x.id === t0.clipId);
      const tclip = findClip(S().doc, t0.clipId);
      if (!target || !tclip) return S().notify('Move the playhead over the layer to draw its mask', 'error');
      if (pts.length < 3) return S().notify('A mask needs at least 3 points', 'error');
      const sp = pathSpace('layer', target, tclip);
      const points = pts.map((p) => {
        const [x, y] = sp.fromCanvas(p.x, p.y);
        const [ix, iy] = sp.fromCanvas(p.x + p.ix, p.y + p.iy);
        const [ox, oy] = sp.fromCanvas(p.x + p.ox, p.y + p.oy);
        return { x, y, ix: ix - x, iy: iy - y, ox: ox - x, oy: oy - y };
      });
      const maskId = S().commit((d) => {
        const id = addMask(d, tclip.id, points);
        const m = id && findClip(d, tclip.id)?.masks?.find((x) => x.id === id);
        if (m) Object.assign(m, { mode: opts.maskMode || 'add', feather: opts.feather || 0, inverted: !!opts.inverted });
        return id;
      });
      if (maskId) S().setActiveMask({ clipId: tclip.id, maskId });
      return next();
    }
    if (t0.mode === 'mask') {
      setPen(null);
      S().setCanvasTool(null);
      const target = layout.entries.find((x) => x.id === t0.clipId);
      const tclip = findClip(S().doc, t0.clipId);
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
        const c = findClip(d, tclip.id);
        c.mask = { ...DEFAULT_MASK, ...c.mask, type: 'path', points };
      });
      return;
    }
    // a new custom shape: its box is the path's bounds; points are stored relative to it
    if (pts.length < 2) return next();
    const W = layout.w, H = layout.h, unit = H / 1080;
    const xs = pts.flatMap((p) => [p.x, p.x + p.ix, p.x + p.ox]);
    const ys = pts.flatMap((p) => [p.y, p.y + p.iy, p.y + p.oy]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const bw = Math.max(4, maxX - minX), bh = Math.max(4, maxY - minY);
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const isClosed = closed && pts.length > 2;
    const points = pts.map((p) => ({ x: (p.x - cx) / bw, y: (p.y - cy) / bh, ix: p.ix / bw, iy: p.iy / bh, ox: p.ox / bw, oy: p.oy / bh }));
    // the toolbar's Fill / Stroke; an open path is a line, so it needs a stroke to show
    const st = useShapeStyle.getState();
    const stroke = st.stroke || '#ffffff';
    const fill = isClosed ? st.fill || 'transparent' : 'transparent';
    const strokeWidth = isClosed ? st.strokeWidth || 0 : st.strokeWidth || 6;
    addClip('shape', {
      name: 'Custom shape',
      shape: { type: 'path', points, closed: isClosed, fill, stroke, strokeWidth, w: bw / unit, h: bh / unit, anim: 'none' },
      transform: { x: (cx - W / 2) / W, y: (cy - H / 2) / H, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false },
    });
    next();
  };

  // Esc leaves the puppet / paint tools
  useEffect(() => {
    if (!['puppet', 'paint', 'liquify', 'shapeDraw', 'pencil', 'rig', 'roto'].includes(tool?.type)) return undefined;
    const onKey = (e) => e.key === 'Escape' && S().setCanvasTool(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tool?.type, S]);

  // pen keys: Enter finishes, Shift+Enter leaves a shape open, Backspace removes the last point,
  // Esc drops the path being drawn (a second Esc leaves the pen). With no path started the keys
  // do what they always do (Delete removes the layer, and so on).
  const finishRef = useRef(finishPen);
  finishRef.current = finishPen;
  useEffect(() => {
    if (tool?.type !== 'pen') {
      setPen(null);
      return undefined;
    }
    setPen({ points: [], hover: null });
    const onKey = (e) => {
      const keys = ['Enter', 'Escape', 'Backspace', 'Delete'];
      if (!keys.includes(e.key)) return;
      const t = e.target;
      if (t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA' || t?.isContentEditable) return;
      const drawing = penRef.current?.points?.length > 0;
      if (!drawing && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        if (drawing) setPen((cur) => cur && { ...cur, points: [] });
        else {
          setPen(null);
          S().setCanvasTool(null);
        }
      } else if (e.key === 'Enter') finishRef.current(!(e.shiftKey && S().canvasTool?.mode !== 'mask'));
      else setPen((cur) => cur && { ...cur, points: cur.points.slice(0, -1) });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // the path carries over when Shape | Mask switches; a new tool starts a new one
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool?.type]);

  // ---- editing an existing path: drag points and handles ----
  const editing = (() => {
    if (!primary || !clip || tool) return null;
    // the mask picked in the Advanced layer timeline
    const am = activeMask?.clipId === clip.id && clip.masks?.find((m) => m.id === activeMask.maskId);
    if (am) {
      const pts = valueAt(clip, `mask.${am.id}.path`, localTime(clip));
      if (pts?.length) return { kind: 'layerMask', points: pts, closed: true, maskId: am.id };
    }
    if (clip.kind === 'shape' && clip.keyframes?.['shape.path']?.length) {
      // an animated outline (morph): the points as they are at the playhead
      const list = valueAt(clip, 'shape.path', localTime(clip));
      return list?.length === 1 ? { kind: 'shape', points: list[0].points, closed: list[0].closed !== false, animated: true } : null;
    }
    if (clip.kind === 'shape' && clip.shape?.items) {
      // the path picked in the contents list
      const item = activeItem?.clipId === clip.id && findItem(clip.shape, activeItem.itemId)?.item;
      if (item?.type !== 'path') return null;
      const lt = localTime(clip), key = `item.${item.id}.path`;
      const list = valueAt(clip, key, lt);
      const at = list?.length === 1 && itemSpace({ ...clip.shape, w: valueAt(clip, 'shape.w', lt), h: valueAt(clip, 'shape.h', lt), items: itemsAt(clip.shape.items, movedItems(clip).filter((k) => !k.endsWith('.path')), (k) => valueAt(clip, k, lt)) }, item.id);
      return at ? { kind: 'shape', points: list[0].points, closed: list[0].closed !== false, key, itemSpace: at, animated: !!clip.keyframes?.[key]?.length } : null;
    }
    if (clip.kind === 'shape' && clip.shape?.type === 'path' && clip.shape.points?.length) return { kind: 'shape', points: clip.shape.points, closed: clip.shape.closed !== false };
    if (clip.mask?.type === 'path' && clip.mask.points?.length) return { kind: 'mask', points: clip.mask.points, closed: true };
    return null;
  })();
  const space = (() => {
    const box = editing && pathSpace(editing.kind === 'layerMask' ? 'layer' : editing.kind, primary, clip);
    const it = editing?.itemSpace;
    return it ? { ...box, toCanvas: (x, y) => box.toCanvas(...it.to(x, y)), fromCanvas: (x, y) => it.from(...box.fromCanvas(x, y)) } : box;
  })();
  const writePoints = (d, fn) => {
    const c = findClip(d, clip.id);
    if (editing.kind === 'layerMask' || editing.animated) {
      // an animated path: edit (or add) the keyframe at the playhead, as After Effects does
      const m = editing.animated ? null : c.masks?.find((x) => x.id === editing.maskId);
      if (!m && !editing.animated) return;
      const key = m ? `mask.${m.id}.path` : editing.key || 'shape.path';
      const frames = c.keyframes?.[key];
      if (!frames?.length) return m && fn(m.points);
      const lt = Math.max(0, Math.min(c.duration, localTime(c)));
      let f = frames.find((x) => Math.abs(x.t - lt) < 1 / 120);
      if (!f) {
        f = { t: lt, v: structuredClone(valueAt(c, key, lt)), ease: 'linear' };
        frames.push(f);
        frames.sort((a, b) => a.t - b.t);
      }
      return fn(m ? f.v : f.v[0].points);
    }
    if (editing.key) {
      // a rectangle or ellipse becomes a path of its own the first time a point is moved
      const item = findItem(c.shape, editing.key.split('.')[1])?.item;
      if (item && item.shape.type !== 'contours') setBaseValue(c, editing.key, valueAt(c, editing.key, 0));
      return item && fn(item.shape.contours[0].points);
    }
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
  // the soft edge of a mask, point by point: a dot on the end of each point's feather
  const softEdge = editing?.kind === 'layerMask' && activeMask?.soft && primary ? (() => {
    const w = primary.x1 - primary.x0 || 1, h = primary.y1 - primary.y0 || 1, unit = layout.h / 1080, rest = 18 / k;
    return editing.points.map((p, i) => {
      const [nx, ny] = outwards(editing.points, i, w, h);
      const far = (p.f || 0) * unit * Math.abs(primary.sx) || 0;
      // without a feather the dot waits a little way out
      const d = (Math.abs(far) < 2 ? rest : far) / Math.abs(primary.sx || 1);
      return { i, nx, ny, w, h, unit, at: space.toCanvas(p.x + (nx * d) / w, p.y + (ny * d) / h), from: space.toCanvas(p.x, p.y), set: !!p.f, start: d };
    });
  })() : null;
  const dragSoft = (e, dot) => {
    if (e.button === 2) return;
    const [sx, sy] = space.fromCanvas(...toCanvas(e));
    const was = editing.points[dot.i].f || 0;
    drag(e, (ev) => {
      const [x, y] = space.fromCanvas(...toCanvas(ev));
      const out = ((x - sx) * dot.w * dot.nx + (y - sy) * dot.h * dot.ny) / dot.unit;
      const f = Math.round(Math.max(-1000, Math.min(1000, was + out)));
      S().mutate((d) => writePoints(d, (list) => {
        // Shift: every point the same
        for (const p of ev.shiftKey ? list : [list[dot.i]]) {
          if (Math.abs(f) > 1) p.f = f;
          else delete p.f;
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
  // the bones of the rigged limb the selected layer is part of: shoulder, elbow, controller
  const limb = (() => {
    const low = clip && limbOf(doc, clip.id);
    const at = (id) => layout.entries.find((x) => x.id === id);
    const pts = low && [at(low.parentId), at(low.id), at(low.ik.target)];
    return pts?.every((x) => x && !x.quad) ? pts.map((x) => [x.cx, x.cy]) : null;
  })();
  // drawing with the pencil: no box around the layer, only the lines
  const sel = tool?.type === 'pencil' || alone ? [] : selected.filter((e) => !e.whole).map((e) => ({ e, pts: corners(e).map(css) }));
  // what a pen click does where the pointer is, for its cursor
  const penCursorKind = (() => {
    if (tool?.type !== 'pen' || !pen) return 'pen';
    const pts = pen.points;
    if (!pts.length) return 'pen';
    const at = pen.hover ? pts.findIndex((p) => Math.hypot(pen.hover[0] - p.x, pen.hover[1] - p.y) * k < 8) : -1;
    if (at >= 0 && pen.mods & 1) return 'remove';
    if (at >= 0 && pen.mods & 2 && !penRoto) return 'convert';
    if (at === 0 && pts.length >= 3) return 'close';
    return 'add';
  })();
  const isMedia = clip && ['video', 'image', 'gif', 'compound', 'lottie'].includes(clip.kind);

  return (
    <div
      ref={ref}
      className="absolute inset-0"
      style={{ cursor: tool?.type === 'pen' ? penCursor(penCursorKind) : tool?.type === 'pencil' ? PENCIL_CURSOR : tool ? 'crosshair' : altDown && selection.length ? 'copy' : 'default', touchAction: 'none' }}
      onPointerDown={onBackgroundDown}
      onDoubleClick={onOverlayDoubleClick}
      onPointerMove={tool?.type === 'pen' ? (e) => {
        const h = toCanvas(e);
        const mods = (e.ctrlKey || e.metaKey ? 1 : 0) | (e.altKey ? 2 : 0);
        setPen((cur) => cur && { ...cur, hover: h, mods });
      } : undefined}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        // Alt + media from the Media panel onto a layer: replace that layer's media (After Effects)
        const mediaId = e.altKey && e.dataTransfer.getData(MEDIA_MIME);
        if (!mediaId) return;
        e.preventDefault();
        e.stopPropagation();
        const [px, py] = toCanvas(e);
        const target = [...pickable].reverse().find((x) => x.id !== CAPTIONS_ID && hit(x, px, py) && findClip(S().doc, x.id));
        edit.replaceMedia(mediaId, target?.id);
      }}
    >
      <svg className="absolute inset-0 w-full h-full pointer-events-none overflow-visible">
        {sel.map(({ e, pts }) => (
          <polygon key={e.id} points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke={cropMode && isMedia ? '#ffd60a' : 'var(--accent)'} strokeWidth="1.5" />
        ))}
        {sel.length > 1 && (() => {
          // one dashed box round a multi-selection: it moves as one
          const pts = sel.flatMap((x) => x.pts);
          const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
          const x0 = Math.min(...xs), y0 = Math.min(...ys);
          return <rect x={x0 - 4} y={y0 - 4} width={Math.max(...xs) - x0 + 8} height={Math.max(...ys) - y0 + 8} fill="none" stroke="var(--accent)" strokeWidth="1" strokeDasharray="5 4" opacity="0.8" />;
        })()}
        {marq && <rect x={marq.x0 * k} y={marq.y0 * k} width={(marq.x1 - marq.x0) * k} height={(marq.y1 - marq.y0) * k} fill="var(--accent-soft)" stroke="var(--accent)" strokeWidth="1" />}
        {rotoLine && <polyline points={(rotoLine.line.length > 1 ? rotoLine.line : [rotoLine.line[0], rotoLine.line[0]]).map((p) => `${p[0] * k},${p[1] * k}`).join(' ')} fill="none" stroke={rotoLine.sub ? '#ff453a' : '#30d158'} strokeOpacity="0.6" strokeWidth={rotoLine.wide * k} strokeLinecap="round" strokeLinejoin="round" />}
        {draft && <rect x={Math.min(draft.a[0], draft.b[0]) * k} y={Math.min(draft.a[1], draft.b[1]) * k} width={Math.abs(draft.b[0] - draft.a[0]) * k} height={Math.abs(draft.b[1] - draft.a[1]) * k} fill="var(--accent-soft)" stroke="var(--accent)" strokeDasharray="4 3" />}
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
        {tool?.type === 'puppet' && pinsNow().map((p) => (
          <g key={p.i}>
            {p.type !== 'position' && <circle cx={p.canvas[0] * k} cy={p.canvas[1] * k} r={Math.max(4, p.ext * (layout.entries.find((x) => x.id === tool.clipId)?.x1 - layout.entries.find((x) => x.id === tool.clipId)?.x0 || 0) * Math.abs(layout.entries.find((x) => x.id === tool.clipId)?.sx || 1) * k)} className={`st-pin-extent ${p.type}`} />}
            <circle cx={p.canvas[0] * k} cy={p.canvas[1] * k} r="6" className={`st-pin ${p.type}`} />
          </g>
        ))}
        {(() => {
          const tp = !tool && trackPointsShown();
          if (!tp) return null;
          const picked = new Set(trackPick?.clipId === tp.clipId ? trackPick.ids : []);
          return tp.pts.map((p) => <circle key={p.i} cx={p.x * k} cy={p.y * k} r={picked.has(p.i) ? 5 : 3} className={picked.has(p.i) ? 'st-tp on' : 'st-tp'} />);
        })()}
        {stroke && (
          <polyline points={stroke.pts.map(([x, y]) => `${x * k},${y * k}`).join(' ')} fill="none" stroke={stroke.tool === 'eraser' ? 'rgba(255,255,255,0.5)' : stroke.tool === 'clone' ? 'rgba(100,210,255,0.6)' : stroke.color || '#fff'} strokeWidth={Math.max(1, stroke.size * k)} strokeLinecap="round" strokeLinejoin="round" opacity={stroke.tool === 'pencil' ? 1 : 0.8} />
        )}
        {tool?.type === 'rig' && (
          <g className="st-rig">
            {tool.joints.length > 1 && <polyline points={tool.joints.map(([x, y]) => `${x * k},${y * k}`).join(' ')} />}
            {tool.joints.map(([x, y], i) => <circle key={i} cx={x * k} cy={y * k} r="6" />)}
          </g>
        )}
        {!tool && limb && (
          <g className="st-rig">
            <polyline points={limb.map(([x, y]) => `${x * k},${y * k}`).join(' ')} />
            {limb.map(([x, y], i) => <circle key={i} cx={x * k} cy={y * k} r={i === 2 ? 6 : 4} />)}
          </g>
        )}
        {pen && (() => {
          const pts = (penRoto ? rotoPoints(pen.points, false) : pen.points).map((p) => ({ x: p.x * k, y: p.y * k, ix: p.ix * k, iy: p.iy * k, ox: p.ox * k, oy: p.oy * k }));
          const last = pts[pts.length - 1];
          const nearFirst = pen.hover && pts.length >= 3 && Math.hypot(pen.hover[0] - pen.points[0].x, pen.hover[1] - pen.points[0].y) * k < 9;
          return (
            <g>
              {pts.length > 0 && <path d={pathD(pts, false)} fill={/mask/i.test(tool?.mode || '') ? 'rgba(100,210,255,0.12)' : 'rgba(255,154,60,0.15)'} stroke={/mask/i.test(tool?.mode || '') ? '#64d2ff' : '#ff9a3c'} strokeWidth="1.5" />}
              {last && pen.hover && <line x1={last.x} y1={last.y} x2={pen.hover[0] * k} y2={pen.hover[1] * k} stroke="rgba(255,255,255,0.55)" strokeDasharray="4 4" />}
              {pts.map((p, i) => (
                <g key={i}>
                  {!penRoto && (p.ox || p.oy) && (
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
      {clip && !tool && !cropMode && <WarpHandles clip={clip} layout={layout} k={k} toCanvas={toCanvas} drag={drag} />}
      {clip && !tool && !cropMode && !alone && motionPaths && <MotionPath clip={clip} layout={layout} k={k} toCanvas={toCanvas} drag={drag} />}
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
      {softEdge && (
        <svg className="absolute inset-0 w-full h-full overflow-visible pointer-events-none">
          {softEdge.map((d) => {
            const [a, b] = [css(d.from), css(d.at)];
            return <line key={d.i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#64d2ff" strokeWidth="1" strokeDasharray="3 3" />;
          })}
        </svg>
      )}
      {softEdge?.map((d) => {
        const p = css(d.at);
        return <div key={d.i} className="st-soft-pt" data-set={d.set || undefined} style={{ left: p[0] - 5, top: p[1] - 5 }} title="Drag away from the outline to soften the edge here, inwards to soften it inside · Shift: every point · double-click: hard edge"
          onPointerDown={(e) => dragSoft(e, d)} onDoubleClick={() => S().commit((doc2) => writePoints(doc2, (list) => { delete list[d.i].f; }))} />;
      })}
      {primary && clip && !tool && !alone && primary.three && (() => {
        const o = css(primary.three.origin);
        const AX = [['x', '#ff453a'], ['y', '#30d158'], ['z', '#0a84ff']];
        return (
          <svg className="absolute inset-0 w-full h-full overflow-visible" style={{ pointerEvents: 'none' }}>
            {AX.map(([a, color]) => {
              const p = primary.three.axes[a];
              if (!p || p[2] >= 1) return null;
              const q = css(p);
              return (
                <g key={a} style={{ pointerEvents: 'auto', cursor: 'move' }} onPointerDown={(e) => startAxis(e, primary, a)}>
                  <line x1={o[0]} y1={o[1]} x2={q[0]} y2={q[1]} stroke={color} strokeWidth="3" />
                  <line x1={o[0]} y1={o[1]} x2={q[0]} y2={q[1]} stroke="transparent" strokeWidth="14" />
                  <circle cx={q[0]} cy={q[1]} r="6" fill={color} />
                  <text x={q[0] + 8} y={q[1] - 6} fill={color} fontSize="11" fontWeight="700">{a.toUpperCase()}</text>
                </g>
              );
            })}
            <circle cx={o[0]} cy={o[1]} r="4" fill="#fff" stroke="#000" />
          </svg>
        );
      })()}
      {primary && clip && !tool && !alone && !primary.three && !primary.whole && (() => {
        const pts = corners(primary).map(css);
        const top = [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2];
        // outward from the middle of the box, not from the anchor (which may sit on this very edge)
        const c = [(pts[0][0] + pts[2][0]) / 2, (pts[0][1] + pts[2][1]) / 2];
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
              : pts.map((p, i) => <Handle key={i} p={p} onPointerDown={startScale} title={clip.scaleLink === false ? 'Scale width and height (Shift: keep the proportions)' : 'Scale'} cursor="nwse-resize" />)}
            {!cropMode && !(clip.kind === 'text' && clip.text?.box) && Object.entries(mids).map(([edge, p]) => {
              const horiz = edge === 'l' || edge === 'r';
              // too small on screen for a handle between the corners
              const side = horiz ? [pts[0], pts[3]] : [pts[0], pts[1]];
              if (Math.hypot(side[0][0] - side[1][0], side[0][1] - side[1][1]) < 30) return null;
              return <Handle key={`side-${edge}`} p={p} shape="side" angle={Math.atan2(side[1][1] - side[0][1], side[1][0] - side[0][0])} onPointerDown={(e) => startScale(e, horiz ? 'x' : 'y')} title={horiz ? 'Stretch the width (Scale X)' : 'Stretch the height (Scale Y)'} cursor={horiz ? 'ew-resize' : 'ns-resize'} />;
            })}
            {!cropMode && clip.kind === 'text' && clip.text?.box &&
              Object.entries(mids)
                .filter(([edge]) => clip.text.boxFit !== 'height' || edge === 'l' || edge === 'r')
                .map(([edge, p]) => (
                  <Handle key={`box-${edge}`} p={p} shape="bar" onPointerDown={(e) => startBoxResize(e, edge)} title={edge === 'l' || edge === 'r' ? 'Box width' : 'Box height'} cursor={edge === 'l' || edge === 'r' ? 'ew-resize' : 'ns-resize'} />
                ))}
            {!cropMode && <Handle p={rot} round onPointerDown={startRotate} title="Rotate (Shift = 15° steps)" cursor="grab" />}
            {!cropMode && !textEdit && hasAnchor(clip) && (
              <AnchorMark p={[primary.cx * k, primary.cy * k]} active={!!anchorTool && !clip.locked} onPointerDown={startAnchor} />
            )}
          </>
        );
      })()}
      {primary && clip && !tool && !cropMode && !primary.three && !textEdit && selection.length === 1 && (
        <GradientHandles entry={primary} clip={clip} css={css} toCanvas={toCanvas} drag={drag} />
      )}
      {textEdit && (() => {
        const entry = layout.entries.find((x) => x.id === textEdit);
        const tclip = findClip(doc, textEdit);
        if (!entry || tclip?.kind !== 'text') return null;
        return <TextEditBox key={textEdit} entry={entry} clip={tclip} k={k} unit={layout.h / 1080} onDone={() => setTextEdit(null)} />;
      })()}
    </div>
  );
}

/** Which gradient of a clip the viewer edits on canvas: [path, paint], or null. */
function gradientOf(clip) {
  const pick = (obj, keys) => {
    for (const key of keys) if (isGradient(obj?.[key])) return [key, obj[key]];
    return null;
  };
  if (clip.kind === 'shape') {
    const r = pick(clip.shape, ['fill', 'stroke']);
    return r && [`shape.${r[0]}`, r[1]];
  }
  if (clip.kind === 'text') {
    const keys = ['color', ...(clip.text?.background ? ['bgColor'] : []), ...(clip.text?.strokeWidth > 0 ? ['strokeColor'] : [])];
    const r = pick(clip.text, keys);
    return r && [`text.${r[0]}`, r[1]];
  }
  if (clip.kind === 'color' && isGradient(clip.fill)) return ['fill', clip.fill];
  return null;
}

/**
 * The gradient annotator: drag the ends of a linear gradient to turn it, the centre of a
 * radial / angular / diamond one to move it, and the angular one's spoke to turn it.
 * Shift snaps angles to 15°. Positions are in the layer's box, so they follow move / scale / rotate.
 */
function GradientHandles({ entry: e, clip, css, toCanvas, drag }) {
  const g = gradientOf(clip);
  if (!g) return null;
  const [path, paint] = g;
  const w = e.x1 - e.x0 || 1, h = e.y1 - e.y0 || 1, mx = (e.x0 + e.x1) / 2, my = (e.y0 + e.y1) / 2;
  // box units (0..1) <-> canvas pixels
  const toC = (u, v) => toFrame(e, mx + (u - 0.5) * w, my + (v - 0.5) * h);
  const fromC = (px, py) => {
    const [lx, ly] = toLocal(e, px, py);
    return [(lx - mx) / w + 0.5, (ly - my) / h + 0.5];
  };
  const write = (fn) => S().mutate((d) => {
    const c = findClip(d, clip.id);
    if (!c) return;
    const [obj, key] = path.includes('.') ? [c[path.split('.')[0]], path.split('.')[1]] : [c, path];
    if (obj && isGradient(obj[key])) obj[key] = fn({ ...obj[key] });
  });
  // the angle (CSS convention: 90° = left to right) of the line from the centre to a pointer
  const angleTo = (ev, [cu, cv]) => {
    const [u, v] = fromC(...toCanvas(ev));
    let a = (Math.atan2((v - cv) * h, (u - cu) * w) * 180) / Math.PI + 90;
    if (ev.shiftKey) a = Math.round(a / 15) * 15;
    return Math.round(((a % 360) + 360) % 360);
  };
  const center = paint.center || [0.5, 0.5];
  const type = paint.type || 'linear';
  const stops = [...paint.stops].sort((a, b) => a.pos - b.pos);
  let line, ends;
  if (type === 'linear') {
    const a = (((paint.angle ?? 90) - 90) * Math.PI) / 180;
    const dx = Math.cos(a), dy = Math.sin(a);
    const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
    const A = [0.5 - (dx * half) / w, 0.5 - (dy * half) / h], B = [0.5 + (dx * half) / w, 0.5 + (dy * half) / h];
    line = [A, B];
    // the grips sit a little inside the ends, clear of the box's own handles
    const along = (t) => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t];
    ends = [
      { at: along(0.12), title: 'Gradient start · drag to turn (Shift: 15°)', onDown: (ev) => drag(ev, (m) => write((p) => ({ ...p, angle: (angleTo(m, [0.5, 0.5]) + 180) % 360 }))) },
      { at: along(0.88), title: 'Gradient end · drag to turn (Shift: 15°)', onDown: (ev) => drag(ev, (m) => write((p) => ({ ...p, angle: angleTo(m, [0.5, 0.5]) }))) },
    ];
  } else {
    const r = 0.35;
    const a = (((paint.angle || 0) - 90) * Math.PI) / 180;
    const spoke = [center[0] + (Math.cos(a) * r * Math.min(w, h)) / w, center[1] + (Math.sin(a) * r * Math.min(w, h)) / h];
    line = type === 'angular' ? [center, spoke] : null;
    ends = [
      { at: center, round: true, title: 'Gradient centre · drag to move', onDown: (ev) => drag(ev, (m) => {
        const [u, v] = fromC(...toCanvas(m));
        write((p) => ({ ...p, center: [Math.round(u * 1000) / 1000, Math.round(v * 1000) / 1000] }));
      }) },
      ...(type === 'angular' ? [{ at: spoke, title: 'Gradient start angle · drag to turn (Shift: 15°)', onDown: (ev) => drag(ev, (m) => write((p) => ({ ...p, angle: angleTo(m, center) }))) }] : []),
    ];
  }
  const P = (uv) => css(toC(uv[0], uv[1]));
  return (
    <>
      <svg className="absolute inset-0 w-full h-full overflow-visible" style={{ pointerEvents: 'none' }} aria-hidden>
        {line && (() => {
          const [a, b] = [P(line[0]), P(line[1])];
          return (
            <>
              <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#000" strokeOpacity="0.6" strokeWidth="3" />
              <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#fff" strokeWidth="1.2" strokeDasharray="5 4" />
              {type === 'linear' && stops.map((st, i) => {
                const q = [a[0] + (b[0] - a[0]) * st.pos, a[1] + (b[1] - a[1]) * st.pos];
                return <circle key={i} cx={q[0]} cy={q[1]} r="4" fill={st.color} stroke="#fff" strokeWidth="1.5" />;
              })}
            </>
          );
        })()}
      </svg>
      {ends.map((x, i) => {
        const p = P(x.at);
        return (
          <div key={i} className="st-grad-handle" data-round={x.round || undefined} title={x.title} onPointerDown={x.onDown}
            style={{ left: p[0] - 6, top: p[1] - 6 }} />
        );
      })}
    </>
  );
}

function MaskOutline({ e, clip, k }) {
  const m = clip.mask;
  const c = clip.crop || { l: 0, t: 0, r: 0, b: 0 };
  // uv -> local -> canvas
  const toCss = (u, v) => {
    const lx = e.x0 + ((u - c.l) / (1 - c.l - c.r)) * (e.x1 - e.x0);
    const ly = e.y0 + ((v - c.t) / (1 - c.t - c.b)) * (e.y1 - e.y0);
    return toFrame(e, lx, ly).map((v) => v * k);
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

/**
 * Typing into a text layer on the canvas: a text box over the layer, in its font, size, colour
 * and alignment, turned with it. Each keystroke updates the layer (one undo step for the whole
 * edit). Esc, Ctrl+Enter or clicking elsewhere finishes; Enter makes a new line.
 */
/**
 * Typing into a text layer on the canvas: a contenteditable box with one <div> per line, so the
 * paragraph spacing, first-line indent and list markers (text.list) show while typing, laid out
 * from the same numbers the renderer uses.
 */
function TextEditBox({ entry, clip, k, unit, onDone }) {
  const ref = useRef(null);
  // phones: the text toolbar above the keyboard; using it (or its sheets) keeps the edit open
  const [phone] = useState(isPhone);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useBack(true, onDone);
  useEffect(() => {
    if (!phone) return;
    // the focus may have gone to a sheet (a font row, a slider): a tap anywhere else ends the edit
    const down = (e) => {
      if (document.activeElement === ref.current || ref.current?.contains(e.target) || e.target.closest?.(TEXT_TOOLS_KEEP)) return;
      doneRef.current();
    };
    window.addEventListener('pointerdown', down, true);
    return () => window.removeEventListener('pointerdown', down, true);
  }, [phone]);
  const onBlur = () => {
    if (!phone) return onDone();
    setTimeout(() => {
      const a = document.activeElement;
      if (!ref.current || a === ref.current || a?.closest?.(TEXT_TOOLS_KEEP) || document.querySelector(TEXT_TOOLS_OPEN)) return;
      doneRef.current();
    }, 0);
  };
  const S = useStudio.getState;
  // animated Source Text: typing changes the keyframe at the playhead (or adds one there)
  const lt = localTime(clip);
  const s = { ...clip.text, content: wordsAt(clip, lt) };
  const scale = Math.abs(entry.sx ?? 1) || 1;
  const f = unit * scale * k; // design units -> px in this box
  const px = Math.max(6, s.size * f);
  // the same nudge the canvas gives all-caps text, so the words don't jump when typing ends
  measureCtx ||= document.createElement('canvas').getContext('2d');
  measureCtx.font = fontString(s, px);
  const capDy = capShift(measureCtx, s, s.uppercase ? s.content.toUpperCase() : s.content);
  const w = Math.max(40, Math.abs(entry.x1 - entry.x0) * scale * k);
  const h = Math.max(px * (s.lineHeight || 1.15), Math.abs(entry.y1 - entry.y0) * Math.abs(entry.sy ?? 1) * k);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    writeLines(el, s.content);
    try { document.execCommand('defaultParagraphSeparator', false, 'div'); } catch { /* old browsers */ }
    el.focus();
    getSelection()?.selectAllChildren(el);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const setContent = (v) => S().commit((d) => {
    const c = findClip(d, clip.id);
    if (c?.text) ops.setWords(c, v, lt);
  }, `${clip.id}:content`);
  const onInput = () => {
    const el = ref.current;
    if (!el) return;
    markEmpty(el);
    setContent(readLines(el));
  };
  return (
    <>
    {phone && <TextTools clip={clip} onDone={onDone} />}
    <div
      ref={ref}
      className="st-text-edit"
      role="textbox"
      aria-multiline="true"
      aria-label="Edit text"
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      data-list={listOn(s) || undefined}
      data-hang={(listOn(s) && s.list.hanging !== false && alignSide(s.align) === 'left') || undefined}
      onInput={onInput}
      onPaste={(e) => {
        // plain text only (no fonts, colours or pictures from the clipboard)
        e.preventDefault();
        document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={onBlur}
      onKeyDown={(e) => {
        e.stopPropagation();
        const mod = e.ctrlKey || e.metaKey;
        if (e.key === 'Escape' || (e.key === 'Enter' && mod)) {
          e.preventDefault();
          onDone();
        } else if (mod && ['KeyB', 'KeyI', 'KeyU'].includes(e.code)) e.preventDefault(); // no rich text
      }}
      style={{
        left: entry.cx * k, top: entry.cy * k, width: w + px * 0.6, minHeight: h + px * 0.3,
        transform: `translate(-50%, -50%) rotate(${entry.rot || 0}rad) translateY(${capDy}px)`,
        font: fontString(s, px), lineHeight: s.lineHeight || 1.15, letterSpacing: `${hasDevanagari(s.content) ? 0 : (s.letterSpacing || 0) * f}px`, wordSpacing: `${(s.wordSpacing || 0) * f}px`,
        textAlign: alignSide(s.align), textTransform: s.uppercase ? 'uppercase' : 'none', color: paintColor(s.color, '#ffffff'),
        ...editLayoutVars(s, f, px),
      }}
    />
    </>
  );
}

let measureCtx = null;
/** CSS variables for the editor's paragraph spacing, indent and list markers (shell.css). */
function editLayoutVars(s, f, px) {
  const vars = { '--ps': `${Math.max(0, s.paraSpacing || 0) * f}px`, '--ind': `${listOn(s) ? 0 : Math.max(0, s.indent || 0) * f}px` };
  if (!listOn(s)) return vars;
  const list = { ...DEFAULT_LIST, ...s.list };
  const ms = px * Math.max(0.2, list.size ?? 1);
  const markers = listMarkers(list, (s.uppercase ? s.content.toUpperCase() : s.content).split('\n'));
  measureCtx ||= document.createElement('canvas').getContext('2d');
  measureCtx.font = fontString(s, ms);
  const mw = Math.max(0, ...markers.map((m) => markerWidth(measureCtx, m, ms)));
  const off = Math.max(0, list.indent || 0) * f;
  const color = paintColor(list.color || s.color, '#ffffff');
  const fmt = { '1.': 'counter(item) "."', '1)': 'counter(item) ")"', 'a.': 'counter(item, lower-alpha) "."', 'A.': 'counter(item, upper-alpha) "."', 'i.': 'counter(item, lower-roman) "."', 'I.': 'counter(item, upper-roman) "."' };
  let mk = '""', img = 'none';
  if (list.type === 'bullet') mk = JSON.stringify(list.marker || '•');
  else if (list.type === 'number') mk = fmt[list.format] || fmt['1.'];
  else if (list.type === 'icon') {
    const ic = LIST_ICONS[list.icon] || LIST_ICONS.check;
    const paint = ic.fill ? `fill="${color}" fill-rule="evenodd"` : `fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"`;
    img = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${ic.d}" ${paint}/></svg>`)}")`;
  } else if (list.type === 'image') {
    const m = useStudio.getState().doc?.media.find((x) => x.id === list.mediaId);
    img = m?.thumb ? `url("${m.thumb}")` : 'none';
    if (!m?.thumb) mk = '"•"';
  }
  return {
    ...vars,
    '--room': `${off + mw + Math.max(0, list.gap ?? 16) * f}px`, '--moff': `${off}px`, '--msize': `${ms}px`, '--mbox': `${ms * 0.72}px`,
    '--lhpx': `${px * (s.lineHeight || 1.15)}px`, '--mcolor': color, '--mk': mk, '--mimg': img,
    counterReset: `item ${Math.max(0, Math.round(list.start ?? 1) - 1)}`,
  };
}

/**
 * Where the selected layer turns and scales from. It only shows the spot until the Anchor Point
 * window is open: the anchor is usually in the middle, right where people grab a layer to move it.
 */
function AnchorMark({ p, active, onPointerDown }) {
  return (
    <div className="st-anchor-mark" data-active={active || undefined} style={{ left: p[0], top: p[1] }}
      title={active ? 'Anchor point · drag to move (Ctrl: no snapping) · double-click: centre' : undefined}
      onPointerDown={active ? onPointerDown : undefined}
      onDoubleClick={active ? (e) => { e.stopPropagation(); anchorToSpot(0.5, 0.5); } : undefined}>
      <svg width="22" height="22" viewBox="-11 -11 22 22" aria-hidden>
        {['#000', 'currentColor'].map((c, i) => (
          <g key={c} fill="none" stroke={c} strokeWidth={i ? 1.5 : 3.5} strokeOpacity={i ? 1 : 0.55}>
            <circle r="5" /><path d="M-9 0H-3M3 0H9M0 -9V-3M0 3V9" />
          </g>
        ))}
      </svg>
    </div>
  );
}

function Handle({ p, onPointerDown, title, round, shape, angle, cursor = 'pointer' }) {
  // side: a short bar that lies along its edge
  const size = shape === 'bar' ? [16, 6] : shape === 'side' ? [14, 6] : [10, 10];
  return (
    <div
      title={title}
      onPointerDown={onPointerDown}
      className="absolute z-10"
      style={{
        left: p[0] - size[0] / 2, top: p[1] - size[1] / 2, width: size[0], height: size[1],
        background: shape === 'bar' ? '#ffd60a' : '#fff', border: '1.5px solid var(--accent)', borderRadius: round ? '50%' : shape === 'side' ? 3 : 2, cursor,
        transform: angle ? `rotate(${angle}rad)` : undefined,
      }}
    />
  );
}

const VIEWER_ZOOMS = [0.25, 0.5, 0.75, 1, 1.5, 2, 4];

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
  if (parts.length === 3) return partsToTime({ m: parts[0], s: parts[1], f: parts[2] }, fps);
  if (parts.length === 4) return partsToTime({ h: parts[0], m: parts[1], s: parts[2], f: parts[3] }, fps);
  return null;
}

/** Current time: click to type a time and jump there. */
function Timecode() {
  const time = useShownTime();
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
    <div className="st-tc" title={`Click to go to a time. Frame ${frameAt(time, fps)} of ${frameAt(total, fps)} · ${fpsLabel(fps)} fps`}>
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

/** Optimized (proxy) playback settings: [value, label, what it does]. */
const PROXY_MODES = [['auto', 'Auto', 'light copies of big videos'], [true, 'On', 'light copies of every video'], [false, 'Off', 'the original files']];

function Transport({ fitScale }) {
  const basicMode = useStudio((s) => s.prefs.editorMode !== 'advanced');
  const dockActive = useStudio((s) => s.dockActive);
  const workArea = useStudio((s) => s.doc.workArea);
  const t = useT();
  const playing = useStudio((s) => s.playing);
  const prefs = useStudio((s) => s.prefs);
  const cropMode = useStudio((s) => s.cropMode);
  const S = useStudio.getState;
  const zoom = prefs.viewerZoom;
  const zoomLabel = zoom === 'fit' ? `Fit ${Math.round((fitScale || 1) * 100)}%` : `${Math.round(zoom * 100)}%`;
  const qualityLabel = prefs.quality === THIRD ? '1/3' : { auto: 'Auto', 1: 'Full', 0.5: '1/2', 0.25: '1/4' }[prefs.quality] || 'Auto';
  const media = useStudio((s) => s.doc.media);
  const videos = media.filter((m) => m.type === 'video');
  const proxiesReady = videos.filter((m) => m.proxy === 'ready').length;
  const proxiesMaking = useStudio((s) => Object.keys(s.optimize).length > 0);
  const proxyState = `${proxiesReady}/${videos.length} ready${proxiesMaking ? ', making more' : ''}`;
  const proxyTitle = prefs.proxies === 'auto'
    ? `Optimized playback, auto: plays light copies of big videos (${proxyState}). The export always uses the originals.`
    : prefs.proxies
      ? `Optimized playback, on: plays light copies of your videos (${proxyState}). The export always uses the originals.`
      : 'Optimized playback, off: playing the original files. Light copies are smoother on slower devices.';
  const proxyItems = PROXY_MODES.map(([v, l, hint]) => ({ label: `${prefs.proxies === v ? '✓  ' : '    '}${l} · ${hint}`, onClick: () => setProxies(v) }));
  const proxyMenu = (e) => openMenu(e, proxyItems);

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
    { label: 'Playback resolution', disabled: true },
    ...[['auto', `Auto: adapts to this device${autoLabel}`], [1, 'Full: the real clip, sharpest'], [0.5, 'Half (1/2): smoother playback'], [THIRD, 'Third (1/3)'], [0.25, 'Quarter (1/4): fastest']].map(([v, l]) => ({
      label: `${current === v ? '✓  ' : '    '}${l}`, onClick: () => S().setPref('quality', v),
    })),
    '-',
    { label: 'Paused resolution', disabled: true },
    ...[[1, 'Full: original files, every screen pixel'], [0.5, 'Half (1/2): lighter on slow devices']].map(([v, l]) => ({
      label: `${(prefs.pausedQuality ?? 1) === v ? '✓  ' : '    '}${l}`, onClick: () => S().setPref('pausedQuality', v),
    })),
    { label: `${prefs.hqPlayback ? '✓  ' : '    '}High quality playback (no device caps)`, onClick: () => S().setPref('hqPlayback', !prefs.hqPlayback) },
    '-',
    { label: 'Frame rate while playing', disabled: true },
    ...[
      ['auto', perfProfile().mobile ? `Auto (${projectFps} fps on this phone)` : 'Auto: as smooth as the screen'],
      ['smooth', `Smooth: every screen refresh (${getPlayer()?.hz || 60} fps on this screen)`],
      [60, 'Up to 60 fps'],
      ['project', `Project rate (${projectFps} fps, lightest)`],
    ].map(([v, l]) => ({ label: `${(prefs.previewFps ?? 'auto') === v ? '✓  ' : '    '}${l}`, onClick: () => S().setPref('previewFps', v) })),
  ];
  const qualityMenu = (e) => openMenu(e, qualityItems);
  const social = useStudio((s) => activeGuide(s.doc));
  const toolsOn = useViewerTools(viewerToolsOn);
  const guidesOn = cropMode || toolsOn || !!social || prefs.safeArea || prefs.grid || prefs.transparencyGrid || (prefs.channel && prefs.channel !== 'rgb');
  const guideItems = [
    { label: `${cropMode ? '✓  ' : '    '}${t('Crop')} on canvas`, onClick: () => S().setCropMode(!cropMode) },
    { label: `${prefs.safeArea ? '✓  ' : '    '}${t('Safe area')}`, onClick: () => S().setPref('safeArea', !prefs.safeArea) },
    { label: `${social ? '✓  ' : '    '}Social media guide${social ? `: ${social.name}` : ''}`, items: socialGuideItems() },
    { label: `${prefs.grid ? '✓  ' : '    '}${t('Grid')}`, onClick: () => S().setPref('grid', !prefs.grid) },
    ...guideMenuItems(),
    prefs.editorMode === 'advanced' && { label: `${prefs.pixelInfo ? '✓  ' : '    '}Pixel info (position and colour under the pointer)`, onClick: () => S().setPref('pixelInfo', !prefs.pixelInfo) },
    '-',
    { label: `${prefs.transparencyGrid ? '✓  ' : '    '}Transparency grid`, onClick: () => S().setPref('transparencyGrid', !prefs.transparencyGrid) },
    { label: `Channel: ${{ rgb: 'RGB', r: 'Red', g: 'Green', b: 'Blue', alpha: 'Alpha' }[prefs.channel || 'rgb']}`, items: [['rgb', 'RGB'], ['r', 'Red'], ['g', 'Green'], ['b', 'Blue'], ['alpha', 'Alpha']].map(([v, l]) => ({ label: `${(prefs.channel || 'rgb') === v ? '✓  ' : '    '}${l}`, onClick: () => S().setPref('channel', v) })) },
  ];
  // (made when the menu opens: the snapshots in it change without this bar drawing again)
  const allGuides = () => [...guideItems, ...viewerToolItems()];
  const guidesMenu = (e) => openMenu(e, allGuides());
  // narrow viewer: zoom, quality and proxy share one menu (and the guides, when their button has no room)
  const viewMenu = (e) => openMenu(e, [
    { label: 'Guides', items: allGuides() },
    { label: t('Quality'), items: qualityItems },
    '-',
    { label: 'Zoom', disabled: true },
    ...zoomItems,
    '-',
    { label: `Optimized playback${proxiesMaking ? ' (making…)' : ''}`, items: proxyItems },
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
          {basicMode && (
            <div className="st-htools st-hide-sm st-tx-marks" role="group" aria-label="In and Out">
              <button type="button" className="st-htool st-tx-mark" title="Mark In (I)" aria-label="Mark In" onClick={() => edit.markIn()}>{'{'}</button>
              <button type="button" className="st-htool st-tx-mark" title="Mark Out (O)" aria-label="Mark Out" onClick={() => edit.markOut()}>{'}'}</button>
              <button type="button" className="st-htool" title="Go to In (Shift+I)" aria-label="Go to In" disabled={!workArea} onClick={() => workArea && playback.seek(workArea.start)}><ArrowLeftToLine className="w-4 h-4" /></button>
            </div>
          )}
          <div className="st-htools" role="group" aria-label="Transport">
            <button type="button" className="st-htool" title="Go to start (Home)" aria-label="Go to start" onClick={playback.toStart}><ChevronFirst className="w-4 h-4" /></button>
            <button type="button" className="st-htool st-hide-sm st-tx-edit" title="Previous edit point (↑)" aria-label="Previous edit point" onClick={playback.prevEdit}><ChevronsLeft className="w-4 h-4" /></button>
            <button type="button" className="st-htool" title="Previous frame (←)" aria-label="Previous frame" onClick={() => playback.step(-1)}><StepBack className="w-4 h-4" /></button>
          </div>
          <button type="button" className="st-play" data-playing={playing || undefined} title={`${playing ? t('Pause') : t('Play')} (Space)`} aria-label={playing ? t('Pause') : t('Play')} onClick={playback.toggle}>
            {playing ? <Pause className="w-5 h-5" fill="currentColor" /> : <Play className="w-5 h-5 ml-0.5" fill="currentColor" />}
          </button>
          {basicMode && <PhoneKeys />}
          <div className="st-htools" role="group" aria-label="Transport">
            <button type="button" className="st-htool" title="Next frame (→)" aria-label="Next frame" onClick={() => playback.step(1)}><StepForward className="w-4 h-4" /></button>
            <button type="button" className="st-htool st-hide-sm st-tx-edit" title="Next edit point (↓)" aria-label="Next edit point" onClick={playback.nextEdit}><ChevronsRight className="w-4 h-4" /></button>
            <button type="button" className="st-htool" title="Go to end (End)" aria-label="Go to end" onClick={playback.toEnd}><ChevronLast className="w-4 h-4" /></button>
          </div>
          <button type="button" className="st-htool st-solo st-tx-loop" aria-pressed={!!prefs.loop} title={`${t('Loop')} (\\)`} aria-label={t('Loop')} onClick={() => S().setPref('loop', !prefs.loop)}><Repeat className="w-4 h-4" /></button>
          {/* phones: no room for it on the timeline */}
          {isPhone() && <RenderButton className="st-htool st-solo !w-auto px-1.5 gap-1" icon="w-4 h-4" />}
          {basicMode && (
            <div className="st-htools st-hide-sm st-tx-marks" role="group" aria-label="Lift and extract">
              <button type="button" className="st-htool" title="Go to Out (Shift+O)" aria-label="Go to Out" disabled={!workArea} onClick={() => workArea && playback.seek(workArea.end)}><ArrowRightToLine className="w-4 h-4" /></button>
              <button type="button" className="st-htool" title="Lift: remove In → Out, leave the gap (;)" aria-label="Lift" disabled={!workArea} onClick={edit.lift}><ArrowUpFromLine className="w-4 h-4" /></button>
              <button type="button" className="st-htool" title="Extract: remove In → Out and close the gap (')" aria-label="Extract" disabled={!workArea} onClick={edit.extract}><FoldVertical className="w-4 h-4" /></button>
            </div>
          )}
        </div>

        {/* right: guides, viewer, output */}
        <div className="flex items-center gap-2 justify-end min-w-0">
          {/* phones have Align in the bar of the selected clip; the docked layout has it in the viewer's tab strip */}
          {!isPhone() && !dockActive && (
            <div className="st-htools st-hide-sm st-tx-align" role="group" aria-label="Align">
              <AlignViewerButton />
            </div>
          )}
          <div className="st-htools st-hide-sm st-tx-guides" role="group" aria-label="Guides">
            <button type="button" className="st-htool st-menu-btn" aria-pressed={guidesOn} aria-label={`${t('Crop')}, ${t('Safe area')} and ${t('Grid')}`} title={`${t('Crop')}, ${t('Safe area')} and ${t('Grid')}`} onClick={guidesMenu}><Grid3x3 className="w-4 h-4" /><ChevronDown className="w-3 h-3 opacity-60" /></button>
            {!basicMode && (
              <button type="button" className="st-htool" aria-pressed={!!prefs.transparencyGrid} title="Transparency grid: show transparent areas as a checkerboard" aria-label="Transparency grid"
                onClick={() => S().setPref('transparencyGrid', !prefs.transparencyGrid)}><Grid2x2 className="w-4 h-4" /></button>
            )}
            {!basicMode && <SnapshotButton />}
          </div>
          <div className="st-htools st-hide-sm st-tx-viewgroup" role="group" aria-label="Viewer">
            <button type="button" className="st-htool st-menu-btn" title="Viewer zoom and backdrop" onClick={zoomMenu}>{zoomLabel}<ChevronDown className="w-3 h-3 opacity-60" /></button>
            <span className="st-hsep" />
            <button type="button" className="st-htool st-menu-btn" title={`${t('Quality')}: playback resolution (lower plays smoother). Paused frames and the export are always full quality.`} onClick={qualityMenu}><Gauge className="w-3.5 h-3.5 opacity-70" />{qualityLabel}<ChevronDown className="w-3 h-3 opacity-60" /></button>
            <span className="st-hsep" />
            <button type="button" className="st-htool st-menu-btn" aria-pressed={!!prefs.proxies && (prefs.proxies === true || proxiesReady > 0)} title={proxyTitle} onClick={proxyMenu}>
              Optimized{proxiesMaking && <span className="st-proxy-dot" aria-hidden />}<ChevronDown className="w-3 h-3 opacity-60" />
            </button>
          </div>
          <div className="st-htools st-hide-sm st-tx-view" role="group" aria-label="Viewer">
            <button type="button" className="st-htool st-menu-btn" title={`Zoom, ${t('Quality')} (${qualityLabel}) and optimized playback${prefs.proxies ? ` (${prefs.proxies === true ? 'on' : 'auto'})` : ''}`} onClick={viewMenu}>
              {zoomLabel}{prefs.proxies && (prefs.proxies === true || proxiesReady > 0) && <span className="st-tx-badge">O</span>}<ChevronDown className="w-3 h-3 opacity-60" />
            </button>
          </div>
          <div className="st-htools" role="group" aria-label="Output">
            <button type="button" className="st-htool st-hide-sm st-tx-shot" title={`${t('Export frame')}: click = PNG, right-click = JPG`} aria-label={t('Export frame')} onClick={() => saveFrame('image/png')} onContextMenu={(e) => {
              e.preventDefault();
              saveFrame('image/jpeg');
            }}><Camera className="w-4 h-4" /></button>
            <button type="button" className="st-htool st-only-sm" aria-label={t('View: guides, quality, zoom')} onClick={() => window.dispatchEvent(new Event('studio:phone-view'))}><Eye className="w-4 h-4" /></button>
            <button type="button" className="st-htool" title={`${t('Fullscreen')} (F)`} aria-label={t('Fullscreen')} onClick={() => window.dispatchEvent(new Event('studio:fullscreen'))}><Maximize className="w-4 h-4" /></button>
          </div>
        </div>
      </div>
    </div>
  );
}
