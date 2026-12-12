// Uploads go from the browser straight to S3, in three steps:
//   1. POST /api/upload/start   -> we check quota/type/size and say how to send the file
//   2. the browser sends the file to S3 (fast, with real progress, never touches this server):
//        up to 4.5 GB  one signed POST form
//        bigger        a multipart upload: /parts signs part URLs, the browser PUTs the parts in
//                      parallel, /complete stitches them together (/abort gives up)
//   3. POST /api/upload/finish  -> we check the file really is a video, then create the project
// Big videos used to stream through the VPS, which was slow and hit the web server's timeouts.
import { Router } from 'express';
import crypto from 'crypto';
import path from 'path';
import jwt from 'jsonwebtoken';
import {
  DEFAULT_STYLE,
  engineSupportsLanguage,
  findTemplate,
  formatUploadLimit,
  isUnlimitedUpload,
  normalizeEngine,
  resolveLanguageChoice,
} from '@framity/shared';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { badRequest, HttpError } from '../lib/errors.js';
import { assertCanProcess, assertStorageFor, uploadLimitBytes } from '../lib/plans.js';
import { queueTranscription } from '../lib/projects.js';
import { rateLimit } from '../lib/rate-limit.js';
import {
  abortMultipartUpload,
  completeMultipartUpload,
  deleteKeys,
  objectSize,
  readStart,
  signedPartUrl,
  signedUploadForm,
  startMultipartUpload,
  userKey,
} from '../lib/s3.js';
import { AUDIO_EXTENSIONS, looksLikeAudio, looksLikeVideo, SNIFF_BYTES, transcribableKind, VIDEO_EXTENSIONS } from '../lib/video.js';
import { cleanLanguage, cleanTitle } from '../lib/validate.js';
import { ensureCaptionFolder } from '../lib/storage.js';

const router = Router();

const MB = 1024 * 1024;
// how long the browser has to finish sending the file (10 GB on a slow line takes hours)
const UPLOAD_WINDOW = '24h';
// S3 accepts at most 5 GB in one POST; anything bigger goes up in parts
const SINGLE_POST_MAX_BYTES = 4.5 * 1024 * MB;
// S3 allows 10,000 parts; 64 MB parts keep retries cheap and cover files up to ~600 GB
const MIN_PART_BYTES = 64 * MB;
const MAX_PARTS = 10_000;
const PART_URLS_PER_REQUEST = 50;

// Returns the biggest file this user may upload. Throws once the trial or the month's minutes are used up.
async function checkQuota(user) {
  const usage = await assertCanProcess(user.id);
  return { limit: uploadLimitBytes(usage.plan), plan: usage.plan };
}

function tooBig(plan, limit) {
  const label = isUnlimitedUpload(plan.maxUploadMb) ? formatUploadLimit(limit / MB) : formatUploadLimit(plan.maxUploadMb);
  return badRequest(`This file is larger than ${label}, the upload limit on your ${plan.name} plan. Upgrade on the Billing page for bigger uploads.`);
}

function partSizeFor(size) {
  const needed = Math.ceil(size / MAX_PARTS / MB) * MB;
  return Math.max(MIN_PART_BYTES, needed);
}

function readToken(req) {
  let details;
  try {
    details = jwt.verify(String(req.body?.token ?? ''), config.sessionSecret, { algorithms: ['HS256'], audience: 'upload' });
  } catch {
    throw badRequest('This upload has expired. Please try again.');
  }
  if (details.sub !== req.user.id) throw badRequest('Invalid upload');
  return details;
}

function readMultipartToken(req) {
  const details = readToken(req);
  if (!details.uploadId) throw badRequest('Invalid upload');
  return details;
}

router.post(
  '/start',
  rateLimit({ name: 'upload', limit: 20, windowMs: 60 * 60 * 1000, keyFn: (req) => req.user.id }),
  async (req, res) => {
    const { filename, size, title, language, spoken, writing, engine, template } = req.body ?? {};

    const ext = path.extname(String(filename ?? '')).toLowerCase();
    // videos, and audio on its own (podcasts, songs, voice notes): both are transcribed the same way
    const kind = transcribableKind(ext);
    if (!kind) {
      throw badRequest(`Unsupported file type${ext ? ` (${ext})` : ''}. Use a video (${VIDEO_EXTENSIONS.join(', ')}) or audio (${AUDIO_EXTENSIONS.join(', ')}).`);
    }
    if (!Number.isFinite(size) || size <= 0) throw badRequest('Invalid file size');
    const { limit, plan } = await checkQuota(req.user);
    if (size > limit) throw tooBig(plan, limit);
    await assertStorageFor(req.user.id, plan, size);

    const key = userKey(req.user.id, 'uploads', `upload_${crypto.randomUUID()}${ext}`);
    // newer clients send the spoken language + writing system; older ones a single language code
    const choice = spoken !== undefined ? resolveLanguageChoice(cleanLanguage(spoken), writing) : { language: cleanLanguage(language), translateTo: null };
    const chosenEngine = normalizeEngine(engine);
    const details = {
      key,
      kind,
      title: cleanTitle(title || String(filename).replace(/\.[^.]+$/, '')),
      language: choice.language,
      ...(choice.translateTo ? { translateTo: choice.translateTo } : {}),
      // an engine that can't hear this language falls back to the one that can
      engine: engineSupportsLanguage(chosenEngine, choice.language === 'hinglish' ? 'hi' : choice.language) ? chosenEngine : 'studio',
      // a built-in template picked in the gallery; unknown ids are ignored
      ...(typeof template === 'string' && findTemplate(template) ? { template } : {}),
    };

    // ties the upload to this user and these settings, so later steps can't be pointed at someone else's file
    const sign = (extra = {}) =>
      jwt.sign({ sub: req.user.id, ...details, ...extra }, config.sessionSecret, {
        algorithm: 'HS256',
        audience: 'upload',
        expiresIn: UPLOAD_WINDOW,
      });

    if (size <= SINGLE_POST_MAX_BYTES) {
      const form = await signedUploadForm(key, Math.min(limit, 5 * 1024 * MB), { expiresIn: 6 * 3600 });
      return res.json({ upload: { method: 'post', ...form }, token: sign() });
    }

    const partSize = partSizeFor(size);
    const partCount = Math.ceil(size / partSize);
    const uploadId = await startMultipartUpload(key);
    res.json({ upload: { method: 'multipart', partSize, partCount }, token: sign({ uploadId, size, partSize, partCount }) });
  },
);

// Signed PUT URLs for some parts of a multipart upload (asked for in batches as the upload goes)
router.post('/parts', async (req, res) => {
  const details = readMultipartToken(req);
  const numbers = Array.isArray(req.body?.partNumbers) ? req.body.partNumbers : [];
  if (!numbers.length || numbers.length > PART_URLS_PER_REQUEST) throw badRequest('Invalid part list');
  const valid = numbers.every((n) => Number.isInteger(n) && n >= 1 && n <= details.partCount);
  if (!valid) throw badRequest('Invalid part number');

  const urls = await Promise.all(numbers.map((n) => signedPartUrl(details.key, details.uploadId, n)));
  res.json({ urls: Object.fromEntries(numbers.map((n, i) => [n, urls[i]])) });
});

// Every part is in S3: stitch them into the video
router.post('/complete', async (req, res) => {
  const details = readMultipartToken(req);
  const parts = Array.isArray(req.body?.parts) ? req.body.parts : [];
  const ok =
    parts.length === details.partCount &&
    parts.every((p, i) => p?.partNumber === i + 1 && typeof p.etag === 'string' && p.etag.length <= 200);
  if (!ok) throw badRequest('Some parts of the video are missing. Please upload it again.');

  try {
    await completeMultipartUpload(details.key, details.uploadId, parts);
  } catch (err) {
    console.warn('upload: completing a multipart upload failed:', err.name, err.message);
    throw badRequest('The video could not be put together. Please upload it again.');
  }
  res.json({ ok: true });
});

// The browser gave up (cancelled, failed): free the parts S3 is holding
router.post('/abort', async (req, res) => {
  const details = readMultipartToken(req);
  await abortMultipartUpload(details.key, details.uploadId).catch(() => {});
  res.json({ ok: true });
});

router.post('/finish', async (req, res) => {
  const details = readToken(req);

  // finishing twice (double click, retry) just returns the project we already made
  const existing = await prisma.project.findFirst({ where: { videoPath: details.key, userId: req.user.id } });
  if (existing) return res.json({ project: existing });

  const size = await objectSize(details.key);
  if (size === null) throw badRequest('The video never arrived. Please upload it again.');
  const { limit, plan } = await checkQuota(req.user);
  if (size > limit) {
    await deleteKeys([details.key]);
    throw tooBig(plan, limit);
  }
  // checked again with the real size: other uploads may have finished since /start
  try {
    await assertStorageFor(req.user.id, plan, size);
  } catch (err) {
    await deleteKeys([details.key]);
    throw err;
  }
  // tokens from before audio uploads existed carry no kind: those were all videos
  const kind = details.kind || transcribableKind(path.extname(details.key).toLowerCase()) || 'video';
  const head = await readStart(details.key, Math.min(SNIFF_BYTES, size));
  // an .m4a / .webm can hold video and an .mp4 only sound, so either check passing is enough
  if (!(looksLikeVideo(head) || (kind === 'audio' && looksLikeAudio(head)))) {
    await deleteKeys([details.key]);
    throw badRequest(
      kind === 'audio'
        ? 'This file does not look like audio (it may be damaged, or renamed from another format). Try exporting it again as MP3 or M4A.'
        : 'This file does not look like a video (it may be damaged, or renamed from another format). Try exporting it again as MP4.',
    );
  }

  const chosen = details.template ? findTemplate(details.template) : null;
  const defaultPreset = chosen ? null : await prisma.preset.findFirst({ where: { isDefault: true } });
  const project = await prisma.project.create({
    data: {
      userId: req.user.id,
      title: details.title,
      videoPath: details.key,
      sizeBytes: size,
      language: details.language,
      ...(details.translateTo ? { translateTo: details.translateTo } : {}),
      modelQuality: details.engine,
      status: 'queued',
      styleConfig: chosen ? JSON.stringify(chosen.style) : defaultPreset?.styleConfig || JSON.stringify(DEFAULT_STYLE),
    },
  });
  const job = await queueTranscription(project.id);
  // its Storage folder, named after it, with the video in it
  await ensureCaptionFolder(project).catch((err) => console.warn('storage: caption folder failed', project.id, err.message));
  res.status(201).json({ project, job });
});

export default router;
