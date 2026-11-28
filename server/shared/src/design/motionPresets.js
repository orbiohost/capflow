/**
 * One-click motion tracks for the designer. Each is a normal track (see captionDesign.js),
 * so after inserting it every value, keyframe and curve can be edited.
 * Timings follow short-form editing habits: entrances 250-450 ms, 40-70 ms stagger.
 */
import { designUid, makeKey as k } from './captionDesign.js';

const track = (name, over) => ({
  name,
  enabled: true,
  scope: 'word',
  trigger: 'captionIn',
  wordStyles: [],
  duration: 400,
  delay: 0,
  stagger: 0,
  order: 'forward',
  gap: 0,
  ...over,
});

export const MOTION_PRESET_GROUPS = [
  {
    id: 'in',
    label: 'Entrances',
    presets: [
      { id: 'pop-in', name: 'Pop in', track: track('Pop in', { duration: 320, stagger: 55, keys: [k(0, { scale: 30, opacity: 0 }, 'backOut'), k(1, { scale: 100, opacity: 100 })] }) },
      { id: 'rise-fade', name: 'Rise & fade', track: track('Rise & fade', { duration: 420, stagger: 60, keys: [k(0, { y: 60, opacity: 0 }, 'expoOut'), k(1, { y: 0, opacity: 100 })] }) },
      { id: 'drop-bounce', name: 'Drop bounce', track: track('Drop bounce', { duration: 560, stagger: 70, keys: [k(0, { y: -160, opacity: 0 }, 'bounceOut'), k(0.15, { opacity: 100 }, 'linear'), k(1, { y: 0, opacity: 100 })] }) },
      { id: 'slide-left', name: 'Slide from right', track: track('Slide from right', { duration: 380, stagger: 45, keys: [k(0, { x: 140, opacity: 0, blur: 8 }, 'expoOut'), k(1, { x: 0, opacity: 100, blur: 0 })] }) },
      { id: 'blur-in', name: 'Blur focus', track: track('Blur focus', { duration: 520, stagger: 60, keys: [k(0, { blur: 18, opacity: 0, scale: 125 }, 'expoOut'), k(1, { blur: 0, opacity: 100, scale: 100 })] }) },
      { id: 'swing-in', name: 'Swing in', track: track('Swing in', { duration: 520, stagger: 60, keys: [k(0, { rotation: -28, opacity: 0, y: 40 }, 'backOut'), k(1, { rotation: 0, opacity: 100, y: 0 })] }) },
      { id: 'stretch-in', name: 'Squash & stretch', track: track('Squash & stretch', { duration: 480, stagger: 50, keys: [k(0, { scaleY: 0, scaleX: 140, opacity: 0 }, 'easeOut'), k(0.45, { scaleY: 125, scaleX: 85, opacity: 100 }, 'easeInOut'), k(0.75, { scaleY: 92, scaleX: 106 }, 'easeInOut'), k(1, { scaleY: 100, scaleX: 100, opacity: 100 })] }) },
      { id: 'letter-cascade', name: 'Letter cascade', track: track('Letter cascade', { scope: 'char', duration: 380, stagger: 22, keys: [k(0, { y: 40, opacity: 0 }, 'backOut'), k(1, { y: 0, opacity: 100 })] }) },
      { id: 'typewriter', name: 'Typewriter', track: track('Typewriter', { scope: 'char', duration: 40, stagger: 35, keys: [k(0, { opacity: 0 }, 'hold'), k(1, { opacity: 100 })] }) },
      { id: 'tracking-in', name: 'Tracking in', track: track('Tracking in', { scope: 'line', duration: 700, keys: [k(0, { tracking: 40, opacity: 0, blur: 6 }, 'expoOut'), k(1, { tracking: 0, opacity: 100, blur: 0 })] }) },
      { id: 'block-zoom', name: 'Caption punch zoom', track: track('Caption punch zoom', { scope: 'block', duration: 300, keys: [k(0, { scale: 130, opacity: 0 }, 'expoOut'), k(1, { scale: 100, opacity: 100 })] }) },
    ],
  },
  {
    id: 'word',
    label: 'On the spoken word',
    presets: [
      { id: 'beat', name: 'Beat', track: track('Beat', { trigger: 'wordActive', duration: 260, keys: [k(0, { scale: 100 }, 'easeOut'), k(0.4, { scale: 118 }, 'easeInOut'), k(1, { scale: 100 })] }) },
      { id: 'jump', name: 'Jump', track: track('Jump', { trigger: 'wordActive', duration: 320, keys: [k(0, { y: 0 }, 'expoOut'), k(0.35, { y: -26 }, 'bounceOut'), k(1, { y: 0 })] }) },
      { id: 'tilt', name: 'Tilt', track: track('Tilt', { trigger: 'wordActive', duration: 300, keys: [k(0, { rotation: 0 }, 'backOut'), k(1, { rotation: -6 })] }) },
      { id: 'slam', name: 'Slam', track: track('Slam', { trigger: 'wordActive', duration: 240, keys: [k(0, { scale: 170, opacity: 40 }, 'expoOut'), k(1, { scale: 100, opacity: 100 })] }) },
      { id: 'shake', name: 'Shake', track: track('Shake', { trigger: 'wordActive', duration: 300, keys: [k(0, { x: 0 }, 'linear'), k(0.2, { x: -10 }, 'linear'), k(0.4, { x: 9 }, 'linear'), k(0.6, { x: -6 }, 'linear'), k(0.8, { x: 3 }, 'linear'), k(1, { x: 0 })] }) },
      { id: 'reveal', name: 'Reveal when spoken', track: track('Reveal when spoken', { trigger: 'wordActive', duration: 220, keys: [k(0, { opacity: 0, scale: 80 }, 'backOut'), k(1, { opacity: 100, scale: 100 })] }) },
      { id: 'letter-wave', name: 'Letter wave', track: track('Letter wave', { trigger: 'wordActive', scope: 'char', duration: 300, stagger: 30, keys: [k(0, { y: 0 }, 'easeOut'), k(0.5, { y: -18 }, 'easeIn'), k(1, { y: 0 })] }) },
    ],
  },
  {
    id: 'loop',
    label: 'Loops',
    presets: [
      { id: 'float', name: 'Float', track: track('Float', { trigger: 'loop', scope: 'block', duration: 2400, keys: [k(0, { y: 0 }, 'easeInOut'), k(0.5, { y: -12 }, 'easeInOut'), k(1, { y: 0 })] }) },
      { id: 'breathe', name: 'Breathe', track: track('Breathe', { trigger: 'loop', scope: 'block', duration: 1600, keys: [k(0, { scale: 100 }, 'easeInOut'), k(0.5, { scale: 104 }, 'easeInOut'), k(1, { scale: 100 })] }) },
      { id: 'wiggle', name: 'Wiggle letters', track: track('Wiggle letters', { trigger: 'loop', scope: 'char', duration: 600, stagger: 80, order: 'random', keys: [k(0, { rotation: -4 }, 'easeInOut'), k(0.5, { rotation: 4 }, 'easeInOut'), k(1, { rotation: -4 })] }) },
      { id: 'wave', name: 'Wave', track: track('Wave', { trigger: 'loop', scope: 'word', duration: 1200, stagger: 120, keys: [k(0, { y: 0 }, 'easeInOut'), k(0.5, { y: -14 }, 'easeInOut'), k(1, { y: 0 })] }) },
    ],
  },
  {
    id: 'out',
    label: 'Exits',
    presets: [
      { id: 'fade-out', name: 'Fade out', track: track('Fade out', { trigger: 'captionOut', scope: 'block', duration: 180, keys: [k(0, { opacity: 100 }, 'easeIn'), k(1, { opacity: 0 })] }) },
      { id: 'fall-out', name: 'Fall out', track: track('Fall out', { trigger: 'captionOut', duration: 320, stagger: 35, keys: [k(0, { y: 0, opacity: 100, rotation: 0 }, 'expoIn'), k(1, { y: 90, opacity: 0, rotation: 14 })] }) },
      { id: 'shrink-out', name: 'Shrink out', track: track('Shrink out', { trigger: 'captionOut', duration: 220, stagger: 30, order: 'reverse', keys: [k(0, { scale: 100, opacity: 100 }, 'backIn'), k(1, { scale: 0, opacity: 0 })] }) },
      { id: 'blur-out', name: 'Blur out', track: track('Blur out', { trigger: 'captionOut', scope: 'block', duration: 260, keys: [k(0, { blur: 0, opacity: 100 }, 'easeIn'), k(1, { blur: 14, opacity: 0, scale: 108 })] }) },
    ],
  },
];

/** A fresh copy of a preset's track with a new id. */
export function motionFromPreset(presetId) {
  for (const g of MOTION_PRESET_GROUPS) {
    const p = g.presets.find((x) => x.id === presetId);
    if (p) return { ...structuredClone(p.track), id: designUid('m') };
  }
  return null;
}
