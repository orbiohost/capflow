// What is said in a project and when, in timeline time. Transcripts belong to media files (times are
// seconds in the file), so they follow every clip of that file: see client captions.js for how the
// captions are stored. Used by the editor and by the API (an AI assistant cutting by the words).
import { clipEnd } from './model.js';
import { cutRanges } from './ops.js';

export const TRANSCRIPT_KEYS = ['mediaId', 'segments', 'language', 'engine', 'capflowProjectId'];

/** Every transcript in the project: the one being edited first, then the others. */
export function transcripts(cap) {
  if (!cap) return [];
  const main = Object.fromEntries(TRANSCRIPT_KEYS.map((k) => [k, cap[k]]));
  return [main, ...(cap.others || [])].filter((t) => t.segments?.length);
}

/** True when the project has any caption words at all. */
export const hasAnyCaptions = (cap) => transcripts(cap).length > 0;

/** The transcript of a media item (or null). */
export const transcriptOf = (cap, mediaId) => transcripts(cap).find((t) => t.mediaId === mediaId) || null;

/** Clips that play the caption media, with their nesting offset (compound clips included). */
export function mediaClips(clips, mediaId, offset = 0, out = []) {
  for (const c of clips) {
    if (c.kind === 'compound' && c.nested) mediaClips(c.nested.clips, mediaId, offset + c.start - c.in, out);
    else if (c.mediaId === mediaId && (c.kind === 'video' || c.kind === 'audio') && !c.freeze) out.push({ clip: c, offset });
  }
  return out;
}

/** Source time -> timeline time through one clip (null when the clip doesn't show it). */
export function throughClip(clip, offset, src) {
  const len = clip.duration * clip.speed;
  if (clip.ramp) return null;
  if (clip.reverse) {
    if (src < clip.in || src > clip.in + len) return null;
    return offset + clip.start + (clip.in + len - src) / clip.speed;
  }
  if (src < clip.in - 1e-3 || src > clip.in + len + 1e-3) return null;
  return offset + clip.start + (src - clip.in) / clip.speed;
}

/** All words on the timeline, in timeline time (from every transcript). */
export function timelineWords(doc) {
  const words = [];
  const tracks = new Map(doc.tracks.map((t) => [t.id, t]));
  // a detached audio clip repeats its video's words at the same time: keep one copy
  const seen = new Set();
  for (const tr of transcripts(doc.captions)) {
    if (!tr.mediaId) {
      for (const s of tr.segments) for (const w of s.words || []) words.push({ ...w });
      continue;
    }
    collectWords(doc, tr, tracks, seen, words);
  }
  return words.sort((x, y) => x.start - y.start);
}

function collectWords(doc, tr, tracks, seen, words) {
  const clips = mediaClips(doc.clips, tr.mediaId);
  for (const { clip, offset } of clips) {
    const track = tracks.get(clip.trackId);
    if (track?.hidden && track.type !== 'audio') continue;
    const end = offset + clipEnd(clip);
    for (const s of tr.segments) {
      for (const w of s.words || []) {
        const a = throughClip(clip, offset, w.start);
        if (a === null || a >= end - 0.01) continue;
        const b0 = throughClip(clip, offset, w.end);
        const b = Math.min(end, b0 ?? end);
        const key = `${Math.round(a * 100)}:${w.word}`;
        if (seen.has(key)) continue;
        seen.add(key);
        words.push({ ...w, start: Math.min(a, b), end: Math.max(a, b) });
      }
    }
  }
}

/** Transcript segments in timeline time (for subtitle files and the timeline lane). */
export function timelineSegments(doc) {
  const out = [];
  for (const tr of transcripts(doc.captions)) {
    if (!tr.mediaId) out.push(...tr.segments);
    else mapSegments(doc, tr, out);
  }
  return out.sort((a, b) => a.start - b.start);
}

function mapSegments(doc, tr, out) {
  // each transcript line, mapped through every clip that shows it
  const clips = mediaClips(doc.clips, tr.mediaId);
  for (const s of tr.segments) {
    for (const { clip, offset } of clips) {
      const end = offset + clipEnd(clip);
      const mapped = [];
      for (const w of s.words || []) {
        const a = throughClip(clip, offset, w.start);
        if (a === null || a >= end - 0.01) continue;
        const b = Math.min(end, throughClip(clip, offset, w.end) ?? end);
        mapped.push({ ...w, start: Math.min(a, b), end: Math.max(a, b) });
      }
      if (mapped.length) {
        mapped.sort((x, y) => x.start - y.start);
        out.push({ id: `${s.id}@${clip.id}`, sourceId: s.id, mediaId: tr.mediaId, start: mapped[0].start, end: mapped[mapped.length - 1].end, text: mapped.map((w) => w.word).join(' '), words: mapped });
      }
    }
  }
}

// ---- cutting by the words ------------------------------------------------------------------------

export const FILLER_WORDS = ['um', 'umm', 'uh', 'uhh', 'erm', 'er', 'hmm', 'mm', 'ah', 'ahh', 'uh-huh'];

const bare = (word) => String(word).toLowerCase().replace(/[^\p{L}\p{M}\p{N}'-]/gu, '');

/**
 * Where words to take out are, as timeline ranges: [{ start, end, text }].
 *   phrases    words or sentences, matched without case and punctuation
 *   repeats    a word or short phrase said twice in a row ("I I think", "we can we can"): the first one
 *   from / to  only in this part of the timeline
 * `pad` seconds are cut around each, but never into the word before or after.
 */
export function findWords(doc, { phrases = [], repeats = false, from = 0, to = Infinity, pad = 0.03 } = {}) {
  const words = timelineWords(doc).map((w) => ({ ...w, bare: bare(w.word) })).filter((w) => w.bare);
  const wanted = phrases.map((p) => String(p).split(/\s+/).map(bare).filter(Boolean)).filter((p) => p.length).sort((a, b) => b.length - a.length);
  const out = [];
  const add = (i, n) => {
    const first = words[i], last = words[i + n - 1];
    if (first.start < from - 1e-3 || last.end > to + 1e-3) return false;
    const before = words[i - 1]?.end ?? 0, after = words[i + n]?.start ?? Infinity;
    out.push({ start: Math.max(0, Math.min(first.start, Math.max(first.start - pad, before))), end: Math.max(last.end, Math.min(last.end + pad, after)), text: words.slice(i, i + n).map((w) => w.word).join(' ') });
    return true;
  };
  for (let i = 0; i < words.length;) {
    const hit = wanted.find((p) => p.every((w, k) => words[i + k]?.bare === w));
    if (hit && add(i, hit.length)) {
      i += hit.length;
      continue;
    }
    if (repeats) {
      // up to four words, said again within a second
      const n = [4, 3, 2, 1].find((k) => words[i + 2 * k - 1] && words[i + k].start - words[i + k - 1].end < 1 && Array.from({ length: k }, (_, j) => words[i + j].bare === words[i + k + j].bare).every(Boolean));
      if (n && add(i, n)) {
        i += n;
        continue;
      }
    }
    i += 1;
  }
  return out;
}

/** Cut ranges out of the whole timeline and close the gaps. Returns the seconds taken out. */
export function cutOut(doc, ranges) {
  const end = (d) => d.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
  const before = end(doc);
  cutRanges(doc, ranges.map((r) => (Array.isArray(r) ? r : [r.start, r.end])));
  return before - end(doc);
}
