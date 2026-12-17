import { prisma } from '../db.js';
import { getPlan, listPlans, retentionHours } from './plans.js';
import { deleteKeys, isUploadKey, listOlderThan, toKey } from './s3.js';
import { deleteUnusedKeys, keysInUse } from './storage.js';

const HOUR = 60 * 60 * 1000;

// Source videos, their preview copies and extracted audio are kept for the owner's plan retention
// (Plan.retentionDays; 0 = until the user deletes them, unset = AUTO_DELETE_HOURS). Paid plans
// keep them, which is what their storage quota pays for. Thumbnails, captions and finished
// renders stay until the project is deleted.
export async function deleteExpiredUploads() {
  const plans = await listPlans();
  const hoursByPlan = new Map(plans.map((p) => [p.code, retentionHours(p)]));
  // users on an unknown plan code are treated like free
  const fallbackHours = retentionHours(await getPlan('free'));
  const limited = [...hoursByPlan.values(), fallbackHours].filter((h) => h !== null);
  if (!limited.length) return;

  // nothing younger than the shortest retention can be due
  const candidates = await prisma.project.findMany({
    where: { createdAt: { lt: new Date(Date.now() - Math.min(...limited) * HOUR) }, isExpired: false },
    select: { id: true, userId: true, createdAt: true, videoPath: true, previewPath: true, audioPath: true },
  });
  if (!candidates.length) return;

  const owners = await prisma.user.findMany({
    where: { id: { in: [...new Set(candidates.map((p) => p.userId))] } },
    select: { id: true, plan: true },
  });
  const planOf = new Map(owners.map((u) => [u.id, u.plan]));
  const expired = candidates.filter((p) => {
    const code = planOf.get(p.userId);
    const hours = hoursByPlan.has(code) ? hoursByPlan.get(code) : fallbackHours;
    return hours !== null && p.createdAt.getTime() < Date.now() - hours * HOUR;
  });
  if (!expired.length) return;

  const ids = expired.map((p) => p.id);
  await prisma.project.updateMany({ where: { id: { in: ids } }, data: { isExpired: true } });
  // the video leaves the project's Storage folder too, unless a Studio edit still uses it
  const folders = await prisma.folder.findMany({ where: { projectId: { in: ids } }, select: { id: true } });
  await prisma.storageFile.deleteMany({ where: { folderId: { in: folders.map((f) => f.id) }, source: 'caption', mediaId: null } });
  // a video a Studio edit or Storage file still uses is kept (it counts towards their storage)
  const removed = await deleteUnusedKeys(expired.flatMap((p) => [toKey(p.videoPath), toKey(p.previewPath), toKey(p.audioPath)]));
  console.log(`cleanup: expired ${expired.length} projects, removed ${removed} files from S3`);
}

// Files the browser sent to S3 but never finished (tab closed, network died) have no database row.
// An upload token lives 7 days, and S3 dates a multipart file from when its upload *started*, so a
// big upload that took days and was just finished looks old already. Only files older than 8 days
// without a row are abandoned.
const ABANDONED_AFTER_MS = 8 * 24 * HOUR;

export async function deleteAbandonedUploads() {
  const before = new Date(Date.now() - ABANDONED_AFTER_MS);
  // old flat layout (uploads/...) and per-user folders (users/<id>/uploads/...); outputs are never "abandoned"
  const keys = [...(await listOlderThan('uploads/', before)), ...(await listOlderThan('users/', before)).filter(isUploadKey)];
  const abandoned = [];
  // a few hundred at a time: each batch is one look-up per kind of row
  for (let i = 0; i < keys.length; i += 200) {
    const batch = keys.slice(i, i + 200);
    const used = await keysInUse(batch);
    // an expired project's video is already gone; its key may still be listed for a moment
    const projects = await prisma.project.findMany({ where: { videoPath: { in: batch } }, select: { videoPath: true } });
    for (const p of projects) used.add(p.videoPath);
    abandoned.push(...batch.filter((k) => !used.has(k)));
  }
  if (abandoned.length) {
    await deleteKeys(abandoned);
    console.log(`cleanup: removed ${abandoned.length} abandoned uploads from S3`);
  }
}

export function scheduleCleanup() {
  const run = () =>
    deleteExpiredUploads()
      .then(deleteAbandonedUploads)
      .catch((err) => console.error('cleanup failed:', err));
  setTimeout(run, 30_000).unref();
  setInterval(run, 60 * 60 * 1000).unref();
}
