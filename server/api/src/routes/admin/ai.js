// Admin -> AI Editor: on or off, the models, prices in credits, the daily limit, and what it cost.
import { Router } from 'express';
import { checkModel, hasGemini } from '../../lib/ai/gemini.js';
import { LUNE, checkLune } from '../../lib/ai/lune.js';
import { dayOf, lastDays } from '../../lib/ai/spend.js';
import { prisma } from '../../db.js';
import { DEFAULT_AI_EDITOR, getAiEditor, getCosts, saveAiEditor } from '../../lib/settings.js';

const router = Router();

router.get('/', async (_req, res) => {
  const settings = await getAiEditor();
  const month = new Date(Date.now() - 30 * 86_400_000);
  const [days, recent, lite, watch, plan, asked, latest, costs] = await Promise.all([
    lastDays(30),
    prisma.aiEdit.findMany({
      where: { status: { in: ['failed', 'ready', 'working', 'check'] } }, orderBy: { createdAt: 'desc' }, take: 30,
      select: { id: true, userId: true, title: true, status: true, step: true, error: true, cost: true, credits: true, charged: true, free: true, createdAt: true },
    }),
    settings.liteModel === LUNE ? checkLune() : checkModel(settings.liteModel), checkModel(settings.watchModel), checkModel(settings.planModel),
    prisma.aiRequest.findMany({ where: { createdAt: { gte: month } }, orderBy: { createdAt: 'desc' }, take: 20_000, select: { status: true, cost: true, credits: true, free: true, model: true, read: true, again: true, userId: true } }),
    // (what people wrote stays theirs: only how it went)
    prisma.aiRequest.findMany({ orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, status: true, model: true, rounds: true, changed: true, cost: true, credits: true, free: true, error: true, createdAt: true } }),
    getCosts(),
  ]);
  const sum = (list, k) => list.reduce((n, r) => n + (r[k] || 0), 0);
  const assistant = Object.values(Object.groupBy(asked, (r) => r.model || '')).map((list) => ({
    model: list[0].model || 'none', requests: list.length, failed: list.filter((r) => r.status === 'failed').length, free: list.filter((r) => r.free).length, dollars: sum(list, 'cost'), credits: sum(list, 'credits'),
    paidDollars: sum(list.filter((r) => r.credits > 0), 'cost'), again: sum(list, 'read') ? sum(list, 'again') / sum(list, 'read') : 0,
  }));
  res.json({ settings, defaults: DEFAULT_AI_EDITOR, hasKey: hasGemini(), today: dayOf(), days, recent, assistant, users: new Set(asked.map((r) => r.userId)).size, latest, usdToInr: costs.usdToInr, models: { lite, watch, plan } });
});

router.put('/', async (req, res) => res.json({ settings: await saveAiEditor(req.body) }));

export default router;
