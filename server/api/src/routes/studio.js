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
//        ?client=<id>: this editor, for who is here ('people', 'moved' events)
//   POST   /api/studio/projects/:id/here          { client, time, selection, x, y } where this editor's user is
//   GET    /api/studio/projects/:id/sharing       invite links and who joined (owner)
//   POST   /api/studio/projects/:id/sharing/:role            make the link for "comment" or "edit"; DELETE stops it
//   PUT    /api/studio/projects/:id/members/:memberId        { role }; DELETE takes them out
//   POST   /api/studio/join                       { token } join a project with an invite link
//   GET    /api/studio/projects/:id/comments      POST { text, time, x, y } | { text, parentId }
//   PATCH  /api/studio/projects/:id/comments/:cid { text } | { done }; DELETE
//   POST   /api/studio/projects/:id/agent/replies/:requestId   the editor's answer to an assistant's request
//   POST   /api/studio/projects/:id/agent/pause   { paused } the "Pause AI" button
//   PUT    /api/studio/projects/:id/agent/previews/:previewId   a preview video the editor rendered for an assistant
//   POST   /api/studio/projects/:id/agent/previews/:previewId   { progress } how far it is
//   PUT    /api/studio/projects/:id/agent/sounds/:soundId   a sound the editor made for an assistant
//   POST   /api/studio/cutout?title=              a photo as the body: its background removed (lib/photoCutout.js)
//   POST   /api/studio/projects/:id/agent/hidden   { error } the server's own editor could not open the project
//
// Every save also updates the project's Storage folder (lib/storage.js), so the media library
// shows up in the dashboard's Storage.
//
// Saves carry the version the browser last synced. If the server copy moved on since (another
// device saved), the save is refused with 409 unless `force` is set, so nothing is overwritten
// silently.
//
// A project can be shared (lib/sharing.js): accessTo() says whose it is and what this person may do.
import express, { Router } from 'express';
import crypto from 'crypto';
import path from 'path';
import { prisma } from '../db.js';
import { CUTOUT_MAX_BYTES } from '@framity/shared/studio/photoCutout';
import { badRequest, notFound } from '../lib/errors.js';
import { assertStorageFor, currentUsage } from '../lib/plans.js';
import { rateLimit } from '../lib/rate-limit.js';
import { addPartRoutes, readUploadToken, startDirectUpload, tooBigForToken } from '../lib/direct-upload.js';
import { deleteCheckpoint, deleteCheckpoints, listCheckpoints, readCheckpoint, saveCheckpoint } from '../lib/checkpoints.js';
import { deleteKeys, objectSize, ownerFromKey, userKey } from '../lib/s3.js';
import { deleteUnusedKeys, removeStudioFolder } from '../lib/storage.js';
import { hiddenFailed } from '../lib/mcp/hidden.js';
import { dropPreviews, previewProgress, receivePreview } from '../lib/mcp/previews.js';
import { serverWork, startWork } from '../lib/mcp/serverWork.js';
import { receiveSound } from '../lib/mcp/sounds.js';
import { cutOutPhoto, cutoutFile } from '../lib/photoCutout.js';
import { cleanLine, hasVoice, speak, spokenFile } from '../lib/speech.js';
import { answerRequest, isPaused, setPaused } from '../lib/mcp/editorLink.js';
import { accessTo, addComment, changeComment, cleanClient, deleteComment, deleteSharing, enter, joinWith, listComments, makeLink, moved, removeLink, removeMember, setRole, sharedWith, sharingOf } from '../lib/sharing.js';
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
  const shared = await sharedWith(req.user.id, SUMMARY_FIELDS);
  res.json({ projects: [...projects.map(summary), ...shared.map((s) => ({ ...summary(s.project), shared: { role: s.role, owner: s.owner } }))] });
});

router.get('/projects/:id', async (req, res) => {
  const clientId = cleanId(req.params.id);
  const { ownerId, role } = await accessTo(req, clientId);
  const project = await prisma.studioProject.findUnique({ where: { userId_clientId: { userId: ownerId, clientId } }, include: { user: { select: { name: true } } } });
  if (!project) throw notFound('Project not found');
  const media = await prisma.studioMedia.findMany({ where: { userId: ownerId, projectId: clientId }, select: { mediaId: true, key: true } });
  res.json({
    ...(role === 'owner' ? {} : { shared: { role, owner: project.user?.name || 'Someone' } }),
    project: summary(project),
    doc: parseJson(project.doc),
    media: Object.fromEntries(media.map((m) => [m.mediaId, m.key])),
  });
});

router.put('/projects/:id', async (req, res) => {
  const clientId = cleanId(req.params.id);
  const { doc, baseVersion, force } = req.body ?? {};
  const { ownerId, role } = await accessTo(req, clientId, 'edit');
  try {
    // (nobody puts their version over the owner's project unseen: changes made at the same time are merged)
    res.json(await saveProject(ownerId, clientId, doc, { baseVersion, force: role === 'owner' && force, source: req.renderer ? 'mcp' : 'editor', client: cleanClient(req.body?.client) }));
  } catch (err) {
    if (err.status === 409 && err.details) return res.status(409).json({ error: err.message, ...err.details });
    throw err;
  }
});

// Live changes to one project for the open editor (Server-Sent Events): a save from another
// device or an AI assistant (MCP), or an assistant asking for an export. The editor reloads the
// project when it has nothing unsaved, so edits show up within a second.
router.get('/projects/:id/events', async (req, res) => {
  const clientId = cleanId(req.params.id);
  const { ownerId, role } = await accessTo(req, clientId);
  const guest = role !== 'owner';
  const client = req.renderer ? null : cleanClient(req.query.client);
  // (someone taken out of the project is cut off by it)
  if (guest && !client) throw badRequest('client is missing');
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
    if (res.writableEnded) return; // just cut off
    // an assistant's request is for the user's editors or for the one on the server, never both
    if (event.type === 'request' && !!event.hidden !== isHidden) return;
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  };
  const off = onProjectEvent(ownerId, clientId, send, { isHidden, isGuest: guest });
  send({ type: 'role', role });
  if (!guest) send({ type: 'agent-paused', paused: isPaused(ownerId, clientId) });
  const leave = client ? enter(ownerId, clientId, { client, user: req.user, role, close: () => res.end() }) : null;
  // a comment every 25 s keeps proxies from closing an idle stream
  const ping = setInterval(() => res.writableEnded || res.write(': ping\n\n'), 25_000);
  req.on('close', () => {
    clearInterval(ping);
    off();
    leave?.();
  });
});

const perUser = (name, limit, windowMs) => rateLimit({ name, limit, windowMs, keyFn: (req) => req.user.id });

router.post('/projects/:id/here', perUser('studio-here', 1200, 60 * 1000), async (req, res) => {
  const clientId = cleanId(req.params.id);
  const { ownerId } = await accessTo(req, clientId);
  res.json({ ok: moved(ownerId, clientId, cleanClient(req.body?.client), req.user.id, req.body) });
});

router.post('/join', perUser('studio-join', 60, 60 * 60 * 1000), async (req, res) => {
  res.json(await joinWith(req.user, req.body?.token));
});

router.get('/projects/:id/sharing', async (req, res) => {
  const clientId = cleanId(req.params.id);
  const { ownerId } = await accessTo(req, clientId, 'owner');
  res.json(await sharingOf(ownerId, clientId));
});

router.post('/projects/:id/sharing/:role', perUser('studio-share', 60, 60 * 60 * 1000), async (req, res) => {
  const clientId = cleanId(req.params.id);
  const { ownerId } = await accessTo(req, clientId, 'owner');
  res.json({ token: await makeLink(ownerId, clientId, req.params.role) });
});

router.delete('/projects/:id/sharing/:role', async (req, res) => {
  const clientId = cleanId(req.params.id);
  const { ownerId } = await accessTo(req, clientId, 'owner');
  await removeLink(ownerId, clientId, req.params.role);
  res.json({ ok: true });
});

router.put('/projects/:id/members/:memberId', async (req, res) => {
  const clientId = cleanId(req.params.id);
  const { ownerId } = await accessTo(req, clientId, 'owner');
  await setRole(ownerId, clientId, cleanId(req.params.memberId), req.body?.role);
  res.json({ ok: true });
});

router.delete('/projects/:id/members/:memberId', async (req, res) => {
  const clientId = cleanId(req.params.id);
  const { ownerId } = await accessTo(req, clientId, 'owner');
  await removeMember(ownerId, clientId, cleanId(req.params.memberId));
  res.json({ ok: true });
});

router.get('/projects/:id/comments', async (req, res) => {
  const clientId = cleanId(req.params.id);
  const { ownerId, role } = await accessTo(req, clientId);
  res.json({ comments: await listComments(ownerId, clientId), me: req.user.id, owner: role === 'owner' });
});

router.post('/projects/:id/comments', perUser('studio-comment', 60, 60 * 1000), async (req, res) => {
  const clientId = cleanId(req.params.id);
  const { ownerId } = await accessTo(req, clientId);
  res.json({ comment: await addComment(ownerId, clientId, req.user.id, req.body) });
});

router.patch('/projects/:id/comments/:cid', perUser('studio-comment', 60, 60 * 1000), async (req, res) => {
  const clientId = cleanId(req.params.id);
  const { ownerId } = await accessTo(req, clientId);
  res.json({ comment: await changeComment(ownerId, clientId, cleanId(req.params.cid), req.user.id, req.body) });
});

router.delete('/projects/:id/comments/:cid', async (req, res) => {
  const clientId = cleanId(req.params.id);
  const { ownerId } = await accessTo(req, clientId);
  await deleteComment(ownerId, clientId, cleanId(req.params.cid), req.user.id);
  res.json({ ok: true });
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

// ---- text to voice (the Sound panel). Making one can take minutes, so it goes on in the background ---

router.get('/voice', async (req, res) => {
  const usage = await currentUsage(req.user.id);
  res.json({ available: hasVoice(), minutes: req.user.role === 'admin' ? null : usage.trial?.expired ? 0 : usage.remaining });
});

// { lines: [{ text }], voice, instructions, speed, pitch, emotion, style, strength, seed, title } -> { sounds: [{ id, seconds }], minutes } or { running, work_id }
router.post('/voice', perUser('studio-voice', 120, 60 * 60 * 1000), async (req, res) => {
  const { lines, voice, instructions, speed, pitch, emotion, style, strength, seed, title } = req.body || {};
  if (!Array.isArray(lines) || !lines.length || lines.length > 100) throw badRequest('Write what to say (at most 100 lines at once)');
  const clean = lines.map((l) => cleanLine({ text: l?.text, voice, instructions, speed, pitch, emotion, style, strength, seed }));
  if (clean.reduce((sum, l) => sum + l.text.length, 0) > 20_000) throw badRequest('At most 20,000 characters at once');
  res.json(await startWork(req.user.id, 'voice', async (report) => {
    const { sounds, minutes } = await speak(req.user, clean, { title: typeof title === 'string' ? title.slice(0, 120) : null, report });
    return { sounds: sounds.map(({ id, seconds }) => ({ id, seconds })), minutes };
  }, { wait: 20_000 }));
});

router.get('/voice/work/:workId', async (req, res) => {
  res.json(await serverWork(req.user.id, 'voice', req.params.workId, { wait: 20_000 }));
});

router.get('/voice/:voiceId/file', (req, res) => {
  const file = spokenFile(req.user.id, req.params.voiceId);
  if (!file) throw notFound('This voice is no longer kept. Make it again.');
  res.set({ 'Content-Type': 'audio/wav', 'Cache-Control': 'private, no-store' }).send(file);
});

// ---- a photo without its background: the photo is the body -> { id, minutes } or { running, work_id } ---

router.post('/cutout', perUser('studio-cutout', 120, 60 * 60 * 1000), express.raw({ type: 'image/*', limit: CUTOUT_MAX_BYTES }), async (req, res) => {
  if (!Buffer.isBuffer(req.body)) throw badRequest('Send a photo');
  const title = typeof req.query.title === 'string' && req.query.title ? req.query.title.slice(0, 120) : null;
  res.json(await startWork(req.user.id, 'cutout', async (report) => {
    const { id, minutes } = await cutOutPhoto(req.user, req.body, { title, report });
    return { id, minutes };
  }, { wait: 20_000 }));
});

router.get('/cutout/work/:workId', async (req, res) => {
  res.json(await serverWork(req.user.id, 'cutout', req.params.workId, { wait: 20_000 }));
});

router.get('/cutout/:cutoutId/file', (req, res) => {
  const file = cutoutFile(req.user.id, req.params.cutoutId);
  if (!file) throw notFound('This cutout is no longer kept. Make it again.');
  res.set({ 'Content-Type': 'image/webp', 'Cache-Control': 'private, no-store' }).send(file);
});

router.put('/projects/:id/agent/sounds/:soundId', async (req, res) => {
  await receiveSound(req.user.id, cleanId(req.params.id), req.params.soundId, req);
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
  const clientId = cleanId(req.params.id);
  const { ownerId } = await accessTo(req, clientId, 'edit');
  res.json({ checkpoints: await listCheckpoints(ownerId, clientId) });
});

router.post('/projects/:id/checkpoints', rateLimit({ name: 'checkpoints', limit: 60, windowMs: 60 * 60 * 1000, keyFn: (req) => req.user.id }), async (req, res) => {
  const clientId = cleanId(req.params.id);
  const { ownerId } = await accessTo(req, clientId, 'edit');
  const { project } = await loadProject(ownerId, clientId);
  res.json({ checkpoint: await saveCheckpoint(project, typeof req.body?.name === 'string' ? req.body.name : '', 'user') });
});

router.get('/projects/:id/checkpoints/:cid', async (req, res) => {
  const clientId = cleanId(req.params.id);
  const { ownerId, role } = await accessTo(req, clientId, 'edit');
  const { checkpoint, doc } = await readCheckpoint(ownerId, clientId, cleanId(req.params.cid));
  // (a guest gets this project's files, never others of the owner's)
  const media = await prisma.studioMedia.findMany({ where: { userId: ownerId, mediaId: { in: (doc.media || []).map((m) => m.id) }, ...(role === 'owner' ? {} : { projectId: clientId }) }, select: { mediaId: true, key: true } });
  res.json({ checkpoint, doc, media: Object.fromEntries(media.map((m) => [m.mediaId, m.key])) });
});

router.delete('/projects/:id/checkpoints/:cid', async (req, res) => {
  const clientId = cleanId(req.params.id);
  const { ownerId } = await accessTo(req, clientId, 'owner');
  await deleteCheckpoint(ownerId, clientId, cleanId(req.params.cid));
  res.json({ ok: true });
});

router.delete('/projects/:id', async (req, res) => {
  const clientId = cleanId(req.params.id);
  const { ownerId, role } = await accessTo(req, clientId);
  if (role !== 'owner') {
    // someone else's project: deleting it from your list leaves it
    await removeMember(ownerId, clientId, req.user.id);
    return res.json({ ok: true, left: true });
  }
  const media = await prisma.studioMedia.findMany({ where: { userId: req.user.id, projectId: clientId }, select: { key: true } });
  await prisma.studioMedia.deleteMany({ where: { userId: req.user.id, projectId: clientId } });
  await prisma.studioProject.deleteMany({ where: { userId: req.user.id, clientId } });
  await deleteCheckpoints(req.user.id, clientId);
  await deleteSharing(req.user.id, clientId);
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

    const { ownerId, role } = await accessTo(req, projectId, 'edit');

    // already up there (synced before, from another device, or taken from Storage)
    const existing = await prisma.studioMedia.findUnique({ where: { userId_mediaId: { userId: ownerId, mediaId } } });
    if (existing && role !== 'owner' && existing.projectId !== projectId) throw badRequest('This file is already used in another project');
    if (existing) return res.json({ exists: true, key: existing.key });

    if (!Number.isFinite(size) || size <= 0) throw badRequest('Invalid file size');
    // no limit on the size of one file: only the storage left on the plan can stop it
    // (one signed POST stops at 4.5 GB; startDirectUpload says so if parts are off)
    // (files of a shared project are its owner's)
    const { plan } = await currentUsage(ownerId);
    await assertStorageFor(ownerId, plan, size);

    res.json(
      await startDirectUpload({
        key: userKey(ownerId, 'uploads', `studio_${crypto.randomUUID()}${mediaExt(name)}`),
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
  const { ownerId } = await accessTo(req, details.projectId, 'edit');
  if (ownerFromKey(details.key) !== ownerId) throw badRequest('Invalid upload');

  const size = await objectSize(details.key);
  if (size === null) throw badRequest('The file never arrived. Please sync again.');
  // a signed POST enforces the declared size itself; parts don't, so check what arrived
  if (tooBigForToken(details, size)) {
    await deleteKeys([details.key]);
    throw badRequest('The file that arrived is bigger than the one the sync was started for. Please sync again.');
  }

  const where = { userId_mediaId: { userId: ownerId, mediaId: details.mediaId } };
  const existing = await prisma.studioMedia.findUnique({ where });
  if (existing) {
    // two syncs raced: keep the first copy
    if (existing.key !== details.key) await deleteKeys([details.key]);
    return res.json({ key: existing.key });
  }
  // checked again with the real size: several files may have passed /start together
  const { plan } = await currentUsage(ownerId);
  try {
    await assertStorageFor(ownerId, plan, size);
  } catch (err) {
    await deleteKeys([details.key]);
    throw err;
  }
  await prisma.studioMedia.create({ data: { userId: ownerId, projectId: details.projectId, mediaId: details.mediaId, key: details.key, size } });
  res.json({ key: details.key });
});

export default router;
