// Replacing media and a composition's hooks, for an AI assistant: the same rules as the editor
// (@framity/shared/studio/hooks, ops.replaceSource), so what it builds the user can change in
// Customize / Effect Controls, and the other way round.
//
// A composition (pre-comp) exposes hooks; every clip that uses it keeps its own values for them:
//   media    a video or image layer inside (at any depth), replaced on each use without opening it
//   control  a slider, angle, checkbox, colour, point, dropdown or text of its own, which
//            expressions inside read with hook("Name")
//   pass     a hook of a composition inside this one, shown here too
// Hooks made in the editor's Essential Graphics (text, colour, visible, a number) are set the same way.
import { PROFILES, canSetAlpha, canSetProfile, isSequence, setFootage } from '@framity/shared/studio/footage';
import { badRequest, notFound } from '../errors.js';
import { frameSize } from '@framity/shared/studio/model';
import { compFrame, compHolds, compOf, eachUse, linkComps } from '@framity/shared/studio/comps';
import { loadProject } from '../studioProjects.js';
import {
  CONTROL_KINDS, HOOK_MEDIA, MEDIA_FITS, MEDIA_TIMINGS, addPass, compHookValue, createHook, hookFor, hookTargets, innerControls, makeControl,
  mediaHooksOf, mediaHookValue, removeHook, resolveEssential, targetLabel,
} from '@framity/shared/studio/hooks';
import * as ops from '@framity/shared/studio/ops';
import { anyOf } from './schema.js';
import { BASE, P, clipOf, color, editableClip, num, obj, oneOf, projectId, round, str } from './helpers.js';

const FIT_IDS = MEDIA_FITS.map(([id]) => id);
const TIMING_IDS = MEDIA_TIMINGS.map(([id]) => id);
const KIND_IDS = CONTROL_KINDS.map(([id]) => id);
const FIT_HELP = MEDIA_FITS.map(([id, , about]) => `${id}: ${about.toLowerCase()}`).join('; ');
const TIMING_HELP = MEDIA_TIMINGS.map(([id, , about]) => `${id}: ${about.toLowerCase()}`).join('; ');

const compEntry = (doc, id) => {
  const e = typeof id === 'string' ? compOf(doc, id) : null;
  if (!e) throw notFound(id === undefined ? 'Give composition_id (get_project lists them), or clip_id of a composition clip' : `No composition "${String(id).slice(0, 40)}" (composition_id). get_project lists them under compositions`);
  return e;
};
const mediaOf = (doc, id) => {
  const m = doc.media.find((x) => x.id === id);
  if (!m) throw notFound(`No media ${String(id).slice(0, 40)}. get_project lists the media ids`);
  return m;
};

/** A hook of `nested` by id or (case-insensitive) name. */
function hookOf(nested, ref, what = 'hook') {
  const list = nested?.essentials || [];
  const want = String(ref ?? '').trim().toLowerCase();
  const e = list.find((x) => x.id === ref) || list.find((x) => (x.label || '').toLowerCase() === want);
  if (!e) throw notFound(`No ${what} "${String(ref).slice(0, 60)}". ${list.length ? `It has: ${list.map((x) => `"${x.label}"`).join(', ')}` : 'It has no hooks yet: add one with add_hook'}`);
  return e;
}

/** What a hook is, for the assistant. */
function describeHook(nested, e, W, H) {
  const r = resolveEssential(nested, e);
  const leaf = r?.entry;
  const out = { hook_id: e.id, name: e.label, type: leaf?.type || 'broken' };
  if (!r) return { ...out, note: 'Its layer was deleted: remove it with remove_hook' };
  if (r.path.length) out.inside = r.path.join(' › ');
  if (leaf.type === 'media') Object.assign(out, { layer_id: r.layer.id, layer: r.layer.name || r.layer.kind, kind: r.layer.kind, fit: leaf.fit || 'keep', timing: leaf.timing || 'trim', takes: [...HOOK_MEDIA, 'composition'] });
  else if (leaf.type === 'control') {
    const c = leaf.control || {};
    out.kind = c.kind;
    out.default = c.default;
    if (c.kind === 'slider') Object.assign(out, { min: c.min ?? 0, max: c.max ?? 100, step: c.step ?? 1 });
    if (c.kind === 'dropdown') out.options = c.options || [];
    if (c.kind === 'point') out.units = `pixels on the ${W}×${H} canvas`;
    out.expression = `hook("${e.label}")`;
  } else {
    if (r.layer) out.layer_id = r.layer.id;
    if (leaf.key) out.property = leaf.key;
  }
  return out;
}

/**
 * A pre-comp to fill a media hook of composition `ownId` with: refused when it is that composition
 * or holds it somewhere inside (it would play itself).
 */
function fillComp(doc, id, ownId) {
  const e = compEntry(doc, id);
  if (ownId && compHolds(doc, e.id, ownId)) throw badRequest(`“${e.name}” is, or has inside it, the composition this hook belongs to: it would play inside itself`);
  return e;
}

/** A value for hook `e` of `nested` (library id `ownId`), checked against what it takes. */
function hookValue(doc, nested, e, a, prev, ownId = null) {
  const leaf = resolveEssential(nested, e)?.entry;
  if (!leaf) throw badRequest(`“${e.label}” is broken (its layer was deleted): remove it with remove_hook`);
  const v = a.value;
  switch (leaf.type) {
    case 'media': {
      const opts = {
        fit: a.fit !== undefined ? oneOf(a.fit, FIT_IDS, 'fit') : undefined,
        timing: a.timing !== undefined ? oneOf(a.timing, TIMING_IDS, 'timing') : undefined,
      };
      if (a.composition_id !== undefined) {
        if (a.media_id !== undefined) throw badRequest('Give media_id or composition_id, not both');
        return compHookValue(fillComp(doc, a.composition_id, ownId).id, prev, opts);
      }
      const id = a.media_id ?? (typeof v === 'string' ? v : v?.media_id);
      if (!id) throw badRequest(`“${e.label}” is a media hook: give media_id (a video, image or GIF) or composition_id (a composition)`);
      const m = mediaOf(doc, id);
      if (!HOOK_MEDIA.includes(m.type)) throw badRequest(`A media hook takes a video, image, GIF or a composition (composition_id); “${m.name}” is ${m.type}`);
      return mediaHookValue(m, prev, opts);
    }
    case 'text': return str(v, 'value', 5000);
    case 'color': return color(v, 'value');
    case 'toggle': return !!v;
    case 'number': return num(v, 'value');
    case 'control': {
      const c = leaf.control || {};
      switch (c.kind) {
        case 'slider': return num(v, 'value', { min: c.min ?? -Infinity, max: c.max ?? Infinity });
        case 'angle': return num(v, 'value');
        case 'checkbox': return !!v;
        case 'color': return color(v, 'value');
        case 'point': {
          if (!Array.isArray(v) || v.length !== 2) throw badRequest('A point control takes [x, y] in canvas pixels');
          return [num(v[0], 'value[0]'), num(v[1], 'value[1]')];
        }
        case 'dropdown': {
          const n = c.options?.length || 1;
          const i = typeof v === 'string' && !/^\d+$/.test(v) ? (c.options || []).findIndex((o) => o.toLowerCase() === v.toLowerCase()) + 1 : Math.round(num(v, 'value'));
          if (!(i >= 1 && i <= n)) throw badRequest(`“${e.label}” takes one of: ${(c.options || []).map((o, k) => `${k + 1} (${o})`).join(', ')}`);
          return i;
        }
        case 'text': return str(v, 'value', 5000);
        default: throw badRequest(`“${e.label}” is a control of an unknown kind`);
      }
    }
    default: throw badRequest(`“${e.label}” can't be set here`);
  }
}

/** Every use of a composition, with its values by hook name. */
function usesOf(doc, compId, nested) {
  const out = [];
  eachUse(doc, (c) => {
    if (c.compId !== compId || out.length >= 50) return;
    const values = {};
    for (const e of nested.essentials || []) if (c.essentialValues && e.id in c.essentialValues) values[e.label] = c.essentialValues[e.id];
    out.push({ clip_id: c.id, name: c.name, ...(Object.keys(values).length ? { values } : {}) });
  });
  return out;
}

/** get_hooks: what a composition exposes, what it could expose, and each use's values. */
export function describeHooks(doc, a) {
  let e, use = null;
  if (a.clip_id) {
    use = clipOf(doc, a.clip_id);
    if (use.kind !== 'compound' || !use.compId) throw badRequest('That clip is not a composition: give the clip id of a composition on the timeline, or composition_id');
    e = compEntry(doc, use.compId);
  } else e = compEntry(doc, a.composition_id);
  const { width: W, height: H } = frameSize(doc.settings);
  const nested = e.nested;
  const f = compFrame(nested);
  return {
    comp_id: e.id,
    name: e.name,
    size: f ? { width: Math.round(f.w * W), height: Math.round(f.h * H), x: Math.round(f.x * W), y: Math.round(f.y * H) } : { width: W, height: H, whole_canvas: true },
    hooks: (nested.essentials || []).map((x) => describeHook(nested, x, W, H)),
    can_hook_media: hookTargets(nested).slice(0, 80).map((t) => ({ layer_id: t.layer.id, label: targetLabel(t), kind: t.layer.kind, ...(hookFor(nested, t.trail, t.layer.id) ? { hooked: hookFor(nested, t.trail, t.layer.id) } : {}) })),
    can_pass_up: innerControls(nested).slice(0, 80).map((x) => ({ layer_id: x.comp.id, hook_id: x.entry.id, label: x.label })),
    ...(use ? { values: Object.fromEntries((nested.essentials || []).filter((x) => use.essentialValues && x.id in use.essentialValues).map((x) => [x.label, use.essentialValues[x.id]])) } : { uses: usesOf(doc, e.id, nested) }),
  };
}

const HOOK_NAME = { type: 'string', description: 'The hook: its name or hook_id (get_hooks)' };
/** What a hook value can be: a number, true / false, text (#rrggbb, a dropdown choice) or a point. */
const VALUE_TYPES = [{ type: 'number' }, { type: 'boolean' }, { type: 'string' }, { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }];

export const HOOK_TOOLS = [
  {
    name: 'interpret_footage',
    title: 'Interpret footage',
    description: 'How a media item is read, everywhere it is used. Image sequences: fps and loop (times it plays). Pictures and sequences: alpha (straight: as saved; ignore: no transparency; matte: the edges are already mixed with matte_color, take it out again). A video\'s frame rate is changed by the user in the editor (Media, right-click, Interpret footage).',
    scope: 'write',
    inputSchema: obj({
      ...P, ...BASE, media_id: { type: 'string' }, fps: { type: 'number', minimum: 1, maximum: 120 }, loop: { type: 'integer', minimum: 1, maximum: 1000 },
      alpha: { type: 'string', enum: ['straight', 'ignore', 'matte'] }, matte_color: { type: 'string', description: '#rrggbb, default #000000' },
      profile: { type: 'string', enum: ['none', ...PROFILES.map(([id]) => id)], description: `Video and pictures shot in log or HDR, shown as ordinary colour: ${PROFILES.map(([id, name]) => `${id} ${name}`).join('; ')}` },
    }, ['project_id', 'media_id']),
    apply: (doc, a) => {
      const media = mediaOf(doc, a.media_id);
      if ((a.fps !== undefined || a.loop !== undefined) && !isSequence(media)) throw badRequest('fps and loop are for image sequences. A video\'s frame rate is changed in the editor: Media, right-click, Interpret footage');
      if (a.alpha !== undefined && !canSetAlpha(media)) throw badRequest('alpha is for pictures and image sequences');
      if (a.profile !== undefined && !canSetProfile(media)) throw badRequest('profile is for videos and pictures');
      setFootage(media, { profile: a.profile, fps: a.fps, loop: a.loop, alpha: a.alpha === 'matte' ? { matte: a.matte_color } : a.alpha });
      return { media_id: media.id, ...(media.profile ? { profile: media.profile } : {}), ...(media.seq ? { fps: media.seq.fps, loop: media.seq.loop || 1, duration: media.duration } : {}), alpha: !media.alphaMode ? 'straight' : media.alphaMode === 'ignore' ? 'ignore' : `matte ${media.alphaMode.matte}` };
    },
  },
  {
    name: 'replace_media',
    title: 'Replace a clip\'s media',
    description: `Swap the video, picture or sound a clip plays for another of the project's media, keeping its effects, keyframes, position, timing and name (After Effects' Alt+drag). A shorter video shortens the clip. A placeholder is filled the same way. On a composition clip with media hooks, the media goes into a hook instead (give hook when it has several), only for that use; a hook also takes a composition (composition_id instead of media_id), and fit and timing apply (${FIT_HELP}. Timing: ${TIMING_HELP}).`,
    scope: 'write',
    inputSchema: obj({
      ...P, ...BASE, clip_id: { type: 'string' }, media_id: { type: 'string' },
      composition_id: { type: 'string', description: 'Composition clips: fill the media hook with this composition instead of media_id' },
      hook: { type: 'string', description: 'Composition clips with several media hooks: which one (name or hook_id)' },
      fit: { type: 'string', enum: FIT_IDS }, timing: { type: 'string', enum: TIMING_IDS },
    }, ['project_id', 'clip_id']),
    apply: (doc, a) => {
      const clip = editableClip(doc, a.clip_id);
      if ((a.media_id === undefined) === (a.composition_id === undefined)) throw badRequest('Give media_id, or composition_id for a media hook of a composition clip');
      if (a.composition_id !== undefined && clip.kind !== 'compound') throw badRequest('composition_id fills a media hook: give the clip id of a composition clip that has one');
      const media = a.media_id !== undefined ? mediaOf(doc, a.media_id) : null;
      if (clip.kind === 'compound') {
        const hooks = mediaHooksOf(clip);
        if (!hooks.length) throw badRequest('This composition has no media hooks. Add one with add_hook (type "media"), or replace the layer inside with comp_id');
        if (hooks.length > 1 && a.hook === undefined) throw badRequest(`It has ${hooks.length} media hooks: give hook, one of ${hooks.map((e) => `"${e.label}"`).join(', ')}`);
        const e = a.hook === undefined ? hooks[0] : hookOf(clip.nested, a.hook);
        const prev = clip.essentialValues?.[e.id];
        const v = hookValue(doc, clip.nested, e, a, prev, clip.compId);
        clip.essentialValues = { ...(clip.essentialValues || {}), [e.id]: v };
        return { clip_id: clip.id, hook: e.label, hook_id: e.id, ...(v.compId ? { composition_id: v.compId } : { media_id: v.mediaId }) };
      }
      if (!ops.canReplaceWith(clip, media)) throw badRequest(clip.kind === 'audio' ? 'A sound clip takes audio or video' : `“${media.name}” (${media.type}) can't replace a clip of kind ${clip.kind}`);
      const was = clip.duration;
      const old = doc.media.find((m) => m.id === clip.mediaId) || null;
      ops.replaceSource(doc, clip.id, media, old);
      return { clip_id: clip.id, kind: clip.kind, media_id: media.id, start: round(clip.start), duration: round(clip.duration), ...(clip.duration + 1e-3 < was ? { note: `Shortened to the new media's ${round(clip.duration)} s` } : {}) };
    },
  },
  {
    name: 'get_hooks',
    title: 'Read a composition\'s hooks',
    description: 'What a composition exposes to the clips that use it (hooks: media to replace, custom controls, passed-up hooks, Essential Graphics), the layers inside that could get a media hook, the hooks of compositions inside that could be passed up, its size, and the values each use has. Give composition_id, or clip_id of one use to see that use\'s values.',
    scope: 'read',
    inputSchema: obj({ ...P, composition_id: { type: 'string' }, clip_id: { type: 'string', description: 'A composition clip on the project timeline' } }, ['project_id']),
    annotations: { readOnlyHint: true },
    run: async (user, a) => {
      const { project, doc } = await loadProject(user.id, projectId(a));
      linkComps(doc);
      return { ...describeHooks(doc, a), version: project.version };
    },
  },
  {
    name: 'add_hook',
    title: 'Add a hook to a composition',
    description: `Expose something of a composition to every clip that uses it, so each use can change it without opening the composition. type media: a video, image, solid (a stand-in box: what fills it covers the box) or composition layer inside, at any depth (layer_id from get_hooks can_hook_media); every composition on the way passes it up. Each use then fills it with media or another composition. type control: a custom ${KIND_IDS.join(' / ')} control; expressions inside the composition read this use's value with hook("Name") (set_expression with comp_id). type pass: a hook of a composition inside this one (layer_id and hook_id from can_pass_up). Then set it per use with set_hook, or replace_media.`,
    scope: 'write',
    inputSchema: obj({
      ...P, ...BASE, composition_id: { type: 'string' }, type: { type: 'string', enum: ['media', 'control', 'pass'] },
      name: { type: 'string', description: 'Shown to the user; hook("Name") uses it. Default: the layer name, or the kind' },
      layer_id: { type: 'string', description: 'media: the layer to replace; pass: the composition layer inside' },
      hook_id: { type: 'string', description: 'pass: the hook of the inner composition' },
      fit: { type: 'string', enum: FIT_IDS, description: `media: the default for every use. ${FIT_HELP}` },
      timing: { type: 'string', enum: TIMING_IDS, description: `media: the default. ${TIMING_HELP}` },
      kind: { type: 'string', enum: KIND_IDS, description: CONTROL_KINDS.map(([id, , about]) => `${id}: ${about.toLowerCase()}`).join('; ') },
      default: anyOf('control: the value a use has until set (slider / angle a number, checkbox true or false, color #rrggbb, point [x, y] pixels, dropdown 1.., text a string)', ...VALUE_TYPES),
      min: { type: 'number' }, max: { type: 'number' }, step: { type: 'number', description: 'slider range' },
      options: { type: 'array', items: { type: 'string' }, description: 'dropdown choices' },
    }, ['project_id', 'composition_id', 'type']),
    apply: (doc, a) => {
      const e = compEntry(doc, a.composition_id);
      const nested = e.nested;
      const name = a.name !== undefined ? str(a.name, 'name', 120).trim() : '';
      const taken = (n) => (nested.essentials || []).some((x) => (x.label || '').toLowerCase() === n.toLowerCase());
      const { width: W, height: H } = frameSize(doc.settings);
      let id;
      if (a.type === 'media') {
        const t = hookTargets(nested).find((x) => x.layer.id === a.layer_id);
        if (!t) throw notFound(`No video, image, solid or composition layer "${String(a.layer_id).slice(0, 40)}" inside it. get_hooks lists them under can_hook_media`);
        const label = name || t.layer.name || 'Media';
        id = createHook(nested, t.trail, t.layer.id, { label, fit: a.fit !== undefined ? oneOf(a.fit, FIT_IDS, 'fit') : undefined, timing: a.timing !== undefined ? oneOf(a.timing, TIMING_IDS, 'timing') : undefined });
        if (!id) throw badRequest('That layer can\'t be hooked');
      } else if (a.type === 'control') {
        const kind = oneOf(a.kind, KIND_IDS, 'kind');
        const label = name || CONTROL_KINDS.find(([k]) => k === kind)[1];
        if (taken(label)) throw badRequest(`It already has a hook named “${label}”: hook("Name") needs names to differ`);
        const entry = makeControl(kind, label);
        const c = entry.control;
        if (kind === 'slider') {
          if (a.min !== undefined) c.min = num(a.min, 'min');
          if (a.max !== undefined) c.max = num(a.max, 'max');
          if (!(c.max > c.min)) throw badRequest('max must be more than min');
          if (a.step !== undefined) c.step = num(a.step, 'step', { min: 1e-6 });
        }
        if (kind === 'dropdown' && a.options !== undefined) {
          if (!Array.isArray(a.options) || !a.options.length || a.options.length > 50) throw badRequest('options: 1 to 50 choices');
          c.options = a.options.map((o, i) => str(o, `options[${i}]`, 80).trim()).filter(Boolean);
        }
        if (kind === 'point' && a.default === undefined) c.default = [Math.round(W / 2), Math.round(H / 2)];
        (nested.essentials ||= []).push(entry);
        if (a.default !== undefined) c.default = hookValue(doc, nested, entry, { value: a.default }, null, e.id);
        id = entry.id;
      } else {
        const inner = nested.clips.find((c) => c.id === a.layer_id && c.kind === 'compound' && c.nested);
        if (!inner) throw notFound('layer_id must be a composition layer inside it. get_hooks lists them under can_pass_up');
        const ie = hookOf(inner.nested, a.hook_id, 'hook of the inner composition');
        id = addPass(nested, inner, ie.id, name || ie.label);
      }
      const made = nested.essentials.find((x) => x.id === id);
      return { comp_id: e.id, ...describeHook(nested, made, W, H) };
    },
  },
  {
    name: 'set_hook',
    title: 'Set a hook on one use',
    description: 'Give one clip that uses a composition its own value for a hook (get_hooks lists them): media_id or composition_id for a media hook (with fit / timing), or value: a number, true / false, #rrggbb, [x, y] pixels, a dropdown choice (1.. or its text) or text. value null puts it back to the composition\'s own.',
    scope: 'write',
    inputSchema: obj({
      ...P, ...BASE, clip_id: { type: 'string', description: 'The composition clip (one use)' }, hook: HOOK_NAME,
      value: anyOf('The value, or null to reset', ...VALUE_TYPES, { type: 'null' }), media_id: { type: 'string' }, composition_id: { type: 'string', description: 'A media hook: fill it with this composition' },
      fit: { type: 'string', enum: FIT_IDS }, timing: { type: 'string', enum: TIMING_IDS },
    }, ['project_id', 'clip_id', 'hook']),
    apply: (doc, a) => {
      const clip = editableClip(doc, a.clip_id);
      if (clip.kind !== 'compound' || !clip.nested) throw badRequest('That clip is not a composition');
      const e = hookOf(clip.nested, a.hook);
      if (a.value === null && a.media_id === undefined && a.composition_id === undefined) {
        if (clip.essentialValues && e.id in clip.essentialValues) {
          const { [e.id]: _, ...rest } = clip.essentialValues;
          clip.essentialValues = rest;
        }
        return { clip_id: clip.id, hook: e.label, value: null };
      }
      if (a.value === undefined && a.media_id === undefined && a.composition_id === undefined && a.fit === undefined && a.timing === undefined) throw badRequest('Give value (or media_id / composition_id for a media hook)');
      const prev = clip.essentialValues?.[e.id];
      let v;
      if (a.media_id === undefined && a.composition_id === undefined && a.value === undefined && (prev?.mediaId || prev?.compId)) v = { ...prev, ...(a.fit ? { fit: oneOf(a.fit, FIT_IDS, 'fit') } : {}), ...(a.timing ? { timing: oneOf(a.timing, TIMING_IDS, 'timing') } : {}) };
      else v = hookValue(doc, clip.nested, e, a, prev, clip.compId);
      clip.essentialValues = { ...(clip.essentialValues || {}), [e.id]: v };
      return { clip_id: clip.id, hook: e.label, hook_id: e.id, value: v };
    },
  },
  {
    name: 'remove_hook',
    title: 'Remove a hook from a composition',
    description: 'Take a hook off a composition: its uses lose their values for it and show the composition\'s own again. Hooks of compositions inside stay with them.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, composition_id: { type: 'string' }, hook: HOOK_NAME }, ['project_id', 'composition_id', 'hook']),
    annotations: { destructiveHint: true },
    apply: (doc, a) => {
      const e = compEntry(doc, a.composition_id);
      const h = hookOf(e.nested, a.hook);
      removeHook(e.nested, h.id);
      let cleared = 0;
      eachUse(doc, (c) => {
        if (c.compId !== e.id || !c.essentialValues || !(h.id in c.essentialValues)) return;
        const { [h.id]: _, ...rest } = c.essentialValues;
        c.essentialValues = rest;
        cleared++;
      });
      return { comp_id: e.id, removed: h.label, uses_cleared: cleared };
    },
  },
];
