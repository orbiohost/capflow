/*
 * Keeping document references stable between edits, so React's memo can skip what did not change.
 * Pure: no store, no DOM (store.js uses it; it can be tested on its own).
 */

/** Deep equality for plain document data (objects, arrays, numbers, strings, booleans, null). */
export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return a !== a && b !== b; // NaN
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (!(k in b) || !deepEqual(a[k], b[k])) return false;
  return true;
}

/** `next` with every item that equals the old one (same id) replaced by the old reference. */
function shareList(prev, next) {
  if (prev === next || !Array.isArray(prev) || !Array.isArray(next)) return next;
  const byId = new Map();
  for (const x of prev) if (x && x.id != null) byId.set(x.id, x);
  let same = prev.length === next.length;
  const out = next.map((x, i) => {
    const old = x && x.id != null ? byId.get(x.id) : prev[i];
    if (old !== undefined && (old === x || deepEqual(old, x))) {
      if (prev[i] !== old) same = false;
      return old;
    }
    same = false;
    // a changed composition: its unchanged layers keep their references too
    if (old?.nested?.clips && x?.nested?.clips) x.nested.clips = shareList(old.nested.clips, x.nested.clips);
    return x;
  });
  return same ? prev : out;
}

/**
 * After an edit, keep the OLD reference for everything that did not change, so `memo` on clip
 * and track rows skips them and only what was edited renders again. `next` is a fresh draft
 * (owned by the caller) and is updated in place.
 */
export function shareRefs(prev, next) {
  if (!prev || !next || prev === next) return next;
  for (const k of ['clips', 'tracks', 'media', 'markers']) next[k] = shareList(prev[k], next[k]);
  const a = prev.captions, b = next.captions;
  if (a && b && a !== b) {
    if (deepEqual(a, b)) next.captions = a;
    else {
      if (b.segments) b.segments = shareList(a.segments, b.segments);
      if (b.others) b.others = shareList(a.others, b.others);
      if (b.style && deepEqual(a.style, b.style)) b.style = a.style;
    }
  }
  return next;
}

/**
 * A draft that copies only the clips named in `ids` (top-level clips); every other part of the
 * document is the old object. Only for edits that touch nothing but those clips.
 */
export function partialDraft(doc, ids) {
  const want = new Set(ids);
  return { ...doc, clips: doc.clips.map((c) => (want.has(c.id) ? structuredClone(c) : c)) };
}

// the timing of the touched clips: when it changes, the magnetic track may move other clips too
export const timingOf = (doc, ids) => ids.map((id) => {
  const c = doc.clips.find((x) => x.id === id);
  return c ? `${c.start}|${c.duration}|${c.trackId}` : '';
}).join(',');
