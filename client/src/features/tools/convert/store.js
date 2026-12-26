/*
 * The converter's list of files. It lives outside the page, so work goes on while the user looks at
 * another page of the app. One file at a time: the device's encoder does one job best. Uploads have a
 * line of their own, so the next file is converted while the last one goes to Storage.
 *
 * status: reading | unreadable | ready | waiting | working | failed | done | saving. A finished file has a
 * `result` until its temporary copy is deleted; `saved` says where it went.
 */
import { create } from 'zustand';
import { notifyUsageChanged } from '@/components/AuthProvider';
import { backgroundWork, chooseSaveTarget, isAndroidApp, keepAwake, saveFile } from '@/features/platform';
import { isStorageFull } from '@/lib/api';
import { DEFAULTS, TARGETS, formatOf } from './formats';
import { storageApi } from '@/features/storage/api';
import { DEVICE, openPlace } from './places';

const PREFS = 'framity:converter';
let nextId = 1;

/** The settings used last. The editor's own import keeps them under another key, with other usual formats. */
export function savedSettings(key = PREFS, usual = {}) {
  const start = Object.fromEntries(Object.entries(DEFAULTS).map(([kind, d]) => [kind, { ...d, ...usual[kind] }]));
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    // (only settings that exist, so an older or damaged save can't break the page)
    return Object.fromEntries(Object.entries(start).map(([kind, d]) => {
      const own = Object.fromEntries(Object.entries(saved[kind] || {}).filter(([k, v]) => k in d && typeof v === typeof d[k]));
      if (!TARGETS[kind].includes(own.format)) delete own.format;
      return [kind, { ...d, ...own }];
    }));
  } catch {
    return start;
  }
}
export function keepSettings(settings, key = PREFS) {
  try {
    localStorage.setItem(key, JSON.stringify(settings));
  } catch {}
}

export const useConverter = create(() => ({
  items: [], // { id, file, name, info, status, error, progress, trim, result, settings, left, saved, saveError }
  settings: DEFAULTS,
  saveTo: DEVICE, // where files go when they are ready (places.js)
  tidy: true, // delete the temporary copy once a file is saved
  loaded: false,
}));
const get = useConverter.getState, set = useConverter.setState;

export function loadSettings() {
  if (get().loaded) return;
  set({ settings: savedSettings(), loaded: true, ...savedPlace() });
  import('@/features/studio/media').then((m) => m.sweepTemp()).catch(() => {});
}

const PLACE = 'framity:converter:save';
function savedPlace() {
  try {
    const { folder, tidy } = JSON.parse(localStorage.getItem(PLACE) || '{}');
    return { tidy: tidy !== false, saveTo: typeof folder === 'string' && folder ? { place: 'storage', id: null, name: folder } : DEVICE };
  } catch {
    return {};
  }
}
function keepPlace() {
  const { saveTo, tidy } = get();
  try {
    // (a project is for today's work, so it isn't remembered; a folder is found again by its name)
    localStorage.setItem(PLACE, JSON.stringify({ tidy, folder: saveTo.place === 'storage' ? saveTo.name : null }));
  } catch {}
}
export function setSaveTo(saveTo) {
  set({ saveTo });
  keepPlace();
}
export function setTidy(tidy) {
  set({ tidy });
  keepPlace();
}

export function change(kind, fields) {
  const settings = { ...get().settings, [kind]: { ...get().settings[kind], ...fields } };
  set({ settings });
  keepSettings(settings);
}

const itemOf = (id) => get().items.find((i) => i.id === id);
const patch = (id, fields) => set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, ...fields } : i)) }));
const engine = () => import('./convert');

/** The settings a file will be made with (a finished one: was made with). */
export const settingsFor = (item, settings) => item.settings || settings[item.info?.kind || 'video'];

let reading = Promise.resolve();
export function addFiles(files) {
  const items = files.map((file) => ({ id: nextId++, file, name: file.name, info: null, status: 'reading', progress: 0, trim: null }));
  set((s) => ({ items: [...s.items, ...items] }));
  // one after the other: twenty large files opened at once would stall a phone
  for (const { id, file } of items) {
    reading = reading.then(async () => {
      if (!itemOf(id)) return;
      try {
        const info = await (await engine()).inspect(file);
        patch(id, { info, status: 'ready' });
      } catch (e) {
        patch(id, { status: 'unreadable', error: e.message || 'This file could not be read.' });
      }
    });
  }
}

export const setTrim = (id, trim) => patch(id, { trim });

let current = null; // { id, stop }
let busy = false;

export function start(ids) {
  set((s) => ({ items: s.items.map((i) => (ids.includes(i.id) && ['ready', 'failed', 'done'].includes(i.status) ? { ...queued(i, s.settings) } : i)) }));
  work();
}
function queued(i, settings) {
  drop(i);
  return { ...i, status: 'waiting', error: null, progress: 0, result: null, saved: null, saveError: null, left: null, settings: { ...settings[i.info.kind] } };
}

async function drop(item) {
  if (item?.result) (await engine()).forget(item.result.blob);
}

const warn = (e) => {
  e.preventDefault();
  e.returnValue = '';
};

// closing the tab now would lose work: converting, or an upload
let holds = 0;
function holdTab(on) {
  holds += on ? 1 : -1;
  if (holds) window.addEventListener('beforeunload', warn);
  else window.removeEventListener('beforeunload', warn);
}

async function work() {
  if (busy) return;
  busy = true;
  holdTab(true);
  keepAwake(true);
  const notice = await backgroundWork('Converting').catch(() => null);
  try {
    for (;;) {
      const item = get().items.find((i) => i.status === 'waiting');
      if (!item) break;
      const stop = new AbortController();
      current = { id: item.id, stop };
      const t0 = performance.now();
      patch(item.id, { status: 'working' });
      let shown = 0;
      try {
        const blob = await (await engine()).convert(item.file, {
          info: item.info, settings: item.settings, trim: item.trim, signal: stop.signal,
          onProgress: (p) => {
            const now = performance.now();
            if (now - shown < 200) return;
            shown = now;
            const spent = (now - t0) / 1000;
            patch(item.id, { progress: Math.min(1, p), left: p > 0.03 && spent > 2 ? (spent / p) * (1 - p) : null });
            notice?.update?.(p);
          },
        });
        if (itemOf(item.id)) {
          const { saveTo } = get();
          patch(item.id, { status: 'done', progress: 1, result: { blob, size: blob.size, name: freeName(item), at: Date.now() } });
          // (a browser saves to the device only after a click, so that waits for one)
          if (saveTo.place !== 'device') send([item.id], saveTo);
        } else (await engine()).forget(blob);
      } catch (e) {
        if (e.name !== 'AbortError') console.warn('[converter]', e);
        patch(item.id, e.name === 'AbortError' ? { status: 'ready', settings: null, progress: 0 } : { status: 'failed', error: said(e) });
      }
    }
  } finally {
    current = null;
    busy = false;
    holdTab(false);
    keepAwake(false);
    notice?.done?.();
  }
}

/** Our own messages are written for people; what a browser throws is not. */
export function said(e) {
  if (e.name === 'QuotaExceededError') return 'There is not enough free room on this device for the result. Save and clear finished files first.';
  if (e.constructor === Error && /[.!]$/.test(e.message)) return e.message;
  return 'This file could not be converted on this device. Try another format, codec or size.';
}

/** holiday.mov -> holiday.mp4, and holiday (2).mp4 when that is taken in the list. */
function freeName(item) {
  const { ext } = formatOf(item.settings.format);
  const base = item.name.replace(/\.[a-z0-9]{1,5}$/i, '') || 'file';
  const taken = new Set(get().items.filter((i) => i.id !== item.id && (i.result || i.savedName)).map((i) => (i.result?.name || i.savedName).toLowerCase()));
  for (let n = 1; ; n++) {
    const name = `${base}${n > 1 ? ` (${n})` : ''}.${ext}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/** Stop a file that is being made, or take it out of the queue. */
export function cancel(id) {
  if (current?.id === id) current.stop.abort();
  else if (itemOf(id)?.status === 'waiting') patch(id, { status: 'ready', settings: null });
}
export const cancelAll = () => get().items.filter((i) => ['waiting', 'working'].includes(i.status)).forEach((i) => cancel(i.id));

/** A finished file goes back to "ready", to be made again with other settings. */
export function again(id) {
  drop(itemOf(id));
  patch(id, { status: 'ready', result: null, saved: null, saveError: null, settings: null, error: null, progress: 0 });
}

export function remove(id) {
  const item = itemOf(id);
  cancel(id);
  sending.get(id)?.abort();
  set((s) => ({ items: s.items.filter((i) => i.id !== id) }));
  drop(item);
}
export const removeDone = () => get().items.filter((i) => i.status === 'done').forEach((i) => remove(i.id));

// ---- saving -----------------------------------------------------------------------------------------

/** Files that are made and still here. */
export const unsaved = (items) => items.filter((i) => i.status === 'done' && i.result);

/** It is safe somewhere else now: note where, and delete the temporary copy. */
async function saved(id, where) {
  const item = itemOf(id);
  if (!item) return;
  const tidy = get().tidy && !where.unsure;
  patch(id, { status: 'done', saveError: null, saved: where, ...(tidy ? { result: null, savedSize: item.result.size, savedName: item.result.name } : {}) });
  if (tidy) await drop(item);
  else if (get().tidy) {
    // an ordinary download doesn't say when it is finished: until then the browser reads the copy
    setTimeout(() => {
      const now = itemOf(id);
      if (now?.result?.blob === item.result.blob && now.status === 'done' && get().tidy) saved(id, { ...where, unsure: false });
    }, 5 * 60_000);
  }
}

/** Save finished files on this device. Has to start from a click. */
export async function saveToDevice(ids) {
  const items = unsaved(get().items).filter((i) => ids.includes(i.id));
  if (!items.length) return;
  const done = (list, out) => Promise.all(list.map((i) => saved(i.id, { place: 'device', name: out.where || (items.length > 1 && !isAndroidApp() ? out.name : 'this device'), unsure: !out.written })));
  if (items.length === 1 || isAndroidApp()) {
    // (Android has no window to choose a place: each file goes to the Gallery on its own)
    for (const item of items) {
      const f = formatOf(item.settings.format);
      const out = await saveFile(item.result.blob, item.result.name, { types: [{ description: f.name, mime: f.mime, ext: `.${f.ext}` }] });
      if (out) await done([item], out);
    }
    return;
  }
  // the window first: browsers only show it right after the click
  const target = await chooseSaveTarget('Converted files.zip', { types: [{ description: 'Zip file', mime: 'application/zip', ext: '.zip' }] });
  if (!target) return;
  const { writeZip } = await import('@/features/studio/engine/zip');
  await done(items, await target.write(await writeZip(items.map((i) => ({ path: i.result.name, blob: i.result.blob })))));
}

const sending = new Map(); // id -> AbortController of a file on its way (or waiting) to Storage
let line = Promise.resolve();

/** Send finished files to Storage or a project, one after the other. */
export function send(ids, place) {
  const items = unsaved(get().items).filter((i) => ids.includes(i.id)).map(({ id }) => ({ id, stop: new AbortController() }));
  if (!items.length) return;
  for (const { id, stop } of items) {
    sending.set(id, stop);
    patch(id, { status: 'saving', saveError: null, saveProgress: 0, savingTo: place });
  }
  holdTab(true);
  line = line.then(async () => {
    keepAwake(true);
    try {
      // "new project" is made once, for the first file, and is then the place for the others
      const here = { place };
      for (const { id, stop } of items) if (!stop.signal.aborted) await sendOne(id, stop, here);
    } finally {
      holdTab(false);
      keepAwake(false);
      notifyUsageChanged();
    }
  });
}

async function sendOne(id, stop, here) {
  const item = itemOf(id);
  try {
    const wanted = here.place;
    const same = get().saveTo === wanted;
    const open = await openPlace(made.get(wanted) || wanted, item.info);
    if (!wanted.id) made.set(wanted, open.place);
    here.place = open.place;
    if (same && !wanted.id) setSaveTo(open.place);
    const { blob, name, at } = item.result;
    const file = new File([blob], name, { type: blob.type, lastModified: at });
    let shown = 0;
    await storageApi.upload(open.folderId, file, (p) => {
      if (p < 1 && performance.now() - shown < 150) return;
      shown = performance.now();
      patch(id, { saveProgress: p });
    }, stop.signal);
    await saved(id, { ...open.place, href: open.href });
  } catch (e) {
    if (stop.signal.aborted) return; // (cancelSend has put it back)
    console.warn('[converter]', e);
    patch(id, { status: 'done', saveError: { text: e.message || 'The file could not be saved.', full: isStorageFull(e), details: e.details, place: here.place } });
  } finally {
    if (sending.get(id) === stop) sending.delete(id);
  }
}
const made = new WeakMap(); // a place chosen as "new" -> what was made for it

export function cancelSend(id) {
  sending.get(id)?.abort();
  sending.delete(id);
  patch(id, { status: 'done', saveError: null });
}

/** Save finished files to a place, whichever kind it is. */
export const save = (ids, place) => (place.place === 'device' ? saveToDevice(ids) : send(ids, place));

// dev-only handle for the browser console and smoke tests
if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') engine().then((m) => (window.__converter = { ...m, store: useConverter, addFiles, start, change, save, setSaveTo }));
