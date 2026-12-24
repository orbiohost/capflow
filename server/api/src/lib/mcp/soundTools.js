// Sound for AI assistants: ready-made effects, music, and sound calculated by code.
// A browser makes the sound (the user's editor, or the hidden one on the server), sends it here
// (sounds.js), and it becomes media of the project, placed in the same edit: one undo per call.
import { MUSIC, MUSIC_ABOUT, SOUND_CATEGORIES, SOUND_EFFECTS } from '@framity/shared/studio/catalog';
import { KIT_EXAMPLE, KIT_HELP, MAX_CODE_SOUND, MAX_SOUND_CODE } from '@framity/shared/studio/soundKit';
import { projectDuration, uid } from '@framity/shared/studio/model';
import * as ops from '@framity/shared/studio/ops';
import { HttpError, badRequest } from '../errors.js';
import { hit } from '../rate-limit.js';
import { loadProject } from '../studioProjects.js';
import { ask } from './editorLink.js';
import { P, num, obj, oneOf, projectId, round, str } from './helpers.js';
import { storeMany, withRoom } from './mediaTools.js';
import { startWork } from './serverWork.js';
import { expectSounds } from './sounds.js';

const PER_HOUR = 60;
const MAKE_MS = 4 * 60_000;
const MAX_SECONDS = 180;
export const LATEST = 6 * 3600;
const SFX_IDS = SOUND_EFFECTS.map((s) => s.id), MUSIC_IDS = MUSIC.map(([id]) => id);
const SFX_BY_KIND = SOUND_CATEGORIES.map(([cat, name]) => `${name}: ${SOUND_EFFECTS.filter((s) => s.cat === cat).map((s) => s.id).join(', ')}`).join('. ');
const ROLES = ['sfx', 'music', 'ambience'];

/** Put a sound on an audio track that is free at that time. `prefer`: the track of the sound before it. */
export function placeSound(doc, media, { start, role, duck, volume, fade_in: fadeIn, fade_out: fadeOut }, prefer) {
  const clip = ops.clipFromMedia(media);
  if (start < 0) { // its loudest moment is asked for before it can be reached: it begins inside the sound
    clip.in = Math.min(-start, clip.duration - 0.05);
    clip.duration -= clip.in;
  }
  clip.audio = {
    ...clip.audio, role, ...(duck ? { duck: true } : {}), ...(volume !== undefined ? { volume } : {}),
    ...(fadeIn !== undefined ? { fadeIn: Math.min(fadeIn, clip.duration) } : {}), ...(fadeOut !== undefined ? { fadeOut: Math.min(fadeOut, clip.duration) } : {}),
  };
  ops.placeClip(doc, clip, { trackId: prefer, start: Math.max(0, start) });
  return clip;
}

/** What the assistant hears of work that may go on after the call. */
export const answerFor = (work, projectId) => (work.running
  ? { ...work, project_id: projectId, note: 'It is still being made and is added by itself when it is ready. Do something else meanwhile, then call check_work with this work_id.' }
  : work);

/** Make every sound of `list` ({ name, made }) in an editor, then `place(doc, media[], peaks[])`. */
async function make(user, id, list, place) {
  if (!hit(`mcp-sounds:${user.id}`, PER_HOUR, 3600_000)) throw new HttpError(429, `At most ${PER_HOUR} sound calls an hour. Put several sounds in one call, or try again later.`);
  const work = await startWork(user.id, id, (report) => withRoom(user.id, async (folder) => {
    report(0.1, 'Making the sound');
    const wait = expectSounds(user.id, id, list.length, folder);
    try {
      const r = await ask(user.id, id, 'sound', { sounds: list.map((s, i) => ({ id: wait.ids[i], made: s.made })) }, MAKE_MS);
      report(0.7, 'Saving it');
      const peaks = wait.ids.map((sid) => Math.max(0, Number(r.sounds?.find((s) => s.id === sid)?.peak_at) || 0));
      const files = list.map((s, i) => ({ mediaId: uid('m_'), file: wait.file(wait.ids[i]), name: s.name, extra: { made: s.made, name: s.name } }));
      return (await storeMany(user, { id, files, place: (doc, media) => place(doc, media, peaks) })).out;
    } finally {
      wait.end();
    }
  }));
  return answerFor(work, id);
}

const VOLUME = { type: 'number', minimum: 0, maximum: 4, description: '1 = the right level for its kind (default)' };
export const volumeOf = (a) => (a.volume === undefined ? undefined : num(a.volume, 'volume', { min: 0, max: 4 }));

export const SOUND_TOOLS = [
  {
    name: 'add_sfx',
    title: 'Add sound effects',
    description: `Sound effects at exact times, for cuts, transitions, titles that land, icons that pop in, clicks and reveals. Send all of them in one call (one undo). align "peak" puts the loudest moment on the time, so a riser ends or a boom hits exactly on a cut. list_catalog kind "sound_effects" says what each suits. ${SFX_BY_KIND}. For a sound that is not in the list use generate_sound; for a file from the internet add_media.`,
    scope: 'write',
    inputSchema: obj({
      ...P,
      sounds: { type: 'array', minItems: 1, maxItems: 40, items: { type: 'object', properties: {
        sound: { type: 'string', enum: SFX_IDS }, time: { type: 'number', minimum: 0, description: 'Timeline seconds' },
        align: { type: 'string', enum: ['start', 'peak'], description: 'What is on that time: the start of the sound (default) or its loudest moment' }, volume: VOLUME,
      }, required: ['sound', 'time'], additionalProperties: false } },
    }, ['project_id', 'sounds']),
    run: async (user, a) => {
      const id = projectId(a);
      if (!Array.isArray(a.sounds) || !a.sounds.length) throw badRequest('sounds must list at least one: [{ "sound": "whoosh", "time": 2 }]');
      if (a.sounds.length > 40) throw badRequest('At most 40 sounds per call');
      const wanted = a.sounds.map((s, i) => ({
        sound: oneOf(s?.sound, SFX_IDS, `sounds[${i}].sound`), time: num(s.time, `sounds[${i}].time`, { min: 0, max: LATEST }),
        align: s.align === undefined ? 'start' : oneOf(s.align, ['start', 'peak'], `sounds[${i}].align`), volume: volumeOf(s),
      }));
      await loadProject(user.id, id); // it exists, before anything is made
      const kinds = [...new Set(wanted.map((s) => s.sound))]; // the same sound twice is made and stored once
      const list = kinds.map((sound) => ({ name: SOUND_EFFECTS.find((s) => s.id === sound).name, made: { tool: 'sfx', sound } }));
      return make(user, id, list, (doc, media, peaks) => {
        let prefer;
        const sounds = wanted.map((s) => {
          const k = kinds.indexOf(s.sound);
          const clip = placeSound(doc, media[k], { start: s.align === 'peak' ? s.time - peaks[k] : s.time, role: 'sfx', volume: s.volume }, prefer);
          prefer ??= clip.trackId;
          return { clip_id: clip.id, sound: s.sound, start: round(clip.start), end: round(clip.start + clip.duration), peak_at: round(clip.start + Math.max(0, peaks[k] - clip.in)) };
        });
        return { sounds, new_clip_ids: sounds.map((s) => s.clip_id) };
      });
    },
  },
  {
    name: 'add_music',
    title: 'Add background music',
    description: `Background music in a style, speed and length, with a proper ending: ${MUSIC.map(([k, , bpm]) => `${k} (${MUSIC_ABOUT[k].split(':')[0]}, ${bpm} bpm)`).join(', ')}. By default it covers the whole video, gets quieter by itself under speech, and fades out. Gives back the time of every bar, to put cuts and titles on the beat. It is made by the app, so it is free to use. For a song the user names, or a real recording, use add_media.`,
    scope: 'write',
    inputSchema: obj({
      ...P, style: { type: 'string', enum: MUSIC_IDS }, bpm: { type: 'number', minimum: 60, maximum: 180, description: 'Speed. Default: the one of the style' },
      start: { type: 'number', minimum: 0, description: 'Default 0' }, duration: { type: 'number', minimum: 3, maximum: MAX_SECONDS, description: `Default: to the end of the video, at most ${MAX_SECONDS} s` },
      volume: VOLUME, fade_in: { type: 'number', minimum: 0, description: 'Seconds, default 0.5' }, fade_out: { type: 'number', minimum: 0, description: 'Seconds, default 2' },
    }, ['project_id', 'style']),
    run: async (user, a) => {
      const id = projectId(a);
      const style = oneOf(a.style, MUSIC_IDS, 'style');
      const [, name, own] = MUSIC.find(([k]) => k === style);
      const bpm = Math.round(a.bpm === undefined ? own : num(a.bpm, 'bpm', { min: 60, max: 180 }));
      const start = a.start === undefined ? 0 : num(a.start, 'start', { min: 0, max: LATEST });
      const asked = a.duration === undefined ? null : num(a.duration, 'duration', { min: 3, max: MAX_SECONDS });
      const { doc: now } = await loadProject(user.id, id);
      const left = projectDuration(now) - start;
      if (asked === null && left < 3) throw badRequest('There is nothing on the timeline to cover from there. Give duration (seconds)');
      const seconds = round(asked ?? Math.min(MAX_SECONDS, left));
      const place = {
        start, role: 'music', duck: true, volume: volumeOf(a),
        fade_in: a.fade_in === undefined ? 0.5 : num(a.fade_in, 'fade_in', { min: 0, max: seconds }), fade_out: a.fade_out === undefined ? 2 : num(a.fade_out, 'fade_out', { min: 0, max: seconds }),
      };
      const bar = 240 / bpm;
      return make(user, id, [{ name, made: { tool: 'music', style, bpm, seconds } }], (doc, [media]) => {
        const clip = placeSound(doc, media, place);
        return {
          clip_id: clip.id, start: round(clip.start), duration: round(clip.duration), bpm, seconds_per_beat: round(60 / bpm),
          bars_at: Array.from({ length: Math.min(100, Math.ceil(clip.duration / bar)) }, (_, i) => round(clip.start + i * bar)),
          ...(asked === null && left > MAX_SECONDS ? { note: `The video is longer: the music ends at ${round(clip.start + clip.duration)} s. Call it again with that start to go on` } : {}),
        };
      });
    },
  },
  {
    name: 'generate_sound',
    title: 'Make a sound with code',
    description: `Design your own sound effect, jingle, ambience or beat by calculating it with JavaScript, for anything add_sfx and add_music do not have: a logo sting, a sci-fi door, rain, a coin, a drum loop timed to the cuts. The code gets \`kit\` and runs without internet for up to 20 seconds. The level is set for you.
${KIT_HELP}
Example, 1.6 seconds:
${KIT_EXAMPLE}`,
    scope: 'write',
    inputSchema: obj({
      ...P, code: { type: 'string', description: 'The body of an async function that fills the sound through kit' }, duration: { type: 'number', minimum: 0.05, maximum: MAX_CODE_SOUND, description: 'Seconds' },
      name: { type: 'string', description: 'Shown in the media list, e.g. "Logo sting"' }, role: { type: 'string', enum: ROLES, description: 'Sets the level. Default sfx' },
      start: { type: 'number', minimum: 0, description: 'Timeline seconds. Leave it out to only add it to the media' }, seed: { type: 'integer', minimum: 1, description: 'The same code and seed give the same sound' }, volume: VOLUME,
    }, ['project_id', 'code', 'duration']),
    run: async (user, a) => {
      const id = projectId(a);
      if (typeof a.code !== 'string' || !a.code.trim()) throw badRequest('code must be JavaScript');
      if (a.code.length > MAX_SOUND_CODE) throw badRequest(`The code is over ${MAX_SOUND_CODE} characters`);
      const role = a.role === undefined ? 'sfx' : oneOf(a.role, ROLES, 'role');
      const made = { tool: 'code', code: a.code, duration: num(a.duration, 'duration', { min: 0.05, max: MAX_CODE_SOUND }), seed: a.seed === undefined ? 1 : Math.round(num(a.seed, 'seed', { min: 1, max: 4294967295 })), role };
      const start = a.start === undefined ? null : num(a.start, 'start', { min: 0, max: LATEST });
      const volume = volumeOf(a);
      await loadProject(user.id, id);
      return make(user, id, [{ name: a.name ? str(a.name, 'name', 120) : 'Sound from code', made }], (doc, [media], [peak]) => {
        if (start === null) return { media_id: media.id, duration: round(media.duration), peak_at_in_sound: round(peak), next: 'It is in the media. Put it on the timeline with add_media_clip.' };
        const clip = placeSound(doc, media, { start, role, volume, duck: role === 'music' });
        return { media_id: media.id, clip_id: clip.id, start: round(clip.start), duration: round(clip.duration), peak_at: round(clip.start + peak) };
      });
    },
  },
];

/** The part of list_catalog about sound. */
export const soundCatalog = {
  sound_effects: () => ({ sound_effects: SOUND_EFFECTS.map(({ id, cat, seconds, about }) => ({ id, category: SOUND_CATEGORIES.find(([c]) => c === cat)[1], seconds, about })), use: 'add_sfx' }),
  music_styles: () => ({ music_styles: MUSIC.map(([id, name, bpm]) => ({ id, name, bpm, about: MUSIC_ABOUT[id] })), use: 'add_music' }),
};
