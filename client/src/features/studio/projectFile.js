/*
 * Project files (.framity): a whole Studio project in one file, to keep on a device, move to
 * another computer or hand to someone else. Inside it is a plain zip whose single folder is
 * named after the project:
 *
 *   My Project/
 *     project.json        the edit (format, version, the project document, where each file is)
 *     thumbnail.jpg
 *     README.txt
 *     Media/Video/...  Media/Audio/...  Media/Images/...  Media/Other/...
 *     Fonts/...
 *
 * Opening one makes a new project (new ids for it and its files), so it never overwrites or
 * clashes with a project already on this device or in the account.
 */
import { db, remapMedia, unlinkCaptions } from './db';
import { uid } from './model';
import { readZip, writeZip } from './engine/zip';

export const PROJECT_EXT = '.framity';
// files saved before the rename to Framity (.capflow) still open
const OLD_EXT = '.capflow';
export const PROJECT_ACCEPT = `${PROJECT_EXT},${OLD_EXT},application/zip`;
export const PROJECT_MIME = 'application/x-framity-project';
const FORMAT = 'framity-project';
const OLD_FORMAT = 'capflow-project';
const VERSION = 1;

const FOLDERS = { video: 'Media/Video', audio: 'Media/Audio', image: 'Media/Images', gif: 'Media/Images', lottie: 'Media/Animations' };

/** A name that is safe as a file or folder name on Windows, macOS and Linux. */
export function safeFileName(name, fallback = 'Untitled project') {
  const clean = String(name || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 80);
  return clean || fallback;
}

const extOf = (name, mime) => {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name || '');
  if (m) return m[1].toLowerCase();
  return { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }[mime] || 'bin';
};

function dataUrlToBlob(url) {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/.exec(url || '');
  if (!m) return null;
  const bytes = m[2] ? Uint8Array.from(atob(m[3]), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(m[3]));
  return new Blob([bytes], { type: m[1] || 'application/octet-stream' });
}

/** What a project file would hold: its files, how big, and which are not on this device. */
export async function planProjectFile(doc) {
  const files = [];
  const missing = [];
  for (const m of doc.media || []) {
    const blob = await db.getBlob(m.id);
    if (blob) files.push({ id: m.id, name: m.name, folder: FOLDERS[m.type] || 'Media/Other', mime: m.mime, blob: blob instanceof Blob ? blob : new Blob([blob], { type: m.mime }) });
    else missing.push(m.name || m.id);
  }
  for (const f of doc.fonts || []) {
    if (!f.mediaId) continue;
    const blob = await db.getBlob(f.mediaId);
    if (blob) files.push({ id: f.mediaId, name: `${f.family}.${extOf(blob.name, blob.type) === 'bin' ? 'ttf' : extOf(blob.name, blob.type)}`, folder: 'Fonts', mime: blob.type, blob: blob instanceof Blob ? blob : new Blob([blob]) });
    else missing.push(f.family);
  }
  return { files, missing, bytes: files.reduce((n, f) => n + f.blob.size, 0) };
}

/** Build the .framity file. withMedia: false keeps only the edit (a small file). */
export async function buildProjectFile(doc, { withMedia = true, onProgress, signal } = {}) {
  const root = safeFileName(doc.name);
  const plan = withMedia ? await planProjectFile(doc) : { files: [], missing: [] };
  const paths = {};
  const used = new Set();
  const entries = [{ path: `${root}/` }];
  const folders = new Set();
  for (const f of plan.files) {
    // keep the file's own name; number it when two share one
    const base = safeFileName(f.name.replace(/\.[^.]+$/, ''), 'file');
    const ext = extOf(f.name, f.mime);
    let rel = `${f.folder}/${base}.${ext}`;
    for (let n = 2; used.has(rel.toLowerCase()); n++) rel = `${f.folder}/${base} (${n}).${ext}`;
    used.add(rel.toLowerCase());
    paths[f.id] = rel;
    f.folder.split('/').reduce((acc, part) => {
      const dir = acc ? `${acc}/${part}` : part;
      folders.add(dir);
      return dir;
    }, '');
  }
  for (const dir of [...folders].sort()) entries.push({ path: `${root}/${dir}/` });

  const { thumb, ...rest } = doc;
  const manifest = {
    format: FORMAT,
    version: VERSION,
    app: 'Framity Studio',
    exportedAt: new Date().toISOString(),
    name: doc.name,
    files: paths,
    doc: rest,
  };
  entries.push({ path: `${root}/project.json`, blob: new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }) });
  const thumbBlob = dataUrlToBlob(thumb);
  if (thumbBlob) entries.push({ path: `${root}/thumbnail.jpg`, blob: thumbBlob });
  entries.push({
    path: `${root}/README.txt`,
    blob: new Blob([
      `${doc.name}\n\nA Framity Studio project${withMedia ? ' with its media' : ''}, saved ${new Date().toLocaleString()}.\n` +
        `To keep editing, open Framity, go to Home and choose "Open project file", then pick this .framity file.\n` +
        (withMedia ? '' : '\nThis copy holds only the edit. Videos, audio and images have to be added again.\n'),
    ], { type: 'text/plain' }),
  });
  for (const f of plan.files) entries.push({ path: `${root}/${paths[f.id]}`, blob: f.blob });

  const blob = await writeZip(entries, { onProgress, signal, type: PROJECT_MIME });
  return { blob, fileName: `${root}${PROJECT_EXT}`, missing: plan.missing };
}

/**
 * Ask where to save (where the browser can), before the slow part: the browser only allows the
 * save dialog straight after a click. Resolves to a writer, or null when the user cancels.
 */
export async function chooseSaveTarget(fileName) {
  if (typeof window.showSaveFilePicker !== 'function') {
    return { write: (blob) => download(blob, fileName), name: fileName };
  }
  try {
    const handle = await window.showSaveFilePicker({
      suggestedName: fileName,
      types: [{ description: 'Framity project', accept: { [PROJECT_MIME]: [PROJECT_EXT] } }],
    });
    return {
      name: handle.name,
      async write(blob) {
        const out = await handle.createWritable();
        await out.write(blob);
        await out.close();
      },
    };
  } catch (e) {
    if (e.name === 'AbortError') return null;
    return { write: (blob) => download(blob, fileName), name: fileName };
  }
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
}

/**
 * Open a .framity file as a new project on this device. onProgress(label, fraction).
 * Resolves to { id, name, missing } (missing: files the project uses that the file didn't hold).
 */
export async function importProjectFile(file, onProgress) {
  onProgress?.('Reading project file', 0);
  const entries = await readZip(file);
  const manifestEntry = entries.find((e) => /^[^/]+\/project\.json$/.test(e.path)) || entries.find((e) => e.path === 'project.json');
  if (!manifestEntry) throw new Error('This file has no Framity project in it.');
  let manifest;
  try {
    manifest = JSON.parse(await (await manifestEntry.blob()).text());
  } catch {
    throw new Error('The project in this file is damaged.');
  }
  if ((manifest.format !== FORMAT && manifest.format !== OLD_FORMAT) || !manifest.doc?.clips) throw new Error('This file has no Framity project in it.');
  if (manifest.version > VERSION) throw new Error('This project was saved by a newer version of Framity. Reload the page and try again.');

  const root = manifestEntry.path.includes('/') ? manifestEntry.path.slice(0, manifestEntry.path.indexOf('/') + 1) : '';
  const byPath = new Map(entries.map((e) => [e.path, e]));
  const doc = unlinkCaptions(structuredClone(manifest.doc));
  doc.folders ||= [];
  doc.fonts ||= [];
  doc.luts ||= [];
  doc.markers ||= [];

  // new ids, so nothing clashes with projects already here
  const idMap = {};
  const missing = [];
  const wanted = [...doc.media.map((m) => [m.id, m.mime, m.name]), ...doc.fonts.filter((f) => f.mediaId).map((f) => [f.mediaId, '', f.family])];
  const total = wanted.reduce((n, [id]) => n + (byPath.get(root + manifest.files?.[id])?.size || 0), 0) || 1;
  let done = 0;
  for (const [oldId, mime, label] of wanted) {
    const entry = byPath.get(root + manifest.files?.[oldId]);
    const newId = uid(oldId.startsWith('m_') ? 'm_' : 'font_');
    idMap[oldId] = newId;
    if (!entry) {
      missing.push(label);
      continue;
    }
    onProgress?.(`Adding ${label}`, done / total);
    await db.putBlob(newId, await entry.blob(mime || ''));
    done += entry.size;
  }
  remapMedia(doc, idMap);
  // proxies are made again on this device when needed
  for (const m of doc.media) if (m.proxy && m.proxy !== 'none') m.proxy = 'none';

  const thumbEntry = byPath.get(`${root}thumbnail.jpg`);
  if (thumbEntry) {
    const blob = await thumbEntry.blob('image/jpeg');
    doc.thumb = await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => resolve(null);
      r.readAsDataURL(blob);
    });
  }

  const now = Date.now();
  doc.id = uid('p_');
  doc.name = manifest.name || doc.name || file.name.replace(/\.[^.]+$/, '');
  doc.createdAt = now;
  doc.updatedAt = now;
  await db.saveProject(doc);
  onProgress?.('Done', 1);
  return { id: doc.id, name: doc.name, missing };
}

export const isProjectFile = (file) => /\.(framity|capflow)$/i.test(file?.name || '');
