'use client';

/*
 * Media preview (a "source monitor", as in Premiere / Resolve / CapCut): play an imported file before it
 * goes on the timeline, scrub through it, mark an in and out point, and add just that range.
 *
 *   Space play / pause · ← → one frame (Shift: one second) · I / O mark in / out · X clear marks
 *   M mute · L loop · Enter add to timeline · Esc close · ↑ ↓ previous / next item
 */
import { useBack } from '../../mobile/back';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Loader2, Pause, Play, Plus, Repeat, Replace, SkipBack, Volume2, VolumeX, X } from 'lucide-react';
import { useOpenStudio, useStudio } from '../../store';
import { formatTime } from '../../model';
import { canReplaceWith } from '../../ops';
import { resolveEssential } from '../../advanced/essentials';
import { addMedia, edit } from '../../actions';
import { formatBytes, getMediaUrl } from '../../media';

const TIMED = new Set(['video', 'audio']);

export function MediaPreview({ media, list = [], onClose, onPick }) {
  const m = media;
  const timed = TIMED.has(m.type);
  const fps = m.fps || 30;
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(m.duration || 0);
  const [mark, setMark] = useState({ in: null, out: null });
  const [muted, setMuted] = useState(false);
  const [loop, setLoop] = useState(false);
  // the file's real frame size (stored metadata first, then whatever the decoder reports)
  const [size, setSize] = useState({ w: m.width || 0, h: m.height || 0 });
  const el = useRef(null);
  const bar = useRef(null);
  const raf = useRef(0);

  // load the file (the light proxy when there is one: smoother on big files)
  useEffect(() => {
    let alive = true;
    setUrl(null);
    setFailed(false);
    setPlaying(false);
    setTime(0);
    setDur(m.duration || 0);
    setMark({ in: null, out: null });
    setSize({ w: m.width || 0, h: m.height || 0 });
    // the editor's own playback stops while a file is previewed
    useStudio.getState().setPlaying(false);
    getMediaUrl(m.id, m.type === 'video' && m.proxy === 'ready')
      .then((u) => alive && (u ? setUrl(u) : setFailed(true)))
      .catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [m.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // smooth playhead while playing
  useEffect(() => {
    if (!playing) return undefined;
    const tick = () => {
      const v = el.current;
      if (v) {
        setTime(v.currentTime);
        // stop (or loop) at the out point
        if (mark.out != null && v.currentTime >= mark.out) {
          if (loop) v.currentTime = mark.in ?? 0;
          else { v.pause(); v.currentTime = mark.out; }
        }
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [playing, mark, loop]);

  const seek = useCallback((t) => {
    const v = el.current;
    if (!v) return;
    const next = Math.max(0, Math.min(dur || v.duration || 0, t));
    v.currentTime = next;
    setTime(next);
  }, [dur]);

  const toggle = useCallback(() => {
    const v = el.current;
    if (!v) return;
    if (v.paused) {
      // from the end of the range, start again at the in point
      const start = mark.in ?? 0;
      const end = mark.out ?? dur;
      if (v.currentTime >= end - 0.02 || v.currentTime < start) v.currentTime = start;
      v.play().catch(() => {});
    } else v.pause();
  }, [mark, dur]);

  const range = { a: mark.in ?? 0, b: mark.out ?? dur };
  const hasRange = mark.in != null || mark.out != null;
  const rangeLen = Math.max(0, range.b - range.a);

  const add = useCallback(() => {
    if (timed && hasRange && rangeLen > 0.05) addMedia(m, { fields: { in: range.a, duration: rangeLen } });
    else addMedia(m);
    onClose();
  }, [m, timed, hasRange, rangeLen, range.a, onClose]);

  // one clip selected that this media can stand in for: offer to replace it (phones: the main way)
  const replaceable = useOpenStudio((s) => {
    if (s.selection.length !== 1) return null;
    const c = s.doc.clips.find((x) => x.id === s.selection[0]);
    const hooked = c?.kind === 'compound' && ['video', 'image', 'gif'].includes(m.type) && (c.nested?.essentials || []).some((e) => resolveEssential(c.nested, e)?.entry.type === 'media');
    return c && (hooked || canReplaceWith(c, m)) ? c.name || c.kind : null;
  });
  const replace = async () => {
    if (await edit.replaceMedia(m.id)) onClose();
  };

  const idx = list.findIndex((x) => x.id === m.id);
  const go = useCallback((d) => {
    const next = list[idx + d];
    if (next) onPick(next);
  }, [list, idx, onPick]);

  const markIn = useCallback(() => setMark((k) => ({ in: time, out: k.out != null && k.out <= time ? null : k.out })), [time]);
  const markOut = useCallback(() => setMark((k) => ({ out: time, in: k.in != null && k.in >= time ? null : k.in })), [time]);

  useBack(true, onClose);
  // keys: captured here so the editor's own shortcuts don't fire behind the preview
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.('input, textarea')) return;
      const k = e.code;
      const handled = {
        Escape: onClose,
        Enter: add,
        ArrowUp: () => go(-1),
        ArrowDown: () => go(1),
        ...(timed && {
          Space: toggle,
          KeyK: toggle,
          ArrowLeft: () => seek(time - (e.shiftKey ? 1 : 1 / fps)),
          ArrowRight: () => seek(time + (e.shiftKey ? 1 : 1 / fps)),
          Home: () => seek(range.a),
          End: () => seek(range.b),
          KeyI: markIn,
          KeyO: markOut,
          KeyX: () => setMark({ in: null, out: null }),
          KeyM: () => setMuted((x) => !x),
          KeyL: () => setLoop((x) => !x),
        }),
      }[k];
      if (!handled) return;
      e.preventDefault();
      e.stopPropagation();
      handled();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, add, go, timed, toggle, seek, time, fps, range.a, range.b, markIn, markOut]);

  // scrubbing on the bar
  const scrub = (e) => {
    const target = e.currentTarget;
    const r = bar.current.getBoundingClientRect();
    const at = (x) => seek(((x - r.left) / r.width) * dur);
    at(e.clientX);
    target.setPointerCapture(e.pointerId);
    const move = (ev) => at(ev.clientX);
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  const pct = (t) => `${dur ? (t / dur) * 100 : 0}%`;
  const info = [m.width && m.height ? `${m.width}×${m.height}` : null, m.type === 'video' && m.fps ? `${m.fps} fps` : null, timed && dur ? formatTime(dur, 30, false) : null, formatBytes(m.size)].filter(Boolean).join(' · ');

  const mediaProps = {
    ref: el,
    src: url,
    muted,
    playsInline: true,
    preload: 'auto',
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onEnded: () => {
      if (!loop) return setPlaying(false);
      el.current.currentTime = range.a;
      el.current.play().catch(() => {});
    },
    onLoadedMetadata: (e) => {
      const v = e.currentTarget;
      if (isFinite(v.duration)) setDur(v.duration);
      if (v.videoWidth && v.videoHeight) setSize({ w: v.videoWidth, h: v.videoHeight });
    },
    onSeeked: (e) => setTime(e.currentTarget.currentTime),
    onError: () => setFailed(true),
    onClick: toggle,
  };

  const ratio = size.w && size.h ? size.w / size.h : 0;
  const orient = !ratio || m.type === 'audio' ? undefined : ratio < 0.9 ? 'portrait' : ratio <= 1.1 ? 'square' : undefined;
  const onImgLoad = (e) => {
    const i = e.currentTarget;
    if (i.naturalWidth && i.naturalHeight) setSize({ w: i.naturalWidth, h: i.naturalHeight });
  };

  // rendered at the editor root (keeps the theme), so panels, drawers and sheets can't clip it
  const host = typeof document !== 'undefined' ? document.querySelector('.studio') || document.body : null;
  if (!host) return null;
  return createPortal(
    <div className="st-dialog-bg st-mprev-bg" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="st-mprev" data-orient={orient} role="dialog" aria-label={`Preview: ${m.name}`}>
        <div className="st-mprev-head">
          <div className="flex-1 min-w-0">
            <div className="font-semibold text-[13px] truncate">{m.name}</div>
            <div className="text-[11px] truncate" style={{ color: 'var(--s-dim)' }}>{info}</div>
          </div>
          {list.length > 1 && (
            <>
              <button type="button" className="st-btn ghost icon" title="Previous (↑)" aria-label="Previous item" disabled={idx <= 0} onClick={() => go(-1)}><ChevronLeft className="w-4 h-4" /></button>
              <span className="text-[11px] tabular-nums" style={{ color: 'var(--s-faint)' }}>{idx + 1}/{list.length}</span>
              <button type="button" className="st-btn ghost icon" title="Next (↓)" aria-label="Next item" disabled={idx >= list.length - 1} onClick={() => go(1)}><ChevronRight className="w-4 h-4" /></button>
            </>
          )}
          <button type="button" className="st-btn ghost icon" title="Close (Esc)" aria-label="Close" onClick={onClose}><X className="w-4 h-4" /></button>
        </div>

        <div className="st-mprev-stage">
          {failed ? (
            <span className="text-[12px]" style={{ color: 'var(--s-dim)' }}>This file can&apos;t be previewed here.</span>
          ) : !url ? (
            <Loader2 className="w-6 h-6 animate-spin opacity-60" />
          ) : m.type === 'video' ? (
            // eslint-disable-next-line jsx-a11y/media-has-caption
            <video {...mediaProps} />
          ) : m.type === 'audio' ? (
            <div className="st-mprev-audio" onClick={toggle}>
              {m.thumb ? <img src={m.thumb} alt="" draggable={false} /> : <Volume2 className="w-10 h-10 opacity-40" />}
              {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
              <audio {...mediaProps} onClick={undefined} />
            </div>
          ) : m.type === 'lottie' ? (
            m.thumb ? <img src={m.thumb} alt="" draggable={false} onLoad={onImgLoad} /> : <span className="text-[12px]" style={{ color: 'var(--s-dim)' }}>Lottie animation</span>
          ) : (
            <img src={url} alt={m.name} draggable={false} onLoad={onImgLoad} />
          )}
          {timed && url && !playing && !failed && (
            <button type="button" className="st-mprev-bigplay" aria-label="Play" onClick={toggle}><Play className="w-7 h-7" /></button>
          )}
        </div>

        {timed && (
          <div className="st-mprev-controls">
            <div ref={bar} className="st-mprev-bar" onPointerDown={scrub} role="slider" aria-label="Position" aria-valuemin={0} aria-valuemax={dur} aria-valuenow={time} tabIndex={-1}>
              <div className="st-mprev-track" />
              {hasRange && <div className="st-mprev-range" style={{ left: pct(range.a), width: pct(rangeLen) }} />}
              <div className="st-mprev-fill" style={{ width: pct(time) }} />
              {mark.in != null && <div className="st-mprev-mark in" style={{ left: pct(mark.in) }} />}
              {mark.out != null && <div className="st-mprev-mark out" style={{ left: pct(mark.out) }} />}
              <div className="st-mprev-head-dot" style={{ left: pct(time) }} />
            </div>
            <div className="st-mprev-row">
              <span className="tabular-nums text-[12px]" style={{ color: 'var(--s-text)' }}>
                {formatTime(time, fps)}<span style={{ color: 'var(--s-faint)' }}> / {formatTime(dur, fps)}</span>
              </span>
              <div className="flex items-center gap-1 mx-auto">
                <button type="button" className="st-btn ghost icon" title="Back to start (Home)" aria-label="Back to start" onClick={() => seek(range.a)}><SkipBack className="w-4 h-4" /></button>
                <button type="button" className="st-play" title="Play / pause (Space)" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
                  {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                </button>
                <button type="button" className="st-btn ghost icon" title="Loop (L)" aria-label="Loop" aria-pressed={loop} data-on={loop || undefined} onClick={() => setLoop(!loop)}><Repeat className="w-4 h-4" /></button>
                <button type="button" className="st-btn ghost icon" title="Mute (M)" aria-label={muted ? 'Unmute' : 'Mute'} onClick={() => setMuted(!muted)}>
                  {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              </div>
              <div className="flex items-center gap-1">
                <button type="button" className="st-btn sm" title="Mark in (I)" onClick={markIn}>In</button>
                <button type="button" className="st-btn sm" title="Mark out (O)" onClick={markOut}>Out</button>
                {hasRange && <button type="button" className="st-btn ghost sm" title="Clear marks (X)" onClick={() => setMark({ in: null, out: null })}>Clear</button>}
              </div>
            </div>
          </div>
        )}

        <div className="st-mprev-foot">
          <span className="text-[11px] flex-1 min-w-0 truncate" style={{ color: 'var(--s-faint)' }}>
            {timed
              ? hasRange
                ? `Range ${formatTime(range.a, fps)} → ${formatTime(range.b, fps)} (${formatTime(rangeLen, 30, false)})`
                : 'Tip: mark In and Out to add only part of the clip'
              : 'Added at the playhead'}
          </span>
          {replaceable && (
            <button type="button" className="st-btn" onClick={replace} title={`Replace the media of “${replaceable}”, keeping its effects, keyframes and position (Alt+drag onto a clip does the same)`}>
              <Replace className="w-4 h-4" />Replace selected
            </button>
          )}
          <button type="button" className="st-btn primary" onClick={add} title="Add to timeline (Enter)">
            <Plus className="w-4 h-4" />{timed && hasRange ? 'Add range' : 'Add to timeline'}
          </button>
        </div>
      </div>
    </div>,
    host,
  );
}
