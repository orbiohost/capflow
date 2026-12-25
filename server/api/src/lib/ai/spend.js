// What Gemini and Cueito's Lune cost: a price per call from its token count, a total per day, and the daily limit
// that stops new AI work. The prices are in Admin -> AI Editor (dollars per million tokens), one set
// for each of the three models. Text Google has read a moment ago is much cheaper, and counted so.
import { prisma } from '../../db.js';

/** { read, again, written } of one call. `again`: the part of `read` that Google still had. */
export function tokensOf(usage) {
  const read = (usage?.total_input_tokens || 0) + (usage?.total_tool_use_tokens || 0);
  return { read, again: Math.min(read, usage?.total_cached_tokens || 0), written: (usage?.total_output_tokens || 0) + (usage?.total_thought_tokens || 0) };
}

/** Dollars. settings: getAiEditor(). A model it doesn't know counts as the dearest one. */
export function costOf(model, usage, settings) {
  const { read, again, written } = tokensOf(usage), k = model === 'lune' ? 'lite' : model === settings.watchModel ? 'watch' : 'plan';
  return ((read - again) * settings[`${k}In`] + again * settings[`${k}Again`] + written * settings[`${k}Out`]) / 1e6;
}

export const dayOf = (date = new Date()) => date.toISOString().slice(0, 10);

/** job: { cost } of the video or request it was for, to keep its own total too; tokens: tokensOf(). */
export async function addSpend(dollars, job, tokens) {
  if (job) {
    job.cost = (job.cost || 0) + dollars;
    if (tokens) for (const k of Object.keys(tokens)) job[k] = (job[k] || 0) + tokens[k];
  }
  const id = dayOf();
  await prisma.aiSpend.upsert({ where: { id }, create: { id, dollars, calls: 1 }, update: { dollars: { increment: dollars }, calls: { increment: 1 } } });
}

export const addVideo = () => prisma.aiSpend.upsert({ where: { id: dayOf() }, create: { id: dayOf(), videos: 1 }, update: { videos: { increment: 1 } } });

export const spentToday = async () => (await prisma.aiSpend.findUnique({ where: { id: dayOf() } }))?.dollars || 0;

export const lastDays = (n = 30) => prisma.aiSpend.findMany({ where: { id: { gte: dayOf(new Date(Date.now() - n * 86_400_000)) } }, orderBy: { id: 'desc' } });
