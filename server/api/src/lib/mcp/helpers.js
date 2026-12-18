// What every MCP tool file shares: checking arguments, finding clips, and the clip changes an
// assistant may make (position, text, audio, colour, speed).
import { badRequest, notFound } from '../errors.js';
import { ID } from '../studioProjects.js';
import { EASE_FUNCS, EASINGS, TEXT_PATH, TEXT_PATHS } from '@framity/shared/studio/model';
import * as ops from '@framity/shared/studio/ops';
import { placeOnTop } from '@framity/shared/studio/layers';
import { readColor } from '@framity/shared/studio/svg';
import { TEXT_ANIMS, TEXT_BG_ANIMS, TEXT_BG_MODES, TEXT_UNITS } from '@framity/shared/studio/catalog';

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
  if (!list.includes(v)) throw badRequest(`Unknown ${what} "${v}". Use one of: ${list.slice(0, 60).join(', ')}${list.length > 60 ? '…' : ''}`);
  return v;
};
export const round = (n) => Math.round(n * 1000) / 1000;
export const clipOf = (doc, id) => {
  const c = doc.clips.find((x) => x.id === id);
  if (!c) throw notFound(`No clip ${id} in this project. Call get_project for the clip ids.`);
  return c;
};
export const mediaOfDoc = (doc) => (id) => doc.media.find((m) => m.id === id);
export const projectId = (args) => {
  const id = String(args.project_id ?? '');
  if (!ID.test(id)) throw badRequest('project_id is required (from list_projects)');
  return id;
};

// clip fields an assistant may set, by group (merged into the clip)
export const TRANSFORM_KEYS = ['x', 'y', 'scale', 'rotation', 'opacity', 'flipH', 'flipV'];
export const TEXT_KEYS = ['content', 'font', 'weight', 'italic', 'size', 'color', 'strokeColor', 'strokeWidth', 'shadow', 'background', 'bgColor', 'align', 'uppercase', 'letterSpacing', 'wordSpacing', 'paraSpacing', 'indent', 'list', 'lineHeight', 'bgMode', 'bgGap', 'bgPadding', 'bgRadius', 'bgAnim', 'path', 'pathBend', 'pathRadius', 'pathOffset', 'pathHeight', 'pathLength'];
export const COLOR_KEYS = ['exposure', 'brightness', 'contrast', 'saturation', 'vibrance', 'temperature', 'tint', 'highlights', 'shadows', 'sharpness', 'vignette', 'hue'];
const TEXT_PATH_LIMITS = { pathBend: { min: -360, max: 360 }, pathRadius: { min: -5000, max: 5000 }, pathHeight: { min: -2000, max: 2000 }, pathLength: { min: 20, max: 10000 } };
export const pick = (obj, keys) => Object.fromEntries(Object.entries(obj || {}).filter(([k, v]) => keys.includes(k) && v !== undefined && v !== null));

export function applyClipChanges(doc, clip, a) {
  if (a.name !== undefined) clip.name = str(a.name, 'name', 200);
  if (a.transform) {
    const t = pick(a.transform, TRANSFORM_KEYS);
    for (const k of ['x', 'y']) if (t[k] !== undefined) t[k] = num(t[k], `transform.${k}`, { min: -5, max: 5 });
    if (t.scale !== undefined) t.scale = num(t.scale, 'transform.scale', { min: 0.01, max: 50 });
    if (t.rotation !== undefined) t.rotation = num(t.rotation, 'transform.rotation');
    if (t.opacity !== undefined) t.opacity = num(t.opacity, 'transform.opacity', { min: 0, max: 1 });
    clip.transform = { ...clip.transform, ...t };
  }
  if (a.text) {
    if (clip.kind !== 'text') throw badRequest('text changes only apply to text clips');
    const t = pick(a.text, TEXT_KEYS);
    if (t.content !== undefined) t.content = str(t.content, 'text.content', 5000);
    if (t.size !== undefined) t.size = num(t.size, 'text.size', { min: 4, max: 1000 });
    if (t.bgMode !== undefined) t.bgMode = oneOf(t.bgMode, TEXT_BG_MODES.map(([v]) => v), 'text.bgMode');
    if (t.bgAnim !== undefined) t.bgAnim = oneOf(t.bgAnim, TEXT_BG_ANIMS.map(([v]) => v), 'text.bgAnim');
    if (t.bgGap !== undefined) t.bgGap = num(t.bgGap, 'text.bgGap', { min: 0, max: 200 });
    if (t.bgPadding !== undefined) t.bgPadding = num(t.bgPadding, 'text.bgPadding', { min: 0, max: 200 });
    if (t.bgRadius !== undefined) t.bgRadius = num(t.bgRadius, 'text.bgRadius', { min: 0, max: 999 });
    if (t.path !== undefined) t.path = oneOf(t.path, TEXT_PATHS.map(([v]) => v), 'text.path');
    for (const k of Object.keys(TEXT_PATH)) if (t[k] !== undefined) t[k] = num(t[k], `text.${k}`, TEXT_PATH_LIMITS[k]);
    clip.text = { ...clip.text, ...t };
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
    clip.audio = { ...clip.audio, ...au };
  }
  if (a.color) {
    const c = pick(a.color, COLOR_KEYS);
    for (const k of Object.keys(c)) c[k] = num(c[k], `color.${k}`, { min: -100, max: 100 });
    clip.color = { ...clip.color, ...c };
  }
  if (a.fade) clip.fade = { in: opt(a.fade.in, (v) => num(v, 'fade.in', { min: 0 })) ?? clip.fade?.in ?? 0, out: opt(a.fade.out, (v) => num(v, 'fade.out', { min: 0 })) ?? clip.fade?.out ?? 0 };
  if (a.speed !== undefined) ops.setSpeed(doc, clip.id, num(a.speed, 'speed', { min: 0.1, max: 100 }), mediaOfDoc(doc));
  if (a.source_in !== undefined) clip.in = num(a.source_in, 'source_in', { min: 0 });
}

export const P = { project_id: { type: 'string', description: 'Project id from list_projects' } };
export const BASE = { base_version: { type: 'integer', description: 'Optional: the version you read with get_project. The edit is refused if the project changed since, so nothing the user did is overwritten.' } };
export const TEXT_PATH_HELP = 'path (none | arc | circle | wave: the letters follow a curve) with pathBend (arc: degrees, below 0 = a smile), pathRadius (circle: px, below 0 = along the bottom), pathHeight and pathLength (wave: px), pathOffset (moves the text along: degrees, px on a wave)';
export const CLIP_CHANGES = {
  name: { type: 'string' },
  transform: { type: 'object', description: 'x, y: centre offset as a fraction of the frame (-0.5..0.5); scale (1 = fitted); rotation (degrees); opacity (0..1); flipH, flipV', properties: { x: { type: 'number' }, y: { type: 'number' }, scale: { type: 'number' }, rotation: { type: 'number' }, opacity: { type: 'number' }, flipH: { type: 'boolean' }, flipV: { type: 'boolean' } } },
  text: { type: 'object', description: `Text clips: content, font, weight, size (px at 1080p), color, strokeColor, strokeWidth, shadow, background, bgColor, bgMode (block | fit | bars | words | underline), bgGap, bgPadding, bgRadius, bgAnim (none | grow | fade | pop | follow), align, uppercase, ${TEXT_PATH_HELP}, animation { in, out, loop, in_unit (letter | word | line) }` },
  audio: { type: 'object', properties: { volume: { type: 'number', description: '1 = original' }, fade_in: { type: 'number' }, fade_out: { type: 'number' } } },
  color: { type: 'object', description: `Colour correction, each -100..100: ${COLOR_KEYS.join(', ')}` },
  fade: { type: 'object', properties: { in: { type: 'number' }, out: { type: 'number' } }, description: 'Opacity fade in / out, seconds' },
  speed: { type: 'number', description: '1 = normal, 2 = twice as fast' },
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

const EASE_NAMES = [...Object.keys(EASINGS), ...Object.keys(EASE_FUNCS)];
export const EASE_HELP = `${EASE_NAMES.join(', ')}, or your own curve [x1, y1, x2, y2] (CSS cubic-bezier)`;
export function easeOf(v, fallback = 'easeInOut') {
  if (v === undefined || v === null) return fallback;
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
  return { clip_id: clip.id, track_id: clip.trackId, start: round(clip.start), duration: round(clip.duration) };
}

/** The same arguments without their descriptions, for the tool that changes what another one made. */
export const brief = (args, tool) => Object.fromEntries(Object.entries(args).map(([k, v]) => [k, { ...(v.type ? { type: v.type } : {}), ...(v.enum ? { enum: v.enum } : {}), description: `As in ${tool}` }]));
