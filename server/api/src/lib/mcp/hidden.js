// A project opened on the server, for an AI assistant working while the user's editor is closed.
// The renderer service (server/renderer) runs a browser with the hidden editor page
// (client /studio/hidden/:id), which answers the same requests as an open editor.
//
// That browser never gets the user's session. It gets a ticket: good for 15 minutes, for one
// project, and only for the few routes below. Saves made with it count as the assistant's.
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../../config.js';
import { prisma } from '../../db.js';
import { HttpError } from '../errors.js';
import { hiddenEditors } from '../studioProjects.js';

const AUDIENCE = 'studio-renderer';
const TICKET_SECONDS = 15 * 60;
const READY_MS = 30_000; // the assistant is waiting; a project that needs longer goes on loading
const LOAD_MS = 4 * 60_000;
const key = (userId, projectId) => `${userId}:${projectId}`;

export const hasRenderer = () => !!config.rendererUrl;

// ---- the ticket ---
const ROUTES = [
  ['GET', /^\/api\/studio\/projects\/([\w-]+)$/],
  ['PUT', /^\/api\/studio\/projects\/([\w-]+)$/],
  ['GET', /^\/api\/studio\/projects\/([\w-]+)\/events$/],
  ['POST', /^\/api\/studio\/projects\/([\w-]+)\/agent\/(?:replies|previews)\/[\w-]+$/],
  ['PUT', /^\/api\/studio\/projects\/([\w-]+)\/agent\/previews\/[\w-]+$/],
  ['PUT', /^\/api\/studio\/projects\/([\w-]+)\/agent\/sounds\/[\w-]+$/],
  ['POST', /^\/api\/studio\/projects\/([\w-]+)\/agent\/hidden$/],
  ['GET', /^\/api\/media\/[\w./-]+$/], // the route itself checks that the file is the user's
];

const makeTicket = (user, projectId) =>
  jwt.sign({ sub: user.id, project: projectId, v: user.sessionVersion || 0 }, config.sessionSecret, { algorithm: 'HS256', audience: AUDIENCE, expiresIn: TICKET_SECONDS });

/** The ticket on a request: null when there is none, else { userId, version, projectId }. Throws when it may not do this. */
export function readTicket(req) {
  const token = /^Renderer (\S+)$/.exec(req.get('authorization') || '')?.[1];
  if (!token) return null;
  let claims;
  try {
    claims = jwt.verify(token, config.sessionSecret, { algorithms: ['HS256'], audience: AUDIENCE });
  } catch {
    throw new HttpError(403, 'This renderer ticket has expired');
  }
  const path = req.originalUrl.split('?')[0];
  const allowed = ROUTES.some(([method, re]) => {
    const m = method === req.method && re.exec(path);
    return m && (m[1] === undefined || m[1] === claims.project);
  });
  if (!allowed) throw new HttpError(403, 'Not allowed for the renderer');
  return { userId: claims.sub, version: Number(claims.v) || 0, projectId: claims.project };
}

// ---- opening and keeping it open ---
const failures = new Map(); // project -> why the page could not open it

/** The page says it can't open the project. */
export function hiddenFailed(userId, projectId, why) {
  if (failures.size > 1000) failures.clear();
  failures.set(key(userId, projectId), String(why || 'unknown').slice(0, 300));
}

const OPEN_IT = (projectId) => `Ask the user to open /studio/${projectId} and try again.`;

async function hold(user, projectId, job, busyMs) {
  let res;
  try {
    res = await fetch(`${config.rendererUrl}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user: user.id, project: projectId, ticket: makeTicket(user, projectId), job, busyMs }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    console.warn('mcp: the renderer does not answer', err.message);
    throw new HttpError(503, `Framity's server can't open the project right now. ${OPEN_IT(projectId)}`);
  }
  if (res.status === 503) throw new HttpError(503, `Framity's server is busy with other projects. Try again in a minute, or ask the user to open /studio/${projectId}.`);
  if (!res.ok) throw new HttpError(503, `Framity's server could not open the project. ${OPEN_IT(projectId)}`);
}

/**
 * Open the project on the server if it isn't yet. Resolves to release(), to call when the work
 * (at most `workMs`) is done; the renderer closes it after a while without any.
 */
export async function openHidden(userId, projectId, workMs) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, sessionVersion: true } });
  if (!user) throw new HttpError(401, 'Account not found');
  const k = key(userId, projectId);
  if (!hiddenEditors(userId, projectId)) {
    const { _sum } = await prisma.studioMedia.aggregate({ where: { userId, projectId }, _sum: { size: true } });
    if ((_sum.size || 0) > config.rendererMaxMb * 1024 * 1024) {
      throw new HttpError(409, `The files of this project are too big to open on Framity's server (over ${config.rendererMaxMb} MB). ${OPEN_IT(projectId)}`);
    }
    failures.delete(k);
  }
  const job = crypto.randomUUID();
  await hold(user, projectId, job, hiddenEditors(userId, projectId) ? workMs : LOAD_MS);
  const until = Date.now() + READY_MS;
  while (!hiddenEditors(userId, projectId)) {
    const why = failures.get(k);
    if (why) throw new HttpError(503, `Framity's server could not open the project (${why}). ${OPEN_IT(projectId)}`);
    if (Date.now() > until) throw new HttpError(503, "Framity's server is still loading this project's files. Call this again in half a minute.");
    await new Promise((r) => setTimeout(r, 100));
  }
  await hold(user, projectId, job, workMs);
  return () => hold(user, projectId, job, 0).catch(() => {}); // it closes by itself then
}
