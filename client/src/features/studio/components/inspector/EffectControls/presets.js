/*
 * Motion presets: the Presets menu in Properties > Transform. Each writes ordinary keyframes on the
 * clip (scale, x, y), so the result can be edited like any other animation.
 */
import { baseValue, scaleSplit, setBaseValue, writeScaleFrames } from '../../../model';

const MEDIA = ['video', 'image', 'gif', 'compound', 'lottie', 'placeholder'];

/** [id, label] in menu order. */
export const MOTION_PRESETS = [
  ['zoomIn', 'Zoom in'], ['zoomOut', 'Zoom out'], ['panLeft', 'Pan left'], ['panRight', 'Pan right'],
  ['pop', 'Pop'], ['shake', 'Shake'], ['kenBurns', 'Ken Burns'],
];

const kf = (t, v, ease = 'easeInOut') => ({ t, v, ease });

/**
 * The keyframes a preset writes: { key: frames }. Starts from the clip's current (base) values, so
 * a clip scaled to 80% zooms from 80% to 96%.
 */
export function presetKeyframes(clip, id) {
  const d = Math.max(0.1, clip.duration);
  const s = baseValue(clip, 'scale') || 1;
  const x = baseValue(clip, 'x') || 0;
  const y = baseValue(clip, 'y') || 0;
  // panning a photo or video needs room past the frame edge, or its edge shows
  const room = MEDIA.includes(clip.kind) ? Math.max(s, 1.2) : s;
  switch (id) {
    case 'zoomIn': return { scale: [kf(0, s), kf(d, s * 1.2)] };
    case 'zoomOut': return { scale: [kf(0, s * 1.2), kf(d, s)] };
    case 'panLeft': return { x: [kf(0, x + 0.06, 'linear'), kf(d, x - 0.06)], ...(room !== s ? { scale: [kf(0, room, 'linear')] } : {}) };
    case 'panRight': return { x: [kf(0, x - 0.06, 'linear'), kf(d, x + 0.06)], ...(room !== s ? { scale: [kf(0, room, 'linear')] } : {}) };
    case 'pop': {
      const a = Math.min(0.22, d * 0.4), b = Math.min(0.38, d * 0.7);
      return { scale: [kf(0, 0), kf(a, s * 1.12), kf(b, s)] };
    }
    case 'shake': {
      const len = Math.min(0.6, d), step = 1 / 15, out = [];
      let i = 0;
      for (let t = 0; t < len - 1e-6; t += step, i++) out.push(kf(t, x + (i % 2 ? -0.015 : 0.015) * (1 - t / len), 'linear'));
      out.push(kf(len, x));
      return { x: out };
    }
    case 'kenBurns': return {
      scale: [kf(0, Math.max(s, MEDIA.includes(clip.kind) ? 1.05 : s), 'linear'), kf(d, Math.max(s, MEDIA.includes(clip.kind) ? 1.05 : s) * 1.15)],
      x: [kf(0, x - 0.03, 'linear'), kf(d, x + 0.03)],
      y: [kf(0, y + 0.02, 'linear'), kf(d, y - 0.02)],
    };
    default: return {};
  }
}

/** Write a preset's keyframes into a draft clip (replacing those keys' keyframes). */
export function applyPreset(c, id) {
  const frames = presetKeyframes(c, id);
  c.keyframes ||= {};
  for (const [k, list] of Object.entries(frames)) {
    // one keyframe only: a static value, not an animation
    if (list.length === 1) {
      delete c.keyframes[k];
      // an uneven scale keeps its proportions
      if (k === 'scale' && scaleSplit(c)) {
        delete c.keyframes.scaleY;
        c.transform.scaleY = (c.transform.scaleY ?? c.transform.scale) * (c.transform.scale ? list[0].v / c.transform.scale : 1);
      }
      setBaseValue(c, k, list[0].v);
    } else if (k === 'scale') writeScaleFrames(c, list);
    else c.keyframes[k] = list;
  }
}

/** Keys a preset would overwrite that already have keyframes. */
export const presetConflicts = (clip, id) => Object.keys(presetKeyframes(clip, id)).filter((k) => clip.keyframes?.[k]?.length);
