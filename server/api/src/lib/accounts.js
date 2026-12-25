// Making accounts and proving that an email address is the user's: links sent by email, Google, and the
// free credits, which every real address gets once.
import crypto from 'crypto';
import { z } from 'zod';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { HttpError } from './errors.js';
import { mailOn, sendResetMail, sendVerifyMail } from './mail.js';
import { getPlan, trialEndFor } from './plans.js';
import { hit } from './rate-limit.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const LIFETIME = { verify: 24 * HOUR, reset: HOUR };

export const newPassword = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .refine((p) => Buffer.byteLength(p) <= 72, 'Password must be at most 72 characters') // bcrypt ignores anything past 72 bytes
  .refine((p) => /[a-zA-Z]/.test(p) && /\d/.test(p), 'Password must contain letters and numbers');

export const isAdminEmail = (email) => config.adminEmails.includes(email);

/** An account that still has to open its link. (Without a mail service nobody could, so nobody has to.) */
export const needsVerify = (user) => !!user?.mustVerify && mailOn();

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---- free credits, once for each real address -----------------------------------------------------

/** a.b+shop@googlemail.com and ab@gmail.com arrive in the same mailbox. */
export function sameMailbox(email) {
  const at = email.lastIndexOf('@');
  let name = email.slice(0, at).toLowerCase(), host = email.slice(at + 1).toLowerCase();
  if (host === 'googlemail.com') host = 'gmail.com';
  name = name.split('+')[0] || name;
  if (host === 'gmail.com') name = name.replaceAll('.', '');
  return `${name}@${host}`;
}

export const grantId = (email) => sha(`free:${sameMailbox(email)}`);

/** True the first time an address asks. */
async function takeGrant(email) {
  const id = grantId(email);
  if (await prisma.freeGrant.findUnique({ where: { id } })) return false;
  try {
    await prisma.freeGrant.create({ data: { id } });
    return true;
  } catch (err) {
    if (err.code === 'P2002') return false; // somebody else a moment ago
    throw err;
  }
}

/** The address had its free credits already: this account starts with none. */
async function settleFreeCredits(user) {
  if (await takeGrant(user.email)) return;
  const free = await getPlan('free');
  await prisma.user.updateMany({ where: { id: user.id, plan: 'free' }, data: { creditsUsed: free.creditsPerMonth || 0 } });
}

/** Before an account is deleted: its address does not get free credits a second time. */
export const rememberGrant = (email) => takeGrant(email).catch((err) => console.error('free credits not remembered:', err.message));

// The best known throw-away mailboxes. Not a wall: the point is that each account costs some effort.
const THROWAWAY = new Set(('mailinator.com guerrillamail.com guerrillamail.net guerrillamail.org sharklasers.com grr.la 10minutemail.com 10minutemail.net tempmail.com temp-mail.org temp-mail.io '
  + 'tempmail.net tempmailo.com tempail.com throwawaymail.com trashmail.com trashmail.de yopmail.com yopmail.fr yopmail.net getnada.com nada.email dispostable.com maildrop.cc mailnesia.com '
  + 'mintemail.com mohmal.com moakt.com fakeinbox.com emailondeck.com spamgourmet.com mytemp.email tmpmail.org tmpmail.net inboxkitten.com minuteinbox.com burnermail.io discard.email '
  + 'mailcatch.com mail-temp.com tempr.email 1secmail.com 1secmail.net 1secmail.org dropmail.me emailfake.com generator.email luxusmail.org mail.tm internxt.com').split(' '));
export function refuseThrowaway(email) {
  const host = email.slice(email.lastIndexOf('@') + 1).toLowerCase();
  if ([...THROWAWAY].some((d) => host === d || host.endsWith(`.${d}`))) throw new HttpError(400, 'Please use your own email address, not a temporary one.');
}

// ---- accounts ---------------------------------------------------------------------------------------

/** proven: the address is known to be theirs (Google said so). */
export async function createAccount({ name, email, passwordHash = null, googleId = null, proven = false }) {
  const mustVerify = !proven && mailOn();
  let user;
  try {
    user = await prisma.user.create({
      data: {
        name,
        email,
        ...(passwordHash ? { passwordHash } : {}),
        ...(googleId ? { googleId } : {}),
        role: proven && isAdminEmail(email) ? 'admin' : 'user',
        plan: 'free',
        mustVerify,
        ...(proven ? { emailVerifiedAt: new Date() } : {}),
        trialEndsAt: await trialEndFor(),
        lastLoginAt: new Date(),
      },
    });
  } catch (err) {
    if (err.code === 'P2002') throw new HttpError(409, 'An account with this email already exists');
    throw err;
  }
  if (!mustVerify) await settleFreeCredits(user); // otherwise once the address is proven
  return user;
}

/** The address is theirs. Also what makes somebody on ADMIN_EMAILS an admin. */
export async function markProven(user) {
  const data = { emailVerifiedAt: new Date(), mustVerify: false, ...(isAdminEmail(user.email) ? { role: 'admin' } : {}) };
  const first = await prisma.user.updateMany({ where: { id: user.id, mustVerify: true }, data });
  if (first.count) await settleFreeCredits(user);
  else if (!user.emailVerifiedAt) await prisma.user.update({ where: { id: user.id }, data });
}

/**
 * The owner of the address has come, by a link or by Google, to an account whose address was never
 * proven: somebody else may have made it. Whoever knew the old password is out.
 */
export async function shutOthersOut(user, data = {}) {
  await prisma.mcpToken.deleteMany({ where: { userId: user.id } });
  return prisma.user.update({ where: { id: user.id }, data: { sessionVersion: (user.sessionVersion || 0) + 1, ...data } });
}

// ---- links by email -----------------------------------------------------------------------------------

// The secret is behind the #: browsers do not send that part to any server, so it is in no log
const PAGE = { verify: '/verify-email', reset: '/reset-password' };

async function sendLink(user, kind) {
  const token = crypto.randomBytes(32).toString('base64url');
  prisma.emailToken.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => {});
  await prisma.emailToken.create({ data: { hash: sha(token), kind, userId: user.id, email: user.email, expiresAt: new Date(Date.now() + LIFETIME[kind]) } });
  return (kind === 'verify' ? sendVerifyMail : sendResetMail)(user.email, `${config.appOrigin}${PAGE[kind]}#token=${token}`);
}

const mayAsk = (kind, userId) => hit(`mail-${kind}:${userId}`, 1, MINUTE) && hit(`mail-${kind}-hour:${userId}`, 5, HOUR) && hit(`mail-${kind}-day:${userId}`, 12, 24 * HOUR);

/** Resolves to whether the email is on its way. Throws when they ask too often. */
export async function sendVerification(user) {
  if (!mayAsk('verify', user.id)) throw new HttpError(429, 'We just sent you an email. Wait a minute, and look in the spam folder too.');
  return sendLink(user, 'verify');
}

/** Says nothing about whether there is such an account. */
export async function sendReset(email) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.status === 'suspended' || !mayAsk('reset', user.id)) return;
  await sendLink(user, 'reset');
}

/** The user a link was sent to. The link, and the others of its kind, stop working. */
export async function useLink(token, kind) {
  const gone = () => new HttpError(400, kind === 'verify' ? 'This link has expired or was already used. Log in and ask for a new one.' : 'This link has expired or was already used. Ask for a new one.', { code: 'LINK_EXPIRED' });
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) throw gone();
  const hash = sha(token);
  const row = await prisma.emailToken.findUnique({ where: { hash } });
  if (!row || row.kind !== kind || row.expiresAt < new Date()) throw gone();
  // deleting is the claim: of two at once only one gets it
  if (!(await prisma.emailToken.deleteMany({ where: { hash } })).count) throw gone();
  const user = await prisma.user.findUnique({ where: { id: row.userId } });
  if (!user || user.email !== row.email || user.status === 'suspended') throw gone();
  await prisma.emailToken.deleteMany({ where: { userId: user.id, kind } });
  return user;
}
