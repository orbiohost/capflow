// Checks sharing a Studio project without a database: who may see and change what, comments, and who
// is told about it.
//
//   npm run check:sharing
import assert from 'node:assert/strict';
import { memoryDb } from './memory-db.js';

// never the real database: an address nothing answers on
process.env.DATABASE_URL = 'mongodb://127.0.0.1:1/sharing-check?serverSelectionTimeoutMS=300&connectTimeoutMS=300';
await import('./load-env.js');
process.env.DATABASE_URL = 'mongodb://127.0.0.1:1/sharing-check?serverSelectionTimeoutMS=300&connectTimeoutMS=300';
const { default: jwt } = await import('jsonwebtoken');
const { config } = await import('../src/config.js');
const { prisma } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');

const { tables, table } = memoryDb({
  studioProject: { user: ['user', 'userId'] }, studioMember: { user: ['user', 'userId'], member: ['user', 'memberId'] },
  studioComment: { author: ['user', 'authorId'] },
});
for (const name of ['user', 'studioProject', 'studioMedia', 'studioShare', 'studioMember', 'studioComment', 'studioCheckpoint', 'folder', 'storageFile', 'project', 'job', 'brandAsset', 'plan', 'subscription', 'reelTemplate']) {
  Object.defineProperty(prisma, name, { value: table(name) });
}
for (const [id, name] of [['owner', 'Olive'], ['ed', 'Eddie'], ['com', 'Cora'], ['out', 'Otto']]) tables.user.push({ id, name, email: `${id}@example.com`, status: 'active', role: 'user', plan: 'free', sessionVersion: 0 });
const doc = (id, extra = {}) => ({ id, name: 'Shared film', clips: [], tracks: [], media: [], settings: {}, updatedAt: 1000, ...extra });
const row = (userId, clientId, d) => tables.studioProject.push({ id: `${userId}-${clientId}`, userId, clientId, name: d.name, version: 1, doc: JSON.stringify(d), docUpdatedAt: d.updatedAt, clipCount: 0, capflowIds: [], settings: null, thumb: null });
row('owner', 'p_film', doc('p_film'));
row('owner', 'p_secret', doc('p_secret', { name: 'Secret' }));
row('com', 'p_mine', doc('p_mine'));
tables.studioMedia.push({ id: 'm1', userId: 'owner', projectId: 'p_film', mediaId: 'm_a', key: 'users/owner/uploads/a.mp4' }, { id: 'm2', userId: 'owner', projectId: 'p_secret', mediaId: 'm_b', key: 'users/owner/uploads/b.mp4' });

const server = createApp().listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
const cookie = (user) => `capflow_session=${jwt.sign({ sub: user, v: 0 }, config.sessionSecret, { algorithm: 'HS256', expiresIn: '1h' })}`;
const call = async (user, method, path, body) => {
  const res = await fetch(`${base}/api${path}`, { method, headers: { cookie: user ? cookie(user) : '', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
};
/** An open editor's feed: everything it hears, by type. */
const listen = async (user, path) => {
  const stop = new AbortController();
  const res = await fetch(`${base}/api${path}`, { headers: { cookie: cookie(user) }, signal: stop.signal });
  const heard = [];
  let ended = false;
  if (res.ok) (async () => {
    let text = '';
    const read = new TextDecoder();
    try {
      for await (const chunk of res.body) {
        text += read.decode(chunk);
        for (let i; (i = text.indexOf('\n\n')) >= 0; text = text.slice(i + 2)) {
          const data = /^data: (.*)$/m.exec(text.slice(0, i))?.[1];
          if (data) heard.push(JSON.parse(data));
        }
      }
    } catch {}
    ended = true;
  })();
  return { status: res.status, heard, of: (type) => heard.filter((e) => e.type === type), stop: () => stop.abort(), get ended() { return ended; } };
};
const soon = (ms = 60) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
const check = async (name, fn) => {
  try {
    await fn();
    console.log(`ok    ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL  ${name}\n      ${String(err.message).split('\n').join('\n      ')}`);
  }
};
const P = '/studio/projects/p_film';
const links = {};

await check('nobody else gets in without a link', async () => {
  for (const user of ['ed', 'out']) {
    assert.equal((await call(user, 'GET', P)).status, 404);
    assert.equal((await call(user, 'GET', `${P}/sharing`)).links.edit, undefined);
    assert.equal((await call(user, 'POST', `${P}/sharing/edit`)).status, 404);
    assert.equal((await call(user, 'POST', `${P}/comments`, { text: 'hi', time: 1 })).status, 404);
    assert.equal((await call(user, 'GET', '/media/users/owner/uploads/a.mp4')).status, 404);
  }
  assert.equal((await call(null, 'GET', P)).status, 401);
  assert.equal((await call(null, 'POST', '/studio/join', { token: 'x'.repeat(32) })).status, 401);
});
await check('the owner makes a link per role; the same one is given again', async () => {
  for (const role of ['comment', 'edit']) links[role] = (await call('owner', 'POST', `${P}/sharing/${role}`)).token;
  assert.match(links.edit, /^[\w-]{32}$/);
  assert.notEqual(links.edit, links.comment);
  assert.equal((await call('owner', 'POST', `${P}/sharing/edit`)).token, links.edit);
  assert.equal((await call('owner', 'POST', `${P}/sharing/owner`)).status, 400);
});
await check('joining: the role of the link, never less than before', async () => {
  assert.deepEqual(await call('com', 'POST', '/studio/join', { token: links.comment }), { status: 200, projectId: 'p_film', role: 'comment' });
  assert.equal((await call('ed', 'POST', '/studio/join', { token: links.edit })).role, 'edit');
  assert.equal((await call('ed', 'POST', '/studio/join', { token: links.comment })).role, 'edit');
  assert.equal((await call('owner', 'POST', '/studio/join', { token: links.edit })).role, 'owner');
  assert.equal((await call('out', 'POST', '/studio/join', { token: 'y'.repeat(32) })).status, 404);
  assert.equal((await call('out', 'POST', '/studio/join', { token: { $ne: null } })).status, 404);
});
await check('they see that project, with whose it is, and no other', async () => {
  const seen = await call('com', 'GET', P);
  assert.deepEqual([seen.status, seen.shared, seen.media], [200, { role: 'comment', owner: 'Olive' }, { m_a: 'users/owner/uploads/a.mp4' }]);
  assert.ok(!JSON.stringify(seen).includes('@example.com'), 'no email addresses');
  const list = (await call('com', 'GET', '/studio/projects')).projects;
  assert.deepEqual(list.map((p) => [p.id, p.shared?.role]), [['p_mine', undefined], ['p_film', 'comment']]);
  assert.equal((await call('ed', 'GET', '/studio/projects/p_secret')).status, 404);
});
await check('files: only those of the shared project', async () => {
  assert.notEqual((await call('com', 'GET', '/media/users/owner/uploads/a.mp4')).status, 404);
  assert.equal((await call('com', 'GET', '/media/users/owner/uploads/b.mp4')).status, 404);
  assert.equal((await call('ed', 'POST', '/studio/media/start', { projectId: 'p_film', mediaId: 'm_b', name: 'b.mp4', size: 5 })).status, 400);
  assert.equal((await call('com', 'POST', '/studio/media/start', { projectId: 'p_film', mediaId: 'm_new', name: 'n.mp4', size: 5 })).status, 403);
});
await check('saving: editors yes, commenters no, nobody by force', async () => {
  assert.equal((await call('com', 'PUT', P, { doc: doc('p_film', { name: 'Hacked' }), baseVersion: 1 })).status, 403);
  const saved = await call('ed', 'PUT', P, { doc: doc('p_film', { name: 'Better', updatedAt: 2000 }), baseVersion: 1 });
  assert.equal(saved.version, 2);
  assert.equal(tables.studioProject.filter((p) => p.clientId === 'p_film').length, 1);
  assert.equal(tables.studioProject.find((p) => p.clientId === 'p_film').userId, 'owner');
  assert.equal((await call('ed', 'PUT', P, { doc: doc('p_film', { name: 'Over it' }), baseVersion: 1, force: true })).status, 409);
});
await check('owner only: links, people, roles', async () => {
  for (const [method, path, body] of [['GET', '/sharing'], ['POST', '/sharing/edit'], ['DELETE', '/sharing/edit'], ['PUT', '/members/com', { role: 'edit' }], ['DELETE', '/members/com']]) {
    assert.equal((await call('ed', method, P + path, body)).status, 403, `${method} ${path}`);
  }
  assert.deepEqual((await call('owner', 'GET', `${P}/sharing`)).members.map((m) => [m.name, m.role]), [['Cora', 'comment'], ['Eddie', 'edit']]);
});

const feeds = {};
await check('live: everyone hears of saves, comments and each other; the assistant stays with the owner', async () => {
  assert.equal((await listen('com', `${P}/events`)).status, 400);
  for (const [user, client] of [['owner', 'tab-owner'], ['ed', 'tab-ed'], ['com', 'tab-com']]) feeds[user] = await listen(user, `${P}/events?client=${client}`);
  await soon();
  assert.deepEqual(feeds.com.of('people').at(-1).people.map((p) => p.name), ['Olive', 'Eddie', 'Cora']);
  assert.ok(!JSON.stringify(feeds.com.heard).includes('userId'));
  assert.deepEqual(feeds.com.of('role').at(-1).role, 'comment');
  await call('ed', 'PUT', P, { doc: doc('p_film', { updatedAt: 3000 }), baseVersion: 2, client: 'tab-ed' });
  await call('ed', 'POST', `${P}/here`, { client: 'tab-ed', time: 4.5, selection: ['c1'], x: 0.25, y: 0.5 });
  assert.equal((await call('com', 'POST', `${P}/here`, { client: 'tab-ed', time: 9 })).ok, false);
  const { emitProjectEvent, openEditors } = await import('../src/lib/studioProjects.js');
  emitProjectEvent('owner', 'p_film', { type: 'request', id: 'r', kind: 'script' });
  assert.equal(openEditors('owner', 'p_film'), 1);
  await soon();
  for (const user of ['owner', 'com']) {
    assert.deepEqual(feeds[user].of('saved').map((e) => [e.version, e.client]), [[3, 'tab-ed']]);
    assert.deepEqual(feeds[user].of('moved').map(({ person: p }) => [p.name, p.time, p.selection, p.x, p.y]), [['Eddie', 4.5, ['c1'], 0.25, 0.5]]);
  }
  assert.equal(feeds.owner.of('request').length, 1);
  assert.equal(feeds.com.of('request').length + feeds.ed.of('request').length + feeds.com.of('agent-paused').length, 0);
});
await check('comments: pinned, answered, done, changed and deleted by the right people', async () => {
  const { comment } = await call('com', 'POST', `${P}/comments`, { text: ' Logo bigger ', time: 2.5, x: 0.2, y: 0.8 });
  assert.deepEqual([comment.author, comment.text, comment.time, comment.x, comment.y, comment.done], ['Cora', 'Logo bigger', 2.5, 0.2, 0.8, false]);
  const answer = (await call('ed', 'POST', `${P}/comments`, { text: 'On it', parentId: comment.id })).comment;
  assert.deepEqual([answer.parentId, answer.time], [comment.id, 2.5]);
  assert.equal((await call('ed', 'PATCH', `${P}/comments/${comment.id}`, { text: 'Smaller' })).status, 403);
  assert.equal((await call('ed', 'PATCH', `${P}/comments/${comment.id}`, { done: true })).comment.done, true);
  assert.equal((await call('com', 'PATCH', `${P}/comments/${comment.id}`, { text: 'Logo much bigger' })).comment.text, 'Logo much bigger');
  assert.equal((await call('com', 'DELETE', `${P}/comments/${answer.id}`)).status, 403);
  for (const bad of [{ text: '', time: 1 }, { text: 'x', time: -1 }, { text: 'x' }, { text: 'x'.repeat(2001), time: 1 }]) assert.equal((await call('com', 'POST', `${P}/comments`, bad)).status, 400);
  assert.equal((await call('com', 'GET', `${P}/comments`)).comments.length, 2);
  assert.equal((await call('owner', 'DELETE', `${P}/comments/${comment.id}`)).status, 200);
  assert.equal((await call('com', 'GET', `${P}/comments`)).comments.length, 0);
  await soon();
  assert.ok(feeds.com.of('comments').length >= 5);
});
await check('taken out: cut off at once, and the link stops when the owner says so', async () => {
  await call('owner', 'DELETE', `${P}/sharing/edit`);
  await call('owner', 'DELETE', `${P}/members/ed`);
  await soon();
  assert.equal(feeds.ed.ended, true);
  assert.equal(feeds.com.ended, false);
  assert.equal((await call('ed', 'GET', P)).status, 404);
  assert.equal((await call('ed', 'GET', '/media/users/owner/uploads/a.mp4')).status, 404);
  assert.equal((await call('ed', 'POST', '/studio/join', { token: links.edit })).status, 404);
  assert.deepEqual(feeds.owner.of('people').at(-1).people.map((p) => p.name), ['Olive', 'Cora']);
});
await check('a guest who deletes it only leaves; the owner deletes it for everyone', async () => {
  assert.equal((await call('com', 'DELETE', P)).left, true);
  assert.equal((await call('owner', 'GET', P)).status, 200);
  await call('com', 'POST', '/studio/join', { token: links.comment });
  await call('com', 'POST', `${P}/comments`, { text: 'Bye', time: 1 });
  assert.equal((await call('owner', 'DELETE', '/studio/projects/p_film')).status, 200);
  assert.deepEqual(['studioShare', 'studioMember', 'studioComment'].map((t) => tables[t].length), [0, 0, 0]);
  assert.equal((await call('com', 'GET', P)).status, 404);
  assert.equal(tables.studioProject.length, 2);
});

for (const f of Object.values(feeds)) f.stop();
server.closeAllConnections?.();
server.close();
console.log(failed ? `\n${failed} failed` : '\nAll good');
process.exit(failed ? 1 : 0);
