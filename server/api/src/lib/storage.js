// Storage (the dashboard "drive"): folders of files kept in S3.
//
// Every project gets a folder of its own, named after it, made the moment the project exists
// (caption projects when their upload finishes, Studio edits on their first sync). It lists the
// media the project uses, and the editor follows it both ways:
//   - media added or deleted in the editor shows up / disappears here on the next sync
//   - files uploaded here show up in the editor's Media panel ("pending" until it takes them)
//   - files deleted here are dropped from the editor (Folder.removedMediaIds)
// Users can also make folders of their own and import their files into any project.
//
// One S3 object can back several rows (a caption video, the Studio media made from it, copies
// imported into other projects), so objects are only deleted once nothing points at them.
import path from 'path';
import { prisma } from '../db.js';
import { badRequest, notFound } from './errors.js';
import { deleteKeys, toKey } from './s3.js';
import { AUDIO_EXTENSIONS, IMAGE_EXTENSIONS, VIDEO_EXTENSIONS } from './video.js';

export const MAX_FOLDERS = 200;
const MAX_THUMB_CHARS = 120_000;
// a file the editor took a moment ago may belong to a newer document than the one being saved
export const ATTACH_GRACE_MS = 10 * 60 * 1000;

const EXT_TYPES = {
  // GIFs are their own type here, so they come out of the image list
  video: VIDEO_EXTENSIONS,
  audio: AUDIO_EXTENSIONS,
  image: IMAGE_EXTENSIONS.filter((e) => e !== '.gif'),
  gif: ['.gif'],
  lottie: ['.json', '.lottie'],
  // 3D models for Advanced mode layers
  model: ['.glb', '.gltf', '.obj', '.fbx', '.stl', '.ply', '.usdz', '.usd', '.usda', '.usdc'],
};
export const STORAGE_EXTENSIONS = Object.values(EXT_TYPES).flat();
const MEDIA_TYPES = new Set([...Object.keys(EXT_TYPES), 'other']);

/** video | audio | image | gif | lottie | model from a file name, or null when Storage doesn't take it. */
export function fileTypeOf(name) {
  const ext = path.extname(String(name ?? '')).toLowerCase();
  return Object.entries(EXT_TYPES).find(([, exts]) => exts.includes(ext))?.[0] ?? null;
}

export function cleanFolderName(value) {
  // eslint-disable-next-line no-control-regex
  const name = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);
  if (!name) throw badRequest('Give the folder a name');
  return name;
}

export function cleanFileName(value, fallback = 'file') {
  // eslint-disable-next-line no-control-regex
  const name = String(value ?? '').replace(/[\u0000-\u001f\u007f/\\]/g, '').trim().slice(0, 200);
  return name || fallback;
}

const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null);
const int = (v) => (num(v) == null ? null : Math.round(Number(v)));

/** The optional details a browser sends about a file (all checked, anything odd dropped). */
export function cleanFileMeta(meta = {}) {
  const thumb = typeof meta.thumb === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(meta.thumb) && meta.thumb.length <= MAX_THUMB_CHARS ? meta.thumb : null;
  return {
    width: int(meta.width),
    height: int(meta.height),
    duration: num(meta.duration),
    thumb,
  };
}

export async function findOwnFolder(id, userId) {
  const folder = typeof id === 'string' ? await prisma.folder.findFirst({ where: { id, userId } }) : null;
  if (!folder) throw notFound('Folder not found');
  return folder;
}

export async function findOwnFile(id, userId) {
  const file = typeof id === 'string' ? await prisma.storageFile.findFirst({ where: { id, userId } }) : null;
  if (!file) throw notFound('File not found');
  return file;
}

// ---- shared S3 objects ------------------------------------------------------------------------

/** Which of `keys` something still points at. */
export async function keysInUse(keys) {
  const list = [...new Set(keys.filter(Boolean))];
  if (!list.length) return new Set();
  const urls = list.map((k) => `/api/media/${k}`);
  const [projects, thumbs, studio, files, brand, templates] = await Promise.all([
    // an expired project's video, preview and audio are gone already
    prisma.project.findMany({
      where: { isExpired: false, OR: [{ videoPath: { in: [...list, ...list.map((k) => `storage/${k}`)] } }, { previewPath: { in: urls } }, { audioPath: { in: urls } }] },
      select: { videoPath: true, previewPath: true, audioPath: true },
    }),
    prisma.project.findMany({ where: { thumbnailPath: { in: urls } }, select: { thumbnailPath: true } }),
    prisma.studioMedia.findMany({ where: { key: { in: list } }, select: { key: true } }),
    prisma.storageFile.findMany({ where: { key: { in: list } }, select: { key: true } }),
    prisma.brandAsset.findMany({ where: { key: { in: list } }, select: { key: true } }),
    // files bundled with a reel template
    prisma.reelTemplate.findMany({ where: { mediaKeys: { hasSome: list } }, select: { mediaKeys: true } }),
  ]);
  const used = new Set();
  for (const p of projects) for (const v of [p.videoPath, p.previewPath, p.audioPath]) if (v) used.add(toKey(v));
  for (const p of thumbs) used.add(toKey(p.thumbnailPath));
  for (const r of [...studio, ...files, ...brand]) used.add(r.key);
  for (const t of templates) for (const k of t.mediaKeys) if (list.includes(k)) used.add(k);
  return used;
}

/** Delete the objects among `keys` that no row points at any more. Call after removing the rows. */
export async function deleteUnusedKeys(keys) {
  const list = [...new Set(keys.filter(Boolean))];
  if (!list.length) return 0;
  const used = await keysInUse(list);
  return deleteKeys(list.filter((k) => !used.has(k)));
}

// ---- project folders ----------------------------------------------------------------------------

const captionVideoName = (project) => {
  const ext = path.extname(toKey(project.videoPath) || '') || '.mp4';
  return cleanFileName(`${project.title || 'video'}${ext}`);
};

/** The folder of a caption project, with its video in it. Made once, when the upload finishes. */
export async function ensureCaptionFolder(project) {
  const existing = await prisma.folder.findFirst({ where: { userId: project.userId, projectId: project.id } });
  if (existing) return existing;
  const folder = await prisma.folder.create({
    // nullable links are written as null (not left unset) so `field: null` filters find them
    data: { userId: project.userId, kind: 'project', name: cleanFolderName(project.title || 'Untitled project'), projectId: project.id, studioId: null, removedMediaIds: [] },
  });
  const key = toKey(project.videoPath);
  if (key && !project.isExpired) {
    await prisma.storageFile.create({
      data: {
        userId: project.userId,
        folderId: folder.id,
        key,
        name: captionVideoName(project),
        type: 'video',
        mime: null,
        size: project.sizeBytes || 0,
        width: project.width ?? null,
        height: project.height ?? null,
        duration: project.duration ?? null,
        mediaId: null,
        source: 'caption',
      },
    });
  }
  return folder;
}

/** The caption project a Studio edit was opened from (its fixed id, or its main transcript). */
export function captionIdOf(clientId, doc) {
  if (clientId.startsWith('p_cf_')) return clientId.slice(5);
  const id = doc?.captions?.capflowProjectId;
  return typeof id === 'string' && /^[\w-]{1,80}$/.test(id) ? id : null;
}

/**
 * The folder of a Studio edit. An edit opened from a caption project shares that project's
 * folder (its video is the same file), anything else gets one of its own.
 */
export async function ensureStudioFolder(userId, clientId, { name, captionId } = {}) {
  const own = await prisma.folder.findFirst({ where: { userId, studioId: clientId } });
  if (own) return own;
  if (captionId) {
    let shared = await prisma.folder.findFirst({ where: { userId, projectId: captionId } });
    if (!shared) {
      // a caption project from before Storage existed: make its folder now
      const project = await prisma.project.findFirst({ where: { id: captionId, userId } });
      if (project) shared = await ensureCaptionFolder(project);
    }
    if (shared && !shared.studioId) return prisma.folder.update({ where: { id: shared.id }, data: { studioId: clientId } });
  }
  return prisma.folder.create({
    data: { userId, kind: 'project', name: cleanFolderName(name || 'Untitled project'), projectId: null, studioId: clientId, removedMediaIds: [] },
  });
}

/** Keep a project folder named after its project. */
export async function renameProjectFolder(where, name) {
  await prisma.folder.updateMany({ where: { ...where, kind: 'project' }, data: { name: cleanFolderName(name || 'Untitled project') } });
}

const mediaFields = (m, size) => ({
  name: cleanFileName(m.name, 'media'),
  type: MEDIA_TYPES.has(m.type) ? m.type : 'other',
  mime: typeof m.mime === 'string' ? m.mime.slice(0, 100) : null,
  size: size || Number(m.size) || 0,
  ...cleanFileMeta(m),
});

const changed = (row, data) => Object.entries(data).some(([k, v]) => (row[k] ?? null) !== (v ?? null));

/**
 * After a Studio edit is saved: make its folder list what the editor's media library holds.
 * Media whose file is in S3 gets (or updates) its row; rows of media deleted in the editor go;
 * files taken from Storage that never reached a saved document are offered to the editor again.
 */
export async function reconcileStudioFolder(userId, clientId, doc) {
  const folder = await ensureStudioFolder(userId, clientId, { name: doc.name, captionId: captionIdOf(clientId, doc) });
  const media = (Array.isArray(doc.media) ? doc.media : []).filter((m) => m && typeof m.id === 'string');
  const ids = new Set(media.map((m) => m.id));
  const removed = new Set(folder.removedMediaIds || []);

  const [uploaded, rows] = await Promise.all([
    prisma.studioMedia.findMany({ where: { userId, mediaId: { in: [...ids] } }, select: { mediaId: true, key: true, size: true } }),
    prisma.storageFile.findMany({ where: { folderId: folder.id } }),
  ]);
  const keyOf = new Map(uploaded.map((u) => [u.mediaId, u]));
  const rowOf = new Map(rows.filter((r) => r.mediaId).map((r) => [r.mediaId, r]));

  for (const m of media) {
    const up = keyOf.get(m.id);
    if (removed.has(m.id) || !up) continue; // deleted in Storage, or not uploaded yet
    const row = rowOf.get(m.id);
    // the caption project's own video keeps its name
    const data = { ...mediaFields(m, up.size), inProject: true };
    if (row?.source === 'caption') delete data.name;
    if (!row) await prisma.storageFile.create({ data: { ...data, userId, folderId: folder.id, key: up.key, mediaId: m.id, source: 'studio' } });
    else if (changed(row, data)) await prisma.storageFile.update({ where: { id: row.id }, data });
  }

  const now = Date.now();
  for (const row of rows) {
    if (!row.mediaId || ids.has(row.mediaId)) continue;
    if (row.source === 'caption') {
      // the caption project's video stays in its folder even when the edit stops using it
      await prisma.storageFile.update({ where: { id: row.id }, data: { mediaId: null, inProject: false } });
    } else if (row.inProject) {
      await prisma.storageFile.delete({ where: { id: row.id } }); // deleted in the editor
    } else if (now - row.updatedAt.getTime() > ATTACH_GRACE_MS) {
      // taken by an editor that never saved it (tab closed mid-download): offer it again
      await prisma.storageFile.update({ where: { id: row.id }, data: { mediaId: null } });
      await prisma.studioMedia.deleteMany({ where: { userId, mediaId: row.mediaId, projectId: clientId } });
    }
  }

  // a removal the document no longer has has been carried out
  const stillRemoved = [...removed].filter((id) => ids.has(id));
  const data = {};
  if (stillRemoved.length !== removed.size) data.removedMediaIds = stillRemoved;
  if (folder.kind === 'project' && doc.name && folder.name !== String(doc.name).trim().slice(0, 80)) data.name = cleanFolderName(doc.name);
  if (Object.keys(data).length) await prisma.folder.update({ where: { id: folder.id }, data });
}

/** Delete a folder and its files (objects go once nothing else uses them). */
export async function deleteFolderAndFiles(folderId) {
  const files = await prisma.storageFile.findMany({ where: { folderId }, select: { key: true } });
  await prisma.storageFile.deleteMany({ where: { folderId } });
  await prisma.folder.deleteMany({ where: { id: folderId } });
  return files.map((f) => f.key);
}

/**
 * A Studio edit was deleted (its StudioMedia rows already gone). Its folder goes too, unless it
 * is shared with a caption project that still exists: then only the caption video stays.
 * Returns the S3 keys that may now be unused.
 */
export async function removeStudioFolder(userId, clientId) {
  const folder = await prisma.folder.findFirst({ where: { userId, studioId: clientId } });
  if (!folder) return [];
  if (folder.projectId && (await prisma.project.count({ where: { id: folder.projectId } }))) {
    const files = await prisma.storageFile.findMany({ where: { folderId: folder.id, source: { not: 'caption' } }, select: { key: true } });
    await prisma.storageFile.deleteMany({ where: { folderId: folder.id, source: { not: 'caption' } } });
    await prisma.storageFile.updateMany({ where: { folderId: folder.id }, data: { mediaId: null, inProject: false } });
    await prisma.folder.update({ where: { id: folder.id }, data: { studioId: null, removedMediaIds: [] } });
    return files.map((f) => f.key);
  }
  return deleteFolderAndFiles(folder.id);
}

/**
 * A caption project was deleted. Its video leaves the folder; the folder itself stays while a
 * Studio edit made from it still exists. Returns the S3 keys that may now be unused.
 */
export async function removeCaptionFolder(userId, projectId) {
  const folder = await prisma.folder.findFirst({ where: { userId, projectId } });
  if (!folder) return [];
  if (!folder.studioId) return deleteFolderAndFiles(folder.id);
  const source = await prisma.storageFile.findMany({ where: { folderId: folder.id, source: 'caption', mediaId: null }, select: { key: true } });
  await prisma.storageFile.deleteMany({ where: { folderId: folder.id, source: 'caption', mediaId: null } });
  // still used by the edit: it becomes one of its ordinary media files
  await prisma.storageFile.updateMany({ where: { folderId: folder.id, source: 'caption' }, data: { source: 'studio' } });
  await prisma.folder.update({ where: { id: folder.id }, data: { projectId: null } });
  return source.map((f) => f.key);
}

/**
 * Folders for projects made before Storage existed (and any whose folder went missing).
 * Studio edits get their files listed from the last synced document.
 */
export async function backfillProjectFolders(userId) {
  const [folders, captions, studios] = await Promise.all([
    prisma.folder.findMany({ where: { userId, kind: 'project' }, select: { projectId: true, studioId: true } }),
    // only what a folder needs: transcripts and styles can be hundreds of KB each
    prisma.project.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, userId: true, title: true, videoPath: true, sizeBytes: true, width: true, height: true, duration: true, isExpired: true },
    }),
    prisma.studioProject.findMany({ where: { userId }, select: { clientId: true } }),
  ]);
  const haveCaption = new Set(folders.map((f) => f.projectId).filter(Boolean));
  const haveStudio = new Set(folders.map((f) => f.studioId).filter(Boolean));
  for (const p of captions) if (!haveCaption.has(p.id)) await ensureCaptionFolder(p);
  for (const { clientId } of studios) {
    if (haveStudio.has(clientId)) continue;
    const full = await prisma.studioProject.findUnique({ where: { userId_clientId: { userId, clientId } }, select: { doc: true } });
    let doc = null;
    try {
      doc = JSON.parse(full?.doc || 'null');
    } catch {}
    if (doc) await reconcileStudioFolder(userId, clientId, doc).catch((err) => console.warn('storage: backfill failed', clientId, err.message));
  }
}

/** Every S3 key a user's Storage rows point at (for account deletion). */
export async function storageKeysOf(userId) {
  const files = await prisma.storageFile.findMany({ where: { userId }, select: { key: true } });
  return files.map((f) => f.key);
}
