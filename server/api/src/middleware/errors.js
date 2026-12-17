import { ZodError } from 'zod';
import { HttpError } from '../lib/errors.js';

export function notFoundHandler(_req, res) {
  res.status(404).json({ error: 'Not found' });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({
      error: err.message,
      ...(err.code ? { code: err.code } : {}),
      ...(err.details || {}),
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({ error: err.issues[0]?.message || 'Invalid input' });
  }

  // errors from express itself (bad JSON, body too large, missing static file) carry their own 4xx
  const status = err.status || err.statusCode;
  if (status >= 400 && status < 500) {
    let message = 'Bad request';
    if (status === 404) message = 'Not found';
    else if (err.type === 'entity.parse.failed') message = 'Invalid JSON body';
    else if (err.type === 'entity.too.large') message = 'Request body too large';
    return res.status(status).json({ error: message });
  }

  // Prisma "record not found" on update/delete
  if (err.code === 'P2025') return res.status(404).json({ error: 'Not found' });

  // Anything else is our bug. Log it, but don't leak details to the browser.
  console.error(`${req.method} ${req.originalUrl} failed:`, err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}
