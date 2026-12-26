// What a skill has to be before users get it. The page shows the problems while an admin writes, and
// publishing is refused as long as there is one. A recipe is really done, on an empty project in memory.
import { newProject } from '@framity/shared/studio/model';
import { BLANK_TYPES, GUIDE_LIMIT, SKILL_CATEGORIES, SKILL_LIMITS, SKILL_PLACES, skillTokens } from '@framity/shared/studio/aiSkills';
import { HttpError } from '../../errors.js';
import { didYouMean } from '../../mcp/closest.js';
import { TOOLS, TOOLS_BY_NAME } from '../../mcp/tools.js';
import { callsFor, mayUse } from '../assistant.js';
import { LITE_NAMES as SIMPLE, LITE_TOOLS as SIMPLE_TOOLS } from '../lite.js';
import { JOB_TOOLS } from '../liteJobs.js';
import { namesIn as toolNames } from './calls.js';
import { AFTER, VARIABLES, fillRecipe, mayStep, namesIn, refsIn } from './recipe.js';

const LITE_TOOLS = [...SIMPLE_TOOLS, ...JOB_TOOLS], LITE_NAMES = new Set([...SIMPLE, ...JOB_TOOLS.map((t) => t.name)]);
const line = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const long = (v, max) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const PLACES = SKILL_PLACES.map(([id]) => id), CATEGORIES = SKILL_CATEGORIES.map(([id]) => id), TYPES = BLANK_TYPES.map(([id]) => id);

const cleanRecipe = (r) => {
  if (!r || typeof r !== 'object' || !Array.isArray(r.steps) || !r.steps.length) return null;
  return {
    blanks: (Array.isArray(r.blanks) ? r.blanks : []).slice(0, 24).map((b) => ({
      key: line(b?.key, 30), about: line(b?.about, 160), type: TYPES.includes(b?.type) ? b.type : 'text', ...(b?.needed ? { needed: true } : {}), ...(b?.brand ? { brand: true } : {}),
      ...(b?.value !== undefined && b.value !== null && b.value !== '' ? { value: ['number'].includes(b.type) ? Number(b.value) : line(b.value, 200) } : {}),
    })),
    steps: r.steps.slice(0, 40).map((s) => ({ ...(s?.as ? { as: line(s.as, 30) } : {}), ...(s?.if ? { if: line(s.if, 30) } : {}), ...(s?.each ? { each: line(s.each, 30) } : {}), tool: line(s?.tool, 60), args: s?.args && typeof s.args === 'object' && !Array.isArray(s.args) ? s.args : {} })),
  };
};

/** A skill from the page (or from a model), with only the fields there are. type stays what it was. */
export function cleanSkill(v = {}, type = 'skill') {
  return {
    type, name: line(v.name, 80), about: line(v.about, 200), category: type === 'skill' ? (CATEGORIES.slice(0, 4).includes(v.category) ? v.category : 'craft') : { style: 'directions', job: 'jobs', guide: 'guides' }[type],
    words: [...new Set((Array.isArray(v.words) ? v.words : String(v.words || '').split(/[,\n]/)).map((w) => line(w, 60).toLowerCase()).filter(Boolean))].slice(0, 80),
    text: long(v.text, 12_000), lite: long(v.lite, 4000), plan: long(v.plan, 4000),
    liteTools: [...new Set(Array.isArray(v.liteTools) ? v.liteTools.map(String) : [])].filter((n) => LITE_NAMES.has(n)),
    on: PLACES.filter((p) => (Array.isArray(v.on) ? v.on : []).includes(p)).filter((p) => type === 'skill' || (type === 'style' ? ['high', 'apps'].includes(p) : p === 'apps')),
    recipe: type === 'skill' ? cleanRecipe(v.recipe) : null,
  };
}

/** Two Hindi letters are a word (ईद), two Latin ones are in everything. */
const tooShort = (w) => w.length < (/[a-z]/.test(w) ? 3 : 2);
const LITE_SETTINGS = new Set(LITE_TOOLS.flatMap((t) => Object.keys(t.parameters?.properties || t.inputSchema?.properties || {})));
const SETTINGS = new Set(TOOLS.flatMap((t) => { const names = []; const walk = (s) => { for (const [k, v] of Object.entries(s?.properties || {})) { names.push(k); walk(v); walk(v?.items); } }; walk(t.inputSchema); return [...names, ...Object.values(t.inputSchema.properties || {}).flatMap((s) => s.enum || [])]; }));
const ANSWERS = new Set(['bars_at', 'work_id', 'comp_id', 'clip_id', 'media_id', 'clip_ids', 'media_ids', 'text_styles', 'layer_effects', 'caption_templates', 'music_styles', 'sound_effects', 'text_animators', 'safe_transform', 'item_1', 'item_2', 'item_3']);

const SAMPLE = { number: 42, color: '#ff5533', list: ['One | ₹100 | ₹150', 'Two | ₹200', 'Three'], text: 'Sample' };
/** Every blank with something in it; `least`: only the needed ones. */
export const sampleFill = (recipe, least) => Object.fromEntries(recipe.blanks.filter((b) => !least || b.needed).map((b) => [b.key, b.key === 'was' ? '₹1,299' : b.key === 'price' ? '₹899' : b.key === 'theme' ? 'light' : b.key === 'music' ? 'upbeat' : b.key === 'values' ? '20, 45, 80' : b.type === 'media' ? ['m_one', 'm_two'] : SAMPLE[b.type]]));
/** Does the recipe in memory. Returns the project it made; throws what an edit would. */
export function dryRun(recipe, fill) {
  const doc = newProject({ name: 'Test', aspect: '9:16' });
  for (const id of ['m_one', 'm_two']) doc.media.push({ id, name: `${id}.png`, type: 'image', mime: 'image/png', size: 1000, width: 800, height: 600, duration: 0 });
  const { edits, after } = fillRecipe(recipe, fill, { end: 0 });
  TOOLS_BY_NAME.get('batch_edit').apply(doc, { edits });
  return { doc, edits, after };
}

/** { problems, notes, tokens }: what has to be put right before it is published, what is worth a look, and how large it is. */
export function checkSkill(s) {
  const problems = [], notes = [], add = (m) => problems.push(m);
  const limit = s.type === 'guide' ? GUIDE_LIMIT : SKILL_LIMITS.text;
  const calls = s.on.includes('high') ? callsFor([s]) : '';
  const tokens = { text: skillTokens(s.text), lite: skillTokens(s.lite), plan: skillTokens(s.plan), calls: skillTokens(calls) };
  if (s.name.length < 2) add('Give it a name');
  if (!s.on.length) add('Choose at least one place where it works');
  if (s.type === 'skill' && !s.words.some((w) => !w.startsWith('-'))) add('Write at least one word that brings it in');
  if (s.type === 'skill' && s.words.some(tooShort)) add(`"${s.words.find(tooShort)}" is too short: it would come in all the time`);
  for (const [id, name, field] of SKILL_PLACES) if (s.on.includes(id) && !s[field]) add(`${name}: there are no instructions for it`);
  if (tokens.text > limit) add(`The instructions are ${tokens.text} tokens, at most ${limit}`);
  if (tokens.lite > SKILL_LIMITS.lite) add(`The instructions for Lune Lite are ${tokens.lite} tokens, at most ${SKILL_LIMITS.lite}`);
  if (tokens.plan > SKILL_LIMITS.plan) add(`The instructions for the AI Editor are ${tokens.plan} tokens, at most ${SKILL_LIMITS.plan}`);
  // names of tools that don't exist, or that the Assistant may not use
  const known = [...TOOLS_BY_NAME.keys()], say = s.type === 'skill' ? add : (m) => notes.push(m);
  for (const n of toolNames(s.text)) {
    if (!TOOLS_BY_NAME.has(n)) { if (!SETTINGS.has(n) && !ANSWERS.has(n)) say(`"${n}" is no tool and no setting.${didYouMean(n, known)}`); }
    else if (s.type === 'skill' && s.on.includes('high') && !mayUse(n) && !['find_tools', 'use_tool'].includes(n)) add(`The Assistant may not use "${n}". Take it out, or turn Lune High off for this skill`);
  }
  if (s.on.includes('lite')) for (const n of toolNames(s.lite)) if (!LITE_NAMES.has(n) && !TOOLS_BY_NAME.has(n) && !SETTINGS.has(n) && !LITE_SETTINGS.has(n) && !ANSWERS.has(n)) add(`Lune Lite: "${n}" is no tool.${didYouMean(n, [...LITE_NAMES, ...known])}`);
  if (s.recipe) problems.push(...recipeProblems(s.recipe));
  return { problems: [...new Set(problems)], notes, tokens };
}

function recipeProblems(r) {
  const out = [], keys = r.blanks.map((b) => b.key), known = new Set([...VARIABLES, ...keys, ...r.blanks.filter((b) => ['list', 'media'].includes(b.type)).map((b) => `${b.key}_count`)]), made = new Set();
  for (const b of r.blanks) {
    if (!/^[a-z][a-z0-9_]*$/.test(b.key)) out.push(`Blank "${b.key}": use small letters, numbers and _ only`);
    if (VARIABLES.includes(b.key)) out.push(`"${b.key}" is worked out by itself: choose another name for the blank`);
    if (!b.about) out.push(`Blank "${b.key}": say what goes in there`);
  }
  if (new Set(keys).size !== keys.length) out.push('Two blanks have the same name');
  r.steps.forEach((s, i) => {
    const at = `Step ${i + 1} (${s.tool || 'no tool'})`, tool = TOOLS_BY_NAME.get(s.tool);
    if (!tool) return out.push(`${at}: there is no such tool.${didYouMean(s.tool, TOOLS.filter(mayStep).map((t) => t.name))}`);
    if (!mayStep(tool)) return out.push(`${at}: this tool can't be a ready-made step`);
    for (const n of [...namesIn(s.args), ...(s.if ? [s.if] : []), ...(s.each ? [s.each] : [])]) if (!known.has(n)) out.push(`${at}: there is no blank "${n}"`);
    for (const n of refsIn(s.args)) if (!made.has(n)) out.push(`${at}: no step before it is called "${n}"`);
    if (s.as && !AFTER.has(s.tool)) made.add(s.as);
    return null;
  });
  if (out.length) return out;
  for (const least of [false, true]) {
    try {
      dryRun(r, sampleFill(r, least));
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      out.push(`Ready-made steps${least ? ', with only the needed blanks' : ''}: ${err.message}`);
    }
  }
  return out;
}
