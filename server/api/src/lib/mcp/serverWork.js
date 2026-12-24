// Work the server does for an assistant that can take longer than one call (making a voice,
// saving many files). Quick work comes back finished; the rest goes on, and check_work asks for it
// by its work_id, like the work an editor does (client agent/work.js).
//
// Kept in memory: the API runs as one instance. After a restart the work is gone, and check_work says so.
import crypto from 'node:crypto';
import { HttpError } from '../errors.js';

const WAIT_MS = 40_000; // assistants give up on a call after about a minute
const KEEP_MS = 30 * 60_000;
const MAX_RUNNING = 4; // per user
const PREFIX = 'srv_';

const jobs = new Map(); // id -> { userId, projectId, progress, step, promise, out | error, at }

const tidy = () => {
  for (const [id, w] of jobs) if (w.at && Date.now() - w.at > KEEP_MS) jobs.delete(id);
};
setInterval(tidy, 5 * 60_000).unref();

export const isServerWork = (id) => String(id).startsWith(PREFIX);

async function answer(id, w, wait) {
  let timer;
  const late = new Promise((resolve) => (timer = setTimeout(resolve, wait)));
  await Promise.race([w.promise, late]).finally(() => clearTimeout(timer));
  if (w.error) throw w.error;
  if (w.out) return w.out;
  return { running: true, work_id: id, progress: Math.round(w.progress * 100), ...(w.step ? { step: w.step } : {}) };
}

/**
 * Start `work(report)` and wait a while for it. report(0..1, 'what it does now') says how far it is.
 * Gives back what the work returns (an object), or { running, work_id, progress }.
 */
export async function startWork(userId, projectId, work, { wait = WAIT_MS } = {}) {
  tidy();
  if ([...jobs.values()].filter((w) => w.userId === userId && !w.at).length >= MAX_RUNNING) {
    throw new HttpError(429, `${MAX_RUNNING} things are still being made. Wait for one of them (check_work), then try again.`);
  }
  const id = `${PREFIX}${crypto.randomUUID()}`;
  const w = { userId, projectId, progress: 0, step: '', at: 0 };
  const report = (progress, step) => {
    if (Number.isFinite(progress)) w.progress = Math.max(0, Math.min(1, progress));
    if (step) w.step = step;
  };
  // never rejects: a failure waits here until somebody asks
  w.promise = Promise.resolve().then(() => work(report)).then(
    (out) => { w.out = out || {}; },
    (err) => {
      if (!(err instanceof HttpError)) console.error('mcp: work on the server failed', err);
      w.error = err instanceof HttpError ? err : new HttpError(500, 'Something went wrong on the server. Try again.');
    },
  ).finally(() => { w.at = Date.now(); });
  jobs.set(id, w);
  return answer(id, w, wait);
}

/** What became of it, for check_work. */
export function serverWork(userId, projectId, id, { wait = WAIT_MS } = {}) {
  const w = jobs.get(String(id));
  if (!w || w.userId !== userId || w.projectId !== projectId) {
    throw new HttpError(404, 'That work is not known here any more (it is kept for 30 minutes). Look at the project for what it made, or start it again.');
  }
  return answer(id, w, wait);
}
