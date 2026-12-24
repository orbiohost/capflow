/*
 * The converter's list of files. It lives outside the page, so work goes on while the user looks at
 * another page of the app. One file at a time: the device's encoder does one job best.
 */
import { create } from 'zustand';
import { backgroundWork, keepAwake, saveFile } from '@/features/platform';
import { DEFAULTS, TARGETS, formatOf } from './formats';

const PREFS = 'framity:converter';
let nextId = 1;

function savedSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS) || '{}');
    // (only settings that exist, so an older or damaged save can't break the page)
    return Object.fromEntries(Object.entries(DEFAULTS).map(([kind, d]) => {
      const own = Object.fromEntries(Object.entries(saved[kind] || {}).filter(([k, v]) => k in d && typeof v === typeof d[k]));
      if (!TARGETS[kind].includes(own.format)) delete own.format;
      return [kind, { ...d, ...own }];
    }));
  } catch {
    return DEFAULTS;
  }
}

export const useConverter = create(() => ({
  items: [], // { id, file, name, info, status, error, progress, trim, result, settings, startedAt, left }
  settings: DEFAULTS,
  loaded: false,
}));
const get = useConverter.getState, set = useConverter.setState;

export const loadSettings = () => !get().loaded && set({ settings: savedSettings(), loaded: true });
export function change(kind, fields) {
  const settings = { ...get().settings, [kind]: { ...get().settings[kind], ...fields } };
  set({ settings });
  try {
    localStorage.setItem(PREFS, JSON.stringify(settings));
  } catch {}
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
  return { ...i, status: 'waiting', error: null, progress: 0, result: null, left: null, settings: { ...settings[i.info.kind] } };
}

async function drop(item) {
  if (item?.result) (await engine()).forget(item.result.blob);
}

const warn = (e) => {
  e.preventDefault();
  e.returnValue = '';
};

async function work() {
  if (busy) return;
  busy = true;
  window.addEventListener('beforeunload', warn);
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
        if (itemOf(item.id)) patch(item.id, { status: 'done', progress: 1, result: { blob, size: blob.size, name: freeName(item), seconds: (performance.now() - t0) / 1000 } });
        else (await engine()).forget(blob);
      } catch (e) {
        if (e.name !== 'AbortError') console.warn('[converter]', e);
        patch(item.id, e.name === 'AbortError' ? { status: 'ready', settings: null, progress: 0 } : { status: 'failed', error: said(e) });
      }
    }
  } finally {
    current = null;
    busy = false;
    window.removeEventListener('beforeunload', warn);
    keepAwake(false);
    notice?.done?.();
  }
}

/** Our own messages are written for people; what a browser throws is not. */
function said(e) {
  if (e.name === 'QuotaExceededError') return 'There is not enough free room on this device for the result.';
  if (e.constructor === Error && /[.!]$/.test(e.message)) return e.message;
  return 'This file could not be converted on this device. Try another format, codec or size.';
}

/** holiday.mov -> holiday.mp4, and holiday (2).mp4 when that is taken in the list. */
function freeName(item) {
  const { ext } = formatOf(item.settings.format);
  const base = item.name.replace(/\.[a-z0-9]{1,5}$/i, '') || 'file';
  const taken = new Set(get().items.filter((i) => i.id !== item.id && i.result).map((i) => i.result.name.toLowerCase()));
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
  patch(id, { status: 'ready', result: null, settings: null, error: null, progress: 0 });
}

export function remove(id) {
  const item = itemOf(id);
  cancel(id);
  set((s) => ({ items: s.items.filter((i) => i.id !== id) }));
  drop(item);
}
export const removeDone = () => get().items.filter((i) => i.status === 'done').forEach((i) => remove(i.id));

export const save = (item) => saveFile(item.result.blob, item.result.name);

// dev-only handle for the browser console and smoke tests
if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') engine().then((m) => (window.__converter = { ...m, store: useConverter, addFiles, start, change, saveAll }));

/** Several finished files as one zip. */
export async function saveAll() {
  const done = get().items.filter((i) => i.status === 'done');
  if (done.length === 1) return save(done[0]);
  const { writeZip } = await import('@/features/studio/engine/zip');
  return saveFile(await writeZip(done.map((i) => ({ path: i.result.name, blob: i.result.blob }))), 'Converted files.zip');
}
