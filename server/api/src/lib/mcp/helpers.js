// What every MCP tool file shares: checking arguments, finding clips, and the clip changes an
// assistant may make (position, text, audio, colour, speed).
import { didYouMean } from './closest.js';
import { badRequest, notFound } from '../errors.js';
import { ID } from '../studioProjects.js';
import { DEFAULT_CHROMA, DEFAULT_CROP, EASE_FUNCS, EASINGS, TEXT_PATH, TEXT_ALIGNS, TEXT_PATHS, textOnMask } from '@framity/shared/studio/model';
import { SPRINGS, SPRING_LIMITS, springEase, springOf } from '@framity/shared/studio/easing';
import * as ops from '@framity/shared/studio/ops';
import { placeOnTop } from '@framity/shared/studio/layers';
import { readColor } from '@framity/shared/studio/svg';
import { TEXT_STYLES, applyTextStyle, hiFontFor } from '@framity/shared/studio/textStyles';
import { soloTest } from '@framity/shared/studio/visibility';
import { FONT_FAMILIES, TEXT_ANIMS, TEXT_BG_ANIMS, TEXT_BG_MODES, TEXT_UNITS, VOICE_EFFECTS } from '@framity/shared/studio/catalog';
import { anyOf } from './schema.js';

export const num = (v, what, { min = -Infinity, max = Infinity } = {}) => {
  const n = Number(v);
  if (!Number.isFinite(n)) throw badRequest(`${what} must be a number`);
  if (n < min || n > max) throw badRequest(`${what} must be between ${min} and ${max}`);
  return n;
};
export const opt = (v, fn) => (v === undefined || v === null ? undefined : fn(v));
export const str = (v, what, max = 2000) => {
  if (typeof v !== 'string') throw badRequest(`${what} must be text`);
  return v.slice(0, max);
};
export const oneOf = (v, list, what) => {
  if (list.includes(v)) return v;
  const shown = typeof v === 'string' ? v : JSON.stringify(v) ?? 'nothing';
  throw badRequest(`Unknown ${what} "${shown.slice(0, 60)}".${didYouMean(shown, list)} Use one of: ${list.slice(0, 60).join(', ')}${list.length > 60 ? '…' : ''}`);
};
export const round = (n) => Math.round(n * 1000) / 1000;
export const clipOf = (doc, id) => {
  const c = doc.clips.find((x) => x.id === id);
  if (!c) throw notFound(`${typeof id === 'string' ? `No clip ${id}` : 'No such clip (its id is missing or not text)'} in this project. Call get_project for the clip ids.`);
  return c;
};
export const mediaOfDoc = (doc) => (id) => doc.media.find((m) => m.id === id);
export const projectId = (args) => {
  const id = String(args.project_id ?? '');
  if (!ID.test(id)) throw badRequest('project_id is required (from list_projects)');
  return id;
};

// clip fields an assistant may set, by group (merged into the clip)
export const TRANSFORM_KEYS = ['x', 'y', 'scale', 'scaleY', 'rotation', 'opacity', 'flipH', 'flipV'];
export const TEXT_KEYS = ['content', 'font', 'weight', 'italic', 'size', 'color', 'strokeColor', 'strokeWidth', 'shadow', 'shadowColor', 'shadowBlur', 'box', 'boxW', 'boxH', 'boxFit', 'vAlign', 'background', 'bgColor', 'align', 'uppercase', 'letterSpacing', 'wordSpacing', 'paraSpacing', 'indent', 'list', 'lineHeight', 'bgMode', 'bgGap', 'bgPadding', 'bgRadius', 'bgAnim', 'path', 'pathBend', 'pathRadius', 'pathOffset', 'pathHeight', 'pathLength', 'pathStart', 'pathEnd', 'pathMask', 'pathReverse', 'pathUpright', 'pathOpen', 'pathSide', 'axes', 'features', 'caps', 'kerning'];
export const COLOR_KEYS = ['exposure', 'brightness', 'contrast', 'saturation', 'vibrance', 'temperature', 'tint', 'highlights', 'shadows', 'sharpness', 'vignette', 'hue'];
const TEXT_PATH_LIMITS = { pathBend: { min: -360, max: 360 }, pathRadius: { min: -5000, max: 5000 }, pathHeight: { min: -2000, max: 2000 }, pathLength: { min: 20, max: 10000 }, pathStart: { min: 0, max: 10000 }, pathEnd: { min: 0, max: 10000 } };
const FONT_TAG = /^[A-Za-z0-9]{4}$/;
function fontTags(v, what) {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length > 20) throw badRequest(`${what} must be an object such as { "wdth": 120 }`);
  return Object.fromEntries(Object.entries(v).map(([k, n]) => {
    if (!FONT_TAG.test(k)) throw badRequest(`${what}: "${String(k).slice(0, 20)}" is not a 4-letter tag`);
    return [k, num(typeof n === 'boolean' ? Number(n) : n, `${what}.${k}`, { min: -10000, max: 10000 })];
  }));
}
export const pick = (obj, keys) => Object.fromEntries(Object.entries(obj || {}).filter(([k, v]) => keys.includes(k) && v !== undefined && v !== null));

const WEIGHT_NAMES = { thin: 100, extralight: 200, light: 300, normal: 400, regular: 400, medium: 500, semibold: 600, demibold: 600, bold: 700, extrabold: 800, ultrabold: 800, heavy: 900, black: 900 };
/** 700, "700" or "bold": the editor works with the number. */
export function fontWeight(v, what = 'text.weight') {
  const named = typeof v === 'string' ? WEIGHT_NAMES[v.toLowerCase().replace(/[\s_-]/g, '')] : undefined;
  const n = named ?? (typeof v === 'number' || (typeof v === 'string' && v.trim()) ? Number(v) : NaN);
  if (!Number.isFinite(n) || n < 100 || n > 900) throw badRequest(`${what} must be a number from 100 to 900 (400 = regular, 700 = bold)`);
  return Math.round(n / 100) * 100;
}

const familiesOf = (doc) => [...FONT_FAMILIES, ...(doc.fonts || []).map((f) => f?.family).filter(Boolean)];
/** The font as the editor spells it ("montserrat" -> "Montserrat"), or as given when it has none like it. */
export const fontName = (doc, v) => {
  const name = str(v, 'text.font', 100).trim();
  if (!name) throw badRequest('text.font is empty');
  return familiesOf(doc).find((f) => f.toLowerCase() === name.toLowerCase()) || name;
};
const SERIF = /georgia|times|garamond|baskerville|palatino|cambria|didot|bodoni|serif|roman|merriweather|\blora\b/i;
/** A font that only shows where it is installed is worth telling the assistant about. */
export function fontNote(doc, clip) {
  const font = clip.text?.font;
  if (!font || familiesOf(doc).includes(font)) return {};
  const near = SERIF.test(font) && !/sans/i.test(font) ? 'Playfair Display' : 'Inter';
  return { note: `The font "${font}" is not one of Framity's, so it may look different on another device. The text was saved with it. A close one that always works: "${near}" (list_catalog kind "fonts" has them all).` };
}

const VOICES = VOICE_EFFECTS.map(([v]) => v), AUDIO_ROLES = ['auto', 'voice', 'music', 'sfx', 'ambience'], FITS = ['contain', 'cover', 'fill', 'width', 'height'];
const BOX_FITS = ['shrink', 'height', 'none'], BOX_ALIGNS = ['top', 'middle', 'bottom'];

/** fresh: new text, which takes the size of its style too. */
export function applyClipChanges(doc, clip, a, { fresh = false } = {}) {
  if (a.name !== undefined) clip.name = str(a.name, 'name', 200);
  if (a.transform) {
    const t = pick(a.transform, TRANSFORM_KEYS);
    for (const k of ['x', 'y']) if (t[k] !== undefined) t[k] = num(t[k], `transform.${k}`, { min: -5, max: 5 });
    if (t.scale !== undefined) t.scale = num(t.scale, 'transform.scale', { min: 0.01, max: 50 });
    if (t.rotation !== undefined) t.rotation = num(t.rotation, 'transform.rotation');
    if (t.opacity !== undefined) t.opacity = num(t.opacity, 'transform.opacity', { min: 0, max: 1 });
    if (t.scaleY !== undefined) t.scaleY = num(t.scaleY, 'transform.scaleY', { min: 0.01, max: 50 });
    clip.transform = { ...clip.transform, ...t };
    // scale on its own sets both axes
    if (t.scale !== undefined && t.scaleY === undefined) delete clip.transform.scaleY;
  }
  if (a.text) {
    if (clip.kind !== 'text') throw badRequest('text changes only apply to text clips');
    if (a.text.content !== undefined && clip.keyframes?.['text.content']?.length) throw badRequest('The words of this clip are animated: change them with set_keyframes on "text.content" (an empty list makes them one text again)');
    const style = a.text.preset === undefined ? null : TEXT_STYLES.find((s) => s.id === oneOf(a.text.preset, TEXT_STYLES.map((x) => x.id), 'text style (list_catalog kind "text_styles")'));
    const t = pick(a.text, TEXT_KEYS);
    if (t.content !== undefined) t.content = str(t.content, 'text.content', 5000);
    if (t.font !== undefined) t.font = fontName(doc, t.font);
    if (t.weight !== undefined) t.weight = fontWeight(t.weight);
    if (t.size !== undefined) t.size = num(t.size, 'text.size', { min: 4, max: 1000 });
    if (t.shadowBlur !== undefined) t.shadowBlur = num(t.shadowBlur, 'text.shadowBlur', { min: 0, max: 200 });
    if (t.boxW !== undefined) t.boxW = num(t.boxW, 'text.boxW', { min: 40, max: 4000 });
    if (t.boxH !== undefined) t.boxH = num(t.boxH, 'text.boxH', { min: 20, max: 4000 });
    if (t.boxFit !== undefined) t.boxFit = oneOf(t.boxFit, BOX_FITS, 'text.boxFit');
    if (t.vAlign !== undefined) t.vAlign = oneOf(t.vAlign, BOX_ALIGNS, 'text.vAlign');
    if (t.bgMode !== undefined) t.bgMode = oneOf(t.bgMode, TEXT_BG_MODES.map(([v]) => v), 'text.bgMode');
    if (t.bgAnim !== undefined) t.bgAnim = oneOf(t.bgAnim, TEXT_BG_ANIMS.map(([v]) => v), 'text.bgAnim');
    if (t.bgGap !== undefined) t.bgGap = num(t.bgGap, 'text.bgGap', { min: 0, max: 200 });
    if (t.bgPadding !== undefined) t.bgPadding = num(t.bgPadding, 'text.bgPadding', { min: 0, max: 200 });
    if (t.bgRadius !== undefined) t.bgRadius = num(t.bgRadius, 'text.bgRadius', { min: 0, max: 999 });
    if (t.path !== undefined) t.path = oneOf(t.path, TEXT_PATHS.map(([v]) => v), 'text.path');
    for (const k of Object.keys(TEXT_PATH)) if (t[k] !== undefined) t[k] = num(t[k], `text.${k}`, TEXT_PATH_LIMITS[k]);
    if (t.axes !== undefined) t.axes = fontTags(t.axes, 'text.axes');
    if (t.features !== undefined) t.features = fontTags(t.features, 'text.features');
    if (t.caps !== undefined) t.caps = oneOf(t.caps, ['none', 'small'], 'text.caps') === 'small' ? 'small' : null;
    if (t.kerning !== undefined) t.kerning = t.kerning ? null : false;
    if (t.align !== undefined) t.align = oneOf(t.align, TEXT_ALIGNS.map(([v]) => v), 'text.align');
    for (const k of ['pathReverse', 'pathUpright', 'pathOpen', 'pathSide']) if (t[k] !== undefined) t[k] = !!t[k];
    const onto = t.path === 'mask' || t.pathMask !== undefined ? { id: t.pathMask } : null;
    if (onto) {
      if (!clip.masks?.some((m) => m.points?.length > 1)) throw badRequest('This text has no mask to follow: draw one with set_mask first');
      if (onto.id !== undefined && !clip.masks.some((m) => m.id === onto.id)) throw badRequest(`This text has no mask "${String(onto.id).slice(0, 40)}"`);
      delete t.path;
      delete t.pathMask;
    }
    // the style first, so what is given next to it wins; the words decide its Hindi font
    if (style) {
      if (t.content !== undefined) clip.text.content = t.content;
      applyTextStyle(clip.text, style, { fresh });
    }
    clip.text = { ...clip.text, ...t };
    if (onto) {
      const lines = (clip.text.content || '').split('\n');
      textOnMask(clip, onto.id ?? clip.text.pathMask, clip.text.box ? { w: clip.text.boxW, h: clip.text.boxH } : { w: Math.max(1, ...lines.map((l) => l.length)) * 0.6 * clip.text.size, h: lines.length * clip.text.size * (clip.text.lineHeight || 1.15) });
    }
    if (style && t.font !== undefined) clip.text.hiFont = hiFontFor({ ...clip.text, hiFont: null });
    if (a.text.animation) {
      const an = a.text.animation;
      clip.text.anim = {
        ...clip.text.anim,
        ...(an.in ? { in: oneOf(an.in, TEXT_ANIMS.in.map(([v]) => v), 'text in animation') } : {}),
        ...(an.out ? { out: oneOf(an.out, TEXT_ANIMS.out.map(([v]) => v), 'text out animation') } : {}),
        ...(an.loop ? { loop: oneOf(an.loop, TEXT_ANIMS.loop.map(([v]) => v), 'text loop animation') } : {}),
        ...(an.in_unit ? { inUnit: oneOf(an.in_unit, TEXT_UNITS, 'text animation unit') } : {}),
      };
    }
  }
  if (a.audio) {
    const au = {};
    if (a.audio.volume !== undefined) au.volume = num(a.audio.volume, 'audio.volume', { min: 0, max: 4 });
    if (a.audio.fade_in !== undefined) au.fadeIn = num(a.audio.fade_in, 'audio.fade_in', { min: 0, max: clip.duration });
    if (a.audio.fade_out !== undefined) au.fadeOut = num(a.audio.fade_out, 'audio.fade_out', { min: 0, max: clip.duration });
    for (const [k, field] of [['denoise', 'denoise'], ['enhance_voice', 'enhance'], ['duck', 'duck']]) if (a.audio[k] !== undefined) au[field] = !!a.audio[k];
    if (a.audio.voice_effect !== undefined) au.voice = oneOf(a.audio.voice_effect, VOICES, 'voice effect');
    if (a.audio.role !== undefined) au.role = oneOf(a.audio.role, AUDIO_ROLES, 'audio role');
    if (a.audio.pitch !== undefined) au.pitch = Math.round(num(a.audio.pitch, 'audio.pitch', { min: -12, max: 12 }));
    if (a.audio.eq) au.eq = { ...clip.audio?.eq, ...Object.fromEntries(Object.entries(a.audio.eq).map(([k, v]) => [oneOf(k, ['low', 'mid', 'high'], 'eq band'), num(v, `audio.eq.${k}`, { min: -12, max: 12 })])) };
    clip.audio = { ...clip.audio, ...au };
  }
  if (a.color) {
    const c = pick(a.color, COLOR_KEYS);
    for (const k of Object.keys(c)) c[k] = num(c[k], `color.${k}`, { min: -100, max: 100 });
    clip.color = { ...clip.color, ...c };
  }
  if (a.crop !== undefined || a.fit !== undefined) {
    if (!['video', 'image', 'gif', 'lottie'].includes(clip.kind)) throw badRequest('crop and fit are for videos and pictures');
    if (a.fit !== undefined) clip.fit = oneOf(a.fit, FITS, 'fit');
    if (a.crop !== undefined) {
      const side = { left: 'l', top: 't', right: 'r', bottom: 'b' };
      const crop = a.crop === null ? { ...DEFAULT_CROP } : { ...DEFAULT_CROP, ...clip.crop, ...Object.fromEntries(Object.entries(a.crop).map(([k, v]) => [side[oneOf(k, Object.keys(side), 'crop side')], num(v, `crop.${k}`, { min: 0, max: 0.95 })])) };
      if (crop.l + crop.r > 0.95 || crop.t + crop.b > 0.95) throw badRequest('That crop leaves nothing of the picture');
      clip.crop = crop;
    }
  }
  if (a.remove_background !== undefined || a.green_screen !== undefined) {
    if (!['video', 'image', 'gif'].includes(clip.kind)) throw badRequest('Backgrounds can be removed from videos and pictures');
    if (a.remove_background !== undefined) clip.cutout = !!a.remove_background;
    if (a.green_screen === null) clip.chroma = { ...DEFAULT_CHROMA };
    else if (a.green_screen) {
      const g = a.green_screen;
      clip.chroma = {
        ...DEFAULT_CHROMA, ...clip.chroma, enabled: true, ...(g.color !== undefined ? { color: color(g.color, 'green_screen.color') } : {}),
        ...Object.fromEntries(['tolerance', 'softness', 'spill'].filter((k) => g[k] !== undefined).map((k) => [k, num(g[k], `green_screen.${k}`, { min: 0, max: 1 })])),
      };
    }
  }
  if (a.fade) clip.fade = { in: opt(a.fade.in, (v) => num(v, 'fade.in', { min: 0 })) ?? clip.fade?.in ?? 0, out: opt(a.fade.out, (v) => num(v, 'fade.out', { min: 0 })) ?? clip.fade?.out ?? 0 };
  if (a.speed !== undefined) ops.setSpeed(doc, clip.id, num(a.speed, 'speed', { min: 0.1, max: 100 }), mediaOfDoc(doc));
  if (a.reverse !== undefined) {
    if (!['video', 'audio'].includes(clip.kind)) throw badRequest('reverse is for video and audio clips');
    if (clip.keyframes?.remap?.length) throw badRequest('This clip has time remapping: play it backwards with keyframe_assistant time_reverse on the property "remap"');
    clip.reverse = !!a.reverse;
  }
  if (a.source_in !== undefined) clip.in = num(a.source_in, 'source_in', { min: 0 });
}

export const P = { project_id: { type: 'string', description: 'Project id from list_projects' } };
export const BASE = { base_version: { type: 'integer', description: 'Optional: the version you read with get_project. The edit is refused if the project changed since, so nothing the user did is overwritten.' } };
const texts = (list) => ({ type: 'string', enum: list.map(([v]) => v) });
const range = (min, max, description) => ({ type: 'number', minimum: min, maximum: max, ...(description ? { description } : {}) });
/** How text looks: the same for add_text (style) and update_clip (text). */
export const TEXT_STYLE = {
  preset: { type: 'string', description: 'A ready-made style from list_catalog kind "text_styles" (the ones in the editor\'s Text panel). What you give next to it wins' },
  font: { type: 'string', description: 'A font from list_catalog kind "fonts"' },
  weight: { type: 'integer', minimum: 100, maximum: 900, description: '400 = regular, 700 = bold' },
  italic: { type: 'boolean' },
  size: range(4, 1000, 'px at 1080p'),
  color: { type: 'string', description: 'CSS colour' },
  strokeColor: { type: 'string' },
  strokeWidth: { type: 'number' },
  shadow: { type: 'boolean' },
  shadowColor: { type: 'string', description: 'With shadowBlur 25..45 and a bright colour: a neon glow' },
  shadowBlur: range(0, 200),
  box: { type: 'boolean', description: 'Text box: the words wrap inside boxW x boxH' },
  boxW: range(40, 4000, 'px at 1080p'),
  boxH: range(20, 4000, 'px at 1080p'),
  boxFit: { type: 'string', enum: BOX_FITS, description: 'shrink: smaller text so it fits; height: the box grows; none: what spills out is cut' },
  vAlign: { type: 'string', enum: BOX_ALIGNS },
  background: { type: 'boolean', description: 'A shape behind the text: bgColor, bgMode…' },
  bgColor: { type: 'string' },
  bgMode: texts(TEXT_BG_MODES),
  bgGap: range(0, 200),
  bgPadding: range(0, 200),
  bgRadius: range(0, 999),
  bgAnim: texts(TEXT_BG_ANIMS),
  align: { type: 'string', enum: TEXT_ALIGNS.map(([v]) => v), description: 'justify: lines that wrap fill the box (set box); the name says where the last line goes. Vertical text: left = top, right = bottom' },
  uppercase: { type: 'boolean' },
  letterSpacing: { type: 'number' },
  wordSpacing: { type: 'number' },
  paraSpacing: { type: 'number' },
  indent: { type: 'number' },
  lineHeight: { type: 'number', description: '1.15 = normal' },
  path: { ...texts(TEXT_PATHS), description: 'The letters follow a curve; vertical: under each other, each line a column from right to left' },
  pathBend: { ...range(-360, 360), description: 'arc: degrees, below 0 = a smile' },
  pathRadius: { ...range(-5000, 5000), description: 'circle: px, below 0 = along the bottom' },
  pathHeight: { ...range(-2000, 2000), description: 'wave: px' },
  pathLength: { ...range(20, 10000), description: 'wave: px' },
  pathOffset: { type: 'number', description: 'Moves the text along: degrees, px on a wave or mask' },
  pathMask: { type: 'string', description: 'path "mask": the id of one of the clip\'s masks (set_mask) the letters follow, as in After Effects; the mask then no longer cuts the text' },
  pathStart: { ...range(0, 10000), description: 'mask: px left free at the start' },
  pathEnd: { ...range(0, 10000), description: 'mask: px left free at the end' },
  pathReverse: { type: 'boolean', description: 'mask: the other way round, on the other side' },
  pathUpright: { type: 'boolean', description: 'mask: letters stay upright' },
  pathSide: { type: 'boolean', description: 'vertical: Latin letters lie on their side' },
  pathOpen: { type: 'boolean', description: 'mask: leave out the side that closes it' },
  axes: { type: 'object', description: 'Variable font settings by tag: { "wdth": 120, "slnt": -8, "opsz": 40 }. Weight is `weight`' },
  features: { type: 'object', description: 'OpenType extras, 1 or 0: { "tnum": 1 } (even digits, for counters), dlig, liga, ss01, onum, frac, swsh…' },
  caps: { type: 'string', enum: ['none', 'small'], description: 'small: small letters as small capitals' },
  kerning: { type: 'boolean' },
};
export const TEXT_ANIMATION = { type: 'object', description: 'list_catalog kind "text_animations" has the ids', properties: { in: { type: 'string' }, out: { type: 'string' }, loop: { type: 'string' }, in_unit: { type: 'string', enum: ['letter', 'word', 'line'] } } };
export const CLIP_CHANGES = {
  name: { type: 'string' },
  transform: { type: 'object', description: 'x, y: centre offset as a fraction of the frame (-0.5..0.5); scale (1 = fitted, both axes); scaleY (only to stretch: the height on its own, scale is then the width); rotation (degrees); opacity (0..1); flipH, flipV', properties: { x: { type: 'number' }, y: { type: 'number' }, scale: { type: 'number' }, rotation: { type: 'number' }, opacity: { type: 'number' }, flipH: { type: 'boolean' }, flipV: { type: 'boolean' } } },
  text: { type: 'object', description: 'Text clips: the words and how they look', properties: { content: { type: 'string' }, ...TEXT_STYLE, animation: TEXT_ANIMATION } },
  audio: { type: 'object', properties: { volume: { type: 'number', description: '1 = original' }, fade_in: { type: 'number' }, fade_out: { type: 'number' },
    denoise: { type: 'boolean', description: 'Filter hum and rumble' }, enhance_voice: { type: 'boolean', description: 'Clearer, more even speech' }, voice_effect: { type: 'string', enum: VOICES }, pitch: { type: 'number', description: 'Semitones, -12..12' },
    eq: { type: 'object', description: 'dB, -12..12', properties: { low: { type: 'number' }, mid: { type: 'number' }, high: { type: 'number' } } },
    role: { type: 'string', enum: AUDIO_ROLES, description: 'What it is; speech makes ducked clips quieter' }, duck: { type: 'boolean', description: 'For music: gets quieter by itself while someone speaks' } } },
  crop: { type: ['object', 'null'], description: 'Videos and pictures: cut off each side, 0..0.95 of the picture. null: none', properties: { left: { type: 'number' }, top: { type: 'number' }, right: { type: 'number' }, bottom: { type: 'number' } } },
  fit: { type: 'string', enum: FITS, description: 'contain: all of it shows; cover: fills the frame, the rest is cut' },
  remove_background: { type: 'boolean', description: 'AI cut-out of the person, without a green screen. A photo of anything else: cut_out_photo' },
  green_screen: { type: ['object', 'null'], description: 'Makes one colour see-through (default green). null takes it off', properties: { color: { type: 'string' }, tolerance: { type: 'number', description: '0..1' }, softness: { type: 'number', description: '0..1' }, spill: { type: 'number', description: '0..1' } } },
  color: { type: 'object', description: 'Colour correction, each -100..100', properties: Object.fromEntries(COLOR_KEYS.map((k) => [k, { type: 'number' }])) },
  fade: { type: 'object', properties: { in: { type: 'number' }, out: { type: 'number' } }, description: 'Opacity fade in / out, seconds' },
  speed: { type: 'number', description: '1 = normal, 2 = twice as fast' },
  reverse: { type: 'boolean', description: 'Video and audio: play it backwards' },
  source_in: { type: 'number', description: 'Where in the source media the clip starts (seconds)' },
};
export const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

/** A clip to change: it exists and the user has not locked it. */
export function editableClip(doc, id) {
  const clip = clipOf(doc, id);
  if (clip.locked) throw badRequest('That clip is locked');
  return clip;
}

/** A colour in a form the whole editor can read (#hex or rgba). */
export function color(v, what) {
  const c = typeof v === 'string' && v.length <= 80 ? readColor(v) : null;
  if (!c) throw badRequest(`${what} "${String(v).slice(0, 40)}" is not a colour. Use #rrggbb, rgba(…), hsl(…), a common name, or "transparent"`);
  return c;
}

/** A colour or a gradient { type, angle, center, stops: [{ pos, color }] }. */
export function paint(v, what) {
  if (!v || typeof v !== 'object') return color(v, what);
  const stops = Array.isArray(v.stops) ? v.stops : [];
  if (stops.length < 2 || stops.length > 20) throw badRequest(`${what}: a gradient needs 2 to 20 stops, each { pos: 0..1, color }`);
  const center = Array.isArray(v.center) ? v.center : [0.5, 0.5];
  return {
    type: oneOf(v.type || 'linear', ['linear', 'radial', 'angular', 'diamond'], 'gradient type'),
    angle: num(v.angle ?? 90, `${what}.angle`),
    center: [num(center[0], `${what}.center`), num(center[1], `${what}.center`)],
    stops: stops.map((s, i) => ({ pos: s?.pos === undefined ? i / (stops.length - 1) : num(s.pos, `${what} stop pos`, { min: 0, max: 1 }), color: color(s?.color, `${what} stop`) })),
    ...(v.blend === 'oklab' ? { blend: 'oklab' } : {}),
  };
}
export const PAINT = 'A colour (#rrggbb, rgba(…), "transparent") or a gradient { type: linear | radial | angular | diamond, angle (90 = left to right, 180 = top to bottom), center: [x, y], stops: [{ pos: 0..1, color }] }';
const GRADIENT = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: ['linear', 'radial', 'angular', 'diamond'] }, angle: { type: 'number' }, center: { type: 'array', items: { type: 'number' } },
    stops: { type: 'array', items: { type: 'object', properties: { pos: { type: 'number' }, color: { type: 'string' } }, required: ['color'] } },
  },
  required: ['stops'],
};
/** The argument types of paint() and easeOf(). */
export const paintArg = (description) => anyOf(description, { type: 'string' }, GRADIENT);
export const easeArg = (description) => anyOf(description, { type: 'string' }, { type: 'array', items: { type: 'number' } });

const EASE_NAMES = [...Object.keys(EASINGS), ...Object.keys(EASE_FUNCS)];
export const EASE_HELP = `${EASE_NAMES.join(', ')}, your own curve [x1, y1, x2, y2] (CSS cubic-bezier), or a spring "spring(stiffness, damping, mass)" in real seconds: ${SPRINGS.map(([name, v]) => `${name.toLowerCase()} spring(${v.join(', ')})`).join(', ')}`;
export function easeOf(v, fallback = 'easeInOut') {
  if (v === undefined || v === null) return fallback;
  if (typeof v === 'string' && v.trim().startsWith('spring')) {
    const text = v.trim(), given = text.match(/-?[\d.]+/g)?.map(Number) || [];
    if (!springOf(text)) throw badRequest('A spring is written "spring(stiffness, damping, mass)", e.g. "spring(180, 9, 1)"');
    Object.entries(SPRING_LIMITS).forEach(([k, [min, max]], i) => given[i] !== undefined && num(given[i], `spring ${k}`, { min, max }));
    return springEase([given[0], given[1], given[2] ?? 1], springOf(text).reversed);
  }
  if (!Array.isArray(v)) return oneOf(v, EASE_NAMES, 'ease');
  if (v.length !== 4) throw badRequest('An ease curve is four numbers: [x1, y1, x2, y2]');
  return v.map((n, i) => num(n, 'ease', i % 2 ? { min: -5, max: 5 } : { min: 0, max: 1 }));
}

/** Put a new layer on the timeline: on the track asked for, else on top of everything there. */
export function placeLayer(doc, clip, a, start = 0) {
  clip.start = a.start !== undefined ? num(a.start, 'start', { min: 0 }) : start;
  if (a.track_id) {
    if (!doc.tracks.some((t) => t.id === a.track_id && t.type === 'video')) throw notFound(`No video track ${a.track_id}`);
    ops.placeClip(doc, clip, { trackId: a.track_id, start: clip.start });
  } else placeOnTop(doc, clip);
  return { clip_id: clip.id, track_id: clip.trackId, start: round(clip.start), duration: round(clip.duration), ...soloNote(doc, clip) };
}

/** A layer that solo keeps off the canvas: said where it is made, or it looks lost. */
export function soloNote(doc, clip) {
  const shows = clip.kind !== 'audio' && soloTest(doc.tracks, doc.clips);
  return shows && !shows(clip) ? { note: 'Solo is on for other layers, so this one is not shown. Turn solo off with update_track / set_layer (get_project shows where it is on) if the user did not want it.' } : {};
}

const bare = (v) => {
  if (Array.isArray(v)) return v.map(bare);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(['type', 'enum', 'anyOf', 'items'].filter((k) => v[k] !== undefined).map((k) => [k, bare(v[k])]));
};
/** The same arguments without their descriptions, for the tool that changes what another one made. */
export const brief = (args, tool) => Object.fromEntries(Object.entries(args).map(([k, v]) => [k, { ...bare(v), description: `As in ${tool}` }]));
