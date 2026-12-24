
// track header width: narrower on phones (the editor re-mounts the timeline when the layout changes)
export let HEADER_W = 208;
export function setTrackHeaderWidth(w) {
  HEADER_W = w;
}
export let RULER_H = 26;
// phones in landscape: a shorter ruler and slimmer tracks, so more of the timeline fits the short screen
let TRACK_SCALE = 1;
/** True on phones: slim layers (no name bar over the clip), big trim handles on the selected clip, a button per layer. */
export let PHONE_TL = false;
const TRACK_H = { main: 64, video: 52, audio: 52 };
const PHONE_TRACK_H = { main: 58, video: 34, audio: 34 };
let trackH = TRACK_H;
export function setTimelineDensity(compact, phone = false) {
  PHONE_TL = phone;
  RULER_H = compact ? 20 : phone ? 22 : 26;
  trackH = phone ? PHONE_TRACK_H : TRACK_H;
  TRACK_SCALE = compact ? (phone ? 0.9 : 0.72) : 1;
}
/** The timeline-wide track height (prefs.trackSize) scales every track, like Resolve's track height setting. */
export const TRACK_SIZES = { compact: 0.55, normal: 1, large: 1.6 };
export const COLLAPSED_H = 24;
export const MIN_TRACK_H = 24;
export const MAX_TRACK_H = 220;
/**
 * How tall a track is drawn: collapsed tracks are just a name bar; otherwise its own height
 * (dragged at the bottom of its header, else the default for its type) times the timeline's size.
 */
export function trackHeight(track, size) {
  if (track.collapsed) return COLLAPSED_H;
  // a height dragged on a computer is for its taller rows: the phone takes its share of it
  const own = track.height && (PHONE_TL ? track.height * 0.65 : track.height);
  const base = own || (track.main ? trackH.main : trackH[track.type]) || 48;
  return Math.max(MIN_TRACK_H, Math.min(MAX_TRACK_H, Math.round(base * (TRACK_SIZES[size] || 1) * TRACK_SCALE)));
}
/**
 * Clip-type colours for the name bar: the calm --label-* tokens (ui-kit/tokens.css), one per
 * family, so the clips label the timeline without tinting the picture. CSS values: they go into
 * --clip-c and inline styles, never onto a canvas.
 */
const VIDEO = 'var(--label-video)', AUDIO = 'var(--label-audio)', GFX = 'var(--label-graphics)', ADJ = 'var(--label-adjustment)', NESTED = 'var(--label-nested)';
export const KIND_COLORS = {
  video: VIDEO, image: VIDEO, gif: VIDEO, audio: AUDIO,
  text: GFX, sticker: GFX, shape: GFX, motion: GFX, overlay: GFX, lottie: GFX, color: GFX, placeholder: GFX, model: GFX,
  adjustment: ADJ, null: ADJ, camera: ADJ, light: ADJ,
  compound: NESTED,
};
export const CLIP_HEAD_H = 15;
/** Narrower than this (px), a clip on a computer shows only its colour. */
export const TINY_CLIP_W = 24;
/**
 * How much a clip shows in a row this tall: 'small' = one solid bar with the name, 'medium' = the name
 * and the picture or the wave, 'large' = name, picture and wave.
 */
export function clipDetail(height, collapsed) {
  if (collapsed || height < (PHONE_TL ? 28 : 40)) return 'small';
  return height < 64 ? 'medium' : 'large';
}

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
export const fadeOf = (clip, side) => (clip.kind === 'audio' ? clip.audio?.[side === 'in' ? 'fadeIn' : 'fadeOut'] : clip.fade?.[side]) || 0;

export const MEDIA_MIME = 'application/x-studio-media';
export const COMP_MIME = 'application/x-studio-comp';
export const TRANSITION_MIME = 'application/x-studio-transition';
export const EFFECT_MIME = 'application/x-studio-effect';
export const FILTER_MIME = 'application/x-studio-filter';
