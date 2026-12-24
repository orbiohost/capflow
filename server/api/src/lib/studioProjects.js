// Studio projects on the server: reading and saving the synced document, shared by the editor's
// cloud sync (routes/studio.js) and the MCP connector (routes/mcp.js), so both apply the same
// checks, keep the Storage folder in step and tell open editors about the change.
import { EventEmitter } from 'events';
import { prisma } from '../db.js';
import { badRequest, HttpError, notFound } from './errors.js';
import { reconcileStudioFolder } from './storage.js';

const MB = 1024 * 1024;
// MongoDB documents top out at 16 MB; leave room for the other fields
export const MAX_DOC_BYTES = 12 * MB;
const MAX_THUMB_CHARS = 300_000;
export const ID = /^[\w-]{1,80}$/;

export function cleanId(value, what = 'id') {
  const id = String(value ?? '');
  if (!ID.test(id)) throw badRequest(`Invalid ${what}`);
  return id;
}

export function parseJson(text, fallback = null) {
  try {
    return text ? JSON.parse(text) : fallback;
  } catch {
    return fallback;
  }
}

export const summary = (p) => ({
  id: p.clientId,
  name: p.name,
  thumb: p.thumb,
  settings: parseJson(p.settings),
  clipCount: p.clipCount,
  version: p.version,
  updatedAt: p.docUpdatedAt,
  capflowIds: p.capflowIds || [],
});

export const SUMMARY_FIELDS = { clientId: true, name: true, thumb: true, settings: true, clipCount: true, version: true, docUpdatedAt: true, capflowIds: true };

/** The caption projects a Studio document's transcripts come from. */
function capflowIdsOf(doc) {
  const cap = doc.captions || {};
  const ids = [cap.capflowProjectId, ...(Array.isArray(cap.others) ? cap.others.map((o) => o?.capflowProjectId) : []), doc.subtitleSource?.capflowProjectId];
  return [...new Set(ids.filter((id) => typeof id === 'string' && ID.test(id)))].slice(0, 200);
}

// ---- change feed: open editors subscribe (GET /api/studio/projects/:id/events) -----------------
// In-process: with several API instances an editor on another one still catches up with its
// once-a-minute check.
const feed = new EventEmitter();
feed.setMaxListeners(0);
const channel = (userId, clientId) => `${userId}:${clientId}`;
// what people a project was shared with hear about: never the owner's assistant or its requests
const FOR_GUESTS = new Set(['saved', 'people', 'moved', 'comments', 'sharing']);
const hidden = new Map(); // channel -> editors opened on the server for an AI assistant (lib/mcp/hidden.js)

/** fn(event) for changes to one project: { type: 'saved', version, source } | { type: 'export', options }. */
export function onProjectEvent(userId, clientId, fn, { isHidden = false, isGuest = false } = {}) {
  if (isGuest) {
    const guests = `${channel(userId, clientId)}:guests`;
    feed.on(guests, fn);
    return () => feed.off(guests, fn);
  }
  const key = channel(userId, clientId);
  feed.on(key, fn);
  if (isHidden) hidden.set(key, (hidden.get(key) || 0) + 1);
  return () => {
    feed.off(key, fn);
    if (!isHidden) return;
    const left = hidden.get(key) - 1;
    if (left > 0) hidden.set(key, left);
    else hidden.delete(key);
    feed.emit(`${key}:hidden-gone`);
  };
}
/** fn() once, when the hidden editor of a project goes away. Returns a function to stop waiting. */
export function onHiddenGone(userId, clientId, fn) {
  const key = `${channel(userId, clientId)}:hidden-gone`;
  feed.once(key, fn);
  return () => feed.off(key, fn);
}
export function emitProjectEvent(userId, clientId, event) {
  feed.emit(channel(userId, clientId), event);
  if (FOR_GUESTS.has(event.type)) feed.emit(`${channel(userId, clientId)}:guests`, event);
}
/** How many editors the user has this project open in, on this API instance. */
export const openEditors = (userId, clientId) => feed.listenerCount(channel(userId, clientId)) - hiddenEditors(userId, clientId);
/** The ones open on the server for an AI assistant: the user doesn't see these. */
export const hiddenEditors = (userId, clientId) => hidden.get(channel(userId, clientId)) || 0;

export async function loadProject(userId, clientId) {
  const project = await prisma.studioProject.findUnique({ where: { userId_clientId: { userId, clientId } } });
  if (!project) throw notFound('Project not found');
  return { project, doc: parseJson(project.doc) };
}

// Saves of one project go one after the other. Checking the version and writing the next one are two
// steps: two saves in the same instant would both pass the check, and the first one would be lost.
// Kept in memory, like the feed: the API runs as one instance.
const saving = new Map(); // "user:project" -> the last save in line
async function inTurn(key, work) {
  const turn = (saving.get(key) || Promise.resolve()).then(work, work);
  saving.set(key, turn);
  try {
    return await turn;
  } finally {
    if (saving.get(key) === turn) saving.delete(key);
  }
}

/**
 * Save a whole document. baseVersion is the version the change was made from: if the server copy
 * moved on since, the save is refused (409) unless `force`. source says who saved ('editor' | 'mcp').
 * Returns { version, updatedAt } or throws HttpError(409) with { version, updatedAt } on err.details.
 */
export function saveProject(userId, clientId, doc, options) {
  return inTurn(`${userId}:${clientId}`, () => save(userId, clientId, doc, options));
}

async function save(userId, clientId, doc, { baseVersion, force = false, source = 'editor', client = null } = {}) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc) || doc.id !== clientId) throw badRequest('Invalid project');
  if (!Array.isArray(doc.clips) || !Array.isArray(doc.media) || !Array.isArray(doc.tracks)) throw badRequest('Invalid project');

  // the thumbnail is stored on its own (for the list), not twice
  const { thumb: rawThumb, ...rest } = doc;
  const text = JSON.stringify(rest);
  if (Buffer.byteLength(text) > MAX_DOC_BYTES) throw new HttpError(413, 'This project is too large to sync.');
  const thumb = typeof rawThumb === 'string' && rawThumb.startsWith('data:image/') && rawThumb.length <= MAX_THUMB_CHARS ? rawThumb : null;

  const where = { userId_clientId: { userId, clientId } };
  const existing = await prisma.studioProject.findUnique({ where, select: { version: true, docUpdatedAt: true, thumb: true } });
  if (existing && !force && baseVersion !== existing.version) {
    const err = new HttpError(409, 'This project was changed on another device since you last synced.');
    err.details = { version: existing.version, updatedAt: existing.docUpdatedAt };
    throw err;
  }

  const data = {
    name: String(doc.name || 'Untitled project').slice(0, 200),
    // an AI edit has no thumbnail to send: keep the one the editor made
    thumb: thumb ?? (source === 'mcp' ? existing?.thumb ?? null : null),
    settings: JSON.stringify({ aspect: doc.settings?.aspect ?? null, resolution: doc.settings?.resolution ?? null }),
    clipCount: doc.clips.length,
    capflowIds: capflowIdsOf(doc),
    doc: text,
    docUpdatedAt: Number(doc.updatedAt) || Date.now(),
  };
  const saved = existing
    ? await prisma.studioProject.update({ where, data: { ...data, version: existing.version + 1 } })
    : await prisma.studioProject.create({ data: { ...data, userId, clientId, version: 1 } });
  // the project is saved either way: a Storage hiccup is fixed by the next save
  await reconcileStudioFolder(userId, clientId, doc).catch((err) => console.warn('studio: storage folder update failed', clientId, err.message));
  emitProjectEvent(userId, clientId, { type: 'saved', version: saved.version, source, ...(client ? { client } : {}) });
  return { version: saved.version, updatedAt: saved.docUpdatedAt };
}
