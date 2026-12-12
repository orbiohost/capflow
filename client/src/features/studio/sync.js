/*
 * Cloud sync for Studio projects. IndexedDB stays the working copy (fast, works offline); the
 * server keeps a shared copy per account so projects open on every device the user signs in on.
 *
 *   push   upload the media files the server doesn't have yet, then the project document
 *   pull   take the server's document when it is newer and this device hasn't changed its copy
 *
 * Per project this device remembers (localStorage) the server version it last synced and the
 * local updatedAt at that moment. That tells "changed here", "changed elsewhere" and "both" apart:
 * both changed is a conflict, which is never resolved silently.
 *
 * Media files download only when a project is opened (prepareProject), not on every list sync,
 * so a phone isn't filled with every video of every project.
 */
import { api } from '@/lib/api';
import { sendMultipart, sendToS3, StorageBlockedError } from '@/features/dashboard/api';
import { db } from './db';
import { useStudio } from './store';
import { askChoice } from './components/ui';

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
  const st = readState(doc.id);
  return !st || (doc.updatedAt || 0) > (st.localAt || 0);
}

export const lastSyncedAt = (id) => readState(id)?.syncedAt || null;

// projects the last sync found changed on two devices (until a sync of them succeeds)
const conflictIds = new Set();

/**
 * Where a project stands with the account, for the projects grid:
 *   'synced'    the account has this device's latest version
 *   'pending'   changed here since the last sync
 *   'local'     never synced: only on this device
 *   'conflict'  changed here and on another device
 */
export function projectSyncState(p) {
  if (conflictIds.has(p.id)) return 'conflict';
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
// the bucket refused PUT once (its CORS rule lacks it): use single POSTs for the rest of the visit
let partsBlocked = false;

// A big file that stops halfway (connection dropped, tab closed, laptop asleep) carries on from
// the parts already sent at the next sync, instead of starting again from zero. The server's
// upload token lives 24 hours; after that the upload starts over.
const RESUME_FOR_MS = 20 * 3600 * 1000;
const resumeKey = (mediaId) => `capflow:studio:upload:${mediaId}`;
function readResume(mediaId, size) {
  try {
    const st = JSON.parse(localStorage.getItem(resumeKey(mediaId)) || 'null');
    if (st && st.size === size && Date.now() - st.at < RESUME_FOR_MS && st.token && st.upload) return { ...st, etags: st.etags || {} };
    if (st) localStorage.removeItem(resumeKey(mediaId));
  } catch {}
  return null;
}
function writeResume(mediaId, value) {
  try {
    if (value) localStorage.setItem(resumeKey(mediaId), JSON.stringify(value));
    else localStorage.removeItem(resumeKey(mediaId));
  } catch {}
}
// the upload itself is gone or refused (expired token, aborted on S3): start a new one
const uploadIsDead = (e) => e?.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429;

async function uploadOne(doc, mediaId, info, file, onBytes) {
  const progress = ({ fraction }) => onBytes(fraction * file.size);
  const finish = async (token) => {
    const { key } = await api('/api/studio/media/finish', { method: 'POST', body: { token } });
    writeResume(mediaId, null);
    return key;
  };
  const sendParts = async (state) => {
    if (!state.completed) {
      await sendMultipart(state.upload, state.token, file, progress, {
        base: '/api/studio/media',
        concurrency: PART_CONCURRENCY,
        resume: {
          etags: state.etags,
          onPart: (n, etag) => {
            state.etags[n] = etag;
            writeResume(mediaId, state);
          },
          onComplete: () => {
            state.completed = true;
            writeResume(mediaId, state);
          },
        },
      });
    }
    return finish(state.token);
  };

  // carry on with an upload an earlier sync started
  const saved = partsBlocked ? null : readResume(mediaId, file.size);
  if (saved) {
    try {
      return await sendParts(saved);
    } catch (e) {
      if (e instanceof StorageBlockedError) partsBlocked = true;
      else if (!uploadIsDead(e)) throw e; // still resumable: the next sync carries on
      writeResume(mediaId, null);
      onBytes(0);
    }
  }

  const startUpload = (parts) =>
    api('/api/studio/media/start', { method: 'POST', body: { projectId: doc.id, mediaId, name: info.name, size: file.size, parts } });
  let start = await startUpload(!partsBlocked);
  if (start.exists) return start.key;
  if (start.upload.method === 'multipart') {
    const state = { token: start.token, upload: start.upload, size: file.size, etags: {}, at: Date.now() };
    writeResume(mediaId, state);
    try {
      return await sendParts(state);
    } catch (e) {
      if (!(e instanceof StorageBlockedError)) {
        if (uploadIsDead(e)) writeResume(mediaId, null);
        throw e;
      }
      writeResume(mediaId, null);
      partsBlocked = true;
      onBytes(0);
      start = await startUpload(false);
      if (start.exists) return start.key;
    }
  }
  await sendToS3(start.upload, file, progress);
  return finish(start.token);
}

async function uploadMedia(doc, onProgress) {
  const pending = [...filesOf(doc)].filter(([id]) => !uploadedKey(id));
  if (!pending.length) return;
  // read sizes up front so progress follows bytes, not file count
  const jobs = [];
  for (const [mediaId, info] of pending) {
    const blob = await db.getBlob(mediaId);
    if (!blob) continue; // not on this device (yet): another device may still have it
    const file = blob instanceof Blob ? blob : new Blob([blob], { type: info.mime || 'application/octet-stream' });
    jobs.push({ mediaId, info, file });
  }
  if (!jobs.length) return;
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
      const { mediaId, info, file } = jobs[i];
      active.add(i);
      report();
      try {
        const key = await uploadOne(doc, mediaId, info, file, (bytes) => {
          sent[i] = bytes;
          report();
        });
        rememberUploaded(mediaId, key);
        sent[i] = file.size;
      } catch (e) {
        failed ||= e;
      } finally {
        active.delete(i);
        report();
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(FILE_CONCURRENCY, jobs.length) }, worker));
  if (failed) throw failed;
}

/** Upload one project (media first, then the document). Throws ConflictError unless `force`. */
export async function pushProject(id, { force = false, onProgress } = {}) {
  const doc = await db.getProject(id);
  if (!doc) return null;
  await uploadMedia(doc, onProgress);
  onProgress?.('Saving to your account', 1);
  const st = readState(id);
  try {
    const res = await api(`/api/studio/projects/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: { doc, baseVersion: st?.version ?? null, force },
    });
    writeState(id, { version: res.version, localAt: doc.updatedAt || 0, syncedAt: Date.now() });
    conflictIds.delete(id);
    return res;
  } catch (e) {
    if (e.status === 409) throw new ConflictError(e);
    throw e;
  }
}

// The tab is closing: a normal request dies with the page, a keepalive one doesn't. Keepalive
// bodies are capped at 64KB and can't carry media uploads, so this only works for a project that
// was synced before and whose files are all on the server already. Returns null when it can't.
const KEEPALIVE_MAX = 63 * 1024;
export function pushOnUnload(doc) {
  const st = readState(doc.id);
  if (!st || [...filesOf(doc).keys()].some((id) => !uploadedKey(id))) return null;
  const { thumb, ...rest } = doc;
  const body = JSON.stringify({ doc: rest, baseVersion: st.version ?? null, force: false });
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
  if (!doc || !changedSinceSync(doc)) return;
  try {
    await pushProject(id);
  } catch (e) {
    if (!isSignedOut(e)) console.warn('[studio] sync after leaving the editor failed', e);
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

async function storeRemote({ project, doc, media }) {
  const saved = { ...doc, thumb: project.thumb || doc.thumb, updatedAt: project.updatedAt || doc.updatedAt || Date.now() };
  await db.saveProject(saved);
  for (const [mediaId, key] of Object.entries(media || {})) rememberUploaded(mediaId, key);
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

export async function deleteRemote(id) {
  writeState(id, null);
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
    try {
      const { projects: remote } = await api('/api/studio/projects');
      const remoteIds = new Set(remote.map((p) => p.id));
      for (const r of remote) {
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
          // gone from the account: deleted on another device
          if (!changedSinceSync(local)) {
            await db.deleteProject(p.id);
            writeState(p.id, null);
            changed = true;
            continue;
          }
          writeState(p.id, null); // changed here since: upload it again as new
        }
        if (!changedSinceSync(local)) continue;
        try {
          await pushProject(p.id, { onProgress });
        } catch (e) {
          if (e instanceof ConflictError) {
            conflicts.push(local.name);
            conflictIds.add(p.id);
          }
          else throw e;
        }
      }
      setStatus({
        state: conflicts.length ? 'conflict' : 'synced',
        at: Date.now(),
        message: conflicts.length ? `Changed on two devices: ${conflicts.join(', ')}. Open it and click Sync to choose.` : null,
      });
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
  if (!remote || !local || adoptOwnPush(local, remote)) return null;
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
      if (!doc || (auto && !changedSinceSync(doc))) return true;
      setStatus({ state: 'syncing', message: 'Syncing…', progress: null });
      const onProgress = (message, progress) => setStatus({ message, progress });
      try {
        await pushProject(id, { onProgress });
      } catch (e) {
        if (!(e instanceof ConflictError)) throw e;
        conflictIds.add(id);
        if (auto) {
          setStatus({ state: 'conflict', message: 'Changed on another device too. Click Sync to choose which version to keep.', progress: null });
          return false;
        }
        const choice = await askChoice({
          title: 'Changed on two devices',
          message: 'This project was also changed on another device since this one last synced. Which version do you want to keep?',
          options: [
            { value: 'local', label: 'Keep this device’s version', description: 'The version on the other device is replaced.', primary: true },
            { value: 'remote', label: 'Use the other device’s version', description: 'This project reloads with the other version.' },
          ],
        });
        if (!choice) {
          setStatus({ state: 'conflict', message: 'Changed on another device too. Click Sync to choose which version to keep.', progress: null });
          return false;
        }
        if (choice === 'local') await pushProject(id, { force: true, onProgress });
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
      if (isSignedOut(e)) {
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
