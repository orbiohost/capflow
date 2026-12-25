// Credits for work whose price is only known afterwards. While it runs, the most it may take is
// held, so two things at once can't spend the same credits.
//
// Held in memory, like the work itself: the API runs as one instance, and after a restart there is
// nothing left that would need them.
import { prisma } from '../../db.js';
import { currentUsage } from '../plans.js';
import { getCosts } from '../settings.js';

const held = new Map(); // id of the work -> { userId, credits }

export const hold = (id, userId, credits) => held.set(id, { userId, credits });
export const release = (id) => held.delete(id);
export const heldOf = (userId) => [...held.values()].reduce((sum, h) => sum + (h.userId === userId ? h.credits : 0), 0);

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

/**
 * { left, usage }: Credits nobody has spoken for. except: an AI video that is not counted. A plan that waits
 * for its user's OK holds nothing: the balance is looked at again when it is made.
 */
export async function creditsLeft(userId, except) {
  const [usage, videos] = await Promise.all([
    currentUsage(userId),
    prisma.aiEdit.findMany({ where: { userId, status: 'working', charged: false }, select: { credits: true, id: true } }),
  ]);
  const promised = videos.filter((v) => v.id !== except).reduce((sum, v) => sum + (v.credits || 0), 0);
  return { usage, left: usage.trial?.expired ? 0 : Math.max(0, usage.remaining - promised - heldOf(userId)) };
}

/** Dollars -> whole credits, at least one. */
export const creditsFor = (dollars, { rupeesPerCredit, usdToInr }) => Math.max(1, Math.ceil((dollars * usdToInr) / rupeesPerCredit - 1e-9));
/** settings: getAiEditor(). What creditsFor needs. */
export const rateOf = async (settings) => ({ rupeesPerCredit: settings.rupeesPerCredit, usdToInr: (await getCosts()).usdToInr });

/** What an AI video and the changes to it take. model: 'lite' | 'high'. */
export const videoPrices = (s, model) => (model === 'lite'
  ? { video: s.liteVideoCredits, version: s.liteVersionCredits, replan: s.liteReplanCredits, scene: s.liteSceneCredits }
  : { video: s.videoCredits, version: s.versionCredits, replan: s.replanCredits, scene: s.sceneCredits });

export const inWords = (n) => Math.floor(n + 1e-6).toLocaleString('en-IN');
