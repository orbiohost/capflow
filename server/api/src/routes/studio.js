// Studio cloud sync. The editor keeps projects in the browser (IndexedDB); these routes keep a
// copy on the server so the same projects open on any device the user signs in on.
//
//   GET    /api/studio/projects            list (no documents)
//   GET    /api/studio/projects/:id        one document + where its media files are
//   PUT    /api/studio/projects/:id        save { doc, baseVersion, force? }
//   DELETE /api/studio/projects/:id        delete it and its media files
//   POST   /api/studio/media/start         { projectId, mediaId, name, size } -> signed S3 form
//   POST   /api/studio/media/parts         { token, partNumbers } -> signed PUT URLs (multipart)
//   POST   /api/studio/media/complete      { token, parts } stitches a multipart upload
//   POST   /api/studio/media/abort         { token } gives a multipart upload up
//   POST   /api/studio/media/finish        { token } once the file is in S3
//
// Every save also updates the project's Storage folder (lib/storage.js), so the media library
// shows up in the dashboard's Storage.
//
// Saves carry the version the browser last synced. If the server copy moved on since (another
// device saved), the save is refused with 409 unless `force` is set, so nothing is overwritten
// silently.
import { Router } from 'express';
import crypto from 'crypto';
import path from 'path';
import { prisma } from '../db.js';
import { badRequest, HttpError, notFound } from '../lib/errors.js';
import { assertStorageFor, currentUsage, uploadLimitBytes } from '../lib/plans.js';
import { rateLimit } from '../lib/rate-limit.js';
import { addPartRoutes, MAX_SINGLE_BYTES, readUploadToken, startDirectUpload } from '../lib/direct-upload.js';
import { deleteKeys, objectSize } from '../lib/s3.js';
import { deleteUnusedKeys, reconcileStudioFolder, removeStudioFolder } from '../lib/storage.js';

const router = Router();

const MB = 1024 * 1024;
// MongoDB documents top out at 16 MB; leave room for the other fields
const MAX_DOC_BYTES = 12 * MB;
const MAX_THUMB_CHARS = 300_000;
const ID = /^[\w-]{1,80}$/;
const AUDIENCE = 'studio-media';

function cleanId(value, what = 'id') {
  const id = String(value ?? '');
  if (!ID.test(id)) throw badRequest(`Invalid ${what}`);
  return id;
}

function parseJson(text, fallback = null) {
  try {
    return text ? JSON.parse(text) : fallback;
  } catch {
    return fallback;
  }
}

const summary = (p) => ({
  id: p.clientId,
  name: p.name,
  thumb: p.thumb,
  settings: parseJson(p.settings),
  clipCount: p.clipCount,
  version: p.version,
  updatedAt: p.docUpdatedAt,
  capflowIds: p.capflowIds || [],
});

const SUMMARY_FIELDS = { clientId: true, name: true, thumb: true, settings: true, clipCount: true, version: true, docUpdatedAt: true, capflowIds: true };

/** The caption projects a Studio document's transcripts come from. */
function capflowIdsOf(doc) {
  const cap = doc.captions || {};
  const ids = [cap.capflowProjectId, ...(Array.isArray(cap.others) ? cap.others.map((o) => o?.capflowProjectId) : []), doc.subtitleSource?.capflowProjectId];
  return [...new Set(ids.filter((id) => typeof id === 'string' && ID.test(id)))].slice(0, 200);
}

// The Studio edit made from a caption project, if any device made one already. Edits saved before
// capflowIds existed are found by their document text.
router.get('/projects/by-capflow/:capflowId', async (req, res) => {
  const capflowId = cleanId(req.params.capflowId, 'project id');
  const matches = await prisma.studioProject.findMany({
    where: {
      userId: req.user.id,
      OR: [{ capflowIds: { has: capflowId } }, { doc: { contains: `"capflowProjectId":"${capflowId}"` } }],
    },
    select: { clientId: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
  if (!matches.length) throw notFound('No Studio edit for this project');
  // the one opened from it (fixed id) wins over copies of it
  const own = matches.find((m) => m.clientId === `p_cf_${capflowId}`) || matches[0];
  res.json({ id: own.clientId });
});

router.get('/projects', async (req, res) => {
  const projects = await prisma.studioProject.findMany({
    where: { userId: req.user.id },
    select: SUMMARY_FIELDS,
    orderBy: { docUpdatedAt: 'desc' },
  });
  res.json({ projects: projects.map(summary) });
});

router.get('/projects/:id', async (req, res) => {
  const clientId = cleanId(req.params.id);
  const project = await prisma.studioProject.findUnique({ where: { userId_clientId: { userId: req.user.id, clientId } } });
  if (!project) throw notFound('Project not found');
  const media = await prisma.studioMedia.findMany({ where: { userId: req.user.id, projectId: clientId }, select: { mediaId: true, key: true } });
  res.json({
    project: summary(project),
    doc: parseJson(project.doc),
    media: Object.fromEntries(media.map((m) => [m.mediaId, m.key])),
  });
});

router.put('/projects/:id', async (req, res) => {
  const clientId = cleanId(req.params.id);
  const { doc, baseVersion, force } = req.body ?? {};
  if (!doc || typeof doc !== 'object' || Array.isArray(doc) || doc.id !== clientId) throw badRequest('Invalid project');
  if (!Array.isArray(doc.clips) || !Array.isArray(doc.media) || !Array.isArray(doc.tracks)) throw badRequest('Invalid project');

  // the thumbnail is stored on its own (for the list), not twice
  const { thumb: rawThumb, ...rest } = doc;
  const text = JSON.stringify(rest);
  if (Buffer.byteLength(text) > MAX_DOC_BYTES) throw new HttpError(413, 'This project is too large to sync.');
  const thumb = typeof rawThumb === 'string' && rawThumb.startsWith('data:image/') && rawThumb.length <= MAX_THUMB_CHARS ? rawThumb : null;

  const where = { userId_clientId: { userId: req.user.id, clientId } };
  const existing = await prisma.studioProject.findUnique({ where, select: { version: true, docUpdatedAt: true } });
  if (existing && !force && baseVersion !== existing.version) {
    return res.status(409).json({
      error: 'This project was changed on another device since you last synced.',
      version: existing.version,
      updatedAt: existing.docUpdatedAt,
    });
  }

  const data = {
    name: String(doc.name || 'Untitled project').slice(0, 200),
    thumb,
    settings: JSON.stringify({ aspect: doc.settings?.aspect ?? null, resolution: doc.settings?.resolution ?? null }),
    clipCount: doc.clips.length,
    capflowIds: capflowIdsOf(doc),
    doc: text,
    docUpdatedAt: Number(doc.updatedAt) || Date.now(),
  };
  const saved = existing
    ? await prisma.studioProject.update({ where, data: { ...data, version: existing.version + 1 } })
    : await prisma.studioProject.create({ data: { ...data, userId: req.user.id, clientId, version: 1 } });
  // the project is saved either way: a Storage hiccup is fixed by the next save
  await reconcileStudioFolder(req.user.id, clientId, doc).catch((err) => console.warn('studio: storage folder update failed', clientId, err.message));
  res.json({ version: saved.version, updatedAt: saved.docUpdatedAt });
});

router.delete('/projects/:id', async (req, res) => {
  const clientId = cleanId(req.params.id);
  const media = await prisma.studioMedia.findMany({ where: { userId: req.user.id, projectId: clientId }, select: { key: true } });
  await prisma.studioMedia.deleteMany({ where: { userId: req.user.id, projectId: clientId } });
  await prisma.studioProject.deleteMany({ where: { userId: req.user.id, clientId } });
  const folderKeys = await removeStudioFolder(req.user.id, clientId);
  // files shared with Storage or a caption project stay while those still use them
  await deleteUnusedKeys([...media.map((m) => m.key), ...folderKeys]);
  res.json({ ok: true });
});

function mediaExt(name) {
  const ext = path.extname(String(name ?? '')).toLowerCase();
  return /^\.[a-z0-9]{1,8}$/.test(ext) ? ext : '.bin';
}

router.post(
  '/media/start',
  rateLimit({ name: 'studio-media', limit: 600, windowMs: 60 * 60 * 1000, keyFn: (req) => req.user.id }),
  async (req, res) => {
    const { name, size } = req.body ?? {};
    const projectId = cleanId(req.body?.projectId, 'project');
    const mediaId = cleanId(req.body?.mediaId, 'media id');

    // already up there (synced before, from another device, or taken from Storage)
    const existing = await prisma.studioMedia.findUnique({ where: { userId_mediaId: { userId: req.user.id, mediaId } } });
    if (existing) return res.json({ exists: true, key: existing.key });

    if (!Number.isFinite(size) || size <= 0) throw badRequest('Invalid file size');
    const { plan } = await currentUsage(req.user.id);
    const limit = Math.min(uploadLimitBytes(plan), MAX_SINGLE_BYTES);
    if (size > limit) throw badRequest(`"${String(name).slice(0, 80)}" is too large to sync on your ${plan.name} plan.`);
    await assertStorageFor(req.user.id, plan, size);

    res.json(
      await startDirectUpload({
        key: `uploads/studio_${crypto.randomUUID()}${mediaExt(name)}`,
        size,
        maxBytes: limit,
        parts: req.body?.parts,
        audience: AUDIENCE,
        claims: { sub: req.user.id, projectId, mediaId },
      }),
    );
  },
);

addPartRoutes(router, '/media', AUDIENCE);

router.post('/media/finish', async (req, res) => {
  const details = readUploadToken(req, AUDIENCE);

  const size = await objectSize(details.key);
  if (size === null) throw badRequest('The file never arrived. Please sync again.');
  // a signed POST enforces the size itself; parts don't, so check what arrived
  if (details.maxBytes && size > details.maxBytes) {
    await deleteKeys([details.key]);
    throw badRequest('This file is larger than your plan allows.');
  }

  const where = { userId_mediaId: { userId: req.user.id, mediaId: details.mediaId } };
  const existing = await prisma.studioMedia.findUnique({ where });
  if (existing) {
    // two syncs raced: keep the first copy
    if (existing.key !== details.key) await deleteKeys([details.key]);
    return res.json({ key: existing.key });
  }
  await prisma.studioMedia.create({ data: { userId: req.user.id, projectId: details.projectId, mediaId: details.mediaId, key: details.key, size } });
  res.json({ key: details.key });
});

export default router;
