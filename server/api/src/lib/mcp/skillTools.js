// use_skill: the ready-made steps of a skill from Admin -> AI skills, with the blanks filled in. The model
// writes one short call; the steps are made here, checked and saved like a batch_edit: one undo.
// Without "fill" it says how the job is done well.
import { contentEnd } from '@framity/shared/studio/model';
import { prisma } from '../../db.js';
import { AFTER, fillRecipe, mayStep } from '../ai/skills/recipe.js';
import { skillsFor } from '../ai/skills/store.js';
import { badRequest, HttpError, notFound } from '../errors.js';
import { loadProject, parseJson } from '../studioProjects.js';
import { P, obj, projectId, str } from './helpers.js';

export const blanksOf = (recipe) => recipe.blanks.map((b) => `${b.key}${b.needed ? ' (needed)' : ''}: ${b.about}${b.value !== undefined ? `, default ${b.value}` : ''}`);

async function brandColour(userId) {
  const kit = await prisma.brandKit.findFirst({ where: { userId }, orderBy: { createdAt: 'asc' } });
  const hex = (parseJson(kit?.data, {})?.colors || []).map((c) => String(c?.hex || '').slice(0, 7)).find((h) => /^#[0-9a-f]{6}$/i.test(h) && spread(h) > 45);
  return hex || undefined;
}
const spread = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return Math.max(...c) - Math.min(...c); };

export const skillTools = (toolsByName) => [{
  name: 'use_skill',
  title: 'Use a ready-made skill',
  description: 'Makes a ready-made piece in one call, from the words you fill in: an offer with price and contact, a tips list, a festival greeting, a SaaS promo and others. find_tools says which skill fits and which blanks it has. Give only facts the user gave: what you leave out is not shown. Without fill it changes nothing and says how the job is done well.',
  scope: 'write',
  inputSchema: obj({ ...P, skill: { type: 'string', description: 'Its id, e.g. "product-offer"' }, fill: { type: 'object', description: 'The blanks by name, e.g. {"name":"Cotton kurta","price":"₹899"}. "start" says when it begins, in seconds' } }, ['project_id', 'skill']),
  run: async (user, a, auth) => {
    const id = projectId(a), wanted = str(a.skill, 'skill', 80), given = auth?.skills;
    // the Assistant hands over the ones that went along with the request (also a draft an admin tries out)
    const list = given?.length ? given : await skillsFor('apps'), skill = list.find((s) => s.id === wanted) || (await skillsFor('apps')).find((s) => s.id === wanted);
    if (!skill) throw notFound(`There is no skill "${wanted}". With ready-made steps there are: ${list.filter((s) => s.recipe).map((s) => s.id).join(', ')}`);
    if (!a.fill || !skill.recipe) {
      if (a.fill) throw badRequest(`"${skill.name}" has no ready-made steps. How it is done: ${skill.text}`);
      return { unchanged: true, skill: skill.id, how: skill.text, ...(skill.recipe ? { fill: blanksOf(skill.recipe) } : {}) };
    }
    if (typeof a.fill !== 'object' || Array.isArray(a.fill)) throw badRequest('fill must be an object with the blanks by name');
    const known = [...skill.recipe.blanks.map((b) => b.key), 'start'], odd = Object.keys(a.fill).filter((k) => !known.includes(k));
    const fill = { ...a.fill }, colour = skill.recipe.blanks.find((b) => b.brand);
    if (colour && !fill[colour.key]) fill[colour.key] = await brandColour(user.id);
    const { doc } = await loadProject(user.id, id), end = Math.round(contentEnd(doc) * 1000) / 1000;
    const { edits, names, after } = fillRecipe(skill.recipe, fill, { end });
    for (const e of [...edits, ...after]) if (!mayStep(toolsByName().get(e.tool))) throw new HttpError(500, `A step of this skill can't be used (${e.tool}). An admin has to look at it.`);
    const done = await toolsByName().get('batch_edit').run(user, { project_id: id, edits });
    const notes = [], hasMusic = doc.clips.some((c) => c.kind === 'audio' && c.audio?.role === 'music');
    // sounds are files: they can't be part of the same save. If one fails the pictures stay
    const sounds = after.filter((x) => x.tool === 'add_sfx').flatMap((x) => x.args.sounds || []);
    const rest = [...(sounds.length ? [{ tool: 'add_sfx', args: { sounds } }] : []), ...after.filter((x) => AFTER.has(x.tool) && x.tool !== 'add_sfx')];
    for (const x of rest) {
      if (x.tool === 'add_music' && (x.args.style === 'none' || (hasMusic && !a.fill.music))) { if (hasMusic) notes.push('The music that was there stays'); continue; }
      try {
        await toolsByName().get(x.tool).run(user, { ...x.args, project_id: id });
      } catch (err) {
        if (!(err instanceof HttpError)) throw err;
        notes.push(`${x.tool === 'add_music' ? 'The music' : 'The sounds'} could not be added: ${err.message}`);
      }
    }
    return {
      skill: skill.id, made: done.results.map((r, i) => ({ step: names[i], ...(r.clip_id ? { clip_id: r.clip_id } : {}), ...(r.comp_id ? { comp_id: r.comp_id } : {}), ...(r.start !== undefined ? { start: r.start } : {}) })).filter((r) => r.clip_id),
      project_id: id, version: done.version, live: done.live, ...(done.unchanged ? { unchanged: true } : {}), $steps: done.$steps,
      ...(notes.length ? { notes } : {}), ...(odd.length ? { ignored: `There is no blank ${odd.map((k) => `"${k.slice(0, 40)}"`).join(', ')}` } : {}),
    };
  },
}];
