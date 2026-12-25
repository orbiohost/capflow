/*
 * The Android app (Capacitor). The shell loads the hosted editor; Capacitor's bridge puts the
 * native plugins on window.Capacitor.Plugins:
 *   App, Filesystem, Share, Haptics, StatusBar   official plugins
 *   Framity                                      ours (apps/mobile/android/.../FramityPlugin.java):
 *       saveToGallery (MediaStore), keepAwake / allowSleep, startWork / updateWork / stopWork
 *       (a foreground service, so an export keeps going with the screen off), notify
 */
import * as web from './web';

export const kind = 'capacitor';

const P = () => window.Capacitor?.Plugins || {};

export const pickFiles = web.pickFiles; // the WebView opens Android's own picker (Gallery, Files, camera)

const CHUNK = 6 * 1024 * 1024; // a multiple of 3, so the base64 pieces join cleanly

function base64Of(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Write a blob to the app's cache folder in pieces. Resolves its file:// uri. */
async function toCache(blob, fileName) {
  const { Filesystem } = P();
  const path = `exports/${Date.now()}_${fileName}`;
  for (let at = 0; at < Math.max(blob.size, 1); at += CHUNK) {
    const data = base64Of(new Uint8Array(await blob.slice(at, at + CHUNK).arrayBuffer()));
    if (at === 0) await Filesystem.writeFile({ path, data, directory: 'CACHE', recursive: true });
    else await Filesystem.appendFile({ path, data, directory: 'CACHE' });
  }
  const { uri } = await Filesystem.getUri({ path, directory: 'CACHE' });
  return { uri, path };
}

const dropCache = (path) => P().Filesystem?.deleteFile({ path, directory: 'CACHE' }).catch(() => {});

/**
 * Save a finished file: videos and pictures go to the Gallery (Movies/Framity, Pictures/Framity),
 * anything else to Downloads/Framity. Resolves { name, path } or null.
 */
export async function saveFile(blob, fileName) {
  const { uri, path } = await toCache(blob, fileName);
  try {
    const saved = await P().Framity.saveToGallery({ path: uri, name: fileName, mime: blob.type || 'application/octet-stream' });
    return { name: saved.name || fileName, path: saved.uri, where: saved.where, written: true };
  } finally {
    dropCache(path);
  }
}

/** There's no "where to save" dialog on Android: it always goes to the Gallery or Downloads. */
export async function chooseSaveTarget(fileName) {
  return { name: fileName, write: (blob) => saveFile(blob, fileName) };
}

export async function shareFile(blob, fileName, { title, text } = {}) {
  const { Share } = P();
  if (!Share) return false;
  const { uri } = await toCache(blob, fileName);
  try {
    await Share.share({ title: title || fileName, text, files: [uri], dialogTitle: title || 'Share' });
  } catch (e) {
    if (!/cancel/i.test(e?.message || '')) throw e;
  }
  return true; // the cached copy stays until the next clean-up: the other app may still be reading it
}

let awake = 0;
export async function keepAwake(on) {
  awake = Math.max(0, awake + (on ? 1 : -1));
  try {
    if (awake) await P().Framity.keepAwake();
    else await P().Framity.allowSleep();
  } catch {}
}

const IMPACT = { light: 'LIGHT', medium: 'MEDIUM', heavy: 'HEAVY' };
export function haptic(type = 'light') {
  const { Haptics } = P();
  if (!Haptics) return;
  if (type === 'success' || type === 'error') Haptics.notification({ type: type === 'success' ? 'SUCCESS' : 'ERROR' }).catch(() => {});
  else Haptics.impact({ style: IMPACT[type] || (type >= 20 ? 'HEAVY' : type >= 12 ? 'MEDIUM' : 'LIGHT') }).catch(() => {});
}

export async function requestNotifications() {
  try {
    const r = await P().Framity.requestPermissions();
    return r.notifications === 'granted';
  } catch {
    return false;
  }
}

export function notify(title, body, { force = false } = {}) {
  if (!force && !document.hidden) return;
  P().Framity?.notify({ title, body }).catch(() => {});
}

export function openExternal(url) {
  const abs = new URL(url, location.href);
  if (abs.origin === location.origin) return void (location.href = abs.href);
  // Capacitor sends links to other sites to the system browser
  window.open(abs.href, '_system');
}

export const getMediaPath = () => null;
export const storageEstimate = web.storageEstimate;

/**
 * A long job (an export) that has to keep going when the screen goes off: a foreground service
 * with a progress notification. Resolves an object with update(progress, text) and done().
 */
export async function backgroundWork(title) {
  const F = P().Framity;
  if (!F) return { update() {}, done() {} };
  try {
    await F.startWork({ title, text: 'Starting', progress: 0 });
  } catch {
    return { update() {}, done() {} };
  }
  let last = 0;
  return {
    update(progress, text) {
      const now = Date.now();
      if (now - last < 1000) return; // the notification needn't move faster than once a second
      last = now;
      F.updateWork({ title, text: text || '', progress: Math.round(progress * 100) }).catch(() => {});
    },
    done() {
      F.stopWork().catch(() => {});
    },
  };
}

/** Android's back button. fn() returns true when it handled it. */
export function onBackButton(fn) {
  const { App } = P();
  if (!App) return () => {};
  const sub = App.addListener('backButton', ({ canGoBack }) => {
    if (fn()) return;
    if (canGoBack) window.history.back();
    else App.minimizeApp?.().catch(() => App.exitApp());
  });
  return () => Promise.resolve(sub).then((s) => s.remove());
}

export function setStatusBar({ dark = true, color = '#0b0d12' } = {}) {
  const { StatusBar } = P();
  if (!StatusBar) return;
  StatusBar.setStyle({ style: dark ? 'DARK' : 'LIGHT' }).catch(() => {});
  StatusBar.setBackgroundColor?.({ color }).catch(() => {});
}
