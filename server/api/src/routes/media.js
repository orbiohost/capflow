import { Router } from 'express';
import { prisma } from '../db.js';
import { mayRead } from '../lib/sharing.js';
import { contentTypeFor, getObject, isValidKey, ownerFromKey, signedUrl } from '../lib/s3.js';

const router = Router();

const OUTPUT_FIELDS = ['outputVideoPath', 'outputSrtPath', 'outputVttPath', 'outputAssPath', 'outputTxtPath', 'outputJsonPath'];

// Video seeking fires lots of range requests for the same file, so remember owners for a minute.
const ownerCache = new Map();
const OWNER_CACHE_MS = 60_000;

// Who owns an object in the bucket? We find out through the project or job that points at it.
async function findOwner(key) {
  // per-user keys say who owns them: only this server ever names keys, so no database look-up is needed
  const fromKey = ownerFromKey(key);
  if (fromKey) return fromKey;

  const cached = ownerCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.ownerId;

  const url = `/api/media/${key}`;
  let project = await prisma.project.findFirst({
    // videoPath is the bare key ("uploads/x.mp4"); projects from before S3 stored "storage/uploads/x.mp4"
    where: { OR: [{ videoPath: key }, { videoPath: `storage/${key}` }, { thumbnailPath: url }, { previewPath: url }, { audioPath: url }] },
    select: { userId: true },
  });
  if (!project) {
    const job = await prisma.job.findFirst({
      where: { OR: OUTPUT_FIELDS.map((field) => ({ [field]: url })) },
      select: { project: { select: { userId: true } } },
    });
    project = job?.project;
  }
  if (!project) {
    // media of a synced Studio project, or a file in Storage
    project =
      (await prisma.studioMedia.findFirst({ where: { key }, select: { userId: true } })) ||
      (await prisma.storageFile.findFirst({ where: { key }, select: { userId: true } }));
  }
  if (!project && key.startsWith('uploads/brand_')) {
    // a brand kit logo, image or font
    project = await prisma.brandAsset.findUnique({ where: { key }, select: { userId: true } });
  }

  const ownerId = project?.userId ?? null;
  if (ownerCache.size > 5000) ownerCache.clear();
  ownerCache.set(key, { ownerId, expires: Date.now() + OWNER_CACHE_MS });
  return ownerId;
}

// GET /api/media/uploads/abc.mp4, /api/media/outputs/xyz.srt?download=true ...
// Checks that the signed-in user owns the file, then redirects to a short-lived signed S3 link.
// Anyone else gets a plain 404, so you can't probe for which files exist.
router.get('/*path', async (req, res) => {
  const key = [].concat(req.params.path).join('/');
  const ownerId = isValidKey(key) ? await findOwner(key) : null;

  // (or it belongs to a project someone shared with them)
  if (!ownerId || (ownerId !== req.user.id && req.user.role !== 'admin' && (req.renderer || !(await mayRead(req.user.id, ownerId, key))))) {
    return res.status(404).json({ error: 'File not found' });
  }

  if (req.query.via === 'app') return streamThroughApp(key, req, res);

  const url = await signedUrl(key, { download: Boolean(req.query.download), expiresIn: 3600 });
  // let the browser reuse the redirect for a few minutes (the link itself lives for an hour)
  res.set('Cache-Control', 'private, max-age=300');
  res.redirect(302, url);
});

// ?via=app streams the file through this server instead of redirecting to S3. The editor uses it
// to save a video onto the user's device: a cross-origin fetch of the S3 link needs a GET rule in
// the bucket's CORS config, a same-origin one doesn't. Range requests are passed through.
const RANGE_PATTERN = /^bytes=\d*-\d*$/;

export async function streamThroughApp(key, req, res) {
  const range = typeof req.headers.range === 'string' && RANGE_PATTERN.test(req.headers.range) ? req.headers.range : undefined;
  let object;
  try {
    object = await getObject(key, range);
  } catch (err) {
    const status = err.$metadata?.httpStatusCode;
    if (status === 416) return res.status(416).end();
    if (status === 404 || err.name === 'NoSuchKey') return res.status(404).json({ error: 'File not found' });
    throw err;
  }

  res.status(object.ContentRange ? 206 : 200);
  res.set({
    'Content-Type': contentTypeFor(key),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=86400, immutable',
    // let proxies in front of us pass the bytes straight on instead of buffering them
    'X-Accel-Buffering': 'no',
    ...(object.ContentLength != null ? { 'Content-Length': String(object.ContentLength) } : {}),
    ...(object.ContentRange ? { 'Content-Range': object.ContentRange } : {}),
    ...(object.ETag ? { ETag: object.ETag } : {}),
  });

  const body = object.Body;
  req.on('close', () => body.destroy?.());
  body.on('error', () => res.destroy());
  body.pipe(res);
}

export default router;
