// Text work that needs the letters as the browser draws them (fonts, kerning, line breaks), so the
// editor does it (the user's, or the one on the server when theirs is closed) and saves it:
//
//   explode_text     one text layer per line, word or character, each on its letters
//   text_to_shapes   the letters as editable shape outlines (After Effects' Create Shapes from Text)
//   text_to_masks    the letters as masks on a new solid (Create Masks from Text)
import { HttpError, badRequest } from '../errors.js';
import { loadProject, openEditors } from '../studioProjects.js';
import { beforeAssistantEdit } from '../checkpoints.js';
import { ask } from './editorLink.js';
import { BASE, P, clipOf, num, obj, oneOf, projectId } from './helpers.js';
import { COMP_ARG, readDoc } from './compTools.js';

const UNITS = ['lines', 'words', 'chars'];

/** Check the request here first (a clear answer, no editor woken for nothing), then have the editor do it. */
async function textOp(user, a, op, extra) {
  const id = projectId(a);
  const { project, doc } = await loadProject(user.id, id);
  if (a.base_version != null && Number(a.base_version) !== project.version) {
    throw new HttpError(409, `The project changed since version ${a.base_version} (now ${project.version}). Call get_project again before editing.`);
  }
  const clip = clipOf(readDoc(doc, a), a.clip_id);
  if (clip.kind !== 'text' || !clip.text?.content?.trim()) throw badRequest('That clip is not a text layer with text in it');
  if (clip.locked) throw badRequest('That clip is locked');
  await beforeAssistantEdit(project).catch((err) => console.warn('mcp: no checkpoint made', id, err.message));
  const time = a.time !== undefined ? num(a.time, 'time', { min: 0 }) : undefined;
  const r = await ask(user.id, id, 'text', { op, clip_id: clip.id, comp_id: a.comp_id ?? null, time, version: project.version, ...extra }, 50_000);
  return {
    project_id: id,
    new_clip_ids: (Array.isArray(r.ids) ? r.ids : []).map(String),
    version: Number(r.version) || undefined,
    live: openEditors(user.id, id) > 0,
    ...(r.unsaved ? { note: 'It is in the editor but not saved to the account yet. Call get_project before you edit again.' } : {}),
  };
}

const CLIP = { clip_id: { type: 'string', description: 'The text clip' }, comp_id: COMP_ARG };
const TIME = { time: { type: 'number', description: 'When to read the text\'s position, in seconds of its timeline (default its start). Matters only when it moves' } };

export const TEXT_TOOLS = [
  {
    name: 'explode_text',
    title: 'Split text into lines, words or letters',
    description: 'Turn a text clip into one text clip per line, word or character, each exactly where its letters were (same font, style, timing, effects and animation), to animate one by one: then set_keyframes on each, or stagger them. Text on a path splits into characters, each turned along the path. The original is hidden below the pieces (keep: false deletes it). Needs the project open in an editor, or Framity\'s server editor.',
    scope: 'write',
    inputSchema: obj({
      ...P, ...BASE, ...CLIP,
      unit: { type: 'string', enum: UNITS, description: 'Default words' },
      keep: { type: 'boolean', description: 'Keep the original, hidden (default true)' },
      parent: { type: 'boolean', description: 'Parent the pieces to a new null, to move them all together' },
      stagger: { type: 'integer', minimum: 0, maximum: 120, description: 'Frames between one piece\'s start and the next' },
      ...TIME,
    }, ['project_id', 'clip_id']),
    run: (user, a) => textOp(user, a, 'explode', {
      unit: a.unit !== undefined ? oneOf(a.unit, UNITS, 'unit') : 'words',
      keep: a.keep !== false,
      parent: !!a.parent,
      stagger: a.stagger !== undefined ? Math.round(num(a.stagger, 'stagger', { min: 0, max: 120 })) : 0,
    }),
  },
  {
    name: 'text_to_shapes',
    title: 'Turn text into shapes',
    description: 'The letters of a text clip as shape outlines (After Effects\' Create Shapes from Text): one shape clip, or one per character with per_char, with the text\'s timing, transform, effects and animation, filled and outlined as the text is. Change them with update_shape. The text clip is hidden. Works with Google Fonts and fonts uploaded to the project.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, ...CLIP, per_char: { type: 'boolean', description: 'One shape clip per character' }, ...TIME }, ['project_id', 'clip_id']),
    run: (user, a) => textOp(user, a, 'shapes', { per_char: !!a.per_char }),
  },
  {
    name: 'text_to_masks',
    title: 'Turn text into masks',
    description: 'The letters of a text clip as masks (After Effects\' Create Masks from Text), on a new solid of the text\'s colour that moves with the text; the insides of letters (o, a, B…) are cut out. Change the masks with set_mask. The text clip is hidden. Works with Google Fonts and fonts uploaded to the project.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, ...CLIP }, ['project_id', 'clip_id']),
    run: (user, a) => textOp(user, a, 'masks', {}),
  },
];
