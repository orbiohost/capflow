// Video downloader: fetch a video from a link (YouTube, Instagram, Facebook, TikTok, X, Vimeo,
// Pinterest) into Storage or onto the user's device. The importer service does the work; these
// routes queue it and report on it. See lib/imports.js.
//
//   GET    /api/imports/access          { allowed, sites, maxQuality, concurrent, windowsApp }
//   POST   /api/imports                 { urls: [...] } -> check the links (title, qualities)
//   GET    /api/imports                 the user's downloads, newest first (?studioId= one project's)
//   GET    /api/imports/:id             one download
//   POST   /api/imports/:id/start       { quality, destination: storage|project|device, studioId?, projectName?, clip?: { start, end }, confirmed: true }
//   POST   /api/imports/:id/cancel
//   POST   /api/imports/:id/retry
//   DELETE /api/imports/:id             from the history (a device copy is deleted too)
//   GET    /api/imports/:id/file        the finished file, saved under the video's title
import { Router } from 'express';
import { prisma } from '../db.js';
import { badRequest, HttpError, notFound } from '../lib/errors.js';
import {
  ACTIVE_STATUSES,
  assertDownloader,
  concurrentFor,
  downloaderAllowed,
  fileStoredJobs,
  getDownloaderSettings,
  maxQualityFor,
  parseLink,
  siteList,
  SITES,
} from '../lib/imports.js';
import { assertStorageFor, currentUsage, storageUsage } from '../lib/plans.js';
import { rateLimit } from '../lib/rate-limit.js';
import { cleanFolderName, ensureStudioFolder } from '../lib/storage.js';
import { deleteKeys, signedUrl } from '../lib/s3.js';
import { getBilling } from '../lib/settings.js';

const router = Router();

const MAX_LINKS_AT_ONCE = 10;
const STUDIO_ID = /^[\w-]{1,80}$/;
const HISTORY = 50;
// a part shorter than this is refused (nothing useful, and keyframes make it unreliable)
const MIN_CLIP_SECONDS = 1;

/**
 * The part of the video to download, in whole tenths of a second: { clipStart, clipEnd }, or
 * nulls for the whole video (also when the part chosen is the whole video).
 */
export function parseClip(raw, duration) {
  if (raw == null) return { clipStart: null, clipEnd: null };
  if (!duration) throw badRequest('This video’s length is unknown, so it can only be downloaded whole.');
  const tenth = (v) => Math.round(Number(v) * 10) / 10;
  const start = tenth(raw.start);
  const end = tenth(raw.end);
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw badRequest('Choose where the part starts and ends.');
  if (start < 0 || end > duration + 0.5 || start >= end) throw badRequest('The part must start before it ends, inside the video.');
  if (end - start < MIN_CLIP_SECONDS) throw badRequest(`Choose a part at least ${MIN_CLIP_SECONDS} second long.`);
  if (start <= 0.1 && end >= duration - 0.1) return { clipStart: null, clipEnd: null };
  return { clipStart: start, clipEnd: Math.min(end, duration) };
}

function parseOptions(job) {
  try {
    const list = JSON.parse(job.options || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Ids of Storage files that are really in their project by now (its editor took them and saved). */
async function arrivedFiles(jobs) {
  const ids = jobs.filter((j) => j.status === 'done' && j.destination === 'project' && j.storageFileId).map((j) => j.storageFileId);
  if (!ids.length) return new Set();
  return new Set((await prisma.storageFile.findMany({ where: { id: { in: ids }, inProject: true }, select: { id: true } })).map((f) => f.id));
}

function out(job, plan, settings, arrived = null) {
  const max = maxQualityFor(plan, settings);
  return {
    id: job.id,
    url: job.url,
    site: job.site,
    siteName: SITES[job.site]?.name || job.site,
    status: job.status === 'filing' ? 'saving' : job.status === 'stored' ? 'saving' : job.status,
    title: job.title,
    thumbnail: job.thumbnail,
    duration: job.duration,
    uploader: job.uploader,
    // qualities above the plan's stay listed, marked locked, so the user sees what an upgrade gives
    options: parseOptions(job).map((o) => ({ ...o, locked: o.kind === 'video' && o.height > max })),
    quality: job.quality,
    destination: job.destination,
    studioId: job.studioId,
    projectName: job.projectName,
    onTimeline: !!job.onTimeline,
    arrived: !!arrived?.has(job.storageFileId),
    clipStart: job.clipStart ?? null,
    clipEnd: job.clipEnd ?? null,
    progress: job.progress,
    bytes: job.bytes,
    error: job.errorMessage,
    storageFileId: job.storageFileId,
    fileReady: job.status === 'done' && job.destination === 'device' && !!job.fileKey && (!job.expiresAt || job.expiresAt > new Date()),
    expiresAt: job.expiresAt,
    createdAt: job.createdAt,
  };
}

async function ownJob(req) {
  const job = await prisma.importJob.findFirst({ where: { id: String(req.params.id), userId: req.user.id, hidden: { not: true } } });
  if (!job) throw notFound('This download is not in your list any more.');
  return job;
}

router.get('/access', async (req, res) => {
  const settings = await getDownloaderSettings();
  const allowed = await downloaderAllowed(req.user, settings, req);
  const { plan } = await currentUsage(req.user.id);
  res.json({
    allowed,
    sites: Object.entries(SITES).map(([id, s]) => ({ id, name: s.name, on: settings.sites[id] !== false })),
    maxQuality: maxQualityFor(plan, settings),
    // copyright complaints: the address set for them, or the business email
    reportEmail: settings.reportEmail || (await getBilling()).email || null,
    concurrent: concurrentFor(plan),
    // where to get the Windows app, which downloads over the user's own internet (null = not offered)
    windowsApp: /^https:\/\//.test(process.env.WINDOWS_APP_URL || '') ? process.env.WINDOWS_APP_URL : null,
  });
});

// everything below needs the downloader switched on for this account
router.use(async (req, _res, next) => {
  try {
    req.downloader = await assertDownloader(req.user, req);
    next();
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  // 30 links an hour: this limits load on the server, not file size
  rateLimit({ name: 'imports', limit: 30, windowMs: 60 * 60 * 1000, keyFn: (req) => req.user.id, message: 'You have checked 30 links in the last hour. Please wait a little.' }),
  async (req, res) => {
    const raw = Array.isArray(req.body?.urls) ? req.body.urls : [req.body?.url];
    const links = [...new Set(raw.map((u) => String(u ?? '').trim()).filter(Boolean))];
    if (!links.length) throw badRequest('Paste a link to a video.');
    if (links.length > MAX_LINKS_AT_ONCE) throw badRequest(`Paste up to ${MAX_LINKS_AT_ONCE} links at a time.`);
    const parsed = links.map((link) => parseLink(link, req.downloader.sites));
    const off = parsed.find((p) => req.downloader.sites[p.site] === false);
    if (off) throw new HttpError(403, `${SITES[off.site].name} links are not supported. Use a link from ${siteList(req.downloader.sites)}, or upload the video file instead.`);

    const { plan } = await currentUsage(req.user.id);
    const jobs = [];
    for (const { site, url } of parsed) {
      jobs.push(await prisma.importJob.create({ data: { userId: req.user.id, url, site, status: 'checking' } }));
    }
    res.status(201).json({ jobs: jobs.map((j) => out(j, plan, req.downloader)) });
  },
);

router.get('/', async (req, res) => {
  await fileStoredJobs(req.user.id);
  const [{ plan }, jobs] = await Promise.all([
    currentUsage(req.user.id),
    prisma.importJob.findMany({ where: { userId: req.user.id, hidden: { not: true }, ...(STUDIO_ID.test(String(req.query.studioId ?? '')) ? { studioId: req.query.studioId } : {}) }, orderBy: { createdAt: 'desc' }, take: HISTORY }),
  ]);
  const arrived = await arrivedFiles(jobs);
  res.json({ jobs: jobs.map((j) => out(j, plan, req.downloader, arrived)) });
});

router.get('/:id', async (req, res) => {
  let job = await ownJob(req);
  if (job.status === 'stored') {
    await fileStoredJobs(req.user.id);
    job = await ownJob(req);
  }
  const { plan } = await currentUsage(req.user.id);
  res.json({ job: out(job, plan, req.downloader) });
});

router.post('/:id/start', async (req, res) => {
  const job = await ownJob(req);
  if (job.status !== 'ready') throw badRequest('This download has already started.');
  if (req.body?.confirmed !== true) throw badRequest('Tick the box to confirm this is your video, or that you have permission to use it.');
  const destination = req.body?.destination;
  if (!['storage', 'project', 'device'].includes(destination)) throw badRequest('Choose where the video goes.');
  let studioId = null;
  let projectName = null;
  if (destination === 'project') {
    studioId = String(req.body?.studioId ?? '');
    if (!STUDIO_ID.test(studioId)) throw badRequest('Choose a project.');
    projectName = cleanFolderName(req.body?.projectName || job.title || 'Untitled project');
  }
  if (req.downloader.sites[job.site] === false) throw new HttpError(403, `Downloads from ${SITES[job.site]?.name} are switched off for now.`);

  const option = parseOptions(job).find((o) => o.id === String(req.body?.quality ?? ''));
  if (!option) throw badRequest('Choose one of the qualities this video has.');
  const { clipStart, clipEnd } = parseClip(req.body?.clip, job.duration);
  // a part is about its share of the whole video's size
  const share = clipEnd != null ? (clipEnd - clipStart) / job.duration : 1;
  const expectedBytes = Math.ceil((option.sizeBytes || 0) * share);
  const { plan } = await currentUsage(req.user.id);
  const max = maxQualityFor(plan, req.downloader);
  if (option.kind === 'video' && option.height > max) {
    throw new HttpError(402, `${option.label} needs a bigger plan. Your ${plan.name} plan downloads up to ${max >= 2160 ? '4K' : `${max}p`}.`, {
      code: 'PLAN_QUALITY',
    });
  }

  const active = await prisma.importJob.count({ where: { userId: req.user.id, status: { in: ACTIVE_STATUSES } } });
  const limit = concurrentFor(plan);
  if (active >= limit) {
    throw new HttpError(429, `You can run ${limit} download${limit === 1 ? '' : 's'} at a time on the ${plan.name} plan. Start this one when the current one finishes.`);
  }

  // Storage counts towards the plan; checked now with the size the site reports (when it does),
  // and the importer stops a download that passes the space left (some sites report no size)
  let maxBytes = null;
  if (destination !== 'device') {
    await assertStorageFor(req.user.id, plan, expectedBytes);
    maxBytes = (await storageUsage(req.user.id, plan)).remaining;
  }

  // the project's folder exists from now on, so the editor can list it while the video downloads
  if (studioId) await ensureStudioFolder(req.user.id, studioId, { name: projectName });

  const updated = await prisma.importJob.update({
    where: { id: job.id },
    data: { status: 'queued', quality: option.id, destination, studioId, projectName, onTimeline: !!studioId && req.body?.onTimeline === true, clipStart, clipEnd, maxBytes, progress: 0, errorMessage: null, claimedAt: null, attempts: 0 },
  });
  res.json({ job: out(updated, plan, req.downloader) });
});

router.post('/:id/cancel', async (req, res) => {
  const job = await ownJob(req);
  // the importer sees this on its next progress update and stops, deleting what it has
  const done = await prisma.importJob.updateMany({
    where: { id: job.id, status: { in: ['checking', 'ready', 'queued', 'downloading', 'joining'] } },
    data: { status: 'cancelled', errorMessage: null },
  });
  if (!done.count) throw badRequest('This download can no longer be cancelled.');
  const { plan } = await currentUsage(req.user.id);
  res.json({ job: out(await ownJob(req), plan, req.downloader) });
});

router.post('/:id/retry', async (req, res) => {
  const job = await ownJob(req);
  if (job.status !== 'failed' && job.status !== 'cancelled') throw badRequest('Only a failed or cancelled download can be tried again.');
  if (req.downloader.sites[job.site] === false) throw new HttpError(403, `${SITES[job.site]?.name || 'These'} links are not supported any more. Upload the video file instead.`);
  // never checked: check again; checked: back to choosing a quality
  const status = parseOptions(job).length ? 'ready' : 'checking';
  const updated = await prisma.importJob.update({
    where: { id: job.id },
    data: { status, progress: 0, errorMessage: null, claimedAt: null, attempts: 0, fileKey: null, bytes: null },
  });
  const { plan } = await currentUsage(req.user.id);
  res.json({ job: out(updated, plan, req.downloader) });
});

router.delete('/:id', async (req, res) => {
  const job = await ownJob(req);
  if (['downloading', 'joining', 'saving', 'stored', 'filing'].includes(job.status)) {
    throw badRequest('Cancel the download first, or wait until it finishes.');
  }
  // a device copy goes with it; a Storage download stays in Storage. The row is only hidden: it
  // stays in the history admins search when a rights holder complains (gone after 30 days).
  if (job.destination === 'device' && job.fileKey) await deleteKeys([job.fileKey]);
  await prisma.importJob.update({ where: { id: job.id }, data: { hidden: true, ...(job.destination === 'device' ? { fileKey: null } : {}) } });
  res.json({ ok: true });
});

router.get('/:id/file', async (req, res) => {
  const job = await ownJob(req);
  if (job.status !== 'done' || !job.fileKey) throw notFound('This file is not ready.');
  if (job.destination === 'device' && job.expiresAt && job.expiresAt < new Date()) {
    throw new HttpError(410, 'This copy was deleted after 24 hours. Download it again.');
  }
  res.redirect(302, await signedUrl(job.fileKey, { filename: job.fileName, expiresIn: 3600 }));
});

export default router;
