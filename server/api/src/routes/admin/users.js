import { Router } from 'express';
import { z } from 'zod';
import { BILLING_CYCLES, GST_STATES, isValidGstin } from '@framity/shared';
import { prisma } from '../../db.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { rememberGrant } from '../../lib/accounts.js';
import { currentUsage, listPlans, storageUsage } from '../../lib/plans.js';
import { deleteProjectFiles } from '../../lib/projects.js';
import { deleteKeys, deletePrefix, userPrefix } from '../../lib/s3.js';
import { storageKeysOf } from '../../lib/storage.js';

const router = Router();

const listFields = {
  id: true,
  email: true,
  name: true,
  role: true,
  status: true,
  plan: true,
  planExpiresAt: true,
  trialEndsAt: true,
  billingCycle: true,
  creditsUsed: true,
  bonusCredits: true,
  topupCredits: true,
  usageResetAt: true,
  lastLoginAt: true,
  createdAt: true,
  billingName: true,
  billingGstin: true,
  billingState: true,
  billingAddress: true,
  phone: true,
  _count: { select: { projects: true } },
};

// ?q=search&plan=starter&role=user&status=active&page=1
router.get('/', async (req, res) => {
  const { q, plan, role, status } = req.query;
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const pageSize = 25;

  const where = {};
  if (typeof q === 'string' && q.trim()) {
    const term = q.trim().slice(0, 100);
    where.OR = [
      { email: { contains: term, mode: 'insensitive' } },
      { name: { contains: term, mode: 'insensitive' } },
      { billingName: { contains: term, mode: 'insensitive' } },
    ];
  }
  if (typeof plan === 'string' && plan) where.plan = plan;
  if (typeof role === 'string' && role) where.role = role;
  if (typeof status === 'string' && status) where.status = status;

  const [users, total] = await Promise.all([
    prisma.user.findMany({ where, select: listFields, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
    prisma.user.count({ where }),
  ]);
  res.json({ users, total, page, pageSize });
});

router.get('/:id', async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.params.id }, select: listFields });
  if (!user) throw notFound('User not found');

  const [usage, projects, invoices] = await Promise.all([
    currentUsage(user.id),
    prisma.project.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { id: true, title: true, status: true, duration: true, createdAt: true },
    }),
    prisma.invoice.findMany({
      where: { userId: user.id },
      orderBy: { issuedAt: 'desc' },
      select: { id: true, number: true, status: true, total: true, planName: true, cycle: true, issuedAt: true },
    }),
  ]);
  const storage = await storageUsage(user.id, usage.plan);
  res.json({ user, usage: { used: usage.used, limit: usage.limit, trial: usage.trial }, storage, projects, invoices });
});

const stateCodes = GST_STATES.map((s) => s.code);
const optionalText = (max) => z.string().trim().max(max).nullable().optional();

const updateSchema = z.object({
  name: optionalText(80),
  plan: z.string().optional(),
  planExpiresAt: z.string().datetime({ offset: true }).or(z.literal('')).nullable().optional(),
  trialEndsAt: z.string().datetime({ offset: true }).nullable().optional(),
  billingCycle: z.enum(BILLING_CYCLES).nullable().optional(),
  role: z.enum(['user', 'admin']).optional(),
  status: z.enum(['active', 'suspended']).optional(),
  resetUsage: z.boolean().optional(),
  bonusCredits: z.number().min(0).max(100000).optional(),
  topupCredits: z.number().min(0).max(100000).optional(), // bought credits left
  billingName: optionalText(120),
  billingGstin: optionalText(15),
  billingState: z.string().nullable().optional(),
  billingAddress: optionalText(400),
  phone: optionalText(20),
});

router.patch('/:id', async (req, res) => {
  const body = updateSchema.parse(req.body ?? {});
  const isSelf = req.params.id === req.user.id;

  if (isSelf && body.role === 'user') throw badRequest("You can't remove your own admin role. Ask another admin.");
  if (isSelf && body.status === 'suspended') throw badRequest("You can't suspend your own account.");
  if (body.plan !== undefined && !(await listPlans()).some((p) => p.code === body.plan)) throw badRequest('Unknown plan');
  if (body.billingGstin && !isValidGstin(body.billingGstin)) throw badRequest('That GSTIN does not look valid');
  if (body.billingState && !stateCodes.includes(body.billingState)) throw badRequest('Unknown state');

  const data = {};
  for (const key of ['name', 'role', 'status', 'billingCycle', 'billingName', 'billingAddress', 'phone', 'bonusCredits', 'topupCredits']) {
    if (body[key] !== undefined) data[key] = body[key] === '' ? null : body[key];
  }
  if (body.billingState !== undefined) data.billingState = body.billingState || null;
  if (body.billingGstin !== undefined) {
    data.billingGstin = body.billingGstin ? body.billingGstin.toUpperCase() : null;
    // the first two digits of a GSTIN are the state code
    if (data.billingGstin && !data.billingState) data.billingState = data.billingGstin.slice(0, 2);
  }
  if (body.plan !== undefined) {
    data.plan = body.plan;
    if (body.plan === 'free') {
      data.planExpiresAt = null;
      data.billingCycle = null;
    }
  }
  if (body.planExpiresAt !== undefined && body.plan !== 'free') {
    data.planExpiresAt = body.planExpiresAt ? new Date(body.planExpiresAt) : null;
  }
  if (body.trialEndsAt) data.trialEndsAt = new Date(body.trialEndsAt);
  if (body.plan && body.plan !== 'free') {
    const current = await prisma.user.findUnique({ where: { id: req.params.id }, select: { plan: true } });
    if (current?.plan === 'free') body.resetUsage = true; // free credits don't carry over
  }
  if (body.resetUsage) {
    data.creditsUsed = 0;
    data.usageResetAt = new Date();
  }

  const user = await prisma.user.update({ where: { id: req.params.id }, data, select: listFields });
  res.json({ user });
});

// Deletes the account, its projects and their files. Invoices are kept for the tax records.
router.delete('/:id', async (req, res) => {
  if (req.params.id === req.user.id) throw badRequest("You can't delete your own account.");

  const user = await prisma.user.findUnique({ where: { id: req.params.id }, select: { id: true, email: true } });
  if (!user) throw notFound('User not found');
  await rememberGrant(user.email);

  const projects = await prisma.project.findMany({ where: { userId: user.id }, include: { jobs: true } });
  const studioMedia = await prisma.studioMedia.findMany({ where: { userId: user.id }, select: { key: true } });
  const brandAssets = await prisma.brandAsset.findMany({ where: { userId: user.id }, select: { key: true } });
  const storageKeys = await storageKeysOf(user.id);
  // Storage rows hang off folders, so they go explicitly rather than through two cascades
  await prisma.storageFile.deleteMany({ where: { userId: user.id } });
  // drop the rows first so shared files (duplicated projects) aren't counted as still in use
  await prisma.user.delete({ where: { id: user.id } });
  await prisma.emailToken.deleteMany({ where: { userId: user.id } }).catch(() => {});
  for (const project of projects) {
    await deleteProjectFiles(project, project.jobs).catch((err) => console.error('admin delete user: S3 cleanup failed', err.message));
  }
  await deleteKeys([...studioMedia.map((m) => m.key), ...brandAssets.map((a) => a.key), ...storageKeys]);
  // and whatever else is left in the user's own folder (outputs, half-finished uploads)
  await deletePrefix(userPrefix(user.id)).catch((err) => console.error('admin delete user: folder cleanup failed', err.message));
  res.json({ ok: true });
});

export default router;
