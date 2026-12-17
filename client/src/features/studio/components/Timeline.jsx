'use client';

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Anchor, ArrowLeftRight, ArrowRightLeft, ChevronDown, ChevronRight, ChevronsDownUp, Clock, Info, PenTool, Shapes, AudioLines, Captions, Eye, Film, Layers, EyeOff, Flag, Headphones, Lock, LockOpen, Magnet, Maximize2, Minus, MoreHorizontal, Plus, Redo2,
  Check, Scissors, Snowflake, Trash2, Undo2, Volume2, VolumeX, Brackets, Diamond,
} from 'lucide-react';
import { useStudio, mediaResolver, ZOOM_MAX, ZOOM_MIN } from '../store';
import { clipEnd, clipsOnTrack, fitsTrack, sourceLength, timelineEnd, formatTime, formatUnit, frameAt, makeTrack, projectDuration, sourceTimeAt } from '../model';
import * as ops from '../ops';
import { addClip, addMedia, dropOnClip, edit, editTextOnCanvas, importFiles, openEffectControls, KEYFRAME_VIEWS } from '../actions';
import { PEAKS_PER_SECOND } from '../media';
import { EFFECTS, FILTERS, SHAPES, TRANSITIONS, transitionWindow } from '../engine/catalog';
import { useT } from '../i18n';
import { CAPTIONS_ID, findIndexAt, hasAnyCaptions, timelineSegments } from '../captions';
import { Btn, askText, openMenu } from './ui';
import { thumbAt, useDrawWindow, usePeaks, useThumbs } from './timeline-media';
import { drawShape } from '../engine/draw';
import { RenderBar, RenderButton } from './CacheSettings';
import { KeyMark, KeyRow, KEY_ROW_H, ValueLine, animatedKeys, lineChoices } from './ClipKeys';
import { GFX_BY_TYPE } from '../engine/gfx/effects';
import { applyItem, copyEffects, hasEffectsClipboard, itemByKey, pasteEffects, removeAllEffects, setEffectOn } from './effects/library';
import { haptic } from '../../platform';

// track header width: narrower on phones (the editor re-mounts the timeline when the layout changes)
let HEADER_W = 190;
export function setTrackHeaderWidth(w) {
  HEADER_W = w;
}
let RULER_H = 26;
// phones in landscape: a shorter ruler and slimmer tracks, so more of the timeline fits the short screen
let TRACK_SCALE = 1;
export function setTimelineDensity(compact) {
  RULER_H = compact ? 20 : 26;
  TRACK_SCALE = compact ? 0.72 : 1;
}
const TRACK_H = { main: 64, video: 52, audio: 52 };
/** The timeline-wide track height (prefs.trackSize) scales every track, like Resolve's track height setting. */
const TRACK_SIZES = { compact: 0.55, normal: 1, large: 1.6 };
const COLLAPSED_H = 24;
const MIN_TRACK_H = 24;
const MAX_TRACK_H = 220;
/**
 * How tall a track is drawn: collapsed tracks are just a name bar; otherwise its own height
 * (dragged at the bottom of its header, else the default for its type) times the timeline's size.
 */
function trackHeight(track, size) {
  if (track.collapsed) return COLLAPSED_H;
  const base = track.height || (track.main ? TRACK_H.main : TRACK_H[track.type]) || 48;
  return Math.max(MIN_TRACK_H, Math.min(MAX_TRACK_H, Math.round(base * (TRACK_SIZES[size] || 1) * TRACK_SCALE)));
}
/** Clip-type colours for the name bar: muted, as in Resolve, so they label the clip without tinting the picture. */
export const KIND_COLORS = {
  video: '#46648c', image: '#6a5a9c', gif: '#7a5a9c', audio: '#2f7a58', text: '#9a5a32', sticker: '#9c4a72', shape: '#9a7432', motion: '#2f7f86',
  overlay: '#4f5b6b', adjustment: '#5c6573', compound: '#5e4f94', placeholder: '#3f3f46', color: '#3d4756', lottie: '#2f7482', null: '#7a6f52',
  camera: '#6b5a2e', light: '#8a7a2a', model: '#2e6b5f',
};
const CLIP_HEAD_H = 15;

/** Label colours, as in Premiere / Resolve (null = the default colour for the clip type). */
export const LABEL_COLORS = [
  [null, 'Default'], ['#e11d48', 'Rose'], ['#f97316', 'Mango'], ['#eab308', 'Yellow'], ['#16a34a', 'Forest'], ['#14b8a6', 'Teal'],
  ['#0ea5e9', 'Cerulean'], ['#6366f1', 'Iris'], ['#8b5cf6', 'Violet'], ['#d946ef', 'Magenta'], ['#78716c', 'Stone'],
];

/** Fade handle: video clips fade picture and sound together, audio clips their sound. */
export function setFade(clip, side, value) {
  if (!clip) return;
  const key = side === 'in' ? 'fadeIn' : 'fadeOut';
  if (clip.kind === 'audio' || clip.kind === 'video') clip.audio = { ...clip.audio, [key]: value };
  if (clip.kind !== 'audio') clip.fade = { in: 0, out: 0, ...clip.fade, [side]: value };
}
const fadeOf = (clip, side) => (clip.kind === 'audio' ? clip.audio?.[side === 'in' ? 'fadeIn' : 'fadeOut'] : clip.fade?.[side]) || 0;

export const MEDIA_MIME = 'application/x-studio-media';
export const TRANSITION_MIME = 'application/x-studio-transition';
export const EFFECT_MIME = 'application/x-studio-effect';
export const FILTER_MIME = 'application/x-studio-filter';

export function Timeline({ mobile = false } = {}) {
  const t = useT();
  const doc = useStudio((s) => s.doc);
  const zoom = useStudio((s) => s.zoom);
  const selection = useStudio((s) => s.selection);
  const trackSize = useStudio((s) => s.prefs.trackSize);
  const prefs = useStudio((s) => s.prefs);
  const tlTool = useStudio((s) => s.tlTool);
  const scrollRef = useRef(null);
  const innerRef = useRef(null);
  const [snapLine, setSnapLine] = useState(null);
  const [marquee, setMarquee] = useState(null);
  const [dropHint, setDropHint] = useState(null);
  const dropClip = useRef(null); // the clip highlighted under a dragged effect
  const [fadeTip, setFadeTip] = useState(null);
  const [newTrackOver, setNewTrackOver] = useState(false);
  const newTrackHint = useRef(false);
  const S = useStudio.getState;

  const duration = projectDuration(doc);
  // phones: the playhead stays in the middle, so there is half a screen of room after the end too
  const width = timelineEnd(doc) * zoom + HEADER_W + (mobile ? HEADER_W : 0);

  const timeAt = useCallback((clientX) => {
    const r = innerRef.current.getBoundingClientRect();
    return Math.max(0, (clientX - r.left - HEADER_W) / S().zoom);
  }, [S]);

  // where the next zoom change should be anchored; null = keep the playhead (CTI) in place
  const zoomAnchor = useRef(null);
  const prevZoom = useRef(zoom);

  const fit = useCallback(() => {
    const w = scrollRef.current?.clientWidth || 800;
    const d = projectDuration(S().doc) || 10;
    zoomAnchor.current = { scroll: 0 };
    S().setZoom((w - HEADER_W - 40) / d);
    scrollRef.current?.scrollTo({ left: 0 });
  }, [S]);

  // every zoom (buttons, slider, +/- keys, palette) keeps the CTI where it is on screen, or brings
  // it to the middle when it was off screen. Ctrl+wheel anchors at the pointer instead.
  // Layout effect: the lanes already have their new width, so scrollLeft is not clamped.
  useLayoutEffect(() => {
    const before = prevZoom.current;
    prevZoom.current = zoom;
    const anchor = zoomAnchor.current;
    zoomAnchor.current = null;
    const el = scrollRef.current;
    if (!el || mobile || before === zoom) return;
    if (anchor?.scroll != null) return void (el.scrollLeft = anchor.scroll);
    if (anchor) return void (el.scrollLeft = anchor.time * zoom + HEADER_W - anchor.offset);
    const time = S().time;
    const lanesW = el.clientWidth - HEADER_W;
    let offset = time * before - el.scrollLeft; // CTI distance from the lanes' left edge
    if (offset < 0 || offset > lanesW) offset = lanesW / 2;
    el.scrollLeft = time * zoom - offset;
  }, [zoom, mobile, S]);
  useEffect(() => {
    window.addEventListener('studio:fit-timeline', fit);
    return () => window.removeEventListener('studio:fit-timeline', fit);
  }, [fit]);

  // ctrl / pinch zoom around the pointer
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const s = S();
      const tAt = timeAt(e.clientX);
      const next = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, s.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      if (next === s.zoom) return;
      zoomAnchor.current = { time: tAt, offset: e.clientX - el.getBoundingClientRect().left };
      s.setZoom(next);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [S, timeAt]);

  // what part of the lanes is on screen, for the canvases
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      S().setView(Math.max(0, el.scrollLeft - HEADER_W), el.clientWidth);
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    el.addEventListener('scroll', onScroll, { passive: true });
    const ro = new ResizeObserver(onScroll);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', onScroll);
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [S]);

  // ---- phones: fixed centre playhead, swipe to scrub, pinch to zoom ----
  useEffect(() => {
    if (!mobile) return;
    const el = scrollRef.current;
    if (!el) return;
    let lastUser = 0;
    // the playhead sits HEADER_W from the left edge, so time t is under it at scrollLeft = t * zoom
    const follow = () => {
      const s = S();
      const target = s.time * s.zoom;
      if (Math.abs(el.scrollLeft - target) > 0.5) el.scrollLeft = target;
    };
    const onScroll = () => {
      const s = S();
      // our own follow() scroll: nothing to do
      if (Math.abs(el.scrollLeft - s.time * s.zoom) < 1) return;
      lastUser = performance.now();
      if (s.playing) s.setPlaying(false);
      s.scrubTo(el.scrollLeft / s.zoom);
    };
    const unsub = useStudio.subscribe((st, prev) => {
      if (st.time === prev.time && st.zoom === prev.zoom) return;
      // while the finger is moving the timeline, let it lead
      if (!st.playing && st.zoom === prev.zoom && performance.now() - lastUser < 250) return;
      follow();
    });
    let pinch = null;
    const dist = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    // one-finger pan, locked to the axis the swipe starts on (sideways scrubs, up/down scrolls the
    // tracks, never both), with momentum. The browser never pans this element itself (touch-action:
    // none), so it can't cancel a long-press clip drag half way either.
    let pan = null;
    let fling = 0;
    const stopFling = () => {
      if (fling) cancelAnimationFrame(fling);
      fling = 0;
    };
    const flingOn = (axis, v) => {
      let last = performance.now();
      const step = (now) => {
        const dt = Math.min(40, now - last);
        last = now;
        if (axis === 'x') el.scrollLeft += v * dt;
        else el.scrollTop += v * dt;
        v *= Math.pow(0.994, dt);
        fling = Math.abs(v) > 0.02 && !touchDragging ? requestAnimationFrame(step) : 0;
      };
      fling = requestAnimationFrame(step);
    };
    const onTouchStart = (e) => {
      stopFling();
      if (e.touches.length === 2) {
        pinch = { d: dist(e) || 1, zoom: S().zoom };
        pan = null;
      } else if (e.touches.length === 1) {
        const t = e.touches[0];
        pan = { x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY, at: performance.now(), axis: null, v: 0 };
      }
    };
    const onTouchMove = (e) => {
      if (pinch && e.touches.length === 2) {
        e.preventDefault();
        S().setZoom(pinch.zoom * (dist(e) / pinch.d));
        return;
      }
      if (!pan || e.touches.length !== 1) return;
      if (touchDragging) return void (pan = null); // a clip / handle is being dragged
      e.preventDefault();
      const t = e.touches[0];
      if (!pan.axis) {
        const dx = t.clientX - pan.x0, dy = t.clientY - pan.y0;
        if (Math.hypot(dx, dy) < 7) return;
        pan.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
      }
      const now = performance.now();
      const dt = Math.max(1, now - pan.at);
      const d = pan.axis === 'x' ? t.clientX - pan.x : t.clientY - pan.y;
      if (pan.axis === 'x') el.scrollLeft -= d;
      else el.scrollTop -= d;
      pan.v = 0.75 * (-d / dt) + 0.25 * pan.v;
      pan.x = t.clientX;
      pan.y = t.clientY;
      pan.at = now;
    };
    const onTouchEnd = (e) => {
      if (e.touches.length < 2) pinch = null;
      if (e.touches.length) return;
      // a finger that stopped before lifting doesn't fling
      if (pan?.axis && !touchDragging && performance.now() - pan.at < 80 && Math.abs(pan.v) > 0.1) flingOn(pan.axis, pan.v);
      pan = null;
    };
    follow();
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchEnd);
    return () => {
      stopFling();
      unsub();
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [mobile, S]);

  // ---- snapping ----
  const snapTargets = (ignore) => {
    const s = S();
    const out = [0, s.time, ...s.doc.markers.map((m) => m.time)];
    for (const c of s.doc.clips) if (!ignore.includes(c.id)) out.push(c.start, clipEnd(c));
    return out;
  };
  const snap = (value, targets) => {
    if (!S().prefs.snapping) return { value, line: null };
    const th = 8 / S().zoom;
    let best = null;
    for (const t of targets) if (Math.abs(t - value) < th && (best === null || Math.abs(t - value) < Math.abs(best - value))) best = t;
    return best === null ? { value, line: null } : { value: best, line: best };
  };

  // ---- Slip tool: move the source in-point under a clip that stays put ----
  const slipClip = (e, clip) => {
    if (!['video', 'audio'].includes(clip.kind) || clip.freeze || clip.ramp) return S().notify('Slip works on video and audio clips');
    const media = S().doc.media.find((m) => m.id === clip.mediaId);
    const room = Math.max(0, (media?.duration || 0) - sourceLength(clip));
    const in0 = clip.in, x0 = e.clientX;
    let started = false;
    const move = (ev) => {
      const dt = (ev.clientX - x0) / S().zoom;
      if (!started && Math.abs(ev.clientX - x0) < 2) return;
      if (!started) {
        started = true;
        S().checkpoint();
      }
      // dragging right shows earlier footage, as in Premiere
      const next = Math.max(0, Math.min(room, in0 - dt * (clip.speed || 1)));
      S().mutate((d) => {
        const c = d.clips.find((x) => x.id === clip.id);
        if (c) c.in = next;
      }, { clips: [clip.id], frame: `slip:${clip.id}` });
      setFadeTip({ x: ev.clientX, y: ev.clientY, text: `In ${formatTime(next, S().doc.settings.fps)} (${next - in0 >= 0 ? '+' : ''}${(next - in0).toFixed(2)}s)` });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setFadeTip(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // ---- Hand / Zoom tools (anywhere on the lanes) ----
  const onToolPointerDown = (e) => {
    if (mobile || e.button !== 0) return;
    const tool = S().tlTool;
    if (tool !== 'hand' && tool !== 'zoom') return;
    if (e.target.closest?.('.st-ruler-area, button, input')) return;
    const el = scrollRef.current;
    e.preventDefault();
    e.stopPropagation();
    if (tool === 'zoom') {
      const s = S();
      const next = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, s.zoom * (e.altKey ? 1 / 1.6 : 1.6)));
      zoomAnchor.current = { time: timeAt(e.clientX), offset: e.clientX - el.getBoundingClientRect().left };
      s.setZoom(next);
      return;
    }
    const x0 = e.clientX, y0 = e.clientY, sl = el.scrollLeft, st = el.scrollTop;
    el.dataset.panning = '';
    const move = (ev) => {
      el.scrollLeft = sl - (ev.clientX - x0);
      el.scrollTop = st - (ev.clientY - y0);
    };
    const up = () => {
      delete el.dataset.panning;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // ---- clip dragging / trimming ----
  const onClipPointerDown = (e, clip, mode) => {
    if (e.button !== 0) return;
    if (S().kfPick) S().setKfPick(null);
    const tlTool = mobile ? 'select' : S().tlTool;
    // the Hand / Zoom tools work anywhere on the lanes (handled by the scroller)
    if (tlTool === 'hand' || tlTool === 'zoom') return;
    e.stopPropagation();
    if (e.pointerType === 'touch' && mode === 'move' && !e.longPressed) return touchClip(e, clip);
    const s = S();
    const track = s.doc.tracks.find((x) => x.id === clip.trackId);
    if (track?.locked) return;
    // Razor: cut this clip where it was clicked (Shift: every unlocked track there)
    if (tlTool === 'razor') {
      const at = snap(timeAt(e.clientX), snapTargets([])).value;
      s.commit((d) => ops.splitAt(d, at, e.shiftKey ? null : ops.groupOf(d, clip.id)));
      return;
    }
    // Slip: drag to change which part of the source plays, without moving the clip
    if (tlTool === 'slip' && mode === 'move') return slipClip(e, clip);
    // Track Select Forward: this clip and everything after it on its track (Shift: on every track)
    if (tlTool === 'track' && mode === 'move') {
      const all = e.shiftKey;
      s.select(s.doc.clips.filter((c) => (all || c.trackId === clip.trackId) && c.start >= clip.start - 1e-3 && !s.doc.tracks.find((x) => x.id === c.trackId)?.locked).map((c) => c.id));
    }
    // a finger is moving a clip or a handle: the timeline must not pan under it
    const touch = e.pointerType === 'touch' || e.longPressed;
    if (touch) touchDragging = true;
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    const already = s.selection.includes(clip.id);
    if (!already) s.select(ops.groupOf(s.doc, clip.id), additive);
    const ids = [...new Set((already || additive ? [...S().selection, clip.id] : [clip.id]).flatMap((id) => ops.groupOf(s.doc, id)))].filter((id) =>
      S().doc.clips.some((c) => c.id === id && !s.doc.tracks.find((x) => x.id === c.trackId)?.locked),
    );
    const orig = Object.fromEntries(s.doc.clips.filter((c) => ids.includes(c.id)).map((c) => [c.id, { start: c.start, trackId: c.trackId }]));
    // trims replay from the clips as they were at pointer-down. Applying each move on top of the last
    // one compounds: a start trim on the magnetic track snaps the clip back left, so the next move
    // measured from there trimmed (and shifted `in`) again and again.
    const baseClips = mode.startsWith('trim') ? structuredClone(s.doc.clips) : null;
    const startX = e.clientX;
    let moved = false;
    const targets = snapTargets(mode === 'move' ? ids : [clip.id]);
    const resolver = mediaResolver();

    const move = (ev) => {
      if (!moved && Math.abs(ev.clientX - startX) < 3 && mode === 'move' && Math.abs(ev.clientY - e.clientY) < 3) return;
      if (!moved) {
        S().checkpoint();
        moved = true;
      }
      const dt = (ev.clientX - startX) / S().zoom;
      if (mode === 'move') {
        newTrackHint.current = !!document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-new-track]');
        setNewTrackOver(newTrackHint.current);
        const o = orig[clip.id];
        // the earliest selected clip stops at 0:00, so a group keeps its spacing at the left edge
        const minDelta = -Math.min(...Object.values(orig).map((x) => x.start));
        let start = o.start + Math.max(minDelta, dt);
        const a = snap(start, targets);
        const b = snap(start + clip.duration, targets);
        let line = null;
        // whichever edge is closer to its snap point wins
        const da = a.line !== null ? Math.abs(a.value - start) : Infinity;
        const db = b.line !== null ? Math.abs(b.value - (start + clip.duration)) : Infinity;
        if (da <= db && a.line !== null) (start = a.value), (line = a.line);
        else if (b.line !== null) (start = b.value - clip.duration), (line = b.line);
        const delta = Math.max(minDelta, start - o.start);
        // track under the pointer (single-track selections can change track)
        const row = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-track-id]');
        const targetTrack = row && S().doc.tracks.find((x) => x.id === row.dataset.trackId);
        const sameTrack = new Set(Object.values(orig).map((x) => x.trackId)).size === 1;
        S().mutate((d) => {
          for (const c of d.clips) {
            if (!orig[c.id]) continue;
            c.start = orig[c.id].start + delta;
            if (sameTrack && targetTrack && !targetTrack.locked && fitsTrack(c.kind, targetTrack)) c.trackId = targetTrack.id;
          }
        }, { clips: Object.keys(orig), frame: 'tl-move' });
        setSnapLine(line);
      } else if (mode === 'fade-in' || mode === 'fade-out') {
        // fade handles: how far the handle is from its end of the clip
        const c0 = S().doc.clips.find((c) => c.id === clip.id);
        const t = timeAt(ev.clientX);
        const len = Math.max(0, Math.min(c0.duration / 2, mode === 'fade-in' ? t - c0.start : clipEnd(c0) - t));
        const v = len < 2 / S().zoom ? 0 : Math.round(len * 100) / 100;
        S().mutate((d) => setFade(d.clips.find((c) => c.id === clip.id), mode === 'fade-in' ? 'in' : 'out', v), { clips: [clip.id], frame: `fade:${clip.id}` });
        setFadeTip({ x: ev.clientX, y: ev.clientY, text: v ? `Fade ${mode === 'fade-in' ? 'in' : 'out'} ${v.toFixed(2)}s` : 'No fade' });
      } else {
        const edgeTime = mode === 'trim-start' ? orig[clip.id].start + dt : orig[clip.id].start + clip.duration + dt;
        const sn = snap(edgeTime, targets);
        S().mutate((d) => {
          d.clips = structuredClone(baseClips);
          ops.trimClip(d, clip.id, mode === 'trim-start' ? 'start' : 'end', sn.value, resolver, S().prefs.ripple || ev.altKey || S().tlTool === 'ripple');
        }, { frame: 'tl-trim' });
        setSnapLine(sn.line);
      }
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      S().flushEdits(); // the last move may still wait for its frame
      if (touch) touchDragging = false;
      setSnapLine(null);
      setFadeTip(null);
      setNewTrackOver(false);
      // tablets: a long-press that didn't move opens the clip menu (phones have the clip action bar)
      if (e.longPressed && !moved && !mobile && ev?.type === 'pointerup') {
        const el = document.querySelector(`.st-clip[data-clip-id="${clip.id}"]`);
        allowTouchMenu = true;
        el?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY }));
        allowTouchMenu = false;
      }
      // dropped on the "new track" zone: the clips get a track of their own
      if (moved && mode === 'move' && newTrackHint.current) {
        newTrackHint.current = false;
        S().mutate((d) => {
          const moving = d.clips.filter((c) => ids.includes(c.id));
          const type = moving.every((c) => c.kind === 'audio') ? 'audio' : 'video';
          const track = ops.addTrack(d, type);
          for (const c of moving) c.trackId = track.id;
        });
      }
      if (moved) S().mutate((d) => ops.settleClips(d, ids, orig));
      else if (!additive && mode === 'move') S().select(ops.groupOf(S().doc, clip.id));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  // touch: a swipe over a clip scrolls the timeline, a tap selects it, a long-press picks it up
  const touchClip = (e, clip) => {
    const x0 = e.clientX, y0 = e.clientY;
    let moved = false;
    const blockScroll = (ev) => ev.cancelable && ev.preventDefault();
    const timer = setTimeout(() => {
      cleanup();
      haptic('medium');
      // from here on the finger moves the clip, not the timeline
      window.addEventListener('touchmove', blockScroll, { passive: false });
      const end = () => {
        window.removeEventListener('touchmove', blockScroll);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
      };
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
      onClipPointerDown({ ...e, button: 0, clientX: e.clientX, clientY: e.clientY, shiftKey: false, ctrlKey: false, metaKey: false, stopPropagation() {}, preventDefault() {}, longPressed: true }, clip, 'move');
    }, 380);
    const move = (ev) => {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) {
        moved = true;
        clearTimeout(timer);
        cleanup();
      }
    };
    const up = () => {
      clearTimeout(timer);
      cleanup();
      if (!moved) S().select(ops.groupOf(S().doc, clip.id));
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  // ---- empty-lane click / marquee ----
  const onLanePointerDown = (e) => {
    if (e.button !== 0 || e.target.closest('.st-clip')) return;
    if (S().kfPick) S().setKfPick(null);
    if (e.pointerType === 'touch') {
      // no marquee on touch: a swipe scrolls, a tap deselects
      const x0 = e.clientX, y0 = e.clientY;
      const up = (ev) => {
        window.removeEventListener('pointerup', up);
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) return;
        S().select([]);
        if (!mobile) {
          S().setPlaying(false);
          S().scrubTo(timeAt(e.clientX));
        }
      };
      window.addEventListener('pointerup', up);
      return;
    }
    const r = innerRef.current.getBoundingClientRect();
    const x0 = e.clientX - r.left, y0 = e.clientY - r.top;
    let dragging = false;
    const move = (ev) => {
      const x1 = ev.clientX - r.left, y1 = ev.clientY - r.top;
      if (!dragging && Math.hypot(x1 - x0, y1 - y0) < 4) return;
      dragging = true;
      setMarquee({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) });
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setMarquee(null);
      if (!dragging) {
        S().select([]);
        // clicking the timeline while playing stops playback right there
        S().setPlaying(false);
        S().scrubTo(snapCti(timeAt(e.clientX), ev.shiftKey));
        return;
      }
      const rr = innerRef.current.getBoundingClientRect();
      const x1 = ev.clientX - rr.left, y1 = ev.clientY - rr.top;
      const box = { l: Math.min(x0, x1), r: Math.max(x0, x1), t: Math.min(y0, y1), b: Math.max(y0, y1) };
      const hits = [...innerRef.current.querySelectorAll('.st-clip')].filter((el) => {
        const cr = el.getBoundingClientRect();
        const l = cr.left - rr.left, t = cr.top - rr.top;
        return l < box.r && l + cr.width > box.l && t < box.b && t + cr.height > box.t;
      });
      S().select(hits.map((el) => el.dataset.clipId), ev.shiftKey);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // ---- drag & drop from panels / the desktop ----
  /**
   * Where dropped media really lands, so the drop line shows exactly that: on the magnetic main track
   * the cut it is inserted at, elsewhere the pointer time snapped to clip edges / playhead / markers.
   */
  const dropLanding = (clientX, trackId) => {
    const s = S();
    const time = timeAt(clientX);
    const track = trackId && s.doc.tracks.find((t) => t.id === trackId);
    if (track?.main && s.doc.settings.magnetic) {
      const sib = clipsOnTrack(s.doc, track.id);
      const i = sib.findIndex((c) => c.start + c.duration / 2 > time);
      return i >= 0 ? sib[i].start : sib.length ? clipEnd(sib[sib.length - 1]) : 0;
    }
    return snap(time, snapTargets([])).value;
  };
  const onDragOver = (e) => {
    const types = [...e.dataTransfer.types];
    if (![MEDIA_MIME, TRANSITION_MIME, EFFECT_MIME, FILTER_MIME, 'Files'].some((x) => types.includes(x))) return;
    e.preventDefault();
    const row = e.target.closest?.('[data-track-id]');
    const trackId = row?.dataset.trackId;
    const placing = types.includes(MEDIA_MIME) || types.includes('Files');
    // an effect or filter: the clip it would land on lights up
    if (types.includes(EFFECT_MIME) || types.includes(FILTER_MIME)) {
      const el = e.target.closest?.('.st-clip') || null;
      if (dropClip.current !== el) {
        dropClip.current?.classList.remove('drop-over');
        el?.classList.add('drop-over');
        dropClip.current = el;
      }
    }
    setDropHint({ time: placing ? dropLanding(e.clientX, trackId) : timeAt(e.clientX), trackId, newTrack: !!e.target.closest?.('[data-new-track]') });
  };
  const onDrop = async (e) => {
    e.preventDefault();
    setDropHint(null);
    dropClip.current?.classList.remove('drop-over');
    dropClip.current = null;
    const s = S();
    const time = timeAt(e.clientX);
    const row = e.target.closest?.('[data-track-id]');
    const clipEl = e.target.closest?.('.st-clip');
    const clipId = clipEl?.dataset.clipId;
    const trackId = row?.dataset.trackId;
    const mediaId = e.dataTransfer.getData(MEDIA_MIME);
    const transition = e.dataTransfer.getData(TRANSITION_MIME);
    const effect = e.dataTransfer.getData(EFFECT_MIME);
    const filter = e.dataTransfer.getData(FILTER_MIME);
    const landing = dropLanding(e.clientX, trackId);
    if (mediaId) {
      const media = s.doc.media.find((m) => m.id === mediaId);
      if (!media) return;
      const target = clipId && s.doc.clips.find((c) => c.id === clipId);
      if (target?.kind === 'placeholder') dropOnClip(clipId, media);
      else if (e.target.closest?.('[data-new-track]')) {
        const type = media.type === 'audio' ? 'audio' : 'video';
        const newId = s.commit((d) => ops.addTrack(d, type).id);
        addMedia(media, { start: snap(time, snapTargets([])).value, trackId: newId });
      } else addMedia(media, { start: landing, trackId });
    } else if (transition) {
      const target = clipId && s.doc.clips.find((c) => c.id === clipId);
      const dur = s.prefs.defaultTransition?.duration || 0.5;
      if (target) {
        // left half of a clip -> its start, right half -> its end
        const side = time < target.start + target.duration / 2 ? 'in' : 'out';
        s.select([s.commit((d) => ops.setTransition(d, target.id, side, transition, dur))]);
      } else applyTransitionAt(time, trackId, transition);
    } else if (effect && clipId) {
      // an item from the effects library: as if clicked with this clip selected
      const item = itemByKey(effect);
      if (item) {
        s.select([clipId]);
        const r = applyItem(item, { ids: [clipId] });
        const focus = r.added?.find(([, sec]) => sec) || r.existing;
        if (focus) openEffectControls(focus[0], focus[1]);
      }
    } else if (filter && clipId) {
      s.commit((d) => {
        const c = d.clips.find((x) => x.id === clipId);
        if (c) (c.color.filter = filter), (c.color.filterIntensity = 1);
      });
      s.select([clipId]);
    } else if (e.dataTransfer.files?.length) {
      const added = await importFiles([...e.dataTransfer.files]);
      let at = landing;
      for (const m of added) {
        addMedia(m, { start: at, trackId });
        at += m.type === 'image' ? 5 : m.duration || 5;
      }
    }
  };

  const tracks = doc.tracks;
  // per-track clip lists and a media lookup that keep their references while unchanged, and
  // handlers that never change: a track row renders again only when its own clips change
  const byTrack = useTrackClips(doc.clips);
  const mediaById = useMemo(() => new Map(doc.media.map((m) => [m.id, m])), [doc.media]);
  const clipDownRef = useRef(onClipPointerDown);
  clipDownRef.current = onClipPointerDown;
  const laneDownRef = useRef(onLanePointerDown);
  laneDownRef.current = onLanePointerDown;
  const stableClipDown = useCallback((...a) => clipDownRef.current(...a), []);
  const stableLaneDown = useCallback((...a) => laneDownRef.current(...a), []);

  return (
    <div className="flex flex-col h-full min-h-0" data-tour="timeline">
      <TimelineToolbar fit={fit} />
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-auto st-scroll relative"
        style={{ background: 'var(--s-track)' }}
        data-touchpan={mobile || undefined}
        data-tl-tool={mobile ? undefined : tlTool}
        onPointerDownCapture={onToolPointerDown}
        onContextMenuCapture={touchMenuGuard}
        onDragOver={onDragOver}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget)) return;
          setDropHint(null);
          dropClip.current?.classList.remove('drop-over');
          dropClip.current = null;
        }}
        onDrop={onDrop}
      >
        <div ref={innerRef} className="relative" style={{ width, minHeight: '100%' }}>
          <Ruler timeAt={timeAt} duration={duration} scrollRef={scrollRef} mobile={mobile} />
          <CaptionLane />
          {tracks.map((track) => (
            <TrackRow key={track.id} track={track} size={trackSize} clips={byTrack.get(track.id) || NO_CLIPS} mediaById={mediaById} zoom={zoom} selection={selection} onClipPointerDown={stableClipDown} onLanePointerDown={stableLaneDown} highlighted={dropHint?.trackId === track.id} />
          ))}
          <div className="flex" style={{ height: 40 }} onPointerDown={onLanePointerDown}>
            <div className="sticky left-0 z-20 flex items-center gap-1 px-2" style={{ width: HEADER_W, background: 'var(--s-panel)', borderRight: '1px solid var(--s-line)' }}>
              <AddTrackButton />
            </div>
            <div data-new-track className={`st-newtrack flex-1 ${newTrackOver || dropHint?.newTrack ? 'over' : ''}`}>
              <span className="sticky left-[calc(190px+12px)]">Drop a clip or media here to put it on a new track</span>
            </div>
          </div>
          {snapLine !== null && <div className="absolute top-0 bottom-0 w-px pointer-events-none z-30" style={{ left: HEADER_W + snapLine * zoom, background: '#ffd60a' }} />}
          {marquee && <div className="absolute z-30 pointer-events-none" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h, border: '1px solid var(--s-accent)', background: 'var(--s-accent-soft)' }} />}
          {dropHint && <div className="absolute top-0 bottom-0 w-0.5 pointer-events-none z-30" style={{ left: HEADER_W + dropHint.time * zoom, background: 'var(--s-accent)' }} />}
          <InOutShade zoom={zoom} />
          <Playhead scrollRef={scrollRef} mobile={mobile} />
        </div>
        {fadeTip && <div className="fixed z-[60] pointer-events-none st-badge !text-[11px] !px-2 !py-1" style={{ left: fadeTip.x + 12, top: fadeTip.y - 28 }}>{fadeTip.text}</div>}
      </div>
    </div>
  );

  function applyTransitionAt(time, trackId, type) {
    const s = S();
    const onTrack = s.doc.clips.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start);
    // the cut nearest to the drop point
    let best = null;
    for (let i = 1; i < onTrack.length; i++) {
      if (Math.abs(onTrack[i].start - clipEnd(onTrack[i - 1])) > 0.05) continue;
      const d = Math.abs(onTrack[i].start - time);
      if (!best || d < best.d) best = { d, clip: onTrack[i], prev: onTrack[i - 1] };
    }
    const dur = s.prefs.defaultTransition?.duration || 0.5;
    if (best && best.d < 1) {
      s.commit((d) => ops.setTransition(d, best.clip.id, 'in', type, dur));
      return s.select([best.clip.id]);
    }
    // no cut nearby: the nearest clip edge on that track
    let edge = null;
    for (const c of onTrack) for (const [side, at] of [['in', c.start], ['out', clipEnd(c)]]) if (!edge || Math.abs(at - time) < edge.d) edge = { d: Math.abs(at - time), id: c.id, side };
    if (!edge) return s.notify('Drop transitions on a clip, or on the cut between two clips');
    s.commit((d) => ops.setTransition(d, edge.id, edge.side, type, dur));
    s.select([edge.id]);
  }
}


function TimelineToolbar({ fit }) {
  const t = useT();
  const zoom = useStudio((s) => s.zoom);
  const prefs = useStudio((s) => s.prefs);
  const magnetic = useStudio((s) => s.doc.settings.magnetic);
  const canUndo = useStudio((s) => s.past.length > 0);
  const canRedo = useStudio((s) => s.future.length > 0);
  const hasSel = useStudio((s) => s.selection.length > 0);
  const S = useStudio.getState;
  const logZoom = Math.log(zoom);
  return (
    <div className="st-tbar">
      {/* edit tools */}
      <div className="st-tgroup" role="group" aria-label="Edit">
        <button type="button" className="st-ttool" title={`${t('Split')} (S)`} aria-label={t('Split')} onClick={edit.split}><Scissors className="w-3.5 h-3.5" /></button>
        <button type="button" className="st-ttool danger" title={`${t('Delete')} (Del)`} aria-label={t('Delete')} onClick={() => edit.delete()} disabled={!hasSel}><Trash2 className="w-3.5 h-3.5" /></button>
        <button type="button" className="st-ttool" title={t('Freeze frame')} aria-label={t('Freeze frame')} onClick={edit.freezeFrame}><Snowflake className="w-3.5 h-3.5" /></button>
        <button type="button" className="st-ttool" title={`${t('Add marker')} (M)`} aria-label={t('Add marker')} onClick={() => edit.addMarker()}><Flag className="w-3.5 h-3.5" /></button>
      </div>

      {/* In / Out points */}
      <InOutTools />

      {/* editing modes: on = tinted with the accent */}
      <div className="st-tgroup" role="group" aria-label="Editing modes">
        <button type="button" className="st-tmode" aria-label={t('Snapping')} aria-pressed={!!prefs.snapping} title={`${t('Snapping')} (N)`} onClick={() => S().setPref('snapping', !prefs.snapping)}>
          <Magnet className="w-3.5 h-3.5" />
        </button>
        <button type="button" className="st-tmode" aria-label={t('Ripple')} aria-pressed={!!prefs.ripple} title={`${t('Ripple')} (R): trims and deletes close the gap`} onClick={() => S().setPref('ripple', !prefs.ripple)}>
          <ArrowLeftRight className="w-3.5 h-3.5" />
        </button>
        <button type="button" className="st-tmode" aria-label="Magnetic main track" aria-pressed={!!magnetic} title={`${t('Magnetic main track')}: clips on the main track stay packed together`} onClick={() => S().commit((d) => {
          d.settings.magnetic = !d.settings.magnetic;
          if (d.settings.magnetic) d.tracks.filter((x) => x.main).forEach((x) => ops.settleClips(d, d.clips.filter((c) => c.trackId === x.id).map((c) => c.id)));
        })}>
          <Anchor className="w-3.5 h-3.5" />
        </button>
        <button type="button" className="st-tmode" aria-label="Frame snap" aria-pressed={!!prefs.ctiSnap} title="CTI snap to frames: the playhead lands exactly on a frame when you click, scrub, seek or pause" onClick={() => S().setPref('ctiSnap', !prefs.ctiSnap)}>
          <Film className="w-3.5 h-3.5" />
        </button>
        <KeyframeViewButton />
      </div>

      {/* add things */}
      <div className="st-tgroup" role="group" aria-label="Add">
        <AddTrackButton toolbar />
        <ShapeButton />
        <button type="button" className="st-ttool" aria-label="Transition" title="Apply the default transition to the selected clips, or the edge nearest the playhead (T)" onClick={edit.defaultTransition}>
          <ArrowRightLeft className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1" />

      <TrackSizeControl />

      {/* zoom */}
      <div className="st-tgroup" role="group" aria-label="Zoom">
        <button type="button" className="st-ttool" title="Zoom out (-)" aria-label="Zoom out" onClick={() => S().setZoom(zoom / 1.25)}><Minus className="w-3.5 h-3.5" /></button>
        <div className="st-tzoom">
          <input type="range" className="st-range" min={Math.log(ZOOM_MIN)} max={Math.log(ZOOM_MAX)} step={0.01} value={logZoom} onChange={(e) => S().setZoom(Math.exp(Number(e.target.value)))} title="Zoom" aria-label="Zoom" />
        </div>
        <button type="button" className="st-ttool" title="Zoom in (+)" aria-label="Zoom in" onClick={() => S().setZoom(zoom * 1.25)}><Plus className="w-3.5 h-3.5" /></button>
        <span className="st-tsep" />
        <button type="button" className="st-ttool" title={`${t('Fit')} (Shift+Z)`} aria-label={t('Fit')} onClick={fit}><Maximize2 className="w-3.5 h-3.5" /></button>
      </div>
    </div>
  );
}

/** ◆: where the timeline shows keyframe diamonds — Off, the selected clip, or every clip (Alt+K). */
function KeyframeViewButton() {
  const t = useT();
  const mode = useStudio((s) => s.prefs.kfShow || 'selected');
  const S = useStudio.getState;
  const label = t(KEYFRAME_VIEWS.find(([v]) => v === mode)?.[1] || 'Selected clip');
  const menu = (e) => openMenu(e, KEYFRAME_VIEWS.map(([v, l]) => ({ label: `${mode === v ? '✓  ' : '    '}${t(l)}`, onClick: () => S().setPref('kfShow', v) })));
  return (
    <button type="button" className="st-tmode" aria-label={t('Keyframes')} aria-pressed={mode !== 'off'} aria-haspopup="menu" title={`${t('Keyframes')}: ${label} (Alt+K)`} onClick={menu}>
      <Diamond className="w-3.5 h-3.5" />
    </button>
  );
}

/**
 * Track height for the whole timeline. One click squeezes every track (Compact) and back; the
 * arrow next to it picks a size, or folds every track to its name bar (and back).
 */
function TrackSizeControl() {
  const size = useStudio((s) => s.prefs.trackSize);
  const anyOpen = useStudio((s) => s.doc.tracks.some((x) => !x.collapsed));
  const anyCustom = useStudio((s) => s.doc.tracks.some((x) => x.height || x.collapsed));
  const S = useStudio.getState;
  const compact = size === 'compact';
  const setSize = (v) => S().setPref('trackSize', v);
  const setAll = (changes) => S().mutate((d) => d.tracks.forEach((x) => Object.assign(x, changes)));
  const menu = (e) =>
    openMenu(e, [
      ...[['compact', 'Compact'], ['normal', 'Normal'], ['large', 'Large']].map(([v, label]) => ({ label: `${size === v ? '✓  ' : '    '}${label} tracks`, onClick: () => setSize(v) })),
      '-',
      anyOpen ? { label: 'Collapse all tracks', onClick: () => setAll({ collapsed: true }) } : { label: 'Expand all tracks', onClick: () => setAll({ collapsed: false }) },
      { label: 'Reset all track heights', disabled: !anyCustom, onClick: () => setAll({ collapsed: false, height: null }) },
    ]);
  return (
    <div className="st-tgroup" role="group" aria-label="Track height">
      <button type="button" className="st-tmode" aria-label="Compact tracks" aria-pressed={compact} title="Compact tracks: squeeze every track so more fit (Alt+C)" onClick={() => setSize(compact ? 'normal' : 'compact')}>
        <ChevronsDownUp className="w-3.5 h-3.5" />
      </button>
      <button type="button" className="st-ttool !w-5" title="Track height and collapse options" aria-label="Track height options" onClick={menu}><ChevronDown className="w-3 h-3" /></button>
    </div>
  );
}

/** Captions above the tracks: transcript lines or single words, click to jump there and edit the style. */
function CaptionLane() {
  const doc = useStudio((s) => s.doc);
  const zoom = useStudio((s) => s.zoom);
  const selected = useStudio((s) => s.selection.includes(CAPTIONS_ID));
  const [mode, setMode] = useState(() => (typeof window !== 'undefined' && localStorage.getItem('capflow:studio:caption-lane')) || 'sentences');
  const S = useStudio.getState;
  const lines = useMemo(() => timelineSegments(doc), [doc.captions, doc.clips, doc.tracks]);
  const items = useMemo(() => (mode === 'words' ? lines.flatMap((l) => l.words.map((w) => ({ start: w.start, end: w.end, text: w.word }))) : lines), [lines, mode]);
  // re-render when the active block changes, not on every frame
  const activeIndex = useStudio(useCallback((s) => findIndexAt(items, s.time), [items]));
  if (!hasAnyCaptions(doc.captions)) return null;
  const hidden = doc.captions.enabled === false;
  const setLaneMode = (m) => {
    setMode(m);
    try {
      localStorage.setItem('capflow:studio:caption-lane', m);
    } catch {}
  };
  return (
    <div className="flex" style={{ height: 30, borderBottom: '1px solid var(--s-line)' }}>
      <div className="st-track-head sticky left-0 z-20 shrink-0 flex items-center gap-1.5 px-1.5" style={{ width: HEADER_W, background: 'var(--s-panel)', borderRight: '1px solid var(--s-line)' }}>
        <span className="shrink-0 w-5 h-5 rounded-md flex items-center justify-center" style={{ background: 'var(--s-raised)', color: 'var(--s-dim)' }}>
          <Captions className="w-3 h-3" />
        </span>
        <span className="flex-1 text-[11px] font-medium truncate" style={{ color: hidden ? 'var(--s-faint)' : undefined }}>Captions</span>
        <Btn
          icon
          size="sm"
          variant="ghost"
          className="st-cap-eye"
          pressed={!hidden}
          title={hidden ? 'Captions are hidden in the video: click to show' : 'Hide captions in the video'}
          aria-label={hidden ? 'Show captions' : 'Hide captions'}
          onClick={() => S().commit((d) => (d.captions = { ...d.captions, enabled: d.captions.enabled === false }))}
        >
          {hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        </Btn>
        <div className="st-seg" role="group" aria-label="Caption lane">
          <button type="button" aria-pressed={mode === 'sentences'} onClick={() => setLaneMode('sentences')} title="One block per line">Lines</button>
          <button type="button" aria-pressed={mode === 'words'} onClick={() => setLaneMode('words')} title="One block per word">Words</button>
        </div>
      </div>
      <div className={`st-cap-lane relative flex-1 ${selected ? 'selected' : ''}`} style={{ opacity: hidden ? 0.45 : 1 }}>
        {items.map((it, i) => {
          const GAP = 2;
          const w = Math.max(3, (it.end - it.start) * zoom - GAP);
          const textW = it.text.length * 6 + 11;
          const active = i === activeIndex;
          // too short to label: a slim bar (the word is in the tooltip); the spoken one always shows its text
          const tiny = !active && w < 20;
          const fade = !active && !tiny && textW > w;
          // the spoken word grows to fit its text, centred on its own time span
          const width = active ? Math.max(w, Math.min(textW, 260)) : w;
          const left = it.start * zoom + GAP / 2 - (width - w) / 2;
          return (
            <button
              key={i}
              type="button"
              title={it.text}
              className={`st-cap-block ${active ? 'active' : ''} ${tiny ? 'tiny' : ''} ${fade ? 'fade' : ''}`}
              style={{ left: Math.max(0, left), width }}
              onPointerDown={(e) => {
                e.stopPropagation();
                S().select([CAPTIONS_ID]);
                S().setPlaying(false);
                S().setTime(it.start + 0.001);
              }}
            >
              {tiny ? '' : it.text}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Preset sizes for the built-in shapes (in 1080p units). */
export const shapeDefaults = (id) => ({
  type: id, fill: id === 'line' ? '#ffffff' : '#ff6b35', strokeWidth: 0, anim: 'none',
  w: id === 'line' ? 600 : id === 'arrow' ? 420 : 300, h: id === 'line' ? 40 : id === 'arrow' ? 200 : 300,
});

/** Pen tool controls, shown in the Shape menu's tooltip. */
const PEN_KEYS = [
  ['Click', 'Add a corner'],
  ['Drag', 'Add a curve'],
  ['Click first point', 'Close the shape'],
  ['Enter', 'Finish'],
  ['Shift + Enter', 'Finish as an open line'],
  ['Backspace', 'Remove last point'],
  ['Esc', 'Cancel'],
];

/** A built-in shape drawn small, by the same code that draws it in the video. */
function ShapePreview({ id }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const W = 40, H = 28;
    c.width = W * dpr;
    c.height = H * dpr;
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, W / 2 * dpr, H / 2 * dpr);
    const d = shapeDefaults(id);
    // fit the shape's own proportions into the tile
    const k = Math.min((W - 8) / d.w, (H - 6) / d.h);
    drawShape(ctx, { ...d, fill: getComputedStyle(c).getPropertyValue('--s-accent').trim() || '#ff6b35' }, d.w * k, Math.max(d.h * k, id === 'line' ? 10 : 0));
  }, [id]);
  return <canvas ref={ref} style={{ width: 40, height: 28 }} aria-hidden="true" />;
}

/** Shapes: a built-in shape at the playhead, or draw your own with the pen tool. */
function ShapeButton() {
  const tool = useStudio((s) => s.canvasTool);
  const drawing = tool?.type === 'pen' && tool.mode === 'shape';
  const S = useStudio.getState;
  const startPen = () => {
    S().setCanvasTool({ type: 'pen', mode: 'shape' });
  };
  const open = (e) => {
    if (drawing) return S().setCanvasTool(null);
    openMenu(e, [
      { render: (close) => (
        <div className="st-shape-menu">
          <button type="button" className="st-shape-pen" onClick={() => (close(), startPen())}>
            <span className="st-shape-pen-icon"><PenTool className="w-4 h-4" /></span>
            <span className="flex flex-col items-start min-w-0 flex-1">
              <span className="font-semibold">Custom shape</span>
              <span className="st-shape-sub">Draw with the pen tool</span>
            </span>
            <span className="st-pen-info" tabIndex={0} aria-label="Pen tool controls" onClick={(ev) => ev.stopPropagation()}>
              <Info className="w-3.5 h-3.5" />
              <span className="st-pen-tip" role="tooltip">
                {PEN_KEYS.map(([k, v]) => (
                  <span key={k} className="st-pen-tip-row"><kbd>{k}</kbd><span>{v}</span></span>
                ))}
              </span>
            </span>
          </button>
          <div className="st-shape-title">Shapes</div>
          <div className="st-shape-grid">
            {SHAPES.map(([id, name]) => (
              <button key={id} type="button" className="st-shape-tile" title={`Add ${name.toLowerCase()} at the playhead`} onClick={() => {
                close();
                addClip('shape', { name, shape: shapeDefaults(id) });
              }}>
                <ShapePreview id={id} />
                <span>{name}</span>
              </button>
            ))}
          </div>
        </div>
      ) },
    ]);
  };
  return (
    <button type="button" className="st-ttool" data-on={drawing || undefined} aria-label={drawing ? 'Stop drawing' : 'Shape'} title={drawing ? 'Drawing a shape: click to stop' : 'Add a shape, or draw a custom one with the pen tool'} onClick={open}>
      {drawing ? <PenTool className="w-3.5 h-3.5" /> : <Shapes className="w-3.5 h-3.5" />}
    </button>
  );
}

function AddTrackButton({ compact, toolbar } = {}) {
  const t = useT();
  const add = (type) => useStudio.getState().commit((d) => ops.addTrack(d, type));
  const open = (e) => openMenu(e, [
    { label: 'Video track', onClick: () => add('video') },
    { label: 'Audio track', onClick: () => add('audio') },
  ]);
  if (toolbar) {
    return (
      <button type="button" className="st-ttool" aria-label="Add track" title="Add a new track (layer)" onClick={open}>
        <Plus className="w-3.5 h-3.5" />
      </button>
    );
  }
  return (
    <Btn size="sm" variant="ghost" title="Add a new track (layer)" onClick={open}>
      <Plus className="w-3.5 h-3.5" />{compact ? 'Track' : t('Add track')}
    </Btn>
  );
}

// true while the CTI is dragged on the ruler: the drag scrolls the lanes itself, so Playhead doesn't
let scrubbing = false;
// true while a finger drags a clip, trim or fade handle: the touch pan stays out of the way
let touchDragging = false;
// a long-press on touch screens fires `contextmenu` (Android): inside the timeline that would open
// the clip menu instead of picking the clip up, so it is ignored for touches (unless we open it ourselves)
let lastTouchAt = -1e9;
let allowTouchMenu = false;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') lastTouchAt = performance.now(); }, { capture: true, passive: true });
}
const touchMenuGuard = (e) => {
  if (allowTouchMenu || performance.now() - lastTouchAt > 1500) return;
  e.preventDefault();
  e.stopPropagation();
};
const EDGE = 40; // px from the lanes' edges where a scrub starts scrolling

// Shift held while placing the CTI: pull it onto the nearest clip in / out point within reach
const CTI_SNAP_PX = 14;
const snapCti = (t, shift) => {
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

function Ruler({ timeAt, duration, scrollRef, mobile }) {
  const zoom = useStudio((s) => s.zoom);
  const markers = useStudio((s) => s.doc.markers);
  const fps = useStudio((s) => s.doc.settings.fps);
  const selectedMarkerId = useStudio((s) => s.selectedMarkerId);
  const ref = useRef(null);
  const S = useStudio.getState;

  const unit = useStudio((s) => s.prefs.timeUnit);
  const total = Math.max(duration + 30, 60);
  const win = useDrawWindow(0, total * zoom);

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
    if (!c || !win) return;
    const [x0, x1] = win;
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
  }, [zoom, scale, fps, unit, win?.[0], win?.[1]]);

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
        <TimeReadout />
        <RenderButton />
      </div>
      <div className="st-ruler-area relative flex-1 cursor-pointer" style={{ background: 'var(--s-ruler)', borderBottom: '1px solid var(--s-line)' }} onPointerDown={onPointerDown}>
        <canvas ref={ref} className="absolute top-0 pointer-events-none" style={{ height: RULER_H }} />
        {/* Premiere-style render bar: green rendered, red / yellow needs rendering, grey plays live */}
        <RenderBar xOf={(t) => t * zoom} />
        <InOutBar zoom={zoom} timeAt={timeAt} />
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
            {zoom > 30 && <span className="absolute left-3 top-0 text-[10px] whitespace-nowrap" style={{ color: m.color }}>{m.label}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function InOutTools() {
  const has = useStudio((s) => !!(s.doc.workArea?.end > s.doc.workArea?.start));
  return (
    <div className="st-tgroup" role="group" aria-label="In and Out points">
      <button type="button" className="st-ttool st-inout-btn" title="Mark In at the playhead (I)" aria-label="Mark In" onClick={() => edit.markIn()}>{'{'}</button>
      <button type="button" className="st-ttool st-inout-btn" title="Mark Out at the playhead (O)" aria-label="Mark Out" onClick={() => edit.markOut()}>{'}'}</button>
      <button type="button" className="st-ttool st-inout-btn" title="In / Out options" aria-label="In and Out options" disabled={!has} onClick={(e) => openMenu(e, [
        { label: 'Lift In → Out (leave gap)', shortcut: ';', onClick: edit.lift },
        { label: 'Extract In → Out (close gap)', shortcut: "'", onClick: edit.extract },
        { label: 'Select clips In → Out', onClick: edit.selectInOut },
        '-',
        { label: 'Clear In and Out', shortcut: 'Alt+X', onClick: () => edit.clearInOut('both') },
      ])}><Brackets className="w-3.5 h-3.5" /></button>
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
function InOutShade({ zoom }) {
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
  const time = useStudio((s) => s.time);
  const fps = useStudio((s) => s.doc.settings.fps);
  const unit = useStudio((s) => s.prefs.timeUnit);
  const setUnit = (u) => useStudio.getState().setPref('timeUnit', u);
  return (
    <div className="flex items-center gap-2 w-full">
      <span className="flex-1 font-mono text-[11px] tabular-nums truncate" style={{ color: 'var(--s-accent)' }} title={unit === 'frames' ? `Frame ${frameAt(time, fps)} · ${formatTime(time, fps)}` : `${formatTime(time, fps)} · frame ${frameAt(time, fps)}`}>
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

function Playhead({ scrollRef, mobile }) {
  const time = useStudio((s) => s.time);
  const zoom = useStudio((s) => s.zoom);
  const playing = useStudio((s) => s.playing);
  const x = HEADER_W + time * zoom;
  const [scrollX, setScrollX] = useState(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const on = () => setScrollX(el.scrollLeft);
    on();
    el.addEventListener('scroll', on, { passive: true });
    return () => el.removeEventListener('scroll', on);
  }, [scrollRef]);

  // keep the CTI on screen when the time moves (playback, clicks, keys, jumps).
  // Only on time changes: a zoom anchored at the pointer may leave it off screen on purpose.
  const prevTime = useRef(time);
  useEffect(() => {
    const moved = prevTime.current !== time;
    prevTime.current = time;
    const el = scrollRef.current;
    // phones keep the playhead centred themselves; a ruler drag scrolls on its own
    if (!el || mobile || !moved || scrubbing) return;
    const lanesL = el.scrollLeft + HEADER_W, lanesR = el.scrollLeft + el.clientWidth;
    const lanesW = lanesR - lanesL;
    if (x >= lanesL && x <= lanesR - (playing ? EDGE : 0)) return;
    if (playing) el.scrollLeft = x - HEADER_W - EDGE; // page along with playback
    else if (x > lanesR && x - lanesR < lanesW / 2) el.scrollLeft += x - lanesR + EDGE; // just past the edge: nudge
    else if (x < lanesL && lanesL - x < lanesW / 2) el.scrollLeft -= lanesL - x + EDGE;
    else el.scrollLeft = x - HEADER_W - lanesW / 2; // far away: centre it
  }, [x, time, playing, scrollRef, mobile]);

  // scrolled under the sticky track headers: don't draw over them
  if (!mobile && x < scrollX + HEADER_W - 0.5) return null;
  return (
    <div className="absolute top-0 bottom-0 pointer-events-none z-40" style={{ left: x - 0.5, width: 1, background: 'var(--s-accent)' }}>
      {/* sticky, like the ruler it sits on: the browser keeps it in place while the tracks scroll,
          in the same frame as the ruler (moving it from a scroll handler lags and jitters) */}
      <div className="sticky top-0 h-0">
        <div className="absolute -left-[5px] top-0 w-[11px] h-[12px]" style={{ background: 'var(--s-accent)', clipPath: 'polygon(0 0,100% 0,100% 60%,50% 100%,0 60%)' }} />
      </div>
    </div>
  );
}

const NO_CLIPS = [];

/** The clips of each track (trackId -> clips); a track's list keeps its reference while its clips do. */
function useTrackClips(clips) {
  const cache = useRef(new Map());
  return useMemo(() => {
    const next = new Map();
    for (const c of clips) {
      let list = next.get(c.trackId);
      if (!list) next.set(c.trackId, (list = []));
      list.push(c);
    }
    for (const [id, list] of next) {
      const old = cache.current.get(id);
      if (old && old.length === list.length && old.every((c, i) => c === list[i])) next.set(id, old);
    }
    cache.current = next;
    return next;
  }, [clips]);
}

const TrackRow = memo(function TrackRow({ track, size, clips, mediaById, zoom, selection, onClipPointerDown, onLanePointerDown, highlighted }) {
  const h = trackHeight(track, size);
  return (
    <div className="flex" data-track-id={track.id} style={{ height: h, borderBottom: '1px solid var(--s-line)' }}>
      <TrackHeader track={track} height={h} size={size} />
      <div className="relative flex-1" style={{ background: highlighted ? 'var(--s-accent-soft)' : track.main ? 'rgba(255,255,255,0.025)' : undefined, opacity: track.hidden ? 0.45 : 1 }} onPointerDown={onLanePointerDown}>
        {clips.map((clip) => (
          <ClipView key={clip.id} clip={clip} media={mediaById.get(clip.mediaId)} zoom={zoom} selected={selection.includes(clip.id)} locked={track.locked} onPointerDown={onClipPointerDown} height={h} collapsed={!!track.collapsed} />
        ))}
        {track.type !== 'audio' && <TransitionBlocks clips={clips} zoom={zoom} selection={selection} locked={track.locked} />}
      </div>
    </div>
  );
});

function TrackHeader({ track, height, size }) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const S = useStudio.getState;
  const update = (changes) => S().commit((d) => Object.assign(d.tracks.find((x) => x.id === track.id), changes));
  // view-only changes (height, collapsed) aren't undo steps, but are saved with the project
  const setView = (changes) => S().mutate((d) => Object.assign(d.tracks.find((x) => x.id === track.id), changes));
  const toggleCollapsed = () => setView({ collapsed: !track.collapsed });
  // drag the bottom edge to make this one track taller or shorter (double-click: back to default)
  const startResize = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const y0 = e.clientY;
    const h0 = track.collapsed ? COLLAPSED_H : height;
    const k = TRACK_SIZES[size] || 1;
    S().checkpoint();
    const move = (ev) => {
      const h = Math.max(MIN_TRACK_H, Math.min(MAX_TRACK_H, h0 + ev.clientY - y0));
      setView({ collapsed: false, height: Math.round(h / k) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const audioish = track.type === 'audio' || track.type === 'video';
  // source patching (Premiere): V1 / A1 ... the track Source monitor edits go to. One target per type.
  const code = useStudio((s) => {
    const same = s.doc.tracks.filter((x) => x.type === track.type);
    const i = same.findIndex((x) => x.id === track.id);
    // V1 is the bottom video track (the main one), A1 the top audio track, as in Premiere
    return track.type === 'audio' ? `A${i + 1}` : `V${same.length - i}`;
  });
  const targeted = useStudio((s) => {
    const same = s.doc.tracks.filter((x) => x.type === track.type);
    const tgt = same.find((x) => x.target) || (track.type === 'video' ? same.find((x) => x.main) || same[same.length - 1] : same[0]);
    return tgt?.id === track.id;
  });
  const setTarget = () => S().commit((d) => d.tracks.forEach((x) => x.type === track.type && (x.target = x.id === track.id)));
  const menu = (e) =>
    openMenu(e, [
      { label: t('Rename'), onClick: () => setEditing(true) },
      { label: track.locked ? 'Unlock' : t('Lock'), onClick: () => update({ locked: !track.locked }) },
      track.type !== 'audio' && { label: track.hidden ? 'Show' : t('Hide'), onClick: () => update({ hidden: !track.hidden }) },
      audioish && { label: track.muted ? 'Unmute' : t('Mute'), onClick: () => update({ muted: !track.muted }) },
      { label: track.solo ? 'Unsolo' : t('Solo'), onClick: () => update({ solo: !track.solo }) },
      '-',
      { label: 'Add track above', onClick: () => S().commit((d) => ops.addTrack(d, track.type, d.tracks.findIndex((x) => x.id === track.id))) },
      { label: 'Add track below', onClick: () => S().commit((d) => ops.addTrack(d, track.type, d.tracks.findIndex((x) => x.id === track.id) + 1)) },
      '-',
      { label: t('Move up'), onClick: () => S().commit((d) => ops.moveTrack(d, track.id, -1)) },
      { label: t('Move down'), onClick: () => S().commit((d) => ops.moveTrack(d, track.id, 1)) },
      { label: 'Select all clips on track', onClick: () => S().select(S().doc.clips.filter((c) => c.trackId === track.id).map((c) => c.id)) },
      '-',
      { label: track.collapsed ? 'Expand track' : 'Collapse track', onClick: toggleCollapsed },
      track.height && { label: 'Reset track height', onClick: () => setView({ height: null }) },
      '-',
      { label: t('Remove track'), disabled: track.main, onClick: () => S().commit((d) => ops.removeTrack(d, track.id)) },
    ]);
  return (
    <div
      className="st-track-head sticky left-0 z-20 shrink-0 flex items-center gap-0 px-1.5"
      style={{ width: HEADER_W, height, background: 'var(--s-panel)', borderRight: '1px solid var(--s-line)' }}
      onContextMenu={menu}
    >
      {(track.type === 'video' || track.type === 'audio') && (
        <button type="button" className="st-track-target" aria-pressed={targeted} title={`${code}: ${targeted ? 'Source monitor edits land on this track' : 'Click to send Source monitor edits to this track'}`} onClick={setTarget}>{code}</button>
      )}
      <button type="button" className="st-track-fold" title={track.collapsed ? 'Expand track' : 'Collapse track'} aria-label={track.collapsed ? 'Expand track' : 'Collapse track'} aria-expanded={!track.collapsed} onClick={toggleCollapsed}>
        {track.collapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
      </button>
      <div className="flex-1 min-w-0" onDoubleClick={() => setEditing(true)}>
        {editing ? (
          <input
            autoFocus
            className="st-input"
            style={{ height: 22 }}
            defaultValue={track.name}
            onBlur={(e) => {
              update({ name: e.target.value || track.name });
              setEditing(false);
            }}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        ) : (
          <div className="flex items-center gap-1.5 min-w-0 text-[11px] font-medium" title={`${track.name} — double-click to rename`}>
            <TrackIcon type={track.type} main={track.main} />
            <span className="truncate">{track.name}</span>
          </div>
        )}
      </div>
      <Btn icon size="sm" variant="ghost" title={track.locked ? 'Unlock track' : 'Lock track'} onClick={() => update({ locked: !track.locked })}>
        {track.locked ? <Lock className="w-3.5 h-3.5" /> : <LockOpen className="w-3.5 h-3.5 opacity-50" />}
      </Btn>
      {track.type !== 'audio' && (
        <Btn icon size="sm" variant="ghost" title={track.hidden ? 'Show track' : 'Hide track'} onClick={() => update({ hidden: !track.hidden })}>
          {track.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5 opacity-60" />}
        </Btn>
      )}
      {audioish && (
        <Btn icon size="sm" variant="ghost" title={track.muted ? 'Unmute track' : 'Mute track'} onClick={() => update({ muted: !track.muted })}>
          {track.muted ? <VolumeX className="w-3.5 h-3.5" style={{ color: 'var(--s-danger)' }} /> : <Volume2 className="w-3.5 h-3.5 opacity-60" />}
        </Btn>
      )}
      <Btn icon size="sm" variant="ghost" className="st-secondary" pressed={track.solo} title="Solo track" onClick={() => update({ solo: !track.solo })}>
        <Headphones className="w-3.5 h-3.5" />
      </Btn>
      <Btn icon size="sm" variant="ghost" className="st-secondary" title="Track options" onClick={menu}>
        <MoreHorizontal className="w-3.5 h-3.5" />
      </Btn>
      <div className="st-track-resize" title="Drag to resize the track · double-click to reset" onPointerDown={startResize} onDoubleClick={() => setView({ height: null, collapsed: false })} />
    </div>
  );
}

function TrackIcon({ type, main }) {
  const Icon = type === 'audio' ? AudioLines : main ? Film : Layers;
  return (
    <span className="shrink-0 w-5 h-5 rounded-md flex items-center justify-center" style={{ background: main ? 'var(--s-accent-soft)' : 'var(--s-raised)', color: main ? 'var(--s-accent-text)' : 'var(--s-dim)' }}>
      <Icon className="w-3 h-3" />
    </span>
  );
}

// keeps unticked rows lined up with ticked ones
const NoIcon = (props) => <span {...props} />;

// Premiere / After Effects style Transform submenu; a tick marks the clip's current fit
function transformItems(clip) {
  const fittable = ['video', 'image', 'gif', 'lottie'].includes(clip.kind);
  const fit = clip.fit || 'contain';
  const t = (cmd) => () => edit.transform(cmd);
  const fitItem = (label, mode, cmd, shortcut) => ({ label, icon: fit === mode ? Check : NoIcon, onClick: t(cmd), shortcut });
  return [
    fittable && fitItem('Fit to frame', 'contain', 'fitFrame'),
    fittable && fitItem('Fill frame', 'cover', 'fillFrame'),
    fittable && fitItem('Fit to frame width', 'width', 'fitWidth'),
    fittable && fitItem('Fit to frame height', 'height', 'fitHeight'),
    fittable && fitItem('Stretch to frame', 'fill', 'stretch'),
    fittable && clip.mediaId && { label: 'Actual size (100%)', icon: NoIcon, onClick: t('actualSize') },
    fittable && '-',
    { label: 'Center', icon: NoIcon, onClick: t('center') },
    '-',
    { label: 'Flip horizontal', icon: clip.transform?.flipH ? Check : NoIcon, onClick: t('flipH') },
    { label: 'Flip vertical', icon: clip.transform?.flipV ? Check : NoIcon, onClick: t('flipV') },
    '-',
    { label: 'Rotate 90° clockwise', icon: NoIcon, onClick: t('rotateCW') },
    { label: 'Rotate 90° counter-clockwise', icon: NoIcon, onClick: t('rotateCCW') },
    { label: 'Rotate 180°', icon: NoIcon, onClick: t('rotate180') },
    '-',
    { label: 'Reset transform', icon: NoIcon, onClick: t('reset') },
  ];
}

/** "Show on clip": one property's value as a line over the clip (tracks 48px and taller). */
function showOnClipItems(clip) {
  const S = useStudio.getState;
  const cur = S().clipLine?.clipId === clip.id ? S().clipLine.prop : null;
  const media = S().doc.media.find((m) => m.id === clip.mediaId);
  const mark = (on) => (on ? '✓  ' : '    ');
  return [
    { label: `${mark(!cur)}None`, onClick: () => S().setClipLine(null) },
    ...lineChoices(clip, media).map((p) => ({ label: `${mark(cur === p.id)}${p.label}`, onClick: () => S().setClipLine({ clipId: clip.id, prop: p.id }) })),
  ];
}

function clipMenu(e, clip) {
  const S = useStudio.getState;
  if (!S().selection.includes(clip.id)) S().select(ops.groupOf(S().doc, clip.id));
  const sel = S().selection;
  openMenu(e, [
    { label: 'Split at playhead', shortcut: 'S', onClick: edit.split },
    { label: 'Copy', shortcut: 'Ctrl+C', onClick: edit.copy },
    { label: 'Cut', shortcut: 'Ctrl+X', onClick: edit.cut },
    { label: 'Paste', shortcut: 'Ctrl+V', onClick: edit.paste, disabled: !S().clipboard },
    { label: 'Duplicate', shortcut: 'Ctrl+D', onClick: edit.duplicate },
    '-',
    { label: 'Delete', shortcut: 'Del', onClick: () => edit.delete(false) },
    { label: 'Ripple delete', shortcut: 'Shift+Del', onClick: () => edit.delete(true) },
    '-',
    sel.length > 1 && { label: 'Group', shortcut: 'Ctrl+G', onClick: edit.group },
    clip.groupId && { label: 'Ungroup', shortcut: 'Ctrl+Shift+G', onClick: edit.ungroup },
    { label: sel.length > 1 ? 'Make compound clip' : 'Make compound clip from this clip', onClick: edit.compound },
    clip.kind === 'compound' && { label: 'Open compound clip', shortcut: 'Double-click', onClick: () => edit.openCompound(clip.id) },
    clip.kind === 'compound' && { label: 'Break apart compound clip', onClick: edit.breakCompound },
    clip.hidden && { label: 'Show layer (hidden in Advanced mode)', onClick: () => edit.updateClip(clip.id, (c) => (c.hidden = false)) },
    clip.kind === 'video' && !clip.audioDetached && { label: 'Detach audio', onClick: edit.detachAudio },
    clip.kind === 'video' && { label: 'Freeze frame at playhead', onClick: edit.freezeFrame },
    ['video', 'audio'].includes(clip.kind) && { label: clip.reverse ? 'Play forward' : 'Reverse', onClick: () => edit.updateClip(clip.id, (c) => (c.reverse = !c.reverse)) },
    '-',
    clip.kind !== 'audio' && { label: 'Transform', items: transformItems(clip) },
    { label: 'Label colour', swatches: LABEL_COLORS, value: clip.label ?? null, onPick: (c) => edit.setLabel(c) },
    '-',
    clip.kind !== 'audio' && { label: 'Add default transition (T)', onClick: edit.defaultTransition },
    (clip.transitionIn || clip.transitionOut) && { label: 'Remove transitions', onClick: () => edit.updateClip(clip.id, (c) => ((c.transitionIn = null), (c.transitionOut = null))) },
    (fadeOf(clip, 'in') || fadeOf(clip, 'out')) && { label: 'Remove fades', onClick: () => edit.updateClip(clip.id, (c) => (setFade(c, 'in', 0), setFade(c, 'out', 0))) },
    '-',
    { label: 'Copy keyframes', onClick: edit.copyKeyframes, disabled: !Object.keys(clip.keyframes || {}).length },
    { label: 'Paste keyframes', onClick: edit.pasteKeyframes, disabled: !S().keyframeClipboard },
    { label: 'Show on clip', items: showOnClipItems(clip) },
    { label: 'Copy colour', onClick: edit.copyColor },
    { label: 'Paste colour', onClick: edit.pasteColor, disabled: !S().colorClipboard },
  ]);
}

const ClipView = memo(function ClipView({ clip, media, zoom, selected, locked, onPointerDown, height, collapsed }) {
  const left = clip.start * zoom;
  const w = Math.max(2, clip.duration * zoom);
  const labelColor = clip.label || media?.label || null;
  const color = labelColor || KIND_COLORS[clip.kind] || '#444';
  const fin = fadeOf(clip, 'in') * zoom;
  const fout = fadeOf(clip, 'out') * zoom;
  const label =
    clip.kind === 'text' ? clip.text.content.split('\n')[0]
    : clip.kind === 'sticker' ? `${clip.sticker?.value || ''}`
    : clip.kind === 'shape' ? (clip.name || `Shape: ${clip.shape?.type}`)
    : clip.kind === 'motion' ? (clip.motion?.type === 'region' ? `Region: ${(clip.motion.highlights || []).map((h) => h.label || h.name).filter(Boolean).join(', ') || 'map'}` : clip.motion?.type === 'map' ? `Map: ${(clip.motion.stops || []).map((s) => s.name).filter(Boolean).join(' → ') || 'route'}` : clip.name || 'Motion graphic')
    : clip.kind === 'adjustment' ? 'Adjustment layer'
    : clip.kind === 'overlay' ? `Overlay: ${clip.overlay}`
    : clip.name || media?.name || clip.kind;
  const badges = [];
  if (clip.speed !== 1 && !clip.freeze) badges.push(`${Math.round(clip.speed * 100) / 100}x`);
  if (clip.ramp) badges.push('ramp');
  if (!clip.freeze && clip.interp === 'flow') badges.push('flow');
  else if (!clip.freeze && clip.interp === 'blend') badges.push('blend');
  if (clip.reverse) badges.push('◀');
  if (clip.freeze) badges.push('❄');
  if (clip.color?.filter || clip.color?.lutId) badges.push('🎨');
  if (clip.groupId) badges.push('⛓');
  // the preview plays a light copy of this clip
  if (media?.type === 'video' && media.proxy === 'ready') badges.push('proxy');
  if (clip.cutout) badges.push('AI');
  // Resolve-style layout: a name bar on top, the picture under it, the sound in its own strip at the bottom
  const H = height - 6;
  const hasWave = clip.kind === 'audio' || (clip.kind === 'video' && media?.hasAudio && !clip.audioDetached);
  const bodyH = collapsed ? 0 : Math.max(0, H - CLIP_HEAD_H);
  // short tracks have room for one thing: the picture for video, the sound for audio
  const thin = bodyH < 26;
  const waveH = clip.kind === 'audio' ? bodyH : hasWave && !thin ? Math.max(12, Math.round(bodyH * 0.36)) : 0;
  const picH = clip.kind === 'audio' ? 0 : bodyH - waveH;
  // keyframes: a diamond row along the bottom (the selected clip, or every clip), else a tiny ◆ in the header
  const kfShow = useStudio((s) => s.prefs.kfShow || 'selected');
  const keyed = animatedKeys(clip).length > 0;
  const keyRow = keyed && bodyH >= KEY_ROW_H && (kfShow === 'all' || (kfShow === 'selected' && selected));
  const lineProp = useStudio((s) => (s.clipLine?.clipId === clip.id ? s.clipLine.prop : null));
  return (
    <div
      className={`st-clip kind-${clip.kind} ${selected ? 'selected' : ''} ${collapsed || bodyH < 6 ? 'collapsed' : ''}`}
      data-clip-id={clip.id}
      style={{
        left, width: w,
        background: clip.kind === 'placeholder' ? 'repeating-linear-gradient(45deg,#3f3f46 0 8px,#52525b 8px 16px)' : undefined,
        '--clip-c': color,
        cursor: locked ? 'not-allowed' : undefined,
        // switched off in Advanced mode (eye), e.g. a track matte's source
        opacity: clip.hidden ? 0.5 : undefined,
      }}
      onPointerDown={(e) => onPointerDown(e, clip, 'move')}
      onContextMenu={(e) => clipMenu(e, clip)}
      onDoubleClick={() => (clip.kind === 'compound' ? edit.openCompound(clip.id) : clip.kind === 'text' ? editTextOnCanvas(clip.id) : undefined)}
      title={`${label} · ${formatTime(clip.duration)}`}
    >
      <div className="clip-head">
        {keyed && !keyRow && <KeyMark />}
        {(clip.effects?.length > 0 || clip.gfx?.length > 0) && <FxBadge clip={clip} />}
        <span className="label">
          {label}
          {badges.length > 0 && <span className="ml-1.5 opacity-75 font-normal">{badges.join(' · ')}</span>}
        </span>
      </div>
      {clip.kind === 'video' && media && picH >= 6 && <Filmstrip clip={clip} media={media} zoom={zoom} left={left} width={w} height={picH} top={CLIP_HEAD_H} />}
      {(clip.kind === 'image' || clip.kind === 'gif') && media?.thumb && (
        <div className="absolute left-0 right-0 bottom-0" style={{ top: CLIP_HEAD_H, backgroundImage: `url(${media.thumb})`, backgroundSize: 'auto 100%', backgroundRepeat: 'repeat-x' }} />
      )}
      {hasWave && waveH >= 6 && (
        <div className="clip-wave" style={{ height: waveH }}>
          <Waveform clip={clip} zoom={zoom} left={left} width={w} height={waveH} />
        </div>
      )}
      {(fin > 0 || fout > 0) && (
        // the opacity / volume ramp, like Resolve's fade curves
        <svg className="absolute inset-0 pointer-events-none z-[2]" width={w} height={height - 6} preserveAspectRatio="none">
          {fin > 0 && <path d={`M0 ${height - 6} L${fin} 0 L0 0 Z`} fill="rgba(0,0,0,0.38)" />}
          {fin > 0 && <line x1="0" y1={height - 6} x2={fin} y2="0" stroke="rgba(255,255,255,0.8)" strokeWidth="1.2" />}
          {fout > 0 && <path d={`M${w} ${height - 6} L${w - fout} 0 L${w} 0 Z`} fill="rgba(0,0,0,0.38)" />}
          {fout > 0 && <line x1={w} y1={height - 6} x2={w - fout} y2="0" stroke="rgba(255,255,255,0.8)" strokeWidth="1.2" />}
        </svg>
      )}
      {!locked && clip.kind !== 'adjustment' && w > 30 && (
        <>
          <div className="fade-h" title="Drag to fade in" style={{ left: Math.min(w - 10, Math.max(2, fin - 4)) }} onPointerDown={(e) => onPointerDown(e, clip, 'fade-in')} />
          <div className="fade-h" title="Drag to fade out" style={{ left: Math.max(2, Math.min(w - 10, w - fout - 4)) }} onPointerDown={(e) => onPointerDown(e, clip, 'fade-out')} />
        </>
      )}
      {lineProp && height >= 48 && !collapsed && (
        <ValueLine clip={clip} prop={lineProp} zoom={zoom} width={w} top={CLIP_HEAD_H} height={bodyH - (keyRow ? KEY_ROW_H : 0)} locked={locked} />
      )}
      {keyRow && <KeyRow clip={clip} zoom={zoom} width={w} left={left} locked={locked} onEdge={locked ? null : (e, mode) => onPointerDown(e, clip, mode)} />}
      {!locked && (
        <>
          <div className="trim l" style={{ left: 0 }} onPointerDown={(e) => onPointerDown(e, clip, 'trim-start')} />
          <div className="trim r" style={{ right: 0 }} onPointerDown={(e) => onPointerDown(e, clip, 'trim-end')} />
        </>
      )}
    </div>
  );
});

/**
 * Transitions as blocks on the timeline: on a cut, or at a clip's own start / end.
 * Stretch them as in Premiere: drag either edge (the other one stays put, so the transition can sit
 * before, on or after the cut), drag the middle to slide it across the cut, double-click to centre it.
 */
function TransitionBlocks({ clips, zoom, selection, locked }) {
  const S = useStudio.getState;
  const [live, setLive] = useState(null); // { id, d } while stretching: shows the length
  // adjustment layers sit on the same tracks as media but never take part in transitions
  const sorted = clips.filter((c) => c.kind !== 'adjustment').sort((a, b) => a.start - b.start);
  const blocks = [];
  sorted.forEach((c, i) => {
    const prev = sorted[i - 1];
    const next = sorted[i + 1];
    const cutBefore = prev && Math.abs(clipEnd(prev) - c.start) < 0.05;
    if (c.transitionIn?.type) {
      const d = c.transitionIn.duration;
      const win = transitionWindow(c.start, c.transitionIn);
      blocks.push({ clip: c, prev: cutBefore ? prev : null, side: 'in', kind: cutBefore ? 'cut' : 'solo', from: cutBefore ? win.from : c.start, d, at: win.at, type: c.transitionIn.type });
    }
    const cutAfter = next && Math.abs(next.start - clipEnd(c)) < 0.05 && next.transitionIn?.type;
    if (c.transitionOut?.type && !cutAfter) blocks.push({ clip: c, side: 'out', kind: 'solo', from: clipEnd(c) - c.transitionOut.duration, d: c.transitionOut.duration, type: c.transitionOut.type });
  });
  const key = (b) => (b.side === 'in' ? 'transitionIn' : 'transitionOut');
  const round = (v) => Math.round(v * 100) / 100;
  const timeAt = (e, ev) => {
    const r = e.target.closest('[data-track-id]').querySelector('.relative').getBoundingClientRect();
    return (ev.clientX - r.left) / S().zoom;
  };
  // the fps grid, so stretched edges land on frames
  const snap = (t) => {
    const fps = S().doc.settings.fps || 30;
    return Math.round(t * fps) / fps;
  };
  const write = (b, changes) => S().mutate((doc) => {
    const c = doc.clips.find((x) => x.id === b.clip.id);
    if (c?.[key(b)]) c[key(b)] = { ...c[key(b)], ...changes };
  });
  const track = (e, b, onMove) => {
    e.stopPropagation();
    e.preventDefault();
    if (locked) return;
    S().select([b.clip.id]);
    let started = false;
    const x0 = e.clientX;
    const move = (ev) => {
      if (!started) {
        if (Math.abs(ev.clientX - x0) < 3) return;
        S().checkpoint();
        started = true;
      }
      onMove(snap(timeAt(e, ev)));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setLive(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const cut = (b) => b.clip.start;
  // how far a cut transition may reach into each clip
  const reach = (b) => ({ before: b.prev ? b.prev.duration : 0, after: b.clip.duration });
  const resize = (e, b, edge) =>
    track(e, b, (t) => {
      let d;
      let at = b.at;
      if (b.kind === 'cut') {
        const { before, after } = reach(b);
        const lo = b.from, hi = b.from + b.d;
        // the dragged edge moves, the other stays
        let from = edge === 'l' ? Math.min(t, hi - 0.1) : lo;
        let to = edge === 'r' ? Math.max(t, lo + 0.1) : hi;
        from = Math.max(from, cut(b) - before);
        to = Math.min(to, cut(b) + after);
        // a cut transition always touches the cut
        from = Math.min(from, cut(b));
        to = Math.max(to, cut(b));
        d = Math.max(0.1, to - from);
        at = d ? Math.max(0, Math.min(1, (cut(b) - from) / d)) : 0.5;
        write(b, { duration: round(d), at: Math.round(at * 1000) / 1000 });
      } else {
        d = b.side === 'in' ? t - b.clip.start : clipEnd(b.clip) - t;
        d = Math.max(0.1, Math.min(b.clip.duration * 0.5, d));
        write(b, { duration: round(d) });
      }
      setLive({ id: `${b.clip.id}:${b.side}`, d: round(d), at });
    });
  // drag the middle of a cut transition: slide it across the cut, same length
  const slide = (e, b) => {
    if (b.kind !== 'cut') {
      e.stopPropagation();
      S().select([b.clip.id]);
      return;
    }
    const grab = timeAt(e, e) - b.from;
    track(e, b, (t) => {
      const { before, after } = reach(b);
      let from = t - grab;
      from = Math.max(cut(b) - b.d, Math.min(cut(b), from));
      from = Math.max(from, cut(b) - before);
      if (from + b.d > cut(b) + after) from = cut(b) + after - b.d;
      const at = Math.max(0, Math.min(1, (cut(b) - from) / b.d));
      write(b, { at: Math.round(at * 1000) / 1000 });
      setLive({ id: `${b.clip.id}:${b.side}`, d: b.d, at });
    });
  };
  const ALIGN_NAMES = [[0, 'Start at cut'], [0.5, 'Centre at cut'], [1, 'End at cut']];
  const menu = (e, b) =>
    openMenu(e, [
      // just the current transition's pack: the inspector and the Transitions panel list all of them
      ...TRANSITIONS.filter((x) => x.cat === (TRANSITIONS.find((y) => y.id === b.type)?.cat || 'basic')).map((x) => ({ label: `${x.id === b.type ? '✓  ' : '    '}${x.name}`, onClick: () => edit.updateClip(b.clip.id, (c) => (c[key(b)] = { ...c[key(b)], type: x.id })) })),
      '-',
      ...(b.kind === 'cut' ? [
        ...ALIGN_NAMES.map(([at, label]) => ({ label: `${Math.abs(b.at - at) < 0.01 ? '✓  ' : '    '}${label}`, onClick: () => edit.updateClip(b.clip.id, (c) => (c[key(b)] = { ...c[key(b)], at })) })),
        '-',
      ] : []),
      ...[0.25, 0.5, 1, 1.5, 2].map((d) => ({ label: `${Math.abs(b.d - d) < 0.01 ? '✓  ' : '    '}Length ${d}s`, onClick: () => edit.updateClip(b.clip.id, (c) => (c[key(b)] = { ...c[key(b)], duration: Math.min(d, b.kind === 'cut' ? Math.min(c.duration, b.prev?.duration ?? c.duration) : c.duration / 2) })) })),
      '-',
      { label: 'Use as default transition', onClick: () => S().setPref('defaultTransition', { type: b.type, duration: b.d }) },
      { label: 'Remove transition', onClick: () => edit.updateClip(b.clip.id, (c) => (c[key(b)] = null)) },
    ]);
  return blocks.map((b) => {
    const name = TRANSITIONS.find((x) => x.id === b.type)?.name || b.type;
    const w = Math.max(14, b.d * zoom);
    const on = selection.includes(b.clip.id);
    const id = `${b.clip.id}:${b.side}`;
    const now = live?.id === id ? live : null;
    const alignName = b.kind === 'cut' ? (b.at < 0.02 ? 'starts at the cut' : b.at > 0.98 ? 'ends at the cut' : Math.abs(b.at - 0.5) < 0.02 ? 'centred on the cut' : `${Math.round(b.at * 100)}% before the cut`) : '';
    return (
      <div
        key={id}
        className={`st-trans ${on ? 'on' : ''} ${b.kind} ${now ? 'live' : ''}`}
        style={{ left: b.from * zoom + (b.kind === 'cut' ? 0 : b.side === 'in' ? 1 : -1), width: w }}
        title={`${name} · ${b.d.toFixed(2)}s${alignName ? ` · ${alignName}` : ''}\nDrag an edge to stretch it${b.kind === 'cut' ? ', drag the middle to slide it across the cut, double-click to centre it' : ''}. Right-click for options.`}
        onPointerDown={(e) => slide(e, b)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (b.kind === 'cut' && !locked) edit.updateClip(b.clip.id, (c) => (c[key(b)] = { ...c[key(b)], at: 0.5 }));
        }}
        onContextMenu={(e) => menu(e, b)}
      >
        <span className="st-trans-edge l" onPointerDown={(e) => resize(e, b, 'l')} />
        {b.kind === 'cut' && <span className="st-trans-cut" style={{ left: `${b.at * 100}%` }} />}
        {now ? (
          <span className="st-trans-live">{now.d.toFixed(2)}s</span>
        ) : w > 54 ? (
          <span className="truncate px-1">{name}{w > 110 ? ` · ${b.d.toFixed(1)}s` : ''}</span>
        ) : (
          <ArrowRightLeft className="w-3 h-3 shrink-0" />
        )}
        <span className="st-trans-edge r" onPointerDown={(e) => resize(e, b, 'r')} />
      </div>
    );
  });
}

/**
 * The fx badge on a clip with effects: purple while any is on, grey when all are off. Click: Effect
 * Controls on its effects; right-click: switch them on / off, copy, paste, remove all.
 */
function FxBadge({ clip }) {
  const list = [...(clip.effects || []).map((e) => ['fx', e]), ...(clip.gfx || []).map((e) => ['gfx', e])];
  const on = !clip.fxOff && list.some(([, e]) => e.enabled !== false);
  const nameOf = (kind, e) => (kind === 'gfx' ? GFX_BY_TYPE[e.type]?.name : EFFECTS.find((x) => x.type === e.type)?.name) || e.type;
  const first = list[0];
  const menu = (e) => openMenu(e, [
    ...list.map(([kind, fx]) => ({ label: `${fx.enabled !== false ? '✓  ' : '    '}${nameOf(kind, fx)}`, onClick: () => setEffectOn(clip.id, kind, fx.id, fx.enabled === false) })),
    '-',
    { label: 'Open in Effect Controls', onClick: () => openEffectControls(clip.id, first && `${first[0]}:${first[1].id}`) },
    { label: 'Copy effects', onClick: () => copyEffects(clip) },
    { label: 'Paste effects', disabled: !hasEffectsClipboard(), onClick: () => pasteEffects(clip.id) },
    { label: 'Remove all effects', danger: true, onClick: () => removeAllEffects(clip.id) },
  ]);
  return (
    <button type="button" className="st-fxbadge" data-on={on || undefined} title={`${list.length} effect${list.length > 1 ? 's' : ''}${on ? '' : ' (off)'}: click to edit, right-click for more`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        openEffectControls(clip.id, first && `${first[0]}:${first[1].id}`);
      }}
      onContextMenu={(e) => {
        e.stopPropagation();
        menu(e);
      }}>fx</button>
  );
}

function Filmstrip({ clip, media, zoom, left, width, height, top = 0 }) {
  const ref = useRef(null);
  const strip = useThumbs(media);
  const count = strip?.frames.length || 0;
  const win = useDrawWindow(left, width);
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c || !win || !strip?.frames.length) return;
    const [x0, x1] = win;
    c.width = x1 - x0;
    c.height = height;
    const ctx = c.getContext('2d');
    const tileW = Math.max(16, (strip.frames[0].width / strip.frames[0].height) * height);
    // tiles stay anchored to the clip, so scrolling never shifts them
    for (let x = Math.floor(x0 / tileW) * tileW; x < x1; x += tileW) {
      const local = (x + tileW / 2) / zoom;
      const img = thumbAt(strip, sourceTimeAt(clip, Math.min(local, clip.duration)));
      if (!img) continue;
      // crop each frame to cover its tile so frames never stretch
      const iw = img.width, ih = img.height;
      const k = Math.max(tileW / iw, height / ih);
      const sw = tileW / k, sh = height / k;
      ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x - x0, 0, tileW, height);
      // a hairline between frames, like Resolve's filmstrip
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(Math.round(x - x0), 0, 1, height);
    }
  }, [strip, count, win?.[0], win?.[1], height, zoom, clip.in, clip.speed, clip.reverse, clip.freeze, clip.ramp, clip.duration]);
  if (!win) return null;
  return <canvas ref={ref} className="absolute pointer-events-none" style={{ top, left: win[0], width: win[1] - win[0], height }} />;
}

function Waveform({ clip, zoom, left, width, height }) {
  const ref = useRef(null);
  const peaks = usePeaks(clip.mediaId);
  const win = useDrawWindow(left, width);
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c || !win || !peaks?.length) return;
    const [x0, x1] = win;
    c.width = x1 - x0;
    c.height = height;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#5fcf8f';
    const vol = Math.min(2, clip.audio?.volume ?? 1);
    for (let x = x0; x < x1; x++) {
      const a = sourceTimeAt(clip, x / zoom);
      const b = sourceTimeAt(clip, (x + 1) / zoom);
      let i0 = Math.floor(Math.min(a, b) * PEAKS_PER_SECOND);
      const i1 = Math.max(i0 + 1, Math.ceil(Math.max(a, b) * PEAKS_PER_SECOND));
      let m = 0;
      for (; i0 < i1 && i0 < peaks.length; i0++) m = Math.max(m, peaks[i0]);
      // centred around a midline, as editors draw audio
      const hh = Math.max(1, Math.min(1, m * vol) * (height - 2));
      ctx.fillRect(x - x0, Math.round((height - hh) / 2), 1, hh);
    }
  }, [peaks, win?.[0], win?.[1], height, zoom, clip.in, clip.speed, clip.reverse, clip.ramp, clip.duration, clip.audio?.volume, clip.kind]);
  if (!win) return null;
  return <canvas ref={ref} className="absolute bottom-0 pointer-events-none" style={{ left: win[0], width: win[1] - win[0], height }} />;
}

export { EFFECTS, FILTERS };
