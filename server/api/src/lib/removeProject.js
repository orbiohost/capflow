import { prisma } from '../db.js';
import { deleteCheckpoints } from './checkpoints.js';
import { dropPreviews } from './mcp/previews.js';
import { deleteSharing } from './sharing.js';
import { deleteUnusedKeys, removeStudioFolder } from './storage.js';

/** Deletes a user's own Studio project with all that belongs to it. Files shared with Storage or another project stay while those use them. */
export async function deleteProject(userId, clientId) {
  const media = await prisma.studioMedia.findMany({ where: { userId, projectId: clientId }, select: { key: true } });
  await prisma.studioMedia.deleteMany({ where: { userId, projectId: clientId } });
  await prisma.studioProject.deleteMany({ where: { userId, clientId } });
  await deleteCheckpoints(userId, clientId);
  await deleteSharing(userId, clientId);
  dropPreviews(userId, clientId);
  const folderKeys = await removeStudioFolder(userId, clientId);
  await deleteUnusedKeys([...media.map((m) => m.key), ...folderKeys]);
}
