// What Gemini costs: a price per call from its token count, a total per day, and the daily limit
// that stops new AI videos. Prices: ai.google.dev/gemini-api/docs/pricing, 2026-12-24, dollars per
// million tokens. A model that isn't listed is counted at the dearest price, so the limit still holds.
import { prisma } from '../../db.js';

export const PRICES = {
  'gemini-3.5-flash-lite': { in: 0.3, out: 2.5 },
  'gemini-helium': { in: 1.5, out: 7.5 },
};
const DEAREST = { in: 1.5, out: 7.5 };

export function costOf(model, usage) {
  if (!usage) return 0;
  const price = PRICES[model] || DEAREST;
  const read = (usage.total_input_tokens || 0) + (usage.total_tool_use_tokens || 0);
  const written = (usage.total_output_tokens || 0) + (usage.total_thought_tokens || 0);
  return (read * price.in + written * price.out) / 1e6;
}

export const dayOf = (date = new Date()) => date.toISOString().slice(0, 10);

/** job: { id, cost } of the AI video it was for, to keep its own total too. */
export async function addSpend(dollars, job) {
  if (job) job.cost = (job.cost || 0) + dollars;
  const id = dayOf();
  await prisma.aiSpend.upsert({ where: { id }, create: { id, dollars, calls: 1 }, update: { dollars: { increment: dollars }, calls: { increment: 1 } } });
}

export const addVideo = () => prisma.aiSpend.upsert({ where: { id: dayOf() }, create: { id: dayOf(), videos: 1 }, update: { videos: { increment: 1 } } });

export const spentToday = async () => (await prisma.aiSpend.findUnique({ where: { id: dayOf() } }))?.dollars || 0;

export const lastDays = (n = 30) => prisma.aiSpend.findMany({ where: { id: { gte: dayOf(new Date(Date.now() - n * 86_400_000)) } }, orderBy: { id: 'desc' } });
