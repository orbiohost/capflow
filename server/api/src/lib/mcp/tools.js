// The tools an AI assistant gets through the MCP connector. Each edit loads the project's synced
// document, applies the change with the editor's own model and timeline functions
// (@framity/shared/studio), and saves it as a new version, which open editors pick up live.
//
// Times are seconds. Clip times (start, duration) are on the timeline; keyframe times are from
// the clip's start. Positions are offsets of the clip centre from the frame centre, as a fraction
// of the frame (-0.5 .. 0.5), scale 1 = fitted to the frame.
import { prisma } from '../../db.js';
import { badRequest, HttpError, notFound } from '../errors.js';
import { SUMMARY_FIELDS, emitProjectEvent, loadProject, openEditors, saveProject, summary } from '../studioProjects.js';
import {
  ASPECTS, frameSize, CANVAS_MAX, CANVAS_MIN, exactFps, MARKER_COLORS, setAspect, setCanvasSize, RESOLUTIONS, clipEnd, clipsOnTrack, makeClip, makeTrack, newProject, projectDuration, uid,
} from '@framity/shared/studio/model';
import * as ops from '@framity/shared/studio/ops';
import { setGuides } from '@framity/shared/studio/guideLines';
import { addLayerMarker } from '@framity/shared/studio/layers';
import { EFFECTS, FILTERS, FONT_FAMILIES, TEXT_ANIMS, TRANSITIONS, TRANSITION_EASES, effectDefaults, transitionSound } from '@framity/shared/studio/catalog';
import { GUIDE_BASIS, GUIDE_IDS, SOCIAL_GUIDES, activeGuide, guideById, guideFits, outsideSides, safeRect } from '@framity/shared/studio/guides';
import { TEXT_STYLES } from '@framity/shared/studio/textStyles';
import { soloHides } from '@framity/shared/studio/visibility';
import { isOutlines } from '@framity/shared/studio/morph';
import { CaptionStyleSchema, DEFAULT_STYLE, TEMPLATES, findTemplate, withoutFraming } from '@framity/shared';
import { edit } from './edit.js';
import { ask } from './editorLink.js';
import { activity } from './presence.js';
import { BASE, CLIP_CHANGES, P, TEXT_ANIMATION, TEXT_STYLE, applyClipChanges, clipOf, editableClip, fontNote, mediaOfDoc, num, obj, oneOf, pick, placeLayer, projectId, round, str } from './helpers.js';
import { LAYER_CATALOG_KINDS, LAYER_TOOLS, describeLayer, dropLayerEffect, layerCatalog } from './layerTools.js';
import { MEDIA_TOOLS, uploadsOf } from './mediaTools.js';
import { CAPTIONS, collisions, moveInside, overlays } from './safeArea.js';
import { COMP_ARG, COMP_TOOLS, describeComps, editLinked, makeIndependent, readDoc, refusesComp, worksInComps } from './compTools.js';
import { HOOK_TOOLS } from './hookTools.js';
import { TEXT_TOOLS } from './textTools.js';
import { SAAS_TOOLS, describeFlow } from './saasTools.js';
import { STUDIO_TOOLS, animatorCatalog, describeAnimators } from './studioTools.js';
import { workTools } from './workTools.js';
import { SHADER_TOOLS } from './shaderTools.js';
import { SOUND_TOOLS, soundCatalog } from './soundTools.js';
import { PHOTO_TOOLS } from './photoTools.js';
import { VOICE_TOOLS, voiceCatalog } from './voiceTools.js';
import { hardToReshape, reshape } from './reshape.js';
import { copyProject } from './copyProject.js';
import { ACCOUNT_TOOLS } from './accountTools.js';
import { skillTools } from './skillTools.js';
import { findTools } from './findTools.js';
import { ANIM_TOOLS, clipAnimations, describeMoves } from './animTools.js';
import { NOTE_TOOLS, partOf, remember, sinceVersion } from './noteTools.js';
import { describeTool } from './about.js';
import { EFFECT_ABOUT, FILTER_ABOUT, FONT_ABOUT, LOOP_ANIM_ABOUT, TEXT_ANIM_ABOUT, TEXT_STYLE_ABOUT, TRANSITION_ABOUT } from './catalogAbout.js';
import { didYouMean } from './closest.js';

/** Where captions sit: the middle of the block, in % of the frame, and the size on a 1920 px tall frame. */
/** A custom canvas size from tool arguments: both sides, whole pixels within the limits. */
export function canvasPx(a) {
  if (!a.width || !a.height) throw badRequest('A custom canvas needs both width and height (pixels)');
  return [num(a.width, 'width', { min: CANVAS_MIN, max: CANVAS_MAX }), num(a.height, 'height', { min: CANVAS_MIN, max: CANVAS_MAX })];
}

/** The style settings of captions an assistant may set, with their types, from the shared schema. */
const CAPTION_KEYS = Object.keys(DEFAULT_STYLE).filter((k) => !['position', 'positionX', 'positionY', 'fontSize'].includes(k));
const CAPTION_STYLE = Object.fromEntries(CAPTION_KEYS.map((k) => [k, { type: typeof DEFAULT_STYLE[k], ...(CaptionStyleSchema.shape[k]?.def?.innerType?.options ? { enum: CaptionStyleSchema.shape[k].def.innerType.options } : {}) }]));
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

const MAX_KEYS_SHOWN = 60;
/** Keyframes to read; a per-frame animation (audio, tracking) only in short. */
const keyframesOut = (list) => {
  const fine = (n) => Math.round(n * 1e4) / 1e4;
  // outlines are long: how many, not every point. A curved position shows its handles
  const out = (f) => ({
    time: round(f.t), value: isOutlines(f.v) ? { outlines: f.v.length, points: f.v.reduce((n, c) => n + c.points.length, 0) } : f.v, ease: f.ease,
    ...(f.si ? { curve_in: fine(f.si) } : {}), ...(f.so ? { curve_out: fine(f.so) } : {}),
  });
  return list.length > MAX_KEYS_SHOWN ? { count: list.length, first: out(list[0]), last: out(list[list.length - 1]) } : list.map(out);
};

/** A short, readable description of a project for the assistant (ids to act on, no bulk data). */
function describe(doc, version) {
  const media = mediaOfDoc(doc);
  const soloed = soloHides(doc.tracks, doc.clips);
  const trackName = (t, i) => t.name || `${t.type === 'audio' ? 'A' : 'V'}${i + 1}`;
  return {
    id: doc.id,
    version,
    name: doc.name,
    settings: doc.settings,
    social_guide: activeGuide(doc)?.id || null,
    duration: round(projectDuration(doc)),
    ...(soloed ? { solo_note: `Solo is on: ${soloed} layer${soloed === 1 ? ' is' : 's are'} not shown and will not be exported` } : {}),
    tracks: doc.tracks.map((t, i) => ({
      id: t.id,
      type: t.type,
      name: trackName(t, i),
      main: !!t.main,
      locked: !!t.locked,
      hidden: !!t.hidden,
      muted: !!t.muted,
      ...(t.solo ? { solo: true } : {}),
      ...(t.audioSolo ? { sound_solo: true } : {}),
      ...(t.volume ? { volume_db: t.volume } : {}),
      ...(t.pan ? { pan: t.pan } : {}),
      clips: clipsOnTrack(doc, t.id).map((c) => {
        const out = { id: c.id, kind: c.kind, name: c.name || media(c.mediaId)?.name || c.kind, start: round(c.start), duration: round(c.duration), end: round(clipEnd(c)) };
        if (c.mediaId) out.media_id = c.mediaId;
        if (c.kind === 'text') out.text = c.text?.content;
        if (c.in) out.source_in = round(c.in);
        if (c.speed !== 1) out.speed = c.speed;
        if (c.reverse) out.reverse = true;
        const tr = c.transform || {};
        if (tr.x || tr.y || tr.scale !== 1 || (tr.scaleY ?? 1) !== 1 || tr.rotation || tr.opacity !== 1) out.transform = { x: tr.x, y: tr.y, scale: tr.scale, ...(tr.scaleY != null ? { scaleY: tr.scaleY } : {}), rotation: tr.rotation, opacity: tr.opacity };
        if (c.transitionIn) out.transition_in = c.transitionIn;
        if (c.transitionOut) out.transition_out = c.transitionOut;
        if (c.effects?.length) out.effects = c.effects.map((e) => ({ id: e.id, type: e.type, intensity: e.intensity }));
        if (c.color?.filter) out.filter = { id: c.color.filter, intensity: c.color.filterIntensity };
        const keys = Object.keys(c.keyframes || {}).filter((k) => c.keyframes[k]?.length);
        if (keys.length) out.keyframes = Object.fromEntries(keys.map((k) => [k, keyframesOut(c.keyframes[k])]));
        if (c.audio && (c.audio.volume !== 1 || c.audio.fadeIn || c.audio.fadeOut)) out.audio = { volume: c.audio.volume, fade_in: c.audio.fadeIn, fade_out: c.audio.fadeOut };
        Object.assign(out, describeLayer(c), describeFlow(null, c), describeAnimators(c), describeMoves(c));
        return out;
      }),
    })),
    media: doc.media.map((m) => ({ id: m.id, name: m.name, type: m.type, duration: m.duration ? round(m.duration) : undefined, width: m.width, height: m.height, ...(m.svg ? { svg: true } : {}), ...(m.origin ? { origin: m.origin } : {}) })),
    markers: (doc.markers || []).map((m) => ({ id: m.id, time: m.time, label: m.label })),
    captions: { enabled: doc.captions?.enabled !== false, segments: doc.captions?.segments?.length || 0, preset: doc.captions?.presetId, ...(doc.captions?.segments?.length ? captionPlace(doc) : {}) },
  };
}

// ---- the tools ----------------------------------------------------------------------------------

const MAX_FRAMES = 12;
const MAX_BATCH = 100;
const BATCH_LEAVES_OUT = ['delete_clips', 'remove_effect', 'remove_hook', 'cut_ranges', 'remove_words', 'remove_silence', 'delete_tracks', 'delete_markers'];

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
  if (typeof v === 'string' && v.startsWith('data:image/')) return '(a picture)';
  return typeof v === 'string' && v.length > 4000 ? `${v.slice(0, 4000)}…` : v;
}

const MAX_IMAGE_CHARS = 950_000; // assistants drop answers of about 1 MB and up

/** Frames drawn by the user's editor or the one on the server: what the assistant gets as a picture and as words. */
async function frames(user, id, { times, size, labels }) {
  const { project } = await loadProject(user.id, id);
  const out = await ask(user.id, id, 'frames', { times, size, labels, version: project.version });
  const seen = asPicture(out);
  return { version: project.version, ...seen.info, $images: seen.images };
}

/** A picture an editor sent, checked: { images, info }. */
function asPicture(out) {
  const data = String(out.image || '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length > MAX_IMAGE_CHARS || !['image/jpeg', 'image/png'].includes(out.mimeType)) {
    throw new HttpError(502, 'The editor sent a picture that could not be read. Try again.');
  }
  return { images: [{ data, mimeType: out.mimeType }], info: shorten(out.info || {}) };
}

const TRACK_PLACE = { type: 'integer', description: 'Video tracks: where in the stack, 0 = in front of all others, 1 = the second ...' };
/** Moves a video track to a place in the stack, counted from the top. */
function placeTrack(doc, track, position) {
  if (track.type !== 'video') throw badRequest('Only video tracks have a place in the picture');
  const at = num(position, 'position', { min: 0, max: 1000 }), others = doc.tracks.filter((t) => t !== track), videos = others.filter((t) => t.type === 'video'), next = videos[Math.round(at)];
  const index = next ? others.indexOf(next) : videos.length ? others.indexOf(videos.at(-1)) + 1 : 0;
  doc.tracks.splice(0, doc.tracks.length, ...others.slice(0, index), track, ...others.slice(index));
}

export const TOOLS = [
  ...findTools(() => TOOLS),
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
    description: 'One project: settings, tracks (top of the list is drawn on top) with their clips, media, compositions, markers and captions summary. With comp_id: the inside of one composition instead. Use the ids it returns with the other tools. Returns `version` for base_version. It can be long: get_design_notes is the short way in. from and to give only the clips of that part; since_version only what changed since the version you have read.',
    scope: 'read',
    inputSchema: obj({ ...P, comp_id: COMP_ARG, from: { type: 'number', description: 'Timeline seconds: only the clips from here' }, to: { type: 'number', description: 'to here' }, since_version: { type: 'integer', description: 'The version you read before: only what is different comes back' } }, ['project_id']),
    annotations: { readOnlyHint: true },
    run: async (user, a) => {
      const { project, doc } = await loadProject(user.id, projectId(a));
      const view = readDoc(doc, a);
      if (view !== doc) return { ...describe(view, project.version), comp_id: a.comp_id, name: doc.comps.find((e) => e.id === a.comp_id).name };
      const uploads = uploadsOf(user.id, doc.id);
      const full = { ...describe(doc, project.version), ...(doc.comps?.length ? { compositions: describeComps(doc) } : {}), ...(uploads.length ? { uploads } : {}) };
      const since = a.since_version != null ? sinceVersion(user, doc.id, full, num(a.since_version, 'since_version', { min: 0 })) : null;
      if (since) { remember(user, doc.id, full); return since; }
      if (a.from === undefined && a.to === undefined) { remember(user, doc.id, full); return full; }
      const from = a.from !== undefined ? num(a.from, 'from', { min: 0 }) : 0;
      return partOf(full, from, a.to !== undefined ? num(a.to, 'to', { min: from }) : Infinity);
    },
  },
  {
    name: 'list_catalog',
    title: 'List effects, transitions, filters…',
    description: 'What can be applied: transitions, effects, filters (colour looks), clip_animations (100 for any whole clip, for animate_clips), text_animations, text_animators (letter by letter, for set_text_animator), text_styles (ready-made looks for text, Hindi ones too), caption_templates, fonts, social_guides (the safe area of Instagram Reels, YouTube Shorts, TikTok and others), motion (animated graphics for add_motion), maps (settings, places and countries for add_map), layer_effects (After Effects style effects for add_layer_effect), shapes, blend_modes, animation (everything set_keyframes can animate, and the eases) and expressions. With id: the settings of that one motion graphic or layer effect.',
    scope: 'read',
    inputSchema: obj({ kind: { type: 'string', enum: ['transitions', 'effects', 'filters', 'clip_animations', 'text_animations', 'text_animators', 'text_styles', 'caption_templates', 'fonts', 'social_guides', 'sound_effects', 'music_styles', 'voices', ...LAYER_CATALOG_KINDS] }, id: { type: 'string', description: 'For motion and layer_effects: one id, to get its settings' } }, ['kind']),
    annotations: { readOnlyHint: true },
    run: async (_u, a) => {
      switch (a.kind) {
        case 'transitions': return { transitions: TRANSITIONS.map((t) => ({ id: t.id, name: t.name, pack: t.cat, about: TRANSITION_ABOUT[t.id], sound: transitionSound(t.id) || undefined })), eases: TRANSITION_EASES.map(([v]) => v) };
        case 'effects': return { effects: EFFECTS.map((e) => ({ type: e.type, name: e.name, group: e.group, about: EFFECT_ABOUT[e.type] })) };
        case 'filters': return { filters: FILTERS.map((f) => ({ id: f.id, name: f.name, about: FILTER_ABOUT[f.id] })) };
        case 'clip_animations': return clipAnimations();
        case 'text_animations': return { in: TEXT_ANIMS.in.map(([v]) => v), out: TEXT_ANIMS.out.map(([v]) => v), loop: TEXT_ANIMS.loop.map(([v]) => v), about: TEXT_ANIM_ABOUT, about_loops: LOOP_ANIM_ABOUT };
        case 'text_styles': return { text_styles: TEXT_STYLES.map((s) => ({ id: s.id, name: s.name, category: s.category, font: s.style.font, about: TEXT_STYLE_ABOUT[s.id] })), use: 'add_text style.preset, or update_clip text.preset (the words stay)' };
        case 'text_animators': return animatorCatalog();
        case 'caption_templates': return { caption_templates: TEMPLATES.map((t) => ({ id: t.id, name: t.name, category: t.category, about: t.description })), use: 'update_captions template' };
        case 'fonts': return { fonts: FONT_FAMILIES, about: FONT_ABOUT };
        case 'social_guides': return { for_aspect: '9:16', social_guides: SOCIAL_GUIDES.map(guideInfo) };
        case 'sound_effects': case 'music_styles': return soundCatalog[a.kind]();
        case 'voices': return voiceCatalog();
        default: return layerCatalog(a);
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
    description: 'A new, empty Studio project. Add media with add_media or get_upload_link, or the user adds theirs in the editor.',
    scope: 'write',
    inputSchema: obj({ name: { type: 'string' }, aspect: { type: 'string', enum: Object.keys(ASPECTS) }, width: { type: 'integer', minimum: CANVAS_MIN, maximum: CANVAS_MAX, description: 'Custom canvas width in px (with height; replaces aspect and resolution)' }, height: { type: 'integer', minimum: CANVAS_MIN, maximum: CANVAS_MAX, description: 'Custom canvas height in px (with width)' }, resolution: { type: 'string', enum: Object.keys(RESOLUTIONS) }, fps: { type: 'number', minimum: 1, maximum: 120, description: '23.976, 24, 25, 29.97, 30, 50, 59.94, 60 or another rate' }, social_guide: { type: 'string', enum: GUIDE_IDS, description: 'Show this app\'s safe area (makes the project 9:16)' } }),
    run: async (user, a) => {
      const guide = a.social_guide ? oneOf(a.social_guide, GUIDE_IDS, 'social media guide') : null;
      if (guide && a.aspect && a.aspect !== '9:16') throw badRequest('Social media guides are for 9:16 videos');
      const doc = newProject({
        name: a.name ? str(a.name, 'name', 200) : 'Untitled project',
        aspect: a.aspect ? oneOf(a.aspect, Object.keys(ASPECTS), 'aspect') : guide ? '9:16' : '16:9',
        resolution: a.resolution ? oneOf(a.resolution, Object.keys(RESOLUTIONS), 'resolution') : '1080p',
        fps: a.fps ? exactFps(num(a.fps, 'fps', { min: 1, max: 120 })) : 30,
      });
      if (a.width || a.height) setCanvasSize(doc.settings, ...canvasPx(a));
      if (guide && !guideFits(doc.settings)) throw badRequest('Social media guides are for 9:16 videos');
      if (guide) doc.socialGuide = guide;
      const saved = await saveProject(user.id, doc.id, doc, { source: 'mcp' });
      return { project_id: doc.id, version: saved.version, open_url: `/studio/${doc.id}` };
    },
  },
  {
    name: 'duplicate_project',
    title: 'Copy a project, also into another shape',
    description: 'A copy of a whole project with its media, captions and compositions. Give a new aspect to make the other version of a video, e.g. a 9:16 Reel or Short from a 16:9 video: titles, shapes and stickers keep their size and look, and are made smaller only when they would not fit. The original is not changed. Use it before trying a very different version too. Returns the new project_id and what to look at. To change the shape of the same project, use update_project. Example: { "project_id": "p_…", "name": "Launch, vertical", "aspect": "9:16" }',
    scope: 'write',
    inputSchema: obj({ ...P, name: { type: 'string', description: 'Default: the old name with "(copy)"' }, aspect: { type: 'string', enum: Object.keys(ASPECTS), description: 'The new shape. Leave it out to keep the shape' }, width: { type: 'integer', minimum: CANVAS_MIN, maximum: CANVAS_MAX, description: 'A size of your own in px, with height, instead of aspect' }, height: { type: 'integer', minimum: CANVAS_MIN, maximum: CANVAS_MAX } }, ['project_id']),
    run: async (user, a) => {
      const { doc } = await loadProject(user.id, projectId(a));
      if (!doc) throw new HttpError(500, 'This project could not be read');
      if (a.aspect && (a.width || a.height)) throw badRequest('Give aspect, or width and height, not both');
      const from = structuredClone(doc.settings), was = overlays(doc);
      if (a.aspect) setAspect(doc.settings, oneOf(a.aspect, Object.keys(ASPECTS), 'aspect'));
      else if (a.width || a.height) setCanvasSize(doc.settings, ...canvasPx(a));
      const size = frameSize(doc.settings), old = frameSize(from);
      const reshaped = Math.abs(size.width / size.height - old.width / old.height) > 0.001;
      if (reshaped) reshape(doc, from);
      if (doc.socialGuide && !guideFits(doc.settings)) delete doc.socialGuide;
      const frame = { l: 0.02, r: 0.98, t: 0.02, b: 0.98 };
      // what was in the frame is in it again; what stood outside on purpose stays outside
      const inside = was.items.filter((i) => !outsideSides(i.box, { l: 0, r: 1, t: 0, b: 1 }).length).map((i) => i.id);
      const moved = reshaped && inside.length ? moveInside(doc, overlays(doc).items, frame, inside).moved.map((m) => m.id) : [];
      const { missing, version } = await copyProject(user, doc, a.name ? str(a.name, 'name', 200) : `${doc.name || 'Untitled project'} (copy)`.slice(0, 200));
      const out = { project_id: doc.id, version, open_url: `/studio/${doc.id}`, name: doc.name, width: size.width, height: size.height, duration: round(projectDuration(doc)) };
      if (missing.length) out.files_not_copied = { names: missing.slice(0, 20), why: 'These files are not uploaded yet. The user has to open the original once and wait for "Synced", then copy again.' };
      if (!reshaped) return out;
      const now = overlays(doc), guide = guideFits(doc.settings) ? guideById(activeGuide(doc)?.id || 'all') : null;
      const list = (items, rect) => items.map((i) => ({ id: i.id, kind: i.kind, name: String(i.name).slice(0, 60), sides: outsideSides(i.box, rect) })).filter((i) => i.sides.length).slice(0, 40);
      const banded = doc.clips.filter((c) => c.kind === 'video' && (c.fit || 'contain') === 'contain' && (c.transform.scale ?? 1) >= 0.95 && !(c.box?.w < 1 || c.box?.h < 1)).map((c) => c.id);
      return {
        ...out,
        moved_into_the_frame: moved,
        outside_the_frame: list(now.items, { l: 0, r: 1, t: 0, b: 1 }),
        ...(guide ? { outside_the_safe_area: list(now.items, safeRect(guide)) } : {}),
        overlapping: collisions(now.items),
        ...(banded.length ? { footage_with_bars: banded.slice(0, 60) } : {}),
        ...(doc.comps?.length ? { compositions: 'What is inside a composition was kept together as one block and made to fit. A ready-made scene (add_scene) can be made again here to get a layout for the new shape.' } : {}),
        look_at: [...new Set([...now.unchecked.map((i) => i.id), ...hardToReshape(doc)])].slice(0, 60),
        next: `Look at it with get_frames.${banded.length ? ' To fill the new shape with footage_with_bars: update_clip fit "cover".' : ''}${guide ? ' move_into_safe_area brings what is outside the safe area inside.' : ''}`,
      };
    },
  },
  {
    name: 'update_project',
    title: 'Change project settings',
    description: 'Rename the project or change its canvas: aspect ratio, resolution, or a custom size in pixels (width + height), frame rate, background colour.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, name: { type: 'string' }, aspect: { type: 'string', enum: Object.keys(ASPECTS) }, width: { type: 'integer', minimum: CANVAS_MIN, maximum: CANVAS_MAX, description: 'Custom canvas width in px (with height; replaces aspect and resolution)' }, height: { type: 'integer', minimum: CANVAS_MIN, maximum: CANVAS_MAX, description: 'Custom canvas height in px (with width)' }, resolution: { type: 'string', enum: Object.keys(RESOLUTIONS) }, fps: { type: 'number', minimum: 1, maximum: 120, description: '23.976, 24, 25, 29.97, 30, 50, 59.94, 60 or another rate' }, background: { type: 'string', description: 'CSS colour, e.g. #000000' }, motion_blur: { type: 'boolean', description: 'The project\'s switch: layers with motion_blur show it' }, shutter_angle: { type: 'number', description: 'How much motion blur: 0..720 degrees, 180 = film' }, bit_depth: { type: 'integer', enum: [8, 16, 32], description: 'Colour depth. 16 and 32 keep light brighter than white between effects and layers' }, linear_blend: { type: 'boolean', description: 'Mix layers in linear light, as real light does' }, film_look: { type: 'string', enum: ['none', 'aces', 'soft'], description: 'A curve on the finished picture that eases bright parts in under white' }, guide_lines: { type: 'object', description: 'Guides to line things up with, in px from the left (x) and the top (y). Replaces the ones there are. Never in the export', properties: { x: { type: 'array', items: { type: 'number' }, maxItems: 50 }, y: { type: 'array', items: { type: 'number' }, maxItems: 50 } } }, work_area: { type: ['object', 'null'], description: 'The In / Out range on the timeline (what plays and can be exported). null: all of it', properties: { start: { type: 'number' }, end: { type: 'number' } } } }, ['project_id']),
    apply: (doc, a) => {
      if (a.motion_blur !== undefined) doc.settings.motionBlur = !!a.motion_blur;
      if (a.shutter_angle !== undefined) doc.settings.shutterAngle = Math.round(num(a.shutter_angle, 'shutter_angle', { min: 0, max: 720 }));
      if (a.bit_depth !== undefined) {
        doc.settings.bitDepth = oneOf(a.bit_depth, [8, 16, 32], 'bit_depth');
        doc.settings.floatLayers = a.bit_depth > 8;
      }
      if (a.linear_blend !== undefined) doc.settings.linearBlend = !!a.linear_blend;
      if (a.film_look === 'none') delete doc.settings.view;
      else if (a.film_look !== undefined) doc.settings.view = oneOf(a.film_look, ['aces', 'soft'], 'film_look');
      if (a.work_area === null) doc.workArea = null;
      else if (a.work_area) {
        const start = num(a.work_area.start ?? 0, 'work_area.start', { min: 0 });
        doc.workArea = { start, end: num(a.work_area.end, 'work_area.end', { min: start + 0.1 }) };
      }
      if (a.guide_lines) {
        const { width, height } = frameSize(doc.settings);
        const list = (v, max, name) => (v === undefined ? [] : Array.isArray(v) ? v.slice(0, 50).map((n) => num(n, name, { min: 0, max })) : []);
        setGuides(doc, { x: list(a.guide_lines.x, width, 'guide_lines.x'), y: list(a.guide_lines.y, height, 'guide_lines.y') }, width, height);
      }
      if (a.name) doc.name = str(a.name, 'name', 200);
      if (a.aspect) setAspect(doc.settings, oneOf(a.aspect, Object.keys(ASPECTS), 'aspect'));
      if (a.width || a.height) setCanvasSize(doc.settings, ...canvasPx(a));
      if (a.resolution) doc.settings.resolution = oneOf(a.resolution, Object.keys(RESOLUTIONS), 'resolution');
      if (a.fps) doc.settings.fps = exactFps(num(a.fps, 'fps', { min: 1, max: 120 }));
      if (a.background) doc.settings.background = str(a.background, 'background', 40);
      return { settings: doc.settings, name: doc.name, ...(doc.workArea ? { work_area: doc.workArea } : {}) };
    },
  },
  ...MEDIA_TOOLS,
  {
    name: 'add_text',
    title: 'Add a title',
    description: 'Add a text clip (title, lower third, label). It goes on top of everything else there, unless you give a track_id.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, text: { type: 'string' }, start: { type: 'number' }, duration: { type: 'number' }, ...pick(CLIP_CHANGES, ['transform']), style: { type: 'object', description: 'How it looks; what you leave out keeps its default', properties: TEXT_STYLE }, animation: TEXT_ANIMATION, track_id: { type: 'string' } }, ['project_id', 'text']),
    apply: (doc, a) => {
      const clip = makeClip('text', { duration: a.duration !== undefined ? num(a.duration, 'duration', { min: 0.1, max: 3600 }) : 3, name: str(a.text, 'text', 60) });
      applyClipChanges(doc, clip, { transform: a.transform, text: { ...(a.style || {}), content: a.text, animation: a.animation } }, { fresh: true });
      return { ...placeLayer(doc, clip, a), ...(a.style?.font ? fontNote(doc, clip) : {}) };
    },
  },
  {
    name: 'update_clip',
    title: 'Change a clip',
    description: 'Change a clip\'s position / scale / rotation / opacity, text and its style, volume and fades, colour correction, opacity fades, speed, reverse or source in-point. Only the fields given change.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, ...CLIP_CHANGES }, ['project_id', 'clip_id']),
    apply: (doc, a) => {
      const clip = clipOf(doc, a.clip_id);
      if (clip.locked) throw badRequest('That clip is locked');
      applyClipChanges(doc, clip, a);
      return { clip_id: clip.id, start: round(clip.start), duration: round(clip.duration), ...(a.text?.font ? fontNote(doc, clip) : {}) };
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
    description: 'Copy clips; the copies go right after the originals. A copied composition clip shares its composition with the original (an edit inside changes both) unless independent: true, which gives each copy a separate composition of its own.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_ids: { type: 'array', items: { type: 'string' }, minItems: 1 }, independent: { type: 'boolean', description: 'Copies of composition clips get their own composition (the editor\'s "Duplicate as new pre-comp")' } }, ['project_id', 'clip_ids']),
    apply: (doc, a) => {
      const before = new Set(doc.clips.map((c) => c.id));
      ops.duplicateClips(doc, a.clip_ids || []);
      const copies = doc.clips.filter((c) => !before.has(c.id));
      const made = a.independent ? copies.filter((c) => c.kind === 'compound' && c.compId).map((c) => ({ clip_id: c.id, ...makeIndependent(doc, c) })) : [];
      return { new_clip_ids: copies.map((c) => c.id), ...(made.length ? { new_compositions: made.map(({ note, ...m }) => m) } : {}) };
    },
  },
  {
    name: 'set_transition',
    title: 'Set a transition',
    description: 'Put a transition at a clip\'s start (side "in": with the clip before it) or end (side "out"). type null removes it. list_catalog kind "transitions" has the ids, what each looks like and the sound effect that suits it (e.g. dissolve, whipLeft, flutedGlass, bentoGrid, particleFlow).',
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
    description: 'Remove one effect from a clip, from add_effect or add_layer_effect (effect ids are in get_project).',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, effect_id: { type: 'string' } }, ['project_id', 'clip_id', 'effect_id']),
    annotations: { destructiveHint: true },
    apply: (doc, a) => {
      const clip = clipOf(doc, a.clip_id);
      if (dropLayerEffect(clip, a.effect_id)) return { clip_id: clip.id };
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
    name: 'add_track',
    title: 'Add a track',
    description: 'Add a video track (on top, or at `position`) or an audio track (at the bottom).',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, type: { type: 'string', enum: ['video', 'audio'] }, name: { type: 'string' }, position: TRACK_PLACE }, ['project_id', 'type']),
    apply: (doc, a) => {
      const type = oneOf(a.type, ['video', 'audio'], 'track type');
      const n = doc.tracks.filter((t) => t.type === type).length + 1;
      const track = makeTrack(type, { name: a.name ? str(a.name, 'name', 60) : `${type === 'audio' ? 'Audio' : 'Video'} ${n}` });
      if (type === 'audio') doc.tracks.push(track);
      else doc.tracks.unshift(track);
      if (a.position !== undefined) placeTrack(doc, track, a.position);
      return { track_id: track.id };
    },
  },
  {
    name: 'update_track',
    title: 'Change a track',
    description: 'Rename a track or set its switches: hidden, muted, locked, solo (only soloed tracks and layers are shown and heard, in the export too), sound_solo (hear only this track, the picture stays), and its mixer channel: volume_db and pan. position moves a video track in front of or behind the others (the order layers are drawn in). Turn solo off again when you are done checking something.',
    scope: 'write',
    inputSchema: obj({
      ...P, ...BASE, track_id: { type: 'string' }, name: { type: 'string' }, hidden: { type: 'boolean', description: 'Video tracks' }, muted: { type: 'boolean' }, locked: { type: 'boolean' }, solo: { type: 'boolean' },
      sound_solo: { type: 'boolean', description: 'Video tracks; on an audio track use solo' }, volume_db: { type: 'number', description: '-60..12, 0 = unchanged' }, pan: { type: 'number', description: '-100 left .. 100 right' }, position: TRACK_PLACE,
    }, ['project_id', 'track_id']),
    apply: (doc, a) => {
      const track = doc.tracks.find((t) => t.id === a.track_id);
      if (!track) throw notFound(`No track ${String(a.track_id).slice(0, 40)}. get_project lists them`);
      const audio = track.type === 'audio';
      if (audio && a.hidden !== undefined) throw badRequest('An audio track has no picture to hide: use muted');
      if (audio && a.sound_solo !== undefined) throw badRequest('Use solo on an audio track');
      if (a.name !== undefined) track.name = str(a.name, 'name', 60);
      for (const k of ['hidden', 'muted', 'locked', 'solo']) if (a[k] !== undefined) track[k] = !!a[k];
      if (a.sound_solo !== undefined) track.audioSolo = !!a.sound_solo;
      if (a.volume_db !== undefined) track.volume = num(a.volume_db, 'volume_db', { min: -60, max: 12 });
      if (a.pan !== undefined) track.pan = num(a.pan, 'pan', { min: -100, max: 100 });
      if (a.position !== undefined) placeTrack(doc, track, a.position);
      const kept = soloHides(doc.tracks, doc.clips);
      return { track_id: track.id, name: track.name, hidden: !!track.hidden, muted: !!track.muted, locked: !!track.locked, solo: !!track.solo, ...(track.audioSolo ? { sound_solo: true } : {}), volume_db: track.volume || 0, pan: track.pan || 0, ...(kept ? { layers_kept_off_by_solo: kept } : {}) };
    },
  },
  {
    name: 'add_marker',
    title: 'Add a marker',
    description: 'A timeline marker with a label (e.g. a beat, a section, a note for the user). With clip_id: a marker on that layer, which moves with it and can be read by expressions (marker.key(1).time); time is then seconds from the clip\'s start.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, time: { type: 'number' }, label: { type: 'string' }, color: { type: 'string' }, clip_id: { type: 'string' } }, ['project_id', 'time']),
    apply: (doc, a) => {
      if (a.clip_id !== undefined) {
        const clip = editableClip(doc, a.clip_id);
        const t = num(a.time, 'time', { min: 0, max: clip.duration });
        return { clip_id: clip.id, marker_id: addLayerMarker(doc, clip.id, t, { label: a.label ? str(a.label, 'label', 120) : undefined, color: a.color ? str(a.color, 'color', 20) : undefined }), time: round(clip.start + t) };
      }
      doc.markers ||= [];
      const marker = { id: uid('mk_'), time: num(a.time, 'time', { min: 0 }), label: a.label ? str(a.label, 'label', 120) : `Marker ${doc.markers.length + 1}`, color: a.color ? str(a.color, 'color', 20) : MARKER_COLORS[doc.markers.length % MARKER_COLORS.length] };
      doc.markers.push(marker);
      return { marker_id: marker.id };
    },
  },
  {
    name: 'update_captions',
    title: 'Edit captions',
    description: 'Fix caption text (word timings are spread over the segment), move a segment\'s start / end, delete segments, turn captions on / off, or change the look of all of them: a ready-made template (list_catalog kind "caption_templates"), single style settings, place and size. add puts in captions of your own when the project has no transcript of speech (make_captions makes one). Segment ids come from get_captions.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, edits: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, text: { type: 'string' }, start: { type: 'number' }, end: { type: 'number' }, delete: { type: 'boolean' } }, required: ['id'] } }, enabled: { type: 'boolean' }, position_x: { type: 'number', description: 'Middle of the caption block, % of the frame width (50 = centre)' }, position_y: { type: 'number', description: 'Middle of the caption block, % of the frame height (0 = top). Stay inside the safe_area of the social guide' }, font_size: { type: 'number', description: 'px on a 1920 px tall frame' }, template: { type: 'string' }, style: { type: 'object', description: `Any of: ${CAPTION_KEYS.join(', ')}. Colours are #rrggbb`, properties: CAPTION_STYLE }, add: { type: 'array', description: 'Captions in timeline seconds', items: { type: 'object', properties: { start: { type: 'number' }, end: { type: 'number' }, text: { type: 'string' } }, required: ['start', 'end', 'text'] } } }, ['project_id']),
    apply: (doc, a) => {
      const cap = doc.captions;
      if (!cap) throw notFound('This project has no captions');
      if (a.enabled !== undefined) cap.enabled = !!a.enabled;
      if (a.template !== undefined) {
        const t = findTemplate(a.template);
        if (!t) throw badRequest(`Unknown caption template "${String(a.template).slice(0, 40)}". list_catalog kind "caption_templates" has the ids`);
        cap.style = { ...DEFAULT_STYLE, ...withoutFraming(t.style) }; // its place and size too, as in the editor
        cap.presetId = t.id;
      }
      if (a.style) {
        const wrong = Object.keys(a.style).find((k) => !CAPTION_KEYS.includes(k));
        if (wrong) throw badRequest(`Captions have no style setting "${wrong}"`);
        const parsed = CaptionStyleSchema.partial().safeParse(a.style);
        if (!parsed.success) throw badRequest(`style.${parsed.error.issues[0].path.join('.')}: ${parsed.error.issues[0].message}`);
        // only what was given: the schema fills in defaults
        cap.style = { ...DEFAULT_STYLE, ...cap.style, ...Object.fromEntries(Object.keys(a.style).map((k) => [k, parsed.data[k]])) };
      }
      const place = {};
      if (a.position_x !== undefined) place.positionX = num(a.position_x, 'position_x', { min: 0, max: 100 });
      if (a.position_y !== undefined) place.positionY = num(a.position_y, 'position_y', { min: 0, max: 100 });
      if (a.font_size !== undefined) place.fontSize = num(a.font_size, 'font_size', { min: 12, max: 400 });
      if (Object.keys(place).length) cap.style = { ...DEFAULT_STYLE, ...cap.style, ...place };
      if (Array.isArray(a.add) && a.add.length) {
        if (cap.mediaId) throw badRequest('These captions belong to the speech of a file. Change them with edits, or use add_text for other words');
        cap.segments = [...(cap.segments || []), ...a.add.map((s) => {
          const start = num(s?.start, 'start', { min: 0 }), end = num(s.end, 'end', { min: start + 0.05 });
          const words = str(s.text, 'text', 2000).split(/\s+/).filter(Boolean);
          if (!words.length) throw badRequest('A caption has no words');
          return { id: uid('s_'), start, end, text: words.join(' '), words: words.map((word, j) => ({ word, start: round(start + ((end - start) * j) / words.length), end: round(start + ((end - start) * (j + 1)) / words.length) })) };
        })].sort((x, y) => x.start - y.start);
      }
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
    inputSchema: obj({ ...P, format: { type: 'string', enum: ['mp4', 'webm', 'mov', 'prores4444', 'prores422', 'gif'] }, resolution: { type: 'string', enum: ['720p', '1080p', '4K'] } }, ['project_id']),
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
    inputSchema: obj({ ...P, comp_id: COMP_ARG, clip_id: { type: 'string' } }, ['project_id', 'clip_id']),
    annotations: { readOnlyHint: true },
    run: async (user, a) => {
      const { project, doc } = await loadProject(user.id, projectId(a));
      const clip = clipOf(readDoc(doc, a), a.clip_id);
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
    description: `A picture of the video at one time, drawn exactly as it will export, plus a list of what is on screen and where. Look before you place things, and look again after editing to check the result. Default time: where the user's playhead is (0 when their editor is closed). labels: true draws each clip's outline and id on the picture.`,
    scope: 'view',
    inputSchema: obj({ ...P, time: { type: 'number', description: 'Timeline seconds. Default: the playhead, or 0 when the editor is closed' }, size: { type: 'string', enum: ['normal', 'large'], description: 'large: 1568 px on the long side, for small text. Default normal (1024 px)' }, labels: { type: 'boolean' } }, ['project_id']),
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
  ...LAYER_TOOLS,
  ...COMP_TOOLS,
  ...HOOK_TOOLS,
  ...TEXT_TOOLS,
  ...SAAS_TOOLS,
  ...STUDIO_TOOLS,
  ...workTools(asPicture),
  ...SHADER_TOOLS,
  ...SOUND_TOOLS,
  ...VOICE_TOOLS,
  ...PHOTO_TOOLS,
  ...ACCOUNT_TOOLS,
  ...skillTools(() => TOOLS_BY_NAME),
  ...NOTE_TOOLS,
  ...ANIM_TOOLS,
  {
    name: 'batch_edit',
    title: 'Make several edits at once',
    description: `Up to ${MAX_BATCH} edits saved together: all of them or, if one fails, none. Prefer this for more than one edit: it is faster and the user undoes it with one Ctrl+Z. Each edit is { tool, args } with the arguments of that tool, without project_id and base_version. A value may point at an earlier edit's result: "$1.clip_id" is the clip made by the first edit, "$2.new_clip_ids.0" the first new clip of the second. comp_id goes in the args of each edit that works inside a composition. It never removes anything: ${BATCH_LEAVES_OUT.join(', ')} are calls of their own.`,
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, edits: { type: 'array', minItems: 1, maxItems: MAX_BATCH, items: { type: 'object', properties: { tool: { type: 'string' }, args: { type: 'object' } }, required: ['tool', 'args'] } } }, ['project_id', 'edits']),
    apply: (doc, a) => {
      const edits = Array.isArray(a.edits) ? a.edits : [];
      if (!edits.length) throw badRequest('edits must list at least one edit');
      if (edits.length > MAX_BATCH) throw badRequest(`At most ${MAX_BATCH} edits per call`);
      const results = [];
      const steps = [];
      edits.forEach((e, i) => {
        const tool = TOOLS_BY_NAME.get(e?.tool);
        const where = `Edit ${i + 1} (${String(e?.tool).slice(0, 40)})`;
        if (!tool?.apply || tool.name === 'batch_edit') throw badRequest(`${where}: ${tool ? 'not a tool that can be used in a batch' : 'there is no such tool'}. Nothing was saved.${tool ? '' : didYouMean(e?.tool, TOOLS.map((t) => t.name))}`);
        // the batch is not marked as destructive, so that apps need not ask each time: keep that true
        if (tool.annotations?.destructiveHint) throw badRequest(`${where}: ${tool.name} removes things, so call it on its own, outside batch_edit. Nothing was saved.`);
        try {
          const args = fillRefs(e.args || {}, results);
          refusesComp(tool, args);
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

TOOLS.forEach(worksInComps);
// a tool with apply(doc, args) changes the loaded document; on its own it is one save
for (const t of TOOLS) {
  if (!t.apply) continue;
  t.run = (user, a) => {
    refusesComp(t, a);
    return edit(user, a, (doc) => editLinked(doc, (d) => t.apply(d, a)));
  };
}

/** What is wrong with the arguments themselves, in a sentence, or ''. */
function wrongArgs(tool, args) {
  const { properties = {}, required = [] } = tool.inputSchema;
  const missing = required.filter((k) => args[k] === undefined || args[k] === null);
  if (missing.length) return `${tool.name} needs ${missing.map((k) => `"${k}"`).join(' and ')}${missing.includes('clip_id') ? ' (get_project lists the clip ids)' : ''}`;
  const names = { string: 'text', array: 'a list', object: 'an object', number: 'a number', integer: 'a whole number', boolean: 'true or false' };
  for (const [k, v] of Object.entries(args)) {
    const want = [properties[k]?.type ?? []].flat();
    if (v === undefined || !want.length) continue;
    const is = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
    if (!want.includes(is) && !(want.includes('integer') && is === 'number')) return `"${k}" of ${tool.name} must be ${want.map((w) => names[w] || w).join(' or ')}`;
    if (is === 'array' && v.includes(null)) return `"${k}" of ${tool.name} has an empty item (null)`;
  }
  return '';
}

/** A call that failed over an argument that is missing or of the wrong kind says which one it is. */
const clearly = (tool, run) => async (user, args, auth) => {
  try {
    return await run(user, args, auth);
  } catch (err) {
    const unclear = !(err instanceof HttpError) || /undefined|\bnull\b|\[object/.test(err.message);
    const wrong = unclear && wrongArgs(tool, args);
    throw wrong ? badRequest(wrong) : err;
  }
};

for (const t of TOOLS) {
  t.plain = t.description;
  t.description = describeTool(t);
  t.run = clearly(t, t.run);
}

export const TOOLS_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));
