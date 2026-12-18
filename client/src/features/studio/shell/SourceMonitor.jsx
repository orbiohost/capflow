'use client';
/*
 * Source monitor (Premiere): preview a Project item on its own, mark In / Out, then Insert (,) or
 * Overwrite (.) it into the sequence at the playhead. Double-click an item in the Project panel to
 * open it here. I / O mark while the pointer is over the monitor; the sequence keeps its own.
 */
import { useEffect, useRef, useState } from 'react';
import { BetweenHorizontalStart, Pause, Play, Replace, SkipBack, SkipForward } from 'lucide-react';
import { useOpenStudio as useStudio } from '../store';
import { getMediaUrl } from '../media';
import { IconButton, TimecodeField, formatTimecode } from '../ui-kit';
import { sourceEdit } from './sourceEdit';

export function SourceMonitor() {
  const id = useStudio((s) => s.sourceMediaId);
  const media = useStudio((s) => s.doc.media.find((m) => m.id === s.sourceMediaId) || null);
  const marks = useStudio((s) => (id ? s.sourceMarks[id] : null)) || {};
  const fps = useStudio((s) => s.doc.settings.fps || 30);
  const [url, setUrl] = useState(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const video = useRef(null);
  const wrap = useRef(null);
  const S = useStudio.getState;

  useEffect(() => {
    let alive = true;
    setUrl(null);
    setT(0);
    setPlaying(false);
    if (media && media.type !== 'image') getMediaUrl(media.id, media.proxy === 'ready' && media.playable === false).then((u) => alive && setUrl(u));
    else if (media) getMediaUrl(media.id).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [media?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const duration = media?.type === 'image' ? 5 : media?.duration || 0;
  const mark = (k, v = t) => id && S().setSourceMarks(id, { ...marks, [k]: v });
  const seek = (v) => {
    const x = Math.max(0, Math.min(duration, v));
    setT(x);
    if (video.current) video.current.currentTime = x;
  };
  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };

  // I / O / , / . / space while the pointer is over (or focus is in) the Source monitor
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const onKey = (e) => {
      if (!(el.matches(':hover') || el.contains(document.activeElement)) || e.ctrlKey || e.metaKey) return;
      if (e.target.closest?.('input, textarea')) return;
      const k = { KeyI: () => mark('in'), KeyO: () => mark('out'), Comma: () => sourceEdit(media, marks, 'insert'), Period: () => sourceEdit(media, marks, 'overwrite'), Space: toggle }[e.code];
      if (!k || !media) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      k();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  if (!media) {
    return <div className="dk-empty">Double-click a clip in the Project panel to open it here. Mark In (I) and Out (O), then Insert (,) or Overwrite (.) at the playhead.</div>;
  }
  const a = marks.in ?? 0;
  const b = marks.out ?? duration;
  const pct = (v) => `${duration ? (v / duration) * 100 : 0}%`;
  return (
    <div ref={wrap} className="dk-monitor" tabIndex={-1}>
      <div className="dk-monitor-view">
        {media.type === 'image' ? (
          url && <img src={url} alt={media.name} />
        ) : media.type === 'audio' ? (
          <div className="dk-monitor-audio">{media.name}<audio ref={video} src={url || undefined} onTimeUpdate={(e) => setT(e.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} /></div>
        ) : (
          url && <video ref={video} src={url} playsInline muted={false} onTimeUpdate={(e) => setT(e.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onLoadedMetadata={(e) => (e.currentTarget.currentTime = t)} />
        )}
      </div>
      <div className="dk-scrub" onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const at = (ev) => seek(((ev.clientX - r.left) / r.width) * duration);
        at(e);
        const up = () => {
          window.removeEventListener('pointermove', at);
          window.removeEventListener('pointerup', up);
        };
        window.addEventListener('pointermove', at);
        window.addEventListener('pointerup', up);
      }}>
        <span className="dk-scrub-range" style={{ left: pct(a), width: `calc(${pct(b)} - ${pct(a)})` }} />
        <span className="dk-scrub-head" style={{ left: pct(t) }} />
      </div>
      <div className="dk-monitor-bar">
        <TimecodeField value={t} onChange={seek} fps={fps} max={duration} ariaLabel="Source time" />
        <span className="flex-1" />
        <button type="button" className="uk-icon-btn dk-mark" title="Mark In (I)" aria-label="Mark In" onClick={() => mark('in')}>{'{'}</button>
        <button type="button" className="uk-icon-btn dk-mark" title="Mark Out (O)" aria-label="Mark Out" onClick={() => mark('out')}>{'}'}</button>
        <IconButton icon={SkipBack} label="Go to In" onClick={() => seek(a)} />
        <IconButton icon={playing ? Pause : Play} label={playing ? 'Pause' : 'Play'} shortcut="Space" onClick={toggle} disabled={media.type === 'image'} />
        <IconButton icon={SkipForward} label="Go to Out" onClick={() => seek(b)} />
        <IconButton icon={BetweenHorizontalStart} label="Insert at the playhead" shortcut="," onClick={() => sourceEdit(media, marks, 'insert')} />
        <IconButton icon={Replace} label="Overwrite at the playhead" shortcut="." onClick={() => sourceEdit(media, marks, 'overwrite')} />
        <span className="flex-1" />
        <span className="uk-timecode dk-dim" title="In to Out duration">{formatTimecode(Math.max(0, b - a), fps)}</span>
      </div>
    </div>
  );
}
