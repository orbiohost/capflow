// The rest of the editor for an AI assistant: text animators, sliders for expressions, data files and
// charts, lining clips up, colour grading, captions, and the work that reads a clip's frames or sound
// (tracking, stabilizing, cutting out, removing an object, beats), which the editor does (agent/work.js).
import { ANIMATOR_ABOUT, LOOK_ABOUT } from './catalogAbout.js';
import { HttpError, badRequest, notFound } from '../errors.js';
import { openEditors } from '../studioProjects.js';
import { COLOR_SECONDARY, DEFAULT_COLOR, clipEnd, frameSize, uid } from '@framity/shared/studio/model';
import * as ops from '@framity/shared/studio/ops';
import { CONTROL_TYPES, addControl, setDropdownItems } from '@framity/shared/studio/layers';
import { ANIMATOR_PRESETS, LOOK_ORDERS, LOOK_UNITS, LOOP_PRESETS, TEXT_LOOKS, presetAnimators, BASED_ON, EASINGS, MODES, PROPS, SHAPES, compileExpression, makeAnimator, makeSelector } from '@framity/shared/studio/textAnimator';
import { buildBarChart, columnsOf, dataSource } from '@framity/shared/studio/data';
import { parseCube } from '@framity/shared/studio/lut';
import { activeGuide, safeRect } from '@framity/shared/studio/guides';
import { SPOKEN_LANGUAGES } from '@framity/shared';
import { ask } from './editorLink.js';
import { inEditor } from './saasTools.js';
import { isServerWork, serverWork } from './serverWork.js';
import { clonerTool, figmaTool } from './cloneTools.js';
import { COMP_ARG } from './compTools.js';
import { boxAt } from './safeArea.js';
import { BASE, P, color, editableClip, num, obj, oneOf, projectId, round, str } from './helpers.js';

const idsOf = (list) => list.map(([id]) => id);
const N = (description) => ({ type: 'number', ...(description ? { description } : {}) });
const E = (list, description) => ({ type: 'string', enum: list, ...(description ? { description } : {}) });
const visible = (doc, id) => {
  const c = editableClip(doc, id);
  if (c.kind === 'audio') throw badRequest('That clip has no picture');
  return c;
};

// ---- text animators ----------------------------------------------------------------------------

const NUMBERS = { // selector settings: argument -> [field, min, max]
  amount: ['amount', -100, 100], start: ['start', 0, 100], end: ['end', 0, 100], offset: ['offset', -200, 200], smoothness: ['smoothness', 0, 100], ease_high: ['easeHigh', -100, 100], ease_low: ['easeLow', -100, 100],
  seed: ['seed', 0, 99999], min_amount: ['minAmount', -100, 100], max_amount: ['maxAmount', -100, 100], wiggles_per_second: ['wigglesPerSecond', 0, 20], correlation: ['correlation', 0, 100],
};
const SWEEP = { type: 'object', description: 'range: moves one value over time instead of keyframes, in % of the text', properties: { prop: E(['offset', 'start', 'end', 'none']), from: N(), to: N(), delay: N('seconds'), duration: N('seconds'), ease: E(Object.keys(EASINGS)), anchor: E(['in', 'out'], 'in: from the clip\'s start; out: ends at its end'), loop: E(['none', 'loop', 'pingpong']) } };
const ANIMATOR = {
  type: 'object',
  properties: {
    id: { type: 'string', description: 'Change this animator instead of adding one' }, name: { type: 'string' }, enabled: { type: 'boolean' },
    props: { type: 'object', description: `What selected letters get: ${Object.entries(PROPS).map(([k, p]) => (p.color ? `${k} (#hex)` : `${k} (${p.min}..${p.max}${p.suffix || ' px'})`)).join(', ')}. scale and opacity 100 = unchanged` },
    selectors: {
      type: 'array', description: 'Which letters, and how much',
      items: {
        type: 'object',
        properties: {
          type: E(['range', 'wiggly', 'expression']), based_on: E(idsOf(BASED_ON)), mode: E(idsOf(MODES), 'How it joins the selector before it'), shape: E(idsOf(SHAPES)),
          ...Object.fromEntries(Object.keys(NUMBERS).map((k) => [k, { type: 'number' }])), randomize: { type: 'boolean' }, animate: SWEEP,
          expression: { type: 'string', description: 'type expression: a formula giving % (100 = fully), from textIndex (1..), textTotal, wordIndex, lineIndex, time, duration, progress (0..1), with sin cos abs min max pow floor clamp linear(v,a,b,c,d) ease(…) random(seed) noise(x) and ?:' },
        },
        required: ['type'],
      },
    },
  },
};
const SWEEP_NUMBERS = { from: [-200, 200], to: [-200, 200], delay: [0, 600], duration: [0.01, 600] };

function selectorOf(s, i) {
  const out = makeSelector(oneOf(s?.type, ['range', 'wiggly', 'expression'], `selector ${i + 1} type`));
  if (s.based_on !== undefined) out.basedOn = oneOf(s.based_on, idsOf(BASED_ON), 'based_on');
  if (s.mode !== undefined) out.mode = oneOf(s.mode, idsOf(MODES), 'selector mode');
  for (const [k, [field, min, max]] of Object.entries(NUMBERS)) {
    if (s[k] === undefined) continue;
    if (!(field in out)) throw badRequest(`A ${out.type} selector has no ${k}`);
    out[field] = num(s[k], k, { min, max });
  }
  if (out.type === 'range') {
    if (s.shape !== undefined) out.shape = oneOf(s.shape, idsOf(SHAPES), 'shape');
    if (s.randomize !== undefined) out.randomize = !!s.randomize;
    // a range that says where it starts or ends and nothing about time stands still
    if (s.animate === undefined || s.animate === null) out.animate.prop = 'none';
    else {
      const a = s.animate;
      if (a.prop !== undefined) out.animate.prop = oneOf(a.prop, ['offset', 'start', 'end', 'none'], 'animate.prop');
      if (a.ease !== undefined) out.animate.ease = oneOf(a.ease, Object.keys(EASINGS), 'animate.ease');
      if (a.anchor !== undefined) out.animate.anchor = oneOf(a.anchor, ['in', 'out'], 'animate.anchor');
      if (a.loop !== undefined) out.animate.loop = oneOf(a.loop, ['none', 'loop', 'pingpong'], 'animate.loop');
      for (const [k, [min, max]] of Object.entries(SWEEP_NUMBERS)) if (a[k] !== undefined) out.animate[k] = num(a[k], `animate.${k}`, { min, max });
    }
  }
  if (out.type === 'expression' && s.expression !== undefined) {
    out.expression = str(s.expression, 'expression', 2000);
    try {
      compileExpression(out.expression);
    } catch (e) {
      throw badRequest(`Selector ${i + 1}: ${e.message}`);
    }
  }
  return out;
}
function propsOf(given) {
  if (!given || typeof given !== 'object' || Array.isArray(given)) throw badRequest('props must be an object');
  return Object.fromEntries(Object.entries(given).map(([k, v]) => {
    const p = PROPS[oneOf(k, Object.keys(PROPS), 'animator property')];
    return [k, p.color ? color(v, k) : num(v, k, { min: p.min, max: p.max })];
  }));
}
/** For get_project: a text's animators, short. */
export const describeAnimators = (clip) => (clip.kind === 'text' && clip.text?.advanced && clip.text.animators?.length
  ? { text_animators: clip.text.animators.map((a) => ({ id: a.id, name: a.name, props: a.props, ...(a.enabled === false ? { enabled: false } : {}), selectors: a.selectors.map((s) => ({ id: s.id, type: s.type, based_on: s.basedOn })) })) }
  : {});

const animatorTool = {
  name: 'set_text_animator',
  title: 'Animate the letters of a title',
  description: 'Text animators, as in After Effects: letters, words or lines get a position, scale, rotation, opacity, blur, tracking, skew, colour, stroke, line spacing or other letters (charOffset: a decoding effect), as strongly as the selectors pick them, and the selection moves through the text. Start from a preset (list_catalog kind "text_animators") or build your own. A reveal is: props { opacity: 0, y: 60 } with one range selector { type: "range", based_on: "words", shape: "rampUp", end: 40, animate: { prop: "offset", from: -40, to: 100, duration: 1 } }. They work on top of the text\'s in / out / loop animation. rx, ry and z turn and move letters in 3D, in perspective (presets flipChars, tiltWords, flyThrough). For your own timing, set_keyframes on ta.<selector id>.start, end, offset or amount, or on ta.<animator id>.<prop>.',
  scope: 'write',
  inputSchema: obj({
    ...P, ...BASE, clip_id: { type: 'string' }, preset: { type: 'string', description: `A ready-made look: ${[...ANIMATOR_PRESETS, ...LOOP_PRESETS].map((p) => p.id).join(', ')}; or one from the library, "<look>.<in|out>.<chars|words|lines>.<forward|backward|mixed>" (only the look is needed), look: ${TEXT_LOOKS.map(([id]) => id).join(', ')}` }, animators: { type: 'array', items: ANIMATOR },
    keep: { type: 'boolean', description: 'true: add to the animators it has. Default: replace them (an animator with an id is always changed in place)' },
    remove: { type: 'array', items: { type: 'string' }, description: 'Animator ids to take off' }, off: { type: 'boolean', description: 'Take all of them off' },
  }, ['project_id', 'clip_id']),
  apply: (doc, a) => {
    const clip = editableClip(doc, a.clip_id);
    if (clip.kind !== 'text') throw badRequest('Only text clips have text animators');
    const given = a.animators || [];
    if (!Array.isArray(given) || given.length > 20) throw badRequest('animators must be a list of at most 20');
    let list = clip.text.animators || [];
    const find = (id) => list.find((x) => x.id === id) || (() => { throw notFound(`This text has no animator ${String(id).slice(0, 40)}`); })();
    for (const id of a.remove || []) find(id);
    list = list.filter((x) => !(a.remove || []).includes(x.id));
    const fresh = a.preset ? presetAnimators(a.preset) : [];
    if (!fresh) throw badRequest(`No text animation "${a.preset}": list_catalog kind "text_animators" has them`);
    for (const g of given) {
      const selectors = g.selectors === undefined ? null : g.selectors.map(selectorOf);
      if (selectors && (!selectors.length || selectors.length > 10)) throw badRequest('An animator has 1 to 10 selectors');
      if (g.id) {
        const x = find(g.id);
        if (g.props) x.props = propsOf(g.props);
        if (selectors) x.selectors = selectors;
        if (g.name !== undefined) x.name = str(g.name, 'name', 100);
        if (g.enabled !== undefined) x.enabled = !!g.enabled;
        continue;
      }
      if (!g.props || !selectors) throw badRequest('A new animator needs props and selectors');
      fresh.push({ ...makeAnimator(g.name ? str(g.name, 'name', 100) : `Animator ${list.length + fresh.length + 1}`, propsOf(g.props)), selectors, enabled: g.enabled !== false });
    }
    if (a.off) list = [];
    else if (fresh.length) list = a.keep ? [...list, ...fresh] : fresh;
    else if (!given.length && !a.remove) throw badRequest('Give a preset, animators, remove or off');
    clip.text.animators = list;
    clip.text.advanced = list.length > 0;
    return { clip_id: clip.id, start: round(clip.start), ...(list.length ? describeAnimators(clip) : { text_animators: [] }) };
  },
};

// ---- controls ----------------------------------------------------------------------------------

const controlTool = {
  name: 'set_control',
  title: 'Add a control for expressions',
  description: 'A named slider, angle, checkbox, point, colour, dropdown or layer picker on a layer (often a null) that expressions read: thisComp.layer("Controls").effect("Speed")(), or effect("Speed")() on the layer itself. A colour gives [r, g, b, a] (each 0..1) and drives fills; a dropdown gives the number of its item, from 1; a layer control gives the layer: effect("Target")().position. One control can drive many layers, and it can be animated with set_keyframes on ctrl.<control_id>. With control_id: change its name or value, or delete it.',
  scope: 'write',
  inputSchema: obj({ ...P, ...BASE, clip_id: { type: 'string' }, type: E(idsOf(CONTROL_TYPES)), name: { type: 'string' }, value: { description: 'slider: a number; angle: degrees; checkbox: true or false; point: [x, y] in project pixels; color: "#rrggbb"; dropdown: the item (its number from 1, or its name); layer: a clip id', anyOf: [{ type: 'number' }, { type: 'string' }, { type: 'boolean' }, { type: 'array', items: { type: 'number' } }] }, items: { type: 'array', maxItems: 100, items: { type: 'string' }, description: 'dropdown: its items' }, control_id: { type: 'string' }, delete: { type: 'boolean' } }, ['project_id', 'clip_id']),
  apply: (doc, a) => {
    const clip = editableClip(doc, a.clip_id);
    if (clip.kind === 'audio') throw badRequest('Put controls on a layer with a picture, or on a null');
    let c = a.control_id ? clip.controls?.find((x) => x.id === a.control_id) : null;
    if (a.control_id && !c) throw notFound('This clip has no such control');
    if (a.delete) {
      if (!c) throw badRequest('control_id says which control to delete');
      clip.controls = clip.controls.filter((x) => x !== c);
      for (const k of Object.keys(clip.keyframes || {})) if (k === `ctrl.${c.id}` || k.startsWith(`ctrl.${c.id}.`)) delete clip.keyframes[k];
      return { clip_id: clip.id, deleted_control: c.id };
    }
    const name = a.name !== undefined ? str(a.name, 'name', 100).trim() : null;
    if (name === '') throw badRequest('name is empty');
    if (name && clip.controls?.some((x) => x !== c && x.name === name)) throw badRequest(`This clip already has a control named "${name}"`);
    if (!c) {
      addControl(doc, clip.id, oneOf(a.type || 'slider', idsOf(CONTROL_TYPES), 'control type'));
      c = clip.controls.at(-1);
    }
    if (name) c.name = name;
    if (a.items !== undefined) {
      if (c.type !== 'dropdown') throw badRequest('items are for a dropdown');
      if (!Array.isArray(a.items) || !setDropdownItems(doc, clip.id, c.id, a.items.map((x) => str(x, 'item', 100)))) throw badRequest('A dropdown needs at least one item');
    }
    if (a.value !== undefined) {
      if (c.type === 'point') {
        if (!Array.isArray(a.value) || a.value.length !== 2) throw badRequest('A point takes [x, y] in project pixels');
        c.value = a.value.map((v) => num(v, 'value'));
      } else if (c.type === 'color') c.value = color(a.value, 'value');
      else if (c.type === 'dropdown') {
        const i = typeof a.value === 'string' ? c.items.indexOf(a.value) + 1 : num(a.value, 'value');
        if (!Number.isInteger(i) || i < 1 || i > c.items.length) throw badRequest(`The items are: ${c.items.map((x, n) => `${n + 1} ${x}`).join(', ')}`);
        c.value = i;
      } else if (c.type === 'layer') {
        if (a.value === clip.id || !doc.clips.some((x) => x.id === a.value)) throw badRequest('A layer control takes the clip id of another layer of the same composition');
        c.value = a.value;
      } else c.value = c.type === 'checkbox' ? (a.value ? 1 : 0) : num(a.value, 'value');
    }
    return { clip_id: clip.id, control_id: c.id, name: c.name, type: c.type, value: c.value, ...(c.items ? { items: c.items } : {}), read_with: `thisComp.layer(${JSON.stringify(clip.name || clip.kind)}).effect(${JSON.stringify(c.name)})()`, animate_as: c.type === 'layer' ? null : c.type === 'point' ? [`ctrl.${c.id}.x`, `ctrl.${c.id}.y`] : `ctrl.${c.id}` };
  },
};

// ---- data --------------------------------------------------------------------------------------

const MAX_DATA = 1_000_000;
const about = (s) => ({ data_id: s.id, name: s.name, ...(Array.isArray(s.rows) ? { rows: s.rows.length, columns: columnsOf(s.rows).map((c) => ({ name: c.key, numeric: c.numeric })) } : { fields: Object.keys(s.rows).slice(0, 50) }) });
const dataTool = {
  name: 'set_data',
  title: 'Add a data file',
  description: 'A table (CSV text, or JSON rows) in the project that expressions read with data("name")[row]["column"], and that add_data_chart draws. A name the project already has: its rows are replaced and every text and chart that reads it follows. delete: true takes it out. With only project_id and name, tells what is in it.',
  scope: 'write',
  inputSchema: obj({ ...P, ...BASE, name: { type: 'string', description: 'E.g. sales.csv' }, csv: { type: 'string', description: 'With a first row of column names' }, rows: { type: 'array', items: { type: 'object' }, description: '[{ "month": "Jan", "sales": 12 }, …]' }, delete: { type: 'boolean' } }, ['project_id', 'name']),
  apply: (doc, a) => {
    const name = str(a.name, 'name', 120).trim();
    if (!name) throw badRequest('name is empty');
    const list = (doc.dataSources ||= []);
    const at = list.findIndex((s) => s.name === name);
    if (a.delete) {
      if (at < 0) throw notFound(`No data file "${name}"`);
      doc.dataSources = list.filter((_, i) => i !== at);
      return { deleted: name };
    }
    if (a.csv === undefined && a.rows === undefined) {
      if (at < 0) throw notFound(`No data file "${name}". ${list.length ? `There are: ${list.map((s) => s.name).join(', ')}` : 'Give csv or rows'}`);
      return { ...about(list[at]), unchanged: true };
    }
    const text = a.rows !== undefined ? JSON.stringify(a.rows) : typeof a.csv === 'string' ? a.csv : '';
    if (text.length > MAX_DATA) throw badRequest('That is more data than a project should carry (1 MB)');
    const src = dataSource(name, text);
    if (!(Array.isArray(src.rows) ? src.rows.length : Object.keys(src.rows).length)) throw badRequest('There are no rows in it');
    if (Array.isArray(src.rows) && src.rows.some((r) => !r || typeof r !== 'object')) throw badRequest('Each row must be an object: { "column": value }');
    if (at >= 0) src.id = list[at].id;
    list.splice(at < 0 ? list.length : at, 1, src);
    const col = Array.isArray(src.rows) ? columnsOf(src.rows)[0]?.key : null;
    return { ...about(src), read_with: col ? `data(${JSON.stringify(name)})[0][${JSON.stringify(col)}]` : `data(${JSON.stringify(name)})` };
  },
};
const chartTool = {
  name: 'add_data_chart',
  title: 'Draw a chart from data',
  description: 'A bar chart from a data file (set_data): bars that grow in, a label under each and a number that counts up on top. Every bar, label and number is its own layer, linked to the data: change it with set_data and the chart follows. For a line, pie or simple bar chart in one clip use add_motion.',
  scope: 'write',
  inputSchema: obj({ ...P, ...BASE, name: { type: 'string', description: 'The data file' }, label: { type: 'string', description: 'Column with the names. Default: the first without numbers' }, value: { type: 'string', description: 'Column with the numbers. Default: the first one' }, start: N('Timeline seconds, default 0'), duration: N('Default 6') }, ['project_id', 'name']),
  apply: (doc, a) => {
    const src = (doc.dataSources || []).find((s) => s.name === a.name);
    if (!src) throw notFound(`No data file "${String(a.name).slice(0, 60)}". Add it with set_data`);
    if (!Array.isArray(src.rows)) throw badRequest('A chart needs rows');
    if (src.rows.length > 40) throw badRequest(`${src.rows.length} rows are too many bars (40 at most)`);
    const cols = columnsOf(src.rows);
    const column = (v, what, fallback) => {
      const c = v === undefined ? fallback : cols.find((x) => x.key === v);
      if (!c) throw badRequest(`${what}: no such column. There are ${cols.map((x) => `${x.key}${x.numeric ? ' (numbers)' : ''}`).join(', ')}`);
      return c;
    };
    const value = column(a.value, 'value', cols.find((c) => c.numeric));
    if (!value.numeric) throw badRequest(`"${value.key}" is not a column of numbers`);
    const label = column(a.label, 'label', cols.find((c) => !c.numeric) || cols[0]);
    const { width: W, height: H } = frameSize(doc.settings);
    const start = a.start !== undefined ? num(a.start, 'start', { min: 0 }) : 0;
    const duration = a.duration !== undefined ? num(a.duration, 'duration', { min: 1, max: 3600 }) : 6;
    const ids = buildBarChart(doc, { duration }, src, label.key, value.key, W, H, { start, end: start + duration });
    return { new_clip_ids: ids, bars: src.rows.length, start: round(start), note: 'Three clips for each row, in order: bar, label, number. Group them with make_composition to move the chart as one.' };
  },
};

// ---- lining up ---------------------------------------------------------------------------------

const alignTool = {
  name: 'align_clips',
  title: 'Line clips up',
  description: 'Line clips up with the frame, the safe area of the project\'s social guide, or each other, and spread them with equal gaps. Animated clips keep their movement: all of it is shifted. For things that should stay lined up when their words change use set_layout.',
  scope: 'write',
  inputSchema: obj({
    ...P, ...BASE, clip_ids: { type: 'array', items: { type: 'string' }, minItems: 1 },
    horizontal: E(['left', 'center', 'right']), vertical: E(['top', 'middle', 'bottom']),
    to: E(['frame', 'selection', 'safe'], 'Default frame. selection: the clips\' own bounds'),
    margin: N('px at 1080p kept from the edge (frame and safe)'), distribute: E(['horizontal', 'vertical'], 'Equal gaps between three or more clips'),
    gap: N('With distribute: this gap (px at 1080p) instead of using the room they have, centred where they are'),
    time: N('When to look at animated clips. Default: the middle of each clip'),
  }, ['project_id', 'clip_ids']),
  apply: (doc, a) => {
    const { width: W, height: H } = frameSize(doc.settings);
    const clips = [...new Set(a.clip_ids || [])].map((id) => visible(doc, id));
    if (!clips.length) throw badRequest('clip_ids is empty');
    if (!a.horizontal && !a.vertical && !a.distribute) throw badRequest('Give horizontal, vertical or distribute');
    const to = oneOf(a.to || 'frame', ['frame', 'selection', 'safe'], 'to');
    const parents = new Set(clips.map((c) => c.parentId || null));
    if (parents.size > 1) throw badRequest('These clips have different parents. Line up the ones that share a parent');
    if (!parents.has(null) && to !== 'selection' && (a.horizontal || a.vertical)) throw badRequest('Clips in a parent are placed from the parent\'s middle: use to "selection", or line up the parent');
    const items = clips.map((clip) => {
      const lt = a.time !== undefined ? Math.max(0, Math.min(clip.duration, num(a.time, 'time') - clip.start)) : clip.duration / 2;
      const box = boxAt(doc, clip, lt, W, H)?.box;
      if (!box) throw badRequest(`The size of "${clip.name || clip.kind}" is not known here. Place it by its x and y (get_frame shows where it is)`);
      return { clip, box: { ...box } };
    });
    const move = (it, dx, dy) => {
      for (const [k, d, lo, hi] of [['x', dx, 'l', 'r'], ['y', dy, 't', 'b']]) {
        if (!d) continue;
        it.box[lo] += d;
        it.box[hi] += d;
        const keys = it.clip.keyframes?.[k];
        if (keys?.length) for (const f of keys) f.v += d;
        it.clip.transform = { ...it.clip.transform, [k]: (it.clip.transform[k] || 0) + d };
      }
    };
    const m = a.margin !== undefined ? num(a.margin, 'margin', { min: -2000, max: 2000 }) / 1080 : 0;
    let ref = { l: 0, t: 0, r: 1, b: 1 };
    if (to === 'safe') {
      const guide = activeGuide(doc);
      if (!guide) throw badRequest('The project shows no social guide: set_social_guide first');
      ref = { ...safeRect(guide) };
    }
    if (to === 'selection') ref = items.reduce((r, { box }) => ({ l: Math.min(r.l, box.l), t: Math.min(r.t, box.t), r: Math.max(r.r, box.r), b: Math.max(r.b, box.b) }), { l: 9, t: 9, r: -9, b: -9 });
    else ref = { l: ref.l + (m * H) / W, r: ref.r - (m * H) / W, t: ref.t + m, b: ref.b - m };
    if (a.distribute) {
      if (items.length < (a.gap === undefined ? 3 : 2)) throw badRequest('Spreading needs three clips or more (two with a gap)');
      const h = oneOf(a.distribute, ['horizontal', 'vertical'], 'distribute') === 'horizontal';
      const [lo, hi] = h ? ['l', 'r'] : ['t', 'b'];
      const sorted = [...items].sort((p, q) => p.box[lo] - q.box[lo]);
      const from = sorted[0].box[lo], end = Math.max(...items.map((i) => i.box[hi]));
      const filled = sorted.reduce((n, i) => n + i.box[hi] - i.box[lo], 0);
      const gap = a.gap !== undefined ? (num(a.gap, 'gap', { min: -2000, max: 4000 }) / 1080) * (h ? H / W : 1) : (end - from - filled) / (sorted.length - 1);
      let at = a.gap !== undefined ? (from + end) / 2 - (filled + gap * (sorted.length - 1)) / 2 : from;
      for (const it of sorted) {
        const size = it.box[hi] - it.box[lo], d = at - it.box[lo];
        move(it, h ? d : 0, h ? 0 : d);
        at += size + gap;
      }
    }
    const along = (it, mode, [first, mid], lo, hi) => (mode === first ? ref[lo] - it.box[lo] : mode === mid ? (ref[lo] + ref[hi]) / 2 - (it.box[lo] + it.box[hi]) / 2 : ref[hi] - it.box[hi]);
    for (const it of items) {
      move(it, a.horizontal ? along(it, oneOf(a.horizontal, ['left', 'center', 'right'], 'horizontal'), ['left', 'center'], 'l', 'r') : 0, a.vertical ? along(it, oneOf(a.vertical, ['top', 'middle', 'bottom'], 'vertical'), ['top', 'middle'], 't', 'b') : 0);
    }
    return { moved: items.map(({ clip, box }) => ({ id: clip.id, x: round(clip.transform.x), y: round(clip.transform.y), box: { left: round(box.l), top: round(box.t), right: round(box.r), bottom: round(box.b) } })), ...(clips.some((c) => c.kind === 'text') ? { note: 'Text sizes are estimates: check with get_frame.' } : {}) };
  },
};

// ---- colour ------------------------------------------------------------------------------------

const BANDS = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'];
const CURVES = { master: 'm', red: 'r', green: 'g', blue: 'b' };
const HUE_CURVES = { hue_vs_hue: 'hh', hue_vs_saturation: 'hs', luma_vs_saturation: 'ls' };
const MORE = { whites: 'whites', blacks: 'blacks', faded_film: 'fade', vignette_size: 'vignetteMid', vignette_roundness: 'vignetteRound', vignette_softness: 'vignetteFeather' };
const POINTS = { type: 'array', items: { type: 'array', items: { type: 'number' } } };
const SEC = { hue: ['hue', 0, 360], hue_range: ['hueRange', 1, 180], saturation_min: ['satMin', 0, 100], saturation_max: ['satMax', 0, 100], light_min: ['lumMin', 0, 100], light_max: ['lumMax', 0, 100], softness: ['soft', 0, 100], exposure: ['exposure', -100, 100], temperature: ['temperature', -100, 100], tint: ['tint', -100, 100], saturation: ['saturation', -100, 100], hue_shift: ['hueShift', -180, 180] };
const gradeTool = {
  name: 'grade_color',
  title: 'Grade colours',
  description: 'The colour tools beyond update_clip: colour wheels, curves, one colour at a time (hsl), changing only one colour of the picture (secondary, e.g. skin or sky), whites and blacks, film fade, and LUTs. Only what you give changes. On an adjustment layer (add_layer) it grades everything below. Look before and after with get_frame.',
  scope: 'write',
  inputSchema: obj({
    ...P, ...BASE, clip_id: { type: 'string' },
    wheels: { type: 'object', description: 'lift (shadows), gamma (midtones), gain (highlights), each [r, g, b] added, -1..1; small values like 0.05 show', properties: { lift: { type: 'array', items: { type: 'number' } }, gamma: { type: 'array', items: { type: 'number' } }, gain: { type: 'array', items: { type: 'number' } } } },
    curves: { type: 'object', description: 'Points [in, out] 0..1, from dark to light. An S curve for contrast: master [[0,0],[0.25,0.2],[0.75,0.82],[1,1]]', properties: Object.fromEntries(Object.keys(CURVES).map((k) => [k, POINTS])) },
    hue_curves: { type: 'object', description: 'Points [hue or brightness 0..1, 0.5 = unchanged]', properties: Object.fromEntries(Object.keys(HUE_CURVES).map((k) => [k, POINTS])) },
    hsl: { type: 'object', description: 'Per colour: [hue shift, saturation, lightness], each -100..100', properties: Object.fromEntries(BANDS.map((k) => [k, { type: 'array', items: { type: 'number' } }])) },
    secondary: { type: ['object', 'null'], description: 'Picks one colour (hue 0..360 ± hue_range, saturation, light) and changes only that. show: true shows what is picked. null takes it off', properties: { ...Object.fromEntries(Object.entries(SEC).map(([k, [, min, max]]) => [k, { type: 'number', minimum: min, maximum: max }])), show: { type: 'boolean' } } },
    ...Object.fromEntries(Object.keys(MORE).map((k) => [k, { type: 'number', minimum: -100, maximum: 100 }])),
    lut: { type: ['string', 'null'], description: 'A look file already in the project, by name or id. null takes it off' }, cube: { type: 'string', description: 'The text of a .cube file (3D LUT) to add and use' }, lut_name: { type: 'string', description: 'With cube' }, lut_intensity: N('0..1'),
    reset: { type: 'boolean', description: 'First set every colour setting of the clip back' },
  }, ['project_id', 'clip_id']),
  apply: (doc, a) => {
    const clip = visible(doc, a.clip_id);
    if (['null', 'camera', 'light'].includes(clip.kind)) throw badRequest(`A ${clip.kind} has no picture to grade`);
    const c = a.reset ? structuredClone(DEFAULT_COLOR) : { ...structuredClone(DEFAULT_COLOR), ...structuredClone(clip.color || {}) };
    const triple = (v, what, m) => {
      if (!Array.isArray(v) || v.length !== 3) throw badRequest(`${what} takes three numbers`);
      return v.map((x) => num(x, what, { min: -m, max: m }));
    };
    const points = (v, what) => {
      if (!Array.isArray(v) || v.length < 2 || v.length > 32) throw badRequest(`${what} takes 2 to 32 points`);
      const list = v.map((p) => [num(p?.[0], what, { min: 0, max: 1 }), num(p?.[1], what, { min: 0, max: 1 })]).sort((p, q) => p[0] - q[0]);
      if (list.some((p, i) => i && p[0] - list[i - 1][0] < 1e-4)) throw badRequest(`${what}: two points are at the same place`);
      return list;
    };
    for (const [k, v] of Object.entries(a.wheels || {})) c.wheels[oneOf(k, ['lift', 'gamma', 'gain'], 'wheel')] = triple(v, `wheels.${k}`, 1);
    for (const [k, v] of Object.entries(a.curves || {})) c.curves[CURVES[oneOf(k, Object.keys(CURVES), 'curve')]] = points(v, `curves.${k}`);
    for (const [k, v] of Object.entries(a.hue_curves || {})) c.hueCurves[HUE_CURVES[oneOf(k, Object.keys(HUE_CURVES), 'hue curve')]] = points(v, `hue_curves.${k}`);
    for (const [k, v] of Object.entries(a.hsl || {})) c.hsl[BANDS.indexOf(oneOf(k, BANDS, 'colour'))] = triple(v, `hsl.${k}`, 100);
    for (const [k, field] of Object.entries(MORE)) if (a[k] !== undefined) c[field] = num(a[k], k, { min: k === 'faded_film' ? 0 : -100, max: 100 });
    if (a.secondary === null) c.secondary = null;
    else if (a.secondary) {
      c.secondary = { ...COLOR_SECONDARY, ...c.secondary, on: true };
      for (const [k, v] of Object.entries(a.secondary)) {
        if (k === 'show') c.secondary.show = !!v;
        else {
          const [field, min, max] = SEC[oneOf(k, Object.keys(SEC), 'secondary setting')];
          c.secondary[field] = num(v, `secondary.${k}`, { min, max });
        }
      }
    }
    if (a.cube !== undefined) {
      let lut;
      try {
        lut = parseCube(str(a.cube, 'cube', 4_000_000));
      } catch (e) {
        throw badRequest(e.message);
      }
      const made = { id: uid('lut_'), name: a.lut_name ? str(a.lut_name, 'lut_name', 100) : 'LUT', ...lut };
      doc.luts = [...(doc.luts || []), made];
      c.lutId = made.id;
    } else if (a.lut === null) c.lutId = null;
    else if (a.lut !== undefined) {
      const l = (doc.luts || []).find((x) => x.id === a.lut || x.name === a.lut);
      if (!l) throw notFound(`No look file "${String(a.lut).slice(0, 60)}". ${doc.luts?.length ? `There are: ${doc.luts.map((x) => x.name).join(', ')}` : 'Give its text as cube'}`);
      c.lutId = l.id;
    }
    if (a.lut_intensity !== undefined) c.lutIntensity = num(a.lut_intensity, 'lut_intensity', { min: 0, max: 1 });
    clip.color = c;
    return { clip_id: clip.id, start: round(clip.start), ...(c.lutId ? { lut: doc.luts?.find((l) => l.id === c.lutId)?.name } : {}), secondary: !!c.secondary?.on };
  },
};

// ---- work the editor does ----------------------------------------------------------------------

/** Start it in the editor; quick work comes back finished, the rest with an id for check_work. */
async function workOn(user, a, op, payload, checkClip, { ownEditor = false } = {}) {
  const id = projectId(a);
  // new files and the speech engine need the user's own session, which the server's editor never gets
  if (ownEditor && !openEditors(user.id, id)) throw new HttpError(409, `This needs the project open in the user's own editor. Ask them to open /studio/${id} and try again.`);
  const { answer, out } = await inEditor(user, a, 'work', Object.assign(payload, { op }), checkClip); // checkClip may add to it
  return tell(answer, out);
}
function tell(answer, out) {
  const { version: _v, unsaved: _u, ids, select: _s, ...rest } = answer;
  return { ...out, ...rest, ...(ids ? { new_clip_ids: ids } : {}), ...(answer.running ? { note: 'It is still working. Do something else meanwhile (not on this clip), then call check_work with this work_id.' } : {}) };
}
const isVideo = (clip) => {
  if (clip.kind !== 'video') throw badRequest('Only a video clip can be analysed');
};

const TRACKS = {
  point: ['follow one spot; makes a null that moves with it', 1], two_points: ['follow two spots; the null also turns and scales', 2],
  corner_pin: ['follow a flat surface (a screen, a sign) by its corners: top left, top right, bottom right, bottom left; target_clip_id is bent onto it (none: a new solid)', 4],
  mask: ['the mask mask_id (or several, mask_ids) follows the surface under it; surface bending for cloth, skin or paper; others_in_front when the clip\'s other masks mark what passes in front (track those first); put_on lays a layer on the surface', 0], camera: ['solve how the camera moved: adds a camera, so 3D layers stick to the scene, and gives points of the scene to put them at', 0],
  face_mask: ['a mask around the face', 0], face_points: ['nulls on the eyes, nose and mouth', 0], cut_out: ['cuts the subject out of its background on every frame (Roto Brush): points on the subject at time; without: points on parts to leave out. Look at several frames afterwards; call it again at a time where the edge is wrong, with more points or without, and it is corrected from there on', 1, 30],
  stabilize: ['smooths a shaky shot; method: move (default), perspective when the camera also tilts, mesh when near and far things shake differently', 0], rolling_shutter: ['straightens upright things that lean while the camera pans (rolling_rate: % of a frame the sensor takes, default 50; also works with stabilize)', 0],
};
const trackTool = {
  name: 'track_video',
  title: 'Track a video',
  description: `Makes ordinary layers, masks and keyframes. ${Object.entries(TRACKS).map(([k, [text]]) => `${k}: ${text}`).join('; ')}. To attach a title to something: track "point", then set_layer parent: the null. Points are fractions of the video's picture from its top left, at \`time\` (get_frame first; choose a spot with contrast, inside the thing). It tracks from there to the end of the clip. Long clips take minutes: trim or split first. Quicker for a person: update_clip remove_background.`,
  scope: 'write',
  inputSchema: obj({
    ...P, ...BASE, comp_id: COMP_ARG, clip_id: { type: 'string' }, what: E(Object.keys(TRACKS)), points: { type: 'array', items: { type: 'array', items: { type: 'number' } }, description: '[[x, y], …], 0..1' }, without: { type: 'array', items: { type: 'array', items: { type: 'number' } }, description: 'cut_out: points on what to leave out' }, time: N('Timeline seconds. Default: the clip\'s start'),
    target_clip_id: { type: 'string', description: 'corner_pin' }, mask_id: { type: 'string', description: 'mask' }, mask_ids: { type: 'array', items: { type: 'string' } }, surface: E(['flat', 'bending']), others_in_front: { type: 'boolean' }, put_on: { type: 'string', description: 'mask: a clip id, or "solid" for a new solid' }, smoothness: { type: 'number', minimum: 1, maximum: 100, description: 'stabilize, default 50' }, method: E(['move', 'perspective', 'mesh']), rolling_rate: { type: 'number', minimum: 0, maximum: 100 },
  }, ['project_id', 'clip_id', 'what']),
  run: (user, a) => {
    const what = oneOf(a.what, Object.keys(TRACKS), 'what');
    const need = TRACKS[what][1];
    const read = (list, name) => (list || []).slice(0, 30).map((p, i) => [num(p?.[0], `${name} ${i + 1} x`, { min: 0, max: 1 }), num(p?.[1], `${name} ${i + 1} y`, { min: 0, max: 1 })]);
    const points = need ? read(a.points, 'point') : undefined;
    const without = what === 'cut_out' && a.without?.length ? read(a.without, 'without') : undefined;
    const most = TRACKS[what][2] || need;
    if (need && !without && (points.length < need || points.length > most)) throw badRequest(`${what} needs ${need} point${need > 1 ? 's' : ''}`);
    return workOn(user, a, what, { points, without, time: a.time, target: what === 'mask' && a.put_on && a.put_on !== 'solid' ? a.put_on : a.target_clip_id, solid: what === 'mask' && a.put_on === 'solid', mask: a.mask_id, masks: a.mask_ids?.length ? a.mask_ids.slice(0, 12) : undefined, bend: a.surface !== undefined && oneOf(a.surface, ['flat', 'bending'], 'surface') === 'bending', front: !!a.others_in_front, method: a.method !== undefined ? oneOf(a.method, ['move', 'perspective', 'mesh'], 'method') : undefined, rolling: a.rolling_rate !== undefined ? num(a.rolling_rate, 'rolling_rate', { min: 0, max: 100 }) : undefined, smoothness: a.smoothness !== undefined ? num(a.smoothness, 'smoothness', { min: 1, max: 100 }) : undefined }, (clip, doc, view) => {
      isVideo(clip);
      if (without && !points.length && !clip.roto?.mediaId) throw badRequest('Give points on the subject first; without only corrects a cut-out that is there');
      if (a.time !== undefined && (num(a.time, 'time') < clip.start - 1e-6 || a.time >= clipEnd(clip))) throw badRequest(`time is outside the clip, which runs from ${round(clip.start)} to ${round(clipEnd(clip))} s`);
      if (what === 'mask' && !(a.mask_ids?.length ? a.mask_ids : [a.mask_id]).every((id) => clip.masks?.some((m) => m.id === id))) throw badRequest('mask_id must be a mask of this clip (set_mask makes one)');
      const on = what === 'corner_pin' ? a.target_clip_id : what === 'mask' && a.put_on !== 'solid' ? a.put_on : null;
      if (on) {
        const t = visible(view, on);
        if (t.id === clip.id) throw badRequest('The target must be another clip');
      }
    });
  },
};
const removeTool = {
  name: 'remove_object',
  title: 'Remove an object from a video',
  description: 'Content-aware fill: what a mask covers disappears from a video clip, filled in from other moments of the shot (object) or from around it (edge, for still shots). First set_mask around the object and, when it moves, track_video what "mask". The result is a new clip above the video; the video stays as it is. A few seconds of video take a minute or more, so give from and to.',
  scope: 'write',
  inputSchema: obj({ ...P, ...BASE, comp_id: COMP_ARG, clip_id: { type: 'string' }, mask_id: { type: 'string' }, method: E(['object', 'edge']), from: N('Timeline seconds, default: all of the clip'), to: N() }, ['project_id', 'clip_id', 'mask_id']),
  run: (user, a) => {
    const local = { mask: a.mask_id, method: a.method ? oneOf(a.method, ['object', 'edge'], 'method') : 'object' };
    return workOn(user, a, 'fill', local, (clip) => {
      isVideo(clip);
      if (!clip.masks?.some((m) => m.id === a.mask_id)) throw badRequest('mask_id must be a mask of this clip (set_mask makes one)');
      local.from = a.from !== undefined ? Math.max(0, num(a.from, 'from') - clip.start) : 0;
      local.to = a.to !== undefined ? Math.min(clip.duration, num(a.to, 'to') - clip.start) : clip.duration;
      if (local.to - local.from < 0.05) throw badRequest('from and to must be inside the clip');
    }, { ownEditor: true });
  },
};
const AI_VIDEO = {
  depth: 'works out how far everything in the shot is (a hidden grey layer: white is near), then adds effect to the clip: depthBlur (camera focus; focus 0 far..100 near), depthFog (mist in the distance), depthLight (a lamp in the scene). none: only the map, for the mapLayer of any effect. A clip that has its map gets another effect at once',
  upscale: 'makes the video 2 or 4 times as big with sharp detail (up to 4K); the clip then plays the new video',
};
const aiVideoTool = {
  name: 'ai_video',
  title: 'Depth or upscale (AI)',
  description: `Runs an AI model over a video clip on the user's own device and keeps the result in the project. ${Object.entries(AI_VIDEO).map(([k, text]) => `${k}: ${text}`).join('; ')}. The first time downloads the model (depth 50 MB, upscale 5 MB). Upscaling takes about half a second a frame or more: trim the clip first. Set the effects with update_layer_effect.`,
  scope: 'write',
  inputSchema: obj({ ...P, ...BASE, comp_id: COMP_ARG, clip_id: { type: 'string' }, what: E(Object.keys(AI_VIDEO)), effect: E(['depthBlur', 'depthFog', 'depthLight', 'none'], 'depth, default depthBlur'), times: { type: 'integer', enum: [2, 4], description: 'upscale, default 2' } }, ['project_id', 'clip_id', 'what']),
  run: (user, a) => {
    const what = oneOf(a.what, Object.keys(AI_VIDEO), 'what');
    const effect = a.effect === undefined ? 'depthBlur' : oneOf(a.effect, ['depthBlur', 'depthFog', 'depthLight', 'none'], 'effect');
    if (a.times !== undefined && ![2, 4].includes(a.times)) throw badRequest('times is 2 or 4');
    return workOn(user, a, what, what === 'depth' ? { effect: effect === 'none' ? null : effect } : { times: a.times || 2 }, (clip, doc) => {
      isVideo(clip);
      const m = doc.media.find((x) => x.id === clip.mediaId);
      if (what === 'upscale' && m && 3840 / Math.max(m.width || 1, m.height || 1) < 1.2) throw badRequest('This video is 4K already');
    }, { ownEditor: true });
  },
};
const LANGS = SPOKEN_LANGUAGES.map((l) => l.code);
const captionsTool = {
  name: 'make_captions',
  title: 'Make captions from speech',
  description: 'Listens to a video or audio file of the project and makes its captions with the timing of each word. It uses the user\'s credits (10 for each minute of sound), so do it only when they want captions or a transcript. Then: get_transcript to edit by the words, update_captions for their look (template) and their words. Made before: they are replaced, with the user\'s corrections, so ask first.',
  scope: 'write',
  inputSchema: obj({ ...P, ...BASE, media_id: { type: 'string', description: 'The file (get_project media). Or give clip_id' }, clip_id: { type: 'string' }, language: { type: 'string', description: `Spoken language, default auto: ${LANGS.join(', ')}` }, writing: E(['native', 'roman', 'english'], 'native: in its own script; roman: Hinglish, in Latin letters; english: translated to English'), replace: { type: 'boolean', description: 'true: the file has captions already and they may be replaced' } }, ['project_id']),
  run: (user, a) => {
    const sent = { lang: a.language ? oneOf(a.language, LANGS, 'language') : 'auto', writing: a.writing ? oneOf(a.writing, ['native', 'roman', 'english'], 'writing') : 'native' };
    return workOn(user, a, 'captions', sent, (clip, doc) => {
      const id = a.media_id ?? clip?.mediaId;
      const media = doc.media.find((m) => m.id === id);
      if (!media) throw badRequest('Give the media_id of a video or audio file, or a clip_id that plays one');
      if (!['video', 'audio'].includes(media.type) || media.hasAudio === false) throw badRequest(`"${media.name}" has no sound`);
      const cap = doc.captions;
      const has = [cap, ...(cap?.others || [])].some((t) => t?.mediaId === id && t.segments?.length);
      if (has && !a.replace) throw badRequest('This file has captions already. Read them with get_captions; replace: true makes them again (the user\'s corrections are lost)');
      sent.media = id;
    }, { ownEditor: true });
  },
};
const beatsTool = {
  name: 'detect_beats',
  title: 'Find the beats',
  description: 'The beats and hits in the sound of a clip, in timeline seconds, to put cuts, titles and moves on. markers: true also marks them on the timeline, cut: true cuts the main track on each. For things that follow the loudness use audio_to_keyframes.',
  scope: 'write',
  inputSchema: obj({ ...P, ...BASE, comp_id: COMP_ARG, clip_id: { type: 'string' }, sensitivity: { type: 'number', minimum: 1, maximum: 4, description: 'Default 1.4; higher finds only the strong ones' }, markers: { type: 'boolean' }, cut: { type: 'boolean' } }, ['project_id', 'clip_id']),
  run: (user, a) => {
    if (a.comp_id && (a.markers || a.cut)) throw badRequest('markers and cut work on the project\'s timeline: leave comp_id out');
    return workOn(user, a, 'beats', { markers: !!a.markers, cut: !!a.cut, sensitivity: a.sensitivity !== undefined ? num(a.sensitivity, 'sensitivity', { min: 1, max: 4 }) : undefined }, (clip) => {
      if (!['video', 'audio'].includes(clip.kind)) throw badRequest('That clip has no sound');
    });
  },
};
const checkTool = {
  name: 'check_work',
  title: 'See how far it is',
  description: 'The result of work that takes longer than one call (track_video, remove_object, make_captions, detect_beats, import_figma), by the work_id it returned. It waits up to 40 seconds for it; still running: call it again.',
  scope: 'write',
  inputSchema: obj({ ...P, work_id: { type: 'string' } }, ['project_id', 'work_id']),
  annotations: { readOnlyHint: true },
  run: async (user, a) => {
    const id = projectId(a);
    const work = str(a.work_id, 'work_id', 80);
    if (isServerWork(work)) return tell(await serverWork(user.id, id, work), { project_id: id });
    const answer = await ask(user.id, id, 'workStatus', { work_id: work }, 55_000);
    return tell(answer, { project_id: id, version: Number(answer.version) || undefined, live: openEditors(user.id, id) > 0, ...(answer.unsaved ? { unsaved: true } : {}) });
  },
};

// ---- taking away -------------------------------------------------------------------------------

const deleteTracks = {
  name: 'delete_tracks',
  title: 'Delete tracks',
  description: 'Take tracks off the timeline, or with empty: true every track without clips. A track with clips on it is refused unless with_clips is true (the clips go too). The main track stays.',
  scope: 'write',
  annotations: { destructiveHint: true },
  inputSchema: obj({ ...P, ...BASE, track_ids: { type: 'array', items: { type: 'string' } }, empty: { type: 'boolean' }, with_clips: { type: 'boolean' } }, ['project_id']),
  apply: (doc, a) => {
    const used = (t) => doc.clips.some((c) => c.trackId === t.id);
    const list = a.empty ? doc.tracks.filter((t) => !t.main && !t.locked && !used(t)) : (a.track_ids || []).map((id) => doc.tracks.find((t) => t.id === id) || (() => { throw notFound(`No track ${String(id).slice(0, 40)}`); })());
    if (!list.length) {
      if (a.empty) return { deleted: [], unchanged: true };
      throw badRequest('Give track_ids or empty');
    }
    for (const t of list) {
      if (t.main) throw badRequest('The main track can\'t be deleted');
      if (t.locked || doc.clips.some((c) => c.trackId === t.id && c.locked)) throw badRequest(`"${t.name}" is locked`);
      if (used(t) && !a.with_clips) throw badRequest(`"${t.name}" has clips on it. with_clips: true deletes them too`);
    }
    for (const t of list) ops.removeTrack(doc, t.id);
    return { deleted: list.map((t) => t.id) };
  },
};
const deleteMarkers = {
  name: 'delete_markers',
  title: 'Delete markers',
  description: 'Take markers off the timeline, or off one layer with clip_id: by id, all with a label (e.g. "Beat"), or all: true.',
  scope: 'write',
  annotations: { destructiveHint: true },
  inputSchema: obj({ ...P, ...BASE, marker_ids: { type: 'array', items: { type: 'string' } }, label: { type: 'string' }, all: { type: 'boolean' }, clip_id: { type: 'string' } }, ['project_id']),
  apply: (doc, a) => {
    if (!a.all && a.label === undefined && !a.marker_ids?.length) throw badRequest('Give marker_ids, a label or all');
    const on = a.clip_id !== undefined ? editableClip(doc, a.clip_id) : doc;
    const before = on.markers || [];
    const kept = before.filter((m) => !(a.all || (a.label !== undefined && m.label === a.label) || a.marker_ids?.includes(m.id)));
    if (kept.length === before.length) throw notFound('No such markers');
    if (on === doc || kept.length) on.markers = kept;
    else delete on.markers;
    return { deleted: before.length - kept.length, left: kept.length };
  },
};

export const STUDIO_TOOLS = [animatorTool, controlTool, dataTool, chartTool, alignTool, gradeTool, trackTool, removeTool, aiVideoTool, captionsTool, beatsTool, clonerTool, figmaTool(workOn), checkTool, deleteTracks, deleteMarkers];
/** list_catalog kind "text_animators". */
export const animatorCatalog = () => ({ text_animators: [...ANIMATOR_PRESETS, ...LOOP_PRESETS].map((p) => ({ id: p.id, name: p.name, about: ANIMATOR_ABOUT[p.id] })), library: { looks: TEXT_LOOKS.map(([id, name]) => ({ id, name, about: LOOK_ABOUT[id] })), way: ['in', 'out'], by: LOOK_UNITS.map(([u]) => u), order: LOOK_ORDERS.map(([o]) => o), example: 'blurRise.in.words.forward' }, use: 'set_text_animator preset' });
