import crypto from 'node:crypto';
import { Router } from 'express';
import { prisma } from '../../db.js';
import { callsFor, mayUse } from '../../lib/ai/assistant.js';
import { LITE_TOOLS } from '../../lib/ai/lite.js';
import { JOB_TOOLS } from '../../lib/ai/liteJobs.js';
import { checkSkill, cleanSkill } from '../../lib/ai/skills/check.js';
import { COVERED, NOT_VIDEO } from '../../lib/ai/skills/fromLibraries.js';
import { LIBRARIES, adapt, adaptPrice, fetchSkill, isFree, look, newerOf, uploadedSkill } from '../../lib/ai/skills/libraries.js';
import { pickSkills } from '../../lib/ai/skills/pick.js';
import { mayStep } from '../../lib/ai/skills/recipe.js';
import { clearSkills, listSkills, merged, ownSkill, setSkillSwitch, skillSwitch, skillsFor } from '../../lib/ai/skills/store.js';
import { startTrial, stopTrial, trialNow, worry } from '../../lib/ai/skills/trial.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { ABOUT } from '../../lib/mcp/about.js';
import { TOOLS } from '../../lib/mcp/tools.js';
import { parseJson } from '../../lib/studioProjects.js';

// Admin -> AI skills (lib/ai/skills). Our own ones are in the code; only changes are saved.
//   GET    /                          all of them, with how they did in 30 days
//   GET    /:id                       one, with its text, draft, versions and source
//   POST   /                          { skill } a new one, as a draft
//   PUT    /:id                       { skill } save the draft. Users don't get it yet
//   POST   /:id/publish               the draft becomes what users get
//   POST   /:id/restore               { version } an earlier one into the draft, or { original: true } back to ours
//   DELETE /:id/draft                 throw the draft away
//   PATCH  /:id                       { enabled }, { permission } (for a library without a free licence)
//   DELETE /:id                       only one that is not our own
//   PUT    /switch | /order           { on } | { ids }
//   POST   /check | /match            { skill } what is wrong with it | { text } which one is picked
//   GET    /tools | /projects         for the pickers
//   POST   /try, GET|DELETE /try/:id  a real test on copies of the admin's own project
//   GET    /libraries, POST /libraries/look | /libraries/install, POST /upload
//   POST   /:id/adapt | /:id/newer | /:id/take-newer
const router = Router();
const VERSIONS = 20, DAYS = 30;

const rowOf = (id) => prisma.aiSkill.findUnique({ where: { id } });
async function find(id) {
  const row = await rowOf(String(id)), own = ownSkill(String(id));
  if (!row && !own) throw notFound('There is no such skill');
  return { row, own, skill: merged(own, row) };
}
/** Saves something about a skill. Our own ones have no row until then. */
const save = async (id, data) => {
  const own = ownSkill(id);
  const row = await prisma.aiSkill.upsert({ where: { id }, update: data, create: { id, kind: own ? 'own' : 'admin', ...data } });
  clearSkills();
  return row;
};
const blocked = (s) => (s.kind === 'library' && !isFree(s.source?.licence) && !s.source?.permission ? 'No free licence was found. Write down who allowed it before you publish it.' : '');

async function used() {
  const rows = await prisma.aiRequest.findMany({ where: { createdAt: { gte: new Date(Date.now() - DAYS * 86_400_000) } }, orderBy: { createdAt: 'desc' }, take: 20_000, select: { skills: true, trial: true, status: true, changed: true, undone: true, credits: true } });
  const edits = await prisma.aiEdit.findMany({ where: { createdAt: { gte: new Date(Date.now() - DAYS * 86_400_000) } }, orderBy: { createdAt: 'desc' }, take: 5000, select: { skills: true, status: true, credits: true } });
  const map = new Map(), add = (id, good, over, credits) => { const u = map.get(id) || { count: 0, good: 0, over: 0, credits: 0 }; u.count++; if (over) { u.over++; u.credits += credits || 0; } if (good) u.good++; map.set(id, u); };
  for (const r of rows) if (!r.trial) for (const id of r.skills || []) add(id, r.status === 'done' && r.changed > 0 && !r.undone, r.credits > 0, r.credits);
  const plans = new Map();
  for (const e of edits) for (const id of e.skills || []) plans.set(id, (plans.get(id) || 0) + 1);
  const others = rows.filter((r) => !r.trial && !(r.skills || []).length && r.credits > 0);
  return { map, plans, usual: others.length ? others.reduce((n, r) => n + r.credits, 0) / others.length : 0 };
}

const summary = (s, stats, trials) => {
  const c = s.draft || s.content, u = stats.map.get(s.id) || { count: 0, good: 0, over: 0, credits: 0 }, check = checkSkill(c);
  return {
    id: s.id, kind: s.kind, type: c.type, name: c.name, about: c.about, category: c.category, on: c.on, words: c.words.slice(0, 4), recipe: !!c.recipe, enabled: s.enabled, live: !!s.content && s.enabled,
    published: !!s.content, changed: s.changed, hasDraft: !!s.draft, version: s.version, tokens: check.tokens, problems: s.draft ? check.problems.length : 0, blocked: blocked(s),
    source: s.source && { repo: s.source.repo, author: s.source.author, licence: s.source.licence, kind: s.source.kind }, updatedAt: s.updatedAt,
    used: u.count, videos: stats.plans.get(s.id) || 0, success: u.count ? u.good / u.count : null, credits: u.over ? u.credits / u.over : null, worry: worry(trials, u),
  };
};

router.get('/', async (_req, res) => {
  const [list, { on }, stats, rows] = await Promise.all([listSkills(), skillSwitch(), used(), prisma.aiSkill.findMany({ select: { id: true, trials: true, update: true } })]);
  const trials = new Map(rows.map((r) => [r.id, parseJson(r.trials, [])])), newer = new Set(rows.filter((r) => r.update).map((r) => r.id));
  res.json({ on, usual: stats.usual, skills: list.map((s) => ({ ...summary(s, stats, trials.get(s.id)), newer: newer.has(s.id) })) });
});

router.get('/tools', (_req, res) => res.json({
  tools: TOOLS.filter((t) => t.name !== 'use_tool' && t.name !== 'find_tools').map((t) => ({ name: t.name, about: ABOUT[t.name]?.for || t.title, assistant: mayUse(t.name), step: mayStep(t) })).sort((a, b) => a.name.localeCompare(b.name)),
  lite: [...LITE_TOOLS, ...JOB_TOOLS].map((t) => ({ name: t.name, about: t.description.split('. ')[0].slice(0, 120) })),
}));
router.get('/projects', async (req, res) => {
  const rows = await prisma.studioProject.findMany({ where: { userId: req.user.id }, orderBy: { docUpdatedAt: 'desc' }, take: 50, select: { clientId: true, name: true } });
  res.json({ projects: rows.map((p) => ({ id: p.clientId, name: p.name })) });
});

router.put('/switch', async (req, res) => { await setSkillSwitch(req.body?.on === true); res.json(await skillSwitch()); });
router.put('/order', async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(String))].slice(0, 500) : [], all = new Set((await listSkills()).map((s) => s.id));
  if (!ids.length || ids.some((id) => !all.has(id))) throw badRequest('Invalid order');
  for (const [i, id] of ids.entries()) await save(id, { sortOrder: i });
  res.json({ ok: true });
});

router.post('/check', (req, res) => { const s = cleanSkill(req.body?.skill, typeOf(req.body?.skill)); res.json({ ...checkSkill(s), callsText: s.on.includes('high') ? callsFor([s]) : '' }); });
const typeOf = (v) => (['style', 'job', 'guide'].includes(v?.type) ? v.type : 'skill');

/** Which skills a request would get in each place. No AI is asked. */
router.post('/match', async (req, res) => {
  const text = String(req.body?.text || '').slice(0, 1000);
  if (!text.trim()) throw badRequest('Write a request first');
  const out = {};
  for (const [place, most] of [['high', 2], ['lite', 1], ['editor', 2], ['apps', 2]]) out[place] = pickSkills(await skillsFor(place), text, most).map((f) => ({ id: f.skill.id, name: f.skill.name, words: f.words.slice(0, 4), score: f.score }));
  res.json({ on: (await skillSwitch()).on, places: out });
});

// ---- try it ----
router.post('/try', async (req, res) => {
  const b = req.body || {}, { skill } = await find(b.skill), text = String(b.text || '').trim().slice(0, 1000);
  if (!text) throw badRequest('Write a request first');
  if (!/^[\w-]{1,80}$/.test(String(b.projectId || ''))) throw badRequest('Choose one of your projects');
  const content = b.draft === false ? skill.content : skill.draft || skill.content, { problems } = checkSkill(content);
  if (problems.length) throw badRequest(problems[0]);
  res.json({ test: await startTrial(req.user, { skill: { id: skill.id, ...content }, text, mode: b.mode === 'high' ? 'high' : 'lite', projectId: b.projectId }) });
});
router.get('/try/:id', (req, res) => res.json({ test: trialNow(req.params.id) }));
router.delete('/try/:id', (req, res) => { stopTrial(req.params.id); res.json({ ok: true }); });

// ---- libraries ----
router.get('/libraries', async (_req, res) => {
  const rows = await prisma.aiSkill.findMany({ where: { kind: 'library' }, select: { id: true, source: true } });
  const have = new Set([...COVERED.keys(), ...rows.map((r) => parseJson(r.source, {})).map((s) => `${s.repo}/${s.path}`)]);
  res.json({ libraries: LIBRARIES.map((l) => ({ ...l, free: isFree(l.licence), url: `https://github.com/${l.repo}`, installed: [...have].filter((h) => h.startsWith(`${l.repo}/`)).length, others: [...NOT_VIDEO.keys()].filter((h) => h.startsWith(`${l.repo}/`)).length })) });
});
router.post('/libraries/look', async (req, res) => {
  const found = await look(req.body?.address), rows = await prisma.aiSkill.findMany({ where: { kind: 'library' }, select: { id: true, source: true } });
  const have = new Map(rows.map((r) => [parseJson(r.source, {}), r.id]).map(([s, id]) => [`${s.repo}/${s.path}`, id]));
  res.json({ ...found, skills: found.skills.map((s) => { const key = `${found.repo}/${s.path}`; return { ...s, installed: COVERED.get(key) || have.get(key) || null, no: NOT_VIDEO.get(key) || null }; }) });
});
const slug = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'skill';
async function freeId(name, start = '') {
  const base = `${start}${slug(name)}`;
  return ownSkill(base) || (await rowOf(base)) ? `${base}-${crypto.randomUUID().slice(0, 4)}` : base;
}
const addLibrary = async ({ draft, original, source }) => {
  const id = await freeId(draft.name, 'lib-');
  await save(id, { kind: 'library', draft: JSON.stringify(draft), original, source: JSON.stringify(source) });
  return id;
};
router.post('/libraries/install', async (req, res) => res.status(201).json({ id: await addLibrary(await fetchSkill(req.body || {})) }));
router.post('/upload', async (req, res) => res.status(201).json({ id: await addLibrary(uploadedSkill(req.body?.text)) }));

// ---- one skill ----
const full = async (id) => {
  const { row, own, skill } = await find(id), stats = await used(), trials = parseJson(row?.trials, []), shown = skill.draft || skill.content;
  return {
    ...summary(skill, stats, trials), content: skill.content, draft: skill.draft, own: !!own, source: skill.source, trials, usual: stats.usual, check: checkSkill(shown), callsText: shown.on.includes('high') ? callsFor([shown]) : '',
    versions: parseJson(row?.versions, []).map(({ content: _c, ...v }) => v), original: row?.original || null, newer: parseJson(row?.update, null), adaptPrice: row?.original ? await adaptPrice(row.original) : null,
  };
};
router.post('/', async (req, res) => {
  const draft = cleanSkill(req.body?.skill);
  if (draft.name.length < 2) throw badRequest('Give it a name');
  const id = await freeId(draft.name);
  await save(id, { kind: 'admin', draft: JSON.stringify(draft) });
  res.status(201).json({ skill: await full(id) });
});
router.get('/:id', async (req, res) => res.json({ skill: await full(req.params.id) }));
router.put('/:id', async (req, res) => {
  const { skill } = await find(req.params.id), draft = cleanSkill(req.body?.skill, (skill.draft || skill.content).type);
  await save(skill.id, { draft: JSON.stringify(draft) });
  res.json({ skill: await full(skill.id) });
});
router.delete('/:id/draft', async (req, res) => {
  const { skill } = await find(req.params.id);
  if (!skill.content) throw badRequest('It was never published: delete the skill instead');
  await save(skill.id, { draft: null });
  res.json({ skill: await full(skill.id) });
});
router.post('/:id/publish', async (req, res) => {
  const { row, skill } = await find(req.params.id);
  if (!skill.draft) throw badRequest('There is nothing new to publish');
  const { problems } = checkSkill(skill.draft), no = blocked(skill) || problems[0];
  if (no) throw badRequest(no);
  const version = skill.version + 1, content = JSON.stringify(skill.draft);
  const before = parseJson(row?.versions, []);
  await save(skill.id, { content, draft: null, version, versions: JSON.stringify([{ version, at: new Date().toISOString(), by: req.user.name || req.user.email || 'Admin', content: skill.draft }, ...before].slice(0, VERSIONS)) });
  res.json({ skill: await full(skill.id) });
});
router.post('/:id/restore', async (req, res) => {
  const { row, own, skill } = await find(req.params.id);
  if (req.body?.original === true) {
    if (!own) throw badRequest('Only our own skills have an original');
    await save(skill.id, { content: null, draft: null }); // (its versions stay, to go back to)
  } else {
    const v = parseJson(row?.versions, []).find((x) => x.version === Number(req.body?.version));
    if (!v) throw notFound('This version is not kept any more');
    await save(skill.id, { draft: JSON.stringify(v.content) });
  }
  res.json({ skill: await full(skill.id) });
});
router.patch('/:id', async (req, res) => {
  const { skill } = await find(req.params.id), b = req.body || {}, data = {};
  if (typeof b.enabled === 'boolean') data.enabled = b.enabled;
  if (typeof b.permission === 'string') {
    if (skill.kind !== 'library') throw badRequest('Only skills from a library need a permission');
    const permission = b.permission.replace(/\s+/g, ' ').trim().slice(0, 500);
    data.source = JSON.stringify({ ...skill.source, permission, permittedBy: req.user.email || req.user.id, permittedAt: new Date().toISOString() });
    if (!permission && !isFree(skill.source?.licence)) data.enabled = false; // taken back: users don't get it any more
  }
  if (data.enabled && blocked(skill) && !data.source) throw badRequest(blocked(skill));
  if (!Object.keys(data).length) throw badRequest('Nothing to change');
  await save(skill.id, data);
  res.json({ skill: await full(skill.id) });
});
router.delete('/:id', async (req, res) => {
  const { own, skill } = await find(req.params.id);
  if (own) throw badRequest('Our own skills can be switched off, not deleted');
  await prisma.aiSkill.delete({ where: { id: skill.id } });
  clearSkills();
  res.json({ ok: true });
});

const theirs = async (id) => { const got = await find(id); if (!got.row?.original) throw badRequest('This skill is not from a library'); return got; };
router.post('/:id/adapt', async (req, res) => {
  const { row, skill } = await theirs(req.params.id), done = await adapt(row.original, skill.source);
  if (done.draft) await save(skill.id, { draft: JSON.stringify(done.draft) });
  res.json({ usable: done.usable, why: done.why, rupees: done.rupees, skill: await full(skill.id) });
});
router.post('/:id/newer', async (req, res) => {
  const { row, skill } = await theirs(req.params.id), next = await newerOf(skill.source, row.original);
  await save(skill.id, { update: next ? JSON.stringify(next) : null });
  res.json({ skill: await full(skill.id) });
});
/** The new original is taken over. What users get stays as it is until it is adapted and published again. */
router.post('/:id/take-newer', async (req, res) => {
  const { row, skill } = await theirs(req.params.id), next = parseJson(row.update, null);
  if (!next) throw badRequest('There is no newer version');
  await save(skill.id, { original: next.text, update: null, source: JSON.stringify({ ...skill.source, commit: next.commit, url: skill.source.url.replace(skill.source.commit, next.commit), fetchedAt: next.at }) });
  res.json({ skill: await full(skill.id) });
});

export default router;
