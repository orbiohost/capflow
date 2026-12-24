/*
 * Cloud sync for Studio projects. IndexedDB stays the working copy (fast, works offline); the
 * server keeps a shared copy per account so projects open on every device the user signs in on.
 *
 *   push   upload the media files the server doesn't have yet, then the project document. A file
 *          the plan's storage can't take waits (remembered per project) and the document is
 *          saved anyway, so timeline edits still reach other devices; the file goes up after an
 *          upgrade.
 *   pull   take the server's document when it is newer and this device hasn't changed its copy
 *
 * Per project this device remembers (localStorage) the server version it last synced and the
 * local updatedAt at that moment. That tells "changed here", "changed elsewhere" and "both" apart:
 * both changed is a conflict, which is never resolved silently.
 *
 * Media files download only when a project is opened (prepareProject), not on every list sync,
 * so a phone isn't filled with every video of every project.
 */
import { mergeDocs } from '@framity/shared/studio/merge';
import { api, isStorageFull } from '@/lib/api';
import { finishUpload, sendResumable } from '@/features/dashboard/api';
import { askForStorage } from '@/features/billing/UpgradeDialog';
import { db } from './db';
import { useStudio } from './store';
import { askChoice } from './components/ui';
import { CLIENT } from './together/store';

export const SYNC_INTERVAL_MS = 15 * 60 * 1000;

const stateKey = (id) => `capflow:studio:sync:${id}`;
const mediaKey = (mediaId) => `capflow:studio:synced-media:${mediaId}`;

function readState(id) {
  try {
    return JSON.parse(localStorage.getItem(stateKey(id)) || 'null');
  } catch {
    return null;
  }
}
function writeState(id, value) {
  try {
    if (value) localStorage.setItem(stateKey(id), JSON.stringify(value));
    else localStorage.removeItem(stateKey(id));
  } catch {}
}

// Projects of other people, shared with this account: { role: 'comment' | 'edit', owner: their name }.
// Their files belong to the owner's account, so which of them it has is asked per project, not
// remembered with this account's own files.
const sharedKey = (id) => `capflow:studio:shared:${id}`;
const ownerHas = new Map(); // project id -> the media ids its owner's account has
export function sharedInfo(id) {
  try {
    return JSON.parse(localStorage.getItem(sharedKey(id)) || 'null');
  } catch {
    return null;
  }
}
function writeShared(id, info) {
  try {
    if (info) localStorage.setItem(sharedKey(id), JSON.stringify(info));
    else localStorage.removeItem(sharedKey(id));
  } catch {}
}
/** The owner changed what this account may do in the open project. */
export function setSharedRole(id, role) {
  const info = sharedInfo(id);
  if (info && info.role !== role) writeShared(id, { ...info, role });
}
/** May this account change the project? (A commenter's copy only ever follows.) */
const mayEdit = (id) => sharedInfo(id)?.role !== 'comment';
/** Note whose files these are: `media` { mediaId: key } from the server. */
function learnMedia(id, media) {
  if (sharedInfo(id)) ownerHas.set(id, new Set([...(ownerHas.get(id) || []), ...Object.keys(media || {})]));
  else for (const [mediaId, key] of Object.entries(media || {})) rememberUploaded(mediaId, key);
}
const isUp = (id, mediaId) => (sharedInfo(id) ? !!ownerHas.get(id)?.has(mediaId) : !!uploadedKey(mediaId));

const uploadedKey = (mediaId) => {
  try {
    return localStorage.getItem(mediaKey(mediaId));
  } catch {
    return null;
  }
};
/** This media's file is in the account at `key` (uploaded, or taken from Storage). */
export const rememberUploaded = (mediaId, key) => {
  try {
    localStorage.setItem(mediaKey(mediaId), key);
  } catch {}
};
/** The account no longer has this media's file (deleted in Storage): upload it again if it comes back. */
export const forgetUploaded = (mediaId) => {
  try {
    localStorage.removeItem(mediaKey(mediaId));
  } catch {}
};

// Media a project's last push could not upload because the plan's storage was full:
// { [projectId]: { files: [{ mediaId, name, size }], details } }. Uploaded at the next sync that has room.
const waitingKey = (id) => `capflow:studio:waiting:${id}`;
function readWaiting(id) {
  try {
    return JSON.parse(localStorage.getItem(waitingKey(id)) || 'null');
  } catch {
    return null;
  }
}
function writeWaiting(id, value) {
  try {
    if (value?.files?.length) localStorage.setItem(waitingKey(id), JSON.stringify(value));
    else localStorage.removeItem(waitingKey(id));
  } catch {}
}
/** Files of this project still waiting for storage room, or [] */
export const waitingFiles = (id) => readWaiting(id)?.files || [];

/** Some media could not be uploaded because storage is full. err.details as for STORAGE_FULL. */
export class StorageFullError extends Error {
  constructor(waiting, details) {
    const names = waiting.map((f) => f.name);
    super(
      `Storage full: ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` and ${names.length - 2} more` : ''} ${names.length === 1 ? 'waits' : 'wait'} for room. Your timeline is synced.`,
    );
    this.name = 'StorageFullError';
    this.code = 'STORAGE_FULL';
    this.waiting = waiting;
    this.details = details;
  }
}

export class ConflictError extends Error {
  constructor(remote) {
    super('This project was changed on another device since you last synced.');
    this.name = 'ConflictError';
    this.remote = remote;
  }
}

export const isSignedOut = (e) => e?.status === 401;

/** True when this device changed the project since it last synced it. */
export function changedSinceSync(doc) {
  if (!mayEdit(doc.id)) return false;
  const st = readState(doc.id);
  return !st || (doc.updatedAt || 0) > (st.localAt || 0);
}

// The open project's document as it was at the server version last synced: what both sides' changes
// are compared with when an assistant and the user edit at the same time
let synced = null; // { id, doc }

export const syncedVersion = (id) => readState(id)?.version || 0;

/** Does the open project have edits the account doesn't have yet? */
export function hasUnsynced() {
  const s = useStudio.getState();
  return !!s.doc && (s.dirty || !!s.saving || changedSinceSync({ id: s.doc.id, updatedAt: s.savedAt }));
}

/** Changed here, or files still waiting for storage room: the next sync has work to do. */
const needsPush = (doc) => changedSinceSync(doc) || waitingFiles(doc.id).length > 0;

export const lastSyncedAt = (id) => readState(id)?.syncedAt || null;

// projects the last sync found changed on two devices (until a sync of them succeeds)
const conflictIds = new Set();

/**
 * Where a project stands with the account, for the projects grid:
 *   'synced'    the account has this device's latest version
 *   'pending'   changed here since the last sync
 *   'local'     never synced: only on this device
 *   'conflict'  changed here and on another device
 *   'storageFull' the timeline is synced but some files wait for storage room
 */
export function projectSyncState(p) {
  if (conflictIds.has(p.id)) return 'conflict';
  if (waitingFiles(p.id).length) return 'storageFull';
  const st = readState(p.id);
  if (!st) return 'local';
  return (p.updatedAt || 0) > (st.localAt || 0) ? 'pending' : 'synced';
}

const setStatus = (changes) => useStudio.setState((s) => ({ sync: { ...s.sync, ...changes } }));

/** Every file a project needs: its media, plus uploaded fonts. */
function filesOf(doc) {
  const files = new Map();
  for (const m of doc.media || []) files.set(m.id, { name: m.name || m.id, mime: m.mime, size: m.size || 0, content: m.content, kind: m.type });
  for (const f of doc.fonts || []) if (f.mediaId) files.set(f.mediaId, { name: `${f.family || 'font'}.ttf`, mime: 'font/ttf', size: 0, kind: 'font' });
  return files;
}

// ---- push ----------------------------------------------------------------------------------

// Several files go up at once, and big ones in parts sent in parallel: one HTTP stream per file,
// one file at a time, used only a small slice of a fast connection.
const FILE_CONCURRENCY = 3;
const PART_CONCURRENCY = 4;

// A big file that stops halfway carries on from the parts already sent at the next sync (see
// sendResumable), even after a reload, for as long as its upload token lives (7 days).
async function uploadOne(doc, mediaId, info, file, onBytes) {
  const resumeKey = `studio:${mediaId}`;
  const sent = await sendResumable({
    resumeKey,
    file,
    base: '/api/studio/media',
    concurrency: PART_CONCURRENCY,
    onProgress: ({ fraction }) => onBytes(fraction * file.size),
    start: (parts) =>
      api('/api/studio/media/start', { method: 'POST', body: { projectId: doc.id, mediaId, name: info.name, size: file.size, parts } }),
  });
  if (sent.exists) return sent.key;
  const { key } = await finishUpload(resumeKey, () => api('/api/studio/media/finish', { method: 'POST', body: { token: sent.token } }));
  return key;
}

/** { used, limit, remaining } bytes of the plan's storage, or null when it can't be read. */
const storageRoom = () =>
  api('/api/storage/room')
    .then((d) => d.storage)
    .catch(() => null);

/**
 * Upload the media the server doesn't have. Files the plan's storage can't take are not sent:
 * the whole batch is checked first (each file alone would pass), smallest first, and a file the
 * server still refuses for storage waits too. Returns { waiting: [{ mediaId, name, size }], details }.
 * Any other failure throws.
 */
async function uploadMedia(doc, onProgress) {
  const pending = [...filesOf(doc)].filter(([mediaId]) => !isUp(doc.id, mediaId));
  const result = { waiting: [], details: null };
  if (!pending.length) return result;
  // read sizes up front so progress follows bytes, not file count
  let jobs = [];
  for (const [mediaId, info] of pending) {
    const blob = await db.getBlob(mediaId);
    if (!blob) continue; // not on this device (yet): another device may still have it
    const file = blob instanceof Blob ? blob : new Blob([blob], { type: info.mime || 'application/octet-stream' });
    jobs.push({ mediaId, info, file });
  }
  if (!jobs.length) return result;

  const wait = (job, details) => {
    result.waiting.push({ mediaId: job.mediaId, name: job.info.name, size: job.file.size });
    result.details = details || result.details;
  };
  // (a shared project's files go to its owner's storage: only the server knows what is left there)
  const room = sharedInfo(doc.id) ? null : await storageRoom();
  if (room && jobs.reduce((n, j) => n + j.file.size, 0) > room.remaining) {
    // not everything fits: send what does, smallest first, and keep the rest waiting
    let left = room.remaining;
    const fits = [];
    for (const job of [...jobs].sort((x, y) => x.file.size - y.file.size)) {
      if (job.file.size <= left) {
        left -= job.file.size;
        fits.push(job);
      } else wait(job, null);
    }
    const needed = result.waiting.reduce((n, f) => n + f.size, 0);
    result.details = { neededBytes: needed, usedBytes: room.used, limitBytes: room.limit };
    jobs = jobs.filter((j) => fits.includes(j));
  }
  if (!jobs.length) return result;

  const total = jobs.reduce((n, j) => n + j.file.size, 0) || 1;
  const sent = new Array(jobs.length).fill(0);
  const active = new Set();
  const report = () => {
    const bytes = sent.reduce((n, x) => n + x, 0);
    const names = [...active].map((i) => jobs[i].info.name).join(', ');
    onProgress?.(`Uploading ${names || 'files'} · ${mb(bytes)} of ${mb(total)}`, Math.min(1, bytes / total));
  };

  let next = 0;
  let failed = null;
  const worker = async () => {
    while (!failed && next < jobs.length) {
      const i = next++;
      const job = jobs[i];
      active.add(i);
      report();
      try {
        const key = await uploadOne(doc, job.mediaId, job.info, job.file, (bytes) => {
          sent[i] = bytes;
          report();
        });
        learnMedia(doc.id, { [job.mediaId]: key });
        sent[i] = job.file.size;
      } catch (e) {
        // no room for this one: it waits, the others carry on
        if (isStorageFull(e)) wait(job, e.details);
        else failed ||= e;
        sent[i] = job.file.size;
      } finally {
        active.delete(i);
        report();
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(FILE_CONCURRENCY, jobs.length) }, worker));
  if (failed) throw failed;
  return result;
}

/**
 * Upload one project: the media that fits, then always the document, so timeline edits reach
 * other devices even when a video has to wait for storage. Throws ConflictError unless `force`,
 * and StorageFullError (after the document is saved) when some files are still waiting.
 */
export async function pushProject(id, { force = false, onProgress } = {}) {
  const doc = await db.getProject(id);
  if (!doc || !mayEdit(id)) return null;
  const { waiting, details } = await uploadMedia(doc, onProgress);
  onProgress?.('Saving to your account', 1);
  const st = readState(id);
  let res;
  try {
    res = await api(`/api/studio/projects/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: { doc, baseVersion: st?.version ?? null, force, client: CLIENT },
    });
  } catch (e) {
    if (e.status === 409) throw new ConflictError(e);
    throw e;
  }
  writeState(id, { version: res.version, localAt: doc.updatedAt || 0, syncedAt: Date.now() });
  if (useStudio.getState().doc?.id === id) synced = { id, doc };
  conflictIds.delete(id);
  writeWaiting(id, waiting.length ? { files: waiting, details } : null);
  if (waiting.length) throw new StorageFullError(waiting, details);
  return res;
}

/**
 * pushProject, and when files wait for storage: a click opens the upgrade window (with a plan
 * that fits picked) and, once paid, pushes again so the waiting files go up by themselves. The
 * automatic sync never interrupts: the Sync button shows "Storage full" instead.
 */
async function pushWithRoom(id, { auto, ...opts }) {
  for (;;) {
    try {
      return await pushProject(id, opts);
    } catch (e) {
      if (!(e instanceof StorageFullError)) throw e;
      setStatus({ state: 'storageFull', at: Date.now(), message: e.message, progress: null });
      if (auto || sharedInfo(id) || !(await askForStorage(e))) throw e;
      setStatus({ state: 'syncing', message: 'Uploading the files that were waiting…', progress: null });
    }
  }
}

// The tab is closing: a normal request dies with the page, a keepalive one doesn't. Keepalive
// bodies are capped at 64KB and can't carry media uploads, so this only works for a project that
// was synced before and whose files are all on the server already. Returns null when it can't.
const KEEPALIVE_MAX = 63 * 1024;
export function pushOnUnload(doc) {
  const st = readState(doc.id);
  if (!st || !mayEdit(doc.id) || [...filesOf(doc).keys()].some((mediaId) => !isUp(doc.id, mediaId))) return null;
  const { thumb, ...rest } = doc;
  const body = JSON.stringify({ doc: rest, baseVersion: st.version ?? null, force: false, client: CLIENT });
  if (body.length > KEEPALIVE_MAX) return null;
  return fetch(`/api/studio/projects/${encodeURIComponent(doc.id)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: true,
  }).then(async (res) => {
    // only reached if the page stayed open (the user cancelled leaving)
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error(data.error || `Request failed (${res.status})`);
      e.status = res.status;
      throw res.status === 409 ? new ConflictError(e) : e;
    }
    writeState(doc.id, { version: data.version, localAt: doc.updatedAt || 0, syncedAt: Date.now() });
    return data;
  });
}

/**
 * The server copy is exactly this device's copy (same updatedAt): a save that went out as the
 * tab closed, whose answer never came back. Take its version so it doesn't look like a conflict.
 */
function adoptOwnPush(local, remoteProject) {
  if (!local || !remoteProject || local.updatedAt !== remoteProject.updatedAt) return false;
  writeState(local.id, { version: remoteProject.version, localAt: local.updatedAt || 0, syncedAt: Date.now() });
  return true;
}

/** Quietly push a project if it changed since its last sync (after leaving the editor). */
export async function pushIfChanged(id) {
  // two pushes from the same base would make the second one look like a conflict
  if (current) await current.catch(() => {});
  const doc = await db.getProject(id);
  if (!doc || !needsPush(doc)) return;
  try {
    await pushProject(id);
  } catch (e) {
    if (!isSignedOut(e) && !(e instanceof StorageFullError)) console.warn('[studio] sync after leaving the editor failed', e);
  }
}

// ---- pull ----------------------------------------------------------------------------------

async function fetchRemote(id) {
  try {
    return await api(`/api/studio/projects/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

async function storeRemote({ project, doc, media, shared }) {
  writeShared(doc.id, shared);
  const saved = { ...doc, thumb: project.thumb || doc.thumb, updatedAt: project.updatedAt || doc.updatedAt || Date.now() };
  await db.saveProject(saved);
  learnMedia(doc.id, media);
  writeState(doc.id, { version: project.version, localAt: saved.updatedAt, syncedAt: Date.now() });
  return saved;
}

const KIND_WORD = { video: 'video', audio: 'audio clip', image: 'image', gif: 'GIF', lottie: 'animation', font: 'font' };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const mb = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)} MB`);

/**
 * What a project needs from the account: files already here are skipped (checked by key, the
 * bytes aren't read), files stored here under another id (the same video imported again on
 * another device) are linked instead of downloaded. Only the rest is fetched.
 */
async function planMedia(doc, media) {
  const plan = { have: 0, linked: 0, download: [], unavailable: [] };
  for (const [mediaId, info] of filesOf(doc)) {
    if (await db.hasBlob(mediaId)) plan.have += 1;
    else if (info.content && (await db.linkContent(mediaId, info.content))) plan.linked += 1;
    else if (media[mediaId]) plan.download.push({ mediaId, info, key: media[mediaId] });
    else plan.unavailable.push(info.name); // not uploaded yet by the device that added it
  }
  return plan;
}

// A dropped connection resumes from the bytes already here (a Range request), so a big file
// isn't fetched from zero again on every hiccup.
const DOWNLOAD_ATTEMPTS = 5;

async function downloadOne({ mediaId, info, key }, onBytes) {
  const sink = blobSink();
  let total = info.size || 0;
  let lastError;
  for (let attempt = 0; attempt < DOWNLOAD_ATTEMPTS; attempt++) {
    try {
      const from = sink.size;
      const res = await fetch(`/api/media/${key}?via=app`, {
        credentials: 'same-origin',
        headers: from ? { Range: `bytes=${from}-` } : undefined,
      });
      if (!res.ok) {
        const e = new Error(`Could not download ${info.name} (${res.status})`);
        e.status = res.status;
        throw e;
      }
      if (from && res.status !== 206) sink.reset(); // the server sent the whole file again
      const length = Number(res.headers.get('content-length')) || 0;
      if (length && !total) total = sink.size + length;
      await readInto(res, sink, (got) => onBytes(total ? Math.min(1, got / total) : 0, got));
      if (total && sink.size < total) throw new Error(`Download of ${info.name} stopped early`);
      const blob = sink.blob(info.mime || res.headers.get('content-type') || '');
      await db.putBlob(mediaId, blob);
      return;
    } catch (e) {
      lastError = e;
      if (e.status >= 400 && e.status < 500 && e.status !== 416 && e.status !== 429) break; // won't get better
      if (e.status === 416) sink.reset();
      await new Promise((r) => setTimeout(r, Math.min(10_000, 1000 * 2 ** attempt)));
    }
  }
  throw lastError;
}

/**
 * Collects a download without holding it all as JS arrays: every 32 MB the chunks are folded
 * into a Blob, which the browser may keep on disk, so multi-GB files don't exhaust memory.
 */
function blobSink() {
  const FOLD_AT = 32 * 1024 * 1024;
  let blobs = [], chunks = [], pending = 0, size = 0;
  const fold = () => {
    if (chunks.length) blobs.push(new Blob(chunks));
    chunks = [];
    pending = 0;
  };
  return {
    get size() {
      return size;
    },
    push(chunk) {
      chunks.push(chunk);
      pending += chunk.byteLength;
      size += chunk.byteLength;
      if (pending >= FOLD_AT) fold();
    },
    reset() {
      blobs = [];
      chunks = [];
      pending = size = 0;
    },
    blob(type) {
      fold();
      return new Blob(blobs, { type });
    },
  };
}

/**
 * Download the media files a project needs that aren't on this device, two at a time.
 * Progress is weighted by size and says which files are coming. A file that fails doesn't stop
 * the others; the names of the ones missing afterwards are returned.
 */
async function downloadMissingMedia(doc, media, onProgress) {
  const plan = await planMedia(doc, media);
  const onDevice = plan.have + plan.linked;
  const total = plan.download.length;
  const result = { downloaded: 0, onDevice, failed: [], unavailable: plan.unavailable };
  if (!total) {
    onProgress?.('Ready', 1);
    return result;
  }
  // big downloads: ask the browser to keep them, so they never have to come down twice
  await db.persist();

  const kinds = new Set(plan.download.map((d) => d.info.kind));
  const word = kinds.size === 1 ? KIND_WORD[[...kinds][0]] || 'file' : 'file';
  const isNew = onDevice > 0;
  const title = `Downloading ${plural(total, `${isNew ? 'new ' : ''}${word}`)}`;
  const note = isNew
    ? `${plural(onDevice, 'file')} already on this device ${onDevice === 1 ? 'is' : 'are'} reused. Only what was added on another device downloads.`
    : 'The first time a project opens here, its files are saved on this device, so reopening is instant.';

  const sizes = plan.download.map((d) => d.info.size || 0);
  const known = sizes.reduce((n, x) => n + x, 0);
  const got = new Array(total).fill(0);
  const active = new Set();
  let finished = 0;
  const report = () => {
    const bytes = got.reduce((n, x) => n + x, 0);
    const fraction = known ? Math.min(1, bytes / known) : (finished + 0.5 * active.size) / total;
    const names = [...active].map((i) => plan.download[i].info.name);
    const index = Math.min(total, finished + 1);
    onProgress?.(`${title} · ${index} of ${total}`, fraction, {
      detail: `${names.join(', ') || '…'}${known ? ` · ${mb(bytes)} of ${mb(known)}` : ''}`,
      note,
    });
  };

  let next = 0;
  const worker = async () => {
    while (next < total) {
      const i = next++;
      active.add(i);
      report();
      try {
        await downloadOne(plan.download[i], (f, loaded) => {
          got[i] = sizes[i] ? Math.round(f * sizes[i]) : loaded || 0;
          report();
        });
        got[i] = sizes[i];
        result.downloaded += 1;
      } catch (e) {
        console.warn('[studio] media download failed', e);
        got[i] = sizes[i];
        result.failed.push(plan.download[i].info.name);
      }
      active.delete(i);
      finished += 1;
      report();
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, total) }, worker));
  onProgress?.('Ready', 1);
  return result;
}

/** Get the files of `doc` this device doesn't have. Returns the names of those that can't be had. */
export async function fetchMissing(doc, media) {
  const r = await downloadMissingMedia(doc, media || {});
  learnMedia(doc.id, media);
  return [...r.failed, ...r.unavailable];
}

/** Stream a response into `sink`, reporting the bytes held so far. */
async function readInto(res, sink, onGot) {
  if (!res.body) {
    sink.push(new Uint8Array(await res.arrayBuffer()));
    onGot(sink.size);
    return;
  }
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    sink.push(value);
    onGot(sink.size);
  }
}

/**
 * Before the editor opens a project: take the server copy if it is newer (and this device's
 * copy is unchanged), then fetch only the media files missing here. Offline or signed out, the
 * local copy just opens as it is. Returns { conflict, media: { downloaded, onDevice, failed, unavailable } }.
 */
export async function prepareProject(id, onProgress) {
  let remote;
  try {
    remote = await fetchRemote(id);
  } catch (e) {
    if (!isSignedOut(e)) console.warn('[studio] sync: could not reach the server', e);
    return {};
  }
  if (!remote) return {};
  writeShared(id, remote.shared);
  learnMedia(id, remote.media);
  onProgress?.('Checking for changes', null, { project: { name: remote.project.name, thumb: remote.project.thumb } });
  const local = await db.getProject(id);
  adoptOwnPush(local, remote.project);
  const st = readState(id);
  const remoteNewer = !st || remote.project.version > (st.version || 0);
  let doc = local;
  let conflict = false;
  if (!local || (remoteNewer && !changedSinceSync(local))) {
    onProgress?.(local ? 'Getting changes from your other device' : 'Loading project', null);
    doc = await storeRemote(remote);
  } else if (remoteNewer && local.updatedAt !== remote.project.updatedAt) conflict = true;
  onProgress?.('Checking files on this device', null);
  if (doc && !conflict && !changedSinceSync(doc)) synced = { id, doc };
  const media = await downloadMissingMedia(doc, remote.media || {}, onProgress);
  return { conflict, media };
}

/** Replace this device's copy with the server's (the "use the other device's version" choice). */
export async function takeRemote(id, onProgress) {
  const remote = await fetchRemote(id);
  if (!remote) return null;
  const doc = await storeRemote(remote);
  await downloadMissingMedia(doc, remote.media || {}, onProgress);
  return doc;
}

/**
 * An AI assistant saved this project (MCP), or somebody else who has it open (person): bring its version into the open editor without
 * reopening it. Edits the user made meanwhile are merged in (setting by setting; theirs win where
 * both changed the same one), never dropped. ready() resolves when the user isn't in the middle of
 * a drag; onApply(before, after) is told about the change. A person's changes are not a step of this
 * user's undo: undoing goes on taking back only what they did themselves. Resolves to true when something changed.
 */
export async function takeAssistantEdit(id, { ready, onApply, person = false } = {}) {
  if (current) await current.catch(() => {});
  const remote = await fetchRemote(id);
  if (!remote || remote.project.version <= syncedVersion(id)) return false;
  const media = await downloadMissingMedia(remote.doc, remote.media || {});
  if (media.failed.length) useStudio.getState().notify(`Could not download ${media.failed.join(', ')}. Reopen the project to try again.`, 'error');
  await ready?.();
  // a save of the user's edits may have started meanwhile
  if (current) await current.catch(() => {});
  for (let i = 0; i < 50 && useStudio.getState().saving; i++) await new Promise((r) => setTimeout(r, 40));
  if (remote.project.version <= syncedVersion(id)) return false;

  const s = useStudio.getState();
  if (s.doc?.id !== id) return false;
  s.flushEdits();
  const mine = useStudio.getState().doc;
  const theirs = { ...remote.doc, thumb: mine.thumb || remote.project.thumb, updatedAt: remote.project.updatedAt || Date.now() };
  // each earlier state of this user's undo gets the other person's changes too
  const base = synced?.id === id ? synced.doc : mine;
  const rebase = person ? (doc) => mergeDocs(base, doc, theirs) : null;
  if (!hasUnsynced()) {
    s.applyRemote(theirs, { rebase });
    synced = { id, doc: theirs };
    onApply?.(mine, theirs);
    await storeRemote(remote);
    return true;
  }
  if (synced?.id !== id) {
    // no common version to compare with (edited offline before this session): the user chooses
    setStatus({ state: 'conflict', message: `${person ? 'Someone else' : 'Your AI assistant'} changed this project too. Click Sync to choose which version to keep.`, progress: null });
    return false;
  }
  const merged = { ...mergeDocs(synced.doc, mine, theirs), thumb: mine.thumb };
  merged.updatedAt = Math.max(Date.now(), theirs.updatedAt + 1, (s.savedAt || 0) + 1);
  // the server has `theirs`; what is in the editor is newer and still has to go up
  writeState(id, { version: remote.project.version, localAt: theirs.updatedAt, syncedAt: Date.now() });
  learnMedia(id, remote.media);
  synced = { id, doc: theirs };
  conflictIds.delete(id);
  s.applyRemote(merged, { unsaved: true, rebase });
  onApply?.(mine, merged);
  syncCurrent({ auto: true });
  return true;
}

export async function deleteRemote(id) {
  writeState(id, null);
  writeShared(id, null);
  try {
    await api(`/api/studio/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch (e) {
    if (!isSignedOut(e) && e.status !== 404) throw e;
  }
}

// ---- whole account (projects page) -----------------------------------------------------------

let running = null;

/**
 * Two-way sync of the project list: new or newer projects from the server come down (documents
 * only), projects changed on this device go up. Projects deleted on another device are removed
 * here too, unless they changed here since. Returns true when the local list changed.
 */
export function syncAll({ onProgress } = {}) {
  running ||= (async () => {
    setStatus({ state: 'syncing', message: null });
    let changed = false;
    const conflicts = [];
    const full = [];
    const failed = [];
    try {
      const { projects: remote } = await api('/api/studio/projects');
      const remoteIds = new Set(remote.map((p) => p.id));
      for (const r of remote) {
        writeShared(r.id, r.shared);
        const local = await db.getProject(r.id);
        adoptOwnPush(local, r);
        const st = readState(r.id);
        if (!local || (r.version > (st?.version || 0) && !changedSinceSync(local))) {
          const full = await fetchRemote(r.id);
          if (full) {
            await storeRemote(full);
            changed = true;
          }
        }
      }
      for (const p of await db.listProjects()) {
        const local = await db.getProject(p.id);
        if (!local) continue;
        const st = readState(p.id);
        if (st && !remoteIds.has(p.id)) {
          // gone from the account: deleted on another device, or no longer shared with it
          if (sharedInfo(p.id) || !changedSinceSync(local)) {
            await db.deleteProject(p.id);
            writeState(p.id, null);
            writeShared(p.id, null);
            changed = true;
            continue;
          }
          writeState(p.id, null); // changed here since: upload it again as new
        }
        if (!needsPush(local)) continue;
        // each project fails on its own: one that can't sync doesn't hold up the rest
        try {
          await pushProject(p.id, { onProgress });
        } catch (e) {
          if (e instanceof ConflictError) {
            conflicts.push(local.name);
            conflictIds.add(p.id);
          } else if (e instanceof StorageFullError) {
            full.push(local.name);
          } else if (isSignedOut(e)) {
            throw e;
          } else {
            failed.push(`${local.name}: ${e.message}`);
          }
        }
      }
      // in the background nobody is interrupted: a badge says so, and Sync or an upload opens
      // the upgrade window
      setStatus(
        conflicts.length
          ? { state: 'conflict', at: Date.now(), message: `Changed on two devices: ${conflicts.join(', ')}. Open it and click Sync to choose.` }
          : full.length
            ? { state: 'storageFull', at: Date.now(), message: `Storage full: files of ${full.join(', ')} wait for room. Timelines are synced.` }
            : failed.length
              ? { state: 'error', at: Date.now(), message: `Some projects did not sync. ${failed.slice(0, 2).join(' · ')}` }
              : { state: 'synced', at: Date.now(), message: null },
      );
    } catch (e) {
      setStatus(isSignedOut(e) ? { state: 'signedOut', message: 'Sign in to sync your projects' } : { state: 'error', message: e.message });
    } finally {
      running = null;
    }
    return changed;
  })();
  return running;
}

// ---- the project open in the editor ---------------------------------------------------------

let current = null;

/**
 * Has another device saved a newer version of this project? Uses the light project list, not
 * the whole document. 'newer' when it is safe to take (nothing here is unsynced), 'conflict'
 * when this device changed it too, otherwise null.
 */
export async function checkRemote(id) {
  if (current) return null;
  let list;
  try {
    ({ projects: list } = await api('/api/studio/projects'));
  } catch {
    return null;
  }
  const remote = list.find((p) => p.id === id);
  const local = await db.getProject(id);
  if (!remote || !local) return null;
  writeShared(id, remote.shared);
  if (adoptOwnPush(local, remote)) return null;
  if (remote.version <= (readState(id)?.version || 0)) return null;
  if (changedSinceSync(local)) {
    setStatus({ state: 'conflict', message: 'Changed on another device too. Click Sync to choose which version to keep.', progress: null });
    return 'conflict';
  }
  return 'newer';
}

/**
 * Save the open project and sync it to the account. `auto` (the 15-minute timer) skips a
 * project that hasn't changed since its last sync and never asks questions; a click asks what
 * to do when the project was also changed on another device. Resolves to true when the
 * server copy is up to date.
 */
export function syncCurrent({ auto = false } = {}) {
  current ||= (async () => {
    const s = useStudio.getState();
    if (!s.doc) return true;
    const id = s.doc.id;
    try {
      if (s.dirty) await s.save();
      const doc = await db.getProject(id);
      if (!doc || !mayEdit(id) || (auto && !needsPush(doc))) return true;
      setStatus({ state: 'syncing', message: 'Syncing…', progress: null });
      const onProgress = (message, progress) => setStatus({ message, progress });
      try {
        await pushWithRoom(id, { onProgress, auto });
      } catch (e) {
        if (!(e instanceof ConflictError)) throw e;
        // somebody saved a moment ago, from the same version: both changes are kept (then it goes up again)
        if (synced?.id === id) {
          setTimeout(() => window.dispatchEvent(new CustomEvent('studio:take-edits', { detail: id })), 0);
          setStatus({ state: 'syncing', message: 'Bringing in changes made elsewhere…', progress: null });
          return false;
        }
        conflictIds.add(id);
        if (auto) {
          setStatus({ state: 'conflict', message: 'Changed on another device too. Click Sync to choose which version to keep.', progress: null });
          return false;
        }
        const choice = await askChoice({
          title: 'Changed on two devices',
          message: 'This project was also changed on another device since this one last synced. Which version do you want to keep?',
          options: [
            // (in someone else's project nobody puts their version over the owner's)
            ...(sharedInfo(id) ? [] : [{ value: 'local', label: 'Keep this device’s version', description: 'The version on the other device is replaced.', primary: true }]),
            { value: 'remote', label: 'Use the other device’s version', description: 'This project reloads with the other version.' },
          ],
        });
        if (!choice) {
          setStatus({ state: 'conflict', message: 'Changed on another device too. Click Sync to choose which version to keep.', progress: null });
          return false;
        }
        if (choice === 'local') await pushWithRoom(id, { force: true, onProgress, auto });
        else {
          setStatus({ message: 'Getting the other version…' });
          await takeRemote(id, onProgress);
          window.location.reload();
          return true;
        }
      }
      setStatus({ state: 'synced', at: Date.now(), message: null, progress: null });
      if (!auto) s.notify('Saved and synced. It will open on your other devices.');
      return true;
    } catch (e) {
      if (e instanceof StorageFullError) {
        // the timeline is synced; the status (set by pushWithRoom) keeps saying what waits
        if (!auto) s.notify(e.message, 'error');
      } else if (isSignedOut(e)) {
        setStatus({ state: 'signedOut', message: 'Sign in to sync your projects', progress: null });
        if (!auto) s.notify('Saved on this device. Sign in to sync it to your account.', 'error');
      } else {
        setStatus({ state: 'error', message: e.message, progress: null });
        if (!auto) s.notify(`Sync failed: ${e.message}`, 'error');
      }
      return false;
    } finally {
      current = null;
    }
  })();
  return current;
}

// Paid for a bigger plan (from any upgrade window): files waiting for room go up now, without
// waiting for the next 15-minute sync.
if (typeof window !== 'undefined') {
  window.addEventListener('capflow:upgraded', () => {
    if (useStudio.getState().doc) syncCurrent({ auto: true });
  });
}
