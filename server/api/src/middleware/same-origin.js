import { config } from '../config.js';
import { HttpError } from '../lib/errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// CSRF protection. The session cookie is SameSite=Lax already; on top of that, any request
// that changes something must come from our own site. Browsers always send Origin on
// cross-site POST/PUT/DELETE, and Sec-Fetch-Site on anything recent.
export function sameOrigin(req, _res, next) {
  if (SAFE_METHODS.has(req.method)) return next();

  const origin = req.get('origin');
  if (origin) {
    return config.siteOrigins.has(origin) ? next() : next(new HttpError(403, 'Cross-site request blocked'));
  }

  const site = req.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') {
    return next(new HttpError(403, 'Cross-site request blocked'));
  }
  next();
}
