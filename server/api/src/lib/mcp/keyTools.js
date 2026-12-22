// Keyframe Assistants (After Effects) for AI assistants: the editor's own maths
// (@framity/shared/studio/assistants) on keyframes that are already there, layers in sequence, and
// Convert Audio to Keyframes, which needs the sound, so an editor does it and saves it.
import { HttpError, badRequest } from '../errors.js';
import { loadProject, openEditors } from '../studioProjects.js';
import { beforeAssistantEdit } from '../checkpoints.js';
import { exponentialScale, expressionToKeyframes, sequenceLayers, smoother, timeReverse, wiggler } from '@framity/shared/studio/assistants';
import { scaleSplit, valueAt } from '@framity/shared/studio/model';
import * as ops from '@framity/shared/studio/ops';
import { ask } from './editorLink.js';
import { BASE, P, editableClip, num, obj, oneOf, projectId, round, str } from './helpers.js';
import { COMP_ARG, readDoc } from './compTools.js';

const ACTIONS = ['exponential_scale', 'time_reverse', 'wiggle', 'smooth', 'expression_to_keyframes'];
const MAX_KEYS = 20_000;

/** The keyframe lists a property stands for: "position" is x and y. */
const GROUPS = { position: ['x', 'y'], anchor: ['ax', 'ay'], 'shape.size': ['shape.w', 'shape.h'] };

/**
 * check: { propertyType(clip, key), withExpressions(doc, clip, a, fn) } from layerTools.js, which
 * lists these tools itself.
 */
export const keyTools = ({ propertyType, withExpressions }) => [
  {
    name: 'keyframe_assistant',
    title: 'Keyframe assistant',
    description: 'Reworks the animation of one property, like After Effects\' Keyframe Assistant. exponential_scale: a keyframe per frame between scale keyframes, so a big zoom keeps an even speed (set two scale keyframes first). time_reverse: the keyframes play backwards over the same time. wiggle: random keyframes around the value (frequency per second, amount). smooth: drops keyframes that lie within `tolerance` of a straight line (after a per-frame animation). expression_to_keyframes: turns the property\'s expression into one keyframe per frame and removes it. property: position (x and y), anchor, shape.size, scale, or anything set_keyframes takes; amount and tolerance are in that property\'s own units (x / y: fractions of the frame, scale 1 = 100%, rotation degrees, opacity 0..1).',
    scope: 'write',
    inputSchema: obj({
      ...P, ...BASE, clip_id: { type: 'string' }, action: { type: 'string', enum: ACTIONS }, property: { type: 'string', description: 'Default scale for exponential_scale; needed for the others' },
      times: { type: 'array', items: { type: 'number' }, description: 'exponential_scale, time_reverse: only the keyframes at these times (seconds from the clip start). Default all' },
      frequency: { type: 'number', description: 'wiggle: keyframes per second, default 5' }, amount: { type: 'number', description: 'wiggle: how far from the value at most' }, seed: { type: 'integer', description: 'wiggle: another number, another random path' },
      tolerance: { type: 'number', description: 'smooth: how far from the line a keyframe may be to be dropped' },
    }, ['project_id', 'clip_id', 'action']),
    apply: (doc, a) => {
      const clip = editableClip(doc, a.clip_id);
      const action = oneOf(a.action, ACTIONS, 'action');
      const fps = doc.settings.fps || 30;
      const property = a.property === undefined && action === 'exponential_scale' ? 'scale' : str(a.property, 'property', 80);
      if (action === 'exponential_scale' && property !== 'scale') throw badRequest('exponential_scale works on scale only');
      const keys = GROUPS[property] || (property === 'scale' && scaleSplit(clip) ? ['scale', 'scaleY'] : [property]);
      for (const k of keys) if (propertyType(clip, k) !== 'number') throw badRequest(`${property} is not a number, so ${action} can't work on it`);
      const times = Array.isArray(a.times) ? a.times.map((t) => num(t, 'times', { min: 0 })) : [];
      const count = () => Math.max(0, ...keys.map((k) => clip.keyframes?.[k]?.length || 0));
      const before = count();
      const animated = () => {
        if (before < 2) throw badRequest(`${property} needs at least two keyframes for ${action}: make them with set_keyframes`);
      };
      const small = (n) => {
        if (n > MAX_KEYS) throw badRequest(`That would make ${Math.round(n)} keyframes; at most ${MAX_KEYS}`);
      };
      const done = { clip_id: clip.id, start: round(clip.start), property, action };
      switch (action) {
        case 'exponential_scale': {
          animated();
          small(clip.duration * fps);
          if (!exponentialScale(doc, clip.id, keys, fps, times)) throw badRequest('exponential_scale needs two scale keyframes with different values above 0, more than a frame apart');
          break;
        }
        case 'time_reverse':
          animated();
          timeReverse(doc, clip.id, Object.fromEntries(keys.map((k) => [k, times])));
          break;
        case 'wiggle': {
          const frequency = a.frequency !== undefined ? num(a.frequency, 'frequency', { min: 0.1, max: 60 }) : 5;
          if (a.amount === undefined) throw badRequest('amount says how far the wiggle goes, in the units of the property');
          small(clip.duration * frequency);
          wiggler(doc, clip.id, keys, frequency, num(a.amount, 'amount', { min: 0 }), a.seed !== undefined ? Math.round(num(a.seed, 'seed', { min: 0, max: 1e6 })) : 1);
          break;
        }
        case 'smooth':
          animated();
          smoother(doc, clip.id, keys, num(a.tolerance, 'tolerance', { min: 0 }));
          break;
        default: {
          if (!clip.expr?.[property]) throw badRequest(`${property} has no expression on this clip`);
          if (clip.expr[property].on === false) throw badRequest(`The expression of ${property} is switched off`);
          small(clip.duration * fps);
          // an uneven scale expression ([x%, y%]) fills both sides
          const bake = property === 'scale' ? ['scale', 'scaleY'] : keys;
          withExpressions(doc, clip, a, property, () => {
            const even = property === 'scale' && !scaleSplit(clip) && [0, 0.37, 0.71, 1].every((u) => Math.abs(valueAt(clip, 'scale', u * clip.duration) - valueAt(clip, 'scaleY', u * clip.duration)) < 1e-6);
            expressionToKeyframes(doc, clip.id, property, even ? ['scale'] : bake, fps);
          });
        }
      }
      return { ...done, keyframes: count(), keyframes_before: before };
    },
  },
  {
    name: 'sequence_layers',
    title: 'Put layers one after another',
    description: 'Each clip starts when the one before it (in the order you give) ends, like After Effects\' Sequence Layers. overlap: seconds they share, for cross-fades; clips that overlap go on tracks of their own. The first clip stays where it is.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, clip_ids: { type: 'array', items: { type: 'string' }, minItems: 2, description: 'In the order they should play' }, overlap: { type: 'number', description: 'Seconds, default 0' } }, ['project_id', 'clip_ids']),
    apply: (doc, a) => {
      const ids = [...new Set(Array.isArray(a.clip_ids) ? a.clip_ids : [])];
      if (ids.length < 2) throw badRequest('clip_ids must list at least two clips');
      const clips = ids.map((id) => editableClip(doc, id));
      const main = doc.settings.magnetic && doc.tracks.find((t) => t.main);
      if (main && clips.some((c) => c.trackId === main.id)) throw badRequest('Clips on the magnetic main track already follow one another. Use move_clip to re-order them');
      const overlap = a.overlap !== undefined ? num(a.overlap, 'overlap', { min: 0, max: 3600 }) : 0;
      if (clips.some((c) => c.duration <= overlap)) throw badRequest('overlap must be shorter than every clip');
      const orig = Object.fromEntries(clips.map((c) => [c.id, { start: c.start, trackId: c.trackId }]));
      sequenceLayers(doc, ids, overlap);
      for (const id of ids) ops.settleClips(doc, [id], { [id]: orig[id] });
      return { clips: clips.map((c) => ({ clip_id: c.id, track_id: c.trackId, start: round(c.start), duration: round(c.duration) })) };
    },
  },
  {
    name: 'audio_to_keyframes',
    title: 'Turn the sound into keyframes',
    description: 'Listens to the project (or a composition, comp_id) and adds a null layer "Audio Amplitude" with one slider per sound: Both Channels, Left Channel, Right Channel, Bass, Mids and Highs, each 0..100 with a keyframe per frame. Then make anything move to the music with set_expression on another clip, e.g. scale: "100 + thisComp.layer(\'Audio Amplitude\').effect(\'Bass\')(\'Slider\') * 0.3". Needs the project open in an editor, or Framity\'s server editor. For a drawn spectrum or waveform use add_layer_effect audioSpectrum / audioWaveform instead.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, comp_id: COMP_ARG }, ['project_id']),
    run: async (user, a) => {
      const id = projectId(a);
      const { project, doc } = await loadProject(user.id, id);
      if (a.base_version != null && Number(a.base_version) !== project.version) {
        throw new HttpError(409, `The project changed since version ${a.base_version} (now ${project.version}). Call get_project again before editing.`);
      }
      if (!readDoc(doc, a).clips.some((c) => ['audio', 'video', 'compound'].includes(c.kind))) throw badRequest('There is no clip with sound here');
      await beforeAssistantEdit(project).catch((err) => console.warn('mcp: no checkpoint made', id, err.message));
      const r = await ask(user.id, id, 'audioKeys', { comp_id: a.comp_id ?? null, version: project.version }, 50_000);
      return {
        project_id: id,
        clip_id: String(r.id),
        layer_name: String(r.name),
        controls: (Array.isArray(r.controls) ? r.controls : []).map(String),
        version: Number(r.version) || undefined,
        live: openEditors(user.id, id) > 0,
        ...(r.unsaved ? { note: 'It is in the editor but not saved to the account yet. Call get_project before you edit again.' } : {}),
      };
    },
  },
];
