// Makes the AI videos: takes each one (AiEdit) through its steps, one after the other. Every step
// writes down what it made, so after a restart, or when this server stops half-way, the next one goes
// on from there and nothing is paid for twice.
//
//   prepare   the worker opens the files: small copies, words, beat, picture changes (ai_prepare.py)
//   look      Gemini looks at the small copies (facts.js), which are then deleted
//   plan      Gemini fills in the plan (plan.js); the user looks at it, unless they asked not to
//   voice     the AI voice, when the plan has one
//   cutout    product photos without their background, for the cards (cutouts.js)
//   build     the Studio project (build.js)
//   check     a look at the pictures, and one round of corrections (review.js)
//   sound     music and effects, made by an editor
//   preview   the small video on the page, and the cover
//
// The last three need an editor: the one on the server (mcp/hidden.js), else the page of the user
// opens one (result.needsEditor). Without either the video is finished without them, and
// finishVideo() makes up for it when the page is open.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { AI_LIMITS, styleOf } from '@framity/shared/studio/aiEditor';
import { projectDuration, uid } from '@framity/shared/studio/model';
import { DEFAULT_VOICE } from '@framity/shared/studio/voices';
import { prisma } from '../../db.js';
import { HttpError } from '../errors.js';
import { ask } from '../mcp/editorLink.js';
import { addFiles, mediaEntry } from '../mcp/mediaTools.js';
import { MAX_SECONDS, startPreview } from '../mcp/previews.js';
import { serverWork } from '../mcp/serverWork.js';
import { TOOLS_BY_NAME } from '../mcp/tools.js';
import { cutOutPhoto, hasCutout } from '../photoCutout.js';
import { deleteKeys, getObject, putFile, userKey } from '../s3.js';
import { GOOGLE_MODEL, getAiEditor } from '../settings.js';
import { deleteUnusedKeys } from '../storage.js';
import { charge, cleanLine, hasVoice, speak } from '../speech.js';
import { loadProject, openEditors, parseJson, saveProject } from '../studioProjects.js';
import { buildVideo } from './build.js';
import { photosToCut, trimCutout } from './cutouts.js';
import { lookAtFiles } from './facts.js';
import { videoPrices } from './credits.js';
import { fill, makePlan } from './plan.js';
import { fetchProduct } from './productLink.js';
import { AiBusy } from './gemini.js';
import { reviewVideo } from './review.js';
import { addVideo } from './spend.js';

const MAX_ACTIVE = 12; // most of the time they wait for others: Google, the voice, an editor
const BEAT_MS = 20_000;
const LOST_MS = 90_000; // no sign of life for so long: whoever worked on it is gone
const PREPARE_MS = 40 * 60_000;
const MAX_TRIES = 3;
const MAX_COST = 0.75; // dollars for one video, far above a normal one
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const active = new Map(); // id -> { userId, stop }

/** The steps' data of a row, read. */
export const readEdit = (row) => ({ ...row, input: parseJson(row.input, {}), prep: parseJson(row.prep), facts: parseJson(row.facts, {}), plan: parseJson(row.plan), result: parseJson(row.result, {}) });

const TEXTS = ['input', 'prep', 'prepFiles', 'facts', 'plan', 'result'];
export async function writeEdit(id, data) {
  const out = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, TEXTS.includes(k) && v !== null && typeof v !== 'string' ? JSON.stringify(v) : v]));
  return prisma.aiEdit.update({ where: { id }, data: out });
}

class Stopped extends Error {}

/** What an edit is made with: files, what is known of them, the wish. */
export function contextOf(edit) {
  const { input, facts } = edit;
  return { files: input.files || [], prep: edit.prep || [], seen: facts?.seen || {}, wish: input.wish || '', options: input.options, shop: input.shop, brand: input.brand, link: facts?.link || null, styles: input.styles || [] };
}

/** Start it, or go on with it. Does nothing when it is being worked on or others go first. */
export function wake() {
  clearTimeout(wake.timer);
  wake.timer = setTimeout(() => look().catch((err) => console.error('ai: could not look for work', err.message)), 50);
  wake.timer.unref?.();
}

async function look() {
  if (active.size >= MAX_ACTIVE) return;
  const lost = new Date(Date.now() - LOST_MS);
  const rows = await prisma.aiEdit.findMany({
    where: { status: 'working', OR: [{ claimedAt: null }, { claimedAt: { lt: lost } }] },
    orderBy: { createdAt: 'asc' }, take: 100, select: { id: true, userId: true, claimedAt: true, createdAt: true },
  });
  rows.sort((a, b) => a.createdAt - b.createdAt);
  for (const row of rows) {
    if (active.size >= MAX_ACTIVE) break;
    if (active.has(row.id) || [...active.values()].filter((a) => a.userId === row.userId).length >= AI_LIMITS.atOnce) continue;
    // only one server gets it
    const { count } = await prisma.aiEdit.updateMany({ where: { id: row.id, status: 'working', claimedAt: row.claimedAt }, data: { claimedAt: new Date(), tries: { increment: 1 } } });
    if (!count) continue;
    const me = { userId: row.userId, stopped: false };
    active.set(row.id, me);
    run(row.id, me).catch((err) => console.error('ai: runner', row.id, err)).finally(() => { active.delete(row.id); wake(); });
  }
}

export function startRunner() {
  setInterval(() => wake(), 15_000).unref();
  setInterval(() => tidy().catch((err) => console.warn('ai: clean-up', err.message)), 6 * 3600_000).unref();
  wake();
}

/** The user pressed Stop, or deleted it. */
export const stopEdit = (id) => { const a = active.get(id); if (a) a.stopped = true; };

async function run(id, me) {
  let edit = readEdit(await prisma.aiEdit.findUnique({ where: { id } }));
  const user = await prisma.user.findUnique({ where: { id: edit.userId } });
  const job = { id, cost: edit.cost || 0 };
  const alive = setInterval(() => prisma.aiEdit.update({ where: { id }, data: { claimedAt: new Date() } }).catch(() => {}), BEAT_MS);
  const s = {
    user, job, settings: await getAiEditor(),
    get edit() { return edit; },
    async save(data) {
      if (me.stopped) throw new Stopped();
      edit = readEdit(await writeEdit(id, { ...data, cost: job.cost }));
      if (edit.status === 'cancelled') throw new Stopped();
      if (job.cost > MAX_COST) throw new HttpError(422, 'This video became too much work for one go. Try it with fewer or shorter files.');
      return edit;
    },
    report: null, leave: null, noEditor: false, stopped: () => me.stopped,
  };
  let last = 0;
  s.report = (progress, note) => {
    if (Date.now() - last < 700 && progress < 1) return;
    last = Date.now();
    prisma.aiEdit.update({ where: { id }, data: { progress: Math.max(0, Math.min(1, progress)), ...(note ? { note } : {}) } }).catch(() => {});
  };
  try {
    if (!user) throw new Stopped();
    if (edit.tries > MAX_TRIES + 1) throw new Error('it stopped too many times');
    for (let step = edit.step || 'prepare'; step;) {
      await s.save({ step, progress: 0, note: null });
      step = await STEPS[step](s);
      if (step) await s.save({ step, tries: 1 }); // a step that is done counts as a fresh start
    }
  } catch (err) {
    if (err instanceof Stopped) return;
    const known = err instanceof HttpError && err.status !== 500;
    if (!known) console.error('ai: video failed', id, edit.step, err);
    const row = await prisma.aiEdit.updateMany({
      where: { id, status: 'working' },
      data: { status: 'failed', cost: job.cost, claimedAt: null, error: known ? err.message : 'Something went wrong on our side. Nothing was taken from your credits. Please try again.' },
    });
    if (row.count) await dropCopies(edit);
  } finally {
    clearInterval(alive);
    s.leave?.();
  }
}

const dropCopies = async (edit) => {
  const keys = (edit.prep || []).map((p) => p.small).filter(Boolean);
  if (keys.length) await deleteKeys(keys).catch((err) => console.warn('ai: small copies not deleted', err.message));
};

/** Who writes the plan. Videos from before there was a choice were made with Lune High. */
export const plannerOf = (settings, input) => (input.model === 'lite' ? { model: settings.liteModel, lite: true } : { model: GOOGLE_MODEL });

// ---- the steps: each returns the next one, or null at the end ---

const STEPS = {
  async prepare(s) {
    const { edit } = s;
    if (edit.input.link && !edit.facts.link) {
      s.report(0.02, 'Reading the product page');
      await takeLink(s);
    }
    const files = s.edit.input.files;
    if (!s.edit.prepStatus) {
      const rows = await prisma.studioMedia.findMany({ where: { userId: edit.userId, mediaId: { in: files.map((f) => f.id) } } });
      const keys = new Map(rows.map((r) => [r.mediaId, r.key]));
      const list = files.filter((f) => keys.has(f.id)).map((f) => ({ id: f.id, key: keys.get(f.id), kind: f.kind, role: f.role }));
      if (!list.length) { await s.save({ prep: [], prepStatus: 'done' }); return 'look'; }
      await s.save({ prepFiles: list, prepStatus: 'queued', prepDone: 0, prepTries: 0, prepAt: new Date() });
    }
    const began = Date.now();
    for (;;) {
      const row = await prisma.aiEdit.findUnique({ where: { id: edit.id } });
      if (row.prepStatus === 'done') break;
      if (row.prepStatus === 'failed') throw new HttpError(422, 'We could not open these files. Try again, or use other files.');
      if (Date.now() - began > PREPARE_MS) throw new HttpError(504, 'Opening the files took too long. Try again with smaller or shorter files.');
      await s.save({ progress: row.prepDone || 0, note: row.prepStatus === 'queued' ? 'Waiting for a free place' : 'Opening your files and listening to them' });
      await wait(1200);
    }
    const { prep } = await s.save({ progress: 1 });
    const footage = prep.reduce((sum, p) => sum + (p.kind === 'video' || p.kind === 'audio' ? p.duration || 0 : 0), 0);
    if (footage > AI_LIMITS.footageSeconds * 1.02) throw new HttpError(422, `These files are ${Math.ceil(footage / 60)} minutes long together. At most ${AI_LIMITS.footageSeconds / 60} minutes at a time.`);
    if (prep.length && prep.every((p) => p.error)) throw new HttpError(422, 'None of these files could be opened. Try MP4, MOV, JPG, PNG, MP3 or WAV.');
    return 'look';
  },

  async look(s) {
    const { edit } = s, { files } = edit.input;
    if (!edit.facts.seen) {
      const seen = await lookAtFiles(files, edit.prep, { job: s.job, report: s.report });
      await s.save({ facts: { ...edit.facts, seen }, prep: edit.prep });
    }
    await dropCopies(edit);
    return 'plan';
  },

  async plan(s) {
    const { edit } = s;
    if (!edit.plan) {
      s.report(0.1, 'Thinking about the best way to show this');
      const plan = await makePlan(contextOf(edit), { ...plannerOf(s.settings, edit.input), job: s.job, change: edit.input.change, previous: edit.input.previous });
      await s.save({ plan, title: plan.title, skills: s.job.skills || [] });
    }
    const { plan, input } = s.edit;
    const doubt = plan.questions.length || plan.facts.products.some((p) => p.check);
    if (!input.direct || doubt) {
      await s.save({ status: 'check', progress: 1, claimedAt: null, note: null });
      return null;
    }
    return 'voice';
  },

  async voice(s) {
    const { edit } = s, { plan } = edit;
    const own = edit.input.files.some((f) => f.role === 'voice');
    const said = own ? [] : plan.scenes.map((x) => ({ id: x.id, text: fill(x.say, plan.facts) })).filter((x) => /[\p{L}\p{N}]/u.test(x.text));
    if (!said.length || !hasVoice()) { await s.save({ facts: { ...edit.facts, voices: {} } }); return 'cutout'; }
    const [usual, how] = styleOf(plan.style).voice || [];
    const voice = edit.input.options.voice, who = ['auto', 'on'].includes(voice) ? usual || DEFAULT_VOICE : voice;
    const lines = said.map((x) => cleanLine({ text: x.text, voice: who, instructions: how }, 'The voice'));
    // lines that were made before and are still the same are used again
    const marks = lines.map((l) => crypto.createHash('sha256').update(JSON.stringify(l)).digest('hex').slice(0, 20));
    const have = edit.facts.said || {};
    const todo = lines.map((l, i) => ({ l, mark: marks[i] })).filter((x, i, all) => !have[x.mark] && all.findIndex((y) => y.mark === x.mark) === i);
    if (todo.length) {
      s.report(0.05, 'Waking up the voice');
      const { sounds } = await speak(s.user, todo.map((x) => x.l), { included: true, title: plan.title, report: (p, note) => s.report(0.05 + p * 0.85, note) });
      const folder = await mkdtemp(path.join(os.tmpdir(), 'framity-ai-'));
      try {
        const files = [];
        for (const [i, sound] of sounds.entries()) {
          const file = path.join(folder, `${i}.wav`), name = `Voice: ${todo[i].l.text.slice(0, 40)}`;
          await writeFile(file, sound.file);
          files.push({ mediaId: uid('m_'), file, name, extra: { made: { tool: 'voice', ...todo[i].l }, name } });
        }
        const { media } = await addFiles(edit.userId, { id: edit.projectId, files });
        todo.forEach((x, i) => (have[x.mark] = { media: media[i], seconds: sounds[i].seconds }));
      } finally {
        await rm(folder, { recursive: true, force: true }).catch(() => {});
      }
    }
    await s.save({ facts: { ...s.edit.facts, said: have, voices: Object.fromEntries(said.map((x, i) => [x.id, marks[i]])) } });
    return 'cutout';
  },

  // A cutout makes a card look better, but a video is fine without: whatever goes wrong here, the
  // card shows the photo as it is.
  async cutout(s) {
    const { edit } = s, { plan } = edit;
    if (!plan.cutout || !hasCutout()) return 'build';
    // a photo that was tried is not sent again: { media, stands }, or {} when it was no good
    const have = { ...edit.facts.cut }, wanted = photosToCut(plan, contextOf(edit)), todo = wanted.filter((id) => !have[id]);
    if (!todo.length) return 'build';
    const rows = await prisma.studioMedia.findMany({ where: { userId: edit.userId, mediaId: { in: todo } } });
    const note = `Cutting out ${todo.length === 1 ? 'the product photo' : `${todo.length} product photos`}`;
    let done = 0;
    s.report(0.05, note);
    const ended = await Promise.allSettled(todo.map(async (id) => {
      const row = rows.find((r) => r.mediaId === id), photo = edit.input.files.find((f) => f.id === id);
      try {
        if (!row) return;
        const bytes = await (await getObject(row.key)).Body.transformToByteArray();
        const { file } = await cutOutPhoto(s.user, Buffer.from(bytes), { included: true });
        if (s.stopped()) return;
        const good = await trimCutout(file);
        have[id] = good ? { media: await keepCutout(edit, photo, good.file), stands: good.stands } : {};
        await s.save({ facts: { ...s.edit.facts, cut: { ...have } } });
      } catch (err) {
        if (err instanceof Stopped) throw err;
        console.warn('ai: photo not cut out', edit.id, err.message);
      } finally {
        s.report(0.05 + (++done / todo.length) * 0.9, note);
      }
    }));
    if (s.stopped() || ended.some((r) => r.status === 'rejected')) throw new Stopped();
    await s.save({ facts: { ...s.edit.facts, cut: have } });
    return 'build';
  },

  async build(s) {
    s.report(0.2, 'Putting the scenes in order');
    const made = await build(s);
    await s.save({ progress: 1, result: { ...s.edit.result, scenes: made.scenes, duration: made.duration, sound: made.sound } });
    return 'check';
  },

  async check(s) {
    if (s.edit.result.checked) return 'sound';
    try {
      s.report(0.2, 'Looking at every scene');
      const { result, plan } = s.edit;
      const seen = await withEditor(s, () => reviewVideo(s.user, s.edit.projectId, plan, result.scenes, { job: s.job }));
      let next = result;
      if (seen.fixed) {
        await s.save({ plan: seen.plan, note: 'Correcting what was not right' });
        const made = await build(s);
        next = { ...result, scenes: made.scenes, duration: made.duration, sound: made.sound };
      }
      await s.save({ result: { ...next, checked: true, fixed: seen.fixed, cover: seen.cover } });
    } catch (err) {
      if (err instanceof Stopped) throw err;
      console.warn('ai: not checked', s.edit.id, err.message);
      await s.save({ result: { ...s.edit.result, checked: false } });
    }
    return 'sound';
  },

  async sound(s) {
    await addSound(s);
    return 'preview';
  },

  async preview(s) {
    await addPreview(s);
    const { edit, settings, user } = s;
    if (!edit.charged) {
      const credits = edit.free ? 0 : edit.credits || videoPrices(settings, edit.input.model)[edit.parentId ? 'version' : 'video'];
      await s.save({ charged: true }); // first, so a restart here can't take them twice
      if (credits > 0) await charge(user.id, credits, { projectId: null, title: edit.plan.title, kind: 'ai-video' });
      await addVideo().catch(() => {});
    }
    const { plan } = edit;
    await s.save({
      status: 'ready', progress: 1, note: null, claimedAt: null, title: plan.title,
      result: { ...s.edit.result, needsEditor: false, caption: fill(plan.post.caption, plan.facts), hashtags: plan.post.hashtags, until: plan.facts.offer.date || '' },
    });
    return null;
  },
};

/** The cutout as a file of the project. Trimmed, so the Studio doesn't lay it where the whole photo was. */
async function keepCutout(edit, photo, bytes) {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'framity-ai-'));
  try {
    const file = path.join(folder, 'cutout.webp');
    await writeFile(file, bytes);
    const name = `${photo.name.replace(/\.[a-z0-9]{1,5}$/i, '')} cutout`;
    return (await addFiles(edit.userId, { id: edit.projectId, files: [{ mediaId: uid('m_'), file, name, extra: { cutoutOf: photo.id, trimmed: true } }] })).media[0];
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

/** The project from the plan, saved. Saving again replaces what was built before. */
async function build(s) {
  const { edit } = s, { facts, plan, input } = edit;
  const voices = Object.fromEntries(Object.entries(facts.voices || {}).map(([scene, mark]) => [scene, facts.said[mark]]).filter(([, v]) => v));
  const media = {};
  for (const f of input.files) {
    const p = edit.prep.find((x) => x.id === f.id);
    if (!p || p.error || f.role === 'like') continue; // the example is only looked at, it is not part of the video
    media[f.id] = mediaEntry({ id: f.id, name: f.name, origin: f.origin }, { type: f.kind, mime: f.mime, size: f.size, hasAudio: f.kind === 'audio' || !!p.hasAudio, duration: p.duration, width: p.width, height: p.height, fps: p.fps });
  }
  for (const v of Object.values(voices)) media[v.media.id] = v.media;
  const cutouts = plan.cutout ? Object.fromEntries(Object.entries(facts.cut || {}).filter(([id, c]) => c.media && media[id])) : {};
  for (const c of Object.values(cutouts)) media[c.media.id] = c.media;
  const made = buildVideo(plan, { ...contextOf(edit), media }, { id: edit.projectId, voices, cutouts, name: plan.title });
  made.doc.ai = { edit: edit.id, ...(plan.facts.offer.date ? { until: plan.facts.offer.date } : {}) };
  await saveProject(edit.userId, edit.projectId, made.doc, { source: 'mcp', force: true });
  return { ...made, duration: Math.round(projectDuration(made.doc) * 100) / 100 };
}

// The browser on the server (server/renderer) has two places, and one per person. So the videos take
// turns for the steps that need an editor; each keeps its turn until it is done.
const EDITORS = 2;
const turns = [];
async function takeTurn(s) {
  const me = { userId: s.edit.userId }, t0 = Date.now();
  turns.push(me);
  s.leave = () => { const i = turns.indexOf(me); if (i >= 0) turns.splice(i, 1); };
  // it is this one's turn when it is the first of its user, and among the first of all
  const free = () => turns.filter((t, i) => turns.findIndex((x) => x.userId === t.userId) === i).slice(0, EDITORS).includes(me);
  while (!free()) {
    await s.save({ note: 'Waiting until your other video is finished' });
    if (Date.now() - t0 > 60 * 60_000) throw new HttpError(504, 'waited too long for an editor');
    await wait(1500);
  }
}

const AGAIN = [409, 429, 502, 503, 504];
const OPEN_MS = 4 * 60_000; // for opening the project, on the server or on the user's page
/** Work an editor does. Not possible on the server: the user's page is asked to open one, for a while. */
async function withEditor(s, work) {
  if (s.noEditor) throw new HttpError(503, 'no editor');
  if (!s.leave) await takeTurn(s);
  const t0 = Date.now(), here = () => openEditors(s.edit.userId, s.edit.projectId) > 0;
  let asked = false;
  for (;;) {
    try {
      const out = await work();
      if (asked) await s.save({ result: { ...s.edit.result, needsEditor: false } });
      return out;
    } catch (err) {
      if (err instanceof AiBusy) throw err; // the editor is there, the AI is not: opening it again is no use
      if (!(err instanceof HttpError) || !AGAIN.includes(err.status)) throw err;
      if (Date.now() - t0 > OPEN_MS) {
        s.noEditor = true; // the steps after this one don't wait again
        await s.save({ result: { ...s.edit.result, needsEditor: false } });
        throw err;
      }
      console.warn('ai: editor not ready', s.edit.id, err.message.slice(0, 90));
      if (!asked && !here()) {
        asked = true;
        await s.save({ result: { ...s.edit.result, needsEditor: true } });
      }
      for (let i = 0; i < 10 && !here(); i++) await wait(1000);
      await wait(1500);
      if (s.stopped()) throw new Stopped();
    }
  }
}

/** A tool's answer, also when it takes longer than one call. */
async function useTool(s, name, args) {
  const id = s.edit.projectId;
  let out = await TOOLS_BY_NAME.get(name).run(s.user, { project_id: id, ...args });
  while (out?.running) out = await serverWork(s.edit.userId, id, out.work_id);
  return out;
}

async function addSound(s) {
  const { sound = {} } = s.edit.result;
  const done = { ...s.edit.result.soundDone };
  const step = async (key, wanted, note, work) => {
    if (!wanted || done[key]) return;
    s.report(key === 'music' ? 0.1 : 0.6, note);
    try {
      await withEditor(s, work);
      done[key] = true;
    } catch (err) {
      if (err instanceof Stopped) throw err;
      console.warn('ai: no', key, s.edit.id, err.message);
    }
    await s.save({ result: { ...s.edit.result, soundDone: done } });
  };
  await step('music', sound.music, 'Making the music', () => useTool(s, 'add_music', { style: sound.music.style, duration: sound.music.seconds, volume: sound.music.volume }));
  await step('effects', sound.effects?.length, 'Adding sound effects', () => useTool(s, 'add_sfx', { sounds: sound.effects }));
  const missing = (sound.music && !done.music) || (sound.effects?.length && !done.effects);
  await s.save({ result: { ...s.edit.result, todo: missing ? ['sound'] : [] } });
}

async function addPreview(s) {
  const { edit } = s, id = edit.projectId;
  s.report(0.05, 'Making a small video to watch');
  try {
    await withEditor(s, async () => {
      const { project, doc } = await loadProject(edit.userId, id);
      const { preview, done } = startPreview(edit.userId, { projectId: id, name: project.name, version: project.version, from: 0, to: Math.min(MAX_SECONDS, projectDuration(doc)) });
      const tick = setInterval(() => s.report(0.05 + (preview.progress || 0) * 0.85), 1000);
      await done.finally(() => clearInterval(tick));
      if (preview.status !== 'ready') throw new HttpError(502, preview.error || 'no preview');
      await s.save({ result: { ...s.edit.result, previewId: preview.id } });
    });
    await addCover(s);
  } catch (err) {
    if (err instanceof Stopped) throw err;
    console.warn('ai: no preview', edit.id, err.message);
    await s.save({ result: { ...s.edit.result, todo: [...new Set([...(s.edit.result.todo || []), 'preview'])] } });
  }
}

/** The cover of the post, and the small picture in the project list. */
async function addCover(s) {
  const { edit } = s, id = edit.projectId;
  const { project, doc } = await loadProject(edit.userId, id);
  const at = Math.min(Math.max(0.6, Number(edit.result.cover) || 1.2), Math.max(0.1, projectDuration(doc) - 0.2));
  const shot = async (size) => {
    const r = await ask(edit.userId, id, 'frames', { times: [at], size, labels: false, version: project.version });
    return /^[A-Za-z0-9+/]+={0,2}$/.test(String(r.image)) ? r : null;
  };
  const big = await shot(1568);
  if (big) {
    const folder = await mkdtemp(path.join(os.tmpdir(), 'framity-ai-'));
    try {
      const file = path.join(folder, 'cover'), bytes = Buffer.from(big.image, 'base64');
      await writeFile(file, bytes);
      const key = userKey(edit.userId, 'outputs', `ai_${edit.id}_cover.${big.mimeType === 'image/png' ? 'png' : 'jpg'}`);
      await putFile(key, file, bytes.length);
      await s.save({ result: { ...s.edit.result, coverKey: key } });
    } finally {
      await rm(folder, { recursive: true, force: true }).catch(() => {});
    }
  }
  const small = await shot(320);
  if (small) await prisma.studioProject.updateMany({ where: { userId: edit.userId, clientId: id }, data: { thumb: `data:${small.mimeType};base64,${small.image}` } });
}

/** Make up for what no editor was there for (music, effects, the preview), or make a new preview. */
export async function finishVideo(id) {
  await prisma.aiEdit.updateMany({ where: { id, status: 'ready' }, data: { status: 'working', step: 'sound', claimedAt: null, tries: 0 } });
  wake();
}

/** Name, price and photos from the product's page; its photos become files of the project. */
async function takeLink(s) {
  const { edit } = s;
  const folder = await mkdtemp(path.join(os.tmpdir(), 'framity-ai-'));
  try {
    const { product, files } = await fetchProduct(edit.input.link, folder);
    const taken = [];
    for (const [i, file] of files.entries()) {
      if (edit.input.files.length + taken.length >= AI_LIMITS.files) break;
      const mediaId = uid('m_');
      try {
        const { media: [m] } = await addFiles(edit.userId, { id: edit.projectId, files: [{ mediaId, file, name: `${product.name} ${i + 1}`, origin: { url: product.url } }] });
        if (m.type === 'image') taken.push({ id: mediaId, name: m.name, kind: 'image', role: 'photo', mime: m.mime, size: m.size, origin: { url: product.url }, key: (await prisma.studioMedia.findFirst({ where: { userId: edit.userId, projectId: edit.projectId, mediaId } }))?.key });
      } catch (err) {
        if (err.status === 413 || err.status === 402) throw err; // no room left: say so
      }
    }
    await s.save({ input: { ...edit.input, files: [...edit.input.files, ...taken] }, facts: { ...edit.facts, link: product } });
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

/** Files that were chosen for a video nobody went on to make: a week later they go. */
async function tidy() {
  const old = await prisma.aiEdit.findMany({ where: { status: 'draft', updatedAt: { lt: new Date(Date.now() - 7 * 86_400_000) } }, take: 200 });
  for (const row of old) {
    if (await prisma.studioProject.findUnique({ where: { userId_clientId: { userId: row.userId, clientId: row.projectId } }, select: { version: true } })) continue;
    await dropFiles(row);
    await prisma.aiEdit.delete({ where: { id: row.id } });
  }
}

/** The files of a video that has no project: only what was uploaded for it, and only what nothing else uses. */
export async function dropFiles(row) {
  const where = { userId: row.userId, projectId: row.projectId };
  const rows = await prisma.studioMedia.findMany({ where });
  await prisma.studioMedia.deleteMany({ where });
  await deleteUnusedKeys(rows.map((m) => m.key));
}
