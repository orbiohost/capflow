/*
 * One interface for the browser, the Windows app (Tauri) and the Android app (Capacitor).
 * Editor code calls only this, never window.__TAURI__ / window.Capacitor directly.
 *
 *   pickFiles({ accept, multiple })             → File[]  (in the Windows app each has file.path)
 *   chooseSaveTarget(name, { types })           → { name, write(blob) } | null   (ask first, write later)
 *   saveFile(blob, name, { types })             → { name, path? } | null
 *   shareFile(blob, name, { title, text })      → true when handed to another app
 *   keepAwake(on)                               nesting: each true needs a false
 *   haptic('light' | 'medium' | 'heavy' | 'success' | 'error' | ms)
 *   requestNotifications() / notify(title, body, { force })
 *   openExternal(url)
 *   getMediaPath(file)                          → disk path or null
 *   storageEstimate()                           → { usage, quota, persisted } | null
 *   backgroundWork(title)                       → { update(progress, text), done() }
 *
 * The platform is worked out on first use (the shells inject their globals before the page runs).
 */
import * as web from './web';
import * as tauri from './tauri';
import * as capacitor from './capacitor';

let impl = null;

export function platformKind() {
  if (typeof window === 'undefined') return 'web';
  if (window.__TAURI__?.core) return 'tauri';
  if (window.Capacitor?.isNativePlatform?.()) return 'capacitor';
  return 'web';
}

function P() {
  if (!impl) impl = { web, tauri, capacitor }[platformKind()];
  return impl;
}

const call = (name) => (...args) => (P()[name] || web[name])(...args);

export const isApp = () => platformKind() !== 'web';
export const isDesktopApp = () => platformKind() === 'tauri';
export const isAndroidApp = () => platformKind() === 'capacitor';

export const pickFiles = call('pickFiles');
export const chooseSaveTarget = call('chooseSaveTarget');
export const saveFile = call('saveFile');
export const shareFile = call('shareFile');
export const keepAwake = call('keepAwake');
export const haptic = call('haptic');
export const requestNotifications = call('requestNotifications');
export const notify = call('notify');
export const openExternal = call('openExternal');
export const getMediaPath = call('getMediaPath');
export const storageEstimate = call('storageEstimate');
export const backgroundWork = call('backgroundWork');
/** Start a browser download (the browser only; the apps save through saveFile). */
export const download = web.download;

/** Platform-only extras (menus, back button…), or null on other platforms. */
export const desktop = () => (platformKind() === 'tauri' ? tauri : null);
export const android = () => (platformKind() === 'capacitor' ? capacitor : null);
