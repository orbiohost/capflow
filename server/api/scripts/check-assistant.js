// Checks the Assistant of the Studio (lib/ai/assistant.js) without a database.
//
//   npm run check:assistant             money, limits and what it may touch, with a stand-in for Gemini
//   npm run check:assistant -- --live   40 everyday requests sent to the real Gemini (costs money)
//        [--mode auto|quick|smart] [--only 3,7] [--where basic|advanced] [--limit rupees] [--rpm 14] [--out file.json]
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import http from 'node:http';
import { memoryDb } from './memory-db.js';

const flag = (n) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? null : process.argv[i + 1] || true; };
const LIVE = process.argv.includes('--live');
// never the real database: an address nothing answers on, and the tables kept in memory
process.env.DATABASE_URL = 'mongodb://127.0.0.1:1/assistant-check?serverSelectionTimeoutMS=300&connectTimeoutMS=300';
let script = []; // what the stand-in answers next: [{ calls } | { text } | { status }], or a function
const asked = [];
if (!LIVE) {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c)).on('end', async () => {
      const q = JSON.parse(body);
      asked.push(q);
      const next = script.shift() || { text: 'Done.' }, a = typeof next === 'function' ? await next(q) : next;
      if (a.status) { res.statusCode = a.status; return res.end('{}'); }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        steps: a.calls ? a.calls.map(([name, args], i) => ({ type: 'function_call', id: `f${asked.length}_${i}`, name, arguments: args })) : [{ type: 'model_output', content: [{ type: 'text', text: a.text }] }],
        usage: { total_input_tokens: a.read ?? 1000, total_cached_tokens: a.again ?? 0, total_output_tokens: a.written ?? 100 },
      }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.GEMINI_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.GEMINI_API_KEY = 'check';
}
await import('./load-env.js');

const { prisma } = await import('../src/db.js');
const { tables, table } = memoryDb();
for (const name of ['user', 'plan', 'appSetting', 'setting', 'aiEdit', 'aiRequest', 'aiSpend', 'usageEvent', 'studioProject', 'studioCheckpoint', 'studioMedia', 'storageFile', 'project', 'folder', 'file']) Object.defineProperty(prisma, name, { value: table(name), configurable: true });
// what the database fills in by itself
const requests = prisma.aiRequest;
Object.defineProperty(prisma, 'aiRequest', { value: { ...requests, create: (q) => requests.create({ data: { status: 'working', hidden: false, undone: false, changed: 0, minutes: 0, cost: 0, updatedAt: new Date(), ...q.data } }) } });
// a project is found by its two keys together
const projects = prisma.studioProject;
const flat = (w) => w.userId_clientId || w;
Object.defineProperty(prisma, 'studioProject', { value: { ...projects, findUnique: (q) => projects.findUnique({ ...q, where: flat(q.where) }), update: (q) => projects.update({ ...q, where: flat(q.where) }) } });

const { DEFAULT_PLANS } = await import('@framity/shared');
const { advert, REQUESTS, same } = await import('./assistant-requests.js');
const { assistJob, fits, forget, goOn, refused, startAssist, stopAssist, talkOf, toolList } = await import('../src/lib/ai/assistant.js');
const { heldOf, minutesFor } = await import('../src/lib/ai/credits.js');
const { setPauseUnit } = await import('../src/lib/ai/gemini.js');
const { costOf } = await import('../src/lib/ai/spend.js');
const { DEFAULT_AI_EDITOR } = await import('../src/lib/settings.js');
const { TOOLS_BY_NAME } = await import('../src/lib/mcp/tools.js');

for (const p of DEFAULT_PLANS) await prisma.plan.create({ data: p });
let n = 0;
async function person(plan = 'starter', used = 0) {
  const id = `u${++n}`;
  await prisma.user.create({ data: { id, plan, role: 'user', monthlyUsageMinutes: used, bonusMinutes: 0, topupMinutes: 0, usageResetAt: new Date(), trialEndsAt: null } });
  return { id };
}
async function project(user, doc = advert()) {
  await prisma.studioProject.create({ data: { userId: user.id, clientId: doc.id, name: doc.name, version: 1, clipCount: doc.clips.length, doc: JSON.stringify(doc), settings: JSON.stringify(doc.settings), docUpdatedAt: new Date() } });
  return doc;
}
const docOf = (user, id) => JSON.parse(tables.studioProject.find((p) => p.userId === user.id && p.clientId === id).doc);
const usedBy = (user) => tables.user.find((u) => u.id === user.id).monthlyUsageMinutes;
const until = async (user, id, ok = (j) => !['working', 'ask'].includes(j.status), ms = 300_000) => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    const j = await assistJob(user.id, id);
    if (ok(j)) return j;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error('it did not end');
};
const ask = (user, projectId, text, more = {}, who) => startAssist(user, { projectId, text, mode: 'auto', selected: [], time: 0, ...more }, who);

if (LIVE) await live(); else await checks();
process.exit(process.exitCode || 0);

async function checks() {
  setPauseUnit(1);
  const check = async (name, fn) => {
    [script, asked.length] = [[], 0];
    try { await fn(); console.log(`ok    ${name}`); } catch (err) { process.exitCode = 1; console.error(`FAIL  ${name}\n      ${String(err.stack || err.message).split('\n').slice(0, 6).join('\n      ')}`); }
  };
  const bigger = { calls: [['update_clip', { clip_id: 'c_title', transform: { scale: 2 } }]] };
  // tokens that cost so many dollars on the quick model
  const worth = (dollars) => ({ read: Math.round((dollars / DEFAULT_AI_EDITOR.watchIn) * 1e6), written: 0 });
  const min = (m) => ((m - 0.01) * DEFAULT_AI_EDITOR.rupeesPerMinute) / 88;

  await check('minutes: halves, never less than one half', () => {
    const rate = { rupeesPerMinute: 2, usdToInr: 88 };
    assert.deepEqual([0.0001, min(0.5), min(0.52), min(3)].map((d) => minutesFor(d, rate)), [0.5, 0.5, 1, 3]);
  });
  await check('text Google still had is counted at its own price', () => {
    const usage = { total_input_tokens: 1e6, total_cached_tokens: 8e5, total_output_tokens: 0 };
    assert.ok(Math.abs(costOf('gemini-helium', usage, DEFAULT_AI_EDITOR) - (0.2 * 1.5 + 0.8 * 0.075)) < 1e-9);
  });
  await check('every tool it may use exists, and the list in front of the model stays short', () => {
    assert.ok(JSON.stringify(toolList()).length < 36_000, `${JSON.stringify(toolList()).length} characters`);
    for (const t of toolList()) assert.ok(TOOLS_BY_NAME.has(t.name) || ['find_tools', 'use_tool'].includes(t.name), t.name);
  });
  await check('forbidden tools are refused: directly, through use_tool, inside a batch, and both', () => {
    for (const bad of ['run_script', 'set_custom_shader', 'generate_sound', 'create_project', 'duplicate_project', 'list_projects', 'request_export', 'add_media', 'get_upload_link', 'import_figma', 'restore_checkpoint', 'use_tool', 'nothing']) {
      const batch = { edits: [{ tool: 'add_text', args: {} }, { tool: bad, args: {} }] };
      if (bad !== 'use_tool') assert.ok(refused({ name: bad, args: {} }), bad);
      assert.ok(refused({ name: 'use_tool', args: { tool: bad, args: {} } }), `use_tool ${bad}`);
      assert.ok(refused({ name: 'use_tool', args: { tool: bad, args: '{}' } }), `use_tool ${bad} as text`);
      assert.ok(refused({ name: 'batch_edit', args: batch }), `batch ${bad}`);
      assert.ok(refused({ name: 'use_tool', args: { tool: 'batch_edit', args: JSON.stringify(batch) } }), `use_tool batch ${bad}`);
    }
    for (const good of ['add_shape', 'set_mask', 'add_music', 'batch_edit']) assert.equal(refused({ name: 'use_tool', args: { tool: good, args: {} } }), '', good);
  });
  await check('small words go to the quick model, large ones to the smart one', () => {
    for (const t of ['Make the title yellow', 'Delete this', 'Price ko 699 kar do', 'Music thoda kam karo']) assert.equal(fits(t), 'quick', t);
    for (const t of ['Redesign all titles', 'Sab titles ko ek jaisa karo', 'सभी टाइटल बदलो', 'Add a mask to this']) assert.equal(fits(t), 'smart', t);
  });
  await check('a change is made, charged once, saved, and gives its minutes back', async () => {
    const u = await person(), d = await project(u);
    script = [bigger, { text: 'The title is bigger.' }];
    const j = await until(u, (await ask(u, d.id, 'Title bigger')).id);
    assert.equal(j.status, 'done', j.error);
    assert.equal(j.reply, 'The title is bigger.');
    assert.equal(docOf(u, d.id).clips.find((c) => c.id === 'c_title').transform.scale, 2);
    assert.ok(j.checkpoint);
    assert.equal(j.minutes, 0.5);
    assert.equal(usedBy(u), 0.5);
    assert.equal(heldOf(u.id), 0);
    await new Promise((r) => setTimeout(r, 30));
    const [row] = tables.aiRequest.filter((r) => r.userId === u.id);
    assert.deepEqual([row.status, row.minutes, row.changed, row.read], ['done', 0.5, 1, 2000]);
    assert.equal((await talkOf(u.id, d.id)).length, 1);
    await forget(u.id, d.id);
    assert.equal((await talkOf(u.id, d.id)).length, 0);
  });
  await check('another project can not be touched, whatever the model says', async () => {
    const u = await person(), d = await project(u), other = await project(u);
    script = [{ calls: [['update_clip', { project_id: other.id, clip_id: 'c_title', transform: { scale: 3 } }]] }, { text: 'ok' }];
    await until(u, (await ask(u, d.id, 'Title bigger')).id);
    assert.equal(docOf(u, other.id).clips.find((c) => c.id === 'c_title').transform.scale, 1);
    const stranger = await person();
    await assert.rejects(ask(stranger, d.id, 'hello'), /not found/i);
    const mine = tables.aiRequest.find((r) => r.userId === u.id);
    await assert.rejects(assistJob(stranger.id, mine.id), /not known/);
  });
  await check('two at once can not spend the same minutes', async () => {
    const u = await person('starter', 97), [a, b, c] = [await project(u), await project(u), await project(u)];
    let go;
    const wait = new Promise((r) => (go = r));
    script = [async () => { await wait; return { text: 'ok' }; }];
    const first = await ask(u, a.id, 'Title bigger');
    await assert.rejects(ask(u, a.id, 'again'), /still being made/);
    await assert.rejects(ask(u, b.id, 'Title bigger'), /you have 0 left/);
    go();
    await until(u, first.id);
    await until(u, (await ask(u, c.id, 'Title bigger')).id);
  });
  await check('it asks above 4 minutes; no means stop, and only what was used is taken', async () => {
    const u = await person(), d = await project(u);
    script = [{ ...bigger, ...worth(min(2.5)) }, { text: 'never' }];
    const { id } = await ask(u, d.id, 'Title bigger');
    const q = await until(u, id, (j) => j.status === 'ask');
    assert.deepEqual(q.ask, { used: 2.5, most: 10 });
    assert.equal(asked.length, 1);
    stopAssist(u.id, id);
    const j = await until(u, id);
    assert.deepEqual([j.status, j.minutes, usedBy(u), asked.length], ['stopped', 2.5, 2.5, 1]);
  });
  await check('yes goes on, and nothing takes more than 10 minutes', async () => {
    const u = await person(), d = await project(u);
    script = Array.from({ length: 12 }, () => ({ ...bigger, ...worth(min(2.5)) }));
    const { id } = await ask(u, d.id, 'Title bigger');
    await until(u, id, (j) => j.status === 'ask');
    goOn(u.id, id);
    const j = await until(u, id);
    assert.equal(j.status, 'done');
    assert.ok(j.minutes <= 10 && j.minutes >= 7.5, `${j.minutes}`);
    assert.equal(usedBy(u), j.minutes);
    assert.match(JSON.stringify(asked.at(-1).input.at(-1)), /no more steps/);
  });
  await check('with 1 minute left it can take no more than that', async () => {
    const u = await person('starter', 99), d = await project(u);
    script = [{ ...bigger, ...worth(min(3)) }, { text: 'ok' }];
    const j = await until(u, (await ask(u, d.id, 'Title bigger')).id);
    assert.deepEqual([j.minutes, usedBy(u)], [1, 100]);
    await assert.rejects(ask(u, d.id, 'more'), /at least/);
  });
  await check('a failure on our side costs nothing', async () => {
    const u = await person(), d = await project(u);
    script = [bigger, ...Array.from({ length: 8 }, () => ({ status: 503 }))];
    const j = await until(u, (await ask(u, d.id, 'Title bigger')).id);
    assert.deepEqual([j.status, j.minutes, usedBy(u), heldOf(u.id)], ['failed', 0, 0, 0]);
    assert.match(j.error, /still there/);
    assert.ok(j.checkpoint);
  });
  await check('free accounts: five quick ones, then their minutes', async () => {
    const u = await person('free'), d = await project(u);
    for (let i = 0; i < 5; i++) {
      script = [{ text: 'ok' }];
      const j = await until(u, (await ask(u, d.id, 'Redesign all titles')).id);
      assert.deepEqual([j.free, j.minutes, asked.at(-1).model], [true, 0, DEFAULT_AI_EDITOR.watchModel]);
    }
    assert.equal(usedBy(u), 0);
    script = [{ text: 'ok' }];
    const j = await until(u, (await ask(u, d.id, 'Title bigger')).id);
    assert.deepEqual([j.free, j.minutes], [false, 0.5]);
  });
  await check('Auto moves up to the smart model once; Quick never does', async () => {
    const u = await person(), d = await project(u);
    script = [{ text: 'TOO_HARD' }, bigger, { text: 'Done now.' }];
    let j = await until(u, (await ask(u, d.id, 'Title bigger')).id);
    assert.deepEqual(asked.map((a) => a.model), [DEFAULT_AI_EDITOR.watchModel, DEFAULT_AI_EDITOR.planModel, DEFAULT_AI_EDITOR.planModel]);
    assert.deepEqual([j.reply, j.smart], ['Done now.', true]);
    asked.length = 0;
    script = [{ text: 'TOO_HARD' }];
    j = await until(u, (await ask(u, d.id, 'Title bigger', { mode: 'quick' })).id);
    assert.equal(asked.length, 1);
    assert.doesNotMatch(j.reply, /TOO_HARD/);
  });
  await check('one user has a limit for the day', async () => {
    const u = await person('business'), d = await project(u);
    await prisma.aiRequest.create({ data: { userId: u.id, projectId: d.id, status: 'done', text: 'x', cost: DEFAULT_AI_EDITOR.userDailyDollars, hidden: true } });
    await assert.rejects(ask(u, d.id, 'more'), /tomorrow/);
  });
  await check('a request the server lost is shown as stopped, not done again', async () => {
    const u = await person(), d = await project(u);
    const row = await prisma.aiRequest.create({ data: { userId: u.id, projectId: d.id, status: 'working', text: 'x', changed: 1, checkpoint: 'c1', minutes: 0, updatedAt: new Date(Date.now() - 200_000) } });
    const j = await assistJob(u.id, row.id);
    assert.deepEqual([j.status, j.checkpoint], ['stopped', 'c1']);
    assert.equal(asked.length, 0);
  });
  await check('the open composition and what is selected reach the model', async () => {
    const u = await person(), d = await project(u);
    script = [{ text: 'ok' }];
    await until(u, (await ask(u, d.id, 'Title bigger', { comp: 'cp_1', selected: ['c_title'], time: 2.5, range: [1, 3] })).id);
    assert.match(asked[0].input[0].content[0].text, /2\.5 s\. Selected clips: c_title\. Open composition: comp_id "cp_1".*1 to 3 s/);
  });
}

async function live() {
  // a check that is true before anything was done says nothing
  for (const [i, [, text, good, at]] of REQUESTS.entries()) { const d = advert(); let already = false; try { already = !at.same && !!good(d, d, ''); } catch { /* fine */ } if (already) console.log(`(the check of ${i + 1}, "${text}", is true from the start)`); }
  // Google's limit of calls a minute
  const gap = 60_000 / (Number(flag('rpm')) || 600), real = globalThis.fetch;
  let next = 0;
  globalThis.fetch = async (...a) => { const at = Math.max(Date.now(), next); next = at + gap; await new Promise((r) => setTimeout(r, at - Date.now())); return real(...a); };
  const mode = flag('mode') || 'auto', only = flag('only')?.split(',').map(Number), limit = Number(flag('limit')) || 500;
  const rows = [];
  let rupees = 0;
  const todo = [...REQUESTS.entries()].filter(([i, [where]]) => (!only || only.includes(i + 1)) && (!flag('where') || flag('where') === where));
  const one = async ([i, [where, text, good, at]]) => {
    const u = await person('business'), before = await project(u), from = Date.now();
    const { id } = await ask(u, before.id, text, { mode, selected: at.selected || [], time: at.time || 0 });
    const timer = setInterval(() => goOn(u.id, id), 200);
    const j = await until(u, id).finally(() => clearInterval(timer));
    await new Promise((r) => setTimeout(r, 30));
    const row = tables.aiRequest.find((r) => r.id === id), after = docOf(u, before.id);
    let ok = false;
    try { ok = j.status === 'done' && same(after, before) === !!at.same && !!good(after, before, j.reply); } catch (err) { j.reply += ` [check: ${err.message}]`; }
    rupees += row.cost * 88;
    rows.push({ n: i + 1, where, text, ok, smart: j.smart, status: j.status, rounds: row.rounds, read: row.read, again: row.again, written: row.written, rupees: row.cost * 88, minutes: j.minutes, seconds: Math.round((Date.now() - from) / 1000), reply: j.reply || j.error, steps: j.steps.map((s) => s.text) });
    const r = rows.at(-1);
    console.log(`${ok ? 'ok  ' : 'BAD '} ${r.n} ${where} ${j.smart ? 'smart' : 'quick'} ${r.rounds} steps, ${Math.round((r.again / r.read) * 100) || 0}% again, ₹${r.rupees.toFixed(2)}, ${r.minutes} min, ${r.seconds}s | ${text} | ${r.reply.replace(/\n/g, ' ').slice(0, 160)}`);
    if (!ok) console.log(`       did: ${r.steps.join('; ')}`);
  };
  // several side by side: each has its own user and project
  await Promise.all(Array.from({ length: 4 }, async () => { while (todo.length && rupees < limit) await one(todo.shift()); }));
  if (todo.length) console.log(`stopped at ${rupees.toFixed(0)} rupees, ${todo.length} not asked`);
  for (const [name, list] of [['basic', rows.filter((r) => r.where === 'basic')], ['advanced', rows.filter((r) => r.where === 'advanced')], ['quick', rows.filter((r) => !r.smart)], ['smart', rows.filter((r) => r.smart)], ['all', rows]]) {
    const sum = (k) => list.reduce((s, r) => s + r[k], 0);
    if (list.length) console.log(`${name}: ${list.filter((r) => r.ok).length} of ${list.length} right, ₹${sum('rupees').toFixed(1)} for ${sum('minutes')} min (₹${(sum('rupees') / sum('minutes')).toFixed(2)} a minute), ${Math.round((sum('again') / sum('read')) * 100)}% read again, ${(sum('seconds') / list.length).toFixed(0)} s each`);
  }
  if (typeof flag('out') === 'string') writeFileSync(flag('out'), JSON.stringify(rows, null, 1));
}
