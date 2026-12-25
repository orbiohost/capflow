// AI minutes for work whose price is only known afterwards. While it runs, the most it may take is
// held, so two things at once can't spend the same minutes.
//
// Held in memory, like the work itself: the API runs as one instance, and after a restart there is
// nothing left that would need them.
import { prisma } from '../../db.js';
import { currentUsage } from '../plans.js';
import { getCosts } from '../settings.js';

const held = new Map(); // id of the work -> { userId, minutes }

export const hold = (id, userId, minutes) => held.set(id, { userId, minutes });
export const release = (id) => held.delete(id);
export const heldOf = (userId) => [...held.values()].reduce((sum, h) => sum + (h.userId === userId ? h.minutes : 0), 0);

const lines = new Map(); // userId -> the last one in line
/** One at a time for each user: look what is left, then hold it. */
export async function inLine(userId, work) {
  const turn = (lines.get(userId) || Promise.resolve()).then(work, work);
  lines.set(userId, turn);
  try {
    return await turn;
  } finally {
    if (lines.get(userId) === turn) lines.delete(userId);
  }
}

/** { left, usage }: AI minutes nobody has spoken for. except: an AI video that is not counted. */
export async function minutesLeft(userId, except) {
  const [usage, videos] = await Promise.all([
    currentUsage(userId),
    prisma.aiEdit.findMany({ where: { userId, status: { in: ['working', 'check'] }, charged: false }, select: { minutes: true, id: true } }),
  ]);
  const promised = videos.filter((v) => v.id !== except).reduce((sum, v) => sum + (v.minutes || 0), 0);
  return { usage, left: usage.trial?.expired ? 0 : Math.max(0, usage.remaining - promised - heldOf(userId)) };
}

/** Dollars -> AI minutes, in halves, at least one half. */
export const minutesFor = (dollars, { rupeesPerMinute, usdToInr }) => Math.max(0.5, Math.ceil(((dollars * usdToInr) / rupeesPerMinute) * 2 - 1e-9) / 2);
/** settings: getAiEditor(). What minutesFor needs. */
export const rateOf = async (settings) => ({ rupeesPerMinute: settings.rupeesPerMinute, usdToInr: (await getCosts()).usdToInr });

export const inWords = (n) => `${Math.floor(n * 10) / 10}`;
