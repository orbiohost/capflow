import path from 'path';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from '../config.js';

// Credentials come from AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY, or from the
// instance role when running on AWS. S3_ENDPOINT is only for S3-compatible stores (R2, MinIO).
export const s3 = new S3Client({
  region: config.s3.region,
  ...(config.s3.endpoint ? { endpoint: config.s3.endpoint, forcePathStyle: true } : {}),
});

const Bucket = config.s3.bucket;

// The bucket only ever holds two folders: uploads/ (source videos, timeline media) and outputs/ (worker results).
const KEY_PATTERN = /^(uploads|outputs)\/[\w.-]+$/;

export const CONTENT_TYPES = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.flac': 'audio/flac',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.srt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.ass': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

export const contentTypeFor = (key) => CONTENT_TYPES[path.extname(key).toLowerCase()] || 'application/octet-stream';

// Older projects stored "storage/uploads/x.mp4"; the key is the same path without "storage/".
export function toKey(storedPath) {
  if (!storedPath) return null;
  const key = String(storedPath).replace(/^\/?(api\/media\/|storage\/)/, '');
  return KEY_PATTERN.test(key) ? key : null;
}

export function isValidKey(key) {
  return KEY_PATTERN.test(key);
}

// A signed form the browser can POST one file to, straight into S3. S3 itself enforces the
// conditions: only this exact key, this content type, and at most maxBytes.
export function signedUploadForm(key, maxBytes, { expiresIn = 3600 } = {}) {
  const contentType = contentTypeFor(key);
  return createPresignedPost(s3, {
    Bucket,
    Key: key,
    Fields: { 'Content-Type': contentType },
    Conditions: [
      ['eq', '$Content-Type', contentType],
      ['content-length-range', 1, maxBytes],
    ],
    Expires: expiresIn,
  });
}

// --- Multipart uploads (files too big for one signed POST, which S3 caps at 5 GB) ---------
// The browser PUTs each part straight to S3 with its own signed URL, several at a time.
// Needs PUT in the bucket's CORS rule, with ETag exposed (the browser reports each part's ETag).

export async function startMultipartUpload(key) {
  const res = await s3.send(new CreateMultipartUploadCommand({ Bucket, Key: key, ContentType: contentTypeFor(key) }));
  return res.UploadId;
}

export function signedPartUrl(key, uploadId, partNumber, { expiresIn = 6 * 3600 } = {}) {
  return getSignedUrl(s3, new UploadPartCommand({ Bucket, Key: key, UploadId: uploadId, PartNumber: partNumber }), {
    expiresIn,
  });
}

export function completeMultipartUpload(key, uploadId, parts) {
  return s3.send(
    new CompleteMultipartUploadCommand({
      Bucket,
      Key: key,
      UploadId: uploadId,
      MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
    }),
  );
}

export function abortMultipartUpload(key, uploadId) {
  return s3.send(new AbortMultipartUploadCommand({ Bucket, Key: key, UploadId: uploadId }));
}

// Size of an object, or null if it isn't there.
export async function objectSize(key) {
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket, Key: key }));
    return head.ContentLength ?? 0;
  } catch (err) {
    if (err.name === 'NotFound' || err.$metadata?.httpStatusCode === 404) return null;
    throw err;
  }
}

// A (ranged) download as a stream, for serving a file through the app itself.
export function getObject(key, range) {
  return s3.send(new GetObjectCommand({ Bucket, Key: key, ...(range ? { Range: range } : {}) }));
}

// The first `length` bytes of an object (used to check a file really is a video).
export async function readStart(key, length = 16) {
  const res = await s3.send(new GetObjectCommand({ Bucket, Key: key, Range: `bytes=0-${length - 1}` }));
  return Buffer.from(await res.Body.transformToByteArray());
}

// Keys under `prefix` last modified before `olderThan`.
export async function listOlderThan(prefix, olderThan) {
  const keys = [];
  let ContinuationToken;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket, Prefix: prefix, ContinuationToken }));
    for (const item of page.Contents ?? []) {
      if (item.LastModified < olderThan) keys.push(item.Key);
    }
    ContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (ContinuationToken);
  return keys;
}

// Links are signed as of the start of a fixed window, so the same file gets the *same* URL
// for the whole window. That lets the browser's HTTP/media cache reuse bytes it already
// downloaded (seeking back, reopening the editor) instead of fetching a "new" file each time.
const SIGNING_WINDOW_MS = 30 * 60 * 1000;

// Short-lived link straight to S3, so the bucket itself can stay private.
export function signedUrl(key, { download = false, expiresIn = 3600 } = {}) {
  const windowStart = Math.floor(Date.now() / SIGNING_WINDOW_MS) * SIGNING_WINDOW_MS;
  // valid for at least `expiresIn` from now, even when signed at the start of the window
  const lifetime = expiresIn + SIGNING_WINDOW_MS / 1000;
  return getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket,
      Key: key,
      ResponseContentType: contentTypeFor(key),
      // objects never change once written, so the browser may keep what it fetched
      ...(download ? {} : { ResponseCacheControl: 'private, max-age=86400, immutable' }),
      ...(download ? { ResponseContentDisposition: `attachment; filename="${path.basename(key)}"` } : {}),
    }),
    { expiresIn: lifetime, signingDate: new Date(windowStart) },
  );
}

export async function deleteKeys(keys) {
  const objects = keys.filter(Boolean).map((Key) => ({ Key }));
  if (!objects.length) return 0;
  try {
    await s3.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects: objects, Quiet: true } }));
    return objects.length;
  } catch (err) {
    console.warn('could not delete from S3:', keys.join(', '), err.message);
    return 0;
  }
}

export async function bucketSize() {
  let total = 0;
  let ContinuationToken;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket, ContinuationToken }));
    for (const item of page.Contents ?? []) total += item.Size ?? 0;
    ContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (ContinuationToken);
  return total;
}

// Timeline media is stored as uploads/media_<projectId>_<random>.<ext>, so its owner is known from the key
const MEDIA_KEY = /^uploads\/media_([\w-]+?)_[\w]+\.[\w]+$/;

/** The project id a timeline media key was uploaded for, or null for other keys. */
export function mediaProjectId(key) {
  return MEDIA_KEY.exec(String(key || ''))?.[1] ?? null;
}
