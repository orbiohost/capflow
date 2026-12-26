import { FRAME_RATES, exactFps, fpsLabel, frameToParts, measuredFps, partsToTime } from './frameRate.js';
import { DEFAULT_STYLE as DEFAULT_CAPTION_STYLE } from '../presets.js';
import { springAt, springOf } from './easing.js';
import { isOutlines, lerpOutlines, outlineOf, setOutline } from './morph.js';
import { curveBetween, keyOnCurve, rovingValue, settleRoving, valueOnCurve } from './motionPath.js';
import { smartPath } from './maskShape.js';
import { CLONER_DEFAULTS } from './cloner.js';
import { animatorField } from './textAnimator.js';
import { itemBase, setItemBase } from './shapeItems.js';
import { movesAt, withMoves } from './moves.js';
/*
 * Studio project model. A project is one plain JSON document (no blobs), so it can be cloned
 * for undo, saved to IndexedDB and turned into a template. Media bytes live in IndexedDB
 * separately, keyed by media id (see db.js).
 *
 * Coordinates: clip.transform.x / y are offsets of the clip centre from the frame centre, as a
 * fraction of the frame width / height. scale 1 = the media fitted to its box. Times are seconds.
 */

export const uid = (prefix = '') => `${prefix}${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;

export const ASPECTS = {
  '16:9': [16, 9],
  '9:16': [9, 16],
  '1:1': [1, 1],
  '4:5': [4, 5],
  '21:9': [21, 9],
};
export { FRAME_RATES, exactFps, fpsLabel, measuredFps, partsToTime };
export const RESOLUTIONS = { '720p': 720, '1080p': 1080, '4K': 2160 };

/**
 * A custom canvas: settings.aspect 'custom' with settings.width / settings.height in pixels.
 * Sides are even (video encoders need it) and between CANVAS_MIN and CANVAS_MAX.
 */
export const CANVAS_MIN = 16;
export const CANVAS_MAX = 8192;
export const isCustomCanvas = (settings) => settings?.aspect === 'custom' && settings.width > 0 && settings.height > 0;
export const canvasSide = (n) => Math.min(CANVAS_MAX, Math.max(CANVAS_MIN, Math.round((Number(n) || CANVAS_MIN) / 2) * 2));

/** The canvas shape as [w, h] (a preset's ratio, or a custom canvas's pixels). */
export function aspectOf(settings) {
  if (isCustomCanvas(settings)) return [settings.width, settings.height];
  return ASPECTS[settings?.aspect] || ASPECTS['16:9'];
}

/** How the canvas shape reads to people: "16:9", or "1080 × 1350" for a custom canvas. */
export const aspectLabel = (settings) => (isCustomCanvas(settings) ? `${settings.width} × ${settings.height}` : settings?.aspect || '16:9');

/** Make the canvas a custom size (in place). */
export function setCanvasSize(settings, width, height) {
  settings.aspect = 'custom';
  settings.width = canvasSide(width);
  settings.height = canvasSide(height);
  return settings;
}

/** Back to a preset shape (in place): the custom pixels are forgotten. */
export function setAspect(settings, aspect) {
  settings.aspect = aspect;
  delete settings.width;
  delete settings.height;
  return settings;
}

/** Output size in pixels: the short side is the resolution (so 9:16 1080p = 1080x1920). */
export function frameSize(settings) {
  if (isCustomCanvas(settings)) return { width: canvasSide(settings.width), height: canvasSide(settings.height) };
  const [aw, ah] = ASPECTS[settings.aspect] || ASPECTS['16:9'];
  const short = RESOLUTIONS[settings.resolution] || 1080;
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  if (aw >= ah) return { width: even((short * aw) / ah), height: even(short) };
  return { width: even(short), height: even((short * ah) / aw) };
}

/**
 * Two kinds of track, as in Premiere / Resolve: video tracks (V1, V2, …) hold every visual clip —
 * footage, images, text, stickers, overlays, adjustment layers — and audio tracks hold sound.
 * Older documents also had 'overlay', 'text' and 'adjust' tracks; those are read as video tracks.
 */
export const TRACK_TYPES = ['video', 'audio'];
export const trackKind = (type) => (type === 'audio' ? 'audio' : 'video');

export function makeTrack(type, extra = {}) {
  const kind = trackKind(type);
  return { id: uid('t_'), type: kind, name: kind === 'audio' ? 'Audio' : 'Video', locked: false, hidden: false, muted: false, solo: false, ...extra };
}

// ax / ay: anchor point, an offset from the layer's centre as a fraction of the frame (Advanced mode)
export const DEFAULT_TRANSFORM = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false, ax: 0, ay: 0 };
export const DEFAULT_CROP = { l: 0, t: 0, r: 0, b: 0 };
/** HSL secondary as it starts: skin tones. */
export const COLOR_SECONDARY = { on: true, hue: 30, hueRange: 25, satMin: 15, satMax: 100, lumMin: 5, lumMax: 95, soft: 10, show: false, exposure: 0, temperature: 0, tint: 0, saturation: 0, hueShift: 0 };
export const DEFAULT_COLOR = {
  exposure: 0, brightness: 0, contrast: 0, saturation: 0, vibrance: 0, temperature: 0, tint: 0,
  highlights: 0, shadows: 0, sharpness: 0, vignette: 0, hue: 0,
  // Lumetri: white / black points, faded film (0..100) and the vignette's shape (-100..100, 0 = default)
  whites: 0, blacks: 0, fade: 0, vignetteMid: 0, vignetteRound: 0, vignetteFeather: 0,
  // hue vs hue, hue vs saturation, luma vs saturation: points 0..1, y 0.5 = no change
  hueCurves: { hh: [[0, 0.5], [1, 0.5]], hs: [[0, 0.5], [1, 0.5]], ls: [[0, 0.5], [1, 0.5]] },
  // HSL secondary: { on, hue, hueRange, satMin, satMax, lumMin, lumMax, soft, show, exposure, temperature, tint, saturation, hueShift }
  secondary: null,
  // per-colour HSL: 8 bands x [hue shift, saturation, lightness], -100..100
  hsl: Array.from({ length: 8 }, () => [0, 0, 0]),
  // curves: control points 0..1 per channel
  curves: { m: [[0, 0], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] },
  // colour wheels (lift / gamma / gain) as [r, g, b] offsets, -1..1
  wheels: { lift: [0, 0, 0], gamma: [0, 0, 0], gain: [0, 0, 0] },
  lutId: null,
  lutIntensity: 1,
  filter: null, // a FILTERS id
  filterIntensity: 1,
};
export const DEFAULT_AUDIO = {
  volume: 1, fadeIn: 0, fadeOut: 0, pitch: 0, eq: { low: 0, mid: 0, high: 0 },
  denoise: false, enhance: false, voice: 'none', duck: false, role: 'auto', // role: auto | voice | music
};
export const DEFAULT_TEXT = {
  content: 'Your text', font: 'Montserrat', weight: 800, italic: false, size: 80, color: '#ffffff',
  strokeColor: '#000000', strokeWidth: 0, shadow: true, shadowColor: 'rgba(0,0,0,0.6)', shadowBlur: 12,
  background: false, bgColor: 'rgba(0,0,0,0.6)', bgPadding: 18, bgPad: null, bgRadius: 12,
  // background shape: 'block' (one box, the old look) | 'fit' (follows each line) | 'bars' (a bar per line,
  // bgGap apart) | 'words' (a box per word) | 'underline' (a marker under each line); bgAnim: how it appears
  bgMode: 'block', bgGap: 8, bgAnim: 'none',
  // the Devanagari font for Hindi letters when `font` has none (null: Noto Sans Devanagari, as before)
  hiFont: null,
  letterSpacing: 0, lineHeight: 1.15, align: 'center', uppercase: false,
  // all-caps text sits in the middle of its box (client engine/draw.js capShift). Text made before this
  // existed has no such field and keeps its place.
  capCenter: true,
  // wordSpacing: extra px at each space; paraSpacing: extra space after each line break (Enter); indent:
  // the first line of each paragraph pushed in; list: bullets / numbers / icons before each line
  // (client engine/textList.js), null for none
  wordSpacing: 0, paraSpacing: 0, indent: 0, list: null,
  // text box: words wrap inside boxW x boxH (design units); boxFit 'shrink' | 'height' | 'none'
  box: false, boxW: 800, boxH: 300, boxFit: 'shrink', vAlign: 'middle',
  // After Effects style text animators (engine/textAnimator.js), used when `advanced` is on
  advanced: false, animators: [],
  anim: { in: 'none', out: 'none', loop: 'none', inDuration: 0.5, outDuration: 0.5 },
};
/**
 * Text on a path (client engine/textPath.js): text.path is 'arc', 'circle' or 'wave' ('none' or
 * missing: straight), and these are its settings, each can be keyframed. pathBend: degrees the arc
 * goes round (below 0: a smile); pathRadius: px, below 0 reads along the bottom of the circle;
 * pathOffset: degrees along the arc / circle, px along the wave; pathHeight / pathLength: the wave.
 *
 * 'mask' runs along one of the layer's own masks (text.pathMask: its id), which then no longer cuts
 * the text. pathStart / pathEnd: px left free at each end; pathReverse: from the other end, on the
 * other side; pathUpright: letters stay upright; pathOpen: the side that closes the mask is left out.
 * The layer keeps the size it had when the path was picked (text.pathBox), so typing doesn't stretch it.
 */
/**
 * text.align: a justified text fills the width on every line that wraps (the words move apart); the
 * name says where the last line of a paragraph goes. In vertical text (path 'vertical': letters under
 * each other, columns from right to left) left / right mean top / bottom, and text.pathSide lays
 * Latin letters on their side.
 */
export const TEXT_ALIGNS = [['left', 'Left'], ['center', 'Centre'], ['right', 'Right'], ['justify', 'Justify, last line left'], ['justifyCenter', 'Justify, last line centred'], ['justifyRight', 'Justify, last line right'], ['justifyAll', 'Justify every line']];
/** The side lines that aren't stretched stand on. */
export const alignSide = (align) => ({ left: 'left', right: 'right', justify: 'left', justifyAll: 'left', justifyRight: 'right' }[align] || 'center');
export const TEXT_PATH = { pathBend: 120, pathRadius: 300, pathOffset: 0, pathHeight: 40, pathLength: 600, pathStart: 0, pathEnd: 0 };
export const TEXT_PATHS = [['none', 'Straight'], ['arc', 'Arc'], ['circle', 'Circle'], ['wave', 'Wave'], ['mask', 'Mask'], ['vertical', 'Vertical']];
/** The settings each kind of path uses. */
export const TEXT_PATH_KEYS = { arc: ['pathBend', 'pathOffset'], circle: ['pathRadius', 'pathOffset'], wave: ['pathHeight', 'pathLength', 'pathOffset'], mask: ['pathStart', 'pathEnd', 'pathOffset'], vertical: [] };
/** Put a text on one of its masks (`box`: the text's size now, px of a 1080-high frame). */
export function textOnMask(clip, maskId, box) {
  const m = clip.masks?.find((x) => x.id === maskId) || clip.masks?.find((x) => x.points?.length > 1);
  if (!m) return false;
  m.mode = 'none';
  Object.assign(clip.text, { path: 'mask', pathMask: m.id, pathBox: clip.text.pathBox || { w: box.w, h: box.h } });
  return true;
}
/** A text's settings with the path it runs along at local time t, for whatever draws or measures it. */
export function textWithPath(clip, t = 0) {
  if (clip.text?.path !== 'mask') return clip.text;
  const keys = Object.fromEntries(TEXT_PATH_KEYS.mask.map((k) => [k, valueAt(clip, `text.${k}`, t)]));
  return { ...clip.text, ...keys, pathPoints: valueAt(clip, `mask.${clip.text.pathMask}.path`, t) };
}
export const DEFAULT_MASK = { type: 'none', x: 0, y: 0, w: 0.6, h: 0.6, rotation: 0, feather: 0.02, invert: false, strokes: [] };
export const DEFAULT_CHROMA = { enabled: false, color: '#00ff00', tolerance: 0.3, softness: 0.1, spill: 0.5 };
export const DEFAULT_BG_FILL = { type: 'none', color: '#000000', blur: 30, mediaId: null };

export const VISUAL_KINDS = ['video', 'image', 'gif', 'text', 'shape', 'sticker', 'motion', 'lottie', 'overlay', 'color', 'compound', 'placeholder', 'null', 'camera', 'light', 'model'];
export const hasAudio = (clip, media) => clip.kind === 'audio' || (clip.kind === 'video' && media?.hasAudio !== false);

export function makeClip(kind, fields = {}) {
  const base = {
    id: uid('c_'),
    kind,
    trackId: null,
    mediaId: null,
    start: 0,
    duration: 5,
    in: 0, // source time where the clip starts
    speed: 1,
    reverse: false,
    ramp: null, // speed ramp preset id or { points: [[u, speed, ease?]] } (ease: smooth | linear | hold)
    interp: 'none', // retiming between source frames: none (frame sampling) | blend | flow (optical flow)
    freeze: false, // shows the frame at `in` for the whole clip
    transform: { ...DEFAULT_TRANSFORM },
    crop: { ...DEFAULT_CROP },
    box: { x: 0, y: 0, w: 1, h: 1 }, // the cell the media is fitted into (split screen), frame fractions
    fit: 'contain',
    kenBurns: null, // { from: { scale, x, y }, to: { scale, x, y } }
    blend: 'normal',
    color: structuredClone(DEFAULT_COLOR),
    effects: [], // [{ id, type, intensity, params }]
    mask: structuredClone(DEFAULT_MASK),
    chroma: { ...DEFAULT_CHROMA },
    cutout: false, // AI background removal
    mosaic: [], // [{ id, x, y, w, h, kind: 'pixelate' | 'blur', size, track: [[t, x, y]] }]
    bgFill: { ...DEFAULT_BG_FILL },
    audio: structuredClone(DEFAULT_AUDIO),
    keyframes: {}, // prop -> [{ t, v, ease }]
    transitionIn: null, // { type, duration } with the clip before it on the same track
    transitionOut: null, // { type, duration } at the clip's end when no clip follows (e.g. fade to black)
    fade: { in: 0, out: 0 }, // opacity fade handles, seconds
    // moves: ready-made animations (moves.js), only on clips that have one
    label: null, // label colour (Premiere / Resolve style); null = the media's or the kind's colour
    groupId: null,
    name: '',
    // Advanced mode (After Effects style) layer settings; Basic mode leaves them alone
    parentId: null, // layer this one is linked to: it follows the parent's position, scale and rotation
    matte: null, // { id, mode: 'alpha' | 'alphaInv' | 'luma' | 'lumaInv' } track matte from another layer
    hidden: false, // video switch (eye)
    solo: false,
    locked: false,
    shy: false,
    fxOff: false, // effects switch
    preserve: false, // preserve underlying transparency
    guide: false, // guide layer: shown while editing, never exported
    motionBlur: false, // needs the project's motion blur switch too
    expr: null, // { [property]: { code, on } } expressions (engine/expressions.js)
    controls: null, // [{ id, type: 'slider' | 'angle' | 'checkbox' | 'point', name, value }] expression controls
    corners: null, // { tl, tr, br, bl } rounded corners, px of a 1080-high frame (media, solids, rectangles), keys corner.<tl…>
    glass: null, // { on, blur, saturation, brightness } frosted glass: blurs what is behind the layer, keys glass.<…>
    cloner: null, // { on, mode, … } copies of the layer in a line, grid or circle (cloner.js), keys clone.<…>
    masks: null, // [{ id, name, mode, inverted, points, feather, opacity, expansion }] layer masks (Advanced mode)
    gfx: null, // [{ id, type, enabled, params }] GPU effect stack (engine/gfx), keys gfx.<id>.<param>
    threeD: false, // 3D layer switch (engine/three): z position, x / y rotation, cameras and lights
    material: null, // 3D material options (casts / accepts shadows and lights, specular…)
    // orient: true = turns along its path, 'camera' = a 3D layer that keeps facing the camera
    // model: { primitive, color, w, h, d, tube } a built-in 3D shape (kind 'model' without a file), keys mesh.<…>
    extrude: null, // { depth, bevel, bevelSegments, sideColor, bevelColor, backFace, backColor }: extruded 3D layer (traced from its outline)
  };
  const clip = { ...base, ...fields };
  if (kind === 'text') clip.text = { ...structuredClone(DEFAULT_TEXT), ...(fields.text || {}) };
  return clip;
}

/** Timeline end of a clip. */
export const clipEnd = (c) => c.start + c.duration;

/** settings.length: a length of its own, which doesn't follow the last layer. */
export function projectDuration(doc) {
  return doc.settings?.length > 0 ? doc.settings.length : contentEnd(doc);
}

/** Where the last clip ends. */
export function contentEnd(doc) {
  return doc.clips.reduce((max, c) => Math.max(max, clipEnd(c)), 0);
}

/** How far the timeline goes: room after the last clip, as in Resolve. The playhead can go anywhere up to here. */
export function timelineEnd(doc) {
  return Math.max(projectDuration(doc), contentEnd(doc)) + 30 > 60 ? Math.max(projectDuration(doc), contentEnd(doc)) + 30 : 60;
}

export function newProject({ name = 'Untitled project', aspect = '16:9', resolution = '1080p', fps = 30 } = {}) {
  const now = Date.now();
  const main = makeTrack('video', { name: 'Video 1', main: true });
  return {
    id: uid('p_'),
    version: 1,
    name,
    createdAt: now,
    updatedAt: now,
    settings: { aspect, resolution, fps, background: '#000000', magnetic: true },
    workArea: null, // { start, end }: the part Advanced mode previews (B / N)
    // top of the list = top of the stack (drawn last)
    tracks: [makeTrack('video', { name: 'Video 3' }), makeTrack('video', { name: 'Video 2' }), main, makeTrack('audio', { name: 'Audio 1' })],
    clips: [],
    markers: [],
    media: [], // media metadata (see media.js)
    folders: [],
    // Framity captions (see captions.js): transcript tied to a media item + a caption template style
    captions: { mediaId: null, segments: [], style: { ...DEFAULT_CAPTION_STYLE }, presetId: 'hormozi', language: 'auto', engine: 'studio', capflowProjectId: null, enabled: true },
    fonts: [], // { family, kind: 'google' | 'custom', mediaId }
    luts: [], // { id, name, size, data: number[] }
  };
}

// ---- speed ---------------------------------------------------------------------------------

/** Speed-ramp presets as [position in clip 0..1, speed multiplier]. */
export const SPEED_RAMPS = {
  montage: [[0, 1], [0.3, 1], [0.4, 4], [0.6, 4], [0.7, 1], [1, 1]],
  hero: [[0, 1], [0.35, 1], [0.45, 0.25], [0.65, 0.25], [0.75, 1], [1, 1]],
  bullet: [[0, 3], [0.4, 3], [0.5, 0.2], [0.7, 0.2], [0.8, 3], [1, 3]],
  jumpcut: [[0, 1], [0.45, 1], [0.5, 6], [0.6, 6], [0.65, 1], [1, 1]],
  flashIn: [[0, 5], [0.3, 1], [1, 1]],
  flashOut: [[0, 1], [0.7, 1], [1, 5]],
};

/**
 * How the in-between frames of a retimed clip are made, as in Premiere / Resolve:
 *   none  frame sampling (repeats / drops frames)
 *   blend frame blending (cross-fades neighbouring frames)
 *   flow  optical flow (estimates motion and draws new frames: smooth slow motion)
 */
export const RETIME_MODES = [
  ['none', 'Frame sampling'],
  ['blend', 'Frame blending'],
  ['flow', 'Optical flow'],
];
/** Segment interpolation of a speed-curve point (applies from that point to the next). */
export const RAMP_EASES = [
  ['smooth', 'Smooth'],
  ['linear', 'Linear'],
  ['hold', 'Hold'],
];
export const MIN_RAMP_SPEED = 0.05;
export const MAX_RAMP_SPEED = 20;

export function rampPoints(clip) {
  if (!clip.ramp) return null;
  if (typeof clip.ramp === 'string') return SPEED_RAMPS[clip.ramp] || null;
  return clip.ramp.points || null;
}

/*
 * Speed curves, v2 (After Effects style). A point is { u, s, k, ii, io, si, so }:
 *   u  position in the clip 0..1, s speed multiplier
 *   k  auto   tangent follows the neighbours (monotone, never overshoots)
 *      ease   flat tangent, eases in and out of the point
 *      linear tangents aim at the neighbours (straight segments)
 *      hold   keeps this speed until the next point (step)
 *      free   handles set by hand: si / so slopes, ii / io influence
 *   ii / io  handle length as a fraction of the segment on that side (0.02..1)
 * Segments are cubic Beziers in (u, log10 speed), so what the graph draws is exactly what plays.
 * Old curves ([u, s, ease] arrays) keep their old maths below.
 */
export const CURVE_KINDS = [
  ['auto', 'Auto'],
  ['ease', 'Ease'],
  ['linear', 'Linear'],
  ['hold', 'Hold'],
];
const LOG_MIN = Math.log10(MIN_RAMP_SPEED), LOG_MAX = Math.log10(MAX_RAMP_SPEED);
const lg = (s) => Math.log10(Math.max(MIN_RAMP_SPEED, Math.min(MAX_RAMP_SPEED, s)));

export const isCurveV2 = (points) => !!points?.length && !Array.isArray(points[0]);

const P = (u, s, k = 'ease') => ({ u, s, k });
/** Presets for the curve editor (stored on the clip as { v: 2, preset, points }). */
export const CURVE_PRESETS = {
  montage: [P(0, 1), P(0.3, 1), P(0.42, 4), P(0.58, 4), P(0.7, 1), P(1, 1)],
  hero: [P(0, 1), P(0.33, 1), P(0.45, 0.25), P(0.63, 0.25), P(0.75, 1), P(1, 1)],
  bullet: [P(0, 3), P(0.38, 3), P(0.5, 0.2), P(0.68, 0.2), P(0.8, 3), P(1, 3)],
  jumpcut: [P(0, 1), P(0.44, 1), P(0.5, 6), P(0.6, 6), P(0.66, 1), P(1, 1)],
  flashIn: [P(0, 5, 'auto'), P(0.3, 1), P(1, 1)],
  flashOut: [P(0, 1), P(0.7, 1), P(1, 5, 'auto')],
  speedUp: [P(0, 1), P(1, 4)],
  slowDown: [P(0, 1), P(1, 0.3)],
};

/** Old [u, s, ease] points as v2 points that look about the same. */
export function toCurveV2(points) {
  if (!points?.length) return [{ u: 0, s: 1, k: 'auto' }, { u: 1, s: 1, k: 'auto' }];
  if (isCurveV2(points)) return points.map((p) => ({ ...p }));
  // smoothstep is a flat-tangent Bezier with 1/3 handles
  return points.map(([u, s, ease]) => (ease === 'hold' || ease === 'linear' ? { u, s, k: ease } : { u, s, k: 'ease', ii: 1 / 3, io: 1 / 3 }));
}

/** In / out handles of every point: [{ mi, mo, ii, io }] (slopes in log10 speed per unit u). */
export function curveHandles(points) {
  const n = points.length;
  const y = points.map((p) => lg(p.s));
  const sec = [];
  for (let i = 0; i < n - 1; i++) sec.push((y[i + 1] - y[i]) / Math.max(1e-6, points[i + 1].u - points[i].u));
  return points.map((p, i) => {
    const left = i > 0 ? sec[i - 1] : null, right = i < n - 1 ? sec[i] : null;
    let mi = 0, mo = 0, ii = 1 / 3, io = 1 / 3;
    if (p.k === 'free') {
      mi = p.si ?? 0;
      mo = p.so ?? mi;
      ii = p.ii ?? 1 / 3;
      io = p.io ?? 1 / 3;
    } else if (p.k === 'linear') {
      mi = left ?? 0;
      mo = right ?? 0;
    } else if (p.k === 'ease' || p.k === 'hold') {
      ii = io = p.ii ?? 0.45;
    } else if (left != null && right != null) {
      // Fritsch-Carlson: flat at peaks and valleys, otherwise a weighted harmonic mean
      if (left * right > 0) {
        const h0 = p.u - points[i - 1].u, h1 = points[i + 1].u - p.u;
        const w1 = 2 * h1 + h0, w2 = h1 + 2 * h0;
        mi = mo = (w1 + w2) / (w1 / left + w2 / right);
      }
    }
    return { mi, mo, ii, io };
  });
}

const bez = (a, b, c, d, t) => {
  const m = 1 - t;
  return m * m * m * a + 3 * m * m * t * b + 3 * m * t * t * c + t * t * t * d;
};

/** One segment's Bezier control points in (u, log speed): [x0, y0, x1, y1, x2, y2, x3, y3]. */
export function curveSegment(points, handles, i) {
  const a = points[i], b = points[i + 1];
  const du = b.u - a.u;
  const ya = lg(a.s), yb = lg(b.s);
  if (a.k === 'hold') return [a.u, ya, a.u + du / 3, ya, b.u - du / 3, ya, b.u, ya];
  const ha = handles[i], hb = handles[i + 1];
  const oa = Math.max(0.02, Math.min(1, ha.io)) * du, ib = Math.max(0.02, Math.min(1, hb.ii)) * du;
  return [a.u, ya, a.u + oa, ya + ha.mo * oa, b.u - ib, yb - hb.mi * ib, b.u, yb];
}

function curveAt(points, u) {
  if (u <= points[0].u) return points[0].s;
  const n = points.length;
  if (u >= points[n - 1].u) return points[n - 1].s;
  let i = 0;
  while (i < n - 2 && u > points[i + 1].u) i++;
  if (points[i].k === 'hold') return points[i].s;
  const [x0, y0, x1, y1, x2, y2, x3, y3] = curveSegment(points, curveHandles(points), i);
  // u(t) is monotone (handles stay inside the segment): Newton steps with a bisection guard
  let lo = 0, hi = 1, t = (u - x0) / Math.max(1e-9, x3 - x0);
  for (let k = 0; k < 12; k++) {
    const x = bez(x0, x1, x2, x3, t) - u;
    if (Math.abs(x) < 1e-7) break;
    if (x > 0) hi = t;
    else lo = t;
    const m = 1 - t;
    const dx = 3 * m * m * (x1 - x0) + 6 * m * t * (x2 - x1) + 3 * t * t * (x3 - x2);
    let nt = dx > 1e-9 ? t - x / dx : (lo + hi) / 2;
    if (nt <= lo || nt >= hi) nt = (lo + hi) / 2;
    t = nt;
  }
  const y = Math.max(LOG_MIN, Math.min(LOG_MAX, bez(y0, y1, y2, y3, t)));
  return Math.pow(10, y);
}

/** Speed multiplier of a curve at clip position u (0..1). */
export function rampAt(points, u) {
  if (isCurveV2(points)) return curveAt(points, u);
  if (u <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [u1, s1] = points[i];
    const [u0, s0, mode] = points[i - 1];
    if (u <= u1) {
      if (mode === 'hold') return s0;
      const k = (u - u0) / Math.max(1e-6, u1 - u0);
      // smooth (default): ease in and out between points, like a Bezier speed ramp
      const e = mode === 'linear' ? k : k * k * (3 - 2 * k);
      return s0 + (s1 - s0) * e;
    }
  }
  return points[points.length - 1][1];
}

const rampCache = new WeakMap();
/** Cumulative source-time table for a ramped clip: table[i] = source seconds at u = i / N. */
function rampTable(clip, points) {
  const key = clip.ramp;
  const cached = rampCache.get(clip);
  if (cached && cached.key === key && cached.duration === clip.duration && cached.speed === clip.speed) return cached.table;
  const N = 256;
  const table = new Float64Array(N + 1);
  const dt = clip.duration / N;
  for (let i = 1; i <= N; i++) {
    const u = (i - 0.5) / N;
    table[i] = table[i - 1] + dt * clip.speed * rampAt(points, u);
  }
  rampCache.set(clip, { key, duration: clip.duration, speed: clip.speed, table });
  return table;
}

/** How many source seconds a clip consumes. */
export function sourceLength(clip) {
  if (clip.freeze) return 0;
  if (clip.keyframes?.remap?.length) return Math.max(0, ...clip.keyframes.remap.map((f) => f.v)) - (clip.in || 0);
  const points = rampPoints(clip);
  if (!points) return clip.duration * clip.speed;
  const table = rampTable(clip, points);
  return table[table.length - 1];
}

/** Timeline duration needed to play `srcLen` source seconds with the clip's speed settings. */
export function durationForSource(clip, srcLen) {
  const points = rampPoints(clip);
  if (!points) return srcLen / clip.speed;
  // average multiplier of the ramp
  let sum = 0;
  const N = 200;
  for (let i = 0; i < N; i++) sum += rampAt(points, (i + 0.5) / N);
  return srcLen / (clip.speed * (sum / N));
}

/**
 * A pre-comp with protected parts (nested.protect: [{ start, end }] in its own time) fits the length of
 * its clip: those parts keep their speed and only the rest is stretched. clip.whole: the length the comp
 * was fitted to, once the clip is cut up. x: time in that length, T: the comp's own length.
 */
export function protectedTime(regions, T, whole, x) {
  const list = [];
  for (const r of [...regions].sort((a, b) => a.start - b.start)) {
    const a = Math.max(0, r.start, list.length ? list[list.length - 1][1] : 0), b = Math.min(T, r.end);
    if (b > a) list.push([a, b]);
  }
  const kept = list.reduce((s, [a, b]) => s + b - a, 0), free = T - kept;
  // no room for the protected parts, or nothing else to stretch: all of it, evenly
  if (whole <= kept + 1e-6 || free < 1e-6) return (x / Math.max(1e-6, whole)) * T;
  const k = (whole - kept) / free;
  let at = 0, src = 0;
  for (const [a, b] of [...list, [T, T]]) {
    const gap = (a - src) * k;
    if (x <= at + gap) return src + (x - at) / k;
    at += gap;
    if (x <= at + b - a) return a + x - at;
    at += b - a;
    src = b;
  }
  return T;
}

/** Whether a clip fits its pre-comp to its length (see protectedTime). */
export const fitsComp = (clip) => clip.kind === 'compound' && !!clip.nested?.protect?.length && clip.fit !== false && clip.nested.duration > 0
  && (clip.speed || 1) === 1 && !clip.reverse && !clip.freeze && !clip.ramp && !clip.keyframes?.remap?.length;

/** The moment of its pre-comp a clip shows: a comp with a frame rate of its own only moves on its frames. */
function compMoment(clip, local) {
  const n = clip.nested;
  const t = fitsComp(clip) ? protectedTime(n.protect, n.fixed ? n.duration : Math.max(n.duration, contentEnd(n)), clip.whole || clip.duration, (clip.whole ? clip.in || 0 : 0) + local) : plainSourceTime(clip, local);
  return n.fps > 0 ? Math.floor(t * n.fps + 1e-4) / n.fps : t;
}

/** Source media time shown at clip-local time `local` (0..duration). */
export const sourceTimeAt = (clip, local) => (clip.kind === 'compound' && clip.nested ? compMoment(clip, local) : plainSourceTime(clip, local));

function plainSourceTime(clip, local) {
  if (clip.freeze) return clip.in;
  // time remapping (Advanced mode): keyframes say which source second shows when
  if (clip.keyframes?.remap?.length) return Math.max(0, valueAt(clip, 'remap', local));
  const len = sourceLength(clip);
  let offset;
  const points = rampPoints(clip);
  if (!points) offset = local * clip.speed;
  else {
    const table = rampTable(clip, points);
    const N = table.length - 1;
    const f = Math.max(0, Math.min(N, (local / clip.duration) * N));
    const i = Math.floor(f);
    offset = i >= N ? table[N] : table[i] + (table[i + 1] - table[i]) * (f - i);
  }
  return clip.reverse ? clip.in + Math.max(0, len - offset) : clip.in + offset;
}

/** Playback rate the clip has at `local` (for <video>.playbackRate / audio). */
export function rateAt(clip, local) {
  if (clip.freeze) return 0;
  if (clip.keyframes?.remap?.length) {
    const h = 1 / 60;
    return Math.min(MAX_RAMP_SPEED, Math.abs(valueAt(clip, 'remap', local + h) - valueAt(clip, 'remap', local - h)) / (2 * h));
  }
  const points = rampPoints(clip);
  return clip.speed * (points ? rampAt(points, local / clip.duration) : 1);
}

// ---- keyframes -----------------------------------------------------------------------------

export const ANIMATABLE = [
  { key: 'x', label: 'Position X', get: (c) => c.transform.x },
  { key: 'y', label: 'Position Y', get: (c) => c.transform.y },
  { key: 'scale', label: 'Scale', get: (c) => c.transform.scale },
  // the height's own scale, once X and Y were set apart (see scaleSplit); until then it follows scale
  { key: 'scaleY', label: 'Scale Y', get: (c) => c.transform.scaleY ?? c.transform.scale },
  { key: 'rotation', label: 'Rotation', get: (c) => c.transform.rotation },
  { key: 'opacity', label: 'Opacity', get: (c) => c.transform.opacity },
  { key: 'ax', label: 'Anchor X', get: (c) => c.transform.ax ?? 0 },
  // Advanced mode 3D: z in comp pixels (positive = away from the viewer), rotations in degrees
  { key: 'z', label: 'Position Z', get: (c) => c.transform.z ?? 0 },
  { key: 'rx', label: 'X Rotation', get: (c) => c.transform.rx ?? 0 },
  { key: 'ry', label: 'Y Rotation', get: (c) => c.transform.ry ?? 0 },
  { key: 'ay', label: 'Anchor Y', get: (c) => c.transform.ay ?? 0 },
  { key: 'crop.l', label: 'Crop left', get: (c) => c.crop.l },
  { key: 'crop.t', label: 'Crop top', get: (c) => c.crop.t },
  { key: 'crop.r', label: 'Crop right', get: (c) => c.crop.r },
  { key: 'crop.b', label: 'Crop bottom', get: (c) => c.crop.b },
  { key: 'volume', label: 'Volume', get: (c) => c.audio.volume },
  { key: 'color.brightness', label: 'Brightness', get: (c) => c.color.brightness },
  { key: 'color.contrast', label: 'Contrast', get: (c) => c.color.contrast },
  { key: 'color.saturation', label: 'Saturation', get: (c) => c.color.saturation },
  { key: 'color.exposure', label: 'Exposure', get: (c) => c.color.exposure },
  { key: 'color.temperature', label: 'Temperature', get: (c) => c.color.temperature ?? 0 },
  { key: 'color.tint', label: 'Tint', get: (c) => c.color.tint ?? 0 },
  { key: 'color.highlights', label: 'Highlights', get: (c) => c.color.highlights ?? 0 },
  { key: 'color.shadows', label: 'Shadows', get: (c) => c.color.shadows ?? 0 },
  { key: 'color.whites', label: 'Whites', get: (c) => c.color.whites ?? 0 },
  { key: 'color.blacks', label: 'Blacks', get: (c) => c.color.blacks ?? 0 },
  { key: 'color.vibrance', label: 'Vibrance', get: (c) => c.color.vibrance ?? 0 },
  { key: 'color.vignette', label: 'Vignette', get: (c) => c.color.vignette ?? 0 },
];

/** Shape operators (Advanced mode): Trim Paths and Repeater settings on a shape layer, and their defaults. */
export const SHAPE_OPS = {
  trimStart: 0, trimEnd: 1, trimOffset: 0,
  repCopies: 3, repX: 120, repY: 0, repRot: 0, repScale: 1, repOpacity: 1,
  roRadius: 40,
  zzSize: 20, zzRidges: 5, zzSmooth: 0,
  puAmount: 0.4,
  twAngle: 60,
  wiSize: 24, wiDetail: 3, wiSpeed: 2,
  ofAmount: 30,
  daLength: 40, daGap: 30, daOffset: 0,
  taStart: 0.5, taEnd: 0.5,
  waAmount: 0.6, waLength: 80, waPhase: 0,
};

/**
 * What can be added to a shape layer: id is the switch on clip.shape, prefix starts the names of
 * its settings (SHAPE_OPS), stroke: it only shows on an outline. Path operators run in this order.
 */
export const SHAPE_OPERATORS = [
  { id: 'round', label: 'Round Corners', prefix: 'ro' },
  { id: 'zigzag', label: 'Zig Zag', prefix: 'zz' },
  { id: 'pucker', label: 'Pucker & Bloat', prefix: 'pu' },
  { id: 'twist', label: 'Twist', prefix: 'tw' },
  { id: 'wiggle', label: 'Wiggle Paths', prefix: 'wi' },
  { id: 'offset', label: 'Offset Paths', prefix: 'of' },
  { id: 'trim', label: 'Trim Paths', prefix: 'trim', stroke: true },
  { id: 'dash', label: 'Dashes', prefix: 'da', stroke: true },
  { id: 'taper', label: 'Taper', prefix: 'ta', stroke: true },
  { id: 'wave', label: 'Wave', prefix: 'wa', stroke: true },
  { id: 'repeat', label: 'Repeater', prefix: 'rep' },
];
/** The operator a setting like "zzSize" or "shape.zzSize" belongs to, or null. */
export const shapeOperatorOf = (key) => {
  const k = key.replace(/^shape\./, '');
  return Object.hasOwn(SHAPE_OPS, k) ? SHAPE_OPERATORS.find((o) => new RegExp(`^${o.prefix}[A-Z]`).test(k)) || null : null;
};

/** Frosted glass (background blur) settings: blur in px of a 1080-high frame, the others -100..100. */
export const GLASS_DEFAULTS = { blur: 24, saturation: 0, brightness: 0 };
export const CORNERS = ['tl', 'tr', 'br', 'bl'];
/** Numbers of a text that can be keyframed besides its colours and path: [text.<key>, label, min, max, unit]. */
export const TEXT_NUMBERS = [['size', 'Size', 4, 1000, ' px'], ['weight', 'Weight', 1, 1000, ''], ['letterSpacing', 'Letter Spacing', -200, 500, ' px'], ['wordSpacing', 'Word Spacing', -200, 500, ' px'], ['lineHeight', 'Line Height', 0.2, 5, ''], ['strokeWidth', 'Stroke Width', 0, 200, ' px']];
/** Is the layer's glass on? */
export const hasGlass = (clip) => !!clip.glass && clip.glass.on !== false;
/** Can the layer have glass? */
export const canGlass = (clip) => VISUAL_KINDS.includes(clip.kind) && !['null', 'camera', 'light', 'model'].includes(clip.kind);
/** Can the layer have rounded corners? Pictures, solids and pre-comps, and rectangle shapes. */
export const canRound = (clip) => (clip.kind === 'shape' ? ['rect', 'roundRect'].includes(clip.shape?.type) : ['video', 'image', 'gif', 'lottie', 'compound', 'placeholder', 'color', 'overlay'].includes(clip.kind));
/** The radius a corner starts from when it is switched on (a rounded rectangle keeps how it looks). */
export const startRadius = (clip) => (clip.shape?.type === 'roundRect' ? Math.round(Math.min(clip.shape.w || 300, clip.shape.h || 300) * 0.2) : 24);
/** Switch rounded corners on (radius: a number, or [tl, tr, br, bl]) or off (null). */
export function setCorners(clip, radius) {
  for (const k of CORNERS) if (clip.keyframes) delete clip.keyframes[`corner.${k}`];
  clip.corners = radius == null ? null : Object.fromEntries(CORNERS.map((k, i) => [k, Math.max(0, Array.isArray(radius) ? radius[i] ?? 0 : radius)]));
}

// numeric settings kept in an object of their own (3D, glass, corners) that can be keyframed, and
// where they live on the clip
const THREE_GROUPS = {
  cam: { field: 'cam', defaults: { poiZ: 0, aperture: 25, blur: 100, stereoDepth: 3 } },
  light: { field: 'light', defaults: { intensity: 100, cone: 90, feather: 50 } },
  ex: { field: 'extrude', defaults: { depth: 0 } },
  mesh: { field: 'model', defaults: { w: 400, h: 400, d: 400, tube: 35 } },
  glass: { field: 'glass', defaults: GLASS_DEFAULTS },
  clone: { field: 'cloner', defaults: CLONER_DEFAULTS },
  corner: { field: 'corners', defaults: { tl: 0, tr: 0, br: 0, bl: 0 } },
};

/** Base (un-keyframed) value of an animatable property, including effect intensities `fx.<id>`. */
export function baseValue(clip, key) {
  if (key.startsWith('fx.')) return clip.effects.find((e) => e.id === key.slice(3))?.intensity ?? 0;
  if (key.startsWith('text.')) return clip.text?.[key.slice(5)] ?? DEFAULT_TEXT[key.slice(5)] ?? TEXT_PATH[key.slice(5)] ?? 0;
  if (key.startsWith('ta.')) {
    const at = animatorField(clip, key);
    return at ? at.of[at.field] ?? at.def : 0;
  }
  if (key === 'fill') return clip.fill ?? '#222222';
  if (key.startsWith('item.')) return itemBase(clip.shape, key);
  if (key === 'shape.path') return outlineOf(clip.shape, clip.corners);
  if (key.startsWith('shape.')) return clip.shape?.[key.slice(6)] ?? SHAPE_OPS[key.slice(6)] ?? (key === 'shape.w' || key === 'shape.h' ? 300 : 0);
  if (key.startsWith('ctrl.')) {
    const [, id, axis] = key.split('.');
    const c = clip.controls?.find((x) => x.id === id);
    if (!c) return 0;
    return axis ? (c.value?.[axis === 'x' ? 0 : 1] ?? 0) : (c.value ?? 0);
  }
  // time remapping: which second of the source shows; untouched it is the clip's in point
  if (key === 'remap') return clip.in || 0;
  if (key.startsWith('gfx.')) {
    const [, id, param] = key.split('.');
    const v = clip.gfx?.find((x) => x.id === id)?.params?.[param];
    return typeof v === 'number' ? v : 0;
  }
  // camera (cam.zoom, cam.poiX…), light (light.intensity…), extrusion (ex.depth), glass (glass.blur…)
  // and corner (corner.tl…) settings
  const group = THREE_GROUPS[key.split('.')[0]];
  if (group) {
    const v = clip[group.field]?.[key.slice(key.indexOf('.') + 1)];
    return typeof v === 'number' ? v : group.defaults[key.slice(key.indexOf('.') + 1)] ?? 0;
  }
  if (key.startsWith('mask.')) {
    const [, id, field] = key.split('.');
    const m = clip.masks?.find((x) => x.id === id);
    if (!m) return field === 'path' ? [] : 0;
    return field === 'path' ? m.points : m[field] ?? MASK_DEFAULTS[field] ?? 0;
  }
  const def = ANIMATABLE.find((a) => a.key === key);
  if (def) return def.get(clip);
  // any other numeric colour setting (fade, vignette shape…) can be keyframed too
  if (key.startsWith('color.')) {
    const v = clip.color?.[key.slice(6)] ?? DEFAULT_COLOR[key.slice(6)];
    return typeof v === 'number' ? v : 0;
  }
  return 0;
}

export function setBaseValue(clip, key, value) {
  if (key.startsWith('fx.')) {
    const fx = clip.effects.find((e) => e.id === key.slice(3));
    if (fx) fx.intensity = value;
    return;
  }
  if (key.startsWith('item.')) return setItemBase(clip.shape, key, value);
  if (key === 'shape.path') {
    if (clip.shape && value?.length) setOutline(clip.shape, value);
    return;
  }
  if (key.startsWith('shape.')) {
    if (clip.shape) clip.shape[key.slice(6)] = value;
    return;
  }
  if (key.startsWith('text.')) {
    if (clip.text) clip.text[key.slice(5)] = value;
    return;
  }
  if (key.startsWith('ta.')) {
    const at = animatorField(clip, key);
    if (at) at.of[at.field] = value;
    return;
  }
  if (key === 'fill') {
    clip.fill = value;
    return;
  }
  if (key.startsWith('ctrl.')) {
    const [, id, axis] = key.split('.');
    const c = clip.controls?.find((x) => x.id === id);
    if (!c) return;
    if (axis) c.value = axis === 'x' ? [value, c.value?.[1] ?? 0] : [c.value?.[0] ?? 0, value];
    else c.value = value;
    return;
  }
  if (key === 'remap') return;
  if (key.startsWith('mask.')) {
    const [, id, field] = key.split('.');
    const m = clip.masks?.find((x) => x.id === id);
    if (m) m[field === 'path' ? 'points' : field] = value;
    return;
  }
  if (key.startsWith('gfx.')) {
    const [, id, param] = key.split('.');
    const e = clip.gfx?.find((x) => x.id === id);
    if (e) e.params[param] = value;
    return;
  }
  const group = THREE_GROUPS[key.split('.')[0]];
  if (group) {
    clip[group.field] = { ...(clip[group.field] || {}), [key.slice(key.indexOf('.') + 1)]: value };
    return;
  }
  if (key === 'volume') clip.audio.volume = value;
  else if (key.startsWith('crop.')) clip.crop[key.slice(5)] = value;
  else if (key.startsWith('color.')) clip.color[key.slice(6)] = value;
  else clip.transform[key] = value;
}

export const EASINGS = {
  linear: [0, 0, 1, 1],
  easeIn: [0.42, 0, 1, 1],
  easeOut: [0, 0, 0.58, 1],
  easeInOut: [0.42, 0, 0.58, 1],
  backOut: [0.34, 1.56, 0.64, 1],
  hold: null,
};

/** Cubic-bezier easing (CSS semantics) solved with Newton + bisection. */
export function bezier(x1, y1, x2, y2, x) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t) => ((ax * t + bx) * t + cx) * t;
  const dsx = (t) => (3 * ax * t + 2 * bx) * t + cx;
  let t = x;
  for (let i = 0; i < 6; i++) {
    const err = sx(t) - x;
    const d = dsx(t);
    if (Math.abs(err) < 1e-5 || Math.abs(d) < 1e-6) break;
    t -= err / d;
  }
  if (t < 0 || t > 1 || Math.abs(sx(t) - x) > 1e-3) {
    let lo = 0, hi = 1;
    t = x;
    for (let i = 0; i < 30; i++) {
      if (sx(t) < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
  }
  return ((ay * t + by) * t + cy) * t;
}

/**
 * Easings no single cubic-bezier can draw (they overshoot several times), from Robert Penner's
 * set (easings.net). Stored on a keyframe by name, like the presets above.
 */
const C4 = (2 * Math.PI) / 3;
const C5 = (2 * Math.PI) / 4.5;
const bounceOut = (x) => {
  const n1 = 7.5625, d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
  if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
  return n1 * (x -= 2.625 / d1) * x + 0.984375;
};
export const EASE_FUNCS = {
  elasticIn: (x) => (x <= 0 ? 0 : x >= 1 ? 1 : -(2 ** (10 * x - 10)) * Math.sin((x * 10 - 10.75) * C4)),
  elasticOut: (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 2 ** (-10 * x) * Math.sin((x * 10 - 0.75) * C4) + 1),
  elasticInOut: (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5
    ? -(2 ** (20 * x - 10) * Math.sin((20 * x - 11.125) * C5)) / 2
    : (2 ** (-20 * x + 10) * Math.sin((20 * x - 11.125) * C5)) / 2 + 1),
  bounceIn: (x) => 1 - bounceOut(1 - x),
  bounceOut,
  bounceInOut: (x) => (x < 0.5 ? (1 - bounceOut(1 - 2 * x)) / 2 : (1 + bounceOut(2 * x - 1)) / 2),
};

/** An easing no single bezier can draw: elastic, bounce, or a spring (easing.js). */
export const isPhysicsEase = (e) => typeof e === 'string' && (!!EASE_FUNCS[e] || !!springOf(e));

/** seconds: how long the move is (a spring runs in real time; without it, it takes the time it needs). */
export function ease(name, k, seconds) {
  if (typeof name === 'string' && EASE_FUNCS[name]) return EASE_FUNCS[name](Math.max(0, Math.min(1, k)));
  const spring = springOf(name);
  if (spring) return springAt(spring, k, seconds);
  const curve = Array.isArray(name) ? name : EASINGS[name || 'linear'];
  if (curve === null) return 0; // hold
  if (!curve) return k;
  return bezier(curve[0], curve[1], curve[2], curve[3], k);
}

// expressions (engine/expressions.js) plug in here, so every animatable property can have one
let expressionHook = null;
export const setExpressionHook = (fn) => (expressionHook = fn);

/** Animated value of `key` at clip-local time `t`, with its expression applied. */
export function valueAt(clip, key, t) {
  if (expressionHook && clip.expr) {
    const v = expressionHook(clip, key, t);
    if (v !== undefined) return v;
  }
  return rawValueAt(clip, key, t);
}

/**
 * Scale X and Y. `scale` is both of them until a clip is scaled unevenly: from then on `scale` is X
 * and `scaleY` (transform.scaleY, keyframes.scaleY) is Y. Clips that were never split have neither
 * field. clip.scaleLink === false: the two are edited apart (the chain icon is off).
 */
export const scaleSplit = (clip) => clip.transform?.scaleY != null || !!clip.keyframes?.scaleY?.length;

/** Give a clip its own Y scale, equal to what it shows now. */
export function splitScale(clip) {
  if (scaleSplit(clip)) return;
  clip.transform.scaleY = clip.transform.scale;
  if (clip.keyframes?.scale?.length) clip.keyframes.scaleY = structuredClone(clip.keyframes.scale);
}

/** Back to one scale for both axes. */
export function joinScale(clip) {
  delete clip.transform.scaleY;
  if (clip.keyframes) delete clip.keyframes.scaleY;
}

/** Replace the scale keyframes with `frames` (both axes), keeping an uneven scale's proportions. */
export function writeScaleFrames(clip, frames) {
  const x = clip.transform.scale, y = clip.transform.scaleY;
  const split = scaleSplit(clip);
  clip.keyframes ||= {};
  clip.keyframes.scale = frames;
  if (!split) return;
  const ratio = x && y != null ? y / x : 1;
  clip.transform.scaleY = x * ratio;
  clip.keyframes.scaleY = frames.map((f) => ({ ...f, v: f.v * ratio }));
}

/**
 * Values that can't be blended keep the one of the last keyframe until the next (the words of a text
 * layer, a Dropdown Menu control), whatever their easing says.
 */
export function holdsValue(clip, key) {
  if (key === 'text.content') return true;
  if (!key.startsWith('ctrl.')) return false;
  return clip.controls?.find((c) => c.id === key.split('.')[1])?.type === 'dropdown';
}

/** The easing a new keyframe on `key` gets. */
export const newEase = (clip, key, ease = 'linear') => (holdsValue(clip, key) ? 'hold' : ease);

/** The words of a text layer at clip-local time t: its Source Text keyframes, or its text (no expression). */
export const wordsAt = (clip, t) => (clip.keyframes?.['text.content']?.length ? rawValueAt(clip, 'text.content', t) : clip.text?.content) ?? '';

/** Every text a layer shows over time, for choosing fonts that have its letters. */
export const allWords = (clip) => [clip.text?.content || '', ...(clip.keyframes?.['text.content'] || []).map((f) => f.v)].join(' ');

/** A text layer that says one thing: what it shows at clip-local time t, without Source Text keyframes. */
export function withWordsAt(clip, t) {
  if (!clip?.keyframes?.['text.content']?.length) return clip;
  const { 'text.content': _, ...keyframes } = clip.keyframes;
  return { ...clip, text: { ...clip.text, content: wordsAt(clip, t) }, keyframes };
}

/** Keyframed value of `key` at clip-local time `t` (no expression). */
export function rawValueAt(clip, key, t) {
  if (key === 'scaleY' && !scaleSplit(clip)) key = 'scale';
  const frames = clip.keyframes?.[key];
  if (!frames || frames.length === 0) return baseValue(clip, key);
  if (t <= frames[0].t) return frames[0].v;
  const last = frames[frames.length - 1];
  if (t >= last.t) return last.v;
  for (let i = 1; i < frames.length; i++) {
    const b = frames[i];
    if (t <= b.t) {
      const a = frames[i - 1];
      if (holdsValue(clip, key)) return t >= b.t - 1e-6 ? b.v : a.v;
      const k = (t - a.t) / Math.max(1e-6, b.t - a.t);
      const u = ease(a.ease, k, b.t - a.t);
      if (typeof a.v !== 'number') {
        if (isPaint(a.v) && isPaint(b.v)) return lerpPaint(a.v, b.v, u);
        if (isOutlines(a.v) && isOutlines(b.v)) return lerpOutlines(a.v, b.v, u);
        if (a.ease !== 'hold' && smartMask(clip, key)) return smartPath(a.v, b.v, u);
        return lerpPath(a.v, b.v, u);
      }
      if ((a.rove || b.rove) && (key === 'x' || key === 'y')) {
        const v = rovingValue(clip, key, i, t, ease);
        if (v !== undefined) return v;
      }
      // position keyframes with handles: along their curve
      const curve = (key === 'x' || key === 'y') && curveBetween(clip, key, a, b);
      return curve ? valueOnCurve(curve, key, u) : a.v + (b.v - a.v) * u;
    }
  }
  return last.v;
}

/**
 * Before a position keyframe is added at t: when the motion runs along a curve there, x and y both
 * get one on the line and its handles are cut to match. True when it did (the keyframes are there).
 */
export const keyOnPath = (clip, key, t, easing) =>
  (key === 'x' || key === 'y') && keyOnCurve(clip, t, (a, b, at) => ease(a.ease, (at - a.t) / Math.max(1e-6, b.t - a.t), b.t - a.t), easing);

// ---- paints (colours and gradients, see client engine/paint.js) as keyframe values ----------
const isGrad = (p) => !!p && typeof p === 'object' && Array.isArray(p.stops);
const isPaint = (p) => typeof p === 'string' || isGrad(p);
/** A CSS colour as [r, g, b (0..255), a (0..1)]. */
export function rgbaOf(c) {
  if (typeof c !== 'string') return [0, 0, 0, 0];
  if (c === 'transparent') return [0, 0, 0, 0];
  if (c[0] === '#') {
    let h = c.slice(1);
    if (h.length <= 4) h = [...h].map((x) => x + x).join('');
    const n = (i) => parseInt(h.slice(i, i + 2), 16) || 0;
    return [n(0), n(2), n(4), h.length >= 8 ? n(6) / 255 : 1];
  }
  const m = c.match(/[\d.]+/g);
  return m ? [Number(m[0]), Number(m[1]), Number(m[2]), m[3] != null ? Number(m[3]) : 1] : [0, 0, 0, 1];
}
function lerpColor(a, b, k) {
  const x = rgbaOf(a), y = rgbaOf(b);
  // fading from / to clear keeps the other colour's hue instead of going through black
  if (x[3] === 0) x.splice(0, 3, ...y.slice(0, 3));
  if (y[3] === 0) y.splice(0, 3, ...x.slice(0, 3));
  const v = x.map((n, i) => n + (y[i] - n) * k);
  return `rgba(${Math.round(v[0])},${Math.round(v[1])},${Math.round(v[2])},${Math.round(v[3] * 1000) / 1000})`;
}
const sortStops = (g) => [...g.stops].sort((p, q) => p.pos - q.pos);
/** A gradient's colour at u (stops sorted), for matching stop counts. */
function colorAtStops(stops, u) {
  if (u <= stops[0].pos) return stops[0].color;
  for (let i = 1; i < stops.length; i++) {
    if (u <= stops[i].pos) {
      const p = stops[i - 1], q = stops[i];
      return lerpColor(p.color, q.color, (u - p.pos) / (q.pos - p.pos || 1));
    }
  }
  return stops[stops.length - 1].color;
}
/** Stops resampled to n (the extra ones land where they don't change the look). */
function stopsTo(g, n) {
  const st = sortStops(g);
  if (st.length === n) return st;
  return Array.from({ length: n }, (_, i) => {
    const u = i / (n - 1);
    const pos = st[0].pos + (st[st.length - 1].pos - st[0].pos) * u;
    return { pos, color: colorAtStops(st, pos) };
  });
}
/**
 * Colour -> colour, gradient -> gradient (stops matched up, angle / centre / midpoints blended),
 * and colour <-> gradient (the colour as a flat gradient). The type switches half way.
 */
export function lerpPaint(a, b, k) {
  if (!isGrad(a) && !isGrad(b)) return lerpColor(a, b, k);
  const flat = (c, like) => ({ ...like, stops: like.stops.map((st) => ({ pos: st.pos, color: c })) });
  const A = isGrad(a) ? a : flat(a, b), B = isGrad(b) ? b : flat(b, a);
  const n = Math.max(2, A.stops.length, B.stops.length);
  const sa = stopsTo(A, n), sb = stopsTo(B, n);
  const mix = (x, y) => x + (y - x) * k;
  const [ca, cb] = [A.center || [0.5, 0.5], B.center || [0.5, 0.5]];
  // turn the short way round
  let da = (B.angle ?? 90) - (A.angle ?? 90);
  da = ((((da + 180) % 360) + 360) % 360) - 180;
  const near = k < 0.5 ? A : B;
  return {
    type: near.type, blend: near.blend, angle: (A.angle ?? 90) + da * k, center: [mix(ca[0], cb[0]), mix(ca[1], cb[1])],
    stops: sa.map((p, i) => {
      const q = sb[i];
      const mid = p.mid != null || q.mid != null ? mix(p.mid ?? 0.5, q.mid ?? 0.5) : undefined;
      return { pos: mix(p.pos, q.pos), color: lerpColor(p.color, q.color, k), ...(mid != null ? { mid } : {}) };
    }),
  };
}

const smartMask = (clip, key) => key.startsWith('mask.') && !!clip.masks?.find((m) => key === `mask.${m.id}.path`)?.smart;

/** Roving keyframes everywhere in these clips go where the motion passes them. */
export function settleRovers(clips) {
  for (const c of clips) if (c.keyframes?.x?.some((f) => f.rove)) settleRoving(c, ease);
}

/** Mask paths morph point by point (same number of points), otherwise they hold. */
function lerpPath(a, b, k) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return k < 1 ? a : b;
  const m = (p, q, f) => (p[f] || 0) + ((q[f] || 0) - (p[f] || 0)) * k;
  return a.map((p, i) => ({ x: m(p, b[i], 'x'), y: m(p, b[i], 'y'), ix: m(p, b[i], 'ix'), iy: m(p, b[i], 'iy'), ox: m(p, b[i], 'ox'), oy: m(p, b[i], 'oy'), ...(p.f || b[i].f ? { f: m(p, b[i], 'f') } : {}) }));
}

/**
 * Advanced mode masks: bezier paths in the layer's own box (-0.5..0.5, like pen shapes). Keys:
 * mask.<id>.path (keyframes hold point lists), mask.<id>.feather / opacity / expansion.
 */
export const MASK_MODES = [
  ['add', 'Add'], ['subtract', 'Subtract'], ['intersect', 'Intersect'], ['lighten', 'Lighten'],
  ['darken', 'Darken'], ['difference', 'Difference'], ['none', 'None'],
];
export const MASK_DEFAULTS = { feather: 0, opacity: 1, expansion: 0 };

/** The clip's transform / crop / opacity at a local time, with keyframes applied. */
/**
 * Sections of Effect Controls switched off with their fx switch ('motion', 'opacity', 'crop'):
 * the clip then draws as if that section were at its defaults. Saved projects have none.
 */
export const sectionOff = (clip, id) => !!clip.fxOffSections?.includes(id);

export function animatedState(clip, t, W = 1920, H = 1080) {
  const motionOff = sectionOff(clip, 'motion');
  const tr = {
    x: valueAt(clip, 'x', t),
    y: valueAt(clip, 'y', t),
    scale: valueAt(clip, 'scale', t),
    scaleY: valueAt(clip, 'scaleY', t),
    rotation: valueAt(clip, 'rotation', t),
    opacity: valueAt(clip, 'opacity', t),
    ax: valueAt(clip, 'ax', t),
    ay: valueAt(clip, 'ay', t),
    flipH: clip.transform.flipH,
    flipV: clip.transform.flipV,
  };
  if (motionOff) Object.assign(tr, { x: 0, y: 0, scale: 1, scaleY: 1, rotation: 0, ax: 0, ay: 0 });
  if (sectionOff(clip, 'opacity')) tr.opacity = 1;
  // ready-made animations go on top (a layer of the 3D scene has them there)
  if (clip.moves && !clip.movesFlat) {
    const own = tr.opacity;
    withMoves(tr, movesAt(clip, t, { W, H }));
    if (clip.movesSolid) tr.opacity = own;
  }
  const crop = sectionOff(clip, 'crop') ? { l: 0, t: 0, r: 0, b: 0 } : { l: valueAt(clip, 'crop.l', t), t: valueAt(clip, 'crop.t', t), r: valueAt(clip, 'crop.r', t), b: valueAt(clip, 'crop.b', t) };
  return { transform: tr, crop };
}

// ---- timeline helpers ----------------------------------------------------------------------

export const clipsOnTrack = (doc, trackId) => doc.clips.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start);

/** Close gaps on the magnetic main track. */
export function compactTrack(doc, trackId) {
  let t = 0;
  for (const clip of clipsOnTrack(doc, trackId)) {
    clip.start = t;
    t += clip.duration;
  }
}

export function mainTrack(doc) {
  return doc.tracks.find((t) => t.main) || doc.tracks.find((t) => t.type === 'video');
}

/** Clips the magnetic main track (V1) holds: footage only, the way the primary storyline works. */
export const MAIN_KINDS = ['video', 'image', 'gif', 'color', 'compound', 'placeholder', 'lottie'];

/**
 * Can a clip of `kind` go on `track` (a track object, or a track type)? Every video track takes
 * every visual clip, adjustment layers included; the magnetic main track takes footage only.
 */
export function fitsTrack(kind, track) {
  const type = trackKind(typeof track === 'string' ? track : track?.type);
  if (type === 'audio') return kind === 'audio';
  if (typeof track === 'object' && track?.main) return MAIN_KINDS.includes(kind);
  return kind === 'adjustment' || VISUAL_KINDS.includes(kind);
}

const DEFAULT_TRACK_NAME = /^(main|video|overlay|text|adjustment|audio)( \d+)?$/i;

/** Older documents: turn 'overlay' / 'text' / 'adjust' tracks into video tracks and number them V1, V2, … / A1, A2, … */
export function upgradeTracks(doc) {
  const tracks = doc.tracks || [];
  tracks.forEach((t) => (t.type = trackKind(t.type)));
  // video tracks are listed top-first, so number them from the bottom up
  const videos = tracks.filter((t) => t.type === 'video').reverse();
  const main = videos.find((t) => t.main);
  const ordered = main ? [main, ...videos.filter((t) => t !== main)] : videos;
  ordered.forEach((t, i) => DEFAULT_TRACK_NAME.test(t.name || '') && (t.name = `Video ${i + 1}`));
  tracks.filter((t) => t.type === 'audio').forEach((t, i) => DEFAULT_TRACK_NAME.test(t.name || '') && (t.name = `Audio ${i + 1}`));
  return doc;
}

export function trackTypeFor(kind) {
  return kind === 'audio' ? 'audio' : 'video';
}

/** Clip ids sharing a group with `id` (or just `id`). */
export function groupOf(doc, id) {
  const clip = doc.clips.find((c) => c.id === id);
  if (!clip?.groupId) return [id];
  return doc.clips.filter((c) => c.groupId === clip.groupId).map((c) => c.id);
}

/**
 * What a click on `id` picks up: its group while Linked Selection is on (the default; a project
 * without the setting has it on), or just the clip when it's off.
 */
export function linkedOf(doc, id) {
  return doc.settings?.linkedSelection === false ? [id] : groupOf(doc, id);
}

export const MARKER_COLORS = ['#ff453a', '#ff9f0a', '#ffd60a', '#30d158', '#64d2ff', '#0a84ff', '#bf5af2'];

/** The frame a time falls on. */
export const frameAt = (t, fps) => Math.floor(Math.max(0, t || 0) * fps + 1e-6);
/** A time in the unit the timeline is set to show: 'time' (mm:ss:ff) or 'frames' (a frame number). */
export const formatUnit = (t, fps, unit, withFrames = true) => (unit === 'frames' ? String(frameAt(t, fps)) : formatTime(t, fps, withFrames));

export function formatTime(seconds, fps = 30, withFrames = true) {
  const s = Math.max(0, seconds || 0);
  if (withFrames && !Number.isInteger(fps)) {
    const p = frameToParts(frameAt(s, fps), fps);
    return `${String(p.h * 60 + p.m).padStart(2, '0')}:${String(p.s).padStart(2, '0')}${p.sep}${String(p.f).padStart(2, '0')}`;
  }
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  const f = Math.floor((s - Math.floor(s)) * fps + 1e-6);
  const base = `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return withFrames ? `${base}:${String(f).padStart(2, '0')}` : base;
}
