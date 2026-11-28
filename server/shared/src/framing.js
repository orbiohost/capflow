/**
 * Video framing: crop the source to another aspect ratio, then zoom and move it inside the frame.
 *
 * Stored on the caption style as flat keys so it saves, validates and renders with the rest:
 *   frameAspect   'original' | '9:16' | '16:9' | '1:1' | '4:5'
 *   videoZoom     1 = the video just covers the frame (auto crop). < 1 leaves black bars.
 *   videoOffsetX  how far the video's centre moves, in % of the frame width  (-100..100)
 *   videoOffsetY  how far the video's centre moves, in % of the frame height (-100..100)
 *
 * The worker (capflow_worker/framing.py) uses the same maths, so the preview matches the export.
 */

export const FRAME_ASPECTS = [
  { id: 'original', label: 'Original' },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '21:9', label: '21:9', ratio: 21 / 9 },
];

export const FRAMING_KEYS = ['frameAspect', 'videoZoom', 'videoOffsetX', 'videoOffsetY'];

export const DEFAULT_FRAMING = { frameAspect: 'original', videoZoom: 1, videoOffsetX: 0, videoOffsetY: 0 };

export const MIN_VIDEO_ZOOM = 0.2;
export const MAX_VIDEO_ZOOM = 4;
export const MAX_VIDEO_OFFSET = 100;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const even = (v) => Math.max(2, Math.round(v / 2) * 2);

/** The framing part of a style, with defaults and limits applied. */
export function readFraming(style = {}) {
  const aspect = FRAME_ASPECTS.some((a) => a.id === style.frameAspect) ? style.frameAspect : 'original';
  return {
    frameAspect: aspect,
    videoZoom: clamp(num(style.videoZoom, 1), MIN_VIDEO_ZOOM, MAX_VIDEO_ZOOM),
    videoOffsetX: clamp(num(style.videoOffsetX, 0), -MAX_VIDEO_OFFSET, MAX_VIDEO_OFFSET),
    videoOffsetY: clamp(num(style.videoOffsetY, 0), -MAX_VIDEO_OFFSET, MAX_VIDEO_OFFSET),
  };
}

/** A style without its framing keys (presets carry the caption look only, never the crop). */
export function withoutFraming(style = {}) {
  const rest = { ...style };
  for (const key of FRAMING_KEYS) delete rest[key];
  return rest;
}

/**
 * Output frame size for a source of `width` x `height`. A new aspect ratio keeps the source's
 * short side (1920x1080 -> 9:16 gives 1080x1920, -> 1:1 gives 1080x1080, -> 4:5 gives 1080x1350).
 */
export function frameSize(width, height, frameAspect) {
  const ratio = FRAME_ASPECTS.find((a) => a.id === frameAspect)?.ratio;
  if (!ratio || !width || !height) return { width, height };
  const short = Math.min(width, height);
  return ratio >= 1 ? { width: even(short * ratio), height: even(short) } : { width: even(short), height: even(short / ratio) };
}

/** Zoom at which the video exactly fits inside the frame (relative to the cover zoom of 1). */
export function fitZoom(srcW, srcH, frameW, frameH) {
  if (!srcW || !srcH || !frameW || !frameH) return 1;
  const cover = Math.max(frameW / srcW, frameH / srcH);
  const contain = Math.min(frameW / srcW, frameH / srcH);
  return contain / cover;
}

/**
 * Where the video sits inside the frame, as fractions of the frame (0..1, may go past the edges):
 * { left, top, width, height }.
 */
export function videoPlacement(srcW, srcH, frameW, frameH, framing) {
  if (!srcW || !srcH || !frameW || !frameH) return { left: 0, top: 0, width: 1, height: 1 };
  const { videoZoom, videoOffsetX, videoOffsetY } = readFraming(framing);
  const scale = Math.max(frameW / srcW, frameH / srcH) * videoZoom;
  const width = (srcW * scale) / frameW;
  const height = (srcH * scale) / frameH;
  return {
    left: (1 - width) / 2 + videoOffsetX / 100,
    top: (1 - height) / 2 + videoOffsetY / 100,
    width,
    height,
  };
}
