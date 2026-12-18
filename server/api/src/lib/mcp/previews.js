// Small preview videos of a project, for the player in the chat (preview_video, previewApp.js).
// An editor (the user's, or the hidden one on the server) renders the video and sends it here. It
// is kept on this server's disk for a day, under an address nobody can guess: the chat app plays
// it without the user's session. Not a replacement for Export: small, and marked as a preview.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { config } from '../../config.js';
import { HttpError, badRequest, notFound } from '../errors.js';
import { limitBytes } from '../safe-fetch.js';
import { ask } from './editorLink.js';
import { round } from './helpers.js';

const MB = 1024 * 1024;
export const MAX_SECONDS = 120;
const MAX_BYTES = 80 * MB;
const MAX_TOTAL = 2048 * MB;
const KEEP_MS = 24 * 60 * 60_000;
const KEEP_EACH = 5; // per user
const WORK_MS = 8 * 60_000;

const DIR = path.join(os.tmpdir(), 'framity-previews');
fs.rmSync(DIR, { recursive: true, force: true }); // which file is whose is only known in memory

const previews = new Map(); // id -> { id, userId, projectId, version, from, to, status, progress, file, type, size, at }

function drop(p) {
  previews.delete(p.id);
  if (p.file) fs.rm(p.file, { force: true }, () => {});
}

function tidy() {
  const now = Date.now();
  for (const p of previews.values()) if (p.status !== 'rendering' && now - p.at > KEEP_MS) drop(p);
  const mine = new Map();
  let total = 0;
  for (const p of [...previews.values()].reverse()) {
    if (p.status === 'rendering') continue;
    const n = (mine.get(p.userId) || 0) + 1;
    mine.set(p.userId, n);
    total += p.size || 0;
    if (n > KEEP_EACH || total > MAX_TOTAL) drop(p);
  }
}
setInterval(tidy, 10 * 60_000).unref();

/** What the assistant and the player get to know about a preview. */
export function about(p) {
  return {
    preview_id: p.id,
    project_id: p.projectId,
    name: p.name,
    status: p.status,
    from: round(p.from),
    to: round(p.to),
    version: p.version,
    ...(p.status === 'rendering' ? { progress: Math.round(p.progress * 100) } : {}),
    ...(p.status === 'failed' ? { error: p.error } : {}),
    ...(p.status === 'ready' ? { preview_url: `${config.appOrigin}/api/mcp/previews/${p.id}${p.type === 'video/webm' ? '.webm' : '.mp4'}`, size_mb: round(p.size / MB), available_hours: Math.max(1, Math.round((p.at + KEEP_MS - Date.now()) / 3_600_000)) } : {}),
    open_url: `${config.appOrigin}/studio/${p.projectId}`,
  };
}

/** Start one, or find the same one made before. { preview, done: resolves when it is finished, good or bad } */
export function startPreview(userId, { projectId, name, version, from, to }) {
  tidy();
  for (const p of previews.values()) {
    if (p.userId !== userId || p.status === 'failed') continue;
    if (p.projectId === projectId && p.version === version && p.from === from && p.to === to) return { preview: p, done: p.done };
    if (p.status === 'rendering') throw new HttpError(409, 'Another preview is still being made. Wait for it (get_preview), then start this one.');
  }
  const p = { id: crypto.randomBytes(24).toString('hex'), userId, projectId, name, version, from, to, status: 'rendering', progress: 0, at: Date.now() };
  previews.set(p.id, p);
  p.done = ask(userId, projectId, 'preview', { preview: p.id, from, to, version }, WORK_MS).then(
    () => {
      if (p.status !== 'ready') throw new HttpError(502, 'The video did not arrive');
    },
  ).catch((err) => {
    if (!(err instanceof HttpError)) console.error('mcp: preview failed', err);
    Object.assign(p, { status: 'failed', at: Date.now(), error: err instanceof HttpError ? err.message : 'Something went wrong on the server. Try again.' });
  });
  return { preview: p, done: p.done };
}

export function findPreview(userId, id) {
  const p = previews.get(String(id));
  if (!p || p.userId !== userId) throw notFound('That preview is gone (they are kept for a day). Make a new one with preview_video.');
  return p;
}

const waiting = (userId, projectId, id) => {
  const p = previews.get(String(id));
  if (!p || p.userId !== userId || p.projectId !== projectId || p.status !== 'rendering') throw notFound('No such preview');
  return p;
};

/** The editor tells how far it is: 0..1. */
export function previewProgress(userId, projectId, id, value) {
  const n = Number(value);
  if (Number.isFinite(n)) waiting(userId, projectId, id).progress = Math.max(0, Math.min(1, n));
}

/** The editor sends the finished video as the request's body. */
export async function receivePreview(userId, projectId, id, req) {
  const p = waiting(userId, projectId, id);
  if (p.file) throw new HttpError(409, 'This preview is already here');
  fs.mkdirSync(DIR, { recursive: true });
  const file = (p.file = path.join(DIR, p.id));
  try {
    await pipeline(req, limitBytes(MAX_BYTES, 'The preview is too big'), fs.createWriteStream(file));
    const fd = await fs.promises.open(file);
    const head = Buffer.alloc(12);
    await fd.read(head, 0, 12, 0);
    const { size } = await fd.stat();
    await fd.close();
    const type = head.toString('latin1', 4, 8) === 'ftyp' ? 'video/mp4' : head.readUInt32BE(0) === 0x1a45dfa3 ? 'video/webm' : null;
    if (!type) throw badRequest('That is not a video');
    Object.assign(p, { status: 'ready', type, size, progress: 1, at: Date.now() });
  } catch (err) {
    p.file = null;
    fs.rm(file, { force: true }, () => {});
    throw err;
  }
}

export function dropPreviews(userId, projectId) {
  for (const p of previews.values()) if (p.userId === userId && p.projectId === projectId && p.status !== 'rendering') drop(p);
}

/** GET /api/mcp/previews/<id>.mp4: no session, the address is the key. */
export function sendPreview(req, res) {
  const p = previews.get(String(req.params.file).replace(/\.(mp4|webm)$/, ''));
  if (p?.status !== 'ready') return res.status(404).json({ error: 'This preview is gone. Ask for a new one.' });
  res.set({
    'Content-Type': p.type,
    'Cache-Control': 'private, max-age=3600',
    'Cross-Origin-Resource-Policy': 'cross-origin', // the chat app's player is on another site
    'Content-Security-Policy': "default-src 'none'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex',
  });
  res.sendFile(p.file, { cacheControl: false, dotfiles: 'allow' }, (err) => {
    if (err && !res.headersSent) res.status(err.status || 404).end();
  });
}
