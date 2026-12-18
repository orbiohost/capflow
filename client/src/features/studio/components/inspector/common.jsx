'use client';

import { useEffect, useState } from 'react';
import { useOpenStudio as useStudio } from '../../store';
import { valueAt } from '../../model';
import { edit } from '../../actions';
import { Slider } from '../ui';
import { findClip, localTime, projectTimeOf } from '../../scope';

// while playing, the inspector follows the playhead this often at most (paused: at once)
const PLAYING_INTERVAL_MS = 100;

/**
 * Local time of the playhead inside a clip. During playback it updates at most 10 times a
 * second, so the open panel doesn't render on every frame.
 */
export function useLocal(clip) {
  const [time, setTime] = useState(() => useStudio.getState().time);
  useEffect(() => {
    let last = 0, timer = 0;
    const update = () => {
      timer = 0;
      last = performance.now();
      setTime(useStudio.getState().time);
    };
    update();
    const unsub = useStudio.subscribe((s, p) => {
      if (s.time === p.time && s.playing === p.playing) return;
      if (!s.playing) {
        clearTimeout(timer);
        update();
        return;
      }
      const wait = PLAYING_INTERVAL_MS - (performance.now() - last);
      if (wait <= 0) update();
      else if (!timer) timer = setTimeout(update, wait);
    });
    return () => {
      unsub();
      clearTimeout(timer);
    };
  }, []);
  return Math.max(0, Math.min(clip.duration, localTime(clip, time)));
}

/**
 * Keyframe controls for property `k` at the playhead: toggle, and jumps to the previous / next
 * keyframe (exact times, not frame-snapped, so the playhead lands on the keyframe itself).
 */
export function keyframeNav(clip, k, local) {
  const frames = clip.keyframes?.[k] || [];
  const eps = 1 / 240;
  let prev = null, next = null;
  for (const f of frames) {
    if (f.t < local - eps) prev = f;
    else if (f.t > local + eps && !next) next = f;
  }
  const go = (f) => () => useStudio.getState().setTime(projectTimeOf(clip, f.t));
  return {
    has: frames.length > 0,
    on: frames.some((f) => Math.abs(f.t - local) < 1 / 60),
    onToggle: () => edit.toggleKeyframe(clip, k),
    onPrev: prev ? go(prev) : null,
    onNext: next ? go(next) : null,
  };
}

/** Slider for an animatable property, with the keyframe controls (◀ ◆ ▶). */
export function Prop({ clip, k, label, min, max, step = 0.01, format, suffix, local }) {
  return (
    <Slider
      label={label}
      value={valueAt(clip, k, local)}
      min={min}
      max={max}
      step={step}
      format={format}
      suffix={suffix}
      onChange={(v) => edit.setProp(clip, k, v)}
      keyframe={keyframeNav(clip, k, local)}
    />
  );
}

/** Change a clip as one (coalesced) undo step. */
export const upd = (clip, fn, key) => edit.updateClip(clip.id, fn, key ? `${clip.id}:${key}` : undefined);

/** The inspected clip first, then the rest of the selection. */
const withSelection = (clip) => [clip.id, ...useStudio.getState().selection.filter((id) => id !== clip.id)];

/**
 * A text style change. It goes to every selected text layer at once (one undo step), so
 * picking several titles and changing the font, colour, box or animation styles them all.
 */
export const updText = (clip, fn, key) =>
  useStudio.getState().commit((d) => {
    for (const id of withSelection(clip)) {
      const c = findClip(d, id);
      if (c?.kind === 'text' && c.text) fn(c, d);
    }
  }, key ? `${clip.id}:${key}` : undefined);

/** Selected text layers other than `main` (inside a commit). */
export const otherSelectedTexts = (d, main) =>
  withSelection(main).slice(1).map((id) => findClip(d, id)).filter((c) => c?.kind === 'text' && c.text);

/** How many text layers are selected (the inspector shows a note when it's more than one). */
export const useSelectedTextCount = () =>
  useStudio((s) => s.selection.reduce((n, id) => n + (findClip(s.doc, id)?.kind === 'text' ? 1 : 0), 0));
