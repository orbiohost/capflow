import { prisma } from '../db.js';
import { HttpError } from '../lib/errors.js';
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
};

// Puts the signed-in user (or null) on req.user. Never rejects.
export async function loadUser(req, res, next) {
  req.user = null;
  const session = readSession(req);
  if (!session) return next();

  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: fields });
  // deleted, suspended, or signed out everywhere after the cookie was issued
  if (!user || user.status === 'suspended' || session.version !== (user.sessionVersion || 0)) {
    endSession(res);
    return next();
  }
  user.plan = await enforceExpiry(user);
  req.user = user;
  next();
}

export function requireUser(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please log in to continue.'));
  next();
}

export function requireAdmin(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please log in to continue.'));
  if (req.user.role !== 'admin') return next(new HttpError(403, 'Forbidden'));
  next();
}
