import { Router } from 'express';
import { z } from 'zod';
import { RESOLUTIONS, S3_MAX_OBJECT_MB } from '@framity/shared';
import { prisma } from '../../db.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { clearPlanCache, listPlans } from '../../lib/plans.js';

const router = Router();

const planSchema = z.object({
  name: z.string().trim().min(1).max(40),
  category: z.string().trim().max(60).nullable().optional(),
  tagline: z.string().trim().max(120).nullable().optional(),
  priceMonthly: z.number().min(0).max(1_000_000),
  priceYearly: z.number().min(0).max(10_000_000),
  creditsPerMonth: z.number().int().min(0).max(1_000_000),
  aiModels: z.enum(['lite', 'all']).optional(),
  trialDays: z.number().int().min(1).max(365).nullable().optional(),
  // plans no longer limit the size of one file (only their storage does): always saved as 0
  maxUploadMb: z
    .number()
    .int()
    .min(0)
    .max(S3_MAX_OBJECT_MB)
    .optional()
    .transform(() => 0),
  // storage a user may keep at once, at least 50 MB, at most 100 TB
  storageMb: z.number().int().min(50).max(100 * 1024 * 1024),
  // 0 = keep videos until the user deletes them
  retentionDays: z.number().int().min(0).max(3650),
  maxResolution: z.enum(RESOLUTIONS),
  watermark: z.boolean(),
  transparentExport: z.boolean(),
  features: z.array(z.string().trim().min(1).max(120)).max(15),
  isActive: z.boolean(),
  isFeatured: z.boolean(),
  sortOrder: z.number().int().min(0).max(100),
});

router.get('/', async (_req, res) => {
  const [plans, counts] = await Promise.all([
    listPlans(),
    prisma.user.groupBy({ by: ['plan'], where: { role: 'user' }, _count: { _all: true } }),
  ]);
  const users = Object.fromEntries(counts.map((c) => [c.plan, c._count._all]));
  res.json({ plans: plans.map((p) => ({ ...p, users: users[p.code] || 0 })) });
});

router.post('/', async (req, res) => {
  const code = z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{2,20}$/, 'Code must be 2-20 lowercase letters, numbers or dashes')
    .parse(req.body?.code);
  const data = planSchema.parse(req.body ?? {});
  if (await prisma.plan.findUnique({ where: { code } })) throw badRequest('A plan with this code already exists');

  const plan = await prisma.plan.create({ data: { ...data, code, trialDays: null } });
  clearPlanCache();
  res.status(201).json({ plan });
});

// The code can't change: it is what users and invoices point at
router.patch('/:id', async (req, res) => {
  const existing = await prisma.plan.findUnique({ where: { id: req.params.id } });
  if (!existing) throw notFound('Plan not found');

  const data = planSchema.partial().parse(req.body ?? {});
  if (existing.code === 'free') {
    // everyone falls back to free, so it has to stay free and available
    data.priceMonthly = 0;
    data.priceYearly = 0;
    data.isActive = true;
    // trialDays: null = free forever, a number = a time-limited trial
  } else {
    data.trialDays = null; // only the free plan is a trial
  }
  const plan = await prisma.plan.update({ where: { id: existing.id }, data });
  clearPlanCache();
  res.json({ plan });
});

router.delete('/:id', async (req, res) => {
  const plan = await prisma.plan.findUnique({ where: { id: req.params.id } });
  if (!plan) throw notFound('Plan not found');
  if (plan.code === 'free') throw badRequest("The free plan can't be deleted");

  const users = await prisma.user.count({ where: { plan: plan.code } });
  if (users) throw badRequest(`${users} user(s) are on this plan. Move them first, or just mark the plan inactive.`);

  await prisma.plan.delete({ where: { id: plan.id } });
  clearPlanCache();
  res.json({ ok: true, plans: await listPlans() });
});

export default router;
