import { api } from '@/lib/api';

const cancelled = () => new DOMException('Upload cancelled', 'AbortError');
const stopWith = (signal, xhr, reject) => {
  xhr.onabort = () => reject(cancelled());
  if (signal?.aborted) return reject(cancelled());
  const stop = () => xhr.abort();
  signal?.addEventListener('abort', stop, { once: true });
  xhr.onloadend = () => signal?.removeEventListener('abort', stop);
};

// POST a file to the signed S3 form. XHR rather than fetch(), because fetch has no upload progress.
export function sendToS3({ url, fields }, file, onProgress, signal) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    form.append('file', file); // S3 wants the file last

    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    // loaded/total are the whole form body (a few hundred bytes of fields + the file)
    xhr.upload.onprogress = (e) =>
      e.lengthComputable && onProgress?.({ phase: 'uploading', fraction: e.loaded / e.total, total: file.size });
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`Upload to storage failed (${xhr.status}). Please try again.`));
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection and try again.'));
    stopWith(signal, xhr, reject);
    if (!signal?.aborted) xhr.send(form);
  });
}

// --- Multipart upload (files over 4.5 GB) ------------------------------------------------
// The file is cut into parts that go straight to S3 several at a time: faster than one long
// stream on most connections, and a dropped part is retried on its own instead of restarting.
const PART_CONCURRENCY = 4;
// big files have hundreds of parts: one flaky moment must not sink the whole upload
const PART_ATTEMPTS = 6;
const MAX_BACKOFF_MS = 15_000;
const URL_BATCH = 20;

export class StorageBlockedError extends Error {}

/** PUT one part; resolves with its ETag. Reports bytes sent through onBytes. */
function putPart(url, blob, onBytes, signal) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onBytes(e.loaded);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const etag = xhr.getResponseHeader('ETag');
        // a missing ETag means the bucket's CORS rule doesn't expose it
        return etag ? resolve(etag) : reject(new StorageBlockedError('ETag not readable'));
      }
      const error = new Error(`Part upload failed (${xhr.status})`);
      error.status = xhr.status;
      reject(error);
    };
    // status 0: the network dropped, or the bucket's CORS rule doesn't allow PUT
    xhr.onerror = () => reject(Object.assign(new Error('Network error'), { status: 0 }));
    stopWith(signal, xhr, reject);
    if (!signal?.aborted) xhr.send(blob);
  });
}

// `base` is the API folder that signs parts and stitches them (/parts, /complete, /abort).
// Throws StorageBlockedError when the bucket refuses PUT (CORS), so callers can fall back.
/**
 * `resume` (optional) makes the upload survive a failure: { etags: { [partNumber]: etag } } of parts
 * already sent under this token are skipped, onPart(partNumber, etag) is called as each part lands,
 * onComplete() once S3 has put the file together, and on failure the upload is left open on S3
 * (not aborted) so a later call can carry on.
 */
export async function sendMultipart({ partSize, partCount }, token, file, onProgress, { base = '/api/upload', concurrency = PART_CONCURRENCY, resume = null, signal = null } = {}) {
  const urls = new Map();
  const sent = new Array(partCount + 1).fill(0);
  const etags = new Array(partCount + 1);
  let nextPart = 1;
  let anyPartDone = false;
  for (const [n, etag] of Object.entries(resume?.etags || {})) {
    const part = Number(n);
    if (!Number.isInteger(part) || part < 1 || part > partCount || typeof etag !== 'string') continue;
    etags[part] = etag;
    sent[part] = Math.min(file.size, part * partSize) - (part - 1) * partSize;
    anyPartDone = true;
  }
  let stopped = false; // one part failed for good: the other workers stop taking new parts

  const report = () => {
    const bytes = sent.reduce((a, b) => a + b, 0);
    onProgress?.({ phase: 'uploading', fraction: Math.min(1, bytes / file.size), total: file.size });
  };
  report();

  const urlFor = async (part, refresh = false) => {
    if (refresh || !urls.has(part)) {
      const numbers = [];
      for (let n = part; n <= partCount && numbers.length < URL_BATCH; n++) if (refresh || !urls.has(n)) numbers.push(n);
      const res = await api(`${base}/parts`, { method: 'POST', body: { token, partNumbers: numbers } });
      for (const [n, url] of Object.entries(res.urls)) urls.set(Number(n), url);
    }
    return urls.get(part);
  };

  const uploadPart = async (part) => {
    const blob = file.slice((part - 1) * partSize, Math.min(file.size, part * partSize));
    for (let attempt = 1; ; attempt++) {
      if (signal?.aborted) throw cancelled();
      try {
        const url = await urlFor(part, attempt > 1);
        etags[part] = await putPart(url, blob, (bytes) => {
          sent[part] = bytes;
          report();
        }, signal);
        sent[part] = blob.size;
        anyPartDone = true;
        resume?.onPart?.(part, etags[part]);
        report();
        return;
      } catch (err) {
        sent[part] = 0;
        if (err.name === 'AbortError') throw err;
        // the very first part failing at the network level is almost always the bucket refusing PUT
        if (err instanceof StorageBlockedError || (err.status === 0 && !anyPartDone && attempt >= 2)) {
          throw new StorageBlockedError(err.message);
        }
        if (attempt >= PART_ATTEMPTS) throw err;
        await new Promise((r) => setTimeout(r, Math.min(MAX_BACKOFF_MS, 1000 * 2 ** (attempt - 1))));
      }
    }
  };

  const worker = async () => {
    while (!stopped && nextPart <= partCount) {
      const part = nextPart++;
      if (!etags[part]) await uploadPart(part);
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.min(concurrency, partCount) }, worker));
    const parts = etags.slice(1).map((etag, i) => ({ partNumber: i + 1, etag }));
    await api(`${base}/complete`, { method: 'POST', body: { token, parts } });
    resume?.onComplete?.();
  } catch (err) {
    stopped = true;
    // resumable: keep the parts on S3 for the next try (unless the bucket refuses parts at all)
    if (!resume || err instanceof StorageBlockedError || err.name === 'AbortError') api(`${base}/abort`, { method: 'POST', body: { token } }).catch(() => {});
    if (err instanceof StorageBlockedError || err.name === 'AbortError') throw err;
    const error = new Error(err.message?.startsWith('Part upload') || err.status === 0
      ? 'The upload was interrupted. Check your connection and try again.'
      : err.message);
    error.status = err.status;
    throw error;
  }
}

// --- Resumable uploads ---------------------------------------------------------------------
// A big file that stops halfway (connection dropped, tab closed, laptop asleep) carries on from
// the parts already sent the next time the same file is sent, even after a reload, instead of
// starting again from zero. The server's upload token lives 7 days; a little less here.
const RESUME_FOR_MS = 6.5 * 24 * 3600 * 1000;
const RESUME_PREFIX = 'capflow:upload:';

/** Identifies a file the user picks again after a reload (same name, size and date). */
export const fileFingerprint = (file) => `${file.name || 'file'}|${file.size}|${file.lastModified || 0}`;

function readResume(key, size) {
  try {
    const st = JSON.parse(localStorage.getItem(RESUME_PREFIX + key) || 'null');
    if (st && st.size === size && Date.now() - st.at < RESUME_FOR_MS && st.token && st.upload) return { ...st, etags: st.etags || {} };
    if (st) localStorage.removeItem(RESUME_PREFIX + key);
  } catch {}
  return null;
}
function writeResume(key, value) {
  try {
    if (value) localStorage.setItem(RESUME_PREFIX + key, JSON.stringify(value));
    else localStorage.removeItem(RESUME_PREFIX + key);
  } catch {}
}
/** Forget a saved upload once its /finish went through. */
export const clearResume = (key) => writeResume(key, null);

/**
 * Run /finish for a resumable upload. Done, or refused for good (the server deleted the file):
 * the next try starts fresh. A dropped connection keeps the record, so the next try only
 * finishes.
 */
export async function finishUpload(resumeKey, finish) {
  try {
    const result = await finish();
    writeResume(resumeKey, null);
    return result;
  } catch (e) {
    if (uploadIsDead(e)) writeResume(resumeKey, null);
    throw e;
  }
}

// the upload itself is gone or refused (expired token, aborted on S3): start a new one
const uploadIsDead = (e) => e?.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429;

// the bucket refused PUT once (its CORS rule lacks it): single POSTs for the rest of the visit
let partsBlocked = false;

/**
 * Send `file` to S3 and return what /finish needs: { token } (or { exists, key } when the server
 * already has it). start(parts) asks the server how to send it (POST .../start). `base` is the
 * API folder for /parts, /complete and /abort. `resumeKey` names this upload in localStorage:
 * a multipart upload under the same key carries on where it stopped. Call clearResume(resumeKey)
 * after /finish succeeds. Aborting `signal` gives the upload up: the parts already sent are thrown away.
 */
export async function sendResumable({ resumeKey, file, start, base, onProgress, concurrency = PART_CONCURRENCY, signal }) {
  const sendParts = async (state) => {
    if (!state.completed) {
      await sendMultipart(state.upload, state.token, file, onProgress, {
        base,
        concurrency,
        signal,
        resume: {
          etags: state.etags,
          onPart: (n, etag) => {
            state.etags[n] = etag;
            writeResume(resumeKey, state);
          },
          onComplete: () => {
            state.completed = true;
            writeResume(resumeKey, state);
          },
        },
      });
    }
    return { token: state.token };
  };

  // carry on with an upload started earlier
  const saved = partsBlocked ? null : readResume(resumeKey, file.size);
  if (saved) {
    try {
      return await sendParts(saved);
    } catch (e) {
      if (e.name === 'AbortError') {
        writeResume(resumeKey, null);
        throw e;
      }
      if (e instanceof StorageBlockedError) partsBlocked = true;
      else if (!uploadIsDead(e)) throw e; // still resumable: the next try carries on
      writeResume(resumeKey, null);
      onProgress?.({ phase: 'uploading', fraction: 0, total: file.size });
    }
  }

  let started = await start(!partsBlocked);
  if (started.exists) return started;
  if (started.upload.method === 'multipart') {
    const state = { token: started.token, upload: started.upload, size: file.size, etags: {}, at: Date.now() };
    writeResume(resumeKey, state);
    try {
      return await sendParts(state);
    } catch (e) {
      if (!(e instanceof StorageBlockedError)) {
        if (uploadIsDead(e) || e.name === 'AbortError') writeResume(resumeKey, null);
        throw e;
      }
      writeResume(resumeKey, null);
      partsBlocked = true;
      onProgress?.({ phase: 'uploading', fraction: 0, total: file.size });
      started = await start(false);
      if (started.exists) return started;
      if (started.upload.method === 'multipart') throw e;
    }
  }
  await sendToS3(started.upload, file, onProgress, signal);
  return { token: started.token };
}

export const dashboardApi = {
  listProjects: () => api('/api/projects').then((d) => d.projects || []),

  duplicateProject: (id) => api(`/api/projects/${id}/duplicate`, { method: 'POST' }),

  deleteProject: (id) => api(`/api/projects/${id}`, { method: 'DELETE' }),

  /**
   * What the upload dialog needs to know about the user's plan, or null if it couldn't be loaded:
   * { planName, creditsLeft, storageFreeBytes, storageUsedBytes, storageLimitBytes, trialExpired }
   */
  uploadContext: () =>
    api('/api/billing')
      .then((d) => ({
        planName: d.plan?.name ?? '',
        creditsLeft: Math.max(0, (d.usage?.limit ?? 0) - (d.usage?.used ?? 0)),
        // bytes of storage still free, or null when the server didn't say
        storageFreeBytes: d.storage ? Math.max(0, d.storage.remaining ?? d.storage.limit - d.storage.used) : null,
        storageUsedBytes: d.storage?.used ?? null,
        storageLimitBytes: d.storage?.limit ?? null,
        trialExpired: Boolean(d.trial?.expired),
      }))
      .catch(() => null),

  // The video goes straight from the browser to S3, then the server creates the project
  // and queues transcription. onProgress({ phase, fraction, total }) follows each step:
  // 'preparing' -> 'uploading' (fraction of the file sent) -> 'finishing' (server checks the file).
  // choice: { spoken, writing } (see SPOKEN_LANGUAGES / WRITING_SYSTEMS in @framity/shared)
  uploadVideo: async (file, title, choice, engine, onProgress, templateId) => {
    onProgress?.({ phase: 'preparing', fraction: 0, total: file.size });
    // the same file picked again (after a dropped connection or a reload) carries on where it stopped
    // (its settings are part of the upload, so changing them starts a new one)
    const resumeKey = `caption:${fileFingerprint(file)}|${title}|${choice.spoken}|${choice.writing}|${engine}|${templateId || ''}`;
    const { token } = await sendResumable({
      resumeKey,
      file,
      base: '/api/upload',
      onProgress,
      // multipart only above 4.5 GB on this route (the server decides); `parts` is ignored there
      start: () =>
        api('/api/upload/start', {
          method: 'POST',
          body: {
            filename: file.name,
            size: file.size,
            title,
            spoken: choice.spoken,
            writing: choice.writing,
            engine,
            ...(templateId ? { template: templateId } : {}),
          },
        }),
    }).catch((err) => {
      if (!(err instanceof StorageBlockedError)) throw err;
      throw new Error('Uploads over 4.5 GB are not enabled on this server yet. Please upload a smaller file, or contact support.');
    });
    onProgress?.({ phase: 'finishing', fraction: 1, total: file.size });
    const project = await finishUpload(resumeKey, () => api('/api/upload/finish', { method: 'POST', body: { token } })).then((d) => d.project);
    return project;
  },
};
