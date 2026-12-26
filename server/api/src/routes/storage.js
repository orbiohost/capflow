// Storage: the user's drive of folders and files (see lib/storage.js for how project folders
// follow their projects).
//
//   GET    /api/storage                        folders + storage used
//   GET    /api/storage/room                   { storage: { used, limit, remaining } } only
//   POST   /api/storage/folders                { name } -> a folder of the user's own
//   GET    /api/storage/folders/:id            one folder and its files
//   PATCH  /api/storage/folders/:id            { name } (own folders; project folders follow the project)
//   DELETE /api/storage/folders/:id            an own folder and its files
//   POST   /api/storage/upload/start           { folderId, name, size, parts? } -> how to send it to S3
//   POST   /api/storage/upload/parts|complete|abort   multipart steps
//   POST   /api/storage/upload/finish          { token, mime, meta } once the file is in S3
//   PATCH  /api/storage/files/:id              { name }
//   DELETE /api/storage/files/:id              (from a project folder: the editor drops it too)
//   POST   /api/storage/files/:id/use          { studioId, mediaId } the editor takes a file into a project
//   POST   /api/storage/files/:id/release      { studioId, mediaId } it could not be fetched: free for the next try
//   POST   /api/storage/studio/:clientId/sync  { name, captionId?, media? } the editor's view of its folder
import { Router } from 'express';
import crypto from 'crypto';
import path from 'path';
import { prisma } from '../db.js';
import { badRequest, HttpError } from '../lib/errors.js';
import { assertStorageFor, currentUsage, storageUsage } from '../lib/plans.js';
import { rateLimit } from '../lib/rate-limit.js';
import { addPartRoutes, readUploadToken, startDirectUpload, tooBigForToken } from '../lib/direct-upload.js';
import { projectDownloads } from '../lib/imports.js';
import { deleteKeys, objectSize, userKey } from '../lib/s3.js';
import {
  ATTACH_GRACE_MS,
  backfillProjectFolders,
  cleanFileMeta,
  cleanFileName,
  cleanFolderName,
  deleteFolderAndFiles,
  deleteUnusedKeys,
  ensureStudioFolder,
  fileTypeOf,
  findOwnFile,
  findOwnFolder,
  MAX_FOLDERS,
  STORAGE_EXTENSIONS,
} from '../lib/storage.js';

const router = Router();

const AUDIENCE = 'storage-upload';
const ID = /^[\w-]{1,80}$/;

function cleanId(value, what = 'id') {
  const id = String(value ?? '');
  if (!ID.test(id)) throw badRequest(`Invalid ${what}`);
  return id;
}

const folderOut = (f, stats = {}, cover = null) => ({
  id: f.id,
  name: f.name,
  kind: f.kind || 'custom',
  projectId: f.projectId ?? null,
  studioId: f.studioId ?? null,
  fileCount: stats.count || 0,
  size: stats.size || 0,
  cover,
  createdAt: f.createdAt,
  updatedAt: f.updatedAt,
});

const fileOut = (f, project) => {
  // the caption project's video: its thumbnail and details come from the project
  const fromProject = f.source === 'caption' && project;
  return {
    id: f.id,
    folderId: f.folderId,
    name: f.name,
    type: f.type,
    mime: f.mime,
    size: fromProject ? project.sizeBytes || f.size : f.size,
    width: (fromProject && project.width) || f.width,
    height: (fromProject && project.height) || f.height,
    duration: (fromProject && project.duration) || f.duration,
    thumb: f.thumb || (fromProject ? project.thumbnailPath : null),
    url: `/api/media/${f.key}`,
    mediaId: f.mediaId,
    inProject: f.inProject,
    source: f.source,
    locked: f.source === 'caption',
    createdAt: f.createdAt,
  };
};

router.get('/', async (req, res) => {
  const userId = req.user.id;
  // projects made before Storage existed get their folders the first time it opens
  await backfillProjectFolders(userId).catch((err) => console.warn('storage: backfill failed', err.message));
  const [folders, stats, { plan }] = await Promise.all([
    prisma.folder.findMany({ where: { userId }, orderBy: { updatedAt: 'desc' } }),
    prisma.storageFile.groupBy({ by: ['folderId'], where: { userId }, _count: { _all: true }, _sum: { size: true } }),
    currentUsage(userId),
  ]);
  const statsOf = new Map(stats.map((s) => [s.folderId, { count: s._count._all, size: s._sum.size || 0 }]));
  // caption projects have a small thumbnail of their own: it makes a good cover
  const captionIds = folders.map((f) => f.projectId).filter(Boolean);
  const thumbs = captionIds.length
    ? await prisma.project.findMany({ where: { id: { in: captionIds } }, select: { id: true, thumbnailPath: true } })
    : [];
  const coverOf = new Map(thumbs.map((p) => [p.id, p.thumbnailPath]));
  res.json({
    folders: folders.map((f) => folderOut(f, statsOf.get(f.id), coverOf.get(f.projectId) || null)),
    storage: await storageUsage(userId, plan),
    accept: STORAGE_EXTENSIONS,
  });
});

router.post('/folders', async (req, res) => {
  const name = cleanFolderName(req.body?.name);
  const count = await prisma.folder.count({ where: { userId: req.user.id, kind: { not: 'project' } } });
  if (count >= MAX_FOLDERS) throw badRequest(`You can have up to ${MAX_FOLDERS} folders`);
  const folder = await prisma.folder.create({ data: { userId: req.user.id, name, kind: 'custom', projectId: null, studioId: null, removedMediaIds: [] } });
  res.status(201).json({ folder: folderOut(folder) });
});

router.get('/folders/:id', async (req, res) => {
  const folder = await findOwnFolder(req.params.id, req.user.id);
  const [files, project] = await Promise.all([
    prisma.storageFile.findMany({ where: { folderId: folder.id }, orderBy: { createdAt: 'desc' } }),
    folder.projectId
      ? prisma.project.findUnique({
          where: { id: folder.projectId },
          select: { id: true, title: true, status: true, thumbnailPath: true, sizeBytes: true, width: true, height: true, duration: true, isExpired: true },
        })
      : null,
  ]);
  const size = files.reduce((n, f) => n + (f.size || 0), 0);
  res.json({ folder: folderOut(folder, { count: files.length, size }), project, files: files.map((f) => fileOut(f, project)) });
});

const onlyOwn = (folder) => {
  if (folder.kind === 'project') throw badRequest('This folder belongs to a project: it is named after it and goes when the project is deleted.');
};

router.patch('/folders/:id', async (req, res) => {
  const current = await findOwnFolder(req.params.id, req.user.id);
  onlyOwn(current);
  const folder = await prisma.folder.update({ where: { id: current.id }, data: { name: cleanFolderName(req.body?.name) } });
  res.json({ folder: folderOut(folder) });
});

router.delete('/folders/:id', async (req, res) => {
  const folder = await findOwnFolder(req.params.id, req.user.id);
  onlyOwn(folder);
  // files imported into projects from here stay in those projects (they point at the same object)
  await deleteUnusedKeys(await deleteFolderAndFiles(folder.id));
  res.json({ ok: true });
});

// ---- uploads ------------------------------------------------------------------------------------

// How much room is left, before a batch of uploads starts (each file is also checked on its own)
router.get('/room', async (req, res) => {
  const { plan } = await currentUsage(req.user.id);
  res.json({ storage: await storageUsage(req.user.id, plan) });
});

router.post(
  '/upload/start',
  rateLimit({ name: 'storage-upload', limit: 600, windowMs: 60 * 60 * 1000, keyFn: (req) => req.user.id }),
  async (req, res) => {
    const { size } = req.body ?? {};
    const folder = await findOwnFolder(req.body?.folderId, req.user.id);
    const name = cleanFileName(req.body?.name);
    const type = fileTypeOf(name);
    if (!type) throw badRequest(`"${name.slice(0, 80)}" is not a file the editor can use. Upload video, audio, images, GIF or Lottie (.json).`);
    if (!Number.isFinite(size) || size <= 0) throw badRequest('Invalid file size');

    // no limit on the size of one file: only the storage left on the plan can stop it
    const { plan } = await currentUsage(req.user.id);
    await assertStorageFor(req.user.id, plan, size);

    const ext = path.extname(name).toLowerCase();
    res.json(
      await startDirectUpload({
        key: userKey(req.user.id, 'uploads', `drive_${crypto.randomUUID()}${ext}`),
        size,
        parts: req.body?.parts,
        audience: AUDIENCE,
        claims: { sub: req.user.id, folderId: folder.id, name, type },
      }),
    );
  },
);

addPartRoutes(router, '/upload', AUDIENCE);

router.post('/upload/finish', async (req, res) => {
  const details = readUploadToken(req, AUDIENCE);

  // finishing twice (retry) returns the file made the first time
  const existing = await prisma.storageFile.findFirst({ where: { key: details.key, userId: req.user.id } });
  if (existing) return res.json({ file: fileOut(existing) });

  const size = await objectSize(details.key);
  if (size === null) throw badRequest('The file never arrived. Please upload it again.');
  // the upload is locked to the size declared at the start
  if (tooBigForToken(details, size)) {
    await deleteKeys([details.key]);
    throw badRequest('The file that arrived is bigger than the one the upload was started for. Please upload it again.');
  }
  const folder = await prisma.folder.findFirst({ where: { id: details.folderId, userId: req.user.id } });
  if (!folder) {
    await deleteKeys([details.key]);
    throw new HttpError(404, 'The folder was deleted while the file was uploading.');
  }
  // checked again with the real size: other uploads may have finished since /start
  const { plan } = await currentUsage(req.user.id);
  try {
    await assertStorageFor(req.user.id, plan, size);
  } catch (err) {
    await deleteKeys([details.key]);
    throw err;
  }

  const file = await prisma.storageFile.create({
    data: {
      userId: req.user.id,
      folderId: folder.id,
      key: details.key,
      name: details.name,
      type: details.type,
      mime: typeof req.body?.mime === 'string' ? req.body.mime.slice(0, 100) : null,
      size,
      ...cleanFileMeta(req.body?.meta),
      mediaId: null,
      source: 'upload',
    },
  });
  await prisma.folder.update({ where: { id: folder.id }, data: { updatedAt: new Date() } });
  res.status(201).json({ file: fileOut(file) });
});

// ---- files --------------------------------------------------------------------------------------

router.patch('/files/:id', async (req, res) => {
  const current = await findOwnFile(req.params.id, req.user.id);
  // media of a Studio edit is renamed in the editor, which keeps this name in step
  if (current.mediaId) throw badRequest('This file is part of a project: rename it in the editor’s Media panel.');
  const ext = path.extname(current.name);
  let name = cleanFileName(req.body?.name, current.name);
  if (ext && !name.toLowerCase().endsWith(ext.toLowerCase())) name += ext;
  const file = await prisma.storageFile.update({ where: { id: current.id }, data: { name } });
  res.json({ file: fileOut(file) });
});

router.delete('/files/:id', async (req, res) => {
  const file = await findOwnFile(req.params.id, req.user.id);
  if (file.source === 'caption') {
    throw badRequest('This is the video the captions were made from. Delete the project to remove it.');
  }
  const folder = await prisma.folder.findUnique({ where: { id: file.folderId } });
  await prisma.storageFile.delete({ where: { id: file.id } });
  if (file.mediaId && folder?.studioId) {
    // the editor drops it from the project on its next look at this folder
    await prisma.folder.update({ where: { id: folder.id }, data: { removedMediaIds: { push: file.mediaId } } });
    await prisma.studioMedia.deleteMany({ where: { userId: req.user.id, mediaId: file.mediaId } });
  }
  await deleteUnusedKeys([file.key]);
  res.json({ ok: true });
});

/**
 * The editor takes a Storage file into a project as media `mediaId`. A file waiting in the
 * project's own folder is claimed (only one device gets it); a file from another folder is
 * listed in this project's folder too. Either way no bytes are copied: the Studio media points
 * at the same object, so the editor never uploads it again.
 */
router.post('/files/:id/use', async (req, res) => {
  const userId = req.user.id;
  const file = await findOwnFile(req.params.id, userId);
  const studioId = cleanId(req.body?.studioId, 'project');
  const mediaId = cleanId(req.body?.mediaId, 'media id');
  const target = await prisma.folder.findFirst({ where: { userId, studioId } });
  if (!target) throw badRequest('Open the project once so its folder exists, then try again.');

  const media = await prisma.studioMedia.findUnique({ where: { userId_mediaId: { userId, mediaId } } });
  // an edit made before Storage synced its own copy of the caption video: link it as it is
  if (media && media.key !== file.key && file.source !== 'caption') throw badRequest('Invalid media id');

  if (file.folderId === target.id) {
    if (file.mediaId !== mediaId) {
      const claimed = await prisma.storageFile.updateMany({ where: { id: file.id, mediaId: null }, data: { mediaId } });
      if (!claimed.count) {
        const now = await prisma.storageFile.findUnique({ where: { id: file.id }, select: { mediaId: true } });
        return res.status(409).json({ error: 'Already in the project', mediaId: now?.mediaId ?? null });
      }
      // the same media listed twice (an older sync made its own row): keep this one
      await prisma.storageFile.deleteMany({ where: { folderId: target.id, mediaId, id: { not: file.id } } });
    }
  } else {
    const { id, folderId, mediaId: _m, inProject, source, createdAt, updatedAt, ...copy } = file;
    await prisma.storageFile.create({ data: { ...copy, folderId: target.id, mediaId, inProject: false, source: 'studio' } });
  }
  if (!media) await prisma.studioMedia.create({ data: { userId, projectId: studioId, mediaId, key: file.key, size: file.size } });
  res.json({ key: media?.key || file.key });
});

// The editor took a file and could not fetch it (weak network, the page closed): the file is free
// again. Without this it stayed marked as taken and never reached the project.
router.post('/files/:id/release', async (req, res) => {
  const userId = req.user.id;
  const file = await findOwnFile(req.params.id, userId);
  const studioId = cleanId(req.body?.studioId, 'project');
  const mediaId = cleanId(req.body?.mediaId, 'media id');
  const target = await prisma.folder.findFirst({ where: { userId, studioId } });
  if (target) await freeFile(userId, studioId, target.id === file.folderId ? file : await prisma.storageFile.findFirst({ where: { userId, folderId: target.id, mediaId } }), mediaId);
  res.json({ ok: true });
});

/** Take back that an editor has a file; a copy made for it out of another folder goes. */
async function freeFile(userId, studioId, file, mediaId) {
  if (!file || file.mediaId !== mediaId || file.inProject || file.source === 'caption') return;
  if (file.source === 'studio') await prisma.storageFile.deleteMany({ where: { id: file.id, inProject: { not: true } } });
  else await prisma.storageFile.updateMany({ where: { id: file.id, mediaId, inProject: { not: true } }, data: { mediaId: null } });
  await prisma.studioMedia.deleteMany({ where: { userId, mediaId, projectId: studioId } });
}

// The editor's view of its project folder: what was added (no mediaId yet) and what was deleted
router.post('/studio/:clientId/sync', async (req, res) => {
  const clientId = cleanId(req.params.clientId, 'project');
  const captionId = clientId.startsWith('p_cf_') ? clientId.slice(5) : ID.test(String(req.body?.captionId ?? '')) ? req.body.captionId : null;
  const folder = await ensureStudioFolder(req.user.id, clientId, { name: req.body?.name, captionId });
  const { downloads, timeline } = await projectDownloads(req.user.id, clientId);
  let files = await prisma.storageFile.findMany({ where: { folderId: folder.id }, orderBy: { createdAt: 'asc' } });
  // taken long ago by an editor that never got it into the project (closed halfway): offer it again.
  // The editor asking says what it holds itself, saved or not.
  if (Array.isArray(req.body?.media)) {
    const held = new Set(req.body.media.map(String));
    const stuck = files.filter((f) => f.mediaId && !f.inProject && f.source === 'upload' && !held.has(f.mediaId) && Date.now() - new Date(f.updatedAt).getTime() > ATTACH_GRACE_MS);
    for (const f of stuck) await freeFile(req.user.id, clientId, f, f.mediaId);
    if (stuck.length) files = await prisma.storageFile.findMany({ where: { folderId: folder.id }, orderBy: { createdAt: 'asc' } });
  }
  res.json({
    downloads,
    timeline,
    folder: { id: folder.id, name: folder.name, projectId: folder.projectId ?? null, removedMediaIds: folder.removedMediaIds || [] },
    files: files.map((f) => fileOut(f)),
  });
});

export default router;
