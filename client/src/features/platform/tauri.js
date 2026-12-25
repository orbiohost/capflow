/*
 * The Windows app (Tauri 2, WebView2). The shell loads the hosted editor and exposes a few
 * commands of its own (apps/desktop/src-tauri/src/files.rs): native open / save dialogs and file
 * reads and writes, limited to paths the user chose in a dialog or opened from Explorer. Anything
 * not covered here falls back to the browser version.
 */
import * as web from './web';

export const kind = 'tauri';

const T = () => window.__TAURI__;
const invoke = (cmd, args, opts) => T().core.invoke(cmd, args, opts);

/** "video/*,.framity" → dialog filters ({ name, extensions }). */
const MEDIA_EXT = {
  'video/*': ['mp4', 'mov', 'webm', 'mkv', 'm4v', 'avi'],
  'audio/*': ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus'],
  'image/*': ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif', 'bmp'],
};
function filtersOf(accept) {
  if (!accept || accept === '*') return [];
  const exts = new Set();
  for (const part of accept.split(',').map((s) => s.trim().toLowerCase())) {
    if (MEDIA_EXT[part]) MEDIA_EXT[part].forEach((e) => exts.add(e));
    else if (part.startsWith('.')) exts.add(part.slice(1));
    else if (part === 'application/zip') exts.add('zip');
    else if (part === 'application/json') exts.add('json');
  }
  return exts.size ? [{ name: 'Supported files', extensions: [...exts] }] : [];
}

const MIME = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', flac: 'audio/flac', opus: 'audio/opus',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp',
  json: 'application/json', zip: 'application/zip', framity: 'application/x-framity-project', capflow: 'application/x-framity-project',
  ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2', cube: 'text/plain', srt: 'text/plain', vtt: 'text/vtt',
};
const mimeOf = (name) => MIME[(/\.([^.]+)$/.exec(name)?.[1] || '').toLowerCase()] || '';
const baseName = (p) => p.split(/[\\/]/).pop();

/** Read a file the user picked or opened, as a File that knows its disk path (file.path). */
export async function readPath(path) {
  const data = await invoke('read_file', { path });
  const bytes = data instanceof ArrayBuffer ? data : new Uint8Array(data).buffer;
  const name = baseName(path);
  const file = new File([bytes], name, { type: mimeOf(name) });
  Object.defineProperty(file, 'path', { value: path, enumerable: true });
  return file;
}

export async function pickFiles({ accept = '*', multiple = true } = {}) {
  const paths = await invoke('pick_files', { filters: filtersOf(accept), multiple });
  const files = [];
  for (const p of paths || []) {
    try {
      files.push(await readPath(p));
    } catch (e) {
      console.warn('Could not read', p, e);
    }
  }
  return files;
}

const CHUNK = 8 * 1024 * 1024;

/** Write a blob to a path the user chose, in pieces (big exports stay out of one IPC message). */
async function writePath(path, blob) {
  if (!blob.size) return invoke('write_chunk', new Uint8Array(0), { headers: { 'x-path': encodeURIComponent(path), 'x-append': '0' } });
  for (let at = 0; at < blob.size; at += CHUNK) {
    const part = new Uint8Array(await blob.slice(at, at + CHUNK).arrayBuffer());
    await invoke('write_chunk', part, { headers: { 'x-path': encodeURIComponent(path), 'x-append': at ? '1' : '0' } });
  }
}

export async function chooseSaveTarget(fileName, { types = [] } = {}) {
  const filters = types.map((t) => ({ name: t.description, extensions: [t.ext.replace(/^\./, '')] }));
  const path = await invoke('choose_save_path', { defaultName: fileName, filters });
  if (!path) return null;
  return {
    name: baseName(path),
    path,
    async write(blob) {
      await writePath(path, blob);
      return { name: baseName(path), path, written: true };
    },
  };
}

export async function saveFile(blob, fileName, opts) {
  const target = await chooseSaveTarget(fileName, opts);
  return target ? target.write(blob) : null;
}

/** Show a saved file in Explorer. */
export function revealFile(path) {
  return invoke('reveal_file', { path }).catch(() => {});
}

export async function shareFile() {
  return false; // no share sheet on Windows: the caller saves instead
}

export const keepAwake = web.keepAwake;
export const haptic = () => {};

export async function requestNotifications() {
  try {
    if (await invoke('plugin:notification|is_permission_granted')) return true;
    return (await invoke('plugin:notification|request_permission')) === 'granted';
  } catch {
    return false;
  }
}

export function notify(title, body, { force = false } = {}) {
  if (!force && !document.hidden && document.hasFocus()) return;
  invoke('plugin:notification|notify', { options: { title, body } }).catch(() => web.notify(title, body, { force: true }));
}

export function openExternal(url) {
  const abs = new URL(url, location.href);
  // our own pages stay in the app window
  if (abs.origin === location.origin) return void window.open(abs.href, '_blank');
  invoke('plugin:opener|open_url', { url: abs.href }).catch(() => web.openExternal(abs.href));
}

export const getMediaPath = (file) => file?.path || null;
export const storageEstimate = web.storageEstimate;
export const backgroundWork = web.backgroundWork;

/** Listen to an app event (menu clicks, files opened from Explorer). Returns the unlisten. */
export function listen(event, fn) {
  let off = null;
  let gone = false;
  T()
    .event.listen(event, (e) => fn(e.payload))
    .then((u) => (gone ? u() : (off = u)));
  return () => {
    gone = true;
    off?.();
  };
}

/**
 * The Video downloader run on this PC (apps/desktop/src-tauri/src/downloader.rs): yt-dlp and FFmpeg
 * on the user's own connection, saving where they choose. An app older than 1.4 has none of this:
 * available() is then false.
 */
export const localDownloader = {
  async available() {
    try {
      await invoke('dl_tools');
      return true;
    } catch {
      return false;
    }
  },
  /** { ready }: yt-dlp and FFmpeg are on this PC */
  tools: () => invoke('dl_tools'),
  /** fetch them (first use); progress as onSetup({ step, done, total }) */
  setup: () => invoke('dl_setup'),
  probe: (url) => invoke('dl_probe', { url }),
  start: (id, url, format, path) => invoke('dl_start', { id, url, format, path }),
  cancel: (id) => invoke('dl_cancel', { id }),
  /** ({ id, fraction } | { id, done } | { id, error } | { id, cancelled }) => void; returns the unlisten */
  onProgress: (fn) => listen('dl-progress', fn),
  onSetup: (fn) => listen('dl-setup', fn),
};

/** Files the app was started with (double-clicked .framity files), once. */
export function takeOpenedFiles() {
  return invoke('take_opened_files').catch(() => []);
}

