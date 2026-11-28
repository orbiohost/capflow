/**
 * The edit timeline: tracks of clips laid out over the project's media.
 *
 *   timeline = { version, media: [...], tracks: [...], markers: [...] }
 *
 * Times are in seconds. A clip plays media seconds [in, out) at `speed`, starting at `start`
 * on the timeline, so it covers [start, start + (out - in) / speed).
 *
 * Tracks are listed top to bottom as the editor shows them; for the picture, a track higher in
 * the list is drawn over the ones below it (like V2 over V1). The main track holds the uploaded
 * video, is "magnetic" (clips always butt up from 0, no gaps) and is what the captions follow.
 *
 * The Python worker reads the same JSON (capflow_worker/timeline.py) to render the export.
 */
import { z } from 'zod';

export const MAIN_MEDIA_ID = 'main';
export const MAIN_TRACK_ID = 'main';

export const MIN_SPEED = 0.1;
export const MAX_SPEED = 16;
export const MIN_CLIP_SECONDS = 0.05;
/** Length of a new image or text clip. */
export const DEFAULT_STILL_SECONDS = 4;

export const DEFAULT_TRANSFORM = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false };
/** -100..100 each, 0 = untouched. */
export const DEFAULT_COLOR = { brightness: 0, contrast: 0, saturation: 0 };
export const DEFAULT_TEXT = {
  content: 'Your text',
  fontFamily: 'Montserrat',
  fontSize: 96, // px on a 1920-tall frame, like the caption style
  bold: true,
  italic: false,
  color: '#FFFFFF',
  outlineColor: '#000000',
  outlineWidth: 4,
  boxColor: '#000000',
  boxOpacity: 0,
  align: 'center',
};

export const TEXT_PRESETS = [
  { id: 'title', name: 'Title', text: { content: 'Big Title', fontSize: 150, fontFamily: 'Anton', outlineWidth: 0 }, y: -20 },
  { id: 'subtitle', name: 'Subtitle', text: { content: 'Subtitle text', fontSize: 72, bold: false, fontFamily: 'Inter' }, y: 0 },
  {
    id: 'lower-third',
    name: 'Lower third',
    text: { content: 'Name Surname', fontSize: 64, fontFamily: 'Poppins', outlineWidth: 0, boxOpacity: 0.75, boxColor: '#111111', align: 'left' },
    x: -18,
    y: 30,
  },
  { id: 'caption-box', name: 'Label', text: { content: 'NEW', fontSize: 80, fontFamily: 'Montserrat', boxOpacity: 1, boxColor: '#FF3377', outlineWidth: 0 }, y: -35 },
];

export const MARKER_COLORS = ['#FF6B35', '#FFD148', '#30D158', '#0A84FF', '#BF5AF2', '#FF453A'];

const HEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const id = z.string().min(1).max(64).regex(/^[\w-]+$/);
const time = z.number().min(0).max(86400);
const name = z.string().max(120);

const TransformSchema = z.object({
  x: z.number().min(-300).max(300).default(0), // % of the frame width the centre moves
  y: z.number().min(-300).max(300).default(0), // % of the frame height
  scale: z.number().min(0.05).max(10).default(1),
  rotation: z.number().min(-3600).max(3600).default(0),
  opacity: z.number().min(0).max(1).default(1),
  flipH: z.boolean().default(false),
  flipV: z.boolean().default(false),
});

const ColorSchema = z.object({
  brightness: z.number().min(-100).max(100).default(0),
  contrast: z.number().min(-100).max(100).default(0),
  saturation: z.number().min(-100).max(100).default(0),
});

const TextSchema = z.object({
  content: z.string().max(500).default(DEFAULT_TEXT.content),
  fontFamily: z.string().max(60).regex(/^[\w ]+$/).default(DEFAULT_TEXT.fontFamily),
  fontSize: z.number().min(8).max(600).default(DEFAULT_TEXT.fontSize),
  bold: z.boolean().default(true),
  italic: z.boolean().default(false),
  color: z.string().regex(HEX).default(DEFAULT_TEXT.color),
  outlineColor: z.string().regex(HEX).default(DEFAULT_TEXT.outlineColor),
  outlineWidth: z.number().min(0).max(30).default(DEFAULT_TEXT.outlineWidth),
  boxColor: z.string().regex(HEX).default(DEFAULT_TEXT.boxColor),
  boxOpacity: z.number().min(0).max(1).default(0),
  align: z.enum(['left', 'center', 'right']).default('center'),
});

const ClipSchema = z.object({
  id,
  mediaId: id.nullable().default(null), // null for text clips
  start: time,
  in: time.default(0),
  out: time,
  speed: z.number().min(MIN_SPEED).max(MAX_SPEED).default(1),
  volume: z.number().min(0).max(2).default(1),
  fadeIn: z.number().min(0).max(60).default(0),
  fadeOut: z.number().min(0).max(60).default(0),
  transform: TransformSchema.default(DEFAULT_TRANSFORM),
  color: ColorSchema.default(DEFAULT_COLOR),
  text: TextSchema.optional(),
});

const TrackSchema = z.object({
  id,
  kind: z.enum(['video', 'audio', 'text']),
  name: name.default(''),
  main: z.boolean().default(false),
  locked: z.boolean().default(false),
  hidden: z.boolean().default(false),
  muted: z.boolean().default(false),
  clips: z.array(ClipSchema).max(1000).default([]),
});

const MediaSchema = z.object({
  id,
  kind: z.enum(['video', 'audio', 'image']),
  name: name.default(''),
  // S3 key of an uploaded file; the main video has none (it is the project's own upload)
  key: z.string().max(200).regex(/^uploads\/[\w.-]+$/).nullable().default(null),
  duration: z.number().min(0).max(86400).nullable().default(null), // null for images
  width: z.number().int().min(0).max(16384).default(0),
  height: z.number().int().min(0).max(16384).default(0),
  sizeBytes: z.number().min(0).default(0),
  hasAudio: z.boolean().default(true),
  addedAt: z.number().default(0),
});

const MarkerSchema = z.object({
  id,
  time,
  label: name.default(''),
  color: z.string().regex(HEX).default(MARKER_COLORS[0]),
});

export const TimelineSchema = z.object({
  version: z.literal(1).default(1),
  media: z.array(MediaSchema).max(300).default([]),
  tracks: z.array(TrackSchema).max(40).default([]),
  markers: z.array(MarkerSchema).max(500).default([]),
});

// --- Basics ----------------------------------------------------------------------------------

export const newId = (prefix = 'c') => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const clipLength = (clip) => (clip.out - clip.in) / (clip.speed || 1);
export const clipEnd = (clip) => clip.start + clipLength(clip);

/** Media seconds shown at timeline time `t` inside `clip`. */
export const sourceTimeAt = (clip, t) => clip.in + (t - clip.start) * (clip.speed || 1);

export function makeClip(fields) {
  return {
    mediaId: null,
    in: 0,
    speed: 1,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    ...fields,
    id: fields.id || newId('c'),
    transform: { ...DEFAULT_TRANSFORM, ...fields.transform },
    color: { ...DEFAULT_COLOR, ...fields.color },
  };
}

export function makeTrack(kind, fields = {}) {
  return { id: newId('t'), kind, name: '', main: false, locked: false, hidden: false, muted: false, clips: [], ...fields };
}

/** A fresh timeline for a project: its video as one clip on the main track. */
export function defaultTimeline(sourceDuration = 0, { width = 0, height = 0 } = {}) {
  return {
    version: 1,
    media: [{ id: MAIN_MEDIA_ID, kind: 'video', name: 'Main video', key: null, duration: sourceDuration, width, height, sizeBytes: 0, hasAudio: true, addedAt: 0 }],
    tracks: [
      makeTrack('video', {
        id: MAIN_TRACK_ID,
        name: 'Main',
        main: true,
        clips: sourceDuration > 0 ? [makeClip({ id: 'main-1', mediaId: MAIN_MEDIA_ID, start: 0, in: 0, out: sourceDuration })] : [],
      }),
    ],
    markers: [],
  };
}

/** Parse a stored / sent timeline. Returns null when it is not a valid timeline. */
export function parseTimeline(raw) {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  const parsed = TimelineSchema.safeParse(value);
  if (!parsed.success) return null;
  return repairTimeline(parsed.data);
}

/** Keep the invariants the editor and renderer rely on (one main track, clips inside their media). */
function repairTimeline(timeline) {
  const media = new Map(timeline.media.map((m) => [m.id, m]));
  let mainSeen = false;
  const tracks = timeline.tracks
    .map((track) => {
      const isMain = track.main && !mainSeen && track.kind === 'video';
      if (isMain) mainSeen = true;
      const clips = track.clips
        .filter((clip) => (track.kind === 'text' ? Boolean(clip.text) : media.has(clip.mediaId)))
        .map((clip) => {
          const m = media.get(clip.mediaId);
          const limit = m?.duration ?? Infinity;
          const out = Math.min(clip.out, limit);
          const start = Math.max(0, clip.start);
          return { ...clip, start, in: Math.min(clip.in, Math.max(0, out - MIN_CLIP_SECONDS)), out };
        })
        .filter((clip) => clip.out - clip.in > 1e-3);
      const fixed = { ...track, main: isMain, clips };
      return isMain ? packMain(fixed) : fixed;
    });
  return { ...timeline, tracks };
}

export const mainTrack = (timeline) => timeline.tracks.find((t) => t.main) || null;

/** Magnetic main track: clips follow each other from 0 with no gaps, in their current order. */
export function packMain(track) {
  let at = 0;
  const clips = [...track.clips]
    .sort((a, b) => a.start - b.start)
    .map((clip) => {
      const placed = { ...clip, start: round(at) };
      at += clipLength(clip);
      return placed;
    });
  return { ...track, clips };
}

const round = (v) => Math.round(v * 1e6) / 1e6;

export function timelineDuration(timeline) {
  let end = 0;
  for (const track of timeline.tracks) for (const clip of track.clips) end = Math.max(end, clipEnd(clip));
  return end;
}

/** The clip of `track` under timeline time `t`, or null. */
export function clipAt(track, t) {
  return track.clips.find((clip) => t >= clip.start - 1e-6 && t < clipEnd(clip) - 1e-6) || null;
}

/**
 * True when the timeline is just the uploaded video, untouched. The export then takes the
 * original single-video path, so old projects render exactly as before.
 */
export function isPlainTimeline(timeline, sourceDuration) {
  if (!timeline) return true;
  const busy = timeline.tracks.some((t) => !t.main && t.clips.length > 0);
  if (busy) return false;
  const main = mainTrack(timeline);
  if (!main || main.clips.length === 0) return true;
  if (main.clips.length !== 1) return false;
  const clip = main.clips[0];
  const plain =
    clip.mediaId === MAIN_MEDIA_ID &&
    clip.start === 0 &&
    clip.in < 0.01 &&
    (!sourceDuration || Math.abs(clip.out - sourceDuration) < 0.05) &&
    clip.speed === 1 &&
    clip.volume === 1 &&
    !clip.fadeIn &&
    !clip.fadeOut &&
    !main.muted &&
    !main.hidden &&
    Object.keys(DEFAULT_COLOR).every((k) => !clip.color?.[k]) &&
    !clip.transform?.flipH &&
    !clip.transform?.flipV &&
    (clip.transform?.opacity ?? 1) === 1;
  return plain;
}

// --- Edits (pure: each returns a new timeline) -------------------------------------------------

const mapTracks = (timeline, fn) => ({ ...timeline, tracks: timeline.tracks.map(fn) });

export function findClip(timeline, clipId) {
  for (const track of timeline.tracks) {
    const clip = track.clips.find((c) => c.id === clipId);
    if (clip) return { track, clip };
  }
  return null;
}

export function updateClip(timeline, clipId, changes) {
  return mapTracks(timeline, (track) => {
    if (!track.clips.some((c) => c.id === clipId)) return track;
    const next = {
      ...track,
      clips: track.clips.map((c) =>
        c.id === clipId
          ? {
              ...c,
              ...changes,
              transform: { ...c.transform, ...changes.transform },
              color: { ...c.color, ...changes.color },
              ...(c.text || changes.text ? { text: { ...c.text, ...changes.text } } : {}),
            }
          : c,
      ),
    };
    return track.main ? packMain(next) : next;
  });
}

/** Cut a clip in two at timeline time `t`. Returns { timeline, newId } (newId null if `t` is not inside). */
export function splitClip(timeline, clipId, t) {
  const found = findClip(timeline, clipId);
  if (!found) return { timeline, newId: null };
  const { clip } = found;
  if (t <= clip.start + MIN_CLIP_SECONDS || t >= clipEnd(clip) - MIN_CLIP_SECONDS) return { timeline, newId: null };
  const cut = sourceTimeAt(clip, t);
  const left = { ...clip, out: cut, fadeOut: 0 };
  const right = { ...clip, id: newId('c'), start: t, in: cut, fadeIn: 0 };
  const next = mapTracks(timeline, (track) =>
    track.id === found.track.id ? { ...track, clips: track.clips.flatMap((c) => (c.id === clipId ? [left, right] : [c])) } : track,
  );
  return { timeline: next, newId: right.id };
}

/** Split every unlocked clip under the playhead (or only the given ones). */
export function splitAt(timeline, t, clipIds = null) {
  let next = timeline;
  for (const track of timeline.tracks) {
    if (track.locked) continue;
    const clip = clipAt(track, t);
    if (clip && (!clipIds || clipIds.includes(clip.id))) next = splitClip(next, clip.id, t).timeline;
  }
  return next;
}

/**
 * Remove clips. With `ripple`, everything after each removed clip on the same track moves left
 * to close the gap (the main track always closes gaps).
 */
export function removeClips(timeline, clipIds, { ripple = false } = {}) {
  const ids = new Set(clipIds);
  return mapTracks(timeline, (track) => {
    if (track.locked || !track.clips.some((c) => ids.has(c.id))) return track;
    let clips = track.clips;
    if (ripple && !track.main) {
      const removed = clips.filter((c) => ids.has(c.id)).sort((a, b) => b.start - a.start);
      clips = clips.filter((c) => !ids.has(c.id));
      for (const gone of removed) {
        const length = clipLength(gone);
        clips = clips.map((c) => (c.start >= clipEnd(gone) - 1e-6 ? { ...c, start: round(c.start - length) } : c));
      }
    } else {
      clips = clips.filter((c) => !ids.has(c.id));
    }
    const next = { ...track, clips };
    return track.main ? packMain(next) : next;
  });
}

/** First free start time >= `start` on `track` for a clip of `length` (avoids overlaps). */
export function freeSpot(track, start, length, ignoreId = null) {
  const others = track.clips.filter((c) => c.id !== ignoreId).sort((a, b) => a.start - b.start);
  let at = Math.max(0, start);
  for (const c of others) {
    if (at + length <= c.start + 1e-6) break;
    if (at < clipEnd(c) - 1e-6) at = clipEnd(c);
  }
  return round(at);
}

const fits = (track, start, length, ignoreId) =>
  track.clips.every((c) => c.id === ignoreId || start + length <= c.start + 1e-6 || start >= clipEnd(c) - 1e-6);

/**
 * Move a clip to `start` on `trackId`. Main-track clips are reordered instead (the track stays
 * packed). Overlapping a neighbour is refused (returns the timeline unchanged).
 */
export function moveClip(timeline, clipId, trackId, start) {
  const found = findClip(timeline, clipId);
  const target = timeline.tracks.find((t) => t.id === trackId);
  if (!found || !target || target.locked || found.track.locked) return timeline;
  const { clip, track: from } = found;
  // same kind only, and clips stay on / off the main track (the captions follow the main track)
  if (target.kind !== from.kind || Boolean(target.main) !== Boolean(from.main)) return timeline;
  const length = clipLength(clip);
  const at = Math.max(0, round(start));

  if (target.main && from.main) {
    // reorder: put the clip where its new centre falls among the others
    const centre = at + length / 2;
    const others = from.clips.filter((c) => c.id !== clipId);
    let index = others.findIndex((c) => centre < c.start + clipLength(c) / 2);
    if (index < 0) index = others.length;
    others.splice(index, 0, clip);
    let t = 0;
    const clips = others.map((c) => {
      const placed = { ...c, start: round(t) };
      t += clipLength(c);
      return placed;
    });
    return mapTracks(timeline, (tr) => (tr.id === from.id ? { ...tr, clips } : tr));
  }

  if (!target.main && !fits(target, at, length, clipId)) return timeline;
  const moved = { ...clip, start: at };
  return mapTracks(timeline, (tr) => {
    let clips = tr.clips;
    if (tr.id === from.id) clips = clips.filter((c) => c.id !== clipId);
    if (tr.id === target.id) clips = [...clips, moved];
    if (clips === tr.clips) return tr;
    const next = { ...tr, clips };
    return tr.main ? packMain(next) : next;
  });
}

/**
 * Trim one edge of a clip to timeline time `t`. Left edge moves the start and the in point,
 * right edge the out point. Limited by the media's length and (off the main track) neighbours.
 */
export function trimClip(timeline, clipId, edge, t) {
  const found = findClip(timeline, clipId);
  if (!found || found.track.locked) return timeline;
  const { clip, track } = found;
  const media = timeline.media.find((m) => m.id === clip.mediaId);
  const limit = media?.duration ?? Infinity; // images and text can be any length
  const speed = clip.speed || 1;
  const neighbours = track.main ? [] : track.clips.filter((c) => c.id !== clipId);

  if (edge === 'start') {
    const prevEnd = Math.max(0, ...neighbours.filter((c) => c.start < clip.start).map(clipEnd));
    let start = Math.min(Math.max(t, prevEnd), clipEnd(clip) - MIN_CLIP_SECONDS);
    let newIn = clip.in + (start - clip.start) * speed;
    if (newIn < 0 && Number.isFinite(limit)) {
      start -= newIn / speed;
      newIn = 0;
    }
    if (!Number.isFinite(limit) && newIn < 0) {
      // stills have no real in point: extend by moving the out point along
      return updateClip(timeline, clipId, { start: round(start), in: 0, out: round(clip.out - newIn) });
    }
    return updateClip(timeline, clipId, { start: round(track.main ? clip.start : start), in: round(newIn) });
  }

  const nextStart = Math.min(Infinity, ...neighbours.filter((c) => c.start >= clipEnd(clip) - 1e-6).map((c) => c.start));
  const end = Math.max(clip.start + MIN_CLIP_SECONDS, Math.min(t, nextStart));
  const out = Math.min(limit, clip.in + (end - clip.start) * speed);
  return updateClip(timeline, clipId, { out: round(out) });
}

/** Insert copies of clips (from copy / paste or duplicate) at `start`, each on its own track kind. */
export function pasteClips(timeline, clips, start) {
  if (!clips.length) return { timeline, ids: [] };
  const first = Math.min(...clips.map((c) => c.start));
  let next = timeline;
  const ids = [];
  for (const source of clips) {
    const kind = source.kind || 'video';
    const length = clipLength(source);
    const at = start + (source.start - first);
    const copy = { ...source, id: newId('c'), start: at };
    delete copy.kind;
    delete copy.trackId;
    // a non-main track of the right kind with room, else a new one on top of its kind
    let track = next.tracks.find((t) => !t.main && !t.locked && t.kind === kind && fits(t, at, length));
    if (!track) {
      track = makeTrack(kind, { name: trackName(next, kind) });
      next = insertTrack(next, track);
    }
    copy.start = freeSpot(track, at, length);
    next = mapTracks(next, (t) => (t.id === track.id ? { ...t, clips: [...t.clips, copy] } : t));
    ids.push(copy.id);
  }
  return { timeline: next, ids };
}

/** Track name like "Video 2", "Text 1", "Audio 3". */
export function trackName(timeline, kind) {
  const label = { video: 'Video', audio: 'Audio', text: 'Text' }[kind];
  const count = timeline.tracks.filter((t) => t.kind === kind && !t.main).length;
  return `${label} ${count + 1}`;
}

/**
 * Add a track where its kind belongs: text tracks on top, video tracks above the main track,
 * audio tracks at the bottom.
 */
export function insertTrack(timeline, track) {
  const tracks = [...timeline.tracks];
  if (track.kind === 'audio') tracks.push(track);
  else if (track.kind === 'text') tracks.unshift(track);
  else {
    const firstVideo = tracks.findIndex((t) => t.kind === 'video');
    tracks.splice(firstVideo < 0 ? tracks.filter((t) => t.kind === 'text').length : firstVideo, 0, track);
  }
  return { ...timeline, tracks };
}

/** Put media on the timeline at `start`: on `trackId` if it fits there, else a track of its kind. */
export function addMediaClip(timeline, media, start, trackId = null, length = null) {
  const kind = media.kind === 'audio' ? 'audio' : 'video';
  const out = media.duration ?? (length || DEFAULT_STILL_SECONDS);
  const clip = makeClip({ mediaId: media.id, start: 0, in: 0, out });
  const clipLen = clipLength(clip);
  let next = timeline;
  let track = timeline.tracks.find((t) => t.id === trackId && !t.locked && t.kind === kind);
  if (track?.main) {
    // on the main track the clip is inserted at the nearest cut
    const cuts = [0, ...track.clips.map(clipEnd)];
    const at = cuts.reduce((best, c) => (Math.abs(c - start) < Math.abs(best - start) ? c : best), 0);
    const placed = { ...clip, start: at - 1e-4 };
    const shifted = track.clips.map((c) => (c.start >= at - 1e-6 ? { ...c, start: c.start + clipLen } : c));
    next = mapTracks(next, (t) => (t.id === track.id ? packMain({ ...t, clips: [...shifted, placed] }) : t));
    return { timeline: next, clipId: clip.id };
  }
  if (!track || !fits(track, start, clipLen)) {
    track = next.tracks.find((t) => !t.main && !t.locked && t.kind === kind && fits(t, start, clipLen));
  }
  if (!track) {
    track = makeTrack(kind, { name: trackName(next, kind) });
    next = insertTrack(next, track);
  }
  const placed = { ...clip, start: Math.max(0, round(start)) };
  next = mapTracks(next, (t) => (t.id === track.id ? { ...t, clips: [...t.clips, placed] } : t));
  return { timeline: next, clipId: placed.id };
}

export function addTextClip(timeline, start, preset = TEXT_PRESETS[0]) {
  const clip = makeClip({
    start: Math.max(0, round(start)),
    in: 0,
    out: DEFAULT_STILL_SECONDS,
    text: { ...DEFAULT_TEXT, ...preset.text },
    transform: { x: preset.x || 0, y: preset.y || 0 },
  });
  let next = timeline;
  let track = next.tracks.find((t) => t.kind === 'text' && !t.locked && fits(t, clip.start, DEFAULT_STILL_SECONDS));
  if (!track) {
    track = makeTrack('text', { name: trackName(next, 'text') });
    next = insertTrack(next, track);
  }
  next = mapTracks(next, (t) => (t.id === track.id ? { ...t, clips: [...t.clips, clip] } : t));
  return { timeline: next, clipId: clip.id };
}

export function updateTrack(timeline, trackId, changes) {
  return mapTracks(timeline, (t) => (t.id === trackId ? { ...t, ...changes, main: t.main, kind: t.kind, id: t.id } : t));
}

export function removeTrack(timeline, trackId) {
  return { ...timeline, tracks: timeline.tracks.filter((t) => t.id !== trackId || t.main) };
}

/** Move a track up (-1) or down (+1) among the tracks of its own group. */
export function reorderTrack(timeline, trackId, direction) {
  const tracks = [...timeline.tracks];
  const i = tracks.findIndex((t) => t.id === trackId);
  const j = i + direction;
  if (i < 0 || j < 0 || j >= tracks.length) return timeline;
  const group = (t) => (t.kind === 'audio' ? 'audio' : 'visual');
  if (group(tracks[i]) !== group(tracks[j])) return timeline;
  [tracks[i], tracks[j]] = [tracks[j], tracks[i]];
  return { ...timeline, tracks };
}

// --- Snapping ----------------------------------------------------------------------------------

/** Times a dragged edge may snap to: 0, the playhead, markers and every clip edge (except `ignoreIds`). */
export function snapPoints(timeline, playhead, ignoreIds = []) {
  const ignore = new Set(ignoreIds);
  const points = [0, playhead, ...timeline.markers.map((m) => m.time)];
  for (const track of timeline.tracks) {
    for (const clip of track.clips) {
      if (ignore.has(clip.id)) continue;
      points.push(clip.start, clipEnd(clip));
    }
  }
  return points;
}

/** The nearest snap point within `tolerance` seconds of `t`, or null. */
export function nearestSnap(points, t, tolerance) {
  let best = null;
  for (const p of points) {
    const d = Math.abs(p - t);
    if (d <= tolerance && (best === null || d < Math.abs(best - t))) best = p;
  }
  return best;
}

// --- Captions follow the main track ------------------------------------------------------------

function toSource(mainClips, t) {
  const clip = mainClips.find((c) => t >= c.start - 1e-6 && t < clipEnd(c) - 1e-6);
  return clip ? { s: sourceTimeAt(clip, t), speed: clip.speed || 1 } : null;
}

function toTimeline(mainClips, s) {
  for (const c of mainClips) {
    if (s >= c.in - 1e-6 && s < c.out - 1e-6) return { t: c.start + (s - c.in) / (c.speed || 1), speed: c.speed || 1 };
  }
  return null;
}

/**
 * Captions are timed to the timeline. After the main track changes (cut, trim, reorder, speed),
 * move every word with the footage it belongs to; words whose footage was removed are dropped.
 */
export function remapSegments(segments, oldMainClips, newMainClips) {
  if (!oldMainClips?.length) return segments;
  const out = [];
  for (const segment of segments) {
    const words = [];
    for (const word of segment.words || []) {
      const from = toSource(oldMainClips, word.start);
      if (!from) continue;
      const to = toTimeline(newMainClips, from.s);
      if (!to) continue;
      const length = Math.max(0.01, ((word.end - word.start) * from.speed) / to.speed);
      words.push({ ...word, start: round(to.t), end: round(to.t + length) });
    }
    if (!words.length) continue;
    // a cut may have reordered words inside a line: keep them in time order
    words.sort((a, b) => a.start - b.start);
    out.push({
      ...segment,
      start: words[0].start,
      end: words[words.length - 1].end,
      text: words.map((w) => w.word).join(' '),
      words,
    });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Fade multiplier (0..1) for a clip at timeline time `t`. */
export function fadeAt(clip, t) {
  const into = t - clip.start;
  const left = clipEnd(clip) - t;
  let gain = 1;
  if (clip.fadeIn > 0 && into < clip.fadeIn) gain = Math.min(gain, Math.max(0, into / clip.fadeIn));
  if (clip.fadeOut > 0 && left < clip.fadeOut) gain = Math.min(gain, Math.max(0, left / clip.fadeOut));
  return gain;
}
