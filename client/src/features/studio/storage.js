/*
 * The open project's folder in Storage (dashboard → Storage), kept in step with its media:
 *   - files added to the folder in Storage are imported into the project
 *   - files deleted there are removed from the project (with their clips)
 * The other direction needs nothing here: media imported, renamed or deleted in the editor
 * reaches the folder through the normal cloud sync (the server updates it on every save).
 *
 * Taking a file from Storage never copies bytes in the account: the project's media points at
 * the same stored file, so sync doesn't upload it again.
 */
import { api } from '@/lib/api';
import { useStudio } from './store';
import { autoProxy } from './actions';
import { importFile, invalidateMedia } from './media';
import { forgetAsset } from './engine/assets';
import { forgetUploaded, rememberUploaded } from './sync';
import { uid } from './model';

const S = () => useStudio.getState();

/** Ensure the project's folder exists and read it: { folder: { id, projectId, removedMediaIds }, files }. */
function readFolder({ studioId, name, captionId }) {
  return api(`/api/storage/studio/${encodeURIComponent(studioId)}/sync`, {
    method: 'POST',
    body: { name, ...(captionId ? { captionId } : {}) },
  });
}

/** Point media `mediaId` of a project at a Storage file. Resolves with its key, or null when another device took it first. */
async function useFile(file, studioId, mediaId) {
  try {
    const { key } = await api(`/api/storage/files/${encodeURIComponent(file.id)}/use`, { method: 'POST', body: { studioId, mediaId } });
    rememberUploaded(mediaId, key);
    return key;
  } catch (e) {
    if (e.status === 409) return null;
    throw e;
  }
}

async function download(file) {
  const res = await fetch(`${file.url}?via=app`, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`Could not download ${file.name} (${res.status})`);
  const blob = await res.blob();
  return new File([blob], file.name, { type: file.mime || blob.type || '' });
}

/** Take Storage files into the open project's media library. Returns the new media entries. */
export async function importFromStorage(files, folder = '', { folderReady = false } = {}) {
  const doc = S().doc;
  if (!doc || !files.length) return [];
  const taskId = uid('task_');
  const added = [];
  S().addTask({ id: taskId, label: `Importing ${files.length} file${files.length > 1 ? 's' : ''} from Storage`, progress: 0 });
  try {
    // the project's folder has to exist before files can be listed in it
    if (!folderReady) await readFolder({ studioId: doc.id, name: doc.name, captionId: doc.captions?.capflowProjectId });
    let i = 0;
    for (const file of files) {
      try {
        const mediaId = uid('m_');
        if (await useFile(file, doc.id, mediaId)) {
          const entry = await importFile(await download(file), folder, { id: mediaId });
          if (S().doc?.id !== doc.id) break;
          S().commit((d) => d.media.push(entry));
          autoProxy(entry);
          added.push(entry);
        }
      } catch (e) {
        S().notify(e.message || `Could not import ${file.name}`, 'error');
      }
      S().updateTask(taskId, { progress: ++i / files.length });
    }
  } catch (e) {
    S().notify(e.status === 401 ? 'Sign in to use your Storage.' : e.message || 'Could not reach your Storage', 'error');
  } finally {
    S().removeTask(taskId);
  }
  return added;
}

/**
 * A caption project's video was just imported into a new Studio edit: link the media to the
 * video already in its folder, so the edit never uploads a second copy. Best effort.
 */
export async function linkCaptionVideo({ studioId, name, captionId, mediaId }) {
  try {
    const { files } = await readFolder({ studioId, name, captionId });
    const source = files.find((f) => f.source === 'caption' && !f.mediaId);
    if (source) await useFile(source, studioId, mediaId);
  } catch (e) {
    console.warn('[studio] could not link the caption video to Storage', e);
  }
}

const taking = new Set(); // storage file ids being imported right now
let running = null;

/** Bring the open project in line with its Storage folder. Quiet when offline or signed out. */
export function syncStorage() {
  running ||= (async () => {
    const doc = S().doc;
    if (!doc) return;
    const captionId = doc.captions?.capflowProjectId;
    let state;
    try {
      state = await readFolder({ studioId: doc.id, name: doc.name, captionId });
    } catch {
      return;
    }
    if (S().doc?.id !== doc.id) return;

    // deleted in Storage: drop the media and its clips
    const removed = new Set(state.folder.removedMediaIds || []);
    const gone = S().doc.media.filter((m) => removed.has(m.id));
    if (gone.length) {
      S().commit((d) => {
        d.media = d.media.filter((m) => !removed.has(m.id));
        d.clips = d.clips.filter((c) => !removed.has(c.mediaId));
      });
      for (const m of gone) {
        invalidateMedia(m.id);
        forgetAsset(m.id);
        forgetUploaded(m.id);
      }
      const names = gone.slice(0, 2).map((m) => `“${m.name}”`).join(', ') + (gone.length > 2 ? ` and ${gone.length - 2} more` : '');
      S().notify(`${names} ${gone.length === 1 ? 'was' : 'were'} deleted in Storage and removed from this project.`);
    }

    // an edit made before Storage existed: link its caption video to the folder's copy
    const captionMedia = doc.captions?.mediaId;
    const source = state.files.find((f) => f.source === 'caption' && !f.mediaId);
    if (source && captionMedia && captionId === state.folder.projectId && S().doc.media.some((m) => m.id === captionMedia)) {
      await useFile(source, doc.id, captionMedia).catch(() => {});
    }

    // added in Storage: import them
    const pending = state.files.filter((f) => !f.mediaId && f.source !== 'caption' && !taking.has(f.id));
    if (!pending.length) return;
    pending.forEach((f) => taking.add(f.id));
    try {
      const added = await importFromStorage(pending, '', { folderReady: true });
      if (added.length) S().notify(`Added ${added.length} file${added.length === 1 ? '' : 's'} from Storage to Media.`);
    } finally {
      pending.forEach((f) => taking.delete(f.id));
    }
  })().finally(() => {
    running = null;
  });
  return running;
}
