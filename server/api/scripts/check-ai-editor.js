// Checks the product photos of an AI video without a database, storage or any paid service: which ones
// are cut out, what happens to a bad cutout, that nothing is paid for twice, and what the cards show.
//
//   npm run check:ai-editor
import assert from 'node:assert/strict';
import http from 'node:http';
import { memoryDb } from './memory-db.js';

const away = 'mongodb://127.0.0.1:1/ai-editor-check?serverSelectionTimeoutMS=300&connectTimeoutMS=300';
process.env.DATABASE_URL = away; // never the real database: an address nothing answers on
await import('./load-env.js');
process.env.DATABASE_URL = away;
const { default: sharp } = await import('sharp');

// ---- Cueito, but here: the colour in the middle of a photo says what it answers ---

const W = 1200, H = 900;
const flat = (color, w = W, h = H) => sharp({ create: { width: w, height: h, channels: 3, background: color } }).jpeg().toBuffer();
const clear = (parts) => sharp({ create: { width: W, height: H, channels: 4, background: '#0000' } }).composite(parts.map(([left, top, width, height]) => ({ input: { create: { width, height, channels: 4, background: '#c0392b' } }, left, top }))).webp().toBuffer();
const PHOTOS = {
  bottle: ['#ff0000', () => clear([[500, 200, 200, 400]])],
  person: ['#00ff00', () => clear([[400, 100, 400, 800]])], // down to the bottom edge
  empty: ['#0000ff', () => clear([])],
  halved: ['#ffff00', () => clear([[0, 100, 300, 500]])], // cut off at the left
  whole: ['#ff00ff', () => flat('#ff00ff')], // nothing removed
  broken: ['#00ffff', () => null],
};
const jpegs = Object.fromEntries(await Promise.all(Object.entries(PHOTOS).map(async ([k, [color]]) => [k, await flat(color)])));
const sent = [], asked = []; // photos, and questions to Lune
const cueito = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c)).on('end', async () => {
    if (req.url === '/v1/chat/completions') {
      asked.push(JSON.parse(Buffer.concat(chunks)));
      const scenes = [{ type: 'title', title: 'New cakes', seconds: 3 }, { type: 'contact', title: 'Order now', seconds: 3 }];
      const args = JSON.stringify({ style: 'promo', title: 'Cakes', language: 'en', products: [], questions: [], hooks: ['Look'], scenes, music: 'none', captions: false, cutout: 'auto', post: {} });
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ choices: [{ message: { content: null, tool_calls: [{ id: 'a', type: 'function', function: { name: 'answer', arguments: args } }] } }], usage: { prompt_tokens: 5000, completion_tokens: 900, total_tokens: 5900 } }));
    }
    const body = Buffer.concat(chunks), name = Object.keys(jpegs).find((k) => body.includes(jpegs[k]));
    sent.push(name);
    const file = req.url === '/v1/images/background-removal' && (await PHOTOS[name]?.[1]());
    res.statusCode = file ? 200 : 400;
    res.end(file || '{}');
  });
});
await new Promise((r) => cueito.listen(0, '127.0.0.1', r));
Object.assign(process.env, { CUEITO_API_KEY: 'check', CUEITO_BASE_URL: `http://127.0.0.1:${cueito.address().port}/v1`, GEMINI_API_KEY: 'check', GEMINI_BASE_URL: 'http://127.0.0.1:1' });

const { prisma } = await import('../src/db.js');
const { tables, table } = memoryDb();
const defaults = { aiEdit: { status: 'draft', progress: 0, tries: 0, cost: 0, minutes: 0, charged: false, free: false, hidden: false, parentId: null, claimedAt: null, prepStatus: 'done', updatedAt: new Date() } };
for (const name of ['user', 'plan', 'appSetting', 'setting', 'aiEdit', 'aiSpend', 'aiProfile', 'usageEvent', 'studioProject', 'studioCheckpoint', 'studioMedia', 'storageFile', 'project', 'folder', 'file', 'brandKit', 'brandAsset']) {
  const t = table(name), make = t.create;
  if (defaults[name]) t.create = (q) => make({ data: { ...defaults[name], ...q.data } });
  Object.defineProperty(prisma, name, { value: t, configurable: true });
}
const { s3 } = await import('../src/lib/s3.js');
const bucket = new Map();
s3.send = async (c) => {
  const { Key, Body } = c.input;
  if (c.constructor.name === 'GetObjectCommand') return { Body: { transformToByteArray: async () => bucket.get(Key) } };
  if (c.constructor.name === 'PutObjectCommand') { const all = []; for await (const x of Body) all.push(x); bucket.set(Key, Buffer.concat(all)); }
  return {};
};

const { DEFAULT_PLANS } = await import('@framity/shared');
const { AI_CUTOUTS, AI_DEFAULTS } = await import('@framity/shared/studio/aiEditor');
const { photosToCut, trimCutout } = await import('../src/lib/ai/cutouts.js');
const { cleanPlan, editPlan } = await import('../src/lib/ai/plan.js');
const { cutOutPhoto } = await import('../src/lib/photoCutout.js');
const { readEdit, stopEdit, wake } = await import('../src/lib/ai/runner.js');
const { default: jwt } = await import('jsonwebtoken');
const { config } = await import('../src/config.js');
const { createApp } = await import('../src/app.js');

for (const p of DEFAULT_PLANS) await prisma.plan.create({ data: p });
const user = await prisma.user.create({ data: { id: 'u1', email: 'u1@example.com', name: 'U', status: 'active', sessionVersion: 0, plan: 'pro', role: 'admin', creditsUsed: 0, bonusCredits: 0, topupCredits: 0, usageResetAt: new Date(), trialEndsAt: null } });

const SEEN = { about: 'A thing', words: [], prices: [], phone: '', occasion: '', product: 'Thing', logo: false, plain: false, alone: true, x: 0.5, y: 0.5 };
/** What a plan is made from: photos by name, and Gemini's answer with one card for each and one list. */
function material(names, { options = {}, seen = {}, list = false, style = 'promo', raw = {} } = {}) {
  const files = names.map((n, i) => ({ id: `m_${n}${i}`, name: `${n}.jpg`, kind: 'image', role: 'photo', mime: 'image/jpeg', size: 1000 }));
  const ctx = { files, prep: files.map((f) => ({ id: f.id, kind: 'image', width: W, height: H })), seen: Object.fromEntries(files.map((f) => [f.id, { ...SEEN, ...seen[f.name.split('.')[0]] }])), wish: 'kurta 899', options: { ...AI_DEFAULTS, voice: 'off', ...options }, shop: {}, styles: [] };
  const products = files.map((f, i) => ({ id: `p${i + 1}`, name: `Thing ${i + 1}`, price: 899, was: 0, currency: '₹', line: '', files: [f.id], from: 'typed', other: 0, otherFrom: '' }));
  const scenes = list ? [{ type: 'products', products: products.map((p) => p.id), files: [], seconds: 4 }] : products.map((p) => ({ type: 'product', product: p.id, files: [], seconds: 3 }));
  const plan = cleanPlan({ style, title: 'T', language: 'en', products, scenes, hooks: ['Look'], questions: [], music: 'none', captions: false, cutout: 'auto', post: {}, ...raw }, ctx);
  return { ctx, plan };
}
const cutOf = (...a) => { const { ctx, plan } = material(...a); return photosToCut(plan, ctx).length; };

let failed = 0;
const check = async (name, fn) => {
  try { await fn(); console.log(`ok    ${name}`); } catch (err) { failed++; console.error(`FAIL  ${name}\n      ${String(err.stack).split('\n').slice(0, 14).join('\n      ')}`); }
};

const { warn, error } = console;
const quiet = async (fn) => { console.warn = console.error = () => {}; try { return await fn(); } finally { Object.assign(console, { warn, error }); } };

/** Put a video at the step after the voice, let the runner take it to the finished project, and stop it there. */
async function make(names, how = {}) {
  const { ctx, plan } = material(names, how), n = tables.aiEdit?.length || 0, projectId = `p_check${n}`;
  for (const f of ctx.files) {
    const key = `users/u1/uploads/${projectId}_${f.id}.jpg`;
    bucket.set(key, jpegs[f.name.split('.')[0]]);
    await prisma.studioMedia.create({ data: { userId: 'u1', projectId, mediaId: f.id, key, size: 1000 } });
  }
  const { id } = await prisma.aiEdit.create({ data: { userId: 'u1', projectId, status: 'working', step: 'cutout', title: 'T', language: 'en', input: JSON.stringify({ files: ctx.files, options: ctx.options, wish: ctx.wish, shop: {}, direct: true }), prep: JSON.stringify(ctx.prep), facts: JSON.stringify({ seen: ctx.seen, ...how.facts }), plan: JSON.stringify(plan), result: null } });
  return finish(id);
}
async function finish(id) {
  wake();
  for (const end = Date.now() + 20_000; ; await new Promise((r) => setTimeout(r, 20))) {
    const e = readEdit(tables.aiEdit.find((x) => x.id === id));
    if (e.status === 'failed') throw new Error(e.error);
    if (['check', 'sound', 'preview'].includes(e.step)) {
      stopEdit(id);
      await prisma.aiEdit.update({ where: { id }, data: { status: 'ready' } });
      return { edit: e, doc: JSON.parse(tables.studioProject.find((p) => p.clientId === e.projectId).doc) };
    }
    if (Date.now() > end) throw new Error(`still at ${e.step}`);
  }
}
/** What lies on the cards: the media entries of their photos, in the order of the scenes. */
const onCards = (doc) => doc.clips.filter((c) => c.kind === 'compound').flatMap((c) => c.nested.clips.filter((x) => x.kind === 'image').sort((a, b) => a.name.localeCompare(b.name)).map((x) => doc.media.find((m) => m.id === x.mediaId)));
const used = () => tables.user[0].creditsUsed;

await check('which photos are cut out: product cards only, and only what can stand alone', () => {
  assert.equal(cutOf(['bottle', 'person']), 2);
  assert.equal(cutOf(['bottle', 'person'], { list: true }), 2);
  assert.equal(cutOf(['bottle', 'person'], { seen: { person: { alone: false } } }), 1);
  assert.equal(cutOf(['bottle'], { seen: { bottle: { logo: true } } }), 0);
  // looked at before `alone` was asked: a flyer with prices stays as it is
  assert.equal(cutOf(['bottle', 'person'], { seen: { bottle: { alone: undefined }, person: { alone: undefined, prices: [{ price: 899 }] } } }), 1);
  assert.equal(cutOf(Array(12).fill('bottle')), AI_CUTOUTS);
  const { ctx, plan } = material(['bottle']);
  plan.scenes = [{ ...plan.scenes[0], type: 'clip', files: [ctx.files[0].id] }];
  assert.equal(photosToCut(plan, ctx).length, 0);
});

await check('whether they are cut out: the option, the words of the user, the plan before, the style', () => {
  const wants = (o) => material(['bottle'], o).plan.cutout;
  assert.deepEqual([wants({}), wants({ style: 'place' }), wants({ style: 'place', options: { cutout: 'on' } }), wants({ options: { cutout: 'off' } })], [true, false, true, false]);
  assert.deepEqual([wants({ raw: { cutout: 'no' } }), wants({ style: 'place', raw: { cutout: 'yes' } }), wants({ options: { cutout: undefined } })], [false, true, false]);
  const { ctx, plan } = material(['bottle']);
  assert.equal(editPlan(plan, { cutout: false }, ctx).cutout, false);
  assert.equal(editPlan(plan, { cutout: 'x' }, ctx).cutout, true);
});

await check('a cutout is trimmed to the thing, and a bad one is not used', async () => {
  const trimmed = async (k) => { const t = await trimCutout(await PHOTOS[k][1]()); return t && { ...(({ width, height }) => ({ width, height }))(await sharp(t.file).metadata()), stands: t.stands }; };
  const b = await trimmed('bottle');
  assert.ok(b.width >= 200 && b.width < 230 && b.height >= 400 && b.height < 430 && !b.stands, JSON.stringify(b));
  const p = await trimmed('person');
  assert.ok(p.stands && p.height >= 800 && p.height < 820, JSON.stringify(p));
  for (const k of ['empty', 'halved', 'whole']) assert.equal(await trimmed(k), null, k);
});

let first;
await check('the runner: good cutouts on the cards, the photo where one was no good or failed, no credits taken', async () => {
  sent.length = 0;
  first = await quiet(() => make(['bottle', 'person', 'empty', 'broken', 'halved']));
  const { doc, edit } = first;
  assert.deepEqual(onCards(doc).map((m) => [!!m.trimmed, m.cutoutOf || m.id]), edit.input.files.map((f, i) => [i < 2, f.id]));
  assert.deepEqual([sent.length, used(), Object.keys(edit.facts.cut).length], [5, 0, 4]); // the failed one may be tried again
  assert.equal(doc.media.length, 7); // the photos stay in the project
  const card = doc.clips.find((c) => c.kind === 'compound').nested, frame = card.clips.find((c) => c.kind === 'image').box, m = onCards(doc)[0];
  const k = (doc.settings.aspect === '9:16' ? 9 / 16 : 1);
  assert.ok(Math.abs((frame.w * k) / frame.h - m.width / m.height) < 0.01, 'the cutout fills its box');
  assert.ok(card.clips.some((c) => c.name === 'Shadow'));
});

await check('the runner: a restart does not send or store a photo again', async () => {
  const { edit } = first, media = tables.studioMedia.length;
  sent.length = 0;
  await prisma.aiEdit.update({ where: { id: edit.id }, data: { status: 'working', step: 'cutout', claimedAt: null, result: null } });
  const again = await quiet(() => finish(edit.id));
  assert.deepEqual([sent, tables.studioMedia.length], [['broken'], media]);
  assert.equal(onCards(again.doc).filter((m) => m.trimmed).length, 2);
});

await check('switched off, or a card the check found wrong: the photo as it is', async () => {
  sent.length = 0;
  const off = await make(['bottle'], { options: { cutout: 'off' } });
  assert.deepEqual([sent.length, onCards(off.doc)[0].trimmed, off.doc.media.length], [0, undefined, 1]);
  const { edit } = first, plan = structuredClone(edit.plan);
  plan.scenes[0].original = true;
  await prisma.aiEdit.update({ where: { id: edit.id }, data: { status: 'working', step: 'build', claimedAt: null, plan: JSON.stringify(plan) } });
  assert.deepEqual(onCards((await finish(edit.id)).doc).slice(0, 2).map((m) => !!m.trimmed), [false, true]);
  await prisma.aiEdit.update({ where: { id: edit.id }, data: { plan: JSON.stringify(edit.plan) } });
});

await check('a list keeps every photo with its product', async () => {
  const { doc, edit } = await make(['bottle', 'person'], { list: true });
  assert.deepEqual(onCards(doc).map((m) => m.cutoutOf), edit.input.files.map((f) => f.id));
});

const server = createApp().listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
await check('another version uses the same cutouts, under its own names', async () => {
  sent.length = 0;
  const cookie = `capflow_session=${jwt.sign({ sub: 'u1', v: 0 }, config.sessionSecret, { algorithm: 'HS256', expiresIn: '1h' })}`;
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/ai/edits/${first.edit.id}/version`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: '{"shape":"1:1"}' });
  const { edit, error: why } = await res.json();
  assert.equal(res.status, 200, why);
  const { doc, edit: e } = await quiet(() => finish(edit.id));
  const cards = onCards(doc).slice(0, 2), ids = e.input.files.map((f) => f.id);
  assert.deepEqual([sent, cards.map((m) => m.cutoutOf)], [['broken'], ids.slice(0, 2)]);
  assert.ok(!ids.includes(first.edit.input.files[0].id));
  for (const m of cards) assert.ok(tables.studioMedia.some((r) => r.mediaId === m.id && r.projectId === e.projectId), 'the file belongs to the new project');
});

await check('Lune Lite: prices, phone numbers and mixed-up products it made up are taken out', () => {
  const { ctx } = material(['bottle', 'person']);
  Object.assign(ctx, { wish: 'Diwali offer, 20% off. Bottle 500 rupees, call 98765 43210', strict: true });
  const products = ctx.files.map((f, i) => ({ id: `p${i + 1}`, name: `Thing ${i + 1}`, price: [500, 2999][i], was: [650, 3749][i], currency: '₹', files: [f.id], from: 'typed' }));
  const scenes = [{ type: 'product', product: 'p1', text: '{p1.price}', say: 'Thing 1 for {p1.price}' }, { type: 'product', product: 'p2', text: 'Now {p1.price}' }, { type: 'title', title: '{p1.off} off', text: 'Call 91234 56789' }, { type: 'title', title: 'Call us', text: 'WhatsApp 98765-43210' }].map((s) => ({ files: [], seconds: 3, ...s }));
  const plan = cleanPlan({ style: 'promo', title: 'T', language: 'en', products, scenes, offerPercent: 20, hooks: [], questions: [], music: 'none', post: {} }, ctx);
  assert.deepEqual(plan.facts.products.map((p) => [p.price, p.was, p.check]), [[500, 0, undefined], [0, 0, undefined]]);
  assert.deepEqual(plan.scenes.map((s) => s.text), ['', 'Now {p2.price}', 'Call', 'WhatsApp 98765-43210']);
  assert.equal(plan.scenes[2].title, '20% off');
});

const cookieOf = () => `capflow_session=${jwt.sign({ sub: 'u1', v: 0 }, config.sessionSecret, { algorithm: 'HS256', expiresIn: '1h' })}`;
const ask = async (path, body) => { const res = await fetch(`http://127.0.0.1:${server.address().port}/api/ai${path}`, { method: body ? 'POST' : 'GET', headers: { cookie: cookieOf(), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); return { status: res.status, ...(await res.json()) }; };
await check('the Free plan makes videos with Lune Lite for its price, and not with Lune High', async () => {
  const { saveAiEditor } = await import('../src/lib/settings.js');
  await saveAiEditor({ enabled: true });
  Object.assign(tables.user[0], { role: 'user', plan: 'free', creditsUsed: 0 });
  const { id } = await ask('/edits', { projectId: 'p_lite' });
  await prisma.aiEdit.update({ where: { id }, data: { prepStatus: null } });
  const wish = { wish: 'A video for my bakery' };
  assert.deepEqual((({ status, code }) => [status, code])(await ask(`/edits/${id}/start`, { ...wish, model: 'high' })), [403, 'UPGRADE']);
  const { edit, error: why } = await ask(`/edits/${id}/start`, wish); // no model: what the plan has
  assert.deepEqual([edit?.model, edit?.credits], ['lite', 40], why);
  let now;
  for (const end = Date.now() + 15_000; (now = (await ask(`/edits/${id}`)).edit).status === 'working' && Date.now() < end;) await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual([now.status, now.plan?.title, now.error || ''], ['check', 'Cakes', '']);
  assert.deepEqual([asked.length, asked[0].model, asked[0].tool_choice.function.name], [1, 'lune', 'answer']);
  assert.equal((await ask(`/edits/${id}/make`, {})).status, 200);
  stopEdit(id);
  Object.assign(tables.user[0], { creditsUsed: 20 });
  await prisma.aiEdit.update({ where: { id }, data: { status: 'cancelled' } });
  const next = await ask('/edits', { projectId: 'p_lite2' });
  assert.equal((await ask(`/edits/${next.id}/start`, { ...wish, model: 'lite' })).status, 402);
  Object.assign(tables.user[0], { plan: 'plus', planExpiresAt: new Date(Date.now() + 9e8), creditsUsed: 890 }); // 60 left: too few for High
  const few = await ask(`/edits/${next.id}/start`, { ...wish, model: 'high' });
  assert.ok(few.status === 402 && /Lune Lite makes it for 40/.test(few.error), few.error);
  Object.assign(tables.user[0], { creditsUsed: 0 });
  const high = await ask(`/edits/${next.id}/start`, wish);
  assert.deepEqual([high.edit?.model, high.edit?.credits], ['high', 80], high.error);
  stopEdit(next.id);
  await prisma.aiEdit.update({ where: { id: next.id }, data: { status: 'cancelled' } });
});

await check('a cutout made by hand still takes its credits', async () => {
  tables.user[0].role = 'user';
  const photo = await flat('#ff0000', 640, 480), { bottle } = jpegs;
  jpegs.bottle = photo;
  assert.equal((await cutOutPhoto(user, photo, { included: true })).credits, 0);
  jpegs.bottle = bottle;
  const other = await flat('#ff0000', 320, 240);
  jpegs.bottle = other;
  const before = used();
  assert.deepEqual([before, (await cutOutPhoto(user, other)).credits, used()], [0, 3, 3]);
  jpegs.bottle = bottle;
});

console.log(failed ? `${failed} failed` : 'all good');
process.exit(failed ? 1 : 0);
