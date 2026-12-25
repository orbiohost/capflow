// Text to voice for AI assistants (../speech.js). The server makes the voice, so the editor does not
// have to be open. It can take a minute or two, so it goes on in the background (check_work).
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_VOICE, EMOTION_IDS, MAX_VOICE_HINT, MAX_VOICE_SEED, MAX_VOICE_TEXT, STYLE_IDS, VOICES, VOICE_PITCH, VOICE_SPEED, VOICE_STRENGTH, spokenWords,
} from '@framity/shared/studio/voices';
import { captionCredits } from '@framity/shared';
import { clipEnd, uid } from '@framity/shared/studio/model';
import * as ops from '@framity/shared/studio/ops';
import { HttpError, badRequest } from '../errors.js';
import { hit } from '../rate-limit.js';
import { cleanLine, hasVoice, speak, wordTimes } from '../speech.js';
import { loadProject } from '../studioProjects.js';
import { P, clipOf, num, obj, projectId, round, str } from './helpers.js';
import { storeMany, withRoom } from './mediaTools.js';
import { startWork } from './serverWork.js';
import { LATEST, answerFor, placeSound, volumeOf } from './soundTools.js';

const PER_HOUR = 60;
const MAX_LINES = 30;
const MAX_TEXT = 20_000; // characters in one call
const GAP = 0.3;
const nameOf = (text) => `Voice: ${spokenWords(text).replace(/\s+/g, ' ').slice(0, 40)}`;
const HOW = { type: 'string', maxLength: MAX_VOICE_HINT, description: 'How to say it in plain words, for what emotion and style have no word for: "like telling a secret to a friend"' };
const VOICE = { type: 'string', enum: VOICES.map(([id]) => id), description: `Default ${DEFAULT_VOICE}. list_catalog kind "voices" says how each sounds` };
const SPEED = { type: 'number', minimum: VOICE_SPEED.min, maximum: VOICE_SPEED.max, description: 'How fast: 1 = normal, 1.15 = lively, 0.85 = slow. Exact, unlike a pace in instructions' };
const PITCH = { type: 'number', minimum: VOICE_PITCH.min, maximum: VOICE_PITCH.max, description: 'Semitones: 0 = the voice\'s own, below 0 deeper, above 0 higher' };
const EMOTION = { type: 'string', enum: ['none', ...EMOTION_IDS], description: 'The feeling. Inside a text, a word in square brackets changes it from there on: "[happy] It worked! [whisper] Don\'t tell anyone."' };
const STYLE = { type: 'string', enum: ['none', ...STYLE_IDS], description: 'What the recording is for. Goes together with emotion' };
const STRENGTH = { type: 'number', minimum: VOICE_STRENGTH.min, maximum: VOICE_STRENGTH.max, description: `How closely emotion, style and instructions are followed: 0 = subtle, 1 = strong. Default ${VOICE_STRENGTH.rest}` };
const SEED = { type: 'integer', minimum: 0, maximum: MAX_VOICE_SEED, description: 'Another number gives another take of the same line' };

/** Make the lines, save them, and place them: files on disk only while they are being saved. */
async function record(user, id, lines, { words, place }) {
  if (!hasVoice()) throw new HttpError(503, 'Text to voice is not available right now. Please try again later.');
  if (!hit(`mcp-voice:${user.id}`, PER_HOUR, 3600_000)) throw new HttpError(429, `At most ${PER_HOUR} voice calls an hour. Put several lines in one call, or try again later.`);
  const work = await startWork(user.id, id, (report) => withRoom(user.id, async (folder) => {
    report(0.05, 'Waking up the voice');
    const { project } = await loadProject(user.id, id);
    const info = { title: project.name };
    const { sounds, credits } = await speak(user, lines, { ...info, report: (p, step) => report(0.05 + p * 0.7, step) });
    const times = [];
    if (words) {
      report(0.8, 'Finding the time of every word');
      times.push(...await Promise.all(sounds.map((s) => wordTimes(user, s, info))));
    }
    report(0.9, 'Adding it to the project');
    const files = [];
    for (const [i, s] of sounds.entries()) {
      const file = path.join(folder, `voice-${i}.wav`);
      await writeFile(file, s.file);
      files.push({ mediaId: uid('m_'), file, name: nameOf(lines[i].text), extra: { made: { tool: 'voice', ...lines[i] }, name: nameOf(lines[i].text) } });
    }
    const { out } = await storeMany(user, { id, files, place: (doc, media) => place(doc, media, times) });
    // listening for the word times is charged by the length of the sound
    const heard = sounds.reduce((sum, s, i) => sum + (times[i]?.length ? captionCredits(s.seconds) : 0), 0);
    return { ...out, credits_used: credits + heard };
  }));
  return answerFor(work, id);
}

const CAN_CHANGE = ['text', 'voice', 'instructions', 'emotion', 'style', 'strength', 'speed', 'pitch', 'seed'];
const wordsAt = (clip, list) => (list?.length ? { words: list.map((w) => ({ text: w.text, start: round(clip.start + w.start), end: round(clip.start + w.end) })) } : { words_note: 'The word times could not be found. The voice itself is fine.' });

export const VOICE_TOOLS = [
  {
    name: 'add_voiceover',
    title: 'Add a voiceover (text to speech)',
    description: `Voiceover, narration, dialogue: turns text into natural speech in Hindi, Hinglish, English and about 30 languages, with ${VOICES.length} AI voices, and puts it on the timeline. Give the whole script as lines, one per sentence or scene, in one call; each comes back with its start and length, so scenes, titles and cuts can be timed to it (make the voice before the pictures). It uses the user's credits (5 for 1,000 characters), so use it when they asked for a voice or agreed to one. Write text in the script of its language, numbers and short forms as they are said. For music under it use add_music (it gets quieter by itself); to change a line later, update_voiceover; for captions, make_captions.`,
    scope: 'write',
    inputSchema: obj({
      ...P,
      lines: { type: 'array', minItems: 1, maxItems: MAX_LINES, items: { type: 'object', properties: {
        text: { type: 'string', description: `The words to say, up to ${MAX_VOICE_TEXT} characters` }, start: { type: 'number', minimum: 0, description: `Timeline seconds. Default: ${GAP} s after the line before it (the first: 0)` },
        voice: { ...VOICE, description: 'Another voice for this line, for a dialogue' },
        speed: { ...SPEED, description: 'Another speed for this line' }, pitch: { ...PITCH, description: 'Another pitch for this line' },
        emotion: { ...EMOTION, description: 'Another emotion for this line' }, style: { ...STYLE, description: 'Another style for this line' },
      }, required: ['text'], additionalProperties: false } },
      voice: VOICE, emotion: EMOTION, style: STYLE, strength: STRENGTH, instructions: HOW, speed: SPEED, pitch: PITCH, volume: { type: 'number', minimum: 0, maximum: 4, description: '1 = the right level for a voice (default)' },
      word_times: { type: 'boolean', description: 'Also give the time of every word, for text that appears with the speech. The words are spelled as they were heard: on screen, show your own words at these times. Uses credits for the length of the sound (10 a minute)' },
    }, ['project_id', 'lines']),
    run: async (user, a) => {
      const id = projectId(a);
      if (!Array.isArray(a.lines) || !a.lines.length) throw badRequest('lines must list at least one: [{ "text": "Hello" }]');
      if (a.lines.length > MAX_LINES) throw badRequest(`At most ${MAX_LINES} lines per call`);
      const lines = a.lines.map((l, i) => cleanLine({
        text: l?.text, voice: l?.voice || a.voice, instructions: a.instructions, speed: l?.speed ?? a.speed, pitch: l?.pitch ?? a.pitch,
        emotion: l?.emotion ?? a.emotion, style: l?.style ?? a.style, strength: a.strength,
      }, `lines[${i}].text`));
      if (lines.reduce((sum, l) => sum + l.text.length, 0) > MAX_TEXT) throw badRequest(`At most ${MAX_TEXT} characters per call. Send the rest in another call`);
      const starts = a.lines.map((l, i) => (l.start === undefined ? null : num(l.start, `lines[${i}].start`, { min: 0, max: LATEST })));
      const volume = volumeOf(a);
      await loadProject(user.id, id);
      return record(user, id, lines, {
        words: a.word_times === true,
        place: (doc, media, times) => {
          let at = 0, prefer;
          const clips = media.map((m, i) => {
            const clip = placeSound(doc, m, { start: starts[i] ?? at, role: 'voice', volume }, prefer);
            prefer ??= clip.trackId;
            at = clip.start + clip.duration + GAP;
            return clip;
          });
          const warnings = clips.flatMap((c, i) => clips.slice(i + 1).flatMap((d, k) => {
            const over = Math.min(clipEnd(c), clipEnd(d)) - Math.max(c.start, d.start);
            return over > 0.05 ? [`Lines ${i + 1} and ${i + k + 2} speak at the same time for ${round(over)} s`] : [];
          }));
          return {
            lines: clips.map((c, i) => ({ clip_id: c.id, start: round(c.start), end: round(clipEnd(c)), duration: round(c.duration), ...(a.word_times === true ? wordsAt(c, times[i]) : {}) })),
            ends_at: round(Math.max(...clips.map(clipEnd))),
            ...(warnings.length ? { warnings } : {}),
          };
        },
      });
    },
  },
  {
    name: 'update_voiceover',
    title: 'Change a voiceover',
    description: 'Says a voiceover line again with other words, another voice, emotion, style, speed or pitch, or as another take (seed). The clip stays: same place, volume, fades and effects; only its sound and length change. Give only what changes. Works on clips made with add_voiceover or in the Sound panel (not on recordings). Uses the user\'s credits like a new line.',
    scope: 'write',
    inputSchema: obj({ ...P, clip_id: { type: 'string' }, text: { type: 'string', description: 'The new words' }, voice: VOICE, instructions: { ...HOW, description: `${HOW.description}. "" for none` }, emotion: EMOTION, style: STYLE, strength: STRENGTH, speed: SPEED, pitch: PITCH, seed: SEED }, ['project_id', 'clip_id']),
    run: async (user, a) => {
      const id = projectId(a);
      const clipId = str(a.clip_id, 'clip_id', 80);
      const { doc: now } = await loadProject(user.id, id);
      const made = now.media.find((m) => m.id === clipOf(now, clipId).mediaId)?.made;
      if (made?.tool !== 'voice') throw badRequest('That clip was not made from text, so its words can\'t be changed. Use add_voiceover for a new one');
      if (CAN_CHANGE.every((k) => a[k] === undefined)) throw badRequest('Give the new text, voice, emotion, style, strength, speed, pitch, instructions or seed');
      const line = cleanLine(Object.fromEntries(CAN_CHANGE.map((k) => [k, a[k] ?? made[k]])));
      return record(user, id, [line], { place: (doc, [media]) => remake(doc, clipId, media) });
    },
  },
];

/** Put newly made sound in the place of a clip's old one, with everything done to the clip. */
export function remake(doc, clipId, media) {
  const clip = clipOf(doc, clipId);
  const before = clip.duration;
  const track = clip.trackId;
  if (!ops.remakeSound(doc, clipId, media)) throw badRequest('That clip can\'t play a sound');
  return {
    clip_id: clip.id, start: round(clip.start), duration: round(clip.duration), was: round(before),
    ...(clip.trackId === track ? {} : { note: 'It is longer now and would run into the next clip, so it moved to another track. Move the clips after it if they should not overlap.' }),
  };
}

export const voiceCatalog = () => ({
  voices: VOICES.map(([id, , about, sex]) => ({ id, about, voice: sex === 'w' ? 'female' : 'male' })),
  emotions: EMOTION_IDS,
  styles: STYLE_IDS,
  inside_the_text: '"[excited] It is here! [calm] Let me show you.": an emotion or style in square brackets changes the voice from there on',
  speed: 'speed 0.5 to 2 (1 = normal), pitch -6 to 6 semitones (0 = the voice\'s own)',
  note: 'Every voice speaks every language: Hindi, English, Hinglish, Bengali, Tamil, Telugu, Marathi and more.',
  use: 'add_voiceover',
});
