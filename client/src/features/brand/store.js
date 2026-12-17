'use client';

/*
 * Brand kits and the editor library (saved colours, favourite fonts), shared by the Brand kit
 * page, the Studio and the caption editor. Kept in the account so every device sees the same;
 * a copy in localStorage shows them instantly and when offline. Edits apply here at once and
 * are saved to the server shortly after.
 */
import { create } from 'zustand';
import { api } from '@/lib/api';
import { sendToS3 } from '@/features/dashboard/api';

const CACHE_KEY = 'capflow:brand';
const RECENT_KEY = 'capflow:recent-colors';
const SAVE_DELAY = 600;

const EMPTY_LIBRARY = { savedColors: [], favoriteFonts: [], savedGradients: [] };
export const emptyKitData = () => ({ colors: [], fonts: [], logos: [], texts: [] });

function readCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
  } catch {
    return null;
  }
}
function writeCache({ kits, assets, library }) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ kits, assets, library }));
  } catch {}
}

const timers = new Map();
/** Run fn once things have been quiet for a moment (one save per kit / library). */
function later(key, fn) {
  clearTimeout(timers.get(key));
  timers.set(key, setTimeout(() => {
    timers.delete(key);
    fn();
  }, SAVE_DELAY));
}

let loading = null;

export const useBrand = create((set, get) => ({
  status: 'idle', // idle | loading | ready | signedOut | error
  kits: [],
  assets: [],
  library: EMPTY_LIBRARY,
  saving: 0,

  /** Load once per page (pass force to reload). Shows the cached copy straight away. */
  load(force = false) {
    if (loading && !force) return loading;
    if (get().status === 'ready' && !force) return Promise.resolve();
    const cached = typeof window !== 'undefined' && readCache();
    if (cached && get().status === 'idle') set({ ...cached, library: { ...EMPTY_LIBRARY, ...cached.library } });
    set((s) => ({ status: s.status === 'ready' ? 'ready' : 'loading' }));
    loading = api('/api/brand')
      .then((data) => {
        set({ status: 'ready', kits: data.kits, assets: data.assets, library: { ...EMPTY_LIBRARY, ...data.library } });
        writeCache(get());
      })
      .catch((e) => set({ status: e.status === 401 ? 'signedOut' : 'error' }))
      .finally(() => (loading = null));
    return loading;
  },

  _persist(key, request) {
    writeCache(get());
    later(key, async () => {
      set((s) => ({ saving: s.saving + 1 }));
      try {
        await request();
      } catch (e) {
        console.warn('[brand] save failed', e);
      } finally {
        set((s) => ({ saving: s.saving - 1 }));
      }
    });
  },

  async createKit(name = 'My brand', data = emptyKitData()) {
    const { kit } = await api('/api/brand/kits', { method: 'POST', body: { name, data } });
    set((s) => ({ kits: [...s.kits, kit] }));
    writeCache(get());
    return kit;
  },

  /** Change a kit: patch is { name } or { data } or a function of the kit's data. */
  updateKit(id, patch) {
    const kit = get().kits.find((k) => k.id === id);
    if (!kit) return;
    const next = typeof patch === 'function' ? { ...kit, data: patch(structuredClone(kit.data)) } : { ...kit, ...patch };
    set((s) => ({ kits: s.kits.map((k) => (k.id === id ? next : k)) }));
    get()._persist(`kit:${id}`, () => {
      const latest = get().kits.find((k) => k.id === id);
      return latest && api(`/api/brand/kits/${id}`, { method: 'PUT', body: { name: latest.name, data: latest.data } });
    });
  },

  async deleteKit(id) {
    set((s) => ({ kits: s.kits.filter((k) => k.id !== id) }));
    writeCache(get());
    await api(`/api/brand/kits/${id}`, { method: 'DELETE' });
  },

  /** Upload a logo, image or font; resolves to the new asset. */
  async uploadAsset(file, kind, onProgress) {
    const dims = kind === 'font' ? {} : await imageSize(file);
    const start = await api('/api/brand/assets/start', { method: 'POST', body: { name: file.name, size: file.size, mime: file.type, kind } });
    await sendToS3(start.upload, file, ({ fraction }) => onProgress?.(fraction));
    const { asset } = await api('/api/brand/assets/finish', { method: 'POST', body: { token: start.token, ...dims } });
    set((s) => ({ assets: [...s.assets.filter((a) => a.id !== asset.id), asset] }));
    writeCache(get());
    return asset;
  },

  async deleteAsset(id) {
    set((s) => ({
      assets: s.assets.filter((a) => a.id !== id),
      kits: s.kits.map((k) => ({ ...k, data: { ...k.data, logos: (k.data.logos || []).filter((x) => x !== id), fonts: (k.data.fonts || []).filter((f) => f.assetId !== id) } })),
    }));
    writeCache(get());
    await api(`/api/brand/assets/${id}`, { method: 'DELETE' });
  },

  _library(change) {
    set((s) => ({ library: change(s.library) }));
    get()._persist('library', () => api('/api/brand/library', { method: 'PUT', body: get().library }));
  },
  toggleSavedColor(hex) {
    const c = normalizeHex(hex);
    if (!c) return;
    get()._library((l) => ({ ...l, savedColors: l.savedColors.includes(c) ? l.savedColors.filter((x) => x !== c) : [c, ...l.savedColors].slice(0, 60) }));
  },
  /** Gradients saved from the studio's gradient editor (newest first). */
  saveGradient(g) {
    const key = JSON.stringify(g);
    get()._library((l) => ({ ...l, savedGradients: [g, ...(l.savedGradients || []).filter((x) => JSON.stringify(x) !== key)].slice(0, 32) }));
  },
  removeSavedGradient(index) {
    get()._library((l) => ({ ...l, savedGradients: (l.savedGradients || []).filter((_, i) => i !== index) }));
  },
  toggleFavoriteFont(family) {
    get()._library((l) => ({ ...l, favoriteFonts: l.favoriteFonts.includes(family) ? l.favoriteFonts.filter((x) => x !== family) : [family, ...l.favoriteFonts].slice(0, 60) }));
  },
}));

/** Every brand colour across kits, once each: [{ hex, name, kit }] */
export function brandColors(kits) {
  const seen = new Set();
  const out = [];
  for (const k of kits) {
    for (const c of k.data.colors || []) {
      if (seen.has(c.hex)) continue;
      seen.add(c.hex);
      out.push({ ...c, kit: k.name });
    }
  }
  return out;
}
/** Gradients in the brand kits: [{ ...paint, kit }] */
export const brandGradients = (kits) => kits.flatMap((k) => (k.data.gradients || []).map((g) => ({ ...g, kit: k.name })));
export const brandFonts = (kits) => kits.flatMap((k) => (k.data.fonts || []).map((f) => ({ ...f, kit: k.name })));
export const brandTexts = (kits) => kits.flatMap((k) => (k.data.texts || []).map((t) => ({ ...t, kit: k.name, kitId: k.id })));

// ---- recent colours (this device only) ---------------------------------------------------------

export function recentColors() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
  } catch {
    return [];
  }
}
export function pushRecentColor(color) {
  const c = normalizeHex(color) || color;
  if (!c) return;
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([c, ...recentColors().filter((x) => x !== c)].slice(0, 12)));
  } catch {}
}

/** '#abc' / '#aabbcc' / '#aabbccdd' -> lower-case 6 or 8 digit hex, else null */
export function normalizeHex(v) {
  let h = String(v || '').trim().toLowerCase();
  if (!h.startsWith('#')) h = `#${h}`;
  if (/^#[0-9a-f]{3}$/.test(h)) h = `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}`;
  return /^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(h) ? h : null;
}

function imageSize(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth || undefined, height: img.naturalHeight || undefined });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      resolve({});
      URL.revokeObjectURL(url);
    };
    img.src = url;
  });
}
