// Product and SaaS videos for an AI assistant: device mockups, the mouse cursor, boxes that lay out
// and fit what is in them, zooms in a screen recording, and whole ready-made scenes. All of it is
// made with the editor's own code (@framity/shared/studio), so the user can change every part.
import { HttpError, badRequest } from '../errors.js';
import { loadProject, openEditors } from '../studioProjects.js';
import { beforeAssistantEdit } from '../checkpoints.js';
import { frameSize, makeClip } from '@framity/shared/studio/model';
import { FONT_FAMILIES } from '@framity/shared/studio/catalog';
import { MOTION_GRAPHICS } from '@framity/shared/studio/layerCatalog';
import { FLOW_ALIGNS, FLOW_DIRS, FLOW_HUGS, FLOW_JUSTIFY, canFlow, flowItems, flowOf, layoutClips, setFlow, wrapInFlow } from '@framity/shared/studio/autoLayout';
import { DEVICES, makeMockup, mockupFit } from '@framity/shared/studio/mockups';
import { smoothPath } from '@framity/shared/studio/motionPath';
import { SAAS_SCENES, SCENE_THEMES, makeScene } from '@framity/shared/studio/saasScenes';
import { applyZooms, zoomGroups, ZOOM_DEFAULTS } from '@framity/shared/studio/zooms';
import { setParent } from '@framity/shared/studio/layers';
import { edit } from './edit.js';
import { ask } from './editorLink.js';
import { COMP_ARG, editLinked, readDoc, targetDoc } from './compTools.js';
import { contentSize, layersBounds } from './safeArea.js';
import { BASE, CLIP_CHANGES, P, PAINT, applyClipChanges, clipOf, color, editableClip, num, obj, oneOf, paint, paintArg, placeLayer, projectId, round, str } from './helpers.js';

const idsOf = (list) => list.map(([id]) => id);
const TIME = { start: { type: 'number', description: 'Timeline seconds, default 0' }, duration: { type: 'number' }, track_id: { type: 'string' } };
const visual = (doc, id) => {
  const m = doc.media.find((x) => x.id === id);
  if (!m) throw badRequest(`No media ${String(id).slice(0, 40)} in this project. get_project lists the media ids`);
  if (!['video', 'image', 'gif'].includes(m.type)) throw badRequest(`"${m.name}" has no picture`);
  return m;
};
const seconds = (a, fallback) => (a.duration !== undefined ? num(a.duration, 'duration', { min: 0.2, max: 3600 }) : fallback);

// ---- mockups and the mouse ---------------------------------------------------------------------

const mockupTool = {
  name: 'add_device_mockup',
  title: 'Show a screen on a device',
  description: 'A browser window, laptop, phone, tablet or desktop screen with a picture or video on it. Without media_id its screen is empty, for the user to drop a recording on (or fill it later with replace_media on this clip). It is one clip: move, scale, turn it in 3D (set_layer three_d) or zoom into it like any other.',
  scope: 'write',
  inputSchema: obj({
    ...P, ...BASE,
    device: { type: 'string', enum: idsOf(DEVICES), description: 'Default browser. window: no bar, only rounded corners and a shadow' },
    media_id: { type: 'string', description: 'What its screen shows' },
    theme: { type: 'string', enum: ['light', 'dark'], description: 'The device\'s own colour' },
    url: { type: 'string', description: 'The address in a browser window' },
    glare: { type: 'boolean', description: 'A reflection across the screen' },
    size: { type: 'number', description: 'Part of the frame it takes, 0.1..1.5 (default 0.82)' },
    name: { type: 'string' }, transform: CLIP_CHANGES.transform, ...TIME,
  }, ['project_id']),
  apply: (doc, a) => {
    const device = oneOf(a.device || 'browser', idsOf(DEVICES), 'device');
    const media = a.media_id ? visual(doc, a.media_id) : null;
    const share = a.size !== undefined ? num(a.size, 'size', { min: 0.1, max: 1.5 }) : 0.82;
    const { clip } = makeMockup(doc, {
      device, media, theme: oneOf(a.theme || 'light', ['light', 'dark'], 'theme'), glare: !!a.glare,
      ...(a.url !== undefined ? { url: str(a.url, 'url', 200) } : {}), ...(a.name ? { name: str(a.name, 'name', 200) } : {}),
      size: share <= 0.82 ? mockupFit(doc, device, 0.82) * (share / 0.82) : mockupFit(doc, device, share),
      duration: seconds(a, media?.type === 'video' && media.duration ? media.duration : 6),
    });
    if (a.transform) applyClipChanges(doc, clip, { transform: a.transform });
    return { ...placeLayer(doc, clip, a), comp_id: clip.compId, hooks: ['Screen'], ...(media ? {} : { screen: 'empty: fill it with replace_media (this clip_id, media_id)' }) };
  },
};

const cursorTool = {
  name: 'add_cursor',
  title: 'Add a mouse cursor',
  description: 'A mouse cursor that moves through the stops you give and clicks: for product demos. Each stop is where its tip is at a moment. Between stops it glides along a soft curve. To follow a button inside a scaled or moving layer, give parent: the stops are then in that layer\'s own space, measured from its middle.',
  scope: 'write',
  inputSchema: obj({
    ...P, ...BASE,
    stops: { type: 'array', minItems: 1, description: 'In order of time: { time: timeline seconds, x, y: offset from the middle as a fraction of the frame (-0.5..0.5), click: true }', items: { type: 'object', properties: { time: { type: 'number' }, x: { type: 'number' }, y: { type: 'number' }, click: { type: 'boolean' } }, required: ['time', 'x', 'y'] } },
    style: { type: 'string', enum: ['arrow', 'hand', 'touch'] },
    size: { type: 'number', description: 'px at 1080p, default 56' },
    color: { type: 'string' }, ripple_color: { type: 'string', description: 'The ring of a click' },
    tag: { type: 'string', description: 'A name next to it, like a teammate\'s cursor in a shared document' },
    parent: { type: 'string', description: 'Clip the cursor moves with' },
    curved: { type: 'boolean', description: 'false: straight lines between the stops' },
    ...TIME, start: { type: 'number', description: 'Default: half a second before the first stop' }, duration: { type: 'number', description: 'Default: until a second after the last stop' },
  }, ['project_id', 'stops']),
  apply: (doc, a) => {
    if (!Array.isArray(a.stops) || !a.stops.length || a.stops.length > 200) throw badRequest('stops must list 1 to 200 stops');
    const stops = a.stops.map((s, i) => ({ t: num(s?.time, `stop ${i + 1} time`, { min: 0 }), x: num(s.x, `stop ${i + 1} x`, { min: -5, max: 5 }), y: num(s.y, `stop ${i + 1} y`, { min: -5, max: 5 }), click: !!s.click })).sort((p, q) => p.t - q.t);
    if (stops.some((s, i) => i && s.t - stops[i - 1].t < 0.02)) throw badRequest('Two stops are at the same moment');
    const start = a.start !== undefined ? num(a.start, 'start', { min: 0 }) : Math.max(0, stops[0].t - 0.5);
    if (start > stops[0].t) throw badRequest('It starts after its first stop');
    const last = stops.at(-1).t, g = MOTION_GRAPHICS.find((m) => m.id === 'cursor');
    const duration = seconds(a, last - start + 1);
    if (start + duration < last) throw badRequest('It ends before its last stop: give a longer duration');
    const clip = makeClip('motion', {
      name: a.tag ? `Cursor ${str(a.tag, 'tag', 40)}` : 'Cursor', duration,
      motion: {
        type: 'cursor', ...g.defaults, clicks: stops.filter((s) => s.click).map((s) => round(s.t - start)).join(', '),
        ...(a.style ? { style: oneOf(a.style, ['arrow', 'hand', 'touch'], 'style') } : {}), ...(a.size !== undefined ? { size: num(a.size, 'size', { min: 10, max: 600 }) } : {}),
        ...(a.color !== undefined ? { color: color(a.color, 'color') } : {}), ...(a.ripple_color !== undefined ? { rippleColor: color(a.ripple_color, 'ripple_color') } : {}), ...(a.tag ? { tag: str(a.tag, 'tag', 40) } : {}),
      },
    });
    clip.transform = { ...clip.transform, x: stops[0].x, y: stops[0].y };
    if (stops.length > 1) {
      for (const k of ['x', 'y']) clip.keyframes[k] = stops.map((s) => ({ t: s.t - start, v: s[k], ease: 'easeInOut' }));
      const { width, height } = frameSize(doc.settings);
      if (a.curved !== false) smoothPath(clip, width / height);
    }
    if (a.parent) {
      const p = clipOf(doc, a.parent);
      if (p.kind === 'audio') throw badRequest('An audio clip can\'t be a parent');
      clip.parentId = p.id;
    }
    const out = placeLayer(doc, clip, { ...a, start });
    return { ...out, stops: stops.length, clicks: stops.filter((s) => s.click).length };
  },
};

// ---- auto layout -------------------------------------------------------------------------------

/** Lay out again with estimated text sizes: the editor does it exactly as soon as it has the project. */
export function relayout(doc) {
  const { width: W, height: H } = frameSize(doc.settings);
  const sizeOf = (c) => {
    if (c.kind === 'motion') {
      const g = MOTION_GRAPHICS.find((m) => m.id === c.motion?.type);
      return g?.box ? { w: g.box[0], h: g.box[1] } : null;
    }
    const s = ['compound', 'color', 'placeholder', 'overlay'].includes(c.kind) ? { w: (c.box?.w ?? 1) * W, h: (c.box?.h ?? 1) * H } : contentSize(doc, c, W, H, 0);
    return s && { w: (s.w * 1080) / H, h: (s.h * 1080) / H };
  };
  doc.clips = layoutClips(doc.clips, sizeOf, W / H);
}

const layoutTool = {
  name: 'set_layout',
  title: 'Auto layout',
  description: 'A box that lines up the clips in it (row, column or grid) and grows to fit them, so a card or button always fits its words, also when they change later. Give clip_ids to put clips into a new box behind them (one text clip: a button or label that fits it), or box_id to change a box (a rectangle made here or with add_shape) and add or remove clips. The clips are parented to the box: move, scale or animate the box to move all of it. Boxes can go inside boxes. Slide-in keyframes of the clips are kept and end in the new place. off: true stops laying out and leaves everything where it is.',
  scope: 'write',
  inputSchema: obj({
    ...P, ...BASE,
    clip_ids: { type: 'array', items: { type: 'string' }, description: 'The clips to put in the box, in order' },
    box_id: { type: 'string', description: 'An existing box' },
    remove_clip_ids: { type: 'array', items: { type: 'string' }, description: 'Clips to take out of box_id' },
    direction: { type: 'string', enum: idsOf(FLOW_DIRS), description: 'Default column' },
    gap: { type: 'number', description: 'Between clips, px at 1080p' },
    padding: { type: 'array', items: { type: 'number' }, description: '[sides, top and bottom] in px at 1080p' },
    align: { type: 'string', enum: idsOf(FLOW_ALIGNS), description: 'Across the direction' },
    spread: { type: 'string', enum: idsOf(FLOW_JUSTIFY), description: 'Along the direction, when the box is bigger than what is in it' },
    columns: { type: 'integer', minimum: 1, maximum: 12, description: 'grid' },
    fit: { type: 'string', enum: idsOf(FLOW_HUGS), description: 'Which sides grow with the content: both (default), w, h, none' },
    width: { type: 'number', description: 'Box width in px at 1080p, when it does not fit the content' },
    height: { type: 'number' },
    order: { type: 'array', items: { type: 'string' }, description: 'The clip ids in the order they should stand' },
    fill: paintArg(`The box. ${PAINT}`),
    corner_radius: { type: 'number', description: 'px at 1080p' },
    name: { type: 'string' },
    off: { type: 'boolean' },
  }, ['project_id']),
  apply: (doc, a) => {
    const px = (v, what, max = 2000) => num(v, what, { min: 0, max });
    const flow = {
      ...(a.direction !== undefined ? { dir: oneOf(a.direction, idsOf(FLOW_DIRS), 'direction') } : {}), ...(a.gap !== undefined ? { gap: px(a.gap, 'gap') } : {}),
      ...(a.align !== undefined ? { align: oneOf(a.align, idsOf(FLOW_ALIGNS), 'align') } : {}), ...(a.spread !== undefined ? { justify: oneOf(a.spread, idsOf(FLOW_JUSTIFY), 'spread') } : {}),
      ...(a.columns !== undefined ? { cols: Math.round(num(a.columns, 'columns', { min: 1, max: 12 })) } : {}), ...(a.fit !== undefined ? { hug: oneOf(a.fit, idsOf(FLOW_HUGS), 'fit') } : {}),
    };
    if (a.padding !== undefined) {
      const p = Array.isArray(a.padding) ? a.padding : [a.padding];
      flow.padX = px(p[0], 'padding');
      flow.padY = px(p[1] ?? p[0], 'padding');
    }
    const ids = [...new Set(a.clip_ids || [])], clips = ids.map((id) => editableClip(doc, id));
    if (clips.some((c) => ['audio', 'null', 'camera', 'light', 'adjustment', 'model'].includes(c.kind))) throw badRequest('Only clips with a flat picture can be laid out (not audio, nulls, cameras, lights or 3D models)');
    const { width: W, height: H } = frameSize(doc.settings);
    let box;
    if (a.box_id === undefined) {
      if (!clips.length) throw badRequest('Give clip_ids for a new box, or box_id');
      const one = clips.length === 1;
      const bounds = layersBounds(doc, clips) || { x: W * 0.3, y: H * 0.3, w: W * 0.4, h: H * 0.4 };
      const id = wrapInFlow(doc, ids, { ...(one ? { padX: 44, padY: 26 } : {}), ...flow }, { bounds, name: a.name ? str(a.name, 'name', 200) : one ? 'Text box' : 'Auto layout', look: { fill: a.fill !== undefined ? paint(a.fill, 'fill') : '#ffffff', radius: a.corner_radius !== undefined ? px(a.corner_radius, 'corner_radius') : 28 } });
      box = clipOf(doc, id);
      box.flow.order = ids; // the order that was asked for
    } else {
      box = editableClip(doc, a.box_id);
      if (!canFlow(box)) throw badRequest('Only a rectangle shape can lay out clips: add_shape type "rect", or leave box_id out for a new box');
      if (a.off) {
        setFlow(doc, box.id, null);
        return { clip_id: box.id, auto_layout: false };
      }
      setFlow(doc, box.id, flow);
      for (const c of clips) if (c.id === box.id || !setParent(doc, c.id, box.id, c.start, W, H)) throw badRequest('A box can\'t be inside itself');
      for (const id of a.remove_clip_ids || []) {
        const c = editableClip(doc, id);
        if (c.parentId !== box.id) throw badRequest(`${id} is not in that box`);
        setParent(doc, id, null, c.start, W, H);
      }
      const now = flowItems(doc.clips, box).map((c) => c.id);
      box.flow.order = [...now.filter((id) => !ids.includes(id)), ...ids];
      if (a.fill !== undefined) box.shape.fill = paint(a.fill, 'fill');
      if (a.corner_radius !== undefined) box.corners = Object.fromEntries(['tl', 'tr', 'br', 'bl'].map((k) => [k, px(a.corner_radius, 'corner_radius')]));
      if (a.name) box.name = str(a.name, 'name', 200);
    }
    for (const [k, v] of [['w', a.width], ['h', a.height]]) if (v !== undefined) box.shape[k] = num(v, k === 'w' ? 'width' : 'height', { min: 1, max: 10000 });
    if (a.order) {
      const inside = new Set(flowItems(doc.clips, box).map((c) => c.id));
      if (a.order.some((id) => !inside.has(id))) throw badRequest('order lists a clip that is not in the box');
      box.flow.order = [...new Set([...a.order, ...box.flow.order])];
    }
    relayout(doc);
    return { clip_id: box.id, ...describeFlow(doc, clipOf(doc, box.id)), note: 'Text sizes are estimated here; the editor fits the box exactly when it opens the project. Look with get_frame.' };
  },
};
/** A box's layout, for get_project. */
export function describeFlow(doc, box) {
  const f = flowOf(box);
  if (!f) return {};
  return { auto_layout: { direction: f.dir, gap: f.gap, padding: [f.padX, f.padY], align: f.align, spread: f.justify, fit: f.hug, ...(f.dir === 'grid' ? { columns: f.cols } : {}), ...(doc ? { clips: flowItems(doc.clips, box).map((c) => c.id) } : {}) } };
}

// ---- zooming in --------------------------------------------------------------------------------

const sizeInFrame = (doc, clip) => {
  const { width: W, height: H } = frameSize(doc.settings);
  if (['compound', 'color', 'placeholder', 'overlay', 'motion'].includes(clip.kind)) return { w: clip.box?.w || 1, h: clip.box?.h || 1 };
  const s = contentSize(doc, clip, W, H, 0);
  return s ? { w: s.w / W, h: s.h / H } : { w: 1, h: 1 };
};
const zoomTool = {
  name: 'auto_zoom',
  title: 'Zoom in on clicks',
  description: 'Zooms into a screen recording (or a mockup with one on its screen, or a picture) at the moments and places that matter, and back out, gliding from one to the next when they are close in time. Give the points if you know them (look with get_frames), or leave them out and the editor finds clicks, typing and menus in the video by itself. The result is ordinary scale and position keyframes, replacing the clip\'s own.',
  scope: 'write',
  inputSchema: obj({
    ...P, ...BASE, comp_id: COMP_ARG, clip_id: { type: 'string' },
    points: { type: 'array', description: 'What to zoom in on: { time: timeline seconds, x, y: 0..1 across the clip\'s picture from its top left, zoom (optional), hold: seconds to stay (optional) }', items: { type: 'object', properties: { time: { type: 'number' }, x: { type: 'number' }, y: { type: 'number' }, zoom: { type: 'number' }, hold: { type: 'number' } }, required: ['time', 'x', 'y'] } },
    zoom: { type: 'number', description: `How far, default ${ZOOM_DEFAULTS.zoom}` },
    speed: { type: 'number', description: `Seconds a zoom takes, default ${ZOOM_DEFAULTS.speed}` },
    hold: { type: 'number', description: `Seconds it stays, default ${ZOOM_DEFAULTS.hold}` },
  }, ['project_id', 'clip_id']),
  run: async (user, a) => {
    const opts = {};
    if (a.zoom !== undefined) opts.zoom = num(a.zoom, 'zoom', { min: 1.05, max: 10 });
    if (a.speed !== undefined) opts.speed = num(a.speed, 'speed', { min: 0.1, max: 5 });
    if (a.hold !== undefined) opts.hold = num(a.hold, 'hold', { min: 0, max: 60 });
    if (a.points !== undefined) return edit(user, a, (project) => editLinked(project, (d) => zoomAt(targetDoc(d, a), a, opts)));
    const r = await inEditor(user, a, 'zoom', { opts }, (clip) => {
      if (!['video', 'compound'].includes(clip.kind)) throw badRequest('Only a video, or a mockup showing one, can be searched. Give points for other clips');
    });
    return { ...r.out, clip_id: a.clip_id, zooms: Number(r.answer.zooms) || 0, ...(r.answer.zooms ? {} : { note: 'Nothing was found to zoom in on. Look with get_frames and give points.' }) };
  },
};
export function zoomAt(doc, a, opts) {
  const clip = editableClip(doc, a.clip_id);
  if (clip.kind === 'audio') throw badRequest('That clip has no picture');
  if (!Array.isArray(a.points) || !a.points.length || a.points.length > 200) throw badRequest('points must list 1 to 200 points');
  const points = a.points.map((p, i) => ({
    t: num(p?.time, `point ${i + 1} time`) - clip.start, x: num(p.x, `point ${i + 1} x`, { min: 0, max: 1 }), y: num(p.y, `point ${i + 1} y`, { min: 0, max: 1 }),
    ...(p.zoom !== undefined ? { zoom: num(p.zoom, 'zoom', { min: 1, max: 10 }) } : {}), ...(p.hold !== undefined ? { hold: num(p.hold, 'hold', { min: 0, max: 60 }) } : {}),
  }));
  if (points.some((p) => p.t < 0 || p.t >= clip.duration)) throw badRequest(`A point is outside the clip, which runs from ${round(clip.start)} to ${round(clip.start + clip.duration)} s`);
  const zooms = applyZooms(clip, points, sizeInFrame(doc, clip), opts);
  return { clip_id: clip.id, zooms, groups: zoomGroups(points, { ...ZOOM_DEFAULTS, ...opts }).length, keyframes: clip.keyframes.scale?.length || 0 };
}

/**
 * Work on one clip that only a browser can do (its pixels, its sound): checked here first, then done
 * and saved by the open editor, or the one on the server. { out: what every such tool tells, answer }.
 */
export async function inEditor(user, a, kind, payload, checkClip, timeout = 55_000) {
  const id = projectId(a);
  const { project, doc } = await loadProject(user.id, id);
  if (a.base_version != null && Number(a.base_version) !== project.version) {
    throw new HttpError(409, `The project changed since version ${a.base_version} (now ${project.version}). Call get_project again before editing.`);
  }
  const clip = a.clip_id ? clipOf(readDoc(doc, a), a.clip_id) : null;
  if (clip?.locked) throw badRequest('That clip is locked');
  checkClip?.(clip, doc, readDoc(doc, a));
  await beforeAssistantEdit(project).catch((err) => console.warn('mcp: no checkpoint made', id, err.message));
  const answer = await ask(user.id, id, kind, { clip_id: clip?.id, comp_id: a.comp_id ?? null, version: project.version, ...payload }, timeout);
  return {
    answer,
    out: {
      project_id: id, version: Number(answer.version) || undefined, live: openEditors(user.id, id) > 0,
      ...(answer.unsaved ? { note: 'It is in the editor but not saved to the account yet. Call get_project before you edit again.' } : {}),
    },
  };
}

// ---- scenes ------------------------------------------------------------------------------------

const SCENE_ABOUT = {
  hero: '{ eyebrow, title, subtitle, device (or "none"), url }. media_ids[0] goes on the device',
  features: '{ title, items: [{ icon (an emoji or a letter), title, text }] } 2..6',
  pricing: '{ title, plans: [{ name, price, period, features: [text], button, highlight }] } 1..4',
  logos: '{ title, names: [text] }, or media_ids with the logos',
  dashboard: '{ title, stats: [{ label, value (number), prefix, suffix, change }] up to 4, chart: { title, values: [numbers], labels, prefix, suffix } or null }',
  testimonial: '{ quote, name, role }. media_ids[0] is the person\'s photo',
  cta: '{ title, subtitle, button, url }',
  product: '{ name, text, price, was (the old price, crossed out), badge } with prices as text: "₹899". media_ids[0] is the photo',
  products: '{ title, items: [{ name, price, was }] } 2..6. media_ids: their photos in the same order',
  price: '{ label, price, was }: a tag on top of a clip, no background of its own',
  badge: '{ top, bottom }: a round badge on top of a clip, e.g. "30%" and "OFF"',
  offer: '{ small, big, text, until }',
  compare: '{ before, after, title }. media_ids: the before picture, then the after picture',
  greeting: '{ small, title, from }',
  number: '{ value (number), prefix, suffix, label }',
  contact: '{ title, name, phone, whatsapp, address, url, text }. media_ids[0] is the logo',
};
/** Checked content of a scene: only what it takes, words as words, lists as lists. */
function contentOf(id, given) {
  const base = SAAS_SCENES.find((s) => s.id === id).content;
  if (typeof given !== 'object' || Array.isArray(given)) throw badRequest('content must be an object');
  const words = (v, what) => str(typeof v === 'number' ? String(v) : v, what, 500);
  const like = (v, model, what) => {
    if (typeof model === 'number') return num(v, what);
    if (typeof model === 'boolean') return !!v;
    if (typeof model === 'string') return words(v, what);
    if (Array.isArray(model)) {
      if (!Array.isArray(v) || v.length > 40) throw badRequest(`${what} must be a list`);
      return v.map((x, i) => like(x, model[0], `${what} ${i + 1}`));
    }
    if (!v || typeof v !== 'object') throw badRequest(`${what} must be an object`);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => {
      const m = model[k] ?? { prefix: '', suffix: '', highlight: true, period: '', button: '', icon: '', text: '', change: '', was: '', price: '' }[k];
      if (m === undefined) throw badRequest(`${what} has no "${k}". It takes ${Object.keys(model).join(', ')}`);
      return [k, like(x, m, `${what} ${k}`)];
    }));
  };
  const out = {};
  for (const [k, v] of Object.entries(given)) {
    if (v === null) out[k] = Array.isArray(base[k]) ? [] : k === 'chart' ? false : '';
    else if (id === 'hero' && k === 'url') out[k] = words(v, k);
    else if (id === 'hero' && k === 'device') out[k] = oneOf(v, [...idsOf(DEVICES), 'none'], 'device');
    else if (k in base) out[k] = like(v, base[k], k);
    else throw badRequest(`The ${id} scene has no "${k}". It takes ${SCENE_ABOUT[id]}`);
  }
  for (const [k, max, least] of [['items', 6, 1], ['plans', 4, 1], ['names', 12, 0], ['stats', 4, 0]]) {
    if (out[k] && (out[k].length > max || out[k].length < least)) throw badRequest(`${k}: ${least} to ${max}`);
  }
  return out;
}
const sceneTool = {
  name: 'add_scene',
  title: 'Add a ready-made product scene',
  description: `A finished, animated scene for a product, shop or SaaS video, with your words: ${SAAS_SCENES.map((s) => `${s.id} (${s.about.toLowerCase()})`).join('; ')}. It fits any aspect ratio. Each is one composition clip that covers the frame: words and pictures are hooks (get_hooks, set_hook), and comp_id lets you change any layer inside. Use the same theme, accent and font for all scenes of a video. Several scenes: give start one after the other, then set_transition between them.`,
  scope: 'write',
  inputSchema: obj({
    ...P, ...BASE,
    scene: { type: 'string', enum: SAAS_SCENES.map((s) => s.id) },
    content: { type: 'object', description: `Its words. What you leave out shows an example text, so give all of it; null leaves a part out. ${Object.entries(SCENE_ABOUT).map(([k, v]) => `${k}: ${v}`).join('. ')}` },
    media_ids: { type: 'array', items: { type: 'string' }, description: 'Pictures or videos of the project to show in it' },
    theme: { type: 'string', enum: Object.keys(SCENE_THEMES), description: 'light (default), dark, color (the accent as the background), festive (dark red and gold) or luxury (black and warm grey)' },
    accent: { type: 'string', description: 'The brand colour as #rrggbb' },
    font: { type: 'string', description: 'A font from list_catalog kind "fonts"' },
    name: { type: 'string' }, ...TIME, start: { type: 'number', description: 'Timeline seconds, default: after the last clip' },
  }, ['project_id', 'scene']),
  apply: (doc, a) => {
    const id = oneOf(a.scene, SAAS_SCENES.map((s) => s.id), 'scene');
    if (a.accent !== undefined && !/^#[0-9a-f]{6}$/i.test(a.accent)) throw badRequest('accent must be #rrggbb');
    const clip = makeScene(doc, id, a.content === undefined ? {} : contentOf(id, a.content), {
      theme: a.theme && oneOf(a.theme, Object.keys(SCENE_THEMES), 'theme'), accent: a.accent, font: a.font && oneOf(a.font, FONT_FAMILIES, 'font'),
      duration: a.duration !== undefined ? num(a.duration, 'duration', { min: 1.5, max: 120 }) : undefined, name: a.name && str(a.name, 'name', 200),
      media: a.media_ids?.length ? a.media_ids.slice(0, 12).map((m) => visual(doc, m)) : undefined,
    });
    const end = Math.max(0, ...doc.clips.filter((c) => c.kind !== 'audio').map((c) => c.start + c.duration));
    return { ...placeLayer(doc, clip, a, end), comp_id: clip.compId, hooks: clip.nested.essentials.map((e) => e.label) };
  },
};

export const SAAS_TOOLS = [mockupTool, cursorTool, layoutTool, zoomTool, sceneTool];
