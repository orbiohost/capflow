/*
 * The browser: what every platform falls back to. Hidden <input type=file>, <a download>, the
 * File System Access save dialog where the browser has it, the Web Share API, Screen Wake Lock,
 * navigator.vibrate and the Notification API.
 */

export const kind = 'web';

/** Pick files. Resolves File[] (empty when cancelled). */
export function pickFiles({ accept = '*', multiple = true } = {}) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    let done = false;
    const finish = (files) => {
      if (done) return;
      done = true;
      resolve(files);
    };
    input.onchange = () => finish([...(input.files || [])]);
    input.oncancel = () => finish([]);
    input.click();
  });
}

export function download(blob, name) {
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
 * Ask where to save before the slow part (the browser only allows the dialog straight after a
 * click). Resolves { name, write(blob) → { name, path?, written? } }, or null when the user cancels.
 * written: the file is on the disk; without it a download only started, and the blob is still being read.
 * types: [{ description, mime, ext: '.mp4' }]
 */
export async function chooseSaveTarget(fileName, { types = [] } = {}) {
  const fallback = { name: fileName, write: async (blob) => (download(blob, fileName), { name: fileName }) };
  if (typeof window.showSaveFilePicker !== 'function' || !types.length) return fallback;
  try {
    const handle = await window.showSaveFilePicker({
      suggestedName: fileName,
      types: types.map((t) => ({ description: t.description, accept: { [t.mime]: [t.ext] } })),
    });
    return {
      name: handle.name,
      async write(blob) {
        const out = await handle.createWritable();
        await out.write(blob);
        await out.close();
        return { name: handle.name, written: true };
      },
    };
  } catch (e) {
    if (e.name === 'AbortError') return null;
    return fallback;
  }
}

/** Save a finished file (a download in the browser). Resolves { name, path? } or null. */
export async function saveFile(blob, fileName, opts) {
  const target = await chooseSaveTarget(fileName, opts);
  return target ? target.write(blob) : null;
}

/** Hand a file to another app (the share sheet). False where sharing files isn't possible. */
export async function shareFile(blob, fileName, { title, text } = {}) {
  const file = new File([blob], fileName, { type: blob.type });
  if (!navigator.canShare?.({ files: [file] })) return false;
  try {
    await navigator.share({ files: [file], title: title || fileName, text });
    return true;
  } catch (e) {
    return e.name === 'AbortError' ? true : false;
  }
}

let wakeLock = null;
let wantAwake = 0;
const relock = () => {
  if (wantAwake && document.visibilityState === 'visible' && !wakeLock) keepAwake(true, true);
};

/**
 * Keep the screen on (during an export). Calls nest: keepAwake(true) twice needs keepAwake(false)
 * twice. The browser drops the lock when the tab is hidden; it's taken again on return.
 */
export async function keepAwake(on, retake = false) {
  if (!retake) wantAwake = Math.max(0, wantAwake + (on ? 1 : -1));
  if (wantAwake && !wakeLock) {
    try {
      wakeLock = await navigator.wakeLock?.request('screen');
      wakeLock?.addEventListener('release', () => (wakeLock = null));
      document.addEventListener('visibilitychange', relock);
    } catch {
      wakeLock = null; // refused (battery saver, hidden tab): only a nicety
    }
  } else if (!wantAwake && wakeLock) {
    document.removeEventListener('visibilitychange', relock);
    const lock = wakeLock;
    wakeLock = null;
    lock.release().catch(() => {});
  }
}

const VIBRATE = { light: 8, medium: 14, heavy: 24, success: [10, 40, 10], error: [30, 50, 30] };

/** A short buzz: 'light' | 'medium' | 'heavy' | 'success' | 'error', or milliseconds. */
export function haptic(type = 'light') {
  try {
    // browsers refuse (and log) vibration before the user has tapped the page
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    navigator.vibrate?.(typeof type === 'number' ? type : VIBRATE[type] ?? 8);
  } catch {
    // only a nicety
  }
}

/** Ask once (from a click) for permission to show system notifications. */
export async function requestNotifications() {
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'default') {
    try { await Notification.requestPermission(); } catch {}
  }
  return Notification.permission === 'granted';
}

/** A system notification, when the page isn't being looked at. */
export function notify(title, body, { tag, force = false } = {}) {
  if (!force && !document.hidden) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try { new Notification(title, { body, tag }); } catch {}
}

/** Open a link outside the editor (a new tab here, the system browser in the apps). */
export function openExternal(url) {
  window.open(url, '_blank', 'noopener');
}

/** Where a file lives on disk. The browser never says. */
export function getMediaPath(file) {
  return file?.path || null;
}

/** { usage, quota } in bytes, or null. */
export async function storageEstimate() {
  try {
    const { usage = 0, quota = 0 } = (await navigator.storage?.estimate?.()) || {};
    return { usage, quota, persisted: (await navigator.storage?.persisted?.()) || false };
  } catch {
    return null;
  }
}

/** Show a working notice while a long job runs with the app in the background (Android). */
export async function backgroundWork() {
  return { update() {}, done() {} };
}
