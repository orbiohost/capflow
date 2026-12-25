/*
 * Where a finished file goes. A place is plain data:
 *   { place: 'device' }
 *   { place: 'storage', id, name }   a folder of the user's; id null: the one of that name, made when needed
 *   { place: 'project', id, name }   a Studio project; id null: a new one of that name
 * Storage and projects get the file over the network; the rest of the converter never uploads.
 */
import { api } from '@/lib/api';
import { storageApi } from '@/features/storage/api';
import { createStudioProject, studioProjects } from '../api';

export const DEVICE = { place: 'device' };
export const DEFAULT_FOLDER = { place: 'storage', id: null, name: 'Converted files' };

/** The user's own folders, newest first (a project's folder is reached through the project). */
export const listFolders = () => storageApi.list().then((d) => ({ folders: d.folders.filter((f) => f.kind !== 'project'), storage: d.storage }));
export const listProjects = studioProjects;

/** Make sure a place exists: { folderId, place, href }. info: the first file, for the shape of a new project. */
export async function openPlace(place, info) {
  if (place.place === 'storage') {
    const { folders } = await listFolders();
    const known = folders.find((f) => f.id === place.id) || folders.find((f) => f.name.toLowerCase() === place.name.toLowerCase());
    const folder = known || (await storageApi.createFolder(place.name));
    return { folderId: folder.id, place: { place: 'storage', id: folder.id, name: folder.name }, href: `/storage?folder=${encodeURIComponent(folder.id)}` };
  }
  let project = place;
  if (!place.id) project = await createStudioProject(place.name, { portrait: info?.height > info?.width });
  else {
    // (asked for by its id, a deleted project would quietly get a folder nobody ever opens)
    const { db } = await import('@/features/studio/db');
    const here = (await db.listProjects().catch(() => [])).some((p) => p.id === place.id);
    if (!here && !(await api('/api/studio/projects')).projects.some((p) => p.id === place.id)) throw new Error('That project no longer exists. Choose another place.');
  }
  try {
    const folderId = await storageApi.projectFolder(project.id, project.name);
    return { folderId, place: { place: 'project', id: project.id, name: project.name }, href: `/studio/${encodeURIComponent(project.id)}` };
  } catch (e) {
    // the file never got there: don't leave an empty project behind
    if (!place.id) import('@/features/studio/db').then(({ db }) => db.deleteProject(project.id)).catch(() => {});
    throw e;
  }
}
