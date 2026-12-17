// Files sent from the browser straight to S3 (Studio media, Storage uploads). The server signs
// a POST form (one request) or, for big files, a multipart upload whose parts the browser PUTs
// several at a time. A signed token carries the upload's details between the steps.
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { S3_MAX_OBJECT_MB } from '@framity/shared';
import { badRequest } from './errors.js';
import {
  abortMultipartUpload,
  completeMultipartUpload,
  signedPartUrl,
  signedUploadForm,
  startMultipartUpload,
} from './s3.js';

const MB = 1024 * 1024;
// one signed POST holds at most 5 GB
export const MAX_SINGLE_BYTES = 4.5 * 1024 * MB;
// a multipart upload holds up to 10,000 parts (5 TB): parts grow with the file to stay under that
const MAX_PARTS = 10_000;
// S3's own limit for one object (5 TB): plans no longer cap the size of a file
export const MAX_MULTIPART_BYTES = S3_MAX_OBJECT_MB * MB;
// one POST is a single TCP stream, which rarely fills a fast connection: from this size up the
// file goes in parts (S3's smallest part is 5 MB)
const MULTIPART_FROM = 16 * MB;
const PART_BYTES = 8 * MB;
// above 10 GB, 64 MB parts: fewer parts keep the browser's resume record small
const BIG_FILE_FROM = 10 * 1024 * MB;
const BIG_PART_BYTES = 64 * MB;
// a 100 GB file at 10 Mbps takes ~22 hours: the token (and the S3 rule that clears unfinished
// multipart uploads) give a week, so a slow or resumed upload is not cut off
export const UPLOAD_WINDOW = '7d';
const PART_URLS_PER_REQUEST = 50;

/** Part size for a file of `size` bytes: 8 MB, 64 MB above 10 GB, and more past ~640 GB so the
 *  count stays within S3's 10,000 parts. */
export function partSizeFor(size, smallest = PART_BYTES) {
  const base = size > BIG_FILE_FROM ? Math.max(smallest, BIG_PART_BYTES) : smallest;
  return Math.max(base, Math.ceil(size / MAX_PARTS / MB) * MB);
}

/**
 * Sign how the browser should send `size` bytes to `key`. Returns { upload, token }.
 * `parts`: the browser can do multipart (older clients only know the single POST).
 * The upload is locked to the declared size: the signed form refuses more, and /finish deletes a
 * multipart file that came out bigger (see tooBigForToken), so nobody declares 1 MB and sends 4 GB.
 */
export async function startDirectUpload({ key, size, parts, audience, claims }) {
  const maxBytes = Math.ceil(size);
  if (maxBytes > MAX_MULTIPART_BYTES) throw badRequest('Files larger than 5 TB cannot be stored.');
  const sign = (extra = {}) =>
    jwt.sign({ ...claims, key, maxBytes, ...extra }, config.sessionSecret, { algorithm: 'HS256', audience, expiresIn: UPLOAD_WINDOW });
  if (parts === true && size >= MULTIPART_FROM) {
    const partSize = partSizeFor(size);
    const partCount = Math.ceil(size / partSize);
    const uploadId = await startMultipartUpload(key);
    return { upload: { method: 'multipart', partSize, partCount }, token: sign({ uploadId, partCount }) };
  }
  // one signed POST can't carry more than this, whatever the plan allows
  if (size > MAX_SINGLE_BYTES) {
    throw badRequest('Files over 4.5 GB need multipart uploads, which this storage bucket does not allow yet (its CORS rule must allow PUT and expose ETag).');
  }
  const form = await signedUploadForm(key, maxBytes, { expiresIn: 6 * 3600 });
  return { upload: { method: 'post', ...form }, token: sign() };
}

/** True when the file that arrived is bigger than the size declared at the start. */
export const tooBigForToken = (details, size) => Boolean(details.maxBytes) && size > details.maxBytes;

/** The details of an upload this user started, from its token. */
export function readUploadToken(req, audience) {
  let details;
  try {
    details = jwt.verify(String(req.body?.token ?? ''), config.sessionSecret, { algorithms: ['HS256'], audience });
  } catch {
    throw badRequest('This upload has expired. Please try again.');
  }
  if (details.sub !== req.user.id) throw badRequest('Invalid upload');
  return details;
}

/** POST {prefix}/parts, /complete and /abort for multipart uploads with this token audience. */
export function addPartRoutes(router, prefix, audience) {
  const read = (req) => {
    const details = readUploadToken(req, audience);
    if (!details.uploadId) throw badRequest('Invalid upload');
    return details;
  };

  router.post(`${prefix}/parts`, async (req, res) => {
    const details = read(req);
    const numbers = Array.isArray(req.body?.partNumbers) ? req.body.partNumbers : [];
    if (!numbers.length || numbers.length > PART_URLS_PER_REQUEST) throw badRequest('Invalid part list');
    if (!numbers.every((n) => Number.isInteger(n) && n >= 1 && n <= details.partCount)) throw badRequest('Invalid part number');
    const urls = await Promise.all(numbers.map((n) => signedPartUrl(details.key, details.uploadId, n)));
    res.json({ urls: Object.fromEntries(numbers.map((n, i) => [n, urls[i]])) });
  });

  router.post(`${prefix}/complete`, async (req, res) => {
    const details = read(req);
    const parts = Array.isArray(req.body?.parts) ? req.body.parts : [];
    const ok =
      parts.length === details.partCount &&
      parts.every((p, i) => p?.partNumber === i + 1 && typeof p.etag === 'string' && p.etag.length <= 200);
    if (!ok) throw badRequest('Some parts of the file are missing. Please try again.');
    try {
      await completeMultipartUpload(details.key, details.uploadId, parts);
    } catch (err) {
      console.warn(`${audience}: completing a multipart upload failed:`, err.name, err.message);
      throw badRequest('The file could not be put together. Please try again.');
    }
    res.json({ ok: true });
  });

  router.post(`${prefix}/abort`, async (req, res) => {
    const details = read(req);
    await abortMultipartUpload(details.key, details.uploadId).catch(() => {});
    res.json({ ok: true });
  });
}
