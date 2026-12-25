// "Try it" of Admin -> AI skills: the same request on two copies of one of the admin's own projects, once
// with the skill (also a draft) and once without, side by side. Real models, so it costs a little of our
// balance; nobody's credits are taken, and it is not part of a conversation or of the numbers. The
// copies are deleted afterwards. In memory, like the requests themselves: one at a time.
import crypto from 'node:crypto';
import { prisma } from '../../../db.js';
import { badRequest, HttpError, notFound } from '../../errors.js';
import { copyProject } from '../../mcp/copyProject.js';
import { TOOLS_BY_NAME } from '../../mcp/tools.js';
import { deleteProject } from '../../removeProject.js';
import { getAiEditor } from '../../settings.js';
import { loadProject, parseJson } from '../../studioProjects.js';
import { assistJob, goOn, startAssist, stopAssist } from '../assistant.js';
import { spentToday } from '../spend.js';

const KEEP = 20, KEEP_MS = 30 * 60_000;
let one = null; // the test that runs, or the last one
export const trialNow = (id) => { if (!one || one.id !== id) throw notFound('This test is not known any more'); return shown(one); };
const shown = ({ stop: _s, ...t }) => t;
export const stopTrial = (id) => { if (one?.id === id) one.stop?.(); };

/** { skill (with id), text, mode: 'lite' | 'high', projectId }. Resolves to the test, which goes on by itself. */
export async function startTrial(user, { skill, text, mode, projectId }) {
  if (one?.status === 'working') throw badRequest('A test is running already. Wait for it, or stop it.');
  if (mode === 'lite' && !skill.lite) throw badRequest('This skill has no instructions for Lune Lite');
  if (mode === 'high' && !skill.text) throw badRequest('This skill has no instructions for Lune High');
  const settings = await getAiEditor();
  if ((await spentToday()) >= settings.dailyDollars) throw new HttpError(503, 'Today\'s limit for AI is used up. Raise it in AI Editor, or try tomorrow.');
  await loadProject(user.id, projectId); // (says so when it is not theirs)
  const copies = [];
  let stopped = false;
  const t = (one = { id: crypto.randomUUID(), skill: skill.id, text, mode, at: Date.now(), status: 'working', error: '', with: null, without: null, stop: () => { stopped = true; } });
  const side = async (name, skills) => {
    const { doc } = await loadProject(user.id, projectId), copy = structuredClone(doc);
    await copyProject(user, copy, 'Skill test');
    copies.push(copy.id);
    t[name] = { status: 'working', steps: [] };
    const { id } = await startAssist(user, { projectId: copy.id, text, mode, selected: [], time: 0 }, { admin: true, trial: { skills } });
    let j;
    for (;;) {
      j = await assistJob(user.id, id);
      t[name] = { status: j.status, steps: j.steps.map((s) => s.text), reply: j.reply, error: j.error, changed: j.changed };
      if (stopped) stopAssist(user.id, id);
      if (j.status === 'ask') goOn(user.id, id);
      if (!['working', 'ask'].includes(j.status)) break;
      await new Promise((r) => setTimeout(r, 400));
    }
    // (the row is saved a moment after the answer is there)
    await new Promise((r) => setTimeout(r, 300));
    const row = await prisma.aiRequest.findUnique({ where: { id } });
    Object.assign(t[name], { credits: row?.credits || 0, read: row?.read || 0, again: row?.again || 0, written: row?.written || 0, rounds: row?.rounds || 0, dollars: row?.cost || 0 });
    if (j.changed && !stopped) {
      try {
        const seen = await TOOLS_BY_NAME.get('get_frames').run(user, { project_id: copy.id, count: 6 });
        const p = seen.$images?.[0];
        if (p) t[name].picture = `data:${p.mimeType};base64,${p.data}`;
      } catch (err) {
        console.warn('ai: no picture of a skill test', err.message);
        t[name].noPicture = 'the server that draws previews did not answer';
      }
    }
  };
  (async () => {
    const done = await Promise.allSettled([side('with', [skill]), side('without', [])]);
    const bad = done.find((d) => d.status === 'rejected');
    if (bad) t.error = bad.reason instanceof HttpError ? bad.reason.message : 'The test did not work';
    if (bad && !(bad.reason instanceof HttpError)) console.error('ai: skill test failed', bad.reason);
    for (const id of copies) await deleteProject(user.id, id).catch((err) => console.warn('ai: copy of a test not deleted', id, err.message));
    // (when a model did not answer at all, that says nothing about the skill)
    if (!bad && !stopped && t.with.read && t.without.read) await keep(skill.id, t).catch((err) => console.warn('ai: test not saved', err.message));
    t.status = stopped ? 'stopped' : bad ? 'failed' : 'done';
    setTimeout(() => { if (one === t) one = null; }, KEEP_MS).unref();
  })();
  return shown(t);
}

const facts = (s) => ({ ok: s.status === 'done' && s.changed > 0, credits: s.credits, tokens: s.read + s.written, rounds: s.rounds, changed: s.changed });
async function keep(id, t) {
  const row = await prisma.aiSkill.findUnique({ where: { id } }), entry = { at: t.at, text: t.text.slice(0, 200), mode: t.mode, with: facts(t.with), without: facts(t.without) };
  const trials = JSON.stringify([entry, ...parseJson(row?.trials, [])].slice(0, KEEP));
  await prisma.aiSkill.upsert({ where: { id }, update: { trials }, create: { id, kind: 'own', trials } });
}

/** Why an admin should look at a skill again, or ''. used: { count, good } of 30 days. */
export function worry(trials = [], used = { count: 0, good: 0 }) {
  const last = trials.slice(0, 4), sum = (side, k) => last.reduce((n, t) => n + Number(t[side][k] || 0), 0);
  if (last.length >= 2) {
    if (sum('with', 'ok') < sum('without', 'ok')) return 'In the last tests it worked less often with this skill than without it.';
    if (sum('with', 'credits') > sum('without', 'credits') && sum('with', 'ok') <= sum('without', 'ok')) return 'In the last tests it cost more credits than without it, and worked no more often.';
  }
  if (used.count >= 10 && used.good / used.count < 0.6) return `Only ${Math.round((used.good / used.count) * 100)}% of the requests with it worked out.`;
  return '';
}
