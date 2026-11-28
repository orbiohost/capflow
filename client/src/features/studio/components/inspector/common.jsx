'use client';

import { useStudio } from '../../store';
import { valueAt } from '../../model';
import { edit } from '../../actions';
import { Slider } from '../ui';

/** Local time of the playhead inside a clip. */
export function useLocal(clip) {
  return useStudio((s) => Math.max(0, Math.min(clip.duration, s.time - clip.start)));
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
  const go = (f) => () => useStudio.getState().setTime(clip.start + f.t);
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
      const c = d.clips.find((x) => x.id === id);
      if (c?.kind === 'text' && c.text) fn(c, d);
    }
  }, key ? `${clip.id}:${key}` : undefined);

/** Selected text layers other than `main` (inside a commit). */
export const otherSelectedTexts = (d, main) =>
  withSelection(main).slice(1).map((id) => d.clips.find((x) => x.id === id)).filter((c) => c?.kind === 'text' && c.text);

/** How many text layers are selected (the inspector shows a note when it's more than one). */
export const useSelectedTextCount = () =>
  useStudio((s) => s.selection.reduce((n, id) => n + (s.doc.clips.find((c) => c.id === id)?.kind === 'text' ? 1 : 0), 0));
