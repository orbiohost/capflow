// The AI skills: ours are in the code (own.js), the database only has what an admin changed or added
// (AiSkill). So nothing has to be converted when we write new ones, and "Restore original" always works.
// The texts are read on every request to the Assistant: they are kept in memory for a minute, and when
// the database can't be reached our own ones are used. The ones written from other people's libraries
// (fromLibraries.js) are in the code too and work the same way.
import { prisma } from '../../../db.js';
import { parseJson } from '../../studioProjects.js';
import { FROM_LIBRARIES } from './fromLibraries.js';
import { OWN } from './own.js';
import { pickSkills } from './pick.js';

const KEEP = 60_000;
const SHIPPED = [...OWN, ...FROM_LIBRARIES];
const OWN_BY_ID = new Map(SHIPPED.map((s) => [s.id, s]));
export const ownSkill = (id) => OWN_BY_ID.get(id) || null;

let kept = null; // { at, list, on }
export const clearSkills = () => (kept = null);

/** A row and our own text, as one skill. `content` is what users get, or null when it was never published. */
export function merged(own, row) {
  const { source: from = null, ...text } = own || {};
  const content = (row?.content && parseJson(row.content, null)) || (own ? text : null);
  const source = from || parseJson(row?.source, null);
  // installed by hand before it came with the app, and never written: that empty draft is no draft
  let draft = parseJson(row?.draft, null);
  if (from && draft && !draft.text && !draft.lite && !draft.plan) draft = null;
  return {
    id: row?.id || own.id, kind: from ? 'library' : own ? 'own' : row.kind, content, changed: !!own && !!row?.content, draft,
    enabled: row ? row.enabled : true, sortOrder: row?.sortOrder ?? null, version: row?.version || 0, source, updatedAt: row?.updatedAt || null,
  };
}

/** Every skill there is, with the drafts (for Admin). */
export async function listSkills() {
  const rows = new Map((await prisma.aiSkill.findMany({})).map((r) => [r.id, r]));
  const list = [...SHIPPED.map((s) => merged(s, rows.get(s.id))), ...[...rows.values()].filter((r) => !OWN_BY_ID.has(r.id)).map((r) => merged(null, r))];
  return list.map((s, i) => ({ ...s, place: s.sortOrder ?? 1000 + i })).sort((a, b) => a.place - b.place);
}

export async function skillSwitch() {
  const row = await prisma.setting.findUnique({ where: { id: 'aiSkills' } });
  return { on: parseJson(row?.value, {})?.on !== false };
}
export async function setSkillSwitch(on) {
  const value = JSON.stringify({ on: on === true });
  await prisma.setting.upsert({ where: { id: 'aiSkills' }, update: { value }, create: { id: 'aiSkills', value } });
  clearSkills();
}

async function live() {
  if (kept && Date.now() - kept.at < KEEP) return kept;
  try {
    const [list, { on }] = await Promise.all([listSkills(), skillSwitch()]);
    kept = { at: Date.now(), on, list: list.filter((s) => s.content), hidden: new Set(list.filter((s) => !s.enabled).map((s) => s.id)) };
  } catch (err) {
    console.warn('ai: skills not read', err.message);
    // what was read last is better than nothing; asked again soon
    kept = { at: Date.now() - KEEP + 10_000, ...(kept ? { on: kept.on, list: kept.list, hidden: kept.hidden } : { on: true, list: SHIPPED.map((s) => merged(s, null)), hidden: new Set() }) };
  }
  return kept;
}

/** The published skills for one place: 'high' | 'lite' | 'editor' | 'apps'. None when the switch is off. library: it came with the app, from a library. */
export async function skillsFor(place) {
  const { on, list, hidden } = await live();
  return on ? list.filter((s) => !hidden.has(s.id) && s.content.on.includes(place)).map((s) => ({ id: s.id, ...s.content, ...(s.source?.ready ? { library: true } : {}) })) : [];
}
// (words in quotes are for the screen: a title "Sale" is no sale video)
export const skillsForRequest = async (text, place, most) => pickSkills(await skillsFor(place), String(text).replace(/["“][^"”]*["”]/g, ' '), most).map((f) => f.skill);

/** The guides and styles an admin changed: Map id -> content, null = switched off. Our own ones when the switch is off. */
export async function changedTexts() {
  const { on, list, hidden } = await live();
  return new Map(on ? list.filter((s) => ['guide', 'style'].includes(s.content.type) && (s.changed || hidden.has(s.id))).map((s) => [s.id, hidden.has(s.id) ? null : s.content]) : []);
}
