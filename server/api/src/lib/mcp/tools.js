// The tools an AI assistant gets through the MCP connector. Each edit loads the project's synced
// document, applies the change with the editor's own model and timeline functions
// (@framity/shared/studio), and saves it as a new version, which open editors pick up live.
//
// Times are seconds. Clip times (start, duration) are on the timeline; keyframe times are from
// the clip's start. Positions are offsets of the clip centre from the frame centre, as a fraction
// of the frame (-0.5 .. 0.5), scale 1 = fitted to the frame.
import { prisma } from '../../db.js';
import { badRequest, HttpError, notFound } from '../errors.js';
import { ID, SUMMARY_FIELDS, emitProjectEvent, loadProject, openEditors, saveProject, summary } from '../studioProjects.js';
import {
  ANIMATABLE, ASPECTS, FRAME_RATES, MARKER_COLORS, RESOLUTIONS, clipEnd, clipsOnTrack, makeClip, makeTrack, newProject, projectDuration, setBaseValue, uid,
} from '@framity/shared/studio/model';
import * as ops from '@framity/shared/studio/ops';
import { EFFECTS, FILTERS, FONT_FAMILIES, TEXT_ANIMS, TEXT_BG_ANIMS, TEXT_BG_MODES, TEXT_UNITS, TRANSITIONS, TRANSITION_EASES, effectDefaults } from '@framity/shared/studio/catalog';
import { GUIDE_BASIS, GUIDE_IDS, SOCIAL_GUIDES, activeGuide, guideById, guideFits, outsideSides, safeRect } from '@framity/shared/studio/guides';
import { DEFAULT_STYLE } from '@framity/shared';
import { ask } from './editorLink.js';
import { activity } from './presence.js';
import { CAPTIONS, collisions, moveInside, overlays } from './safeArea.js';

// ---- small helpers ----------------------------------------------------------------------------

const num = (v, what, { min = -Infinity, max = Infinity } = {}) => {
  const n = Number(v);
  if (!Number.isFinite(n)) throw badRequest(`${what} must be a number`);
  if (n < min || n > max) throw badRequest(`${what} must be between ${min} and ${max}`);
  return n;
};
const opt = (v, fn) => (v === undefined || v === null ? undefined : fn(v));
const str = (v, what, max = 2000) => {
  if (typeof v !== 'string') throw badRequest(`${what} must be text`);
  return v.slice(0, max);
};
const oneOf = (v, list, what) => {
  if (!list.includes(v)) throw badRequest(`Unknown ${what} "${v}". Use one of: ${list.slice(0, 60).join(', ')}${list.length > 60 ? '…' : ''}`);
  return v;
};
const round = (n) => Math.round(n * 1000) / 1000;
const clipOf = (doc, id) => {
  const c = doc.clips.find((x) => x.id === id);
  if (!c) throw notFound(`No clip ${id} in this project. Call get_project for the clip ids.`);
  return c;
};
const mediaOfDoc = (doc) => (id) => doc.media.find((m) => m.id === id);
const projectId = (args) => {
  const id = String(args.project_id ?? '');
  if (!ID.test(id)) throw badRequest('project_id is required (from list_projects)');
  return id;
};

/** Where captions sit: the middle of the block, in % of the frame, and the size on a 1920 px tall frame. */
const captionPlace = (doc) => {
  const s = { ...DEFAULT_STYLE, ...doc.captions?.style };
  return { position_x: s.positionX, position_y: s.positionY, font_size: s.fontSize };
};

// ---- social media guides ---
// Safe areas are given both as frame fractions from the top left and as the x / y range a clip's
// transform uses (offsets from the frame centre), so nothing has to be converted.
const guideInfo = (g) => {
  const a = safeRect(g);
  return {
    id: g.id,
    name: g.name,
    about: g.about,
    margins_px_1080x1920: g.margins,
    safe_area: { left: round(a.l), top: round(a.t), right: round(a.r), bottom: round(a.b) },
    safe_transform: { x_min: round(a.l - 0.5), x_max: round(a.r - 0.5), y_min: round(a.t - 0.5), y_max: round(a.b - 0.5), centre: { x: round((a.l + a.r) / 2 - 0.5), y: round((a.t + a.b) / 2 - 0.5) } },
    source: GUIDE_BASIS[g.basis],
  };
};
/** The guide asked for, else the project's, else the one that suits every app. */
const pickGuide = (doc, id) => {
  if (!guideFits(doc.settings)) throw badRequest(`Social media guides are for 9:16 videos and this project is ${doc.settings.aspect}. Ask the user whether to switch it (update_project aspect "9:16").`);
  return guideById(id == null ? activeGuide(doc)?.id || 'all' : oneOf(id, GUIDE_IDS, 'social media guide'));
};
const boxInfo = (b) => ({ left: round(b.l), top: round(b.t), right: round(b.r), bottom: round(b.b) });
const GUIDE_ARG = { type: 'string', enum: GUIDE_IDS, description: "Default: the project's own guide, or \"all\" (safe on Reels, Shorts and TikTok alike)" };

/** A short, readable description of a project for the assistant (ids to act on, no bulk data). */
function describe(doc, version) {
  const media = mediaOfDoc(doc);
  const trackName = (t, i) => t.name || `${t.type === 'audio' ? 'A' : 'V'}${i + 1}`;
  return {
    id: doc.id,
    version,
    name: doc.name,
    settings: doc.settings,
    social_guide: activeGuide(doc)?.id || null,
    duration: round(projectDuration(doc)),
    tracks: doc.tracks.map((t, i) => ({
      id: t.id,
      type: t.type,
      name: trackName(t, i),
      main: !!t.main,
      locked: !!t.locked,
      hidden: !!t.hidden,
      muted: !!t.muted,
      clips: clipsOnTrack(doc, t.id).map((c) => {
        const out = { id: c.id, kind: c.kind, name: c.name || media(c.mediaId)?.name || c.kind, start: round(c.start), duration: round(c.duration), end: round(clipEnd(c)) };
        if (c.mediaId) out.media_id = c.mediaId;
        if (c.kind === 'text') out.text = c.text?.content;
        if (c.in) out.source_in = round(c.in);
        if (c.speed !== 1) out.speed = c.speed;
        const tr = c.transform || {};
        if (tr.x || tr.y || tr.scale !== 1 || tr.rotation || tr.opacity !== 1) out.transform = { x: tr.x, y: tr.y, scale: tr.scale, rotation: tr.rotation, opacity: tr.opacity };
        if (c.transitionIn) out.transition_in = c.transitionIn;
        if (c.transitionOut) out.transition_out = c.transitionOut;
        if (c.effects?.length) out.effects = c.effects.map((e) => ({ id: e.id, type: e.type, intensity: e.intensity }));
        if (c.color?.filter) out.filter = { id: c.color.filter, intensity: c.color.filterIntensity };
        const keys = Object.keys(c.keyframes || {}).filter((k) => c.keyframes[k]?.length);
        if (keys.length) out.keyframes = Object.fromEntries(keys.map((k) => [k, c.keyframes[k].map((f) => ({ time: round(f.t), value: f.v, ease: f.ease }))]));
        if (c.audio && (c.audio.volume !== 1 || c.audio.fadeIn || c.audio.fadeOut)) out.audio = { volume: c.audio.volume, fade_in: c.audio.fadeIn, fade_out: c.audio.fadeOut };
        return out;
      }),
    })),
    media: doc.media.map((m) => ({ id: m.id, name: m.name, type: m.type, duration: m.duration ? round(m.duration) : undefined, width: m.width, height: m.height })),
    markers: (doc.markers || []).map((m) => ({ id: m.id, time: m.time, label: m.label })),
    captions: { enabled: doc.captions?.enabled !== false, segments: doc.captions?.segments?.length || 0, preset: doc.captions?.presetId, ...(doc.captions?.segments?.length ? captionPlace(doc) : {}) },
  };
}

/**
 * Load, change, save. `fn(doc)` mutates the document and returns what to tell the assistant.
 * A save racing another one (the editor saving at the same moment) is retried on the new version.
 */
async function edit(user, args, fn) {
  const id = projectId(args);
  for (let attempt = 0; attempt < 3; attempt++) {
    const { project, doc } = await loadProject(user.id, id);
    if (!doc) throw new HttpError(500, 'This project could not be read');
    // the assistant may say which version it looked at: then a change made since is not overwritten
    if (args.base_version != null && Number(args.base_version) !== project.version) {
      throw new HttpError(409, `The project changed since version ${args.base_version} (now ${project.version}). Call get_project again before editing.`);
    }
    const result = fn(doc);
    // nothing to change: no new version, and nothing for open editors to reload
    if (result?.unchanged) return { ...result, project_id: id, version: project.version };
    doc.updatedAt = Date.now();
    try {
      const saved = await saveProject(user.id, id, doc, { baseVersion: project.version, source: 'mcp' });
      return { ...(result || {}), project_id: id, version: saved.version, live: openEditors(user.id, id) > 0 };
    } catch (err) {
      if (err.status !== 409 || attempt === 2) throw err;
    }
  }
  return null;
}

// clip fields an assistant may set, by group (merged into the clip)
const TRANSFORM_KEYS = ['x', 'y', 'scale', 'rotation', 'opacity', 'flipH', 'flipV'];
const TEXT_KEYS = ['content', 'font', 'weight', 'italic', 'size', 'color', 'strokeColor', 'strokeWidth', 'shadow', 'background', 'bgColor', 'align', 'uppercase', 'letterSpacing', 'wordSpacing', 'paraSpacing', 'indent', 'list', 'lineHeight', 'bgMode', 'bgGap', 'bgPadding', 'bgRadius', 'bgAnim'];
const COLOR_KEYS = ['exposure', 'brightness', 'contrast', 'saturation', 'vibrance', 'temperature', 'tint', 'highlights', 'shadows', 'sharpness', 'vignette', 'hue'];
const pick = (obj, keys) => Object.fromEntries(Object.entries(obj || {}).filter(([k, v]) => keys.includes(k) && v !== undefined && v !== null));

function applyClipChanges(doc, clip, a) {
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

// ---- the tools ----------------------------------------------------------------------------------

const P = { project_id: { type: 'string', description: 'Project id from list_projects' } };
const BASE = { base_version: { type: 'integer', description: 'Optional: the version you read with get_project. The edit is refused if the project changed since, so nothing the user did is overwritten.' } };
const CLIP_CHANGES = {
  name: { type: 'string' },
  transform: { type: 'object', description: 'x, y: centre offset as a fraction of the frame (-0.5..0.5); scale (1 = fitted); rotation (degrees); opacity (0..1); flipH, flipV', properties: { x: { type: 'number' }, y: { type: 'number' }, scale: { type: 'number' }, rotation: { type: 'number' }, opacity: { type: 'number' }, flipH: { type: 'boolean' }, flipV: { type: 'boolean' } } },
  text: { type: 'object', description: 'Text clips: content, font, weight, size (px at 1080p), color, strokeColor, strokeWidth, shadow, background, bgColor, bgMode (block | fit | bars | words | underline), bgGap, bgPadding, bgRadius, bgAnim (none | grow | fade | pop | follow), align, uppercase, animation { in, out, loop, in_unit (letter | word | line) }' },
  audio: { type: 'object', properties: { volume: { type: 'number', description: '1 = original' }, fade_in: { type: 'number' }, fade_out: { type: 'number' } } },
  color: { type: 'object', description: `Colour correction, each -100..100: ${COLOR_KEYS.join(', ')}` },
  fade: { type: 'object', properties: { in: { type: 'number' }, out: { type: 'number' } }, description: 'Opacity fade in / out, seconds' },
  speed: { type: 'number', description: '1 = normal, 2 = twice as fast' },
  source_in: { type: 'number', description: 'Where in the source media the clip starts (seconds)' },
};
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

const MAX_FRAMES = 12;
const MAX_BATCH = 100;

/** "$2.clip_id" -> the clip_id the second edit of the batch returned. */
function fillRefs(value, results) {
  if (Array.isArray(value)) return value.map((v) => fillRefs(v, results));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillRefs(v, results)]));
  const m = typeof value === 'string' ? /^\$(\d{1,3})((?:\.\w+)+)$/.exec(value) : null;
  if (!m) return value;
  let out = results[Number(m[1]) - 1];
  for (const k of m[2].slice(1).split('.')) out = out && Object.hasOwn(out, k) ? out[k] : undefined;
  if (out === undefined) throw badRequest(`${value} does not match a result of an earlier edit`);
  return out;
}

/** A clip without its very long lists (tracking data, brush strokes), so it fits in an answer. */
function shorten(v) {
  if (Array.isArray(v)) return v.length > 120 ? { shortened: true, length: v.length, first: v.slice(0, 5).map(shorten) } : v.map(shorten);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined).map(([k, x]) => [k, shorten(x)]));
  return typeof v === 'string' && v.length > 4000 ? `${v.slice(0, 4000)}…` : v;
}

const MAX_IMAGE_CHARS = 950_000; // assistants drop answers of about 1 MB and up

/** Frames drawn by the open editor: what the assistant gets as a picture and as words. */
async function frames(user, id, { times, size, labels }) {
  const { project } = await loadProject(user.id, id);
  const out = await ask(user.id, id, 'frames', { times, size, labels, version: project.version });
  const data = String(out.image || '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length > MAX_IMAGE_CHARS || !['image/jpeg', 'image/png'].includes(out.mimeType)) {
    throw new HttpError(502, 'The editor sent a picture that could not be read. Try again.');
  }
  return { version: project.version, ...shorten(out.info || {}), $images: [{ data, mimeType: out.mimeType }] };
}

export const TOOLS = [
  {
    name: 'list_projects',
    title: 'List projects',
    description: 'The user\'s Studio video projects, most recently edited first.',
    scope: 'read',
    inputSchema: obj({}),
    annotations: { readOnlyHint: true },
    run: async (user) => {
      const rows = await prisma.studioProject.findMany({ where: { userId: user.id }, select: SUMMARY_FIELDS, orderBy: { docUpdatedAt: 'desc' }, take: 100 });
      return { projects: rows.map((p) => { const s = summary(p); delete s.thumb; delete s.capflowIds; return s; }) };
    },
  },
  {
    name: 'get_project',
    title: 'Read a project',
    description: 'One project: settings, tracks (top of the list is drawn on top) with their clips, media, markers and captions summary. Use the ids it returns with the other tools. Returns `version` for base_version.',
    scope: 'read',
    inputSchema: obj(P, ['project_id']),
    annotations: { readOnlyHint: true },
    run: async (user, a) => {
      const { project, doc } = await loadProject(user.id, projectId(a));
      return describe(doc, project.version);
    },
  },
  {
    name: 'list_catalog',
    title: 'List effects, transitions, filters…',
    description: 'What can be applied: transitions, effects, filters (colour looks), text_animations, fonts, social_guides (the safe area of Instagram Reels, YouTube Shorts, TikTok and others). Use the ids with set_transition, add_effect, set_filter, add_text and set_social_guide.',
    scope: 'read',
    inputSchema: obj({ kind: { type: 'string', enum: ['transitions', 'effects', 'filters', 'text_animations', 'fonts', 'social_guides'] } }, ['kind']),
    annotations: { readOnlyHint: true },
    run: async (_u, a) => {
      switch (a.kind) {
        case 'transitions': return { transitions: TRANSITIONS.map((t) => ({ id: t.id, name: t.name, pack: t.cat })), eases: TRANSITION_EASES.map(([v]) => v) };
        case 'effects': return { effects: EFFECTS.map((e) => ({ type: e.type, name: e.name, group: e.group })) };
        case 'filters': return { filters: FILTERS.map((f) => ({ id: f.id, name: f.name })) };
        case 'text_animations': return { in: TEXT_ANIMS.in.map(([v]) => v), out: TEXT_ANIMS.out.map(([v]) => v), loop: TEXT_ANIMS.loop.map(([v]) => v) };
        case 'fonts': return { fonts: FONT_FAMILIES };
        case 'social_guides': return { for_aspect: '9:16', social_guides: SOCIAL_GUIDES.map(guideInfo) };
        default: throw badRequest('kind must be transitions, effects, filters, text_animations, fonts or social_guides');
      }
    },
  },
  {
    name: 'get_captions',
    title: 'Read captions',
    description: 'The caption transcript: segments with id, start, end (seconds in the captioned media) and text.',
    scope: 'read',
    inputSchema: obj(P, ['project_id']),
    annotations: { readOnlyHint: true },
    run: async (user, a) => {
      const { doc } = await loadProject(user.id, projectId(a));
      const cap = doc.captions || {};
      return { media_id: cap.mediaId, enabled: cap.enabled !== false, preset: cap.presetId, segments: (cap.segments || []).map((s) => ({ id: s.id, start: round(s.start), end: round(s.end), text: s.text })) };
    },
  },
  {
    name: 'create_project',
    title: 'Create a project',
    description: 'A new, empty Studio project. Media is added by the user in the editor (or taken from their Storage there); this connector arranges and edits it.',
    scope: 'write',
    inputSchema: obj({ name: { type: 'string' }, aspect: { type: 'string', enum: Object.keys(ASPECTS) }, resolution: { type: 'string', enum: Object.keys(RESOLUTIONS) }, fps: { type: 'integer', enum: FRAME_RATES }, social_guide: { type: 'string', enum: GUIDE_IDS, description: 'Show this app\'s safe area (makes the project 9:16)' } }),
    run: async (user, a) => {
      const guide = a.social_guide ? oneOf(a.social_guide, GUIDE_IDS, 'social media guide') : null;
      if (guide && a.aspect && a.aspect !== '9:16') throw badRequest('Social media guides are for 9:16 videos');
      const doc = newProject({
        name: a.name ? str(a.name, 'name', 200) : 'Untitled project',
        aspect: a.aspect ? oneOf(a.aspect, Object.keys(ASPECTS), 'aspect') : guide ? '9:16' : '16:9',
        resolution: a.resolution ? oneOf(a.resolution, Object.keys(RESOLUTIONS), 'resolution') : '1080p',
        fps: a.fps ? oneOf(Number(a.fps), FRAME_RATES, 'fps') : 30,
      });
      if (guide) doc.socialGuide = guide;
      const saved = await saveProject(user.id, doc.id, doc, { source: 'mcp' });
      return { project_id: doc.id, version: saved.version, open_url: `/studio/${doc.id}` };
    },
  },
  {
    name: 'update_project',
    title: 'Change project settings',
    description: 'Rename the project or change its canvas: aspect ratio, resolution, frame rate, background colour.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, name: { type: 'string' }, aspect: { type: 'string', enum: Object.keys(ASPECTS) }, resolution: { type: 'string', enum: Object.keys(RESOLUTIONS) }, fps: { type: 'integer', enum: FRAME_RATES }, background: { type: 'string', description: 'CSS colour, e.g. #000000' } }, ['project_id']),
    apply: (doc, a) => {
      if (a.name) doc.name = str(a.name, 'name', 200);
      if (a.aspect) doc.settings.aspect = oneOf(a.aspect, Object.keys(ASPECTS), 'aspect');
      if (a.resolution) doc.settings.resolution = oneOf(a.resolution, Object.keys(RESOLUTIONS), 'resolution');
      if (a.fps) doc.settings.fps = oneOf(Number(a.fps), FRAME_RATES, 'fps');
      if (a.background) doc.settings.background = str(a.background, 'background', 40);
      return { settings: doc.settings, name: doc.name };
    },
  },
  {
    name: 'add_media_clip',
    title: 'Put media on the timeline',
    description: 'Add a clip of one of the project\'s media files (video, audio, image, GIF, Lottie). Footage goes on the main video track (magnetic: clips pack together), audio on an audio track. Optionally trim it with source_in / duration.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, media_id: { type: 'string' }, start: { type: 'number', description: 'Timeline seconds (default: the end of the timeline)' }, track_id: { type: 'string' }, source_in: { type: 'number' }, duration: { type: 'number' } }, ['project_id', 'media_id']),
    apply: (doc, a) => {
      const media = doc.media.find((m) => m.id === a.media_id);
      if (!media) throw notFound(`No media ${a.media_id}. get_project lists the media ids.`);
      const clip = ops.clipFromMedia(media);
      if (a.source_in !== undefined) clip.in = num(a.source_in, 'source_in', { min: 0, max: media.duration || Infinity });
      const room = media.duration ? media.duration - clip.in : Infinity;
      if (a.duration !== undefined) clip.duration = Math.min(num(a.duration, 'duration', { min: 0.05 }), room);
      else if (Number.isFinite(room)) clip.duration = Math.min(clip.duration, room);
      const start = a.start !== undefined ? num(a.start, 'start', { min: 0 }) : projectDuration(doc);
      ops.placeClip(doc, clip, { trackId: a.track_id, start });
      return { clip_id: clip.id, track_id: clip.trackId, start: round(clip.start), duration: round(clip.duration) };
    },
  },
  {
    name: 'add_text',
    title: 'Add a title',
    description: 'Add a text clip (title, lower third, label). Placed on a video track above the footage.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, text: { type: 'string' }, start: { type: 'number' }, duration: { type: 'number' }, ...pick(CLIP_CHANGES, ['transform']), style: { type: 'object', description: 'font, weight, size, color, strokeColor, strokeWidth, shadow, background, bgColor, bgMode (block | fit | bars | words | underline), bgGap, bgPadding, bgRadius, bgAnim (none | grow | fade | pop | follow), align, uppercase' }, animation: { type: 'object', properties: { in: { type: 'string' }, out: { type: 'string' }, loop: { type: 'string' }, in_unit: { type: 'string', enum: ['letter', 'word', 'line'] } } }, track_id: { type: 'string' } }, ['project_id', 'text']),
    apply: (doc, a) => {
      const clip = makeClip('text', { duration: a.duration !== undefined ? num(a.duration, 'duration', { min: 0.1, max: 3600 }) : 3, name: str(a.text, 'text', 60) });
      applyClipChanges(doc, clip, { transform: a.transform, text: { ...(a.style || {}), content: a.text, animation: a.animation } });
      ops.placeClip(doc, clip, { trackId: a.track_id, start: a.start !== undefined ? num(a.start, 'start', { min: 0 }) : 0 });
      return { clip_id: clip.id, track_id: clip.trackId, start: round(clip.start), duration: round(clip.duration) };
    },
  },
  {
    name: 'update_clip',
    title: 'Change a clip',
    description: 'Change a clip\'s position / scale / rotation / opacity, text and its style, volume and fades, colour correction, opacity fades, speed or source in-point. Only the fields given change.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, ...CLIP_CHANGES }, ['project_id', 'clip_id']),
    apply: (doc, a) => {
      const clip = clipOf(doc, a.clip_id);
      if (clip.locked) throw badRequest('That clip is locked');
      applyClipChanges(doc, clip, a);
      return { clip_id: clip.id, start: round(clip.start), duration: round(clip.duration) };
    },
  },
  {
    name: 'move_clip',
    title: 'Move a clip',
    description: 'Move a clip to a new start time and/or track. On the magnetic main track clips re-order instead of overlapping.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, start: { type: 'number' }, track_id: { type: 'string' } }, ['project_id', 'clip_id']),
    apply: (doc, a) => {
      const clip = clipOf(doc, a.clip_id);
      const orig = { [clip.id]: { start: clip.start, trackId: clip.trackId } };
      if (a.track_id) {
        const track = doc.tracks.find((t) => t.id === a.track_id);
        if (!track) throw notFound(`No track ${a.track_id}`);
        if ((track.type === 'audio') !== (clip.kind === 'audio')) throw badRequest(`A ${clip.kind} clip can't go on an ${track.type} track`);
        clip.trackId = track.id;
      }
      if (a.start !== undefined) clip.start = num(a.start, 'start', { min: 0 });
      ops.settleClips(doc, [clip.id], orig);
      return { clip_id: clip.id, track_id: clip.trackId, start: round(clip.start) };
    },
  },
  {
    name: 'trim_clip',
    title: 'Trim a clip',
    description: 'Move a clip\'s start or end edge to a timeline time. ripple: true moves the later clips on the track along.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, edge: { type: 'string', enum: ['start', 'end'] }, time: { type: 'number' }, ripple: { type: 'boolean' } }, ['project_id', 'clip_id', 'edge', 'time']),
    apply: (doc, a) => {
      const clip = clipOf(doc, a.clip_id);
      ops.trimClip(doc, clip.id, oneOf(a.edge, ['start', 'end'], 'edge'), num(a.time, 'time', { min: 0 }), mediaOfDoc(doc), !!a.ripple);
      return { clip_id: clip.id, start: round(clip.start), duration: round(clip.duration) };
    },
  },
  {
    name: 'split_clips',
    title: 'Split at a time',
    description: 'Cut clips in two at a timeline time: the given clips, or every unlocked clip there.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, time: { type: 'number' }, clip_ids: { type: 'array', items: { type: 'string' } } }, ['project_id', 'time']),
    apply: (doc, a) => {
      const before = new Set(doc.clips.map((c) => c.id));
      ops.splitAt(doc, num(a.time, 'time', { min: 0 }), Array.isArray(a.clip_ids) && a.clip_ids.length ? a.clip_ids : undefined);
      return { new_clip_ids: doc.clips.filter((c) => !before.has(c.id)).map((c) => c.id) };
    },
  },
  {
    name: 'delete_clips',
    title: 'Delete clips',
    description: 'Remove clips. ripple: true closes the gaps they leave.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_ids: { type: 'array', items: { type: 'string' }, minItems: 1 }, ripple: { type: 'boolean' } }, ['project_id', 'clip_ids']),
    annotations: { destructiveHint: true },
    apply: (doc, a) => {
      const ids = (a.clip_ids || []).filter((id) => doc.clips.some((c) => c.id === id));
      if (!ids.length) throw notFound('None of those clips are in the project');
      ops.deleteClips(doc, ids, !!a.ripple);
      return { deleted: ids };
    },
  },
  {
    name: 'duplicate_clips',
    title: 'Duplicate clips',
    description: 'Copy clips; the copies go right after the originals.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_ids: { type: 'array', items: { type: 'string' }, minItems: 1 } }, ['project_id', 'clip_ids']),
    apply: (doc, a) => {
      const before = new Set(doc.clips.map((c) => c.id));
      ops.duplicateClips(doc, a.clip_ids || []);
      return { new_clip_ids: doc.clips.filter((c) => !before.has(c.id)).map((c) => c.id) };
    },
  },
  {
    name: 'set_transition',
    title: 'Set a transition',
    description: 'Put a transition at a clip\'s start (side "in": with the clip before it) or end (side "out"). type null removes it. list_catalog kind "transitions" has the ids (e.g. dissolve, whipLeft, shakeZoom).',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, side: { type: 'string', enum: ['in', 'out'] }, type: { type: ['string', 'null'] }, duration: { type: 'number' }, ease: { type: 'string' }, intensity: { type: 'number', description: '0.05..3, 1 = default' } }, ['project_id', 'clip_id', 'side', 'type']),
    apply: (doc, a) => {
      clipOf(doc, a.clip_id);
      const type = a.type == null ? null : oneOf(a.type, TRANSITIONS.map((t) => t.id), 'transition');
      const owner = ops.setTransition(doc, a.clip_id, oneOf(a.side, ['in', 'out'], 'side'), type, a.duration !== undefined ? num(a.duration, 'duration', { min: 0.1, max: 10 }) : 0.5);
      if (type && owner) {
        const changes = {};
        if (a.ease) changes.ease = oneOf(a.ease, TRANSITION_EASES.map(([v]) => v), 'ease');
        if (a.intensity !== undefined) changes.intensity = num(a.intensity, 'intensity', { min: 0.05, max: 3 });
        if (Object.keys(changes).length) ops.setTransitionOptions(doc, a.clip_id, a.side, changes);
      }
      const c = doc.clips.find((x) => x.id === owner);
      return { clip_id: owner, transition_in: c?.transitionIn || null, transition_out: c?.transitionOut || null };
    },
  },
  {
    name: 'transition_all',
    title: 'Same transition on every cut',
    description: 'Give every cut between touching footage clips the same transition (type null removes them all).',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, type: { type: ['string', 'null'] }, duration: { type: 'number' } }, ['project_id', 'type']),
    apply: (doc, a) => {
      const type = a.type == null ? null : oneOf(a.type, TRANSITIONS.map((t) => t.id), 'transition');
      ops.transitionAll(doc, type, a.duration !== undefined ? num(a.duration, 'duration', { min: 0.1, max: 10 }) : 0.5);
      return { cuts: doc.clips.filter((c) => c.transitionIn).length };
    },
  },
  {
    name: 'add_effect',
    title: 'Add an effect',
    description: 'Add an effect to a clip (list_catalog kind "effects"). intensity 0..1.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, type: { type: 'string' }, intensity: { type: 'number' } }, ['project_id', 'clip_id', 'type']),
    apply: (doc, a) => {
      const clip = clipOf(doc, a.clip_id);
      if (clip.kind === 'audio') throw badRequest('Effects need a clip with a picture');
      const fx = { id: uid('fx_'), ...effectDefaults(oneOf(a.type, EFFECTS.map((e) => e.type), 'effect')) };
      if (a.intensity !== undefined) fx.intensity = num(a.intensity, 'intensity', { min: 0, max: 1 });
      (clip.effects ||= []).push(fx);
      return { clip_id: clip.id, effect_id: fx.id };
    },
  },
  {
    name: 'remove_effect',
    title: 'Remove an effect',
    description: 'Remove one effect from a clip (effect ids are in get_project).',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, effect_id: { type: 'string' } }, ['project_id', 'clip_id', 'effect_id']),
    annotations: { destructiveHint: true },
    apply: (doc, a) => {
      const clip = clipOf(doc, a.clip_id);
      const n = clip.effects?.length || 0;
      clip.effects = (clip.effects || []).filter((e) => e.id !== a.effect_id);
      if (clip.effects.length === n) throw notFound('No such effect on that clip');
      return { clip_id: clip.id };
    },
  },
  {
    name: 'set_filter',
    title: 'Apply a colour look',
    description: 'Apply a filter (colour look) to a clip, or null to remove it. list_catalog kind "filters" has the ids.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, filter: { type: ['string', 'null'] }, intensity: { type: 'number', description: '0..1' } }, ['project_id', 'clip_id', 'filter']),
    apply: (doc, a) => {
      const clip = clipOf(doc, a.clip_id);
      clip.color.filter = a.filter == null ? null : oneOf(a.filter, FILTERS.map((f) => f.id), 'filter');
      if (a.intensity !== undefined) clip.color.filterIntensity = num(a.intensity, 'intensity', { min: 0, max: 1 });
      return { clip_id: clip.id, filter: clip.color.filter };
    },
  },
  {
    name: 'set_keyframes',
    title: 'Animate a property',
    description: `Animate a clip property with keyframes (replaces that property's keyframes; an empty list removes the animation and keeps the value). Properties: ${ANIMATABLE.map((p) => p.key).join(', ')}. time is seconds from the clip start; x / y are frame fractions, scale 1 = fitted, rotation degrees, opacity / volume 0..1, colour -100..100. ease: linear, easeIn, easeOut, easeInOut, hold.`,
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, property: { type: 'string', enum: ANIMATABLE.map((p) => p.key) }, keyframes: { type: 'array', items: { type: 'object', properties: { time: { type: 'number' }, value: { type: 'number' }, ease: { type: 'string' } }, required: ['time', 'value'] } } }, ['project_id', 'clip_id', 'property', 'keyframes']),
    apply: (doc, a) => {
      const clip = clipOf(doc, a.clip_id);
      const key = oneOf(a.property, ANIMATABLE.map((p) => p.key), 'property');
      const list = Array.isArray(a.keyframes) ? a.keyframes : [];
      if (!list.length) {
        const last = clip.keyframes?.[key]?.at(-1);
        delete clip.keyframes[key];
        if (last) setBaseValue(clip, key, last.v);
        return { clip_id: clip.id, property: key, keyframes: 0 };
      }
      const eases = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold'];
      clip.keyframes[key] = list
        .map((k) => ({ t: Math.max(0, Math.min(clip.duration, num(k.time, 'keyframe time'))), v: num(k.value, 'keyframe value'), ease: k.ease ? oneOf(k.ease, eases, 'ease') : 'easeInOut' }))
        .sort((x, y) => x.t - y.t)
        .filter((k, i, all) => i === 0 || Math.abs(k.t - all[i - 1].t) > 1e-4);
      return { clip_id: clip.id, property: key, keyframes: clip.keyframes[key].length };
    },
  },
  {
    name: 'add_track',
    title: 'Add a track',
    description: 'Add a video track (on top) or an audio track (at the bottom).',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, type: { type: 'string', enum: ['video', 'audio'] }, name: { type: 'string' } }, ['project_id', 'type']),
    apply: (doc, a) => {
      const type = oneOf(a.type, ['video', 'audio'], 'track type');
      const n = doc.tracks.filter((t) => t.type === type).length + 1;
      const track = makeTrack(type, { name: a.name ? str(a.name, 'name', 60) : `${type === 'audio' ? 'Audio' : 'Video'} ${n}` });
      if (type === 'audio') doc.tracks.push(track);
      else doc.tracks.unshift(track);
      return { track_id: track.id };
    },
  },
  {
    name: 'add_marker',
    title: 'Add a marker',
    description: 'A timeline marker with a label (e.g. a beat, a section, a note for the user).',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, time: { type: 'number' }, label: { type: 'string' }, color: { type: 'string' } }, ['project_id', 'time']),
    apply: (doc, a) => {
      doc.markers ||= [];
      const marker = { id: uid('mk_'), time: num(a.time, 'time', { min: 0 }), label: a.label ? str(a.label, 'label', 120) : `Marker ${doc.markers.length + 1}`, color: a.color ? str(a.color, 'color', 20) : MARKER_COLORS[doc.markers.length % MARKER_COLORS.length] };
      doc.markers.push(marker);
      return { marker_id: marker.id };
    },
  },
  {
    name: 'update_captions',
    title: 'Edit captions',
    description: 'Fix caption text (word timings are spread over the segment), move a segment\'s start / end, delete segments, turn captions on / off, or change where all captions sit and their size. Segment ids come from get_captions.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, edits: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, text: { type: 'string' }, start: { type: 'number' }, end: { type: 'number' }, delete: { type: 'boolean' } }, required: ['id'] } }, enabled: { type: 'boolean' }, position_x: { type: 'number', description: 'Middle of the caption block, % of the frame width (50 = centre)' }, position_y: { type: 'number', description: 'Middle of the caption block, % of the frame height (0 = top). Stay inside the safe_area of the social guide' }, font_size: { type: 'number', description: 'px on a 1920 px tall frame' } }, ['project_id']),
    apply: (doc, a) => {
      const cap = doc.captions;
      if (!cap) throw notFound('This project has no captions');
      if (a.enabled !== undefined) cap.enabled = !!a.enabled;
      const place = {};
      if (a.position_x !== undefined) place.positionX = num(a.position_x, 'position_x', { min: 0, max: 100 });
      if (a.position_y !== undefined) place.positionY = num(a.position_y, 'position_y', { min: 0, max: 100 });
      if (a.font_size !== undefined) place.fontSize = num(a.font_size, 'font_size', { min: 12, max: 400 });
      if (Object.keys(place).length) cap.style = { ...DEFAULT_STYLE, ...cap.style, ...place };
      let changed = 0;
      for (const e of Array.isArray(a.edits) ? a.edits : []) {
        const i = (cap.segments || []).findIndex((s) => String(s.id) === String(e.id));
        if (i < 0) throw notFound(`No caption segment ${e.id}`);
        if (e.delete) {
          cap.segments.splice(i, 1);
          changed++;
          continue;
        }
        const s = cap.segments[i];
        if (e.start !== undefined) s.start = num(e.start, 'start', { min: 0 });
        if (e.end !== undefined) s.end = num(e.end, 'end', { min: s.start + 0.05 });
        if (e.text !== undefined || e.start !== undefined || e.end !== undefined) {
          const words = str(e.text ?? s.text, 'text', 2000).split(/\s+/).filter(Boolean);
          s.text = words.join(' ');
          const span = Math.max(0.05, s.end - s.start);
          s.words = words.map((word, j) => ({ word, start: round(s.start + (span * j) / words.length), end: round(s.start + (span * (j + 1)) / words.length) }));
        }
        changed++;
      }
      return { changed, segments: cap.segments?.length || 0, enabled: cap.enabled !== false, ...captionPlace(doc) };
    },
  },
  {
    name: 'set_social_guide',
    title: 'Show a social media guide',
    description: 'Show the safe area of an app (Instagram Reels, YouTube Shorts, TikTok…) over the preview in the editor, or null to hide it. 9:16 projects only. It is a guide for editing and never part of the export. To also fix the layout, follow with move_into_safe_area.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, guide: { type: ['string', 'null'], enum: [...GUIDE_IDS, null] } }, ['project_id', 'guide']),
    apply: (doc, a) => {
      const guide = a.guide == null ? null : pickGuide(doc, a.guide);
      const same = (doc.socialGuide || null) === (guide?.id || null);
      doc.socialGuide = guide?.id || null;
      return { social_guide: guide && guideInfo(guide), ...(same ? { unchanged: true } : {}) };
    },
  },
  {
    name: 'check_safe_area',
    title: 'Check the safe area',
    description: 'Which titles, stickers, small pictures and captions are covered by an app\'s own buttons and text (outside its safe area), and which texts sit on top of each other. Use it when the user asks whether a video is ready for Reels, Shorts, TikTok… Footage that fills the frame is meant to run under the buttons and is not listed. Text sizes are estimates.',
    scope: 'read',
    inputSchema: obj({ ...P, guide: GUIDE_ARG }, ['project_id']),
    annotations: { readOnlyHint: true },
    run: async (user, a) => {
      const { project, doc } = await loadProject(user.id, projectId(a));
      const guide = pickGuide(doc, a.guide);
      const rect = safeRect(guide);
      const { items, unchecked } = overlays(doc);
      const outside = items.filter((i) => outsideSides(i.box, rect).length);
      return {
        guide: guideInfo(guide),
        checked: items.length,
        outside: outside.map((i) => ({ id: i.id, kind: i.kind, name: String(i.name).slice(0, 60), sides: outsideSides(i.box, rect), box: boxInfo(i.box), ...(i.fixed ? { cannot_move: i.fixed } : {}) })),
        overlapping: collisions(items),
        not_checked: unchecked.map((i) => ({ id: i.id, kind: i.kind, name: String(i.name).slice(0, 60) })),
        version: project.version,
      };
    },
  },
  {
    name: 'move_into_safe_area',
    title: 'Move into the safe area',
    description: 'Move titles, stickers, small pictures and captions that are outside an app\'s safe area just inside it, and shrink what is too big to fit. What is already inside stays where it is; animated clips move as a whole, and a text that would land on another goes above or below it when there is room. Locked clips are skipped. Check `overlapping` in the answer: texts that now sit on top of each other need a different x / y (update_clip, or update_captions position_y).',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, guide: GUIDE_ARG, ids: { type: 'array', items: { type: 'string' }, description: `Only these clip ids ("${CAPTIONS}" for the captions). Default: everything outside` } }, ['project_id']),
    apply: (doc, a) => {
      const guide = pickGuide(doc, a.guide);
      const only = Array.isArray(a.ids) && a.ids.length ? a.ids : null;
      const before = overlays(doc);
      const known = [...before.items, ...before.unchecked].map((i) => i.id);
      const missing = only?.find((id) => !known.includes(id));
      if (missing) throw notFound(`${missing} is not a title, sticker, small picture or the captions of this project`);
      const { moved, skipped } = moveInside(doc, before.items, safeRect(guide), only);
      const after = overlays(doc).items;
      return {
        guide: guide.id,
        moved: moved.map((m) => ({ ...m, box: boxInfo(after.find((i) => i.id === m.id).box) })),
        skipped,
        not_checked: before.unchecked.filter((i) => !only || only.includes(i.id)).map((i) => i.id),
        overlapping: collisions(after),
        ...(moved.length ? {} : { unchanged: true }),
      };
    },
  },
  {
    name: 'request_export',
    title: 'Export the video',
    description: 'Videos are rendered on the user\'s device, so this asks the editor they have open to start the export (they confirm it there). If the project isn\'t open, ask the user to open it and try again.',
    scope: 'write',
    inputSchema: obj({ ...P, format: { type: 'string', enum: ['mp4', 'webm', 'mov', 'gif'] }, resolution: { type: 'string', enum: ['720p', '1080p', '4K'] } }, ['project_id']),
    run: async (user, a) => {
      const id = projectId(a);
      await loadProject(user.id, id);
      const open = openEditors(user.id, id);
      if (!open) return { requested: false, message: `The project isn't open in the editor. Ask the user to open it (/studio/${id}) and call this again.` };
      emitProjectEvent(user.id, id, { type: 'export', options: { format: a.format || 'mp4', resolution: a.resolution || null } });
      return { requested: true, message: 'The export dialog opened in the user\'s editor; they start the export there.' };
    },
  },
  {
    name: 'get_clip',
    title: 'Read one clip in full',
    description: 'Every setting of one clip: text style, crop, mask, shape, colour, audio, effects, keyframes, motion graphics and layer settings. get_project only has a summary. Long lists (tracking points, brush strokes) are shortened.',
    scope: 'read',
    inputSchema: obj({ ...P, clip_id: { type: 'string' } }, ['project_id', 'clip_id']),
    annotations: { readOnlyHint: true },
    run: async (user, a) => {
      const { project, doc } = await loadProject(user.id, projectId(a));
      const clip = clipOf(doc, a.clip_id);
      const media = mediaOfDoc(doc)(clip.mediaId);
      return { clip: shorten(clip), end: round(clipEnd(clip)), ...(media ? { media: { id: media.id, name: media.name, type: media.type, duration: media.duration, width: media.width, height: media.height } } : {}), version: project.version };
    },
  },
  {
    name: 'get_editor_state',
    title: 'See where the user is',
    description: 'What the user has in front of them in the open editor: the playhead time, the selected clips, whether it is playing. Use it when they say "this clip", "here" or "now".',
    scope: 'read',
    inputSchema: obj(P, ['project_id']),
    annotations: { readOnlyHint: true },
    run: async (user, a) => {
      const id = projectId(a);
      await loadProject(user.id, id);
      const s = (await ask(user.id, id, 'state', {}, 6000)).state || {};
      return { time: round(Number(s.time) || 0), playing: !!s.playing, selected_clip_ids: (Array.isArray(s.selection) ? s.selection : []).slice(0, 200).map(String), mode: s.mode === 'advanced' ? 'advanced' : 'basic' };
    },
  },
  {
    name: 'get_frame',
    title: 'See the canvas',
    description: `A picture of the video at one time, drawn by the user's open editor exactly as it will export, plus a list of what is on screen and where. Look before you place things, and look again after editing to check the result. Default time: where the user's playhead is. labels: true draws each clip's outline and id on the picture.`,
    scope: 'view',
    inputSchema: obj({ ...P, time: { type: 'number', description: 'Timeline seconds. Default: the playhead' }, size: { type: 'string', enum: ['normal', 'large'], description: 'large: 1568 px on the long side, for small text. Default normal (1024 px)' }, labels: { type: 'boolean' } }, ['project_id']),
    annotations: { readOnlyHint: true },
    run: async (user, a) => {
      const times = a.time === undefined || a.time === null ? null : [num(a.time, 'time', { min: 0 })];
      return frames(user, projectId(a), { times, size: a.size === 'large' ? 1568 : 1024, labels: !!a.labels });
    },
  },
  {
    name: 'get_frames',
    title: 'See several frames',
    description: `Up to ${MAX_FRAMES} moments in one picture: a grid with the time under each frame, plus what is on screen at each. Use it to check an animation frame by frame (from / to close together), a transition, or the whole video. Give times, or from + to (+ count), or clip_id for the length of one clip. Default: the whole video.`,
    scope: 'view',
    inputSchema: obj({ ...P, times: { type: 'array', items: { type: 'number' }, maxItems: MAX_FRAMES }, from: { type: 'number' }, to: { type: 'number' }, count: { type: 'integer', minimum: 2, maximum: MAX_FRAMES, description: 'Default 9' }, clip_id: { type: 'string' }, labels: { type: 'boolean' } }, ['project_id']),
    annotations: { readOnlyHint: true },
    run: async (user, a) => {
      const id = projectId(a);
      let times;
      if (Array.isArray(a.times) && a.times.length) {
        if (a.times.length > MAX_FRAMES) throw badRequest(`At most ${MAX_FRAMES} times per call`);
        times = a.times.map((t) => num(t, 'times', { min: 0 }));
      } else {
        const { doc } = await loadProject(user.id, id);
        const last = 1 / (doc.settings?.fps || 30); // the end itself is past the last frame
        const clip = a.clip_id ? clipOf(doc, a.clip_id) : null;
        const from = a.from !== undefined ? num(a.from, 'from', { min: 0 }) : clip ? clip.start : 0;
        const to = a.to !== undefined ? num(a.to, 'to', { min: from }) : Math.max(from, (clip ? clipEnd(clip) : projectDuration(doc)) - last);
        const n = Math.round(a.count !== undefined ? num(a.count, 'count', { min: 2, max: MAX_FRAMES }) : 9);
        times = Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));
      }
      times = [...new Set(times.map(round))].sort((x, y) => x - y);
      return frames(user, id, { times, size: 1568, labels: !!a.labels });
    },
  },
  {
    name: 'batch_edit',
    title: 'Make several edits at once',
    description: `Up to ${MAX_BATCH} edits saved together: all of them or, if one fails, none. Prefer this for more than one edit: it is faster and the user undoes it with one Ctrl+Z. Each edit is { tool, args } with the arguments of that tool, without project_id and base_version. A value may point at an earlier edit's result: "$1.clip_id" is the clip made by the first edit, "$2.new_clip_ids.0" the first new clip of the second.`,
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, edits: { type: 'array', minItems: 1, maxItems: MAX_BATCH, items: { type: 'object', properties: { tool: { type: 'string' }, args: { type: 'object' } }, required: ['tool', 'args'] } } }, ['project_id', 'edits']),
    annotations: { destructiveHint: true },
    apply: (doc, a) => {
      const edits = Array.isArray(a.edits) ? a.edits : [];
      if (!edits.length) throw badRequest('edits must list at least one edit');
      if (edits.length > MAX_BATCH) throw badRequest(`At most ${MAX_BATCH} edits per call`);
      const results = [];
      const steps = [];
      edits.forEach((e, i) => {
        const tool = TOOLS_BY_NAME.get(e?.tool);
        const where = `Edit ${i + 1} (${String(e?.tool).slice(0, 40)})`;
        if (!tool?.apply || tool.name === 'batch_edit') throw badRequest(`${where}: not a tool that can be used in a batch. Nothing was saved.`);
        try {
          const args = fillRefs(e.args || {}, results);
          const out = tool.apply(doc, args) || {};
          results.push(out);
          steps.push(activity(tool.name, args, out));
        } catch (err) {
          if (!(err instanceof HttpError)) throw err;
          throw new HttpError(err.status, `${where}: ${String(err.message).replace(/\.$/, '')}. Nothing was saved.`);
        }
      });
      return { results, $steps: steps, ...(results.every((r) => r.unchanged) ? { unchanged: true } : {}) };
    },
  },
];

// a tool with apply(doc, args) changes the loaded document; on its own it is one save
for (const t of TOOLS) if (t.apply) t.run = (user, a) => edit(user, a, (doc) => t.apply(doc, a));

export const TOOLS_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));
