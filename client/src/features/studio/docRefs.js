/*
 * Keeping document references stable between edits, so React's memo can skip what did not change.
 * Pure: no store, no DOM (store.js uses it; it can be tested on its own).
 */

import { deepEqual } from '@framity/shared/studio/comps';

export { deepEqual };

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
    // (every copy of a composition in a draft is one object: share its list once)
    if (old?.nested?.clips && x?.nested?.clips && x.nested !== old.nested) x.nested.clips = shareList(old.nested.clips, x.nested.clips);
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
  for (const k of ['clips', 'tracks', 'media', 'markers', 'comps']) next[k] = shareList(prev[k], next[k]);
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
  // a clip inside a compound clip / pre-comp: only a full copy keeps the old document untouched
  let found = 0;
  for (const c of doc.clips) if (want.has(c.id)) found++;
  if (found < want.size) return null;
  return { ...doc, clips: doc.clips.map((c) => (want.has(c.id) ? structuredClone(c) : c)) };
}

// the timing of the touched clips: when it changes, the magnetic track may move other clips too
export const timingOf = (doc, ids) => ids.map((id) => {
  const c = doc.clips.find((x) => x.id === id);
  return c ? `${c.start}|${c.duration}|${c.trackId}` : '';
}).join(',');
