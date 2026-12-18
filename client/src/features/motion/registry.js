/*
 * Published caption designs on the client. Loaded once from GET /api/designs and kept in
 * memory so the canvas renderer can find a design synchronously by the id stored in the
 * caption style (style.designId). The designer registers its draft here too, so its live
 * preview goes through the very same path as the Studio.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { BUILTIN_DESIGNS } from '@framity/shared';
import { api } from '@/lib/api';

// id -> { id, slug, name, description, category, tags, mood, version, design }
// The designs that ship with the app are always in here; galleries list those as templates.
const designs = new Map(BUILTIN_DESIGNS.map((d) => [d.id, d]));
const listeners = new Set();
let snapshot = [];
let loading = null;
let loadedAt = 0;

const emit = () => {
  snapshot = [...designs.values()].filter((d) => !d.draft && !d.builtin);
  listeners.forEach((l) => l());
};

/** Fetch the published designs (cached for 5 minutes unless forced). */
export function loadDesigns({ force = false } = {}) {
  if (!force && loading) return loading;
  if (!force && loadedAt && Date.now() - loadedAt < 5 * 60 * 1000) return Promise.resolve(snapshot);
  loading = api('/api/designs')
    .then(({ designs: list }) => {
      for (const [id, d] of designs) if (!d.draft && !d.builtin) designs.delete(id);
      for (const d of list || []) designs.set(d.id, d);
      loadedAt = Date.now();
      emit();
      return snapshot;
    })
    .catch(() => snapshot)
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** The design document for an id, or null. */
export const getDesign = (id) => (id ? designs.get(id)?.design || null : null);
export const getDesignEntry = (id) => (id ? designs.get(id) || null : null);

/** The designer's working copy (not listed for users). */
export function registerDraft(id, design) {
  designs.set(id, { ...(designs.get(id) || {}), id, design, draft: true });
}

/** React: the published designs, loading them on first use. */
export function useDesigns() {
  useEffect(() => {
    loadDesigns();
  }, []);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshot,
    () => snapshot,
  );
}
