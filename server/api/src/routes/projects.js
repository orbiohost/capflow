import { Router } from 'express';
import { normalizeEngine, TRANSLATION_TARGETS } from '@framity/shared';
import { prisma } from '../db.js';
import { badRequest, HttpError } from '../lib/errors.js';
import {
  deleteProjectFiles,
  findAccessibleProject,
  findOwnProject,
  queueTranscription,
  queueTranslation,
} from '../lib/projects.js';
import { cleanLanguage, cleanTitle, validateStyle, validateTranscript } from '../lib/validate.js';
import { ensureCaptionFolder, removeCaptionFolder, renameProjectFolder } from '../lib/storage.js';
import { assertCanProcess } from '../lib/plans.js';
import { hit, rateLimit } from '../lib/rate-limit.js';
import { objectSize, toKey } from '../lib/s3.js';

const router = Router();

const translationTargets = TRANSLATION_TARGETS.map((t) => t.value);

// The user's projects, newest first, each with its latest job
router.get('/', async (req, res) => {
  // Only what the dashboard cards show: transcripts and styles can be hundreds of KB each
  const projects = await prisma.project.findMany({
    where: { userId: req.user.id },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      title: true,
      status: true,
      language: true,
      modelQuality: true,
      duration: true,
      thumbnailPath: true,
      isExpired: true,
      createdAt: true,
      updatedAt: true,
      jobs: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, type: true, status: true, progress: true } },
    },
  });
  res.json({ projects });
});

router.get('/:id', async (req, res) => {
  const project = await findAccessibleProject(req.params.id, req.user, {
    jobs: { orderBy: { createdAt: 'desc' } },
  });
  res.json({ project: await prepareForEditor(project) });
});

/**
 * One-time upkeep for projects made before these fields existed:
 *  - record the upload's size (the editor shows real MB while loading)
 *  - queue the editor preview check, so fragmented / heavy uploads get a copy that plays smoothly
 */
async function prepareForEditor(project) {
  const ready = ['ready', 'done'].includes(project.status) && !project.isExpired;
  const changes = {};

  if (project.sizeBytes == null && ready) {
    const key = toKey(project.videoPath);
    const size = key ? await objectSize(key).catch(() => null) : null;
    if (size != null) changes.sizeBytes = size;
  }
  if (project.previewStatus == null && !project.previewPath && ready) {
    changes.previewStatus = 'queued';
    await prisma.job.create({ data: { projectId: project.id, type: 'preview', status: 'queued', progress: 0 } });
  }

  if (!Object.keys(changes).length) return project;
  await prisma.project.update({ where: { id: project.id }, data: changes });
  return { ...project, ...changes };
}

// Light poll while a project is processed: its status and the running job's real progress.
// (The full project carries the transcript, hundreds of KB, so polling that every 2 s was slow.)
router.get('/:id/status', async (req, res) => {
  const project = await findAccessibleProject(req.params.id, req.user, {
    jobs: { orderBy: { createdAt: 'desc' }, take: 1, select: { type: true, status: true, progress: true, log: true, updatedAt: true } },
  });
  const job = project.jobs?.[0] ?? null;
  res.json({
    status: project.status,
    errorMessage: project.errorMessage ?? null,
    job: job && { type: job.type, status: job.status, progress: job.progress ?? 0, log: job.log ?? null, updatedAt: job.updatedAt },
  });
});

// Light status poll for the editor while its preview copy is being made
router.get('/:id/preview', async (req, res) => {
  const project = await findAccessibleProject(req.params.id, req.user);
  res.json({
    previewStatus: project.previewStatus,
    previewPath: project.previewPath,
    previewSizeBytes: project.previewSizeBytes,
  });
});

// Partial update, used by the editor's auto-save
router.put('/:id', async (req, res) => {
  const current = await findAccessibleProject(req.params.id, req.user);
  const body = req.body ?? {};

  // while the worker is translating, a late auto-save must not overwrite its captions
  const translating = current.status === 'translating';

  const data = {};
  if (body.title !== undefined) data.title = cleanTitle(body.title, current.title);
  if (body.transcript !== undefined && !translating) {
    data.transcript = JSON.stringify(validateTranscript(body.transcript));
  }
  if (body.styleConfig !== undefined) data.styleConfig = JSON.stringify(validateStyle(body.styleConfig));
  if (body.language !== undefined && !translating) data.language = cleanLanguage(body.language);
  if (body.modelQuality !== undefined) data.modelQuality = normalizeEngine(body.modelQuality);
  // status is never taken from the client

  const project = await prisma.project.update({ where: { id: current.id }, data });
  // its Storage folder is named after it (unless a Studio edit, which has its own name, shares it)
  if (data.title && data.title !== current.title) {
    await renameProjectFolder({ userId: current.userId, projectId: current.id, studioId: null }, data.title).catch(() => {});
  }
  res.json({ project });
});

router.delete('/:id', async (req, res) => {
  const project = await findAccessibleProject(req.params.id, req.user, { jobs: true });
  await prisma.project.delete({ where: { id: project.id } });
  const folderKeys = await removeCaptionFolder(project.userId, project.id);
  await deleteProjectFiles(project, project.jobs, folderKeys);
  res.json({ ok: true });
});

router.post('/:id/duplicate', async (req, res) => {
  const source = await findOwnProject(req.params.id, req.user);
  if (source.isExpired) throw badRequest('The video for this project has expired');

  const project = await prisma.project.create({
    data: {
      userId: req.user.id,
      title: cleanTitle(`${source.title} (Copy)`),
      videoPath: source.videoPath,
      audioPath: source.audioPath,
      thumbnailPath: source.thumbnailPath,
      previewPath: source.previewPath,
      previewStatus: source.previewStatus,
      previewSizeBytes: source.previewSizeBytes,
      sizeBytes: source.sizeBytes,
      duration: source.duration,
      width: source.width,
      height: source.height,
      fps: source.fps,
      status: source.status,
      language: source.language,
      modelQuality: source.modelQuality,
      transcript: source.transcript,
      styleConfig: source.styleConfig,
    },
  });
  await ensureCaptionFolder(project).catch((err) => console.warn('storage: folder for a copy failed', err.message));
  res.status(201).json({ project });
});

// Run transcription again, optionally with another language or engine
router.post('/:id/retry', async (req, res) => {
  const project = await findAccessibleProject(req.params.id, req.user);
  if (req.user.role !== 'admin') await assertCanProcess(req.user.id);
  // each run takes its credits: a second one while the first still works would take them twice
  const working = await prisma.job.findFirst({ where: { projectId: project.id, type: 'transcription', status: { in: ['queued', 'processing'] } }, select: { id: true } });
  if (working || !hit(`retry:${project.id}`, 1, 5000)) throw new HttpError(409, 'This is being transcribed already. Please wait until it finishes.');
  const { language, engine } = req.body ?? {};

  await prisma.project.update({
    where: { id: project.id },
    data: {
      status: 'queued',
      errorMessage: null,
      ...(engine ? { modelQuality: normalizeEngine(engine) } : {}),
      ...(language ? { language: cleanLanguage(language) } : {}),
    },
  });
  const job = await queueTranscription(project.id);
  res.json({ job });
});

router.post('/:id/translate', rateLimit({ name: 'translate', limit: 30, windowMs: 60 * 60 * 1000, keyFn: (req) => req.user.id, message: 'Too many translations in one hour. Please try again later.' }), async (req, res) => {
  const project = await findAccessibleProject(req.params.id, req.user);
  if (req.user.role !== 'admin') await assertCanProcess(req.user.id, { needCredits: false });
  const { target } = req.body ?? {};

  if (!translationTargets.includes(target)) throw badRequest('Unsupported language');
  if (!project.transcript) throw badRequest('This project has no captions to translate yet');
  if (!['ready', 'done'].includes(project.status)) {
    throw new HttpError(409, 'Please wait until the current processing finishes');
  }

  await prisma.project.update({ where: { id: project.id }, data: { status: 'translating', errorMessage: null } });
  const job = await queueTranslation(project.id, target);
  res.json({ job });
});

export default router;
