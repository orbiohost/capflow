// Tools for bigger jobs: cutting by what is said, reviewing the whole video, running a script, and
// checkpoints to go back to.
import { badRequest, HttpError } from '../errors.js';
import { beforeAssistantEdit, listCheckpoints, readCheckpoint, saveCheckpoint } from '../checkpoints.js';
import { prisma } from '../../db.js';
import { loadProject, openEditors } from '../studioProjects.js';
import { backTo } from '@framity/shared/studio/checkpoint';
import { clipEnd, clipsOnTrack, projectDuration } from '@framity/shared/studio/model';
import { activeGuide, guideById, guideFits, outsideSides, safeRect } from '@framity/shared/studio/guides';
import { FILLER_WORDS, cutOut, findWords, hasAnyCaptions, timelineSegments } from '@framity/shared/studio/transcript';
import { soloHides, soloTest } from '@framity/shared/studio/visibility';
import { edit } from './edit.js';
import { ask } from './editorLink.js';
import { MAX_SECONDS, about, findPreview, startPreview } from './previews.js';
import { PREVIEW_URI } from './previewApp.js';
import { BASE, P, clipOf, num, obj, projectId, round, str } from './helpers.js';
import { collisions, overlays } from './safeArea.js';

const MAX_LINES = 300;
const MAX_FRAMES = 12;
const MAX_CODE = 60_000;

const PART = { from: { type: 'number', description: 'Timeline seconds. Default: the start' }, to: { type: 'number', description: 'Default: the end' } };
const part = (doc, a) => {
  const end = projectDuration(doc);
  const from = a.from !== undefined ? num(a.from, 'from', { min: 0 }) : 0;
  const to = a.to !== undefined ? Math.min(num(a.to, 'to', { min: from }), end) : end;
  return { from, to };
};
const needWords = (doc) => {
  if (!hasAnyCaptions(doc.captions)) {
    throw new HttpError(409, 'Nothing is transcribed in this project yet, so the words are not known. Ask the user to open Captions in the editor and press Auto captions, then try again. (Pauses can be cut without it: remove_silence.)');
  }
};
const span = (r) => ({ start: round(r.start), end: round(r.end) });

function lockedNote(doc) {
  const n = doc.clips.filter((c) => c.locked).length;
  return n ? { note: `${n} locked clip${n === 1 ? '' : 's'} cannot be cut and may not line up any more: check with the user` } : {};
}

// ---- what can be wrong with a timeline, read from the document ---

const UNSEEN = new Set(['audio', 'null', 'camera', 'light', 'adjustment', 'overlay', 'placeholder']);

/** Stretches of [from, to] no picture covers. */
function emptyParts(doc, from, to) {
  const hidden = new Set(doc.tracks.filter((t) => t.hidden).map((t) => t.id));
  const soloed = soloTest(doc.tracks, doc.clips);
  const seen = doc.clips.filter((c) => !UNSEEN.has(c.kind) && !c.hidden && !hidden.has(c.trackId) && (!soloed || soloed(c))).sort((a, b) => a.start - b.start);
  const out = [];
  let at = from;
  for (const c of seen) {
    if (c.start > at + 0.05 && at < to) out.push({ start: at, end: Math.min(c.start, to) });
    at = Math.max(at, clipEnd(c));
  }
  if (to > at + 0.05) out.push({ start: at, end: to });
  return out;
}

export function problemsOf(doc, from, to) {
  const list = [];
  const kept = soloHides(doc.tracks, doc.clips);
  if (kept) list.push({ problem: 'solo_is_on', detail: `${kept} layer${kept === 1 ? ' is' : 's are'} not shown, in the export too, because others are soloed. Turn solo off with update_track / set_layer, unless the user wants it` });
  for (const g of emptyParts(doc, from, to)) list.push({ problem: 'empty_picture', ...span(g), detail: 'Nothing is on screen here: the viewer sees only the background' });
  for (const c of doc.clips) {
    const end = clipEnd(c);
    if (c.start >= to || end <= from) continue;
    const about = { clip_id: c.id, name: String(c.name || c.text?.content || c.kind).slice(0, 50), ...span({ start: c.start, end }) };
    if (c.kind !== 'audio' && c.duration < 0.15) list.push({ problem: 'tiny_clip', ...about, detail: 'So short it looks like a flicker: probably left over from a cut' });
    const letters = c.kind === 'text' ? [...String(c.text?.content || '').trim()].length : 0;
    const needs = Math.max(0.7, letters / 20);
    if (letters && c.duration < needs) list.push({ problem: 'text_too_short', ...about, detail: `On screen for ${round(c.duration)} s; reading it takes about ${round(needs)} s` });
  }
  const { items } = overlays(doc);
  if (guideFits(doc.settings)) {
    const guide = activeGuide(doc) || guideById('all');
    const rect = safeRect(guide);
    for (const i of items) {
      const sides = outsideSides(i.box, rect);
      if (sides.length) list.push({ problem: 'outside_safe_area', clip_id: i.id, name: String(i.name).slice(0, 50), detail: `Covered by the app's buttons (${guide.name}): ${sides.join(', ')}. Fix: move_into_safe_area` });
    }
  }
  return { list, overlapping: collisions(items) };
}

/** What the pictures and the sound add to the list. */
/** What would make it livelier. Never a mistake: a plain video can be meant that way. */
export function ideasFor(doc, from, to) {
  const out = [];
  const clips = doc.clips.filter((c) => !c.hidden && c.start < to && clipEnd(c) > from);
  const seen = clips.filter((c) => !UNSEEN.has(c.kind));
  const texts = clips.filter((c) => c.kind === 'text');
  const length = to - from;
  if (length > 5 && !clips.some((c) => c.kind === 'audio' || (c.kind === 'video' && !c.audio?.muted))) out.push({ idea: 'no_sound', detail: 'There is no sound at all. add_music covers the video in one call; add_sfx puts sounds on what happens; add_voiceover when a voice suits it' });
  else if (length > 10 && seen.length > 4 && !clips.some((c) => c.kind === 'audio' && c.duration < 4)) out.push({ idea: 'no_sound_effects', detail: 'Nothing makes a sound when it appears. A few effects on cuts and titles (add_sfx) make it feel finished' });
  // stretches in which nothing starts, ends or moves; footage moves by itself
  const moving = (c) => c.kind === 'video' || c.kind === 'compound' || c.kind === 'motion' || c.kenBurns || c.moves?.loop || c.expr || (c.text?.anim?.loop && c.text.anim.loop !== 'none') || (c.text?.advanced && c.text.animators?.length);
  const times = [from, to];
  for (const c of seen) {
    times.push(c.start, clipEnd(c));
    for (const frames of Object.values(c.keyframes || {})) for (const f of frames || []) times.push(c.start + f.t);
  }
  const marks = [...new Set(times.filter((t) => t >= from && t <= to))].sort((x, y) => x - y);
  const still = [];
  for (let i = 1; i < marks.length; i++) {
    const [a, b] = [marks[i - 1], marks[i]];
    if (b - a < 4) continue;
    const on = seen.filter((c) => c.start <= a + 0.01 && clipEnd(c) >= b - 0.01);
    if (on.length && !on.some(moving) && !on.some((c) => Object.values(c.keyframes || {}).some((k) => k?.some((f) => c.start + f.t <= a + 0.01) && k.some((f) => c.start + f.t >= b - 0.01)))) still.push({ start: round(a), end: round(b) });
  }
  if (still.length) out.push({ idea: 'standing_still', at: still.slice(0, 10), detail: 'Nothing moves here. A slow push-in (set_keyframes scale 1 to 1.06), a drifting background or a new element keeps the eye' });
  const same = (list, of, least) => list.length >= least && new Set(list.map(of)).size === 1;
  const entrance = (c) => (c.text.advanced && c.text.animators?.map((a) => a.name).join()) || c.text.anim?.in || 'none';
  if (same(texts, entrance, 4)) out.push({ idea: 'same_entrance', detail: `All ${texts.length} texts come in the same way (${entrance(texts[0]).slice(0, 60)}). Let the important ones differ: list_catalog text_animators` });
  const cuts = clips.map((c) => c.transitionIn?.type).filter(Boolean);
  if (same(cuts, (t) => t, 5)) out.push({ idea: 'same_transition', detail: `Every transition is "${cuts[0]}". Keep it for most cuts and mark the change of topic with another one` });
  const fonts = [...new Set(texts.map((c) => c.text.font))];
  if (fonts.length > 3) out.push({ idea: 'many_fonts', detail: `${fonts.length} fonts: ${fonts.slice(0, 8).join(', ')}. Two that go together look more like one video` });
  if (same(texts.filter((c) => !c.keyframes?.x?.length && !c.keyframes?.y?.length), (c) => `${c.transform.x},${c.transform.y}`, 5)) out.push({ idea: 'same_place', detail: 'Every text stands in the same place. Move some to a side, make one fill the frame' });
  return out;
}

function problemsSeen({ frames, sound, missing, notShown, notDrawn }, list) {
  if (notDrawn.length) list.unshift({ problem: 'effects_not_drawn', names: notDrawn.slice(0, 20), detail: 'These effects need WebGPU, which the browser that made the pictures does not have, so the layers are shown without them. An export from a browser with WebGPU has them' });
  if (notShown.length) list.unshift({ problem: 'not_shown', names: notShown.slice(0, 20), detail: 'These videos could not be drawn here (often HEVC from an iPhone), so the pictures are incomplete and empty pictures may be wrong. The video itself is fine: for a full review the project has to be open in the user\'s editor' });
  for (const f of frames) {
    const known = list.some((p) => p.problem === 'empty_picture' && f.time >= p.start && f.time < p.end);
    if (f.one_flat_colour && !known) list.push({ problem: 'one_flat_colour', start: f.time, detail: 'The whole picture is one colour here' });
    for (const i of f.on_screen || []) if (i.cut_off_by_frame) list.push({ problem: 'cut_off_by_frame', clip_id: i.id, name: i.name || i.text, start: f.time, detail: 'Partly outside the picture' });
  }
  for (const m of missing) list.push({ problem: 'missing_file', ...m, detail: "This file is not on the user's device: ask them to reopen the project" });
  if (sound.peak_db > 0) list.push({ problem: 'sound_clips', start: sound.peak_at, detail: `Peaks at +${sound.peak_db} dB and will distort: lower the volumes by about ${Math.ceil(sound.peak_db + 1)} dB` });
  if (sound.loudness_lufs !== undefined && Math.abs(sound.loudness_lufs + 14) > 4) {
    list.push({ problem: sound.loudness_lufs < -14 ? 'sound_quiet' : 'sound_loud', detail: `${sound.loudness_lufs} LUFS; Instagram, YouTube and TikTok play at about -14` });
  }
  for (const s of sound.silent || []) list.push({ problem: 'silence', ...s, detail: 'No sound here' });
  // one line per clip and problem, not one per picture
  const once = new Map();
  for (const p of list) {
    const key = `${p.problem}:${p.clip_id || p.media_id || p.start}`;
    if (!once.has(key)) once.set(key, p);
  }
  return [...once.values()];
}

/** One moment per shot of the main track when they fit in one picture, else evenly spread. */
function moments(doc, from, to) {
  const last = 1 / (doc.settings?.fps || 30);
  const main = doc.tracks.find((t) => t.main);
  const shots = main ? clipsOnTrack(doc, main.id).map((c) => [Math.max(c.start, from), Math.min(clipEnd(c), to)]).filter(([a, b]) => b - a > 0.1) : [];
  if (shots.length >= 5 && shots.length <= MAX_FRAMES) return shots.map(([a, b]) => round((a + b) / 2));
  const n = Math.max(1, Math.min(MAX_FRAMES, Math.ceil((to - from) / 0.5)));
  const times = Array.from({ length: n }, (_, i) => (n === 1 ? from : from + ((to - last - from) * i) / (n - 1)));
  return [...new Set(times.map((t) => Math.max(0, round(t))))];
}

const PREVIEW_WAIT_MS = 20_000; // then the answer says it is still being made

const SCRIPT_HELP = `Change the project with JavaScript, for what would take very many calls: staggered or calculated animation, grids, text that follows the words said, patterns. It runs in a sandbox without internet, for up to 18 seconds. All of it is applied as one undo step or, if it fails, none. Use await; console.log and a returned value come back to you. Times are timeline seconds.
framity.comp() -> { width, height, fps, duration, time, layers: [{ id, index, name, kind, start, duration, parentId }] }
framity.layer(id) -> all its settings; framity.media() -> files; framity.words() -> [{ word, start, end }] from the captions
framity.addLayer(kind, props) -> id. kind: text, color, shape, null, adjustment, camera, light. props: name, start, duration, text: { content, font, weight, size, color, align… }, shape: { type, fill, stroke, w, h }, transform: { x, y, scale, rotation, opacity } (x, y: -0.5..0.5 from the centre), fill, blend, hidden
framity.addMedia(mediaId, { start, duration, source, transform }) -> id; framity.update(id, props); framity.split(time, ids?) -> new ids
framity.set(id, key, value, time?); framity.get(id, key, time?); framity.keyframe(id, key, time, value, ease?); framity.clearKeyframes(id, key). Keys: x, y, scale, rotation, opacity, shape.w, gfx.<effect id>.<param>… Eases: linear, easeIn, easeOut, easeInOut, backOut, hold, elasticOut, bounceOut or [x1, y1, x2, y2]
framity.expression(id, property, code | null); framity.addEffect(id, type, params) -> effect id; framity.effects(); framity.parent(id, parentId | null); framity.duplicate(id) -> id; framity.remove(id)
Example: const { layers } = await framity.comp(); for (const [i, l] of layers.filter((l) => l.kind === 'text').entries()) { await framity.keyframe(l.id, 'opacity', i * 0.2, 0); await framity.keyframe(l.id, 'opacity', i * 0.2 + 0.4, 1, 'easeOut'); }`;

/** asPicture: checks a picture an editor sent (tools.js). */
export const workTools = (asPicture) => [
  {
    name: 'get_transcript',
    title: 'Read what is said',
    description: 'What is said in the video and when, in timeline seconds and in the order it plays (get_captions has the caption file itself, in source seconds). words: true adds every word as [start, end, word], to cut exactly. Long videos come in parts: pass the returned next_from as from.',
    scope: 'read',
    inputSchema: obj({ ...P, ...PART, words: { type: 'boolean' } }, ['project_id']),
    annotations: { readOnlyHint: true },
    run: async (user, a) => {
      const { project, doc } = await loadProject(user.id, projectId(a));
      needWords(doc);
      const { from, to } = part(doc, a);
      const lines = timelineSegments(doc).filter((s) => s.end > from && s.start < to);
      const max = a.words ? MAX_LINES / 4 : MAX_LINES;
      return {
        version: project.version,
        lines: lines.slice(0, max).map((s) => ({ ...span(s), text: s.text, ...(a.words ? { words: (s.words || []).map((w) => [round(w.start), round(w.end), w.word]) } : {}) })),
        ...(lines.length > max ? { next_from: round(lines[max].start), lines_left: lines.length - max } : {}),
      };
    },
  },
  {
    name: 'cut_ranges',
    title: 'Cut parts out',
    description: 'Cut stretches of time out of the whole video (every track) and close the gaps: a mistake, a tangent, a slow part. Times are timeline seconds as they are now, all for the same version: give every range in one call, because the times after a cut move. Use get_transcript with words: true for exact edges.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, ranges: { type: 'array', minItems: 1, maxItems: 500, items: { type: 'object', properties: { start: { type: 'number' }, end: { type: 'number' } }, required: ['start', 'end'] } } }, ['project_id', 'ranges']),
    annotations: { destructiveHint: true },
    apply: (doc, a) => {
      if (!Array.isArray(a.ranges) || !a.ranges.length || a.ranges.length > 500) throw badRequest('ranges must list 1 to 500 parts, each { start, end }');
      const ranges = a.ranges.map((r, i) => {
        const start = num(r?.start, `ranges[${i}].start`, { min: 0 });
        return { start, end: num(r?.end, `ranges[${i}].end`, { min: start }) };
      });
      const removed = cutOut(doc, ranges);
      return { removed_seconds: round(removed), duration: round(projectDuration(doc)), ...lockedNote(doc) };
    },
  },
  {
    name: 'remove_words',
    title: 'Remove words from the video',
    description: `Cut words out of the picture and sound, wherever they are said. fillers: true takes out ${FILLER_WORDS.slice(0, 6).join(', ')}…; repeats: true takes out stutters ("I I think"); phrases takes out your own words or sentences, exactly as they are in the transcript. preview: true only lists what would go. Read the sentence around a word like "like" or "so" first: it may be needed.`,
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, fillers: { type: 'boolean' }, repeats: { type: 'boolean' }, phrases: { type: 'array', items: { type: 'string' }, maxItems: 200 }, ...PART, preview: { type: 'boolean' } }, ['project_id']),
    annotations: { destructiveHint: true },
    apply: (doc, a) => {
      needWords(doc);
      const phrases = (Array.isArray(a.phrases) ? a.phrases : []).slice(0, 200).map((p) => str(p, 'phrases', 500));
      if (!a.fillers && !a.repeats && !phrases.length) throw badRequest('Say what to remove: fillers, repeats or phrases');
      const found = findWords(doc, { phrases: [...(a.fillers ? FILLER_WORDS : []), ...phrases], repeats: !!a.repeats, ...part(doc, a) });
      const list = found.slice(0, 200).map((f) => ({ ...span(f), text: f.text }));
      if (a.preview || !found.length) return { found: found.length, words: list, unchanged: true };
      const removed = cutOut(doc, found);
      return { removed: found.length, words_were: list, removed_seconds: round(removed), duration: round(projectDuration(doc)), ...lockedNote(doc) };
    },
  },
  {
    name: 'remove_silence',
    title: 'Cut the pauses',
    description: 'Find the quiet pauses in the footage and cut them out of the whole video. Default: the clips on the main track. preview: true only lists them. min_pause: how long a pause must be (default 0.6 s); keep: how much of it stays on each side (default 0.12 s); threshold_db: what counts as quiet (default -38; nearer 0 cuts more).',
    scope: 'write',
    inputSchema: obj({ ...P, clip_ids: { type: 'array', items: { type: 'string' } }, min_pause: { type: 'number' }, keep: { type: 'number' }, threshold_db: { type: 'number' }, preview: { type: 'boolean' } }, ['project_id']),
    annotations: { destructiveHint: true },
    run: async (user, a) => {
      const id = projectId(a);
      const { project, doc } = await loadProject(user.id, id);
      const clips = Array.isArray(a.clip_ids) ? a.clip_ids.map((c) => clipOf(doc, c).id) : [];
      const min = a.min_pause === undefined ? 0.6 : num(a.min_pause, 'min_pause', { min: 0.2, max: 10 });
      const pad = a.keep === undefined ? Math.min(0.12, min / 4) : num(a.keep, 'keep', { min: 0, max: min / 2 });
      const db = a.threshold_db === undefined ? -38 : num(a.threshold_db, 'threshold_db', { min: -70, max: -10 });
      const heard = await ask(user.id, id, 'silences', { clips, min, pad, db, version: project.version }, 50_000);
      if (!heard.clips) throw badRequest('There is no footage on the main track. Pass clip_ids.');
      const ranges = (Array.isArray(heard.ranges) ? heard.ranges : []).map(([start, end]) => ({ start: num(start, 'start', { min: 0 }), end: num(end, 'end') }));
      const list = ranges.slice(0, 200).map(span);
      if (a.preview || !ranges.length) {
        return { project_id: id, found: ranges.length, seconds: round(ranges.reduce((n, r) => n + r.end - r.start, 0)), pauses: list, ...(ranges.length ? {} : { message: 'No pauses that long at this threshold' }) };
      }
      // the times are only right for the version that was listened to
      return edit(user, { project_id: id, base_version: project.version }, (d) => {
        const removed = cutOut(d, ranges);
        return { removed: ranges.length, removed_seconds: round(removed), duration: round(projectDuration(d)), pauses_were: list, ...lockedNote(d) };
      });
    },
  },
  {
    name: 'review_video',
    title: 'Review the whole video',
    description: "Check the video before you say it is done: a grid of pictures from start to end, the loudness, and a list of likely problems (empty picture, text too short to read or cut off, texts on top of each other, outside the app's safe area, flicker clips, silent stretches, sound that clips, missing files). Fix what is really wrong, then review again. Not everything listed is a mistake: an empty picture may be a planned pause.",
    scope: 'view',
    inputSchema: obj({ ...P, ...PART }, ['project_id']),
    annotations: { readOnlyHint: true },
    run: async (user, a) => {
      const id = projectId(a);
      const { project, doc } = await loadProject(user.id, id);
      const { from, to } = part(doc, a);
      if (to - from < 0.05) throw badRequest('The video is empty: there is nothing to review yet');
      const answer = await ask(user.id, id, 'review', { times: moments(doc, from, to), from, to, size: 1568, version: project.version }, 55_000);
      const { images, info } = asPicture(answer);
      const frames = info.frames || [];
      const sound = info.sound || {};
      const { list, overlapping } = problemsOf(doc, from, to);
      return {
        version: project.version,
        duration: round(projectDuration(doc)),
        ...(a.from !== undefined || a.to !== undefined ? { reviewed: { from: round(from), to: round(to) } } : {}),
        problems: problemsSeen({ frames, sound, missing: info.missing_files || [], notShown: info.not_shown || [], notDrawn: info.effects_not_drawn || [] }, list).slice(0, 80),
        ...(overlapping.length ? { texts_on_top_of_each_other: overlapping } : {}),
        ideas: ideasFor(doc, from, to),
        sound,
        captions: !hasAnyCaptions(doc.captions) ? 'none' : doc.captions.enabled === false ? 'made, but hidden' : 'on',
        canvas: info.canvas,
        // where everything is exactly: get_frame. Here only what helps to judge the pictures
        frames: frames.map((f) => ({ time: f.time, on_screen: (f.on_screen || []).map((i) => i.text || i.name || i.kind) })),
        $images: images,
      };
    },
  },
  {
    name: 'preview_video',
    title: 'Show a preview',
    description: `Make a small video of the project (or of from / to, at most ${MAX_SECONDS} s) for the user to play: some apps show it in the chat, for others give the user the preview_url. Use it when they want to see the result, and after a round of edits. It is marked as a preview and kept for a day; the finished file comes from Export in the editor. status "rendering" means it is still being made: the player in the chat shows it when it is done, otherwise look with get_preview. To look at the video yourself use get_frames or review_video.`,
    scope: 'view',
    inputSchema: obj({ ...P, ...PART }, ['project_id']),
    annotations: { readOnlyHint: true },
    meta: { ui: { resourceUri: PREVIEW_URI } },
    run: async (user, a) => {
      const id = projectId(a);
      const { project, doc } = await loadProject(user.id, id);
      const length = projectDuration(doc);
      const { from, to } = part(doc, a);
      if (to - from < 0.1) throw badRequest('The video is empty: there is nothing to play yet');
      const end = Math.min(to, from + MAX_SECONDS);
      const { preview, done } = startPreview(user.id, { projectId: id, name: project.name, version: project.version, from, to: end });
      let timer;
      await Promise.race([done, new Promise((r) => (timer = setTimeout(r, PREVIEW_WAIT_MS)))]).finally(() => clearTimeout(timer));
      if (preview.status === 'failed') throw new HttpError(422, `The preview could not be made: ${preview.error}`);
      return { ...about(preview), video_duration: round(length), ...(end < to ? { note: `Only the first ${MAX_SECONDS} s: call it again with from: ${round(end)} for the rest` } : {}) };
    },
  },
  {
    name: 'get_preview',
    title: 'Look for a preview',
    description: 'Whether a preview started with preview_video is ready, and its preview_url. Wait some seconds between calls.',
    scope: 'view',
    inputSchema: obj({ ...P, preview_id: { type: 'string' } }, ['project_id', 'preview_id']),
    annotations: { readOnlyHint: true },
    run: async (user, a) => about(findPreview(user.id, a.preview_id)),
  },
  {
    name: 'run_script',
    title: 'Run a script',
    description: SCRIPT_HELP,
    scope: 'write',
    inputSchema: obj({ ...P, code: { type: 'string', description: 'The body of an async function' }, label: { type: 'string', description: 'What it does, in a few words the user will see' } }, ['project_id', 'code']),
    annotations: { destructiveHint: true },
    run: async (user, a) => {
      const id = projectId(a);
      if (typeof a.code !== 'string' || !a.code.trim()) throw badRequest('code must be JavaScript');
      if (a.code.length > MAX_CODE) throw badRequest(`The script is over ${MAX_CODE} characters`);
      const { project } = await loadProject(user.id, id);
      await beforeAssistantEdit(project).catch((err) => console.warn('mcp: no checkpoint made', id, err.message));
      const r = await ask(user.id, id, 'script', { code: a.code, version: project.version }, 50_000);
      const log = (Array.isArray(r.logs) ? r.logs : []).map(String);
      if (r.failed) {
        const printed = log.length ? `\nIt had printed:\n${log.join('\n').slice(0, 3000)}` : '';
        throw new HttpError(422, `The script failed${r.line ? ` at line ${Number(r.line)}` : ''}: ${String(r.failed).slice(0, 600)}. Nothing was changed.${printed}`);
      }
      const ids = (v) => (Array.isArray(v) ? v.map(String) : undefined);
      return {
        project_id: id,
        returned: r.returned,
        log,
        ...(r.nothing_changed ? { nothing_changed: true } : { new_clip_ids: ids(r.added), changed_clip_ids: ids(r.changed), removed_clip_ids: ids(r.removed) }),
        version: Number(r.version) || undefined,
        live: openEditors(user.id, id) > 0,
        ...(r.unsaved ? { note: 'It is in the editor but not saved to the account yet. Call get_project before you edit again.' } : {}),
      };
    },
  },
  {
    name: 'save_checkpoint',
    title: 'Save a checkpoint',
    description: 'Save the project as it is now under a name, to go back to later: before a big change, or to keep a version the user likes ("Version A"). One is made by itself before your first edit. The user sees them in the History panel.',
    scope: 'write',
    inputSchema: obj({ ...P, name: { type: 'string' } }, ['project_id', 'name']),
    run: async (user, a) => {
      const { project } = await loadProject(user.id, projectId(a));
      return { project_id: project.clientId, checkpoint: await saveCheckpoint(project, str(a.name, 'name', 100), 'ai') };
    },
  },
  {
    name: 'list_checkpoints',
    title: 'List checkpoints',
    description: 'The saved states of a project, newest first. by: user, ai (you) or auto (made before an assistant began to edit).',
    scope: 'read',
    inputSchema: obj(P, ['project_id']),
    annotations: { readOnlyHint: true },
    run: async (user, a) => {
      const { project } = await loadProject(user.id, projectId(a));
      return { version: project.version, checkpoints: await listCheckpoints(user.id, project.clientId) };
    },
  },
  {
    name: 'restore_checkpoint',
    title: 'Go back to a checkpoint',
    description: 'Put the project back as it was at a checkpoint. This also takes back what the user did since, so ask them first unless they asked for it. The state before it is saved as a checkpoint too, and media added since stays in the media list.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, checkpoint_id: { type: 'string' } }, ['project_id', 'checkpoint_id']),
    annotations: { destructiveHint: true },
    run: async (user, a) => {
      const id = projectId(a);
      const { checkpoint, doc: then } = await readCheckpoint(user.id, id, str(a.checkpoint_id, 'checkpoint_id', 80));
      const { project } = await loadProject(user.id, id);
      const saved = await saveCheckpoint(project, `Before going back to "${checkpoint.name}"`, 'auto');
      const rows = await prisma.studioMedia.findMany({ where: { userId: user.id, mediaId: { in: then.media.map((m) => m.id) } }, select: { mediaId: true } });
      const have = new Set(rows.map((m) => m.mediaId));
      const gone = then.media.filter((m) => !have.has(m.id)).map((m) => m.name);
      return edit(user, a, (doc) => {
        const back = backTo(doc, then);
        for (const k of Object.keys(doc)) delete doc[k];
        Object.assign(doc, back);
        return { restored: checkpoint.name, saved_before: saved.id, duration: round(projectDuration(doc)), ...(gone.length ? { files_not_in_account: gone.slice(0, 20) } : {}) };
      });
    },
  },
];
