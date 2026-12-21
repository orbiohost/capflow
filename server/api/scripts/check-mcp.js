// Checks the MCP connector without a database: every tool's arguments are ones all AI apps can
// read, the calls that were once reported as failing work, and bad requests get a clear answer.
//
//   npm run check:mcp
import assert from 'node:assert/strict';
import http from 'node:http';

// never the real database: an address nothing answers on, and the tables it needs kept in memory below
process.env.DATABASE_URL = 'mongodb://127.0.0.1:1/mcp-check?serverSelectionTimeoutMS=300&connectTimeoutMS=300';
await import('./load-env.js');
const { newProject } = await import('@framity/shared/studio/model');
const { createApp } = await import('../src/app.js');
const { prisma } = await import('../src/db.js');
const { fontWeight } = await import('../src/lib/mcp/helpers.js');
const { withoutValues } = await import('../src/lib/mcp/log.js');
const { portable, schemaProblems } = await import('../src/lib/mcp/schema.js');
const { TOOLS, TOOLS_BY_NAME } = await import('../src/lib/mcp/tools.js');

const rows = new Map();
const later = (v) => new Promise((r) => setTimeout(r, 3, v)); // a database takes a moment, so calls can overlap
const keyOf = (w) => w.userId_clientId.clientId;
const TABLES = {
  mcpToken: { findUnique: async () => ({ id: 't', userId: 'u', kind: 'pat', name: 'MCP check', scopes: ['read', 'write'], lastUsedAt: new Date() }) },
  user: { findUnique: async () => ({ id: 'u', status: 'active' }) },
  studioProject: {
    findUnique: ({ where }) => later(rows.get(keyOf(where)) || null),
    create: ({ data }) => { rows.set(data.clientId, data); return later(data); },
    update: ({ where, data }) => { const row = { ...rows.get(keyOf(where)), ...data }; rows.set(keyOf(where), row); return later(row); },
  },
  studioCheckpoint: { findFirst: async () => ({ id: 'c' }) },
  folder: {}, file: {},
};
for (const [name, value] of Object.entries(TABLES)) Object.defineProperty(prisma, name, { value });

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
const reel = () => {
  const doc = newProject('MCP check');
  Object.assign(doc.settings, { aspect: '9:16', resolution: '1080p', fps: 30 });
  return doc;
};
const run = (doc, tool, args) => TOOLS_BY_NAME.get(tool).apply(doc, args);
const batch = (doc, ...edits) => run(doc, 'batch_edit', { edits: edits.map(([tool, args]) => ({ tool, args })) });

await check(`all ${TOOLS.length} tools have arguments every AI app can read`, () => {
  assert.deepEqual(TOOLS.flatMap((t) => schemaProblems(portable(t.inputSchema), t.name)), []);
});
await check('make_composition: empty, with and without clip_ids', () => {
  for (const extra of [{}, { clip_ids: [] }]) {
    const doc = reel();
    const out = run(doc, 'make_composition', { name: 'Calendar Card Images Pre-Comp', duration: 7.1, ...extra });
    assert.equal(doc.comps.find((c) => c.id === out.comp_id)?.name, 'Calendar Card Images Pre-Comp');
  }
});
await check('make_composition_independent and duplicate_clips independent: separate copies', () => {
  const doc = reel();
  const t = run(doc, 'add_text', { text: 'Card' });
  const c = run(doc, 'make_composition', { clip_ids: [t.clip_id], name: 'Card' });
  const [dup] = run(doc, 'duplicate_clips', { clip_ids: [c.clip_id] }).new_clip_ids;
  assert.equal(doc.clips.find((x) => x.id === dup).compId, c.comp_id);
  const made = run(doc, 'make_composition_independent', { clip_ids: [dup] }).made[0];
  assert.notEqual(made.comp_id, c.comp_id);
  assert.equal(doc.clips.find((x) => x.id === dup).compId, made.comp_id);
  assert.equal(doc.comps.length, 2);
  const out = run(doc, 'duplicate_clips', { clip_ids: [c.clip_id], independent: true });
  assert.equal(out.new_compositions.length, 1);
  assert.equal(doc.comps.length, 3);
  assert.throws(() => run(doc, 'make_composition_independent', { clip_ids: [t.clip_id] }), /not a composition clip|No clip/);
});
await check('hooks: a solid is a stand-in, filled with a composition; loops are refused', () => {
  const doc = reel();
  const solid = run(doc, 'add_layer', { kind: 'solid' });
  const box = run(doc, 'make_composition', { clip_ids: [solid.clip_id], name: 'Frame' });
  const other = run(doc, 'make_composition', { name: 'Logo' });
  const hook = run(doc, 'add_hook', { composition_id: box.comp_id, type: 'media', layer_id: solid.clip_id, name: 'Inside' });
  assert.equal(hook.kind, 'color');
  assert.ok(hook.takes.includes('composition'));
  const set = run(doc, 'set_hook', { clip_id: box.clip_id, hook: 'Inside', composition_id: other.comp_id, fit: 'cover' });
  assert.deepEqual(set.value, { compId: other.comp_id, type: 'comp', fit: 'cover' });
  assert.throws(() => run(doc, 'set_hook', { clip_id: box.clip_id, hook: 'Inside', composition_id: box.comp_id }), /inside itself/);
  const r = run(doc, 'replace_media', { clip_id: box.clip_id, composition_id: other.comp_id });
  assert.equal(r.composition_id, other.comp_id);
  assert.throws(() => run(doc, 'replace_media', { clip_id: box.clip_id }), /media_id/);
});
await check('explode_text and text_to_shapes are offered, with comp_id', () => {
  for (const name of ['explode_text', 'text_to_shapes', 'text_to_masks']) assert.ok(TOOLS_BY_NAME.get(name)?.inputSchema.properties.comp_id, name);
});
await check('add_text: the reported title, weight as number, text and name', () => {
  for (const weight of [700, '700', 'bold', 'Bold']) {
    const doc = reel();
    const out = run(doc, 'add_text', { text: '2026 wrapped', start: 0, duration: 7.1, transform: { x: 0, y: -0.36 }, style: { align: 'center', color: '#fff4dc', font: 'Georgia', size: 92, weight } });
    const { text } = doc.clips.find((c) => c.id === out.clip_id);
    assert.equal(text.weight, 700);
    assert.equal(text.font, 'Georgia');
    assert.match(out.note, /Playfair Display/);
  }
  assert.equal(fontWeight('Semi Bold'), 600);
  for (const bad of ['', 'chunky', 0, 1000, null, true, {}]) assert.throws(() => fontWeight(bad), /100 to 900/);
});
await check('fonts: spelling is corrected, the project\'s own fonts get no warning', () => {
  const doc = reel();
  doc.fonts = [{ family: 'My Brand Font', kind: 'custom' }];
  const a = run(doc, 'add_text', { text: 'a', style: { font: 'montserrat' } });
  assert.equal(doc.clips.find((c) => c.id === a.clip_id).text.font, 'Montserrat');
  assert.equal(a.note, undefined);
  assert.equal(run(doc, 'add_text', { text: 'b', style: { font: 'my brand font' } }).note, undefined);
  assert.match(run(doc, 'update_clip', { clip_id: a.clip_id, text: { font: 'Arial' } }).note, /"Inter"/);
  assert.equal(run(doc, 'update_clip', { clip_id: a.clip_id, text: { size: 40 } }).note, undefined);
});
await check('batch_edit: edits run, nothing can be removed, and it is not marked as destructive', () => {
  const doc = reel();
  const { results } = batch(doc, ['add_text', { text: 'One' }], ['update_clip', { clip_id: '$1.clip_id', text: { weight: '600' } }]);
  assert.equal(doc.clips[0].text.weight, 600);
  assert.throws(() => batch(doc, ['delete_clips', { clip_ids: [results[0].clip_id] }]), /on its own/);
  assert.equal(doc.clips.length, 1);
  assert.ok(!TOOLS_BY_NAME.get('batch_edit').annotations?.destructiveHint);
  for (const name of ['delete_clips', 'run_script', 'restore_checkpoint']) assert.ok(TOOLS_BY_NAME.get(name).annotations.destructiveHint, name);
  const said = TOOLS_BY_NAME.get('batch_edit').description;
  for (const t of TOOLS) if (t.apply && t.annotations?.destructiveHint) assert.ok(said.includes(t.name), `batch_edit does not say it leaves out ${t.name}`);
});
await check('the log leaves out what the user wrote', () => {
  assert.equal(withoutValues('Unknown font "my "secret" title". Use Inter'), 'Unknown font "…". Use Inter');
});

const server = createApp().listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const { port } = server.address();
const url = `http://127.0.0.1:${port}/api/mcp`;
const post = (body, headers = {}) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body });
await check('a broken body: 400, JSON-RPC, with the reason and a request id', async () => {
  const res = await post('{"jsonrpc": "2.0", bad');
  const out = await res.json();
  assert.equal(res.status, 400);
  assert.equal(out.error.code, -32700);
  assert.match(out.error.message, /not valid JSON/);
  assert.ok(out.error.message.includes(res.headers.get('x-request-id')));
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
});
await check('a body over 5 MB: 413 with what to do instead', async () => {
  const res = await post(JSON.stringify({ x: 'a'.repeat(5_300_000) }));
  assert.equal(res.status, 413);
  assert.match((await res.json()).error.message, /get_upload_link/);
});
await check('no token: 401 that points to the sign-in', async () => {
  const res = await post('{"jsonrpc":"2.0","id":1,"method":"ping"}');
  assert.equal(res.status, 401);
  assert.match(res.headers.get('www-authenticate'), /resource_metadata=/);
});
await check('a body that is cut off does not take the server down', async () => {
  await new Promise((resolve) => {
    const req = http.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': 500 } });
    req.on('error', resolve);
    req.write('{"jsonrpc":');
    setTimeout(() => { req.destroy(); resolve(); }, 100);
  });
  assert.equal((await post('{}')).status, 401);
});

const signed = { Authorization: 'Bearer cfp_check-mcp-0123456789abcdef' };
const warn = console.warn;
console.warn = (...a) => (String(a[0]).startsWith('studio: storage folder') ? undefined : warn(...a)); // there is no storage here
let n = 0;
const rpc = async (method, params) => (await (await post(JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params }), signed)).json()).result;
const call = async (name, args) => {
  const r = await rpc('tools/call', { name, arguments: args });
  return { error: r.isError ? r.content[0].text : null, ...r.structuredContent };
};
await check('initialize and tools/list', async () => {
  assert.match((await rpc('initialize', {})).instructions, /once per conversation/);
  assert.equal((await rpc('tools/list')).tools.length, TOOLS.length);
});
await check('the reported session from start to end, with 10 edits sent at once', async () => {
  const { project_id } = await call('create_project', { name: 'Check', aspect: '9:16', resolution: '1080p', fps: 30 });
  const comp = await call('make_composition', { project_id, name: 'Calendar Card Images Pre-Comp', duration: 7.1 });
  assert.equal(comp.error, null);
  const title = await call('add_text', { project_id, text: '2026 wrapped', start: 0, duration: 7.1, style: { font: 'Georgia', size: 92, weight: 700 } });
  assert.equal(title.error, null);
  const all = await Promise.all(Array.from({ length: 10 }, (_, i) => call('add_text', { project_id, text: `Line ${i}`, start: i, duration: 1 })));
  assert.deepEqual(all.map((r) => r.error).filter(Boolean), []);
  const doc = await call('get_project', { project_id });
  assert.equal(doc.version, 13);
  assert.equal(JSON.parse(rows.get(project_id).doc).clips.length, 11);
  assert.match((await call('add_text', { project_id, text: 'x', base_version: 2 })).error, /changed since version 2/);
});
server.close();

console.log(failed ? `\n${failed} failed` : '\nAll good');
process.exit(failed ? 1 : 0);
