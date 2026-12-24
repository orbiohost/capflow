import { createReadStream } from 'fs';
import path from 'path';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CopyObjectCommand,
  CreateMultipartUploadCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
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

// Layout of the bucket. Everything new lives in its owner's folder:
//   users/<userId>/uploads/<kind>_<uuid>.<ext>   files people send us (caption uploads, Storage,
//                                                Studio media, brand kit)
//   users/<userId>/outputs/<name>                 files the worker makes (thumbnails, audio,
//                                                previews, renders, subtitle files)
// so one user's data can be listed, sized, exported or wiped with a single prefix, and S3
// lifecycle rules can target uploads/ vs outputs/. Keys from before the per-user layout
// (uploads/<name>, outputs/<name>) stay valid and are read as before.
const USER_ID = /^[A-Za-z0-9_-]{1,64}$/;
const KEY_PATTERN = /^(?:users\/[A-Za-z0-9_-]{1,64}\/)?(uploads|outputs)\/[\w.-]+$/;
const USER_KEY = /^users\/([A-Za-z0-9_-]{1,64})\//;

/** A new key in a user's folder. area: 'uploads' | 'outputs'; name: a flat file name. */
export function userKey(userId, area, name) {
  if (!USER_ID.test(String(userId))) throw new Error(`Not a user id: ${userId}`);
  if (area !== 'uploads' && area !== 'outputs') throw new Error(`Unknown storage area: ${area}`);
  if (!/^[\w.-]+$/.test(name)) throw new Error(`Not a file name: ${name}`);
  return `users/${userId}/${area}/${name}`;
}

/** The user a per-user key belongs to, or null for keys from before the per-user layout. */
export function ownerFromKey(key) {
  return USER_KEY.exec(String(key || ''))?.[1] ?? null;
}

/** The prefix holding everything one user owns. */
export const userPrefix = (userId) => `users/${userId}/`;

/** True for a key under uploads/ (old layout) or users/<id>/uploads/ (new). */
export const isUploadKey = (key) => /^(?:users\/[A-Za-z0-9_-]{1,64}\/)?uploads\//.test(String(key || ''));

export const CONTENT_TYPES = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.qt': 'video/quicktime',
  '.3gp': 'video/3gpp',
  '.3g2': 'video/3gpp2',
  '.ts': 'video/mp2t',
  '.mts': 'video/mp2t',
  '.m2ts': 'video/mp2t',
  '.mpg': 'video/mpeg',
  '.mpeg': 'video/mpeg',
  '.vob': 'video/mpeg',
  '.ogv': 'video/ogg',
  '.wmv': 'video/x-ms-wmv',
  '.flv': 'video/x-flv',
  '.f4v': 'video/mp4',
  '.mxf': 'application/mxf',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.flac': 'audio/flac',
  '.m4b': 'audio/mp4',
  '.oga': 'audio/ogg',
  '.weba': 'audio/webm',
  '.aif': 'audio/aiff',
  '.aiff': 'audio/aiff',
  '.caf': 'audio/x-caf',
  '.amr': 'audio/amr',
  '.wma': 'audio/x-ms-wma',
  '.mka': 'audio/x-matroska',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.jpe': 'image/jpeg',
  '.jfif': 'image/jpeg',
  '.pjpeg': 'image/jpeg',
  '.pjp': 'image/jpeg',
  '.apng': 'image/apng',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.obj': 'model/obj',
  '.stl': 'model/stl',
  '.usdz': 'model/vnd.usdz+zip',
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

/** Store a file from this server's disk (up to 5 GB). */
export function putFile(key, file, size) {
  return s3.send(new PutObjectCommand({ Bucket, Key: key, Body: createReadStream(file), ContentLength: size, ContentType: contentTypeFor(key) }));
}

/** Copy an object inside the bucket (a template's bundled file). Up to 5 GB in one request. */
export function copyObject(from, to) {
  return s3.send(new CopyObjectCommand({ Bucket, CopySource: `${Bucket}/${encodeURI(from)}`, Key: to, ContentType: contentTypeFor(to), MetadataDirective: 'REPLACE' }));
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

/** Total bytes and object count under a prefix (e.g. one user's folder). */
export async function prefixSize(prefix) {
  let bytes = 0;
  let objects = 0;
  let ContinuationToken;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket, Prefix: prefix, ContinuationToken }));
    for (const item of page.Contents ?? []) {
      bytes += item.Size ?? 0;
      objects += 1;
    }
    ContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (ContinuationToken);
  return { bytes, objects };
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

/** Content-Disposition for saving a file as `name` (any language): an ASCII fallback plus the
 *  UTF-8 name for browsers that read it (RFC 6266). */
export function attachmentHeader(name) {
  const clean = String(name || 'download').replace(/[\r\n"\\/]/g, ' ').trim().slice(0, 180) || 'download';
  let ascii = clean.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim() || 'download';
  const ext = path.extname(clean);
  if (ext && (ascii === ext || !ascii.endsWith(ext))) ascii = `download${/^\.[\w]+$/.test(ext) ? ext : ''}`;
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(clean)}`;
}

// Short-lived link straight to S3, so the bucket itself can stay private.
// `filename`: the name the browser saves the file as (implies download); otherwise the key's name.
export function signedUrl(key, { download = false, expiresIn = 3600, filename = null } = {}) {
  if (filename) download = true;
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
      ...(download ? { ResponseContentDisposition: filename ? attachmentHeader(filename) : `attachment; filename="${path.basename(key)}"` } : {}),
    }),
    { expiresIn: lifetime, signingDate: new Date(windowStart) },
  );
}

// S3 deletes at most 1000 objects per request
const DELETE_BATCH = 1000;

export async function deleteKeys(keys) {
  const objects = [...new Set(keys.filter(Boolean))].map((Key) => ({ Key }));
  let deleted = 0;
  for (let i = 0; i < objects.length; i += DELETE_BATCH) {
    const batch = objects.slice(i, i + DELETE_BATCH);
    try {
      await s3.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects: batch, Quiet: true } }));
      deleted += batch.length;
    } catch (err) {
      console.warn('could not delete from S3:', batch.map((o) => o.Key).join(', ').slice(0, 2000), err.message);
    }
  }
  return deleted;
}

/** Delete every object under a prefix, e.g. a closed account's users/<id>/ folder. */
export async function deletePrefix(prefix) {
  if (!/^users\/[A-Za-z0-9_-]{1,64}\/$/.test(prefix)) throw new Error(`Refusing to delete prefix ${prefix}`);
  const keys = await listOlderThan(prefix, new Date(Date.now() + 60_000));
  return deleteKeys(keys);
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
