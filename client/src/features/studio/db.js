/*
 * IndexedDB storage for the Studio. Everything stays on this device.
 *   projects   id -> project document (JSON, see model.js)
 *   blobs      key -> Blob | ArrayBuffer
 *   aliases    media id -> { content, createdAt }   (v2)
 *   templates  id -> { id, name, createdAt, doc, builtIn: false }
 *
 * Media bytes are stored once per file, by content: a file's unique content id ("c_<sha-256 of its
 * size + samples of its bytes>") is the blob key, and every media entry that uses that file (the same
 * video imported twice, a duplicated project, a highlights project, a re-opened caption project…)
 * is just an alias pointing at it. Derived files follow the content too ("c_…:proxy", "c_…:peaks"),
 * so a proxy or waveform is made once per file, not once per copy.
 * Callers keep using media ids ("m_…", "m_…:proxy"); the aliases are resolved here.
 * Files no project uses any more are removed by maintain(); older, per-copy storage is merged
 * into this layout in the background (migrate()).
 */

const DB_NAME = 'capflow-studio';
const DB_VERSION = 2;
let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      if (!db.objectStoreNames.contains('templates')) db.createObjectStore('templates', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('aliases')) db.createObjectStore('aliases');
    };
    // another tab still on the old version: let it close so this one can upgrade
    req.onblocked = () => console.warn('[studio] storage upgrade waiting for another tab to close');
    req.onsuccess = () => {
      const d = req.result;
      d.onversionchange = () => d.close();
      resolve(d);
    };
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function run(store, mode, fn) {
  return open().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const result = fn(Array.isArray(store) ? store.map((n) => tx.objectStore(n)) : tx.objectStore(store));
        tx.oncomplete = () => resolve(result?.result ?? result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted'));
      }),
  );
}

const request = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

// ---- content ids ------------------------------------------------------------------------------

const SAMPLE = 1 << 20; // 1 MB
const isContent = (key) => typeof key === 'string' && key.startsWith('c_');
/** "m_1:proxy" -> ["m_1", ":proxy"] */
const splitKey = (key) => {
  const i = String(key).indexOf(':');
  return i < 0 ? [key, ''] : [key.slice(0, i), key.slice(i)];
};

/**
 * A file's content id: SHA-256 over its size, type and samples of its bytes (all of it when
 * under 8 MB; else the first 2 MB, three 1 MB slices through the middle and the last 2 MB).
 * Fast on multi-GB videos, and the same file always gets the same id.
 */
export async function contentId(blob) {
  const size = blob.size;
  const parts = [new TextEncoder().encode(`${size}|`)];
  if (size <= 8 * SAMPLE) parts.push(new Uint8Array(await blob.arrayBuffer()));
  else {
    const at = [[0, 2 * SAMPLE], [Math.floor(size * 0.25), SAMPLE], [Math.floor(size * 0.5), SAMPLE], [Math.floor(size * 0.75), SAMPLE], [size - 2 * SAMPLE, 2 * SAMPLE]];
    for (const [from, len] of at) parts.push(new Uint8Array(await blob.slice(from, from + len).arrayBuffer()));
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  const all = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    all.set(p, o);
    o += p.length;
  }
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', all));
  return `c_${[...hash.slice(0, 20)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

async function aliasOf(id) {
  if (isContent(id)) return null;
  const db = await open();
  return request(db.transaction('aliases').objectStore('aliases').get(id)).catch(() => null);
}
/** The blob key a media key is stored under ("m_1:proxy" -> "c_ab…:proxy"), or the key itself. */
async function resolve(key) {
  const [base, suffix] = splitKey(key);
  const a = await aliasOf(base);
  return a ? a.content + suffix : key;
}

/** Store a file's bytes once and point `id` at them. Returns { content, reused }. */
async function putContent(id, blob) {
  const content = await contentId(blob);
  const db = await open();
  const exists = await request(db.transaction('blobs').objectStore('blobs').getKey(content));
  await run(['blobs', 'aliases'], 'readwrite', ([blobs, aliases]) => {
    if (exists === undefined) blobs.put(blob, content);
    aliases.put({ content, createdAt: Date.now() }, id);
    // an older per-copy blob under this id is no longer needed
    if (id !== content) blobs.delete(id);
  });
  return { content, reused: exists !== undefined };
}

/** Delete content (and its proxy / waveform) when no alias points at it any more. */
async function dropIfUnused(contents) {
  if (!contents.size) return;
  const db = await open();
  const aliases = await request(db.transaction('aliases').objectStore('aliases').getAll());
  const used = new Set(aliases.map((a) => a.content));
  const dead = [...contents].filter((c) => !used.has(c));
  if (!dead.length) return;
  await run('blobs', 'readwrite', (s) => {
    for (const c of dead) for (const suffix of ['', ':proxy', ':peaks']) s.delete(c + suffix);
  });
}

// ---- "a media file just arrived" -------------------------------------------------------------
// Caches that looked for a file before it was on this device (a cloud download still running, an
// import finishing) listen here and try again, so nothing waits for a page reload.
const storedListeners = new Set();
/** fn(mediaId, key) whenever bytes for a media id (or its proxy) are stored or linked. */
export function onBlobStored(fn) {
  storedListeners.add(fn);
  return () => storedListeners.delete(fn);
}
function announceStored(key) {
  const [base, suffix] = splitKey(key);
  if (suffix && suffix !== 'proxy') return; // waveforms and other derived data change nothing on screen
  for (const fn of storedListeners) {
    try {
      fn(base, key);
    } catch (e) {
      console.warn('[studio] media listener failed', e);
    }
  }
}

/**
 * Store bytes for a media key. A file under a plain id ("m_1", "font_2") is stored by content,
 * so the same file is never kept twice; derived data ("m_1:proxy") follows the file's content.
 */
async function putBlobRaw(key, value) {
  const [base, suffix] = splitKey(key);
  if (!suffix && value instanceof Blob && !isContent(base) && typeof crypto !== 'undefined' && crypto.subtle) {
    const saved = await putContent(base, value);
    announceStored(key);
    return saved;
  }
  const real = await resolve(key);
  await run('blobs', 'readwrite', (s) => s.put(value, real));
  announceStored(key);
  return null;
}

// Studio keeps media in the browser, so a nearly full phone or laptop can't hold a very large file
// even when the plan's storage could: say that plainly instead of a bare QuotaExceededError.
function deviceFull(e, value) {
  const name = e?.name || e?.inner?.name || '';
  if (name !== 'QuotaExceededError' && !/quota/i.test(e?.message || '')) return e;
  const size = value instanceof Blob ? value.size : 0;
  const human = size >= 1e9 ? `${(size / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(size / 1e6))} MB`;
  const err = new Error(
    `This device is out of space${size ? ` for a ${human} file` : ''}. The editor keeps media on this device: free up space on it (or delete old projects here), then try again.`,
  );
  err.name = 'DeviceFullError';
  err.cause = e;
  return err;
}

export const db = {
  async listProjects() {
    const db = await open();
    const all = await request(db.transaction('projects').objectStore('projects').getAll());
    return all
      .map(({ id, name, updatedAt, createdAt, settings, thumb, clips, captions, subtitleSource }) => ({
        id, name, updatedAt, createdAt, settings, thumb, clipCount: clips?.length || 0,
        duration: (clips || []).reduce((end, c) => Math.max(end, (c.start || 0) + (c.duration || 0)), 0),
        // the caption projects its transcripts come from (the server keeps the same list)
        capflowIds: [...new Set([captions?.capflowProjectId, ...(captions?.others || []).map((o) => o?.capflowProjectId), subtitleSource?.capflowProjectId].filter(Boolean))],
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  },
  async getProject(id) {
    const db = await open();
    return request(db.transaction('projects').objectStore('projects').get(id));
  },
  saveProject: (doc) => run('projects', 'readwrite', (s) => s.put(doc)),
  async deleteProject(id) {
    const doc = await db.getProject(id);
    await run('projects', 'readwrite', (s) => s.delete(id));
    // its files go once nothing else (another project, a template) uses them
    const ids = doc ? mediaIdsOf(doc) : [];
    if (ids.length) {
      const others = await referencedIds();
      await db.forgetMedia(ids.filter((m) => !others.has(m)));
    }
  },

  /** A media key's bytes (aliases resolved; older per-copy keys still work). */
  async getBlob(key) {
    const db = await open();
    const real = await resolve(key);
    const store = db.transaction('blobs').objectStore('blobs');
    const value = await request(store.get(real));
    if (value !== undefined) return value;
    // moved to content storage between the lookup and the read (background merge): look again
    if (real === key) {
      const again = await resolve(key);
      return again === key ? undefined : request(db.transaction('blobs').objectStore('blobs').get(again));
    }
    // alias without its content (shouldn't happen): fall back to an old per-copy blob
    return request(db.transaction('blobs').objectStore('blobs').get(key));
  },
  /**
   * Store bytes for a media key. A file under a plain id ("m_1", "font_2") is stored by content,
   * so the same file is never kept twice; derived data ("m_1:proxy") follows the file's content.
   */
  async putBlob(key, value) {
    try {
      return await putBlobRaw(key, value);
    } catch (e) {
      throw deviceFull(e, value);
    }
  },
  /** Is there stored data for this media key? Only looks at the key, never reads the bytes. */
  async hasBlob(key) {
    const d = await open();
    const real = await resolve(key);
    const store = d.transaction('blobs').objectStore('blobs');
    if ((await request(store.getKey(real))) !== undefined) return true;
    return real !== key && (await request(d.transaction('blobs').objectStore('blobs').getKey(key))) !== undefined;
  },
  /** Point a media id at a file already stored here (same bytes under another id): no download. */
  async linkContent(id, content) {
    if (!(await db.hasContent(content))) return false;
    await run('aliases', 'readwrite', (s) => s.put({ content, createdAt: Date.now() }, id));
    announceStored(id);
    return true;
  },
  /** Delete a media key; deleting the file itself ("m_1") drops the alias and, if unused, the bytes. */
  async deleteBlob(key) {
    const [base, suffix] = splitKey(key);
    if (!suffix) return db.forgetMedia([base]);
    const a = await aliasOf(base);
    // a proxy / waveform shared with other copies of the file stays while they use it
    if (a) return;
    await run('blobs', 'readwrite', (s) => s.delete(key));
  },
  /** Point a new media id at an existing one's file: a copy that takes no space. */
  async linkMedia(newId, fromId) {
    const a = await aliasOf(fromId);
    if (a) {
      await run('aliases', 'readwrite', (s) => s.put({ content: a.content, createdAt: Date.now() }, newId));
      announceStored(newId);
      return true;
    }
    // old per-copy storage: store it by content now (both ids end up on the one file)
    const blob = await db.getBlob(fromId);
    if (!blob) return false;
    await putContent(fromId, blob);
    return db.linkMedia(newId, fromId);
  },
  /** Drop media ids (their aliases, any old per-copy blobs) and files nothing else uses. */
  async forgetMedia(ids) {
    if (!ids.length) return;
    const contents = new Set();
    for (const id of ids) {
      const a = await aliasOf(id);
      if (a) contents.add(a.content);
    }
    await run(['blobs', 'aliases'], 'readwrite', ([blobs, aliases]) => {
      for (const id of ids) {
        aliases.delete(id);
        for (const suffix of ['', ':proxy', ':peaks']) blobs.delete(id + suffix);
      }
    });
    await dropIfUnused(contents);
  },
  /** Is this exact file already stored? (lets a download be skipped) */
  async hasContent(content) {
    const db = await open();
    return (await request(db.transaction('blobs').objectStore('blobs').getKey(content))) !== undefined;
  },

  async listTemplates() {
    const db = await open();
    return request(db.transaction('templates').objectStore('templates').getAll());
  },
  saveTemplate: (tpl) => run('templates', 'readwrite', (s) => s.put(tpl)),
  deleteTemplate: (id) => run('templates', 'readwrite', (s) => s.delete(id)),

  /** Ask the browser not to evict our data under storage pressure. */
  persist: () => navigator.storage?.persist?.().catch(() => false),
  estimate: () => navigator.storage?.estimate?.().catch(() => null),
};

/** Point a project document at new media ids (idMap: old id -> new id). */
export function remapMedia(doc, idMap) {
  for (const m of doc.media) if (idMap[m.id]) m.id = idMap[m.id];
  const remap = (clips) => {
    for (const c of clips) {
      if (c.mediaId && idMap[c.mediaId]) c.mediaId = idMap[c.mediaId];
      if (c.bgFill?.mediaId && idMap[c.bgFill.mediaId]) c.bgFill.mediaId = idMap[c.bgFill.mediaId];
      if (c.nested) remap(c.nested.clips);
    }
  };
  remap(doc.clips);
  for (const e of doc.comps || []) remap(e.nested.clips);
  for (const f of doc.fonts || []) if (f.mediaId && idMap[f.mediaId]) f.mediaId = idMap[f.mediaId];
  const cap = doc.captions;
  if (cap?.mediaId && idMap[cap.mediaId]) cap.mediaId = idMap[cap.mediaId];
  for (const o of cap?.others || []) if (o?.mediaId && idMap[o.mediaId]) o.mediaId = idMap[o.mediaId];
  return doc;
}

/**
 * A copy keeps its captions but not the link to the caption project: otherwise both would save
 * into the same one, and opening that project could land on the copy.
 */
export function unlinkCaptions(doc) {
  if (doc.captions) {
    doc.captions.capflowProjectId = null;
    for (const o of doc.captions.others || []) if (o) o.capflowProjectId = null;
  }
  if (doc.subtitleSource) doc.subtitleSource.capflowProjectId = null;
  return doc;
}

/** Copy a project. Its media get new ids pointing at the same stored files (no extra space). */
export async function duplicateProject(id, uid) {
  const doc = await db.getProject(id);
  if (!doc) return null;
  const copy = unlinkCaptions(structuredClone(doc));
  copy.id = uid('p_');
  copy.name = `${doc.name} (copy)`;
  copy.createdAt = copy.updatedAt = Date.now();
  const idMap = {};
  const blobIds = [...copy.media.map((m) => m.id), ...(copy.fonts || []).map((f) => f.mediaId).filter(Boolean)];
  for (const oldId of blobIds) {
    const newId = uid(oldId.startsWith('m_') ? 'm_' : 'font_');
    idMap[oldId] = newId;
    await db.linkMedia(newId, oldId);
  }
  remapMedia(copy, idMap);
  await db.saveProject(copy);
  return copy;
}

// ---- housekeeping ---------------------------------------------------------------------------

/** Every stored-file id a project (or template) document uses. */
export function mediaIdsOf(doc) {
  const ids = new Set();
  for (const m of doc?.media || []) if (m?.id) ids.add(m.id);
  for (const f of doc?.fonts || []) if (f?.mediaId) ids.add(f.mediaId);
  const walk = (clips) => {
    for (const c of clips || []) {
      if (c.mediaId) ids.add(c.mediaId);
      if (c.bgFill?.mediaId) ids.add(c.bgFill.mediaId);
      if (c.nested) walk(c.nested.clips);
    }
  };
  walk(doc?.clips);
  for (const e of doc?.comps || []) walk(e.nested?.clips);
  return [...ids];
}

/** Ids used by any saved project or template. */
async function referencedIds(extra = []) {
  const d = await open();
  const [projects, templates] = await Promise.all([
    request(d.transaction('projects').objectStore('projects').getAll()),
    request(d.transaction('templates').objectStore('templates').getAll()),
  ]);
  const ids = new Set(extra);
  for (const p of projects) for (const id of mediaIdsOf(p)) ids.add(id);
  for (const t of templates) for (const id of mediaIdsOf(t.doc)) ids.add(id);
  return ids;
}

const MEDIA_KEY = /^(m_|font_|bf_)/;
const idle = () => new Promise((r) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(() => r(), { timeout: 2000 }) : setTimeout(r, 50)));

/**
 * One-time move from per-copy storage: each old "m_…" blob is stored by content (duplicates
 * collapse into one file) and its proxy / waveform move with it. Runs a file at a time when idle.
 */
export async function migrate(onProgress) {
  const d = await open();
  const keys = await request(d.transaction('blobs').objectStore('blobs').getAllKeys());
  const old = keys.filter((k) => typeof k === 'string' && !k.includes(':') && MEDIA_KEY.test(k));
  let saved = 0;
  for (let i = 0; i < old.length; i++) {
    await idle();
    const id = old[i];
    const blob = await request(d.transaction('blobs').objectStore('blobs').get(id));
    if (!(blob instanceof Blob)) continue;
    const { content, reused } = await putContent(id, blob);
    if (reused) saved += blob.size;
    // move its proxy / waveform next to the content, unless the file already has them
    for (const suffix of [':proxy', ':peaks']) {
      const extra = await request(d.transaction('blobs').objectStore('blobs').get(id + suffix));
      if (extra === undefined) continue;
      const have = await request(d.transaction('blobs').objectStore('blobs').getKey(content + suffix));
      await run('blobs', 'readwrite', (st) => {
        if (have === undefined) st.put(extra, content + suffix);
        st.delete(id + suffix);
      });
    }
    onProgress?.((i + 1) / old.length);
  }
  return { files: old.length, saved };
}

/**
 * Remove stored files no project or template uses (kept for a grace period after import, so a
 * file added a moment ago is safe before its project is saved). `keep`: ids in use right now.
 * Under storage pressure (or `trim`), proxies and waveforms of files only used by projects that
 * haven't been opened for a while are dropped too: they're remade when needed.
 */
export async function maintain({ keep = [], grace = 6 * 3600e3, trim = false } = {}) {
  const d = await open();
  const used = await referencedIds(keep);
  const aliasKeys = await request(d.transaction('aliases').objectStore('aliases').getAllKeys());
  const aliasVals = await request(d.transaction('aliases').objectStore('aliases').getAll());
  const now = Date.now();
  const unused = aliasKeys.filter((id, i) => !used.has(id) && now - (aliasVals[i]?.createdAt || 0) > grace);
  const before = await storageUsed();
  if (unused.length) await db.forgetMedia(unused);

  // proxies / waveforms: regenerable, so the first thing to go when space is short
  const est = await db.estimate();
  const pressure = est?.quota ? est.usage / est.quota > 0.7 : false;
  let trimmed = 0;
  if (trim || pressure) {
    // keep proxies of files used by the open project and (unless asked to trim) recently edited ones
    const recent = new Set(keep);
    if (!trim) {
      const projects = await request(d.transaction('projects').objectStore('projects').getAll());
      for (const p of projects) if (now - (p.updatedAt || 0) < 14 * 86400e3) for (const id of mediaIdsOf(p)) recent.add(id);
    }
    const all = await request(d.transaction('aliases').objectStore('aliases').getAll());
    const allKeys = await request(d.transaction('aliases').objectStore('aliases').getAllKeys());
    const freshContent = new Set();
    allKeys.forEach((id, i) => recent.has(id) && freshContent.add(all[i].content));
    const keys = await request(d.transaction('blobs').objectStore('blobs').getAllKeys());
    const stale = keys.filter((k) => typeof k === 'string' && k.endsWith(':proxy') && !freshContent.has(splitKey(k)[0]));
    if (stale.length) {
      await run('blobs', 'readwrite', (st) => stale.forEach((k) => st.delete(k)));
      trimmed = stale.length;
    }
  }
  const after = await storageUsed();
  return { removed: unused.length, trimmed, freed: Math.max(0, before - after) };
}

async function storageUsed() {
  return (await db.estimate())?.usage || 0;
}

/** What the Studio keeps on this device: files, proxies, and how much space is shared. */
export async function storageReport() {
  const d = await open();
  const keys = await request(d.transaction('blobs').objectStore('blobs').getAllKeys());
  const aliases = await request(d.transaction('aliases').objectStore('aliases').getAll());
  const est = await db.estimate();
  return {
    files: keys.filter((k) => isContent(k) && !k.includes(':')).length,
    oldFiles: keys.filter((k) => typeof k === 'string' && !k.includes(':') && MEDIA_KEY.test(k)).length,
    proxies: keys.filter((k) => typeof k === 'string' && k.endsWith(':proxy')).length,
    uses: aliases.length,
    usage: est?.usage || 0,
    quota: est?.quota || 0,
  };
}

/** Videos the old caption editor kept in Cache Storage: nothing reads them any more. */
async function dropLegacyVideoCache() {
  try {
    if (typeof caches !== 'undefined') await caches.delete('capflow-editor-video-v1');
    localStorage.removeItem('capflow:video-cache-index');
  } catch {}
}

let maintenance = null;
/** Merge old copies and clear unused files, once per session, when the browser is idle. */
export function scheduleStorageMaintenance(keep = () => []) {
  if (maintenance || typeof window === 'undefined') return maintenance;
  maintenance = new Promise((r) => setTimeout(r, 8000))
    .then(dropLegacyVideoCache)
    .then(() => migrate())
    .then(() => maintain({ keep: keep() }))
    .catch((e) => console.warn('[studio] storage maintenance', e));
  return maintenance;
}
