import { Router } from 'express';
import { fixedMonthlyCost, CAPTION_CREDITS_PER_MINUTE, minuteCost, planEconomics } from '@framity/shared';
import { prisma } from '../../db.js';
import { checkCueito, cueitoKey, defaultSpeechModel } from '../../lib/cueito.js';
import { badRequest } from '../../lib/errors.js';
import {
  DEFAULT_DOWNLOADER,
  getDownloaderHealth,
  getDownloaderSettings,
  maxQualityFor,
  QUALITY_STEPS,
  requestDownloaderTest,
  saveDownloaderSettings,
  SITES,
  takeDownImport,
} from '../../lib/imports.js';
import { listPlans } from '../../lib/plans.js';
import { bucketSize } from '../../lib/s3.js';
import {
  DEFAULT_TRANSCRIPTION,
  getBilling,
  getCosts,
  getSite,
  getTranscription,
  getTranscriptionStatus,
  saveSite,
  saveTranscription,
} from '../../lib/settings.js';
import aiRoutes from './ai.js';
import aiSkillRoutes from './aiSkills.js';
import billingRoutes from './billing.js';
import designRoutes from './designs.js';
import planRoutes from './plans.js';
import reelTemplateRoutes from './reelTemplates.js';
import userRoutes from './users.js';

const router = Router();

router.use('/users', userRoutes);
router.use('/ai', aiRoutes);
router.use('/ai-skills', aiSkillRoutes);
router.use('/plans', planRoutes);
router.use('/designs', designRoutes);
router.use('/reel-templates', reelTemplateRoutes);
router.use(billingRoutes); // /settings, /invoices, /gst

// Video downloader: on for everyone, or only for chosen accounts while it is tried out; and a
// switch per site. Also the downloads that failed lately and how much was downloaded today.
const downloaderInfo = async (query = '') => {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [settings, failed, today, health, plans, recent, billing] = await Promise.all([
    getDownloaderSettings(),
    prisma.importJob.findMany({
      where: { status: 'failed', updatedAt: { gt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } },
      orderBy: { updatedAt: 'desc' },
      take: 50,
      select: { id: true, userId: true, url: true, site: true, errorMessage: true, updatedAt: true },
    }),
    prisma.importJob.aggregate({ where: { status: 'done', updatedAt: { gt: since } }, _sum: { bytes: true }, _count: true }),
    getDownloaderHealth(),
    listPlans(),
    prisma.importJob.findMany({
      where: { status: { in: ['done', 'removed'] }, ...(query ? { OR: [{ url: { contains: query } }, { title: { contains: query, mode: 'insensitive' } }] } : {}) },
      orderBy: { updatedAt: 'desc' },
      take: 50,
      select: { id: true, userId: true, url: true, site: true, title: true, destination: true, bytes: true, status: true, updatedAt: true },
    }),
    getBilling(),
  ]);
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set([...failed, ...recent].map((j) => j.userId))] } },
    select: { id: true, email: true },
  });
  const emailOf = new Map(users.map((u) => [u.id, u.email]));
  const withEmail = (j) => ({ ...j, email: emailOf.get(j.userId) || null });
  return {
    settings,
    defaults: DEFAULT_DOWNLOADER,
    sites: Object.entries(SITES).map(([id, s]) => ({ id, name: s.name })),
    failed: failed.map(withEmail),
    recent: recent.map(withEmail),
    today: { count: today._count, bytes: today._sum.bytes || 0 },
    health,
    qualitySteps: QUALITY_STEPS,
    billingEmail: billing.email || '',
    // each plan's best quality without an override (follows its export resolution)
    plans: plans.map((p) => ({ code: p.code, name: p.name, defaultQuality: maxQualityFor(p) })),
  };
};
const cleanQuery = (q) => String(q ?? '').trim().slice(0, 200);
router.get('/downloader', async (req, res) => res.json(await downloaderInfo(cleanQuery(req.query.q))));
// test every site's link now, instead of waiting for the daily run
router.post('/downloader/test', async (_req, res) => res.json({ health: await requestDownloaderTest() }));
// a copyright complaint: the file goes from S3, Storage and any project that took it
router.post('/downloader/jobs/:id/remove', async (req, res) => {
  const job = await prisma.importJob.findUnique({ where: { id: String(req.params.id) } });
  if (!job) throw badRequest('This download is not in the list any more.');
  await takeDownImport(job);
  res.json(await downloaderInfo(cleanQuery(req.query.q)));
});
router.put('/downloader', async (req, res) => {
  await saveDownloaderSettings(req.body ?? {});
  res.json(await downloaderInfo());
});

// Customization: public site content (hero video, ...)
router.get('/customization', async (_req, res) => res.json({ site: await getSite() }));
router.put('/customization', async (req, res) => res.json({ site: await saveSite(req.body) }));

// Transcription: provider order, fallback, models, speed. The worker reads it on every job.
const transcriptionInfo = async () => {
  const [settings, status] = await Promise.all([getTranscription(), getTranscriptionStatus()]);
  // asked now, not when the worker started: a wrong model name shows right after Save
  const wapi = await checkCueito(settings.wapiModel || defaultSpeechModel());
  return { settings, defaults: DEFAULT_TRANSCRIPTION, status, wapi: { ...wapi, defaultModel: defaultSpeechModel() }, wapiKeySet: Boolean(cueitoKey()) };
};
router.get('/transcription', async (_req, res) => res.json(await transcriptionInfo()));
router.put('/transcription', async (req, res) => {
  await saveTranscription(req.body);
  res.json(await transcriptionInfo());
});

// Listing the whole bucket is slow, so the overview reuses the number for a while
let storageCache = { mb: 0, at: 0 };
async function storageMb() {
  if (Date.now() - storageCache.at > 10 * 60 * 1000) {
    const bytes = await bucketSize().catch(() => 0);
    storageCache = { mb: Math.round((bytes / 1024 / 1024) * 10) / 10, at: Date.now() };
  }
  return storageCache.mb;
}

const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

router.get('/overview', async (_req, res) => {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);

  const freeUsers = await prisma.user.count({ where: { role: 'user', plan: 'free' } });

  const [plans, costs, userCount, newUsers, suspended, payingUsers, usageRows, paidInvoices, unpaidInvoices, jobGroups, recentUsers, aiDays, aiCredits] =
    await Promise.all([
      listPlans(),
      getCosts(),
      prisma.user.count({ where: { role: 'user' } }),
      prisma.user.count({ where: { role: 'user', createdAt: { gte: monthStart } } }),
      prisma.user.count({ where: { status: 'suspended' } }),
      prisma.user.findMany({ where: { role: 'user', plan: { not: 'free' } }, select: { plan: true, billingCycle: true } }),
      prisma.user.findMany({
        where: { usageResetAt: { gte: monthStart }, creditsUsed: { gt: 0 } },
        select: { plan: true, creditsUsed: true },
      }),
      prisma.invoice.findMany({
        where: { status: 'paid', paidAt: { gte: sixMonthsAgo } },
        select: { paidAt: true, taxableValue: true, cgst: true, sgst: true, igst: true, total: true },
      }),
      prisma.invoice.aggregate({ where: { status: 'unpaid' }, _sum: { total: true }, _count: true }),
      prisma.job.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.user.findMany({
        where: { role: 'user' },
        orderBy: { createdAt: 'desc' },
        take: 6,
        select: { id: true, email: true, name: true, plan: true, createdAt: true },
      }),
      prisma.aiSpend.aggregate({ where: { id: { gte: `${monthKey(now)}-01` } }, _sum: { dollars: true } }),
      prisma.usageEvent.aggregate({ where: { createdAt: { gte: monthStart }, kind: { startsWith: 'ai-' } }, _sum: { credits: true } }),
    ]);

  const planByCode = Object.fromEntries(plans.map((p) => [p.code, p]));

  // MRR from current subscribers; yearly plans count as a twelfth
  let mrr = 0;
  const subscribers = {};
  for (const u of payingUsers) {
    const plan = planByCode[u.plan];
    if (!plan) continue;
    mrr += planEconomics(plan, costs, u.billingCycle === 'yearly' ? 'yearly' : 'monthly').price;
    subscribers[u.plan] = (subscribers[u.plan] || 0) + 1;
  }
  const planBreakdown = plans.map((p) => ({
    code: p.code,
    name: p.name,
    users: p.code === 'free' ? userCount - payingUsers.length : subscribers[p.code] || 0,
  }));

  // revenue by month for the chart
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({ month: monthKey(d), revenue: 0, gst: 0, invoices: 0 });
  }
  for (const inv of paidInvoices) {
    const row = months.find((m) => m.month === monthKey(new Date(inv.paidAt)));
    if (!row) continue;
    row.revenue += inv.taxableValue;
    row.gst += inv.cgst + inv.sgst + inv.igst;
    row.invoices += 1;
  }
  const thisMonth = months[months.length - 1];

  // what this month's processing has cost so far
  const perCredit = minuteCost(costs).total / CAPTION_CREDITS_PER_MINUTE;
  const creditsUsed = usageRows.reduce((sum, u) => sum + (u.creditsUsed || 0), 0);
  const freeCredits = usageRows.filter((u) => u.plan === 'free').reduce((sum, u) => sum + (u.creditsUsed || 0), 0);
  // credits the AI used are not captions: they cost what Google asked for them
  const ai = { credits: aiCredits._sum.credits || 0, cost: (aiDays._sum.dollars || 0) * costs.usdToInr };
  const variableCost = Math.max(0, creditsUsed - ai.credits) * perCredit + ai.cost;
  const fixedCost = fixedMonthlyCost(costs);

  const jobs = Object.fromEntries(jobGroups.map((g) => [g.status, g._count._all]));

  res.json({
    overview: {
      users: { total: userCount, newThisMonth: newUsers, paying: payingUsers.length, suspended, free: freeUsers },
      mrr,
      arr: mrr * 12,
      revenueThisMonth: thisMonth.revenue,
      gstThisMonth: thisMonth.gst,
      unpaid: { count: unpaidInvoices._count, total: unpaidInvoices._sum.total || 0 },
      months,
      planBreakdown,
      usage: { credits: creditsUsed, freeCredits, perCredit, variableCost, fixedCost, ai },
      profitThisMonth: thisMonth.revenue - variableCost - fixedCost,
      jobs,
      storageMb: await storageMb(),
      recentUsers,
    },
  });
});

// Recent jobs across all users. ?status=failed&type=render
router.get('/jobs', async (req, res) => {
  const where = {};
  if (typeof req.query.status === 'string' && req.query.status) where.status = req.query.status;
  if (typeof req.query.type === 'string' && req.query.type) where.type = req.query.type;

  const jobs = await prisma.job.findMany({
    where,
    take: 100,
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      type: true,
      status: true,
      progress: true,
      errorMessage: true,
      log: true,
      attempts: true,
      createdAt: true,
      updatedAt: true,
      project: { select: { id: true, title: true, duration: true, user: { select: { id: true, email: true } } } },
    },
  });
  res.json({ jobs });
});

// Put a job back in the queue
router.post('/jobs/:id/retry', async (req, res) => {
  const job = await prisma.job.findUnique({ where: { id: req.params.id } });
  if (!job) throw badRequest('Job not found');
  if (job.status === 'processing') throw badRequest('This job is running right now');

  const updated = await prisma.job.update({
    where: { id: job.id },
    data: { status: 'queued', progress: 0, errorMessage: null, attempts: 0 },
  });
  res.json({ job: updated });
});

export default router;
