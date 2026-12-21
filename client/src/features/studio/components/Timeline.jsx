'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useOpenStudio as useStudio, mediaResolver, ZOOM_MAX, ZOOM_MIN } from '../store';
import { clipEnd, clipsOnTrack, fitsTrack, sourceLength, timelineEnd, formatTime, projectDuration } from '../model';
import * as ops from '../ops';
import { addMedia, dropOnClip, edit, importFiles, openEffectControls } from '../actions';
import { useT } from '../i18n';
import { applyItem, itemByKey } from './effects/library';
import { haptic } from '../../platform';
import { HEADER_W, setFade, MEDIA_MIME, COMP_MIME, TRANSITION_MIME, EFFECT_MIME, FILTER_MIME } from './timeline/shared';
import { openMenu } from './ui';
import { CompBar } from './CompBar';
import { TimelineToolbar, AddLaneButton, AddTrackButton, phoneTimelineItems } from './timeline/Toolbar';
import { CaptionLane, NO_CLIPS, useTrackClips, TrackRow } from './timeline/Tracks';
import { snapCti, Ruler, InOutShade, Playhead } from './timeline/Ruler';
export { setTrackHeaderWidth, setTimelineDensity, KIND_COLORS, LABEL_COLORS, setFade, MEDIA_MIME, TRANSITION_MIME, EFFECT_MIME, FILTER_MIME } from './timeline/shared';
export { shapeDefaults } from './timeline/Toolbar';
export { EFFECTS, FILTERS } from '../engine/catalog';
/** mobile: centred playhead, touch panning. bare: no toolbar (the portrait phone editor has its own controls). */
export function Timeline({ mobile = false, bare = false } = {}) {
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
      if (touchDragging) return; // a drag near the edge scrolls the lanes; the time is not theirs then
      const s = S();
      // our own follow() scroll: nothing to do
      if (Math.abs(el.scrollLeft - s.time * s.zoom) < 1) return;
      lastUser = performance.now();
      if (s.playing) s.setPlaying(false);
      s.scrubTo(el.scrollLeft / s.zoom);
    };
    const unsub = useStudio.subscribe((st, prev) => {
      if (st.time === prev.time && st.zoom === prev.zoom) return;
      if (touchDragging) return; // trimming shows the edge in the preview, with the lanes standing still
      // while the finger is moving the timeline, let it lead
      if (!st.playing && st.zoom === prev.zoom && performance.now() - lastUser < 250) return;
      follow();
    });
    // after a swipe the time may have snapped to a frame or stopped at an end: move the tracks to it
    let settle = 0;
    const settleSoon = () => {
      clearTimeout(settle);
      settle = setTimeout(() => {
        lastUser = 0;
        follow();
      }, 120);
    };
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
        if (!fling) settleSoon();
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
      else if (pan?.axis === 'x') settleSoon();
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
      clearTimeout(settle);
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
    if (mobile) S().setPlaying(false);
    const s = S();
    const track = s.doc.tracks.find((x) => x.id === clip.trackId);
    if (track?.locked) return;
    // Razor: cut this clip where it was clicked (Shift: every unlocked track there)
    if (tlTool === 'razor') {
      const at = snap(timeAt(e.clientX), snapTargets([])).value;
      s.commit((d) => ops.splitAt(d, at, e.shiftKey ? null : ops.linkedOf(d, clip.id)));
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
    if (!already) s.select(ops.linkedOf(s.doc, clip.id), additive);
    const ids = [...new Set((already || additive ? [...S().selection, clip.id] : [clip.id]).flatMap((id) => ops.linkedOf(s.doc, id)))].filter((id) =>
      S().doc.clips.some((c) => c.id === id && !s.doc.tracks.find((x) => x.id === c.trackId)?.locked),
    );
    const orig = Object.fromEntries(s.doc.clips.filter((c) => ids.includes(c.id)).map((c) => [c.id, { start: c.start, trackId: c.trackId }]));
    // trims replay from the clips as they were at pointer-down. Applying each move on top of the last
    // one compounds: a start trim on the magnetic track snaps the clip back left, so the next move
    // measured from there trimmed (and shifted `in`) again and again.
    const baseClips = mode.startsWith('trim') ? structuredClone(s.doc.clips) : null;
    const startX = e.clientX;
    let moved = false;
    // phones: holding near a side edge scrolls the lanes, and a trim shows its edge in the preview
    const scroller = mobile ? scrollRef.current : null;
    const scroll0 = scroller?.scrollLeft || 0;
    const time0 = s.time;
    const view = scroller?.getBoundingClientRect();
    let lastEv = null, edgeRaf = 0, showRaf = 0, snapped = null;
    const buzz = (line) => {
      if (touch && line !== null && line !== snapped) haptic(8);
      snapped = line;
    };
    const edgeScroll = () => {
      edgeRaf = 0;
      if (!lastEv) return;
      const inL = lastEv.clientX - (view.left + 44), inR = view.right - 32 - lastEv.clientX;
      // only while moving outwards: a handle that starts by the edge and is pulled in must not scroll
      const dx = lastEv.clientX - startX;
      const v = inL < 0 && dx < -2 ? Math.max(-9, inL / 4) : inR < 0 && dx > 2 ? Math.min(9, -inR / 4) : 0;
      if (!v) return;
      const before = scroller.scrollLeft;
      scroller.scrollLeft += v;
      if (scroller.scrollLeft !== before) move(lastEv);
      edgeRaf ||= requestAnimationFrame(edgeScroll);
    };
    const showEdge = () => {
      showRaf = 0;
      S().flushEdits();
      const c = S().doc.clips.find((x) => x.id === clip.id);
      if (!c) return;
      setFadeTip((tip) => tip && { ...tip, text: `${c.duration.toFixed(1)}s` });
      S().scrubTo(mode === 'trim-start' ? c.start : Math.max(c.start, clipEnd(c) - 1 / (S().doc.settings.fps || 30)));
    };
    const copy = mode === 'move' && e.altKey && !touch;
    // Windows: letting go of Alt would focus the window / browser menu
    const noAltMenu = (ev) => ev.key === 'Alt' && ev.preventDefault();
    if (copy) window.addEventListener('keyup', noAltMenu, true);
    const targets = snapTargets(mode === 'move' ? ids : [clip.id]);
    const resolver = mediaResolver();

    const move = (ev) => {
      if (!moved && Math.abs(ev.clientX - startX) < 3 && mode === 'move' && Math.abs(ev.clientY - e.clientY) < 3) return;
      if (!moved) {
        S().checkpoint();
        moved = true;
        // Alt + drag a clip body: a copy stays here and the clips move (Alt on an edge is ripple trim)
        if (copy) S().mutate((d) => ops.cloneInPlace(d, ids));
      }
      if (scroller) {
        lastEv = ev;
        edgeRaf ||= requestAnimationFrame(edgeScroll);
      }
      const dt = (ev.clientX - startX + (scroller ? scroller.scrollLeft - scroll0 : 0)) / S().zoom;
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
        buzz(line);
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
        buzz(sn.line);
        if (mobile) {
          showRaf ||= requestAnimationFrame(showEdge);
          setFadeTip((tip) => ({ x: Math.min(ev.clientX, window.innerWidth - 80) - 12, y: ev.clientY - 36, text: tip?.text || `${clip.duration.toFixed(1)}s` }));
        }
      }
    };
    const up = (ev) => {
      lastEv = null;
      cancelAnimationFrame(edgeRaf);
      cancelAnimationFrame(showRaf);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      S().flushEdits(); // the last move may still wait for its frame
      if (touch) touchDragging = false;
      // the playhead goes back to where it was, or stays with the lanes when the drag scrolled them
      if (scroller && moved && (mode.startsWith('trim') || scroller.scrollLeft !== scroll0)) {
        S().scrubTo(scroller.scrollLeft !== scroll0 ? scroller.scrollLeft / S().zoom : time0);
        scroller.scrollLeft = S().time * S().zoom;
      }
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
      if (copy) {
        setTimeout(() => window.removeEventListener('keyup', noAltMenu, true), 400);
        if (moved) S().notify(`Duplicated ${ids.length > 1 ? `${ids.length} clips` : 'the clip'}`);
      }
      else if (!additive && mode === 'move') S().select(ops.linkedOf(S().doc, clip.id));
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
      if (moved) return;
      // "Select several" (phones): each tap adds a clip or takes it out
      const ids = ops.linkedOf(S().doc, clip.id);
      const cur = S().selection;
      if (!S().multiPick) S().select(ids);
      else S().select(cur.includes(clip.id) ? cur.filter((x) => !ids.includes(x)) : [...cur, ...ids]);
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
    // the browser must not start a text selection here: that scrolled the lanes every way
    e.preventDefault();
    // (preventDefault also keeps focus where it was: leave a text field so shortcuts work)
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && focused.matches('input, textarea, select, [contenteditable="true"]')) focused.blur();
    const inner = innerRef.current, el = scrollRef.current;
    // marquee corners in content coordinates (they stay put in time while the view scrolls)
    const at = (cx, cy) => {
      const r = inner.getBoundingClientRect();
      return [cx - r.left, cy - r.top];
    };
    const [x0, y0] = at(e.clientX, e.clientY);
    const before = e.shiftKey || e.ctrlKey || e.metaKey ? S().selection : [];
    let dragging = false;
    let last = { x: e.clientX, y: e.clientY };
    let raf = 0;
    const update = () => {
      const [x1, y1] = at(last.x, last.y);
      const box = { l: Math.min(x0, x1), r: Math.max(x0, x1), t: Math.min(y0, y1), b: Math.max(y0, y1) };
      setMarquee({ x: box.l, y: box.t, w: box.r - box.l, h: box.b - box.t });
      const rr = inner.getBoundingClientRect();
      // clips light up as the box covers them
      const hits = [...inner.querySelectorAll('.st-clip')].filter((c) => {
        const cr = c.getBoundingClientRect();
        const l = cr.left - rr.left, t = cr.top - rr.top;
        return l < box.r && l + cr.width > box.l && t < box.b && t + cr.height > box.t;
      }).map((c) => c.dataset.clipId);
      const next = [...new Set([...before, ...hits])];
      const cur = S().selection;
      if (next.length !== cur.length || next.some((id, i) => id !== cur[i])) S().select(next);
    };
    // only near (or past) an edge of the lanes does the view scroll, and only along that edge's axis
    const EDGE = 28;
    const tick = () => {
      raf = 0;
      if (!dragging || !el) return;
      const r = el.getBoundingClientRect();
      const top = el.querySelector('.st-ruler-area')?.getBoundingClientRect().bottom ?? r.top;
      const left = r.left + HEADER_W;
      const speed = (d) => Math.min(40, d / 2 + 2);
      let vx = 0, vy = 0;
      if (last.x > r.right - EDGE) vx = speed(last.x - (r.right - EDGE));
      else if (last.x < left + EDGE) vx = -speed(left + EDGE - last.x);
      if (last.y > r.bottom - EDGE) vy = speed(last.y - (r.bottom - EDGE));
      else if (last.y < top + EDGE) vy = -speed(top + EDGE - last.y);
      if (!vx && !vy) return;
      const sl = el.scrollLeft, st = el.scrollTop;
      el.scrollLeft += vx;
      el.scrollTop += vy;
      if (el.scrollLeft !== sl || el.scrollTop !== st) update();
      raf = requestAnimationFrame(tick);
    };
    const move = (ev) => {
      last = { x: ev.clientX, y: ev.clientY };
      const [x1, y1] = at(ev.clientX, ev.clientY);
      if (!dragging && Math.hypot(x1 - x0, y1 - y0) < 4) return;
      if (!dragging) {
        dragging = true;
        inner.style.userSelect = 'none';
      }
      update();
      if (!raf) raf = requestAnimationFrame(tick);
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (raf) cancelAnimationFrame(raf);
      inner.style.userSelect = '';
      setMarquee(null);
      if (!dragging) {
        if (!before.length) S().select([]);
        // clicking the timeline while playing stops playback right there
        S().setPlaying(false);
        S().scrubTo(snapCti(timeAt(e.clientX), ev.shiftKey));
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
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
  // the selected clip's element, when exactly one clip is selected (Alt+drag replaces it)
  const selectedClipEl = () => {
    const ids = S().selection;
    return ids.length === 1 ? scrollRef.current?.querySelector(`.st-clip[data-clip-id="${CSS.escape(ids[0])}"]`) || null : null;
  };
  const onDragOver = (e) => {
    const types = [...e.dataTransfer.types];
    if (![MEDIA_MIME, COMP_MIME, TRANSITION_MIME, EFFECT_MIME, FILTER_MIME, 'Files'].some((x) => types.includes(x))) return;
    e.preventDefault();
    const row = e.target.closest?.('[data-track-id]');
    const trackId = row?.dataset.trackId;
    const placing = types.includes(MEDIA_MIME) || types.includes(COMP_MIME) || types.includes('Files');
    // Alt + media: replace the clip under the pointer, or the selected one (After Effects)
    const replacing = e.altKey && types.includes(MEDIA_MIME);
    // an effect or filter: the clip it would land on lights up
    let el = null;
    if (types.includes(EFFECT_MIME) || types.includes(FILTER_MIME)) el = e.target.closest?.('.st-clip') || null;
    else if (replacing) el = e.target.closest?.('.st-clip') || selectedClipEl();
    if (dropClip.current !== el) {
      dropClip.current?.classList.remove('drop-over', 'drop-replace');
      el?.classList.add('drop-over');
      dropClip.current = el;
    }
    el?.classList.toggle('drop-replace', replacing);
    if (replacing) {
      e.dataTransfer.dropEffect = 'copy';
      return setDropHint(null);
    }
    setDropHint({ time: placing ? dropLanding(e.clientX, trackId) : timeAt(e.clientX), trackId, newTrack: !!e.target.closest?.('[data-new-track]') });
  };
  const onDrop = async (e) => {
    e.preventDefault();
    setDropHint(null);
    const replaceEl = dropClip.current?.classList.contains('drop-replace') ? dropClip.current : null;
    dropClip.current?.classList.remove('drop-over', 'drop-replace');
    dropClip.current = null;
    const s = S();
    const time = timeAt(e.clientX);
    const row = e.target.closest?.('[data-track-id]');
    const clipEl = e.target.closest?.('.st-clip');
    const clipId = clipEl?.dataset.clipId;
    const trackId = row?.dataset.trackId;
    const mediaId = e.dataTransfer.getData(MEDIA_MIME);
    const compId = e.dataTransfer.getData(COMP_MIME);
    const transition = e.dataTransfer.getData(TRANSITION_MIME);
    const effect = e.dataTransfer.getData(EFFECT_MIME);
    const filter = e.dataTransfer.getData(FILTER_MIME);
    const landing = dropLanding(e.clientX, trackId);
    if (mediaId && e.altKey) {
      edit.replaceMedia(mediaId, clipId || replaceEl?.dataset.clipId || undefined);
    } else if (mediaId) {
      const media = s.doc.media.find((m) => m.id === mediaId);
      if (!media) return;
      const target = clipId && s.doc.clips.find((c) => c.id === clipId);
      if (target?.kind === 'placeholder') dropOnClip(clipId, media);
      else if (e.target.closest?.('[data-new-track]')) {
        const type = media.type === 'audio' ? 'audio' : 'video';
        const newId = s.commit((d) => ops.addTrack(d, type).id);
        addMedia(media, { start: snap(time, snapTargets([])).value, trackId: newId });
      } else addMedia(media, { start: landing, trackId });
    } else if (compId) {
      const video = s.doc.tracks.find((x) => x.id === trackId)?.type === 'video';
      if (e.target.closest?.('[data-new-track]')) edit.addComp(compId, { start: snap(time, snapTargets([])).value, trackId: s.commit((d) => ops.addTrack(d, 'video').id) });
      else edit.addComp(compId, { start: landing, trackId: video ? trackId : undefined });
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
  // phones: what an empty layer offers (the first two overlay layers: text, then stickers)
  const hints = useMemo(() => {
    const out = new Map();
    if (!mobile) return out;
    const spare = ['text', 'stickers'];
    for (const x of tracks) {
      if (byTrack.get(x.id)?.length || x.locked) continue;
      out.set(x.id, x.main ? 'media' : x.type === 'audio' ? 'audio' : spare.shift());
    }
    return out;
  }, [mobile, tracks, byTrack]);

  return (
    <div className="flex flex-col h-full min-h-0" data-tour="timeline">
      {!bare && <TimelineToolbar fit={fit} mobile={mobile} />}
      <CompBar />
      <div className="flex-1 min-h-0 relative flex flex-col">
      {/* phones: the playhead is fixed to the view (CapCut style) and the tracks slide under it, so
          it never drifts while scrubbing, snapping to frames or reaching either end */}
      {mobile && <FixedPlayhead />}
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-auto st-scroll relative"
        style={{ background: 'var(--s-track)' }}
        data-touchpan={mobile || undefined}
        data-has-sel={(mobile && selection.length > 0) || undefined}
        data-tl-tool={mobile ? undefined : tlTool}
        onPointerDownCapture={onToolPointerDown}
        onContextMenuCapture={touchMenuGuard}
        onDragOver={onDragOver}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget)) return;
          setDropHint(null);
          dropClip.current?.classList.remove('drop-over', 'drop-replace');
          dropClip.current = null;
        }}
        onDrop={onDrop}
      >
        <div ref={innerRef} className="relative" style={{ width, minHeight: '100%' }}>
          <Ruler timeAt={timeAt} duration={duration} scrollRef={scrollRef} mobile={mobile} onTools={bare ? (e) => openMenu(e, phoneTimelineItems(t, fit)) : undefined} />
          <CaptionLane />
          {tracks.map((track) => (
            <TrackRow key={track.id} track={track} size={trackSize} clips={byTrack.get(track.id) || NO_CLIPS} mediaById={mediaById} zoom={zoom} selection={selection} onClipPointerDown={stableClipDown} onLanePointerDown={stableLaneDown} highlighted={dropHint?.trackId === track.id} hint={hints.get(track.id)} />
          ))}
          <div className="flex" style={{ height: mobile ? 34 : 40 }} onPointerDown={onLanePointerDown}>
            {mobile ? <div className="st-track-head sticky left-0 z-20 shrink-0" style={{ width: HEADER_W }}><AddLaneButton /></div> : <div className="sticky left-0 z-20 flex items-center gap-1 px-2" style={{ width: HEADER_W, background: 'var(--s-panel)', borderRight: '1px solid var(--s-line)' }}>
              <AddTrackButton />
            </div>}
            <div data-new-track className={`st-newtrack flex-1 ${newTrackOver || dropHint?.newTrack ? 'over' : ''}`}>
              <span className={mobile ? 'sticky left-[48px]' : 'sticky left-[calc(190px+12px)]'}>{mobile ? 'Hold a clip and drop it here for a new layer' : 'Drop a clip or media here to put it on a new track'}</span>
            </div>
          </div>
          {snapLine !== null && <div className="absolute top-0 bottom-0 w-px pointer-events-none z-30" style={{ left: HEADER_W + snapLine * zoom, background: '#ffd60a' }} />}
          {marquee && <div className="absolute z-30 pointer-events-none" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h, border: '1px solid var(--s-accent)', background: 'var(--s-accent-soft)' }} />}
          {dropHint && <div className="absolute top-0 bottom-0 w-0.5 pointer-events-none z-30" style={{ left: HEADER_W + dropHint.time * zoom, background: 'var(--s-accent)' }} />}
          <InOutShade zoom={zoom} />
          {!mobile && <Playhead scrollRef={scrollRef} mobile={mobile} />}
        </div>
        {fadeTip && <div className="fixed z-[60] pointer-events-none st-badge !text-[11px] !px-2 !py-1" style={{ left: fadeTip.x + 12, top: fadeTip.y - 28 }}>{fadeTip.text}</div>}
      </div>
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
// true while a finger drags a clip, trim or fade handle: the touch pan stays out of the way
let touchDragging = false;
// a long-press on touch screens fires `contextmenu` (Android, and mobile/longPress.js): on a clip that
// would open the clip menu instead of picking the clip up, so it is ignored there for touches (unless we
// open it ourselves)
let lastTouchAt = -1e9;
let allowTouchMenu = false;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') lastTouchAt = performance.now(); }, { capture: true, passive: true });
}
const touchMenuGuard = (e) => {
  if (allowTouchMenu || performance.now() - lastTouchAt > 1500) return;
  // only a clip's body picks up on a long-press: diamonds, markers, in / out and headers get their menu
  if (!e.target.closest?.('.st-clip') || e.target.closest('.st-keyrow, .clip-kbtns')) return;
  e.preventDefault();
  e.stopPropagation();
};

/** Phones: the playhead line, fixed where time is read (the lanes' left edge, past the track headers). */
function FixedPlayhead() {
  return (
    <div className="st-fixed-cti" style={{ left: HEADER_W }} aria-hidden>
      <span className="st-fixed-cti-head" />
    </div>
  );
}
