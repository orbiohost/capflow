// Checks the Assistant of the Studio (lib/ai/assistant.js) without a database.
//
//   npm run check:assistant             money, limits and what it may touch, with a stand-in for both models
//   npm run check:assistant -- --live   40 everyday requests sent to the real Lune and Gemini (costs money)
//        [--mode auto|lite|high] [--only 3,7] [--where basic|advanced] [--limit rupees] [--rpm 14] [--out file.json]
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
      const lune = req.url.includes('/chat/completions'), q = { ...JSON.parse(body), lune };
      asked.push(q);
      const next = script.shift() || { text: 'Done.' }, a = typeof next === 'function' ? await next(q) : next;
      if (a.status) { res.statusCode = a.status; return res.end(a.body || '{}'); }
      res.setHeader('Content-Type', 'application/json');
      if (lune) {
        const message = a.calls ? { content: null, tool_calls: a.calls.map(([name, args], i) => ({ id: `f${asked.length}_${i}`, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } })) } : { content: a.text };
        const read = a.read ?? 1000, written = a.written ?? 100;
        return res.end(JSON.stringify({ choices: [{ message }], usage: { prompt_tokens: read, completion_tokens: written, total_tokens: read + written } }));
      }
      res.end(JSON.stringify({
        steps: a.calls ? [...(a.say ? [{ type: 'model_output', content: [{ type: 'text', text: a.say }] }] : []), ...a.calls.map(([name, args], i) => ({ type: 'function_call', id: `f${asked.length}_${i}`, name, arguments: args }))] : [{ type: 'model_output', content: [{ type: 'text', text: a.text }] }],
        usage: { total_input_tokens: a.read ?? 1000, total_cached_tokens: a.again ?? 0, total_output_tokens: a.written ?? 100 },
      }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.GEMINI_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.GEMINI_API_KEY = 'check';
  process.env.CUEITO_BASE_URL = process.env.GEMINI_BASE_URL;
  process.env.CUEITO_API_KEY = 'check';
}
await import('./load-env.js');

const { prisma } = await import('../src/db.js');
const { tables, table } = memoryDb();
for (const name of ['user', 'plan', 'appSetting', 'setting', 'aiEdit', 'aiRequest', 'aiSpend', 'usageEvent', 'studioProject', 'studioCheckpoint', 'studioMedia', 'storageFile', 'project', 'folder', 'file', 'aiSkill', 'brandKit', 'brandAsset', 'reelTemplate', 'studioShare', 'studioMember', 'studioComment', 'job']) Object.defineProperty(prisma, name, { value: table(name), configurable: true });
// what the database fills in by itself
const requests = prisma.aiRequest;
Object.defineProperty(prisma, 'aiRequest', { value: { ...requests, create: (q) => requests.create({ data: { status: 'working', hidden: false, undone: false, changed: 0, credits: 0, cost: 0, updatedAt: new Date(), ...q.data } }) } });
// a project is found by its two keys together
const projects = prisma.studioProject;
const flat = (w) => w.userId_clientId || w;
Object.defineProperty(prisma, 'studioProject', { value: { ...projects, findUnique: (q) => projects.findUnique({ ...q, where: flat(q.where) }), update: (q) => projects.update({ ...q, where: flat(q.where) }) } });

const { DEFAULT_PLANS } = await import('@framity/shared');
const { advert, REQUESTS, same } = await import('./assistant-requests.js');
const { assistJob, fits, forget, goOn, markUndone, refused, startAssist, stopAssist, talkOf, toolList } = await import('../src/lib/ai/assistant.js');
const { heldOf, creditsFor } = await import('../src/lib/ai/credits.js');
const { setPauseUnit } = await import('../src/lib/ai/gemini.js');
const { wakeLune } = await import('../src/lib/ai/lune.js');
const { LITE_TOOLS, listOf, nameClips, stageOf } = await import('../src/lib/ai/lite.js');
const { NOTES_MOST, NOTES_SHORT, notesIn, notesText } = await import('../src/lib/designNotes.js');
const { costOf } = await import('../src/lib/ai/spend.js');
const { DEFAULT_AI_EDITOR, GOOGLE_MODEL, getAiEditor, saveAiEditor } = await import('../src/lib/settings.js');
const { TOOLS_BY_NAME } = await import('../src/lib/mcp/tools.js');
const { startTrial, trialNow } = await import('../src/lib/ai/skills/trial.js');
const { edit: editDoc } = await import('../src/lib/mcp/edit.js');
const { HttpError } = await import('../src/lib/errors.js');
const { makeClip, makeTrack, newProject } = await import('@framity/shared/studio/model');
const { ownSkill } = await import('../src/lib/ai/skills/store.js');

for (const p of DEFAULT_PLANS) await prisma.plan.create({ data: p });
let n = 0;
async function person(plan = 'plus', used = 0) {
  const id = `u${++n}`;
  await prisma.user.create({ data: { id, plan, role: 'user', creditsUsed: used, bonusCredits: 0, topupCredits: 0, usageResetAt: new Date(), trialEndsAt: null } });
  return { id };
}
async function project(user, doc = advert()) {
  await prisma.studioProject.create({ data: { userId: user.id, clientId: doc.id, name: doc.name, version: 1, clipCount: doc.clips.length, doc: JSON.stringify(doc), settings: JSON.stringify(doc.settings), docUpdatedAt: new Date() } });
  return doc;
}
const docOf = (user, id) => JSON.parse(tables.studioProject.find((p) => p.userId === user.id && p.clientId === id).doc);
const usedBy = (user) => tables.user.find((u) => u.id === user.id).creditsUsed;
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
    wakeLune();
    try { await fn(); console.log(`ok    ${name}`); } catch (err) { process.exitCode = 1; console.error(`FAIL  ${name}\n      ${String(err.stack || err.message).split('\n').slice(0, 6).join('\n      ')}`); }
  };
  const small = { calls: [['place', { clips: ['t1'], size: 1.15 }]] }, bigger = { calls: [['update_clip', { clip_id: 'c_title', transform: { scale: 1.15 } }]] };
  const HIGH = { mode: 'high' }, scaleOf = (u, id) => docOf(u, id).clips.find((c) => c.id === 'c_title').transform.scale;
  // tokens that cost so many credits
  const dollars = (credits) => ((credits - 0.01) * DEFAULT_AI_EDITOR.rupeesPerCredit) / 96;
  const lite = (credits) => ({ read: Math.round((dollars(credits) / DEFAULT_AI_EDITOR.liteIn) * 1e6), written: 0 });
  const high = (credits) => ({ read: Math.round((dollars(credits) / DEFAULT_AI_EDITOR.googleIn) * 1e6), written: 0 });

  await check('credits are whole, never less than one', () => {
    const rate = { rupeesPerCredit: 0.2, usdToInr: 96 };
    assert.deepEqual([1e-9, dollars(1), dollars(1.5), dollars(3)].map((d) => creditsFor(d, rate)), [1, 1, 2, 3]);
  });
  await check('text Google still had is counted at its own price', () => {
    const usage = { total_input_tokens: 1e6, total_cached_tokens: 8e5, total_output_tokens: 0 };
    assert.ok(Math.abs(costOf(GOOGLE_MODEL, usage, DEFAULT_AI_EDITOR) - (0.2 * 1.5 + 0.8 * 0.15)) < 1e-9);
  });
  await check('every tool it may use exists, and the list in front of the model stays short', () => {
    assert.ok(JSON.stringify(toolList()).length < 48_000, `${JSON.stringify(toolList()).length} characters`);
    assert.ok(JSON.stringify(LITE_TOOLS).length < 18_000, `Lite: ${JSON.stringify(LITE_TOOLS).length} characters`);
    for (const t of toolList()) assert.ok(TOOLS_BY_NAME.has(t.name) || ['find_tools', 'use_tool'].includes(t.name), t.name);
  });
  await check('forbidden tools are refused: directly, through use_tool, inside a batch, and both', () => {
    for (const bad of ['run_script', 'create_project', 'duplicate_project', 'list_projects', 'request_export', 'add_media', 'get_upload_link', 'import_figma', 'restore_checkpoint', 'use_tool', 'nothing']) {
      const batch = { edits: [{ tool: 'add_text', args: {} }, { tool: bad, args: {} }] };
      if (bad !== 'use_tool') assert.ok(refused({ name: bad, args: {} }), bad);
      assert.ok(refused({ name: 'use_tool', args: { tool: bad, args: {} } }), `use_tool ${bad}`);
      assert.ok(refused({ name: 'use_tool', args: { tool: bad, args: '{}' } }), `use_tool ${bad} as text`);
      assert.ok(refused({ name: 'batch_edit', args: batch }), `batch ${bad}`);
      assert.ok(refused({ name: 'use_tool', args: { tool: 'batch_edit', args: JSON.stringify(batch) } }), `use_tool batch ${bad}`);
    }
    for (const good of ['add_shape', 'set_mask', 'add_music', 'batch_edit']) assert.equal(refused({ name: 'use_tool', args: { tool: good, args: {} } }), '', good);
  });
  await check('everyday words go to Lite, large ones to High', () => {
    for (const t of ['Make the title yellow', 'Delete this', 'Price ko 699 kar do', 'Music thoda kam karo']) assert.equal(fits(t), 'lite', t);
    for (const t of ['Redesign all titles', 'Sab titles ko ek jaisa karo', 'Sync the cuts to the beat', 'Restyle this']) assert.equal(fits(t), 'high', t);
  });
  await check('a change is made, charged once, saved, and holds nothing afterwards', async () => {
    const u = await person(), d = await project(u);
    script = [small, { text: 'The title is bigger.' }];
    const j = await until(u, (await ask(u, d.id, 'Title bigger')).id);
    assert.equal(j.status, 'done', j.error);
    assert.equal(j.reply, 'The title is bigger.');
    assert.equal(docOf(u, d.id).clips.find((c) => c.id === 'c_title').transform.scale, 1.15);
    assert.ok(j.checkpoint);
    assert.deepEqual([j.credits, j.model, usedBy(u)], [1, 'lite', 1]);
    assert.deepEqual(asked.map((a) => [a.model, a.lune]), [['lune', true], ['lune', true]]);
    assert.match(asked[1].messages.at(-1).content, /now: t1: text "Diwali Sale".*92 px/);
    assert.equal(tables.usageEvent.at(-1).model, 'lite');
    assert.equal(heldOf(u.id), 0);
    await new Promise((r) => setTimeout(r, 30));
    const [row] = tables.aiRequest.filter((r) => r.userId === u.id);
    assert.deepEqual([row.status, row.credits, row.changed, row.read], ['done', 1, 1, 2000]);
    assert.equal((await talkOf(u.id, d.id)).length, 1);
    await forget(u.id, d.id);
    assert.equal((await talkOf(u.id, d.id)).length, 0);
  });
  await check('another project can not be touched, whatever the model says', async () => {
    const u = await person(), d = await project(u), other = await project(u);
    script = [{ calls: [['update_clip', { project_id: other.id, clip_id: 'c_title', transform: { scale: 3 } }]] }, { text: 'ok' }];
    await until(u, (await ask(u, d.id, 'Title bigger', HIGH)).id);
    assert.equal(docOf(u, other.id).clips.find((c) => c.id === 'c_title').transform.scale, 1);
    const stranger = await person();
    await assert.rejects(ask(stranger, d.id, 'hello'), /not found/i);
    const mine = tables.aiRequest.find((r) => r.userId === u.id);
    await assert.rejects(assistJob(stranger.id, mine.id), /not known/);
  });
  await check('two at once can not spend the same credits', async () => {
    const u = await person('plus', 945), [a, b, c] = [await project(u), await project(u), await project(u)];
    let go;
    const wait = new Promise((r) => (go = r));
    script = [async () => { await wait; return { text: 'CANNOT ok' }; }];
    const first = await ask(u, a.id, 'Title bigger');
    await assert.rejects(ask(u, a.id, 'again'), /still being made/);
    await assert.rejects(ask(u, b.id, 'Title bigger'), /no credits left/);
    go();
    await until(u, first.id);
    script = [small, { text: 'ok' }];
    await until(u, (await ask(u, c.id, 'Title bigger')).id);
    assert.equal(usedBy(u), 946);
  });
  await check('High asks above 40 credits; no means stop, and only what was used is taken', async () => {
    const u = await person(), d = await project(u);
    script = [{ ...bigger, ...high(25) }, { text: 'never' }];
    const { id } = await ask(u, d.id, 'Title bigger', HIGH);
    const q = await until(u, id, (j) => j.status === 'ask');
    assert.deepEqual(q.ask, { used: 25, most: 100 });
    assert.equal(asked.length, 1);
    stopAssist(u.id, id);
    const j = await until(u, id);
    assert.deepEqual([j.status, j.credits, j.model, usedBy(u), asked.length], ['stopped', 25, 'high', 25, 1]);
  });
  await check('yes goes on, and nothing takes more than 100 credits', async () => {
    const u = await person(), d = await project(u);
    script = Array.from({ length: 12 }, () => ({ ...bigger, ...high(25) }));
    const { id } = await ask(u, d.id, 'Title bigger', HIGH);
    await until(u, id, (j) => j.status === 'ask');
    goOn(u.id, id);
    const j = await until(u, id);
    assert.equal(j.status, 'done');
    assert.ok(j.credits <= 100 && j.credits >= 75, `${j.credits}`);
    assert.equal(usedBy(u), j.credits);
    assert.match(JSON.stringify(asked.at(-1).input.at(-1)), /no more steps/);
  });
  await check('Lite never takes more than 8 credits, and stops after 6 steps', async () => {
    const u = await person(), d = await project(u);
    script = [{ ...small, ...lite(30) }, { text: 'ok' }];
    let j = await until(u, (await ask(u, d.id, 'Title bigger')).id);
    assert.deepEqual([j.credits, usedBy(u)], [8, 8]);
    asked.length = 0;
    script = Array.from({ length: 9 }, () => small);
    j = await until(u, (await ask(u, d.id, 'Title bigger', { mode: 'lite' })).id);
    assert.deepEqual([asked.length, j.status], [7, 'done']);
  });
  await check('with 1 credit left it can take no more than that', async () => {
    const u = await person('plus', 949), d = await project(u);
    await assert.rejects(ask(u, d.id, 'Title bigger', HIGH), /at least 10/);
    script = [{ ...small, ...lite(4) }, { text: 'ok' }];
    const j = await until(u, (await ask(u, d.id, 'Title bigger')).id);
    assert.deepEqual([j.credits, usedBy(u)], [1, 950]);
    await assert.rejects(ask(u, d.id, 'more'), /no credits left/);
  });
  await check('a failure on our side costs nothing', async () => {
    const u = await person(), d = await project(u);
    script = [bigger, ...Array.from({ length: 8 }, () => ({ status: 503 }))];
    const j = await until(u, (await ask(u, d.id, 'Title bigger', HIGH)).id);
    assert.deepEqual([j.status, j.credits, usedBy(u), heldOf(u.id)], ['failed', 0, 0, 0]);
    assert.match(j.error, /still there/);
    assert.ok(j.checkpoint);
  });
  await check('Google\'s spending cap: one question, no waiting, nothing charged', async () => {
    const u = await person(), d = await project(u), from = asked.length;
    const cap = { status: 429, body: '{"error":{"message":"Your project has exceeded its monthly spending cap."}}' };
    script = Array(6).fill(cap); // (High once, Lune three times, Google in its place once)
    const j = await until(u, (await ask(u, d.id, 'Title bigger', HIGH)).id);
    assert.deepEqual([j.status, j.credits, usedBy(u), heldOf(u.id), asked.length - from], ['failed', 0, 0, 0, 5]);
    script = [];
  });
  await check('Google away: Lune Lite does what was asked of High, at its own price, and says so', async () => {
    const u = await person(), d = await project(u);
    script = [{ status: 429, body: '{"error":{"message":"Your project has exceeded its monthly spending cap."}}' }, small, { text: 'The title is bigger.' }];
    const j = await until(u, (await ask(u, d.id, 'Title bigger', HIGH)).id);
    assert.deepEqual(asked.map((a) => a.model), [GOOGLE_MODEL, 'lune', 'lune']);
    assert.deepEqual([j.status, j.model, j.credits, scaleOf(u, d.id)], ['done', 'lite', 1, 1.15]);
    assert.match(j.reply, /bigger\. \(Lune High is not available/);
  });
  await check('only Gemini 3.8 Flash at Google, whatever names were saved before', async () => {
    await saveAiEditor({ planModel: 'gemini-helium', watchModel: 'gemini-3.5-flash-lite', liteModel: 'gemini-3.7-flash' });
    const s = await getAiEditor();
    assert.deepEqual([s.liteModel, s.planModel, s.watchModel], ['gemini-3.8-flash', undefined, undefined]);
    const u = await person(), d = await project(u);
    script = [small, { text: 'ok' }];
    const j = await until(u, (await ask(u, d.id, 'Title bigger')).id);
    assert.deepEqual([asked.map((a) => a.model), j.model], [['gemini-3.8-flash', 'gemini-3.8-flash'], 'lite']);
    await saveAiEditor({ liteModel: 'lune' });
  });
  await check('both models get the canvas, the layers and every clip with its place', async () => {
    for (const mode of ['lite', 'high']) {
      const u = await person(), d = await project(u);
      script = [{ text: 'CANNOT no' }];
      await until(u, (await ask(u, d.id, 'x', { mode, time: 6 })).id);
      const said = JSON.stringify(asked.at(-1).messages || asked.at(-1).input), n = (lite, high) => (mode === 'lite' ? lite : high);
      assert.match(said, /Canvas: 1080 x 1920 px/);
      assert.ok(said.includes(`Layers, front to back: `) && said.indexOf(n('t4', 'c_end')) > 0, said.slice(0, 600));
      assert.match(said, /below the middle: x 0, y 0\.2 \(left -?[\d.]+, right [\d.]+, top [\d.]+, bottom [\d.]+\)/);
      assert.match(said, /fills the canvas/);
    }
  });
  await check('what it could not do is free', async () => {
    const u = await person(), d = await project(u);
    for (const mode of ['lite', 'high']) {
      script = [{ text: 'CANNOT: I can not export the video.' }];
      const j = await until(u, (await ask(u, d.id, 'Export it', { mode })).id);
      assert.deepEqual([j.status, j.credits, j.reply], ['done', 0, 'I can not export the video.']);
    }
    assert.equal(usedBy(u), 0);
  });
  await check('Free has Lune Lite only, also when the browser asks for High', async () => {
    const u = await person('free'), d = await project(u);
    await assert.rejects(ask(u, d.id, 'Title bigger', HIGH), (e) => e.status === 403 && e.data?.code === 'UPGRADE' || /every paid plan/.test(e.message));
    script = [{ text: 'TOO_HARD' }];
    const j = await until(u, (await ask(u, d.id, 'Redesign the whole video')).id);
    assert.deepEqual([asked.length, asked[0].model, j.credits, j.needsHigh], [1, 'lune', 0, true]);
    assert.equal(usedBy(u), 0);
  });
  await check('Auto moves up to High once, and what Lite tried is on us; Lite alone never does', async () => {
    const u = await person(), d = await project(u);
    script = [{ text: 'TOO_HARD', ...lite(5) }, { ...bigger, ...high(3) }, { text: 'Done now.', ...high(2) }];
    let j = await until(u, (await ask(u, d.id, 'Title bigger')).id);
    assert.deepEqual(asked.map((a) => a.model), ['lune', GOOGLE_MODEL, GOOGLE_MODEL]);
    assert.deepEqual([j.reply, j.model, j.credits], ['Done now.', 'high', 5]);
    asked.length = 0;
    script = [{ text: 'TOO_HARD' }];
    j = await until(u, (await ask(u, d.id, 'Title bigger', { mode: 'lite' })).id);
    assert.equal(asked.length, 1);
    assert.doesNotMatch(j.reply, /TOO_HARD/);
  });
  await check('"done" without a change is not believed', async () => {
    const u = await person(), d = await project(u);
    script = [{ text: 'The title is bigger.' }, small, { text: 'Now it is.' }];
    const j = await until(u, (await ask(u, d.id, 'Title bigger')).id);
    assert.match(asked[1].messages.at(-1).content, /Nothing has changed/);
    assert.deepEqual([j.reply, scaleOf(u, d.id)], ['Now it is.', 1.15]);
  });
  await check('when Lune is away, Google\'s model does it under the same name and rules', async () => {
    const u = await person('free'), d = await project(u);
    script = [small, { status: 500 }, { calls: [['change_text', { clips: ['t1'], color: '#ffff00' }]] }, { text: 'ok' }];
    const j = await until(u, (await ask(u, d.id, 'Title bigger and yellow')).id);
    assert.deepEqual(asked.map((a) => a.model), ['lune', 'lune', GOOGLE_MODEL, GOOGLE_MODEL]);
    assert.match(JSON.stringify(asked[2].input), /began and did this/);
    assert.deepEqual([j.model, scaleOf(u, d.id), docOf(u, d.id).clips.find((c) => c.id === 'c_title').text.color], ['lite', 1.15, '#ffff00']);
    assert.ok(j.credits <= 8);
  });
  await check('wrong names are put right, unclear ones are answered with the list', async () => {
    const u = await person(), d = await project(u);
    script = [{ calls: [['place', { clips: ['Diwali Sale'], size: 1.15 }], ['place', { clips: ['t9'], size: 2 }], ['change_text', '{broken'], ['delete_clips', { clips: ['c_end'] }]] }, { text: 'ok' }];
    const j = await until(u, (await ask(u, d.id, 'Title bigger')).id);
    assert.equal(j.status, 'done', j.error);
    const said = asked[1].messages.filter((m) => m.role === 'tool').map((m) => m.content);
    assert.match(said[1], /There is no clip "t9".*t1 "Diwali Sale"/);
    assert.match(said[2], /not readable/);
    assert.match(said[3], /gone: t/);
    assert.equal(docOf(u, d.id).clips.some((c) => c.id === 'c_end'), false);
  });
  const lites = [
    ['change_text', { clips: ['texts'], font: 'Poppins', box: '#ff0000', comes_in: 'bounce' }, (d) => d.clips.filter((c) => c.kind === 'text').every((c) => c.text.font === 'Poppins' && c.text.background && c.text.anim.in === 'bounce')],
    ['add_text', { words: 'Free delivery', from: 5, to: 10, place: 'bottom' }, (d) => d.clips.some((c) => c.text?.content === 'Free delivery' && c.start === 5 && c.duration === 5 && c.transform.y > 0.1)],
    ['set_time', { clip: 'v3', length: 3 }, (d) => Math.abs(d.clips.find((c) => c.id === 'c_c').duration - 3) < 0.01],
    ['split', { clips: ['v2'], at: 7 }, (d) => d.clips.filter((c) => c.kind === 'video').length === 4],
    ['swap', { first: 'v1', second: 'v2' }, (d) => ['c_b', 'c_a', 'c_c'].map((id) => d.clips.find((c) => c.id === id).start).join() === '0,5,10'],
    ['swap', { first: 'v1', second: 'v3' }, (d) => ['c_c', 'c_b', 'c_a'].map((id) => d.clips.find((c) => c.id === id).start).join() === '0,5,10'],
    ['sound', { clips: ['a1'], volume: 0.5, fade_out: 2 }, (d) => { const a = d.clips.find((c) => c.id === 'c_song').audio; return a.volume === 0.5 && a.fadeOut === 2; }],
    ['sound', { clips: ['v2'], mute: true }, (d) => d.clips.find((c) => c.id === 'c_b').audio.volume === 0],
    ['speed', { clips: ['v2'], speed: 0.5 }, (d) => d.clips.find((c) => c.id === 'c_b').speed === 0.5],
    ['look', { clips: ['videos'], filter: 'bw' }, (d) => d.clips.filter((c) => c.kind === 'video').every((c) => c.color.filter === 'bw')],
    ['transition', { style: 'dissolve' }, (d) => d.clips.filter((c) => c.transitionIn).length === 2],
    ['effect', { clips: ['t1'], effect: 'glow' }, (d) => d.clips.find((c) => c.id === 'c_title').gfx?.[0]?.type === 'glow'],
    ['effect', { clips: ['v1'], effect: 'blur' }, (d) => d.clips.find((c) => c.id === 'c_a').effects[0].type === 'blur'],
    ['animate', { clips: ['videos'], what: 'size', from: 1, to: 1.2 }, (d) => d.clips.filter((c) => c.kind === 'video').every((c) => c.keyframes.scale?.length === 2)],
    ['animate', { clips: ['t3'], what: 'size', points: [{ at: 6, value: 1 }, { at: 6.2, value: 1.3 }, { at: 6.5, value: 1 }], ease: 'overshoot' }, (d) => { const k = d.clips.find((c) => c.id === 'c_price').keyframes.scale; return k.length === 3 && Math.abs(k[0].t - 0.5) < 0.01 && k[1].v === 1.3; }],
    ['animate', { clips: ['t1'], what: 'y', from: 0.3, start: 0, end: 1 }, (d) => { const k = d.clips.find((c) => c.id === 'c_title').keyframes.y; return k[0].v === 0.3 && Math.abs(k[1].v + 0.3) < 0.001; }],
    ['animate', { clips: ['t3'], what: 'size', to: 1.3, start: 6, back: 6.5 }, (d) => { const k = d.clips.find((c) => c.id === 'c_price').keyframes.scale; return k.map((x) => x.v).join() === '1,1.3,1' && k[0].t === 0.5 && k[2].t === 1; }],
    ['animate', { clips: ['t3'], what: 'turn_3d', from: 0, to: 360 }, (d) => { const c = d.clips.find((x) => x.id === 'c_price'); return c.keyframes.ry?.length === 2 && c.threeD; }],
    ['animate', { clips: ['videos'], what: 'size', from: 1, to: 1.2, start: 0, end: 5 }, (d) => d.clips.filter((c) => c.kind === 'video').every((c) => c.keyframes.scale?.length === 2)],
    ['add_shape', { kind: 'star', color: '#ffcc00', from: 1, to: 4, place: 'top right', spins: true }, (d) => { const c = d.clips.find((x) => x.kind === 'shape'); return c.transform.x > 0.2 && c.duration === 3 && c.keyframes.rotation.length === 2; }],
    ['add_shape', { kind: 'roundRect', color: '#ff0000', behind: 't3' }, (d) => { const c = d.clips.find((x) => x.kind === 'shape'), at = (id) => d.tracks.findIndex((t) => t.id === d.clips.find((x) => x.id === id).trackId); return c.start === 5.5 && at(c.id) > at('c_price') && at(c.id) < at('c_a') && Math.abs(c.transform.y - 0.2) < 0.01; }],
    ['move_along', { clips: ['t3'], points: [{ at: 5.5, x: -0.4, y: 0.2 }, { at: 7, x: 0, y: -0.2 }, { at: 9, x: 0.4, y: 0.2 }] }, (d) => { const k = d.clips.find((c) => c.id === 'c_price').keyframes; return k.x.length === 3 && k.y.length === 3; }],
    ['add_graphic', { kind: 'counter', settings: { to: 500, label: 'Happy customers' }, from: 11, to: 14, place: 'top' }, (d) => { const c = d.clips.find((x) => x.kind === 'motion'); return c.motion.to === 500 && c.motion.prefix === '' && c.start === 11 && c.duration === 3 && c.transform.y < -0.2; }],
    ['place', { clips: ['t3'], next_to: 't2', side: 'below' }, (d) => { const y = (id) => d.clips.find((c) => c.id === id).transform.y; return y('c_price') > y('c_name') + 0.02 && y('c_price') < 0; }],
    ['layer', { clips: ['t1'], in_front_of: 'all' }, (d) => d.tracks.findIndex((t) => t.id === d.clips.find((c) => c.id === 'c_title').trackId) === 0],
    ['layer', { clips: ['t1'], behind: 'v1' }, (d) => { const at = (id) => d.tracks.findIndex((t) => t.id === d.clips.find((c) => c.id === id).trackId); return at('c_title') === at('c_a') + 1; }],
    ['layer', { clips: ['v2'], in_front_of: 't1' }, (d) => { const at = (id) => d.tracks.findIndex((t) => t.id === d.clips.find((c) => c.id === id).trackId); return at('c_b') < at('c_title') && at('c_b') < at('c_a'); }],
    ['layer', { clips: ['v2'], cut_out: 'circle' }, (d) => d.clips.find((c) => c.id === 'c_b').masks?.length === 1],
    ['layer', { clips: ['t3'], follows: 't2', mix: 'screen' }, (d) => { const c = d.clips.find((x) => x.id === 'c_price'); return c.parentId === 'c_name' && c.blend === 'screen'; }],
    ['video_shape', { shape: '1:1' }, (d) => d.settings.aspect === '1:1'],
    ['use_tool', { tool: 'add_layer_effect', args: { clip_id: 't1', type: 'glow' } }, (d) => d.clips.find((c) => c.id === 'c_title').gfx?.length === 1],
  ];
  for (const [name, args, good] of lites) {
    await check(`Lite: ${name} ${JSON.stringify(args)}`, async () => {
      const u = await person(), d = await project(u);
      script = [{ calls: [[name, args]] }, { text: 'ok' }];
      await until(u, (await ask(u, d.id, 'x', { mode: 'lite' })).id);
      assert.ok(good(docOf(u, d.id)), asked[1]?.messages.at(-1).content);
    });
  }
  // ---- jobs of several steps ----
  const typed = (doc) => { for (const m of doc.media) m.type ||= m.kind; return doc; };
  const track = TOOLS_BY_NAME.get('track_video'), reallyTrack = track.run;
  const withFace = async (found, fn) => {
    track.run = async (u, a) => {
      if (!found) throw new HttpError(409, 'No face found from that moment on');
      await editDoc(u, { project_id: a.project_id }, (doc) => { const c = doc.clips.find((x) => x.id === a.clip_id); c.masks = [{ id: 'face1', name: 'Face', mode: 'add', inverted: false, points: [[-0.1, -0.3], [0.1, -0.3], [0.1, -0.1]].map(([x, y]) => ({ x, y, ix: 0, iy: 0, ox: 0, oy: 0 })), feather: 12, opacity: 1, expansion: 0 }]; return {}; });
      return { message: 'Face mask tracked', mask: 'face1' };
    };
    try { await fn(); } finally { track.run = reallyTrack; }
  };
  const BLUR = 'Blur the face of the customer in the last clip';
  await check('Lite hides a face: a copy on top with the mask on the face, the clip itself stays as it is', () => withFace(true, async () => {
    const u = await person('pro27'), doc = typed(advert());
    Object.assign(doc.clips.find((c) => c.id === 'c_c'), { speed: 1.25, transitionIn: { type: 'dissolve', duration: 0.5 } });
    doc.clips.find((c) => c.id === 'c_c').transform.scale = 1.3;
    const d = await project(u, doc), was = structuredClone(d.clips.find((c) => c.id === 'c_c'));
    script = [{ calls: [['hide_face', { clips: ['v3'] }]] }, { text: 'Done.' }];
    const j = await until(u, (await ask(u, d.id, BLUR, { mode: 'lite' })).id), now = docOf(u, d.id), copy = now.clips.find((c) => c.name === 'Hidden face'), said = asked[1].messages.at(-1).content;
    assert.ok(asked[0].tools.some((t) => t.function.name === 'hide_face'));
    assert.ok(copy, said);
    assert.deepEqual(now.clips.find((c) => c.id === 'c_c'), was);
    assert.deepEqual([copy.start, copy.duration, copy.speed, copy.in, copy.transform.scale, copy.transitionIn, copy.audio.volume, copy.gfx[0].type, copy.masks[0].expansion], [was.start, was.duration, 1.25, was.in, 1.3, null, 0, 'gaussianBlur', 25]);
    const at = (c) => now.tracks.findIndex((t) => t.id === c.trackId), clip = (id) => now.clips.find((c) => c.id === id);
    assert.ok(at(copy) < at(clip('c_c')) && at(copy) > at(clip('c_end')), 'above the video, under the titles');
    assert.deepEqual(['c_a', 'c_b', 'c_c'].map((id) => clip(id).start), ['c_a', 'c_b', 'c_c'].map((id) => d.clips.find((c) => c.id === id).start));
    assert.equal(j.status, 'done');
    assert.match(said, /watch it once in full/);
  }));
  await check('no face found: everything is as before, nothing is blurred, and it is said', () => withFace(false, async () => {
    const u = await person('pro27'), d = await project(u, typed(advert()));
    script = [{ calls: [['hide_face', { clips: ['v3'] }]] }, { text: 'CANNOT I found no face in this clip.' }];
    const j = await until(u, (await ask(u, d.id, BLUR, { mode: 'lite' })).id), now = docOf(u, d.id);
    assert.deepEqual([now.clips, now.tracks], [d.clips, d.tracks]);
    assert.deepEqual([j.changed, j.credits, j.reply], [0, 0, 'I found no face in this clip.']);
    assert.match(asked[1].messages.at(-1).content, /No face found.*NOT hidden/);
  }));
  const reel = async (places) => {
    const doc = newProject('Offer'), main = doc.tracks.find((t) => t.main) || doc.tracks[0], top = makeTrack('video');
    doc.tracks.unshift(top);
    for (let i = 0; i < places; i++) doc.clips.push({ ...makeClip('placeholder', { start: i * 2, duration: 2 }), trackId: main.id });
    for (const [i, words] of ['YOUR TITLE', 'YOUR OFFER', 'YOUR PHONE'].entries()) { const c = { ...makeClip('text', { start: i * 2, duration: 2 }), trackId: top.id }; c.text.content = words; doc.clips.push(c); }
    tables.reelTemplate = tables.reelTemplate || [];
    tables.reelTemplate.length = 0;
    await prisma.reelTemplate.create({ data: { id: 'tpl', name: 'Shop offer', description: 'x', status: 'published', sortOrder: 0, published: JSON.stringify({ doc, media: {} }) } });
  };
  const REEL = 'Apply a trending reel template with my clips';
  await check('Lite fills a reel template, and is reminded of the example words', async () => {
    await reel(3);
    const u = await person('pro27'), d = await project(u, typed(advert()));
    script = [{ calls: [['use_template', {}]] }, { text: 'Done.' }, { calls: [['template_words', { words: ['Diwali Sale', '₹799 only', ''] }]] }, { text: 'The template is in.' }];
    const j = await until(u, (await ask(u, d.id, REEL, { mode: 'lite' })).id), all = JSON.stringify(docOf(u, d.id));
    assert.match(asked[1].messages.at(-1).content, /1\. "YOUR TITLE"/);
    assert.match(asked[2].messages.at(-1).content, /still shows its example words/);
    assert.ok(!/YOUR (TITLE|OFFER|PHONE)/.test(all) && !all.includes('"kind":"placeholder"') && all.includes('₹799 only'));
    assert.equal(j.reply, 'The template is in.');
  });
  await check('too few files for a template: nothing is added', async () => {
    await reel(5);
    const u = await person('pro27'), d = await project(u, typed(advert()));
    script = [{ calls: [['use_template', {}]] }, { text: 'CANNOT It needs 2 more videos.' }];
    await until(u, (await ask(u, d.id, REEL, { mode: 'lite' })).id);
    assert.ok(same(docOf(u, d.id), d));
    assert.match(asked[1].messages.at(-1).content, /import 2 more/);
    tables.reelTemplate.length = 0;
  });
  await check('Lite mixes the sound: music goes down under the voice, and never up', async () => {
    for (const [volume, then] of [[1, 0.4], [0.3, 0.18]]) {
      const u = await person('pro27'), doc = typed(advert());
      doc.clips.find((c) => c.id === 'c_song').audio.volume = volume;
      const d = await project(u, doc);
      script = [{ calls: [['mix_sound', { voice: ['v1'], music: ['a1'] }]] }, { text: 'Done.' }];
      await until(u, (await ask(u, d.id, 'Balance the sound, the music is too loud under the voice', { mode: 'lite' })).id);
      const song = docOf(u, d.id).clips.find((c) => c.id === 'c_song').audio, voice = docOf(u, d.id).clips.find((c) => c.id === 'c_a').audio;
      assert.deepEqual([song.volume, song.duck, song.role, voice.role, voice.enhance], [then, true, 'music', 'voice', true]);
    }
  });
  await check('the jobs are only in front of the model when the request needs them', async () => {
    const u = await person('pro27'), d = await project(u);
    script = [{ text: 'ok' }];
    await until(u, (await ask(u, d.id, 'Title bigger', { mode: 'lite' })).id);
    assert.ok(!asked[0].tools.some((t) => ['hide_face', 'use_template', 'mix_sound'].includes(t.function.name)));
  });
  const FEST = 'Make a festival offer for Diwali, flat 30% off';
  await check('a skill goes along with the words of the user, never with the rules or the tools', async () => {
    const u = await person('pro27'), d = await project(u);
    script = [{ text: 'ok' }];
    await until(u, (await ask(u, d.id, 'Title bigger', HIGH)).id);
    const plain = asked[0];
    asked.length = 0;
    script = [{ text: 'ok' }];
    const j = await until(u, (await ask(u, d.id, FEST, HIGH)).id);
    assert.deepEqual([asked[0].system_instruction, asked[0].tools], [plain.system_instruction, plain.tools]); // (or Google's discount is gone)
    assert.match(JSON.stringify(asked[0].input), /Festival offer.*festival \(needed\)/);
    assert.ok(!JSON.stringify(plain.input).includes('How our editors'));

    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(tables.aiRequest.find((r) => r.id === j.id).skills, ['festival-offer']);
  });
  await check('with ready-made steps the cheap model does the whole job in one call', async () => {
    const u = await person('pro27'), d = await project(u);
    script = [{ calls: [['use_skill', { skill: 'festival-offer', fill: { festival: 'Happy Diwali', offer: 'Flat 30% off', shop: 'Sharma', music: 'none' } }]] }, { text: 'Done.' }];
    const j = await until(u, (await ask(u, d.id, FEST)).id);
    assert.deepEqual([j.status, j.model], ['done', 'lite'], j.error);
    assert.equal(docOf(u, d.id).clips.length, 11, asked[1]?.messages.at(-1).content);
    assert.ok(JSON.stringify(docOf(u, d.id)).includes('Flat 30% off'));
    assert.ok(asked[0].tools.length < LITE_TOOLS.length, `${asked[0].tools.length} tools`);
  });
  await check('use_skill needs a skill that came along', async () => {
    const u = await person('pro27'), d = await project(u);
    script = [{ calls: [['use_skill', { skill: 'menu', fill: {} }]] }, { text: 'ok' }];
    await until(u, (await ask(u, d.id, 'Title bigger', HIGH)).id);
    assert.match(JSON.stringify(asked[1].input), /No skill came with this request/);
  });
  await check('an admin\'s test runs with and without the skill, costs nobody credits, and leaves nothing behind', async () => {
    const u = await person('pro27'), d = await project(u), before = JSON.stringify(docOf(u, d.id)), projectsBefore = tables.studioProject.length;
    const step = (q) => (JSON.stringify(q.messages).includes('"tool_calls"') ? { text: 'ok' } : small);
    script = [step, step, step, step];
    let t = await startTrial(u, { skill: { ...ownSkill('hook'), lite: 'A DRAFT TEXT' }, text: 'Stronger hook', mode: 'lite', projectId: d.id });
    await assert.rejects(startTrial(u, { skill: ownSkill('hook'), text: 'x', mode: 'lite', projectId: d.id }), /running already/);
    for (const end = Date.now() + 20_000; t.status === 'working' && Date.now() < end;) { await new Promise((r) => setTimeout(r, 50)); t = trialNow(t.id); }
    assert.equal(t.status, 'done', t.error);
    assert.deepEqual([t.with.changed, t.without.changed, t.with.credits > 0, usedBy(u)], [1, 1, true, 0]);
    assert.equal(asked.filter((a) => JSON.stringify(a.messages).includes('A DRAFT TEXT')).length, 2); // both steps of one side
    assert.equal(JSON.stringify(docOf(u, d.id)), before);
    assert.equal(tables.studioProject.length, projectsBefore);
    assert.equal((await talkOf(u.id, d.id)).length, 0);
    assert.equal(tables.aiRequest.filter((r) => r.userId === u.id && r.trial).length, 2);
    assert.equal(JSON.parse(tables.aiSkill.find((r) => r.id === 'hook').trials).length, 1);
    assert.equal(tables.usageEvent.filter((e) => e.userId === u.id).length, 0);
  });
  // ---- what it knows, what it writes down, and what it puts right ---
  const said = (d) => { d.captions = { ...d.captions, mediaId: 'm_b', segments: [{ id: 's1', start: 1, end: 2.4, text: 'This kurta is pure cotton', words: ['This', 'kurta', 'is', 'pure', 'cotton'].map((word, i) => ({ word, start: 1 + i * 0.28, end: 1.26 + i * 0.28 })) }] }; return d; };
  await check('both models get the speech in seconds of the video, word by word when it is named, and the part of the file a clip plays', async () => {
    for (const mode of ['lite', 'high']) {
      const u = await person(), d = said(advert());
      d.clips.find((c) => c.id === 'c_b').in = 0.5; d.markers = [{ id: 'k1', time: 7.5, label: 'Drop' }];
      d.clips.find((c) => c.id === 'c_c').start = 11;
      await project(u, d);
      script = [{ text: 'CANNOT no' }];
      await until(u, (await ask(u, d.id, 'Put a star when he says "pure cotton"', { mode, time: 6 })).id);
      const q = JSON.stringify(asked.at(-1).messages || asked.at(-1).input);
      assert.match(q, /5\.5 to 6\.88: \\"This kurta is pure cotton/, mode);
      assert.match(q, /Word by word: .*pure 6\.34-6\.6/, mode);
      assert.match(q, /plays 0\.5 to 5\.5 s of the file's 20 s/, mode);
      assert.match(q, /empty from 10 to 11 s/, mode);
      assert.match(q, /Markers: 7\.5 s \\"Drop\\"/, mode);
      assert.match(q, /1 s into (v2|c_b)/, mode);
      assert.match(q, /## Style/, mode);
    }
  });
  await check('a long video: the clips it is about in full, the others in short, none left out', () => {
    const d = advert(), main = d.tracks.find((t) => t.main).id;
    for (let i = 0; i < 60; i++) d.clips.push({ ...structuredClone(d.clips[0]), id: `c_x${i}`, trackId: main, start: 15 + i * 2, duration: 2, name: `Take ${i}` });
    const s = stageOf(d), list = listOf(s, nameClips(s, new Map()), { time: 100, selected: ['c_title'], text: 'make the price at 40 seconds red' });
    assert.match(list, /t1: text "Diwali Sale"; 0 to 4 s/);
    assert.match(list, /"Take 12"; 39 to 41 s/);
    assert.match(list, /in short.*video "Take 30" 75-77/);
    assert.equal((list.match(/Take \d+"/g) || []).length, 60);
  });
  await check('a decision goes to the design notes, not to the user, is read next time, and goes when undone', async () => {
    const u = await person(), d = await project(u);
    script = [small, { text: 'The title is bigger.\nNOTE: Titles are always yellow.' }];
    const j = await until(u, (await ask(u, d.id, 'Title bigger, and always yellow')).id);
    assert.equal(j.reply, 'The title is bigger.');
    script = [{ text: 'CANNOT no' }];
    await until(u, (await ask(u, d.id, 'x', { mode: 'lite' })).id);
    assert.match(JSON.stringify(asked.at(-1).messages), /## Decided\\n- Titles are always yellow/);
    await markUndone(u.id, j.id);
    assert.deepEqual(notesIn(tables.studioProject.find((p) => p.userId === u.id)).made, []);
  });
  await check('text cut off by the change is measured and put right once', async () => {
    const u = await person(), d = await project(u);
    script = [{ calls: [['place', { clips: ['t1'], size: 3 }]] }, { text: 'Bigger.' }, (q) => { assert.match(q.messages.at(-1).content, /Diwali Sale.*\(t1\).*cut off/); return { calls: [['place', { clips: ['t1'], size: 0.35 }]] }; }, { text: 'The title is bigger.' }];
    const j = await until(u, (await ask(u, d.id, 'Title bigger')).id);
    assert.deepEqual([j.reply, script.length, scaleOf(u, d.id)], ['The title is bigger.', 0, 1.05]);
  });
  await check('a large request shows its plan, and the plan stays with the conversation', async () => {
    const u = await person(), d = await project(u);
    script = [{ ...bigger, say: 'PLAN: 0 s: a bigger title\nPLAN: 5 s: the price in yellow' }, { text: 'Done, all of it.' }, { text: 'All titles match now.' }];
    const j = await until(u, (await ask(u, d.id, 'Redesign the whole video', HIGH)).id);
    assert.deepEqual(j.plan, ['0 s: a bigger title', '5 s: the price in yellow']);
    assert.ok(!/PLAN/.test(j.reply));
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual((await talkOf(u.id, d.id))[0].plan.length, 2);
  });
  await check('design notes: short, with every part, whatever the size of the project', () => {
    const d = advert();
    assert.match(notesText(d, { own: 'Always yellow titles', made: [], seen: { m_a: { about: 'x', shots: [{ from: 0, to: 9, what: 'a shop front' }] } } }), /Always yellow titles[\s\S]*0-5 s Shop front.mp4 \[c_a\]; shows a shop front/);
    for (let i = 0; i < 400; i++) d.clips.push({ ...structuredClone(d.clips[0]), id: `c_x${i}`, start: 15 + i * 2, duration: 2, name: `Take number ${i}` });
    const long = notesText(d, { own: 'x'.repeat(1500), made: Array.from({ length: 24 }, (_, i) => ({ id: String(i), text: `Decision ${i} ${'y'.repeat(140)}` })), seen: {} });
    assert.ok(long.length <= NOTES_MOST && /more parts/.test(long) && /Decision 23/.test(long), `${long.length}`);
    assert.ok(notesText(d, { own: '', made: [], seen: {} }, { max: NOTES_SHORT, parts: false }).length <= NOTES_SHORT);
  });

  await check('one user has a limit for the day', async () => {
    const u = await person('pro27'), d = await project(u);
    await prisma.aiRequest.create({ data: { userId: u.id, projectId: d.id, status: 'done', text: 'x', cost: DEFAULT_AI_EDITOR.userDailyDollars, hidden: true } });
    await assert.rejects(ask(u, d.id, 'more'), /tomorrow/);
  });
  await check('a request the server lost is shown as stopped, not done again', async () => {
    const u = await person(), d = await project(u);
    const row = await prisma.aiRequest.create({ data: { userId: u.id, projectId: d.id, status: 'working', text: 'x', changed: 1, checkpoint: 'c1', credits: 0, updatedAt: new Date(Date.now() - 200_000) } });
    const j = await assistJob(u.id, row.id);
    assert.deepEqual([j.status, j.checkpoint], ['stopped', 'c1']);
    assert.equal(asked.length, 0);
  });
  await check('the open composition and what is selected reach the model', async () => {
    const u = await person(), d = await project(u);
    script = [{ text: 'ok' }];
    await until(u, (await ask(u, d.id, 'Title bigger', { ...HIGH, comp: 'cp_1', selected: ['c_title'], time: 2.5, range: [1, 3] })).id);
    assert.match(asked[0].input[0].content[0].text, /2\.5 s\. Selected clips: c_title\. Open composition: comp_id "cp_1".*1 to 3 s/);
  });
}

async function live() {
  // a check that is true before anything was done says nothing
  for (const [i, [, text, good, at]] of REQUESTS.entries()) { const d = at.doc?.() || advert(); let already = false; try { already = !at.same && !!good(d, d, ''); } catch { /* fine */ } if (already) console.log(`(the check of ${i + 1}, "${text}", is true from the start)`); }
  // Google's limit of calls a minute
  const gap = 60_000 / (Number(flag('rpm')) || 600), real = globalThis.fetch;
  let next = 0;
  globalThis.fetch = async (...a) => { const at = Math.max(Date.now(), next); next = at + gap; await new Promise((r) => setTimeout(r, at - Date.now())); const res = await real(...a); if (process.argv.includes('--show')) res.clone().json().then((d) => d.choices?.[0]?.message?.tool_calls?.forEach((c) => console.log(`       call: ${c.function.name} ${c.function.arguments.slice(0, 400)}`))).catch(() => {}); return res; };
  const mode = flag('mode') || 'auto', only = flag('only')?.split(',').map(Number), limit = Number(flag('limit')) || 500;
  const rows = [];
  let rupees = 0;
  const todo = [...REQUESTS.entries()].filter(([i, [where]]) => (!only || only.includes(i + 1)) && (!flag('where') || flag('where') === where));
  const one = async ([i, [where, text, good, at]]) => {
    const u = await person('pro27'), before = await project(u, at.doc?.()), from = Date.now();
    if (at.notes) tables.studioProject.find((p) => p.userId === u.id).notes = at.notes;
    const { id } = await ask(u, before.id, text, { mode, selected: at.selected || [], time: at.time || 0 });
    const timer = setInterval(() => goOn(u.id, id), 200);
    const j = await until(u, id).finally(() => clearInterval(timer));
    await new Promise((r) => setTimeout(r, 30));
    const row = tables.aiRequest.find((r) => r.id === id), after = docOf(u, before.id);
    let ok = false;
    try { ok = j.status === 'done' && same(after, before) === !!at.same && !!good(after, before, j.reply); } catch (err) { j.reply += ` [check: ${err.message}]`; }
    rupees += row.cost * 96;
    rows.push({ n: i + 1, where, text, ok, high: j.model === 'high', stoodIn: row.model, status: j.status, rounds: row.rounds, read: row.read, again: row.again, written: row.written, rupees: row.cost * 96, credits: j.credits, seconds: Math.round((Date.now() - from) / 1000), reply: j.reply || j.error, steps: j.steps.map((s) => s.text) });
    const r = rows.at(-1);
    console.log(`${ok ? 'ok  ' : 'BAD '} ${r.n} ${where} ${row.model} ${r.rounds} steps, ${Math.round((r.again / r.read) * 100) || 0}% again, ₹${r.rupees.toFixed(2)}, ${r.credits} credits, ${r.seconds}s | ${text} | ${r.reply.replace(/\n/g, ' ').slice(0, 160)}`);
    if (!ok) console.log(`       did: ${r.steps.join('; ')}\n       now: ${after.tracks.map((x) => after.clips.filter((c) => c.trackId === x.id).map((c) => c.id).join(' ')).filter(Boolean).join(' / ')} ${JSON.stringify(after.clips.map((c) => [c.id, c.keyframes]).filter(([, k]) => Object.keys(k || {}).length)).slice(0, 500)}`);
  };
  // several side by side: each has its own user and project
  await Promise.all(Array.from({ length: 4 }, async () => { while (todo.length && rupees < limit) await one(todo.shift()); }));
  if (todo.length) console.log(`stopped at ${rupees.toFixed(0)} rupees, ${todo.length} not asked`);
  for (const [name, list] of [['basic', rows.filter((r) => r.where === 'basic')], ['advanced', rows.filter((r) => r.where === 'advanced')], ['sees', rows.filter((r) => r.where === 'sees')], ['lite', rows.filter((r) => !r.high)], ['high', rows.filter((r) => r.high)], ['all', rows]]) {
    const sum = (k) => list.reduce((s, r) => s + r[k], 0);
    if (list.length) console.log(`${name}: ${list.filter((r) => r.ok).length} of ${list.length} right, ₹${sum('rupees').toFixed(1)} for ${sum('credits')} credits (₹${(sum('rupees') / list.length).toFixed(2)} each, ${(sum('credits') / list.length).toFixed(1)} credits), ${Math.round((sum('again') / sum('read')) * 100)}% read again, ${(sum('seconds') / list.length).toFixed(0)} s each`);
  }
  if (typeof flag('out') === 'string') writeFileSync(flag('out'), JSON.stringify(rows, null, 1));
}
