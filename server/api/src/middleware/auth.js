import { prisma } from '../db.js';
import { HttpError } from '../lib/errors.js';
import { needsVerify } from '../lib/accounts.js';
import { readTicket } from '../lib/mcp/hidden.js';
import { enforceExpiry } from '../lib/plans.js';
import { endSession, readSession } from '../lib/session.js';

const fields = {
  id: true,
  email: true,
  name: true,
  role: true,
  plan: true,
  status: true,
  planExpiresAt: true,
  avatar: true,
  sessionVersion: true,
  emailVerifiedAt: true,
  mustVerify: true,
};

// Puts the signed-in user (or null) on req.user. Only a renderer ticket used for something it isn't
// for is refused here.
export async function loadUser(req, res, next) {
  req.user = null;
  // the browser on the server that has one project open for an AI assistant (lib/mcp/hidden.js)
  const ticket = readTicket(req);
  const session = ticket || readSession(req);
  if (!session) return next();

  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: fields });
  // deleted, suspended, or signed out everywhere after the cookie was issued
  if (!user || user.status === 'suspended' || session.version !== (user.sessionVersion || 0)) {
    if (!ticket) endSession(res);
    return next();
  }
  user.plan = await enforceExpiry(user);
  if (ticket) {
    user.role = 'user'; // never an admin's view of other people's files
    req.renderer = ticket;
  }
  req.user = user;
  req.loggedInAt = session.at || 0;
  next();
}

export function requireUser(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please log in to continue.'));
  next();
}

/** Signed in, with an address that was confirmed (when that is asked for). */
export function requireVerified(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please log in to continue.'));
  if (needsVerify(req.user)) return next(new HttpError(403, 'Please confirm your email address first. We sent you a link.', { code: 'EMAIL_UNVERIFIED' }));
  next();
}

export function requireAdmin(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please log in to continue.'));
  if (req.user.role !== 'admin') return next(new HttpError(403, 'Forbidden'));
  next();
}
