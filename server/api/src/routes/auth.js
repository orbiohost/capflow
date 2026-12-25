import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { badRequest, HttpError } from '../lib/errors.js';
import { downloaderAllowed } from '../lib/imports.js';
import { currentUsage, storageUsage } from '../lib/plans.js';
import { createAccount, isAdminEmail, markProven, needsVerify, newPassword, refuseThrowaway, sendReset, sendVerification, shutOthersOut, useLink } from '../lib/accounts.js';
import { fromGoogle, googleOn, toGoogle } from '../lib/google.js';
import { mailOn } from '../lib/mail.js';
import { hit, rateLimit } from '../lib/rate-limit.js';
import { endSession, startSession } from '../lib/session.js';
import { aiEditorFor, getAiEditor, getSite } from '../lib/settings.js';
import { hasGemini } from '../lib/ai/gemini.js';

const router = Router();

const FIFTEEN_MIN = 15 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80, 'Name is too long'),
  email: z.string().trim().toLowerCase().max(254).email('Invalid email address'),
  password: newPassword,
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().min(1).max(200),
});

// Used when the email doesn't exist, so a failed login takes the same time either way
// and nobody can tell which emails are registered.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

const toPublic = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, plan: u.plan, avatar: u.avatar ?? null, needsVerify: needsVerify(u) });

router.get('/me', async (req, res) => {
  if (!req.user) return res.json({ user: null });
  const usage = await currentUsage(req.user.id);
  const storage = usage && (await storageUsage(req.user.id, usage.plan)); // bytes, for the sidebar meter
  res.json({
    // tools switched on for this account (Tools in the sidebar)
    user: { ...toPublic(req.user), features: { downloader: await downloaderAllowed(req.user, null, req).catch(() => false), aiEditor: hasGemini() && aiEditorFor(req.user, await getAiEditor()) } },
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

// Admin -> Website can pause sign-ups; admins listed in ADMIN_EMAILS can always join
async function signupsOpen(email) {
  const { signups } = await getSite();
  if (!signups.open && !isAdminEmail(email)) throw new HttpError(403, signups.closedMessage);
}

router.post(
  '/register',
  rateLimit({ name: 'register', limit: 5, windowMs: FIFTEEN_MIN, message: 'Too many sign-ups. Try again later.' }),
  rateLimit({ name: 'register-day', limit: 20, windowMs: DAY, message: 'Too many sign-ups. Try again tomorrow.' }),
  async (req, res) => {
    const { name, email, password } = registerSchema.parse(req.body ?? {});

    await signupsOpen(email);
    refuseThrowaway(email);

    if (await prisma.user.findUnique({ where: { email } })) {
      throw new HttpError(409, 'An account with this email already exists');
    }
    const user = await createAccount({ name, email, passwordHash: await bcrypt.hash(password, 12) });

    startSession(res, user.id);
    // not waited for: the page says "check your email" either way, and can send it again
    if (needsVerify(user)) sendVerification(user).catch((err) => console.error('verification email:', err.message));
    res.status(201).json({ user: toPublic(user) });
  },
);

/** Signed in: how they proved who they are was checked before. */
async function enter(res, user) {
  const data = { lastLoginAt: new Date() };
  // only once the address is theirs for sure: anyone can type an admin's address into Sign up
  if (isAdminEmail(user.email) && user.emailVerifiedAt && user.role !== 'admin') data.role = 'admin';
  const updated = await prisma.user.update({ where: { id: user.id }, data });
  startSession(res, user.id, updated.sessionVersion);
  return updated;
}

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

  res.json({ user: toPublic(await enter(res, user)) });
});

// ---- links by email (lib/accounts.js) ----

const linkLimit = rateLimit({ name: 'mail-link', limit: 30, windowMs: FIFTEEN_MIN, message: 'Too many attempts. Please wait 15 minutes.' });
const askLimit = rateLimit({ name: 'mail-ask', limit: 15, windowMs: FIFTEEN_MIN, message: 'Too many attempts. Please wait 15 minutes.' });

// "Send again" on the page that waits for the link
router.post('/verify/send', askLimit, async (req, res) => {
  if (!req.user) throw new HttpError(401, 'Please log in to continue.');
  if (!needsVerify(req.user)) return res.json({ verified: true });
  if (!(await sendVerification(req.user))) throw new HttpError(502, 'We could not send the email. Please try again in a minute.');
  res.json({ sent: true });
});

// Called by the page the link opens, not by opening the link: mail scanners open links too.
// It signs nobody in, so a forwarded email gives no access.
router.post('/verify', linkLimit, async (req, res) => {
  const user = await useLink(req.body?.token, 'verify');
  await markProven(user);
  res.json({ ok: true, signedIn: req.user?.id === user.id });
});

router.post('/forgot', askLimit, async (req, res) => {
  const { email } = z.object({ email: z.string().trim().toLowerCase().max(254).email('Invalid email address') }).parse(req.body ?? {});
  if (!mailOn()) throw new HttpError(503, 'Password emails are not set up yet. Please contact support.');
  // answered before it is known whether there is such an account, so the time says nothing either
  sendReset(email).catch((err) => console.error('password email:', err.message));
  res.json({ ok: true });
});

router.post('/reset', linkLimit, async (req, res) => {
  const { password } = z.object({ password: newPassword }).parse(req.body ?? {}); // first: a refused password must not use the link up
  const user = await useLink(req.body?.token, 'reset');
  const changed = await shutOthersOut(user, { passwordHash: await bcrypt.hash(password, 12) });
  await markProven(changed); // the link came to their address
  res.json({ user: toPublic(await enter(res, await prisma.user.findUnique({ where: { id: user.id } }))) });
});

// ---- Google (lib/google.js) ----

// a page of ours to go to afterwards, never another site
const ownPage = (next) => (typeof next === 'string' && next.length < 500 && /^\/(?![/\\])[^\s\\]*$/.test(next) ? next : null);
const googleLimit = rateLimit({ name: 'google', limit: 40, windowMs: FIFTEEN_MIN, message: 'Too many attempts. Please wait 15 minutes.' });

// ?next=/page after signing in; ?link=1 from the Account page connects Google to the account that is signed in
router.get('/google', googleLimit, (req, res) => {
  if (!googleOn()) throw new HttpError(404, 'Not found');
  const link = req.query.link === '1';
  if (link && (!req.user || req.get('sec-fetch-site') === 'cross-site')) return res.redirect(`${config.appOrigin}/login?next=/account`);
  toGoogle(res, { next: ownPage(req.query.next), link: link ? req.user.id : null });
});

router.get('/google/callback', googleLimit, async (req, res) => {
  let link = null;
  try {
    if (!googleOn()) throw new HttpError(404, 'google');
    const { keep, person } = await fromGoogle(req, res);
    link = keep.link;
    if (link) {
      if (req.user?.id !== link) throw new HttpError(400, 'expired');
      await connectGoogle(req.user, person);
      return res.redirect(`${config.appOrigin}/account?google=connected`);
    }
    const user = await enter(res, await personOf(person));
    res.redirect(config.appOrigin + (keep.next || (user.role === 'admin' ? '/admin' : '/dashboard')));
  } catch (err) {
    if (!(err instanceof HttpError)) console.error('google sign-in failed:', err.message);
    const why = err instanceof HttpError && /^[a-z]{3,12}$/.test(err.message) ? err.message : 'google';
    res.redirect(`${config.appOrigin}${link && req.user ? '/account' : '/login'}?google=${why}`);
  }
});

/** The account of somebody Google vouches for, made now if there is none. */
async function personOf(person) {
  let user = await prisma.user.findFirst({ where: { googleId: person.id } });
  if (!user) {
    user = await prisma.user.findUnique({ where: { email: person.email } });
    if (user) {
      if (user.status === 'suspended') throw new HttpError(403, 'suspended');
      // Google checked this address once but does not run it: their password decides
      if (!person.sure || user.googleId) throw new HttpError(409, 'password');
      // never proven until now: whoever made the account may be somebody else
      if (!user.emailVerifiedAt) user = await shutOthersOut(user, { passwordHash: null });
      user = await prisma.user.update({ where: { id: user.id }, data: { googleId: person.id } });
      await markProven(user);
      user = await prisma.user.findUnique({ where: { id: user.id } });
    } else {
      await signupsOpen(person.email).catch(() => { throw new HttpError(403, 'closed'); });
      user = await createAccount({ name: person.name, email: person.email, googleId: person.id, proven: person.sure });
      if (needsVerify(user)) sendVerification(user).catch((err) => console.error('verification email:', err.message));
    }
  }
  if (user.status === 'suspended') throw new HttpError(403, 'suspended');
  return user;
}

async function connectGoogle(user, person) {
  const other = await prisma.user.findFirst({ where: { googleId: person.id } });
  if (other && other.id !== user.id) throw new HttpError(409, 'taken');
  const updated = await prisma.user.update({ where: { id: user.id }, data: { googleId: person.id } });
  if (person.sure && person.email === user.email) await markProven(updated);
}

router.post('/google/disconnect', async (req, res) => {
  if (!req.user) throw new HttpError(401, 'Please log in to continue.');
  const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { passwordHash: true } });
  if (!user?.passwordHash) throw badRequest('Set a password first, or you could not log in any more.');
  await prisma.user.update({ where: { id: req.user.id }, data: { googleId: null } });
  res.json({ ok: true });
});

router.post('/logout', (_req, res) => {
  endSession(res);
  res.json({ ok: true });
});

export default router;
