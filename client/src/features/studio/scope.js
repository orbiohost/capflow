/*
 * Clips inside compound clips / pre-comps. Advanced mode opens a composition (store.compPath); its
 * layers live in compound.nested, not in doc.clips, so the Inspector and the viewer find them here.
 * Times: a layer's local time is the composition's time minus its start, and the composition's
 * time follows from the project time through every compound clip on the way down.
 */
import { findClipDeep } from '@framity/shared/studio/ops';
import { useOpenStudio as useStudio } from './store';

export { findClipDeep };

/** A clip anywhere in the project (top level first). */
export const findClip = (doc, id) => (doc && id != null ? findClipDeep(doc, id) : null);

/** The compound clip ids from the project down to the composition that holds `id` ([] = top level), or null. */
export function pathOf(doc, id) {
  const walk = (clips, path) => {
    if (clips.some((c) => c.id === id)) return path;
    for (const c of clips) {
      if (!c.nested) continue;
      const hit = walk(c.nested.clips || [], [...path, c.id]);
      if (hit) return hit;
    }
    return null;
  };
  return doc ? walk(doc.clips, []) : null;
}

/** The composition that holds the clip: { tracks, clips, offset, rate } (project time = offset + compTime / rate). */
export function holderOf(doc, id) {
  const path = pathOf(doc, id) || [];
  let holder = doc, offset = 0, rate = 1;
  for (const cid of path) {
    const c = holder.clips.find((x) => x.id === cid);
    if (!c?.nested) break;
    offset += c.start / rate;
    rate *= c.speed || 1;
    holder = c.nested;
  }
  return { tracks: holder.tracks, clips: holder.clips, offset, rate, nested: holder !== doc, path };
}

/** Seconds into the clip at project time `t` (default: the playhead), nested compositions included. */
export function localTime(clip, t = useStudio.getState().time, doc = useStudio.getState().doc) {
  if (!clip) return 0;
  if (doc?.clips.some((c) => c.id === clip.id)) return t - clip.start;
  const h = holderOf(doc, clip.id);
  return (t - h.offset) * h.rate - clip.start;
}

/** The track a clip sits on, in whichever composition holds it. */
export const trackOfClip = (doc, clip) => (clip ? holderOf(doc, clip.id).tracks?.find((t) => t.id === clip.trackId) || null : null);

/** Is the clip inside a pre-comp (not on the project's own timeline)? */
export const isNestedClip = (doc, id) => !!doc && !doc.clips.some((c) => c.id === id) && !!findClipDeep(doc, id);

/** The project time at which the clip is `local` seconds in (the inverse of localTime). */
export function projectTimeOf(clip, local, doc = useStudio.getState().doc) {
  if (!clip) return 0;
  if (!doc || doc.clips.some((c) => c.id === clip.id)) return clip.start + local;
  const h = holderOf(doc, clip.id);
  return h.offset + (clip.start + local) / h.rate;
}
