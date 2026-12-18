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
//   GET    /api/studio/projects/:id/checkpoints         saved states to go back to (lib/checkpoints.js)
//   POST   /api/studio/projects/:id/checkpoints         { name } save the project as it is on the server
//   GET    /api/studio/projects/:id/checkpoints/:cid    its document + where its media files are
//   DELETE /api/studio/projects/:id/checkpoints/:cid
//   GET    /api/studio/projects/:id/events        live changes and the AI assistant's activity (SSE)
//   POST   /api/studio/projects/:id/agent/replies/:requestId   the editor's answer to an assistant's request
//   POST   /api/studio/projects/:id/agent/pause   { paused } the "Pause AI" button
//   PUT    /api/studio/projects/:id/agent/previews/:previewId   a preview video the editor rendered for an assistant
//   POST   /api/studio/projects/:id/agent/previews/:previewId   { progress } how far it is
//   POST   /api/studio/projects/:id/agent/hidden   { error } the server's own editor could not open the project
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
import { badRequest, notFound } from '../lib/errors.js';
import { assertStorageFor, currentUsage } from '../lib/plans.js';
import { rateLimit } from '../lib/rate-limit.js';
import { addPartRoutes, readUploadToken, startDirectUpload, tooBigForToken } from '../lib/direct-upload.js';
import { deleteCheckpoint, deleteCheckpoints, listCheckpoints, readCheckpoint, saveCheckpoint } from '../lib/checkpoints.js';
import { deleteKeys, objectSize, userKey } from '../lib/s3.js';
import { deleteUnusedKeys, removeStudioFolder } from '../lib/storage.js';
import { hiddenFailed } from '../lib/mcp/hidden.js';
import { dropPreviews, previewProgress, receivePreview } from '../lib/mcp/previews.js';
import { answerRequest, isPaused, setPaused } from '../lib/mcp/editorLink.js';
import { SUMMARY_FIELDS, cleanId, loadProject, onProjectEvent, parseJson, saveProject, summary } from '../lib/studioProjects.js';

const router = Router();

const AUDIENCE = 'studio-media';

// The Studio edit made from a caption project, if any device made one already. Edits saved before
// capflowIds existed are found by their document text.
router.get('/projects/by-framity/:capflowId', async (req, res) => {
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
  try {
    res.json(await saveProject(req.user.id, clientId, doc, { baseVersion, force, source: req.renderer ? 'mcp' : 'editor' }));
  } catch (err) {
    if (err.status === 409 && err.details) return res.status(409).json({ error: err.message, ...err.details });
    throw err;
  }
});

// Live changes to one project for the open editor (Server-Sent Events): a save from another
// device or an AI assistant (MCP), or an assistant asking for an export. The editor reloads the
// project when it has nothing unsaved, so edits show up within a second.
router.get('/projects/:id/events', (req, res) => {
  const clientId = cleanId(req.params.id);
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    // nginx: pass each event straight through
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders?.();
  res.write('retry: 5000\n\n');
  const isHidden = !!req.renderer;
  const send = (event) => {
    // an assistant's request is for the user's editors or for the one on the server, never both
    if (event.type === 'request' && !!event.hidden !== isHidden) return;
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  };
  const off = onProjectEvent(req.user.id, clientId, send, { isHidden });
  send({ type: 'agent-paused', paused: isPaused(req.user.id, clientId) });
  // a comment every 25 s keeps proxies from closing an idle stream
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => {
    clearInterval(ping);
    off();
  });
});

// An AI assistant asked this editor for something (a 'request' event): its answer
router.post('/projects/:id/agent/replies/:requestId', (req, res) => {
  const ok = answerRequest(req.user.id, cleanId(req.params.id), String(req.params.requestId), req.body && typeof req.body === 'object' ? req.body : {});
  res.json({ ok }); // false: another tab was faster, or it took too long
});

router.put('/projects/:id/agent/previews/:previewId', async (req, res) => {
  await receivePreview(req.user.id, cleanId(req.params.id), req.params.previewId, req);
  res.json({ ok: true });
});

router.post('/projects/:id/agent/previews/:previewId', (req, res) => {
  previewProgress(req.user.id, cleanId(req.params.id), req.params.previewId, req.body?.progress);
  res.json({ ok: true });
});

router.post('/projects/:id/agent/hidden', (req, res) => {
  if (req.renderer) hiddenFailed(req.user.id, cleanId(req.params.id), req.body?.error);
  res.json({ ok: true });
});

router.post('/projects/:id/agent/pause', (req, res) => {
  const clientId = cleanId(req.params.id);
  setPaused(req.user.id, clientId, !!req.body?.paused);
  res.json({ paused: isPaused(req.user.id, clientId) });
});

router.get('/projects/:id/checkpoints', async (req, res) => {
  res.json({ checkpoints: await listCheckpoints(req.user.id, cleanId(req.params.id)) });
});

router.post('/projects/:id/checkpoints', rateLimit({ name: 'checkpoints', limit: 60, windowMs: 60 * 60 * 1000, keyFn: (req) => req.user.id }), async (req, res) => {
  const { project } = await loadProject(req.user.id, cleanId(req.params.id));
  res.json({ checkpoint: await saveCheckpoint(project, typeof req.body?.name === 'string' ? req.body.name : '', 'user') });
});

router.get('/projects/:id/checkpoints/:cid', async (req, res) => {
  const { checkpoint, doc } = await readCheckpoint(req.user.id, cleanId(req.params.id), cleanId(req.params.cid));
  const media = await prisma.studioMedia.findMany({ where: { userId: req.user.id, mediaId: { in: (doc.media || []).map((m) => m.id) } }, select: { mediaId: true, key: true } });
  res.json({ checkpoint, doc, media: Object.fromEntries(media.map((m) => [m.mediaId, m.key])) });
});

router.delete('/projects/:id/checkpoints/:cid', async (req, res) => {
  await deleteCheckpoint(req.user.id, cleanId(req.params.id), cleanId(req.params.cid));
  res.json({ ok: true });
});

router.delete('/projects/:id', async (req, res) => {
  const clientId = cleanId(req.params.id);
  const media = await prisma.studioMedia.findMany({ where: { userId: req.user.id, projectId: clientId }, select: { key: true } });
  await prisma.studioMedia.deleteMany({ where: { userId: req.user.id, projectId: clientId } });
  await prisma.studioProject.deleteMany({ where: { userId: req.user.id, clientId } });
  await deleteCheckpoints(req.user.id, clientId);
  dropPreviews(req.user.id, clientId);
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
    // no limit on the size of one file: only the storage left on the plan can stop it
    // (one signed POST stops at 4.5 GB; startDirectUpload says so if parts are off)
    const { plan } = await currentUsage(req.user.id);
    await assertStorageFor(req.user.id, plan, size);

    res.json(
      await startDirectUpload({
        key: userKey(req.user.id, 'uploads', `studio_${crypto.randomUUID()}${mediaExt(name)}`),
        size,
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
  // a signed POST enforces the declared size itself; parts don't, so check what arrived
  if (tooBigForToken(details, size)) {
    await deleteKeys([details.key]);
    throw badRequest('The file that arrived is bigger than the one the sync was started for. Please sync again.');
  }

  const where = { userId_mediaId: { userId: req.user.id, mediaId: details.mediaId } };
  const existing = await prisma.studioMedia.findUnique({ where });
  if (existing) {
    // two syncs raced: keep the first copy
    if (existing.key !== details.key) await deleteKeys([details.key]);
    return res.json({ key: existing.key });
  }
  // checked again with the real size: several files may have passed /start together
  const { plan } = await currentUsage(req.user.id);
  try {
    await assertStorageFor(req.user.id, plan, size);
  } catch (err) {
    await deleteKeys([details.key]);
    throw err;
  }
  await prisma.studioMedia.create({ data: { userId: req.user.id, projectId: details.projectId, mediaId: details.mediaId, key: details.key, size } });
  res.json({ key: details.key });
});

export default router;
