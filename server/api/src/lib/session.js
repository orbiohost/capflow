import jwt from 'jsonwebtoken';
import { config } from '../config.js';

export const SESSION_COOKIE = 'capflow_session';

const maxAge = config.sessionDays * 24 * 60 * 60 * 1000;

const cookieOptions = {
  httpOnly: true, // JS in the browser can never read it
  secure: config.secureCookies,
  sameSite: 'lax',
  path: '/',
};

// The token only carries the user id and session version. Role and plan are always read fresh from the database.
export function startSession(res, userId, version = 0) {
  const token = jwt.sign({ sub: userId, v: version || 0 }, config.sessionSecret, {
    algorithm: 'HS256',
    expiresIn: `${config.sessionDays}d`,
  });
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge });
}

export function endSession(res) {
  res.clearCookie(SESSION_COOKIE, cookieOptions);
}

// { userId, version, at } or null; at: when they logged in. Tokens from before versions existed count as version 0.
export function readSession(req) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.sessionSecret, { algorithms: ['HS256'] });
    // Upload links and other tokens are signed with the same key and also name a user. Each of them says
    // what it is for (aud); a login does not.
    if (typeof payload.sub !== 'string' || payload.aud !== undefined) return null;
    return { userId: payload.sub, version: Number(payload.v) || 0, at: (payload.iat || 0) * 1000 };
  } catch {
    return null;
  }
}
