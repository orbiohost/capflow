// Bringing files into a project for an AI assistant. The assistant finds (or makes) the file; these
// tools only put it in the project:
//   add_media         the server downloads a link the assistant found
//   get_upload_link   the assistant sends a file it has itself, with one PUT request
// Either way the file is checked by its content, counted against the plan's storage, kept in S3
// like any other Studio media, listed in the project and, if asked, put on the timeline. Open
// editors get it like every other edit and download it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import jwt from 'jsonwebtoken';
import { config } from '../../config.js';
import { prisma } from '../../db.js';
import { badRequest, HttpError, notFound } from '../errors.js';
import { probeMedia } from '../media-probe.js';
import { assertStorageFor, currentUsage } from '../plans.js';
import { hit } from '../rate-limit.js';
import { checkUrl, downloadTo, limitBytes } from '../safe-fetch.js';
import { deleteKeys, putFile, userKey } from '../s3.js';
import { cleanFileName } from '../storage.js';
import { loadProject } from '../studioProjects.js';
import { contentEnd, uid } from '@framity/shared/studio/model';
import * as ops from '@framity/shared/studio/ops';
import { edit } from './edit.js';
import { isPaused } from './editorLink.js';
import { BASE, CLIP_CHANGES, P, applyClipChanges, num, obj, pick, placeLayer, projectId, round, str } from './helpers.js';

const MB = 1024 * 1024;
const MAX_MB = 200; // below what nginx lets through (client_max_body_size)
const MAX_BYTES = MAX_MB * MB;
const TOO_BIG = `The file is over ${MAX_MB} MB. Use a smaller version (for stock video, 1080p instead of 4K).`;
const ANSWER_AFTER_MS = 40_000; // assistants give up on a call after about a minute
const DOWNLOAD_MS = 10 * 60_000;
const MAX_PER_USER = 4;
const MAX_AT_ONCE = 10;
const PER_HOUR = 200;
const UPLOADS_AT_ONCE = 4;
const LINK_MINUTES = 30;
const AUDIENCE = 'mcp-upload';

// ---- on the timeline ---

const PLACE = {
  start: { type: 'number', description: 'Timeline seconds (default: the end of the timeline; with on_top: 0)' },
  track_id: { type: 'string' },
  on_top: { type: 'boolean', description: 'Put it over everything there, as a layer of its own (logo, sticker, picture-in-picture, b-roll over speech), instead of on the main track' },
  source_in: { type: 'number', description: 'Where in the file to start, seconds' },
  duration: { type: 'number' },
  ...pick(CLIP_CHANGES, ['transform', 'audio']),
};
export const MEDIA_PLACE = PLACE;
const PLACE_KEYS = Object.keys(PLACE);

export function placeMedia(doc, media, a) {
  const clip = ops.clipFromMedia(media);
  if (a.source_in !== undefined) clip.in = num(a.source_in, 'source_in', { min: 0, max: media.duration || Infinity });
  // a picture can stay as long as you like; footage and sound end where the file ends
  const room = media.duration && media.type !== 'image' ? media.duration - clip.in : Infinity;
  if (a.duration !== undefined) clip.duration = Math.min(num(a.duration, 'duration', { min: 0.05 }), room);
  else if (Number.isFinite(room)) clip.duration = Math.min(clip.duration, room);
  applyClipChanges(doc, clip, pick(a, ['transform', 'audio']));
  if (a.on_top && media.type !== 'audio') return placeLayer(doc, clip, a);
  const start = a.start !== undefined ? num(a.start, 'start', { min: 0 }) : contentEnd(doc);
  ops.placeClip(doc, clip, { trackId: a.track_id, start });
  return { clip_id: clip.id, track_id: clip.trackId, start: round(clip.start), duration: round(clip.duration) };
}

// ---- files on their way ---
// Kept in memory, like the editor link: the API runs as one instance. Finished ones are remembered
// for a while, so get_project can say what became of a file that took longer than the call.

const uploads = new Map(); // "user:project" -> [{ media_id, name, status, error?, at }]
const KEEP_MS = 30 * 60_000;
const running = new Map(); // user -> files being fetched now
let atOnce = 0;

export function uploadsOf(userId, id) {
  const list = (uploads.get(`${userId}:${id}`) || []).filter((u) => u.status === 'uploading' || Date.now() - u.at < KEEP_MS);
  // what arrived is in the media list itself
  return list.filter((u) => u.status !== 'done').map(({ at, ...u }) => u);
}

function track(userId, id, mediaId, name) {
  const key = `${userId}:${id}`;
  for (const [k, list] of uploads) if (list.every((u) => u.status !== 'uploading' && Date.now() - u.at > KEEP_MS)) uploads.delete(k);
  const entry = { media_id: mediaId, name, status: 'uploading', at: Date.now() };
  uploads.set(key, [...(uploads.get(key) || []).slice(-50), entry]);
  return entry;
}

/** Run `work(folder)` with a temporary folder of its own, a few at a time. */
export async function withRoom(userId, work) {
  if (!hit(`mcp-media:${userId}`, PER_HOUR, 3600_000)) throw new HttpError(429, 'That is a lot of files in one hour. Try again later.');
  if ((running.get(userId) || 0) >= MAX_PER_USER || atOnce >= MAX_AT_ONCE) throw new HttpError(429, `Other files are still uploading (at most ${MAX_PER_USER} at once). Wait for them, then try this one again.`);
  running.set(userId, (running.get(userId) || 0) + 1);
  atOnce += 1;
  let folder = null;
  try {
    folder = await mkdtemp(path.join(os.tmpdir(), 'framity-media-'));
    return await work(folder);
  } finally {
    atOnce -= 1;
    const left = running.get(userId) - 1;
    if (left) running.set(userId, left);
    else running.delete(userId);
    if (folder) await rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

const assertRunning = (userId, id) => {
  if (isPaused(userId, id)) throw new HttpError(409, 'The user pressed "Pause AI" in the editor, so the file was not added. Stop editing and wait until they press Resume.');
};

/** "sunset" + .jpg: the name the user sees, with the ending that fits what the file really is. */
function nameFor(asked, found, ext) {
  const base = cleanFileName(asked || found, 'media').replace(/\.[a-z0-9]{1,5}$/i, '').trim().slice(0, 120);
  return `${base || 'media'}${ext}`;
}

/**
 * Files on this server's disk become files of a project, which need not exist yet: stored, counted,
 * and described as the project's media list wants them. files: [{ mediaId, file, name?, found?, origin?, extra? }]
 * (extra: more fields for the media entry). Returns { media, infos, undo() }.
 */
export async function addFiles(userId, { id, files }) {
  const infos = [];
  for (const f of files) infos.push(await probeMedia(f.file));
  const { plan } = await currentUsage(userId);
  await assertStorageFor(userId, plan, infos.reduce((sum, i) => sum + i.size, 0));

  const keys = infos.map((i) => userKey(userId, 'uploads', `studio_${crypto.randomUUID()}${i.ext}`));
  const rows = [];
  const undo = async () => {
    for (const row of rows) await prisma.studioMedia.delete({ where: { id: row.id } }).catch(() => {});
    await deleteKeys(keys).catch((e) => console.warn('mcp: could not delete files that were not used', keys.join(', '), e.message));
  };
  try {
    for (let i = 0; i < files.length; i += UPLOADS_AT_ONCE) {
      // all of a group end before a failure is passed on, so the clean-up below misses nothing
      const group = await Promise.allSettled(files.slice(i, i + UPLOADS_AT_ONCE).map((f, k) => putFile(keys[i + k], f.file, infos[i + k].size)));
      const bad = group.find((r) => r.status === 'rejected');
      if (bad) throw bad.reason;
    }
    for (const [i, f] of files.entries()) {
      rows.push(await prisma.studioMedia.create({ data: { userId, projectId: id, mediaId: f.mediaId, key: keys[i], size: infos[i].size } }).catch((err) => {
        if (err.code === 'P2002') throw new HttpError(409, 'This upload link was already used. Ask for a new one with get_upload_link.');
        throw err;
      }));
    }
  } catch (err) {
    await undo();
    throw err;
  }
  const media = files.map((f, i) => mediaEntry({ id: f.mediaId, name: nameFor(f.name, f.found, infos[i].ext), origin: f.origin }, infos[i], f.extra));
  return { media, infos, undo };
}

/** A file as the project's media list has it. info: from probeMedia(), or the same facts from elsewhere. */
export const mediaEntry = ({ id, name, origin }, info, extra) => ({
  id,
  name,
  type: info.type,
  mime: info.mime,
  size: info.size,
  folder: '',
  createdAt: Date.now(),
  proxy: 'none',
  hasAudio: info.hasAudio,
  duration: info.duration,
  ...(info.width ? { width: info.width, height: info.height } : {}),
  ...(info.fps ? { fps: info.fps } : {}),
  ...(origin ? { origin } : {}),
  ...extra,
  // the first editor that has the file adds what only a browser can: its thumbnail, and
  // whether this browser can play it (client actions.js finishMedia)
  unseen: true,
});

/**
 * Files on this server's disk become media of the project, all in one edit: one undo for the user,
 * and if anything fails, nothing of it stays. files: as for addFiles(). place(doc, media[]) may put
 * them on the timeline, each as often as it likes; what it returns goes to the assistant.
 */
export async function storeMany(user, { id, files, place }) {
  if (!files.length) throw badRequest('There is nothing to save');
  assertRunning(user.id, id);
  const { media, infos, undo } = await addFiles(user.id, { id, files });
  try {
    assertRunning(user.id, id);
    const out = await edit(user, { project_id: id }, (doc) => {
      const added = media.map((m) => structuredClone(m)); // a save that is tried again starts clean
      doc.media.push(...added);
      return place?.(doc, added) || {};
    }, { attempts: 8 });
    return { media, infos, out };
  } catch (err) {
    await undo();
    throw err;
  }
}

/** One file, with the answer the assistant gets for it. */
async function store(user, { id, mediaId, file, name, found, origin, place }) {
  const { media: [media], infos: [info], out } = await storeMany(user, { id, files: [{ mediaId, file, name, found, origin }], place: (doc, [m]) => (place ? placeMedia(doc, m, place) : {}) });
  const facts = { media_id: mediaId, name: media.name, type: info.type, size_mb: round(info.size / MB), ...(info.width ? { width: info.width, height: info.height } : {}), ...(info.type === 'image' || info.type === 'model' ? {} : { file_duration: round(info.duration) }) };
  return { status: 'added', ...facts, ...out, ...(place ? {} : { next: 'It is in the project\'s media. Put it on the timeline with add_media_clip.' }) };
}

// ---- checking the arguments before any work ---

const link = (value, what) => {
  if (value === undefined || value === null || value === '') return undefined;
  const text = str(value, what, 2000);
  if (!/^https?:\/\/\S+$/i.test(text)) throw badRequest(`${what} must be a web address`);
  return text;
};

const originOf = (a, url) => {
  const out = { url, page: link(a.source_page, 'source_page'), credit: a.credit ? str(a.credit, 'credit', 300) : undefined, license: a.license ? str(a.license, 'license', 200) : undefined };
  const kept = Object.fromEntries(Object.entries(out).filter(([, v]) => v));
  return Object.keys(kept).length ? kept : null;
};

/** `place` as given, tried on a copy of the project first: a typo fails now, not after a download. */
export async function checkPlace(user, id, place) {
  const { doc } = await loadProject(user.id, id);
  if (place === undefined || place === null) return null;
  if (typeof place !== 'object' || Array.isArray(place)) throw badRequest('place must be an object, e.g. { "start": 2, "on_top": true }');
  const unknown = Object.keys(place).find((k) => !PLACE_KEYS.includes(k));
  if (unknown) throw badRequest(`place has no "${unknown}". Use: ${PLACE_KEYS.join(', ')}`);
  if (place.track_id && !doc.tracks.some((t) => t.id === place.track_id)) throw notFound(`No track ${place.track_id}`);
  placeMedia(structuredClone(doc), { id: 'check', type: 'image', name: 'check' }, place);
  return place;
}

const RIGHTS = 'Only use files the user may use: their own, public domain, Creative Commons or free stock. Say which licence it has, and pass source_page, credit and license so the user can check them and credit the author.';
const ABOUT = {
  name: { type: 'string', description: 'A short name for the media list, e.g. "Paris skyline at dusk"' },
  source_page: { type: 'string', description: 'The page where the file was found' },
  credit: { type: 'string', description: 'Author, as they ask to be credited' },
  license: { type: 'string', description: 'e.g. CC BY 4.0, Public domain, Pexels licence' },
  place: { type: 'object', description: 'Also put it on the timeline. Leave it out to only add it to the media list ({} = at the end of the main track)', properties: PLACE, additionalProperties: false },
};

export const MEDIA_TOOLS = [
  {
    name: 'add_media',
    title: 'Add a file from the internet',
    description: `Put a file you found on the internet into the project: Framity downloads the link and saves it with the project's media. Search with your own web search first; Framity does not search. The link must open the file itself (https, up to ${MAX_MB} MB), not a web page about it. Video (MP4, MOV, WebM), audio (MP3, WAV, M4A, OGG), images (JPG, PNG, WebP), GIF, Lottie .json, 3D .glb. For SVG icons and logos use add_shape with the SVG code. ${RIGHTS} A long download goes on after the answer (status "uploading"): get_project shows when it is there. Check the result with get_frame.`,
    scope: 'write',
    inputSchema: obj({ ...P, url: { type: 'string', description: 'Direct https link to the file' }, ...ABOUT }, ['project_id', 'url']),
    annotations: { openWorldHint: true },
    run: async (user, a) => {
      const id = projectId(a);
      const url = checkUrl(str(a.url, 'url', 4000)).href;
      const name = a.name ? str(a.name, 'name', 200) : '';
      const origin = originOf(a, url);
      const place = await checkPlace(user, id, a.place);
      const mediaId = uid('m_');
      const entry = track(user.id, id, mediaId, name || url.slice(0, 120));
      const work = withRoom(user.id, async (folder) => {
        const file = path.join(folder, 'file');
        const got = await downloadTo(url, file, { maxBytes: MAX_BYTES, tooBig: TOO_BIG, signal: AbortSignal.timeout(DOWNLOAD_MS) });
        return store(user, { id, mediaId, file, name, found: got.name, origin, place });
      }).then(
        (out) => {
          Object.assign(entry, { status: 'done', at: Date.now() });
          return out;
        },
        (err) => {
          if (!(err instanceof HttpError)) console.error('mcp: adding media failed', err);
          Object.assign(entry, { status: 'failed', error: err instanceof HttpError ? err.message : 'Something went wrong on the server. Try again.', at: Date.now() });
          throw err;
        },
      );
      let timer;
      const late = new Promise((resolve) => (timer = setTimeout(resolve, ANSWER_AFTER_MS, null)));
      const out = await Promise.race([work, late]).finally(() => clearTimeout(timer));
      if (out) return out;
      work.catch(() => {}); // get_project tells what happened
      return { status: 'uploading', media_id: mediaId, project_id: id, message: 'Still downloading. It is added by itself when it is done: look at get_project in a moment (media, or uploads if it failed).' };
    },
  },
  {
    name: 'get_upload_link',
    title: 'Upload a file of your own',
    description: `For a file you have yourself (made by your code or an image tool, or on the computer you work on) and can send over the internet: returns a one-time address for it, valid ${LINK_MINUTES} minutes. Send the raw file there with one PUT request, e.g. curl -T picture.png "<upload_url>". The answer to that request says what was added. Same file types and ${MAX_MB} MB limit as add_media. If you can't make web requests, use add_media with a link.`,
    scope: 'write',
    inputSchema: obj({ ...P, ...ABOUT }, ['project_id']),
    run: async (user, a, auth) => {
      const id = projectId(a);
      const place = await checkPlace(user, id, a.place);
      const claims = { sub: user.id, id, mediaId: uid('m_'), name: a.name ? str(a.name, 'name', 200) : '', origin: originOf(a), place, connection: auth.record.grantId || auth.record.id };
      const token = jwt.sign(claims, config.sessionSecret, { algorithm: 'HS256', audience: AUDIENCE, expiresIn: LINK_MINUTES * 60 });
      const url = `${config.appOrigin}/api/mcp/uploads/${token}`;
      if (url.length > 6000) throw badRequest('name, credit and place are too long');
      return { project_id: id, media_id: claims.mediaId, upload_url: url, method: 'PUT', example: `curl -T FILE "${url}"`, expires_in_minutes: LINK_MINUTES, max_mb: MAX_MB };
    },
  },
  {
    name: 'add_media_clip',
    title: 'Put media on the timeline',
    description: 'Add a clip of one of the project\'s media files (video, audio, image, GIF, Lottie). Footage goes on the main video track (magnetic: clips pack together) unless on_top is true, audio on an audio track. Optionally trim it with source_in / duration.',
    scope: 'write',
    inputSchema: obj({ ...P, ...BASE, media_id: { type: 'string' }, ...PLACE }, ['project_id', 'media_id']),
    apply: (doc, a) => {
      const media = doc.media.find((m) => m.id === a.media_id);
      if (!media) throw notFound(`No media ${a.media_id}. get_project lists the media ids.`);
      return placeMedia(doc, media, a);
    },
  },
];

/** PUT /api/mcp/uploads/:token with the file as the body: the second half of get_upload_link. */
export async function receiveUpload(req, res) {
  res.set('Cache-Control', 'no-store');
  let claims;
  try {
    claims = jwt.verify(String(req.params.token), config.sessionSecret, { algorithms: ['HS256'], audience: AUDIENCE });
  } catch {
    throw new HttpError(403, 'This upload link has expired. Ask for a new one with get_upload_link.');
  }
  const { sub, id, mediaId, name, origin, place, connection } = claims;
  // the user may have disconnected the assistant, or been suspended, since the link was made
  const [user, connected, used] = await Promise.all([
    prisma.user.findUnique({ where: { id: sub }, select: { id: true, status: true } }),
    prisma.mcpToken.findFirst({ where: { userId: sub, OR: [{ id: connection }, { grantId: connection }] }, select: { id: true } }),
    prisma.studioMedia.findUnique({ where: { userId_mediaId: { userId: sub, mediaId } }, select: { id: true } }),
  ]);
  if (!user || user.status === 'suspended' || !connected) throw new HttpError(403, 'This assistant is no longer connected to Framity');
  if (used) throw new HttpError(409, 'This upload link was already used. Ask for a new one with get_upload_link.');
  if (/^multipart\//i.test(req.get('content-type') || '')) throw badRequest('Send the file itself as the request body, not a form: curl -T FILE "<upload_url>"');
  if (Number(req.get('content-length')) > MAX_BYTES) throw new HttpError(413, TOO_BIG);
  assertRunning(user.id, id);

  const out = await withRoom(user.id, async (folder) => {
    const file = path.join(folder, 'file');
    await pipeline(req, limitBytes(MAX_BYTES, TOO_BIG), fs.createWriteStream(file)).catch((err) => {
      throw err instanceof HttpError ? err : badRequest('The upload stopped before the whole file arrived. Send it again.');
    });
    return store(user, { id, mediaId, file, name, found: '', origin, place });
  });
  res.json(out);
}
