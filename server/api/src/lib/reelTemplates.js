// Reel templates: Studio projects an admin saved as templates (see ReelTemplate in the schema).
// A copy (draft or published) is JSON { doc, media: { [mediaId]: key } }.
import crypto from 'crypto';
import path from 'path';
import { prisma } from '../db.js';
import { badRequest } from './errors.js';
import { copyObject, deleteKeys, userKey } from './s3.js';

const MAX_DOC_CHARS = 5_000_000;
const MAX_COVER_CHARS = 400_000;
const TEMPLATE_KEY = /^users\/[A-Za-z0-9_-]{1,64}\/uploads\/tpl_[\w.-]+$/;

let publicCache = { at: 0, list: null };
export const clearTemplateCache = () => {
  publicCache = { at: 0, list: null };
};
export const getPublicCache = () => publicCache;
export const setPublicCache = (list) => {
  publicCache = { at: Date.now(), list };
};

export function parseCopy(json) {
  try {
    const v = json ? JSON.parse(json) : null;
    return v?.doc ? { doc: v.doc, media: v.media || {} } : null;
  } catch {
    return null;
  }
}

/** Length in seconds and how many clips the user fills in (placeholders on video tracks). */
export function statsOf(doc) {
  if (!doc) return { slots: 0, seconds: 0, aspect: '9:16' };
  const video = new Set((doc.tracks || []).filter((t) => t.type === 'video').map((t) => t.id));
  const slots = (doc.clips || []).filter((c) => c.kind === 'placeholder' && video.has(c.trackId)).length;
  const end = Math.max(0, ...(doc.clips || []).map((c) => (Number(c.start) || 0) + (Number(c.duration) || 0)));
  return { slots, seconds: Math.round(end), aspect: doc.settings?.aspect || '9:16' };
}

export function cleanMeta(body = {}) {
  const name = String(body.name ?? '').trim().slice(0, 80);
  if (!name) throw badRequest('Give the template a name');
  let tag = String(body.tag ?? '').trim().replace(/\s+/g, '').slice(0, 40);
  if (tag && !tag.startsWith('#')) tag = `#${tag}`;
  const cover = typeof body.cover === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(body.cover) && body.cover.length <= MAX_COVER_CHARS ? body.cover : null;
  return { name, description: String(body.description ?? '').trim().slice(0, 300), tag, cover };
}

function checkDoc(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw badRequest('Invalid project');
  if (!Array.isArray(doc.clips) || !Array.isArray(doc.media) || !Array.isArray(doc.tracks)) throw badRequest('Invalid project');
  if (JSON.stringify(doc).length > MAX_DOC_CHARS) throw badRequest('This project is too large to save as a template');
  // the editor's own thumbnail and links don't belong in a template
  const { thumb, ...rest } = doc;
  return rest;
}

/** Every file the document needs: its media, plus uploaded fonts. */
const fileIds = (doc) => [...new Set([...doc.media.map((m) => m.id), ...(doc.fonts || []).map((f) => f.mediaId).filter(Boolean)])];

/**
 * Build a draft from the admin's project. Files already bundled with this template (`known`)
 * are reused; the rest are copied from the admin's synced Studio media, so the template keeps
 * working when that project is changed or deleted. `aliases`: { idInDoc: idInTemplate } for a
 * draft that was opened in the editor (its media got fresh ids there).
 */
export async function buildCopy(adminId, rawDoc, known = {}, aliases = {}) {
  const doc = checkDoc(rawDoc);
  const media = {};
  for (const mediaId of fileIds(doc)) {
    // already bundled: under this id, or under the id it had before the draft was opened in the editor
    const reuse = known[mediaId] || known[aliases[mediaId]];
    if (reuse) {
      media[mediaId] = reuse;
      continue;
    }
    const row = await prisma.studioMedia.findUnique({ where: { userId_mediaId: { userId: adminId, mediaId } } });
    if (!row) {
      const name = doc.media.find((m) => m.id === mediaId)?.name || mediaId;
      throw badRequest(`"${name}" isn't in your account yet. Sync the project, then save the template again.`);
    }
    const ext = /^\.[a-z0-9]{1,8}$/.test(path.extname(row.key).toLowerCase()) ? path.extname(row.key).toLowerCase() : '.bin';
    const key = userKey(adminId, 'uploads', `tpl_${crypto.randomUUID()}${ext}`);
    await copyObject(row.key, key);
    media[mediaId] = key;
  }
  return { doc, media };
}

/** Keys used by either copy of a template. */
export function keysOf(...copies) {
  return [...new Set(copies.filter(Boolean).flatMap((c) => Object.values(c.media || {})))];
}

/** Remove template files nothing points at any more (only ever our own tpl_* copies). */
export async function dropKeys(keys) {
  const mine = keys.filter((k) => TEMPLATE_KEY.test(k));
  if (!mine.length) return;
  const still = await prisma.reelTemplate.findMany({ where: { mediaKeys: { hasSome: mine } }, select: { mediaKeys: true } });
  const used = new Set(still.flatMap((t) => t.mediaKeys));
  await deleteKeys(mine.filter((k) => !used.has(k)));
}
