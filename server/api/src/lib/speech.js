// Text to voice with Cueito Sona (https://cueito.com/docs). Used by the Studio's Sound panel and by
// the MCP tools. The key stays here; what goes wrong at Cueito is logged, and users read plain words.
//
// A voice uses the plan's AI minutes (CHARS_PER_MINUTE), taken once the sound is there and only once:
// what was made is kept for a while per user, and asking for the same again is free.
import crypto from 'node:crypto';
import {
  DEFAULT_VOICE, EMOTION_IDS, MAX_VOICE_HINT, MAX_VOICE_SEED, MAX_VOICE_TEXT, STYLE_IDS, VOICE_IDS, VOICE_PITCH, VOICE_SPEED, VOICE_STRENGTH, spokenWords, voiceMinutes, voiceTags,
} from '@framity/shared/studio/voices';
import { level } from '@framity/shared/studio/loudnessMeter';
import { prisma } from '../db.js';
import { cueitoKey, cueitoUrl, defaultSpeechModel } from './cueito.js';
import { HttpError, badRequest } from './errors.js';
import { assertCanProcess, currentUsage } from './plans.js';

const MODEL = 'sona';
const PER_CALL = 2000; // characters Cueito takes at once
const WAIT_MS = 150_000; // the first voice after a quiet time has to wake their machine
const TRIES = 3;
const AT_ONCE = 2; // for the whole server
const KEEP_MS = 60 * 60_000;
const KEEP_BYTES = 96 * 1024 * 1024;
const HAS_WORDS = /[\p{L}\p{N}]/u;
const PAUSE = 0.25; // seconds between the pieces of a long text
const LATE = 'The voice took too long to wake up. Please try again in a minute.';
const AWAY = 'Text to voice is not available right now. Please try again later.';

export const hasVoice = () => !!cueitoKey();

// ---- WAV ---

/** The samples of a 16-bit PCM WAV file, mixed to one channel: { rate, samples: Float32Array }. */
export function readWav(buf) {
  if (buf.length < 44 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') throw new Error('not a WAV file');
  let rate = 0, channels = 0;
  for (let at = 12; at + 8 <= buf.length;) {
    const id = buf.toString('latin1', at, at + 4), size = buf.readUInt32LE(at + 4), body = at + 8;
    if (id === 'fmt ') {
      channels = buf.readUInt16LE(body + 2);
      rate = buf.readUInt32LE(body + 4);
      if (buf.readUInt16LE(body + 14) !== 16) throw new Error('not 16-bit sound');
    } else if (id === 'data') {
      if (!rate || !channels) break;
      const end = Math.min(buf.length, body + size); // a streamed file has a made-up size
      const frames = Math.floor((end - body) / (2 * channels));
      const samples = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        let sum = 0;
        for (let c = 0; c < channels; c++) sum += buf.readInt16LE(body + (i * channels + c) * 2);
        samples[i] = sum / channels / 32768;
      }
      return { rate, samples };
    }
    at = body + size + (size % 2);
  }
  throw new Error('a WAV file without sound');
}

export function writeWav({ rate, samples }) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return buf;
}

/** Without the silence around the speech, so a line starts when it should. */
function trim({ rate, samples }) {
  const loud = (i) => Math.abs(samples[i]) > 0.004;
  let a = 0, b = samples.length - 1;
  while (a < b && !loud(a)) a++;
  while (b > a && !loud(b)) b--;
  return { rate, samples: samples.slice(Math.max(0, a - Math.round(rate * 0.04)), Math.min(samples.length, b + Math.round(rate * 0.15))) };
}

function join(parts) {
  const { rate } = parts[0];
  if (parts.some((p) => p.rate !== rate)) throw new Error('the pieces have different sample rates');
  const gap = Math.round(rate * PAUSE);
  const out = new Float32Array(parts.reduce((sum, p) => sum + p.samples.length + gap, -gap));
  let at = 0;
  for (const p of parts) {
    out.set(p.samples, at);
    at += p.samples.length + gap;
  }
  return { rate, samples: out };
}

/** Long text in pieces Cueito takes, cut at sentence ends, else between words. */
export function splitText(text, max = PER_CALL) {
  const out = [];
  let rest = text.trim();
  while (rest.length > max) {
    const head = rest.slice(0, max);
    let cut = 0;
    for (const m of head.matchAll(/[.!?।॥…]+["'”’)]*\s|\n+/g)) cut = m.index + m[0].length;
    if (cut < max * 0.3) cut = head.lastIndexOf(' ') + 1;
    if (cut < 1) cut = /[\uD800-\uDBFF]$/.test(head) ? max - 1 : max; // never inside an emoji
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * The pieces of a long text, each starting with the [emotion] and [style] in force where it was cut:
 * Cueito hears every piece on its own.
 */
export function voicePieces(text, max = PER_CALL) {
  if (!voiceTags(text).length) return splitText(text, max);
  let emotion = '', style = '';
  return splitText(text, max - 40).flatMap((piece) => { // room for the two words
    const before = [emotion, style].filter(Boolean).map((x) => `[${x}] `).join('');
    for (const tag of voiceTags(piece)) {
      if (EMOTION_IDS.includes(tag)) emotion = tag;
      else style = tag;
    }
    return HAS_WORDS.test(spokenWords(piece)) ? [before + piece] : [];
  });
}

// ---- Cueito ---

/** A queue: turn(work) runs the work when fewer than `atOnce` others are running. */
export function inTurns(atOnce) {
  let busy = 0;
  const queue = [];
  return async (work) => {
    if (busy >= atOnce) await new Promise((go) => queue.push(go));
    else busy++;
    try {
      return await work();
    } finally {
      const next = queue.shift();
      if (next) next(); // it takes over this place
      else busy--;
    }
  };
}
const turn = inTurns(AT_ONCE);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pauseUnit = 1000; // checks make it short
export const setPauseUnit = (ms) => (pauseUnit = ms);

const awayUntil = new Map(); // path -> time
const WORDS = { late: LATE, away: AWAY, refused: 'This text could not be read out. Try other words, or a shorter text.' };

/** POST to Cueito; resolves to the body as a Buffer. words: what users read when it fails. */
export async function askCueito(path, init, { wait = WAIT_MS, words = WORDS } = {}) {
  for (let i = 1; ; i++) {
    // the one before it waited for nothing: those behind it in the queue don't wait as long again
    if (Date.now() < (awayUntil.get(path) || 0)) throw new HttpError(504, words.late);
    let res;
    try {
      res = await fetch(`${cueitoUrl()}${path}`, { ...init(), method: 'POST', signal: AbortSignal.timeout(wait) });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      // no answer in time may still have been made (and paid), so it is not sent twice
      console.error('speech: Cueito', path, err.name, err.message);
      if (err.name !== 'TimeoutError') throw new HttpError(503, words.away);
      awayUntil.set(path, Date.now() + 5000);
      throw new HttpError(504, words.late);
    }
    const why = (await res.text().catch(() => '')).slice(0, 300);
    if (![429, 500, 503, 504].includes(res.status) || i >= TRIES) {
      console.error(`speech: Cueito ${path} answered ${res.status}: ${why}`);
      if (res.status === 400 || res.status === 413) throw new HttpError(422, words.refused);
      throw new HttpError(503, words.away);
    }
    const after = Number(res.headers.get('retry-after'));
    await sleep((after > 0 ? Math.min(after, 30) : 2 ** i) * pauseUnit);
  }
}

async function make({ text, voice, instructions, ...how }, onWait) {
  const parts = await Promise.all(voicePieces(text).map((input) => turn(async () => {
    onWait?.();
    const wav = await askCueito('/audio/speech', () => ({
      headers: { Authorization: `Bearer ${cueitoKey()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, input, voice, response_format: 'wav', ...(instructions ? { instructions } : {}), ...how }), // how: speed, pitch, emotion, style, strength, seed, when set
    }));
    try {
      return trim(readWav(wav));
    } catch (err) {
      console.error('speech: Cueito sent something else than sound:', err.message);
      throw new HttpError(503, AWAY);
    }
  })));
  const sound = join(parts);
  try {
    level([sound.samples], sound.rate, 'voice');
  } catch {
    throw new HttpError(422, 'This text gave no sound. Write words that can be read out.');
  }
  return { file: writeWav(sound), seconds: sound.samples.length / sound.rate };
}

// ---- what was made ---

const kept = new Map(); // "user:hash" -> { id, userId, at, minutes, paid, making | file, seconds }

function tidy() {
  let bytes = 0;
  for (const [k, e] of [...kept].reverse()) { // newest first
    if (!e.file) continue;
    bytes += e.file.length;
    if (bytes > KEEP_BYTES || Date.now() - e.at > KEEP_MS) kept.delete(k);
  }
}
setInterval(tidy, 5 * 60_000).unref();

/** A speed or pitch: undefined when it is the voice's own, so such a line stays as it was before there was a choice. */
function dial(value, name, { min, max, rest }) {
  if (value === undefined || value === null || value === '') return undefined;
  const n = typeof value === 'number' ? Math.round(value * 100) / 100 : NaN;
  if (!(n >= min && n <= max)) throw badRequest(`The ${name} of a voice goes from ${min} to ${max} (${rest} = normal)`);
  return n === rest ? undefined : n;
}

/** An emotion or style: undefined when there is none. */
function direction(value, name, ids) {
  if (value === undefined || value === null || value === '' || value === 'none') return undefined;
  const id = String(value).trim().toLowerCase();
  if (!ids.includes(id)) throw badRequest(`There is no ${name} "${String(value).slice(0, 40)}". Use one of: ${ids.join(', ')}`);
  return id;
}

/** The text, voice and way of speaking of a line, checked. What is not set is left out. */
export function cleanLine({ text, voice, instructions, speed, pitch, emotion, style, strength, seed }, what = 'text') {
  if (typeof text !== 'string' || !HAS_WORDS.test(spokenWords(text))) throw badRequest(`${what}: write the words to say`);
  const words = text.replace(/\r/g, '').trim();
  if (words.length > MAX_VOICE_TEXT) throw badRequest(`${what} is ${words.length} characters, at most ${MAX_VOICE_TEXT}. Split it into several lines`);
  const who = voice ? String(voice).trim().toLowerCase() : DEFAULT_VOICE;
  if (!VOICE_IDS.includes(who)) throw badRequest(`There is no voice "${String(voice).slice(0, 40)}". Use one of: ${VOICE_IDS.join(', ')}`);
  const how = instructions ? String(instructions).trim() : '';
  if (how.length > MAX_VOICE_HINT) throw badRequest(`The way to say it is over ${MAX_VOICE_HINT} characters`);
  const pace = dial(speed, 'speed', VOICE_SPEED), tone = dial(pitch, 'pitch', VOICE_PITCH);
  const feeling = direction(emotion, 'emotion', EMOTION_IDS), kind = direction(style, 'style', STYLE_IDS);
  const force = dial(strength, 'strength', VOICE_STRENGTH);
  const take = seed === undefined || seed === null || seed === '' ? undefined : seed;
  if (take !== undefined && !(Number.isInteger(take) && take >= 0 && take <= MAX_VOICE_SEED)) throw badRequest(`The seed of a voice is a whole number from 0 to ${MAX_VOICE_SEED}`);
  const directed = how || feeling || kind || voiceTags(words).length; // else there is nothing to follow
  const set = { speed: pace, pitch: tone, emotion: feeling, style: kind, strength: directed ? force : undefined, seed: take };
  return { text: words, voice: who, instructions: how, ...Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined)) };
}

const keyOf = (userId, l) => `${userId}:${crypto.createHash('sha256').update(JSON.stringify([l.text, l.voice, l.instructions, l.speed, l.pitch, l.emotion, l.style, l.strength, l.seed])).digest('hex')}`;
const planned = new Map(); // userId -> minutes of voices being made now

/**
 * Say every line. lines: from cleanLine(). Resolves to { sounds: [{ id, file, seconds }], minutes }:
 * minutes is what this call took from the user's AI minutes. If one line fails, nothing is taken.
 * included: the voice is part of something else that is paid for (an AI video), so it takes none.
 */
export async function speak(user, lines, { projectId = null, title = null, report, included = false } = {}) {
  if (!hasVoice()) {
    console.error('speech: CUEITO_API_KEY is not set in server/.env');
    throw new HttpError(503, AWAY);
  }
  tidy();
  const { role } = (await prisma.user.findUnique({ where: { id: user.id }, select: { role: true } })) || {};
  const keys = lines.map((l) => keyOf(user.id, l));
  const fresh = new Map(lines.map((l, i) => [keys[i], l]).filter(([k]) => !kept.get(k)?.paid));
  const need = [...fresh.values()].reduce((sum, l) => sum + voiceMinutes(l.text), 0);
  if (need > 0 && role !== 'admin' && !included) {
    const { remaining } = await assertCanProcess(user.id);
    const left = remaining - (planned.get(user.id) || 0);
    if (need > left + 1e-9) throw new HttpError(402, `This voice needs ${need.toFixed(2)} AI minutes and you have ${Math.max(0, left).toFixed(2)} left. Use a shorter text, or get more minutes on the Billing page.`, { code: 'MINUTES' });
  }
  planned.set(user.id, (planned.get(user.id) || 0) + need);
  try {
    let done = 0;
    const entries = await Promise.all(lines.map(async (l, i) => {
      let e = kept.get(keys[i]);
      if (!e) {
        e = { id: crypto.randomUUID(), userId: user.id, at: Date.now(), minutes: voiceMinutes(l.text), paid: false };
        kept.set(keys[i], e);
        e.making = make(l, () => report?.(done / lines.length, lines.length > 1 ? `Recording the voice, ${done} of ${lines.length} ready` : 'Waking up the voice')).then(
          (r) => Object.assign(e, r, { making: null, at: Date.now() }),
          (err) => { kept.delete(keys[i]); throw err; },
        );
      }
      if (e.making) await e.making;
      e.at = Date.now();
      done++;
      report?.(done / lines.length, `${done} of ${lines.length} ready`);
      return e;
    }));
    const bill = [...new Set(entries)].filter((e) => !e.paid);
    const minutes = bill.reduce((sum, e) => sum + e.minutes, 0);
    bill.forEach((e) => (e.paid = true)); // first, so two calls at once can't both pay
    try {
      if (!included) await charge(user.id, minutes, { projectId, title, kind: 'voice' });
    } catch (err) {
      bill.forEach((e) => (e.paid = false));
      throw err;
    }
    return { sounds: entries.map(({ id, file, seconds }) => ({ id, file, seconds })), minutes: included ? 0 : Math.round(minutes * 100) / 100 };
  } finally {
    const rest = (planned.get(user.id) || 0) - need;
    if (rest > 1e-9) planned.set(user.id, rest);
    else planned.delete(user.id);
  }
}

/** The file of a voice made a moment ago, by its id. */
export const spokenFile = (userId, id) => [...kept.values()].find((e) => e.id === id && e.userId === userId && e.paid)?.file || null;

/**
 * Take AI minutes: the plan's own first, then bought packs, with a line on the Usage page.
 * The same rule as add_usage_minutes() in the worker (framity_worker/db.py).
 */
export async function charge(userId, minutes, { projectId = null, title = null, kind = 'voice' } = {}) {
  if (!(minutes > 0)) return;
  const usage = await currentUsage(userId); // also starts a new month
  const { role } = (await prisma.user.findUnique({ where: { id: userId }, select: { role: true } })) || {};
  const own = Math.max(usage.limit - usage.topup - usage.used, 0);
  const fromPack = role === 'admin' ? 0 : Math.min(Math.max(minutes - own, 0), usage.topup);
  await prisma.user.update({
    where: { id: userId },
    data: { monthlyUsageMinutes: { increment: minutes - fromPack }, ...(fromPack > 0 ? { topupMinutes: { decrement: fromPack } } : {}) },
  });
  await prisma.usageEvent.create({ data: { userId, projectId, projectTitle: title, kind, minutes } }).catch((err) => console.warn('usage event not saved:', err.message));
}

/**
 * When each word of a voice is said: [{ text, start, end }], in seconds of the sound. Cueito listens to
 * it, which uses minutes of its own (the length of the sound). Empty when that fails: the voice is fine.
 */
export async function wordTimes(user, { file, seconds }, info = {}) {
  try {
    await assertCanProcess(user.id);
    const body = await turn(() => askCueito('/audio/transcriptions', () => {
      const form = new FormData();
      form.append('file', new Blob([file], { type: 'audio/wav' }), 'voice.wav');
      form.append('model', defaultSpeechModel());
      form.append('response_format', 'verbose_json');
      form.append('timestamp_granularities[]', 'word');
      return { headers: { Authorization: `Bearer ${cueitoKey()}` }, body: form };
    }));
    const r = JSON.parse(body.toString('utf8'));
    const words = r.words?.length ? r.words : (r.segments || []).flatMap((s) => s.words || []);
    await charge(user.id, seconds / 60, { ...info, kind: 'transcription' });
    return words.map((w) => ({ text: String(w.word ?? w.text ?? '').trim(), start: Math.round(w.start * 1000) / 1000, end: Math.round(w.end * 1000) / 1000 })).filter((w) => w.text && Number.isFinite(w.start) && Number.isFinite(w.end));
  } catch (err) {
    console.error('speech: no word times', err.message);
    return [];
  }
}
