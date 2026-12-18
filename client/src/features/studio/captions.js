/*
 * Captions in the Studio.
 *
 * doc.captions = {
 *   mediaId,            the video / audio the transcript belongs to (times are SOURCE times of it),
 *                       or null for captions placed on the timeline directly (imported SRT/VTT)
 *   segments,           Framity transcript segments: [{ id, start, end, text, words: [{ word, start, end }] }]
 *   style,              Framity caption style (CaptionStyleSchema), same as the caption templates
 *   presetId, language, engine,
 *   capflowProjectId,   the server project the transcript came from (saved back there)
 *   enabled,
 *   others,             transcripts of the project's other videos: [{ mediaId, segments, language, engine, capflowProjectId }]
 * }
 *
 * The top-level fields are the transcript being edited in the Captions panel; switching to
 * another video's transcript swaps it with one in `others`. Every transcript is shown.
 *
 * Because the transcript is tied to the media, captions follow every clip of that media on the
 * timeline: cut a part out and its words disappear, move or speed up a clip and its captions
 * move with it. This is also exactly the transcript the server stores.
 */
import { DEFAULT_STYLE, findTemplate, groupingOptions, regroupSegments, withoutFraming } from '@framity/shared';
import { TRANSCRIPT_KEYS, hasAnyCaptions, mediaClips, throughClip, timelineWords } from '@framity/shared/studio/transcript';

// what is said and when: shared with the API
export { hasAnyCaptions, timelineSegments, transcriptOf, transcripts } from '@framity/shared/studio/transcript';

export const CAPTIONS_ID = '__captions';

export function emptyCaptions() {
  return { mediaId: null, segments: [], style: { ...DEFAULT_STYLE }, presetId: 'hormozi', language: 'auto', engine: 'studio', capflowProjectId: null, enabled: true };
}

export const captionStyle = (style) => ({ ...DEFAULT_STYLE, ...withoutFraming(style || {}) });

/**
 * Make `mediaId`'s transcript the one being edited (the current one moves to `others`).
 * `next` replaces that transcript's fields (a fresh transcription); omit it to just switch.
 */
export function activateTranscript(cap, mediaId, next) {
  const current = Object.fromEntries(TRANSCRIPT_KEYS.map((k) => [k, cap[k]]));
  const others = (cap.others || []).filter((t) => t.mediaId !== mediaId);
  const stored = (cap.others || []).find((t) => t.mediaId === mediaId);
  // keep the transcript we are leaving, unless it is the same media or empty
  if (current.mediaId !== mediaId && current.segments?.length) others.push(current);
  const target = next || stored || (current.mediaId === mediaId ? current : { mediaId, segments: [], language: 'auto', engine: 'studio', capflowProjectId: null });
  return { ...cap, ...Object.fromEntries(TRANSCRIPT_KEYS.map((k) => [k, target[k] ?? null])), mediaId, segments: target.segments || [], others };
}

/** Remove a media item's transcript (whichever slot it is in). */
export function removeTranscript(cap, mediaId) {
  if (cap.mediaId === mediaId) {
    const [first, ...rest] = cap.others || [];
    if (!first) return { ...cap, segments: [], capflowProjectId: null, others: [] };
    return { ...cap, ...Object.fromEntries(TRANSCRIPT_KEYS.map((k) => [k, first[k] ?? null])), others: rest };
  }
  return { ...cap, others: (cap.others || []).filter((t) => t.mediaId !== mediaId) };
}

let memo = { captions: null, clips: null, tracks: null, result: null };

/**
 * Captions as they appear on the timeline: grouped and line-split exactly like the
 * caption templates (shared grouping), in timeline time. Memoised per document version.
 */
export function timelineCaptions(doc) {
  const cap = doc.captions;
  if (!hasAnyCaptions(cap)) return [];
  if (memo.captions === cap && memo.clips === doc.clips && memo.tracks === doc.tracks) return memo.result;
  const style = captionStyle(cap.style);
  const words = timelineWords(doc);
  const result = words.length
    ? regroupSegments([{ id: 'all', start: words[0].start, end: words[words.length - 1].end, text: '', words }], groupingOptions(style, { autoEmoji: false }))
    : [];
  memo = { captions: cap, clips: doc.clips, tracks: doc.tracks, result };
  return result;
}

/** Timeline time where source time `src` of the caption media is shown (first match), or null. */
export function sourceToTimeline(doc, src) {
  const cap = doc.captions;
  if (!cap?.mediaId) return src;
  let best = null;
  for (const { clip, offset } of mediaClips(doc.clips, cap.mediaId)) {
    const t = throughClip(clip, offset, src);
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best;
}

/** Source time of the caption media under timeline time t, or null if it isn't playing then. */
export function timelineToSource(doc, t) {
  const cap = doc.captions;
  if (!cap?.mediaId) return t;
  for (const { clip, offset } of mediaClips(doc.clips, cap.mediaId)) {
    const start = offset + clip.start;
    if (t >= start && t < start + clip.duration && !clip.ramp) {
      const local = t - start;
      return clip.reverse ? clip.in + (clip.duration - local) * clip.speed : clip.in + local * clip.speed;
    }
  }
  return null;
}

/** Index of the item whose [start, end) contains t in a list sorted by start, or -1. */
export function findIndexAt(items, t) {
  let lo = 0, hi = items.length - 1, cand = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid].start <= t) {
      cand = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return cand >= 0 && t < items[cand].end ? cand : -1;
}

/** A caption template by id, as a full style. */
export function templateStyle(id) {
  const tpl = findTemplate(id);
  return tpl ? captionStyle(tpl.style) : null;
}

/** Older Studio documents kept simple subtitles; turn them into captions. */
export function upgradeCaptions(doc) {
  if (doc.captions) {
    doc.captions = { ...emptyCaptions(), ...doc.captions, style: captionStyle(doc.captions.style) };
    return doc;
  }
  const cap = emptyCaptions();
  if (doc.subtitles?.length) {
    cap.segments = doc.subtitles.map((s, i) => ({
      id: s.id || `s${i}`,
      start: s.start,
      end: s.end,
      text: s.text,
      words: s.words?.length ? s.words : s.text.split(/\s+/).filter(Boolean).map((word, j, all) => ({ word, start: s.start + ((s.end - s.start) * j) / all.length, end: s.start + ((s.end - s.start) * (j + 1)) / all.length })),
    }));
    cap.enabled = doc.subtitleStyle?.enabled !== false;
  }
  cap.capflowProjectId = doc.subtitleSource?.capflowProjectId || null;
  doc.captions = cap;
  delete doc.subtitles;
  delete doc.subtitleStyle;
  delete doc.subtitleSource;
  return doc;
}
