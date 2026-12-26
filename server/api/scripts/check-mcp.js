// Checks the MCP connector without a database: every tool's arguments are ones all AI apps can
// read, the calls that were once reported as failing work, and bad requests get a clear answer.
//
//   npm run check:mcp
import { frameSize } from '@framity/shared/studio/model';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

// never the real database: an address nothing answers on, and the tables it needs kept in memory below
process.env.DATABASE_URL = 'mongodb://127.0.0.1:1/mcp-check?serverSelectionTimeoutMS=300&connectTimeoutMS=300';
await import('./load-env.js');
const { newProject } = await import('@framity/shared/studio/model');
const { createApp } = await import('../src/app.js');
const { prisma } = await import('../src/db.js');
const { fontWeight } = await import('../src/lib/mcp/helpers.js');
const { withoutValues } = await import('../src/lib/mcp/log.js');
const { portable, schemaProblems } = await import('../src/lib/mcp/schema.js');
const { makeClip, setBaseValue, valueAt } = await import('@framity/shared/studio/model');
const { placeOnTop } = await import('@framity/shared/studio/layers');
const { LAYER_EFFECTS } = await import('@framity/shared/studio/layerCatalog');
const { TEXT_STYLES } = await import('@framity/shared/studio/textStyles');
const { soloHides } = await import('@framity/shared/studio/visibility');
const { describeLayer, layerCatalog } = await import('../src/lib/mcp/layerTools.js');
const ops = await import('@framity/shared/studio/ops');
const { exprError, setExprScope, textAt } = await import('@framity/shared/studio/expressions');
const { EXPRESSION_HELP, highlight, suggest } = await import('@framity/shared/studio/exprHelp');
const { slimSvg } = await import('@framity/shared/studio/svg');
const { cloneList } = await import('@framity/shared/studio/cloner');
const { evaluateAnimators, liveAnimators } = await import('@framity/shared/studio/textAnimator');
const { figmaLink, planFigma } = await import('@framity/shared/studio/figma');
const { TOOLS, TOOLS_BY_NAME } = await import('../src/lib/mcp/tools.js');
const { storeMany } = await import('../src/lib/mcp/mediaTools.js');
const { startWork } = await import('../src/lib/mcp/serverWork.js');
const { receiveSound } = await import('../src/lib/mcp/sounds.js');
const { answerRequest } = await import('../src/lib/mcp/editorLink.js');
const { onProjectEvent } = await import('../src/lib/studioProjects.js');
const { KIT_EXAMPLE, KIT_SOURCE } = await import('@framity/shared/studio/soundKit');
const { level, lufsOf } = await import('@framity/shared/studio/loudnessMeter');
const { POPULAR_SOUNDS, PRODUCT_SOUNDS, SOUND_EFFECTS } = await import('@framity/shared/studio/soundEffects');
const { SOUNDS, makeEffect } = await import('@framity/shared/studio/sfxSounds');
const { HttpError } = await import('../src/lib/errors.js');
const { ABOUT } = await import('../src/lib/mcp/about.js');
const { ideasFor } = await import('../src/lib/mcp/workTools.js');
const { searchTools } = await import('../src/lib/mcp/finder.js');
const { GUIDE_TOPICS, JOBS, STYLES, guide } = await import('../src/lib/mcp/guides.js');
const { LAYER_CATALOG_KINDS } = await import('../src/lib/mcp/layerTools.js');
const { FONT_FAMILIES, GPU_TRANSITIONS, TRANSITIONS, TRANSITION_CATEGORIES } = await import('@framity/shared/studio/catalog');
const { presetAnimators } = await import('@framity/shared/studio/textAnimator');
const { REQUESTS } = await import('./mcp-requests.js');

const tokenScopes = ['read', 'write']; // what the test's connection may do
/** Where a value does not fit a schema: wrong names, types and choices. */
function misfits(schema, v, at) {
  if (schema.anyOf) return schema.anyOf.some((o) => !misfits(o, v, at).length) ? [] : [`${at}: fits none of the choices`];
  const type = Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v;
  if (schema.type && schema.type !== type && !(schema.type === 'integer' && Number.isInteger(v))) return [`${at}: ${type}, not ${schema.type}`];
  if (schema.enum && !schema.enum.includes(v)) return [`${at}: "${v}" is not a choice`];
  if (type === 'array') return v.flatMap((x, i) => misfits(schema.items || {}, x, `${at}[${i}]`));
  if (type !== 'object' || !schema.properties) return [];
  return [...(schema.required || []).filter((k) => k !== 'project_id' && !(k in v)).map((k) => `${at}: lacks ${k}`), ...Object.entries(v).flatMap(([k, x]) => (schema.properties[k] ? misfits(schema.properties[k], x, `${at}.${k}`) : [`${at}: has no ${k}`]))];
}
const { checkCueito, currentModel } = await import('../src/lib/cueito.js');
const { s3 } = await import('../src/lib/s3.js');
const { charge, cleanLine, readWav, setPauseUnit, speak, splitText, voicePieces, writeWav } = await import('../src/lib/speech.js');
const { EMOTION_IDS, STYLE_IDS, VOICES, VOICE_IDS, spokenWords, voiceCredits, voiceTags } = await import('@framity/shared/studio/voices');

const { memoryDb } = await import('./memory-db.js');
const memory = memoryDb(); // brand kits, Storage, templates and skills
const rows = new Map();
const account = { id: 'u', status: 'active', plan: 'free', creditsUsed: 0, topupCredits: 0, createdAt: new Date() };
const charges = []; // UsageEvent rows
const mediaRows = new Map();
let brokenRow = 0; // the n-th media row can't be saved
const later = (v) => new Promise((r) => setTimeout(r, 3, v)); // a database takes a moment, so calls can overlap
const keyOf = (w) => w.userId_clientId.clientId;
const TABLES = {
  mcpToken: { findUnique: async () => ({ id: 't', userId: 'u', kind: 'pat', name: 'MCP check', scopes: tokenScopes.slice(), lastUsedAt: new Date() }) },
  user: {
    findUnique: async () => ({ ...account }),
    update: async ({ data }) => {
      for (const [k, v] of Object.entries(data)) account[k] = v?.increment !== undefined ? account[k] + v.increment : v?.decrement !== undefined ? account[k] - v.decrement : v;
      return { ...account };
    },
  },
  usageEvent: { create: async ({ data }) => charges.push(data) },
  plan: { count: async () => 1, findMany: async () => [{ code: 'free', name: 'Free', storageMb: 3, creditsPerMonth: 50 }] },
  project: { findMany: async () => [] }, storageFile: memory.table('storageFile'), brandAsset: memory.table('brandAsset'), brandKit: memory.table('brandKit'), reelTemplate: memory.table('reelTemplate'), aiSkill: memory.table('aiSkill'), setting: memory.table('setting'),
  studioMedia: {
    findMany: async () => [...mediaRows.values()],
    create: async ({ data }) => {
      if (brokenRow && mediaRows.size + 1 === brokenRow) throw new Error('database gone');
      const row = { id: `r_${data.mediaId}`, ...data };
      mediaRows.set(row.id, row);
      return row;
    },
    delete: async ({ where }) => mediaRows.delete(where.id),
  },
  studioProject: {
    findUnique: ({ where }) => later(rows.get(keyOf(where)) || null),
    create: ({ data }) => { rows.set(data.clientId, data); return later(data); },
    update: ({ where, data }) => { const row = { ...rows.get(keyOf(where)), ...data }; rows.set(keyOf(where), row); return later(row); },
  },
  studioCheckpoint: { findFirst: async () => ({ id: 'c' }) },
  folder: memory.table('folder'), file: {},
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
/** A quiet tone as a 16-bit stereo WAV file. */
const wav = (seconds, rate = 48000) => {
  const data = Buffer.alloc(Math.round(rate * seconds) * 4);
  for (let i = 0; i < data.length; i += 2) data.writeInt16LE(Math.round(3000 * Math.sin(i / 40)), i);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 4, 28);
  head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
};
const reel = () => {
  const doc = newProject('MCP check');
  Object.assign(doc.settings, { aspect: '9:16', resolution: '1080p', fps: 30 });
  return doc;
};
/** Storage kept in memory while fn runs, and a project with clips in the (in-memory) database. */
async function withStorage(name, fn, clips = []) {
  const send = s3.send;
  s3.send = async (c) => { c.input.Body?.destroy?.(); return {}; };
  const doc = newProject(name);
  for (const clip of clips) ops.placeClip(doc, clip, { start: clip.start || 0 });
  rows.set(doc.id, { id: doc.id, userId: 'u', clientId: doc.id, name, doc: JSON.stringify(doc), version: 1 });
  const now = () => JSON.parse(rows.get(doc.id).doc);
  try {
    await fn(doc.id, now, () => rows.get(doc.id).version);
  } finally {
    s3.send = send;
    mediaRows.clear();
  }
}
/** Stands in for the user's open editor: makes a tone for every sound it is asked for. */
function fakeEditor(projectId, sound = async (made) => wav(made.seconds || 1, made.seconds ? 300 : 48000)) {
  const asked = [];
  const stop = onProjectEvent('u', projectId, async (e) => {
    if (e.type !== 'request') return;
    let answer = { ok: true };
    if (e.kind === 'sound') {
      try {
        const sounds = [];
        for (const one of e.sounds) {
          asked.push(one);
          await receiveSound('u', projectId, one.id, Readable.from([await sound(one.made)]));
          sounds.push({ id: one.id, peak_at: 0.4 });
        }
        answer = { sounds };
      } catch (err) {
        answer = { error: err.message };
      }
    }
    answerRequest('u', projectId, e.id, answer);
  });
  return { asked, stop };
}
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
await check('corner_radius and glass: set, animate, report, refuse', () => {
  const doc = reel();
  const { clip_id } = run(doc, 'add_shape', { type: 'rect', width: 0.5, height: 0.2, fill: 'rgba(255,255,255,0.12)', corner_radius: 40, glass: { blur: 30 } });
  const clip = doc.clips.find((c) => c.id === clip_id);
  assert.deepEqual(clip.corners, { tl: 40, tr: 40, br: 40, bl: 40 });
  assert.deepEqual(clip.glass, { blur: 30, saturation: 0, brightness: 0, on: true });
  run(doc, 'set_keyframes', { clip_id, property: 'glass.blur', keyframes: [{ time: 0, value: 0 }, { time: 1, value: 30 }] });
  run(doc, 'set_keyframes', { clip_id, property: 'corner.tl', keyframes: [{ time: 0, value: 0 }, { time: 1, value: 40 }] });
  assert.equal(valueAt(clip, 'glass.blur', 0), 0);
  assert.equal(valueAt(clip, 'corner.tl', 1), 40);
  assert.equal(valueAt(clip, 'corner.tr', 0), 40);
  run(doc, 'set_layer', { clip_id, corner_radius: [10, 20, 30, 40], glass: null });
  assert.deepEqual(clip.corners, { tl: 10, tr: 20, br: 30, bl: 40 });
  assert.equal(clip.glass, null);
  assert.equal(Object.keys(clip.keyframes).filter((k) => /^(glass|corner)\./.test(k)).length, 0);
  assert.throws(() => run(doc, 'set_keyframes', { clip_id, property: 'glass.blur', keyframes: [{ time: 0, value: 0 }] }), /no glass/);
  assert.throws(() => run(doc, 'set_layer', { clip_id, glass: { blurr: 3 } }), /not one of/);
  assert.throws(() => run(doc, 'set_layer', { clip_id, corner_radius: [1, 2] }), /top left/);
  const circle = run(doc, 'add_shape', { type: 'circle' });
  assert.throws(() => run(doc, 'update_shape', { clip_id: circle.clip_id, corner_radius: 10 }), /rect and roundRect/);
  const adj = run(doc, 'add_layer', { kind: 'adjustment' });
  assert.throws(() => run(doc, 'set_layer', { clip_id: adj.clip_id, glass: {} }), /can't have glass/);
  assert.ok(run(doc, 'set_mask', { clip_id: adj.clip_id, shape: 'rect' }).mask_id);
});
await check('import_svg: style sheets, one layer or a layer per part, in place', () => {
  const svg = '<svg viewBox="0 0 200 100"><style>.a,.b{fill:#ff0000}.b{fill:#00ff00;stroke:#0000ff}</style><rect id="Left_x20_box" class="a" width="100" height="100"/><circle class="b" cx="150" cy="50" r="50"/><text>hi</text></svg>';
  const doc = reel();
  const one = run(doc, 'import_svg', { svg, width: 0.5 });
  assert.equal(one.layers.length, 1);
  assert.deepEqual(one.left_out, ['text']);
  assert.equal(one.width, 0.5);
  const two = run(doc, 'import_svg', { svg, width: 0.5, layers: 'parts', name: 'Logo' });
  assert.deepEqual(two.layers.map((l) => l.name), ['Left box', 'Logo 2']);
  assert.deepEqual(two.layers.map((l) => l.x), [-0.125, 0.125]);
  const [left, right] = two.layers.map((l) => doc.clips.find((c) => c.id === l.clip_id));
  assert.equal(left.shape.fill, '#ff0000');
  assert.equal(right.shape.fill, '#00ff00');
  assert.ok(left.groupId && left.groupId === right.groupId);
  // the first part of the drawing is the lowest layer
  const row = (c) => doc.tracks.findIndex((t) => t.id === c.trackId);
  assert.ok(row(left) > row(right));
  doc.media.push({ id: 'm_svg', name: 'logo.png', type: 'image', svg }, { id: 'm_png', name: 'x.png', type: 'image' });
  assert.equal(run(doc, 'import_svg', { media_id: 'm_svg' }).layers[0].name, 'logo');
  assert.throws(() => run(doc, 'import_svg', { media_id: 'm_png' }), /no SVG source/);
  assert.throws(() => run(doc, 'import_svg', { svg: '<svg><text>x</text></svg>' }), /nothing that can be drawn/);
  const many = `<svg>${'<rect width="5" height="5"/>'.repeat(101)}</svg>`;
  assert.throws(() => run(doc, 'import_svg', { svg: many, layers: 'parts' }), /at most 100/);
});
await check('edit_shape_contents: a shape with a hole and two outlines, kept in one layer, animated', () => {
  const doc = reel();
  const { clip_id } = run(doc, 'add_shape', { type: 'rect', fill: '#ff0000', stroke: '#00ff00', stroke_width: 8, operators: { zigzag: { size: 10 } } });
  const listed = run(doc, 'edit_shape_contents', { clip_id }).contents;
  assert.deepEqual(listed.map((i) => i.type), ['path', 'stroke', 'fill', 'zigzag']);
  assert.equal(listed[1].width, 8);
  assert.equal(listed[3].zzSize, 10);
  const r = run(doc, 'edit_shape_contents', { clip_id, changes: [
    { action: 'clear' },
    { action: 'add', item: { type: 'rect' } },
    { action: 'add', item: { type: 'circle', set: { w: 0.5, h: 0.5 } } },
    { action: 'add', item: { type: 'merge', set: { mode: 'subtract' } } },
    { action: 'add', item: { type: 'stroke', set: { width: 4, color: '#ffffff' } } },
    { action: 'add', item: { type: 'stroke', set: { width: 12, color: '#0000ff' } } },
    { action: 'add', item: { type: 'fill', set: { color: '#ff0000' } } },
    { action: 'add', item: { type: 'group', items: [{ type: 'path', d: 'M0 0L1 0L1 1Z' }, { type: 'fill' }] } },
  ] });
  assert.equal(r.made.length, 7);
  const [, circle] = r.made;
  run(doc, 'set_keyframes', { clip_id, property: `item.${circle}.w`, keyframes: [{ time: 0, value: 0.1 }, { time: 1, value: 0.5 }] });
  assert.equal(doc.clips[0].keyframes[`item.${circle}.w`].length, 2);
  assert.throws(() => run(doc, 'set_keyframes', { clip_id, property: `item.${circle}.zzSize`, keyframes: [{ time: 0, value: 1 }] }), /edit_shape_contents/);
  assert.throws(() => run(doc, 'edit_shape_contents', { clip_id, changes: [{ action: 'update', item_id: circle, set: { nope: 1 } }] }), /has no "nope"/);
  run(doc, 'update_shape', { clip_id, fill: '#00ff00' });
  assert.equal(doc.clips[0].shape.items.find((i) => i.type === 'fill').color, '#00ff00');
  run(doc, 'edit_shape_contents', { clip_id, changes: [{ action: 'remove', item_id: circle }] });
  assert.equal(doc.clips[0].keyframes[`item.${circle}.w`], undefined);
});
await check('import_svg: a heavy file is slimmed, a 3D layer can have glass', () => {
  const noise = `<!--${'x'.repeat(90_000)}--><metadata>${'y'.repeat(90_000)}</metadata>`;
  const slim = slimSvg(`<svg viewBox="0 0 10 10">${noise}<rect width="10" height="10" fill="#ff0000"/></svg>`);
  assert.ok(slim.length < 200, `${slim.length} characters left`);
  assert.equal(run(reel(), 'import_svg', { svg: slim }).layers.length, 1);
  const doc = reel();
  const { clip_id } = run(doc, 'add_shape', { type: 'roundRect' });
  run(doc, 'set_layer', { clip_id, three_d: true, glass: { blur: 20 } });
  assert.equal(doc.clips[0].glass.blur, 20);
});
await check('3D shapes, layers that face the camera, orbit null, 3D glasses', () => {
  const doc = reel(); // 1080 x 1920
  const shape = run(doc, 'add_layer', { kind: 'shape_3d', mesh: { shape: 'torus', color: '#ff0000', width: 300, tube: 20 } });
  const mesh = doc.clips.find((c) => c.id === shape.clip_id);
  assert.equal(mesh.kind, 'model');
  assert.deepEqual([mesh.model.primitive, mesh.model.color, mesh.model.w, mesh.model.tube], ['torus', '#ff0000', 300, 20]);
  run(doc, 'set_keyframes', { clip_id: mesh.id, property: 'mesh.w', keyframes: [{ time: 0, value: 100 }, { time: 1, value: 500 }] });
  assert.ok(valueAt(mesh, 'mesh.w', 0.5) > 100 && valueAt(mesh, 'mesh.w', 0.5) < 500);
  assert.throws(() => run(doc, 'set_layer', { clip_id: mesh.id, mesh: { shape: 'teapot' } }), /3D shape/);
  const flat = run(doc, 'add_text', { text: 'Hi', duration: 4 });
  const text = doc.clips.find((c) => c.id === flat.clip_id);
  assert.throws(() => run(doc, 'set_layer', { clip_id: text.id, mesh: { width: 3 } }), /3D shapes/);
  assert.throws(() => run(doc, 'set_layer', { clip_id: text.id, auto_orient: 'camera' }), /3D/);
  run(doc, 'set_layer', { clip_id: text.id, three_d: true, auto_orient: 'camera' });
  assert.equal(describeLayer(text).auto_orient, 'camera');
  assert.throws(() => run(doc, 'add_layer', { kind: 'orbit_null' }), /no camera/);
  const camId = run(doc, 'add_layer', { kind: 'camera', camera: { look_at: [540, 480, 200], stereo: 'anaglyph', stereo_depth: 4 } }).clip_id;
  const cam = doc.clips.find((c) => c.id === camId);
  assert.deepEqual([cam.cam.stereo, cam.cam.stereoDepth], ['anaglyph', 4]);
  const before = ['x', 'y', 'z'].map((k) => cam.transform[k]);
  const orbitId = run(doc, 'add_layer', { kind: 'orbit_null' }).clip_id;
  const orbit = doc.clips.find((c) => c.id === orbitId);
  assert.equal(cam.parentId, orbit.id);
  assert.ok(orbit.threeD);
  assert.deepEqual([orbit.transform.x, orbit.transform.y, orbit.transform.z], [0, -0.25, 200]);
  // the two together put the camera where it was
  ['x', 'y', 'z'].forEach((k, i) => assert.ok(Math.abs(cam.transform[k] + orbit.transform[k] - before[i]) < 1e-9, k));
  assert.throws(() => run(doc, 'add_layer', { kind: 'orbit_null' }), /already follows/);
});
await check('animate_along_path: a few curved keyframes on the line, facing along it', () => {
  const doc = reel(); // 1080 x 1920
  const { clip_id } = run(doc, 'add_shape', { type: 'arrow', duration: 4 });
  const clip = doc.clips[0];
  const at = (t) => [(valueAt(clip, 'x', t) + 0.5) * 1080, (valueAt(clip, 'y', t) + 0.5) * 1920];
  // a half circle, radius 300, around 540, 960
  const path = 'M240 960 A300 300 0 0 1 840 960';
  const out = run(doc, 'animate_along_path', { clip_id, path, duration: 2, ease: 'linear', turn: true, turn_offset: 90 });
  assert.ok(out.keyframes <= 5, `${out.keyframes} keyframes`);
  assert.ok(Math.abs(out.length_px - 942) < 4, `${out.length_px} px`);
  assert.equal(clip.orient, true);
  assert.equal(clip.transform.rotation, 90);
  for (let i = 0; i <= 20; i++) {
    const [x, y] = at(i / 10), a = Math.PI * (1 - i / 20);
    assert.ok(Math.hypot(x - 540 - 300 * Math.cos(a), y - 960 + 300 * Math.sin(a)) < 3, `off the line at ${i / 10}: ${x}, ${y}`);
  }
  for (const ease of ['easeInOut', 'bounceOut', 'hold', 'spring(180, 9)', [0.2, 0, 0, 1]]) {
    run(doc, 'animate_along_path', { clip_id, path: 'M100 100 C300 100 300 500 500 500 S900 900 1000 1200', duration: 3, ease, turn: true });
    const [x, y] = at(4);
    assert.ok(Math.hypot(x - 1000, y - 1200) < 0.1, `${ease} ends at ${x}, ${y}`);
    for (const k of ['x', 'y']) clip.keyframes[k].forEach((f, i, all) => assert.ok(Number.isFinite(f.v) && (!i || f.t > all[i - 1].t), `${ease}: ${k} ${i}`));
  }
  assert.throws(() => run(doc, 'animate_along_path', { clip_id, path: 'M0 0 L10 0 M5 5 L6 6' }), /one line/);
  assert.throws(() => run(doc, 'animate_along_path', { clip_id, path: 'M5 5 L5 5' }), /no length/);
});
await check('set_motion_path: points, handles, reshaping, auto_orient', () => {
  const doc = reel();
  const { clip_id } = run(doc, 'add_text', { text: 'Go', duration: 4 });
  const clip = doc.clips[0];
  const points = [{ time: 2, x: 0.3, y: 0.3 }, { time: 0, x: -0.3, y: 0.3 }, { time: 1, x: 0, y: -0.2 }];
  assert.equal(run(doc, 'set_motion_path', { clip_id, points, auto_orient: true }).points, 3);
  assert.deepEqual(clip.keyframes.x.map((k) => k.v), [-0.3, 0, 0.3]);
  assert.ok(clip.keyframes.x[1].so > 0 && clip.keyframes.x[1].si < 0);
  assert.equal(valueAt(clip, 'y', 1), -0.2);
  const shown = JSON.stringify(TOOLS_BY_NAME.get('get_project') && describeLayer(clip));
  assert.match(shown, /auto_orient/);
  run(doc, 'set_motion_path', { clip_id, curve: 'straight', auto_orient: false });
  assert.equal(clip.keyframes.x[1].so, undefined);
  assert.equal(clip.orient, false);
  run(doc, 'set_motion_path', { clip_id, points: [{ time: 0, x: 0, y: 0, out: [0, -0.3] }, { time: 1, x: 0.4, y: 0, in: [0, -0.3] }] });
  assert.ok(valueAt(clip, 'y', 0.5) < -0.2);
  // set_keyframes on one side takes the curve off
  run(doc, 'set_keyframes', { clip_id, property: 'x', keyframes: [{ time: 0, value: 0, ease: 'linear' }, { time: 1, value: 1 }] });
  assert.equal(valueAt(clip, 'y', 0.5), 0);
  assert.throws(() => run(doc, 'set_motion_path', { clip_id, points: [points[0], points[0]] }), /time of its own/);
  assert.throws(() => run(doc, 'set_motion_path', { clip_id }), /Give points/);
  const still = run(doc, 'add_text', { text: 'x' });
  assert.throws(() => run(doc, 'set_motion_path', { clip_id: still.clip_id, curve: 'smooth' }), /does not move/);
});
await check('springs: as an ease, checked, in real seconds', () => {
  const doc = reel();
  const { clip_id } = run(doc, 'add_text', { text: 'Go', duration: 4 });
  const clip = doc.clips[0];
  const set = (ease) => run(doc, 'set_keyframes', { clip_id, property: 'scale', keyframes: [{ time: 0, value: 0, ease }, { time: 2, value: 1 }] });
  set('spring( 180, 9 )');
  assert.equal(clip.keyframes.scale[0].ease, 'spring(180,9,1)');
  assert.ok(Math.max(...Array.from({ length: 40 }, (_, i) => valueAt(clip, 'scale', i / 20))) > 1.2, 'it does not swing over');
  assert.equal(valueAt(clip, 'scale', 2), 1);
  assert.throws(() => set('spring(bouncy)'), /written/);
  assert.throws(() => set('spring(5000, 9, 1)'), /stiffness/);
});
await check('morph_shape: type, path, svg, another layer, one after the other', () => {
  const doc = reel();
  const { clip_id } = run(doc, 'add_shape', { type: 'rect', width: 0.3, height: 0.1, fill: '#ff0000', duration: 6 });
  const clip = doc.clips[0];
  const goal = run(doc, 'add_shape', { type: 'circle', width: 0.2, fill: '#00ff00' });
  const a = run(doc, 'morph_shape', { clip_id, into_clip_id: goal.clip_id, hide_target: true, from: 1, duration: 1, ease: 'spring(170, 26, 1)' });
  assert.deepEqual([a.morphs_from, a.morphs_to, a.shape_keyframes], [1, 2, 2]);
  assert.equal(doc.clips.find((c) => c.id === goal.clip_id).hidden, true);
  assert.equal(valueAt(clip, 'shape.fill', 2), '#00ff00');
  assert.equal(Math.round(valueAt(clip, 'shape.h', 2)), Math.round(valueAt(clip, 'shape.w', 2)));
  assert.equal(run(doc, 'morph_shape', { clip_id, type: 'star', from: 3 }).shape_keyframes, 4);
  run(doc, 'morph_shape', { clip_id, svg: '<svg viewBox="0 0 10 10"><path fill="#0000ff" fill-rule="evenodd" d="M0 0H10V10H0Z M3 3H7V7H3Z"/></svg>', from: 5 });
  assert.equal(valueAt(clip, 'shape.path', 6).length, 2);
  assert.equal(valueAt(clip, 'shape.fill', 6), '#0000ff');
  run(doc, 'set_keyframes', { clip_id, property: 'shape.path', view_box: '0 0 100 100', keyframes: [{ time: 0, value: 'M0 0H100V100Z' }, { time: 1, value: 'M50 0L100 100H0Z' }] });
  assert.deepEqual(valueAt(clip, 'shape.path', 0)[0].points.map((p) => [p.x, p.y]), [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5]]);
  run(doc, 'set_keyframes', { clip_id, property: 'shape.path', keyframes: [] });
  assert.equal(clip.shape.type, 'path');
  const text = run(doc, 'add_text', { text: 'x' });
  assert.throws(() => run(doc, 'morph_shape', { clip_id: text.clip_id, type: 'star' }), /text_to_shapes/);
  assert.throws(() => run(doc, 'morph_shape', { clip_id }), /Give one of/);
  assert.throws(() => run(doc, 'morph_shape', { clip_id, into_clip_id: clip_id }), /another shape/);
});
await check('saas: mockup, cursor, scenes in every shape', () => {
  const doc = reel();
  const m = run(doc, 'add_device_mockup', { device: 'phone', theme: 'dark', transform: { x: 0.1 } });
  assert.deepEqual(m.hooks, ['Screen']);
  doc.media.push({ id: 'v1', type: 'video', name: 'Rec', width: 1920, height: 1080, duration: 9 });
  const full = run(doc, 'add_device_mockup', { media_id: 'v1', url: 'x.com' });
  assert.equal(full.duration, 9);
  assert.throws(() => run(doc, 'add_device_mockup', { media_id: 'nope' }), /No media/);
  const c = run(doc, 'add_cursor', { stops: [{ time: 1, x: 0.2, y: 0.2 }, { time: 2, x: 0, y: 0, click: true }, { time: 3, x: -0.2, y: 0.1, click: true }], parent: m.clip_id });
  const cursor = doc.clips.find((x) => x.id === c.clip_id);
  assert.deepEqual([c.clicks, cursor.start, cursor.motion.clicks, cursor.keyframes.x.length], [2, 0.5, '1.5, 2.5', 3]);
  for (const aspect of ['16:9', '9:16', '1:1']) {
    const d = newProject('s'); d.settings.aspect = aspect;
    for (const scene of ['hero', 'features', 'pricing', 'logos', 'dashboard', 'testimonial', 'cta']) assert.ok(run(d, 'add_scene', { scene, theme: 'dark', accent: '#22c55e' }).hooks.length || scene === 'dashboard', scene);
  }
  const s = run(doc, 'add_scene', { scene: 'pricing', content: { title: 'Prices', plans: [{ name: 'One', price: 9, features: ['a', 'b'] }] } });
  assert.ok(s.hooks.includes('Plan 1 price') && !s.hooks.includes('Plan 2 price'));
  assert.throws(() => run(doc, 'add_scene', { scene: 'hero', content: { headline: 'x' } }), /has no "headline"/);
  run(doc, 'add_scene', { scene: 'hero', content: { device: 'none', subtitle: null } });
  run(doc, 'add_scene', { scene: 'dashboard', content: { chart: null } });
  run(doc, 'add_scene', { scene: 'logos', media_ids: ['v1'] });
});
await check('set_layout: a new box, more clips, order, a box in a box, off', () => {
  const doc = reel();
  const [a, b] = ['Get started', 'Now'].map((text) => run(doc, 'add_text', { text, style: { size: 50 } }).clip_id);
  const box = run(doc, 'set_layout', { clip_ids: [a, b], direction: 'row', gap: 30, padding: [40, 20], fill: '#ff0000' });
  const clip = (id) => doc.clips.find((c) => c.id === id);
  assert.ok(clip(a).transform.x < clip(b).transform.x);
  assert.ok(doc.tracks.findIndex((t) => t.id === clip(box.clip_id).trackId) > doc.tracks.findIndex((t) => t.id === clip(b).trackId));
  const wide = clip(box.clip_id).shape.w;
  const c = run(doc, 'add_text', { text: 'More words', style: { size: 50 } }).clip_id;
  assert.deepEqual(run(doc, 'set_layout', { box_id: box.clip_id, clip_ids: [c] }).auto_layout.clips, [a, b, c]);
  assert.ok(clip(box.clip_id).shape.w > wide);
  run(doc, 'set_layout', { box_id: box.clip_id, order: [c] });
  assert.ok(clip(c).transform.x < clip(a).transform.x);
  const outer = run(doc, 'set_layout', { clip_ids: [box.clip_id] });
  assert.equal(clip(outer.clip_id).shape.w > clip(box.clip_id).shape.w, true);
  assert.throws(() => run(doc, 'set_layout', { box_id: box.clip_id, clip_ids: [outer.clip_id] }), /inside itself/);
  run(doc, 'set_layout', { box_id: box.clip_id, off: true });
  assert.equal(clip(box.clip_id).flow, undefined);
});
await check('auto_zoom: given points', async () => {
  const { zoomAt } = await import('../src/lib/mcp/saasTools.js');
  const doc = reel();
  const { clip_id } = run(doc, 'add_device_mockup', { duration: 10 });
  const z = zoomAt(doc, { clip_id, points: [{ time: 2, x: 0.8, y: 0.2 }, { time: 7, x: 0.1, y: 0.9, zoom: 3 }] }, {});
  assert.equal(z.zooms, 2);
  assert.equal(valueAt(doc.clips[0], 'scale', 7.5), 3);
  assert.throws(() => zoomAt(doc, { clip_id, points: [{ time: 20, x: 0, y: 0 }] }, {}), /outside the clip/);
});
await check('set_text_animator: preset, own, change, remove', () => {
  const doc = reel();
  const { clip_id } = run(doc, 'add_text', { text: 'Build faster' });
  const clip = doc.clips[0];
  assert.equal(run(doc, 'set_text_animator', { clip_id, preset: 'riseWords' }).text_animators.length, 1);
  assert.equal(clip.text.advanced, true);
  const own = { props: { opacity: 0, y: 60 }, selectors: [{ type: 'range', based_on: 'words', shape: 'rampUp', end: 40, animate: { prop: 'offset', from: -40, to: 100, duration: 1 } }, { type: 'wiggly', wiggles_per_second: 3 }] };
  const two = run(doc, 'set_text_animator', { clip_id, animators: [own], keep: true }).text_animators;
  assert.equal(two.length, 2);
  run(doc, 'set_text_animator', { clip_id, animators: [{ id: two[1].id, props: { scale: 0 } }] });
  assert.deepEqual([clip.text.animators.length, clip.text.animators[1].props], [2, { scale: 0 }]);
  run(doc, 'set_text_animator', { clip_id, remove: [two[0].id] });
  assert.equal(clip.text.animators.length, 1);
  assert.throws(() => run(doc, 'set_text_animator', { clip_id, animators: [{ props: { x: 1 }, selectors: [{ type: 'expression', expression: 'alert(1)' }] }] }), /Unknown function/);
  assert.throws(() => run(doc, 'set_text_animator', { clip_id, animators: [{ props: { x: 1 }, selectors: [{ type: 'wiggly', start: 3 }] }] }), /has no start/);
  run(doc, 'set_text_animator', { clip_id, off: true });
  assert.equal(clip.text.advanced, false);
});
await check('set_control: made, animated, read, deleted', () => {
  const doc = reel();
  const { clip_id } = run(doc, 'add_layer', { kind: 'null', name: 'Controls' });
  const c = run(doc, 'set_control', { clip_id, name: 'Speed', value: 40 });
  assert.equal(c.read_with, 'thisComp.layer("Controls").effect("Speed")()');
  run(doc, 'set_keyframes', { clip_id, property: c.animate_as, keyframes: [{ time: 0, value: 0 }, { time: 1, value: 1 }] });
  const s = run(doc, 'add_shape', { type: 'rect' });
  run(doc, 'set_expression', { clip_id: s.clip_id, property: 'rotation', code: c.read_with });
  assert.throws(() => run(doc, 'set_control', { clip_id, name: 'Speed' }), /already has/);
  run(doc, 'set_control', { clip_id, control_id: c.control_id, delete: true });
  const nul = doc.clips.find((x) => x.id === clip_id);
  assert.deepEqual([nul.controls.length, Object.keys(nul.keyframes)], [0, []]);
});
await check('Source Text keyframes: the words hold, split, and one expression reads them', () => {
  const doc = reel();
  const { clip_id } = run(doc, 'add_text', { text: 'One', start: 0, duration: 3 });
  run(doc, 'set_keyframes', { clip_id, property: 'text.content', keyframes: [{ time: 0, value: 'One' }, { time: 1, value: 'Two', ease: 'linear' }, { time: 2, value: '#fff' }] });
  const c = doc.clips.find((x) => x.id === clip_id);
  assert.deepEqual([0, 0.99, 1, 1.5, 2.5].map((t) => textAt(c, t)), ['One', 'One', 'Two', 'Two', '#fff']);
  assert.ok(c.keyframes['text.content'].every((f) => f.ease === 'hold'));
  assert.throws(() => run(doc, 'update_clip', { clip_id, text: { content: 'x' } }), /animated/);
  const [right] = ops.splitAt(doc, 1.5, [clip_id]);
  const r = doc.clips.find((x) => x.id === right);
  assert.deepEqual([textAt(c, 1.4), textAt(r, 0), textAt(r, 1)], ['Two', 'Two', '#fff']);
  ops.setWords(r, 'New', 1);
  assert.deepEqual([textAt(r, 0), textAt(r, 1)], ['Two', 'New']);
  run(doc, 'set_keyframes', { clip_id, property: 'text.content', keyframes: [] });
  assert.equal(textAt(c, 0), 'Two');
});
await check('color, dropdown and layer controls drive expressions', () => {
  const doc = reel();
  const { clip_id } = run(doc, 'add_layer', { kind: 'null', name: 'Controls' });
  const s = run(doc, 'add_shape', { type: 'rect' }), target = run(doc, 'add_shape', { type: 'rect' });
  const nul = doc.clips.find((x) => x.id === clip_id), shape = doc.clips.find((x) => x.id === s.clip_id);
  setExprScope({ clips: doc.clips, tracks: doc.tracks, W: 1080, H: 1920, fps: 30 });
  const col = run(doc, 'set_control', { clip_id, type: 'color', name: 'Brand', value: '#ff0000' });
  run(doc, 'set_expression', { clip_id: s.clip_id, property: 'shape.fill', code: col.read_with });
  assert.equal(valueAt(shape, 'shape.fill', 0), 'rgba(255,0,0,1)');
  run(doc, 'set_keyframes', { clip_id, property: col.animate_as, keyframes: [{ time: 0, value: '#000000', ease: 'linear' }, { time: 1, value: '#ffffff' }] });
  assert.equal(valueAt({ ...shape }, 'shape.fill', 0.5), 'rgba(128,128,128,1)');
  assert.throws(() => run(doc, 'set_expression', { clip_id: s.clip_id, property: 'shape.fill', code: '5' }), /colour/i);
  const menu = run(doc, 'set_control', { clip_id, type: 'dropdown', name: 'Mode', items: ['Slow', 'Fast'], value: 'Fast' });
  assert.equal(menu.value, 2);
  run(doc, 'set_expression', { clip_id: s.clip_id, property: 'rotation', code: `${menu.read_with} * 10` });
  assert.equal(valueAt(shape, 'rotation', 0), 20);
  assert.throws(() => run(doc, 'set_control', { clip_id, control_id: menu.control_id, value: 3 }), /items are/);
  run(doc, 'set_keyframes', { clip_id, property: menu.animate_as, keyframes: [{ time: 0, value: 1 }, { time: 1, value: 2 }] });
  assert.deepEqual([valueAt(nul, menu.animate_as, 0.9), valueAt(nul, menu.animate_as, 1)], [1, 2]);
  const lay = run(doc, 'set_control', { clip_id, type: 'layer', name: 'Target', value: target.clip_id });
  setBaseValue(doc.clips.find((x) => x.id === target.clip_id), 'rotation', 33);
  run(doc, 'set_expression', { clip_id: s.clip_id, property: 'rotation', code: `${lay.read_with}.rotation` });
  assert.equal(valueAt({ ...shape }, 'rotation', 0), 33);
});
await check('layer markers: move with the layer, read, split, deleted', () => {
  const doc = reel();
  const { clip_id } = run(doc, 'add_shape', { type: 'rect', start: 1, duration: 4 });
  const c = doc.clips.find((x) => x.id === clip_id);
  const m = run(doc, 'add_marker', { clip_id, time: 1, label: 'Hit' });
  assert.equal(m.time, 2);
  setExprScope({ clips: doc.clips, tracks: doc.tracks, W: 1080, H: 1920, fps: 30, markers: [] });
  run(doc, 'set_expression', { clip_id, property: 'rotation', code: 'marker.key("Hit").time * 10' });
  assert.equal(valueAt(c, 'rotation', 0), 20);
  c.start = 2;
  assert.equal(valueAt({ ...c }, 'rotation', 0), 30);
  run(doc, 'add_marker', { clip_id, time: 3 });
  const [right] = ops.splitAt(doc, 4, [clip_id]);
  assert.deepEqual([c.markers.map((x) => x.t), doc.clips.find((x) => x.id === right).markers.map((x) => x.t)], [[1], [1]]);
  run(doc, 'delete_markers', { clip_id, all: true });
  assert.equal(c.markers, undefined);
});
await check('set_cloner: modes, keyframes, off, wrong settings', () => {
  const doc = reel();
  const { clip_id } = run(doc, 'add_shape', { type: 'rect', width: 0.1, height: 0.1 });
  const clip = doc.clips.find((c) => c.id === clip_id);
  assert.equal(run(doc, 'set_cloner', { clip_id, mode: 'circle', count: 8, radius: 260, align: true, delay: 0.05, order: 'center' }).cloner.radius, 260);
  assert.throws(() => run(doc, 'set_cloner', { clip_id, cols: 4 }), /not for a circle/);
  run(doc, 'set_keyframes', { clip_id, property: 'clone.count', keyframes: [{ time: 0, value: 1 }, { time: 1, value: 9 }] });
  assert.equal(valueAt(clip, 'clone.count', 0.5) > 1, true);
  const list = cloneList(clip.cloner, (k) => valueAt(clip, `clone.${k}`, 1));
  assert.equal(list.length, 9);
  assert.ok(Math.abs(Math.hypot(list[4].x, list[4].y) - 260) < 1e-6);
  assert.equal(run(doc, 'set_cloner', { clip_id, mode: 'grid', cols: 5, rows: 4 }).cloner.gapY, 220);
  assert.throws(() => run(doc, 'set_cloner', { clip_id, cols: 40, rows: 40 }), /more than 200/);
  assert.equal(describeLayer(clip).cloner.cols, 5);
  run(doc, 'set_cloner', { clip_id, off: true });
  assert.equal(clip.keyframes['clone.count'], undefined);
  assert.throws(() => run(doc, 'set_keyframes', { clip_id, property: 'clone.count', keyframes: [{ time: 0, value: 1 }] }), /no cloner/);
});
await check('keyframes on text animators, 3D letters and text numbers', () => {
  const doc = reel();
  const { clip_id } = run(doc, 'add_text', { text: 'Hello there' });
  const clip = doc.clips.find((c) => c.id === clip_id);
  assert.throws(() => run(doc, 'set_keyframes', { clip_id, property: 'ta.x.start', keyframes: [{ time: 0, value: 1 }] }), /set_text_animator first/);
  const [an] = run(doc, 'set_text_animator', { clip_id, animators: [{ props: { ry: 90, z: 500 }, selectors: [{ type: 'range', animate: { prop: 'end', from: 0, to: 100 } }] }] }).text_animators;
  const key = `ta.${an.selectors[0].id}.end`;
  run(doc, 'set_keyframes', { clip_id, property: key, keyframes: [{ time: 0, value: 0 }, { time: 2, value: 100, ease: 'linear' }] });
  run(doc, 'set_keyframes', { clip_id, property: `ta.${an.id}.ry`, keyframes: [{ time: 0, value: 45 }] });
  const live = liveAnimators(clip, (k) => valueAt(clip, k, 2));
  assert.equal(live[0].selectors[0].end, 100);
  assert.equal(live[0].selectors[0].animate.prop, 'none'); // keyframes instead of the sweep
  const letters = evaluateAnimators(live, ['Hello there'], 2, 4, '#fff');
  assert.equal(letters[0].ry, 45);
  assert.equal(letters[0].dz, 500);
  assert.throws(() => run(doc, 'set_keyframes', { clip_id, property: `ta.${an.id}.blur`, keyframes: [{ time: 0, value: 1 }] }), /a prop it has/);
  run(doc, 'set_keyframes', { clip_id, property: 'text.size', keyframes: [{ time: 0, value: 40 }, { time: 1, value: 120 }] });
  assert.equal(valueAt(clip, 'text.size', 1), 120);
});
await check('expressions: sourceRectAtTime, posterizeTime, markers, another title\'s words', () => {
  const doc = reel();
  const { clip_id: titleId } = run(doc, 'add_text', { text: 'A long title' });
  const title = doc.clips.find((c) => c.id === titleId);
  title.name = 'Title';
  const box = run(doc, 'add_shape', { type: 'rect', width: 0.1, height: 0.1 }).clip_id;
  doc.markers = [{ id: 'm', time: 1, label: 'Drop' }];
  run(doc, 'set_expression', { clip_id: box, property: 'shape.size', code: 'r = thisComp.layer("Title").sourceRectAtTime()\n[r.width + 80, r.height + 50]' });
  run(doc, 'set_expression', { clip_id: box, property: 'rotation', code: 'posterizeTime(4)\ntime * 90' });
  run(doc, 'set_expression', { clip_id: box, property: 'opacity', code: 'time > thisComp.marker.key("drop").time ? 100 : 0' });
  assert.throws(() => run(doc, 'set_expression', { clip_id: box, property: 'opacity', code: 'thisComp.marker.key(3).time' }), /no such marker/);
  assert.throws(() => run(doc, 'set_expression', { clip_id: box, property: 'opacity', code: 'thisComp.layer(1).text.sourceText.length' }), /not a text layer|mistake/);
});
/** The clip a tool just made (looked up after it is there). */
const added = (doc, tool, args) => {
  const { clip_id } = run(doc, tool, args);
  return doc.clips.find((c) => c.id === clip_id);
};
/** What `code` gives on a property at layer time t; throws with the message of a mistake. */
function expr(code, { t = 1, prop = 'position', doc = reel(), clip = null, W = 1080, H = 1920, comps = [] } = {}) {
  clip ||= added(doc, 'add_shape', { type: 'rect', duration: 6 });
  clip.expr = { ...clip.expr, [prop]: { code, on: true } };
  setExprScope({ clips: doc.clips, tracks: doc.tracks, W, H, fps: 30, markers: [], comps, measure: () => ({ w: 200, h: 100 }) });
  const keys = { position: ['x', 'y'], scale: ['scale', 'scaleY'] }[prop] || [prop];
  const v = keys.map((k) => valueAt({ ...clip }, k, t));
  const bad = exprError(clip.id, prop);
  if (bad) throw new Error(bad.message);
  return prop === 'position' ? [(v[0] + 0.5) * W, (v[1] + 0.5) * H] : prop === 'scale' ? v.map((x) => x * 100) : v[0];
}
const near = (a, b, by = 1e-6) => [a].flat().forEach((x, i) => assert.ok(Math.abs(x - [b].flat()[i]) < by, `${a} is not ${b}`));
await check('expressions: the language (loops, functions, text, lists)', () => {
  const rot = (code, o) => expr(code, { prop: 'rotation', ...o });
  assert.equal(rot('s = 0; for (var i = 0; i < 5; i++) { if (i == 3) continue; s += i } s'), 7);
  assert.equal(rot('let n = 3, s = 1; while (n > 1) { s *= n; n-- }\ns'), 6);
  assert.equal(rot('function fib(n) { return n < 2 ? n : fib(n - 1) + fib(n - 2) }\nfib(10)'), 55);
  assert.equal(rot('[3, 1, 2].map((x) => x * 2).filter(x => x > 2).sort((a, b) => a - b).join("").length'), 2);
  assert.equal(rot('o = { a: 2, b: [1, 2] }; o.a += 3; t = 0; for (const x of o.b) t += x; o.a + t'), 8);
  assert.equal(rot('try { nothingHere } catch (e) { 12 }'), 12);
  assert.equal(rot('v = 5\nif (v > 3)\n  v * 2\nelse\n  1'), 10);
  assert.equal(rot('a = 6\n  * 2'), 12);
  assert.equal(rot('2 ** 3 ** 2 % 100'), 12);
  const doc = reel();
  const title = added(doc, 'add_text', { text: 'x', duration: 6 });
  const words = (code, t = 1) => {
    title.expr = { text: { code, on: true } };
    const v = textAt({ ...title }, t);
    if (exprError(title.id, 'text')) throw new Error(exprError(title.id, 'text').message);
    return v;
  };
  // the counters people paste
  assert.equal(words('Math.round(linear(time, 0, 2, 0, 2500000)).toString().replace(/\\B(?=(\\d{3})+(?!\\d))/g, ",")'), '1,250,000');
  assert.equal(words('"$" + linear(time, 0, 2, 0, 3000.5).toFixed(2)'), '$1500.25');
  assert.equal(words('`${"abc".toUpperCase()}-${[1, 2].join("/")}`'), 'ABC-1/2');
  assert.equal(words('"Hello world".substr(0, Math.floor(time * 5))'), 'Hello');
  assert.equal(words('timeToTimecode(61.5)'), '00:01:01:15');
});
await check('expressions: nothing gets out, and nothing runs for ever', () => {
  const rot = (code) => expr(code, { prop: 'rotation' });
  for (const code of ['window', 'globalThis', 'process.exit()', '[].constructor', '"".constructor.constructor("return 1")()', '({}).__proto__', '(x => x).constructor', 'Math.constructor', '"a"["__proto__"]', 'thisLayer.__proto__', 'eval("1")', '`${window}`', '[].map.call']) assert.throws(() => rot(code), undefined, code);
  for (const code of ['while (true) {}', 'for (;;) {}', 'function f() { return f() } f()', 'a = [1]; while (true) a = a.concat(a)', 's = "x"; while (true) s += s', 'a = [1]; for (i = 0; i < 90; i++) a = [a, a]; String(a).length', 'while (true) { try { nope } catch (e) {} }', '"a".repeat(1e9).length', '"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!".replace(/(a+)+$/, "").length']) {
    const from = performance.now();
    assert.throws(() => rot(code), undefined, code);
    assert.ok(performance.now() - from < 1500, `${code} took ${performance.now() - from} ms`);
  }
  assert.throws(() => rot('Math.PI = 3'), /own variables/);
  assert.throws(() => rot('() => 1'), /function/);
});
await check('expressions: the ones people paste from After Effects', () => {
  const doc = reel();
  const add = (o = {}) => added(doc, 'add_shape', { type: 'rect', duration: 6, ...o });
  const lead = add();
  lead.name = 'Lead';
  lead.keyframes = { x: [{ t: 0, v: 0, ease: 'linear' }, { t: 1, v: 0.5, ease: 'linear' }], y: [{ t: 0, v: 0, ease: 'linear' }, { t: 1, v: 0, ease: 'linear' }] };
  const me = add();
  const on = (code, o) => expr(code, { doc, clip: me, ...o });
  // follow with a delay, also through a variable
  near(on('thisComp.layer("Lead").transform.position.valueAtTime(time - 0.5)', { t: 1 }), [540 + 270, 960]);
  near(on('p = thisComp.layer("Lead").position; p.valueAtTime(time - 0.5)', { t: 1 }), [540 + 270, 960]);
  near(on('thisComp.layer("Lead").position.velocityAtTime(0.5)[0] + [0, 0]', { t: 1 }), [540, 540], 0.1);
  // inertia after the last keyframe
  const inertia = 'n = 0;\nif (numKeys > 0){\n  n = nearestKey(time).index;\n  if (key(n).time > time){ n--; }\n}\nif (n == 0){ t = 0; }\nelse { t = time - key(n).time; }\nif (n > 0 && t < 1){\n  v = velocityAtTime(key(n).time - thisComp.frameDuration/10);\n  amp = .05; freq = 4.0; decay = 2.0;\n  value + v*amp*Math.sin(freq*t*2*Math.PI)/Math.exp(decay*t);\n}else{ value; }';
  const at = (t) => expr(inertia, { doc, clip: lead, t });
  near(at(0.5), [810, 960]);
  near(at(1.0625), [1080 + (540 * 0.05) / Math.exp(0.125), 960], 0.1);
  lead.expr = null;
  // loops of a stretch, key values, the layer above
  lead.keyframes.rotation = [{ t: 0, v: 0, ease: 'linear' }, { t: 2, v: 100, ease: 'linear' }];
  near(expr('loopOutDuration("cycle", 1)', { doc, clip: lead, prop: 'rotation', t: 2.25 }), 62.5, 0.01);
  near(on('thisComp.layer("Lead").rotation.key(2).value', { prop: 'rotation' }), 100);
  assert.equal(on('thisComp.layer(thisLayer, 1).name == "Lead" || thisComp.layer(thisLayer, -1).name == "Lead" ? 1 : 0', { prop: 'rotation' }), 1);
  lead.keyframes = {};
  lead.expr = null;
  // where a point is, there and back, through a turned parent
  lead.transform = { ...lead.transform, x: 0.1, y: 0, rotation: 90, scale: 2 };
  me.parentId = lead.id;
  me.expr = null;
  me.transform = { ...me.transform, x: 0.1, y: 0 };
  const probe = add();
  near(expr('thisComp.layer("Lead").toComp([100, 0])', { doc, clip: probe }), [540 + 108, 960 + 200]);
  near(expr('l = thisComp.layer(thisLayer, 0); q = thisComp.layer("Lead"); q.fromComp(q.toComp([30, -40]))', { doc, clip: probe }), [30, -40]);
  // a layer that asks where it is itself does not go round in circles
  near(on('toComp([0, 0])'), [540 + 108, 960 + 216], 1e-3);
  // another composition
  const inner = reel();
  const it = added(inner, 'add_shape', { type: 'rect', duration: 6 });
  Object.assign(it, { name: 'Inside' });
  it.transform.rotation = 17;
  assert.equal(on('comp("Card").layer("Inside").rotation', { prop: 'rotation', comps: [{ id: 'cp_1', name: 'Card', nested: { clips: inner.clips, tracks: inner.tracks } }] }), 17);
  near(on('c = rgbToHsl(hexToRgb("#ff8000")); hslToRgb(c)[1] * 255', { prop: 'rotation' }), 128, 0.01);
});
await check('expressions: real effect settings, masks and paths', () => {
  const doc = reel();
  const { clip_id } = run(doc, 'add_shape', { type: 'rect', duration: 6 });
  const clip = doc.clips.find((c) => c.id === clip_id);
  run(doc, 'add_layer_effect', { clip_id, type: 'gaussianBlur', settings: { blurriness: 24 } });
  run(doc, 'add_layer_effect', { clip_id, type: 'gaussianBlur', settings: { blurriness: 7 } });
  const on = (code, o) => expr(code, { doc, clip, prop: 'rotation', ...o });
  assert.equal(on('effect("Gaussian Blur")("Blurriness") + effect("Gaussian Blur 2")(1) * 100'), 724);
  clip.keyframes[`gfx.${clip.gfx[0].id}.blurriness`] = [{ t: 0, v: 0, ease: 'linear' }, { t: 2, v: 40, ease: 'linear' }];
  near(on('effect("Gaussian Blur")("Blurriness").valueAtTime(0.5)'), 10);
  assert.throws(() => on('effect("Gaussian Blur")("Nope")'), /It has: Blurriness/);
  clip.masks = [{ id: 'mm', name: 'Mask 1', mode: 'add', points: [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([x, y]) => ({ x, y, ix: 0, iy: 0, ox: 0, oy: 0 })), feather: 0, opacity: 0.5, expansion: 0 }];
  // the outline of a 200 x 100 box: a sixth of the way round is the middle of the top edge
  near(on('mask("Mask 1").maskPath.pointOnPath(1 / 6)', { prop: 'position' }), [0, -50], 0.5);
  near(on('mask(1).maskPath.tangentOnPath(0.1)', { prop: 'position' }), [1, 0], 1e-3);
  assert.equal(on('mask(1).maskOpacity'), 0.5);
  clip.expr = null;
  const out = run(doc, 'set_expression', { clip_id, property: 'mask.mm.path', code: 'createPath([[0, -50], [100, 50], [-100, 50]], [], [], true)' });
  assert.equal(out.values[0].value, 'a path');
  setExprScope({ clips: doc.clips, tracks: doc.tracks, W: 1080, H: 1920, measure: () => ({ w: 200, h: 100 }) });
  const made = valueAt({ ...clip }, 'mask.mm.path', 1);
  assert.deepEqual([made.length, made[1].x, made[1].y], [3, 0.5, 0.5]);
  assert.throws(() => run(doc, 'set_expression', { clip_id, property: 'shape.path', code: '5' }), /createPath/);
});
await check('expressions: what the editor suggests exists', () => {
  const doc = reel();
  const { clip_id } = run(doc, 'add_shape', { type: 'rect', duration: 6 });
  const clip = doc.clips.find((c) => c.id === clip_id);
  for (const { name } of EXPRESSION_HELP) {
    if (['parent', 'mask', 'hook', 'comp', 'data', 'dataValue', 'effect'].includes(name)) continue;
    assert.equal(expr(`x = ${name}; 1`, { doc, clip, prop: 'rotation' }), 1, name);
  }
  const names = { layers: ['Title', 'Box'], effects: (l) => (l === 'Title' ? ['Slider'] : ['Glow']) };
  assert.equal(suggest('wig', 3).items[0].insert, 'wiggle(');
  assert.equal(suggest('thisComp.la', 11).items[0].insert, 'layer(');
  assert.equal(suggest('thisComp.layer("T', 17, names).items[0].insert, 'Title")');
  assert.deepEqual(suggest('thisComp.layer("Title").effect("', 32, names).items.map((x) => x.label), ['Slider']);
  assert.ok(suggest('thisComp.layer("Title").position.', 33).items.some((x) => x.label === 'valueAtTime'));
  assert.equal(suggest('"wig', 4).items.length, 0);
  assert.equal(highlight('a = wiggle(2, "x") // hi').map((x) => x.text).join(''), 'a = wiggle(2, "x") // hi');
});
const figmaFrame = () => {
  const at = (x, y, w, h) => ({ absoluteBoundingBox: { x: x + 1000, y: y + 500, width: w, height: h }, size: { x: w, y: h } });
  const solid = (r, g, b, extra = {}) => [{ type: 'SOLID', color: { r, g, b, a: 1 }, ...extra }];
  const T = (x, y) => [[1, 0, x], [0, 1, y]];
  return {
    id: '1:2', name: 'Hero', type: 'FRAME', ...at(0, 0, 1080, 1920), relativeTransform: T(1000, 500), fills: solid(1, 1, 1), clipsContent: true, children: [
      { id: '1:3', name: 'Card', type: 'FRAME', ...at(100, 200, 400, 300), relativeTransform: T(100, 200), cornerRadius: 24, fills: solid(0.1, 0.1, 0.2), strokes: solid(1, 0, 0), strokeWeight: 2, effects: [{ type: 'DROP_SHADOW', visible: true, color: { r: 0, g: 0, b: 0, a: 0.25 }, offset: { x: 0, y: 8 }, radius: 24 }], children: [
        { id: '1:4', name: 'Title', type: 'TEXT', ...at(120, 220, 360, 60), relativeTransform: T(20, 20), characters: 'Ship faster', fills: solid(1, 1, 1), style: { fontFamily: 'Inter', fontWeight: 700, fontSize: 48, textAlignHorizontal: 'CENTER', lineHeightPx: 57.6, letterSpacing: -1 }, characterStyleOverrides: [0, 0, 0, 0, 0, 5, 5, 5, 5, 5, 5], styleOverrideTable: { 5: { fills: solid(1, 0.5, 0) } } },
        { id: '1:5', name: 'Icon', type: 'GROUP', ...at(120, 300, 24, 24), relativeTransform: T(20, 100), children: [
          { id: '1:6', name: 'Vector', type: 'VECTOR', ...at(120, 300, 24, 24), relativeTransform: T(20, 100), fills: solid(0, 1, 0), fillGeometry: [{ path: 'M0 0L24 0L12 24L0 0Z', windingRule: 'NONZERO' }] },
        ] },
      ] },
      { id: '1:7', name: 'Turned', type: 'RECTANGLE', ...at(600, 200, 141.421, 141.421), size: { x: 100, y: 100 }, relativeTransform: [[0.70711, -0.70711, 670.71], [0.70711, 0.70711, 200]], fills: [{ type: 'IMAGE', imageRef: 'abc', scaleMode: 'FILL' }] },
      { id: '1:8', name: 'Hidden', type: 'RECTANGLE', visible: false, ...at(0, 0, 5, 5), fills: solid(1, 0, 0) },
      { id: '1:9', name: 'Bar', type: 'RECTANGLE', ...at(0, 1800, 1080, 120), relativeTransform: T(0, 1800), fills: [{ type: 'GRADIENT_LINEAR', gradientHandlePositions: [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }], gradientStops: [{ position: 0, color: { r: 1, g: 0, b: 0, a: 1 } }, { position: 1, color: { r: 0, g: 0, b: 1, a: 0 } }] }], effects: [{ type: 'BACKGROUND_BLUR', radius: 20 }] },
    ],
  };
};
await check('a Figma frame as layers', () => {
  const plan = planFigma(figmaFrame(), 1080, 1920);
  assert.deepEqual(plan.layers.map((l) => [l.name, l.kind]), [['Hero', 'shape'], ['Card', 'shape'], ['Title', 'text'], ['Icon', 'shape'], ['Turned', 'image'], ['Bar', 'shape']]);
  const k = 1080 / 1920; // a 1080 x 1920 frame, in px of a 1080-high one
  const [, card, title, icon, turned, bar] = plan.layers;
  assert.ok(Math.abs(card.x - (300 - 540) * k) < 0.01 && Math.abs(card.y - (350 - 960) * k) < 0.01);
  assert.ok(Math.abs(card.fields.corners.tl - 24 * k) < 0.01);
  assert.equal(card.fields.gfx[0].params.direction, 180);
  assert.equal(card.fields.gfx[0].params.distance, 8); // effects are in project px
  assert.equal(title.fields.text.runs.list[0].color, '#ff8000');
  assert.equal(title.fields.text.align, 'center');
  assert.ok(Math.abs(icon.x - (132 - 540) * k) < 0.02 && Math.abs(icon.fields.shape.w - 24 * k) < 0.02, `icon at ${icon.x}, ${icon.fields.shape.w} wide`);
  assert.equal(Math.round(turned.rotation), 45);
  assert.ok(Math.abs(turned.x - (670.71 - 540) * k) < 0.02);
  assert.equal(turned.picture.ref, 'abc');
  assert.equal(bar.fields.shape.fill.angle, 90);
  assert.equal(bar.fields.glass.blur, 20 * k);
  assert.throws(() => planFigma({ type: 'FRAME' }, 1920, 1080), /not a frame/);
});
await check('import_figma: which links it takes, and that it needs the user\'s editor', async () => {
  assert.deepEqual(figmaLink('https://www.figma.com/design/AbCdEf123456/My-File?node-id=12-34&t=x'), { file: 'AbCdEf123456', node: '12:34' });
  assert.equal(figmaLink('https://www.figma.com/file/AbCdEf123456/x').node, null);
  for (const bad of ['https://evil.com/design/AbCdEf123456/?node-id=1-2', 'https://www.figma.com.evil.com/design/AbCdEf123456', 'https://www.figma.com/design/AbCdEf123456/x?node-id=1-2%26ids', 'nonsense']) assert.equal(figmaLink(bad), null, bad);
  const t = TOOLS_BY_NAME.get('import_figma');
  await assert.rejects(async () => t.run({ id: 'u' }, { project_id: 'p', link: 'https://www.figma.com/design/AbCdEf123456/x' }), /one frame/);
  await assert.rejects(async () => t.run({ id: 'u' }, { project_id: 'p', link: 'https://www.figma.com/design/AbCdEf123456/x?node-id=1-2' }), /user's own editor/);
});
await check('set_data and add_data_chart, also in a composition', () => {
  const doc = reel();
  const d = run(doc, 'set_data', { name: 'sales.csv', csv: 'month,sales\nJan,12\nFeb,30\n' });
  assert.deepEqual([d.rows, d.columns[1]], [2, { name: 'sales', numeric: true }]);
  const ch = run(doc, 'add_data_chart', { name: 'sales.csv', start: 2 });
  assert.equal(ch.new_clip_ids.length, 6);
  assert.equal(doc.clips[0].start, 2);
  const id = doc.dataSources[0].id;
  run(doc, 'set_data', { name: 'sales.csv', rows: [{ month: 'Mar', sales: 5 }] });
  assert.deepEqual([doc.dataSources.length, doc.dataSources[0].id, doc.dataSources[0].rows.length], [1, id, 1]);
  const comp = run(doc, 'make_composition', { clip_ids: ch.new_clip_ids, name: 'Chart' });
  assert.equal(run(doc, 'add_data_chart', { name: 'sales.csv', comp_id: comp.comp_id }).bars, 1);
  assert.throws(() => run(doc, 'add_data_chart', { name: 'nope' }), /set_data/);
  run(doc, 'set_data', { name: 'sales.csv', delete: true });
  assert.equal(doc.dataSources.length, 0);
});
await check('align_clips: frame, selection, spread, keeps the movement', () => {
  const doc = reel();
  const ids = [-0.3, 0.05, 0.2].map((x) => run(doc, 'add_shape', { type: 'rect', width: 0.2, height: 0.1, transform: { x, y: x } }).clip_id);
  const clip = (i) => doc.clips.find((c) => c.id === ids[i]);
  run(doc, 'set_keyframes', { clip_id: ids[0], property: 'x', keyframes: [{ time: 0, value: -1 }, { time: 1, value: -0.3 }] });
  const out = run(doc, 'align_clips', { clip_ids: ids, horizontal: 'left', margin: 54 });
  for (const m of out.moved) assert.ok(Math.abs(m.box.left - 96 / 1080) < 0.002, JSON.stringify(m));
  assert.ok(Math.abs(clip(0).keyframes.x[1].v - clip(0).keyframes.x[0].v - 0.7) < 1e-6);
  const s = run(doc, 'align_clips', { clip_ids: ids, distribute: 'vertical', gap: 20 }).moved.sort((a, b) => a.box.top - b.box.top);
  for (const i of [1, 2]) assert.ok(Math.abs(s[i].box.top - s[i - 1].box.bottom - 20 / 1080) < 0.002);
  assert.throws(() => run(doc, 'align_clips', { clip_ids: ids, horizontal: 'left', to: 'safe' }), /social/);
  assert.throws(() => run(doc, 'align_clips', { clip_ids: ids.slice(1), distribute: 'vertical' }), /three/);
});
await check('grade_color, crop, sound, backgrounds, work area, captions, deleting', async () => {
  const doc = reel();
  doc.media.push({ id: 'v1', type: 'video', name: 'Rec', width: 1920, height: 1080, duration: 9 });
  const { clip_id } = run(doc, 'add_media_clip', { media_id: 'v1' });
  const clip = doc.clips.find((c) => c.id === clip_id);
  run(doc, 'grade_color', { clip_id, wheels: { lift: [0, 0, 0.05] }, curves: { master: [[0, 0], [0.5, 0.6], [1, 1]] }, hsl: { blue: [0, 20, 0] }, secondary: { hue: 210, saturation: 20 }, blacks: -10 });
  assert.deepEqual([clip.color.wheels.lift[2], clip.color.hsl[5][1], clip.color.secondary.hue, clip.color.blacks], [0.05, 20, 210, -10]);
  const cube = ['LUT_3D_SIZE 2', ...Array.from({ length: 8 }, (_, i) => `${i & 1} ${(i >> 1) & 1} ${i >> 2}`)].join('\n');
  assert.equal(run(doc, 'grade_color', { clip_id, cube, lut_name: 'Film' }).lut, 'Film');
  assert.throws(() => run(doc, 'grade_color', { clip_id, cube: 'x' }), /cube/);
  run(doc, 'grade_color', { clip_id, reset: true });
  assert.equal(clip.color.lutId, null);
  run(doc, 'update_clip', { clip_id, crop: { left: 0.1 }, fit: 'cover', remove_background: true, green_screen: { color: '#0000ff' }, audio: { denoise: true, duck: true, voice_effect: 'deep', eq: { low: 3 } } });
  assert.deepEqual([clip.crop.l, clip.fit, clip.cutout, clip.chroma.enabled, clip.audio.denoise, clip.audio.eq], [0.1, 'cover', true, true, true, { low: 3, mid: 0, high: 0 }]);
  assert.throws(() => run(doc, 'update_clip', { clip_id, crop: { left: 0.6, right: 0.6 } }), /leaves nothing/);
  run(doc, 'update_project', { work_area: { start: 1, end: 4 }, motion_blur: true, shutter_angle: 200 });
  assert.deepEqual([doc.workArea, doc.settings.shutterAngle], [{ start: 1, end: 4 }, 200]);
  const { width: gw } = frameSize(doc.settings);
  run(doc, 'update_project', { guide_lines: { x: [gw / 4], y: [0] } });
  assert.deepEqual(doc.guideLines.map((g) => [g.axis, g.at]), [['x', 0.25], ['y', 0]]);
  assert.throws(() => run(doc, 'update_project', { guide_lines: { x: [gw + 1] } }), /guide_lines/);
  doc.media.push({ id: 'sq', type: 'gif', name: 'Seq', width: 100, height: 100, duration: 2, seq: { count: 48, fps: 24, first: 1, missing: [] } });
  assert.deepEqual(run(doc, 'interpret_footage', { media_id: 'sq', fps: 23.976, loop: 2, alpha: 'matte' }), { media_id: 'sq', fps: 24000 / 1001, loop: 2, duration: (48 * 1001 / 24000) * 2, alpha: 'matte #000000' });
  assert.throws(() => run(doc, 'interpret_footage', { media_id: 'v1', fps: 24 }), /sequences/);
  assert.equal(run(doc, 'interpret_footage', { media_id: 'v1', profile: 'slog3' }).profile, 'slog3');
  run(doc, 'interpret_footage', { media_id: 'v1', profile: 'none' });
  assert.equal(doc.media.find((m) => m.id === 'v1').profile, undefined);
  run(doc, 'update_project', { bit_depth: 16, linear_blend: true, film_look: 'aces' });
  assert.deepEqual([doc.settings.bitDepth, doc.settings.floatLayers, doc.settings.linearBlend, doc.settings.view], [16, true, true, 'aces']);
  run(doc, 'update_project', { bit_depth: 8, linear_blend: false, film_look: 'none' });
  assert.deepEqual([doc.settings.floatLayers, doc.settings.view], [false, undefined]);
  run(doc, 'set_layer', { clip_id, blend: 'linear-light' });
  assert.equal(clip.blend, 'linear-light');
  assert.throws(() => run(doc, 'set_layer', { clip_id, collapse: true }), /composition/);
  const t = (await TOOLS_BY_NAME.get('list_catalog').run(null, { kind: 'caption_templates' })).caption_templates[0];
  run(doc, 'update_captions', { template: t.id, style: { textColor: '#ff0000', maxWordsPerLine: 3 }, add: [{ start: 0, end: 1, text: 'Hello there' }] });
  assert.deepEqual([doc.captions.presetId, doc.captions.style.textColor, doc.captions.segments[0].words.length], [t.id, '#ff0000', 2]);
  assert.throws(() => run(doc, 'update_captions', { style: { textColor: 'red' } }), /textColor/);
  assert.throws(() => run(doc, 'update_captions', { style: { colour: 'red' } }), /no style setting/);
  const { track_id } = run(doc, 'add_track', { type: 'video' });
  run(doc, 'add_marker', { time: 1, label: 'Beat' });
  assert.equal(run(doc, 'delete_markers', { label: 'Beat' }).left, 0);
  run(doc, 'delete_tracks', { track_ids: [track_id] });
  assert.throws(() => run(doc, 'delete_tracks', { track_ids: [doc.tracks.find((x) => x.main).id] }), /main track/);
  assert.throws(() => batch(doc, ['delete_markers', { all: true }]), /on its own/);
});
await check('work in the editor: wrong questions are caught before it is asked', async () => {
  const doc = newProject('work');
  doc.media.push({ id: 'v1', type: 'video', name: 'Rec', width: 1920, height: 1080, duration: 9 });
  const { clip_id } = run(doc, 'add_media_clip', { media_id: 'v1' });
  rows.set(doc.id, { id: doc.id, userId: 'u', clientId: doc.id, name: 'work', doc: JSON.stringify(doc), version: 1 });
  const call = (tool, args) => TOOLS_BY_NAME.get(tool).run({ id: 'u' }, { project_id: doc.id, clip_id, ...args });
  for (const [tool, args, says] of [
    ['track_video', { what: 'corner_pin', points: [[0, 0]] }, /needs 4 points/], ['track_video', { what: 'point', points: [[0.5, 0.5]], time: 30 }, /outside the clip/], ['track_video', { what: 'mask', mask_id: 'x' }, /mask of this clip/],
    ['track_video', { what: 'stabilize', method: 'mesh' }, /open in the editor/], ['track_video', { what: 'stabilize', method: 'warp' }, /method/], ['track_video', { what: 'rolling_shutter', rolling_rate: 400 }, /rolling_rate/],
    ['track_video', { what: 'cut_out' }, /needs 1 point/], ['track_video', { what: 'cut_out', without: [[0.5, 0.5]] }, /points on the subject first/], ['track_video', { what: 'cut_out', points: [[0.5, 0.5], [0.4, 0.4]] }, /open in the editor/],
    ['ai_video', { what: 'depth', effect: 'blur' }, /effect/], ['ai_video', { what: 'upscale', times: 3 }, /2 or 4/], ['ai_video', { what: 'depth' }, /own editor/], ['remove_object', { mask_id: 'x' }, /own editor/], ['make_captions', {}, /own editor/], ['detect_beats', { comp_id: 'c', cut: true }, /leave comp_id out/],
  ]) await assert.rejects(async () => call(tool, args), says);
});
await check('style_words: find, style, keep on edit, clear', () => {
  const doc = reel();
  const { clip_id } = run(doc, 'add_text', { text: 'Ship faster, ship better' });
  const clip = doc.clips[0];
  const out = run(doc, 'style_words', { clip_id, styles: [{ words: 'faster', color: '#ff0000', weight: 'bold', size: 1.5 }, { words: 'SHIP', occurrence: 2, italic: true, font: 'montserrat' }] });
  assert.deepEqual(out.word_styles, [{ words: 'faster', color: '#ff0000', weight: 700, size: 1.5 }, { words: 'ship', italic: true, font: 'Montserrat' }]);
  run(doc, 'update_clip', { clip_id, text: { content: 'Now ship faster, ship better' } });
  assert.deepEqual(describeLayer(clip).word_styles.map((w) => w.words), ['faster', 'ship']);
  assert.equal(run(doc, 'style_words', { clip_id, styles: [{ words: 'faster', clear: true }] }).word_styles.length, 1);
  assert.deepEqual(run(doc, 'style_words', { clip_id, clear_all: true }).word_styles, []);
  assert.throws(() => run(doc, 'style_words', { clip_id, styles: [{ words: 'slower', italic: true }] }), /not in this text/);
  assert.throws(() => run(doc, 'style_words', { clip_id, styles: [{ words: 'faster', size: 60 }] }), /multiple/);
  assert.throws(() => run(doc, 'style_words', { clip_id, styles: [{ words: 'faster' }] }), /give a color/);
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
await check('every layer effect can be added and changed; those that need WebGPU say so', () => {
  for (const d of LAYER_EFFECTS.filter((x) => !x.puppet && x.type !== 'customShader')) {
    const doc = reel();
    const clip = makeClip(d.audio ? 'audio' : 'color', { duration: 4 });
    placeOnTop(doc, clip);
    const out = run(doc, 'add_layer_effect', { clip_id: clip.id, type: d.type });
    assert.equal(!!out.note, !!d.needsWebGPU, d.type);
    const p = d.params.find((x) => ['number', 'percent', 'angle', 'value'].includes(x.type));
    if (p) run(doc, 'update_layer_effect', { clip_id: clip.id, effect_id: out.effect_id, settings: { [p.key]: p.def } });
  }
  assert.ok(layerCatalog({ kind: 'layer_effects' }).layer_effects.find((d) => d.type === 'pixelSort').needs_webgpu);
});
await check('3D: environment light, lens blur, bevels and reflections', () => {
  const doc = reel();
  const pano = run(doc, 'add_layer', { kind: 'solid' });
  run(doc, 'add_layer', { kind: 'light', light: { type: 'environment', source: pano.clip_id, env_rotation: 40, env_background: true, ao: 50 } });
  run(doc, 'add_layer', { kind: 'camera', camera: { dof: true, dof_mode: 'lens', focus: 900 } });
  const t = run(doc, 'add_text', { text: '3D' });
  run(doc, 'set_layer', { clip_id: t.clip_id, three_d: true, extrude: { depth: 80, bevel: 6, bevel_segments: 4, bevel_color: '#ffffff', back_color: '#000000' }, material: { reflection: 80, sharpness: 60 } });
  assert.equal(doc.clips.find((c) => c.id === t.clip_id).extrude.bevelSegments, 4);
});
await check('solo and hidden: tracks and layers, said where a layer does not show', () => {
  const doc = reel();
  const [a, b] = ['One', 'Two'].map((text) => run(doc, 'add_text', { text }));
  run(doc, 'update_track', { track_id: a.track_id, solo: true, volume_db: -6, pan: 20 });
  assert.equal(soloHides(doc.tracks, doc.clips), 1);
  assert.match(run(doc, 'add_text', { text: 'Three', track_id: b.track_id, start: 10 }).note, /Solo is on/);
  assert.match(run(doc, 'set_layer', { clip_id: b.clip_id, blend: 'screen' }).note, /Solo is on/);
  assert.equal(run(doc, 'set_layer', { clip_id: b.clip_id, solo: true }).note, undefined);
  run(doc, 'set_layer', { clip_id: a.clip_id, solo: false });
  assert.equal(doc.tracks.find((t) => t.id === a.track_id).solo, false);
  run(doc, 'update_track', { track_id: b.track_id, hidden: true });
  run(doc, 'set_layer', { clip_id: b.clip_id, hidden: false });
  assert.equal(doc.tracks.find((t) => t.id === b.track_id).hidden, false);
  assert.ok(doc.clips.filter((c) => c.trackId === b.track_id && c.id !== b.clip_id).every((c) => c.hidden));
  const audio = doc.tracks.find((t) => t.type === 'audio');
  assert.throws(() => run(doc, 'update_track', { track_id: audio.id, hidden: true }), /muted/);
});
await check('keyframe_assistant: each action, position, in a composition and in a batch', () => {
  const doc = reel();
  const { clip_id } = run(doc, 'add_layer', { kind: 'solid', duration: 2 });
  const clip = doc.clips.find((c) => c.id === clip_id);
  const keys = (property, ...v) => run(doc, 'set_keyframes', { clip_id, property, keyframes: v.map(([time, value]) => ({ time, value })) });
  const go = (action, more) => run(doc, 'keyframe_assistant', { clip_id, action, ...more });
  assert.throws(() => go('exponential_scale'), /two keyframes/);
  keys('scale', [0, 1], [1, 4]);
  assert.equal(go('exponential_scale').keyframes, 31);
  assert.ok(Math.abs(clip.keyframes.scale.find((k) => Math.abs(k.t - 0.5) < 1e-3).v - 2) < 1e-3);
  keys('x', [0, 0], [1, 0.3]);
  keys('y', [0, 0.1], [1, 0]);
  go('time_reverse', { property: 'position' });
  assert.deepEqual(clip.keyframes.x.map((k) => k.v), [0.3, 0]);
  assert.equal(go('wiggle', { property: 'rotation', amount: 10, frequency: 4 }).keyframes, 9);
  assert.ok(clip.keyframes.rotation.every((k) => Math.abs(k.v) <= 10));
  keys('opacity', [0, 0], [0.5, 0.5], [1, 1]);
  assert.equal(go('smooth', { property: 'opacity', tolerance: 0.01 }).keyframes, 2);
  run(doc, 'set_expression', { clip_id, property: 'rotation', code: 'time * 90' });
  assert.equal(go('expression_to_keyframes', { property: 'rotation' }).keyframes, 61);
  assert.equal(clip.keyframes.rotation.at(-1).v, 180);
  assert.ok(!clip.expr);
  run(doc, 'set_expression', { clip_id, property: 'scale', code: '[100 + time * 50, 100]' });
  go('expression_to_keyframes', { property: 'scale' });
  assert.deepEqual([clip.keyframes.scale.at(-1).v, clip.keyframes.scaleY.at(-1).v], [2, 1]);
  assert.throws(() => go('smooth', { property: 'fill', tolerance: 1 }), /not a number/);
  assert.throws(() => go('expression_to_keyframes', { property: 'opacity' }), /no expression/);
  const comp = run(doc, 'make_composition', { clip_ids: [clip_id], name: 'In' });
  batch(doc, ['keyframe_assistant', { comp_id: comp.comp_id, clip_id, action: 'time_reverse', property: 'opacity' }]);
});
await check('sequence_layers: in order, overlaps on their own tracks', () => {
  const doc = reel();
  const ids = ['a', 'b', 'c'].map((text) => run(doc, 'add_text', { text, duration: 2 }).clip_id);
  assert.deepEqual(run(doc, 'sequence_layers', { clip_ids: ids }).clips.map((c) => c.start), [0, 2, 4]);
  const { clips } = run(doc, 'sequence_layers', { clip_ids: ids, overlap: 0.5 });
  assert.deepEqual(clips.map((c) => c.start), [0, 1.5, 3]);
  for (const x of doc.clips) for (const y of doc.clips) assert.ok(x === y || x.trackId !== y.trackId || x.start >= y.start + y.duration - 1e-6 || y.start >= x.start + x.duration - 1e-6);
});
await check('audio keyframes: the sliders are listed, animate, and drive the expression the tool suggests', () => {
  const doc = reel();
  const ctl = { id: 'bass01', type: 'slider', name: 'Bass', value: 0 };
  const n = makeClip('null', { name: 'Audio Amplitude', duration: 4, controls: [ctl] });
  placeOnTop(doc, n);
  run(doc, 'set_keyframes', { clip_id: n.id, property: 'ctrl.bass01', keyframes: [{ time: 0, value: 0, ease: 'linear' }, { time: 4, value: 100 }] });
  const t = run(doc, 'add_text', { text: 'Beat', duration: 4 });
  const code = /scale: "(100 \+ .+?)"\. Needs/.exec(TOOLS_BY_NAME.get('audio_to_keyframes').description)[1];
  const { values } = run(doc, 'set_expression', { clip_id: t.clip_id, property: 'scale', code });
  assert.ok(values[1].value > values[0].value, JSON.stringify(values));
});
await check('text styles, text box, glow and reverse', () => {
  for (const s of TEXT_STYLES) {
    const doc = reel();
    const out = run(doc, 'add_text', { text: 'नमस्ते', style: { preset: s.id } });
    const { text } = doc.clips.find((c) => c.id === out.clip_id);
    assert.equal(text.font, s.style.font);
    assert.equal(text.size, s.style.size);
    assert.equal(text.content, 'नमस्ते');
  }
  const doc = reel();
  const t = run(doc, 'add_text', { text: 'Hi', style: { preset: 'neon-blue', color: '#ff0000', shadowBlur: 30, box: true, boxW: 500, boxFit: 'height' } });
  const { text } = doc.clips.find((c) => c.id === t.clip_id);
  assert.deepEqual([text.color, text.shadowBlur, text.shadowColor, text.boxW], ['#ff0000', 30, '#00b4ff', 500]);
  run(doc, 'update_clip', { clip_id: t.clip_id, text: { size: 50 } });
  run(doc, 'update_clip', { clip_id: t.clip_id, text: { preset: 'plain' } });
  assert.deepEqual([doc.clips[0].text.content, doc.clips[0].text.size], ['Hi', 50]);
  assert.throws(() => run(doc, 'add_text', { text: 'x', style: { preset: 'nope' } }), /text style/);
  const v = makeClip('video', { duration: 2 });
  placeOnTop(doc, v);
  run(doc, 'update_clip', { clip_id: v.id, reverse: true });
  assert.equal(v.reverse, true);
  assert.throws(() => run(doc, 'update_clip', { clip_id: t.clip_id, reverse: true }), /video and audio/);
  run(doc, 'set_keyframes', { clip_id: v.id, property: 'remap', keyframes: [{ time: 0, value: 0 }, { time: 2, value: 2 }] });
  assert.throws(() => run(doc, 'update_clip', { clip_id: v.id, reverse: true }), /time remapping/);
  run(doc, 'keyframe_assistant', { clip_id: v.id, action: 'time_reverse', property: 'remap' });
  assert.deepEqual(v.keyframes.remap.map((k) => k.v), [2, 0]);
});
await check('composition timing, soft mask points, even speed, text down the frame, ready-made text looks, pieces of 3D text', () => {
  const doc = reel();
  const t = run(doc, 'add_text', { text: 'One two three', style: { path: 'vertical', pathSide: true, align: 'justify' } });
  const clip = doc.clips.find((c) => c.id === t.clip_id);
  assert.deepEqual([clip.text.path, clip.text.pathSide, clip.text.align], ['vertical', true, 'justify']);
  run(doc, 'set_text_animator', { clip_id: clip.id, preset: 'blurRise.in.words.forward' });
  assert.ok(liveAnimators(clip, () => 0).length);
  assert.throws(() => run(doc, 'set_text_animator', { clip_id: clip.id, preset: 'blurRise.up.words.forward' }), /No text animation/);
  run(doc, 'set_layer', { clip_id: clip.id, three_d: true, extrude: { depth: 40, letters: true } });
  assert.ok(clip.extrude.letters);

  const s = run(doc, 'add_layer', { kind: 'solid' });
  const solid = doc.clips.find((c) => c.id === s.clip_id);
  const points = [[0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8]];
  const { mask_id } = run(doc, 'set_mask', { clip_id: s.clip_id, points, feather_points: [0, 40, 0, 40], smart: true });
  const mask = solid.masks.find((m) => m.id === mask_id);
  assert.equal(mask.smart, true);
  assert.ok(JSON.stringify(mask).includes('40'));
  run(doc, 'set_motion_path', { clip_id: s.clip_id, points: [{ time: 0, x: -0.4, y: 0 }, { time: 0.2, x: 0, y: 0 }, { time: 3, x: 0.4, y: 0 }], even_speed: true });
  assert.ok(Object.values(solid.keyframes).some((l) => l.some((k) => k.rove)));

  const c = run(doc, 'make_composition', { clip_ids: [s.clip_id], name: 'Box' });
  const out = run(doc, 'set_composition_timing', { composition_id: c.comp_id, duration: 8, fps: 12, protect: [{ start: 0, end: 1 }] });
  assert.deepEqual([out.duration, out.fixed, out.fps, out.protect.length], [8, true, 12, 1]);
  assert.throws(() => run(doc, 'set_composition_timing', { fps: 12 }), /composition_id/);
  assert.throws(() => run(doc, 'set_composition_timing', { composition_id: c.comp_id, protect: [{ start: 3, end: 2 }] }), /end after its start/);
});
await check('several files are saved as one edit, or not at all', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'check-mcp-'));
  const bucket = new Set();
  const send = s3.send;
  let refuse = '';
  s3.send = async (c) => {
    if (c.constructor.name === 'PutObjectCommand') {
      c.input.Body.destroy();
      if (refuse && bucket.size + 1 >= 2) throw new HttpError(502, refuse);
      bucket.add(c.input.Key);
    } else if (c.constructor.name === 'DeleteObjectsCommand') c.input.Delete.Objects.forEach((o) => bucket.delete(o.Key));
    return {};
  };
  try {
    const files = [];
    for (const n of [1, 2, 3, 4, 5]) {
      const file = path.join(folder, `${n}.wav`);
      await writeFile(file, wav(0.2 * n));
      files.push({ mediaId: `m_s${n}`, file, name: `Sound ${n}`, extra: { made: { tool: 'check' } } });
    }
    const doc = newProject('sounds');
    rows.set(doc.id, { id: doc.id, userId: 'u', clientId: doc.id, name: 'sounds', doc: JSON.stringify(doc), version: 1 });
    const now = () => JSON.parse(rows.get(doc.id).doc);
    const place = (d, media) => ({ ids: [0, 0, 1, 2, 3, 4].map((m, i) => { const c = ops.clipFromMedia(media[m]); ops.placeClip(d, c, { start: i }); return c.id; }) });
    const save = () => storeMany({ id: 'u' }, { id: doc.id, files, place });

    const { out, media } = await save();
    assert.equal(out.version, 2); // one version is one undo
    assert.deepEqual([out.ids.length, now().clips.length, now().media.length, bucket.size, mediaRows.size], [6, 6, 5, 5, 5]);
    assert.deepEqual([media[4].type, Math.round(media[4].duration * 10), media[4].made.tool], ['audio', 10, 'check']);

    mediaRows.clear(); bucket.clear();
    const nothingLeft = () => assert.deepEqual([bucket.size, mediaRows.size, rows.get(doc.id).version], [0, 0, 2]);
    refuse = 'The storage is away';
    await assert.rejects(save(), /storage is away/);
    nothingLeft();
    refuse = '';
    brokenRow = 3;
    await assert.rejects(save(), /database gone/);
    nothingLeft();
    brokenRow = 0;
    await assert.rejects(storeMany({ id: 'u' }, { id: doc.id, files, place: () => { throw new HttpError(400, 'No track'); } }), /No track/);
    nothingLeft();
    await writeFile(files[0].file, wav(30)); // 5.8 MB on a plan with 3 MB
    await assert.rejects(save(), /storage/);
    nothingLeft();
  } finally {
    s3.send = send;
    brokenRow = 0;
    mediaRows.clear();
    await rm(folder, { recursive: true, force: true });
  }
});
await check('add_sfx, add_music, generate_sound: one undo each, right places, wrong input refused', async () => {
  const text = makeClip('text', { duration: 51, start: 0 });
  await withStorage('sound tools', async (project_id, now, version) => {
    const user = { id: 'u' };
    const tool = (name, args) => TOOLS_BY_NAME.get(name).run(user, { project_id, ...args });
    const { asked, stop } = fakeEditor(project_id);
    try {
      const sfx = await tool('add_sfx', { sounds: [{ sound: 'whoosh', time: 2 }, { sound: 'boom', time: 5, align: 'peak' }, { sound: 'whoosh', time: 2.5 }, { sound: 'riser', time: 0.1, align: 'peak' }, { sound: 'pop', time: 9, volume: 0.5 }] });
      assert.equal(version(), 2);
      assert.deepEqual(sfx.sounds.map((s) => s.start), [2, 4.6, 2.5, 0, 9]);
      assert.deepEqual(sfx.sounds.map((s) => s.peak_at), [2.4, 5, 2.9, 0.1, 9.4]);
      assert.equal(now().media.length, 4); // the whoosh is stored once
      const clips = now().clips.filter((c) => c.kind === 'audio');
      assert.ok(clips.every((c) => c.audio.role === 'sfx'));
      assert.equal(clips.at(-1).audio.volume, 0.5);
      for (const a of clips) for (const b of clips) if (a !== b && a.trackId === b.trackId) assert.ok(a.start + a.duration <= b.start + 1e-6 || b.start + b.duration <= a.start + 1e-6, 'sounds on one track overlap');

      const music = await tool('add_music', { style: 'upbeat' });
      assert.deepEqual([version(), asked.at(-1).made.seconds, music.bpm, music.bars_at[1]], [3, 51, 120, 2]);
      const bed = now().clips.find((c) => c.id === music.clip_id);
      assert.deepEqual([bed.audio.role, bed.audio.duck, bed.audio.fadeIn, now().media.at(-1).made.style], ['music', true, 0.5, 'upbeat']);

      const made = await tool('generate_sound', { code: KIT_EXAMPLE, duration: 1.6, name: 'Sting', start: 3 });
      assert.deepEqual([version(), made.start, now().media.at(-1).name, now().media.at(-1).made.code], [4, 3, 'Sting', KIT_EXAMPLE]);
      assert.ok((await tool('generate_sound', { code: 'x', duration: 1 })).media_id);

      const before = version();
      for (const [name, args, why] of [
        ['add_sfx', { sounds: [] }, /at least one/], ['add_sfx', { sounds: [{ sound: 'explosion', time: 1 }] }, /whoosh/], ['add_sfx', { sounds: [{ sound: 'pop' }] }, /time/],
        ['add_sfx', { sounds: Array(41).fill({ sound: 'pop', time: 1 }) }, /40/], ['add_music', { style: 'jazz' }, /lofi/], ['add_music', { style: 'lofi', duration: 500 }, /180/],
        ['add_music', { style: 'lofi', start: 60 }, /duration/], ['add_music', { style: 'lofi', bpm: 10 }, /bpm/], ['generate_sound', { code: ' ', duration: 1 }, /JavaScript/],
        ['generate_sound', { code: 'x'.repeat(60001), duration: 1 }, /60000/], ['generate_sound', { code: 'x', duration: 0 }, /duration/], ['generate_sound', { code: 'x', duration: 1, role: 'voice' }, /sfx/],
      ]) await assert.rejects(tool(name, args), why, `${name} ${JSON.stringify(args).slice(0, 80)}`);
      assert.equal(version(), before);
      // a sound id works once, for its own user, and not after the call
      const { id } = asked.at(-1);
      await assert.rejects(receiveSound('u', project_id, id, Readable.from(['x'])), /No such sound/);
    } finally {
      stop();
    }
    const bad = fakeEditor(project_id, async () => Buffer.from('<html>not a sound</html>'));
    try {
      const v = version();
      await assert.rejects(tool('add_sfx', { sounds: [{ sound: 'pop', time: 1 }] }), /not a WAV/);
      assert.equal(version(), v);
    } finally {
      bad.stop();
    }
  }, [text]);
});
await check('the built-in sound effects: every one is made, can be heard and ends quietly', () => {
  assert.equal(new Set(SOUND_EFFECTS.map((s) => s.id)).size, 100);
  assert.deepEqual(Object.keys(SOUNDS).sort(), SOUND_EFFECTS.map((s) => s.id).sort());
  for (const id of [...PRODUCT_SOUNDS, ...POPULAR_SOUNDS]) assert.ok(SOUNDS[id], id);
  for (const { id, seconds, about } of SOUND_EFFECTS) {
    const { channels, rate } = makeEffect(id);
    assert.ok(about && channels[0].length === Math.round(seconds * rate), id);
    assert.ok(channels.every((c) => c.every(Number.isFinite)), `${id}: not a number`);
    const { peak } = level(channels, rate, 'sfx'); // refuses silence
    assert.ok(peak > 0.1 && peak <= 0.945, `${id}: peak ${peak}`);
    assert.ok(channels.every((c) => Math.abs(c[0]) < 0.01 && Math.abs(c.at(-1)) < 0.01), `${id}: clicks at an end`);
  }
  assert.deepEqual(makeEffect('glitch').channels, makeEffect('glitch').channels);
});
await check('the sound kit: same seed, same sound; wrong numbers are named; loudness is set', () => {
  // our own example only: code from anybody else never runs in Node
  const make = (seed, code = KIT_EXAMPLE) => new Function('seed', `${KIT_SOURCE}\nconst kit = makeKit(48000, 1.6, seed);\n${code}\nreturn kit;`)(seed);
  const a = make(1), b = make(1);
  assert.deepEqual(a.left, b.left);
  assert.ok(a.left.every(Number.isFinite));
  assert.throws(() => make(1, 'kit.tone({ f: 0 })'), /f \(hertz\)/);
  const channels = [a.left, a.right];
  const { peakAt } = level(channels, 48000, 'sfx');
  assert.ok(Math.max(...channels.map((c) => c.reduce((m, v) => Math.max(m, Math.abs(v)), 0))) <= 0.945);
  assert.ok(lufsOf(channels, 48000) <= -19.9);
  assert.ok(peakAt > 0.5 && peakAt < 0.8, `peak at ${peakAt}`);
  assert.throws(() => level([new Float32Array(48000)], 48000, 'sfx'), /silent/);
});
await check('long work on the server: quick, still running, failed, not somebody else\'s', async () => {
  const doc = newProject('long work');
  const ask = (work_id, user = 'u', project_id = doc.id) => TOOLS_BY_NAME.get('check_work').run({ id: user }, { project_id, work_id });
  assert.deepEqual(await startWork('u', doc.id, async () => ({ made: 1 })), { made: 1 });
  let finish;
  const going = await startWork('u', doc.id, (report) => { report(0.4, 'Line 2 of 5'); return new Promise((r) => (finish = r)); }, { wait: 20 });
  assert.deepEqual([going.running, going.progress, going.step], [true, 40, 'Line 2 of 5']);
  await assert.rejects(ask(going.work_id, 'other'), /not known/);
  await assert.rejects(ask(going.work_id, 'u', 'p_other'), /not known/);
  setTimeout(() => finish({ made: 2 }), 20);
  assert.equal((await ask(going.work_id)).made, 2);
  await assert.rejects(startWork('u', doc.id, async () => { throw new HttpError(402, 'No minutes left'); }), /No minutes left/);
  const ends = [];
  for (let i = 0; i < 4; i++) await startWork('u', doc.id, () => new Promise((r) => ends.push(r)), { wait: 1 });
  await assert.rejects(startWork('u', doc.id, async () => ({})), /still being made/);
  ends.forEach((end) => end());
});
await check('Cueito: the old model name means the new one, and refusals are explained', async () => {
  assert.deepEqual(['wapi-v1', 'wapi-core', ''].map(currentModel), ['wapi-core', 'wapi-core', '']);
  const fake = http.createServer((req, res) => {
    const good = req.url === '/v1/models/wapi-core' && req.headers.authorization === 'Bearer check';
    res.writeHead(good ? 200 : 404, { 'Content-Type': 'application/json' }).end(JSON.stringify(good ? { id: 'wapi-core' } : { error: { message: 'The model does not exist' } }));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => fake.once('listening', r));
  const { CUEITO_API_KEY: key, CUEITO_BASE_URL: base } = process.env;
  Object.assign(process.env, { CUEITO_API_KEY: 'check', CUEITO_BASE_URL: `http://127.0.0.1:${fake.address().port}/v1/` });
  try {
    assert.equal((await checkCueito('wapi-core')).ok, true);
    assert.match((await checkCueito('wapi-x')).error, /does not exist/);
    process.env.CUEITO_API_KEY = '';
    assert.match((await checkCueito('wapi-core')).error, /not set/);
  } finally {
    for (const [k, v] of [['CUEITO_API_KEY', key], ['CUEITO_BASE_URL', base]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    fake.close();
  }
});
/** Cueito, but here: `say(body)` answers a voice request with { status, wav, headers }. */
async function withCueito(say, fn) {
  const calls = [];
  const fake = http.createServer(async (req, res) => {
    const parts = [];
    for await (const p of req) parts.push(p);
    const body = Buffer.concat(parts);
    if (req.url === '/v1/audio/transcriptions') {
      calls.push('listen');
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ words: [{ word: ' Hello', start: 0.05, end: 0.4 }] }));
    }
    const ask = JSON.parse(body);
    calls.push(ask);
    const { status = 200, wav: sound = wav(0.1 * ask.input.split(/\s+/).length, 8000), headers = {} } = say(ask, calls.length) || {};
    res.writeHead(status, headers).end(status === 200 ? sound : JSON.stringify({ error: { message: 'secret reason' } }));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => fake.once('listening', r));
  const { CUEITO_API_KEY: key, CUEITO_BASE_URL: base } = process.env;
  Object.assign(process.env, { CUEITO_API_KEY: 'check', CUEITO_BASE_URL: `http://127.0.0.1:${fake.address().port}/v1` });
  const { error } = console;
  console.error = () => {};
  setPauseUnit(1);
  try {
    await fn(calls);
  } finally {
    console.error = error;
    for (const [k, v] of [['CUEITO_API_KEY', key], ['CUEITO_BASE_URL', base]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    fake.close();
    Object.assign(account, { creditsUsed: 0, topupCredits: 0 });
    charges.length = 0;
  }
}
await check('text to voice: cutting long text, joining sound, wrong input', () => {
  const long = Array.from({ length: 200 }, (_, i) => `यह वाक्य नंबर ${i} है।`).join(' ');
  const parts = splitText(long);
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 2000 && p.endsWith('।')));
  assert.equal(parts.join(' '), long);
  assert.equal(splitText('😀'.repeat(1500)).join(''), '😀'.repeat(1500));
  assert.deepEqual(splitText(' Hi '), ['Hi']);
  const { rate, samples } = readWav(wav(0.5, 24000));
  assert.deepEqual([rate, samples.length, readWav(writeWav({ rate, samples })).samples.length], [24000, 12000, 12000]);
  assert.deepEqual([VOICES.length, new Set(VOICE_IDS).size, voiceCredits('x'.repeat(500)), voiceCredits('a'), voiceCredits(['a', 'b'])], [32, 32, 3, 1, 1]);
  assert.deepEqual([new Set(EMOTION_IDS).size, new Set(STYLE_IDS).size], [26, 15]);
  assert.deepEqual(cleanLine({ text: ' नमस्ते ', voice: 'Kabir' }), { text: 'नमस्ते', voice: 'kabir', instructions: '' });
  // speed and pitch: kept when they differ from the voice's own, else as if they were never there
  assert.deepEqual(cleanLine({ text: 'a', speed: 1.25, pitch: -2 }), { text: 'a', voice: 'asha', instructions: '', speed: 1.25, pitch: -2 });
  assert.deepEqual(cleanLine({ text: 'a', speed: 1, pitch: 0 }), { text: 'a', voice: 'asha', instructions: '' });
  for (const wrong of [{ speed: 0.4 }, { speed: 2.1 }, { speed: 'fast' }, { pitch: 7 }, { pitch: -6.5 }, { emotion: 'happy', strength: 1.1 }]) assert.throws(() => cleanLine({ text: 'a', ...wrong }), /goes from/);
  // emotion, style, strength and seed: left out when not set; strength needs something to follow
  assert.deepEqual(cleanLine({ text: 'a', emotion: 'Happy', style: 'reel', strength: 0.8, seed: 0 }), { text: 'a', voice: 'asha', instructions: '', emotion: 'happy', style: 'reel', strength: 0.8, seed: 0 });
  assert.deepEqual(cleanLine({ text: 'a', emotion: 'none', style: '', strength: 0.8, seed: null }), { text: 'a', voice: 'asha', instructions: '' });
  assert.equal(cleanLine({ text: '[sad] a', strength: 1 }).strength, 1);
  for (const [wrong, why] of [[{ emotion: 'reel' }, /no emotion/], [{ style: 'happy' }, /no style/], [{ seed: 1.5 }, /whole number/], [{ seed: -1 }, /whole number/], [{ text: '[happy] [whisper]' }, /words/]]) assert.throws(() => cleanLine({ text: 'a', ...wrong }), why);
  // words in brackets that are no direction are text
  assert.deepEqual([voiceTags('[Happy] Hi [music] there [whisper] you'), spokenWords('[Happy] Hi [music] there [whisper] you')], [['happy', 'whisper'], 'Hi [music] there you']);
  // a long text keeps its direction in every piece
  const told = voicePieces(`[happy] [reel] ${long} [whisper] ${long}`);
  assert.ok(told.length > 2 && told.every((p) => p.length <= 2000));
  assert.ok(told[1].startsWith('[happy] [reel] ') && told.at(-1).startsWith('[whisper] [reel] '));
  assert.deepEqual(voicePieces(long), parts);
  for (const [line, why] of [[{ text: '...' }, /words/], [{ text: 5 }, /words/], [{ text: 'x', voice: 'zoe' }, /asha, kabir/], [{ text: 'x'.repeat(5001) }, /5000/], [{ text: 'x', instructions: 'x'.repeat(301) }, /300/]]) assert.throws(() => cleanLine(line), why);
});
await check('text to voice: credits are taken once, plan first, then packs; never on failure', async () => {
  const user = { id: 'u' };
  const line = (text) => cleanLine({ text });
  await withCueito((ask, n) => (ask.input.startsWith('bad') ? { status: 402 } : ask.input.startsWith('busy') && n < 3 ? { status: 429, headers: { 'retry-after': '1' } } : ask.input.startsWith('html') ? { wav: Buffer.from('<html>') } : null), async (calls) => {
    // 429 twice, then good
    const one = await speak(user, [line('busy but good')], { title: 'My reel' });
    assert.deepEqual([calls.length, one.credits, one.sounds[0].seconds > 0.2, charges[0].kind, charges[0].projectTitle], [3, 1, true, 'voice', 'My reel']);
    // the same again: free, and Cueito is not asked
    assert.equal((await speak(user, [line('busy but good')])).credits, 0);
    assert.deepEqual([calls.length, charges.length], [3, 1]);
    // the same line at the same time, twice: made and paid once
    const two = await Promise.all([speak(user, [line('twin')]), speak(user, [line('twin')])]);
    assert.deepEqual([calls.length, charges.length, two[0].credits + two[1].credits], [4, 2, 1]);
    // one of the lines fails: nothing taken, no reason from Cueito in the words for the user
    const used = account.creditsUsed;
    await assert.rejects(speak(user, [line('fine line'), line('bad line')]), (e) => e.status === 503 && !/secret/.test(e.message));
    await assert.rejects(speak(user, [line('html line')]), /not available/);
    assert.equal(account.creditsUsed, used);
    // too few credits: refused before anything is made
    const before = calls.length;
    await assert.rejects(speak(user, ['one ', 'two ', 'six '].map((w) => line(w.repeat(1250)))), (e) => e.status === 402 && /75 credits/.test(e.message));
    assert.equal(calls.length, before);
    // plan first, then the pack
    Object.assign(account, { creditsUsed: 48, topupCredits: 5 });
    await charge('u', 3);
    assert.deepEqual([account.creditsUsed, account.topupCredits], [50, 4]);
  });
});
await check('add_voiceover and update_voiceover: one undo, right times, clear refusals', async () => {
  await withStorage('voice tools', (project_id, now, version) => withCueito(() => null, async (calls) => {
    const tool = (name, args) => TOOLS_BY_NAME.get(name).run({ id: 'u' }, { project_id, ...args });
    const r = await tool('add_voiceover', { voice: 'vikram', word_times: true, lines: [{ text: 'नमस्ते दोस्तों आज हम' }, { text: 'Yeh ek naya feature hai' }, { text: 'Over the line before', start: 0.6, voice: 'emma' }] });
    assert.equal(version(), 2);
    assert.equal(r.lines[0].start, 0);
    assert.ok(Math.abs(r.lines[1].start - (r.lines[0].end + 0.3)) < 0.002);
    assert.equal(r.lines[2].start, 0.6);
    assert.match(r.warnings[0], /speak at the same time/);
    assert.deepEqual(r.lines[1].words, [{ text: 'Hello', start: Math.round((r.lines[1].start + 0.05) * 1000) / 1000, end: Math.round((r.lines[1].start + 0.4) * 1000) / 1000 }]);
    const media = now().media;
    assert.deepEqual(media.map((m) => m.made.voice), ['vikram', 'vikram', 'emma']);
    assert.ok(now().clips.every((c) => c.audio.role === 'voice'));
    assert.ok(Number.isInteger(r.credits_used) && r.credits_used >= 2);
    assert.deepEqual([...new Set(charges.map((c) => c.kind))].sort(), ['transcription', 'voice']);

    const id = r.lines[0].clip_id;
    const same = await tool('update_voiceover', { clip_id: id, text: 'a much longer line than it was before with many more words' });
    assert.deepEqual([same.clip_id, same.start, version()], [id, 0, 3]);
    assert.ok(same.duration > same.was);
    assert.match(same.note, /another track/); // it would run into line 2
    const clip = now().clips.find((c) => c.id === id);
    assert.equal(now().media.find((m) => m.id === clip.mediaId).made.voice, 'vikram');
    // speed and pitch reach Cueito, stay when something else changes, and go when set to normal
    const madeNow = () => now().media.find((m) => m.id === now().clips.find((c) => c.id === id).mediaId).made;
    await tool('update_voiceover', { clip_id: id, speed: 1.2, pitch: -3 });
    assert.deepEqual([calls.at(-1).speed, calls.at(-1).pitch, madeNow().speed, madeNow().pitch], [1.2, -3, 1.2, -3]);
    await tool('update_voiceover', { clip_id: id, voice: 'veer', speed: 1 });
    assert.deepEqual([calls.at(-1).voice, 'speed' in calls.at(-1), calls.at(-1).pitch, madeNow().speed], ['veer', false, -3, undefined]);

    // so do emotion, style and strength; a seed alone is another take
    await tool('update_voiceover', { clip_id: id, emotion: 'excited', style: 'reel', strength: 0.9 });
    await tool('update_voiceover', { clip_id: id, seed: 7 });
    assert.deepEqual(['emotion', 'style', 'strength', 'seed', 'pitch'].map((k) => [calls.at(-1)[k], madeNow()[k]]), [['excited', 'excited'], ['reel', 'reel'], [0.9, 0.9], [7, 7], [-3, -3]]);
    await tool('update_voiceover', { clip_id: id, emotion: 'none', style: 'none' });
    assert.ok(!['emotion', 'style', 'strength'].some((k) => k in calls.at(-1) || k in madeNow()));
    const two = await tool('add_voiceover', { emotion: 'calm', lines: [{ text: '[happy] Bracket words', start: 90 }, { text: 'Second', emotion: 'sad' }] });
    assert.deepEqual(calls.slice(-2).map((c) => c.emotion).sort(), ['calm', 'sad']);
    assert.equal(now().clips.find((c) => c.id === two.lines[0].clip_id).name, 'Voice: Bracket words');

    const v = version(), taken = charges.length;
    for (const [name, args, why] of [
      ['add_voiceover', { lines: [] }, /at least one/], ['add_voiceover', { lines: [{ text: 'x', voice: 'zoe' }] }, /asha, kabir/], ['add_voiceover', { lines: [{ text: '' }] }, /lines\[0\]/],
      ['add_voiceover', { lines: Array(31).fill({ text: 'x' }) }, /30/], ['add_voiceover', { lines: Array(5).fill({ text: 'x'.repeat(4500) }) }, /20000/], ['add_voiceover', { lines: ['one ', 'two ', 'six '].map((w) => ({ text: w.repeat(1200) })) }, /credits/],
      ['update_voiceover', { clip_id: id }, /Give the new/], ['update_voiceover', { clip_id: 'nope', text: 'x' }, /No clip/],
    ]) await assert.rejects(tool(name, args), why, name);
    assert.deepEqual([version(), charges.length], [v, taken]);
  }));
});
await check('cut_out_photo: the clip keeps everything, paid once, going back and failures are free', async () => {
  const { cutOutPhoto, cutoutFile } = await import('../src/lib/photoCutout.js');
  const webp = Buffer.alloc(64); // 640 x 480 with transparency
  webp.write('RIFF', 0); webp.writeUInt32LE(56, 4); webp.write('WEBPVP8X', 8); webp.writeUInt32LE(10, 16); webp[20] = 0x10; webp.writeUIntLE(639, 24, 3); webp.writeUIntLE(479, 27, 3);
  const jpg = (n) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, n)]);
  let answer = () => [200, webp], asked = 0;
  const fake = http.createServer(async (req, res) => {
    const parts = [];
    for await (const p of req) parts.push(p);
    const sent = Buffer.concat(parts).toString('latin1');
    asked += 1;
    assert.ok(req.url === '/v1/images/background-removal' && sent.includes('kiwi') && sent.includes('photo.jpeg'));
    const [status, body] = answer();
    res.writeHead(status).end(body);
  }).listen(0, '127.0.0.1');
  await new Promise((r) => fake.once('listening', r));
  const { CUEITO_API_KEY: key, CUEITO_BASE_URL: base } = process.env, { error } = console;
  Object.assign(process.env, { CUEITO_API_KEY: 'check', CUEITO_BASE_URL: `http://127.0.0.1:${fake.address().port}/v1` });
  console.error = () => {};
  setPauseUnit(1);
  const user = { id: 'u' };
  charges.length = 0;
  Object.assign(account, { creditsUsed: 0, topupCredits: 0 });
  const clip = makeClip('image', { mediaId: 'm_photo', duration: 5, name: 'Bottle.jpg' });
  clip.transform = { ...clip.transform, x: 0.3, scale: 0.4 };
  clip.cutout = true;
  try {
    await withStorage('cutout', async (project_id, now, version) => {
      const row = rows.get(project_id), doc = JSON.parse(row.doc);
      doc.media.push({ id: 'm_photo', name: 'Bottle.jpg', type: 'image', width: 640, height: 480 }, { id: 'm_film', name: 'a.mp4', type: 'video', duration: 5 });
      row.doc = JSON.stringify(doc);
      const { send } = s3;
      s3.send = async (c) => (c.constructor.name === 'GetObjectCommand' ? { Body: { transformToByteArray: async () => jpg(1) } } : send(c));
      const find = prisma.studioMedia.findFirst;
      prisma.studioMedia.findFirst = async ({ where }) => (where.mediaId === 'm_photo' ? { key: 'users/u/uploads/a.jpg', size: 104 } : null);
      const tool = (args) => TOOLS_BY_NAME.get('cut_out_photo').run(user, { project_id, ...args });
      try {
        const r = await tool({ clip_id: clip.id });
        const c = now().clips.find((x) => x.id === clip.id), m = now().media.find((x) => x.id === r.media_id);
        assert.deepEqual([version(), c.mediaId, c.transform.x, c.transform.scale, c.cutout, c.duration], [2, m.id, 0.3, 0.4, false, 5]);
        assert.deepEqual([m.cutoutOf, m.type, m.width, m.name, r.credits_used], ['m_photo', 'image', 640, 'Bottle cutout.webp', 3]);
        assert.deepEqual(charges.map((x) => [x.kind, x.credits]), [['cutout', 3]]);
        // the project has it already: free, and Cueito is not asked
        const again = await tool({ media_id: 'm_photo' });
        assert.deepEqual([again.media_id, again.credits_used, asked, charges.length], [m.id, 0, 1, 1]);
        for (const [args, why] of [[{}, /clip_id or media_id/], [{ media_id: 'm_film' }, /Only photos/], [{ media_id: m.id }, /already/], [{ media_id: 'nope' }, /No media/], [{ clip_id: 'nope' }, /No clip/]]) await assert.rejects(tool(args), why);
      } finally {
        prisma.studioMedia.findFirst = find;
        s3.send = send;
      }
    }, [clip]);
    // twice at the same time: made and paid once
    const [a, b] = await Promise.all([cutOutPhoto(user, jpg(2)), cutOutPhoto(user, jpg(2))]);
    assert.deepEqual([asked, a.credits + b.credits, charges.length, a.id === b.id], [2, 3, 2, true]);
    assert.ok(cutoutFile('u', a.id) && !cutoutFile('someone', a.id));
    // failures take nothing and say it in plain words
    for (const [status, body, why] of [[400, '{"error":{"message":"secret"}}', /could not be read/], [402, 'secret', /not available/], [200, '<html>', /not available/]]) {
      answer = () => [status, body];
      await assert.rejects(cutOutPhoto(user, jpg(3)), (e) => why.test(e.message) && !/secret/.test(e.message));
    }
    await assert.rejects(cutOutPhoto(user, Buffer.alloc(200, 'GIF89a')), /JPG, PNG or WebP/);
    const before = asked;
    account.creditsUsed = 48;
    await assert.rejects(cutOutPhoto(user, jpg(4)), (e) => e.status === 402 && /3 credits/.test(e.message));
    assert.deepEqual([asked, charges.length], [before, 2]);
  } finally {
    console.error = error;
    for (const [k, v] of [['CUEITO_API_KEY', key], ['CUEITO_BASE_URL', base]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    fake.close();
    Object.assign(account, { creditsUsed: 0, topupCredits: 0 });
    charges.length = 0;
  }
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
await check('every tool says what it is for, when to use another, and shows a call that fits', () => {
  const bad = [];
  for (const t of TOOLS) {
    const a = ABOUT[t.name];
    if (!a?.for || !a.also) { bad.push(`${t.name}: no entry in about.js`); continue; }
    if (!t.description.startsWith(a.for.slice(0, 20))) bad.push(`${t.name}: the description does not begin with its search words`);
    if (t.description.length > 2000) bad.push(`${t.name}: ${t.description.length} characters`);
    if (!/example/i.test(t.description)) bad.push(`${t.name}: no example`);
    const eg = a.eg;
    if (!eg) { if (!/Example/.test(t.plain)) bad.push(`${t.name}: no example call`); continue; }
    for (const k of t.inputSchema.required || []) if (k !== 'project_id' && !(k in eg)) bad.push(`${t.name}: the example lacks ${k}`);
    bad.push(...misfits(portable(t.inputSchema), eg, t.name));
    for (const name of (a.not || '').match(/\b[a-z]+(?:_[a-z]+)+\b/g) || []) if (!TOOLS_BY_NAME.has(name)) bad.push(`${t.name}: "${name}" is not a tool`);
  }
  for (const name of Object.keys(ABOUT)) if (!TOOLS_BY_NAME.has(name)) bad.push(`about.js: "${name}" is not a tool`);
  assert.deepEqual(bad, []);
});
await check('every entry of list_catalog says how it looks or what it suits', async () => {
  const get = (kind) => TOOLS_BY_NAME.get('list_catalog').run(null, { kind });
  const missing = [];
  const all = (what, list, about = (x) => x.about) => list.forEach((x) => { if (!(about(x)?.length > 5)) missing.push(`${what}: ${x.id ?? x.type ?? x}`); });
  for (const [kind, key] of [['transitions'], ['effects'], ['filters'], ['text_styles'], ['caption_templates'], ['text_animators'], ['motion'], ['layer_effects'], ['shapes'], ['blend_modes'], ['sound_effects'], ['music_styles'], ['voices']]) {
    const out = await get(kind), list = out[key || kind];
    assert.ok(list?.length, kind);
    all(kind, list, (x) => x.about ?? x.suits);
  }
  all('text looks', (await get('text_animators')).library.looks);
  const fonts = await get('fonts'), anims = await get('text_animations');
  all('fonts', fonts.fonts, (f) => fonts.about[f]);
  all('text_animations', [...anims.in, ...anims.out], (x) => anims.about[x]);
  all('loops', anims.loop, (x) => anims.about_loops[x]);
  assert.deepEqual(missing, []);
});
await check('100 GPU transitions: own ids and names, in a pack of their own, each with a sound there is', async () => {
  assert.equal(GPU_TRANSITIONS.length, 100);
  const sounds = new Set(SOUND_EFFECTS.map((s) => s.id)), packs = new Set(TRANSITION_CATEGORIES.map(([id]) => id));
  for (const key of ['id', 'name']) assert.equal(new Set(TRANSITIONS.map((t) => t[key].toLowerCase())).size, TRANSITIONS.length, key);
  assert.deepEqual(TRANSITIONS.filter((t) => !packs.has(t.cat)).map((t) => t.id), []);
  const listed = (await TOOLS_BY_NAME.get('list_catalog').run(null, { kind: 'transitions' })).transitions;
  assert.equal(listed.length, TRANSITIONS.length);
  assert.deepEqual(listed.filter((t) => t.sound && !sounds.has(t.sound)).map((t) => t.id), []);
});
await check('review ideas: said for a plain video, not for a lively one, and never as problems', () => {
  const doc = newProject({ name: 'Ideas' });
  const trackId = doc.tracks[0].id;
  for (let i = 0; i < 5; i++) doc.clips.push(makeClip('text', { trackId, start: i * 5, duration: 5, text: { content: `Line ${i}` } }));
  assert.deepEqual(ideasFor(doc, 0, 25).map((i) => i.idea), ['no_sound', 'standing_still', 'same_entrance', 'same_place']);
  doc.clips.forEach((c, i) => {
    c.keyframes.scale = [{ t: 0, v: 1 }, { t: 5, v: 1.1 }];
    c.transform.x = i / 10;
    c.text.anim = { ...c.text.anim, in: ['pop', 'fade'][i % 2] };
  });
  doc.clips.push(makeClip('audio', { trackId, start: 0, duration: 25 }), makeClip('audio', { trackId, start: 5, duration: 1 }));
  assert.deepEqual(ideasFor(doc, 0, 25), []);
});
await check('brand kit: fonts, colours and logo go on the video, footage and greys stay', async () => {
  const add = (name, data) => memory.table(name).create({ data });
  await add('brandAsset', { id: 'as_logo', userId: 'u', key: 'users/u/brand/logo.png', name: 'Mark.png', kind: 'logo', mime: 'image/png', size: 900, width: 400, height: 200 });
  await add('brandAsset', { id: 'as_font', userId: 'u', key: 'users/u/brand/own.ttf', name: 'Own.ttf', kind: 'font', mime: 'font/ttf', size: 800 });
  await add('brandAsset', { id: 'as_other', userId: 'someone', key: 'users/someone/brand/x.png', name: 'Theirs.png', kind: 'logo', mime: 'image/png', size: 900 });
  await add('brandKit', { id: 'k1', userId: 'u', name: 'Sharma Sweets', data: JSON.stringify({ colors: [{ name: 'Red', hex: '#d0021b' }, { name: 'Gold', hex: '#f5a623' }, { name: 'White', hex: '#ffffff' }], fonts: [{ family: 'Own', role: 'heading', kind: 'custom', assetId: 'as_font' }, { family: 'Poppins', role: 'body', kind: 'google' }], logos: ['as_logo', 'as_other'], texts: [{ label: 'Phone', value: '98765' }] }) });
  await add('brandKit', { id: 'k2', userId: 'someone', name: 'Not yours', data: '{}' });
  const text = (start, style) => makeClip('text', { start, duration: 3, text: { content: 'Sale', ...style } });
  await withStorage('Brand', async (project_id, now) => {
    const kits = await call('get_brand_kit', {});
    assert.deepEqual(kits.kits.map((k) => [k.kit, k.logos]), [['Sharma Sweets', ['Mark.png']]]);
    const done = await call('apply_brand_kit', { project_id, logo: 'top right' });
    assert.equal(done.error, null);
    const [big, small] = now().clips.filter((c) => c.kind === 'text');
    assert.deepEqual([big.text.font, small.text.font, big.text.color, small.text.color], ['Own', 'Poppins', '#d0021b', '#ffffff']);
    const font = now().fonts.find((f) => f.family === 'Own'), logo = now().clips.find((c) => c.kind === 'image');
    assert.ok(font.mediaId && [...mediaRows.values()].some((m) => m.mediaId === font.mediaId && m.key.endsWith('own.ttf')));
    assert.ok(logo.transform.x > 0 && logo.transform.y < 0 && logo.start === 0);
    assert.match((await call('apply_brand_kit', { project_id, kit: 'Not yours' })).error, /No brand kit/);
    assert.match((await call('apply_brand_kit', { project_id, logo: 'top left', logo_name: 'Theirs' })).error, /No logo/);
  }, [text(0, { size: 120, color: '#00ff88' }), text(4, { size: 40, color: '#ffffff' })]);
});
await check('Storage: finds and adds the user\'s own files, never somebody else\'s', async () => {
  const add = (name, data) => memory.table(name).create({ data });
  await add('folder', { id: 'f1', userId: 'u', name: 'Shop videos' });
  const file = (id, userId, name, more) => add('storageFile', { id, userId, name, folderId: 'f1', type: 'video', mime: 'video/mp4', size: 5e6, duration: 12, width: 1080, height: 1920, key: `users/${userId}/uploads/${id}.mp4`, ...more });
  await file('s1', 'u', 'Tour of the shop.mp4');
  await file('s2', 'someone', 'Secret tour.mp4');
  await file('s3', 'u', 'notes.pdf', { type: 'other' });
  await withStorage('Storage', async (project_id, now) => {
    assert.deepEqual((await call('search_storage', { words: 'tour' })).files.map((f) => f.file_id), ['s1']);
    assert.deepEqual((await call('search_storage', { words: 'shop videos' })).files.map((f) => f.name), ['Tour of the shop.mp4']);
    const added = await call('add_storage_file', { project_id, file_id: 's1', place: {} });
    assert.equal(added.error, null);
    assert.equal(now().clips.length, 1);
    assert.equal([...mediaRows.values()][0].key, 'users/u/uploads/s1.mp4'); // the same file, not a copy
    assert.match((await call('add_storage_file', { project_id, file_id: 's2' })).error, /not in the user's Storage/);
    assert.match((await call('add_storage_file', { project_id, file_id: 's3' })).error, /can't be used/);
    assert.equal(mediaRows.size, 1);
  });
});
await check('use_skill: a whole piece in one call and one undo, and without fill it changes nothing', async () => {
  await withStorage('Skill', async (project_id, now) => {
    const how = await call('use_skill', { project_id, skill: 'product-offer' });
    assert.equal(how.error, null);
    assert.ok(how.unchanged && how.how && how.fill.some((f) => f.startsWith('name (needed)')));
    const v = (await call('get_project', { project_id })).version;
    const done = await call('use_skill', { project_id, skill: 'product-offer', fill: { name: 'Kurta', price: '₹899', was: '₹1,299', shop: 'Sharma', phone: '98200', music: 'none', colour: 'x' } });
    assert.equal(done.error, null);
    assert.deepEqual([done.version, now().clips.length, done.made.length], [v + 1, 3, 3]); // (the clip that was there, the product, the contact)
    assert.match(done.ignored, /colour/);
    assert.ok(JSON.stringify(now()).includes('#d0021b')); // the colour of the brand kit
    assert.match((await call('use_skill', { project_id, skill: 'product-offer', fill: { price: '₹899' } })).error, /"name"/);
    assert.match((await call('use_skill', { project_id, skill: 'nope', fill: {} })).error, /no skill "nope"/);
    assert.match((await call('use_skill', { project_id, skill: 'talking-reel', fill: { x: 1 } })).error, /no ready-made steps/);
  }, [makeClip('text', { start: 0, duration: 2 })]);
});
await check('find_tools gives the skill of a whole job', async () => {
  const found = await call('find_tools', { goal: 'make a diwali offer reel' });
  assert.match(JSON.stringify(found.steps), /festival-offer/);
});
await check('reel templates: only published ones, with their places and words', async () => {
  const doc = reel(), track = doc.tracks[0].id;
  doc.clips.push(makeClip('placeholder', { trackId: track, name: 'Your shop', duration: 3 }), makeClip('text', { trackId: track, start: 0, duration: 3, text: { content: 'YOUR TITLE' } }));
  const copy = JSON.stringify({ doc, media: {} });
  for (const [id, status] of [['t1', 'published'], ['t2', 'draft']]) await memory.table('reelTemplate').create({ data: { id, name: id, description: 'A tour', status, published: status === 'published' ? copy : null, draft: copy, sortOrder: 0, mediaKeys: [] } });
  await withStorage('Template', async (project_id, now) => {
    assert.deepEqual((await call('list_reel_templates', {})).templates.map((t) => [t.template_id, t.clips_needed]), [['t1', 1]]);
    const added = await call('add_reel_template', { project_id, template_id: 't1' });
    assert.equal(added.error, null);
    assert.deepEqual([added.places.length, added.texts[0].text], [1, 'YOUR TITLE']);
    const words = await call('update_clip', { project_id, comp_id: added.comp_id, clip_id: added.texts[0].clip_id, text: { content: 'Diwali sale' } });
    assert.equal(words.error, null);
    assert.ok(JSON.stringify(now()).includes('Diwali sale'));
    assert.match((await call('add_reel_template', { project_id, template_id: 't2' })).error, /No such template/);
    // a second one gets clips of its own
    const again = await call('add_reel_template', { project_id, template_id: 't1' });
    assert.notEqual(again.places[0].clip_id, added.places[0].clip_id);
  });
});
await check('the guides name only tools and styles there are', () => {
  const bad = [];
  const all = JSON.stringify([JOBS, STYLES, GUIDE_TOPICS.map((t) => guide(t))]);
  const args = new Set(TOOLS.flatMap((t) => Object.keys(t.inputSchema.properties || {})));
  const others = new Set([...LAYER_CATALOG_KINDS, 'music_styles', 'sound_effects', 'text_styles', 'caption_templates', 'text_animators', 'bars_at', 'work_id', 'safe_transform', 'bold_social', 'clean_saas', 'indian_festive', 'start_with', 'in_order', 'voice_video', 'product_video', 'many_edits', 'text_video', 'two_points', 'corner_pin']);
  for (const [name] of all.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)) if (!TOOLS_BY_NAME.has(name) && !args.has(name) && !others.has(name)) bad.push(name);
  const ids = new Set(TRANSITIONS.map((t) => t.id));
  for (const s of STYLES) for (const [id] of s.transitions.replace(/hard cuts.*?dissolve|once/g, '').matchAll(/[A-Za-z]{4,}/g)) if (!ids.has(id)) bad.push(`${s.id}: transition ${id}`);
  for (const s of STYLES) for (const f of s.fonts.match(/(?:[A-Z][\w]*(?: [A-Z][\w]*)*)/g)) if (!['English', 'Hindi'].includes(f) && !FONT_FAMILIES.includes(f)) bad.push(`${s.id}: font ${f}`);
  for (const [, id] of all.matchAll(/set_text_animator \\"([\w.]+)\\"/g)) assert.ok(presetAnimators(id)?.length, id);
  assert.deepEqual([...new Set(bad)], []);
});
await check(`${REQUESTS.length} everyday requests find the right tool in the first three`, () => {
  const list = TOOLS.filter((t) => !['use_tool', 'find_tools'].includes(t.name));
  const missed = REQUESTS.map(([goal, ...want]) => ({ goal, want, got: searchTools(list, goal, 3).map((f) => f.tool.name) })).filter(({ want, got }) => !want.some((w) => got.includes(w)));
  assert.deepEqual(missed.map((m) => `${m.goal}: ${m.got.join(', ')} (not ${m.want.join(' / ')})`), []);
});
await check('initialize and tools/list', async () => {
  const { instructions } = await rpc('initialize', {});
  assert.ok(instructions.length < 2000, `the instructions are ${instructions.length} characters: apps cut them after 2,048`);
  for (const [name] of instructions.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)) assert.ok(TOOLS_BY_NAME.has(name), `${name} in the instructions is not a tool`);
  const { tools } = await rpc('tools/list');
  assert.equal(tools.length, TOOLS.length - 1); // use_tool is for the short list
  assert.equal(tools.filter((t) => t._meta?.['anthropic/alwaysLoad']).length, 12);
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
await check('duplicate_project: another shape, sizes kept, the original untouched', async () => {
  const { project_id } = await call('create_project', { name: 'Wide', aspect: '16:9' });
  const before = (id) => JSON.parse(rows.get(id).doc);
  await call('add_text', { project_id, text: 'Hello', start: 0, duration: 3, style: { size: 100 } });
  await call('add_text', { project_id, text: 'A very long title that fills the wide frame', start: 3, duration: 3, style: { size: 80 } });
  await call('add_shape', { project_id, type: 'rect', width: 1, height: 1, duration: 6 });
  await call('add_shape', { project_id, type: 'rect', width: 0.15, height: 0.2, duration: 6, transform: { x: 0.4 } });
  const wide = before(project_id);
  const [hello, , , small] = wide.clips;
  small.parentId = hello.id;
  hello.keyframes.x = [{ t: 0, v: -0.1, ease: 'linear', so: 0.02 }, { t: 1, v: 0, ease: 'linear', si: -0.02 }];
  wide.media.push({ id: 'm_copy', name: 'a.mp4', type: 'video', width: 1920, height: 1080, duration: 5 });
  rows.get(project_id).doc = JSON.stringify(wide);
  mediaRows.set('r_m_copy', { id: 'r_m_copy', userId: 'u1', projectId: project_id, mediaId: 'm_copy', key: 'k/copy.mp4', size: 5 });
  const saved = rows.get(project_id).doc;

  const made = await call('duplicate_project', { project_id, aspect: '9:16', name: 'Tall' });
  assert.equal(made.error, null);
  assert.equal(rows.get(project_id).doc, saved);
  const tall = before(made.project_id);
  assert.deepEqual([tall.name, tall.settings.aspect, made.width, made.height], ['Tall', '9:16', 1080, 1920]);
  const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-3, `${x} is not ${y}`);
  const [h, long, back, child] = tall.clips;
  near(h.transform.scale, 1080 / 1920); // the same number of pixels as before
  assert.equal(h.text.size, 100);
  assert.ok(long.transform.scale < h.transform.scale, 'the long title is made smaller to fit');
  near(back.transform.scale, 1); // fills the frame again: 1080 px of a 1080-high frame are now 1920 px
  near(child.transform.scale, 1); // its parent carries the change
  near(child.transform.x * 1080 * h.transform.scale, 0.4 * 1920); // as far from its parent as it was
  near(h.keyframes.x[0].v, -0.1);
  assert.deepEqual(made.outside_the_frame.map((i) => i.id), []);
  // the copy has media ids of its own for the same stored file
  const copied = tall.media.find((m) => m.name === 'a.mp4');
  assert.notEqual(copied.id, 'm_copy');
  assert.equal([...mediaRows.values()].find((r) => r.mediaId === copied.id).key, 'k/copy.mp4');
  assert.equal(made.files_not_copied, undefined);

  const same = await call('duplicate_project', { project_id });
  assert.equal(before(same.project_id).name, 'Wide (copy)');
  assert.deepEqual(before(same.project_id).clips, before(project_id).clips);
  assert.match((await call('duplicate_project', { project_id, aspect: '9:16', width: 100, height: 100 })).error, /not both/);
});
await check('the short address: about 25 tools, and use_tool for the others with their own rights', async () => {
  const short = async (method, params) => (await (await fetch(`${url}/short`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...signed }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()).result;
  const { tools } = await short('tools/list');
  assert.ok(tools.length >= 20 && tools.length <= 30 && tools.every(Boolean), `${tools.length} tools`);
  const { project_id } = await call('create_project', { name: 'Short' });
  const via = (tool, args) => short('tools/call', { name: 'use_tool', arguments: { tool, args } });
  const map = await via('add_map', { project_id, kind: 'route', places: ['Mumbai', 'Paris'] });
  assert.ok(!map.isError && map.structuredContent.clip_id, JSON.stringify(map).slice(0, 200));
  assert.match((await via('ad_map', { project_id })).content[0].text, /Did you mean "add_map"/);
  const had = tokenScopes.slice();
  tokenScopes.splice(0, tokenScopes.length, 'read');
  try {
    assert.match((await via('add_map', { project_id, kind: 'route', places: ['Mumbai', 'Paris'] })).content[0].text, /only read projects/);
    assert.match((await via('get_frames', { project_id })).content[0].text, /not allowed to see/);
  } finally {
    tokenScopes.splice(0, tokenScopes.length, ...had);
  }
});
await check('wrong input to every tool: a clear sentence, never a crash', async () => {
  const slow = new Set(['get_frame', 'get_frames', 'review_video', 'preview_video', 'run_script', 'generate_sound', 'use_tool', 'list_projects', 'list_checkpoints', 'save_checkpoint', 'restore_checkpoint']); // the last four need the real database
  const online = new Set(['add_media', 'import_figma', 'add_voiceover', 'update_voiceover', 'make_captions', 'cut_out_photo']); // their examples would go out to the internet
  const run = async (t, args) => Promise.race([t.run({ id: 'u' }, args, { user: { id: 'u' }, record: {}, scopes: ['read', 'write', 'view'] }), new Promise((_, no) => setTimeout(no, 4000, new Error('no answer in 4 s')).unref())]);
  const bad = [];
  let tried = 0;
  const started = performance.now(), took = [];
  await Promise.all(TOOLS.filter((t) => !slow.has(t.name)).map(async (t) => {
    const { project_id } = await run(TOOLS_BY_NAME.get('create_project'), { name: 'Wrong input' });
    const { clip_id } = await run(TOOLS_BY_NAME.get('add_text'), { project_id, text: 'Hello' });
    const props = Object.keys(t.inputSchema.properties || {}).filter((k) => k !== 'project_id');
    const good = { ...(online.has(t.name) ? {} : ABOUT[t.name].eg), project_id, ...('clip_id' in (t.inputSchema.properties || {}) ? { clip_id } : {}) };
    const tries = [{}, { project_id }, { project_id: { a: 1 } }, ...props.flatMap((k) => [{ ...good, [k]: { odd: [null] } }, { ...good, [k]: 'zzz\u0000' }, { ...good, [k]: -1e12 }, { ...good, [k]: null }, { ...good, [k]: [null, {}] }])];
    for (const args of tries) {
      tried++;
      const err = await run(t, args).then(() => null, (e) => e);
      if (err && (!(err instanceof HttpError) || /undefined|\[object|\bNaN\b/.test(err.message) || err.message.length < 8)) bad.push(`${t.name} ${JSON.stringify(args).slice(0, 170)}: ${err.message.slice(0, 120)}`);
    }
    took.push([t.name, Math.round(performance.now() - started)]);
  }));
  console.log('      last tools done (ms):', took.slice(-6).join(' '));
  assert.ok(tried > 1000, String(tried));
  const kinds = [...new Map(bad.map((b) => [b.replace(/ \{.*\}: /, ' ').replace(/[pcm]_\w+/g, ''), b])).values()];
  assert.deepEqual(kinds.slice(0, 60), [], `${bad.length} of ${tried}`);
});
await check('design notes, one part of a project, and only what changed', async () => {
  const { project_id } = await call('create_project', { name: 'Notes', aspect: '9:16' });
  const one = await call('add_text', { project_id, text: 'First', start: 0, duration: 3 }), two = await call('add_text', { project_id, text: 'Second', start: 5, duration: 3 });
  await call('save_design_note', { project_id, text: 'Titles are always yellow' });
  const { notes, version } = await call('get_design_notes', { project_id });
  assert.match(notes, /Titles are always yellow[\s\S]*## Parts/);
  assert.ok(notes.length < 3000);
  assert.equal((await call('get_project', { project_id })).version, version);
  assert.deepEqual((await call('get_project', { project_id, since_version: version })).unchanged, true);
  await call('update_clip', { project_id, clip_id: two.clip_id, text: { content: 'Changed' } });
  const since = await call('get_project', { project_id, since_version: version });
  assert.deepEqual([since.changed_clips.map((c) => c.id), since.tracks], [[two.clip_id], undefined]);
  await call('delete_clips', { project_id, clip_ids: [one.clip_id] });
  assert.deepEqual((await call('get_project', { project_id, since_version: since.version })).removed_clips, [one.clip_id]);
  const part = await call('get_project', { project_id, from: 5, to: 8 });
  assert.deepEqual(part.tracks.flatMap((t) => t.clips.map((c) => c.id)), [two.clip_id]);
  const copy = await call('duplicate_project', { project_id });
  assert.match((await call('get_design_notes', { project_id: copy.project_id })).notes, /always yellow/);
});
await check('wrong names: did you mean', async () => {
  assert.match((await call('add_titel', {})).error, /Unknown tool "add_titel".*find_tools/);
  assert.match((await call('add_txt', {})).error, /Did you mean "add_text"/);
  const { project_id } = await call('create_project', { name: 'Names', aspct: '9:16' });
  assert.match((await call('add_text', { project_id, txt: 'x' })).error, /"txt" is not an argument of add_text. Did you mean "text"/);
  const odd = await call('add_text', { project_id, text: 'x', duraton: 2 });
  assert.match(odd.ignored[0], /"duraton".*"duration"/);
  assert.match((await call('set_transition', { project_id, clip_id: odd.clip_id, side: 'out', type: 'disolve' })).error, /Did you mean "dissolve"/);
  assert.match((await call('batch_edit', { project_id, edits: [{ tool: 'add_txt', args: {} }] })).error, /Did you mean "add_text"/);
});
server.close();

console.log(failed ? `\n${failed} failed` : '\nAll good');
process.exit(failed ? 1 : 0);
