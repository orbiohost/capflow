// Admin -> AI Editor: on or off, the models, prices in minutes, the daily limit, and what it cost.
import { Router } from 'express';
import { checkModel, hasGemini } from '../../lib/ai/gemini.js';
import { dayOf, lastDays } from '../../lib/ai/spend.js';
import { prisma } from '../../db.js';
import { DEFAULT_AI_EDITOR, getAiEditor, saveAiEditor } from '../../lib/settings.js';

const router = Router();

router.get('/', async (_req, res) => {
  const settings = await getAiEditor();
  const [days, recent, watch, plan] = await Promise.all([
    lastDays(30),
    prisma.aiEdit.findMany({
      where: { status: { in: ['failed', 'ready', 'working', 'check'] } }, orderBy: { createdAt: 'desc' }, take: 30,
      select: { id: true, userId: true, title: true, status: true, step: true, error: true, cost: true, minutes: true, charged: true, free: true, createdAt: true },
    }),
    checkModel(settings.watchModel), checkModel(settings.planModel),
  ]);
  res.json({ settings, defaults: DEFAULT_AI_EDITOR, hasKey: hasGemini(), today: dayOf(), days, recent, models: { watch, plan } });
});

router.put('/', async (req, res) => res.json({ settings: await saveAiEditor(req.body) }));

export default router;
