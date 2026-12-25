// "Continue with Google": the authorization code flow with PKCE
// (https://developers.google.com/identity/openid-connect/openid-connect). Plain fetch.
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { HttpError } from './errors.js';

export const googleOn = () => !!(config.google.clientId && config.google.clientSecret);

const AUDIENCE = 'google-sign-in';
const COOKIE = 'framity_google';
const redirectUri = () => `${config.appOrigin}/api/auth/google/callback`;
const cookieOptions = { httpOnly: true, secure: config.secureCookies, sameSite: 'lax', path: '/api/auth/google' };
const random = () => crypto.randomBytes(32).toString('base64url');
const sha = (s) => crypto.createHash('sha256').update(s).digest('base64url');

/** Send the browser to Google. keep: what we want back afterwards ({ next, link }). */
export function toGoogle(res, keep) {
  const state = random(), nonce = random(), verifier = random();
  // the cookie ties Google's answer to the browser that started here
  const memo = jwt.sign({ state, nonce, verifier, ...keep }, config.sessionSecret, { algorithm: 'HS256', audience: AUDIENCE, expiresIn: '10m' });
  res.cookie(COOKIE, memo, { ...cookieOptions, maxAge: 10 * 60 * 1000 });
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: config.google.clientId, redirect_uri: redirectUri(), response_type: 'code', scope: 'openid email profile',
    state, nonce, code_challenge: sha(verifier), code_challenge_method: 'S256', prompt: 'select_account',
  });
  res.redirect(url.toString());
}

/** Google's answer: { keep, person: { id, email, name, sure } }. Throws when anything does not fit. */
export async function fromGoogle(req, res) {
  let memo;
  try {
    memo = jwt.verify(String(req.cookies?.[COOKIE] || ''), config.sessionSecret, { algorithms: ['HS256'], audience: AUDIENCE });
  } catch {
    throw new HttpError(400, 'expired');
  } finally {
    res.clearCookie(COOKIE, cookieOptions);
  }
  if (typeof req.query.state !== 'string' || req.query.state !== memo.state) throw new HttpError(400, 'expired');
  if (req.query.error || typeof req.query.code !== 'string') throw new HttpError(400, 'cancelled');

  const answer = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code: req.query.code, client_id: config.google.clientId, client_secret: config.google.clientSecret, redirect_uri: redirectUri(), grant_type: 'authorization_code', code_verifier: memo.verifier }),
    signal: AbortSignal.timeout(10_000),
  });
  const data = await answer.json().catch(() => ({}));
  if (!answer.ok || !data.id_token) {
    console.error('google sign-in: no token,', answer.status, String(data.error || '').slice(0, 100), String(data.error_description || '').slice(0, 200));
    throw new HttpError(502, 'google');
  }
  // It came straight from Google over TLS, so its signature needs no check (OpenID Connect Core 3.1.3.7);
  // who it was made for does.
  const c = jwt.decode(data.id_token) || {};
  const fits = ['https://accounts.google.com', 'accounts.google.com'].includes(c.iss) && c.aud === config.google.clientId && c.exp * 1000 > Date.now() && c.nonce === memo.nonce;
  if (!fits || typeof c.sub !== 'string' || !c.sub) throw new HttpError(400, 'google');
  if (c.email_verified !== true || typeof c.email !== 'string') throw new HttpError(400, 'unverified');
  const email = c.email.trim().toLowerCase();
  return {
    keep: { next: memo.next, link: memo.link },
    // sure: Google itself runs this mailbox. For another address it only checked it once, some time ago.
    person: { id: c.sub, email, name: String(c.name || email.split('@')[0]).trim().slice(0, 80), sure: /@(gmail|googlemail)\.com$/.test(email) || !!c.hd },
  };
}
