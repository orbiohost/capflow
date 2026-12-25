import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { HttpError } from '../lib/errors.js';
import { downloaderAllowed } from '../lib/imports.js';
import { currentUsage, storageUsage, trialEndFor } from '../lib/plans.js';
import { hit, rateLimit } from '../lib/rate-limit.js';
import { endSession, startSession } from '../lib/session.js';
import { getAiEditor, getSite } from '../lib/settings.js';
import { hasGemini } from '../lib/ai/gemini.js';

const router = Router();

const FIFTEEN_MIN = 15 * 60 * 1000;

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80, 'Name is too long'),
  email: z.string().trim().toLowerCase().max(254).email('Invalid email address'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(72, 'Password must be at most 72 characters') // bcrypt ignores anything past 72 bytes
    .refine((p) => /[a-zA-Z]/.test(p) && /\d/.test(p), 'Password must contain letters and numbers'),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().min(1).max(200),
});

// Used when the email doesn't exist, so a failed login takes the same time either way
// and nobody can tell which emails are registered.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

const toPublic = ({ id, email, name, role, plan, avatar }) => ({ id, email, name, role, plan, avatar: avatar ?? null });

const isAdminEmail = (email) => config.adminEmails.includes(email);

router.get('/me', async (req, res) => {
  if (!req.user) return res.json({ user: null });
  const usage = await currentUsage(req.user.id);
  const storage = usage && (await storageUsage(req.user.id, usage.plan)); // bytes, for the sidebar meter
  res.json({
    // tools switched on for this account (Tools in the sidebar)
    user: { ...toPublic(req.user), features: { downloader: await downloaderAllowed(req.user, null, req).catch(() => false), aiEditor: hasGemini() && (req.user.role === 'admin' || (await getAiEditor()).enabled) } },
    usage: usage && {
      used: usage.used,
      limit: usage.limit,
      planName: usage.plan.name,
      planCode: usage.plan.code,
      trial: usage.trial,
      oneTime: usage.oneTime,
      storage: { used: storage.used, limit: storage.limit },
    },
  });
});

router.post(
  '/register',
  rateLimit({ name: 'register', limit: 5, windowMs: FIFTEEN_MIN, message: 'Too many sign-ups. Try again later.' }),
  async (req, res) => {
    const { name, email, password } = registerSchema.parse(req.body ?? {});

    // Admin -> Website can pause sign-ups; admins listed in ADMIN_EMAILS can always join
    const { signups } = await getSite();
    if (!signups.open && !isAdminEmail(email)) throw new HttpError(403, signups.closedMessage);

    if (await prisma.user.findUnique({ where: { email } })) {
      throw new HttpError(409, 'An account with this email already exists');
    }

    const user = await prisma.user.create({
      data: {
        name,
        email,
        passwordHash: await bcrypt.hash(password, 12),
        role: isAdminEmail(email) ? 'admin' : 'user',
        plan: 'free',
        trialEndsAt: await trialEndFor(),
        lastLoginAt: new Date(),
      },
    });

    startSession(res, user.id);
    res.status(201).json({ user: toPublic(user) });
  },
);

router.post('/login', async (req, res) => {
  const { email, password } = loginSchema.parse(req.body ?? {});

  const allowed =
    hit(`login-ip:${req.ip}`, 30, FIFTEEN_MIN) && hit(`login-account:${email}`, 8, FIFTEEN_MIN);
  if (!allowed) throw new HttpError(429, 'Too many login attempts. Please wait 15 minutes.');

  const user = await prisma.user.findUnique({ where: { email } });
  const ok = await bcrypt.compare(password, user?.passwordHash || DUMMY_HASH);
  if (!user || !user.passwordHash || !ok) throw new HttpError(401, 'Invalid email or password');
  if (user.status === 'suspended') {
    throw new HttpError(403, 'This account has been suspended. Please contact support.');
  }

  const data = { lastLoginAt: new Date() };
  if (isAdminEmail(email) && user.role !== 'admin') data.role = 'admin';
  const updated = await prisma.user.update({ where: { id: user.id }, data });

  startSession(res, user.id, user.sessionVersion);
  res.json({ user: toPublic(updated) });
});

router.post('/logout', (_req, res) => {
  endSession(res);
  res.json({ ok: true });
});

export default router;
