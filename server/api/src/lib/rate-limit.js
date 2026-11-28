import { HttpError } from './errors.js';

// Simple fixed-window counter kept in memory. Good enough for a single server;
// if you scale out to several instances, move this to Redis.
const hits = new Map();

setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of hits) {
    if (entry.resetAt < now) hits.delete(key);
  }
}, 60_000).unref();

export function hit(key, limit, windowMs) {
  const now = Date.now();
  const entry = hits.get(key);
  if (!entry || entry.resetAt < now) {
    hits.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  entry.count++;
  return entry.count <= limit;
}

// Express middleware. `keyFn` picks what to count by (defaults to client IP).
export function rateLimit({ name, limit, windowMs, message, keyFn = (req) => req.ip }) {
  return (req, _res, next) => {
    if (hit(`${name}:${keyFn(req)}`, limit, windowMs)) return next();
    next(new HttpError(429, message || 'Too many requests. Please slow down.'));
  };
}
