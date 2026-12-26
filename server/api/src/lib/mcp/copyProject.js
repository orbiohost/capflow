// A copy of a project for its owner. The media get new ids that point at the same stored files, so a
// copy takes no extra storage, and deleting one project leaves the other's files alone.
import { prisma } from '../../db.js';
import { copyNotes } from '../designNotes.js';
import { saveProject } from '../studioProjects.js';
import { uid } from '@framity/shared/studio/model';
import { remapMedia, unlinkCaptions } from '@framity/shared/studio/copy';

/** Saves `doc` (already changed as wanted) as a new project. Returns { version, missing: names of files that are not on the server }. */
export async function copyProject(user, doc, name) {
  const from = doc.id;
  const ids = [...new Set([...(doc.media || []).map((m) => m.id), ...(doc.fonts || []).map((f) => f?.mediaId).filter(Boolean)])];
  const rows = new Map((await prisma.studioMedia.findMany({ where: { userId: user.id, mediaId: { in: ids } }, select: { mediaId: true, key: true, size: true } })).map((r) => [r.mediaId, r]));
  const map = Object.fromEntries(ids.map((id) => [id, uid(id.startsWith('m_') ? 'm_' : 'font_')]));
  const missing = doc.media.filter((m) => !rows.has(m.id)).map((m) => m.name || m.id);

  unlinkCaptions(remapMedia(doc, map));
  delete doc.thumb; // a picture of the old shape
  Object.assign(doc, { id: uid('p_'), name, createdAt: Date.now(), updatedAt: Date.now() });
  const made = [];
  try {
    for (const id of ids) {
      const row = rows.get(id);
      if (row) made.push(await prisma.studioMedia.create({ data: { userId: user.id, projectId: doc.id, mediaId: map[id], key: row.key, size: row.size } }));
    }
    const { version } = await saveProject(user.id, doc.id, doc, { source: 'mcp' });
    await copyNotes(user.id, from, doc.id, map).catch((err) => console.warn('studio: notes not copied', err.message));
    return { version, missing };
  } catch (err) {
    for (const row of made) await prisma.studioMedia.delete({ where: { id: row.id } }).catch(() => {});
    throw err;
  }
}
