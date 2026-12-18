// Saved states of a Studio project to go back to. The user makes them in the History panel, an AI
// assistant with save_checkpoint, and one is made by itself before an assistant starts to edit.
// A checkpoint is the project document, compressed. Media files are not copied: they stay in the
// account when a project stops using them, and only go when the user deletes them in Storage.
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { prisma } from '../db.js';
import { badRequest, notFound } from './errors.js';
import { MAX_DOC_BYTES, parseJson } from './studioProjects.js';

const zip = promisify(gzip);
const unzip = promisify(gunzip);

export const MAX_NAMED = 20;
const MAX_AUTO = 10;
const QUIET_MS = 30 * 60_000; // an assistant back after this long starts a new round of edits

const FIELDS = { id: true, name: true, by: true, clipCount: true, version: true, createdAt: true };
const out = (c) => ({ id: c.id, name: c.name, by: c.by, clips: c.clipCount, version: c.version, created_at: c.createdAt });

export async function listCheckpoints(userId, projectId) {
  const rows = await prisma.studioCheckpoint.findMany({ where: { userId, projectId }, select: FIELDS, orderBy: { createdAt: 'desc' } });
  return rows.map(out);
}

/** by: 'user' | 'ai' (both named, kept until deleted) | 'auto' (the oldest ones make room). */
export async function saveCheckpoint(project, name, by) {
  const where = { userId: project.userId, projectId: project.clientId };
  if (by !== 'auto' && (await prisma.studioCheckpoint.count({ where: { ...where, by: { not: 'auto' } } })) >= MAX_NAMED) {
    throw badRequest(`This project has ${MAX_NAMED} checkpoints already. Delete one in the History panel first.`);
  }
  // eslint-disable-next-line no-control-regex
  const clean = String(name || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 100) || 'Checkpoint';
  const row = await prisma.studioCheckpoint.create({
    data: { ...where, name: clean, by, clipCount: project.clipCount, version: project.version, doc: await zip(project.doc) },
    select: FIELDS,
  });
  if (by === 'auto') {
    const old = await prisma.studioCheckpoint.findMany({ where: { ...where, by }, select: { id: true }, orderBy: { createdAt: 'desc' }, skip: MAX_AUTO });
    if (old.length) await prisma.studioCheckpoint.deleteMany({ where: { id: { in: old.map((c) => c.id) } } });
  }
  return out(row);
}

/** { checkpoint, doc } */
export async function readCheckpoint(userId, projectId, id) {
  const row = await prisma.studioCheckpoint.findFirst({ where: { id: String(id), userId, projectId } });
  if (!row) throw notFound('There is no such checkpoint in this project');
  const doc = parseJson((await unzip(row.doc, { maxOutputLength: MAX_DOC_BYTES + 1024 })).toString('utf8'));
  if (!doc) throw notFound('This checkpoint could not be read');
  return { checkpoint: out(row), doc };
}

export const deleteCheckpoint = (userId, projectId, id) => prisma.studioCheckpoint.deleteMany({ where: { id: String(id), userId, projectId } });
export const deleteCheckpoints = (userId, projectId) => prisma.studioCheckpoint.deleteMany({ where: { userId, projectId } });

const lastEdit = new Map(); // "user:project" -> when an assistant last edited it

/** Called before every edit of an assistant: the first one of a round leaves a way back. */
export async function beforeAssistantEdit(project) {
  if (!project.clipCount) return; // nothing to go back to yet, so the round has not started either
  const key = `${project.userId}:${project.clientId}`;
  const now = Date.now();
  const last = lastEdit.get(key) || 0;
  if (lastEdit.size > 5000) for (const [k, at] of lastEdit) if (now - at > QUIET_MS) lastEdit.delete(k);
  lastEdit.set(key, now);
  if (now - last < QUIET_MS) return;
  // the server may have restarted in the middle of a round
  const recent = await prisma.studioCheckpoint.findFirst({
    where: { userId: project.userId, projectId: project.clientId, by: 'auto', createdAt: { gt: new Date(now - QUIET_MS) } },
    select: { id: true },
  });
  if (!recent) await saveCheckpoint(project, 'Before AI edits', 'auto');
}
