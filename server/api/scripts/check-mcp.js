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
const { makeClip, valueAt } = await import('@framity/shared/studio/model');
const { placeOnTop } = await import('@framity/shared/studio/layers');
const { LAYER_EFFECTS } = await import('@framity/shared/studio/layerCatalog');
const { TEXT_STYLES } = await import('@framity/shared/studio/textStyles');
const { soloHides } = await import('@framity/shared/studio/visibility');
const { describeLayer, layerCatalog } = await import('../src/lib/mcp/layerTools.js');
const { slimSvg } = await import('@framity/shared/studio/svg');
const { cloneList } = await import('@framity/shared/studio/cloner');
const { evaluateAnimators, liveAnimators } = await import('@framity/shared/studio/textAnimator');
const { figmaLink, planFigma } = await import('@framity/shared/studio/figma');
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
    ['track_video', { what: 'stabilize' }, /open in the editor/], ['remove_object', { mask_id: 'x' }, /own editor/], ['make_captions', {}, /own editor/], ['detect_beats', { comp_id: 'c', cut: true }, /leave comp_id out/],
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
