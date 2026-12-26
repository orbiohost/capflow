'use client';

import { useRef } from 'react';
import { Pause, Play, Repeat, SkipBack } from 'lucide-react';
import { MOTION_PROPS, MOTION_TRIGGERS } from '@framity/shared';
import { sampleTrack } from '@/features/motion/engine/renderDesign';
import { cn } from '@/lib/cn';
import { IconButton } from './controls';
import { captionAt, useSample } from './Stage';
import { useDesigner } from './store';

const LABEL_W = 176;
const fmt = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;

/** Pointer drag helper relative to an element: fn(fraction 0..1, event). */
function dragOn(el, fn, onEnd) {
  return (e) => {
    const r = el.current.getBoundingClientRect();
    const at = (ev) => Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
    fn(at(e), e);
    const move = (ev) => fn(at(ev), ev);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      onEnd?.();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
}

export function Timeline() {
  const design = useDesigner((s) => s.design);
  const time = useDesigner((s) => s.time);
  const playing = useDesigner((s) => s.playing);
  const loop = useDesigner((s) => s.loop);
  const setTime = useDesigner((s) => s.setTime);
  const setPlaying = useDesigner((s) => s.setPlaying);
  const toggleLoop = useDesigner((s) => s.toggleLoop);
  const selection = useDesigner((s) => s.selection);
  const select = useDesigner((s) => s.select);
  const { captions, duration } = useSample();
  const ruler = useRef(null);
  if (!design) return null;

  const capIndex = captionAt(captions, time);
  const selectedTrack = selection.kind === 'motion' ? design.motion.find((m) => m.id === selection.id) : null;
  const scrub = dragOn(ruler, (f) => { setPlaying(false); setTime(f * duration); });

  return (
    <div className="h-full flex flex-col text-white/80 select-none">
      {/* transport */}
      <div className="h-9 shrink-0 flex items-center gap-1 px-2 border-b border-white/[0.06]">
        <IconButton icon={SkipBack} title="Go to start (Home)" onClick={() => setTime(0)} />
        <button
          onClick={() => setPlaying(!playing)}
          title={playing ? 'Pause (Space)' : 'Play (Space)'}
          className="w-7 h-7 rounded-[7px] bg-white/[0.08] hover:bg-white/[0.13] flex items-center justify-center text-white"
        >
          {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-px" />}
        </button>
        <IconButton icon={Repeat} title="Loop" active={loop} onClick={toggleLoop} />
        <span className="ml-2 font-mono text-[11px] text-white/70 tabular-nums">{fmt(time)}</span>
        <span className="font-mono text-[11px] text-white/25 tabular-nums">/ {fmt(duration)}</span>
        <span className="ml-3 text-[11px] text-white/35">{capIndex >= 0 ? `Caption ${capIndex + 1} of ${captions.length}` : 'Between captions'}</span>
      </div>

      {/* sample speech */}
      <div className="flex shrink-0 border-b border-white/[0.06]">
        <div className="shrink-0 px-3 flex items-center text-[11px] text-white/45" style={{ width: LABEL_W }}>Sample speech</div>
        <div ref={ruler} className="relative flex-1 h-12 cursor-text touch-none" onPointerDown={scrub}>
          {captions.map((c, ci) => (
            <div key={ci} className="absolute top-1.5 bottom-1.5 rounded-[6px] bg-white/[0.035] border border-white/[0.06]" style={{ left: `${(c.start / duration) * 100}%`, width: `${((c.end - c.start) / duration) * 100}%` }}>
              {c.words.map((w, wi) => (
                <div
                  key={wi}
                  className={cn('absolute top-1 bottom-1 rounded-[4px] px-1 text-[9.5px] leading-[26px] truncate', time >= w.start && time < w.end ? 'bg-brand/35 text-white' : 'bg-white/[0.06] text-white/55')}
                  style={{ left: `${((w.start - c.start) / (c.end - c.start)) * 100}%`, width: `calc(${((w.end - w.start) / (c.end - c.start)) * 100}% - 2px)` }}
                >
                  {w.word}
                </div>
              ))}
            </div>
          ))}
          <Playhead at={time / duration} />
        </div>
      </div>

      {/* tracks */}
      <div className="flex-1 min-h-0 flex">
        <div className="shrink-0 border-r border-white/[0.06] overflow-y-auto ds-scroll" style={{ width: LABEL_W }}>
          {design.motion.map((m) => (
            <button
              key={m.id}
              onClick={() => select('motion', m.id)}
              className={cn('w-full h-8 px-3 flex items-center gap-2 text-left border-b border-white/[0.04]', selectedTrack?.id === m.id ? 'bg-white/[0.08] text-white' : 'text-white/60 hover:bg-white/[0.03]', m.enabled === false && 'opacity-40')}
            >
              <span className="w-2 h-2 rotate-45 rounded-[1px] bg-amber-300/80 shrink-0" />
              <span className="text-[11.5px] truncate flex-1">{m.name}</span>
            </button>
          ))}
          {!design.motion.length && <div className="p-3 text-[11px] text-white/30">Add motion from the layers panel.</div>}
        </div>
        <div className="flex-1 min-w-0 overflow-y-auto ds-scroll">
          {selectedTrack ? (
            <KeyframeLanes track={selectedTrack} captions={captions} capIndex={capIndex} time={time} />
          ) : (
            <TrackOverview captions={captions} capIndex={capIndex} duration={duration} />
          )}
        </div>
      </div>
    </div>
  );
}

function Playhead({ at }) {
  return (
    <div className="absolute top-0 bottom-0 w-px bg-brand pointer-events-none" style={{ left: `${at * 100}%` }}>
      <div className="absolute -top-px -left-[4px] w-[9px] h-[7px] bg-brand rounded-b-[2px]" />
    </div>
  );
}

/** Where the first unit of the track is right now (ms into the track), for the lane playhead. */
function localNow(track, caption, time) {
  if (!caption) return null;
  const t = time * 1000;
  const start = caption.start * 1000, end = caption.end * 1000;
  if (track.trigger === 'captionOut') return t - (end - track.delay - track.duration);
  if (track.trigger === 'wordActive') {
    const w = [...caption.words].reverse().find((x) => time >= x.start);
    return w ? t - w.start * 1000 - track.delay : null;
  }
  if (track.trigger === 'loop') {
    const p = track.duration + (track.gap || 0);
    return (((t - start - track.delay) % p) + p) % p;
  }
  return t - start - track.delay;
}

function KeyframeLanes({ track, captions, capIndex, time }) {
  const edit = useDesigner((s) => s.edit);
  const keyIndex = useDesigner((s) => s.keyIndex);
  const selectKey = useDesigner((s) => s.selectKey);
  const lane = useRef(null);
  const props = [...new Set(track.keys.flatMap((k) => Object.keys(k.v)))];
  const local = localNow(track, captions[capIndex] || captions.find((c) => c.start > time), time);

  const update = (fn, o) => edit((d) => { const t = d.motion.find((m) => m.id === track.id); if (t) fn(t); }, o);
  const moveKey = (i) => (e) => {
    e.stopPropagation();
    selectKey(i);
    const r = lane.current.getBoundingClientRect();
    const mergeKey = `key-${Math.random()}`;
    const move = (ev) => {
      let f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
      if (!ev.shiftKey) f = Math.round(f * 40) / 40; // snap to 2.5 %
      update((t) => {
        const k = t.keys[useDesigner.getState().keyIndex];
        if (!k) return;
        k.t = Math.round(f * 1000) / 1000;
        t.keys.sort((a, b) => a.t - b.t);
        useDesigner.getState().selectKey(t.keys.indexOf(k));
      }, { merge: mergeKey });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const addKey = (prop) => (e) => {
    const r = lane.current.getBoundingClientRect();
    const f = Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * 1000) / 1000;
    const values = sampleTrack(track, f * track.duration);
    const existing = track.keys.findIndex((k) => Math.abs(k.t - f) < 0.01);
    if (existing >= 0) {
      update((t) => { t.keys[existing].v[prop] = Math.round(values[prop] ?? MOTION_PROPS[prop].identity); });
      selectKey(existing);
      return;
    }
    update((t) => {
      const v = Object.fromEntries(Object.entries(values).map(([p, x]) => [p, Math.round(x * 10) / 10]));
      t.keys.push({ t: f, ease: 'easyEase', v });
      t.keys.sort((a, b) => a.t - b.t);
      selectKey(t.keys.findIndex((k) => k.t === f));
    });
  };

  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <div className="pr-4">
      <div className="h-6 flex border-b border-white/[0.05]">
        <div className="w-24 shrink-0 px-2 text-[10px] text-white/30 flex items-center">{MOTION_TRIGGERS.find((t) => t.id === track.trigger)?.label}</div>
        <div className="relative flex-1">
          {ticks.map((f) => (
            <span key={f} className="absolute top-1 text-[9.5px] font-mono text-white/30 -translate-x-1/2 tabular-nums" style={{ left: `${f * 100}%` }}>
              {Math.round(f * track.duration)}ms
            </span>
          ))}
        </div>
      </div>
      {props.map((p) => (
        <div key={p} className="h-8 flex border-b border-white/[0.04]">
          <div className="w-24 shrink-0 px-2 text-[11px] text-white/55 flex items-center">{MOTION_PROPS[p]?.label || p}</div>
          <div ref={lane} className="relative flex-1" onDoubleClick={addKey(p)} title="Double-click to add a keyframe">
            <div className="absolute inset-y-0 left-0 right-0 border-x border-white/[0.05]" />
            {track.keys.map((k, i) => {
              if (k.v[p] === undefined) return null;
              const nextI = track.keys.findIndex((n, j) => j > i && n.v[p] !== undefined);
              return (
                <div key={i}>
                  {nextI > 0 && (
                    <div
                      className={cn('absolute top-1/2 h-px', track.keys[i].ease === 'hold' ? 'bg-white/15' : 'bg-amber-300/35')}
                      style={{ left: `${k.t * 100}%`, width: `${(track.keys[nextI].t - k.t) * 100}%` }}
                    />
                  )}
                  <button
                    onPointerDown={moveKey(i)}
                    title={`${MOTION_PROPS[p]?.label}: ${k.v[p]}${MOTION_PROPS[p]?.unit || ''} at ${Math.round(k.t * track.duration)}ms`}
                    className={cn(
                      'touch-none absolute top-1/2 w-[11px] h-[11px] -ml-[5.5px] -mt-[5.5px] rotate-45 rounded-[2px] border transition-colors',
                      keyIndex === i ? 'bg-amber-300 border-white' : 'bg-amber-300/70 border-amber-100/40 hover:bg-amber-200',
                    )}
                    style={{ left: `${k.t * 100}%` }}
                  />
                </div>
              );
            })}
            {local !== null && local >= 0 && local <= track.duration && (
              <div className="absolute top-0 bottom-0 w-px bg-brand/80 pointer-events-none" style={{ left: `${(local / track.duration) * 100}%` }} />
            )}
          </div>
        </div>
      ))}
      {!props.length && <div className="p-3 text-[11px] text-white/35">Pick properties to animate in the inspector.</div>}
      <p className="px-2 py-2 text-[10.5px] text-white/25">Drag keyframes to retime (Shift for no snapping). Double-click a lane to add one. The orange line is the first word's place in the track.</p>
    </div>
  );
}

function TrackOverview({ captions, capIndex, duration }) {
  const design = useDesigner((s) => s.design);
  const cap = captions[Math.max(0, capIndex)];
  return (
    <div className="pr-4">
      {design.motion.map((m) => {
        if (!cap) return null;
        const n = m.scope === 'block' ? 1 : m.scope === 'line' ? 2 : cap.words.length;
        const bars = Array.from({ length: Math.min(n, 12) }, (_, i) => {
          let s;
          if (m.trigger === 'wordActive') s = (cap.words[Math.min(i, cap.words.length - 1)]?.start ?? cap.start) + m.delay / 1000;
          else if (m.trigger === 'captionOut') s = cap.end - (m.delay + m.duration + (n - 1 - i) * m.stagger) / 1000;
          else s = cap.start + (m.delay + i * m.stagger) / 1000;
          return [s, s + m.duration / 1000];
        });
        return (
          <div key={m.id} className="relative h-8 border-b border-white/[0.04]">
            {bars.map(([a, b], i) => (
              <div key={i} className="absolute rounded-[2px] bg-amber-300/25 border border-amber-300/30" style={{ left: `${(a / duration) * 100}%`, width: `${Math.max(0.3, ((b - a) / duration) * 100)}%`, top: 6 + (i % 4) * 4, height: 4 }} />
            ))}
          </div>
        );
      })}
      <p className="px-2 py-2 text-[10.5px] text-white/25">Bars show when each track runs on the current caption. Select a track to edit its keyframes.</p>
    </div>
  );
}
