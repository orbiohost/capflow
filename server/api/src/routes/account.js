// The signed-in user's own account: profile, password, usage history, closing the account.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db.js';
import { badRequest, HttpError } from '../lib/errors.js';
import { currentUsage, storageUsage } from '../lib/plans.js';
import { newPassword as passwordRule, rememberGrant } from '../lib/accounts.js';
import { requireVerified } from '../middleware/auth.js';
import { deleteProjectFiles } from '../lib/projects.js';
import { rateLimit } from '../lib/rate-limit.js';
import { endSession, startSession } from '../lib/session.js';
import { deleteKeys, deletePrefix, userPrefix } from '../lib/s3.js';
import { storageKeysOf } from '../lib/storage.js';
import { cleanScopes, issueToken, listConnections, revokeToken, setView } from '../lib/mcp/tokens.js';

const router = Router();

const DAY = 24 * 60 * 60 * 1000;

const profileFields = {
  id: true,
  email: true,
  name: true,
  plan: true,
  role: true,
  createdAt: true,
  lastLoginAt: true,
  planExpiresAt: true,
  billingCycle: true,
  avatar: true,
};

// ids of the built-in vector avatars (drawn by the client)
const SHAPE = /^shape:[a-z0-9-]{1,32}$/;
const MAX_PHOTO = 512 * 1024;

// what the bytes really are, whatever the data URL claims
function imageType(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

router.get('/', async (req, res) => {
  const [profile, projects, exports] = await Promise.all([
    prisma.user.findUnique({ where: { id: req.user.id }, select: { ...profileFields, passwordHash: true, googleId: true } }),
    prisma.project.count({ where: { userId: req.user.id } }),
    prisma.job.count({ where: { type: 'render', status: 'completed', project: { userId: req.user.id } } }),
  ]);
  const { passwordHash, googleId, ...rest } = profile;
  res.json({ profile: rest, signIn: { password: !!passwordHash, google: !!googleId }, stats: { projects, exports } });
});

router.patch('/profile', async (req, res) => {
  const data = z
    .object({
      name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80, 'Name is too long').optional(),
      // a built-in shape, or null for initials; photos go through PUT /avatar
      avatar: z.string().regex(SHAPE, 'Unknown avatar').nullable().optional(),
    })
    .parse(req.body ?? {});
  if (data.avatar !== undefined) data.avatarImage = null;
  const profile = await prisma.user.update({ where: { id: req.user.id }, data, select: profileFields });
  res.json({ profile });
});

// Profile photo, sent as a data URL. The browser already crops and shrinks it to 256px.
router.put('/avatar', rateLimit({ name: 'avatar', limit: 20, windowMs: 15 * 60 * 1000, keyFn: (req) => req.user.id }), async (req, res) => {
  const { image } = z.object({ image: z.string().max(MAX_PHOTO * 1.4) }).parse(req.body ?? {});
  const match = /^data:image\/[a-z]+;base64,([A-Za-z0-9+/=]+)$/.exec(image);
  if (!match) throw badRequest('Upload a JPG, PNG or WebP image');
  const bytes = Buffer.from(match[1], 'base64');
  if (!bytes.length || bytes.length > MAX_PHOTO) throw badRequest('That image is too large');
  if (!imageType(bytes)) throw badRequest('Upload a JPG, PNG or WebP image');

  const profile = await prisma.user.update({
    where: { id: req.user.id },
    data: { avatar: `photo:${Date.now()}`, avatarImage: bytes },
    select: profileFields,
  });
  res.json({ profile });
});

router.get('/avatar', async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { avatarImage: true } });
  const bytes = user?.avatarImage ? Buffer.from(user.avatarImage) : null;
  if (!bytes) throw new HttpError(404, 'No profile photo');
  // the URL carries the upload time (?v=), so a cached copy is never stale
  res.set('Content-Type', imageType(bytes) || 'application/octet-stream');
  res.set('Cache-Control', 'private, max-age=31536000, immutable');
  res.send(bytes);
});

// Signs out every other browser and device; this one gets a fresh session.
router.post('/sessions/revoke', async (req, res) => {
  const user = await prisma.user.update({
    where: { id: req.user.id },
    data: { sessionVersion: (req.user.sessionVersion || 0) + 1 },
    select: { sessionVersion: true },
  });
  startSession(res, req.user.id, user.sessionVersion);
  res.json({ ok: true });
});

const passwordSchema = z.object({
  currentPassword: z.string().max(200).default(''), // empty: an account that only used Google so far
  newPassword: passwordRule,
});

// a wrong current password is a guess, so it gets the same treatment as a failed login
const passwordLimit = rateLimit({
  name: 'password',
  limit: 10,
  windowMs: 15 * 60 * 1000,
  keyFn: (req) => req.user.id,
  message: 'Too many attempts. Please wait 15 minutes.',
});

// Without a password there is nothing to ask for: then they must have logged in (with Google) a moment ago
function freshLogin(req) {
  if (Date.now() - req.loggedInAt > 15 * 60 * 1000) throw new HttpError(403, 'For your safety, log out and in again with Google first, then try again.', { code: 'LOGIN_AGAIN' });
}

router.post('/password', passwordLimit, async (req, res) => {
  const { currentPassword, newPassword } = passwordSchema.parse(req.body ?? {});
  const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { passwordHash: true } });
  if (!user.passwordHash) freshLogin(req);
  else if (!(await bcrypt.compare(currentPassword, user.passwordHash))) throw badRequest('Your current password is not correct');
  if (currentPassword === newPassword) throw badRequest('The new password is the same as the old one');

  // the other devices have to log in again
  const { sessionVersion } = await prisma.user.update({
    where: { id: req.user.id },
    data: { passwordHash: await bcrypt.hash(newPassword, 12), sessionVersion: (req.user.sessionVersion || 0) + 1 },
    select: { sessionVersion: true },
  });
  startSession(res, req.user.id, sessionVersion);
  res.json({ ok: true });
});

// Where the credits went. ?days=30 (max 365) for the chart; the list is the latest 100 charges.
// ?tz is the browser's getTimezoneOffset(), so days split at the user's own midnight, not UTC's.
router.get('/usage', async (req, res) => {
  const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 7), 365);
  const tz = Math.min(Math.max(parseInt(req.query.tz, 10) || 0, -14 * 60), 14 * 60) * 60 * 1000;
  // local calendar day of a moment, as YYYY-MM-DD
  const dayOf = (t) => new Date(t - tz).toISOString().slice(0, 10);
  const todayStart = Date.parse(`${dayOf(Date.now())}T00:00:00Z`) + tz;
  const since = new Date(todayStart - (days - 1) * DAY);

  const [usage, events] = await Promise.all([
    currentUsage(req.user.id),
    // every charge in the range feeds the chart, not just the ones the list shows
    prisma.usageEvent.findMany({
      where: { userId: req.user.id, createdAt: { gte: since } },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  const byDay = new Map();
  for (const e of events) {
    const key = dayOf(e.createdAt.getTime());
    byDay.set(key, (byDay.get(key) || 0) + (e.credits || 0));
  }
  const daily = [];
  for (let i = days - 1; i >= 0; i--) {
    const key = dayOf(todayStart - i * DAY + DAY / 2); // midday, so a DST shift can't skip a day
    daily.push({ date: key, credits: Math.round((byDay.get(key) || 0) * 100) / 100 });
  }

  res.json({
    plan: { code: usage.plan.code, name: usage.plan.name, creditsPerMonth: usage.plan.creditsPerMonth, retentionDays: usage.plan.retentionDays ?? null },
    usage: { used: usage.used, limit: usage.limit, remaining: usage.remaining, topup: usage.topup },
    storage: await storageUsage(req.user.id, usage.plan), // bytes
    trial: usage.trial,
    resetsAt: usage.trial || usage.oneTime ? null : firstOfNextMonth(),
    oneTime: usage.oneTime,
    daily,
    eventCount: events.length,
    events: events.slice(0, 100).map(({ id, projectId, projectTitle, kind, model, credits, createdAt }) => ({
      id,
      projectId,
      projectTitle,
      kind,
      model,
      credits,
      createdAt,
    })),
  });
});

function firstOfNextMonth() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + 1, 1);
}

// Closes the account for good. Needs the password and the word DELETE typed out.
// Projects and files go; invoices stay (tax records) but are no longer tied to a login.
router.delete('/', passwordLimit, async (req, res) => {
  const { password } = z
    .object({ password: z.string().max(200).default(''), confirm: z.literal('DELETE', { message: 'Type DELETE to confirm' }) })
    .parse(req.body ?? {});
  if (req.user.role === 'admin') throw new HttpError(403, 'Admin accounts can only be removed by another admin.');

  const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { id: true, email: true, passwordHash: true } });
  if (!user.passwordHash) freshLogin(req);
  else if (!(await bcrypt.compare(password, user.passwordHash))) throw badRequest('Your password is not correct');
  await rememberGrant(user.email);

  const projects = await prisma.project.findMany({ where: { userId: user.id }, include: { jobs: true } });
  const studioMedia = await prisma.studioMedia.findMany({ where: { userId: user.id }, select: { key: true } });
  const brandAssets = await prisma.brandAsset.findMany({ where: { userId: user.id }, select: { key: true } });
  const storageKeys = await storageKeysOf(user.id);
  // Storage rows hang off folders, so they go explicitly rather than through two cascades
  await prisma.storageFile.deleteMany({ where: { userId: user.id } });
  // drop the rows first so shared files (duplicated projects) aren't counted as still in use
  await prisma.user.delete({ where: { id: user.id } });
  await prisma.usageEvent.deleteMany({ where: { userId: user.id } }).catch(() => {});
  await prisma.emailToken.deleteMany({ where: { userId: user.id } }).catch(() => {});
  // what they wrote to the AI Editor and the Assistant
  await Promise.allSettled([prisma.aiRequest.deleteMany({ where: { userId: user.id } }), prisma.aiEdit.deleteMany({ where: { userId: user.id } }), prisma.aiProfile.deleteMany({ where: { id: user.id } })]);
  for (const project of projects) {
    await deleteProjectFiles(project, project.jobs).catch((err) => console.error('delete account: S3 cleanup failed', err.message));
  }

  await deleteKeys([...studioMedia.map((m) => m.key), ...brandAssets.map((a) => a.key), ...storageKeys]);
  // and whatever else is left in the account's own folder (outputs, half-finished uploads)
  await deletePrefix(userPrefix(user.id)).catch((err) => console.error('delete account: folder cleanup failed', err.message));

  endSession(res);
  res.json({ ok: true });
});

// ---- AI connectors (MCP): personal access tokens and connected apps ------------------------------
router.get('/mcp', async (req, res) => {
  res.json(await listConnections(req.user.id));
});

router.post('/mcp/tokens', requireVerified, rateLimit({ name: 'mcp-token', limit: 20, windowMs: 60 * 60 * 1000, keyFn: (req) => req.user.id }), async (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 80) || 'AI assistant';
  const count = await prisma.mcpToken.count({ where: { userId: req.user.id, kind: 'pat' } });
  if (count >= 20) throw badRequest('You have 20 tokens already. Revoke one you no longer use first.');
  const { token, record } = await issueToken({ userId: req.user.id, name, kind: 'pat', scopes: cleanScopes(req.body?.scopes) });
  // the only time the token itself is sent
  res.status(201).json({ token, id: record.id, name: record.name, prefix: record.prefix, scopes: record.scopes, createdAt: record.createdAt });
});

// { view }: may this connection see pictures of the video?
router.patch('/mcp/:id', async (req, res) => {
  if (typeof req.body?.view !== 'boolean') throw badRequest('view must be true or false');
  if (!(await setView(req.user.id, String(req.params.id), req.body.view))) throw new HttpError(404, 'Not found');
  res.json({ ok: true });
});

router.delete('/mcp/:id', async (req, res) => {
  if (!(await revokeToken(req.user.id, String(req.params.id)))) throw new HttpError(404, 'Not found');
  res.json({ ok: true });
});

export default router;
