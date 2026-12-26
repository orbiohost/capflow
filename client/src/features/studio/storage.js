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
import { addMedia, autoProxy } from './actions';
import { importFile, invalidateMedia } from './media';
import { forgetAsset } from './engine/assets';
import { forgetUploaded, rememberUploaded } from './sync';
import { uid } from './model';

const S = () => useStudio.getState();

/** Ensure the project's folder exists and read it: { folder: { id, projectId, removedMediaIds }, files }. */
function readFolder({ studioId, name, captionId, media }) {
  return api(`/api/storage/studio/${encodeURIComponent(studioId)}/sync`, {
    method: 'POST',
    body: { name, ...(captionId ? { captionId } : {}), ...(media ? { media } : {}) },
  });
}

/** Point media `mediaId` of a project at a Storage file. Resolves with its key, or null when another device took it first. */
async function claimFile(file, studioId, mediaId) {
  try {
    const { key } = await api(`/api/storage/files/${encodeURIComponent(file.id)}/use`, { method: 'POST', body: { studioId, mediaId } });
    rememberUploaded(mediaId, key);
    return key;
  } catch (e) {
    if (e.status === 409) return null;
    throw e;
  }
}

/** It never arrived: let this device, or another one, take it again. (Can't say so now: the note stays, and this device goes on with it.) */
const releaseFile = (file, studioId, mediaId) =>
  api(`/api/storage/files/${encodeURIComponent(file.id)}/release`, { method: 'POST', body: { studioId, mediaId } })
    .then(() => {
      forgetUploaded(mediaId);
      noteClaim(file.id, null);
    })
    .catch(() => {});

// What this device is fetching right now, kept outside the page: closed halfway, it goes on with the
// file on the next visit instead of waiting until the server gives it free.
const CLAIMS = 'studio.storageClaims';
const readClaims = () => {
  try {
    return JSON.parse(localStorage.getItem(CLAIMS) || '{}');
  } catch {
    return {};
  }
};
function noteClaim(fileId, claim) {
  const all = readClaims();
  if (claim) all[fileId] = claim;
  else delete all[fileId];
  try {
    localStorage.setItem(CLAIMS, JSON.stringify(all));
  } catch {}
}

/** Fetch a Storage file, reporting bytes as they arrive: onBytes(received, total). */
async function download(file, onBytes, signal) {
  const res = await fetch(`${file.url}?via=app`, { credentials: 'same-origin', signal });
  if (!res.ok) throw new Error(`Could not download ${file.name} (${res.status})`);
  const total = Number(res.headers.get('content-length')) || file.size || 0;
  let blob;
  if (res.body && onBytes) {
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.byteLength;
      onBytes(got, total);
    }
    blob = new Blob(chunks, { type: res.headers.get('content-type') || '' });
  } else blob = await res.blob();
  return new File([blob], file.name, { type: file.mime || blob.type || '' });
}

/**
 * Take Storage files (this project's folder, the user's folders, other projects' media) into the
 * open project's media library. Shows a task with byte progress per file and overall, which the
 * status bar and the Media panel display; it can be cancelled. Returns the new media entries.
 */
export async function importFromStorage(files, folder = '', { folderReady = false, onFail } = {}) {
  const doc = S().doc;
  if (!doc || !files.length) return [];
  const taskId = uid('task_');
  const added = [];
  const abort = new AbortController();
  // downloading is 95% of a file's share, decoding it the last 5%
  const items = files.map((f) => ({ id: f.id, name: f.name, size: f.size || 0, got: 0, state: 'waiting' }));
  const share = (x) => x.size || 1;
  const fileProgress = (x) => (x.state === 'done' || x.state === 'failed' ? 1 : x.state === 'processing' ? 0.95 : x.size ? Math.min(0.95, (x.got / x.size) * 0.95) : 0);
  const label = (i) => (files.length > 1 ? `Importing ${i + 1} of ${files.length} from Storage` : `Importing ${files[0].name}`);
  let last = 0;
  const report = (i, force) => {
    const now = performance.now();
    if (!force && now - last < 120) return; // at most ~8 updates a second
    last = now;
    const total = items.reduce((n, x) => n + share(x), 0);
    S().updateTask(taskId, {
      label: label(i),
      progress: Math.min(1, items.reduce((n, x) => n + share(x) * fileProgress(x), 0) / total),
      items: items.map((x) => ({ id: x.id, name: x.name, state: x.state, progress: fileProgress(x) })),
    });
  };
  S().addTask({ id: taskId, kind: 'import', label: label(0), progress: 0, items: [], cancel: () => abort.abort() });
  report(0, true);
  try {
    // the project's folder has to exist before files can be listed in it
    if (!folderReady) await readFolder({ studioId: doc.id, name: doc.name, captionId: doc.captions?.capflowProjectId });
    for (let i = 0; i < files.length && !abort.signal.aborted; i++) {
      const file = files[i], item = items[i];
      item.state = 'downloading';
      report(i, true);
      const mediaId = file.claimed || uid('m_');
      let claimed = false;
      try {
        if (await claimFile(file, doc.id, mediaId)) {
          claimed = true;
          noteClaim(file.id, { mediaId, studioId: doc.id });
          const blob = await download(file, (got, total) => {
            if (total && !item.size) item.size = total;
            item.got = got;
            report(i);
          }, abort.signal);
          item.state = 'processing';
          report(i, true);
          const entry = await importFile(blob, folder, { id: mediaId });
          if (S().doc?.id !== doc.id) {
            // another project is open by now: this one gets it when it is opened again
            claimed = false;
            await releaseFile(file, doc.id, mediaId);
            break;
          }
          S().commit((d) => d.media.push(entry));
          noteClaim(file.id, null);
          claimed = false;
          autoProxy(entry);
          added.push(entry);
        } else if (!onFail) S().notify(`${file.name} is already taken by this project. Try again in a moment.`, 'error');
        item.state = 'done';
      } catch (e) {
        item.state = 'failed';
        if (claimed) await releaseFile(file, doc.id, mediaId);
        if (abort.signal.aborted) {
          onFail?.(file, null);
          break;
        }
        if (onFail) onFail(file, e);
        else S().notify(e.message || `Could not import ${file.name}`, 'error');
      }
      report(i, true);
    }
    if (abort.signal.aborted) S().notify(added.length ? `Import stopped: ${added.length} of ${files.length} imported` : 'Import cancelled');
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
    if (source) await claimFile(source, studioId, mediaId);
  } catch (e) {
    console.warn('[studio] could not link the caption video to Storage', e);
  }
}

const taking = new Set(); // storage file ids being imported right now
const missed = new Map(); // storage file id -> { tries, next, name, error }: could not be fetched here
const MAX_TRIES = 3;

/** Every couple of seconds while a video is on its way, now and then otherwise. */
export const storagePause = () => {
  const { downloads } = S();
  if (downloads.some((d) => d.status !== 'failed' && d.status !== 'missed')) return 2000;
  return [...missed.values()].some((m) => m.tries < MAX_TRIES) ? 6000 : 30_000;
};

/** "Try again" on a card: a file that could not be fetched, or a download that failed. */
export async function retryDownload(d) {
  if (d.status === 'missed') {
    missed.delete(d.fileId);
    return syncStorage();
  }
  try {
    const { importsApi } = await import('@/features/tools/api');
    const job = await importsApi.retry(d.id);
    // it was checked before: straight on with the same choices
    if (job.status === 'ready' && job.quality) await importsApi.start(d.id, { quality: job.quality, destination: 'project', studioId: job.studioId, projectName: job.projectName, onTimeline: job.onTimeline, clip: job.clipEnd != null ? { start: job.clipStart, end: job.clipEnd } : null });
  } catch (e) {
    S().notify(e.message, 'error');
  }
  return syncStorage();
}

/** Take a failed one off the project's list. */
export async function dismissDownload(d) {
  useStudio.setState((s) => ({ downloads: s.downloads.filter((x) => x.id !== d.id) }));
  if (d.status === 'missed') missed.set(d.fileId, { ...missed.get(d.fileId), quiet: true });
  else await api(`/api/imports/${encodeURIComponent(d.id)}`, { method: 'DELETE' }).catch(() => {});
}

function showDownloads(list) {
  const lost = [...missed].filter(([, m]) => m.tries >= MAX_TRIES && !m.quiet && m.studioId === S().doc?.id)
    .map(([fileId, m]) => ({ id: `file:${fileId}`, fileId, title: m.name, thumbnail: null, status: 'missed', progress: 0, error: m.error }));
  const next = [...list, ...lost];
  if (next.length || S().downloads.length) useStudio.setState({ downloads: next });
}
let running = null;
let again = false; // asked for while a look was running: look once more after it

/**
 * Bring the open project in line with its Storage folder. Quiet when offline or signed out.
 * A call during a running look (a download just finished) is not lost: one more look follows.
 */
export function syncStorage() {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    const doc = S().doc;
    if (!doc) return;
    const captionId = doc.captions?.capflowProjectId;
    let state;
    try {
      state = await readFolder({ studioId: doc.id, name: doc.name, captionId, media: doc.media.map((m) => m.id) });
    } catch {
      return;
    }
    if (S().doc?.id !== doc.id) return;
    showDownloads(state.downloads || []);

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
      await claimFile(source, doc.id, captionMedia).catch(() => {});
    }

    // added in Storage: import them
    const mine = readClaims(), held = new Set(S().doc.media.map((m) => m.id)), now = Date.now();
    const pending = state.files
      .map((f) => (f.mediaId && !f.inProject && !held.has(f.mediaId) && !removed.has(f.mediaId) && mine[f.id]?.mediaId === f.mediaId ? { ...f, mediaId: null, claimed: f.mediaId } : f))
      .filter((f) => !f.mediaId && f.source !== 'caption' && !taking.has(f.id) && !(missed.has(f.id) && (missed.get(f.id).tries >= MAX_TRIES || now < missed.get(f.id).next)));
    if (!pending.length) return;
    pending.forEach((f) => taking.add(f.id));
    try {
      const failed = (file, e) => {
        const was = missed.get(file.id);
        const tries = e ? (was?.tries || 0) + 1 : MAX_TRIES; // stopped by hand: not again by itself
        missed.set(file.id, { studioId: doc.id, name: file.name, tries, next: Date.now() + 5000 * tries, error: e ? 'The video is ready, but it could not be brought into this project.' : 'Stopped.' });
        if (tries >= MAX_TRIES) showDownloads(state.downloads || []);
      };
      const place = new Set(state.timeline || []);
      const added = [];
      for (const file of pending) {
        const [entry] = await importFromStorage([file], '', { folderReady: true, onFail: failed });
        if (!entry || S().doc?.id !== doc.id) continue;
        missed.delete(file.id);
        added.push(entry);
        // asked for in the downloader: onto the timeline, after what is there
        if (place.has(file.id)) addMedia(entry, { start: S().doc.clips.reduce((end, c) => Math.max(end, c.start + c.duration), 0) });
      }
      if (added.length) S().notify(`Added ${added.length} file${added.length === 1 ? '' : 's'} from Storage to Media.`);
    } finally {
      pending.forEach((f) => taking.delete(f.id));
    }
  })().finally(() => {
    running = null;
    if (again) {
      again = false;
      syncStorage();
    }
  });
  return running;
}
