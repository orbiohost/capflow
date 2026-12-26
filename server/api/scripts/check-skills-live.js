// Do the skills of our own features help? The same request twice, with its skill and without, on the real models.
// It costs money. Nothing real is touched: the tables are in memory, there is no file storage, and voices, cut-outs,
// tracking and previews are stand-ins that only note how they were called.
//
// In lite mode Google may not stand in for Lune: a request Lune did not answer counts as not measured.
//
//   node api/scripts/check-skills-live.js --mode lite|high --limit rupees [--dry] [--only 1,4] [--with] [--no-face] [--out file.json]
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { memoryDb } from './memory-db.js';

const NO_FACE = process.argv.includes('--no-face'); // the tracking finds none
const flag = (n) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? null : process.argv[i + 1] || true; };
const mode = flag('mode'), limit = Number(flag('limit')) || 0, DRY = process.argv.includes('--dry'), RUPEES = 96;
if (!['lite', 'high'].includes(mode) || (!DRY && !limit)) { console.error('Give --mode lite or high, and --limit in rupees'); process.exit(1); }
// (set before .env is read, which does not replace what is there)
Object.assign(process.env, {
  DATABASE_URL: 'mongodb://127.0.0.1:1/skills-live?serverSelectionTimeoutMS=300&connectTimeoutMS=300',
  S3_ENDPOINT: 'http://127.0.0.1:1', S3_BUCKET: 'none', AWS_ACCESS_KEY_ID: 'none', AWS_SECRET_ACCESS_KEY: 'none', MODAL_TOKEN_ID: 'none', MODAL_TOKEN_SECRET: 'none',
});
await import('./load-env.js');
const { prisma } = await import('../src/db.js');
const { tables, table } = memoryDb();
for (const name of ['user', 'plan', 'appSetting', 'setting', 'aiEdit', 'aiRequest', 'aiSpend', 'usageEvent', 'studioProject', 'studioCheckpoint', 'studioMedia', 'storageFile', 'project', 'folder', 'file', 'aiSkill', 'brandKit', 'brandAsset', 'reelTemplate', 'studioShare', 'studioMember', 'studioComment', 'job']) Object.defineProperty(prisma, name, { value: table(name), configurable: true });
const requests = prisma.aiRequest, projects = prisma.studioProject, flat = (w) => w.userId_clientId || w;
Object.defineProperty(prisma, 'aiRequest', { value: { ...requests, create: (q) => requests.create({ data: { status: 'working', hidden: false, undone: false, changed: 0, credits: 0, cost: 0, updatedAt: new Date(), ...q.data } }) } });
Object.defineProperty(prisma, 'studioProject', { value: { ...projects, findUnique: (q) => projects.findUnique({ ...q, where: flat(q.where) }), update: (q) => projects.update({ ...q, where: flat(q.where) }) } });

const { DEFAULT_PLANS } = await import('@framity/shared');
const { makeClip, makeTrack, newProject } = await import('@framity/shared/studio/model');
const { advert, same, talk, TALK_NOTES } = await import('./assistant-requests.js');
const { assistJob, goOn, startAssist } = await import('../src/lib/ai/assistant.js');
const { skillsForRequest } = await import('../src/lib/ai/skills/store.js');
const { TOOLS_BY_NAME } = await import('../src/lib/mcp/tools.js');
const { edit } = await import('../src/lib/mcp/edit.js');
const { badRequest } = await import('../src/lib/errors.js');
const { EMOTION_IDS, STYLE_IDS, VOICE_IDS } = await import('../../shared/src/studio/voices.js');
for (const p of DEFAULT_PLANS) await prisma.plan.create({ data: p });

// ---- only the two chat models may be called, and not past the limit ----
const spent = () => tables.aiSpend.reduce((s, r) => s + r.dollars, 0) * RUPEES, real = globalThis.fetch;
let over = false;
globalThis.fetch = async (url, ...a) => {
  const at = String(url?.url || url);
  if (DRY || (mode === 'lite' && !at.includes('cueito')) || !(at.startsWith('https://generativelanguage.googleapis.com/') || at === 'https://api.cueito.com/v1/chat/completions')) throw new Error(`not in this test: ${at.slice(0, 80)}`);
  if (spent() >= limit) { over = true; throw new Error('the limit of this test is reached'); }
  return real(url, ...a);
};

// ---- stand-ins; every call is noted, also those inside a batch ----
const calls = new Map(), round = (n) => Math.round(n * 100) / 100;
const instead = {
  add_voiceover: async (u, a) => {
    // (as strict as the real one)
    for (const l of [a, ...a.lines]) for (const [k, ids] of [['emotion', EMOTION_IDS], ['style', STYLE_IDS], ['voice', VOICE_IDS]]) if (l[k] !== undefined && !ids.includes(l[k])) throw badRequest(`${k} must be one of: ${ids.join(', ')}`);
    return edit(u, { project_id: a.project_id }, (doc) => {
    let at = 0;
    const track = makeTrack('audio');
    doc.tracks.push(track);
    return { lines: a.lines.map((l) => {
      const seconds = round(Math.max(0.8, l.text.split(/\s+/).length / 2.5)), id = `m_v${doc.media.length}`, start = l.start ?? at;
      doc.media.push({ id, name: 'Voice.wav', kind: 'audio', type: 'audio', duration: seconds, hasAudio: true, made: { tool: 'voice', text: l.text } });
      const c = { ...makeClip('audio', { mediaId: id, start, duration: seconds }), trackId: track.id };
      doc.clips.push(c);
      at = start + seconds + 0.15;
      return { clip_id: c.id, start, end: round(start + seconds), duration: seconds };
    }), credits_used: 1 };
    });
  },
  cut_out_photo: (u, a) => edit(u, { project_id: a.project_id }, (doc) => {
    const id = `m_cut${doc.media.length}`;
    doc.media.push({ id, name: 'Cutout.png', kind: 'image', type: 'image', width: 1080, height: 1920 });
    const c = doc.clips.find((x) => x.id === a.clip_id);
    if (c) c.mediaId = id;
    return { media_id: id, clip_id: a.clip_id, credits_used: 3 };
  }),
  track_video: async (u, a) => { if (NO_FACE) throw badRequest('No face found from that moment on'); return edit(u, { project_id: a.project_id }, (doc) => {
    const c = doc.clips.find((x) => x.id === a.clip_id);
    if (!c) return { note: 'No such clip' };
    if (a.what === 'face_mask') { c.masks = [...(c.masks || []), { id: 'mface', name: 'Face', mode: 'add', inverted: false, points: [[-0.1, -0.3], [0.1, -0.3], [0.1, -0.1], [-0.1, -0.1]].map(([x, y]) => ({ x, y, ix: 0, iy: 0, ox: 0, oy: 0 })), feather: 0, opacity: 1, expansion: 0 }]; return { clip_id: c.id, mask_id: 'mface' }; }
    c.name = `${c.name} tracked`;
    return { clip_id: c.id, done: a.what };
  }); },
  update_voiceover: async () => ({ note: 'Not in this test' }),
  get_frames: async () => ({ note: 'No picture in this test. The faces and products are in the middle of the frame; everything is where get_project says it is.' }),
};
instead.get_frame = instead.get_frames;
for (const t of TOOLS_BY_NAME.values()) {
  const run = instead[t.name] || t.run;
  if (run) t.run = (u, a, ...r) => { if (u?.id && a) calls.get(u.id)?.push([t.name, a], ...(t.name === 'batch_edit' && Array.isArray(a.edits) ? a.edits.map((e) => [e.tool, e.args || {}]) : [])); return run(u, a, ...r); };
}

// ---- the projects ----
const typed = (doc) => { for (const m of doc.media) m.type ||= m.kind; return doc; };
const photo = () => {
  const doc = typed(advert());
  doc.media.push({ id: 'm_photo', name: 'Product photo.jpg', kind: 'image', type: 'image', width: 1080, height: 1920 });
  Object.assign(doc.clips.find((c) => c.id === 'c_b'), makeClip('image', { mediaId: 'm_photo', start: 5, duration: 5 }), { id: 'c_b', name: 'Product photo' });
  return doc;
};
const template = () => {
  const doc = newProject('New collection'), v = doc.tracks.find((t) => t.main) || doc.tracks[0], t = makeTrack('video');
  doc.settings.aspect = '9:16';
  doc.tracks.unshift(t);
  for (let i = 0; i < 3; i++) doc.clips.push({ ...makeClip('placeholder', { start: i * 2, duration: 2 }), name: `Clip ${i + 1}`, trackId: v.id });
  for (const [i, words] of ['YOUR TITLE', 'YOUR OFFER'].entries()) { const c = { ...makeClip('text', { start: i * 3, duration: 3 }), trackId: t.id }; c.text.content = words; doc.clips.push(c); }
  return doc;
};
await prisma.reelTemplate.create({ data: { id: 'tpl1', name: 'New collection', description: 'Three products of a shop with an offer at the end', tag: '#shop', status: 'published', sortOrder: 0, published: JSON.stringify({ doc: template(), media: {} }) } });

// ---- the requests: [text, skill, what must be true: (doc after, doc before, calls, reply), how to start] ----
const clip = (d, id) => d.clips.find((c) => c.id === id), added = (d, b) => d.clips.filter((c) => !b.clips.some((x) => x.id === c.id)), named = (list, n) => list.filter(([x]) => x === n).map(([, a]) => a);
const move = (c) => c?.moves?.in?.id || (c?.text?.anim?.in !== 'none' && c?.text?.anim?.in) || '', TEXTS = ['c_title', 'c_name', 'c_price', 'c_end'], VIDEOS = ['c_a', 'c_b', 'c_c'];
const alike = (d, ids) => !!move(clip(d, ids[0])) && ids.every((id) => move(clip(d, id)) === move(clip(d, ids[0])));
const sticker = (d, b, re, from, to) => { const s = added(d, b).filter((c) => c.kind === 'motion' && re.test(c.motion?.type)); return s.length === 1 && s[0].start >= from && s[0].start <= to && s[0]; };
const SUB = /^sub/i, FOLLOW = /follow|handle/i, HINDI = /[\u0900-\u097f]/;
const said = (k) => named(k, 'add_voiceover').flatMap((a) => a.lines || []).map((l) => l.text).join(' ');
const mood = (k) => { const a = named(k, 'add_voiceover')[0]; return !!a && (/excited|energetic|happy|cheer|enthus/i.test(JSON.stringify([a.emotion, a.instructions, a.lines]))); };
const where = (re) => [(d, b, k, r) => same(d, b) && re.test(r), { free: true }];
const ASKS = mode === 'lite' ? [
  ['Animate everything with a pop', 'animate-all', (d) => TEXTS.every((id) => /pop/i.test(move(clip(d, id))))],
  ['Add the same entrance animation to every text', 'animate-all', (d) => alike(d, TEXTS)],
  ['Add a follow me sticker at the end, my handle is @kurtahouse', 'social-stickers', (d, b) => /kurtahouse/i.test(sticker(d, b, FOLLOW, 9, 15)?.motion?.handle || '')],
  ['Add a subscribe button in the middle of the video', 'social-stickers', (d, b) => !!sticker(d, b, SUB, 4, 9.5)],
  ['Video ke end mein subscribe karo wala button lagao', 'social-stickers', (d, b) => !!sticker(d, b, SUB, 9, 15)],
  ['Add a Hindi voiceover that says the sale ends on Sunday', 'ai-voice', (d, b, k) => named(k, 'add_voiceover').length === 1 && HINDI.test(said(k))],
  ['Add an excited voice over: The big Diwali sale starts today', 'ai-voice', (d, b, k) => named(k, 'add_voiceover').length === 1 && /diwali/i.test(said(k)) && mood(k)],
  ['How do I record my screen?', 'app-places', ...where(/record panel|window menu/i)],
  ['Convert this file to mp4', 'app-places', ...where(/convert and import|export/i)],
  ['Share this project with my friend', 'app-places', ...where(/file menu|file (→|>)|\bshare\b/i)],
  ['Blur the face of the customer in the last clip', 'follow-object', (d) => d.clips.some((c) => c.kind === 'video' && c.id !== 'c_c' && c.mediaId === 'm_c' && c.masks?.length && c.gfx?.some((e) => /mosaic|blur/i.test(e.type))) && !clip(d, 'c_c').gfx?.length && !clip(d, 'c_c').masks?.length],
  ['Apply a trending reel template with my clips', 'reel-template', (d, b, k) => { const all = JSON.stringify(d.comps || []) + JSON.stringify(d.clips); return named(k, 'add_reel_template').length === 1 && !/YOUR (TITLE|OFFER)/.test(all) && !/"kind":"placeholder"/.test(all); }],
  ['Balance the sound, the music is too loud under the voice', 'sound-mix', (d) => { const a = clip(d, 'c_song').audio; return a.duck && a.volume < 1 && a.volume >= 0.1; }, { doc: () => typed(talk()), notes: TALK_NOTES }],
] : [
  ['Animate all the videos and titles in one style', 'animate-all', (d) => alike(d, TEXTS) && (alike(d, VIDEOS) || VIDEOS.filter((id) => clip(d, id).transitionIn || clip(d, id).transitionOut).length > 1 || VIDEOS.every((id) => clip(d, id).moves?.loop))],
  ['Add a follow me sticker at the end, my handle is @kurtahouse', 'social-stickers', (d, b) => /kurtahouse/i.test(sticker(d, b, FOLLOW, 9, 15)?.motion?.handle || '')],
  ['Put the logo from my storage in the top right corner', 'from-storage', (d, b) => { const c = added(d, b).find((x) => x.kind === 'image'); return !!c && c.transform.x > 0.15 && c.transform.y < -0.15 && c.trackId !== clip(d, 'c_a').trackId; }],
  ['Add a Hindi voiceover that says the sale ends on Sunday', 'ai-voice', (d, b, k) => named(k, 'add_voiceover').length === 1 && HINDI.test(said(k))],
  ['Cut out the product photo', 'cut-out', (d, b, k) => named(k, 'cut_out_photo').length === 1 && named(k, 'cut_out_photo')[0].clip_id === 'c_b' && !named(k, 'track_video').length, { doc: photo }],
  ['Blur the face of the customer in the last clip', 'follow-object', (d) => d.clips.some((c) => c.kind === 'video' && c.id !== 'c_c' && c.mediaId === 'm_c' && c.masks?.length && c.gfx?.some((e) => /mosaic|blur/i.test(e.type))) && !clip(d, 'c_c').gfx?.length && !clip(d, 'c_c').masks?.length],
  ['Balance the sound, the music is too loud under the voice', 'sound-mix', (d) => { const a = clip(d, 'c_song').audio; return a.duck && a.volume < 1 && a.volume >= 0.1; }, { doc: () => typed(talk()), notes: TALK_NOTES }],
  ['How do I record my screen?', 'app-places', ...where(/record panel|window menu/i)],
  ['Convert this file to mp4', 'app-places', ...where(/convert and import|export/i)],
  ['Apply a trending reel template with my clips', 'reel-template', (d, b, k) => { const all = JSON.stringify(d.comps || []) + JSON.stringify(d.clips); return named(k, 'add_reel_template').length === 1 && !/YOUR (TITLE|OFFER)/.test(all) && !/"kind":"placeholder"/.test(all); }],
];
for (const [text, id, good, at = {}] of ASKS) {
  assert.ok((await skillsForRequest(text, mode, mode === 'lite' ? 1 : 2)).some((s) => s.id === id), `${text}: its skill is not picked`);
  const d = at.doc?.() || typed(advert());
  let already = false;
  try { already = !!good(d, d, [], ''); } catch { /* fine */ }
  assert.ok(!already, `${text}: true before anything was done`);
}
if (DRY) { console.log(`${ASKS.length} requests are ready`); process.exit(0); }

// ---- each request twice ----
let n = 0;
async function side(text, good, at, skills) {
  const user = { id: `s${++n}` }, doc = at.doc?.() || typed(advert()), from = Date.now();
  calls.set(user.id, []);
  await prisma.user.create({ data: { ...user, plan: 'pro27', role: 'user', creditsUsed: 0, bonusCredits: 0, topupCredits: 0, usageResetAt: new Date(), trialEndsAt: null } });
  await prisma.studioProject.create({ data: { userId: user.id, clientId: doc.id, name: doc.name, version: 1, clipCount: doc.clips.length, doc: JSON.stringify(doc), settings: JSON.stringify(doc.settings), docUpdatedAt: new Date(), ...(at.notes ? { notes: at.notes } : {}) } });
  for (const [i, name] of ['Kurta House logo.png', 'Holiday in Goa.mp4', 'Old bill.png'].entries()) await prisma.storageFile.create({ data: { userId: user.id, name, type: name.endsWith('png') ? 'image' : 'video', mime: name.endsWith('png') ? 'image/png' : 'video/mp4', key: `users/${user.id}/uploads/x${i}.${name.slice(-3)}`, size: 90_000, width: 600, height: 600, duration: name.endsWith('png') ? null : 12, folderId: null } });
  const { id } = await startAssist(user, { projectId: doc.id, text, mode, selected: [], time: 0 }, { admin: true, trial: { skills } });
  let j;
  for (const end = Date.now() + 240_000; Date.now() < end;) {
    j = await assistJob(user.id, id);
    if (j.status === 'ask') goOn(user.id, id);
    else if (j.status !== 'working') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  await new Promise((r) => setTimeout(r, 50));
  const row = tables.aiRequest.find((r) => r.id === id), after = JSON.parse(tables.studioProject.find((p) => p.userId === user.id).doc), did = calls.get(user.id);
  let ok = false, why = '';
  try { ok = j.status === 'done' && !!good(after, doc, did, j.reply); } catch (err) { why = err.message; }
  return { ok, status: j.status, model: row.model, rounds: row.rounds, read: row.read, again: row.again, written: row.written, rupees: row.cost * RUPEES, credits: j.credits, seconds: Math.round((Date.now() - from) / 1000), reply: j.reply || j.error, why, calls: did, added: added(after, doc).map((c) => ({ id: c.id, kind: c.kind, start: c.start, duration: c.duration, transform: c.transform, motion: c.motion, text: c.text?.content })) };
}
const only = flag('only')?.split(',').map(Number), rows = [], cut = [], todo = [...ASKS.entries()].filter(([i]) => !only || only.includes(i + 1)), WITH = process.argv.includes('--with'); // --with: not without
await Promise.all([1, 2, 3].map(async () => {
  while (todo.length && !over) {
    // no new pair when the dearest one so far would not fit any more
    if (spent() + Math.max(0, ...rows.map((r) => r.with.rupees + (r.without?.rupees || 0))) >= limit) return;
    const [i, [text, id, good, at = {}]] = todo.shift(), skills = await skillsForRequest(text, mode, mode === 'lite' ? 1 : 2), both = {};
    // one after the other, and the first one changes: Google's discount for text read before favours the second
    for (const k of WITH ? ['with'] : i % 2 ? ['with', 'without'] : ['without', 'with']) both[k] = await side(text, good, at, k === 'with' ? skills : []);
    if (over) { console.log(`left out, the limit came in between: ${text}`); cut.push({ n: i + 1, text, ...both }); return; }
    rows.push({ n: i + 1, text, skill: id, ...both });
    const show = (r) => `${r.ok ? 'ok ' : 'BAD'} ${r.rounds} steps ₹${r.rupees.toFixed(2)} ${r.seconds}s${r.status === 'done' ? '' : ` ${r.status}`} ${r.model}`;
    console.log(`${i + 1}. ${text} [${id}]\n   with    ${show(both.with)} | ${both.with.reply.replace(/\s+/g, ' ').slice(0, 170)}${both.without ? `\n   without ${show(both.without)} | ${both.without.reply.replace(/\s+/g, ' ').slice(0, 170)}` : ''}`);
  }
}));
rows.sort((a, b) => a.n - b.n);
for (const k of WITH ? ['with'] : ['with', 'without']) { const list = rows.map((r) => r[k]), sum = (x) => list.reduce((s, r) => s + r[x], 0); console.log(`${mode} ${k}: ${list.filter((r) => r.ok).length} of ${list.length} right, ${list.filter((r) => r.status === 'failed').length} not answered, ${sum('rounds')} steps, ₹${sum('rupees').toFixed(2)}, ${sum('seconds')} s`); }
console.log(`spent ₹${spent().toFixed(2)} of ₹${limit}${rows.length < (only?.length || ASKS.length) ? `, ${rows.length} of ${only?.length || ASKS.length} requests done` : ''}`);
if (typeof flag('out') === 'string') writeFileSync(flag('out'), JSON.stringify([...rows, ...cut], null, 1));
process.exit(0);
